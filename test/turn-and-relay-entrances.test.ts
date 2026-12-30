import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { App as BoltApp } from "@slack/bolt";
import { createServer } from "../src/api/server.ts";
import { createManagedSlack } from "../src/surfaces/slack-managed.ts";
import { inTenant } from "../src/tenants/claim.ts";
import { personalScope } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { startMcpTestServer } from "./support/mcp-test-server.ts";
import { testConfig } from "./support/test-config.ts";
import { listen, close } from "./support/http-server.ts";
import {
  ANDO,
  TEAMS,
  TEAMS_SERVICE_URL,
  connectOutsideVendors,
  stubOutsideVendors,
} from "./support/outside-vendors.ts";

type Json = Record<string, any>;

const SECRET = "turn-relay-entrances-source".repeat(2);
const RELAY_TOKEN = "turn-relay-entrances-relay".repeat(2);
const BRIDGE_TOKEN = "turn-relay-entrances-bridge".repeat(2);
const OTHER_ID = "1b4e28ba-2fa1-11d2-883f-0016d3cca427";

const vendors = await stubOutsideVendors();
vendors.teams.roster = [
  { id: "29:ada", name: "Ada", email: "ada@example.com", tenantId: TEAMS.tenantId, userRole: "user" },
];

const config = testConfig({ signingSecret: SECRET, publicUrl: "https://qm.test", emailAuthDomain: "example.com" });
const owner = await connectOutsideVendors(config.databaseUrl!);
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
  managedSlack,
  signingSecret: SECRET,
  capabilitySecret: "turn-relay-entrances-agent".repeat(2),
  portalIdentitySecret: "turn-relay-entrances-person".repeat(2),
  requireSignedPortalIdentity: true,
});
let base = "";

before(async () => {
  await seedMembers(built.app, [testMember("alice", "alice")]);
  base = await listen(server);
});

after(async () => {
  await close(server);
});

async function send(path: string, headers: Record<string, string>, body: Json, method = "POST") {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
  });
  return { status: res.status, json: (await res.json()) as Json };
}

const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
const aliceSays = (body: Json, name?: string) =>
  send(
    "/api/turn",
    { cookie: browserSessionCookie("alice", name ? { name } : {}), origin: browserSessionDeps.portalUrl },
    body,
  );
const ran = async (threadRef?: string) =>
  (await built.runs.list({ threadRef })).map((run) => run.request as unknown as Json);
const signalled = async () => (await owner.q("SELECT 1 FROM run_signals")).length;

test("PRM-909: the server writes who sent a browser turn and where it goes, whatever the body claims", async () => {
  const claimed = await aliceSays(
    {
      text: "hello there",
      threadRef: "web:alice:claims",
      surface: "slack",
      actor: { externalId: "mallory" },
      conversation: { kind: "channel", channelRef: "C9", threadRef: "web:alice:claims" },
      deliveryTarget: "dm:D9",
      origin: { kind: "cron" },
      conversationHeader: "injected",
    },
    "Alice Example",
  );
  assert.equal(claimed.status, 202);
  const [turn, ...more] = await ran("web:alice:claims");
  assert.ok(turn);
  assert.equal(more.length, 0);
  assert.equal(turn.surface, "web");
  assert.equal(turn.text, "hello there");
  assert.deepEqual([turn.actor.id, turn.actor.displayName], ["alice", "Alice Example"]);
  assert.deepEqual([turn.conversation.kind, turn.conversation.threadRef], ["dm", "web:alice:claims"]);
  assert.equal(turn.conversation.channelRef, undefined);
  assert.equal(turn.deliveryTarget, "web:alice:claims");
  assert.equal(turn.origin.kind, "human");
  assert.equal("conversationHeader" in turn, false);

  assert.equal((await aliceSays({ text: "hello", threadRef: "dm:D1" })).status, 202);
  assert.deepEqual(await ran("dm:D1"), []);
  assert.deepEqual(
    (await ran("web:alice:default")).map((request) => request.text),
    ["hello"],
  );
});

test("PRM-910: a steer to the inbox conversation is refused while the inbox_loops flag is off", async () => {
  const steer = { midTurn: "steer", text: "Summarize", threadRef: "web:alice:inbox" };
  const flag = (on: boolean) => built.featureFlags.setEnabled("inbox_loops", personalScope("alice"), on, "test");
  await flag(true);
  assert.equal((await aliceSays({ text: "Start", threadRef: "web:alice:inbox" })).status, 202);
  await flag(false);
  const before = [(await ran()).length, await signalled()];
  const off = await aliceSays(steer);
  assert.deepEqual([off.status, off.json.error], [403, "feature_disabled"]);
  assert.deepEqual([(await ran()).length, await signalled()], before);

  await flag(true);
  await aliceSays(steer);
  assert.deepEqual([(await ran()).length, await signalled()], [before[0], before[1]! + 1]);
});

async function newTenant(settings: Json = {}) {
  const id = randomUUID();
  await owner.q("INSERT INTO tenants(id, settings) VALUES ($1, $2)", [id, settings]);
  return id;
}
const managed = (path: string, token: string, body: Json, method = "POST") =>
  send(`/v1/slack/managed/${path}`, bearer(token), body, method);
const installationOf = (tenant: string) => inTenant(tenant, () => built.slackInstallation.get());
const installation = (tenant: string, teamId: string, installId: string) => ({
  tenant,
  teamId,
  installId,
  appId: "A123",
  installedAt: 5000,
  botToken: "xoxb-1",
});

test("PRM-1156: a relayed Slack installation is taken only with a relay or bridge token and lands in the named tenant", async () => {
  const [bridged, named] = [await newTenant({ slackBridgeToken: BRIDGE_TOKEN }), await newTenant()];
  const install = installation(named, "T1156", "install-1156");
  await inTenant(named, async () => {
    const receiver = managedSlack.receiver(install.installId);
    receiver.init({} as BoltApp);
    await receiver.start(0 as never);
  });

  const refused = await managed("installation", "not-the-relay".repeat(4), install);
  assert.deepEqual([refused.status, refused.json.error], [401, "unauthorized"]);
  assert.equal(await installationOf(named), null);
  assert.equal(await built.app.tenantFor("slack_team", install.teamId), undefined);

  const taken = await managed("installation", RELAY_TOKEN, install);
  assert.deepEqual([taken.status, taken.json], [200, { ok: true, ready: true }]);
  assert.equal(await built.app.tenantFor("slack_team", install.teamId), named);
  assert.equal((await installationOf(named))?.installId, install.installId);
  assert.equal(await installationOf(bridged), null);

  const own = await managed("installation", BRIDGE_TOKEN, installation(bridged, "T1157", "install-bridge"));
  assert.equal(own.status, 202);
  assert.equal((await installationOf(bridged))?.installId, "install-bridge");
});

test("PRM-1157: a relayed Slack uninstall removes only an installation older than it, in that tenant", async () => {
  const [left, kept] = [await newTenant(), await newTenant()];
  for (const install of [installation(left, "T2001", "install-left"), installation(kept, "T2002", "install-kept")])
    assert.equal((await managed("installation", RELAY_TOKEN, install)).status, 202);
  const uninstall = (body: Json) => managed("installation", RELAY_TOKEN, body, "DELETE");

  assert.equal((await uninstall({ teamId: "T2001", eventTime: 4 })).status, 200);
  assert.equal((await installationOf(left))?.installId, "install-left");

  assert.equal((await uninstall({ teamId: "T2001", eventTime: 6 })).status, 200);
  assert.equal(await installationOf(left), null);
  assert.equal((await installationOf(kept))?.installId, "install-kept");

  assert.equal((await uninstall({ teamId: "T2002", installId: "not-installed" })).status, 200);
  assert.equal((await installationOf(kept))?.installId, "install-kept");
});

test("PRM-1340: a Teams activity for another bot or an unbound Microsoft tenant never reaches the agent", async () => {
  const deliver = async (audience = TEAMS.appId, tenantId = TEAMS.tenantId) => {
    const token = await vendors.teamsToken(audience);
    return send("/v1/surfaces/teams/activities", bearer(token), {
      type: "message",
      id: "1700000000002",
      serviceUrl: TEAMS_SERVICE_URL,
      from: { id: "29:ada", name: "Ada" },
      recipient: { id: `28:${TEAMS.appId}`, name: "QM" },
      conversation: { id: "a:personal-ada", conversationType: "personal", tenantId },
      text: "teams hello",
    });
  };
  const before = (await ran()).length;
  const otherBot = await deliver(OTHER_ID);
  assert.deepEqual([otherBot.status, otherBot.json.error], [401, "unauthorized"]);
  assert.equal((await ran()).length, before);
  const unbound = await deliver(TEAMS.appId, OTHER_ID);
  assert.deepEqual([unbound.status, unbound.json.error], [404, "unknown_account"]);
  assert.equal((await ran()).length, before);

  assert.equal((await deliver()).status, 200);
  const reached = (await ran()).filter((request) => request.text.includes("teams hello"));
  assert.equal(reached.length, 1);
});

test("PRM-1342: an Ando delivery with another key or for an unbound workspace never reaches the agent", async () => {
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
      call: (name) => ({ content: [{ type: "text", text: JSON.stringify(tools[name] ?? {}) }] }),
    },
  );
  vendors.rerouted.set("https://mcp.ando.so", mcp.url);
  vendors.answers.set("https://api.ando.so/v1/conversation-messages/msg_1", () =>
    Response.json({
      data: {
        id: "msg_1",
        conversation_id: "cv_1",
        author_workspace_membership_id: "wm_ada",
        content: "ando hello",
        attachments: [],
        thread_root_id: null,
        created_at: "2026-11-02T20:00:00Z",
      },
    }),
  );
  const deliver = (key: string, workspace = ANDO.workspaceId) =>
    send("/v1/surfaces/ando/events", bearer(key), {
      id: "evt_1",
      type: "message.created",
      workspace_id: workspace,
      data: { object: { id: "msg_1" } },
      delivery: { recipient_workspace_membership_id: "wm_qm", wake_reason: "direct_mention" },
    });
  const before = (await ran()).length;
  const otherKey = await deliver("ando-sender-key-2");
  assert.deepEqual([otherKey.status, otherKey.json.error], [401, "unauthorized"]);
  assert.equal((await ran()).length, before);
  const unbound = await deliver(ANDO.senderKey, "ws_01jzn7e61x3a7v9h2r7t2m3q4z");
  assert.deepEqual([unbound.status, unbound.json.error], [401, "unauthorized"]);
  assert.equal((await ran()).length, before);

  assert.equal((await deliver(ANDO.senderKey)).status, 200);
  const reached = (await ran()).filter((request) => request.text.includes("ando hello"));
  assert.equal(reached.length, 1);
});
