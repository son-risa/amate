import assert from "node:assert/strict";
import { test } from "node:test";
import { ensureSentChat, loopItemRoutes } from "../src/api/routes/loop-items.ts";
import { findRoute, run, type ApiCtx } from "../src/api/routes/route.ts";
import { createLoopStore } from "../src/loops/loop-store.ts";
import { createLoopItemLedger } from "../src/loops/item-ledger.ts";
import { createLoopOutputStore } from "../src/loops/output-store.ts";
import { createNoopAdvisoryLock } from "../src/persistence/advisory-lock.ts";
import { testMap } from "./support/test-database.ts";
import { testTenant } from "./support/test-tenant.ts";
import { personalScope } from "../src/types.ts";

type SentChatReply = {
  error?: string;
  item?: { id: string; loopId: string; state?: string; proposal?: { at: number } };
};

function sentChat(
  body: Record<string, unknown>,
  connectorAccessToken = async (host: string, _owner: string, _accountType?: string): Promise<string | null> =>
    host === "graph.microsoft.com" ? "token" : null,
  enabled = async (_flag: string, _scope: string) => true,
) {
  const store = createLoopStore(testMap());
  const items = createLoopItemLedger(testMap());
  const seen: { status: number; response?: SentChatReply } = { status: 0 };
  const ctx = {
    actor: { p: "info@example.co.jp" },
    url: new URL("http://localhost/"),
    body,
    tenant: testTenant,
    deps: {
      loops: { lock: createNoopAdvisoryLock(), store, items, outputs: createLoopOutputStore(testMap()) },
      keychain: { connectorAccessToken },
      featureFlags: { enabled },
      auditLog: { record() {} },
    },
    app: {
      membershipControlsScope: async () => false,
      samePerson: async (a: string, b: string) => a === b,
      managesScope: async () => false,
    },
    res: {
      setHeader() {},
      getHeader() {},
      writeHead(code: number) {
        seen.status = code;
      },
      end(data: string) {
        seen.response = JSON.parse(data);
      },
    },
  } as unknown as ApiCtx;
  return { ctx, store, items, seen };
}

test("a sent Outlook email opens a chat on the Outlook loop and its reply goes out once through Graph", async () => {
  let outlookConnected = false;
  const { ctx, store, items, seen } = sentChat(
    {
      provider: "outlook",
      threadId: "conv-1",
      messageId: "sent-1",
      subject: "Plan",
      from: "Info <info@example.co.jp>",
      to: "bob@example.com, casey@example.com",
      text: "Original sent message",
      accountType: "company",
    },
    async (host, _owner, accountType) =>
      outlookConnected && host === "graph.microsoft.com" ? `${accountType ?? "default"}-token` : null,
  );
  await ensureSentChat(ctx);
  assert.equal(seen.status, 409);
  assert.equal((await store.list()).filter((loop) => loop.sources?.includes("outlook")).length, 0);
  outlookConnected = true;
  await ensureSentChat(ctx);
  assert.equal(seen.status, 200);
  const { id, loopId } = seen.response!.item!;
  const stored = (await items.get(id))!;
  assert.equal(stored.source, "outlook");
  assert.deepEqual((await store.get(loopId))!.sources, ["outlook"]);
  assert.deepEqual(stored.sourcePayload!.outlook, {
    conversationId: "conv-1",
    accountType: "company",
    messageId: "sent-1",
    subject: "Plan",
    to: ["bob@example.com, casey@example.com"],
    cc: [],
  });
  assert.equal(stored.sourcePayload!.gmail, undefined);
  ctx.body = { ...(ctx.body as object), provider: "yahoo" };
  await ensureSentChat(ctx);
  assert.equal(seen.status, 400);
  ctx.body = { ...(ctx.body as object), provider: "outlook" };
  await ensureSentChat(ctx);
  assert.equal(seen.response!.item!.id, id);
  const found = findRoute(loopItemRoutes, "POST", `/v1/loops/${loopId}/items/${id}/action`)!;
  const action = async (kind: string, args = {}) => {
    ctx.body = { kind, args };
    await run(found.route, found.params, ctx);
  };
  const draft = { to: ["bob@example.com"], cc: [], subject: "Plan", body: "Following up" };
  await action("edit", { proposal: draft });
  assert.equal(seen.status, 200);
  const savedAt = seen.response!.item!.proposal!.at;
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = new URL(String(input));
    calls.push(`${init?.method ?? "GET"} ${url.pathname}`);
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer company-token");
    if (url.pathname === "/v1.0/me/messages/sent-1") return Response.json({ conversationId: "conv-1" });
    if (url.pathname.endsWith("/createReply")) return Response.json({ id: "reply-1" });
    if (init?.method === "PATCH") {
      const patch = JSON.parse(String(init.body));
      assert.deepEqual(patch.toRecipients, [{ emailAddress: { address: "bob@example.com" } }]);
      assert.equal(patch.body.content, "Following up");
    }
    return new Response(null, { status: 202 });
  };
  try {
    await action("send", { proposal: draft, expectedProposalAt: savedAt });
    assert.equal(seen.status, 200);
    await action("send", { proposal: draft, expectedProposalAt: savedAt });
    assert.equal(seen.status, 409);
  } finally {
    globalThis.fetch = originalFetch;
  }
  assert.deepEqual(calls, [
    "GET /v1.0/me/messages/sent-1",
    "POST /v1.0/me/messages/sent-1/createReply",
    "PATCH /v1.0/me/messages/reply-1",
    "POST /v1.0/me/messages/reply-1/send",
  ]);
});

test("a conversation opened from sent mail is never closed as replied, on any path, and opening it again reopens one that was closed", async () => {
  const { ctx, items, seen } = sentChat({
    provider: "outlook",
    threadId: "conv-1",
    messageId: "sent-1",
    subject: "Plan",
    from: "Info <info@example.co.jp>",
    to: "bob@example.com",
    text: "Original sent message",
    accountType: "company",
  });
  await ensureSentChat(ctx);
  assert.equal(seen.status, 200);
  const { id, loopId } = seen.response!.item!;
  const opened = ctx.body;
  (ctx as { capability?: unknown }).capability = {
    actorId: "info@example.co.jp",
    privateScope: true,
    scopeId: personalScope("info@example.co.jp"),
    exp: 0,
  };
  ctx.body = { kind: "replied", args: { text: "Original sent message", sourceAt: 2 } };
  const action = findRoute(loopItemRoutes, "POST", `/v1/loops/${loopId}/items/${id}/action`)!;
  await run(action.route, action.params, ctx);
  assert.equal(seen.status, 403);
  assert.equal((await items.get(id))!.actionKind, undefined);

  delete (ctx as { capability?: unknown }).capability;
  assert.equal(await items.recordAction(id, { kind: "replied", outcome: "dismissed" }), null);
  assert.equal((await items.get(id))!.status, "ready");
  await items.recordAction(id, { kind: "dismiss", outcome: "dismissed" });
  assert.equal((await items.get(id))!.actionKind, "dismiss");
  ctx.body = opened;
  await ensureSentChat(ctx);
  assert.equal(seen.status, 200);
  const reopened = (await items.get(id))!;
  assert.equal(reopened.actionKind, undefined);
  assert.equal(reopened.status, "ready");
});

test("a Gmail conversation opened from sent mail stays open when the verdict sees the person's own reply last", async () => {
  const items = createLoopItemLedger(testMap());
  await items.ingest([
    {
      loopId: "inbox",
      dedupeKey: "sent-chat:t1",
      source: "gmail",
      summary: "Plan",
      proposal: { data: { body: "" }, by: "human" },
      sourcePayload: { title: "Plan", gmail: { threadId: "t1", accountType: "default" }, sentChat: true } as never,
    },
  ]);
  const item = (await items.byLoop("inbox"))[0]!;
  const after = (await items.recordVerdict(item.id, {
    verdict: { state: "resolved", reason: "the person replied", waitingTs: null, lastSeenTs: "5000", at: 5 },
    sourcePayload: { title: "Plan", gmail: { threadId: "t1", accountType: "default" } } as never,
    sourceAt: 5_000,
    replied: "my sent",
  }))!;
  assert.equal(after.status, item.status);
  assert.equal(after.actionKind, undefined);
  assert.equal((after.sourcePayload as { sentChat?: boolean }).sentChat, true);
});

test("a chat on sent mail is refused while the person's inbox loops are off, and opens no inbox loop", async () => {
  let inboxLoopsOn = false;
  const { ctx, store, seen } = sentChat(
    { provider: "outlook", threadId: "conv-1", messageId: "sent-1", subject: "Plan", text: "Sent" },
    undefined,
    async (flag, scope) =>
      flag === "inbox_loops" && scope === personalScope("info@example.co.jp") ? inboxLoopsOn : !inboxLoopsOn,
  );
  const route = findRoute(loopItemRoutes, "POST", "/v1/loops/inbox/sent-chat")!;
  await run(route.route, route.params, ctx);
  assert.equal(seen.status, 403);
  assert.deepEqual(
    { ...seen.response },
    { error: "feature_disabled", message: "This feature is turned off. Ask an administrator to turn it on." },
  );
  assert.deepEqual(await store.list(), []);
  inboxLoopsOn = true;
  await run(route.route, route.params, ctx);
  assert.equal(seen.status, 200);
  assert.ok(seen.response?.item?.id);
});
