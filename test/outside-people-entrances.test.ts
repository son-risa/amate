import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PUBLIC } from "@microsoft/teams.api";
import type { WebClientOptions } from "@slack/web-api";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { Agent } from "undici";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createInsecureTestServer, createServer } from "../src/api/server.ts";
import { createDeployStore } from "../src/deploy/deploy-store.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { bindBootTenant } from "../src/tenants/boot.ts";
import { withoutTenant } from "../src/tenants/context.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { fakeEntra } from "./support/fake-entra.ts";
import { startMcpTestServer } from "./support/mcp-test-server.ts";
import { testConfig } from "./support/test-config.ts";
import { testDeployBackings } from "./support/test-database.ts";
import { ownerUrl, TEST_TENANT, testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "outside-people-source".repeat(3);
const IDENTITY_SECRET = "outside-people-person".repeat(3);
const ADMIN = "admin-alice";
const MEMBER = "teammate-13@example.com";
const ORG = scopeId("org", "default-org");
const DAY_MS = 24 * 60 * 60 * 1000;
const ANDO = { workspaceId: "ws_01jzn7e61x3a7v9h2r7t2m3q4p", apiKey: "ando_sk_test", senderKey: "ando-sender-key-1" };
const TEAMS = {
  tenantId: "0f2e7c64-5b1a-4d3e-9c8b-2a6f1e4d7b90",
  appId: "3d9b1f27-8e4c-4a6b-b5d2-7c1e9f0a4b63",
  appSecret: "bot-secret",
};

const listening: Server[] = [];
async function listen(server: Server) {
  listening.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

const asked: Array<{ path: string; email: string; authorization?: string; method?: string; recorded: boolean }> = [];
const freezeAnswers = new Map<string, [number, string]>();
const idp = createHttpServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const email = new URLSearchParams(raw).get("email")!;
    const { url: path = "", method, headers } = req;
    const recorded = built.identity.externalMember(email) !== undefined;
    asked.push({ path, email, method, authorization: headers.authorization, recorded });
    const freezing = path.endsWith("/accounts/disable");
    const [status, answer] = freezing ? (freezeAnswers.get(email) ?? [200, "disabled"]) : [201, "invited"];
    res.writeHead(status, { "content-type": "application/json" });
    res.end(JSON.stringify({ status: answer, url: "https://idp.example.test/register" }));
  });
});
const idpUrl = await listen(idp);

const vendorKey = await generateKeyPair("RS256");
const vendorKeys = { keys: [{ ...(await exportJWK(vendorKey.publicKey)), kid: "k1", alg: "RS256" }] };
const vendors = new Map<string, () => Response>();
vendors.set(new URL("keys", PUBLIC.openIdMetadataUrl).href, () => Response.json(vendorKeys));
const entra = fakeEntra(() => ({ token: "bot-token" })).network;
const mailed: Array<{ to: string[] }> = [];
const network = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "api.resend.com") {
    mailed.push(JSON.parse(String(init!.body)));
    return Response.json({ id: "message" });
  }
  if (url.hostname === "login.microsoftonline.com") {
    const options = { headers: {}, body: String(init?.body ?? "") };
    const answer =
      init?.method === "POST"
        ? await entra.sendPostRequestAsync(url.href, options)
        : await entra.sendGetRequestAsync(url.href, options);
    return Response.json(answer.body, { status: answer.status });
  }
  const vendor = vendors.get(`${url.origin}${url.pathname}`);
  if (vendor) return vendor();
  if (url.hostname !== "127.0.0.1" && !url.hostname.endsWith("sprites.dev") && !url.hostname.endsWith(".invalid"))
    throw new Error(`unexpected outside request to ${url.origin}`);
  return network(input, init);
};
let teamsRoster: Json[] = [];
type Connector = Extract<WebClientOptions["adapter"], (...args: never) => unknown>;
const connector: Connector = async (request) => {
  const data = request.url?.toLowerCase().includes("members") ? { members: teamsRoster } : { id: "1700000000099" };
  return { data, status: 200, statusText: "OK", headers: {}, config: request };
};
(createRequire(import.meta.url)("axios") as { defaults: { adapter: Connector } }).defaults.adapter = connector;
const rerouted = new Map<string, string>();
const loopback = new Agent();
const dispatch = Agent.prototype.dispatch;
Agent.prototype.dispatch = function (options, handler) {
  const origin = rerouted.get(new URL(options.origin!).origin);
  if (!origin) throw new Error(`unexpected outside request to ${options.origin}`);
  return dispatch.call(loopback, { ...options, origin }, handler);
};

const config = testConfig({
  signingSecret: SECRET,
  publicUrl: "https://qm.example.test",
  publicWebUrl: "https://web.example.test",
  emailAuthDomain: "example.com",
  adminGrants: `${ADMIN}:org_admin`,
  defaultLanguage: "ja",
  resendApiKey: "plain",
  emailFrom: "qm@example.com",
  idpInvite: { url: `${idpUrl}/oidc/invites`, clientId: "plain", clientSecret: "plain" },
});
config.awsDeploy = { ...config.awsDeploy, appsDomain: "apps.example.com", gateSecret: SECRET };
const owner = createPgPool(ownerUrl(config.databaseUrl!).toString());
await owner.q("UPDATE tenants SET settings = settings || $2 WHERE id = $1", [
  TEST_TENANT,
  { ando: ANDO, teams: TEAMS },
]);
const built = stopAtEnd(buildApp(config));
const server = createServer(built.app, {
  ...testCore(built),
  signingSecret: SECRET,
  capabilitySecret: "outside-people-agent".repeat(3),
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
  deployAppsDomain: "apps.example.com",
  deployGateSecret: SECRET,
});
let base = "";

before(async () => {
  base = await listen(server);
  const people = [ADMIN, "owner-12", "owner-13", MEMBER].map((id) => testMember(id));
  await seedMembers(built.app, people);
});

after(async () => {
  globalThis.fetch = network;
  Agent.prototype.dispatch = dispatch;
  await owner.close();
  await Promise.all(
    listening.map((each) => new Promise<void>((resolve) => each.close(() => resolve()).closeAllConnections())),
  );
});

async function send(url: string, method: string, headers: Record<string, string>, raw?: string) {
  const res = await fetch(url, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(raw ? { body: raw } : {}),
  });
  return { status: res.status, json: (await res.json()) as Json };
}

const identity = (p: string, t?: string) =>
  mintPortalIdentity({ p, ...(t ? { t } : {}), exp: Date.now() + 60_000 }, IDENTITY_SECRET);

function browser(person: string, method: string, path: string, body?: Json) {
  const raw = body && JSON.stringify(body);
  const target = withSourceAuthNonce(body ? path : `${path}?principalId=${person}`, SECRET);
  const headers = { ...signedHeaders(SECRET, method, target, raw), [PORTAL_IDENTITY_HEADER]: identity(person) };
  return send(`${base}${target}`, method, headers, raw);
}

const delivery = (path: string, token: string, body: Json) =>
  send(`${base}${path}`, "POST", { authorization: `Bearer ${token}` }, JSON.stringify(body));

async function sharedApp(person: string) {
  const published = createDeployStore(testDeployBackings({}, config.databaseUrl));
  const { id } = await published.create({
    ownerScopeId: personalScope(person),
    createdBy: person,
    entrypoint: "node server.js",
    snapshotDir: "/snapshot",
    homeDir: "/home",
    env: {},
    name: `board-${randomUUID().slice(0, 8)}`,
  });
  const share = (body: Json) => browser(person, "POST", `/v1/shares/deploy/${id}`, body);
  const grantees = async () => {
    const view = await browser(person, "GET", `/v1/shares/deploy/${id}`);
    assert.equal(view.status, 200, JSON.stringify(view.json));
    return (view.json.grantees as Json[]).map((grant) => grant.scope as string).sort();
  };
  return { id, share, grantees };
}

const inviteRows = async (person: string) =>
  (await built.auditLog.tail(testTenant, { principalId: person, action: "deployment.invite_guest", limit: 100 }))
    .length;
const left = () => [asked.length, mailed.length];

test("PRM-12: guest invitations hold their daily cap, and with outside sharing off none leaves", async () => {
  const person = "owner-12";
  const app = await sharedApp(person);
  const invite = (name: string) => app.share({ email: `${name}@partner.test`, access: "view" });

  const quiet = left();
  const off = await invite("early");
  assert.deepEqual([off.status, off.json.error], [403, "external_sharing_disabled"]);
  assert.deepEqual([left(), await app.grantees(), await inviteRows(person)], [quiet, [], 0]);

  await built.featureFlags.setEnabled("external_app_sharing", personalScope(person), true, ADMIN);
  for (let row = 0; row < 18; row++) {
    const entry = { at: Date.now() - row, principalId: person, action: "deployment.invite_guest" };
    await built.auditLog.recordOnce!(testTenant, `seed-12-${row}`, { ...entry, resource: app.id, scopeLabel: ORG });
  }
  const nineteenth = await invite("early");
  assert.equal(nineteenth.status, 200, JSON.stringify(nineteenth.json));
  assert.deepEqual([await app.grantees(), await inviteRows(person)], [[personalScope("early@partner.test")], 19]);
  const [sentBefore, askedBefore] = [mailed.length, asked.length];
  const together = await Promise.all(["second", "third", "fourth"].map(invite));
  assert.deepEqual(together.map((answer) => answer.status).sort(), [200, 400, 400], JSON.stringify(together));
  assert.equal(asked.length - askedBefore, 1);
  assert.equal(mailed.length - sentBefore, 1);
  assert.equal((await app.grantees()).length, 2);
  assert.equal(await inviteRows(person), 20);

  const full = [left(), await app.grantees()];
  const later = await invite("fifth");
  assert.equal(later.status, 400);
  assert.match(later.json.message, /too many invitations/);
  assert.deepEqual([left(), await app.grantees()], full);
});

test("PRM-13: a share notice goes to members only, in the organization's language", async () => {
  const [person, member, guest] = ["owner-13", MEMBER, "guest-13@partner.test"];
  const app = await sharedApp(person);
  await built.featureFlags.setEnabled("external_app_sharing", personalScope(person), true, ADMIN);
  const notices = async (to: string) =>
    (await built.deliveries.pending("principal")).filter((d) => d.destination.target === to).map((d) => d.text);
  const seenAs = async (id: string) => {
    const { name, webUrl } = (await browser(person, "GET", `/v1/apps/${id}`)).json.app;
    assert.ok(webUrl);
    return { name, webUrl };
  };
  const { name, webUrl } = await seenAs(app.id);

  const mail = mailed.length;
  assert.equal((await app.share({ email: guest, access: "view" })).status, 200);
  assert.equal(mailed.length - mail, 1);
  assert.deepEqual(await app.grantees(), [personalScope(guest)]);
  assert.deepEqual(await notices(guest), []);

  assert.equal((await app.share({ scope: personalScope(member), access: "view" })).status, 200);
  const viewing = `${person} さんがアプリ「${name}」を共有しました。開く: ${webUrl}`;
  assert.deepEqual(await notices(member), [viewing]);
  assert.equal((await app.share({ scope: personalScope(member), access: "manage" })).status, 200);
  const managing = `${person} さんがアプリ「${name}」を共有しました（管理もできます）。開く: ${webUrl}`;
  assert.deepEqual((await notices(member)).sort(), [viewing, managing].sort());

  const second = await sharedApp(person);
  assert.equal((await second.share({ email: member, access: "view" })).status, 200);
  const other = await seenAs(second.id);
  const byEmail = `${person} さんがアプリ「${other.name}」を共有しました。開く: ${other.webUrl}`;
  assert.deepEqual((await notices(member)).sort(), [viewing, managing, byEmail].sort());
});

test("PRM-489: removing an external teammate or guest two days after their access ended freezes the address first and keeps the record when the freeze is refused", async () => {
  const put = (email: string, expiresAt: number | null, kind?: "teammate") =>
    built.identity.putExternalMember({
      email,
      role: "member",
      expiresAt,
      invitedBy: ADMIN,
      createdAt: Date.now() - 30 * DAY_MS,
      updatedAt: Date.now() - 2 * DAY_MS,
      ...(kind ? { kind } : {}),
    });
  const remove = (email: string) => browser(ADMIN, "DELETE", `/v1/admin/external-users/${encodeURIComponent(email)}`);
  const forgets = async (email: string) =>
    (await built.auditLog.events(testTenant))
      .filter((e) => e.action === "external_user.forget" && e.resource === email)
      .map((e) => e.detail);
  const freezes = (email: string) => asked.filter((call) => call.email === email);
  const basic = `Basic ${Buffer.from("plain:plain").toString("base64")}`;

  for (const [email, status, kind] of [
    ["mate@partner.test", "disabled", "teammate"],
    ["guest@partner.test", "disabled", undefined],
    ["frozen@partner.test", "already_disabled", "teammate"],
    ["unknown@partner.test", "not_found", undefined],
  ] as const) {
    await put(email, Date.now() - 2 * DAY_MS, kind);
    freezeAnswers.set(email, [200, status]);
    const removed = await remove(email);
    assert.deepEqual([removed.status, removed.json], [200, { ok: true, removed: true }]);
    const call = { path: "/oidc/accounts/disable", email, method: "POST", authorization: basic, recorded: true };
    assert.deepEqual(freezes(email), [call]);
    assert.equal(built.identity.externalMember(email), undefined);
    assert.deepEqual(await forgets(email), [`idp=${status}`]);
  }

  for (const [email, answer, expected, error, message] of [
    ["down@partner.test", [503, "unavailable"], 502, "idp_disable_failed", /HTTP 503/],
    ["denied@partner.test", [403, "forbidden"], 502, "idp_disable_failed", /HTTP 403/],
    ["odd@partner.test", [200, "maybe"], 502, "idp_disable_failed", /HTTP 200/],
    ["boss@partner.test", [409, "protected"], 409, "idp_protected", /管理者/],
  ] as const) {
    await put(email, Date.now() - 2 * DAY_MS, "teammate");
    freezeAnswers.set(email, [...answer]);
    const refused = await remove(email);
    assert.deepEqual([refused.status, refused.json.error], [expected, error]);
    assert.match(refused.json.message, message);
    assert.ok(built.identity.externalMember(email));
    assert.deepEqual(await forgets(email), []);
    freezeAnswers.delete(email);
    assert.deepEqual((await remove(email)).json, { ok: true, removed: true });
    assert.equal(built.identity.externalMember(email), undefined);
  }

  const lasting = "lasting@partner.test";
  await put(lasting, null, "teammate");
  for (let time = 0; time < 2; time++) {
    const kept = await remove(lasting);
    assert.deepEqual([kept.status, kept.json], [200, { ok: true, removed: false }]);
  }
  assert.deepEqual(freezes(lasting), []);
  assert.ok(built.identity.externalMember(lasting));
});

test("PRM-1230: with no fixed tenant, the portal records the signed-in person's name, trimmed and single spaced", async () => {
  const tenant = randomUUID();
  await owner.q("INSERT INTO tenants(id, settings) VALUES ($1, $2)", [tenant, { serving: true }]);
  await bindBootTenant(async () => undefined);
  try {
    await withoutTenant(async () => {
      const unfixed = stopAtEnd(
        buildApp(
          testConfig({
            databaseUrl: config.databaseUrl,
            dataDir: mkdtempSync(join(tmpdir(), "outside-people-")),
          }),
        ),
      );
      const url = await listen(
        createInsecureTestServer(unfixed.app, {
          ...testCore(unfixed),
          portalIdentitySecret: IDENTITY_SECRET,
          requireSignedPortalIdentity: true,
          emailAuthDomain: "example.com",
        }),
      );
      const person = "founder@example.com";
      const headers = { [PORTAL_IDENTITY_HEADER]: identity(person, tenant) };
      const canonical = () => send(`${url}/v1/principals/${encodeURIComponent(person)}/canonical`, "GET", headers);
      assert.equal((await canonical()).json.displayName, undefined);
      const body = JSON.stringify({ principalId: person, displayName: "  Named   Founder  " });
      const saved = await send(`${url}/v1/principals/profile`, "POST", headers, body);
      assert.deepEqual(saved, { status: 200, json: { ok: true, changed: true } });
      assert.equal((await canonical()).json.displayName, "Named Founder");
    });
  } finally {
    await bindBootTenant(async () => TEST_TENANT);
  }
});

const ran = async () => (await built.runs.list({})).map((run) => run.request as unknown as Json);
const arrived = async (text: string) => (await ran()).filter((request) => request.text.includes(text));
const guestsIn = (request: Json) =>
  Object.fromEntries((request.conversation.audience as Json[]).map((each) => [each.displayName, each.type]));

test("PRM-1341: a signed activity from the bound Microsoft tenant reaches the agent, and a guest from another tenant is not a member", async () => {
  const token = await new SignJWT({ serviceurl: "https://smba.trafficmanager.net/amer/" })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(PUBLIC.tokenIssuer)
    .setAudience(TEAMS.appId)
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(vendorKey.privateKey);
  const teammate = (id: string, name: string, email: string, tenantId = TEAMS.tenantId) => ({
    id: `29:${id}`,
    name,
    email,
    tenantId,
    userRole: "user",
  });
  const deliver = async (conversation: string, visitorTenant: string) => {
    teamsRoster = [
      teammate("ada", "Ada", "ada@example.com"),
      teammate("vic", "Vic", "vic@partner.test", visitorTenant),
    ];
    const answer = await delivery("/v1/surfaces/teams/activities", token, {
      type: "message",
      id: `17000000000${conversation.length}`,
      serviceUrl: "https://smba.trafficmanager.net/amer/",
      from: { id: "29:ada", name: "Ada" },
      recipient: { id: `28:${TEAMS.appId}`, name: "QM" },
      conversation: { id: `19:${conversation}@thread.v2`, conversationType: "groupChat", tenantId: TEAMS.tenantId },
      entities: [{ type: "mention", mentioned: { id: `28:${TEAMS.appId}`, name: "QM" }, text: "<at>QM</at>" }],
      text: `<at>QM</at> ${conversation}`,
    });
    assert.equal(answer.status, 200, JSON.stringify(answer.json));
    const [turn, ...more] = await arrived(conversation);
    assert.ok(turn);
    assert.equal(more.length, 0);
    return turn;
  };

  const mixed = await deliver("teams-mixed", "1b4e28ba-2fa1-11d2-883f-0016d3cca427");
  assert.equal(mixed.surface, "teams");
  assert.ok(mixed.conversation.threadRef.includes(TEAMS.tenantId), mixed.conversation.threadRef);
  assert.deepEqual(guestsIn(mixed), { Ada: "internal", Vic: "guest" });
  assert.deepEqual(guestsIn(await deliver("teams-own-tenant", TEAMS.tenantId)), { Ada: "internal", Vic: "internal" });
});

test("PRM-1343: a delivery from a chat shared with another organization reaches the agent as nothing, and a workspace guest is not a member", async () => {
  let bridged = true;
  let visitorRole = "guest";
  const person = (id: string, name: string, email: string | null, type: string, role: string) => ({
    id,
    display_name: name,
    email,
    principal_type: type,
    workspace_role: role,
  });
  const tools: Record<string, () => Json> = {
    list_conversations: () => ({
      items: ["cv_bridged", "cv_guest", "cv_member"].map((id) => ({
        conversation_id: id,
        name: id,
        kind: "channel",
        visibility: "public",
        is_bridge: id === "cv_bridged" && bridged,
      })),
    }),
    list_workspace_members: () => ({
      items: [
        person("wm_ada", "Ada", "ada@example.com", "user", "member"),
        person("wm_vic", "Vic", "vic@partner.test", "user", visitorRole),
        person("wm_qm", "QM", null, "agent", "member"),
      ],
      page: { next_cursor: null },
      coverage: { omitted_count: 0, content_truncated: false },
    }),
  };
  const mcp = await startMcpTestServer(
    { after },
    {
      stateless: true,
      json: true,
      tools: Object.keys(tools).map((name) => ({ name, inputSchema: { type: "object" } })),
      call: (name) => ({ content: [{ type: "text", text: JSON.stringify(tools[name]?.() ?? {}) }] }),
    },
  );
  rerouted.set("https://mcp.ando.so", mcp.url);
  const deliver = (message: string, conversation: string) => {
    vendors.set(`https://api.ando.so/v1/conversation-messages/${message}`, () =>
      Response.json({
        data: {
          id: message,
          conversation_id: conversation,
          author_workspace_membership_id: "wm_ada",
          content: `said in ${message}`,
          attachments: [],
          thread_root_id: null,
          created_at: "2026-11-02T20:00:00Z",
        },
      }),
    );
    return delivery("/v1/surfaces/ando/events", ANDO.senderKey, {
      id: `evt_${message}`,
      type: "message.created",
      workspace_id: ANDO.workspaceId,
      data: { object: { id: message } },
      delivery: { recipient_workspace_membership_id: "wm_qm", wake_reason: "direct_mention" },
    });
  };

  const before = (await ran()).length;
  assert.equal((await deliver("msg_1", "cv_bridged")).status, 200);
  assert.equal((await ran()).length, before);
  bridged = false;
  assert.equal((await deliver("msg_2", "cv_bridged")).status, 200);
  assert.equal((await arrived("said in msg_2")).length, 1);

  assert.equal((await deliver("msg_3", "cv_guest")).status, 200);
  assert.deepEqual(guestsIn((await arrived("said in msg_3"))[0]!), { Ada: "internal", Vic: "guest" });
  visitorRole = "member";
  assert.equal((await deliver("msg_4", "cv_member")).status, 200);
  assert.deepEqual(guestsIn((await arrived("said in msg_4"))[0]!), { Ada: "internal", Vic: "internal" });
});
