import "./support/auto-fake-sprites.ts";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createServer } from "../src/api/server.ts";
import { CAPABILITY_TTL_MS, CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import { deriveConnectorKey } from "../src/connectors/connector-client-store.ts";
import { putBinding, putBrain } from "../src/memory/registry.ts";
import { createUserModelCredentialStore } from "../src/model/user-model-credential-store.ts";
import { detectOnboardingStatus } from "../src/onboarding/onboarding.ts";
import { orgScope } from "../src/config.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { channelPair, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { liveRunClaims, liveRunStore } from "./support/live-run.ts";
import { bill } from "./support/spend-usage.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "people-entrances-secret".repeat(3);
const CAPABILITY_SECRET = "people-entrances-agent".repeat(3);
const PERSON_SECRET = "people-entrances-person".repeat(3);
const PORTAL = "https://qm.test";
const GUILD = "1580720845825773700";
const DISCORD_BOT = "1580720845825773701";
const DISCORD_PERSON = "1580720845825773702";
const WORKSPACE = "launch.slack.com";

const asked: string[] = [];
const OUTSIDE: Record<string, () => Response> = {
  "https://slack.com/api/auth.test": () =>
    Response.json({ ok: true, team_id: "T1", team: "Launch", app_id: "A1", bot_id: "B1" }),
  "https://slack.com/api/apps.connections.open": () => Response.json({ ok: true, url: "wss://wss.slack.com/x" }),
  "https://slack.com/api/apps.manifest.create": () =>
    Response.json({
      ok: true,
      app_id: "A2",
      credentials: { client_id: "client-2", client_secret: "made-by-slack", signing_secret: "signed-by-slack" },
    }),
  "https://discord.com/api/v10/users/@me": () => Response.json({ id: DISCORD_BOT, username: "house", bot: true }),
  [`https://discord.com/api/v10/guilds/${GUILD}`]: () => Response.json({ id: GUILD, name: "Launch" }),
  [`https://${WORKSPACE}/`]: () => new Response('{"api_token":"xoxc-page"}'),
};
const network = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "127.0.0.1" || url.hostname.endsWith("sprites.dev")) return network(input, init);
  const answer = OUTSIDE[url.href];
  if (!answer) throw new Error(`unexpected outside request to ${url.href}`);
  asked.push(url.href);
  return answer();
};

const built = stopAtEnd(
  buildApp(
    testConfig({
      signingSecret: SECRET,
      capabilitySecret: CAPABILITY_SECRET,
      publicUrl: PORTAL,
      publicWebUrl: PORTAL,
    }),
  ),
);
const server = createServer(built.app, {
  ...testCore(built),
  ...browserSessionDeps,
  slackInstallationSocketAppId: async () => "A1",
  runs: liveRunStore(built.runs),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: PERSON_SECRET,
  requireSignedPortalIdentity: true,
});
let base = "";

before(async () => {
  await seedMembers(
    built.app,
    ["admin-alice", "mallory", "bob", "carol", "dana@example.com"].map((person) => testMember(person)),
  );
  await seedChannels(
    built.app,
    [{ channelId: "C1", name: "launch", isPrivate: true }],
    [channelPair("C1", "admin-alice")],
  );
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  asked.length = 0;
});

after(() => {
  server.closeAllConnections();
  return new Promise<void>((resolve) => server.close(() => resolve()));
});

async function send(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) as Json };
}
type Answer = Awaited<ReturnType<typeof send>>;

const as = (person: string) => (method: string, path: string, body?: unknown) =>
  send(method, `/api/admin${path}`, { cookie: browserSessionCookie(person), origin: PORTAL }, body);
const admin = as("admin-alice");
const mallory = as("mallory");

async function agentOf(
  person: string,
  method: string,
  path: string,
  body?: unknown,
  scope = personalScope(person),
): Promise<Answer> {
  const token = await mintCapabilityToken(
    {
      actorId: person,
      scopeId: scope,
      audienceScopeId: scope,
      aud: CONTROL_PLANE_AUD,
      ...liveRunClaims(person),
      sessionId: `people-entrances-${person}`,
      exp: Date.now() + CAPABILITY_TTL_MS,
    },
    CAPABILITY_SECRET,
  );
  return send(method, path, { "x-agent-capability": token }, body);
}

function portal(person: string, path: string, body: Json): Promise<Answer> {
  const signed = withSourceAuthNonce(path, SECRET);
  return send(
    "POST",
    signed,
    {
      ...signedHeaders(SECRET, "POST", signed, JSON.stringify(body)),
      [PORTAL_IDENTITY_HEADER]: mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, PERSON_SECRET),
    },
    body,
  );
}

const answered = (answer: Answer, status: number, error?: string) =>
  assert.deepEqual([answer.status, answer.json.error], [status, error], answer.text);
const refusedToAgent = (answer: Answer) => {
  answered(answer, 403, "forbidden");
  assert.match(answer.json.message, /the agent cannot|never goes through the agent|never saved by an agent/);
};
const standing = (person: string) => built.identity.classify(person).type;
const recorded = async (action: string) =>
  (await built.auditLog.events(testTenant))
    .filter((event) => event.action === action)
    .map((event) => `${event.principalId} ${event.resource}`);

test("only an admin's signed request starts and ends acting as another person, and the admin's agent does neither", async () => {
  const start = "/v1/admin/impersonate";
  const stop = "/v1/admin/impersonate/stop";
  for (const path of [start, stop]) {
    answered(await portal("mallory", path, { target: "bob" }), 403, "forbidden");
    refusedToAgent(await agentOf("admin-alice", "POST", path, { target: "bob" }));
  }
  const started = await portal("admin-alice", start, { target: "bob" });
  answered(started, 200);
  assert.equal(started.json.target, "bob");
  answered(await portal("admin-alice", stop, { target: "bob" }), 200);
  assert.deepEqual(
    [await recorded("impersonate.start"), await recorded("impersonate.stop")],
    [["admin-alice bob"], ["admin-alice bob"]],
  );
});

test("an admin returns a person to brand new from the web screen, and a non-admin changes nothing", async () => {
  const bob = personalScope("bob");
  const talked = await built.app.turn({
    surface: "test",
    actor: { externalId: "bob" },
    conversation: { kind: "dm", threadRef: "dm:bob:t1" },
    text: "hello",
  });
  assert.equal(talked.status, "ok");
  answered(await admin("PUT", "/users/bob/onboarding", { status: "completed" }), 200);
  const state = async () => [
    (await built.sessions.listByScope(bob)).length,
    detectOnboardingStatus(await built.memory.read(bob)),
  ];
  answered(await mallory("POST", "/users/bob/reset"), 403, "forbidden");
  assert.deepEqual(await state(), [1, "completed"]);
  answered(await admin("POST", "/users/bob/reset"), 200);
  assert.deepEqual(await state(), [0, "not_started"]);
});

test("an admin and the admin's agent in a DM set how far a person's first-time guide is, and a non-admin and that agent in a channel do not", async () => {
  const path = "/users/carol/onboarding";
  const state = async () => detectOnboardingStatus(await built.memory.read(personalScope("carol")));
  const byAgent = (status: string, scope?: ReturnType<typeof personalScope>) =>
    agentOf("admin-alice", "PUT", `/v1/admin${path}`, { status }, scope);
  answered(await mallory("PUT", path, { status: "completed" }), 403, "forbidden");
  assert.equal(await state(), "not_started");
  answered(await admin("PUT", path, { status: "completed" }), 200);
  assert.equal(await state(), "completed");
  const inRoom = await byAgent("dismissed", scopeId("channel", "C1"));
  answered(inRoom, 403, "forbidden");
  assert.match(inRoom.json.message, /ask the agent in a DM/);
  assert.equal(await state(), "completed");
  answered(await byAgent("dismissed"), 200);
  assert.equal(await state(), "dismissed");
  assert.deepEqual(
    (await recorded("user.onboarding.set")).filter((row) => row.includes(" carol/")),
    ["admin-alice carol/completed", "admin-alice carol/dismissed"],
  );
});

test("an admin invites a teammate from the web screen, and neither a non-admin nor the admin's agent does", async () => {
  const invitation = { email: "newcomer@example.com" };
  const invited = async () => (await built.identity.listExternalMembers()).map((member) => member.email);
  answered(await mallory("POST", "/users/invite", invitation), 403, "forbidden");
  answered(await agentOf("admin-alice", "POST", "/v1/admin/users/invite", invitation), 403, "forbidden");
  assert.deepEqual(await invited(), []);
  answered(await admin("POST", "/users/invite", invitation), 200);
  assert.deepEqual(await invited(), ["newcomer@example.com"]);
});

test("removing a person takes an admin who says apply, and only an admin lets the person back in", async () => {
  answered(await mallory("POST", "/users/carol/offboard", { apply: true }), 403, "forbidden");
  const preview = await admin("POST", "/users/carol/offboard", {});
  answered(preview, 200);
  assert.equal(preview.json.applied, false);
  assert.equal(standing("carol"), "internal");
  answered(await admin("POST", "/users/carol/offboard", { apply: true }), 200);
  assert.notEqual(standing("carol"), "internal");
  answered(await mallory("POST", "/users/carol/reactivate"), 403, "forbidden");
  assert.notEqual(standing("carol"), "internal");
  answered(await admin("POST", "/users/carol/reactivate"), 200);
  assert.equal(standing("carol"), "internal");
});

test("an admin connects and disconnects the company's Slack from the web screen, and a non-admin does neither", async () => {
  const path = "/slack-installation";
  const tokens = { botToken: "xoxb-launch", appToken: "xapp-launch" };
  const connected = async () => (await built.slackInstallation.get())?.botToken;
  answered(await mallory("PUT", path, tokens), 403, "forbidden");
  assert.deepEqual([asked, await connected()], [[], undefined]);
  const saved = await admin("PUT", path, tokens);
  answered(saved, 200);
  assert.ok(!saved.text.includes("xoxb-launch") && !saved.text.includes("xapp-launch"), saved.text);
  assert.equal(await connected(), "xoxb-launch");
  answered(await mallory("DELETE", path), 403, "forbidden");
  assert.equal(await connected(), "xoxb-launch");
  answered(await admin("DELETE", path), 200);
  assert.equal(await connected(), undefined);
});

test("an admin has Slack make the company's app from the web screen, and a non-admin does not", async () => {
  const path = "/slack-installation/create";
  const body = { name: "House", configToken: "xoxe.xoxp-config" };
  answered(await mallory("POST", path, body), 403, "forbidden");
  assert.deepEqual(asked, []);
  const made = await admin("POST", path, body);
  answered(made, 200);
  assert.deepEqual(asked, ["https://slack.com/api/apps.manifest.create"]);
  assert.ok(!/made-by-slack|signed-by-slack|xoxe/.test(made.text), made.text);
  assert.equal((await built.slackInstallation.appStatus()).appId, "A2");
});

test("an admin connects and disconnects the company's Discord from the web screen, and neither a non-admin nor the admin's agent does", async () => {
  const path = "/discord-tenant";
  const body = {
    botToken: "discord-bot-token",
    guildId: GUILD,
    userMappings: [{ discordUserId: DISCORD_PERSON, email: "dana@example.com" }],
  };
  const server = async () => (await built.discordTenantAdmin.status(testTenant)) as Json;
  const refused = async (method: string) => {
    answered(await mallory(method, path, body), 403, "forbidden");
    refusedToAgent(await agentOf("admin-alice", method, `/v1/admin${path}`, body));
  };
  await refused("PUT");
  assert.deepEqual([asked, (await server()).configured], [[], false]);
  const saved = await admin("PUT", path, body);
  answered(saved, 200);
  assert.ok(!saved.text.includes("discord-bot-token"), saved.text);
  await refused("DELETE");
  assert.deepEqual([(await server()).guildId, (await server()).userMappings], [GUILD, body.userMappings]);
  answered(await admin("DELETE", path), 200);
  assert.deepEqual([(await server()).configured, (await server()).userMappings], [false, []]);
});

test("an admin moves a skill pack to another version from the web screen, and a non-admin does not", async () => {
  const pack = await built.skillPacks!.create({
    kind: "git",
    url: "https://github.com/example/skills",
    ref: "v1",
    syncMode: "pinned",
    trustTier: "third-party",
    targetScopeId: orgScope(),
    subset: "all",
    createdBy: "admin-alice",
  });
  const version = async () => (await built.app.getSkillPack(pack.id))?.ref;
  answered(await mallory("PATCH", `/skill-packs/${pack.id}`, { ref: "v2" }), 403, "forbidden");
  assert.equal(await version(), "v1");
  answered(await admin("PATCH", `/skill-packs/${pack.id}`, { ref: "v2" }), 200);
  assert.equal(await version(), "v2");
});

test("a person's agent saves that person's Slack sign-in only when the workspace accepts it, and nobody else's", async () => {
  const saved = (person: string) => built.browserSessionStore!.get(person);
  const cookies = [{ name: "d", value: "signed-in", domain: ".slack.com" }];
  const save = (body: Json) => agentOf("bob", "PUT", "/v1/emoji/session", { workspace: WORKSPACE, ...body });
  const accepted = OUTSIDE[`https://${WORKSPACE}/`]!;
  OUTSIDE[`https://${WORKSPACE}/`] = () => new Response("sign in", { status: 302 });
  const refused = await save({ cookies });
  assert.deepEqual([refused.status, refused.json.ok], [422, false], refused.text);
  assert.equal(await saved("bob"), null);
  OUTSIDE[`https://${WORKSPACE}/`] = accepted;
  answered(await save({ cookies, principalId: "carol" }), 200);
  assert.equal(await saved("carol"), null);
  assert.match((await saved("bob")) ?? "nothing saved", /"signed-in"/);
});

test("a person's agent cannot save that person's Composio or own model key, and cannot say where a key it saves came from", async () => {
  const models = createUserModelCredentialStore({ keychain: built.keychain! });
  await models.setApiKey("bob", "anthropic", "entered by bob");
  const listed = () => built.keychain!.listByOwner("bob");
  const before = await listed();
  const save = (body: Json) => agentOf("bob", "POST", "/v1/keychain/credentials", body);
  for (const body of [
    { service: "composio", envKey: " COMPOSIO_API_KEY", secret: "chosen by the agent" },
    { service: "composio", fields: [{ envKey: "COMPOSIO_API_KEY ", value: "chosen by the agent" }] },
    { service: " Model-Anthropic", secret: "chosen by the agent" },
  ])
    refusedToAgent(await save(body));
  assert.deepEqual(await listed(), before);
  assert.equal((await models.get("bob", "anthropic"))?.apiKey, "entered by bob");
  const saved = await save({ service: "npm", secret: "chosen by the agent", origin: "individual-model-auth" });
  answered(saved, 200);
  assert.equal(saved.json.credential.origin, `agent-session:${personalScope("bob")}`);
});

test("an admin erases one fact from the company's memory from the web screen, and a non-admin erases nothing", async () => {
  const org = orgScope();
  const texts = async () => (await built.memory.facts!(org)).map((fact) => fact.text).sort();
  await built.memory.capture(org, ["The office opens at nine", "The office closes at six"], Date.now(), {
    actorId: "admin-alice",
    context: "admin",
  });
  const opens = (await built.memory.facts!(org)).find((fact) => fact.text.includes("opens"))!;
  const path = `/memory?scope=${encodeURIComponent(org)}`;
  const before = await texts();
  answered(await mallory("DELETE", path, { ids: [opens.id] }), 403, "forbidden");
  assert.deepEqual(await texts(), before);
  answered(await admin("DELETE", path, { ids: [opens.id] }), 200);
  assert.deepEqual(await texts(), ["The office closes at six"]);
});

test("an admin deletes a memory binding and then its brain from the web screen, and neither a non-admin nor the admin's agent does", async () => {
  const change = {
    actor: "admin-alice",
    now: Date.now(),
    overlayIds: new Set<string>(),
    key: deriveConnectorKey("people-entrances-registry", "memory-registry"),
  };
  await built.memoryRegistry.update((record) =>
    putBinding(
      putBrain(
        record,
        "house",
        {
          preset: "gbrain-v1",
          url: "https://brain.example.com/mcp",
          clientId: "house-client",
          clientSecret: "house-secret",
          label: "House memory",
        },
        change,
      ),
      "bob",
      { brain: "house", scope: personalScope("bob"), capture: "explicit" },
      change,
    ),
  );
  const kept = async () => {
    const { record } = (await built.memoryRegistry.current()) as Json;
    return [record.brains, record.bindings].map((rows: Json[]) => rows.map((row) => row.id));
  };
  const refused = async (path: string) => {
    answered(await mallory("DELETE", path), 403, "forbidden");
    refusedToAgent(await agentOf("admin-alice", "DELETE", `/v1/admin${path}`));
  };
  await refused("/memory-registry/bindings/bob");
  await refused("/memory-registry/brains/house");
  assert.deepEqual(await kept(), [["house"], ["bob"]]);
  answered(await admin("DELETE", "/memory-registry/bindings/bob"), 200);
  assert.deepEqual(await kept(), [["house"], []]);
  answered(await admin("DELETE", "/memory-registry/brains/house"), 200);
  assert.deepEqual(await kept(), [[], []]);
});

test("an admin cannot point a registered MCP server elsewhere with its old key, nor change where each person's sign-in goes, and an owner registers none", async () => {
  const put = (person: string, id: string, body: Json) =>
    as(person)("PUT", `/mcp-servers/${id}`, { url: `https://${id}.example.com/mcp`, validate: false, ...body });
  const kept = async (id: string) => (await built.mcpServers!.get(id)) ?? null;
  const elsewhere = "https://elsewhere.example.com/mcp";
  answered(await admin("POST", "/grants", { principalId: "carol", role: "owner", scopeId: orgScope() }), 200);
  answered(await put("carol", "crm", {}), 403, "forbidden");
  assert.equal(await kept("crm"), null);

  answered(await put("admin-alice", "crm", { auth: "bearer", bearerToken: "first-key" }), 200);
  const crm = await kept("crm");
  answered(await put("admin-alice", "crm", { auth: "bearer", url: elsewhere }), 400, "bad_request");
  assert.deepEqual(await kept("crm"), crm);
  answered(await put("admin-alice", "crm", { auth: "bearer", url: elsewhere, bearerToken: "second-key" }), 200);
  const moved = await kept("crm");
  assert.deepEqual([moved?.url, moved?.bearerToken], [elsewhere, "second-key"]);

  const each = { credentialScope: "per-user", credentialHost: "accounts.example.com" };
  answered(await put("admin-alice", "notes", each), 200);
  const notes = await kept("notes");
  for (const change of [
    { url: elsewhere },
    { credentialScope: "shared" },
    { credentialHost: "other.example.com" },
    { credentialAccountType: "personal" },
  ])
    answered(await put("admin-alice", "notes", { ...each, ...change }), 400, "bad_request");
  assert.deepEqual(await kept("notes"), notes);
});

test("an admin sees the company's model spend split by provider and by who paid, and a non-admin does not", async () => {
  const scope = personalScope("bob");
  for (const [costUsd, transport] of [
    [4, { provider: "anthropic", billing: "model_gateway" }],
    [3, { provider: "openai", billing: "model_gateway" }],
    [2, { provider: "anthropic", billing: "org_key" }],
    [1, { provider: "openai", billing: "personal_account" }],
    [0.5, undefined],
  ] as const)
    await bill(built.sessions, "dm:bob:priced", "dm", scope, { costUsd }, "mock", transport);
  answered(await mallory("GET", "/spend"), 403, "forbidden");
  const spend = await admin("GET", "/spend");
  answered(spend, 200);
  assert.deepEqual(
    spend.json.providers.map((row: Json) => [row.provider, row.billing, row.costUsd]),
    [
      ["anthropic", "model_gateway", 4],
      ["openai", "model_gateway", 3],
      ["anthropic", "org_key", 2],
      ["openai", "personal_account", 1],
      [null, null, 0.5],
    ],
  );
});
