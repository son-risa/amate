import "./support/auto-fake-sprites.ts";
import { before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { type CapabilityClaims } from "../src/auth/capability-token.ts";
import { mintSignedPayload, verifySignedPayload } from "../src/auth/signed-token.ts";
import { orgId } from "../src/config.ts";
import { createDeployStore } from "../src/deploy/deploy-store.ts";
import { createSelfApiCall } from "../src/tools/self-api.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { composioServer, type Call, type Json } from "./support/composio-server.ts";
import { channelPair, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { testDeployBackings } from "./support/test-database.ts";
import { testTenant } from "./support/test-tenant.ts";

const X = "https://api.x.com/2/media/upload";
const ORG = scopeId("org", orgId());
const PNG = Buffer.concat([
  Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de", "hex"),
  Buffer.alloc(32, 7),
]);

let respond: (call: Call) => unknown = () => ({});
const {
  asked,
  built,
  config,
  secret: SECRET,
  url,
  browser,
  agent,
  noKeys,
  saveKey,
  ownKey,
  userOf,
  account,
  methods,
  outcome,
  auditMark,
} = composioServer((call) => respond(call));

before(async () => {
  await seedMembers(built.app, [
    ...["alice", "bob", "erin", "admin-alice"].map((person) => testMember(person)),
    { ...testMember("work@example.test"), slackId: "U123" },
  ]);
  await seedChannels(
    built.app,
    [
      { channelId: "C1", name: "launch", isPrivate: true },
      { channelId: "general", name: "general", isPrivate: false },
    ],
    [channelPair("C1", "alice"), channelPair("C1", "bob"), channelPair("general", "alice")],
  );
});

beforeEach(() => {
  asked.length = 0;
  respond = () => ({});
});

async function approved(turn: Awaited<ReturnType<typeof agent>>, path: string, body: Json) {
  const requestId = randomUUID();
  const writer = { sessionId: turn.sessionId, turnId: turn.runId };
  const call = { requestId, tool: "api_action", input: { method: "POST", path, body } };
  await built.sessions.append(writer, {
    kind: "ElicitationResponse",
    elicitId: requestId,
    approved: true,
    author: "alice",
    body: { approvalKey: `api:${requestId}`, call },
  } as never);
  await built.sessions.append(writer, {
    kind: "ToolCall",
    callId: `call-${requestId}`,
    body: { approvedRequestId: requestId },
  } as never);
  const res = await createSelfApiCall(url(), turn.token, built.inProcessApi)("POST", path, body, undefined, requestId);
  return { status: res.status, json: res.body as Json };
}

const companyKey = (enabled: boolean) =>
  built.serviceCreds.setServiceCredential(ORG, {
    slug: "composio",
    name: "Composio",
    delivery: "env",
    envKey: "COMPOSIO_API_KEY",
    secret: "company-key",
    host: "",
    enabled,
  });

const grantCompanyKey = (granteeScopeId: typeof ORG) =>
  built.acl.grant(testTenant, {
    ownerScopeId: ORG,
    ref: "service-cred:composio",
    granteeScopeId,
    permission: "read",
    grantedBy: "admin-alice",
  });

async function dropCompanyKey(...grantees: (typeof ORG)[]) {
  for (const grantee of grantees) await built.acl.revoke(testTenant, ORG, "service-cred:composio", grantee);
  await built.serviceCreds.deleteServiceCredential(ORG, "composio");
}

test("PRM-475: a PNG goes to X only from the current run through alice's own live X connection, in ordered segments, and a failure is reported without the key", async () => {
  await ownKey("alice");
  const alice = await agent("alice");
  const xAccount = account("ca_alice", "twitter");
  let found: Json = xAccount;
  let xAnswer: Json | undefined;
  let onRead = async () => {};
  let onInitialize = async () => {};
  respond = async ({ method, body }) => {
    if (method === "GET") {
      await onRead();
      return found;
    }
    if (body.endpoint.endsWith("/initialize")) {
      await built.auditLog.events(testTenant);
      await onInitialize();
    }
    return xAnswer ?? { status: 200, data: { data: { id: "1001", expires_after_secs: 86400 } } };
  };
  const path = "/v1/composio/twitter/media";
  const payload = (data: Buffer = PNG) => ({ accountId: "ca_alice", data: data.toString("base64") });
  const upload = (data?: Buffer, turn = alice) => turn.send("POST", path, payload(data));
  const proxied = () => asked.filter((call) => call.method === "POST").map((call) => call.body);
  const step = (suffix: string, body?: Json) => ({
    connected_account_id: "ca_alice",
    user_id: userOf("alice"),
    endpoint: `${X}/${suffix}`,
    method: "POST",
    ...(body ? { body } : {}),
  });
  const audits = await auditMark();

  const stale = await agent("alice", { runLeaseToken: "stale-lease" });
  assert.deepEqual(outcome(await browser("alice", "POST", path, payload())), [403, "agent_capability_required"]);
  assert.deepEqual(outcome(await browser(null, "POST", path, payload())), [403, "agent_capability_required"]);
  assert.deepEqual(outcome(await upload(PNG, stale)), [403, "inactive_run"]);
  assert.equal(asked.length, 0);

  for (const extra of [{ endpoint: "https://evil.example/" }, { user_id: userOf("bob") }]) {
    assert.equal((await alice.send("POST", path, { ...payload(), ...extra })).status, 400);
  }
  assert.equal((await upload(Buffer.from("47494638396101000100", "hex"))).status, 415);
  assert.equal(asked.length, 0);

  for (const refused of [
    account("ca_other", "twitter"),
    account("ca_alice", "twitter", { status: "EXPIRED" }),
    account("ca_alice", "twitter", { is_disabled: true }),
    account("ca_alice", "gmail"),
  ]) {
    found = refused;
    asked.length = 0;
    assert.deepEqual(outcome(await upload()), [403, "connection_not_authorized"]);
    assert.deepEqual(methods(), ["GET"]);
  }
  found = xAccount;
  const ending = await agent("alice");
  onRead = async () => void (await ending.finish());
  asked.length = 0;
  assert.deepEqual(outcome(await upload(PNG, ending)), [403, "inactive_run"]);
  assert.deepEqual(methods(), ["GET"]);
  onRead = async () => {};
  assert.deepEqual(await audits("composio.twitter_media"), []);

  asked.length = 0;
  const sent = await upload();
  assert.deepEqual(
    [sent.status, sent.json],
    [200, { mediaId: "1001", mediaType: "image/png", bytes: PNG.length, expiresAfterSecs: 86400 }],
  );
  assert.deepEqual(
    asked.map((call) => [call.method, call.path]),
    [["GET", "/connected_accounts/ca_alice"], ...Array(3).fill(["POST", "/tools/execute/proxy"])],
  );
  assert.deepEqual(proxied(), [
    step("initialize", { media_type: "image/png", total_bytes: PNG.length, media_category: "tweet_image" }),
    step("1001/append", { media: PNG.toString("base64"), segment_index: 0 }),
    step("1001/finalize"),
  ]);
  assert.deepEqual(await audits("composio.twitter_media"), [
    "composio.twitter_media.started ca_alice/media",
    "composio.twitter_media.completed ca_alice/media/1001",
  ]);

  const large = Buffer.from(Uint8Array.from({ length: 5 * 1024 * 1024 }, (_, i) => i % 251));
  PNG.copy(large, 0, 0, 33);
  asked.length = 0;
  assert.equal((await upload(large)).status, 200);
  const appended = proxied()
    .filter((body) => body.endpoint.endsWith("/append"))
    .map((body) => body.body);
  assert.deepEqual(
    appended.map((body) => body.segment_index),
    [0, 1, 2],
  );
  assert.ok(Buffer.concat(appended.map((body) => Buffer.from(body.media, "base64"))).equals(large));

  const halted = await agent("alice");
  onInitialize = async () => void (await halted.finish());
  asked.length = 0;
  assert.deepEqual(outcome(await upload(PNG, halted)), [403, "inactive_run"]);
  assert.deepEqual(
    proxied().map((body) => body.endpoint),
    [`${X}/initialize`],
  );
  onInitialize = async () => {};

  xAnswer = { status: 403, data: { detail: "Missing media.write" } };
  const marked = await auditMark();
  const denied = await upload();
  assert.deepEqual(
    [denied.status, denied.json.providerStatus, denied.json.providerDetail],
    [502, 403, "Missing media.write"],
  );
  assert.match(denied.json.message, /reconnect X/);
  assert.deepEqual(await marked("composio.twitter_media"), [
    "composio.twitter_media.started ca_alice/media",
    "composio.twitter_media.failed ca_alice/media",
  ]);
  xAnswer = { status: 400, data: { detail: "bad key composio-key-alice here" } };
  const leaked = await upload();
  assert.deepEqual([leaked.status, leaked.json.providerStatus], [502, 400]);
  assert.match(leaked.json.providerDetail, /^bad key .+ here$/);
  assert.equal(leaked.text.includes("composio-key-alice"), false);
});

test("PRM-476: connections lists only the caller's own usable accounts, a company key needs a grant and to be enabled, and an agent reaches them only where the owner's connections are open", async () => {
  await ownKey("alice");
  const owned = account("ca_gmail", "gmail");
  respond = ({ path }) =>
    path === "/toolkits"
      ? { items: [], next_cursor: null }
      : {
          items: [
            owned,
            { ...owned, id: "ca_bob", user_id: userOf("bob") },
            { ...owned, id: "ca_waiting", status: "INITIATED" },
            { ...owned, id: "ca_off", is_disabled: true },
          ],
        };
  const listed = await browser("alice", "GET", "/v1/composio/connections?user_ids=bob");
  assert.equal(listed.status, 200, listed.text);
  assert.deepEqual(
    listed.json.items.map((item: Json) => item.id),
    ["ca_gmail"],
  );
  assert.deepEqual([asked[0]!.query.get("user_ids"), asked[0]!.query.get("statuses")], [userOf("alice"), "ACTIVE"]);

  const connections = async (claims: Partial<CapabilityClaims> = {}) =>
    (await agent("alice", claims)).send("GET", "/v1/composio/connections");
  const published = createDeployStore(testDeployBackings({}, config.databaseUrl));
  const { id: deployment } = await published.create({
    ownerScopeId: personalScope("alice"),
    createdBy: "alice",
    entrypoint: "node server.js",
    snapshotDir: "/snapshot",
    homeDir: "/home",
    env: {},
    name: `board-${randomUUID().slice(0, 8)}`,
  });
  await published.setStatus(deployment, "running");
  asked.length = 0;
  for (const claims of [
    { ownerConnections: undefined },
    { deployment },
    { botActor: true },
    { scopeId: "channel:general" as const },
  ]) {
    assert.deepEqual(outcome(await connections(claims)), [403, "private_connections"]);
  }
  assert.equal(asked.length, 0);
  assert.equal((await connections()).status, 200);

  await noKeys("alice");
  await noKeys("erin");
  const toolkits = () => browser("erin", "GET", "/v1/composio/toolkits");
  asked.length = 0;
  await companyKey(true);
  assert.deepEqual(outcome(await toolkits()), [403, "composio_unavailable"]);
  await companyKey(false);
  await grantCompanyKey(personalScope("erin"));
  assert.deepEqual(outcome(await toolkits()), [403, "composio_unavailable"]);
  assert.equal(asked.length, 0);
  await companyKey(true);
  assert.equal((await toolkits()).status, 200);
  assert.equal(asked[0]!.key, "company-key");

  await saveKey("erin");
  await saveKey("erin", "another-project");
  asked.length = 0;
  assert.equal((await toolkits()).status, 409);
  assert.equal(asked.length, 0);
  await noKeys("erin");
  assert.equal((await toolkits()).status, 200);

  await grantCompanyKey(personalScope("alice"));
  const triggered = {
    scopeId: scopeId("channel", "C1"),
    audienceScopeId: scopeId("channel", "C1"),
    personAuthority: false,
    keychainMembers: ["alice", "bob"].map((id) => ({ id, type: "internal" as const })),
  };
  assert.deepEqual(outcome(await connections(triggered)), [403, "composio_unavailable"]);
  await grantCompanyKey(ORG);
  assert.equal((await connections(triggered)).status, 200);
  await dropCompanyKey(ORG, personalScope("alice"), personalScope("erin"));
});

test("PRM-477: the toolkit catalog is asked by usage from the given cursor and comes back without the provider's extra fields", async () => {
  await ownKey("alice");
  const item = (slug: string) => ({ slug, name: slug, secret: "do-not-return", meta: { secret: "do-not-return" } });
  respond = () => ({ items: [item("gmail"), item("github")], next_cursor: "page+2" });
  const page = await browser("alice", "GET", "/v1/composio/toolkits?cursor=page%2B1");
  assert.equal(page.status, 200, page.text);
  assert.deepEqual(
    asked.map((call) => [call.path, call.query.get("sort_by"), call.query.get("cursor")]),
    [["/toolkits", "usage", "page+1"]],
  );
  assert.deepEqual(
    page.json.items.map((entry: Json) => entry.id),
    ["gmail", "github"],
  );
  assert.equal(page.json.nextCursor, "page+2");
  assert.equal(page.text.includes("do-not-return"), false);
});

test("PRM-478: execute refuses added identity or key fields, meta tools, a connection that is not the caller's live one for that app, and an owner link removed mid-call", async () => {
  await ownKey("alice");
  const alice = await agent("alice");
  const mine = account("ca_mail", "gmail");
  let found: Json = mine;
  let onTool = async () => {};
  respond = async ({ path }) => {
    if (path.startsWith("/connected_accounts/")) return found;
    if (path !== "/tools/GMAIL_FETCH_EMAILS") return { data: {}, successful: true };
    await onTool();
    return { slug: "GMAIL_FETCH_EMAILS", version: "20261201_00", toolkit: { slug: "gmail" } };
  };
  const call = { tool: "GMAIL_FETCH_EMAILS", version: "20261201_00", accountId: "ca_mail", arguments: {} };
  const execute = (patch: Json = {}) => alice.send("POST", "/v1/composio/execute", { ...call, ...patch });

  for (const patch of [
    { user_id: userOf("bob") },
    { custom_auth_params: {} },
    { tool: "COMPOSIO_MULTI_EXECUTE_TOOL" },
  ]) {
    assert.equal((await execute(patch)).status, 400);
  }
  assert.equal(asked.length, 0);
  assert.equal((await execute()).status, 200);

  for (const refused of [
    { ...mine, id: "ca_other" },
    { ...mine, status: "EXPIRED" },
    { ...mine, is_disabled: true },
    { ...mine, toolkit: { slug: "github" } },
  ]) {
    found = refused;
    asked.length = 0;
    assert.equal((await execute()).status, 403);
    assert.equal(methods().includes("POST"), false);
  }

  const link = { principalId: "oidc:alice", canonicalId: "alice", evidence: "test", linkedBy: "admin-alice" };
  await built.principalLinks.link(link);
  found = { ...mine, user_id: userOf("oidc:alice") };
  onTool = async () => void (await built.principalLinks.unlink("oidc:alice"));
  asked.length = 0;
  assert.deepEqual(outcome(await execute()), [403, "connection_not_authorized"]);
  assert.deepEqual(methods(), ["GET", "GET"]);
  onTool = async () => {};
  await built.principalLinks.link(link);
  assert.equal((await execute()).status, 200);
  await built.principalLinks.unlink("oidc:alice");
});

test("PRM-479: authorize opens a session for the signed-in person and the chosen app only, and gives back only a Composio consent link", async () => {
  await ownKey("alice");
  let link = "";
  respond = ({ path }) =>
    path === "/tool_router/session" ? { session_id: "trs_1" } : { connected_account_id: "ca_new", redirect_url: link };
  const authorize = () =>
    browser("alice", "POST", "/v1/composio/authorize", { toolkit: "gmail", user_id: "bob", principalId: "bob" });

  for (const good of ["https://connect.composio.dev/link/lk_test", "https://app.composio.dev/link/lt_test"]) {
    link = good;
    asked.length = 0;
    const answer = await authorize();
    assert.deepEqual([answer.status, answer.json.url], [200, good]);
    const session = asked[0]!.body;
    assert.deepEqual(
      [session.user_id, session.toolkits, session.manage_connections],
      [userOf("alice"), { enable: ["gmail"] }, { enable: false }],
    );
  }
  for (const bad of [
    "https://evil.example/link/lk_test",
    "https://connect.composio.dev.evil.example/link/lk_test",
    "https://user:pass@connect.composio.dev/link/lk_test",
    "http://connect.composio.dev/link/lk_test",
    "https://connect.composio.dev/other",
  ]) {
    link = bad;
    assert.equal((await authorize()).status, 502, bad);
  }

  link = "https://connect.composio.dev/link/lk_test";
  const alice = await agent("alice");
  const consent = (callbackUrl: string, turn = alice) =>
    turn.send("POST", "/v1/composio/authorize", { toolkit: "gmail", callbackUrl });
  asked.length = 0;
  for (const callbackUrl of ["javascript:alert(1)", "http://evil.example/", "https://user:password@example.com/"]) {
    assert.equal((await consent(callbackUrl)).status, 400, callbackUrl);
  }
  const unattended = await agent("alice", { personAuthority: false });
  assert.equal((await consent("https://example.com/back", unattended)).status, 403);
  assert.equal(asked.length, 0);
  assert.equal((await consent("https://example.com/back")).status, 200);
});

test("PRM-481: disconnect removes only the caller's own account, never while impersonating or after the run ended, and records it", async () => {
  await ownKey("alice");
  const mine = account("ca_mine", "twitter", { status: "EXPIRED" });
  let found: Json = mine;
  let onRead = async () => {};
  respond = async ({ method }) => {
    if (method !== "GET") return {};
    await onRead();
    return found;
  };
  const path = "/v1/composio/disconnect";
  const disconnect = (imp?: string) => browser("alice", "POST", path, { accountId: "ca_mine" }, imp);
  const audits = await auditMark();

  for (const refused of [
    { ...mine, user_id: userOf("bob") },
    { ...mine, id: "ca_other" },
    { ...mine, toolkit: { slug: "composio" } },
  ]) {
    found = refused;
    asked.length = 0;
    assert.deepEqual(outcome(await disconnect()), [403, "connection_not_authorized"]);
    assert.deepEqual(methods(), ["GET"]);
  }
  found = mine;
  asked.length = 0;
  assert.equal((await disconnect("admin-alice")).status, 403);
  assert.equal(asked.length, 0);

  const ending = await agent("alice");
  onRead = async () => void (await ending.finish());
  assert.deepEqual(outcome(await approved(ending, path, { accountId: "ca_mine" })), [403, "inactive_run"]);
  assert.deepEqual(methods(), ["GET"]);
  onRead = async () => {};
  assert.deepEqual(await audits("composio.disconnected"), []);
  assert.equal((await approved(await agent("alice"), path, { accountId: "ca_mine" })).status, 200);

  asked.length = 0;
  const marked = await auditMark();
  const done = await disconnect();
  assert.deepEqual([done.status, done.json], [200, { disconnected: "ca_mine", toolkit: "twitter" }]);
  assert.deepEqual(
    asked.map((call) => [call.method, call.path]),
    [
      ["GET", "/connected_accounts/ca_mine"],
      ["DELETE", "/connected_accounts/ca_mine"],
    ],
  );
  assert.deepEqual(await marked("composio.disconnected"), ["composio.disconnected twitter/ca_mine"]);
});

test("PRM-482: completing a Slack link joins the workspace identity to the web owner only for a fresh ticket, their own live account and an unused person of this workspace", async (t) => {
  const member = "work@example.test";
  await built.slackInstallation.setManaged({
    botToken: "xoxb-launch",
    appId: "A123",
    teamId: "T123",
    installId: "I1",
    installedAt: 1,
  });
  await ownKey("alice");
  await noKeys(member);
  t.after(async () => {
    await built.principalLinks.unlink(member);
    await built.slackAccounts.delete("alice");
  });
  const mine = account("ca_test", "slack");
  const human = { ok: true, user_id: "U123", team_id: "T123", user: "alice", team: "Launch" };
  let found: Json = mine;
  let slack: Json = human;
  let holder: string | undefined;
  respond = ({ path, key, query }) => {
    if (path === "/tool_router/session") return { session_id: "trs_1" };
    if (path.endsWith("/link"))
      return { connected_account_id: "ca_test", redirect_url: "https://connect.composio.dev/link/lk_test" };
    if (path === "/connected_accounts")
      return { items: key === holder && query.get("user_ids") === userOf(member) ? [{ id: "ca_old" }] : [] };
    if (path === "/tools/execute/proxy") return { data: slack };
    return found;
  };
  const start = () =>
    browser("alice", "POST", "/v1/composio/slack/authorize", {
      returnTo: "/settings",
      state: "state-of-this-sign-in-1",
    });
  const complete = (ticket: string) => browser("alice", "POST", "/v1/composio/slack/complete", { ticket });
  const nothingLinked = async () => {
    assert.equal(await built.slackAccounts.get("alice"), null);
    assert.equal(
      (await built.principalLinks.list()).some((link) => link.principalId === member),
      false,
    );
  };

  const { ticket } = (await start()).json;
  const minted = (await verifySignedPayload(ticket, [SECRET])) as Json;
  const expired = await mintSignedPayload({ ...minted, exp: Date.now() - 1 }, SECRET);
  assert.deepEqual(outcome(await complete(expired)), [400, "invalid_link"]);
  await nothingLinked();

  const refuses = async (status: number, error: string) => {
    assert.deepEqual(outcome(await complete(ticket)), [status, error]);
    await nothingLinked();
  };
  found = { ...mine, user_id: userOf("bob") };
  await refuses(403, "wrong_account");
  found = { ...mine, status: "INITIATED" };
  await refuses(409, "not_connected");
  found = mine;
  slack = { ...human, bot_id: "B123" };
  await refuses(400, "not_user");
  slack = { ...human, team_id: "T999" };
  await refuses(409, "wrong_workspace");
  slack = human;
  holder = "composio-key-alice";
  await refuses(409, "established_account");
  holder = undefined;
  await saveKey(member);
  await refuses(409, "established_account");
  await noKeys(member);
  await companyKey(true);
  holder = "company-key";
  await refuses(409, "established_account");
  holder = undefined;

  const linked = await complete(ticket);
  await dropCompanyKey();
  assert.equal(linked.status, 200, linked.text);
  assert.equal((await built.slackAccounts.get("alice"))?.accountId, "ca_test");
  assert.deepEqual(
    (await built.principalLinks.list()).filter((link) => link.principalId === member).map((link) => link.canonicalId),
    ["alice"],
  );
});
