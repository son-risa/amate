import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, createHmac } from "node:crypto";
import type { AddressInfo } from "node:net";
import type { App as BoltApp } from "@slack/bolt";
import { PUBLIC } from "@microsoft/teams.api";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { Agent } from "undici";
import { createServer } from "../src/api/server.ts";
import { orgId } from "../src/config.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { createManagedSlack } from "../src/surfaces/slack-managed.ts";
import { signGenericChat, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "../src/surfaces/generic-chat/protocol.ts";
import { inTenant } from "../src/tenants/claim.ts";
import { personalScope } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { browserImpersonationCookie, browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { startMcpTestServer } from "./support/mcp-test-server.ts";
import { testConfig } from "./support/test-config.ts";
import { ownerUrl, TEST_TENANT, testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;
interface Asked {
  method: string;
  headers: Headers;
  body: string;
}

const SECRET = "outside-entrances-secret".repeat(3);
const CHAT_SECRET = "outside-entrances-partner-chat".repeat(2);
const CHAT_ISSUER = "https://idp.example";
const RELAY_TOKEN = "outside-entrances-slack-relay".repeat(2);
const OPENAI_KEY = "sk-company-voice";
const ANDO = { workspaceId: "ws_01jzn7e61x3a7v9h2r7t2m3q4p", apiKey: "ando_sk_test", senderKey: "ando-sender-key-1" };
const TEAMS = {
  tenantId: "0f2e7c64-5b1a-4d3e-9c8b-2a6f1e4d7b90",
  appId: "3d9b1f27-8e4c-4a6b-b5d2-7c1e9f0a4b63",
  appSecret: "bot-secret",
};
const GMAIL = {
  topic: "projects/test/topics/gmail",
  audience: "https://qm.test/v1/loop-ingress/gmail",
  serviceAccount: "push@test.iam.gserviceaccount.com",
};

const vendorKey = await generateKeyPair("RS256");
const strangerKey = await generateKeyPair("RS256");
const vendorKeys = { keys: [{ ...(await exportJWK(vendorKey.publicKey)), kid: "k1", alg: "RS256" }] };
const signedBy = (key: typeof vendorKey.privateKey, issuer: string, audience: string, claims: Json) =>
  new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(key);

const vendors = new Map<string, (asked: Asked) => Response | Promise<Response>>();
const asked: { url: string; request: Asked }[] = [];
const network = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  const vendor = vendors.get(`${url.origin}${url.pathname}`);
  if (!vendor) {
    if (url.hostname !== "127.0.0.1" && !url.hostname.endsWith("sprites.dev") && !url.hostname.endsWith(".invalid"))
      throw new Error(`unexpected outside request to ${url.origin}${url.pathname}`);
    return network(input, init);
  }
  const request = {
    method: init?.method ?? "GET",
    headers: new Headers(init?.headers),
    body: init?.body ? Buffer.from(await new Response(init.body).arrayBuffer()).toString() : "",
  };
  asked.push({ url: url.href, request });
  return vendor(request);
};
const rerouted = new Map<string, string>();
const loopback = new Agent();
const dispatch = Agent.prototype.dispatch;
Agent.prototype.dispatch = function (options, handler) {
  const origin = rerouted.get(new URL(options.origin!).origin);
  if (!origin) throw new Error(`unexpected outside request to ${options.origin}`);
  return dispatch.call(loopback, { ...options, origin }, handler);
};
vendors.set("https://www.googleapis.com/oauth2/v3/certs", () => Response.json(vendorKeys));
vendors.set(new URL("keys", PUBLIC.openIdMetadataUrl).href, () => Response.json(vendorKeys));

const config = testConfig({
  signingSecret: SECRET,
  publicUrl: "https://qm.test",
  publicWebUrl: "https://qm.test",
  emailAuthDomain: "example.com",
  genericChat: { url: "https://chat.example", secret: CHAT_SECRET, issuer: CHAT_ISSUER, webContinuation: false },
  gmailPubSub: GMAIL,
  openaiApiKey: OPENAI_KEY,
});
const owner = createPgPool(ownerUrl(config.databaseUrl!).toString());
await owner.q("UPDATE tenants SET settings = settings || $2 WHERE id = $1", [
  TEST_TENANT,
  { ando: ANDO, teams: TEAMS },
]);
await owner.q("INSERT INTO tenant_external_orgs(issuer, org_id, tenant) VALUES ($1, '7001', $2)", [
  CHAT_ISSUER,
  TEST_TENANT,
]);
const built = stopAtEnd(buildApp(config));
const managedSlack = createManagedSlack({
  serviceUrl: "https://bridge.example",
  token: RELAY_TOKEN,
  appId: "A123",
  store: built.slackInstallation,
});
const server = createServer(built.app, {
  ...testCore(built),
  ...browserSessionDeps,
  openaiApiKey: OPENAI_KEY,
  managedSlack,
  signingSecret: SECRET,
  capabilitySecret: "outside-entrances-agent".repeat(3),
  portalIdentitySecret: "outside-entrances-person".repeat(3),
  requireSignedPortalIdentity: true,
});
let base = "";

before(async () => {
  await seedMembers(
    built.app,
    ["alice", "bob", "carol", "admin-alice"].map((person) => testMember(person, person)),
  );
  await built.featureFlags.setEnabled("inbox_loops", personalScope("alice"), true, "test");
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(async () => {
  server.closeAllConnections();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

async function send(
  method: string,
  path: string,
  headers: Record<string, string>,
  body?: string | Uint8Array<ArrayBuffer>,
) {
  const res = await fetch(`${base}${path}`, { method, headers, body, redirect: "manual" });
  const text = await res.text();
  const json: Json = res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : {};
  return { status: res.status, text, json, location: res.headers.get("location") };
}
type Answer = Awaited<ReturnType<typeof send>>;

const JSON_TYPE = { "content-type": "application/json" };
const bearer = (token: string) => ({ ...JSON_TYPE, authorization: `Bearer ${token}` });
const signedIn = (person: string) => ({ cookie: browserSessionCookie(person), origin: "https://qm.test" });
const as = (person: string, method: string, path: string, body?: unknown) =>
  send(
    method,
    `/api${path}`,
    { ...JSON_TYPE, ...signedIn(person) },
    body === undefined ? undefined : JSON.stringify(body),
  );
const answered = (answer: Answer, status: number, body: Json) =>
  assert.deepEqual([answer.status, answer.json], [status, body]);
const refused = (answer: Answer, status: number, error: string) =>
  assert.deepEqual([answer.status, answer.json.error], [status, error]);
const seconds = () => Math.floor(Date.now() / 1000);
const audited = async (action: string) =>
  (await built.auditLog.events(testTenant)).filter((e) => e.action === action).map((e) => e.principalId);

const chatMessages = async (surface: string, container: string) =>
  (await built.surfaceCache.readMessages(container, { surface, noFallback: true })).map((m) => m.text);

test("a partner chat message is taken in only with a fresh signature made with the shared secret", async () => {
  const deliver = (id: string, body: string, secret: string, at = seconds()) => {
    const ada = { id: "5", email: "ada@example.com", name: "Ada Lovelace" };
    const raw = JSON.stringify({
      event_id: `ev-${id}`,
      type: "message.created",
      account: "7001",
      chat: { id: "88", kind: "group", name: "Launch crew", members: [ada, { id: "9", name: "QM", bot: true }] },
      message: { id, user: ada, body, mentions_agent: false, created_at: "2026-11-02T20:00:00Z" },
    });
    return send(
      "POST",
      "/v1/surfaces/generic-chat/events",
      { ...JSON_TYPE, [TIMESTAMP_HEADER]: String(at), [SIGNATURE_HEADER]: signGenericChat(secret, String(at), raw) },
      raw,
    );
  };
  refused(await deliver("1001", "forged", "another-secret".repeat(4)), 401, "unauthorized");
  refused(await deliver("1002", "replayed", CHAT_SECRET, seconds() - 301), 401, "unauthorized");
  assert.deepEqual(await chatMessages("partner-chat", "partner-chat:7001:group:88"), []);
  assert.equal((await deliver("1003", "hello there", CHAT_SECRET)).status, 200);
  assert.deepEqual(await chatMessages("partner-chat", "partner-chat:7001:group:88"), ["hello there"]);
});

test("an Ando message is taken in only from the workspace this organization is bound to, with its sender key", async () => {
  const roster = [
    { id: "wm_ada", display_name: "Ada", email: "ada@example.com", principal_type: "user", workspace_role: "member" },
    { id: "wm_qm", display_name: "QM", email: null, principal_type: "agent", workspace_role: "member" },
  ];
  const tools: Record<string, unknown> = {
    list_conversations: {
      items: [{ conversation_id: "cv_1", name: "launch", kind: "channel", visibility: "public", is_bridge: false }],
    },
    list_workspace_members: {
      items: roster,
      page: { next_cursor: null },
      coverage: { omitted_count: 0, content_truncated: false },
    },
  };
  const mcp = await startMcpTestServer(
    { after },
    {
      stateless: true,
      json: true,
      tools: Object.keys(tools).map((name) => ({ name, inputSchema: { type: "object" } })),
      call: (name) => ({ content: [{ type: "text", text: JSON.stringify(tools[name]) }] }),
    },
  );
  rerouted.set("https://mcp.ando.so", mcp.url);
  vendors.set("https://api.ando.so/v1/conversation-messages/msg_1", () =>
    Response.json({
      data: {
        id: "msg_1",
        conversation_id: "cv_1",
        author_workspace_membership_id: "wm_ada",
        content: "ship it on Friday",
        attachments: [],
        thread_root_id: null,
        created_at: "2026-11-02T20:00:00Z",
      },
    }),
  );
  const deliver = (key: string, workspace = ANDO.workspaceId) =>
    send(
      "POST",
      "/v1/surfaces/ando/events",
      bearer(key),
      JSON.stringify({
        id: "evt_1",
        type: "message.created",
        workspace_id: workspace,
        data: { object: { id: "msg_1" } },
        delivery: { recipient_workspace_membership_id: "wm_qm", wake_reason: "channel_message" },
      }),
    );
  const container = `ando:${ANDO.workspaceId}:group:cv_1`;
  refused(await deliver("ando-sender-key-2"), 401, "unauthorized");
  refused(await deliver(ANDO.senderKey, "ws_01jzn7e61x3a7v9h2r7t2m3q4z"), 401, "unauthorized");
  assert.deepEqual(await chatMessages("ando", container), []);
  const taken = await deliver(ANDO.senderKey);
  assert.equal(taken.status, 200, taken.text);
  assert.deepEqual(await chatMessages("ando", container), ["ship it on Friday"]);
});

test("a Teams activity is accepted only for a bound Microsoft tenant, with Microsoft's signature for this bot and this service", async () => {
  const deliver = async (
    { key = vendorKey.privateKey, audience = TEAMS.appId, serviceurl = "https://smba.trafficmanager.net/amer/" } = {},
    tenantId = TEAMS.tenantId,
  ) =>
    send(
      "POST",
      "/v1/surfaces/teams/activities",
      bearer(await signedBy(key, PUBLIC.tokenIssuer, audience, { serviceurl })),
      JSON.stringify({
        type: "message",
        id: "1700000000002",
        serviceUrl: "https://smba.trafficmanager.net/amer/",
        from: { id: "29:ada", name: "Ada" },
        recipient: { id: `28:${TEAMS.appId}`, name: "QM" },
        conversation: { id: "19:abc@thread.tacv2", conversationType: "meeting", tenantId },
        text: "hello",
      }),
    );
  refused(await deliver({ key: strangerKey.privateKey }), 401, "unauthorized");
  refused(await deliver({ audience: "1b4e28ba-2fa1-11d2-883f-0016d3cca427" }), 401, "unauthorized");
  refused(await deliver({ serviceurl: "https://elsewhere.example/" }), 401, "unauthorized");
  refused(await deliver({}, "1b4e28ba-2fa1-11d2-883f-0016d3cca427"), 404, "unknown_account");
  answered(await deliver(), 200, { ok: true, ignored: "activity" });
});

let loopsMade = 0;
async function webhookLoop() {
  const made = await as("alice", "POST", "/loops", {
    name: `Alerts ${++loopsMade}`,
    playbook: "Look at each alert.",
    successCondition: "Every alert was looked at.",
  });
  assert.equal(made.status, 200, made.text);
  const loopId = made.json.loop.id as string;
  const added = await as("alice", "POST", `/loops/${loopId}/ingestion`, { kind: "webhook" });
  assert.equal(added.status, 201, added.text);
  return { loopId, sourceId: added.json.source.id as string, secret: added.json.secret as string };
}
const deliveriesOf = async (sourceId: string) =>
  (await owner.q("SELECT json FROM loop_ingress_deliveries WHERE json->>'ingressId' = $1", [sourceId])).length;

test("a loop's webhook takes in an event signed with its own secret, once, until its owner switches it off", async () => {
  const { loopId, sourceId, secret } = await webhookLoop();
  const event = JSON.stringify({ title: "Disk is full" });
  const deliver = (key: string) =>
    send(
      "POST",
      `/v1/loop-ingress/${sourceId}`,
      { ...JSON_TYPE, "x-signature": createHmac("sha256", key).update(event).digest("hex") },
      event,
    );
  const wrong = await deliver((await webhookLoop()).secret);
  assert.deepEqual([wrong.status, wrong.text], [401, "Invalid signature"]);
  assert.equal(await deliveriesOf(sourceId), 0);
  for (const attempt of ["first", "repeated"]) {
    const taken = await deliver(secret);
    assert.deepEqual([taken.status, taken.text], [202, "Accepted"], attempt);
    assert.equal(await deliveriesOf(sourceId), 1, attempt);
  }
  const off = await as("alice", "PATCH", `/loops/${loopId}/ingestion/${sourceId}`, { enabled: false });
  assert.equal(off.status, 200, off.text);
  const late = await deliver(secret);
  assert.deepEqual([late.status, late.text], [404, "Not found"]);
});

test("a Gmail notice is taken in only when Google signed it for this address and this service account", async () => {
  const { sourceId } = await webhookLoop();
  await owner.q("UPDATE loop_ingress SET json = json || $2 WHERE id = $1", [
    sourceId,
    { kind: "gmail", gmail: { email: "alice@example.com", historyId: "10", expiresAt: Date.now() + 3_600_000 } },
  ]);
  const deliver = async ({
    key = vendorKey.privateKey,
    audience = GMAIL.audience,
    email = GMAIL.serviceAccount,
    mailbox = "alice@example.com",
  } = {}) =>
    send(
      "POST",
      "/v1/loop-ingress/gmail",
      bearer(await signedBy(key, "https://accounts.google.com", audience, { email, email_verified: true })),
      JSON.stringify({
        message: {
          data: Buffer.from(JSON.stringify({ emailAddress: mailbox, historyId: "20" })).toString("base64"),
        },
      }),
    );
  for (const [forgery, changed] of Object.entries({
    "another key": { key: strangerKey.privateKey },
    "another address": { audience: "https://elsewhere.example/" },
    "another service account": { email: "push@example.com" },
  })) {
    const answer = await deliver(changed);
    assert.deepEqual([answer.status, answer.text], [401, "Invalid Pub/Sub identity"], forgery);
  }
  assert.equal((await deliver({ mailbox: "bob@example.com" })).status, 202);
  assert.equal(await deliveriesOf(sourceId), 0);
  assert.equal((await deliver()).status, 202);
  assert.equal(await deliveriesOf(sourceId), 1);
});

const install = { teamId: "T1", appId: "A123", installId: "install-1", installedAt: 1000, botToken: "xoxb-1" };
const managed = (method: string, path: string, token: string, body: unknown) =>
  send(method, `/v1/slack/managed/${path}`, bearer(token), JSON.stringify(body));

test("only the Slack installation service can connect and remove the organization's Slack app", async () => {
  const connect = (token: string, changed: Partial<typeof install> = {}) =>
    managed("POST", "installation", token, { ...install, ...changed });
  const connected = async () => (await built.slackInstallation.get())?.installId;
  refused(await connect("not-the-relay".repeat(4)), 401, "unauthorized");
  assert.equal(await connected(), undefined);
  answered(await connect(RELAY_TOKEN), 202, { ok: true, ready: false });
  assert.equal(await connected(), "install-1");
  refused(
    await connect(RELAY_TOKEN, { teamId: "T2", installId: "install-2", installedAt: 2000 }),
    409,
    "installation_conflict",
  );
  assert.equal(await connected(), "install-1");

  refused(
    await managed("DELETE", "installation", "not-the-relay".repeat(4), { teamId: "T1", installId: "install-1" }),
    401,
    "unauthorized",
  );
  assert.equal(await connected(), "install-1");
  answered(
    await managed("DELETE", "installation", RELAY_TOKEN, { teamId: "T1", appId: "A123", installId: "install-1" }),
    200,
    { ok: true },
  );
  assert.equal(await connected(), undefined);
  for (const action of ["managed-set", "managed-removed"])
    assert.deepEqual(await audited(`slack-installation.${action}`), ["slack-installation-service"]);
});

const heard = (into: Json[]) =>
  ({
    processEvent: async (incoming: { body: Json; ack: () => Promise<void> }) => {
      into.push(incoming.body);
      await incoming.ack();
    },
  }) as unknown as BoltApp;

test("a relayed Slack event reaches the app only from the installation service and only for the current install", async () => {
  assert.equal(
    (await managed("POST", "installation", RELAY_TOKEN, { ...install, installId: "install-3", installedAt: 3000 }))
      .status,
    202,
  );
  const events: Json[] = [];
  const receiver = managedSlack.receiver("install-3");
  receiver.init(heard(events));
  await inTenant(TEST_TENANT, () => receiver.start(0 as never));
  const relay = (token: string, installId = "install-3") =>
    managed("POST", "events", token, {
      installId,
      teamId: "T1",
      body: {
        type: "event_callback",
        api_app_id: "A123",
        team_id: "T1",
        event_id: "Ev1",
        event: { type: "message", channel: "C1", user: "U1", ts: "1.0", text: "hello" },
      },
    });
  refused(await relay("not-the-relay".repeat(4)), 401, "unauthorized");
  refused(await relay(RELAY_TOKEN, "install-1"), 409, "installation_mismatch");
  assert.equal(events.length, 0);
  assert.equal((await relay(RELAY_TOKEN)).status, 200);
  assert.deepEqual(
    events.map((e) => e.event.text),
    ["hello"],
  );
});

let personaApps = 0;
async function pendingPersonaApp() {
  const persona = `helper-${++personaApps}`;
  vendors.set("https://slack.com/api/apps.manifest.create", () =>
    Response.json({
      ok: true,
      app_id: "A900",
      credentials: { client_id: "client-900", client_secret: "secret-900", signing_secret: `signing-${persona}` },
    }),
  );
  const made = await built.slackInstallation.createApp({
    name: "Helper",
    personaId: persona,
    configToken: "xoxe.xoxp-config",
    updatedBy: "admin-alice",
  });
  return { persona, state: new URL(made.oauthAuthorizeUrl).searchParams.get("state")! };
}

test("a persona's Slack app is connected only by the sign-in that was started for it", async () => {
  const { persona, state } = await pendingPersonaApp();
  vendors.set("https://slack.com/api/oauth.v2.access", ({ body }) => {
    const form = new URLSearchParams(body);
    return Response.json(
      form.get("code") === "good" && form.get("client_secret") === "secret-900"
        ? { ok: true, access_token: "xoxb-900", team: { id: "T900", name: "Acme" } }
        : { ok: false, error: "invalid_code" },
    );
  });
  const comeBack = async (returned: string) => {
    const answer = await send("GET", `/v1/slack/oauth/callback?code=good&state=${returned}`, {});
    assert.equal(answer.status, 302, answer.text);
    const to = new URL(answer.location!);
    return { page: `${to.origin}${to.pathname}`, connected: to.searchParams.get("slack") };
  };
  const page = `https://qm.test/personas/${persona}`;
  assert.deepEqual(await comeBack(`${persona}.${"0".repeat(48)}`), { page, connected: null });
  assert.equal(await built.slackInstallation.hasPersonaApp(persona), false);
  assert.deepEqual(await comeBack(state), { page, connected: "connected" });
  assert.equal(await built.slackInstallation.hasPersonaApp(persona), true);
  assert.deepEqual(await comeBack(state), { page, connected: null });
});

test("a persona's Slack address passes on only events signed with that app's own signing secret", async () => {
  const [{ persona }, other] = [await pendingPersonaApp(), await pendingPersonaApp()];
  const events: Json[] = [];
  const receiver = built.slackInstallation.receiver(persona, `signing-${persona}`);
  receiver.init(heard(events));
  await receiver.start(0 as never);
  const deliver = (signer: string, at = seconds()) => {
    const raw = JSON.stringify({ type: "event_callback", event_id: "Ev2", event: { type: "message", text: "hi" } });
    const signature = createHmac("sha256", `signing-${signer}`).update(`v0:${at}:${raw}`).digest("hex");
    return send(
      "POST",
      `/slack/events/app/${persona}`,
      { ...JSON_TYPE, "x-slack-request-timestamp": String(at), "x-slack-signature": `v0=${signature}` },
      raw,
    );
  };
  refused(await deliver(other.persona), 401, "invalid_signature");
  refused(await deliver(persona, seconds() - 301), 401, "invalid_signature");
  assert.equal(events.length, 0);
  assert.equal((await deliver(persona)).status, 200);
  assert.deepEqual(
    events.map((e) => e.event.text),
    ["hi"],
  );
});

const connectionsOf = async (person: string) =>
  (await built.userModelCredentials.connections(person)).map((c) => c.provider);
const claimsOnly = (claims: Json) =>
  ["{}", JSON.stringify(claims), "x"].map((part) => Buffer.from(part).toString("base64url")).join(".");

test("a person connects their own ChatGPT account, and nobody can do it under someone else's name", async () => {
  const issuer = "https://auth.openai.com";
  let approved = false;
  vendors.set(`${issuer}/api/accounts/deviceauth/usercode`, () =>
    Response.json({ device_auth_id: "device-1", user_code: "ABCD-1234", interval: 5 }),
  );
  vendors.set(`${issuer}/api/accounts/deviceauth/token`, ({ body }) =>
    approved && body.includes("device-1") && body.includes("ABCD-1234")
      ? Response.json({ authorization_code: "auth-1", code_verifier: "verifier-1" })
      : new Response("{}", { status: 403 }),
  );
  vendors.set(`${issuer}/oauth/token`, () =>
    Response.json({
      access_token: "chatgpt-access",
      refresh_token: "chatgpt-refresh",
      id_token: claimsOnly({ [`https://api.openai.com/auth`]: { chatgpt_account_id: "account-1" } }),
      expires_in: 3600,
    }),
  );
  refused(await as("alice", "POST", "/user-model-auth/chatgpt/start", { principalId: "bob" }), 403, "forbidden");
  const started = await as("alice", "POST", "/user-model-auth/chatgpt/start", {});
  assert.equal(started.status, 200, started.text);
  const { deviceAuthId, userCode } = started.json;
  assert.deepEqual([deviceAuthId, userCode], ["device-1", "ABCD-1234"]);
  const poll = (body: Json) =>
    as("alice", "POST", "/user-model-auth/chatgpt/poll", { deviceAuthId, userCode, ...body });
  answered(await poll({}), 200, { status: "pending" });
  assert.deepEqual(await connectionsOf("alice"), []);
  approved = true;
  refused(await poll({ principalId: "bob" }), 403, "forbidden");
  answered(await poll({}), 200, { status: "connected" });
  assert.deepEqual([await connectionsOf("alice"), await connectionsOf("bob")], [["openai"], []]);
});

test("a person connects their own Claude account, and nobody can do it under someone else's name", async () => {
  vendors.set("https://console.anthropic.com/v1/oauth/token", ({ body }) =>
    body.includes("claude-code") && body.includes("claude-verifier")
      ? Response.json({ access_token: "claude-access", refresh_token: "claude-refresh", expires_in: 3600 })
      : new Response("{}", { status: 400 }),
  );
  const complete = (body: Json) =>
    as("bob", "POST", "/user-model-auth/claude/complete", {
      code: "claude-code",
      verifier: "claude-verifier",
      ...body,
    });
  refused(await complete({ principalId: "alice" }), 403, "forbidden");
  refused(await complete({ code: "made-up" }), 502, "oauth_complete_failed");
  assert.deepEqual(await connectionsOf("bob"), []);
  answered(await complete({}), 200, { ok: true });
  assert.deepEqual(await connectionsOf("bob"), ["anthropic"]);
  assert.ok(!(await connectionsOf("alice")).includes("anthropic"));
});

test("a person saves their own model key once the vendor accepts it, and nobody can save one under someone else's name", async () => {
  vendors.set("https://api.anthropic.com/v1/models", ({ headers }) =>
    Response.json({}, { status: headers.get("x-api-key") === "sk-ant-good" ? 200 : 401 }),
  );
  const save = (body: Json) =>
    as("carol", "POST", "/user-model-auth/api-key", { provider: "claude", apiKey: "sk-ant-good", ...body });
  refused(await save({ principalId: "alice" }), 403, "forbidden");
  refused(await save({ apiKey: "sk-ant-bad" }), 400, "invalid_api_key");
  assert.deepEqual(await connectionsOf("carol"), []);
  answered(await save({}), 200, { ok: true });
  assert.deepEqual(await connectionsOf("carol"), ["anthropic"]);
  assert.ok(!(await connectionsOf("alice")).includes("anthropic"));
});

const voiceName = (person: string) =>
  createHash("sha256")
    .update(JSON.stringify([orgId(), person]))
    .digest("hex");
const askedOf = (url: string) => asked.filter((a) => a.url === url).map((a) => a.request);
const viewingAlice = () => ({
  cookie: `${browserSessionCookie("admin-alice")}; ${browserImpersonationCookie("admin-alice", "alice")}`,
  origin: "https://qm.test",
});

test("dictation sends a signed-in person's recording under their own name, and never for an administrator viewing as them", async () => {
  const url = "https://api.openai.com/v1/audio/transcriptions";
  vendors.set(url, () => Response.json({ text: "ship it on Friday" }));
  const dictate = (headers: Record<string, string>) =>
    send("POST", "/api/dictation", { ...headers, "content-type": "audio/webm" }, Buffer.from("sound"));
  refused(await dictate({ origin: "https://qm.test" }), 401, "unauthorized");
  refused(await dictate(viewingAlice()), 404, "dictation_disabled");
  assert.deepEqual([askedOf(url), await audited("voice.dictation")], [[], []]);
  answered(await dictate(signedIn("alice")), 200, { text: "ship it on Friday" });
  const [request] = askedOf(url);
  assert.ok(request!.body.includes("sound"));
  assert.equal(request!.headers.get("openai-safety-identifier"), voiceName("alice"));
  assert.deepEqual(await audited("voice.dictation"), ["alice"]);
});

test("a live voice session is opened under a signed-in person's own name, and never for an administrator viewing as them", async () => {
  const url = "https://api.openai.com/v1/live/sessions";
  vendors.set(url, () =>
    Response.json({ session: { id: "live-1" }, transport: { type: "webrtc", sdp: "v=0 answer" }, internal: "x" }),
  );
  const open = (headers: Record<string, string>) =>
    send("POST", "/api/voice/sessions", { ...JSON_TYPE, ...headers }, JSON.stringify({ sdp: "v=0 offer" }));
  refused(await open({ origin: "https://qm.test" }), 401, "unauthorized");
  refused(await open(viewingAlice()), 404, "voice_disabled");
  assert.deepEqual([askedOf(url), await audited("voice.live_session")], [[], []]);
  answered(await open(signedIn("alice")), 201, {
    session: { id: "live-1" },
    transport: { type: "webrtc", sdp: "v=0 answer" },
  });
  const [request] = askedOf(url);
  assert.equal(JSON.parse(request!.body).transport.sdp, "v=0 offer");
  assert.equal(request!.headers.get("openai-safety-identifier"), voiceName("alice"));
  assert.deepEqual(await audited("voice.live_session"), ["alice"]);
});
