import assert from "node:assert/strict";
import { test } from "node:test";
import type { LoopItem } from "../src/loops/types.ts";
import type { ConnectorTokenSource } from "../src/loops/sources/adapter.ts";
import { outlookAdapter } from "../src/loops/sources/outlook.ts";
import { adapterForItem, sourceAdapter } from "../src/loops/sources/index.ts";
import { ensureInboxLoops } from "../src/loops/inbox-loop.ts";
import { createLoopStore } from "../src/loops/loop-store.ts";
import { testMap } from "./support/test-database.ts";

const RAW = {
  source: "outlook",
  sourceKey: "conv-1",
  title: "Quote",
  from: "Ada",
  fromDetail: "ada@example.com",
  snippet: "Can you send the quote by Friday?",
  receivedAt: 1700000000000,
  externalUrl: "https://outlook.office.com/mail/id/m1",
  images: ["https://tracker.example/pixel.png"],
  context: [{ author: "Ada", text: "earlier", images: ["https://tracker.example/a.png"] }],
  outlook: { conversationId: "conv-1", messageId: "m1", subject: "Quote", to: ["ada@example.com"] },
  draft: { body: "Yes, by Friday." },
};

function itemOf(raw: Record<string, unknown>, proposal?: Record<string, unknown>): LoopItem {
  const parsed = outlookAdapter.parse(raw);
  assert.ok(!("error" in parsed), JSON.stringify(parsed));
  return {
    id: "i1",
    loopId: "l1",
    sourceKey: parsed.dedupeKey,
    source: "outlook",
    sourcePayload: parsed.sourcePayload,
    sourceAt: parsed.sourceAt,
    status: "ready",
    attempts: 0,
    runIds: [],
    outputIds: [],
    createdAt: 1,
    updatedAt: 1,
    proposal: { data: proposal ?? (parsed.proposal?.data as Record<string, unknown>), by: "agent", at: 1 },
  };
}

function tokens(token: string | null): ConnectorTokenSource {
  return {
    connectorAccessToken: async (host, _principal, accountType) =>
      host === "graph.microsoft.com" && accountType === "personal" ? token : null,
  };
}

function graphSpy(sendStatus = 202, conversationId = "conv-1") {
  const calls: Array<{ url: string; method?: string; auth?: string; body: Record<string, unknown> }> = [];
  const lookups: string[] = [];
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    if (init?.method === "GET") {
      lookups.push(url);
      return Response.json({ conversationId });
    }
    calls.push({
      url,
      method: init?.method,
      auth: (init?.headers as Record<string, string>)?.authorization,
      body: JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>,
    });
    if (url.endsWith("/createReply")) return Response.json({ id: "r1" }, { status: 201 });
    if (url.endsWith("/send")) return new Response(sendStatus === 202 ? null : "denied", { status: sendStatus });
    return Response.json({});
  }) as unknown as typeof fetch;
  return { calls, lookups, fetchImpl };
}

test("an Outlook item is recognised by its source and reaches mail through Microsoft Graph", () => {
  assert.equal(sourceAdapter("outlook")?.host, "graph.microsoft.com");
  assert.equal(adapterForItem(itemOf(RAW))?.id, "outlook");
  assert.deepEqual(outlookAdapter.actions, ["send"]);
});

test("an Outlook item keeps the conversation and drops remote images and links off Outlook", () => {
  const payload = itemOf(RAW).sourcePayload!;
  assert.deepEqual(payload.outlook, RAW.outlook);
  assert.equal(payload.externalUrl, RAW.externalUrl);
  assert.equal("images" in payload, false);
  assert.deepEqual(payload.context, [{ author: "Ada", text: "earlier" }]);
  const elsewhere = itemOf({ ...RAW, externalUrl: "https://evil.example/mail" }).sourcePayload!;
  assert.equal("externalUrl" in elsewhere, false);
  assert.ok(outlookAdapter.matchesEvent(itemOf(RAW), "conv-1"));
  assert.ok(!outlookAdapter.matchesEvent(itemOf(RAW), "conv-2"));
});

test("an Outlook item needs its source key and conversation id", () => {
  assert.deepEqual(outlookAdapter.parse({ ...RAW, sourceKey: undefined }), { error: "sourceKey required" });
  assert.deepEqual(outlookAdapter.parse({ ...RAW, outlook: { messageId: "m1" } }), {
    error: "outlook items need outlook.conversationId",
  });
});

test("send replies to the waiting message in its own words only, as the connected person", async () => {
  const graph = graphSpy();
  const out = await outlookAdapter.act(
    { owner: "info", tokens: tokens("tok"), fetchImpl: graph.fetchImpl },
    itemOf(RAW),
    "send",
    {},
  );
  assert.deepEqual(out, { ok: true, result: "Yes, by Friday." });
  assert.deepEqual(graph.lookups, ["https://graph.microsoft.com/v1.0/me/messages/m1?$select=conversationId"]);
  assert.deepEqual(
    graph.calls.map((c) => [c.method, c.url]),
    [
      ["POST", "https://graph.microsoft.com/v1.0/me/messages/m1/createReply"],
      ["PATCH", "https://graph.microsoft.com/v1.0/me/messages/r1"],
      ["POST", "https://graph.microsoft.com/v1.0/me/messages/r1/send"],
    ],
  );
  assert.ok(graph.calls.every((c) => c.auth === "Bearer tok"));
  assert.deepEqual(graph.calls[1]!.body, {
    body: { contentType: "Text", content: "Yes, by Friday." },
    toRecipients: [{ emailAddress: { address: "ada@example.com" } }],
    ccRecipients: [],
  });
});

test("send refuses a message to reply to that is not in the item's conversation, so no other mail gets quoted", async () => {
  const graph = graphSpy(202, "conv-other");
  const out = await outlookAdapter.act(
    { owner: "info", tokens: tokens("tok"), fetchImpl: graph.fetchImpl },
    itemOf(RAW),
    "send",
    {},
  );
  assert.deepEqual(out, {
    ok: false,
    reason: "bad_item",
    message: "the message to reply to is not in this conversation",
  });
  assert.equal(graph.lookups.length, 1);
  assert.equal(graph.calls.length, 0);
});

test("send uses the recipients and subject the person set on the draft, one address per recipient", async () => {
  const graph = graphSpy();
  await outlookAdapter.act({ owner: "info", tokens: tokens("tok"), fetchImpl: graph.fetchImpl }, itemOf(RAW), "send", {
    body: "Sure.",
    to: ["bob@example.com, dan@example.com"],
    cc: [],
    subject: "Quote for Friday",
  });
  assert.deepEqual(graph.calls[1]!.body, {
    body: { contentType: "Text", content: "Sure." },
    toRecipients: [{ emailAddress: { address: "bob@example.com" } }, { emailAddress: { address: "dan@example.com" } }],
    ccRecipients: [],
    subject: "Quote for Friday",
  });
});

test("send refuses a recipient that is not a plain address, so a quoted name cannot smuggle in another address", async () => {
  for (const to of [
    '"x;bob@evil.example;y" <ada@example.com>',
    "ada＠example.com，bob@evil.example",
    "Bob＜bob@evil.example＞",
    "bob@evil.example\u200B",
    "bob\u202E@example.com",
    "bob%evil.example@example.com",
    "bob!evil.example@example.com",
    "bob@[203.0.113.5]",
  ]) {
    const graph = graphSpy();
    const result = await outlookAdapter.act(
      { owner: "info", tokens: tokens("tok"), fetchImpl: graph.fetchImpl },
      itemOf(RAW),
      "send",
      { body: "Sure.", to: [to] },
    );
    assert.equal((result as { reason?: string }).reason, "bad_item", to);
    assert.equal(graph.calls.length, 0, to);
  }
});

test("send refuses without a connection, a message id, a recipient or a body, and reports Graph's refusal", async () => {
  const graph = graphSpy();
  const deps = { owner: "info", tokens: tokens("tok"), fetchImpl: graph.fetchImpl };
  const reason = async (...args: Parameters<typeof outlookAdapter.act>) =>
    ((await outlookAdapter.act(...args)) as { reason?: string }).reason;
  assert.equal(await reason({ ...deps, tokens: tokens(null) }, itemOf(RAW), "send", {}), "not_connected");
  const noMessage = itemOf({ ...RAW, outlook: { conversationId: "conv-1", to: ["ada@example.com"] } });
  assert.deepEqual(await outlookAdapter.act(deps, noMessage, "send", {}), {
    ok: false,
    reason: "bad_item",
    message: "invalid Outlook metadata",
  });
  const noRecipient = itemOf({ ...RAW, outlook: { conversationId: "conv-1", messageId: "m1" } });
  assert.equal(await reason(deps, noRecipient, "send", {}), "bad_item");
  assert.equal(await reason(deps, itemOf(RAW), "send", { body: "  " }), "bad_item");
  assert.equal(await reason(deps, itemOf(RAW), "forward", {}), "bad_item");
  assert.equal(graph.calls.length, 0);
  const refused = graphSpy(403);
  const out = await outlookAdapter.act({ ...deps, fetchImpl: refused.fetchImpl }, itemOf(RAW), "send", {});
  assert.deepEqual(out, {
    ok: false,
    reason: "upstream",
    message: "Outlook refused the send; the reply is left in Drafts (403): denied",
  });
});

test("send reports an answer cut off mid-body as Graph's failure, so the route can audit it instead of crashing", async () => {
  const graph = graphSpy();
  const cutOff = (async (url: string, init?: RequestInit) => {
    if (!url.endsWith("/createReply")) return graph.fetchImpl(url, init);
    graph.calls.push({ url, method: init?.method, body: {} });
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('{"id":"r'));
        controller.error(new Error("socket hang up"));
      },
    });
    return new Response(body, { status: 201, headers: { "content-type": "application/json" } });
  }) as unknown as typeof fetch;
  const out = await outlookAdapter.act(
    { owner: "info", tokens: tokens("tok"), fetchImpl: cutOff },
    itemOf(RAW),
    "send",
    {},
  );
  assert.deepEqual(out, {
    ok: false,
    reason: "upstream",
    message: "Outlook's answer to the reply draft could not be read (201): socket hang up",
  });
  assert.deepEqual(
    graph.calls.map((c) => c.method),
    ["POST"],
  );
});

test("the inbox makes an Outlook loop only for a person whose Microsoft account is connected", async () => {
  const store = createLoopStore(testMap());
  const none = await ensureInboxLoops(store, "ada", tokens(null));
  assert.deepEqual(
    none.map((loop) => loop.surface),
    ["inbox:gmail", "inbox:slack"],
  );
  const connected = await ensureInboxLoops(store, "ada", tokens("tok"));
  assert.deepEqual(
    connected.map((loop) => loop.surface),
    ["inbox:gmail", "inbox:slack", "inbox:outlook"],
  );
  assert.deepEqual(connected.at(-1)!.sources, ["outlook"]);
  assert.deepEqual(
    (await ensureInboxLoops(store, "ada", tokens("tok"))).map((loop) => loop.id),
    connected.map((loop) => loop.id),
  );
  assert.equal((await ensureInboxLoops(store, "ada", undefined)).length, 2);
});
