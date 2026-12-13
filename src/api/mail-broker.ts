import type { CapabilityClaims } from "../auth/capability-token.ts";
import { mailBrokerRoutes } from "../connectors/oauth.ts";
import { personalScope } from "../types.ts";
import { carriesPersonAuthority } from "./artifact-share.ts";
import { brokerPathAllowed, relayToUpstream, type BrokerFetch, type BrokerResult } from "./credential-broker.ts";

export interface MailBrokerRequest {
  method?: unknown;
  url?: unknown;
  body?: unknown;
  prefer?: unknown;
}

interface MailTokens {
  connectorAccessToken(host: string, principalId: string, accountType?: string): Promise<string | null>;
}

const ITEM_BODY_KEYS = new Set(["contentType", "content"]);
const RECIPIENT_KEYS = new Set(["name", "address"]);
const TIME_KEYS = new Set(["dateTime", "timeZone"]);
const SHOW_AS = new Set(["free", "tentative", "busy", "oof", "workingElsewhere"]);
const SENSITIVITY = new Set(["normal", "personal", "private", "confidential"]);

const PRECHECKS = {
  draft: {
    at: (id: string) => `/v1.0/me/messages/${id}`,
    select: "isDraft",
    passes: (item: Record<string, unknown>) =>
      item.isDraft === true && (item["@odata.type"] ?? "#microsoft.graph.message") === "#microsoft.graph.message",
    pinsVersion: false,
    code: "not_a_draft",
    message: "only a draft may be changed or sent",
  },
  soloEvent: {
    at: (id: string) => `/v1.0/me/calendar/events/${id}`,
    select: "isOrganizer,attendees,type",
    passes: (item: Record<string, unknown>) =>
      item.isOrganizer === true &&
      Array.isArray(item.attendees) &&
      item.attendees.length === 0 &&
      item.type === "singleInstance" &&
      typeof item["@odata.etag"] === "string" &&
      item["@odata.etag"] !== "" &&
      item["@odata.etag"] !== "*",
    pinsVersion: true,
    code: "not_a_solo_event",
    message: "only a one-off event the person organises with no attendees may be changed",
  },
} as const;

const onlyKeys = (value: unknown, allowed: ReadonlySet<string>): boolean =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  Object.keys(value).every((key) => allowed.has(key));

function fieldAllowed(name: string, value: unknown): boolean {
  if (name === "subject" || name === "comment") return typeof value === "string";
  if (name === "body") return onlyKeys(value, ITEM_BODY_KEYS);
  if (name === "start" || name === "end")
    return onlyKeys(value, TIME_KEYS) && Object.values(value as object).every((v) => typeof v === "string");
  if (name === "location")
    return (
      onlyKeys(value, new Set(["displayName"])) && typeof (value as { displayName?: unknown }).displayName === "string"
    );
  if (name === "isAllDay" || name === "isReminderOn") return typeof value === "boolean";
  if (name === "reminderMinutesBeforeStart")
    return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 40320;
  if (name === "showAs") return typeof value === "string" && SHOW_AS.has(value);
  if (name === "sensitivity") return typeof value === "string" && SENSITIVITY.has(value);
  if (name === "toRecipients" || name === "ccRecipients")
    return (
      Array.isArray(value) &&
      value.every(
        (r) =>
          onlyKeys(r, new Set(["emailAddress"])) &&
          onlyKeys((r as { emailAddress: unknown }).emailAddress, RECIPIENT_KEYS),
      )
    );
  return false;
}

function checkedBody(raw: unknown, fields: readonly string[] | undefined): { body?: string } | null {
  if (raw === undefined) return {};
  if (!fields || typeof raw !== "string") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
  if (!Object.entries(parsed).every(([name, value]) => fields.includes(name) && fieldAllowed(name, value))) return null;
  return { body: JSON.stringify(parsed) };
}
const READ_PREFERENCE = /^outlook\.(body-content-type="(text|html)"|timezone="[A-Za-z0-9 _/+-]{1,64}")$/;

export async function brokerMailCall(opts: {
  claims: CapabilityClaims;
  body: MailBrokerRequest;
  tokens: MailTokens;
  fetchImpl: BrokerFetch;
  audit: (e: {
    principalId: string;
    action: string;
    resource: string;
    scopeLabel: string;
    status: string;
    detail: string;
  }) => void;
}): Promise<BrokerResult> {
  const { claims, body, tokens, fetchImpl } = opts;
  const method = (typeof body.method === "string" ? body.method : "GET").toUpperCase();
  const rawUrl = typeof body.url === "string" ? body.url : "";
  const host = claims.mail?.host ?? "";
  const record = (status: string, detail: string): void =>
    opts.audit({
      principalId: claims.actorId,
      action: "mail.broker",
      resource: host || "(none)",
      scopeLabel: claims.scopeId,
      status,
      detail,
    });
  const deny = (httpStatus: number, code: string, message: string, path = ""): BrokerResult => {
    record("denied", `${code} ${method} ${path}`.trim());
    return { status: httpStatus, json: { error: code, message } };
  };

  if (!claims.mail || claims.scopeId !== personalScope(claims.actorId))
    return deny(403, "not_entitled", "this session holds no mail account of its own");
  const routes = mailBrokerRoutes(host);
  if (!routes) return deny(403, "not_brokered", "mail on this host is not reached through the broker");
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return deny(400, "bad_url", "url is not a valid absolute URL");
  }
  if (parsed.protocol !== "https:" || parsed.hostname.toLowerCase() !== host || parsed.port)
    return deny(403, "host_not_allowed", "url host is not the mail account's host", parsed.pathname);
  const route = brokerPathAllowed(parsed.pathname)
    ? routes.find((r) => r.method === method && r.path.test(parsed.pathname))
    : undefined;
  if (!route)
    return deny(
      403,
      "not_allowed",
      "mail may only be read, drafted, and sent as a draft here, and the calendar only read and given events without attendees",
      parsed.pathname,
    );
  if (route.livePersonOnly && (!carriesPersonAuthority(claims) || claims.origin !== "conversation"))
    return deny(403, "not_live", "mail is sent only from a conversation with a person", parsed.pathname);
  const sent = checkedBody(body.body, route.fields);
  if (!sent)
    return deny(403, "field_not_allowed", "this call may carry only the fields allowed for it", parsed.pathname);
  const target = method === "GET" ? parsed.toString() : `https://${host}${parsed.pathname}`;

  const token = await tokens.connectorAccessToken(host, claims.actorId, claims.mail.accountType);
  if (!token) return deny(409, "not_connected", "the mail account is not connected", parsed.pathname);
  const headers: Record<string, string> = {
    authorization: `Bearer ${token}`,
    accept: "application/json",
    "content-type": "application/json",
  };
  if (method === "GET" && typeof body.prefer === "string" && READ_PREFERENCE.test(body.prefer))
    headers.prefer = body.prefer;

  let pinned: string | undefined;
  if (route.precheck) {
    const precheck = PRECHECKS[route.precheck];
    const item = precheck.at(route.path.exec(parsed.pathname)?.[1] ?? "");
    const check = await relayToUpstream(
      fetchImpl,
      `https://${host}${item}?$select=${precheck.select}`,
      { method: "GET", headers },
      "the mail host could not be reached",
      token,
    );
    if (check.outcome !== "ok") {
      record("error", check.upstreamStatus === null ? `GET ${item}` : `GET ${item} ${check.upstreamStatus}`);
      return check.result;
    }
    if (check.upstreamStatus !== 200)
      return deny(403, precheck.code, precheck.message, `${parsed.pathname} upstream ${check.upstreamStatus}`);
    let found: unknown;
    try {
      found = JSON.parse((check.result.json as { body: string }).body);
    } catch {
      found = undefined;
    }
    if (typeof found !== "object" || found === null) {
      record("error", `GET ${item} unreadable`);
      return {
        status: 502,
        json: { error: "upstream_unreadable", message: "the mail host's answer could not be read" },
      };
    }
    const answer = found as Record<string, unknown>;
    if (!precheck.passes(answer)) return deny(403, precheck.code, precheck.message, parsed.pathname);
    if (precheck.pinsVersion) pinned = answer["@odata.etag"] as string;
  }
  const relay = await relayToUpstream(
    fetchImpl,
    target,
    { method, headers: pinned ? { ...headers, "if-match": pinned } : headers, ...sent },
    "the mail host could not be reached",
    token,
  );
  record(
    relay.outcome,
    relay.upstreamStatus === null
      ? `${method} ${parsed.pathname}`
      : `${method} ${parsed.pathname} ${relay.upstreamStatus}`,
  );
  return relay.result;
}
