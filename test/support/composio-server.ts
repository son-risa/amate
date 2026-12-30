import { after, before } from "node:test";
import { randomUUID } from "node:crypto";
import { createServer } from "../../src/api/server.ts";
import { composioUserId } from "../../src/api/routes/composio.ts";
import {
  CAPABILITY_TTL_MS,
  CONTROL_PLANE_AUD,
  mintCapabilityToken,
  type CapabilityClaims,
} from "../../src/auth/capability-token.ts";
import { orgId } from "../../src/config.ts";
import { personalScope } from "../../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./build-app.ts";
import { portalSigner } from "./browser-session.ts";
import { close, listen } from "./http-server.ts";
import { testConfig } from "./test-config.ts";
import { testTenant } from "./test-tenant.ts";

export type Json = Record<string, any>;
export type Call = { method: string; path: string; query: URLSearchParams; key: string | null; body: Json };

const SECRET = "composio-entrances-source".repeat(3);
const CAPABILITY_SECRET = "composio-entrances-agent".repeat(3);
const IDENTITY_SECRET = "composio-entrances-person".repeat(3);
const COMPOSIO = "https://backend.composio.dev/api/v3.1";

export function composioServer(respond: (call: Call) => unknown) {
  const asked: Call[] = [];
  const network = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const href = input instanceof Request ? input.url : String(input);
    if (!href.startsWith(`${COMPOSIO}/`)) return network(input, init);
    const url = new URL(href);
    const call = {
      method: init?.method ?? "GET",
      path: url.pathname.slice(new URL(COMPOSIO).pathname.length),
      query: url.searchParams,
      key: new Headers(init?.headers).get("x-api-key"),
      body: init?.body ? JSON.parse(String(init.body)) : {},
    };
    asked.push(call);
    const answer = await respond(call);
    return answer instanceof Response ? answer : Response.json(answer);
  };

  const config = testConfig({ signingSecret: SECRET });
  const built = stopAtEnd(buildApp(config, { canClaimRuns: () => false }));
  const server = createServer(built.app, {
    ...testCore(built),
    portalUrl: "https://qm.example",
    signingSecret: SECRET,
    capabilitySecret: CAPABILITY_SECRET,
    portalIdentitySecret: IDENTITY_SECRET,
  });
  const sign = portalSigner(SECRET, IDENTITY_SECRET);
  let base = "";

  before(async () => {
    base = await listen(server);
  });

  after(async () => {
    await close(server);
  });

  async function send(method: string, path: string, headers: Record<string, string>, body?: unknown) {
    const res = await fetch(`${base}${path}`, {
      method,
      headers: { "content-type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await res.text();
    return { status: res.status, text, json: JSON.parse(text) as Json };
  }

  function browser(person: string | null, method: string, path: string, body?: Json, imp?: string) {
    const raw = body && JSON.stringify(body);
    const { target, headers } = sign(person, method, path, raw, imp ? { imp } : undefined);
    return send(method, target, headers, body);
  }

  async function agent(person: string, claims: Partial<CapabilityClaims> = {}) {
    const scope = personalScope(person);
    const actor = { id: person, type: "internal" as const };
    const session = await built.sessions.getOrCreateByThread(`web:${person}:${randomUUID()}`, "dm", scope);
    const conversation = { kind: "dm" as const, threadRef: session.threadRef, audience: [actor] };
    const request = { surface: "web", actor, conversation, origin: { kind: "human" as const }, text: "do it" };
    const { run } = await built.runs.enqueue({ sessionId: session.threadRef, request });
    const claimed = (await built.runs.claimById(run.id, "composio-entrances", 600_000))!;
    const token = await mintCapabilityToken(
      {
        actorId: person,
        scopeId: scope,
        audienceScopeId: scope,
        aud: CONTROL_PLANE_AUD,
        sessionId: session.id,
        threadRef: session.threadRef,
        runId: run.id,
        runAttempt: claimed.attempts,
        runLeaseToken: claimed.leaseToken!,
        internalAudience: true,
        personAuthority: true,
        ownerConnections: true,
        exp: Date.now() + CAPABILITY_TTL_MS,
        ...claims,
      },
      CAPABILITY_SECRET,
    );
    return {
      token,
      sessionId: session.id,
      runId: run.id,
      send: (method: string, path: string, body?: Json) => send(method, path, { "x-agent-capability": token }, body),
      finish: () => built.runs.complete(run.id, claimed.leaseToken!, { status: "ok" }),
    };
  }

  async function noKeys(person: string) {
    for (const held of await built.keychain!.listByOwner(person)) await built.keychain!.remove(person, held.id);
  }

  const saveKey = (ownerId: string, service = "composio") =>
    built.keychain!.save({ ownerId, service, envKey: "COMPOSIO_API_KEY", secret: `${service}-key-${ownerId}` });

  async function ownKey(person: string) {
    await noKeys(person);
    await saveKey(person);
  }

  const userOf = (person: string) => composioUserId(orgId(), person);
  const account = (id: string, toolkit: string, patch: Json = {}) => ({
    id,
    user_id: userOf("alice"),
    status: "ACTIVE",
    toolkit: { slug: toolkit },
    ...patch,
  });
  const methods = () => asked.map((call) => call.method);
  const outcome = (answer: { status: number; json: Json }) => [answer.status, answer.json.error];

  async function auditMark() {
    const seen = (await built.auditLog.events(testTenant)).length;
    return async (prefix: string) => {
      const now = await built.auditLog.events(testTenant);
      return now
        .slice(seen)
        .filter((event) => event.action.startsWith(prefix))
        .map((event) => `${event.action} ${event.resource}`);
    };
  }

  return {
    asked,
    built,
    config,
    secret: SECRET,
    url: () => base,
    browser,
    agent,
    noKeys,
    saveKey,
    ownKey,
    userOf,
    account,
    methods,
    outcome,
    auditMark,
  };
}
