import "./support/auto-fake-sprites.ts";
import { after, afterEach, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { seal } from "../plugins/chassis/src/sealed.ts";
import { deriveKey } from "../plugins/portal/src/session.ts";
import { createAgent } from "../src/agent/agent-run.ts";
import { createServer } from "../src/api/server.ts";
import type { Config } from "../src/config.ts";
import { createModelRoutes } from "../src/model/model-route.ts";
import { GENERIC_CHAT, chatContainer } from "../src/surfaces/generic-chat/protocol.ts";
import { configurePublicFetch } from "../src/util/network.ts";
import { personalScope, scopeId, type ScopeId } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { selectDefaultSandbox } from "./support/default-sandbox.ts";
import { channelPair, privateRoom, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { anthropicStream } from "./support/gateway-stream.ts";
import { startMcpTestServer } from "./support/mcp-test-server.ts";
import { createMockAgent, mockHeldTurns } from "./support/mock-agent.ts";
import { settle, settlesTo } from "./support/settle.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "room-computer-source".repeat(3);
const CAPABILITY_SECRET = "room-computer-agent".repeat(3);
const IDENTITY_SECRET = "room-computer-person".repeat(3);
const SESSION_SECRET = "room-computer-cookie".repeat(3);
const ORIGIN = "https://qm.example.com";

const listen = async (server: Server) => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};
const close = (server: Server) => new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());

const titleRequests: string[] = [];
let titleReply = "定例の議題案";
const titleModel = createHttpServer((req, res) => {
  let raw = "";
  req.setEncoding("utf8");
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    titleRequests.push(raw);
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(anthropicStream(titleReply));
  });
});

let slackMatches: string[] = [];
let slackDown = "";
const slack = createHttpServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const method = req.url!.split("/").at(-1)!;
    const ts = String(Math.floor(Date.now() / 1000) - 5);
    const messages = [{ ts, user: "U_ADA", text: "hi" }];
    const answers: Record<string, Json> = {
      "auth.test": { user_id: "U_ME", url: "https://team.example.com/" },
      "search.messages": { messages: { matches: slackMatches.map((id) => ({ ts, user: "U_ADA", channel: { id } })) } },
      "conversations.info": { channel: { is_im: true } },
      "conversations.history": { messages },
      "conversations.replies": { messages },
      "users.info": { user: { real_name: "Ada" } },
    };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify(method === slackDown ? { ok: false, error: "fatal_error" } : { ok: true, ...answers[method] }),
    );
  });
});

const config = testConfig({
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  slack: { apiUrl: await listen(slack) } as Config["slack"],
  workers: 8,
  memoryCaptureQuietMs: 3_600_000,
});
const titler = createAgent({
  routes: createModelRoutes({
    defaultModelId: "claude-opus-4-8",
    modelGateway: {
      url: await listen(titleModel),
      apiKey: "plain plain plain",
      apiKeyHeader: "api-key",
      models: { "claude-haiku-4-5": "title-model" },
    },
  }),
  titleModelId: "claude-haiku-4-5",
});

const ROOMS = [
  { marker: "staging deploys", fact: "Staging deploys moved to Friday", scope: scopeId("channel", "C_ENG") },
  { marker: "pager rotation", fact: "Pager rotation swaps to Omar", scope: scopeId("group", "G_OPS") },
  {
    marker: "beta cutoff",
    fact: "Beta cutoff is December 18",
    scope: scopeId("group", chatContainer({ surface: GENERIC_CHAT, account: "acc1", kind: "group", chat: "ops" })),
  },
];
const extractions: string[] = [];
const model = createMockAgent();
const agent = {
  agent: {
    ...model,
    generateTitle: (transcript: string) => titler.generateTitle!(transcript),
    oneShot: async (system, prompt, purpose) => {
      if (purpose === "decision") return JSON.stringify({ state: "noise", reason: "greeting", waiting_ts: null });
      const room = ROOMS.find((entry) => prompt.includes(entry.marker));
      if (!room) return model.oneShot!(system, prompt);
      extractions.push(prompt);
      return JSON.stringify([{ text: room.fact, sensitivity: "ordinary" }]);
    },
    runTurn: (turn) =>
      model.runTurn({
        ...turn,
        input: turn.input.split("\n").find((line) => line.startsWith("!hold ")) ?? turn.input,
      }),
  },
} satisfies Parameters<typeof buildApp>[1];
const built = stopAtEnd(buildApp(config, agent));
const server = createServer(built.app, {
  ...testCore(built),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
  portalSession: { secret: SESSION_SECRET, maxAgeSeconds: 3600 },
  portalUrl: ORIGIN,
});
const held = new Set<string>();
let base = "";

before(async () => {
  built.runtime.start();
  base = await listen(server);
});

afterEach(() => {
  for (const name of held) mockHeldTurns.release(name);
  held.clear();
});

after(async () => {
  await Promise.all([server, slack, titleModel].map(close));
});

async function send(method: string, target: string, headers: Record<string, string>, raw?: string) {
  const res = await fetch(`${base}${target}`, { method, headers, ...(raw ? { body: raw } : {}) });
  return { status: res.status, json: (await res.json()) as Json };
}

function browser(person: string, method: string, path: string, body?: Json) {
  const raw = body && JSON.stringify(body);
  const target = withSourceAuthNonce(`${path}?principalId=${person}`, SECRET);
  const identity = mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET);
  const headers = { ...signedHeaders(SECRET, method, target, raw), [PORTAL_IDENTITY_HEADER]: identity };
  return send(method, target, headers, raw);
}

function signedIn(person: string, method: string, path: string, raw?: string) {
  const iat = Math.floor(Date.now() / 1000);
  const session = { k: "session", sub: person, org: "default-org", iat, exp: iat + 600 };
  const cookie = `portal_session=${encodeURIComponent(seal(session, deriveKey(SESSION_SECRET, "portal.session.v1")))}`;
  const headers = { cookie, origin: ORIGIN, "sec-fetch-site": "same-origin", "content-type": "text/plain" };
  return send(method, path, headers, raw);
}

const people = (...ids: string[]) =>
  seedMembers(
    built.app,
    ids.map((id) => testMember(id)),
  );
const roster = (channel: string, ...ids: string[]) =>
  seedChannels(
    built.app,
    [privateRoom(channel, channel.toLowerCase())],
    ids.map((id) => channelPair(channel, id)),
  );

async function heldTurn(person: string, channel?: string) {
  const name = randomUUID();
  const audience = [{ externalId: person, type: "internal" }];
  const where = channel ? { kind: "channel", channelRef: channel, publishMembers: audience } : { kind: "dm" as const };
  const turn = await browser(person, "POST", "/v1/turns", {
    surface: "web",
    actor: { externalId: person },
    conversation: { ...where, threadRef: `web:${person}:${name}`, audience },
    text: `!hold ${name}`,
    origin: { kind: "human" },
    async: true,
  });
  assert.equal(turn.status, 202, JSON.stringify(turn.json));
  held.add(name);
  await settle(async () => !!mockHeldTurns.get(name));
  return { tools: mockHeldTurns.get(name)!.tools, runId: turn.json.runId as string };
}

test("PRM-78: a conversation's title is asked for in the person's language, and Japanese brackets and 。！、 are stripped like Latin ones", async () => {
  await people("U-title");
  const text = "@AMATE 定例の議題案を3つ出して";
  const turn = await browser("U-title", "POST", "/v1/turns", {
    surface: "web",
    actor: { externalId: "U-title" },
    conversation: { kind: "dm", threadRef: `web:U-title:${randomUUID()}` },
    text,
    origin: { kind: "human" },
  });
  assert.equal(turn.status, 200, JSON.stringify(turn.json));
  await settle(() => titleRequests.length > 0);
  const asked = titleRequests[0]!;
  assert.ok(asked.includes(text));
  assert.match(asked, /Write the title in the language the user writes in/);
  const titled = async (reply: string) => {
    titleReply = reply;
    const res = await browser("U-title", "POST", `/v1/sessions/${turn.json.sessionId}/title`, {
      principalId: "U-title",
    });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return res.json.title as string;
  };
  for (const [reply, title] of [
    ['"Review the agenda"', "Review the agenda"],
    ['"Review the agenda."', "Review the agenda"],
    ["Review the agenda!", "Review the agenda"],
    ["「議事録の下書き」", "議事録の下書き"],
    ["『議事録の下書き』", "議事録の下書き"],
    ["議事録の下書き。", "議事録の下書き"],
    ["議事録の下書き！", "議事録の下書き"],
    ["議事録の下書き、", "議事録の下書き"],
    ["「定例の議題案を3つ出す」。", "定例の議題案を3つ出す"],
    ["「議題を決める。」", "議題を決める"],
    ["『議題を決める！』", "議題を決める"],
    ["「qm-launch」の色を変える", "「qm-launch」の色を変える"],
    ["「仕様」と「試験」", "「仕様」と「試験」"],
  ] as const)
    assert.equal(await titled(reply), title, reply);
});

test("PRM-349: only a good inbox sync moves the mark of its last good sync", async () => {
  const person = "U_inbox";
  await people(person);
  await built.featureFlags.setEnabled("inbox_loops", personalScope(person), true, person);
  await built.connectorTokens.setConnectorToken("slack.com", person, { accessToken: "plain plain plain" });
  const made = await browser(person, "POST", "/v1/loops/inbox/sync-cron", { everyMs: 3_600_000 });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const inbox = (made.json.loops as Json[]).find((entry) => entry.loop.surface === "inbox:slack")!;
  const id = inbox.loop.id as string;
  const cronId = inbox.syncCron.id as string;
  const loop = async () => (await browser(person, "GET", `/v1/loops/${id}`)).json.loop;
  const mark = async () => (await loop()).lastScanAt as number | undefined;
  const runs = async () => (await browser(person, "GET", `/v1/crons/${cronId}/runs`)).json.runs as Json[];
  const sync = async () => {
    const earlier = (await runs()).length;
    const started = await browser(person, "POST", `/v1/crons/${cronId}/run`, {});
    assert.equal(started.status, 200, JSON.stringify(started.json));
    let latest: Json | undefined;
    await settle(async () => {
      const all = (await runs()).sort((a, b) => b.firedAt - a.firedAt);
      latest = all[0];
      return all.length > earlier && ["silent", "failed"].includes(latest!.status);
    });
    return latest!;
  };
  assert.equal(await mark(), undefined);
  assert.equal((await sync()).status, "silent");
  const first = await mark();
  assert.ok(first);

  slackDown = "search.messages";
  const unscanned = await sync();
  assert.equal(unscanned.status, "silent");
  assert.match(unscanned.note, /failures/);
  assert.equal(await mark(), first);

  slackDown = "conversations.history";
  slackMatches = ["DNEW"];
  assert.equal((await sync()).status, "failed");
  assert.equal(await mark(), first);
  assert.equal((await loop()).consecutiveFailedFires, 1);

  slackDown = "";
  const ledger = built.loops.items;
  const byLoop = ledger.byLoop;
  let broken = 2;
  ledger.byLoop = async (loopId) => {
    if (loopId === id && broken-- > 0) throw new Error("ledger unavailable");
    return byLoop(loopId);
  };
  try {
    assert.equal((await sync()).status, "failed");
  } finally {
    ledger.byLoop = byLoop;
  }
  assert.equal(await mark(), first);
  assert.equal((await loop()).consecutiveFailedFires, 2);

  const added = await browser(person, "POST", `/v1/loops/${id}/ingestion`, {
    kind: "slack",
    secret: "plain plain plain",
    teamId: "T1",
    channels: ["C1"],
  });
  assert.equal(added.status, 201, JSON.stringify(added.json));
  const ts = Math.floor(Date.now() / 1000);
  const event = JSON.stringify({
    team_id: "T1",
    event_id: randomUUID(),
    event: { type: "message", channel: "C1", channel_type: "channel", ts: `${ts}.000100`, user: "U_ADA", text: "hi" },
  });
  const signature = createHmac("sha256", "plain plain plain").update(`v0:${ts}:${event}`).digest("hex");
  const pushed = await fetch(`${base}/v1/loop-ingress/${added.json.source.id}`, {
    method: "POST",
    headers: { "x-slack-signature": `v0=${signature}`, "x-slack-request-timestamp": String(ts) },
    body: event,
  });
  assert.equal(pushed.status, 202, await pushed.text());
  await built.scheduler.tick();
  await settle(async () => (await loop()).consecutiveFailedFires === 0);
  assert.equal(await mark(), first);

  assert.equal((await sync()).status, "silent");
  assert.ok((await mark())! > first);
});

test("PRM-485: an MCP tool call from a turn is audited as mcp.call under the room's scope, with the run id and the caller", async (t) => {
  const remote = await startMcpTestServer(t, { stateless: true, json: true });
  configurePublicFetch(new Set([new URL(remote.url).origin]), () => false);
  t.after(async () => configurePublicFetch(new Set()));
  await people("U-mcp");
  await roster("C1", "U-mcp");
  await built.mcpServers.put({
    id: "crm",
    name: "crm",
    url: remote.url,
    auth: "none",
    catalog: true,
    readOnly: true,
    enabled: true,
    updatedAt: Date.now(),
    updatedBy: "admin",
  });
  const { tools, runId } = await heldTurn("U-mcp", "C1");
  assert.ok(runId);
  const calls = async () => (await built.auditLog.events(testTenant)).filter((event) => event.action === "mcp.call");
  assert.equal((await calls()).length, 0);
  assert.equal(await tools.callMcpTool("crm", { operation: "invoke", tool: "query" }), "ran query");
  await settle(async () => (await calls()).length > 0);
  const [row, ...rest] = await calls();
  assert.equal(rest.length, 0);
  assert.equal(row!.scopeLabel, "channel:C1");
  assert.equal(row!.detail, JSON.stringify({ runId }));
  assert.equal(row!.principalId, "U-mcp");
});

test("PRM-748: uploading into a channel the person is not in, or into another person's scope, is refused and they own no file", async () => {
  await people("U1", "U3");
  await roster("C748", "U1");
  const data = "brief";
  const sha = createHash("sha256").update(data).digest("hex");
  const upload = (scope: ScopeId) =>
    signedIn("U3", "POST", `/v1/files/upload?sha=${sha}&name=brief.txt&scope=${scope}`, data);
  const files = async (person: string) => {
    const res = await signedIn(person, "GET", "/v1/files");
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return res.json;
  };
  const untouched = await files("U1");
  for (const scope of [scopeId("channel", "C748"), personalScope("U1")]) {
    const refused = await upload(scope);
    assert.deepEqual([refused.status, refused.json.error], [403, "forbidden"], scope);
    assert.deepEqual((await files("U3")).owned, [], scope);
    assert.deepEqual(await files("U1"), untouched, scope);
  }
  const own = await upload(personalScope("U3"));
  assert.equal(own.status, 200, JSON.stringify(own.json));
  await roster("C748", "U1", "U3");
  const joined = await upload(scopeId("channel", "C748"));
  assert.equal(joined.status, 200, JSON.stringify(joined.json));
});

test("PRM-1262: one tick of passive channel capture writes each room's facts into that room's notebook, and a second tick asks the model nothing more", async (t) => {
  const [maya, sam] = ["maya@example.com", "sam@example.com"];
  await seedMembers(built.app, [
    { ...testMember(maya), slackId: "U01MAYA01" },
    { ...testMember(sam), slackId: "U02SAM002" },
  ]);
  await seedChannels(
    built.app,
    [privateRoom("C_ENG", "eng")],
    [maya, sam].map((id) => channelPair("C_ENG", id)),
  );
  const chat = ROOMS[2]!.scope.slice("group:".length);
  await built.directory.upsertGroup(testTenant, "G_OPS", [maya, sam], "slack", Date.now());
  await built.directory.upsertGroup(testTenant, chat, [maya, sam], GENERIC_CHAT, Date.now());
  const message = (container: string, kind: "channel" | "group", authorId: string, marker: string) => ({
    container,
    kind,
    authorId,
    ts: "1700000001.000100",
    text: `About the ${marker}`,
  });
  const ingest = async (event: ReturnType<typeof message>) => {
    const raw = JSON.stringify({ surface: "slack", events: [event] });
    const target = withSourceAuthNonce("/v1/surface-cache/ingest", SECRET);
    const res = await send("POST", target, signedHeaders(SECRET, "POST", target, raw), raw);
    assert.equal(res.status, 200, JSON.stringify(res.json));
  };
  const passive = stopAtEnd(buildApp({ ...config, memoryCaptureQuietMs: 0 }, agent));
  await ingest(message("C_ENG", "channel", "U01MAYA01", ROOMS[0]!.marker));
  await ingest(message("G_OPS", "group", "U02SAM002", ROOMS[1]!.marker));
  await built.surfaceCache.ingest([{ ...message(chat, "group", maya, ROOMS[2]!.marker), surface: GENERIC_CHAT }]);
  const cache = passive.surfaceCache;
  const claim = cache.claimPassiveMemoryTenants;
  let ticks = 0;
  cache.claimPassiveMemoryTenants = () => {
    ticks++;
    return claim.call(cache);
  };
  const notebooks = () => Promise.all(ROOMS.map((room) => built.memory.read(room.scope)));
  t.mock.timers.enable({ apis: ["setInterval"] });
  try {
    passive.runtime.start();
    const tickUntil = (done: () => boolean | Promise<boolean>) =>
      settle(() => {
        t.mock.timers.tick(30_000);
        return done();
      });
    await settle(() => {
      if (!ticks) t.mock.timers.tick(30_000);
      return ticks > 0;
    });
    const written = async () => (await notebooks()).map((text, i) => text.includes(ROOMS[i]!.fact));
    await settlesTo(
      written,
      ROOMS.map(() => true),
    );
    const seen = ticks;
    await tickUntil(() => ticks >= seen + 2);
  } finally {
    await passive.runtime.stop();
    t.mock.timers.reset();
    cache.claimPassiveMemoryTenants = claim;
  }
  for (const [i, text] of (await notebooks()).entries())
    assert.deepEqual(
      ROOMS.map((room) => text.includes(room.fact)),
      ROOMS.map((_, j) => i === j),
    );
  for (const person of [maya, sam]) assert.equal(await built.memory.read(personalScope(person)), "");
  assert.equal(extractions.length, 3);
});

test("PRM-1328: the scratch box in a DM turn names the same scope as the scoped box, and names who the run acts for", async () => {
  await people("U-box");
  await selectDefaultSandbox(built, "U-box", personalScope("U-box"));
  const { tools } = await heldTurn("U-box");
  const out = async (command: string, scratch = false) => {
    const result = await tools.execute(command, scratch ? { scratch: true } : undefined);
    assert.equal(result.code, 0, `${command}: ${result.stderr}`);
    return result.stdout.trim();
  };
  await out("touch only-on-the-scoped-box");
  assert.match(await out("ls"), /only-on-the-scoped-box/);
  assert.doesNotMatch(await out("ls", true), /only-on-the-scoped-box/);
  const scope = await out("printenv QM_SCOPE");
  assert.equal(scope, personalScope("U-box"));
  assert.equal(await out("printenv QM_SCOPE", true), scope);
  assert.equal(await out("printenv QM_ACTOR", true), "U-box");
});
