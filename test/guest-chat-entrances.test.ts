import { selectDefaultSandbox } from "./support/default-sandbox.ts";
import { storeMembers, testMember } from "./support/directory-fixtures.ts";
import "./support/auto-fake-sprites.ts";

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { Check } from "typebox/value";
import type { AgentTurnInput, AgentTurnResult } from "../src/agent/agent.ts";
import { createAgentTools } from "../src/agent/agent-tools.ts";
import { createServer } from "../src/api/server.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { withTenant } from "../src/tenants/context.ts";
import { loadTenantSettings } from "../src/tenants/settings.ts";
import { signGenericChat } from "../src/surfaces/generic-chat/protocol.ts";
import { NeedsApproval, type ToolContext } from "../src/tools/primitives.ts";
import { scopeId, type ScopeId } from "../src/types.ts";
import { configurePublicFetch } from "../src/util/network.ts";
import { call, textOut } from "./support/agent-tools-fixtures.ts";
import { browserSessionDeps } from "./support/browser-session.ts";
import { buildApp } from "./support/build-app.ts";
import { startMcpTestServer } from "./support/mcp-test-server.ts";
import { createMockAgent, mockHeldTurns } from "./support/mock-agent.ts";
import { fireSettled, settle, settlesTo, unrefused } from "./support/settle.ts";
import { testConfig } from "./support/test-config.ts";
import { ownerUrl, TEST_TENANT } from "./support/test-tenant.ts";

const SECRET = "guest-entrance-chat-secret".repeat(2);
const APP_KEY = "plain-words-plain-words";
const ADA = { id: "5", email: "ada@example.com", name: "Ada Lovelace" };
const GRACE = { id: "6", email: "grace@example.com", name: "Grace Hopper" };
const GUEST = { id: "77", email: "eve@elsewhere.test", name: "Eve Guest" };
const BOT = { id: "9", name: "QM", bot: true };
const REFUSED = /guests/;
const NOT_OWN = /your own app/;
const EVERY = { everyMs: 3600000 };

type Room = "guest" | "other" | "internal" | "dm";
type Ask = { room?: Room; from?: typeof ADA; connector?: string; at?: number };
type Chat = { id: string; thread_id?: string; body: string; actions?: Array<{ id: string; label: string }> };

const roomId = { guest: "88", other: "89", internal: "90", dm: "91" };
const container = (room: Room) => `partner-chat:7001:${room === "dm" ? "dm" : "group"}:${roomId[room]}`;
const chatScope = (room: Room): ScopeId => {
  if (room === "dm") return scopeId("personal", ADA.email);
  return scopeId("group", room === "internal" ? container(room) : `guests:${container(room)}`);
};
let sequence = 1000;

async function listen(server: ReturnType<typeof createHttpServer>) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const closed = (server: ReturnType<typeof createHttpServer>) =>
  new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());

function fakeDocker(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "fake-docker-"));
  const log = join(dir, "log");
  writeFileSync(log, "");
  writeFileSync(
    join(dir, "docker"),
    `#!${process.execPath}\nrequire("fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(process.argv.slice(2)) + "\\n");\nif (process.argv[2] === "inspect") console.log("true");\n`,
  );
  chmodSync(join(dir, "docker"), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${dir}${delimiter}${path}`;
  t.after(() => void (process.env.PATH = path));
  return () =>
    readFileSync(log, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line) as string[]);
}

function layer() {
  const dir = mkdtempSync(join(tmpdir(), "layer-"));
  mkdirSync(join(dir, "tools", "acmecli"), { recursive: true });
  const auth = {
    check: "acmecli me",
    reauth: "acmecli login",
    credentialPaths: [{ path: ".acmecli", kind: "directory" }],
    splitEnv: { ACMECLI_KEY: APP_KEY },
  };
  writeFileSync(join(dir, "tools", "acmecli", "tool.json"), JSON.stringify({ id: "acmecli", label: "Acme", auth }));
  return dir;
}

async function server(t: TestContext, { on = true } = {}) {
  const docker = fakeDocker(t);
  const posted: Chat[] = [];
  const chat = createHttpServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => (raw += chunk));
    req.on("end", () => {
      const body = JSON.parse(raw) as Chat & { message_id?: string };
      const id = body.message_id ?? String(++sequence);
      if (req.url === "/agent_app/messages") posted.push({ ...body, id });
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ message_id: id }));
    });
  });
  const chatUrl = await listen(chat);
  const config = testConfig({
    dataDir: mkdtempSync(join(tmpdir(), "guest-entrances-")),
    signingSecret: SECRET,
    apiBaseUrl: chatUrl,
    genericChat: { url: chatUrl, secret: SECRET, issuer: "https://idp.example", webContinuation: false },
    emailAuthDomain: "example.com",
    deploymentLayerDir: layer(),
    deployProvider: "docker",
    workers: 8,
  });
  config.awsDeploy = { ...config.awsDeploy, appsDomain: "apps.example.com", gateSecret: SECRET };
  const sql = async (text: string, values: unknown[]) => {
    const owner = createPgPool(ownerUrl(config.databaseUrl!).toString());
    await owner.q(text, values);
    await owner.close();
  };
  await sql("INSERT INTO tenant_external_orgs(issuer, org_id, tenant) VALUES ($1, '7001', $2)", [
    "https://idp.example",
    TEST_TENANT,
  ]);
  const setting = async (allowGuestActions: boolean) => {
    await sql("UPDATE tenants SET settings = $1 WHERE id = $2", [{ allowGuestActions }, TEST_TENANT]);
    await withTenant(TEST_TENANT, () => loadTenantSettings(createPgPool(config.databaseUrl!)));
  };
  await setting(on);
  const parked = new WeakMap<AgentTurnInput, NeedsApproval>();
  const model = createMockAgent();
  const built = buildApp(config, {
    agent: {
      ...model,
      runTurn: async (input): Promise<AgentTurnResult> => {
        const result = await model.runTurn(input);
        const need = parked.get(input);
        if (!need) return result;
        const { command, approvalReason: reason, kind, approvalKey, grantModes } = need;
        return { ...result, pendingApprovals: [{ command, reason, kind, approvalKey, grantModes }] };
      },
    },
  });
  built.runtime.start();
  const api = createServer(built.app, { ...built, ...browserSessionDeps, signingSecret: SECRET });
  const base = await listen(api);
  await storeMembers(built.directory, [testMember(ADA.email), testMember(GRACE.email)]);
  const held = new Set<string>();
  t.after(async () => {
    for (const name of held) mockHeldTurns.release(name);
    await built.runtime.stop();
    await closed(api);
    await closed(chat);
  });

  async function post(payload: unknown, at = Math.floor(Date.now() / 1000)) {
    const raw = JSON.stringify(payload);
    const response = await fetch(`${base}/v1/surfaces/generic-chat/events`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-agent-app-request-timestamp": String(at),
        "x-agent-app-signature": signGenericChat(SECRET, String(at), raw),
      },
      body: raw,
    });
    assert.equal(response.status, 200);
  }

  const fire = (id: string) =>
    fireSettled(built, id, async () => {
      await built.crons.update(id, { schedule: { ...EVERY, firstFireAt: Date.now() } });
      await built.scheduler.tick();
    });

  function message(body: string, { room = "guest", from = ADA, connector }: Ask) {
    const id = String(++sequence);
    const members = { guest: [ADA, GRACE, GUEST], other: [ADA, GRACE, GUEST], internal: [ADA, GRACE], dm: [from] };
    return {
      protocol: 2,
      event_id: `event-${id}`,
      type: "message.created",
      account: "7001",
      chat: {
        id: roomId[room],
        kind: room === "dm" ? "dm" : "group",
        name: room,
        members: [...members[room], BOT],
      },
      message: {
        id,
        user: from,
        body,
        mentions_agent: true,
        created_at: "2026-11-02T20:00:00Z",
        ...(connector ? { scoped_connector: connector } : {}),
      },
    };
  }

  async function turn(name: string) {
    held.add(name);
    await settle(async () => !!mockHeldTurns.get(name));
    return mockHeldTurns.get(name)!;
  }

  async function ask(options: Ask = {}) {
    const name = `turn-${sequence}`;
    const payload = message(`!hold ${name}`, options);
    await selectDefaultSandbox(built, ADA.email, chatScope(options.room ?? "guest"));
    await post(payload, options.at);
    return { name, tools: (await turn(name)).tools, payload, messageId: payload.message.id };
  }

  async function approved<R>(asked: { name: string }, call: (tools: ToolContext) => Promise<R>): Promise<R> {
    const input = mockHeldTurns.get(asked.name)!;
    const cards = () => posted.filter((entry) => entry.actions?.length);
    const before = cards().length;
    await assert.rejects(call(input.tools), (error: unknown) => {
      if (!(error instanceof NeedsApproval)) return false;
      parked.set(input, error);
      return true;
    });
    mockHeldTurns.release(asked.name);
    await settle(async () => cards().length > before);
    const card = cards().at(-1)!;
    const click = message("card", { room: "guest" });
    const action = card.actions!.find((button) => button.label === "Allow once")!;
    await post({
      ...click,
      type: "action.invoked",
      message: { ...click.message, id: card.id, user: BOT, app_post: true },
      action: { id: action.id, user: ADA },
    });
    return call((await turn(asked.name)).tools);
  }

  return { built, fire, posted, docker, post, message, ask, turn, approved, setting };
}

type Server = Awaited<ReturnType<typeof server>>;

async function publish(tools: ToolContext, name?: string, body = "listen()") {
  await tools.write("app/server.js", body);
  return tools.publish({ dir: "app", entrypoint: "node server.js", ...(name ? { name } : {}) });
}

async function skill({ built }: Server, scope: ScopeId, name: string) {
  const manifest = { name, description: name, body: "Summarize.", requiredCapabilities: [] };
  const created = await built.skills.create({ scopeId: scope, createdBy: ADA.email, manifest });
  await built.skills.review(created.id, ADA.email, []);
  await built.skills.publish(created.id);
}

async function created(tools: ToolContext, request: Parameters<ToolContext["cronCreate"]>[0]) {
  const result = await tools.cronCreate(request);
  assert.ok(result.ok, JSON.stringify(result));
  return result.cron.id;
}

async function listed(tools: ToolContext) {
  const list = await tools.cronList();
  assert.ok("crons" in list);
  return list.crons.map((cron) => cron.id);
}

const toolOf = (tools: ToolContext, name: string) =>
  createAgentTools({ current: tools }, { controlTools: true }).find((entry) => entry.name === name)!;
const offers = (tools: ToolContext, name: string) =>
  Check(toolOf(tools, name).parameters, { action: "share", id: "x", toScope: "org" });

test("PRM-2123: with allowGuestActions off the AI in a chat with a guest is refused", async (t) => {
  const s = await server(t, { on: false });
  await s.built.featureFlags.setEnabled("external_app_sharing", scopeId("personal", ADA.email), true, ADA.email);
  const off = await s.ask();
  const app = { dir: "app", entrypoint: "node server.js", name: "review" };
  const refused = async (call: () => unknown) => assert.rejects(async () => call(), REFUSED);
  await refused(() => off.tools.read("report.txt"));
  await refused(() => off.tools.listSkills());
  await refused(() => off.tools.backgroundList());
  await refused(() => off.tools.publish(app));
  await refused(() => off.tools.setAppPublic("review", true));
  await refused(() => off.tools.cronCreate({ schedule: EVERY, text: "review" }));
  await refused(() => off.tools.cronList());
  mockHeldTurns.release(off.name);

  await s.setting(true);
  const on = await s.ask();
  await on.tools.write("report.txt", "ready");
  assert.equal((await on.tools.read("report.txt")).content, "ready");
  assert.ok(Array.isArray((await on.tools.listSkills()).skills));
  assert.ok(Array.isArray(await on.tools.backgroundList()));
  await on.tools.write("app/server.js", "listen()");
  assert.equal((await on.tools.publish(app)).name, "review");
  const id = await created(on.tools, { schedule: EVERY, text: "review" });
  assert.deepEqual(await listed(on.tools), [id]);
  assert.equal((await s.approved(on, (tools) => tools.setAppPublic("review", true))).public, true);
});

test("PRM-2124: a reminder from a chat with a guest posts in its thread and only its asker manages it", async (t) => {
  const s = await server(t);
  const dm = await s.ask({ room: "dm" });
  const personal = await created(dm.tools, { schedule: EVERY, text: "personal reminder" });
  const grace = await s.ask({ from: GRACE });
  const theirs = await created(grace.tools, { schedule: EVERY, text: "their reminder" });
  const ada = await s.ask();
  const mine = await created(ada.tools, { schedule: EVERY, text: "time to review" });

  await s.fire(mine);
  await settlesTo(() => s.posted.filter((m) => m.body === "time to review").map((m) => m.thread_id), [ada.messageId]);

  for (const id of [theirs, personal]) {
    assert.equal((await ada.tools.cronGet(id)).ok, false);
    assert.equal((await ada.tools.cronDelete(id)).ok, false);
  }
  assert.deepEqual(await listed(ada.tools), [mine]);
  assert.ok((await grace.tools.cronGet(theirs)).ok);
  assert.ok((await grace.tools.cronDelete(theirs)).ok);
  assert.ok((await dm.tools.cronGet(personal)).ok);
  assert.ok((await dm.tools.cronDelete(personal)).ok);

  const history = await ada.tools.cronRuns(mine);
  assert.ok(history.ok, JSON.stringify(history));
  assert.equal((await s.built.crons.listFires(mine)).runs.length, 1);
  assert.ok((await ada.tools.cronPatch(mine, { text: "new reminder" })).ok);
  assert.equal((await s.built.crons.get(mine))?.message, "new reminder");
  assert.ok((await ada.tools.cronSetEnabled(mine, false)).ok);
  assert.equal((await s.built.crons.get(mine))?.enabled, false);
  assert.ok((await ada.tools.cronDelete(mine)).ok);
  assert.equal(await s.built.crons.get(mine), null);
});

test("PRM-2125: a task from a chat with a guest runs as one, with its connector, while its asker is listed", async (t) => {
  const s = await server(t);
  const remote = await startMcpTestServer(t, { stateless: true, json: true });
  configurePublicFetch(new Set([new URL(remote.url).origin]), () => false);
  t.after(() => configurePublicFetch(new Set()));
  const connector = { url: remote.url, auth: "organization", attestAudience: "guests", updatedBy: "admin" } as const;
  const flags = { attestActor: true, catalog: true, readOnly: true, enabled: true, updatedAt: Date.now() };
  for (const id of ["records", "other"]) await s.built.mcpServers.put({ ...connector, ...flags, id, name: id });
  const at = Math.floor(Date.now() / 1000);
  const ask = await s.ask({ connector: "records", at });
  const id = await created(ask.tools, { schedule: EVERY, action: "!hold fired" });
  mockHeldTurns.release(ask.name);
  const refusals = async () =>
    (await s.built.crons.listFires(id)).runs.filter((run) => run.status === "refused").length;

  async function fires() {
    const fired = s.fire(id);
    const { tools } = await s.turn("fired");
    await assert.rejects(tools.execute("pwd", { scratch: true }), REFUSED);
    assert.throws(() => tools.listSkills(), REFUSED);
    assert.deepEqual(
      (await unrefused(() => tools.mcpTools()))?.map((tool) => tool.name),
      ["records"],
    );
    await assert.rejects(tools.callMcpTool("other", { operation: "invoke", tool: "query" }));
    const start = remote.requests.length;
    const ran = await unrefused(() => tools.callMcpTool("records", { operation: "invoke", tool: "query" }));
    assert.equal(ran, "ran query");
    const call = remote.requests.slice(start).find((r) => r.rpc === "tools/call");
    assert.equal(call?.source, `7001/88/${ask.messageId}`);
    mockHeldTurns.release("fired");
    await fired;
  }
  async function refused() {
    const before = await refusals();
    await s.built.crons.setEnabled(id, true);
    await s.fire(id);
    assert.equal(await refusals(), before + 1);
    assert.equal(mockHeldTurns.get("fired"), undefined);
  }
  const roster = async (people: Array<typeof ADA>, sentAt: number) => {
    const update = s.message("roster", { from: GRACE });
    update.message.mentions_agent = false;
    update.chat.members = [...people, BOT];
    await s.post(update, sentAt);
  };

  await fires();
  await roster([GRACE, GUEST], at + 2);
  await refused();
  await roster([ADA, GRACE, GUEST], at + 1);
  await refused();
  await roster([ADA, GRACE, GUEST], at + 3);
  await s.built.crons.setEnabled(id, true);
  await fires();
});

test("PRM-2126: in a chat with a guest the AI manages only the asker's own apps from that chat", async (t) => {
  const s = await server(t);
  const grace = await s.ask({ from: GRACE });
  const theirs = await publish(grace.tools, "their-app");
  const elsewhere = await s.ask({ room: "other" });
  const away = await publish(elsewhere.tools, "away-app");
  const ada = await s.ask();
  const mine = await publish(ada.tools, "my-app");
  const update = (tools: ToolContext, app: { id: string; name?: string }) =>
    tools.publish({ dir: "app", entrypoint: "node server.js", name: app.name, expected: { id: app.id, version: 1 } });

  for (const [app, owner] of [
    [theirs, grace],
    [away, elsewhere],
  ] as const) {
    await assert.rejects(ada.tools.manageApp!("archive", app.id), NOT_OWN);
    await assert.rejects(update(ada.tools, app), NOT_OWN);
    assert.equal((await update(owner.tools, app)).version, 2);
    await owner.tools.manageApp!("archive", app.id);
  }

  const status = async () => JSON.stringify(await ada.tools.manageApp!("list"));
  const container = `agent-deploy-${mine.id.slice(0, 12)}`;
  const runs = () => s.docker().filter((argv) => argv[0] === "run" && argv.includes(container)).length;
  const removed = () => s.docker().filter((argv) => argv[0] === "rm" && argv.includes(container)).length;
  const [started, gone] = [runs(), removed()];
  await ada.tools.manageApp!("archive", mine.id);
  assert.match(await status(), /"status":"archived"/);
  assert.ok(removed() > gone);
  await ada.tools.manageApp!("restore", mine.id);
  assert.match(await status(), /"status":"running"/);
  assert.equal(runs(), started + 1);

  await assert.rejects(publish(ada.tools), /app name/);
  assert.equal((await publish(ada.tools, "named-app")).name, "named-app");
  const internal = await s.ask({ room: "internal" });
  const handOver = async (tools: ToolContext) =>
    textOut(await call(toolOf(tools, "apps"), { action: "share", id: mine.id, toScope: "org", move: true }));
  assert.match(await handOver(ada.tools), /Invalid arguments/);
  assert.doesNotMatch(await handOver(internal.tools), /Invalid arguments/);
  const toScope = scopeId("personal", GRACE.email);
  const moved = await unrefused(() =>
    ada.tools.shareArtifact({ type: "deploy", id: mine.id, scope: toScope, move: true }),
  );
  assert.ok(!moved.ok && moved.message === "Only app access can be changed in a guest chat.", JSON.stringify(moved));
  await assert.rejects(ada.tools.shareArtifact({ type: "deploy", id: mine.id, scope: toScope }), NeedsApproval);
});

test("PRM-2127: an app published from a chat with a guest gets no app credentials and is reviewed", async (t) => {
  let verdict = { verdict: "request-changes", findings: [{ why: "missing route" }] };
  const real = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (new URL(url).hostname !== "api.anthropic.com") return real(input, init);
    const usage = { input_tokens: 1, output_tokens: 1 };
    const events = [
      { type: "message_start", message: { id: "m", type: "message", role: "assistant", content: [], usage } },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: JSON.stringify(verdict) } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage },
      { type: "message_stop" },
    ];
    const sse = events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join("");
    return new Response(sse, { headers: { "content-type": "text/event-stream" } });
  });
  const s = await server(t);
  const stamped = () => {
    const run = s.docker().findLast((argv) => argv[0] === "run")!;
    return run.includes(`ACMECLI_KEY=${APP_KEY}`);
  };
  const runs = () => s.docker().filter((argv) => argv[0] === "run").length;
  const own = await s.ask({ room: "dm" });
  await publish(own.tools, "inside-app");
  assert.equal(stamped(), true);
  const guest = await s.ask();
  await publish(guest.tools, "guest-app");
  assert.equal(stamped(), false);

  await s.built.featureFlags.setEnabled("auto_pilot", scopeId("personal", ADA.email), true, ADA.email);
  const reviewed = await s.ask();
  const before = runs();
  await assert.rejects(publish(reviewed.tools, "reviewed-app", "addNothing()"), /missing route/);
  assert.equal(runs(), before);
  verdict = { verdict: "accept", findings: [] };
  assert.equal((await publish(reviewed.tools, "reviewed-app", "addRoute()")).name, "reviewed-app");
  assert.equal(runs(), before + 1);
  assert.equal(stamped(), false);
});

test("PRM-2128: in a chat with a guest an app share waits for approval and stays with its chat and owner", async (t) => {
  const s = await server(t);
  const elsewhere = await s.ask({ room: "other" });
  const away = await publish(elsewhere.tools, "away-app");
  const ada = await s.ask();
  const mine = await publish(ada.tools, "my-app");
  const scope = scopeId("personal", GRACE.email);
  const share = (tools: ToolContext, id: string, move?: boolean) =>
    tools.shareArtifact({ type: "deploy", id, scope, notify: false, ...(move ? { move } : {}) });
  const grantees = async (id: string) => (await s.built.app.appGrantees(id)).map((grant) => grant.scope);

  const foreign = await unrefused(() => share(ada.tools, away.id));
  assert.ok(!foreign.ok && foreign.code === "not_found", JSON.stringify(foreign));
  await assert.rejects(share(elsewhere.tools, away.id), NeedsApproval);
  const moved = await unrefused(() => share(ada.tools, mine.id, true));
  assert.ok(!moved.ok && moved.code === "forbidden", JSON.stringify(moved));
  const granted = await s.approved(ada, async (tools) => {
    try {
      return await share(tools, mine.id);
    } catch (error) {
      assert.deepEqual(await grantees(mine.id), []);
      throw error;
    }
  });
  assert.ok(granted.ok, JSON.stringify(granted));
  assert.deepEqual(await grantees(mine.id), [scope]);
});

test("PRM-2129: in a chat with a guest the AI gets that chat's skills, no scratch computer, no task share", async (t) => {
  const s = await server(t);
  await skill(s, scopeId("org", "default-org"), "org-report");
  await skill(s, chatScope("guest"), "chat-report");
  const guest = await s.ask();
  const internal = await s.ask({ room: "internal" });
  const names = async (tools: ToolContext) => (await tools.listSkills()).skills.map((entry) => entry.name);

  assert.deepEqual(await names(guest.tools), ["chat-report"]);
  assert.ok((await names(internal.tools)).includes("org-report"));
  await assert.rejects(guest.tools.execute("printf ready", { scratch: true }), REFUSED);
  assert.equal((await internal.tools.execute("printf ready", { scratch: true })).code, 0);
  assert.equal(offers(guest.tools, "cron"), false);
  assert.equal(offers(guest.tools, "apps"), true);
  assert.equal(offers(internal.tools, "cron"), true);
});
