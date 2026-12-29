import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createAgentTools } from "../src/agent/agent-tools.ts";
import { reconstructMessagesFromHistory } from "../src/agent/replay.ts";
import { createServer } from "../src/api/server.ts";
import { approvalCardId } from "../src/core/approval-id.ts";
import { toolCallApprovalKey } from "../src/core/approval-id.ts";
import { isTerminal } from "../src/runs/run-store.ts";
import { personalScope, scopeId, type Conversation, type ScopeId } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { channelPair, privateRoom, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { createMockAgent, mockHeldTurns } from "./support/mock-agent.ts";
import { settle } from "./support/settle.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "group-chat-source".repeat(3);
const CAPABILITY_SECRET = "group-chat-agent".repeat(3);
const IDENTITY_SECRET = "group-chat-person".repeat(3);
const CORE = "http://core.test";

const config = testConfig({
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  apiBaseUrl: CORE,
  workers: 8,
});
const model = createMockAgent();
const built = stopAtEnd(
  buildApp(config, {
    agent: {
      ...model,
      runTurn: (turn) =>
        model.runTurn({ ...turn, input: /!(hold|declared-noted) .*/.exec(turn.input)?.[0] ?? turn.input }),
    },
  }),
);
const server = createServer(built.app, {
  ...testCore(built),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
});
const realFetch = globalThis.fetch;
let base = "";

before(async () => {
  built.runtime.start();
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  globalThis.fetch = (input, init) => realFetch(String(input).replace(CORE, base), init);
  await seedMembers(
    built.app,
    ["owner", "member", "outsider"].map((id) => testMember(id)),
  );
});

after(async () => {
  globalThis.fetch = realFetch;
  await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
});

async function browser(person: string, method: string, path: string, body?: Json) {
  const raw = body && JSON.stringify(body);
  const query = body ? "" : `${path.includes("?") ? "&" : "?"}principalId=${person}&viewer=${person}`;
  const target = withSourceAuthNonce(`${path}${query}`, SECRET);
  const identity = mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET);
  const headers = {
    ...signedHeaders(SECRET, method, target, raw),
    "content-type": "application/json",
    [PORTAL_IDENTITY_HEADER]: identity,
  };
  const res = await realFetch(`${base}${target}`, { method, headers, ...(raw ? { body: raw } : {}) });
  const text = await res.text();
  const json = (res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : {}) as Json;
  return { status: res.status, json, text };
}

const internal = (ids: string[]) => ids.map((externalId) => ({ externalId, type: "internal" as const }));

async function submit(person: string, conversation: Json, text: string) {
  const body = { surface: "web", actor: { externalId: person }, conversation, text };
  const res = await browser(person, "POST", "/v1/turns", { ...body, origin: { kind: "human" }, async: true });
  assert.equal(res.status, 202, res.text);
  return res.json.runId as string;
}

const finished = (runId: string) => settle(async () => isTerminal((await built.runs.get(runId))!.status));

async function held<R>(person: string, conversation: Json, use: (turn: NonNullable<Turn>) => Promise<R> | R) {
  const name = randomUUID();
  const runId = await submit(person, conversation, `!hold ${name}`);
  await settle(() => !!mockHeldTurns.get(name));
  try {
    return await use(mockHeldTurns.get(name)!);
  } finally {
    mockHeldTurns.release(name);
    await finished(runId);
  }
}
type Turn = ReturnType<typeof mockHeldTurns.get>;

async function privateChat() {
  const threadRef = `web:owner:${randomUUID()}`;
  const solo = { kind: "dm" as Conversation["kind"], threadRef, audience: internal(["owner"]) };
  await finished(await submit("owner", solo, "OPENING_TOPIC"));
  const { id } = (await built.sessions.getByThread(threadRef))!;
  const group = { kind: "group", channelRef: threadRef, threadRef, audience: internal(["owner", "member"]) };
  const add = () =>
    browser("owner", "POST", `/v1/sessions/${id}/participants`, {
      principalId: "owner",
      memberIds: ["member"],
      audience: ["member"],
    });
  const remove = () => browser("owner", "DELETE", `/v1/sessions/${id}/participants/member`, { principalId: "owner" });
  return { id, solo, group, add, remove };
}

async function sharedChat() {
  const chat = await privateChat();
  const added = await chat.add();
  assert.equal(added.status, 200, added.text);
  return chat;
}

const roster = (chat: Json) => (chat.members as Json[]).map((m) => [m.principalId, m.owner ?? false]);

test("PRM-68: a shared web chat with several people gets the group frame; one person alone keeps the private one", async () => {
  const chat = await privateChat();
  const frame = (person: string, conversation: Json) => held(person, conversation, (turn) => turn.systemPrompt);
  const assertPrivate = (prompt: string) => {
    assert.match(prompt, /live private 1:1 with/);
    assert.doesNotMatch(prompt, /several people|at most three short paragraphs|help it, not to lead it/);
  };
  assertPrivate(await frame("owner", chat.solo));
  assert.equal((await chat.add()).status, 200);
  for (const person of ["owner", "member"]) {
    const prompt = await frame(person, chat.group);
    assert.match(prompt, /one participant in a live conversation among several people/);
    assert.match(prompt, /put the answer or conclusion first/);
    assert.match(prompt, /then at most three short paragraphs/);
    assert.match(prompt, /you are there to help it, not to lead it/);
    assert.doesNotMatch(prompt, /private 1:1/);
  }
  assert.equal((await chat.remove()).status, 200);
  assertPrivate(await frame("owner", chat.group));
});

test("PRM-164: a shared file is usable only when everyone there may have it, and a conversation's file list stays its own", async () => {
  const [both, three] = [`C${randomUUID()}`, `C${randomUUID()}`];
  const members: Record<string, string[]> = { [both]: ["owner", "member"], [three]: ["owner", "member", "outsider"] };
  await seedChannels(
    built.app,
    Object.keys(members).map((id) => privateRoom(id, id)),
    Object.entries(members).flatMap(([id, people]) => people.map((person) => channelPair(id, person))),
  );
  const put = async (ownerScopeId: ScopeId, createdInScope: ScopeId, body: string) => {
    const name = `${randomUUID()}.txt`;
    const { artifact } = await built.files.put({
      id: randomUUID().replaceAll("-", ""),
      ownerScopeId,
      createdInScope,
      createdBy: "owner",
      name,
      path: name,
      mimetype: "text/plain",
      data: Buffer.from(body),
      direction: "in",
    });
    return artifact;
  };
  const mine = personalScope("owner");
  const shared = await put(mine, mine, "SHARED_BODY");
  const share = async (to: ScopeId) => {
    const body = { principalId: "owner", scope: to, access: "view" };
    const res = await browser("owner", "POST", `/v1/shares/file/${shared.id}`, body);
    assert.equal(res.status, 200, res.text);
  };
  await share(personalScope("member"));
  const read = (room: string) => {
    const people = internal(members[room]!);
    const conversation = { kind: "channel", channelRef: room, threadRef: `web:owner:${randomUUID()}` };
    return held("owner", { ...conversation, audience: people, publishMembers: people }, async (turn) => ({
      listed: (await turn.tools.read("shared/")).content ?? "",
      content: (await turn.tools.read(`shared/${shared.name}`)).content,
    }));
  };
  const allowed = await read(both);
  assert.equal(allowed.content, "SHARED_BODY");
  assert.ok(allowed.listed.includes(shared.name));
  const refused = await read(three);
  assert.notEqual(refused.content, "SHARED_BODY");
  assert.ok(!refused.listed.includes(shared.name));
  await share(scopeId("org", "default-org"));
  assert.equal((await read(three)).content, "SHARED_BODY");

  const [here, there] = [scopeId("channel", both), scopeId("channel", three)];
  const local = await put(here, here, "HERE");
  const elsewhere = await put(there, there, "ELSEWHERE");
  const unshared = await put(personalScope("member"), here, "UNSHARED");
  const list = (person: string, scope: ScopeId) => browser(person, "GET", `/v1/scope-resources?scope=${scope}`);
  const names = async (person: string, scope: ScopeId) => {
    const res = await list(person, scope);
    assert.equal(res.status, 200, res.text);
    const files = res.json.files as Json[];
    for (const file of files) {
      const opened = await browser(person, "GET", `/v1/files/${file.id}/content`);
      assert.equal(opened.status, 200, `${person} cannot open the listed ${file.name}: ${opened.text}`);
    }
    return files.map((file) => file.name).sort();
  };
  assert.equal((await list("member", mine)).status, 404);
  assert.deepEqual(await names("owner", mine), [shared.name]);
  assert.deepEqual(await names("owner", here), [local.name]);
  assert.deepEqual(await names("member", here), [local.name, unshared.name].sort());
  assert.deepEqual(await names("owner", there), [elsewhere.name]);
});

test("PRM-972: in a shared chat only the person who asked can have the AI withdraw their pending card", async () => {
  const chat = await sharedChat();
  const args = { to: "a@example.com" };
  const card = approvalCardId(toolCallApprovalKey("example_send", args));
  await finished(await submit("owner", chat.group, `!declared-noted ${JSON.stringify(args)}`));
  const pending = async () => {
    const res = await browser("owner", "GET", `/v1/sessions/${chat.id}/approvals`);
    assert.equal(res.status, 200, res.text);
    return (res.json.approvals as Json[]).length;
  };
  const withdrawals = async () =>
    (await built.auditLog.events(testTenant)).filter((event) => event.action === "command_approval.withdraw").length;
  const withdraw = (person: string) =>
    held(person, chat.group, async (turn) => {
      const tool = createAgentTools({ current: turn.tools }).find((t) => t.name === "withdraw_approval")!;
      const result = await tool.execute(randomUUID(), { card }, undefined, undefined, undefined as never);
      return (result.content[0] as { text: string }).text;
    });
  assert.equal(await pending(), 1);
  const earlier = await withdrawals();
  assert.equal(
    await withdraw("member"),
    `[not found] no pending approval card ${card} in this conversation; it may already be resolved.`,
  );
  assert.equal(await pending(), 1);
  assert.equal(await withdrawals(), earlier);
  assert.equal(await withdraw("owner"), "[withdrawn] example_send — the card can no longer be approved.");
  assert.equal(await pending(), 0);
  await settle(async () => (await withdrawals()) === earlier + 1);
});

test("PRM-1108: in a person's swarm another participant may inspect but cannot send, park mail, assign goals or spawn", async () => {
  const chat = await sharedChat();
  const inTurn = <R>(
    person: string,
    use: (api: (method: "GET" | "POST", body?: Json, query?: string) => any) => Promise<R>,
  ) =>
    held(person, chat.group, (turn) =>
      use((method, body, query = "") => turn.tools.selfApi!(method, `/v1/swarm${query}`, body)),
    );
  const worker = await inTurn("owner", async (api) => {
    const res = await api("POST", { action: "spawn", requestId: randomUUID(), text: "owner-work" });
    assert.equal(res.status, 202, JSON.stringify(res.body));
    return res.body.members[0].id as string;
  });
  const requests = (who: string): Json[] => {
    const send = { action: "send", audience: [worker], text: `${who}-send` };
    return [
      send,
      { ...send, text: `${who}-mail`, wake: false },
      { ...send, text: `${who}-goal`, goal: { objective: "keep going" } },
      { action: "spawn", text: `${who}-spawn` },
    ].map((body) => ({ ...body, requestId: randomUUID() }));
  };
  const ran = async (text: string) => (await built.runs.list()).filter((run) => run.request.text.includes(text)).length;
  const view = async () => {
    const res = await browser("owner", "GET", `/v1/sessions/${chat.id}/swarm`);
    assert.equal(res.status, 200, res.text);
    return res;
  };
  await settle(async () => (await view()).json.peers.some((p: Json) => p.id === worker && p.state === "ready"));
  const peers = (await view()).json.peers.length;
  await inTurn("member", async (api) => {
    for (const body of requests("member")) {
      const res = await api("POST", body);
      assert.deepEqual(
        [res.status, res.body.error],
        [400, "only the person who started this swarm can send or spawn work; its workers run as them"],
      );
    }
    const inspected = await api("GET");
    assert.equal(inspected.status, 200, JSON.stringify(inspected.body));
    assert.equal(inspected.body.peers.length, peers);
  });
  const after = await view();
  assert.equal(after.json.peers.length, peers);
  assert.equal(await ran("member-"), 0);
  await inTurn("owner", async (api) => {
    const stored = async () => {
      const res = await api("GET", undefined, "?read=1");
      assert.equal(res.status, 200, JSON.stringify(res.body));
      return (res.body.messages as Json[]).map((message) => message.actorId as string);
    };
    assert.ok(!(await stored()).includes("member"));
    for (const body of requests("owner")) {
      const res = await api("POST", body);
      assert.equal(res.status, 202, JSON.stringify(res.body));
    }
    assert.ok((await stored()).includes("owner"));
  });
  await settle(async () => (await ran("owner-spawn")) > 0);
});

test("PRM-1193: the owner adding a colleague to their solo web chat answers ok listing the owner and the colleague", async () => {
  const chat = await privateChat();
  const added = await chat.add();
  assert.equal(added.status, 200, added.text);
  assert.deepEqual(roster(added.json.chat), [
    ["owner", true],
    ["member", false],
  ]);
  const seen = await browser("member", "GET", `/v1/sessions/${chat.id}/participants`);
  assert.equal(seen.status, 200, seen.text);
  assert.deepEqual(roster(seen.json.chat), roster(added.json.chat));
});

test("PRM-1270: adding then removing leaves an added and a removed line naming both, and the model is replayed neither", async () => {
  const chat = await sharedChat();
  assert.equal((await chat.remove()).status, 200);
  const view = await browser("owner", "GET", `/v1/sessions/${chat.id}`);
  assert.equal(view.status, 200, view.text);
  const lines = (view.json.items as Json[])
    .filter((item) => item.body?.kind === "members_changed")
    .map(({ body }) => [body.action, body.by.id, body.members.map((m: Json) => m.id)]);
  assert.deepEqual(lines, [
    ["added", "owner", ["member"]],
    ["removed", "owner", ["member"]],
  ]);
  const history = await held("owner", chat.group, (turn) => turn.history);
  const unchanged = history.filter((item) => !(item.kind === "Wake" && item.body.kind === "members_changed"));
  assert.match(JSON.stringify(reconstructMessagesFromHistory(history)), /OPENING_TOPIC/);
  assert.deepEqual(reconstructMessagesFromHistory(history), reconstructMessagesFromHistory(unchanged));
});
