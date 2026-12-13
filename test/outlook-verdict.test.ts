import assert from "node:assert/strict";
import { test } from "node:test";
import { createLoopItemLedger, type LoopItemLedger } from "../src/loops/item-ledger.ts";
import type { Loop } from "../src/loops/types.ts";
import type { VerdictModel } from "../src/loops/verdict/verdict.ts";
import { createConversationFetcher, createSourceClients } from "../src/loops/verdict/fetch.ts";
import { createDiscoverer } from "../src/loops/verdict/discover.ts";
import { createInboxPass } from "../src/loops/verdict/pass.ts";
import { outlookAdapter } from "../src/loops/sources/outlook.ts";
import { testMap } from "./support/test-database.ts";

const OWNER = "info@example.co.jp";
const loop = { id: "outlook-loop", owner: OWNER, sources: ["outlook"] } as Loop;

const box = (address: string, name = "") => ({ emailAddress: { address, name } });

interface Mail {
  id: string;
  conversationId: string;
  from: ReturnType<typeof box>;
  at: string;
  text: string;
  to?: Array<ReturnType<typeof box>>;
  cc?: Array<ReturnType<typeof box>>;
  type?: string;
}

const graphMessage = (mail: Mail) => ({
  ...(mail.type ? { "@odata.type": mail.type } : {}),
  id: mail.id,
  conversationId: mail.conversationId,
  subject: "Quote",
  from: mail.from,
  toRecipients: mail.to ?? [box(OWNER)],
  ccRecipients: mail.cc ?? [],
  receivedDateTime: mail.at,
  uniqueBody: { contentType: "text", content: mail.text },
  webLink: `https://outlook.office.com/mail/id/${mail.id}`,
  isDraft: false,
});

function graph(mails: Mail[]) {
  const slots: Array<string | undefined> = [];
  const auth: string[] = [];
  const tokens = {
    connectorAccessToken: async (_host: string, _owner: string, slot?: string) => {
      slots.push(slot);
      return `${slot ?? "none"}-token`;
    },
  };
  const fetchImpl: typeof fetch = async (input, init) => {
    const url = new URL(String(input));
    auth.push(new Headers(init?.headers).get("authorization") ?? "");
    if (url.pathname === "/v1.0/me") return Response.json({ mail: "Info@Example.co.jp", userPrincipalName: OWNER });
    if (url.pathname === "/v1.0/me/mailFolders/inbox/messages")
      return Response.json({ value: mails.map(graphMessage) });
    if (url.pathname === "/v1.0/me/messages") {
      const conversation = /conversationId eq '([^']+)'/.exec(url.searchParams.get("$filter") ?? "")?.[1];
      return Response.json({ value: mails.filter((m) => m.conversationId === conversation).map(graphMessage) });
    }
    return Response.json({ error: { code: "ErrorItemNotFound" } }, { status: 404 });
  };
  return { slots, auth, clients: createSourceClients({ tokens, fetchImpl }) };
}

function model(decide: (prompt: string) => { state: string; reason: string; waiting_ts: string | null }) {
  const verdicts: string[] = [];
  const m: VerdictModel = {
    verdict: async (_system, prompt) => {
      verdicts.push(prompt);
      return JSON.stringify(decide(prompt));
    },
    draft: async () => JSON.stringify({ draft: "Yes, by Friday." }),
  };
  return { model: m, verdicts };
}

const ts = (iso: string) => String(Date.parse(iso));

function pass(items: LoopItemLedger, clients: ReturnType<typeof graph>["clients"], m: VerdictModel) {
  return createInboxPass({
    items,
    model: m,
    fetch: createConversationFetcher(clients),
    discover: createDiscoverer(clients),
  });
}

test("an Outlook mail waits on the owner while someone else spoke last, and closes as replied once the owner answers in Outlook", async () => {
  const mails: Mail[] = [
    {
      id: "a1",
      conversationId: "conv-1",
      from: box("ada@example.com", "Ada"),
      at: "2026-11-20T01:00:00Z",
      text: "Can you send the quote by Friday?",
      to: [box(OWNER), box("bob@example.com", "Bob")],
      cc: [box("carol@example.com")],
    },
    {
      id: "own",
      conversationId: "conv-2",
      from: box("INFO@example.co.jp"),
      at: "2026-11-20T01:10:00Z",
      text: "A note I sent",
    },
    {
      id: "invite",
      conversationId: "conv-3",
      from: box("dan@example.com"),
      at: "2026-11-20T01:20:00Z",
      text: "Weekly sync",
      type: "#microsoft.graph.eventMessageRequest",
    },
  ];
  const { clients } = graph(mails);
  const items = createLoopItemLedger(testMap());
  const { model: m, verdicts } = model((prompt) =>
    /Sent it/.test(prompt)
      ? { state: "resolved", reason: "the owner sent the quote", waiting_ts: null }
      : { state: "needs_reply", reason: "Ada asks for the quote", waiting_ts: ts("2026-11-20T01:00:00Z") },
  );

  const first = await pass(items, clients, m)(loop, { discover: true });
  assert.equal(first.discovered, 1);
  const [item] = await items.byLoop(loop.id);
  assert.equal((await items.byLoop(loop.id)).length, 1);
  assert.equal(item!.sourceKey, "conv-1");
  assert.equal(item!.source, "outlook");
  assert.equal(item!.verdict?.state, "needs_reply");
  assert.equal(item!.status, "ready");
  assert.deepEqual(item!.proposal?.data, {
    body: "Yes, by Friday.",
    to: ["ada@example.com", "bob@example.com"],
    cc: ["carol@example.com"],
  });
  assert.deepEqual(item!.sourcePayload?.outlook, {
    conversationId: "conv-1",
    subject: "Quote",
    messageId: "a1",
    to: ["ada@example.com", "bob@example.com"],
    cc: ["carol@example.com"],
  });
  assert.equal(item!.sourcePayload?.snippet, "Can you send the quote by Friday?");
  assert.equal(item!.sourcePayload?.externalUrl, "https://outlook.office.com/mail/id/a1");
  assert.match(verdicts[0]!, /Ada: Can you send the quote by Friday\?/);

  mails.push({
    id: "r1",
    conversationId: "conv-1",
    from: box("Info@Example.co.jp", "Info"),
    at: "2026-11-20T02:00:00Z",
    text: "Sent it",
    to: [box("ada@example.com")],
  });
  await pass(items, clients, m)(loop, { discover: true });
  const after = (await items.get(item!.id))!;
  assert.equal(after.verdict?.state, "resolved");
  assert.equal(after.status, "skipped");
  assert.equal(after.actionKind, "replied");
  assert.equal(after.actionResult, "Sent it");
  assert.equal(verdicts.length, 2);
});

test("Outlook items already in the ledger in the old shape are read on the next pass and get a verdict, with their own mailbox", async () => {
  const mails: Mail[] = [
    {
      id: "m1",
      conversationId: "conv-1",
      from: box("ada@example.com", "Ada"),
      at: "2026-11-20T01:00:00Z",
      text: "Can you send the quote by Friday?",
    },
    {
      id: "m2",
      conversationId: "conv-2",
      from: box("bob@example.com", "Bob"),
      at: "2026-11-20T01:00:00Z",
      text: "Thanks, all good",
    },
  ];
  const { clients, slots, auth } = graph(mails);
  const items = createLoopItemLedger(testMap());
  for (const [conversationId, draft] of [
    ["conv-1", { body: "Yes, by Friday." }],
    ["conv-2", undefined],
  ] as const) {
    const parsed = outlookAdapter.parse({
      source: "outlook",
      sourceKey: conversationId,
      title: "Quote",
      from: "Ada",
      snippet: "Can you send the quote by Friday?",
      receivedAt: 1_700_000_000_000,
      outlook: { conversationId, messageId: "old", accountType: "company", to: ["ada@example.com"] },
      ...(draft ? { draft } : {}),
    });
    assert.ok(!("error" in parsed));
    await items.ingest([
      {
        loopId: loop.id,
        dedupeKey: parsed.dedupeKey,
        source: "outlook",
        sourceAt: parsed.sourceAt,
        sourcePayload: parsed.sourcePayload,
        ...(parsed.proposal ? { proposal: { ...parsed.proposal, by: "agent" as const } } : {}),
      },
    ]);
  }
  const shipped = (await items.byLoop(loop.id)).find((row) => row.sourceKey === "conv-2")!;
  await items.recordAction(shipped.id, { kind: "send", outcome: "actioned", result: "sent earlier" });
  assert.ok((await items.byLoop(loop.id)).every((row) => row.verdict === undefined));

  const { model: m } = model((prompt) =>
    /Thanks, all good/.test(prompt)
      ? { state: "resolved", reason: "a plain thanks", waiting_ts: null }
      : { state: "needs_reply", reason: "Ada asks for the quote", waiting_ts: ts("2026-11-20T01:00:00Z") },
  );
  const summary = await pass(items, clients, m)(loop, { discover: true });
  assert.equal(summary.verdicts, 2);
  const rows = await items.byLoop(loop.id);
  assert.equal(rows.length, 2);
  const open = rows.find((row) => row.sourceKey === "conv-1")!;
  assert.equal(open.verdict?.state, "needs_reply");
  assert.equal(open.status, "ready");
  assert.equal((open.sourcePayload!.outlook as { accountType?: string }).accountType, "company");
  assert.equal((open.sourcePayload!.outlook as { messageId?: string }).messageId, "m1");
  const sent = rows.find((row) => row.sourceKey === "conv-2")!;
  assert.equal(sent.verdict?.state, "resolved");
  assert.equal(sent.status, "shipped");
  assert.ok(slots.includes("company"));
  assert.ok(auth.includes("Bearer company-token"));
});

test("an Outlook conversation opened from sent mail reads its default mailbox and does not close as replied on the owner's own message", async () => {
  const mails: Mail[] = [
    {
      id: "s1",
      conversationId: "conv-9",
      from: box(OWNER, "Info"),
      at: "2026-11-20T03:00:00Z",
      text: "Here is the quote.",
      to: [box("ada@example.com", "Ada")],
    },
  ];
  const { clients, slots } = graph(mails);
  const items = createLoopItemLedger(testMap());
  await items.ingest([
    {
      loopId: loop.id,
      dedupeKey: "sent-chat:outlook:conv-9",
      source: "outlook",
      summary: "Quote",
      proposal: { data: { body: "" }, by: "human" },
      sourcePayload: {
        title: "Quote",
        from: "Info",
        snippet: "Here is the quote.",
        outlook: {
          conversationId: "conv-9",
          accountType: "default",
          messageId: "s1",
          subject: "Quote",
          to: ["ada@example.com"],
          cc: [],
        },
        sentChat: true,
      },
    },
  ]);
  const { model: m, verdicts } = model(() => ({ state: "resolved", reason: "the owner sent it", waiting_ts: null }));
  await pass(items, clients, m)(loop, { discover: false });
  const [after] = await items.byLoop(loop.id);
  assert.equal(verdicts.length, 1);
  assert.match(verdicts[0]!, /owner.*: Here is the quote\./);
  assert.equal(after!.verdict?.state, "resolved");
  assert.notEqual(after!.status, "skipped");
  assert.equal(after!.actionKind, undefined);
  assert.equal(after!.sourcePayload?.sentChat, true);
  assert.deepEqual(slots, ["default"]);
});

test("a Graph 404 while reading an Outlook conversation is a failed read, not a gone conversation; an empty conversation is gone", async () => {
  const items = createLoopItemLedger(testMap());
  await items.ingest([
    {
      loopId: loop.id,
      dedupeKey: "conv-1",
      source: "outlook",
      sourcePayload: { title: "Email thread", outlook: { conversationId: "conv-1" } },
    },
  ]);
  const [item] = await items.byLoop(loop.id);
  const tokens = { connectorAccessToken: async () => "token" };
  const answering = (messages: Response) =>
    createConversationFetcher(
      createSourceClients({
        tokens,
        fetchImpl: async (input) =>
          new URL(String(input)).pathname === "/v1.0/me" ? Response.json({ mail: OWNER }) : messages.clone(),
      }),
    );
  const missing = answering(Response.json({ error: { code: "ErrorItemNotFound" } }, { status: 404 }));
  await assert.rejects(missing(OWNER, item!), /returned 404/);
  const empty = answering(Response.json({ value: [] }));
  assert.deepEqual(await empty(OWNER, item!), {
    kind: "skipped",
    reason: "source_gone",
    message: "The conversation is no longer available in Outlook.",
  });
});

test("an Outlook invitation stays out of the inbox, while a reply to a meeting and a cancellation notice are judged like mail", async () => {
  const mails: Mail[] = [
    {
      id: "invite",
      conversationId: "conv-invite",
      from: box("dan@example.com"),
      at: "2026-11-20T01:00:00Z",
      text: "Weekly sync",
      type: "#microsoft.graph.eventMessageRequest",
    },
    {
      id: "declined",
      conversationId: "conv-declined",
      from: box("erin@example.com", "Erin"),
      at: "2026-11-20T01:10:00Z",
      text: "Tuesday does not work. Could we do Wednesday at 3pm?",
      type: "#microsoft.graph.eventMessageResponse",
    },
    {
      id: "cancelled",
      conversationId: "conv-cancelled",
      from: box("frank@example.com", "Frank"),
      at: "2026-11-20T01:20:00Z",
      text: "The review is cancelled.",
      type: "#microsoft.graph.eventMessage",
    },
  ];
  const { clients } = graph(mails);
  const items = createLoopItemLedger(testMap());
  const { model: m } = model(() => ({ state: "needs_reply", reason: "asked to move", waiting_ts: null }));

  const result = await pass(items, clients, m)(loop, { discover: true });
  assert.equal(result.discovered, 2);
  assert.deepEqual((await items.byLoop(loop.id)).map((item) => item.sourceKey).sort(), [
    "conv-cancelled",
    "conv-declined",
  ]);
});
