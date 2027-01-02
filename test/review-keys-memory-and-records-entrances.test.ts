import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import type { AgentTurnInput } from "../src/agent/agent.ts";
import { createAgentTools } from "../src/agent/agent-tools.ts";
import { AUTO_PILOT_REVIEW_AUD, CAPABILITY_TTL_MS } from "../src/auth/capability-token.ts";
import { findingText, TIER_REVIEWER_PROMPT } from "../src/auto-pilot/review.ts";
import { parseMemoryProviderConfig } from "../src/memory/provider-config.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { call, textOut } from "./support/agent-tools-fixtures.ts";
import { selectDefaultSandbox } from "./support/default-sandbox.ts";
import { channelPair, privateRoom, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { anthropicStream } from "./support/gateway-stream.ts";
import { close, listen } from "./support/http-server.ts";
import { createMockAgent } from "./support/mock-agent.ts";
import { settle } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";
import { assertInsideRequest, rerouteOutsideConnections } from "./support/outside-vendors.ts";
import { ownerUrl, testTenant } from "./support/test-tenant.ts";

const ADMIN = "admin-alice";
const ORG = "org:default-org";

const reviewer = { answer: "", asked: [] as string[] };
const tierMarker = JSON.stringify(TIER_REVIEWER_PROMPT.slice(0, 60)).slice(1, -1);
const vendor = createHttpServer((req, res) => {
  let raw = "";
  req.setEncoding("utf8");
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    if (req.method !== "POST") {
      res.writeHead(404);
      return void res.end();
    }
    const tiering = JSON.stringify((JSON.parse(raw) as Json).system).includes(tierMarker);
    reviewer.asked.push(tiering ? "tier" : "review");
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(anthropicStream(tiering ? '{"label": "low-risk", "reason": "copy"}' : reviewer.answer));
  });
});

const scripts = new Map<string, (turn: AgentTurnInput) => Promise<void>>();
const seen: AgentTurnInput[] = [];
const model = createMockAgent();
const app = {
  agent: {
    ...model,
    runTurn: async (turn: AgentTurnInput) => {
      seen.push(turn);
      const script = scripts.get(/!script (\S+)/.exec(turn.input)?.[1] ?? "");
      if (!script) return model.runTurn(turn);
      await turn.emit({ kind: "UserMessage", text: turn.input });
      await script(turn);
      await turn.emit({ kind: "AgentMessage", text: "done" });
      return { reply: "done", modelCalls: 1 };
    },
  },
};

const vendorUrl = await listen(vendor);
after(() => close(vendor));

const outside = rerouteOutsideConnections();
outside.rerouted.set(vendorUrl, vendorUrl);
after(outside.restore);
const realFetch = globalThis.fetch;
globalThis.fetch = (input, init) => {
  assertInsideRequest(new URL(input instanceof Request ? input.url : input));
  return realFetch(input, init);
};
after(() => void (globalThis.fetch = realFetch));

const settings = {
  adminGrants: `${ADMIN}:org_admin`,
  apiBaseUrl: "https://qm.test",
  modelGateway: {
    url: vendorUrl,
    apiKey: "plain plain plain",
    apiKeyHeader: "api-key",
    models: { "claude-opus-5": "review-model", "claude-opus-4-8": "review-model" },
  },
};
const main = signedServer("records", { config: settings, app });
const { built } = main;
const other = signedServer("records", { config: { ...settings, databaseUrl: main.config.databaseUrl! }, app });
const own = signedServer("own-key", {
  config: { anthropicApiKey: "company claude words", openaiApiKey: "company openai words" },
  app,
});
const harness = signedServer("harness", { config: { publicUrl: "https://qm.test" }, app });
const memoryDir = mkdtempSync(join(tmpdir(), "memorable-"));
after(() => rmSync(memoryDir, { recursive: true, force: true }));
const memoryLog = join(memoryDir, "relayed.jsonl");
const relayScript = join(memoryDir, "relay.mjs");
writeFileSync(
  relayScript,
  `import { appendFileSync } from "node:fs";
let raw = "";
process.stdin.on("data", (chunk) => (raw += chunk));
process.stdin.on("end", () => process.argv[3] === "record" && appendFileSync(process.argv[2], raw + "\\n"));
`,
);
const HIDDEN = "fixture-value-for-masking";
const recorded = signedServer("memorable", {
  app,
  config: {
    memoryCaptureQuietMs: 0,
    memoryProviderConfig: parseMemoryProviderConfig(
      JSON.stringify({
        providers: [{ id: "memorable", type: "memorable", bin: [process.execPath, relayScript, memoryLog] }],
        routes: [
          { provider: "default", scopes: ["personal"], capture: "explicit", manage: true },
          { provider: "memorable", scopes: ["personal"], capture: "automatic" },
        ],
      }),
      { PATH: process.env.PATH, SERVICE_TOKEN: HIDDEN },
    )!,
  },
});

type Server = typeof main;

const web = (person: string, chosen?: string) => ({
  surface: "web",
  conversation: { kind: "dm", threadRef: `web:${person}:${randomUUID()}` },
  ...(chosen ? { model: chosen } : {}),
});

async function asOwner(server: Server, sql: string, params: unknown[] = []) {
  const owner = new pg.Client({ connectionString: ownerUrl(server.config.databaseUrl!).toString() });
  await owner.connect();
  try {
    return await owner.query(sql, params);
  } finally {
    await owner.end();
  }
}
before(async () => {
  for (const server of [main, own, harness, recorded])
    await seedMembers(
      server.built.app,
      [ADMIN, "U1", "U2"].map((id) => testMember(id)),
    );
});

function turnRequest(person: string, script: (turn: AgentTurnInput) => Promise<void>, extra: Json = {}) {
  const id = randomUUID();
  scripts.set(id, script);
  return {
    surface: "test",
    actor: { externalId: person },
    origin: { kind: "human" },
    conversation: { kind: "dm", threadRef: `dm:${person}:${id}`, audience: [{ externalId: person }] },
    text: `!script ${id}`,
    ...extra,
  };
}

async function turn(server: Server, person: string, script: (turn: AgentTurnInput) => Promise<void>, extra?: Json) {
  const res = await server.signed(
    person,
    "POST",
    "/v1/turns",
    turnRequest(person, script, { ...web(person), ...extra }),
  );
  assert.equal(res.json.status, "ok", JSON.stringify(res.json));
  return res.json;
}

async function tool(input: AgentTurnInput, name: string, params: Json, approved = true) {
  const found = createAgentTools({ current: input.tools, toolApprovalGate: () => approved }).find(
    (entry) => entry.name === name,
  )!;
  return textOut(await call(found, params));
}

const GIT =
  "export GIT_AUTHOR_NAME=A GIT_AUTHOR_EMAIL=a@example.com GIT_COMMITTER_NAME=A GIT_COMMITTER_EMAIL=a@example.com";

async function checkout(input: AgentTurnInput, change: string) {
  const dir = `repo-${randomUUID().slice(0, 8)}`;
  const command = [
    `${GIT} && mkdir -p ${dir}/src ${dir}/.auto-pilot && cd ${dir} && git init -q -b main`,
    "git remote add origin git@github.com:acme/app.git && echo rules >.auto-pilot/rules.md",
    "echo 'export const a = 1' >src/a.ts && git add -A && git commit -qm base && git checkout -qb change",
    `${change} && git add -A && git commit -qm change && git rev-parse HEAD`,
  ].join(" && ");
  const out = await tool(input, "execute", { command, purpose: "set up the repo" });
  const head = /[0-9a-f]{40}/.exec(out)?.[0];
  assert.ok(head, out);
  return { dir, head };
}

const APP_CHANGE = "echo 'export const a = 2' >src/a.ts";
const review = (input: AgentTurnInput, dir: string) =>
  tool(input, "auto_pilot", { action: "review", dir, base: "main" });

const tokens = { gate: "", memory: "" };
before(async () => {
  const exp = Date.now() + CAPABILITY_TTL_MS;
  tokens.gate = (await main.agentTurn("U1", undefined, { aud: AUTO_PILOT_REVIEW_AUD, exp })).token;
  const mine = personalScope("U2");
  tokens.memory = (await main.agentTurn("U2", mine, { memory: { write: mine, read: [mine] } })).token;
});

const gate = (id: string) => main.send("GET", `/v1/auto-pilot/reviews/${id}`, { "x-agent-capability": tokens.gate });

test("PRM-1263: a finding holds the commit until a person waives it with a reason, and the waiver names them", async () => {
  for (const person of ["U1", "U2"])
    await built.featureFlags.setEnabled("auto_pilot", personalScope(person), true, ADMIN);
  const finding = { file: "src/a.ts", line: 1, guardrail: "SC-1", severity: "high", why: "w", fix: "f" };
  reviewer.answer = `{"verdict": "accept", "findings": [${JSON.stringify(finding)}]}`;
  await selectDefaultSandbox(built, "U2", personalScope("U2"));
  let head = "";
  await turn(main, "U2", async (input) => {
    const made = await checkout(input, APP_CHANGE);
    head = made.head;
    assert.match(await review(input, made.dir), /^\[review request-changes\]/);
  });
  await turn(main, "U1", async (input) => {
    const held = async () => {
      const res = await gate(head);
      assert.deepEqual([res.status, res.json.reviewed, res.json.verdict], [409, false, "request-changes"]);
    };
    await held();
    const waive = (text: string, reason: string, approved = true) =>
      tool(
        input,
        "auto_pilot",
        { action: "waive", id: head, waivers: [{ finding: text, reason }], purpose: "Clear this finding?" },
        approved,
      );
    const shown = findingText({ where: "src/a.ts:1", ...finding });
    assert.match(await waive("something else", "r"), /^\[error\] no finding/);
    await held();
    assert.match(await waive(shown, "   "), /^\[error\] every waiver needs a reason/);
    await held();
    assert.match(await waive(shown, "internal tool only", false), /only the person can waive/);
    await held();
    assert.match(await waive(shown, "internal tool only"), /waived: internal tool only/);
    const cleared = await gate(head);
    assert.deepEqual([cleared.status, cleared.json.reviewed], [200, true]);
    const record = await built.autoPilotReviews!.get(head);
    assert.deepEqual(
      record!.waivers!.map((w) => [w.finding, w.by]),
      [[shown, "U1"]],
    );
  });
});

test("PRM-1264: only a low-risk answer on a readable policy and an unprotected change makes a review mergeable", async (t) => {
  await built.featureFlags.setEnabled("auto_pilot", personalScope("U1"), true, ADMIN);
  reviewer.answer = `{"verdict": "accept", "findings": []}`;
  const free = /Human merge approval: not required by QM\./;
  const needed = /Human merge approval: required by QM\./;
  await selectDefaultSandbox(built, "U1", personalScope("U1"));
  await turn(main, "U1", async (input) => {
    const plain = await checkout(input, APP_CHANGE);
    reviewer.asked.length = 0;
    const passed = await review(input, plain.dir);
    assert.deepEqual(reviewer.asked, ["review", "tier"], passed);
    assert.match(passed, /Tier: low-risk\b/);
    assert.match(passed, free);

    const guarded = await checkout(input, `${APP_CHANGE} && echo skip >.auto-pilot/rules.md`);
    reviewer.asked.length = 0;
    const held = await review(input, guarded.dir);
    assert.match(held, /^\[review accept\]/);
    assert.match(held, /Tier: needs-human\b/);
    assert.match(held, needed);
    assert.deepEqual(reviewer.asked, ["review"]);

    const real = pg.Client.prototype.query as (...args: any[]) => any;
    const broken = t.mock.method(pg.Client.prototype, "query", function (this: pg.Client, ...args: any[]) {
      if (!String(args[0]?.text ?? args[0]).includes("strpos(lower(text")) return real.apply(this, args);
      const failure = new Error("memory_provider_timeout");
      const done = args.at(-1);
      return typeof done === "function" ? done(failure) : Promise.reject(failure);
    });
    const unread = await review(input, plain.dir);
    broken.mock.restore();
    assert.match(unread, /QM could not read this repo's auto-approval policy: .*memory_provider_timeout/);
    assert.match(unread, needed);
  });
});

test("PRM-1540: one protected path, a file moved out of one, or a link sends the whole change to a person", async () => {
  await built.featureFlags.setEnabled("auto_pilot", personalScope("U1"), true, ADMIN);
  reviewer.answer = `{"verdict": "accept", "findings": []}`;
  await selectDefaultSandbox(built, "U1", personalScope("U1"));
  await turn(main, "U1", async (input) => {
    const judged = async (change: string) => {
      const { dir } = await checkout(input, change);
      reviewer.asked.length = 0;
      const said = await review(input, dir);
      return [/Tier: ([a-z-]+)/.exec(said)?.[1], reviewer.asked.includes("tier")];
    };
    assert.deepEqual(await judged(APP_CHANGE), ["low-risk", true]);
    assert.deepEqual(await judged(`${APP_CHANGE} && mkdir auth && echo x >auth/a.ts`), ["needs-human", false]);
    assert.deepEqual(await judged("git mv .auto-pilot/rules.md src/rules.md"), ["needs-human", false]);
    assert.deepEqual(await judged("ln -s a.ts src/link.ts"), ["needs-human", false]);
  });
});

test("PRM-215: a turn on a person's own key never moves to another key, and unusable selections are refused", async () => {
  const { config, userModelCredentials: keys, runtime } = own.built;
  const submit = (person: string, chosen?: string, extra: Json = {}) =>
    own.signed(
      person,
      "POST",
      "/v1/turns",
      turnRequest(person, async () => {}, { ...web(person, chosen), ...extra }),
    );
  await keys.setApiKey("U1", "anthropic", "personal claude words");
  await keys.setApiKey("U1", "openai", "personal openai words");
  await config.setPersonalModelAuth("U1", true, "openai");
  await keys.setApiKey("U2", "anthropic", "second claude words");
  await keys.setApiKey("U2", "openai", "second openai words");
  await config.setPersonalModelAuth("U2", true);

  const queued = await submit("U1", "gpt-5.6-terra", { async: true });
  const picked = await submit("U2", "claude-sonnet-5", { async: true });
  const unpicked = await submit("U2", undefined, { async: true });
  const { sessions } = own.built;
  const [parent, helper] = await Promise.all(
    ["parent", "helper"].map((name) =>
      sessions.getOrCreateByThread(`web:U2:${name}-${randomUUID()}`, "dm", personalScope("U2")),
    ),
  );
  for (const session of [parent!, helper!]) await sessions.addParticipant(session.id, "U2");
  await sessions.setParentSession(helper!.id, parent!.id);
  await config.setPurposeRuntime("subagent", { modelId: "claude-sonnet-5" });
  const conversation = { kind: "dm", threadRef: helper!.threadRef };
  const inHelper = await submit("U2", undefined, { async: true, conversation });
  const byAccount = await submit("U2", undefined, { async: true, modelAccount: "anthropic" });
  const scheduled = await submit("U2", "claude-sonnet-5", {
    async: true,
    surface: "cron",
    origin: { kind: "automation", fire: true },
    conversation: { kind: "dm", threadRef: `cron:${randomUUID()}`, audience: [{ externalId: "U2" }] },
  });
  assert.ok(queued.json.runId, JSON.stringify(queued.json));
  const dropped = await own.signed("U1", "POST", "/v1/user-model-auth/disconnect", {
    principalId: "U1",
    provider: "chatgpt",
  });
  assert.equal(dropped.status, 200, JSON.stringify(dropped.json));
  await keys.delete("U2", "anthropic");
  seen.length = 0;
  runtime.start();
  const finished = await own.built.runs.waitFor(queued.json.runId, 10_000);
  assert.equal(finished.status, "failed", JSON.stringify(finished.result));
  assert.match(JSON.stringify(finished.result), /personal AI account is unavailable/);
  for (const [decided, reason] of [
    [picked, /connected AI account cannot serve this model/],
    [inHelper, /connected AI account cannot serve this model/],
    [byAccount, /personal AI account is unavailable/],
    [scheduled, /claude-sonnet-5 can't run here/],
  ] as const) {
    assert.ok(decided.json.runId, JSON.stringify(decided.json));
    const unserved = await own.built.runs.waitFor(decided.json.runId, 10_000);
    assert.equal(unserved.status, "failed", JSON.stringify(unserved.result));
    assert.match(JSON.stringify(unserved.result), reason);
  }
  assert.equal((await own.built.runs.waitFor(unpicked.json.runId, 10_000)).status, "done");
  assert.deepEqual(
    seen.map((turn) => turn.providerKeys),
    [{ openai: "second openai words" }],
  );
  await keys.delete("U2", "openai");
  await config.clearPurposeRuntime("subagent");

  await keys.setApiKey("U1", "openai", "personal openai words");
  await config.setPersonalModelAuth("U1", true, "openai");
  const refused = async (person: string, chosen: string) => {
    seen.length = 0;
    const res = await submit(person, chosen);
    assert.deepEqual([res.status, res.json.status], [403, "refused"], `${chosen}: ${JSON.stringify(res.json)}`);
    assert.equal(seen.length, 0, chosen);
  };
  const accepted = async (chosen: string) => {
    seen.length = 0;
    const res = await submit("U1", chosen);
    assert.equal(res.json.status, "ok", JSON.stringify(res.json));
    assert.deepEqual(seen[0]!.providerKeys, { openai: "personal openai words" });
  };
  await accepted("gpt-5.6-terra");
  await refused("U1", "claude-sonnet-5");
  await config.setWebuiModels(ORG, ["gpt-5.6-sol"]);
  await refused("U1", "gpt-5.6-terra");
  await accepted("gpt-5.6-sol");
  await config.setWebuiModels(ORG, []);
  await accepted("gpt-5.6-terra");

  await config.setPersonalModelAuth("U2", true);
  await refused("U2", "claude-sonnet-5");
  await keys.setApiKey("U2", "anthropic", "second claude words");
  assert.equal((await submit("U2", "claude-sonnet-5")).json.status, "ok");
});

test("PRM-216: own model keys stay per person and provider, and the picker offers only what the opener's key serves", async () => {
  const { config, userModelCredentials: keys, app: handle } = own.built;
  for (const person of ["U1", "U2"])
    for (const provider of ["anthropic", "openai"] as const) await keys.delete(person, provider);
  await keys.setApiKey("U1", "openai", "personal openai words");
  const status = (person: string, of = person) =>
    own.signed(person, "GET", `/v1/user-model-auth/status?principalId=${of}`);
  const providers = async (person: string) =>
    ((await status(person)).json.connections as Json[]).map((c) => c.provider).sort();
  assert.deepEqual(await providers("U1"), ["openai"]);
  assert.deepEqual(await providers("U2"), []);
  assert.equal((await status("U2", "U1")).status, 403);
  await keys.setApiKey("U2", "anthropic", "second claude words");
  assert.deepEqual(await providers("U2"), ["anthropic"]);
  assert.deepEqual(await providers("U1"), ["openai"]);
  await config.setPersonalModelAuth("U1", true, "openai");
  await config.setPersonalModelAuth("U2", true, "anthropic");
  await seedChannels(handle, [privateRoom("C9", "eng")], [channelPair("C9", "U1"), channelPair("C9", "U2")]);
  const room = scopeId("channel", "C9");
  const listed = async (person: string) => {
    const res = await own.signed(person, "GET", `/v1/runtime-config?principalId=${person}&scopeId=${room}`);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return res.json.models as string[];
  };
  assert.ok((await listed("U1")).includes("gpt-5.6-terra"));
  assert.ok((await listed("U1")).every((id) => !id.includes("claude")));
  assert.ok((await listed("U2")).includes("claude-sonnet-5"));
  assert.ok((await listed("U2")).every((id) => !id.includes("gpt")));
  const choose = (modelId: string) =>
    own.signed("U1", "PUT", "/v1/runtime-config", { principalId: "U1", scopeId: room, modelId });
  await config.setWebuiModels(ORG, ["gpt-5.6-sol"]);
  assert.ok(!(await listed("U1")).includes("gpt-5.6-terra"));
  assert.equal((await choose("gpt-5.6-terra")).status, 400);
  assert.equal((await config.getRuntimeSelectionDurable(room))?.modelId, undefined);
  const chosen = await choose("gpt-5.6-sol");
  assert.equal(chosen.status, 200, JSON.stringify(chosen.json));
  await config.setWebuiModels(ORG, []);
});

test("PRM-1305: an edited fact keeps its capture date, and a deleted one is gone for a fresh service but kept marked", async () => {
  const headers = { "x-agent-capability": tokens.memory, "content-type": "application/json" };
  const agent = (method: string, path: string, body: Json) => main.send(method, path, headers, JSON.stringify(body));
  const captured = await agent("POST", "/v1/memory/facts", { facts: ["Likes black tea", "Parks on level two"] });
  assert.equal(captured.status, 200, JSON.stringify(captured.json));
  const read = async () => {
    const res = await other.signed("U2", "GET", "/v1/memory?principalId=U2");
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return res.json.facts as Json[];
  };
  const stored = await read();
  const tea = stored.find((f) => f.text.includes("black tea"))!;
  const car = stored.find((f) => f.text.includes("level two"))!;
  const edited = await agent("PATCH", "/v1/memory/facts", {
    facts: [{ id: tea.id, text: "(2001-02-03) Likes green tea" }],
  });
  assert.equal(edited.status, 200, JSON.stringify(edited.json));
  const now = (await read()).find((f) => f.id === tea.id)!;
  assert.match(now.text, /green tea/);
  assert.equal(now.createdAt, tea.createdAt);
  const removed = await agent("DELETE", "/v1/memory/facts", { ids: [car.id] });
  assert.equal(removed.status, 200, JSON.stringify(removed.json));
  assert.deepEqual(
    (await read()).map((f) => f.id),
    [tea.id],
  );
  const { rows } = await asOwner(main, "SELECT text, deleted_at FROM memory_facts WHERE text LIKE '%level two%'");
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].deleted_at, null);
});

test("PRM-2071: a value to hide is marked throughout the tool input sent to a memorable service, keeping its shape", async () => {
  const encoded = Buffer.from(HIDDEN).toString("base64");
  const input = (value: string, key: string, wrapped: string) => ({
    path: "notes.txt",
    files: [{ content: `first line\n${wrapped}\nlast`, plain: [value], [key]: 2, kept: 3, flag: true }],
  });
  const request = turnRequest(
    "U1",
    async (running) => {
      await running.emit({ kind: "ToolCall", tool: "execute", callId: "a", body: { command: "ls" } });
      await running.emit({ kind: "ToolResult", tool: "execute", callId: "a", body: { code: 0 } });
      await running.emit({ kind: "ToolCall", tool: "write", callId: "b", body: input(HIDDEN, HIDDEN, encoded) });
      await running.emit({ kind: "ToolResult", tool: "write", callId: "b", body: {} });
    },
    web("U1"),
  );
  request.text += "\nremember that the notes matter";
  const saved = await recorded.signed("U1", "POST", "/v1/turns", request);
  assert.equal(saved.json.status, "ok", JSON.stringify(saved.json));
  const sent = () => {
    try {
      return readFileSync(memoryLog, "utf8").trim().split("\n").filter(Boolean);
    } catch {
      return [];
    }
  };
  await settle(() => sent().length > 0).catch(() => {});
  assert.equal(sent().length, 1, "nothing of the session reached the service");
  const calls = (JSON.parse(sent()[0]!) as Json).workflows[0].tool_calls as Json[];
  const mark = "<redacted:SERVICE_TOKEN>";
  assert.deepEqual(calls[1]!.input, input(mark, mark, mark));
});

test("PRM-2079: the regular sweep resends news a crash kept from starting a turn, and ends a never-connected session", async (t) => {
  await selectDefaultSandbox(harness.built, "U1", personalScope("U1"));
  t.mock.timers.enable({ apis: ["setInterval"] });
  const start = async () => {
    const agent = await harness.agentTurn("U1");
    const res = await fetch(`${harness.url()}/v1/harness-sessions`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-agent-capability": agent.token },
      body: JSON.stringify({ purpose: "fix the test", cwd: "/work", model: "claude-opus", smallModel: "claude-haiku" }),
    });
    const script = await res.text();
    assert.equal(res.status, 201, script);
    await harness.built.runs.complete(agent.runId, agent.leaseToken, { status: "ok", reply: "started" });
    return { id: /harness session (\S+?)"/.exec(script)![1]!, token: /--token '([^']+)'/.exec(script)![1]! };
  };
  const connected = await start();
  const silent = await start();
  const told = async (id: string) =>
    (await harness.built.runs.list({ limit: 100 })).filter((r) => r.request.text?.includes(`harness session ${id}`));
  const crash = t.mock.method(harness.built.runs, "enqueue", async () => {
    throw new Error("core went down");
  });
  const synced = await harness.send(
    "POST",
    "/v1/harness-sessions/sync",
    { authorization: `Bearer ${connected.token}`, "content-type": "application/json" },
    JSON.stringify({
      events: [
        { seq: 1, at: Date.now(), kind: "connected" },
        { seq: 2, at: Date.now(), kind: "turn_done" },
      ],
      commandCursor: 0,
    }),
  );
  assert.equal(synced.status, 200, JSON.stringify(synced.json));
  await settle(() => crash.mock.callCount() > 0);
  crash.mock.restore();
  assert.equal((await told(connected.id)).length, 0);
  harness.built.runtime.start();
  const stateOfSilent = async () =>
    (await harness.built.harness.list(personalScope("U1"))).find((session) => session.id === silent.id)?.state;
  assert.equal(await stateOfSilent(), "starting");
  const age = async (id: string, path: string[], minutes: number) => {
    const { rowCount } = await asOwner(
      harness,
      "UPDATE harness_sessions SET json = jsonb_set(json, $2, to_jsonb((json #>> $2)::bigint - $3::bigint)) WHERE id = $1",
      [id, path, minutes * 60_000],
    );
    assert.equal(rowCount, 1);
  };
  const sweep = async (done: () => Promise<boolean>) => {
    for (let swept = 0; swept < 15 && !(await done()); swept++) {
      t.mock.timers.tick(60_000);
      await settle(done, 1_000).catch(() => {});
    }
  };
  await age(silent.id, ["createdAt"], 59);
  await age(connected.id, ["wakes", "0", "firedAt"], 6);
  await sweep(async () => (await told(connected.id)).length > 0);
  assert.equal((await told(connected.id)).length, 1, "the sweep did not send the news again");
  assert.match((await told(connected.id))[0]!.request.text!, /turn_done/);
  assert.equal((await told(silent.id)).length, 0);
  await age(silent.id, ["createdAt"], 2);
  await sweep(async () => (await told(silent.id)).length > 0);
  assert.equal((await told(silent.id)).length, 1, "the never-connected session was not reported");
  assert.match((await told(silent.id))[0]!.request.text!, /never connected/);
  assert.notEqual(await stateOfSilent(), "starting", "the never-connected session was not ended");
});

test("PRM-1767: what a run did is read on another instance, once each, in order, apart from other runs", async () => {
  const act = (label: string) => async (input: AgentTurnInput) => {
    await input.onTextBlockStart?.("commentary");
    input.onDelta?.("abc");
    await input.emit({ kind: "ToolCall", tool: "execute", callId: label, body: { command: `${label} one` } });
    await input.emit({ kind: "ToolResult", tool: "execute", callId: label, body: { code: 0 } });
    await input.onTextBlockStart?.("final_answer");
    await input.emit({ kind: "ToolCall", tool: "execute", callId: `${label}-2`, body: { command: `${label} two` } });
  };
  const runOf = async (label: string) => {
    const request = turnRequest("U1", act(label), web("U1"));
    const res = await main.signed("U1", "POST", "/v1/turns", { ...request, async: true });
    assert.ok(res.json.runId, JSON.stringify(res.json));
    main.built.runtime.start();
    await built.runs.waitFor(res.json.runId, 10_000);
    return res.json.runId as string;
  };
  const first = await runOf("first");
  const second = await runOf("second");
  for (const [runId, label] of [
    [first, "first"],
    [second, "second"],
  ] as const) {
    const res = await other.signed("U1", "GET", `/v1/runs/${runId}`);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    const entries = res.json.activity as Json[];
    assert.deepEqual(
      entries.map((e) => e.marker ?? `${e.item.kind}:${e.item.body.command ?? e.item.body.code}`),
      ["text_start", `ToolCall:${label} one`, "ToolResult:0", "text_start", `ToolCall:${label} two`],
    );
    const starts = entries.filter((e) => e.marker);
    assert.deepEqual(
      starts.map((e) => e.phase),
      ["commentary", "final_answer"],
    );
    assert.equal(starts[0]!.streamOffset, 0);
    assert.ok(starts[1]!.streamOffset >= 3, JSON.stringify(starts));
    assert.equal(starts[1]!.seq, entries[2]!.item.seq);
  }
});

test("PRM-1817: AI gets no file under an ambiguous name, and loses a file the moment its share or access ends", async () => {
  const { files, app: handle, sessions } = built;
  const put = async (owner: ReturnType<typeof scopeId>, name: string, body: string, createdBy = "U2") => {
    const id = randomUUID().replaceAll("-", "");
    const data = Buffer.from(body);
    const file = { id, ownerScopeId: owner, createdBy, name, path: name, mimetype: "text/plain", data };
    await files!.put({ ...file, direction: "in" });
    return id;
  };
  const share = async (id: string, access: string, by = "U2") => {
    const res = await main.signed(by, "POST", `/v1/shares/file/${id}`, { scope: personalScope("U1"), access });
    assert.equal(res.status, 200, JSON.stringify(res.json));
  };
  const u2 = personalScope("U2");
  const planA = await put(u2, "plan.txt", "PLAN_A");
  const planB = await put(personalScope(ADMIN), "plan.txt", "PLAN_B", ADMIN);
  const lent = await put(u2, "lent.txt", "LENT_BODY");
  for (const id of [planA, lent]) await share(id, "view");
  await share(planB, "view", ADMIN);

  const C7 = scopeId("channel", "C7");
  const roster = (...ids: string[]) =>
    seedChannels(
      handle,
      [privateRoom("C7", "ops")],
      ids.map((id) => channelPair("C7", id)),
    );
  await roster("U1", "U2");
  const posture = await main.signed(ADMIN, "PUT", `/v1/admin/scopes/${ORG}/sharing-posture`, { posture: "open" });
  assert.equal(posture.status, 200, JSON.stringify(posture.json));
  const past = await sessions.getOrCreateByThread(`channel:C7:${randomUUID()}`, "channel", C7);
  await sessions.addParticipant(past.id, "U1");
  const roomFile = await put(C7, "room.txt", "ROOM_BODY");
  const made = await handle.personas!.create("U2", {
    name: "Vault",
    access: [{ scopeId: personalScope("U1"), role: "read" }],
  });
  assert.equal(made.status, "ok", JSON.stringify(made));
  const botId = (made as { value: { id: string } }).value.id;
  const botFile = await put(scopeId("persona", botId), "bot.txt", "BOT_BODY");

  const reader = (input: AgentTurnInput) => (path: string) => tool(input, "files", { action: "read", path });
  const listedAs = async (input: AgentTurnInput, name: string) => {
    const listed = await reader(input)("shared/");
    const path = listed.split("\n").find((line) => line.endsWith(`/${name}`));
    assert.ok(path, listed);
    return path;
  };
  const gone = (text: string, body: string) => {
    assert.doesNotMatch(text, new RegExp(body));
    assert.match(text, /no longer shared/);
  };
  const refusals = async () =>
    (await built.auditLog.events(testTenant))
      .filter((e) => e.action === "sharing.file_read_revoked" && e.status === "refused")
      .map((e) => e.resource);

  await selectDefaultSandbox(built, "U1", personalScope("U1"));
  await turn(main, "U1", async (input) => {
    const read = reader(input);
    const both = await read("shared/plan.txt");
    assert.match(both, /ambiguous shared handle/);
    assert.doesNotMatch(both, /PLAN_[AB]/);
    await share(planA, "none");
    assert.equal(await read("shared/plan.txt"), "PLAN_B");
    assert.equal(await read("shared/lent.txt"), "LENT_BODY");
    await share(lent, "none");
    gone(await read("shared/lent.txt"), "LENT_BODY");
    const room = await listedAs(input, "room.txt");
    assert.equal(await read(room), "ROOM_BODY");
    await roster("U2");
    gone(await read(room), "ROOM_BODY");
  });
  const asBot = async (input: AgentTurnInput) => {
    const read = reader(input);
    const bot = await listedAs(input, "bot.txt");
    assert.equal(await read(bot), "BOT_BODY");
    const closed = await handle.personas!.setAccess("U2", botId, [{ scopeId: u2, role: "owner" }]);
    assert.equal(closed.status, "ok", JSON.stringify(closed));
    gone(await read(bot), "BOT_BODY");
  };
  const chat = web("U1");
  const opened = await turn(main, "U1", async () => {}, chat);
  const worn = await main.signed("U1", "PUT", `/v1/sessions/${opened.sessionId}/persona`, {
    principalId: "U1",
    personaId: botId,
  });
  assert.equal(worn.status, 200, JSON.stringify(worn.json));
  await turn(main, "U1", asBot, chat);
  await settle(async () => (await refusals()).length >= 3).catch(() => {});
  assert.deepEqual((await refusals()).sort(), [lent, roomFile, botFile].sort());
});
