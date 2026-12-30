import "./support/auto-fake-sprites.ts";
import { after, before, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { text as readText } from "node:stream/consumers";
import { createServer } from "../src/api/server.ts";
import { slackWebClientFactory } from "../src/slack/web-client.ts";
import { personalScope, type TurnRequest } from "../src/types.ts";
import { configurePublicFetch } from "../src/util/network.ts";
import { testCore } from "./support/build-app.ts";
import { browserSessionCookie, browserSessionDeps, portalSigner } from "./support/browser-session.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { close, listen } from "./support/http-server.ts";
import { startMcpTestServer } from "./support/mcp-test-server.ts";
import { mockHeldTurns } from "./support/mock-agent.ts";
import { settle } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";

const realFetch = globalThis.fetch;
let outside: (url: URL, init: RequestInit) => Response | Promise<Response> = () => {
  throw new Error("unexpected outside request");
};
let lax = "";
let screenPerson = "";
globalThis.fetch = async (input, init = {}) => {
  const href = input instanceof Request ? input.url : String(input);
  const url = new URL(href, "http://screen.test");
  if (/^(gmail\.googleapis\.com|graph\.microsoft\.com)$/.test(url.hostname)) return outside(url, init);
  if (url.hostname !== "screen.test" && url.hostname !== "localhost") return realFetch(input, init);
  if (!url.pathname.includes("/api/")) return realFetch(input, init);
  const headers = new Headers(init.headers);
  headers.set("cookie", browserSessionCookie(screenPerson));
  headers.set("origin", "https://qm.test");
  return realFetch(`${lax}${url.pathname.slice(url.pathname.indexOf("/api/"))}${url.search}`, { ...init, headers });
};

const { composioServer } = await import("./support/composio-server.ts");
const main = signedServer("connection-mail", { config: { adminGrants: "admin-alice:org_admin", workers: 4 } });
const { built, signed } = main;
const laxServer = createServer(built.app, {
  ...testCore(built),
  ...browserSessionDeps,
  signingSecret: main.signingSecret,
  portalIdentitySecret: main.identitySecret,
});

let composio: (path: string, body: Json) => unknown = () => ({});
const slack = composioServer(({ path, body }) => composio(path, body));
const slackCalls: { method: string; token: string; payload: Json }[] = [];
let slackIdentity: Json = {};
const slackApi = createHttpServer(async (req, res) => {
  const method = req.url!.slice(1);
  const payload = Object.fromEntries(new URLSearchParams(await readText(req)));
  slackCalls.push({ method, token: String(req.headers.authorization).replace("Bearer ", ""), payload });
  const answer = method === "auth.test" ? slackIdentity : { ok: true, ts: "123.789" };
  res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(answer));
});
const SLACK_PERSON = "slack-person".repeat(3);
const slackSign = portalSigner(slack.secret, SLACK_PERSON);
let slackServer: ReturnType<typeof createServer>;
let slackBase = "";

before(async () => {
  built.runtime.start();
  lax = await listen(laxServer);
  slackServer = createServer(slack.built.app, {
    ...testCore(slack.built),
    signingSecret: slack.secret,
    portalIdentitySecret: SLACK_PERSON,
    slackWebClient: slackWebClientFactory(`${await listen(slackApi)}/`),
    slackEnvBotToken: "workspace bot words",
  });
  slackBase = await listen(slackServer);
});

after(async () => {
  await close(laxServer);
  await close(slackServer);
  await close(slackApi);
});

async function request(url: string, method: string, headers: Record<string, string>, raw?: string) {
  const res = await realFetch(url, { method, headers, ...(raw === undefined ? {} : { body: raw }) });
  return { status: res.status, json: (await res.json()) as Json };
}

const inboxOn = (person: string) => built.featureFlags.setEnabled("inbox_loops", personalScope(person), true, person);
const connect = (host: string, person: string, accessToken: string) =>
  built.connectorTokens.setConnectorToken(host, person, { accessToken });

async function slackThread(t: TestContext) {
  await seedMembers(slack.built.app, [
    { ...testMember("alice"), slackId: "U123" },
    { ...testMember("bob"), slackId: "UOTHER" },
  ]);
  await slack.ownKey("alice");
  const session = await slack.built.sessions.getOrCreateByThread("ch:C123:123.456", "dm", personalScope("alice"));
  await slack.built.sessions.addParticipant(session.id, "alice");
  t.after(async () => {
    await slack.built.slackAccounts.delete("alice");
    await slack.built.connectorTokens.deleteConnectorToken("slack.com", "alice");
    await slack.built.slackInstallation.delete("alice");
  });
  slack.asked.length = 0;
  slackCalls.length = 0;
  return (path: "reply" | "reply-status", extra: Json = {}, imp?: string) => {
    const message = { sessionId: session.id, text: "Hello", clientMessageId: randomUUID(), ...extra };
    const raw = JSON.stringify(message);
    const url = `/v1/composio/slack/${path}`;
    const { target, headers } = slackSign("alice", "POST", url, raw, imp ? { imp } : undefined);
    return request(`${slackBase}${target}`, "POST", { "content-type": "application/json", ...headers }, raw);
  };
}

const recordAccount = () =>
  slack.built.slackAccounts.put("alice", {
    principalId: "alice",
    memberId: "alice",
    accountId: "ca_alice",
    userId: "U123",
    teamId: "T123",
    user: "Alice",
    workspace: "Test",
  });

let installs = 0;
const botInstall = async () =>
  assert.equal(
    await slack.built.slackInstallation.setManaged({
      botToken: "workspace bot words",
      appId: "A123",
      teamId: "T123",
      installId: "I1",
      installedAt: ++installs,
    }),
    true,
  );

function composioSlack(owner = "alice", conversation: Json = { ok: true }) {
  composio = (path, body) => {
    if (path !== "/tools/execute/proxy") return slack.account("ca_alice", "slack", { user_id: slack.userOf(owner) });
    if (body.endpoint.endsWith("auth.test")) return { data: { ok: true, user_id: "U123", team_id: "T123" } };
    if (body.endpoint.endsWith("conversations.info")) return { data: conversation };
    return { data: { ok: true, ts: "123.789" } };
  };
}

const proxied = () => slack.asked.filter((c) => c.path === "/tools/execute/proxy").map((c) => c.body);
const posts = () => proxied().filter((body) => body.endpoint.endsWith("chat.postMessage"));

test("PRM-474: a Slack reply goes out as the person into the session's own thread, never for an impersonator", async (t) => {
  const reply = await slackThread(t);
  await recordAccount();
  composioSlack();
  const impersonated = await reply("reply", {}, "admin-alice");
  assert.deepEqual([impersonated.status, impersonated.json.error], [403, "browser_identity_required"]);
  assert.deepEqual([slack.asked.length, slackCalls.length], [0, 0]);
  assert.equal((await reply("reply", { channel: "CATTACK", accountId: "ca_other" })).status, 200);
  assert.equal(posts().length, 1);
  const sent = posts()[0]!;
  assert.deepEqual([sent.connected_account_id, sent.user_id], ["ca_alice", slack.userOf("alice")]);
  assert.deepEqual([sent.body.channel, sent.body.thread_ts, sent.body.as_user], ["C123", "123.456", true]);
  slack.asked.length = 0;
  composioSlack("bob");
  assert.equal((await reply("reply")).status, 409);
  assert.deepEqual(posts(), []);
  composioSlack("alice", { ok: false, error: "channel_not_found" });
  assert.equal((await reply("reply")).status, 403);
  assert.deepEqual(posts(), []);

  await slack.built.slackAccounts.delete("alice");
  await botInstall();
  await slack.built.connectorTokens.setConnectorToken("slack.com", "alice", { accessToken: "alice-user" });
  const good = { ok: true, user_id: "U123", team_id: "T123" };
  const posted = () => slackCalls.filter((call) => call.method === "chat.postMessage");
  slack.asked.length = 0;
  for (const wrong of [{ bot_id: "B123" }, { user_id: "UOTHER" }, { team_id: "TOTHER" }]) {
    slackIdentity = { ...good, ...wrong };
    assert.equal((await reply("reply")).status, 409, JSON.stringify(wrong));
    assert.deepEqual(posted(), [], JSON.stringify(wrong));
  }
  slackIdentity = good;
  assert.equal((await reply("reply", { channel: "COTHER" })).status, 200);
  assert.equal(posted().length, 1);
  const { token, payload } = posted()[0]!;
  assert.deepEqual(
    [token, payload.channel, payload.thread_ts, payload.as_user],
    ["alice-user", "C123", "123.456", "true"],
  );
  assert.deepEqual(slack.asked, []);
});

test("PRM-1152: reply-status with a recorded Composio Slack account answers connected without checking or posting", async (t) => {
  const reply = await slackThread(t);
  await recordAccount();
  composioSlack();
  const audits = await slack.auditMark();
  const status = await reply("reply-status");
  assert.deepEqual([status.status, status.json.connected], [200, true], JSON.stringify(status.json));
  assert.deepEqual(
    slack.asked.map((call) => [call.path, call.body.endpoint]),
    [
      ["/connected_accounts/ca_alice", undefined],
      ["/tools/execute/proxy", "https://slack.com/api/auth.test"],
    ],
  );
  assert.deepEqual(slackCalls, []);
  assert.deepEqual(await audits("slack.reply"), []);
  assert.equal((await reply("reply")).status, 200);
  assert.deepEqual(await audits("slack.reply"), ["slack.reply C123"]);
});

test("PRM-1153: reply-status for a person with no Slack connection answers not connected and uses no bot token", async (t) => {
  const reply = await slackThread(t);
  await botInstall();
  composioSlack();
  const status = await reply("reply-status");
  assert.deepEqual([status.status, status.json.connected], [200, false], JSON.stringify(status.json));
  assert.deepEqual([slack.asked.length, slackCalls.length], [0, 0]);
  await recordAccount();
  assert.equal((await reply("reply-status")).json.connected, true);
});

test("PRM-907: a malformed approval or one that is not the approver's own is refused and resolves nothing", async (t) => {
  const turns = t.mock.method(built.app, "turn");
  const signals = t.mock.method(built.app, "signalRun");
  const threadRef = `web:alice:${randomUUID()}`;
  const session = await built.sessions.getOrCreateByThread(threadRef, "dm", personalScope("alice"));
  await built.sessions.addParticipant(session.id, "alice");
  const store = (id: string, actor = "alice", thread = threadRef) => {
    const conversation = { kind: "dm" as const, threadRef: thread };
    const asked: TurnRequest = { surface: "web", actor: { externalId: actor }, conversation, text: "push" };
    return built.approvals.put(id, { sessionId: session.id, command: "git push", request: asked });
  };
  const approve = (id: string, raw = JSON.stringify({ approved: true })) => {
    const headers = { cookie: browserSessionCookie("alice"), origin: "https://qm.test" };
    return request(`${lax}/api/approvals/${id}`, "POST", { ...headers, "content-type": "application/json" }, raw);
  };
  await store("a-1");
  await store("a-theirs", "bob");
  await store("a-slack", "alice", "dm:D1");
  for (const raw of ["", "{not json", "null", '"approve"', JSON.stringify({ approved: "true" }), "{}"]) {
    const refused = await approve("a-1", raw);
    assert.deepEqual([refused.status, refused.json.error], [400, "bad_request"], raw);
  }
  for (const id of ["a-missing", "a-theirs", "a-slack"]) {
    const refused = await approve(id);
    assert.deepEqual([refused.status, refused.json.error], [404, "not_found"], id);
  }
  assert.deepEqual([turns.mock.callCount(), signals.mock.callCount()], [0, 0]);
  assert.ok(await built.approvals.get("a-1"));
  for (const id of ["a-1", "a-missing", "a-theirs", "a-slack"]) {
    await store(id);
    const accepted = await approve(id);
    assert.equal(accepted.status, 202, `${id} ${JSON.stringify(accepted.json)}`);
  }
});

test("PRM-58: sent mail needs a signed-in person and reads only that person's mailbox", async (t) => {
  for (const person of ["signed-in-user", "someone-else"]) {
    await inboxOn(person);
    await connect("gmail.googleapis.com", person, `${person} mail words`);
  }
  const bearers = new Set<string | null>();
  outside = (url, init) => {
    bearers.add(new Headers(init.headers).get("authorization"));
    if (url.pathname.endsWith("/profile")) return Response.json({ emailAddress: "a@example.com" });
    const message = { id: "m1", threadId: "t1", internalDate: "1", labelIds: ["SENT"], payload: { headers: [] } };
    return Response.json(url.pathname.endsWith("/m1") ? message : {});
  };
  const lookups = t.mock.method(built.connectorTokens, "connectorDerivedAuth");
  for (const mail of ["sent", "sent/m1"]) {
    lookups.mock.resetCalls();
    bearers.clear();
    const path = `/v1/connectors/gmail/${mail}?principalId=someone-else`;
    const { target, headers } = portalSigner(main.signingSecret, main.identitySecret)(null, "GET", path);
    const refused = await request(`${lax}${target}`, "GET", headers);
    assert.deepEqual(
      [refused.status, refused.json.message],
      [403, "Sign in to read sent mail."],
      JSON.stringify(refused.json),
    );
    assert.equal(lookups.mock.callCount(), 0);
    const read = await signed("signed-in-user", "GET", path);
    assert.equal(read.status, 200, JSON.stringify(read.json));
    assert.deepEqual([...new Set(lookups.mock.calls.map((call) => call.arguments[1]))], ["signed-in-user"]);
    assert.deepEqual([...bearers], ["Bearer signed-in-user mail words"]);
  }
});

test("PRM-310: the sent tab shows Outlook Sent Items, switches to the newer mailbox, and asks to connect either", async (t) => {
  const times = { gmail: "2026-10-01T00:00:00Z", outlook: "2026-10-02T00:00:00Z" };
  let folder: Json = { id: "sent-folder" };
  const found: Record<string, Json> = {
    "in-sent": { parentFolderId: "sent-folder", body: { content: "Body from Sent Items" } },
    "in-inbox": { parentFolderId: "inbox-folder", body: { content: "Body from the inbox" } },
    "no-folder": { body: { content: "Body with no folder" } },
  };
  outside = (url) => {
    if (url.hostname === "gmail.googleapis.com") {
      if (url.pathname.endsWith("/profile")) return Response.json({ emailAddress: "old@example.com" });
      if (url.pathname.endsWith("/messages")) return Response.json({ messages: [{ id: "g1" }] });
      const headers = [{ name: "Subject", value: "From Gmail" }];
      const internalDate = String(Date.parse(times.gmail));
      return Response.json({ id: "g1", threadId: "t1", internalDate, payload: { headers } });
    }
    if (url.pathname === "/v1.0/me") return Response.json({ mail: "new@example.com" });
    if (url.pathname.endsWith("/mailFolders/sentitems")) return Response.json(folder);
    if (url.pathname.endsWith("/mailFolders/sentitems/messages"))
      return Response.json({ value: [{ id: "in-sent", subject: "From Outlook", sentDateTime: times.outlook }] });
    const id = url.pathname.split("/").at(-1)!;
    return found[id]
      ? Response.json({ id, subject: id, ...found[id] })
      : Response.json({ error: { code: "ErrorItemNotFound" } }, { status: 404 });
  };
  const person = async (name: string, ...hosts: string[]) => {
    await inboxOn(name);
    for (const host of hosts) await connect(host, name, "mailbox words");
  };
  await person("both", "gmail.googleapis.com", "graph.microsoft.com");
  await person("outlook-only", "graph.microsoft.com");
  await person("neither");
  const webUi = new URL("../plugins/web-ui/", import.meta.url);
  const home = process.cwd();
  process.chdir(webUi.pathname);
  const { browserEnv } = await import(new URL("test/browser-env.ts", webUi).href);
  const env = await browserEnv({ dom: { url: "http://localhost/web-ui/" } });
  t.after(async () => {
    await env.close();
    process.chdir(home);
  });
  await env.vite.ssrLoadModule("/src/shell.ts");
  const sent = await env.vite.ssrLoadModule("/src/sent-mail.ts");
  const lit = await env.vite.ssrLoadModule("lit");
  const host = env.win.document.getElementById("main")!;
  const draw = () => lit.render(sent.sentMailTpl(draw), host);
  const openTab = async (name: string) => {
    screenPerson = name;
    sent.resetSentMail();
    await sent.loadSentMail(draw);
    const chips = [...host.querySelectorAll(".inbox-chip")] as Json[];
    return {
      chips: chips.map((chip) => [chip.textContent.trim(), chip.getAttribute("aria-selected")]),
      rows: ([...host.querySelectorAll(".inbox-sent-row")] as Json[]).map((row) => row.getAttribute("aria-label")),
      alert: host.querySelector('[role="alert"]')?.textContent.trim().split(" Try again")[0] ?? "",
    };
  };
  const outlookRows = ["Open sent email: From Outlook"];
  const newerOutlook = await openTab("both");
  assert.deepEqual(newerOutlook.chips, [
    ["Gmail", "false"],
    ["Outlook", "true"],
  ]);
  assert.deepEqual(newerOutlook.rows, outlookRows);
  times.gmail = "2026-10-03T00:00:00Z";
  const newerGmail = await openTab("both");
  assert.deepEqual(newerGmail.chips, [
    ["Gmail", "true"],
    ["Outlook", "false"],
  ]);
  assert.deepEqual(newerGmail.rows, ["Open sent email: From Gmail"]);
  const only = await openTab("outlook-only");
  assert.deepEqual([only.chips, only.rows, only.alert], [[], outlookRows, ""]);
  const openedPage = async (id: string) => {
    await sent.openSentEmailById(id, draw);
    lit.render(sent.sentEmailPageTpl(draw), host);
    return host.textContent as string;
  };
  assert.match(await openedPage("in-sent"), /Body from Sent Items/);
  assert.doesNotMatch(await openedPage("in-inbox"), /Body from the inbox/);
  folder = {};
  assert.doesNotMatch(await openedPage("no-folder"), /Body with no folder/);
  sent.resetSelectedSentEmail();
  const none = await openTab("neither");
  assert.deepEqual(none.chips, []);
  assert.match(none.alert, /^Connect Gmail or Outlook in Settings to see sent mail\./);
});

test("PRM-1219: the app return reopens the app with the attempt and outcome only, and only for this site", async () => {
  const state = randomUUID();
  const back = async (returnTo: string) => {
    const outcome = { status: "success", error: "access denied", code: "abc", token: "secret words" };
    const query = new URLSearchParams({ state, returnTo, ...outcome });
    const res = await realFetch(`${lax}/v1/app-return?${query}`, { redirect: "manual" });
    await res.arrayBuffer();
    return { status: res.status, location: res.headers.get("location") };
  };
  const done = await back(`/settings?composioReturn=${state}&token=secret`);
  assert.equal(done.status, 303);
  const location = new URL(done.location!);
  assert.equal(`${location.protocol}//${location.host}${location.pathname}`, "qm://connection/callback");
  assert.equal(location.searchParams.get("state"), state);
  assert.equal(
    location.searchParams.get("returnTo"),
    `/settings?composioReturn=${state}&status=success&error=access%20denied`,
  );
  assert.deepEqual([...location.searchParams.keys()], ["state", "returnTo"]);
  for (const returnTo of ["https://evil.example/", "//evil.example/"])
    assert.deepEqual(await back(returnTo), { status: 400, location: null }, returnTo);
});

async function mcpRemote(t: TestContext, tools?: Parameters<typeof startMcpTestServer>[1]) {
  const remote = await startMcpTestServer(t, { stateless: true, json: true, ...tools });
  configurePublicFetch(new Set([new URL(remote.url).origin]), () => false);
  t.after(async () => {
    configurePublicFetch(new Set());
    for (const { id } of await built.mcpServers.list()) await built.mcpServers.delete(id);
  });
  const register = (id: string, extra: Json = {}) =>
    built.mcpServers.put({
      id,
      name: id,
      url: remote.url,
      auth: "none",
      readOnly: false,
      enabled: true,
      updatedAt: Date.now(),
      updatedBy: "admin",
      ...extra,
    });
  const bearers = (rpc: string) => remote.requests.filter((r) => r.rpc === rpc).map((r) => r.authorization);
  return { remote, register, bearers };
}

async function held<R>(person: string, use: (tools: NonNullable<ReturnType<typeof turnTools>>) => Promise<R>) {
  const name = randomUUID();
  const body = { threadRef: `web:${person}:${name}`, text: `!hold ${name}` };
  const started = await signed(person, "POST", "/v1/web/turn", body);
  assert.equal(started.status, 202, JSON.stringify(started.json));
  try {
    await settle(() => !!turnTools(name));
    return await use(turnTools(name)!);
  } finally {
    mockHeldTurns.release(name);
    await settle(async () => (await built.runs.get(started.json.runId))?.status === "done");
  }
}

const turnTools = (name: string) => mockHeldTurns.get(name)?.tools;
const perUser = {
  auth: "bearer",
  bearerToken: "catalog words",
  credentialScope: "per-user",
  credentialHost: "accounts.example.com",
};
const callAs = (person: string, tool: string, args: Json = {}) =>
  held(person, (tools) => tools.callMcpTool(tool, args).then(String, (error: Error) => error.message));

test("PRM-484: MCP tools ask for approval as annotated or set, and a per-user call carries only the caller's token", async (t) => {
  const annotated = (name: string, annotations?: Json) => ({
    name,
    inputSchema: { type: "object" as const },
    ...(annotations ? { annotations } : {}),
  });
  const listed = [
    annotated("read", { readOnlyHint: true, destructiveHint: true }),
    annotated("drop", { destructiveHint: true }),
    annotated("plain"),
  ];
  const policy = await mcpRemote(t, { tools: listed });
  await policy.register("annotated");
  await policy.register("every", { approval: "all" });
  await policy.register("never", { approval: "none" });
  const asks = await held("alice", async (tools) => {
    const defs = (await tools.mcpTools()) ?? [];
    return (id: string) =>
      Object.fromEntries(defs.filter((d) => d.serverId === id).map((d) => [d.remoteName, d.needsApproval]));
  });
  assert.deepEqual(asks("annotated"), { read: false, drop: true, plain: false });
  assert.deepEqual(asks("every"), { read: true, drop: true, plain: true });
  assert.deepEqual(asks("never"), { read: false, drop: false, plain: false });

  const { remote, register, bearers } = await mcpRemote(t);
  await register("crm", perUser);
  await connect("accounts.example.com", "alice", "alice-token");
  await connect("accounts.example.com", "bob", "bob-token");
  await held("alice", (alice) =>
    held("bob", (bob) =>
      Promise.all([alice.callMcpTool("crm_query", { q: "a" }), bob.callMcpTool("crm_query", { q: "b" })]),
    ),
  );
  assert.deepEqual([...new Set(bearers("tools/list"))], ["Bearer catalog words"]);
  assert.deepEqual(bearers("tools/call").sort(), ["Bearer alice-token", "Bearer bob-token"]);
  await connect("accounts.example.com", "alice", "rotated-alice");
  assert.equal(await callAs("alice", "crm_query"), "ran query");
  assert.equal(bearers("tools/call").at(-1), "Bearer rotated-alice");
  const count = () => remote.requests.filter((r) => r.authorization !== "Bearer catalog words").length;
  const seen = count();
  const named = { principalId: "bob", user: "bob", actor: "bob" };
  assert.match(await callAs("mallory", "crm_query", named), /Connect your account/);
  assert.equal(count(), seen);
  await connect("accounts.example.com", "mallory", "mallory-token");
  assert.equal(await callAs("mallory", "crm_query", named), "ran query");
  assert.equal(bearers("tools/call").at(-1), "Bearer mallory-token");
});

test("PRM-21: a per-user MCP server never sends a mail token, however the mail host is spelled", async (t) => {
  const { remote, register, bearers } = await mcpRemote(t);
  const hosts = [
    "graph.microsoft.com",
    "gmail.googleapis.com",
    "GRAPH.MICROSOFT.COM",
    "graph.microsoft.com:443",
    "graph.microsoft.com\u200D",
    "graph.microsoft.com:443..",
    "graph.microsoft.com:99999",
  ];
  t.after(async () => {
    for (const host of hosts) await built.connectorTokens.deleteConnectorToken(host, "alice");
  });
  for (const [index, credentialHost] of hosts.entries()) {
    await connect(credentialHost, "alice", "alice-mail");
    await register(`mail${index}`, { ...perUser, credentialHost });
    const answer = await callAs("alice", `mail${index}_query`);
    assert.ok(!remote.requests.some((r) => r.authorization === "Bearer alice-mail"), credentialHost);
    assert.match(answer, /account of a built-in connector|lowercase host name/, credentialHost);
  }
  await register("crm", perUser);
  await connect("accounts.example.com", "alice", "alice-token");
  assert.equal(await callAs("alice", "crm_query"), "ran query");
  assert.equal(bearers("tools/call").at(-1), "Bearer alice-token");

  const save = (credentialHost: string) => {
    const body = { ...perUser, url: "https://mcp.example.com/mcp", credentialHost, validate: false };
    return signed("admin-alice", "PUT", "/v1/admin/mcp-servers/saved", body);
  };
  const odd = [
    "graph.microsoft.com:99999",
    "accounts.example.com:443",
    "Accounts.Example.com",
    "accounts.example.com.",
  ];
  for (const host of ["graph.microsoft.com", ...odd]) {
    assert.equal((await save(host)).status, 400, host);
    assert.equal(await built.mcpServers.get("saved"), null, host);
  }
  const saved = await save("accounts.example.com");
  assert.equal(saved.status, 200, JSON.stringify(saved.json));
});
