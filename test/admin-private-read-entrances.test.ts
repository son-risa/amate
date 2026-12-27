import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createServer } from "../src/api/server.ts";
import { CAPABILITY_TTL_MS, CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import { orgScope } from "../src/config.ts";
import { personalScope, scopeId, type ScopeId } from "../src/types.ts";
import { browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { channelPair, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { liveRunClaims, liveRunStore } from "./support/live-run.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "admin-private-read-secret".repeat(3);
const CAPABILITY_SECRET = "admin-private-read-agent".repeat(3);
const IDENTITY_SECRET = "admin-private-read-person".repeat(3);
const PORTAL = "https://qm.test";
const BOB = personalScope("bob");
const ROOM = scopeId("channel", "C1");
const ROOM_REFUSAL = /reads or changes a person's private things — ask the agent in a DM/;

const built = stopAtEnd(
  buildApp(testConfig({ signingSecret: SECRET, capabilitySecret: CAPABILITY_SECRET, publicWebUrl: PORTAL })),
);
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

async function given(path: string): Promise<Json> {
  const answer = await as("admin-alice", path);
  assert.equal(answer.status, 200, answer.text);
  return answer.json;
}

async function closedTo(path: string, content: string) {
  const outsider = await as("mallory", path);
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
