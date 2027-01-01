import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { subscribe } from "node:diagnostics_channel";
import dns from "node:dns";
import type { Server } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { signedRequestHeaders } from "../plugins/chassis/src/source-auth-sign.ts";
import { createServer } from "../src/api/server.ts";
import { createDeployStore } from "../src/deploy/deploy-store.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { channelPair, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { testConfig } from "./support/test-config.ts";
import { testDeployBackings } from "./support/test-database.ts";
import { testTenant } from "./support/test-tenant.ts";
import { listen, close } from "./support/http-server.ts";
import { portalIdentityHeader, portalSigner } from "./support/browser-session.ts";

type Json = Record<string, any>;

const SECRET = "named-person-source".repeat(3);
const CAPABILITY_SECRET = "named-person-agent".repeat(3);
const IDENTITY_SECRET = "named-person-identity".repeat(3);
const sign = portalSigner(SECRET, IDENTITY_SECRET);
const ADMIN = "admin-alice";
const TENANT_ID = "90e4b7f7-f6af-4a2a-b8d3-942714b0d6f2";
const DIRECTORY = `https://login.microsoftonline.com/${TENANT_ID}/oauth2/v2.0`;

const outside: { url: string; body: string }[] = [];
const network = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "127.0.0.1" || url.hostname.endsWith("sprites.dev")) return network(input, init);
  outside.push({ url: url.origin + url.pathname, body: String(init?.body ?? "") });
  if (url.hostname === "auth.openai.com") return new Response("{}", { status: 403 });
  return Response.json({ access_token: "plain plain", refresh_token: "plain plain", expires_in: 1, value: [] });
};

const lookup = dns.lookup;
dns.lookup = ((host: string, options: unknown, callback: (error: Error) => void) =>
  host === "127.0.0.1" || host === "localhost"
    ? lookup(host, options as never, callback as never)
    : callback(new Error(`no outside network for ${host}`))) as typeof dns.lookup;
syncBuiltinESMExports();
const guarded: string[] = [];
subscribe("undici:request:create", (message) => {
  const { origin, path } = (message as { request: { origin: string; path: string } }).request;
  if (!String(origin).startsWith("http://127.0.0.1")) guarded.push(`${origin}${path}`);
});

const config = testConfig({
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  adminGrants: `${ADMIN}:org_admin`,
  suggestedActivitiesEnabled: true,
  backgroundWorkEnabled: true,
});
config.awsDeploy = { ...config.awsDeploy, appsDomain: "apps.example.com", gateSecret: SECRET };
const built = stopAtEnd(buildApp(config));
const gate = {
  deployAppsDomain: "apps.example.com",
  deployGateSecret: SECRET,
  deployAppsSessionSecret: "named-person-session".repeat(3),
};
const listening: Server[] = [];

async function serve(apps: Partial<typeof gate>, core = built) {
  const server = createServer(core.app, {
    ...testCore(core),
    signingSecret: SECRET,
    capabilitySecret: CAPABILITY_SECRET,
    portalIdentitySecret: IDENTITY_SECRET,
    requireSignedPortalIdentity: true,
    oauthFetch: (url, init) => fetch(url, init),
    ...apps,
  });
  listening.push(server);
  return listen(server);
}

let base = "";
before(async () => {
  base = await serve(gate);
});

after(async () => {
  globalThis.fetch = network;
  await Promise.all(listening.map(close));
});

async function send(person: string | null, method: string, path: string, body?: Json, at = base) {
  const raw = body && JSON.stringify(body);
  const { target, headers } = sign(person, method, path, raw);
  const res = await fetch(`${at}${target}`, { method, headers, ...(raw ? { body: raw } : {}) });
  return { status: res.status, json: (await res.json()) as Json };
}

const audited = async (action: string) =>
  (await built.auditLog.events(testTenant))
    .filter((event) => event.action === action)
    .map((event) => event.principalId);

test("PRM-14: an app's own address, as appUrl and as the browser redirect, is offered only when the gate that serves it is configured", async () => {
  await seedMembers(built.app, [testMember(ADMIN)]);
  const named = await send(ADMIN, "PUT", "/v1/admin/scopes/org:default-org/app-handle", {
    principalId: ADMIN,
    handle: "acme1",
  });
  assert.equal(named.status, 200, JSON.stringify(named.json));
  const store = createDeployStore(testDeployBackings({}, config.databaseUrl));
  const name = `notes-${randomUUID().slice(0, 8)}`;
  const { id } = await store.create({
    ownerScopeId: personalScope("maker"),
    createdBy: "maker",
    entrypoint: "node server.js",
    snapshotDir: "/snapshot",
    homeDir: "/home",
    env: {},
    name,
  });
  const offered = async (at: string) => {
    const detail = await send("maker", "GET", `/v1/apps/${id}?principalId=maker`, undefined, at);
    const list = await send("maker", "GET", "/v1/apps?principalId=maker", undefined, at);
    assert.deepEqual([detail.status, list.status], [200, 200], JSON.stringify([detail.json, list.json]));
    const listed = (list.json.apps as Json[]).find((each) => each.id === id)!;
    assert.equal(listed.webUrl, detail.json.app.webUrl);
    const path = withSourceAuthNonce(`/d/${name}/`, SECRET);
    const headers = {
      ...signedRequestHeaders(SECRET, "GET", path, "maker", { "x-as-principal": "maker" }),
      ...portalIdentityHeader(IDENTITY_SECRET, "maker"),
      "sec-fetch-dest": "document",
    };
    const opened = await fetch(`${at}${path}`, { headers, redirect: "manual" });
    await opened.arrayBuffer();
    const sent = opened.headers.get("location")?.split("?")[0];
    return { detail: detail.json.app.appUrl, list: listed.appUrl, redirected: opened.status === 302, sent };
  };
  const opens = async (at: string) =>
    (await send("maker", "GET", `/v1/apps/${id}?principalId=maker`, undefined, at)).json.app.webUrl;
  const served = await offered(base);
  assert.equal(served.detail, `https://acme1-${name}.apps.example.com/`);
  assert.equal(served.list, served.detail);
  assert.deepEqual([served.redirected, served.sent], [true, served.detail]);
  for (const missing of Object.keys(gate)) {
    const without = await offered(await serve({ ...gate, [missing]: undefined }));
    assert.deepEqual(without, { detail: undefined, list: undefined, redirected: false, sent: undefined });
  }
  const { deployGateSecret: gateSecret, deployAppsSessionSecret } = gate;
  const settings = { ...config, publicWebUrl: "https://app.example.com", deployAppsSessionSecret };
  for (const [changed, address] of [
    [settings, `https://acme1-${name}.apps.example.com/`],
    [{ ...settings, deployAppsSessionSecret: undefined }, `https://app.example.com/d/${name}/`],
    [
      { ...settings, awsDeploy: { ...settings.awsDeploy, gateSecret: undefined } },
      `https://app.example.com/d/${name}/`,
    ],
  ] as const) {
    assert.equal(settings.awsDeploy.gateSecret, gateSecret);
    assert.equal(await opens(await serve({}, stopAtEnd(buildApp(changed)))), address);
  }
});

test("PRM-18: consent and token refresh for Microsoft go to the directory the app is registered in", async () => {
  const person = "dana";
  await seedMembers(built.app, [testMember(person), testMember(ADMIN)]);
  await built.featureFlags.setEnabled("inbox_loops", personalScope(person), true, person);
  const register = async (hostedDomain?: string) => {
    const saved = await send(ADMIN, "PUT", "/v1/admin/scopes/org:default-org/connectors", {
      principalId: ADMIN,
      provider: "microsoft",
      clientId: "plain",
      clientSecret: "plain plain",
      ...(hostedDomain ? { hostedDomain } : {}),
    });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
  };
  outside.length = 0;
  guarded.length = 0;
  const callback = `${base}/v1/connectors/oauth/microsoft/callback`;
  const consent = () =>
    send(
      person,
      "GET",
      `/v1/connectors/oauth/microsoft/start?principalId=${person}&redirectUri=${encodeURIComponent(callback)}`,
    );
  for (const wrong of [undefined, "common", "organizations", "consumers"]) {
    await register(wrong);
    const refused = await consent();
    assert.deepEqual([refused.status, refused.json.error], [501, "oauth_not_configured"], JSON.stringify(refused.json));
    assert.match(refused.json.message, /tenant|directory/i);
    assert.equal(refused.json.authorizeUrl, undefined);
    assert.deepEqual([(await audited("connector.oauth.start")).includes(person), outside], [false, []]);
  }
  await register(TENANT_ID);
  const started = await consent();
  assert.equal(started.status, 200, JSON.stringify(started.json));
  const url = new URL(started.json.authorizeUrl);
  assert.equal(url.origin + url.pathname, `${DIRECTORY}/authorize`);
  const state = url.searchParams.get("state")!;
  const connected = await send(person, "GET", `/v1/connectors/oauth/microsoft/callback?code=plain&state=${state}`);
  assert.equal(connected.status, 200, JSON.stringify(connected.json));
  assert.deepEqual(
    outside.map((call) => call.url),
    [`${DIRECTORY}/token`],
  );
  assert.deepEqual(guarded, []);
  await send(person, "GET", `/v1/connectors/outlook/sent?principalId=${person}`);
  assert.deepEqual([...new Set(guarded)], [`${DIRECTORY}/token`]);
});

test("PRM-1021: with a signed portal identity required, a request with none or naming another person is refused and changes nothing", async () => {
  await seedMembers(
    built.app,
    ["U1", "U2", "alice", "bob", ADMIN].map((person) => testMember(person)),
  );
  await seedChannels(built.app, [{ channelId: "C21", name: "general", isPrivate: true }], [channelPair("C21", "U1")]);
  const client = await send(ADMIN, "PUT", "/v1/admin/scopes/org:default-org/connectors", {
    principalId: ADMIN,
    provider: "google",
    clientId: "plain",
    clientSecret: "plain plain",
  });
  assert.equal(client.status, 200, JSON.stringify(client.json));

  const spawn = { principalId: "U2", scopeId: "personal:U2" };
  const conversations = async () => (await built.sessions.listByScope(personalScope("U2"))).length;
  const had = await conversations();
  assert.equal((await send(null, "POST", "/v1/sessions", spawn)).status, 401);
  assert.equal((await send("U1", "POST", "/v1/sessions", spawn)).status, 403);
  assert.equal(await conversations(), had);
  assert.equal((await send("U2", "POST", "/v1/sessions", spawn)).status, 201);
  assert.equal(await conversations(), had + 1);

  await built.memory.capture(scopeId("personal", "U2"), ["Bob keeps a private fact"], Date.parse("2026-05-31"));
  const facts = async () => (await send("U2", "GET", "/v1/memory?principalId=U2")).json.facts as Json[];
  const [fact] = await facts();
  const forget = (person: string | null) =>
    send(person, "DELETE", "/v1/memory", { principalId: "U2", ids: [fact!.id] });
  assert.equal((await forget(null)).status, 401);
  assert.equal((await forget("U1")).status, 403);
  assert.deepEqual(
    (await facts()).map((each) => each.text),
    ["Bob keeps a private fact"],
  );
  assert.equal((await forget("U2")).status, 200);
  assert.deepEqual(await facts(), []);

  const reads = [
    "/v1/connectors/oauth/google/start?redirectUri=https%3A%2F%2Fexample.test%2Fcb&",
    "/v1/spend?",
    "/v1/directory/channels?q=gen&",
  ];
  for (const path of reads) {
    assert.equal((await send(null, "GET", `${path}principalId=U1`)).status, 401, path);
    assert.equal((await send("U1", "GET", `${path}principalId=U2`)).status, 403, path);
    const own = await send("U1", "GET", `${path}principalId=U1`);
    assert.equal(own.status, 200, `${path} ${JSON.stringify(own.json)}`);
  }
  assert.equal((await send("U1", "GET", "/v1/directory/channels?q=gen")).status, 403);
  assert.deepEqual(await audited("connector.oauth.start").then((all) => all.filter((p) => p === "U2")), []);

  const starters = await send(ADMIN, "PUT", "/v1/admin/scopes/org:default-org/activity-seeds", {
    principalId: ADMIN,
    seeds: { activities: [{ id: "s1", title: "Plain", prompt: "plain", icon: "📌" }] },
  });
  assert.equal(starters.status, 200, JSON.stringify(starters.json));
  for (const person of ["U1", "U2", "alice", "bob"]) {
    const talked = await built.app.turn({
      surface: "test",
      actor: { externalId: person },
      conversation: { kind: "dm", threadRef: `dm:${person}:${randomUUID()}` },
      text: "hello",
    });
    assert.equal(talked.status, "ok");
  }
  const suggestions = async (person: string) => {
    const listed = await send(person, "POST", "/v1/suggested-activities", { principalId: person });
    assert.equal(listed.status, 200, JSON.stringify(listed.json));
    return (listed.json.activities as Json[]).map((activity) => activity.id as string);
  };
  const offeredToBob = await suggestions("bob");
  const id = "s1";
  assert.deepEqual([offeredToBob, await suggestions("alice")], [[id], [id]]);
  const dismiss = (person: string | null, principalId: string) =>
    send(person, "POST", "/v1/suggested-activities/dismiss", { id, principalId });
  assert.equal((await dismiss(null, "U1")).status, 401);
  assert.equal((await dismiss("U1", "U2")).status, 403);
  assert.deepEqual([await suggestions("U1"), await suggestions("U2")], [[id], [id]]);
  assert.equal((await dismiss("U1", "U1")).status, 200);
  assert.deepEqual([await suggestions("U1"), await suggestions("U2")], [[], [id]]);
  const refused = await dismiss("alice", "bob");
  assert.deepEqual([refused.status, refused.json.error], [403, "forbidden"]);
  assert.deepEqual(await suggestions("bob"), offeredToBob);
  assert.equal((await dismiss("alice", "alice")).status, 200);
  assert.equal((await suggestions("alice")).includes(id), false);
  assert.deepEqual(await suggestions("bob"), offeredToBob);

  const mine = "alice@default-org";
  const theirs = "bob@default-org";
  const account = async (person: string) =>
    (await send(person, "GET", `/v1/user-model-auth/status?principalId=${person}`)).json;
  const keyed = await send(theirs, "POST", "/v1/user-model-auth/api-key", {
    principalId: theirs,
    provider: "claude",
    apiKey: "plain plain",
  });
  assert.equal(keyed.status, 200, JSON.stringify(keyed.json));
  const before = await account(theirs);
  assert.equal(before.connections.length, 1);
  outside.length = 0;
  const started = await send(mine, "POST", "/v1/user-model-auth/claude/start", { principalId: mine });
  const routes: [string, Json][] = [
    ["api-key", { provider: "chatgpt", apiKey: "plain plain" }],
    ["disconnect", { provider: "claude" }],
    ["chatgpt/poll", { deviceAuthId: "plain", userCode: "plain" }],
    ["claude/start", {}],
    ["claude/complete", { code: "plain", verifier: started.json.verifier }],
  ];
  for (const [route, body] of routes) {
    const path = `/v1/user-model-auth/${route}`;
    const untouched = [await account(mine), outside.length];
    assert.equal((await send(mine, "POST", path, { ...body, principalId: theirs })).status, 403, route);
    assert.deepEqual([await account(mine), outside.length], untouched, route);
    assert.deepEqual(await account(theirs), before, route);
    const own = await send(mine, "POST", path, { ...body, principalId: mine });
    assert.equal(own.status, 200, `${route} ${JSON.stringify(own.json)}`);
  }
});
