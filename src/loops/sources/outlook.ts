import type { LoopItem, LoopSourcePayload } from "../types.ts";
import { errMessage } from "../../util/errors.ts";
import { isDotSegment } from "../../util/paths.ts";
import { isObj } from "../../util/objects.ts";
import { isSentChat } from "../ledger-view.ts";
import {
  accountTypeField,
  addressList,
  clip,
  clipOpt,
  draftOf,
  parseCommonFields,
  parseReplyDraft,
  tokenForAccount,
  type ConnectorTokenSource,
  type LoopSourceAdapter,
  type ParsedEntry,
  type ReplyDraft,
  type SourceActionDeps,
  type SourceAccountType,
  type SourceActionResult,
} from "./adapter.ts";
import { GRAPH_HOST, graphCall, readGraphJson } from "../../connectors/graph-api.ts";

const OUTLOOK_WEB_HOSTS: ReadonlySet<string> = new Set([
  "outlook.office.com",
  "outlook.office365.com",
  "outlook.live.com",
]);

interface OutlookMeta {
  conversationId: string;
  accountType?: SourceAccountType;
  messageId?: string;
  subject?: string;
  to?: string[];
  cc?: string[];
}

function parseOutlookMeta(v: unknown): OutlookMeta | undefined {
  if (!isObj(v)) return undefined;
  const conversationId = clip(v.conversationId, 300);
  if (!conversationId) return undefined;
  const accountType = accountTypeField(v.accountType);
  if (accountType === null) return undefined;
  const to = addressList(v.to);
  const cc = addressList(v.cc);
  if (to === null || cc === null) return undefined;
  const messageId = clipOpt(v.messageId, 300);
  if (messageId && isDotSegment(messageId)) return undefined;
  const subject = clipOpt(v.subject, 300);
  return {
    conversationId,
    ...(accountType ? { accountType } : {}),
    ...(messageId ? { messageId } : {}),
    ...(subject ? { subject } : {}),
    ...(to ? { to } : {}),
    ...(cc ? { cc } : {}),
  };
}

export function outlookWebLink(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  try {
    const url = new URL(v);
    return url.protocol === "https:" && OUTLOOK_WEB_HOSTS.has(url.hostname) ? v : undefined;
  } catch {
    return undefined;
  }
}

function metaOf(item: LoopItem): OutlookMeta | undefined {
  return parseOutlookMeta(item.sourcePayload?.outlook);
}

export function outlookConversationOf(item: LoopItem): string | undefined {
  return metaOf(item)?.conversationId;
}

export function outlookAccountOf(item: LoopItem): SourceAccountType | undefined {
  return metaOf(item)?.accountType;
}

export function outlookToken(tokens: ConnectorTokenSource, owner: string, item: LoopItem): Promise<string | null> {
  return tokenForAccount(
    tokens,
    GRAPH_HOST,
    owner,
    outlookAccountOf(item) ?? (isSentChat(item) ? "default" : undefined),
  );
}

const PLAIN_ADDRESS = /^[A-Za-z0-9._+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/;

const recipients = (addresses: string[]) => {
  const split = addresses
    .flatMap((entry) => entry.split(/[,;]/))
    .map((address) => address.trim())
    .filter(Boolean);
  return split.every((address) => PLAIN_ADDRESS.test(address))
    ? split.map((address) => ({ emailAddress: { address } }))
    : null;
};

async function refusedGraph(res: Response, what: string): Promise<SourceActionResult> {
  return {
    ok: false,
    reason: "upstream",
    message: `Outlook refused ${what} (${res.status}): ${(await res.text().catch(() => "")).slice(0, 300)}`,
  };
}

async function readGraphAnswer(
  res: Response,
  what: string,
): Promise<{ value: Record<string, unknown> } | SourceActionResult> {
  try {
    const body = await readGraphJson(res);
    if ("value" in body) return body;
    return {
      ok: false,
      reason: "upstream",
      message: `Outlook answered ${what} with something that is not JSON (${res.status}): ${body.text.slice(0, 300)}`,
    };
  } catch (e) {
    return {
      ok: false,
      reason: "upstream",
      message: `Outlook's answer to ${what} could not be read (${res.status}): ${errMessage(e)}`,
    };
  }
}

async function sendOutlook(deps: SourceActionDeps, item: LoopItem, draft: ReplyDraft): Promise<SourceActionResult> {
  const fetchImpl = deps.fetchImpl ?? fetch;
  const meta = metaOf(item);
  if (!meta?.messageId) return { ok: false, reason: "bad_item", message: "invalid Outlook metadata" };
  const token = await outlookToken(deps.tokens, deps.owner, item);
  if (!token) return { ok: false, reason: "not_connected", message: "Microsoft is not connected for this account" };
  const to = recipients(draft.to ?? meta.to ?? []);
  const cc = recipients(draft.cc ?? meta.cc ?? []);
  if (!to || !cc)
    return {
      ok: false,
      reason: "bad_item",
      message: "a recipient is not a plain address — write each as name@example.com",
    };
  if (to.length === 0)
    return { ok: false, reason: "bad_item", message: "no recipient — add a To: address to the draft" };
  const call = graphCall(fetchImpl, token);
  const waiting = `messages/${encodeURIComponent(meta.messageId)}`;
  const found = await call("GET", `${waiting}?$select=conversationId`);
  if (!found.ok) return refusedGraph(found, "to read the message");
  const foundBody = await readGraphAnswer(found, "the message");
  if (!("value" in foundBody)) return foundBody;
  if (foundBody.value.conversationId !== meta.conversationId)
    return { ok: false, reason: "bad_item", message: "the message to reply to is not in this conversation" };
  const created = await call("POST", `${waiting}/createReply`, {});
  if (!created.ok) return refusedGraph(created, "to start the reply");
  const createdBody = await readGraphAnswer(created, "the reply draft");
  if (!("value" in createdBody)) return createdBody;
  const replyId = createdBody.value.id;
  if (typeof replyId !== "string" || !replyId || isDotSegment(replyId))
    return { ok: false, reason: "upstream", message: "Outlook did not return the reply draft" };
  const reply = `messages/${encodeURIComponent(replyId)}`;
  const filled = await call("PATCH", reply, {
    body: { contentType: "Text", content: draft.body },
    toRecipients: to,
    ccRecipients: cc,
    ...(draft.subject && draft.subject !== meta.subject ? { subject: draft.subject } : {}),
  });
  if (!filled.ok) return refusedGraph(filled, "to fill the reply draft; it is left in Drafts");
  const sent = await call("POST", `${reply}/send`);
  if (!sent.ok) return refusedGraph(sent, "the send; the reply is left in Drafts");
  return { ok: true, result: draft.body };
}

export const outlookAdapter: LoopSourceAdapter = {
  id: "outlook",
  host: GRAPH_HOST,
  actions: ["send"],
  parse(raw) {
    const common = parseCommonFields(raw);
    if ("error" in common) return common;
    const dedupeKey = clip(raw.sourceKey ?? raw.dedupeKey, 300);
    if (!dedupeKey) return { error: "sourceKey required" };
    const outlook = parseOutlookMeta(raw.outlook);
    if (!outlook) return { error: "outlook items need outlook.conversationId" };
    const draft = raw.draft === undefined ? undefined : parseReplyDraft(raw.draft);
    if (draft === null) return { error: "draft needs a string body" };
    const { images: _images, externalUrl, context, ...rest } = common;
    const link = outlookWebLink(externalUrl);
    const entry: ParsedEntry = {
      dedupeKey,
      summary: common.snippet,
      sourceAt: common.receivedAt,
      sourcePayload: {
        source: "outlook",
        ...rest,
        ...(context ? { context: context.map(({ images: _drop, ...message }) => message) } : {}),
        ...(link ? { externalUrl: link } : {}),
        outlook,
      } as LoopSourcePayload,
      ...(draft ? { proposal: { data: draft as unknown as LoopSourcePayload } } : {}),
    };
    return entry;
  },
  matchesEvent(item, conversationRef) {
    return metaOf(item)?.conversationId === conversationRef;
  },
  parseProposal(raw) {
    const draft = parseReplyDraft(raw);
    return draft ? (draft as unknown as LoopSourcePayload) : null;
  },
  async act(deps, item, kind, args) {
    if (kind !== "send") return { ok: false, reason: "bad_item", message: `outlook items do not support "${kind}"` };
    const draft = args.body !== undefined ? parseReplyDraft(args) : draftOf(item);
    if (!draft || !draft.body.trim()) return { ok: false, reason: "bad_item", message: "the draft is empty" };
    try {
      return await sendOutlook(deps, item, { ...draft, body: draft.body.trim() });
    } catch (err) {
      return { ok: false, reason: "upstream", message: errMessage(err) };
    }
  },
};
