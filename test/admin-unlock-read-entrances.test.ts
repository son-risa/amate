import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createServer } from "../src/api/server.ts";
import { CAPABILITY_TTL_MS, CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import type { OrchestratorInput } from "../src/core/orchestrator.ts";
import { canonicalScopeId, personalScope, scopeId } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { channelPair, privateRoom, seedMembers, storeChannels, testMember } from "./support/directory-fixtures.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "admin-unlock-read-source".repeat(3);
const CAPABILITY_SECRET = "admin-unlock-read-agent".repeat(3);
const IDENTITY_SECRET = "admin-unlock-read-person".repeat(3);
const ADMIN = "admin-alice";
const DEVELOPER = "dev-dana";
const OWNER = "owner-pat";
const ORG = "org:default-org";
const NOT_A_MEMBER = {
  error: "forbidden",
  message: "You don't have permission to do this. Ask an administrator if you need access.",
};

const built = stopAtEnd(
  buildApp(
    testConfig({
      signingSecret: SECRET,
      capabilitySecret: CAPABILITY_SECRET,
      adminGrants: `${ADMIN}:org_admin,${OWNER}:owner,${DEVELOPER}:developer`,
    }),
  ),
);
const server = createServer(built.app, {
  ...testCore(built),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
});
let base = "";

before(async () => {
  await seedMembers(
    built.app,
    [ADMIN, DEVELOPER, OWNER, "mallory", "alice", "bob", "carol"].map((person) => testMember(person)),
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
});

async function call(person: string | null, method: string, path: string, body?: Json, agent?: string) {
  const raw = body ? JSON.stringify(body) : undefined;
  const target = withSourceAuthNonce(path, SECRET);
  const identity: Record<string, string> = person
    ? { [PORTAL_IDENTITY_HEADER]: mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET) }
    : {};
  const headers: Record<string, string> = agent
    ? { "x-agent-capability": agent }
    : { ...signedHeaders(SECRET, method, target, raw), ...identity };
  const res = await fetch(`${base}${target}`, { method, headers, ...(raw ? { body: raw } : {}) });
  return { status: res.status, json: (await res.json()) as Json };
}

const get = (person: string | null, path: string) => call(person, "GET", path);
const unlock = (person: string, body: Json) => call(person, "POST", "/v1/admin/unlocks", body);
const refusal = (answer: Awaited<ReturnType<typeof call>>) => [answer.status, answer.json.error];
const sessionsOf = (person: string, scope: string) => get(person, `/v1/admin/sessions?scope=${scope}`);

test("PRM-1169: POST /v1/admin/unlocks refuses an owner without the developer role, and a developer's request with no reason or naming the org scope", async () => {
  const request = { scope: "personal:erin", reason: "stuck cron" };
  assert.deepEqual(refusal(await unlock(OWNER, request)), [403, "forbidden"]);
  assert.deepEqual(refusal(await unlock(DEVELOPER, { scope: request.scope })), [400, "bad_request"]);
  assert.deepEqual(refusal(await unlock(DEVELOPER, { scope: ORG, reason: request.reason })), [400, "bad_request"]);
  assert.equal((await unlock(DEVELOPER, request)).status, 200);
});

async function liveAgent(actorId: string) {
  const actor = { id: actorId, type: "internal" as const };
  const sessionId = `dm:${actorId}:agent`;
  const request = {
    surface: "test",
    actor,
    conversation: { kind: "dm", threadRef: sessionId, audience: [actor] },
    text: "unlock it",
    origin: { kind: "human" },
  } as unknown as OrchestratorInput;
  const { run } = await built.runs.enqueue({ sessionId, request });
  const claimed = await built.runs.claimById(run.id, "test-worker", 60_000);
  assert.ok(claimed?.leaseToken, "the agent's run is running");
  return mintCapabilityToken(
    {
      actorId,
      aud: CONTROL_PLANE_AUD,
      scopeId: personalScope(actorId),
      exp: Date.now() + CAPABILITY_TTL_MS,
      runId: run.id,
      runAttempt: claimed.attempts,
      runLeaseToken: claimed.leaseToken,
      threadRef: sessionId,
      sessionId,
      internalAudience: true,
      personAuthority: true,
    },
    CAPABILITY_SECRET,
  );
}

async function chat(person: string) {
  const said = await built.app.turn({
    surface: "test",
    actor: { externalId: person },
    conversation: { kind: "dm", threadRef: `dm:${person}:t1` },
    text: `${person} says hello`,
  });
  assert.equal(said.status, "ok", JSON.stringify(said));
  const listed = await sessionsOf(ADMIN, personalScope(person));
  return `/v1/admin/sessions/${encodeURIComponent(listed.json.sessions[0].id)}?scope=${personalScope(person)}`;
}

test("PRM-1170: a developer's agent is answered approval_required and unlocks nothing, while the developer's own unlock opens that one scope only", async () => {
  const bobs = await chat("bob");
  const carols = await chat("carol");
  const request = { scope: "personal:bob", reason: "stuck cron" };
  const viaAgent = await call(null, "POST", "/v1/admin/unlocks", request, await liveAgent(DEVELOPER));
  assert.deepEqual(refusal(viaAgent), [202, "approval_required"]);
  assert.deepEqual(refusal(await sessionsOf(DEVELOPER, "personal:bob")), [403, "locked"]);
  assert.deepEqual(refusal(await get(DEVELOPER, bobs)), [403, "locked"]);

  assert.equal((await unlock(DEVELOPER, request)).status, 200);
  const list = await sessionsOf(DEVELOPER, "personal:bob");
  assert.equal(list.status, 200);
  assert.equal(list.json.sessions.length, 1);
  const transcript = await get(DEVELOPER, bobs);
  assert.equal(transcript.status, 200);
  assert.ok(JSON.stringify(transcript.json.items).includes("bob says hello"));
  assert.deepEqual(refusal(await sessionsOf(DEVELOPER, "personal:carol")), [403, "locked"]);
  assert.deepEqual(refusal(await get(DEVELOPER, carols)), [403, "locked"]);
  assert.equal((await sessionsOf(ADMIN, "personal:carol")).status, 200);
  assert.equal((await get(ADMIN, carols)).status, 200);
});

test("PRM-1171: an unlock is left in the audit record with its reason, and one more than an hour old no longer opens the scope", async () => {
  assert.equal((await unlock(DEVELOPER, { scope: "personal:frank", reason: "lost reply" })).status, 200);
  const audit = await get(ADMIN, "/v1/admin/audit?scope=personal:frank&action=sessions.unlock");
  assert.deepEqual(
    audit.json.events.map((event: Json) => [event.principalId, event.scopeLabel, event.detail]),
    [[DEVELOPER, canonicalScopeId("personal:frank"), "lost reply"]],
  );

  const unlockedAgo = (scope: string, age: number) =>
    built.auditLog.recordOnce!(testTenant, `aged|${scope}`, {
      at: Date.now() - age,
      principalId: DEVELOPER,
      action: "sessions.unlock",
      resource: "sessions",
      scopeLabel: canonicalScopeId(scope),
      detail: "earlier",
    });
  await unlockedAgo("personal:gina", 61 * 60_000);
  await unlockedAgo("personal:hank", 59 * 60_000);
  assert.deepEqual(refusal(await sessionsOf(DEVELOPER, "personal:gina")), [403, "locked"]);
  assert.equal((await sessionsOf(DEVELOPER, "personal:hank")).status, 200);
  assert.equal((await sessionsOf(ADMIN, "personal:gina")).status, 200);
});

test("PRM-1172: GET /v1/admin/files/read answers an org admin the content of a saved text/plain and text/csv document", async () => {
  for (const [id, mimetype, content] of [
    ["unlock-read-txt", "text/plain", "buy milk"],
    ["unlock-read-csv", "text/csv", "item,count\nmilk,2\n"],
  ] as const) {
    await built.files.put({
      id,
      ownerScopeId: personalScope("bob"),
      createdBy: "bob",
      name: id,
      path: `notes/${id}`,
      mimetype,
      data: Buffer.from(content),
      direction: "out",
    });
    const read = await get(ADMIN, `/v1/admin/files/read?id=${id}`);
    assert.deepEqual([read.status, read.json.content, read.json.mimetype], [200, content, mimetype]);
  }
});

test("PRM-1175: GET /v1/admin/crons/:id answers an org admin the list's row, 404 for another scope or an unknown id, and 403 to a person who is not an admin", async () => {
  const cron = await built.app.createCron({
    ownerScopeId: personalScope("U1"),
    owner: "U1",
    createdBy: "U1",
    schedule: { everyMs: 60_000 },
    action: "ping",
  });
  await built.app.createCron({
    ownerScopeId: personalScope("OTHER"),
    owner: "U9",
    createdBy: "U9",
    schedule: { everyMs: 60_000 },
    action: "noise",
  });
  const path = `/v1/admin/crons/${cron.id}?scope=personal:U1`;
  const list = await get(ADMIN, "/v1/admin/crons?scope=personal:U1");
  const detail = await get(ADMIN, path);
  assert.deepEqual([list.status, list.json.crons.length, detail.status], [200, 1, 200]);
  assert.deepEqual(detail.json.cron, list.json.crons[0]);
  for (const missing of [`${cron.id}?scope=personal:OTHER`, "gone?scope=personal:U1"])
    assert.deepEqual(refusal(await get(ADMIN, `/v1/admin/crons/${missing}`)), [404, "not_found"], missing);
  assert.deepEqual(refusal(await get("mallory", path)), [403, "forbidden"]);
});

const soulPath = (scope: string, person: string) => `/v1/soul?scopeId=${scope}&principalId=${person}`;
const ROOM = scopeId("channel", "C");

async function seedSouls() {
  await storeChannels(built.directory, [privateRoom("C", "eng")], [channelPair("C", "alice")]);
  await built.config.setSoul(personalScope("bob"), "Bob's private instruction.");
  await built.config.setSoul(ROOM, "Channel C instruction.");
  await built.config.setSoul(scopeId("org", "default-org"), "Organization instruction.");
}

test("PRM-1200: GET /v1/soul answers 401 without a portal identity, and 403 to a person reading a scope they do not belong to", async () => {
  await seedSouls();
  const bobs = soulPath("personal:bob", "bob");
  assert.deepEqual(refusal(await get(null, bobs)), [401, "unauthorized"]);
  const alice = await get("alice", soulPath("personal:bob", "alice"));
  assert.deepEqual([alice.status, alice.json], [403, NOT_A_MEMBER]);
  const bob = await get("bob", soulPath(ROOM, "bob"));
  assert.deepEqual([bob.status, bob.json], [403, NOT_A_MEMBER]);
  assert.equal((await get("bob", bobs)).status, 200);
  assert.equal((await get("alice", soulPath(ROOM, "alice"))).status, 200);
});

test("PRM-1201: GET /v1/soul answers 200 with the scope's SOUL to its owner and its members, and the org scope to a teammate", async () => {
  await seedSouls();
  for (const [person, scope, soul] of [
    ["bob", "personal:bob", "Bob's private instruction."],
    ["alice", ROOM, "Channel C instruction."],
    ["alice", ORG, "Organization instruction."],
  ] as const) {
    const read = await get(person, soulPath(scope, person));
    assert.deepEqual([read.status, read.json.soul], [200, soul], `${person} reads ${scope}`);
  }
});
