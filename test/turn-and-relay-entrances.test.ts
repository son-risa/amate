import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { App as BoltApp } from "@slack/bolt";
import { createServer } from "../src/api/server.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { createManagedSlack } from "../src/surfaces/slack-managed.ts";
import { inTenant } from "../src/tenants/claim.ts";
import { personalScope } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { testConfig } from "./support/test-config.ts";
import { ownerUrl } from "./support/test-tenant.ts";
import { listen, close } from "./support/http-server.ts";

type Json = Record<string, any>;

const SECRET = "turn-relay-entrances-source".repeat(2);
const RELAY_TOKEN = "turn-relay-entrances-relay".repeat(2);
const BRIDGE_TOKEN = "turn-relay-entrances-bridge".repeat(2);

const config = testConfig({ signingSecret: SECRET, publicUrl: "https://qm.test", emailAuthDomain: "example.com" });
const owner = createPgPool(ownerUrl(config.databaseUrl!).toString());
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
