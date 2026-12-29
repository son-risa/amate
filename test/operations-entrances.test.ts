import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import pg from "pg";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { signedRequestHeaders } from "../plugins/chassis/src/source-auth-sign.ts";
import type { AgentTurnInput } from "../src/agent/agent.ts";
import { createAgentTools } from "../src/agent/agent-tools.ts";
import { createServer } from "../src/api/server.ts";
import type { Config } from "../src/config.ts";
import { startSlackPlugin } from "../src/slack/index.ts";
import { personalScope } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { createMockAgent, mockHeldTurns } from "./support/mock-agent.ts";
import { settle } from "./support/settle.ts";
import { testConfig } from "./support/test-config.ts";
import { testMigratedDatabaseUrl } from "./support/test-database.ts";
import { ownerUrl, testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "operations-source".repeat(3);
const CAPABILITY_SECRET = "operations-agent".repeat(3);
const IDENTITY_SECRET = "operations-person".repeat(3);
const SIGNING = "plain plain plain";
const CORE = "http://core.test";
const ADMIN = "admin-alice";

const listening: Server[] = [];
async function listen(server: Server, port = 0) {
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));
  listening.push(server);
  return (server.address() as AddressInfo).port;
}
const close = (server: Server) => new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());

const containers = new Map<string, Server>();
const portsTried: number[] = [];
async function docker(args: string[]): Promise<{ code?: number; stdout?: string; stderr?: string }> {
  const named = containers.get(args.at(-1)!);
  if (args[0] === "inspect") return { stdout: `${!!named?.listening}\n` };
  if (args[0] === "ps") return { stdout: `${args[args.indexOf("--filter") + 1]!.slice("name=".length)}\tnet\n` };
  if (args[0] === "rm" && named?.listening) await close(named);
  if (args[0] === "run") {
    const port = Number(args[args.indexOf("-p") + 1]!.split(":").at(-2));
    portsTried.push(port);
    const container = createHttpServer((_req, res) => res.end("app data"));
    try {
      await listen(container, port);
    } catch {
      return { code: 125, stderr: "port is already allocated" };
    }
    containers.set(args[args.indexOf("--name") + 1]!, container);
  }
  return {};
}
const daemon = createHttpServer(async (req, res) => {
  res.end(JSON.stringify(await docker(JSON.parse(Buffer.concat(await req.toArray()).toString()))));
});
process.env.TEST_DOCKER_DAEMON = `http://127.0.0.1:${await listen(daemon)}`;

const bin = mkdtempSync(join(tmpdir(), "operations-docker-"));
writeFileSync(
  join(bin, "docker"),
  `#!${process.execPath}
fetch(process.env.TEST_DOCKER_DAEMON, { method: "POST", body: JSON.stringify(process.argv.slice(2)) })
  .then((res) => res.json())
  .then(({ code = 0, stdout = "", stderr = "" }) => {
    process.stdout.write(stdout);
    process.stderr.write(stderr);
    process.exitCode = code;
  });
`,
);
chmodSync(join(bin, "docker"), 0o755);
process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;

let limited = false;
let broken = false;
const slackCalls: Array<{ method: string; form: URLSearchParams }> = [];
const slackUser = (id: string) => ({
  id,
  team_id: "T1",
  name: id.toLowerCase(),
  real_name: id,
  profile: { email: `${id.toLowerCase()}@example.com`, real_name: id, display_name: id },
});
const slack = createHttpServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const method = req.url!.split("/").at(-1)!.split("?")[0]!;
    const form = new URLSearchParams(raw);
    slackCalls.push({ method, form });
    const history = method === "conversations.history" || method === "conversations.replies";
    if (history && limited) return void res.writeHead(429, { "retry-after": "30" }).end();
    const channel = form.get("channel") ?? "";
    const email = form.get("email") ?? "";
    const answers: Record<string, Json> = {
      "auth.test": { team_id: "T1", user_id: "UBOT", bot_id: "BBOT", user: "qm", url: "https://team.example.com/" },
      "users.info": { user: slackUser(form.get("user") ?? "U1") },
      "users.lookupByEmail": { user: slackUser(email.split("@")[0]!.toUpperCase()) },
      "users.list": { members: [...["U1", "U2"].map(slackUser), { ...slackUser("UBOT"), is_bot: true }] },
      "conversations.info": {
        channel: {
          id: channel,
          name: channel.toLowerCase(),
          is_private: channel.startsWith("G"),
          is_member: true,
          is_im: channel.startsWith("D"),
        },
      },
      "conversations.members": { members: ["U1", "U2", "UBOT"] },
      "conversations.history": { messages: [] },
      "conversations.replies": { messages: [{ ts: form.get("ts"), user: "U1", text: "hi" }] },
      "chat.postMessage": { ts: `${Date.now() / 1000}`, channel },
    };
    res.writeHead(200, { "content-type": "application/json" });
    const failed = history && broken;
    res.end(JSON.stringify(failed ? { ok: false, error: "internal_error" } : { ok: true, ...answers[method] }));
  });
});
const slackUrl = `http://127.0.0.1:${await listen(slack)}`;

const config = testConfig({
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  skillSigningSecret: SIGNING,
  apiBaseUrl: CORE,
  adminGrants: `${ADMIN}:org_admin`,
  deployProvider: "docker",
  slack: { apiUrl: slackUrl } as Config["slack"],
  workers: 8,
});
config.awsDeploy = { ...config.awsDeploy, appsDomain: "apps.example.com", gateSecret: SECRET };

const model = createMockAgent();
const turns: AgentTurnInput[] = [];
const agent = {
  ...model,
  runTurn: async (turn: AgentTurnInput) => {
    turns.push(turn);
    const result = await model.runTurn(turn);
    return { ...result, reply: `${result.reply}\n\`\`\`json\n{"done": true}\n\`\`\`` };
  },
};
const built = stopAtEnd(buildApp(config, { agent }));
const signed = {
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
};
const server = createServer(built.app, {
  ...testCore(built),
  ...signed,
  deployAppsDomain: "apps.example.com",
  deployGateSecret: SECRET,
  deployAppsSessionSecret: "operations-session".repeat(3),
  deployAppsLoginUrl: "https://web.example.test",
});
const realFetch = globalThis.fetch;
let base = "";

before(async () => {
  built.runtime.start();
  base = `http://127.0.0.1:${await listen(server)}`;
  globalThis.fetch = (input, init) => realFetch(String(input).replace(CORE, base), init);
});

after(async () => {
  globalThis.fetch = realFetch;
  await Promise.all(listening.map(close));
});

const identity = (person: string) => mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET);

async function browser(person: string, method: string, path: string, body?: Json, core = base) {
  const raw = body && JSON.stringify(body);
  const query = `${path.includes("?") ? "&" : "?"}principalId=${person}`;
  const target = withSourceAuthNonce(`${path}${query}`, SECRET);
  const headers = { ...signedHeaders(SECRET, method, target, raw), [PORTAL_IDENTITY_HEADER]: identity(person) };
  const res = await fetch(`${core}${target}`, { method, headers, ...(raw ? { body: raw } : {}) });
  return { status: res.status, json: (await res.json()) as Json };
}

async function open(person: string, name: string) {
  const path = withSourceAuthNonce(`/d/${name}/`, SECRET);
  const headers = signedRequestHeaders(SECRET, "GET", path, person, { "x-as-principal": person });
  const res = await fetch(`${base}${path}`, { headers: { ...headers, [PORTAL_IDENTITY_HEADER]: identity(person) } });
  return res.text();
}

async function inTurn<R>(person: string, use: (turn: AgentTurnInput) => Promise<R>, core = base): Promise<R> {
  const name = randomUUID();
  const audience = [{ externalId: person, type: "internal" }];
  const turn = {
    surface: "web",
    actor: { externalId: person },
    conversation: { kind: "dm", threadRef: `web:${person}:${name}`, audience },
    origin: { kind: "human" },
    text: `!hold ${name}`,
    async: true,
  };
  const started = await browser(person, "POST", "/v1/turns", turn, core);
  assert.equal(started.status, 202, JSON.stringify(started.json));
  await settle(() => !!mockHeldTurns.get(name));
  try {
    return await use(mockHeldTurns.get(name)!);
  } finally {
    mockHeldTurns.release(name);
  }
}

async function sql(url: string, text: string, params: unknown[] = []) {
  const client = new pg.Client({ connectionString: ownerUrl(url).toString() });
  await client.connect();
  try {
    return await client.query(text, params);
  } finally {
    await client.end();
  }
}

test("PRM-16: a stopped app container is started again, and a taken host port is skipped", async () => {
  await seedMembers(built.app, [testMember("o16")]);
  const { id } = await inTurn("o16", async ({ tools }) => {
    await tools.write("app/server.js", "listen()");
    return tools.publish({ dir: "app", entrypoint: "node server.js", name: "site-16" });
  });
  const portOf = async () => (await built.app.getApp(id))!.endpoint!.port;
  const first = await portOf();
  await Promise.all([...containers.values()].map(close));
  const squatter = createHttpServer((_req, res) => res.end("another container"));
  await listen(squatter, first).catch((error) => assert.equal(error.code, "EADDRINUSE"));
  portsTried.length = 0;
  assert.equal(await open("o16", "site-16"), "app data");
  const second = await portOf();
  assert.equal(portsTried[0], first);
  assert.equal(portsTried.at(-1), second);
  assert.notEqual(second, first);
});

test("PRM-66: with a signing key, a rewritten published skill is withheld from the agent and reported once, stays listed for admins, and without a key every skill is served", async () => {
  const own = testMigratedDatabaseUrl();
  const keyless = stopAtEnd(buildApp({ ...config, skillSigningSecret: undefined, databaseUrl: own }, { agent }));
  keyless.runtime.start();
  const keylessBase = `http://127.0.0.1:${await listen(createServer(keyless.app, { ...testCore(keyless), ...signed }))}`;
  const publish = async (core: typeof built, name: string) => {
    const manifest = { name, description: `about ${name}`, requiredCapabilities: [], body: `# ${name} as signed` };
    const { id } = await core.skills.create({ scopeId: personalScope("u66"), createdBy: "u66", manifest });
    await core.skills.review(id, "u66", []);
    await core.skills.publish(id);
    return id;
  };
  const rewrite = async (url: string, id: string) => {
    const changed = await sql(
      url,
      "UPDATE skills SET json = jsonb_set(json, '{manifest,body}', to_jsonb($2::text)) WHERE id = $1",
      [id, "# rewritten"],
    );
    assert.equal(changed.rowCount, 1);
  };
  const seen = (name: string, core = base) =>
    inTurn(
      "u66",
      async ({ tools, systemPrompt }) => {
        const tool = createAgentTools({ current: tools }).find((entry) => entry.name === "skills")!;
        const result = await tool
          .execute(randomUUID(), { action: "read", name }, undefined, undefined, undefined as never)
          .then(
            (answer) => (answer.content[0] as { text: string }).text,
            (error: Error) => error.message,
          );
        return { indexed: systemPrompt.includes(`about ${name}`), loaded: result };
      },
      core,
    );
  for (const app of [built, keyless]) await seedMembers(app.app, [testMember("u66")]);
  await publish(built, "kept-66");
  const changed = await publish(built, "changed-66");
  const before = await seen("changed-66");
  assert.equal(before.indexed, true);
  assert.match(before.loaded, /as signed/);
  await rewrite(config.databaseUrl!, changed);
  for (let turn = 0; turn < 2; turn++) {
    const withheld = await seen("changed-66");
    assert.equal(withheld.indexed, false);
    assert.doesNotMatch(withheld.loaded, /# rewritten|as signed/);
    const intact = await seen("kept-66");
    assert.equal(intact.indexed, true);
    assert.match(intact.loaded, /kept-66 as signed/);
  }
  const reports = (await built.auditLog.events(testTenant)).filter((e) => e.action === "skill.signature_mismatch");
  assert.deepEqual(
    reports.map((e) => e.resource),
    [changed],
  );
  await rewrite(own, await publish(keyless, "unkeyed-66"));
  const served = await seen("unkeyed-66", keylessBase);
  assert.equal(served.indexed, true);
  assert.match(served.loaded, /# rewritten/);
  const listed = await browser(ADMIN, "GET", "/v1/admin/skills?scope=personal:u66");
  assert.equal(listed.status, 200, JSON.stringify(listed.json));
  assert.ok((listed.json.skills as Json[]).some((skill) => skill.id === changed));
});

test("PRM-469: a Slack history rate limit in a person's turn tells that person, once a minute per channel, and only over an https setup URL", async (t) => {
  let skew = 0;
  const now = performance.now.bind(performance);
  t.mock.method(performance, "now", () => now() + skew);
  const signing = "plain plain plain";
  const spare = createHttpServer();
  const port = await listen(spare);
  await close(spare);
  const start = (webUiPublicUrl: string) =>
    startSlackPlugin(
      {
        botToken: "plain",
        signingSecret: signing,
        eventsMode: "http",
        eventsPort: port,
        apiUrl: slackUrl,
        identityEmail: "1",
        installationId: "plain",
        sharedServiceUrl: "https://slack.example.com",
        webUiPublicUrl,
      },
      built.slackCore,
      testTenant,
    );
  let sequence = 0;
  const nextTs = () => `${Math.floor(Date.now() / 1000)}.${String(++sequence).padStart(6, "0")}`;
  const deliver = async (event: Json) => {
    const body = JSON.stringify({ type: "event_callback", team_id: "T1", event_id: `Ev${randomUUID()}`, event });
    const at = String(Math.floor(Date.now() / 1000));
    const signature = `v0=${createHmac("sha256", signing).update(`v0:${at}:${body}`).digest("hex")}`;
    const headers = {
      "content-type": "application/json",
      "x-slack-request-timestamp": at,
      "x-slack-signature": signature,
    };
    const res = await realFetch(`http://127.0.0.1:${port}/slack/events`, { method: "POST", headers, body });
    assert.equal(res.status, 200);
  };
  const say = async (user: string, channel: string, text = "hello", thread = nextTs()) => {
    const ran = turns.length;
    const ts = nextTs();
    const dm = channel.startsWith("D");
    await deliver({
      type: dm ? "message" : "app_mention",
      channel,
      channel_type: { C: "channel", D: "im", G: "group" }[channel[0]!],
      user,
      text: dm ? text : `${text} <@UBOT>`,
      ts,
      thread_ts: thread,
    });
    await settle(() => turns.length > ran);
    return thread;
  };
  const sent = () =>
    slackCalls
      .filter((call) => call.form.get("text")?.includes("temporarily limiting"))
      .map(({ method, form }) => [method, form.get("channel"), form.get("user") ?? form.get("thread_ts")]);
  let seen = 0;
  const fresh = () => {
    const all = sent();
    const added = all.slice(seen);
    seen = all.length;
    return added;
  };
  const whisper = (channel: string, user: string) => ["chat.postEphemeral", channel, user];
  const reads = () => slackCalls.filter((call) => /^conversations\.(history|replies)$/.test(call.method)).length;
  const toolRead = async (turn: AgentTurnInput, read: "readThread" | "whatsNew" = "readThread") => {
    const before = reads();
    limited = true;
    await turn.tools[read]();
    limited = false;
    assert.ok(reads() > before);
  };
  const originOf = async (turn: AgentTurnInput) => (await built.runs.get(turn.runId!))?.request.origin?.kind;
  const held = async (
    user: string,
    channel: string,
    use: (turn: AgentTurnInput) => Promise<void>,
    thread = nextTs(),
  ) => {
    const name = randomUUID();
    await say(user, channel, `!hold ${name}`, thread);
    const key = channel.startsWith("D") ? name : `${name} @qm`;
    await settle(() => !!mockHeldTurns.get(key));
    try {
      await use(mockHeldTurns.get(key)!);
    } finally {
      mockHeldTurns.release(key);
    }
  };

  let plugin = await start("http://qm.example.com");
  try {
    const quiet = async (channel: string) => {
      const before = reads();
      await say("U1", channel);
      assert.ok(reads() > before);
      assert.deepEqual(fresh(), []);
    };
    limited = true;
    await quiet("C4");
    await plugin.stop();
    plugin = await start("https://qm.example.com");
    limited = false;
    broken = true;
    await quiet("C7");
    broken = false;
    limited = true;
    await say("U1", "C8");
    assert.deepEqual(fresh(), [whisper("C8", "U1")]);

    await say("U1", "C1");
    assert.deepEqual(fresh(), [whisper("C1", "U1")]);
    assert.match(
      slackCalls.findLast((call) => call.form.get("text")?.includes("temporarily"))!.form.get("text")!,
      /<https:\/\/qm\.example\.com\//,
    );
    await quiet("C1");
    await say("U2", "C1");
    assert.deepEqual(fresh(), [whisper("C1", "U2")]);
    await say("U1", "G1");
    assert.deepEqual(fresh(), [whisper("G1", "U1")]);
    const thread = nextTs();
    await say("U1", "D1", "hello", thread);
    assert.deepEqual(fresh(), [["chat.postMessage", "D1", thread]]);
    skew += 61_000;
    await say("U1", "C1");
    assert.deepEqual(fresh(), [whisper("C1", "U1")]);

    limited = false;
    const looked = () => slackCalls.filter((c) => c.method === "users.lookupByEmail").map((c) => c.form.get("email"));
    const lookups = looked().length;
    await held("U1", "C2", async (turn) => {
      assert.deepEqual(fresh(), []);
      await toolRead(turn);
      await settle(() => sent().length > seen);
      assert.deepEqual(fresh(), [whisper("C2", "U1")]);
      assert.deepEqual(looked().slice(lookups), ["u1@example.com"]);
    });
    await held("U1", "C9", async (turn) => {
      await toolRead(turn, "whatsNew");
      assert.deepEqual(fresh(), [whisper("C9", "U1")]);
    });
    limited = true;
    await quiet("C2");
    limited = false;

    const root = await say("U1", "C5");
    skew += 61_000;
    const ambientName = randomUUID();
    const ran = turns.length;
    await deliver({
      type: "message",
      channel: "C5",
      channel_type: "channel",
      user: "U1",
      text: `!hold ${ambientName}`,
      ts: nextTs(),
      thread_ts: root,
    });
    await settle(() => turns.length > ran && !!mockHeldTurns.get(ambientName));
    try {
      const turn = mockHeldTurns.get(ambientName)!;
      assert.equal(await originOf(turn), "ambient");
      await toolRead(turn);
      assert.deepEqual(fresh(), []);
    } finally {
      mockHeldTurns.release(ambientName);
    }

    await held("U1", "C10", async (turn) => {
      await toolRead(turn);
      assert.deepEqual(fresh(), [whisper("C10", "U1")]);
    });
  } finally {
    limited = false;
    broken = false;
    await plugin.stop();
  }
});

test("PRM-1316: an audit row the database cannot take leaves one error log entry coded audit_persist_failed under the row's scope", async () => {
  const scope = "channel:C1316";
  await sql(
    config.databaseUrl!,
    `CREATE FUNCTION lose_connection() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_terminate_backend(pg_backend_pid()); RETURN NEW; END $$;
     CREATE TRIGGER lose_connection BEFORE INSERT ON audit_log FOR EACH ROW WHEN (NEW.scope_label = '${scope}' AND NEW.action = 'ambient-policy.update') EXECUTE FUNCTION lose_connection()`,
  );
  const errors = async () => {
    const res = await browser(ADMIN, "GET", "/v1/admin/errors?limit=200&scope=org:default-org");
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return (res.json.errors as Json[]).filter(
      (entry) => entry.code === "audit_persist_failed" && entry.scopeLabel === scope,
    );
  };
  try {
    assert.deepEqual(await errors(), []);
    const orders = "answer questions";
    const saved = await browser(ADMIN, "PUT", `/v1/admin/scopes/${scope}/ambient-policy`, { orders, bots: {} });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
    await built.auditLog.events(testTenant);
    const found = await errors();
    assert.equal(found.length, 1, JSON.stringify(found));
    assert.match(found[0]!.message, /terminat/);
  } finally {
    await sql(config.databaseUrl!, "DROP TRIGGER lose_connection ON audit_log; DROP FUNCTION lose_connection()");
  }
});

test("PRM-1487: an agent calling the same turn-carried action twice on one loop item in the same millisecond gets both runs carried out", async (t) => {
  await seedMembers(built.app, [testMember("u1487")]);
  await built.featureFlags.setEnabled("inbox_loops", personalScope("u1487"), true, "u1487");
  const made = await browser("u1487", "POST", "/v1/loops", {
    name: "loop 1487",
    playbook: "triage the items",
    successCondition: "each item is handled",
  });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const loop = `/v1/loops/${made.json.loop.id}`;
  await inTurn("u1487", async ({ tools }) => {
    const call = (path: string, body: Json) => tools.selfApi!("POST", `${loop}${path}`, body);
    const item = { dedupeKey: "one", title: "one", receivedAt: 1234, sourcePayload: {} };
    const put = await call("/items", { items: [item] });
    assert.equal(put.status, 200, JSON.stringify(put.body));
    const listed = await browser("u1487", "GET", `${loop}/items`);
    const id = (listed.json.items as Json[])[0]!.id;
    const ran = turns.length;
    const instant = Date.now();
    const clock = t.mock.method(Date, "now", () => instant);
    const act = () => call(`/items/${id}/action`, { kind: "archive" });
    const both = await Promise.all([act(), act()]).finally(() => clock.mock.restore());
    assert.deepEqual(
      both.map((res) => res.status),
      [200, 200],
      JSON.stringify(both.map((res) => res.body)),
    );
    assert.equal(turns.length - ran, 2);
  });
});
