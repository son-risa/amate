import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { createServer } from "../src/api/server.ts";
import {
  CAPABILITY_TTL_MS,
  CONTROL_PLANE_AUD,
  mintCapabilityToken,
  type CapabilityClaims,
} from "../src/auth/capability-token.ts";
import type { OrchestratorInput } from "../src/core/orchestrator.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { browserSessionDeps } from "./support/browser-session.ts";
import { selectDefaultSandbox } from "./support/default-sandbox.ts";
import { channelPair, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { settle } from "./support/settle.ts";
import { testConfig } from "./support/test-config.ts";
import { ownerUrl, testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "harness-session-entrances-secret".repeat(2);
const CAPABILITY_SECRET = "harness-session-entrances-agent".repeat(2);
const PERSON_SECRET = "harness-session-entrances-person".repeat(2);
const ROOM = scopeId("channel", "C1");
const SESSIONS = "/v1/harness-sessions";
const SYNC = `${SESSIONS}/sync`;
const WORK = {
  purpose: "fix the flaky test",
  cwd: "/work/alice's shop",
  model: "claude-opus",
  smallModel: "claude-haiku",
};
const gateway = {
  url: "http://127.0.0.1:9/v1",
  apiKey: "company-gateway-value",
  apiKeyHeader: "api-key" as const,
  models: { "claude-haiku-5-5": "router/claude-haiku-latest" },
};

const config = testConfig({
  signingSecret: SECRET,
  publicUrl: "https://qm.test",
  publicWebUrl: "https://qm.test",
  modelGateway: gateway,
  sessionArchiveRetentionDays: 90,
});
const built = stopAtEnd(buildApp(config, { canClaimRuns: () => false }));
const server = createServer(built.app, {
  ...testCore(built),
  ...browserSessionDeps,
  modelGatewayTransport: { ...gateway, actorKey: CAPABILITY_SECRET },
  portalUrl: "https://qm.test",
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: PERSON_SECRET,
  requireSignedPortalIdentity: true,
});
let base = "";

before(async () => {
  await seedMembers(
    built.app,
    ["alice", "bob", "carol", "admin-alice"].map((person) => testMember(person)),
  );
  await seedChannels(
    built.app,
    [{ channelId: "C1", name: "launch", isPrivate: true }],
    [channelPair("C1", "alice"), channelPair("C1", "bob")],
  );
  await selectDefaultSandbox(built, "alice", ROOM);
  await selectDefaultSandbox(built, "carol", personalScope("carol"));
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
  const json: Json = res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : {};
  return { status: res.status, text, json };
}

const tokenOf = (actorId: string, scope = ROOM, claims: Partial<CapabilityClaims> = {}) =>
  mintCapabilityToken(
    {
      actorId,
      scopeId: scope,
      aud: CONTROL_PLANE_AUD,
      threadRef: `room:${scope}:launch`,
      internalAudience: true,
      exp: Date.now() + CAPABILITY_TTL_MS,
      ...claims,
    },
    CAPABILITY_SECRET,
  );
const agent = async (...who: Parameters<typeof tokenOf>) => asAgent(await tokenOf(...who));
const waitUntil = (token: string, path: string, signal: AbortSignal) =>
  fetch(`${base}${path}/wait`, {
    method: "POST",
    headers: { "content-type": "application/json", "x-agent-capability": token },
    body: "{}",
    signal,
  });
const asAgent = (token: string) => (method: string, path: string, body?: unknown) =>
  send(method, path, { "x-agent-capability": token }, body);
const bearer = (token: string) => (method: string, path: string, body?: unknown) =>
  send(method, path, { authorization: `Bearer ${token}` }, body);

function launched(script: string) {
  const [, id] = /harness session (\S+?)"/.exec(script)!;
  const [, token] = /--token '([^']+)'/.exec(script)!;
  const [, modelToken] = /--model-token '([^']+)'/.exec(script)!;
  return { id: id!, token: token!, modelToken: modelToken! };
}

let conversations = 0;
async function start() {
  const alice = await agent("alice", ROOM, { threadRef: `room:${ROOM}:launch-${++conversations}` });
  const { status, text: script } = await alice("POST", SESSIONS, WORK);
  assert.equal(status, 201, script);
  const { id, token, modelToken } = launched(script);
  const path = `${SESSIONS}/${id}`;
  const { session } = (await alice("GET", path)).json;
  const bridge = bearer(token);
  const sync = (events: Json[], commandCursor = 0) => bridge("POST", SYNC, { events, commandCursor });
  return { alice, session, path, sync, models: bearer(modelToken), token, script };
}

const wakes = async (id: string) =>
  (await built.runs.list({ limit: 100 })).filter((run) => run.request.text?.includes(`harness session ${id}`));
const until = async (check: () => Promise<boolean>) => {
  for (let tries = 0; tries < 250 && !(await check()); tries++) await new Promise((done) => setTimeout(done, 20));
};
async function claim(runId: string) {
  const claimed = await built.runs.claimById(runId, "test", 60_000);
  return { end: () => built.runs.complete(runId, claimed!.leaseToken!, { status: "ok", reply: "on it" }) };
}
async function atWork({ threadRef }: Json) {
  const { run } = await built.runs.enqueue({
    sessionId: threadRef,
    request: {
      surface: "web",
      actor: { type: "internal", id: "alice" },
      conversation: { kind: "channel", threadRef },
      text: "how is it going?",
      origin: { kind: "human" },
    } as unknown as OrchestratorInput,
  });
  return claim(run.id);
}
async function age(id: string, path: string[], minutes: number) {
  const owner = new pg.Client({ connectionString: ownerUrl(config.databaseUrl!).toString() });
  await owner.connect();
  const { rowCount } = await owner.query(
    `UPDATE harness_sessions SET json = jsonb_set(json, $2, to_jsonb((json #>> $2)::bigint - $3::bigint))
     WHERE id = $1`,
    [id, path, minutes * 60_000],
  );
  await owner.end();
  assert.equal(rowCount, 1);
}
async function whileUnsettled(id: string, seq: number, work: () => Promise<void>) {
  const owner = new pg.Client({ connectionString: ownerUrl(config.databaseUrl!).toString() });
  await owner.connect();
  try {
    await owner.query("BEGIN");
    const { rowCount } = await owner.query("SELECT id FROM idempotency WHERE id = $1 FOR UPDATE", [
      `harness:${id}:${seq}`,
    ]);
    assert.equal(rowCount, 1);
    await work();
  } finally {
    await owner.end();
  }
}
async function elsewhereWoken() {
  const other = await start();
  await other.sync([EXIT]);
  await until(async () => (await wakes(other.session.id)).length > 0);
  assert.equal((await wakes(other.session.id)).length, 1);
}
const EXIT = { seq: 1, at: 1, kind: "exited" };
const ASKED = "7b0c7d1e-52f4-4f0e-9a55-3f1f1f0c2d11";

test("Claude Code starts from a conversation on the company's models, on a computer its person can use, and leaves a record", async () => {
  const refusals: [Awaited<ReturnType<typeof agent>>, Json, number, string][] = [
    [await agent("alice", ROOM, { threadRef: undefined }), {}, 403, "conversation_token_required"],
    [await agent("alice", ROOM, { internalAudience: undefined }), {}, 403, "model_access_required"],
    [await agent("bob", personalScope("bob")), {}, 400, "unknown_computer"],
  ];
  const carols = await built.sandboxResources.resolve(personalScope("carol"));
  refusals.push([await agent("alice"), { sandboxId: carols!.id }, 400, "unknown_computer"]);
  for (const [caller, extra, status, error] of refusals) {
    const refused = await caller("POST", SESSIONS, { ...WORK, ...extra });
    assert.deepEqual([refused.status, refused.json.error], [status, error]);
  }
  const alice = await agent("alice");
  assert.deepEqual((await alice("GET", SESSIONS)).json.sessions, []);

  const { session } = await start();
  const computer = await built.sandboxResources.resolve(ROOM);
  assert.equal(session.sandboxId, computer!.id);
  assert.deepEqual(
    (await alice("GET", SESSIONS)).json.sessions.map((s: Json) => [s.id, s.purpose]),
    [[session.id, "fix the flaky test"]],
  );
  const kept = (await built.auditLog.events(testTenant)).filter((row) => row.action === "harness.create");
  assert.deepEqual(
    kept.map((row) => [row.principalId, row.resource, row.scopeLabel]),
    [["alice", session.id, ROOM]],
  );
});

test("starting returns a script that installs the program beside Claude Code and starts it in the named folder on the named models", async (t) => {
  const alice = await agent("alice");
  for (const missing of ["cwd", "model", "smallModel"]) {
    const refused = await alice("POST", SESSIONS, { ...WORK, [missing]: undefined });
    assert.deepEqual([refused.status, refused.json.error], [400, "bad_request"], missing);
  }
  const { script, token, session } = await start();
  const home = mkdtempSync(join(tmpdir(), "harness-launch-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  for (const program of ["npm", "node"])
    writeFileSync(join(home, program), `#!/bin/sh\nprintf '%s\\n' ${program} "$@" >> "$HOME/ran"\n`, { mode: 0o755 });
  const said = execFileSync("bash", {
    input: script,
    encoding: "utf8",
    env: { HOME: home, PATH: `${home}:/usr/bin:/bin`, AGENT_API_URL: "https://core.test" },
  });
  assert.equal(said, `harness session ${session.id}\n`);
  assert.equal(
    readFileSync(join(home, ".qm-harness/bin/bridge.mjs"), "utf8"),
    readFileSync("skills-seed/harness/scripts/bridge.mjs", "utf8"),
  );
  const ran = readFileSync(join(home, "ran"), "utf8").trim().split("\n");
  assert.equal(ran[0], "npm");
  const node = ran.slice(ran.indexOf("node"));
  const flag = (name: string) => node[node.indexOf(`--${name}`) + 1];
  assert.deepEqual(
    [flag("cwd"), flag("model"), flag("small-model"), flag("sync-url"), flag("token")],
    [WORK.cwd, WORK.model, WORK.smallModel, `https://core.test${SYNC}`, token],
  );
  assert.deepEqual(node.slice(-5), ["node", "bridge.mjs", "start", "--dir", join(home, ".qm-harness", session.id)]);
});

test("a conversation of the same room sees and commands the session, and one elsewhere is told there is none", async () => {
  const { path, session, sync } = await start();
  const bob = await agent("bob");
  assert.equal((await bob("GET", path)).json.session.id, session.id);
  const sent = await bob("POST", `${path}/commands`, { type: "send", text: "run it twice" });
  const { by, onBehalfOf, text } = sent.json.command;
  assert.deepEqual([sent.status, by, onBehalfOf, text], [201, "qm", "bob", "run it twice"]);

  const elsewhere = await agent("alice", personalScope("alice"));
  assert.deepEqual((await elsewhere("GET", SESSIONS)).json.sessions, []);
  for (const refused of [await elsewhere("GET", path), await elsewhere("POST", `${path}/commands`, { type: "stop" })])
    assert.deepEqual([refused.status, refused.json.error], [404, "not_found"]);
  assert.deepEqual(
    (await sync([])).json.commands.map((command: Json) => [command.type, command.text]),
    [["send", "run it twice"]],
  );
});

test("the bridge's token opens its own sync alone, and both of its tokens stop when the session ends", async () => {
  const { alice, path, token, sync, models } = await start();
  const agentSync = await alice("POST", SYNC, { events: [], commandCursor: 0 });
  assert.deepEqual([agentSync.status, agentSync.json.error], [403, "forbidden"]);
  assert.match(agentSync.json.message, /audience/);
  for (const [caller, status] of [
    [bearer(token), 401],
    [asAgent(token), 403],
  ] as const)
    for (const refused of [await caller("GET", path), await caller("POST", `${path}/commands`, { type: "stop" })])
      assert.equal(refused.status, status, JSON.stringify(refused));
  assert.equal((await sync([])).status, 200);
  assert.equal((await models("GET", "/v1/sandbox-model/v1/models")).status, 200);

  assert.equal((await sync([EXIT])).status, 200);
  assert.deepEqual([(await sync([])).status, (await sync([])).json.error], [410, "gone"]);
  const model = await models("GET", "/v1/sandbox-model/v1/models");
  assert.deepEqual(
    [model.status, model.json.error.message],
    [403, "the harness session this grant belongs to has ended"],
  );
  const late = await alice("POST", `${path}/commands`, { type: "send", text: "more" });
  assert.deepEqual([late.status, late.json.error], [409, "session_ended"]);
});

test("a question wakes the conversation once, and an answer is handed over until the bridge says it has it", async () => {
  const { alice, session, path, sync } = await start();
  const asked = { seq: 2, at: 2, kind: "question", requestId: ASKED, tool: "AskUserQuestion" };
  const progress = { seq: 1, at: 1, kind: "progress", text: "Reading the test" };
  assert.equal((await sync([progress])).json.ackedSeq, 1);
  assert.equal((await sync([progress, asked])).json.ackedSeq, 2);
  await until(async () => (await wakes(session.id)).length > 0);
  assert.equal((await sync([progress, asked])).json.ackedSeq, 2);
  const { state, pending } = (await alice("GET", path)).json.session;
  assert.deepEqual([state, pending.map((request: Json) => request.requestId)], ["waiting", [ASKED]]);
  const [wake, ...others] = await wakes(session.id);
  assert.match(wake!.request.text!, /AskUserQuestion/);
  assert.equal(wake!.request.conversation.threadRef, session.threadRef);
  assert.deepEqual(others, []);

  await alice("POST", `${path}/commands`, { type: "answer", requestId: ASKED, answers: { q: "yes" } });
  const handed = async (cursor: number) =>
    (await sync([], cursor)).json.commands.map((command: Json) => [command.seq, command.type, command.requestId]);
  assert.deepEqual(await handed(0), [[1, "answer", ASKED]]);
  assert.deepEqual(await handed(0), [[1, "answer", ASKED]]);
  assert.deepEqual(await handed(1), []);
  assert.deepEqual(await handed(0), []);
});

test("each order Claude Code accepts leaves who gave it, its kind and the decision in the audit record, and never its text", async () => {
  const { path, session, sync } = await start();
  const bob = await agent("bob");
  const order = async (body: Json) => (await bob("POST", `${path}/commands`, body)).status;
  assert.equal(await order({ type: "send", text: "ship the secret plan" }), 201);
  assert.equal(
    await order({ type: "answer", requestId: ASKED, behavior: "deny", message: "not the secret plan" }),
    201,
  );
  assert.equal(await order({ type: "set_mode", mode: "acceptEdits" }), 201);
  assert.equal(await order({ type: "unknown" }), 400);
  assert.equal(await order({ type: "answer", requestId: "the secret plan", behavior: "allow" }), 400);
  await sync([EXIT]);
  assert.equal(await order({ type: "stop" }), 409);
  const kept = (await built.auditLog.events(testTenant)).filter(
    (row) => row.action === "harness.command" && row.resource === session.id,
  );
  assert.deepEqual(
    kept.map((row) => [row.principalId, row.scopeLabel, JSON.parse(row.detail!)]),
    [
      ["bob", ROOM, { type: "send" }],
      ["bob", ROOM, { type: "answer", requestId: ASKED, behavior: "deny" }],
      ["bob", ROOM, { type: "set_mode", mode: "acceptEdits" }],
    ],
  );
});

test("a request for permission, a finished turn, an error and the end each wake the conversation, and progress does not", async () => {
  const working = await start();
  await working.sync([{ seq: 1, at: 1, kind: "progress", text: "Reading the test" }]);
  for (const kind of ["permission_request", "turn_done", "error", "exited"]) {
    const { session, sync } = await start();
    await sync([{ seq: 1, at: 1, kind, requestId: ASKED, tool: "Bash" }]);
    await until(async () => (await wakes(session.id)).length > 0);
    const woken = await wakes(session.id);
    assert.deepEqual(
      woken.map((run) => run.request.conversation.threadRef),
      [session.threadRef],
      kind,
    );
    assert.ok(woken[0]!.request.text!.includes(`"kind":"${kind}"`));
  }
  assert.deepEqual(await wakes(working.session.id), []);
});

test("a computer on which Claude Code runs cannot be retired until the session ends", async () => {
  const carol = personalScope("carol");
  const agentOfCarol = await agent("carol", carol);
  const { id, token } = launched((await agentOfCarol("POST", SESSIONS, WORK)).text);
  const sandboxId = (await agentOfCarol("GET", `${SESSIONS}/${id}`)).json.session.sandboxId as string;
  await built.sandboxResources.setDefault("carol", carol, null);
  const retire = () => {
    const path = withSourceAuthNonce(`/v1/admin/sandboxes/${encodeURIComponent(carol)}`, SECRET);
    const body = { action: "retire", sandboxId };
    const person = mintPortalIdentity({ p: "admin-alice", exp: Date.now() + 60_000 }, PERSON_SECRET);
    const headers = signedHeaders(SECRET, "POST", path, JSON.stringify(body));
    return send("POST", path, { ...headers, [PORTAL_IDENTITY_HEADER]: person }, body);
  };
  const refused = await retire();
  assert.deepEqual(
    [refused.status, refused.json.message],
    [400, "stop the Claude Code session running on this sandbox before retiring it"],
  );
  assert.notEqual((await built.sandboxResources.get(sandboxId)).state, "retired");
  await bearer(token)("POST", SYNC, { events: [EXIT], commandCursor: 0 });
  const retired = await retire();
  assert.deepEqual([retired.status, retired.json.retired], [200, sandboxId]);
});

test("a conversation at work waits for Claude Code's next news, and what it saw there wakes nothing later", async () => {
  const { alice, session, path, sync } = await start();
  const wait = (body: Json) => alice("POST", `${path}/wait`, body);
  const kinds = ({ json }: { json: Json }) => json.events.map((event: Json) => event.kind);
  await sync([{ seq: 1, at: 1, kind: "progress", text: "Reading the test" }]);
  const quiet = await wait({ timeoutSeconds: 0 });
  assert.deepEqual([quiet.status, quiet.json.timedOut, kinds(quiet)], [200, true, ["progress"]]);
  const elsewhere = await agent("alice", personalScope("alice"));
  assert.equal((await elsewhere("POST", `${path}/wait`, {})).status, 404);

  const turn = await atWork(session);
  const waited = wait({ timeoutSeconds: 20 });
  await sync([{ seq: 2, at: 2, kind: "turn_done" }]);
  const answer = await waited;
  assert.deepEqual([kinds(answer), answer.json.timedOut], [["turn_done"], false]);
  await turn.end();
  const next = await atWork(session);
  await sync([{ seq: 3, at: 3, kind: "question", requestId: ASKED, tool: "AskUserQuestion" }]);
  await next.end();
  await until(async () => (await wakes(session.id)).length > 0);
  const woken = await wakes(session.id);
  assert.equal(woken.length, 1);
  assert.match(woken[0]!.request.text!, /"kind":"question"/);
  assert.doesNotMatch(woken[0]!.request.text!, /"kind":"turn_done"/);
});

test("news that comes while the conversation is at work starts one turn when that work ends", async () => {
  const { session, sync } = await start();
  const turn = await atWork(session);
  await sync([{ seq: 1, at: 1, kind: "turn_done" }]);
  await sync([{ seq: 2, at: 2, kind: "error" }]);
  await elsewhereWoken();
  assert.deepEqual(await wakes(session.id), []);
  await turn.end();
  await until(async () => (await wakes(session.id)).length > 0);
  await elsewhereWoken();
  const woken = await wakes(session.id);
  assert.equal(woken.length, 1);
  assert.match(woken[0]!.request.text!, /"kind":"turn_done"[\s\S]*"kind":"error"/);
});

test("news that comes while a turn started by Claude Code is running starts one turn after it, without the earlier news, however long it ran", async () => {
  for (const ranMinutes of [0, 6]) {
    const { session, sync } = await start();
    await sync([{ seq: 1, at: 1, kind: "question", requestId: ASKED, tool: "AskUserQuestion" }]);
    await until(async () => (await wakes(session.id)).length > 0);
    const [first] = await wakes(session.id);
    const turn = await claim(first!.id);
    await age(session.id, ["wakes", "0", "firedAt"], ranMinutes);
    await sync([{ seq: 2, at: 2, kind: "error" }]);
    await whileUnsettled(session.id, 1, async () => {
      await turn.end();
      await settle(async () => Date.now() - (await built.harness.get(session.id))!.wakes[0]!.firedAt! < 60_000);
    });
    await until(async () => (await wakes(session.id)).length > 1);
    const later = (await wakes(session.id)).filter((run) => run.id !== first!.id);
    assert.equal(later.length, 1);
    assert.match(later[0]!.request.text!, /"kind":"error"/);
    assert.doesNotMatch(later[0]!.request.text!, /"kind":"question"/);
  }
});

test("news still starts a turn when the wait that would have taken it was cut off, or belonged to another conversation", async () => {
  const question = { seq: 1, at: 1, kind: "question", requestId: ASKED, tool: "AskUserQuestion" };
  const cut = await start();
  const cutTurn = await atWork(cut.session);
  const closed = new Promise<void>((resolve) =>
    server.on("request", function seen(req, res) {
      if (req.url !== `${cut.path}/wait`) return;
      server.off("request", seen);
      res.once("close", resolve);
      setTimeout(() => caller.abort(), 200);
    }),
  );
  const caller = new AbortController();
  const { threadRef } = cut.session;
  await assert.rejects(waitUntil(await tokenOf("alice", ROOM, { threadRef }), cut.path, caller.signal));
  await closed;
  await cut.sync([question]);
  await cutTurn.end();

  const read = await start();
  const readTurn = await atWork(read.session);
  await read.sync([question]);
  const taken = await (await agent("bob"))("POST", `${read.path}/wait`, { timeoutSeconds: 20 });
  assert.deepEqual([taken.json.events.map((event: Json) => event.kind), taken.json.timedOut], [["question"], false]);
  await readTurn.end();

  for (const { session } of [cut, read]) {
    await until(async () => (await wakes(session.id)).length > 0);
    assert.equal((await wakes(session.id)).length, 1);
  }
});

test("news from a session that was told to stop starts no turn", async () => {
  const stopped = await start();
  assert.equal((await stopped.alice("POST", `${stopped.path}/commands`, { type: "stop" })).status, 201);
  await stopped.sync([
    { seq: 1, at: 1, kind: "turn_done" },
    { ...EXIT, seq: 2 },
  ]);
  await elsewhereWoken();
  assert.deepEqual(await wakes(stopped.session.id), []);
  assert.equal((await stopped.alice("GET", stopped.path)).status, 404);
});

test("a session told to stop before its program connected is gone once an hour has passed, and starts no turn", async () => {
  const [old, recent] = [await start(), await start()];
  await age(old.session.id, ["createdAt"], 61);
  for (const { alice, path } of [old, recent])
    assert.equal((await alice("POST", `${path}/commands`, { type: "stop" })).status, 201);
  await built.harness.sweep();
  assert.equal((await old.alice("GET", old.path)).status, 404);
  assert.equal((await recent.alice("GET", recent.path)).status, 200);
  assert.deepEqual(await wakes(old.session.id), []);
});

const archived = () => ({ archiveId: randomUUID(), report: "# what went wrong" });

test("PRM-2154: session logs are saved for the conversation or session that sent them, and a caller outside it is refused", async () => {
  const { alice, session, token } = await start();
  const bridge = bearer(token);
  const inRoom = await agent("alice", ROOM, { audienceScopeId: ROOM });
  const saved = [
    await inRoom("POST", "/v1/session-archives", archived()),
    await bridge("POST", `${SESSIONS}/archive`, archived()),
  ];
  for (const { status, json, text } of saved) {
    assert.equal(status, 201, text);
    assert.equal((await built.files.get(json.report.id))?.ownerScopeId, ROOM);
  }
  const rows = await built.auditLog.tail(testTenant, { limit: 10, scopeLabel: ROOM, action: "session.archive" });
  assert.deepEqual(
    rows.map((row) => [row.principalId, row.resource]).toSorted(),
    saved.map(({ json }) => [session.owner, json.report.id]).toSorted(),
  );

  const outsider = await agent("carol", personalScope("carol"), { audienceScopeId: ROOM });
  const unbound = await agent("alice", ROOM, { audienceScopeId: ROOM, threadRef: undefined });
  assert.equal((await outsider("POST", "/v1/session-archives", archived())).status, 403);
  const loose = await unbound("POST", "/v1/session-archives", archived());
  assert.deepEqual([loose.status, loose.json.error], [403, "conversation_token_required"]);
  assert.equal((await alice("POST", `${SESSIONS}/archive`, archived())).status, 403);
});

test("PRM-2156: a release notice without a sandbox provider's secret is refused the same for a computer that exists and one that does not", async () => {
  const { session } = await start();
  const notice = (id: string) =>
    send("POST", `/v1/sandboxes/${id}/release-notice`, { authorization: "Bearer wrong" }, { reason: "idle" });
  for (const id of [session.sandboxId, "no-such-computer"]) {
    const { status, json } = await notice(id);
    assert.deepEqual([status, json.error], [401, "unauthorized"]);
  }
});
