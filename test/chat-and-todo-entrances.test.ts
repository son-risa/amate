import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import type { AgentTurnInput } from "../src/agent/agent.ts";
import { createAgentTools } from "../src/agent/agent-tools.ts";
import { reconstructMessagesFromHistory } from "../src/agent/replay.ts";
import { createServer } from "../src/api/server.ts";
import type { Config } from "../src/config.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { signGenericChat, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "../src/surfaces/generic-chat/protocol.ts";
import { personalScope } from "../src/types.ts";
import { configurePublicFetch } from "../src/util/network.ts";
import { call, textOut } from "./support/agent-tools-fixtures.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { startMcpTestServer } from "./support/mcp-test-server.ts";
import { createMockAgent, mockHeldTurns } from "./support/mock-agent.ts";
import { fireSettled, settle, unrefused } from "./support/settle.ts";
import { testConfig } from "./support/test-config.ts";
import { ownerUrl, TEST_TENANT, testTenant } from "./support/test-tenant.ts";
import { listen, close } from "./support/http-server.ts";
import { portalSigner } from "./support/browser-session.ts";

type Json = Record<string, any>;

const SECRET = "chat-todo-source".repeat(3);
const CAPABILITY_SECRET = "chat-todo-agent".repeat(3);
const IDENTITY_SECRET = "chat-todo-person".repeat(3);
const sign = portalSigner(SECRET, IDENTITY_SECRET);
const ISSUER = "https://idp.example.test";
const ADA = { id: "5", email: "ada@example.com", name: "Ada Lovelace" };
const GRACE = { id: "6", email: "grace@example.com", name: "Grace Hopper" };
const GUEST = { id: "77", email: "eve@elsewhere.test", name: "Eve Guest" };
const BOT = { id: "9", name: "QM", bot: true };

let listedTodos: string[] = [];
const todo = (id: string) => ({ id, title: `Send the ${id}`, prompt: `Send the ${id}.`, icon: "📌", source: "mail" });

function serve(overrides: Partial<Config>) {
  const config = testConfig({
    signingSecret: SECRET,
    capabilitySecret: CAPABILITY_SECRET,
    emailAuthDomain: "example.com",
    workers: 8,
    ...overrides,
  });
  const model = createMockAgent();
  const say = async (turn: AgentTurnInput, text: string) => {
    await turn.emit({ kind: "UserMessage", text: turn.input });
    await turn.emit({ kind: "AgentMessage", text });
    return { reply: text, modelCalls: 1 };
  };
  const built = stopAtEnd(
    buildApp(config, {
      agent: {
        ...model,
        runTurn: (turn) => {
          if (turn.input.includes("To-dos app")) return say(turn, JSON.stringify(listedTodos.map(todo)));
          const line = turn.input.split("\n").find((entry) => entry.startsWith("!"));
          if (line?.startsWith("!say ")) return say(turn, line.slice("!say ".length));
          return model.runTurn({ ...turn, input: line ?? turn.input });
        },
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
  return { config, built, server };
}

const chatService = createHttpServer((_req, res) =>
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ message_id: "9001" })),
);
let main: ReturnType<typeof serve>;
let built: ReturnType<typeof serve>["built"];
let db: ReturnType<typeof createPgPool>;
let base = "";

const members = [testMember(ADA.email), testMember(GRACE.email)];

before(async () => {
  const url = await listen(chatService);
  main = serve({ apiBaseUrl: url, genericChat: { url, secret: SECRET, issuer: ISSUER, webContinuation: false } });
  built = main.built;
  db = createPgPool(ownerUrl(main.config.databaseUrl!).toString());
  await db.q("INSERT INTO tenant_external_orgs(issuer, org_id, tenant) VALUES ($1, '7001', $2)", [ISSUER, TEST_TENANT]);
  await db.q("UPDATE tenants SET settings = $1 WHERE id = $2", [{ allowGuestActions: true }, TEST_TENANT]);
  built.runtime.start();
  base = await listen(main.server);
  await seedMembers(built.app, members);
});

after(async () => {
  await built.runtime.stop();
  await close(main.server);
  await close(chatService);
  await db.close();
});

async function browser(person: string, method: string, path: string, body?: Json, at = base) {
  const raw = body && JSON.stringify({ principalId: person, ...body });
  const query = `${path.includes("?") ? "&" : "?"}principalId=${person}&viewer=${person}`;
  const { target, headers } = sign(person, method, `${path}${query}`, raw);
  const res = await fetch(`${at}${target}`, { method, headers, ...(raw ? { body: raw } : {}) });
  return { status: res.status, json: (await res.json()) as Json };
}

async function newPerson(id = `U${randomUUID().slice(0, 8)}`) {
  members.push(testMember(id));
  await seedMembers(built.app, members);
  await built.featureFlags.setEnabled("inbox_loops", personalScope(id), true, id);
  return id;
}

async function webTurn(person: string, threadRef: string, text: string, extra: Json = {}) {
  const res = await browser(person, "POST", "/v1/web/turn", { threadRef, text, ...extra });
  assert.equal(res.status, 202, JSON.stringify(res.json));
  return res.json.runId as string;
}

const finished = (runId: string) => settle(async () => (await built.runs.get(runId))?.status === "done");

async function turnNamed(name: string) {
  await settle(() => !!mockHeldTurns.get(name));
  return mockHeldTurns.get(name)!;
}

async function held<R>(person: string, threadRef: string, use: (turn: AgentTurnInput) => Promise<R> | R) {
  const name = randomUUID();
  const runId = await webTurn(person, threadRef, `!hold ${name}`);
  try {
    return await use(await turnNamed(name));
  } finally {
    mockHeldTurns.release(name);
    await finished(runId);
  }
}

let sequence = 1000;

function chatMessage(body: string, room: "88" | "90", connector?: string) {
  const id = String(++sequence);
  const people = room === "88" ? [ADA, GRACE, GUEST] : [ADA, GRACE];
  return {
    protocol: 2,
    event_id: `event-${id}`,
    type: "message.created",
    account: "7001",
    chat: { id: room, kind: "group", name: `room-${room}`, members: [...people, BOT] },
    message: {
      id,
      user: ADA,
      body,
      mentions_agent: true,
      created_at: "2026-11-02T20:00:00Z",
      ...(connector ? { scoped_connector: connector } : {}),
    },
  };
}

async function deliver(payload: unknown, { secret = SECRET, age = 0, signature = "" } = {}) {
  const raw = JSON.stringify(payload);
  const at = String(Math.floor(Date.now() / 1000) - age);
  const res = await fetch(`${base}/v1/surfaces/generic-chat/events`, {
    method: "POST",
    headers: { [TIMESTAMP_HEADER]: at, [SIGNATURE_HEADER]: signature || signGenericChat(secret, at, raw) },
    body: raw,
  });
  await res.text();
  return res.status;
}

test("PRM-906: a partner-chat event signed v1=00, with another secret, or 301 seconds ago is answered 401", async () => {
  const wrongs = [{ signature: "v1=00" }, { secret: "another-plain-secret".repeat(3) }, { age: 301 }];
  const rights = [{}, {}, { age: 290 }];
  for (const [index, wrong] of wrongs.entries()) {
    const name = randomUUID();
    const event = chatMessage(`!hold ${name}`, "90");
    const runs = async () =>
      Number((await db.q("SELECT count(*) AS n FROM runs WHERE request LIKE $1", [`%${name}%`]))[0]!.n);
    assert.equal(await deliver(event, wrong), 401);
    assert.equal(await runs(), 0);
    assert.equal(await deliver(event, rights[index]), 200);
    await turnNamed(name);
    assert.equal(await runs(), 1);
    mockHeldTurns.release(name);
    await settle(async () => (await db.q("SELECT 1 FROM runs WHERE status IN ('pending', 'running')")).length === 0);
  }
});

test("PRM-2152: a person the directory sync took out stays refused after the chat host calls them a member", async () => {
  const leaver = { id: "8", email: "leaver@example.com", name: "Lee Leaver", member: true };
  const asked = async () => (await browser(leaver.email, "GET", "/v1/sessions")).status;
  await seedMembers(built.app, [...members, testMember(leaver.email)]);
  assert.equal(await asked(), 200);
  await seedMembers(built.app, members);
  const refused = await asked();
  assert.ok([401, 403].includes(refused), String(refused));
  const event = chatMessage("hello from the room", "90");
  event.chat.members.push(leaver);
  assert.equal(await deliver({ ...event, message: { ...event.message, user: leaver } }), 200);
  assert.equal(await asked(), refused);
});

test("PRM-1010: with DEFAULT_LANGUAGE ja, a new chat adds the Japanese line to the owner's managed cron and leaves a rewritten task as written", async () => {
  const line = "Write every title and prompt in Japanese.";
  const owners = [await newPerson(), await newPerson()];
  const newChat = async (person: string, at = base) => {
    const res = await browser(person, "POST", "/v1/suggested-activities", {}, at);
    assert.equal(res.status, 200, JSON.stringify(res.json));
  };
  const crons = async (person: string) => (await built.crons.list()).filter((cron) => cron.owner === person);
  for (const person of owners) {
    await finished(await webTurn(person, `web:${person}:${randomUUID()}`, "hello"));
    await newChat(person);
    assert.equal((await crons(person)).length, 1);
  }
  const [kept, rewriter] = owners as [string, string];
  const [managed] = await crons(kept);
  const [rewritten] = await crons(rewriter);
  await held(rewriter, `web:${rewriter}:${randomUUID()}`, async (turn) => {
    const patched = await turn.tools.cronPatch(rewritten!.id, { action: "My own research task" });
    assert.ok(patched.ok, JSON.stringify(patched));
  });
  const japanese = serve({ defaultLanguage: "ja", databaseUrl: main.config.databaseUrl });
  const at = await listen(japanese.server);
  try {
    assert.ok(!(await built.crons.get(managed!.id))!.action!.includes(line));
    await newChat(kept, at);
    await newChat(rewriter, at);
    assert.ok((await built.crons.get(managed!.id))!.action!.split("\n").some((row) => row.startsWith(line)));
    assert.equal((await built.crons.get(rewritten!.id))!.action, "My own research task");
  } finally {
    await close(japanese.server);
  }
});

test("PRM-1106: To-dos leave out what the person marked done or dismissed, and closing an id that is not theirs to close changes nothing", async () => {
  const [owner, other] = [await newPerson(), await newPerson()];
  const shown = async (person: string) => {
    const res = await browser(person, "GET", "/v1/todos");
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return (res.json.todos as Json[]).map((entry) => entry.id);
  };
  const opened = async (person: string) => {
    await settle(async () => (await shown(person)).length > 0);
    return shown(person);
  };
  const shut = async (person: string, id: string, status = "done") =>
    (await browser(person, "POST", `/v1/todos/${id}`, { status })).status;
  const cron = async (person: string) =>
    (await built.crons.list()).find((entry) => entry.owner === person && entry.title === "Refresh my to-dos");
  const refresh = async (person: string, ids: string[]) => {
    listedTodos = ids;
    const { id } = (await cron(person))!;
    await fireSettled(built, id, () => browser(person, "POST", `/v1/crons/${id}/run`, {}));
  };

  listedTodos = ["deck", "invoice", "memo"];
  assert.deepEqual(await opened(owner), ["deck", "invoice", "memo"]);
  assert.equal(await shut(other, "deck"), 404);
  assert.equal(await cron(other), undefined);
  assert.deepEqual(await opened(other), ["deck", "invoice", "memo"]);
  assert.equal(await shut(other, "deck"), 200);

  assert.equal(await shut(owner, "deck", "done"), 200);
  assert.equal(await shut(owner, "invoice", "dismissed"), 200);
  assert.deepEqual(await shown(owner), ["memo"]);

  await refresh(owner, ["deck", "invoice", "review"]);
  assert.deepEqual(await shown(owner), ["review"]);
  const task = (await cron(owner))!.action;
  for (const id of ["memo", "made-up"]) assert.equal(await shut(owner, id), 404);
  assert.equal((await cron(owner))!.action, task);
  assert.deepEqual(await shown(owner), ["review"]);
  assert.equal(await shut(owner, "review"), 200);

  await refresh(owner, ["deck", "invoice", "memo"]);
  assert.deepEqual(await shown(owner), ["memo"]);
  assert.equal(await shut(owner, "memo"), 200);
  assert.deepEqual(await shown(owner), []);
});

test("PRM-1266: two edits of the reply from its side chat answer ok, and the reply, the quote and the replayed history show them", async () => {
  const person = await newPerson();
  const threadRef = `web:${person}:${randomUUID()}`;
  await finished(await webTurn(person, threadRef, "!say Ship on Friday. Tell the team Friday."));
  const parent = (await built.sessions.getByThread(threadRef))!;
  const read = async (id: string) => {
    const res = await browser(person, "GET", `/v1/sessions/${id}`);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return res.json;
  };
  const items = async () => (await read(parent.id)).items as Json[];
  const reply = (await items()).find((item) => item.kind === "AgentMessage")!;
  const forked = await browser(person, "POST", `/v1/sessions/${parent.id}/fork`, {
    sideChat: { entrySeq: reply.seq, quote: "Ship on Friday", occurrence: 0 },
  });
  assert.equal(forked.status, 200, JSON.stringify(forked.json));
  const side = (await built.sessions.get(forked.json.session.id))!;
  await held(person, side.threadRef, async (turn) => {
    const tool = createAgentTools({ current: turn.tools }).find((entry) => entry.name === "edit_source_message");
    for (const [old_text, new_text] of [
      ["Ship on Friday", "Ship on Monday"],
      ["Tell the team Friday.", "Tell the team Monday."],
    ])
      assert.match(textOut(await call(tool, { old_text, new_text })), /^\[edited\]/);
  });
  const versions = (await items()).filter((item) => item.targetSeq === reply.seq);
  assert.equal(versions.at(-1)!.body.text, "Ship on Monday. Tell the team Monday.");
  assert.equal((await read(side.id)).session.sideChat.quote, "Ship on Monday");
  const replayed = await held(person, threadRef, (turn) =>
    JSON.stringify(reconstructMessagesFromHistory(turn.history)),
  );
  const note = `<message-edited seq=\\"${reply.seq}\\" from=\\"agent\\" side-chat=\\"${side.id}\\">`;
  assert.ok(replayed.includes(`${note}Ship on Monday. Tell the team Monday.</message-edited>`), replayed);
});

test("PRM-1318: steering and aborting one's own run and withdrawing a queued one leave run_steer, run_abort and run_withdraw rows naming the person", async () => {
  const person = await newPerson("internal:U1");
  const [first, second, busy] = [randomUUID(), randomUUID(), `web:${person}:${randomUUID()}`];
  const running = await webTurn(person, `web:${person}:${randomUUID()}`, `!hold ${first}`);
  const other = await webTurn(person, busy, `!hold ${second}`);
  try {
    await turnNamed(first);
    await turnNamed(second);
    const queued = await webTurn(person, busy, "and after that", { midTurn: "queue" });
    assert.equal((await built.runs.get(queued))!.status, "pending");
    const signal = (body: Json) => browser(person, "POST", `/v1/runs/${running}/signal`, body);
    const steered = await signal({ kind: "steer", text: "go left" });
    assert.equal(steered.status, 200, JSON.stringify(steered.json));
    const aborted = await signal({ kind: "abort" });
    assert.equal(aborted.status, 200, JSON.stringify(aborted.json));
    const withdrawn = await browser(person, "POST", `/v1/runs/${queued}/withdraw`, {});
    assert.equal(withdrawn.status, 200, JSON.stringify(withdrawn.json));
    const rows = (await built.auditLog.events(testTenant)).filter(
      (event) => [running, queued].includes(event.resource!) && event.action.startsWith("run_"),
    );
    assert.deepEqual(
      rows.map((row) => [row.action, row.resource, row.principalId]),
      [
        ["run_steer", running, "internal:U1"],
        ["run_abort", running, "internal:U1"],
        ["run_withdraw", queued, "internal:U1"],
      ],
    );
  } finally {
    mockHeldTurns.release(first);
    mockHeldTurns.release(second);
    await finished(other);
  }
});

test("PRM-2121: the AI's turn for a partner-chat message lists only the MCP server it names, none until that server is opened to guests, and a call carries its source", async (t) => {
  const remote = await startMcpTestServer(t, { stateless: true, json: true });
  configurePublicFetch(new Set([new URL(remote.url).origin]), () => false);
  t.after(async () => configurePublicFetch(new Set()));
  const server = { url: remote.url, auth: "organization", attestAudience: "any", updatedBy: "admin" } as const;
  const flags = { catalog: true, attestActor: true, readOnly: true, enabled: true, updatedAt: Date.now() };
  const ids = ["records", "other"];
  for (const id of ids) await built.mcpServers.put({ ...server, ...flags, id, name: id });
  const open = async (attestAudience: "any" | "guests") => {
    for (const id of ids) await built.mcpServers.merge(id, { attestAudience });
  };
  for (const room of ["90", "88"] as const) {
    await open("any");
    for (const [named, unnamed] of [ids, ids.toReversed()] as [string, string][]) {
      const name = randomUUID();
      const payload = chatMessage(`!hold ${name}`, room, named);
      assert.equal(await deliver(payload), 200);
      try {
        const { tools } = await turnNamed(name);
        const listed = async () => (await unrefused(() => tools.mcpTools()))?.map((tool) => tool.name);
        if (named === "records") {
          assert.deepEqual(await listed(), []);
          await open("guests");
        }
        assert.deepEqual(await listed(), [named]);
        const start = remote.requests.length;
        await assert.rejects(tools.callMcpTool(unnamed, { operation: "invoke", tool: "query" }));
        assert.equal(remote.requests.length, start);
        assert.equal(
          await unrefused(() => tools.callMcpTool(named, { operation: "invoke", tool: "query" })),
          "ran query",
        );
        const sent = remote.requests.slice(start).find((request) => request.rpc === "tools/call");
        assert.deepEqual([sent?.actor, sent?.source], [ADA.email, `7001/${room}/${payload.message.id}`]);
      } finally {
        mockHeldTurns.release(name);
        await settle(
          async () => (await db.q("SELECT 1 FROM runs WHERE status IN ('pending', 'running')")).length === 0,
        );
      }
    }
  }
});
