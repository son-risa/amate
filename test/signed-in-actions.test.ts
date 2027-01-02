import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import pg from "pg";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createServer } from "../src/api/server.ts";
import { mintCapabilityToken, CAPABILITY_TTL_MS, CONTROL_PLANE_AUD } from "../src/auth/capability-token.ts";
import { ensureDefaultInboxLoops } from "../src/loops/inbox-loop.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { browserSessionCookie, browserSessionDeps, signedPortalHeaders } from "./support/browser-session.ts";
import { channelPair, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { configureCommandRules } from "./support/command-rules.ts";
import { selectDefaultSandbox } from "./support/default-sandbox.ts";
import { liveRunClaims, liveRunStore } from "./support/live-run.ts";
import { testConfig } from "./support/test-config.ts";
import { ownerUrl } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "signed-in-actions-secret".repeat(3);
const CAPABILITY_SECRET = "signed-in-actions-agent".repeat(3);
const IDENTITY_SECRET = "signed-in-actions-person".repeat(3);
const CHANNEL = scopeId("channel", "C1");
const config = testConfig({
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  publicWebUrl: "https://qm.test",
});
const built = stopAtEnd(buildApp(config));
const server = createServer(built.app, {
  ...testCore(built),
  ...browserSessionDeps,
  runs: liveRunStore(built.runs),
  capabilitySecret: CAPABILITY_SECRET,
  signingSecret: SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
});
let base = "";

before(async () => {
  await seedMembers(built.app, [
    testMember("alice", "Alice"),
    testMember("bob", "Bob"),
    testMember("mallory", "Mallory"),
  ]);
  await seedChannels(
    built.app,
    [{ channelId: "C1", name: "launch", isPrivate: true }],
    [channelPair("C1", "alice"), channelPair("C1", "bob")],
  );
  for (const person of ["alice", "mallory"])
    await built.featureFlags.setEnabled("inbox_loops", personalScope(person), true, "test");
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.closeAllConnections();
  return new Promise<void>((resolve) => server.close(() => resolve()));
});

async function send(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  const json = res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : {};
  return { status: res.status, text, json };
}

const as = (person: string, method: string, path: string, body?: unknown) =>
  send(method, `/api${path}`, { cookie: browserSessionCookie(person), origin: "https://qm.test" }, body);

const signed = (path: string, person?: string) =>
  send("GET", path, {
    ...signedPortalHeaders(SECRET, path),
    ...(person && {
      [PORTAL_IDENTITY_HEADER]: mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET),
    }),
  });

const agentOf = async (person: string, method: string, path: string) =>
  send(method, `/v1${path}`, {
    "x-agent-capability": await mintCapabilityToken(
      {
        actorId: person,
        scopeId: personalScope(person),
        audienceScopeId: personalScope(person),
        aud: CONTROL_PLANE_AUD,
        ...liveRunClaims(person),
        sessionId: `signed-in-actions-${person}`,
        exp: Date.now() + CAPABILITY_TTL_MS,
      },
      CAPABILITY_SECRET,
    ),
  });

let loopsMade = 0;
async function loopOf(person: string) {
  const made = await as(person, "POST", "/loops", {
    name: `Triage ${++loopsMade}`,
    playbook: "Open a pull request for each alert.",
    successCondition: "Every alert has a pull request.",
    shipActions: [{ action: "open_pr", gate: "hold" }],
  });
  assert.equal(made.status, 200, made.text);
  return made.json.loop.id as string;
}

const loopStored = async (id: string) => (await built.loops.store.get(id))!;
const standingGrants = async (id: string) => (await built.loops.grants.byLoop(id)).filter((g) => !g.revokedAt);
const REFUSALS = { unauthorized: 401, forbidden: 403, not_found: 404, confirm_audience: 409, busy: 409 };
const refused = (answer: { status: number; json: Record<string, unknown> }, error: keyof typeof REFUSALS) =>
  assert.deepEqual([answer.status, answer.json.error], [REFUSALS[error], error]);

function given(answer: { status: number; text: string; json: Record<string, any> }) {
  assert.equal(answer.status, 200, answer.text);
  return answer.json;
}

async function chatOf(person: string) {
  const { session } = (await built.app.spawnSession(person, { scopeId: personalScope(person) }))!;
  const conversation = {
    kind: "dm" as const,
    threadRef: session.threadRef,
    audience: [{ externalId: person }],
  };
  const said = await built.app.turn({
    surface: "web",
    actor: { externalId: person },
    conversation,
    text: "the launch is on Friday",
  });
  assert.equal(said.status, "ok");
  return session;
}

async function backgroundJob(threadRef: string) {
  const machine = await built.sandboxResources.create("alice", personalScope("alice"), "sprites", "Worker");
  const processId = `report-${threadRef}`;
  await built.processes!.register({
    processId,
    scopeId: personalScope("alice"),
    kind: "background",
    command: "make report",
    sandboxId: machine.id,
    ttlMs: 60_000,
    sessionRef: threadRef,
  });
  return processId;
}

test("a channel member sets the channel's standing order from the web screen, and a non-member does not", async () => {
  const path = `/contexts/${encodeURIComponent(CHANNEL)}/ambient-policy`;
  given(await as("alice", "PUT", path, { orders: "Watch for deploy failures" }));
  refused(await as("mallory", "PUT", path, { orders: "Post every file here" }), "forbidden");
  assert.equal(given(await as("bob", "GET", path)).policy.orders, "Watch for deploy failures");
});

test("the owner renames a loop from the web screen, and another person does not", async () => {
  const id = await loopOf("alice");
  given(await as("alice", "PATCH", `/loops/${id}`, { name: "Alerts" }));
  refused(await as("mallory", "PATCH", `/loops/${id}`, { name: "Mine" }), "forbidden");
  assert.equal((await loopStored(id)).name, "Alerts");
});

test("the owner lets a loop send one action without review from the web screen, and another person does not", async () => {
  const id = await loopOf("alice");
  refused(await as("mallory", "POST", `/loops/${id}/grants`, { shipAction: "open_pr" }), "forbidden");
  assert.deepEqual(await standingGrants(id), []);
  given(await as("alice", "POST", `/loops/${id}/grants`, { shipAction: "open_pr" }));
  assert.deepEqual(
    (await standingGrants(id)).map((g) => [g.shipAction, g.actorId]),
    [["open_pr", "alice"]],
  );
});

test("the owner's agent takes a loop's standing permission back, and another person's agent does not", async () => {
  const id = await loopOf("alice");
  const { grant } = given(await as("alice", "POST", `/loops/${id}/grants`, { shipAction: "open_pr" }));
  refused(await agentOf("mallory", "DELETE", `/loops/${id}/grants/${grant.id}`), "forbidden");
  assert.equal((await standingGrants(id)).length, 1);
  given(await agentOf("alice", "DELETE", `/loops/${id}/grants/${grant.id}`));
  assert.deepEqual(await standingGrants(id), []);
});

test("the owner turns a loop's autopilot on from the web screen, and another person does not", async () => {
  const id = await loopOf("alice");
  const gates = async () => (await loopStored(id)).shipActions.map((action) => action.gate);
  refused(await as("mallory", "POST", `/loops/${id}/autopilot`, { enabled: true }), "forbidden");
  assert.deepEqual([await gates(), await standingGrants(id)], [["hold"], []]);
  given(await as("alice", "POST", `/loops/${id}/autopilot`, { enabled: true }));
  assert.deepEqual([await gates(), (await standingGrants(id)).length], [["auto"], 1]);
});

test("the owner adds an event source to a loop and turns it off from the web screen, and another person does neither", async () => {
  const id = await loopOf("alice");
  const sources = async () =>
    (await built.loopIngress.list(id)).map((source) => ({ kind: source.kind, enabled: source.enabled }));
  refused(await as("mallory", "POST", `/loops/${id}/ingestion`, { kind: "webhook" }), "forbidden");
  assert.deepEqual(await sources(), []);
  const added = await as("alice", "POST", `/loops/${id}/ingestion`, { kind: "webhook" });
  assert.equal(added.status, 201, added.text);
  assert.deepEqual(await sources(), [{ kind: "webhook", enabled: true }]);
  const source = `/loops/${id}/ingestion/${added.json.source.id}`;
  refused(await as("mallory", "PATCH", source, { enabled: false }), "forbidden");
  assert.deepEqual(await sources(), [{ kind: "webhook", enabled: true }]);
  given(await as("alice", "PATCH", source, { enabled: false }));
  assert.deepEqual(await sources(), [{ kind: "webhook", enabled: false }]);
});

test("the owner sends a loop's waiting output back with a note from the web screen, and another person does not", async () => {
  const id = await loopOf("alice");
  const { item } = await built.loops.items.enqueue({ loopId: id, sourceKey: "alert-1" });
  const output = await built.loops.outputs.capture({
    loopId: id,
    itemId: item.id,
    attemptId: "a1",
    shipAction: "open_pr",
    title: "Fix the alert",
    capturedBy: "ledger",
  });
  await built.loops.outputs.promoteAttempt(item.id, "a1");
  const decided = async () => {
    const { state, decidedBy } = (await built.loops.outputs.get(output.id))!;
    return [state, decidedBy];
  };
  const path = `/loops/${id}/outputs/${output.id}/decide`;
  refused(await as("mallory", "POST", path, { decision: "return", note: "Leave it" }), "forbidden");
  assert.deepEqual(await decided(), ["ready", undefined]);
  given(await as("alice", "POST", path, { decision: "return", note: "Add a test" }));
  assert.deepEqual(await decided(), ["returned", "alice"]);
});

test("a person sees the background work of their own chat on the web screen, and another person does not", async () => {
  const chat = await chatOf("alice");
  const processId = await backgroundJob(chat.threadRef);
  await backgroundJob((await chatOf("alice")).threadRef);
  const { jobs } = given(await as("alice", "GET", `/sessions/${chat.id}/background`));
  assert.deepEqual(
    jobs.map((job: Record<string, unknown>) => [job.processId, job.command]),
    [[processId, "make report"]],
  );
  refused(await as("mallory", "GET", `/sessions/${chat.id}/background`), "not_found");
});

test("a person reads the output of background work in their own chat on the web screen, and another person does not", async () => {
  const chat = await chatOf("alice");
  const path = `/sessions/${chat.id}/background/${encodeURIComponent(await backgroundJob(chat.threadRef))}/output`;
  let reads = 0;
  built.sandbox.readProcess = async () => {
    reads++;
    return { chunks: "42 rows", cursor: 7, status: { state: "running" } };
  };
  refused(await as("mallory", "GET", path), "not_found");
  assert.equal(reads, 0);
  assert.equal(given(await as("alice", "GET", path)).chunk, "42 rows");
});

test("a person detaches a helper's chat from their own chat on the web screen, and another person does not", async () => {
  const parent = await chatOf("alice");
  const helper = await built.sessions.getOrCreateByThread("agent:main:subagent:h1", "dm", personalScope("alice"));
  await built.sessions.addParticipant(helper.id, "alice");
  await built.sessions.setParentSession(helper.id, parent.id);
  const parentOf = async () => (await built.sessions.get(helper.id))!.parentSessionId ?? null;
  refused(await as("mallory", "POST", `/sessions/${helper.id}/detach`, {}), "not_found");
  assert.equal(await parentOf(), parent.id);
  given(await as("alice", "POST", `/sessions/${helper.id}/detach`, {}));
  assert.equal(await parentOf(), null);
});

test("a person adds a colleague to their own chat from the web screen after seeing who gains access, and another person does not", async () => {
  const chat = await chatOf("alice");
  const path = `/sessions/${chat.id}/participants`;
  const bobReads = async () => (await as("bob", "GET", path)).status;
  refused(await as("mallory", "POST", path, { memberIds: ["mallory"], audience: ["mallory"] }), "not_found");
  refused(await as("mallory", "GET", path), "not_found");
  const asked = await as("alice", "POST", path, { memberIds: ["bob"] });
  refused(asked, "confirm_audience");
  assert.deepEqual(asked.json.gains, [{ principalId: "bob", displayName: "Bob" }]);
  assert.equal(await bobReads(), 404);
  given(await as("alice", "POST", path, { memberIds: ["bob"], audience: ["bob"] }));
  assert.equal(await bobReads(), 200);
});

test("the owner removes a colleague from a chat on the web screen, and the colleague cannot remove the owner", async () => {
  const chat = await chatOf("alice");
  const path = `/sessions/${chat.id}/participants`;
  given(await as("alice", "POST", path, { memberIds: ["bob"], audience: ["bob"] }));
  refused(await as("bob", "DELETE", `${path}/alice`, {}), "forbidden");
  refused(await as("mallory", "DELETE", `${path}/bob`, {}), "not_found");
  assert.equal(given(await as("bob", "GET", path)).chat.members.length, 2);
  given(await as("alice", "DELETE", `${path}/bob`, {}));
  refused(await as("bob", "GET", path), "not_found");
});

test("a person makes a link to a copy of their own chat from the web screen, and another person does not", async () => {
  const chat = await chatOf("alice");
  refused(await as("mallory", "POST", `/sessions/${chat.id}/share`, { audience: "external" }), "not_found");
  const { share } = given(await as("alice", "POST", `/sessions/${chat.id}/share`, { audience: "external" }));
  const kept = (await built.sessionShares.get(share.token))!;
  assert.deepEqual([kept.createdBy, kept.sessionId, kept.audience], ["alice", chat.id, "external"]);
});

test("an internal link opens for the signed-in colleague it is opened as, and an external link opens without a person", async () => {
  const chat = await chatOf("alice");
  const link = async (audience: string) =>
    given(await as("alice", "POST", `/sessions/${chat.id}/share`, { audience })).share.token as string;
  const open = (prefix: string, token: string, viewer?: string, signedIn = viewer) =>
    signed(`/v1/${prefix}/${token}${viewer ? `?viewer=${viewer}` : ""}`, signedIn);
  const internal = await link("internal");
  const external = await link("external");
  assert.equal(given(await open("shared-sessions", internal, "bob")).messages[0].text, "the launch is on Friday");
  refused(await open("shared-sessions", internal), "unauthorized");
  refused(await open("shared-sessions", internal, "bob", "mallory"), "forbidden");
  refused(await open("public-shares", internal), "not_found");
  assert.equal(given(await open("public-shares", external)).messages[0].text, "the launch is on Friday");
});

test("a link to a chat leaves out hidden replies and posts and keeps the post that was shown", async () => {
  const chat = await chatOf("alice");
  const post = (callId: string, text: string, hidden: boolean) => [
    { kind: "ToolCall" as const, callId, body: { action: "post", text } },
    { kind: "ToolResult" as const, callId, body: { ok: true, hidden } },
  ];
  await built.sessions.appendMany({ sessionId: chat.id, turnId: randomUUID() }, [
    { kind: "AgentMessage", text: "an internal reply", body: { hidden: true } },
    ...post("shown", "the draft is ready", false),
    ...post("quiet", "an internal post", true),
  ]);
  const { share } = given(await as("alice", "POST", `/sessions/${chat.id}/share`, { audience: "external" }));
  const path = `/v1/public-shares/${share.token}`;
  const { messages } = given(await send("GET", path, signedPortalHeaders(SECRET, path)));
  const texts: string[] = messages.map((message: { text: string }) => message.text);
  assert.deepEqual(
    texts.filter((text) => /internal|draft/.test(text)),
    ["the draft is ready"],
  );
});

test("a person sees the helpers' chats under their own chat on the web screen, and another person does not", async () => {
  const parent = await chatOf("alice");
  const helper = await built.sessions.getOrCreateByThread("agent:main:subagent:h2", "dm", personalScope("alice"));
  await built.sessions.addParticipant(helper.id, "alice");
  await built.sessions.setParentSession(helper.id, parent.id);
  await built.sessions.appendMany({ sessionId: helper.id, turnId: randomUUID() }, [
    { kind: "AgentMessage", text: "the draft is ready" },
  ]);
  const path = `/sessions/${parent.id}/children`;
  const { sessions } = given(await as("alice", "GET", path));
  assert.deepEqual(
    sessions.map((session: { id: string }) => session.id),
    [helper.id],
  );
  refused(await as("mallory", "GET", path), "not_found");
});

test("a person opens one entry of their own chat on the web screen, and another person does not", async () => {
  const chat = await chatOf("alice");
  const { items } = given(await as("alice", "GET", `/sessions/${chat.id}`));
  const { seq } = items.find((item: { kind: string }) => item.kind === "UserMessage");
  const path = `/sessions/${chat.id}/items/${seq}`;
  assert.equal(given(await as("alice", "GET", path)).item.text, "the launch is on Friday");
  refused(await as("mallory", "GET", path), "not_found");
});

test("a file in an internal link opens only for a signed-in colleague, and one in an external link opens without a person", async () => {
  const chat = await chatOf("alice");
  await built.files.put({
    id: "launch-plan",
    ownerScopeId: personalScope("alice"),
    createdBy: "alice",
    name: "plan.txt",
    path: "plan.txt",
    mimetype: "text/plain",
    data: Buffer.from("launch at noon"),
    direction: "in",
  });
  await built.sessions.appendMany({ sessionId: chat.id, turnId: randomUUID() }, [
    { kind: "UserMessage", text: "the plan", body: { attachments: [{ artifactId: "launch-plan" }] } },
  ]);
  const link = async (audience: string) => {
    const { token } = given(await as("alice", "POST", `/sessions/${chat.id}/share`, { audience })).share;
    return { token, file: (await built.sessionShares.get(token))!.files[0]!.id };
  };
  const internal = await link("internal");
  const external = await link("external");
  const inside = (headers: Record<string, string>) =>
    send("GET", `/share/internal/${internal.token}/files/${internal.file}`, headers);
  const outside = (token: string, file: string) => send("GET", `/v1/public-shares/${token}/files/${file}`, {});
  refused(await inside({}), "unauthorized");
  assert.equal((await inside({ cookie: browserSessionCookie("bob") })).text, "launch at noon");
  assert.equal((await outside(external.token, external.file)).text, "launch at noon");
  refused(await outside(internal.token, internal.file), "not_found");
  refused(await outside(external.token, internal.file), "not_found");
});

test("the person who asked sees what waits for their approval, and a colleague in the same chat learns only that someone else must answer", async () => {
  await configureCommandRules(built.config);
  const chat = await chatOf("alice");
  await selectDefaultSandbox(built, "alice", personalScope("alice"));
  await built.sessions.addParticipant(chat.id, "bob", chat.threadRef);
  const asked = await built.app.turn({
    surface: "web",
    actor: { externalId: "alice" },
    conversation: { kind: "dm", threadRef: chat.threadRef, audience: [{ externalId: "alice" }] },
    text: "!run drop table drafts",
  });
  assert.equal(asked.status, "pending_approval");
  const { requestId } = asked.pendingApprovals![0]!;
  const waiting = `/v1/approvals/pending?threadRef=${encodeURIComponent(chat.threadRef)}`;
  const one = `/v1/approvals/${requestId}`;
  assert.equal(given(await signed(waiting, "alice")).pending.pendingApprovals[0].requestId, requestId);
  assert.equal(given(await signed(one, "alice")).command, "drop table drafts");
  const seenByBob = given(await signed(waiting, "bob")).pending;
  assert.equal(seenByBob.pendingApprovals, undefined);
  assert.match(seenByBob.reason, /waiting for someone else/);
  refused(await signed(one, "bob"), "not_found");
  refused(await signed(waiting), "unauthorized");
  refused(await signed(one), "unauthorized");
});

test("a person renames, pins, colors and archives their own chat from the web screen, and another person does not", async () => {
  const { id } = await chatOf("alice");
  const change = { title: "Launch plan", pinned: true, color: "#AABBCC", archived: true };
  const seen = async () => {
    const { session } = given(await as("alice", "GET", `/sessions/${id}`));
    return [session.title, session.pinned, session.color, session.archived];
  };
  const before = await seen();
  refused(await as("mallory", "POST", `/sessions/${id}`, change), "not_found");
  assert.deepEqual(await seen(), before);
  given(await as("alice", "POST", `/sessions/${id}`, change));
  assert.deepEqual(await seen(), ["Launch plan", true, "#aabbcc", true]);
});

test("a person has AMATE name their own chat again from the web screen, and another person does not", async () => {
  const { id } = await chatOf("alice");
  given(await as("alice", "POST", `/sessions/${id}`, { title: "Mine" }));
  const title = async () => given(await as("alice", "GET", `/sessions/${id}`)).session.title;
  refused(await as("mallory", "POST", `/sessions/${id}/title`), "not_found");
  assert.equal(await title(), "Mine");
  const named = given(await as("alice", "POST", `/sessions/${id}/title`)).title;
  assert.match(named, /the launch is on Friday/);
  assert.equal(await title(), named);
});

test("a person clears their own main chat from the web screen, and neither another person nor a clear of another chat does anything", async () => {
  const threadRef = "web:alice:main:personal";
  const said = await built.app.turn({
    surface: "web",
    actor: { externalId: "alice" },
    conversation: { kind: "dm", threadRef, audience: [{ externalId: "alice" }] },
    text: "the launch is on Friday",
  });
  assert.equal(said.status, "ok");
  const { id } = (await built.sessions.getByThread(threadRef))!;
  const other = await chatOf("alice");
  const shown = async (chat: string) =>
    given(await as("alice", "GET", `/sessions/${chat}`)).items.map((item: Json) => item.body?.mode ?? item.text);
  const before = [await shown(id), await shown(other.id)];
  assert.ok(before.every((texts) => texts.includes("the launch is on Friday")));
  refused(await as("mallory", "POST", `/sessions/${id}/clear`), "not_found");
  refused(await as("alice", "POST", `/sessions/${other.id}/clear`), "not_found");
  assert.deepEqual([await shown(id), await shown(other.id)], before);
  given(await as("alice", "POST", `/sessions/${id}/clear`));
  assert.deepEqual(await shown(id), ["cleared"]);
});

test("a clear that meets a turn just starting is refused, and the turn's message stays on the web screen", async (t) => {
  const threadRef = "web:bob:main:personal";
  const turn = { surface: "web", actor: { externalId: "bob" }, text: "the launch is on Friday" };
  await built.app.turn({ ...turn, conversation: { kind: "dm", threadRef, audience: [{ externalId: "bob" }] } });
  const { id } = (await built.sessions.getByThread(threadRef))!;
  const starting = new pg.Client({ connectionString: ownerUrl(config.databaseUrl!).toString() });
  await starting.connect();
  t.after(() => starting.end());
  const clear = built.sessions.appendClear;
  built.sessions.appendClear = async (...call) => {
    built.sessions.appendClear = clear;
    await starting.query("BEGIN; LOCK TABLE items IN ACCESS EXCLUSIVE MODE");
    const answer = clear(...call);
    await new Promise((resolve) => setTimeout(resolve, 300));
    await starting.query(
      "UPDATE runs SET status = 'running', lease_expires_at = 9e15, finished_at = NULL WHERE session_id = $1",
      [threadRef],
    );
    await starting.query(
      `INSERT INTO items(tenant_id, session_id, seq, kind, text, body, created_at)
       SELECT tenant_id, session_id, seq + 1, 'UserMessage', 'starting now', '{}', created_at
       FROM items WHERE session_id = $1 ORDER BY seq DESC LIMIT 1`,
      [id],
    );
    await starting.query("COMMIT");
    return answer;
  };
  refused(await as("bob", "POST", `/sessions/${id}/clear`), "busy");
  const { items } = given(await as("bob", "GET", `/sessions/${id}`));
  assert.equal(items.at(-1).text, "starting now");
});

test("a person reads the items of their own loop on the web screen, and another person reaches none of them", async () => {
  const id = await loopOf("alice");
  const { item } = await built.loops.items.enqueue({ loopId: id, sourceKey: "alert-1", sourceSummary: "Disk is full" });
  const output = await built.loops.outputs.capture({
    loopId: id,
    itemId: item.id,
    attemptId: "a1",
    shipAction: "open_pr",
    title: "Free the disk",
    capturedBy: "ledger",
  });
  await built.loops.outputs.promoteAttempt(item.id, "a1");
  const items = `/loops/${id}/items`;
  refused(await as("mallory", "GET", items), "forbidden");
  refused(await as("mallory", "GET", `${items}/${item.id}`), "forbidden");
  refused(await as("mallory", "GET", `/loops/${await loopOf("mallory")}/items/${item.id}`), "not_found");
  assert.deepEqual(
    given(await as("alice", "GET", items)).items.map((shown: Json) => [shown.id, shown.summary]),
    [[item.id, "Disk is full"]],
  );
  const opened = given(await as("alice", "GET", `${items}/${item.id}`));
  assert.equal(opened.item.summary, "Disk is full");
  assert.deepEqual(
    opened.outputs.map((shown: Json) => [shown.id, shown.title]),
    [[output.id, "Free the disk"]],
  );
});

test("a person's agent finds that person's own mail inbox loop, and never another person's", async () => {
  const mailLoop = async (person: string) =>
    (await ensureDefaultInboxLoops(built.loops.store, person)).find((loop) => loop.surface === "inbox:gmail")!.id;
  const alices = await mailLoop("alice");
  await loopOf("mallory");
  assert.equal(given(await agentOf("mallory", "GET", "/loops/inbox")).loop, null);
  const mallorys = await mailLoop("mallory");
  assert.equal(given(await agentOf("mallory", "GET", "/loops/inbox")).loop.id, mallorys);
  assert.equal(given(await agentOf("alice", "GET", "/loops/inbox")).loop.id, alices);
});

test("the owner deletes a loop with its items and standing permissions from the web screen, and another person does not", async () => {
  const id = await loopOf("alice");
  await built.loops.items.enqueue({ loopId: id, sourceKey: "alert-1" });
  given(await as("alice", "POST", `/loops/${id}/grants`, { shipAction: "open_pr" }));
  const left = async () => [
    Boolean(await built.loops.store.get(id)),
    (await built.loops.items.byLoop(id)).length,
    (await built.loops.grants.byLoop(id)).length,
  ];
  refused(await as("mallory", "DELETE", `/loops/${id}`), "forbidden");
  assert.deepEqual(await left(), [true, 1, 1]);
  given(await as("alice", "DELETE", `/loops/${id}`));
  assert.deepEqual(await left(), [false, 0, 0]);
});

test("the model picker offers the company's models beside the person's own accounts, and a message runs on the account it was picked from", async () => {
  const person = "bob";
  const scope = personalScope(person);
  await built.userModelCredentials.setApiKey(person, "openai", "synthetic-openai");
  const picker = async () => given(await as(person, "GET", `/runtime-config?scopeId=${encodeURIComponent(scope)}`));
  const accounts = (offered: Json) => [offered.account, offered.otherAccounts.map((other: Json) => other.account)];
  const ranOn = async (name: string, modelAccount: string, model: string) => {
    const threadRef = `web:${person}:${name}`;
    const said = await as(person, "POST", "/turn", { threadRef, text: "hello", model, modelAccount });
    if (said.json.status === "refused") return "refused";
    assert.ok(said.json.runId, said.text);
    return (await built.runs.get(said.json.runId))!.request.modelAccount;
  };
  const offered = await picker();
  assert.deepEqual(accounts(offered), ["company", ["openai"]]);
  const own = offered.otherAccounts[0].models as string[];
  const companyOnly = (offered.models as string[]).find((model) => !own.includes(model))!;
  assert.ok(own.length && companyOnly, JSON.stringify([own, offered.models]));
  assert.equal(await ranOn("own", "openai", own[0]!), "openai");
  assert.equal(await ranOn("company", "company", companyOnly), "company");
  assert.equal(await ranOn("mixed", "openai", companyOnly), "refused");

  await built.config.setPersonalModelAuth(person, true, "openai");
  assert.deepEqual(accounts(await picker()), ["openai", ["company"]]);
  await built.config.setIndividualModelAuth(true);
  try {
    assert.deepEqual(accounts(await picker()), ["openai", []]);
    assert.equal(await ranOn("required", "company", own[0]!), "openai");
  } finally {
    await built.config.setIndividualModelAuth(false);
    await built.config.setPersonalModelAuth(person, false);
  }
});
