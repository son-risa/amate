import assert from "node:assert/strict";
import { test } from "node:test";
import type { LoopItem } from "../src/loops/types.ts";
import { GmailApiError } from "../src/connectors/gmail-api.ts";
import { getSentEmail, listSentEmails } from "../src/connectors/gmail-sent.ts";
import { getOutlookSentEmail, listOutlookSentEmails, OutlookReadError } from "../src/connectors/outlook-sent.ts";
import { gmailAdapter } from "../src/loops/sources/gmail.ts";
import { createGmailPushClient } from "../src/loops/gmail-push.ts";
import { outlookAdapter } from "../src/loops/sources/outlook.ts";

function spy(answer: (url: URL, init: RequestInit) => Response) {
  const calls: { url: URL; redirect: RequestInit["redirect"] }[] = [];
  const fetchImpl = (async (input: Parameters<typeof fetch>[0], init: RequestInit = {}) => {
    const url = new URL(String(input));
    calls.push({ url, redirect: init.redirect });
    return answer(url, init);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const tokens = { connectorAccessToken: async () => "token" };

function item(source: string, payload: Record<string, unknown>, proposal: Record<string, unknown>): LoopItem {
  return {
    id: "i1",
    loopId: "l1",
    sourceKey: "k1",
    source,
    sourcePayload: { source, ...payload },
    status: "ready",
    attempts: 0,
    runIds: [],
    outputIds: [],
    createdAt: 1,
    updatedAt: 1,
    proposal: { data: proposal, by: "agent", at: 1 },
  };
}

test("a stored id that is a dot segment never reaches a provider, because the URL would resolve to another resource", async () => {
  for (const id of [".", ".."]) {
    const graph = spy(() => Response.json({}));
    const reply = await outlookAdapter.act(
      { owner: "alice", tokens, fetchImpl: graph.fetchImpl },
      item(
        "outlook",
        { outlook: { conversationId: "c1", messageId: id, to: ["ada@example.com"] } },
        { body: "Thanks" },
      ),
      "send",
      {},
    );
    assert.equal(reply.ok, false);
    assert.deepEqual(graph.calls, []);
    await assert.rejects(getOutlookSentEmail("token", id, graph.fetchImpl), OutlookReadError);
    await assert.rejects(getSentEmail("token", id, graph.fetchImpl), GmailApiError);
    assert.deepEqual(graph.calls, []);
  }
});

test("a reply draft id from Graph that is a dot segment stops the send before the draft is filled", async () => {
  const graph = spy((url, init) =>
    init.method === "POST" && url.pathname.endsWith("/createReply")
      ? Response.json({ id: ".." }, { status: 201 })
      : Response.json({ conversationId: "c1" }),
  );
  const result = await outlookAdapter.act(
    { owner: "alice", tokens, fetchImpl: graph.fetchImpl },
    item("outlook", { outlook: { conversationId: "c1", messageId: "m1", to: ["ada@example.com"] } }, { body: "Hi" }),
    "send",
    {},
  );
  assert.equal(result.ok, false);
  assert.deepEqual(
    graph.calls.map(({ url }) => url.pathname),
    ["/v1.0/me/messages/m1", "/v1.0/me/messages/m1/createReply"],
  );
});

test("every mail call refuses to follow a redirect, so what is checked is what was asked for", async () => {
  const graph = spy((url, init) => {
    if (url.pathname.endsWith("/createReply")) return Response.json({ id: "r1" }, { status: 201 });
    if (init.method === "POST" || init.method === "PATCH") return new Response(null, { status: 202 });
    if (url.pathname.includes("mailFolders")) return Response.json({ id: "sent" });
    if (url.pathname.endsWith("/me")) return Response.json({ mail: "alice@example.com" });
    if (url.pathname.includes("/messages/m1"))
      return Response.json({
        conversationId: "c1",
        parentFolderId: "sent",
        id: "m1",
        labelIds: ["SENT"],
      });
    return Response.json({ value: [], messages: [] });
  });
  const deps = { owner: "alice", tokens, fetchImpl: graph.fetchImpl };
  await outlookAdapter.act(
    deps,
    item("outlook", { outlook: { conversationId: "c1", messageId: "m1", to: ["ada@example.com"] } }, { body: "Hi" }),
    "send",
    {},
  );
  await gmailAdapter.act(
    deps,
    item("gmail", { gmail: { threadId: "t1", rfcMessageId: "<m1@mail>", to: ["ada@example.com"] } }, { body: "Hi" }),
    "send",
    {},
  );
  await listOutlookSentEmails("token", undefined, graph.fetchImpl).catch(() => undefined);
  await getOutlookSentEmail("token", "m1", graph.fetchImpl).catch(() => undefined);
  await listSentEmails("token", undefined, graph.fetchImpl).catch(() => undefined);
  await getSentEmail("token", "m1", graph.fetchImpl).catch(() => undefined);
  const hosts = new Set(graph.calls.map(({ url }) => url.host));
  assert.deepEqual([...hosts].sort(), ["gmail.googleapis.com", "graph.microsoft.com"]);
  assert.ok(graph.calls.length >= 9, String(graph.calls.length));
  assert.deepEqual(
    graph.calls.filter(({ redirect }) => redirect !== "error").map(({ url }) => url.pathname),
    [],
  );
});

test("a message id from Gmail that is a dot segment is skipped, so the list and the push read only the messages they name", async () => {
  const raw: string[] = [];
  const gmail = spy((url) => {
    if (url.pathname.endsWith("/profile")) return Response.json({ emailAddress: "alice@example.com", historyId: "2" });
    if (url.pathname.endsWith("/history"))
      return Response.json({
        historyId: "2",
        history: [{ messagesAdded: [{ message: { id: ".." } }, { message: { id: "m1" } }] }],
      });
    if (url.pathname.endsWith("/messages") && !url.search.includes("format"))
      return Response.json({ messages: [{ id: "." }, { id: "m1" }] });
    return Response.json({
      id: "m1",
      threadId: "t1",
      internalDate: "1",
      labelIds: ["INBOX", "SENT"],
      payload: { headers: [] },
    });
  });
  const fetchImpl = (async (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
    raw.push(String(input));
    return gmail.fetchImpl(input, init);
  }) as typeof fetch;
  await listSentEmails("token", undefined, fetchImpl);
  const push = createGmailPushClient(
    { connectorAccessToken: async () => "token" },
    { topic: "t", audience: "a", serviceAccount: "s" },
    fetchImpl,
  );
  await push.changes(
    "alice",
    "loop",
    { email: "alice@example.com", historyId: "1", expiresAt: 1 },
    async () => undefined,
  );
  const messageReads = raw
    .filter((url) => /\/messages\/[^?]/.test(url))
    .map((url) => url.split("/messages/")[1]!.split("?")[0]);
  assert.ok(messageReads.length >= 2, String(messageReads));
  assert.deepEqual([...new Set(messageReads)], ["m1"]);
});
