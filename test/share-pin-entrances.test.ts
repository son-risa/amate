import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createServer } from "../src/api/server.ts";
import { CAPABILITY_TTL_MS, mintCapabilityToken } from "../src/auth/capability-token.ts";
import { orgId } from "../src/config.ts";
import { createMcpServerStore, type McpServer } from "../src/mcp/mcp-server-store.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { testConfig } from "./support/test-config.ts";
import { testMap } from "./support/test-database.ts";
import { testTenant } from "./support/test-tenant.ts";

const SECRET = "share-pin-entrance-source".repeat(2);
const CAPABILITY_SECRET = "share-pin-entrance-agent".repeat(2);
const IDENTITY_SECRET = "share-pin-entrance-person".repeat(2);

const config = testConfig({
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  publicWebUrl: browserSessionDeps.portalUrl,
  adminGrants: "admin-alice:org_admin",
});
const built = stopAtEnd(buildApp(config));
const mcpServers = createMcpServerStore(testMap<McpServer>());
const deps = {
  ...testCore(built),
  ...browserSessionDeps,
  mcpServers,
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
};
const strict = createServer(built.app, { ...deps, requireSignedPortalIdentity: true });
const lax = createServer(built.app, deps);
let strictBase = "";
let laxBase = "";

async function listen(server: Server) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

before(async () => {
  await seedMembers(
    built.app,
    [
      "admin-alice",
      "nobody",
      "alice",
      "bob",
      "carol",
      "U1",
      "U2",
      "bob@example.com",
      "nols@example.com",
      "former@example.com",
    ].map((person) => testMember(person)),
  );
  strictBase = await listen(strict);
  laxBase = await listen(lax);
});

after(async () => {
  for (const server of [strict, lax])
    await new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());
});

type Caller = { cookie?: string; identity?: string; admin?: string; capability?: string; lax?: boolean };

async function call(method: string, path: string, caller: Caller = {}, body?: unknown) {
  const raw = body === undefined ? undefined : JSON.stringify(body);
  const target = caller.cookie || caller.capability ? path : withSourceAuthNonce(path, SECRET);
  let headers: Record<string, string>;
  if (caller.cookie) headers = { cookie: browserSessionCookie(caller.cookie), origin: browserSessionDeps.portalUrl };
  else if (caller.capability) headers = { "x-agent-capability": caller.capability };
  else headers = signedHeaders(SECRET, method, target, raw);
  if (caller.identity)
    headers[PORTAL_IDENTITY_HEADER] = mintPortalIdentity(
      { p: caller.identity, exp: Date.now() + 60_000 },
      IDENTITY_SECRET,
    );
  if (caller.admin) headers["x-admin-actor"] = caller.admin;
  if (raw !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${caller.lax ? laxBase : strictBase}${target}`, {
    method,
    headers,
    ...(raw === undefined ? {} : { body: raw }),
  });
  return { status: res.status, cache: res.headers.get("cache-control"), json: (await res.json()) as any };
}

const ADMIN: Caller = { lax: true, admin: "admin-alice@default-org" };
const NOBODY: Caller = { lax: true, admin: "nobody@default-org" };

async function registerCrm() {
  const saved = await call("PUT", "/v1/admin/mcp-servers/crm", ADMIN, {
    url: "https://tools.example.com/mcp",
    validate: false,
  });
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
}

const registered = async () => (await mcpServers.list()).map((s) => s.id);

test("PRM-665: GET /v1/admin/mcp-servers while the MCP server crm is registered answers 403 to x-admin-actor nobody@default-org, who is not an org admin", async () => {
  await registerCrm();
  assert.equal((await call("GET", "/v1/admin/mcp-servers", NOBODY)).status, 403);
  assert.equal((await call("GET", "/v1/admin/mcp-servers", ADMIN)).status, 200);
});

test("PRM-666: DELETE /v1/admin/mcp-servers/crm for the registered MCP server crm answers 403 to x-admin-actor nobody@default-org, who is not an org admin, and crm is still the one registered MCP server", async () => {
  await registerCrm();
  assert.equal((await call("DELETE", "/v1/admin/mcp-servers/crm", NOBODY)).status, 403);
  assert.deepEqual(await registered(), ["crm"]);
  assert.equal((await call("DELETE", "/v1/admin/mcp-servers/crm", ADMIN)).status, 200);
  assert.deepEqual(await registered(), []);
});

test("PRM-667: GET /v1/admin/resources answers 403 to x-admin-actor nobody@default-org, who is not an org admin", async () => {
  assert.equal((await call("GET", "/v1/admin/resources", NOBODY)).status, 403);
  assert.equal((await call("GET", "/v1/admin/resources", ADMIN)).status, 200);
});

test("PRM-668: GET /v1/admin/security/flags answers 403 to x-admin-actor nobody@default-org, who is not an org admin", async () => {
  assert.equal((await call("GET", "/v1/admin/security/flags", NOBODY)).status, 403);
  assert.equal((await call("GET", "/v1/admin/security/flags", ADMIN)).status, 200);
});

test("PRM-853: GET /v1/swarm answers 403 session-bound authentication required to a source-signed call without a capability, with or without alice's portal identity", async () => {
  for (const caller of [{}, { identity: "alice" }]) {
    const refused = await call("GET", "/v1/swarm", caller);
    assert.equal(refused.status, 403);
    assert.equal(refused.json.error, "session-bound authentication required");
  }
  const scope = personalScope("alice");
  const session = await built.sessions.getOrCreateByThread("web:alice:swarm", "dm", scope, undefined, "web");
  await built.sessions.addParticipant(session.id, "alice");
  const actor = { id: "alice", type: "internal" as const };
  const { run } = await built.runs.enqueue({
    sessionId: session.threadRef,
    request: {
      actor,
      conversation: { kind: "dm", threadRef: session.threadRef, audience: [actor] },
      origin: { kind: "human" },
      text: "run it",
    },
  });
  const claimed = await built.runs.claimById(run.id, "share-pin-entrance", 60_000);
  const capability = await mintCapabilityToken(
    {
      actorId: "alice",
      scopeId: scope,
      sessionId: session.id,
      threadRef: session.threadRef,
      runId: run.id,
      runAttempt: claimed!.attempts,
      runLeaseToken: claimed!.leaseToken!,
      internalAudience: true,
      personAuthority: true,
      exp: Date.now() + CAPABILITY_TTL_MS,
    },
    CAPABILITY_SECRET,
  );
  const spawn = { action: "spawn", requestId: "pool", count: 1, text: "Work" };
  assert.equal((await call("POST", "/v1/swarm", { capability }, spawn)).status, 202);
  const allowed = await call("GET", "/v1/swarm", { capability });
  assert.equal(allowed.status, 200, JSON.stringify(allowed.json));
});

test("PRM-1027: GET /v1/channel-header-pin answers 200 to U1 for personal:U1 and for group:room, which U1 belongs to, and answers 403 to U2 for personal:U1 and for group:room, which U2 does not belong to, and to U1 for org:default-org; PUT /v1/channel-header-pin answers 403 to U2 for personal:U1 and for group:room, and leaves both scopes without a pin setting of their own", async () => {
  await built.directory.upsertGroup(testTenant, "room", ["U1"], "slack");
  const answer = (user: string, scope: string) =>
    call("GET", `/api/channel-header-pin?principalId=${user}&scopeId=${encodeURIComponent(scope)}`, { cookie: user });
  const read = async (user: string, scope: string) => (await answer(user, scope)).status;
  const write = async (user: string, scope: string) =>
    (await call("PUT", "/api/channel-header-pin", { cookie: user }, { principalId: user, scopeId: scope, on: true }))
      .status;
  assert.equal(await read("U1", "personal:U1"), 200);
  assert.equal(await read("U1", "group:room"), 200);
  assert.equal(await read("U2", "personal:U1"), 403);
  assert.equal(await read("U2", "group:room"), 403);
  assert.equal(await read("U1", `org:${orgId()}`), 403);
  for (const scope of ["personal:U1", "group:room"]) {
    const configured = async () => (await answer("U1", scope)).json.configured;
    assert.equal(await write("U2", scope), 403);
    assert.equal(await configured(), null);
    assert.equal(await write("U1", scope), 200);
    assert.equal(await configured(), true);
  }
});

async function sharedConversation(name: string) {
  const session = await built.sessions.getOrCreateByThread(
    `web:alice:${name}`,
    "dm",
    personalScope("alice"),
    undefined,
    "web",
  );
  await built.sessions.addParticipant(session.id, "alice");
  await built.sessions.append({ sessionId: session.id }, { kind: "UserMessage", text: "Hello" });
  const share = async (audience: "internal" | "external") => {
    const made = await call(
      "POST",
      `/api/sessions/${session.id}/share`,
      { cookie: "alice" },
      { principalId: "alice", audience },
    );
    assert.equal(made.status, 200, JSON.stringify(made.json));
    return made.json.share.token as string;
  };
  const leave = () => built.sessions.removeParticipant(session.id, "alice");
  return { internal: await share("internal"), external: await share("external"), leave };
}

const readInternal = (token: string, viewer: string) =>
  call("GET", `/v1/shared-sessions/${token}?viewer=${viewer}`, { lax: true });
const readPublic = async (token: string) => (await call("GET", `/v1/public-shares/${token}`, { lax: true })).status;

test("PRM-1194: While the person who made the share can still see the conversation, GET /v1/shared-sessions/:token answers 200 with Cache-Control no-store to an internal share's token with the viewer bob given and no portal identity; it answers 403 to a blank viewer and to bob once deactivated, and 404 to an external share's token", async () => {
  const { internal, external } = await sharedConversation("shares-internal");
  const open = await readInternal(internal, "bob");
  assert.equal(open.status, 200);
  assert.equal(open.cache, "no-store");
  assert.equal((await readInternal(internal, "")).status, 403);
  assert.equal((await readInternal(external, "bob")).status, 404);
  assert.equal(await readPublic(external), 200);
  await built.identity.deactivate("bob");
  assert.equal((await readInternal(internal, "bob")).status, 403);
  assert.equal((await readInternal(internal, "carol")).status, 200);
});

test("PRM-1195: GET /v1/public-shares/:token answers 200 with no viewer to an external share's token and 404 to an internal share's token; once the person who made the share can no longer see the conversation, it answers 404 to the external share too", async () => {
  const { internal, external, leave } = await sharedConversation("shares-external");
  assert.equal(await readPublic(external), 200);
  assert.equal(await readPublic(internal), 404);
  assert.equal((await readInternal(internal, "carol")).status, 200);
  await leave();
  assert.equal(await readPublic(external), 404);
});

test("PRM-1199: On a deployment that requires a signed portal identity, GET /v1/suggested-activities answers 401 to a request without one", async () => {
  assert.equal((await call("GET", "/v1/suggested-activities")).status, 401);
  assert.equal((await call("GET", "/v1/suggested-activities", { identity: "alice" })).status, 200);
});

async function botWithReader(name: string) {
  const created = await built.app.personas!.create("alice", { name, instructions: "Help." });
  assert.equal(created.status, "ok");
  const { id } = (created as { value: { id: string } }).value;
  await built.app.personas!.setAccess("alice", id, [
    { scopeId: personalScope("alice"), role: "owner" },
    { scopeId: personalScope("bob@example.com"), role: "read" },
  ]);
  const chat = await built.sessions.getOrCreateByThread(
    `web:alice:${name}`,
    "dm",
    personalScope("alice"),
    undefined,
    "web",
  );
  await built.sessions.updateTitle(chat.id, name);
  await built.sessions.addParticipant(chat.id, "alice");
  const botScope = scopeId("persona", id);
  const pin = async (user: string) =>
    (await call("PUT", `/api/scope-pins/${chat.id}`, { cookie: user }, { principalId: user, scopeId: botScope }))
      .status;
  const list = (user: string) =>
    call("GET", `/api/scope-pins?scope=${encodeURIComponent(botScope)}&principalId=${user}`, { cookie: user });
  const pinned = async (user: string) => (await list(user)).json.sessions.map((s: { id: string }) => s.id);
  return { chat, pin, list, pinned };
}

test("PRM-1254: PUT /v1/scope-pins/:id answers 200 to a bot's owner pinning their own chat to the bot's scope, and 403 to a person who has only read access to the bot", async () => {
  const { chat, pin, pinned } = await botWithReader("pin-writes");
  await built.sessions.addParticipant(chat.id, "bob@example.com");
  assert.equal(await pin("bob@example.com"), 403);
  assert.deepEqual(await pinned("alice"), []);
  assert.equal(await pin("alice"), 200);
  assert.deepEqual(await pinned("alice"), [chat.id]);
});

test("PRM-1256: GET /v1/scope-pins answers 404 to a person with no access to a bot's scope; to a person with only read access to the bot it answers canPin false and leaves out the chat pinned there that the person is not in", async () => {
  const { chat, pin, list, pinned } = await botWithReader("pin-reads");
  assert.equal(await pin("alice"), 200);
  assert.equal((await list("carol")).status, 404);
  const reader = await list("bob@example.com");
  assert.equal(reader.status, 200);
  assert.equal(reader.json.canPin, false);
  assert.deepEqual(reader.json.sessions, []);
  assert.equal((await list("alice")).status, 200);
  assert.deepEqual(await pinned("alice"), [chat.id]);
});

test("PRM-1267: With team_scopes on for the org and team Ops (id ops) given bob, nols and former, former then deactivated (as in the test), GET /v1/directory/teams answers alice 200 with Ops as id ops, scopeId team:ops, name Ops and memberCount 3; with member=1 it answers alice, who is not in Ops, no teams, and answers bob Ops", async () => {
  await built.featureFlags.setEnabled("team_scopes", scopeId("org", orgId()), true, "admin-alice");
  await built.teams!.apply(
    testTenant,
    { id: "ops", name: "Ops", addMembers: ["bob@example.com", "nols@example.com", "former@example.com"] },
    "alice",
  );
  await built.identity.deactivate("former@example.com");
  const teams = (user: string, query = "") =>
    call("GET", `/api/directory/teams?principalId=${user}${query}`, { cookie: user });
  const ops = [{ id: "ops", scopeId: "team:ops", name: "Ops", memberCount: 3 }];
  const all = await teams("alice");
  assert.equal(all.status, 200);
  assert.deepEqual(all.json.teams, ops);
  const hers = await teams("alice", "&member=1");
  assert.equal(hers.status, 200);
  assert.deepEqual(hers.json.teams, []);
  const his = await teams("bob@example.com", "&member=1");
  assert.equal(his.status, 200);
  assert.deepEqual(his.json.teams, ops);
});
