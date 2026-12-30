import "./support/auto-fake-sprites.ts";
import { before, beforeEach, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { composioServer, type Call, type Json } from "./support/composio-server.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";

const MEMBER = "work@example.test";
const STATE = "state-of-this-sign-in-1";
const GMAIL = "https://gmail.googleapis.com/gmail/v1/users/me/profile";
const CALENDAR = "https://www.googleapis.com/calendar/v3/users/me/calendarList";

let respond: (call: Call) => unknown = () => ({});
const { asked, built, browser, agent, noKeys, ownKey, userOf, account, outcome, auditMark } = composioServer((call) =>
  respond(call),
);
const gmail = account("ca_gmail", "gmail");
const calendar = account("ca_cal", "googlecalendar");
const proxied = { status: 200, data: { ok: true }, headers: {} };

before(async () => {
  await seedMembers(built.app, [testMember("alice"), { ...testMember(MEMBER), slackId: "U123" }]);
});

beforeEach(async () => {
  asked.length = 0;
  respond = () => ({});
  await ownKey("alice");
});

const authorize = (body: Json) => browser("alice", "POST", "/v1/composio/slack/authorize", body);
const complete = (ticket: string, imp?: string) =>
  browser("alice", "POST", "/v1/composio/slack/complete", { ticket }, imp);
const calls = () => asked.map((call) => [call.method, call.path]);
const links = async () =>
  (await built.principalLinks.list()).filter((link) => link.principalId === MEMBER).map((link) => link.canonicalId);

async function slackConnects(t: TestContext) {
  await built.slackInstallation.setManaged({
    botToken: "xoxb-launch",
    appId: "A123",
    teamId: "T123",
    installId: "I1",
    installedAt: 1,
  });
  await noKeys(MEMBER);
  t.after(async () => {
    await built.principalLinks.unlink(MEMBER);
    await built.slackAccounts.delete("alice");
  });
  respond = ({ path }) => {
    if (path === "/tool_router/session") return { session_id: "trs_1" };
    if (path.endsWith("/link"))
      return { connected_account_id: "ca_slack", redirect_url: "https://connect.composio.dev/link/lk_test" };
    if (path === "/connected_accounts") return { items: [] };
    if (path === "/tools/execute/proxy") return { data: { ok: true, user_id: "U123", team_id: "T123" } };
    return account("ca_slack", "slack");
  };
}

test("PRM-850: completing a Slack link while impersonating is refused, calls nothing and links nothing", async (t) => {
  await slackConnects(t);
  const started = await authorize({ returnTo: "/settings", state: STATE });
  assert.equal(started.status, 200, started.text);
  const audits = await auditMark();
  asked.length = 0;

  assert.deepEqual(outcome(await complete(started.json.ticket, "admin-alice")), [403, "link_unavailable"]);
  assert.deepEqual(calls(), []);
  assert.equal(await built.slackAccounts.get("alice"), null);
  assert.deepEqual(await links(), []);
  assert.deepEqual(await audits("principal_link."), []);

  const linked = await complete(started.json.ticket);
  assert.equal(linked.status, 200, linked.text);
  assert.equal((await built.slackAccounts.get("alice"))?.accountId, "ca_slack");
  assert.deepEqual(await links(), ["alice"]);
});

test("PRM-904: the proxy refuses a foreign, foreign-path or malformed URL and calls Composio for none", async () => {
  respond = ({ path, query }) => {
    if (path !== "/connected_accounts") return proxied;
    return { items: [query.get("toolkit_slugs") === "gmail" ? gmail : calendar] };
  };
  const alice = await agent("alice");
  const proxy = (url: string) => alice.send("POST", "/v1/composio/proxy", { url });

  for (const url of [
    "https://evil.example/collect",
    "https://www.googleapis.com/oauth2/v2/userinfo",
    "https://gmail.googleapis.com.evil.example/x",
    "http://gmail.googleapis.com/gmail/v1/users/me/profile",
    `https://${["user:password", "gmail.googleapis.com"].join("@")}/gmail/v1/users/me/profile`,
    "https://gmail.googleapis.com:8443/gmail/v1/users/me/profile",
  ]) {
    const refused = await proxy(url);
    assert.ok([400, 403].includes(refused.status), `${url} ${refused.status}`);
    assert.deepEqual(calls(), [], url);
  }
  for (const url of [GMAIL, CALENDAR]) {
    const answer = await proxy(url);
    assert.equal(answer.status, 200, answer.text);
  }
});

test("PRM-905: a named account of another app reaches neither Gmail nor a path that climbs out of calendar", async () => {
  respond = ({ path }) => {
    if (path === "/connected_accounts/ca_cal") return calendar;
    if (path === "/connected_accounts/ca_gmail") return gmail;
    return proxied;
  };
  const alice = await agent("alice");
  const proxy = (url: string, accountId: string) => alice.send("POST", "/v1/composio/proxy", { url, accountId });

  for (const [url, accountId] of [
    [GMAIL, "ca_cal"],
    ["https://www.googleapis.com/calendar/v3/../drive/v3/files", "ca_gmail"],
  ] as const) {
    asked.length = 0;
    assert.deepEqual(outcome(await proxy(url, accountId)), [403, "url_not_allowed"]);
    assert.deepEqual(calls(), [["GET", `/connected_accounts/${accountId}`]]);
  }
  for (const [url, accountId] of [
    [GMAIL, "ca_gmail"],
    [CALENDAR, "ca_cal"],
  ] as const) {
    const answer = await proxy(url, accountId);
    assert.equal(answer.status, 200, answer.text);
  }
});

test("PRM-1019: a run that ends during the account lookup gets 403 and no raw request is sent", async () => {
  const ending = await agent("alice");
  let onLookup = async () => void (await ending.finish());
  respond = async ({ path }) => {
    if (path !== "/connected_accounts") return proxied;
    await onLookup();
    return { items: [gmail] };
  };
  const body = { method: "POST", url: "https://gmail.googleapis.com/gmail/v1/users/me/drafts", body: {} };
  const audits = await auditMark();

  assert.deepEqual(outcome(await ending.send("POST", "/v1/composio/proxy", body)), [403, "inactive_run"]);
  assert.deepEqual(calls(), [["GET", "/connected_accounts"]]);
  assert.equal(asked[0]!.query.get("user_ids"), userOf("alice"));
  assert.deepEqual(await audits("composio.proxy."), []);

  onLookup = async () => {};
  const answer = await (await agent("alice")).send("POST", "/v1/composio/proxy", body);
  assert.equal(answer.status, 200, answer.text);
  assert.equal(asked.at(-1)!.path, "/tools/execute/proxy");
});

test("PRM-1154: a Slack link without a return page, or with a foreign one, is refused before Composio", async () => {
  respond = ({ path }) =>
    path === "/tool_router/session"
      ? { session_id: "trs_1" }
      : { connected_account_id: "ca_slack", redirect_url: "https://connect.composio.dev/link/lk_test" };
  const audits = await auditMark();

  for (const body of [{}, { returnTo: "//evil.example/", state: STATE }]) {
    assert.deepEqual(outcome(await authorize(body)), [400, "invalid_return_url"]);
    assert.deepEqual(calls(), []);
  }
  assert.deepEqual(await audits("composio.authorize"), []);
  const started = await authorize({ returnTo: "/settings", state: STATE });
  assert.equal(started.status, 200, started.text);
});

test("PRM-1155: a signed-in person starts a Slack link with a return state and can complete its ticket", async (t) => {
  await slackConnects(t);
  for (const state of ["a1-_".repeat(5), "Z9_-".repeat(25)]) {
    asked.length = 0;
    const started = await authorize({ returnTo: "/settings", state });
    assert.equal(started.status, 200, started.text);
    assert.deepEqual(asked.map((call) => call.body.callback_url).filter(Boolean), [
      `https://qm.example/settings?slackReturn=${state}`,
    ]);
    const linked = await complete(started.json.ticket);
    assert.equal(linked.status, 200, linked.text);
    assert.equal((await built.slackAccounts.get("alice"))?.accountId, "ca_slack");
  }
});
