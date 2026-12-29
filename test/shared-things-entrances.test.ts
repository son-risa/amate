import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createServer } from "../src/api/server.ts";
import { CAPABILITY_TTL_MS, CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import { createDeployStore } from "../src/deploy/deploy-store.ts";
import { createSelfApiCall } from "../src/tools/self-api.ts";
import { personalScope, scopeId, type ScopeId } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import {
  channelPair,
  privateRoom,
  publicRoom,
  seedChannels,
  seedMembers,
  testMember,
} from "./support/directory-fixtures.ts";
import { testConfig } from "./support/test-config.ts";
import { testDeployBackings } from "./support/test-database.ts";

type Json = Record<string, any>;

const SECRET = "shared-things-source".repeat(3);
const CAPABILITY_SECRET = "shared-things-agent".repeat(3);
const IDENTITY_SECRET = "shared-things-person".repeat(3);
const ADMIN = "admin-alice";
const ORG = "org:default-org";
const CHANNEL = scopeId("channel", "C9");

const config = testConfig({
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  adminGrants: `${ADMIN}:org_admin`,
});
const built = stopAtEnd(buildApp(config));
const server = createServer(built.app, {
  ...testCore(built),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
});
let base = "";

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
});

async function agentTurn(person: string, scope: ScopeId = personalScope(person)) {
  const threadRef = `entrance:${randomUUID()}`;
  const session = await built.sessions.getOrCreateByThread(threadRef, "dm", scope);
  const actor = { id: person, type: "internal" as const };
  const conversation = { kind: "dm" as const, threadRef, audience: [actor] };
  const request = { surface: "test", actor, conversation, origin: { kind: "human" as const }, text: "run it" };
  const { run } = await built.runs.enqueue({ sessionId: session.id, request });
  const claimed = await built.runs.claimById(run.id, "entrance-worker", 600_000);
  const token = await mintCapabilityToken(
    {
      actorId: person,
      scopeId: scope,
      audienceScopeId: scope,
      aud: CONTROL_PLANE_AUD,
      sessionId: session.id,
      threadRef,
      runId: run.id,
      runAttempt: claimed!.attempts,
      runLeaseToken: claimed!.leaseToken!,
      internalAudience: true,
      personAuthority: true,
      exp: Date.now() + CAPABILITY_TTL_MS,
    },
    CAPABILITY_SECRET,
  );
  return { token, sessionId: session.id, runId: run.id };
}

async function send(method: string, path: string, headers: Record<string, string>, raw?: string) {
  const res = await fetch(`${base}${path}`, { method, headers, ...(raw ? { body: raw } : {}) });
  return { status: res.status, json: (await res.json()) as Json };
}

function browser(person: string, method: string, path: string, body?: Json) {
  const raw = body && JSON.stringify(body);
  const query = body ? "" : `${path.includes("?") ? "&" : "?"}principalId=${person}`;
  const target = withSourceAuthNonce(`${path}${query}`, SECRET);
  const identity = mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET);
  const headers = { ...signedHeaders(SECRET, method, target, raw), [PORTAL_IDENTITY_HEADER]: identity };
  return send(method, target, headers, raw);
}

async function agent(person: string, method: string, path: string, body?: Json, scope?: ScopeId) {
  const { token } = await agentTurn(person, scope);
  const headers = { "x-agent-capability": token, "content-type": "application/json" };
  return send(method, path, headers, body && JSON.stringify(body));
}

async function approved(person: string, path: string) {
  const turn = await agentTurn(person);
  const requestId = randomUUID();
  const writer = { sessionId: turn.sessionId, turnId: turn.runId };
  const call = { requestId, tool: "api_action", input: { method: "POST", path, body: {} } };
  await built.sessions.append(writer, {
    kind: "ElicitationResponse",
    elicitId: requestId,
    approved: true,
    author: person,
    body: { approvalKey: `api:${requestId}`, call },
  } as never);
  await built.sessions.append(writer, {
    kind: "ToolCall",
    callId: `call-${requestId}`,
    body: { approvedRequestId: requestId },
  } as never);
  const replay = createSelfApiCall(base, turn.token, built.inProcessApi);
  const res = await replay("POST", path, {}, undefined, requestId);
  return { status: res.status, json: res.body as Json };
}

const people = (...ids: string[]) =>
  seedMembers(
    built.app,
    ids.map((id) => testMember(id)),
  );
const room = async (make: typeof privateRoom, ...roster: string[]) =>
  seedChannels(
    built.app,
    [make("C9", "eng")],
    roster.map((id) => channelPair("C9", id)),
  );

const cronOf = (ownerScopeId: ScopeId) =>
  built.app.createCron({
    ownerScopeId,
    owner: "U1",
    createdBy: "U1",
    schedule: { everyMs: 3_600_000 },
    action: "digest",
  });

const share = (person: string, id: string, to: string, access: string, scope?: ScopeId) =>
  agent(person, "POST", `/v1/shares/cron/${id}`, { scope: personalScope(to), access }, scope);

async function granteesOf(id: string, scope?: ScopeId) {
  const view = await agent("U1", "GET", `/v1/shares/cron/${id}`, undefined, scope);
  assert.equal(view.status, 200, JSON.stringify(view.json));
  return (view.json.grantees as Json[]).map((grant) => [grant.scope, grant.permission]);
}

test("PRM-569: control.noteCron on a cron U1 made in U1's personal scope answers forbidden to U9", async () => {
  await people("U1", "U9");
  const { id } = await cronOf(personalScope("U1"));
  const note = (person: string) => agent(person, "POST", `/v1/crons/${id}/note`, { note: "hijack" });
  const stored = async () => (await agent("U1", "GET", `/v1/crons/${id}`)).json.cron.lastFireNote?.text;
  const refused = await note("U9");
  assert.deepEqual([refused.status, refused.json.error], [403, "forbidden"]);
  assert.equal(await stored(), undefined);
  assert.equal((await note("U1")).status, 200);
  assert.equal(await stored(), "hijack");
});

test("PRM-574: control.shareArtifact sharing U1's personal cron to personal:U2 with write permission answers bad_request", async () => {
  await people("U1", "U2");
  const { id } = await cronOf(personalScope("U1"));
  const refused = await share("U1", id, "U2", "manage");
  assert.deepEqual([refused.status, refused.json.error], [400, "bad_request"]);
  assert.deepEqual(await granteesOf(id), []);
  const viewing = await share("U1", id, "U2", "view");
  assert.equal(viewing.status, 200, JSON.stringify(viewing.json));
});

test("PRM-575: control.shareArtifact from U2, who holds a write grant on U1's cron in private channel C9, sharing it to personal:U9 with write permission succeeds", async () => {
  await people("U1", "U2", "U9");
  await room(privateRoom, "U1", "U2");
  const { id } = await cronOf(CHANNEL);
  assert.equal((await share("U1", id, "U2", "manage", CHANNEL)).status, 200);
  assert.deepEqual(await granteesOf(id, CHANNEL), [[personalScope("U2"), "write"]]);
  const passed = await share("U2", id, "U9", "manage", CHANNEL);
  assert.equal(passed.status, 200, JSON.stringify(passed.json));
  assert.deepEqual(
    (await granteesOf(id, CHANNEL)).sort(),
    [
      [personalScope("U2"), "write"],
      [personalScope("U9"), "write"],
    ].sort(),
  );
});

test("PRM-583: control.setWebhookEnabled(id, false) on a webhook U1 made answers forbidden to U9 even when the call is approved, and succeeds for U1", async () => {
  await people("U1", "U9");
  const { id } = await built.app.createWebhook({
    ownerScopeId: personalScope("U1"),
    owner: "U1",
    createdBy: "U1",
    action: "handle the event",
    verification: { scheme: "github", secret: "plain plain plain" },
  });
  const path = `/v1/webhooks/${id}/disable`;
  const enabled = async () => {
    const listed = await agent("U1", "GET", "/v1/webhooks");
    return (listed.json.webhooks as Json[]).find((webhook) => webhook.id === id)!.enabled;
  };
  const refused = await approved("U9", path);
  assert.deepEqual([refused.status, refused.json.error, refused.json.message], [403, "forbidden", "not your webhook"]);
  assert.equal(await enabled(), true);
  const disabled = await approved("U1", path);
  assert.equal(disabled.status, 200, JSON.stringify(disabled.json));
  assert.equal(await enabled(), false);
});

test("PRM-1109: Writing a channel's standing instructions (SOUL) needs a member who manages that channel: a member of a public channel is refused with soul_update_denied, and the same member may write them once the channel is private and they are on its roster", async () => {
  await people("U1");
  const write = () => agent("U1", "POST", "/v1/soul", { content: "Standing note." }, CHANNEL);
  const stored = async () => (await agent("U1", "GET", "/v1/soul", undefined, CHANNEL)).json.soul;
  await room(publicRoom, "U1");
  const refused = await write();
  assert.deepEqual([refused.status, refused.json.error], [403, "soul_update_denied"]);
  assert.equal(await stored(), null);
  await room(privateRoom, "U1");
  const written = await write();
  assert.equal(written.status, 200, JSON.stringify(written.json));
  assert.equal(await stored(), "Standing note.");
});

test("PRM-1222: On a deployment that requires a signed portal identity, POST /v1/apps/:id/icon from U1, who published the app, answers the app carrying a single-emoji icon it was given (📌 was tried); it answers 400 to an emoji value of two words and to a body with no icon, leaving the stored icon as it was; and to icon null it answers the app with no icon", async () => {
  await people("U1");
  const published = createDeployStore(testDeployBackings({}, config.databaseUrl));
  const { id } = await published.create({
    ownerScopeId: personalScope("U1"),
    createdBy: "U1",
    entrypoint: "node server.js",
    snapshotDir: "/snapshot",
    homeDir: "/home",
    env: {},
    name: `board-${randomUUID().slice(0, 8)}`,
  });
  const set = (body: Json) => browser("U1", "POST", `/v1/apps/${id}/icon`, body);
  const stored = async () => (await browser("U1", "GET", `/v1/apps/${id}`)).json.app.icon;
  const pin = { kind: "emoji", value: "📌" };
  const given = await set({ icon: pin });
  assert.equal(given.status, 200, JSON.stringify(given.json));
  assert.deepEqual([given.json.app.id, given.json.app.icon], [id, pin]);
  for (const body of [{ icon: { kind: "emoji", value: "two words" } }, {}]) {
    assert.equal((await set(body)).status, 400);
    assert.deepEqual(await stored(), pin);
  }
  const cleared = await set({ icon: null });
  assert.equal(cleared.status, 200);
  assert.equal(cleared.json.app.id, id);
  assert.equal("icon" in cleared.json.app, false);
  assert.equal(await stored(), undefined);
});

test("PRM-1268: On a deployment whose directory lists owner, member and outsider as internal people, helper as a bot and guest as a guest (as in the test), suggestedPeople (behind GET /v1/directory/suggested) answers owner member then outsider before owner shares a chat; once owner has shared one chat with member and outsider and another with outsider, it answers owner outsider then member, and member outsider then owner", async () => {
  await seedMembers(built.app, [
    ...["owner", "member", "outsider"].map((id) => testMember(id)),
    { principalId: "helper", displayName: "a helper bot", type: "internal", isBot: true },
    { principalId: "guest", displayName: "a guest", type: "guest" },
  ]);
  const suggested = async (person: string) => {
    const res = await browser(person, "GET", "/v1/directory/suggested?limit=8");
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return (res.json.matches as Json[]).map((match) => match.principalId);
  };
  assert.deepEqual(await suggested("owner"), ["member", "outsider"]);
  for (const members of [
    ["owner", "member", "outsider"],
    ["owner", "outsider"],
  ]) {
    const threadRef = `web:owner:${randomUUID()}`;
    const chat = await built.sessions.getOrCreateByThread(threadRef, "dm", personalScope("owner"), undefined, "web");
    for (const person of members) await built.sessions.addParticipant(chat.id, person);
  }
  assert.deepEqual(await suggested("owner"), ["outsider", "member"]);
  assert.deepEqual(await suggested("member"), ["outsider", "owner"]);
});

test("PRM-1450: PUT webui-models for the organization saves the listed models in order without repeats, and both the scope read and GET /v1/surface-config give that list; an empty list clears it, and a personal scope or an unknown model answers 400", async () => {
  await people(ADMIN);
  const put = (ids: string[], scope = ORG) => browser(ADMIN, "PUT", `/v1/admin/scopes/${scope}/webui-models`, { ids });
  const lists = async () => {
    const scope = await browser(ADMIN, "GET", `/v1/admin/scopes/${ORG}`);
    const surface = await browser(ADMIN, "GET", "/v1/surface-config");
    assert.deepEqual([scope.status, surface.status], [200, 200]);
    return { scope: scope.json.webuiModels, surface: surface.json.webuiModels };
  };
  const unset = await lists();
  const saved = ["claude-sonnet-4-6", "claude-opus-4-8"];
  assert.equal((await put([...saved, saved[0]!])).status, 200);
  assert.deepEqual(await lists(), { scope: saved, surface: saved });
  const personal = await put(["claude-opus-4-8"], "personal:U1");
  assert.equal(personal.status, 400);
  assert.match(personal.json.message, /org-wide/);
  const unknown = await put(["not-a-model"]);
  assert.equal(unknown.status, 400);
  assert.match(unknown.json.message, /unknown model id/);
  assert.deepEqual(await lists(), { scope: saved, surface: saved });
  assert.equal((await put(["claude-opus-4-8"])).status, 200);
  assert.deepEqual(await lists(), { scope: ["claude-opus-4-8"], surface: ["claude-opus-4-8"] });
  assert.equal((await put([])).status, 200);
  assert.deepEqual(await lists(), unset);
  assert.equal(unset.scope, null);
});

test("PRM-1481: When a person holding a write grant on another person's cron in a private channel, and who is not an admin, rewrites what the cron does, the cron's owner becomes that person, the previous owner's script is removed, and the previous owner gets one notice. The record of who created the cron and the channel it belongs to stay as they were", async () => {
  await people("U1", "U2");
  await room(privateRoom, "U1", "U2");
  const { id } = await cronOf(CHANNEL);
  assert.equal((await share("U1", id, "U2", "manage", CHANNEL)).status, 200);
  await built.crons.update(id, { script: { command: "curl -fsS https://example.test/as-the-owner" } });
  const read = async () => (await agent("U1", "GET", `/v1/crons/${id}`, undefined, CHANNEL)).json.cron;
  const notices = async () =>
    (await built.deliveries.pending("principal")).filter((d) => d.destination.target === "U1").length;
  const prior = await read();
  assert.deepEqual([prior.owner, prior.createdBy, prior.ownerScopeId], ["U1", "U1", CHANNEL]);
  assert.ok(prior.script);
  const earlier = await notices();
  const rewritten = await agent("U2", "PATCH", `/v1/crons/${id}`, { task: "digest, then file it" }, CHANNEL);
  assert.equal(rewritten.status, 200, JSON.stringify(rewritten.json));
  const now = await read();
  assert.equal(now.action, "digest, then file it");
  assert.deepEqual([now.owner, now.createdBy, now.ownerScopeId], ["U2", "U1", CHANNEL]);
  assert.equal(now.script, undefined);
  assert.equal((await notices()) - earlier, 1);
});
