import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createServer } from "../src/api/server.ts";
import { SECURITY_FLAGGED } from "../src/audit/audit-log.ts";
import { CAPABILITY_TTL_MS, CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import { orgScope } from "../src/config.ts";
import { createDeployStore } from "../src/deploy/deploy-store.ts";
import { personalScope, scopeId, type ScopeId } from "../src/types.ts";
import { browserSessionCookie, browserSessionDeps, signedPortalHeaders } from "./support/browser-session.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { channelPair, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { liveRunClaims, liveRunStore } from "./support/live-run.ts";
import { testConfig } from "./support/test-config.ts";
import { testDeployBackings } from "./support/test-database.ts";
import { testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "admin-private-read-secret".repeat(3);
const CAPABILITY_SECRET = "admin-private-read-agent".repeat(3);
const IDENTITY_SECRET = "admin-private-read-person".repeat(3);
const PORTAL = "https://qm.test";
const BOB = personalScope("bob");
const ROOM = scopeId("channel", "C1");
const ROOM_REFUSAL = /reads or changes a person's private things — ask the agent in a DM/;

const config = testConfig({ signingSecret: SECRET, capabilitySecret: CAPABILITY_SECRET, publicWebUrl: PORTAL });
const built = stopAtEnd(buildApp(config));
const server = createServer(built.app, {
  ...testCore(built),
  ...browserSessionDeps,
  runs: liveRunStore(built.runs),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
});
let base = "";

before(async () => {
  await seedMembers(
    built.app,
    ["admin-alice", "mallory", "bob"].map((person) => testMember(person)),
  );
  await seedChannels(
    built.app,
    [{ channelId: "C1", name: "launch", isPrivate: true }],
    [channelPair("C1", "admin-alice"), channelPair("C1", "bob")],
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => {
  server.closeAllConnections();
  return new Promise<void>((resolve) => server.close(() => resolve()));
});

async function read(path: string, headers: Record<string, string>) {
  const res = await fetch(`${base}${path}`, { headers });
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) as Json };
}
const as = (person: string, path: string) => read(`/api/admin${path}`, { cookie: browserSessionCookie(person) });

const signed = (person: string, path: string) =>
  read(`/v1/admin${path}`, {
    ...signedPortalHeaders(SECRET, `/v1/admin${path}`),
    [PORTAL_IDENTITY_HEADER]: mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET),
  });

async function agentIn(scope: ScopeId, path: string) {
  const token = await mintCapabilityToken(
    {
      actorId: "admin-alice",
      scopeId: scope,
      audienceScopeId: scope,
      aud: CONTROL_PLANE_AUD,
      ...liveRunClaims("admin-alice"),
      sessionId: "admin-private-read",
      exp: Date.now() + CAPABILITY_TTL_MS,
    },
    CAPABILITY_SECRET,
  );
  return read(`/v1/admin${path}`, { "x-agent-capability": token });
}

async function given(path: string, via = as): Promise<Json> {
  const answer = await via("admin-alice", path);
  assert.equal(answer.status, 200, answer.text);
  return answer.json;
}

async function closedTo(path: string, content: string, via = as) {
  const outsider = await via("mallory", path);
  assert.deepEqual([outsider.status, outsider.json.error], [403, "forbidden"], outsider.text);
  assert.ok(!outsider.text.includes(content));
  const inDm = await agentIn(personalScope("admin-alice"), path);
  assert.equal(inDm.status, 200, inDm.text);
  assert.ok(inDm.text.includes(content), inDm.text);
  const inRoom = await agentIn(ROOM, path);
  assert.deepEqual([inRoom.status, inRoom.json.error], [403, "forbidden"], inRoom.text);
  assert.match(inRoom.json.message, ROOM_REFUSAL);
}

const readsOf = async (action: string) => [
  ...new Set(
    (await built.auditLog.events(testTenant))
      .filter((event) => event.action === action)
      .map((event) => [event.principalId, event.resource, event.scopeLabel].join(" ")),
  ),
];

async function bobsChat(thread: string, text: string) {
  const threadRef = `web:bob:${thread}`;
  const said = await built.app.turn({
    surface: "web",
    actor: { externalId: "bob" },
    conversation: { kind: "dm", threadRef, audience: [{ externalId: "bob" }] },
    text,
  });
  assert.equal(said.status, "ok");
  return (await built.sessions.getByThread(threadRef))!;
}

test("an admin opens another person's conversation and one entry of it, and a non-admin and the admin's agent in a channel open neither", async () => {
  const chat = await bobsChat("salary", "my salary question");
  const path = `/sessions/${chat.id}`;
  const scope = `?scope=${BOB}`;
  const { items } = await given(path + scope);
  const said = items.find((item: Json) => item.kind === "UserMessage");
  assert.equal(said?.text, "my salary question");
  assert.deepEqual(await readsOf("session.read"), [`admin-alice ${chat.id} ${BOB}`]);
  const entry = `${path}/items/${said.seq}${scope}`;
  assert.equal((await given(entry)).item.text, "my salary question");
  await closedTo(path + scope, "my salary question");
  await closedTo(entry, "my salary question");
});

test("an admin reads what a conversation sent to the model, and a non-admin and the admin's agent in a channel do not", async () => {
  const chat = await bobsChat("model", "hello");
  await built.sessions.recordLlmRequest(chat.id, {
    turnSeq: 7,
    step: 0,
    model: "mock",
    scopeLabel: BOB,
    promptEnvelope: { model: "mock", messages: [{ role: "user", content: "the sealed prompt" }] },
  });
  const path = `/sessions/${chat.id}/llm?scope=${BOB}&turnSeq=7`;
  const { requests } = await given(path);
  assert.deepEqual(
    requests.map((request: Json) => [request.turnSeq, JSON.stringify(request).includes("the sealed prompt")]),
    [[7, true]],
  );
  assert.deepEqual(await readsOf("session.llm.read"), [`admin-alice ${chat.id} ${BOB}`]);
  await closedTo(path, "the sealed prompt");
});

test("an admin lists the files of the person named, and a non-admin and the admin's agent in a channel do not", async () => {
  await built.sessions.getOrCreateByThread("web:mallory:notes", "dm", personalScope("mallory"), undefined, "web");
  for (const [id, owner] of [
    ["bobs-notes", "bob"],
    ["mallorys-notes", "mallory"],
  ] as const)
    await built.files.put({
      id,
      ownerScopeId: personalScope(owner),
      createdBy: owner,
      name: `${id}.txt`,
      path: `notes/${id}.txt`,
      mimetype: "text/plain",
      data: Buffer.from("a private note"),
      direction: "out",
    });
  const path = `/files?scope=${BOB}`;
  const { files } = await given(path);
  assert.deepEqual(
    files.map((file: Json) => [file.name, file.scopeId]),
    [["bobs-notes.txt", BOB]],
  );
  assert.deepEqual(await readsOf("files.read"), [`admin-alice files ${BOB}`]);
  await closedTo(path, "bobs-notes.txt");
});

test("an admin lists the kept Slack channels and reads one, and a non-admin and the admin's agent in a channel do neither", async () => {
  const said = (container: string, containerName: string, text: string) => ({
    container,
    containerName,
    ts: "100.000100",
    authorId: "U1",
    authorName: "Carol",
    text,
    createdAt: 1000,
  });
  await built.app.ingestSurfaceEvents([
    said("C8", "deals", "the offer is ready"),
    said("C9", "lunch", "soup is on the menu"),
  ]);
  const { containers } = await given("/slack-mirror");
  assert.deepEqual(containers.map((container: Json) => container.name).sort(), ["deals", "lunch"]);
  assert.deepEqual(await readsOf("slack_mirror.read"), [`admin-alice slack-mirror ${orgScope()}`]);
  const { messages } = await given("/slack-mirror/messages?container=C8");
  assert.deepEqual(
    messages.map((message: Json) => message.text),
    ["the offer is ready"],
  );
  assert.deepEqual(await readsOf("slack_mirror.messages.read"), [`admin-alice C8 ${orgScope()}`]);
  await closedTo("/slack-mirror", "deals");
  await closedTo("/slack-mirror/messages?container=C8", "the offer is ready");
});

test("an admin lists the scheduled runs of the person named and opens one, and a non-admin and the admin's agent in a channel do neither", async () => {
  const cronOf = (person: string, action: string) =>
    built.app.createCron({
      ownerScopeId: personalScope(person),
      createdBy: person,
      owner: person,
      schedule: { everyMs: 60_000 },
      action,
    });
  const cron = await cronOf("bob", "check my blood test");
  await cronOf("mallory", "water the plants");
  const list = `/crons?scope=${BOB}`;
  const one = `/crons/${cron.id}?scope=${BOB}`;
  const { crons } = await given(list);
  assert.equal(crons.find((row: Json) => row.id === cron.id)?.action, "check my blood test");
  assert.deepEqual([...new Set(crons.map((row: Json) => row.ownerScopeId))], [BOB]);
  assert.equal((await given(one)).cron.action, "check my blood test");
  assert.deepEqual(await readsOf("crons.read"), [`admin-alice crons ${BOB}`, `admin-alice ${cron.id} ${BOB}`]);
  await closedTo(list, "check my blood test");
  await closedTo(one, "check my blood test");
});

test("an admin sees how often a person's kept credential was used, and a non-admin and the admin's agent in a channel do not", async () => {
  await built.serviceCreds.setServiceCredential(BOB, {
    slug: "bobs-search",
    name: "Search",
    secret: "never-shown",
    host: "api.example.com",
  });
  built.credentialUsage.record(testTenant, {
    slug: "bobs-search",
    host: "api.example.com",
    status: "ok",
    scopeLabel: BOB,
    principalId: "bob",
  });
  const path = `/scopes/${encodeURIComponent(BOB)}/credential-usage`;
  const answer = await as("admin-alice", path);
  assert.equal(answer.status, 200, answer.text);
  assert.deepEqual(
    answer.json.summaries.map((row: Json) => [row.slug, row.usageCount]),
    [["bobs-search", 1]],
  );
  assert.ok(!answer.text.includes("never-shown"));
  await closedTo(path, "bobs-search");
});

test("PRM-248: an admin sees whose keys are kept, all of them, counted or one person's, never a secret, and a non-admin and the admin's agent in a channel do not", async () => {
  const keychain = built.keychain!;
  const keep = (ownerId: string, service: string) =>
    keychain.save({ ownerId, service, secret: `${service}-secret`, envKey: "KEPT_TOKEN" });
  const bobs = await keep("bob", "bobs-github");
  const mallorys = await keep("mallory", "mallorys-npm");
  const grant = await keychain.createGrant({
    credentialId: bobs.id,
    ownerId: "bob",
    audienceScopeId: ROOM,
    mode: "standing",
    purpose: "deploys",
  });
  const once = await keychain.createGrant({
    credentialId: mallorys.id,
    ownerId: "mallory",
    audienceScopeId: ROOM,
    mode: "once",
    purpose: "one release",
  });
  const { ask } = await keychain.createAsk({
    credentialId: mallorys.id,
    requesterId: "bob",
    requesterScopeId: ROOM,
    purpose: "releases",
  });
  const ids = (rows: Json[]) => rows.map((row) => row.id).sort();
  const all = await given("/keychain");
  assert.deepEqual(
    [ids(all.credentials), ids(all.grants), ids(all.asks)],
    [[bobs.id, mallorys.id].sort(), [grant.id, once.id].sort(), [ask.id]],
  );
  const ofBob = await given("/keychain?principal=bob");
  assert.deepEqual([ids(ofBob.credentials), ids(ofBob.grants), ofBob.asks], [[bobs.id], [grant.id], undefined]);
  assert.deepEqual(await given("/keychain?summary=1"), { users: 2, standing: 1 });
  assert.deepEqual(await readsOf("keychain.read"), [`admin-alice keychain ${orgScope()}`]);
  const reads = (await built.auditLog.events(testTenant)).filter((event) => event.action === "keychain.read");
  assert.equal(reads.length, 3);
  assert.doesNotMatch(JSON.stringify([all, ofBob]), /-secret/);
  await closedTo("/keychain", "bobs-github");
  await closedTo("/keychain?principal=bob", "bobs-github");
  await closedTo("/keychain?summary=1", "standing");
});

test("an admin lists the skills of the person named, and a non-admin and the admin's agent in a channel do not", async () => {
  for (const person of ["bob", "mallory"])
    await built.skills.create({
      scopeId: personalScope(person),
      createdBy: person,
      manifest: {
        name: `${person}-skill`,
        description: "Files the monthly report",
        requiredCapabilities: [],
        body: "Do it.",
      },
    });
  const path = `/skills?scope=${BOB}`;
  assert.deepEqual(
    (await given(path)).skills.map((skill: Json) => [skill.name, skill.ownerScopeId]),
    [["bob-skill", BOB]],
  );
  assert.deepEqual(await readsOf("skills.read"), [`admin-alice skills ${BOB}`]);
  await closedTo(path, "bob-skill");
});

test("an admin reads why AMATE spoke or kept quiet in a channel, and a non-admin and the admin's agent in a channel do not", async () => {
  for (const [container, reason] of [
    ["C5", "the offer needs an answer"],
    ["C6", "they only talk about lunch"],
  ] as const)
    await built.ambientJudgments!.record({ surface: "slack", container, decision: "act", reason, createdAt: 1000 });
  const path = "/ambient-judgments?container=C5";
  const { judgments, counts } = await given(path);
  assert.deepEqual(
    judgments.map((judgment: Json) => judgment.reason),
    ["the offer needs an answer"],
  );
  assert.deepEqual(counts, { act: 1, ignore: 0, fastlane: 0 });
  assert.deepEqual(await readsOf("ambient_judgments.read"), [`admin-alice C5 ${orgScope()}`]);
  await closedTo(path, "the offer needs an answer");
});

test("an admin reads which emoji AMATE put on a channel's messages, and a non-admin and the admin's agent in a channel do not", async () => {
  for (const [channel, message] of [
    ["C8", "the offer is signed"],
    ["C9", "soup today"],
  ] as const)
    await built.ackEmojiPicks!.record({
      surface: "slack",
      channel,
      ts: "100.000100",
      outcome: "picked",
      picked: "tada",
      message,
      createdAt: 1000,
    });
  const path = "/ack-emoji-picks?container=C8";
  const { picks, counts } = await given(path);
  assert.deepEqual(
    picks.map((pick: Json) => [pick.picked, pick.message]),
    [["tada", "the offer is signed"]],
  );
  assert.deepEqual(counts, { picked: 1, declined: 0 });
  assert.deepEqual(await readsOf("ack_emoji_picks.read"), [`admin-alice C8 ${orgScope()}`]);
  await closedTo(path, "the offer is signed");
});

test("an admin lists the published apps of the person named, and a non-admin and the admin's agent in a channel do not", async () => {
  const apps = createDeployStore(testDeployBackings({}, config.databaseUrl));
  for (const person of ["bob", "mallory"])
    await apps.create({
      ownerScopeId: personalScope(person),
      createdBy: person,
      name: `${person}-budget`,
      entrypoint: "node server.js",
      snapshotDir: "/nowhere",
    });
  const path = `/apps?scope=${BOB}`;
  const listed = await given(path);
  assert.deepEqual(
    listed.apps.map((app: Json) => [app.name, app.ownerScopeId]),
    [["bob-budget", BOB]],
  );
  assert.deepEqual(await readsOf("apps.read"), [`admin-alice apps ${BOB}`]);
  await closedTo(path, "bob-budget");
});

test("an admin reads which outside hosts the work of the person named reached or was refused, and a non-admin and the admin's agent in a channel do not", async () => {
  for (const [person, host] of [
    ["bob", "clinic.example.com"],
    ["mallory", "bank.example.com"],
  ] as const) {
    built.egressAudit.record(testTenant, {
      source: "proxy",
      host,
      allowed: false,
      verdict: "host_denied",
      scopeLabel: personalScope(person),
    });
    built.credentialUsage.record(testTenant, {
      slug: `${person}-key`,
      host: `api.${host}`,
      status: "ok",
      scopeLabel: personalScope(person),
      principalId: person,
    });
  }
  const path = `/egress?scope=${BOB}`;
  const { records, denied } = await given(path);
  assert.deepEqual(
    records
      .filter((row: Json) => row.host.endsWith("clinic.example.com") || row.host.endsWith("bank.example.com"))
      .map((row: Json) => [row.host, row.status])
      .sort(),
    [
      ["api.clinic.example.com", "ok"],
      ["clinic.example.com", "host_denied"],
    ],
  );
  assert.equal(denied, 1);
  assert.deepEqual(await readsOf("egress.read"), [`admin-alice egress ${BOB}`]);
  await closedTo(path, "clinic.example.com");
});

test("an admin reads the errors in the work of the person named, and a non-admin and the admin's agent in a channel do not", async () => {
  for (const person of ["bob", "mallory"])
    built.errors.record(testTenant, {
      category: "turn",
      code: "failed",
      message: `the report of ${person} did not finish`,
      scopeLabel: personalScope(person),
    });
  await built.errors.flush();
  const path = `/errors?scope=${BOB}`;
  const { errors, total } = await given(path);
  assert.deepEqual([errors.map((error: Json) => error.message), total], [["the report of bob did not finish"], 1]);
  assert.deepEqual(await readsOf("errors.read"), [`admin-alice errors ${BOB}`]);
  await closedTo(path, "the report of bob did not finish");
});

test("an admin's signed request lists the messages stopped as unsafe, and a non-admin and the admin's agent in a channel do not", async () => {
  for (const [action, detail] of [
    [SECURITY_FLAGGED, "asked for a password"],
    ["sign_in", "signed in with a passkey"],
  ] as const)
    built.auditLog.record(testTenant, {
      at: 1000,
      principalId: "bob",
      action,
      resource: "slack",
      scopeLabel: BOB,
      detail,
    });
  const path = "/security/flags";
  const { flags } = await given(path, signed);
  assert.deepEqual(flags, [
    { at: 1000, principal: "bob", scope: BOB, surface: "slack", detail: "asked for a password" },
  ]);
  assert.deepEqual(await readsOf("security_posture.flags.read"), [`admin-alice security-flags ${orgScope()}`]);
  await closedTo(path, "asked for a password", signed);
});
