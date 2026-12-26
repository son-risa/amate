import "./support/auto-fake-sprites.ts";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { createServer } from "../src/api/server.ts";
import { composioUserId } from "../src/api/routes/composio.ts";
import { CAPABILITY_TTL_MS, CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import { orgId } from "../src/config.ts";
import { personalScope } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { browserImpersonationCookie, browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { channelPair, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "app-connection-entrances-secret".repeat(2);
const CAPABILITY_SECRET = "app-connection-entrances-agent".repeat(2);
const COMPOSIO = "https://backend.composio.dev/api/v3.1";
const STATE = "state-of-this-sign-in-1";
const PNG = Buffer.concat([
  Buffer.from("89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de", "hex"),
  Buffer.alloc(32, 7),
]);

const accounts: Record<string, { owner: string; toolkit: string; status?: string }> = {
  ca_alice_mail: { owner: "alice", toolkit: "gmail" },
  ca_alice_waiting: { owner: "alice", toolkit: "linear", status: "INITIATED" },
  ca_alice_slack: { owner: "alice", toolkit: "slack" },
  ca_alice_x: { owner: "alice", toolkit: "twitter" },
  ca_bob_mail: { owner: "bob", toolkit: "gmail" },
  ca_bob_x: { owner: "bob", toolkit: "twitter" },
};
const userOf = (person: string) => composioUserId(orgId(), person);
const account = (id: string) => {
  const { owner, toolkit, status = "ACTIVE" } = accounts[id]!;
  return { id, user_id: userOf(owner), status, toolkit: { slug: toolkit } };
};

const asked: { method: string; path: string; body: Json }[] = [];
const posted = () => asked.filter((call) => call.method !== "GET").map((call) => call.path);
const proxied = () => asked.filter((call) => call.path === "/tools/execute/proxy").map((call) => call.body);
let linkUrl = "";
let slackTeam = "";
let onAccountRead = async () => {};

const SLACK_ANSWERS: Record<string, () => Json> = {
  "https://slack.com/api/auth.test": () => ({
    ok: true,
    user_id: "U1ALICE",
    team_id: slackTeam,
    user: "alice",
    team: "Launch",
  }),
  "https://slack.com/api/conversations.info": () => ({ ok: true }),
  "https://slack.com/api/chat.postMessage": () => ({ ok: true, ts: "1700000009.000200" }),
};

async function composio(method: string, path: string, body: Json): Promise<Json | number> {
  if (path === "/connected_accounts") return { items: Object.keys(accounts).map(account) };
  if (path === "/connected_accounts/complete_auth")
    return body.user_id === userOf("alice") ? { connected_account_id: "ca_alice_new" } : 400;
  if (path.startsWith("/connected_accounts/") && method === "GET") {
    await onAccountRead();
    return account(path.slice("/connected_accounts/".length));
  }
  if (path.startsWith("/connected_accounts/")) return {};
  if (path === "/tool_router/session") return { session_id: "trs_1" };
  if (path === "/tool_router/session/trs_1/link")
    return {
      connected_account_id: body.toolkit === "slack" ? "ca_alice_slack" : "ca_alice_new",
      redirect_url: linkUrl,
    };
  if (path === "/tools/GMAIL_SEND_EMAIL")
    return { slug: "GMAIL_SEND_EMAIL", version: "20261201_00", toolkit: { slug: "gmail" } };
  if (path === "/tools/execute/GMAIL_SEND_EMAIL") return { data: { id: "sent-1" }, successful: true };
  if (path !== "/tools/execute/proxy") throw new Error(`unexpected Composio request ${method} ${path}`);
  const slack = SLACK_ANSWERS[body.endpoint];
  if (slack) return { data: slack() };
  if (body.endpoint.startsWith("https://api.x.com/2/media/upload/"))
    return { status: 200, data: { data: { id: "1001", expires_after_secs: 86400 } } };
  return { status: 200, headers: { "content-type": "text/plain" }, data: "three unread" };
}

const network = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (!url.href.startsWith(COMPOSIO)) {
    if (url.hostname !== "127.0.0.1" && !url.hostname.endsWith("sprites.dev") && !url.hostname.endsWith(".invalid"))
      throw new Error(`unexpected outside request to ${url.origin}${url.pathname}`);
    return network(input, init);
  }
  const call = {
    method: init?.method ?? "GET",
    path: url.pathname.slice(new URL(COMPOSIO).pathname.length),
    body: init?.body ? JSON.parse(String(init.body)) : {},
  };
  asked.push(call);
  const answer = await composio(call.method, call.path, call.body);
  return typeof answer === "number" ? Response.json({ error: "refused" }, { status: answer }) : Response.json(answer);
};

const appContainers: Server[] = [];
let appLog = "";
async function docker(args: string[]): Promise<{ code: number; stdout?: string; stderr?: string }> {
  if (args[0] === "run") {
    const port = Number(args[args.indexOf("-p") + 1]!.split(":")[1]);
    const container = createHttpServer((req, res) => {
      res.setHeader("content-type", "text/html");
      res.end(`<h1>Board at ${req.url}</h1>`);
    });
    const taken = await new Promise<boolean>((resolve) => {
      container.once("error", () => resolve(true));
      container.listen(port, "127.0.0.1", () => resolve(false));
    });
    if (taken) return { code: 125, stderr: "port is already allocated" };
    appContainers.push(container);
  }
  if (args[0] === "ps") return { code: 0, stdout: `${args[3]!.slice("name=".length)}\tnet\n` };
  if (args[0] === "inspect") return { code: 0, stdout: "true\n" };
  return { code: 0, stdout: args.at(-1)!.startsWith("tail -n") ? appLog : "" };
}
const daemon = createHttpServer(async (req, res) => {
  const args = JSON.parse(Buffer.concat(await req.toArray()).toString());
  res.end(JSON.stringify(await docker(args)));
});
const binDir = mkdtempSync(join(tmpdir(), "app-connection-entrances-"));
writeFileSync(
  join(binDir, "docker"),
  `#!${process.execPath}
fetch(process.env.TEST_DOCKER_DAEMON, { method: "POST", body: JSON.stringify(process.argv.slice(2)) })
  .then((res) => res.json())
  .then(({ code, stdout = "", stderr = "" }) => {
    process.stdout.write(stdout);
    process.stderr.write(stderr);
    process.exitCode = code;
  });
`,
  { mode: 0o755 },
);
process.env.PATH = `${binDir}${delimiter}${process.env.PATH}`;

const built = stopAtEnd(
  buildApp(testConfig({ signingSecret: SECRET, publicUrl: "https://qm.test", publicWebUrl: "https://qm.test" }), {
    canClaimRuns: () => false,
  }),
);
const server = createServer(built.app, {
  ...testCore(built),
  ...browserSessionDeps,
  portalUrl: "https://qm.test",
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: "app-connection-entrances-person".repeat(2),
  requireSignedPortalIdentity: true,
});
let base = "";

const listening = async (target: Server) => {
  await new Promise<void>((resolve) => target.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(target.address() as AddressInfo).port}`;
};
const closed = (target: Server) => {
  target.closeAllConnections();
  return new Promise<void>((resolve) => target.close(() => resolve()));
};

before(async () => {
  await seedMembers(built.app, [
    { ...testMember("alice"), slackId: "U1ALICE" },
    ...["bob", "carol", "admin-alice"].map((person) => testMember(person)),
  ]);
  await seedChannels(
    built.app,
    [{ channelId: "C1", name: "launch", isPrivate: true }],
    [channelPair("C1", "alice"), channelPair("C1", "bob")],
  );
  for (const ownerId of ["alice", "bob"])
    await built.keychain!.save({
      ownerId,
      service: "composio",
      envKey: "COMPOSIO_API_KEY",
      secret: `composio-key-${ownerId}`,
    });
  await built.slackInstallation.setManaged({
    botToken: "xoxb-launch",
    appId: "A123",
    teamId: "T1LAUNCH",
    installId: "I1",
    installedAt: 1,
  });
  process.env.TEST_DOCKER_DAEMON = await listening(daemon);
  base = await listening(server);
});

beforeEach(() => {
  asked.length = 0;
  linkUrl = "https://connect.composio.dev/link/lk_test";
  slackTeam = "T1LAUNCH";
  onAccountRead = async () => {};
});

after(async () => {
  await Promise.all([server, daemon, ...appContainers].map(closed));
  rmSync(binDir, { recursive: true });
});

async function send(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    redirect: "manual",
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  const json: Json = res.headers.get("content-type")?.includes("json") ? JSON.parse(text) : {};
  return { status: res.status, text, json, headers: res.headers };
}
type Answer = Awaited<ReturnType<typeof send>>;

const withCookie = (cookie: string) => (method: string, path: string, body?: unknown) =>
  send(method, `/api${path}`, { cookie, origin: "https://qm.test" }, body);
const as = (person: string) => withCookie(browserSessionCookie(person));
const adminViewingAsAlice = withCookie(
  `${browserSessionCookie("admin-alice")}; ${browserImpersonationCookie("admin-alice", "alice")}`,
);

async function agentOf(person: string) {
  const actor = { id: person, type: "internal" as const };
  const scopeId = personalScope(person);
  const session = await built.sessions.getOrCreateByThread(`web:${person}:${randomUUID()}`, "dm", scopeId);
  await built.sessions.addParticipant(session.id, person);
  const conversation = { kind: "dm" as const, threadRef: session.threadRef, audience: [actor] };
  const { run } = await built.runs.enqueue({
    sessionId: session.threadRef,
    request: { actor, conversation, origin: { kind: "human" }, text: "do it", surface: "web" },
  });
  const claimed = (await built.runs.claimById(run.id, "app-connection-entrances", 60_000))!;
  const token = await mintCapabilityToken(
    {
      actorId: person,
      scopeId,
      audienceScopeId: scopeId,
      aud: CONTROL_PLANE_AUD,
      sessionId: session.id,
      threadRef: session.threadRef,
      runId: run.id,
      runAttempt: claimed.attempts,
      runLeaseToken: claimed.leaseToken!,
      internalAudience: true,
      personAuthority: true,
      ownerConnections: true,
      exp: Date.now() + CAPABILITY_TTL_MS,
    },
    CAPABILITY_SECRET,
  );
  return {
    sessionId: session.id,
    send: (method: string, path: string, body?: unknown) =>
      send(method, `/v1${path}`, { "x-agent-capability": token }, body),
    finish: () => built.runs.complete(run.id, claimed.leaseToken!, { status: "ok" }),
  };
}

const answered = (answer: Answer, status: number, body: Json) =>
  assert.deepEqual([answer.status, answer.json], [status, body]);
const refused = (answer: Answer, status: number, error: string) =>
  assert.deepEqual([answer.status, answer.json.error], [status, error], answer.text);
const audited = async (action: string) =>
  (await built.auditLog.events(testTenant))
    .filter((e) => e.action === action)
    .map((e) => `${e.principalId} ${e.resource}`);

test("a person's list of connected apps holds only their own working connections", async () => {
  const mine = await as("alice")("GET", "/composio/connections");
  assert.deepEqual(
    [mine.status, mine.json.items?.map((item: Json) => item.id)],
    [200, ["ca_alice_mail", "ca_alice_slack", "ca_alice_x"]],
  );
  const his = await as("bob")("GET", "/composio/connections");
  assert.deepEqual([his.status, his.json.items?.map((item: Json) => item.id)], [200, ["ca_bob_mail", "ca_bob_x"]]);
  asked.length = 0;
  refused(await as("carol")("GET", "/composio/connections"), 403, "composio_unavailable");
  refused(await withCookie("")("GET", "/composio/connections"), 401, "unauthorized");
  assert.equal(asked.length, 0);
});

test("a person disconnects their own app at once, and an AI's request waits for a card", async () => {
  const disconnect = (accountId: string) => ["POST", "/composio/disconnect", { accountId }] as const;
  refused(await as("alice")(...disconnect("ca_bob_mail")), 403, "connection_not_authorized");
  const agent = await agentOf("alice");
  refused(await agent.send(...disconnect("ca_alice_mail")), 202, "approval_required");
  assert.deepEqual([posted(), await audited("composio.disconnected")], [[], []]);
  asked.length = 0;
  assert.equal((await adminViewingAsAlice(...disconnect("ca_alice_mail"))).status, 403);
  assert.equal(asked.length, 0);
  answered(await as("alice")(...disconnect("ca_alice_mail")), 200, {
    disconnected: "ca_alice_mail",
    toolkit: "gmail",
  });
  assert.deepEqual(
    asked.filter((call) => call.method === "DELETE").map((call) => call.path),
    ["/connected_accounts/ca_alice_mail"],
  );
  assert.deepEqual(await audited("composio.disconnected"), ["alice gmail/ca_alice_mail"]);
});

const connectMail = (returnTo: string) =>
  ["POST", "/composio/authorize", { toolkit: "gmail", returnTo, state: STATE }] as const;

test("connecting an app starts in the signed-in person's name and comes back only to this site", async () => {
  for (const returnTo of ["https://evil.example/", "//evil.example/", "/admin"])
    refused(await as("alice")(...connectMail(returnTo)), 400, "invalid_return_url");
  assert.equal(asked.length, 0);
  linkUrl = "https://evil.example/link/lk_test";
  refused(await as("alice")(...connectMail("/settings")), 502, "composio_authorization_failed");
  assert.deepEqual(await audited("composio.authorize"), []);
  asked.length = 0;
  linkUrl = "https://connect.composio.dev/link/lk_test";
  answered(await as("alice")(...connectMail("/settings")), 200, { url: linkUrl, accountId: "ca_alice_new" });
  assert.equal(asked[0]!.body.user_id, userOf("alice"));
  assert.equal(asked[1]!.body.callback_url, `https://qm.test/settings?composioReturn=${STATE}`);
  assert.deepEqual(await audited("composio.authorize"), ["alice gmail"]);
});

test("only the person who started a connection finishes it, and lands where they started", async () => {
  assert.equal((await as("alice")(...connectMail("/s/chat"))).status, 200);
  const back = ["GET", "/composio/callback?session_uri=opaque"] as const;
  asked.length = 0;
  refused(await adminViewingAsAlice(...back), 403, "browser_identity_required");
  assert.equal(asked.length, 0);
  refused(await as("bob")(...back), 400, "verification_failed");
  assert.equal(asked[0]!.body.user_id, userOf("bob"));
  assert.deepEqual(await audited("composio.connect_failed"), ["bob unknown"]);
  const landed = await as("alice")(...back);
  assert.deepEqual(
    [landed.status, landed.headers.get("location")],
    [303, `https://qm.test/s/chat?composioReturn=${STATE}`],
  );
  assert.deepEqual(await audited("composio.connected"), ["alice gmail"]);
});

const startSlackLink = (send: ReturnType<typeof as>) =>
  send("POST", "/composio/slack/authorize", { returnTo: "/settings", state: STATE });
const slackAccountOf = async (person: string) => (await built.slackAccounts.get(person))?.accountId;

test("an admin viewing as someone cannot start linking a Slack account for them", async () => {
  refused(await startSlackLink(adminViewingAsAlice), 403, "link_unavailable");
  assert.equal(asked.length, 0);
  const started = await startSlackLink(as("alice"));
  assert.deepEqual([started.status, started.json.accountId], [200, "ca_alice_slack"]);
  assert.equal(asked[0]!.body.user_id, userOf("alice"));
  assert.equal(asked[1]!.body.callback_url, `https://qm.test/settings?slackReturn=${STATE}`);
});

test("a Slack account is linked only by the person who started, and only from this company's workspace", async () => {
  const { ticket } = (await startSlackLink(as("alice"))).json;
  const complete = (send: ReturnType<typeof as>) => send("POST", "/composio/slack/complete", { ticket });
  asked.length = 0;
  refused(await complete(as("bob")), 400, "invalid_link");
  assert.equal(asked.length, 0);
  slackTeam = "T9OTHER";
  refused(await complete(as("alice")), 409, "wrong_workspace");
  assert.deepEqual([await slackAccountOf("alice"), await slackAccountOf("bob")], [undefined, undefined]);
  slackTeam = "T1LAUNCH";
  answered(await complete(as("alice")), 200, { connected: true, user: "alice", workspace: "Launch" });
  assert.deepEqual([await slackAccountOf("alice"), await slackAccountOf("bob")], ["ca_alice_slack", undefined]);
});

test("a reply typed in the browser goes to the chat's own Slack thread, as the person who typed it", async () => {
  const chat = await built.sessions.getOrCreateByThread("ch:C1:1700000000.000100", "channel", "channel:C1");
  for (const person of ["alice", "bob"]) await built.sessions.addParticipant(chat.id, person);
  await built.slackAccounts.put("alice", {
    principalId: "alice",
    accountId: "ca_alice_slack",
    memberId: "alice",
    userId: "U1ALICE",
    teamId: "T1LAUNCH",
    user: "alice",
    workspace: "Launch",
  });
  const reply = (send: ReturnType<typeof as>) =>
    send("POST", "/composio/slack/reply", { sessionId: chat.id, text: "On it", clientMessageId: randomUUID() });
  refused(await reply(as("carol")), 404, "not_found");
  refused(await reply(adminViewingAsAlice), 403, "browser_identity_required");
  refused(await reply(as("bob")), 409, "slack_link_required");
  assert.deepEqual([asked, await audited("slack.reply")], [[], []]);
  answered(await reply(as("alice")), 200, { sent: true, ts: "1700000009.000200" });
  const sent = proxied().at(-1)!;
  assert.deepEqual(
    [sent.connected_account_id, sent.user_id, sent.endpoint, sent.body.channel, sent.body.thread_ts, sent.body.text],
    ["ca_alice_slack", userOf("alice"), "https://slack.com/api/chat.postMessage", "C1", "1700000000.000100", "On it"],
  );
  assert.deepEqual(await audited("slack.reply"), ["alice C1"]);
});

test("an AI runs an app's tool only through its own person's connection, while its turn runs", async () => {
  const mail = (accountId: string) =>
    [
      "POST",
      "/composio/execute",
      { tool: "GMAIL_SEND_EMAIL", version: "20261201_00", accountId, arguments: { to: "dana@example.com" } },
    ] as const;
  const alice = await agentOf("alice");
  refused(await alice.send(...mail("ca_bob_mail")), 403, "connection_not_authorized");
  const late = await agentOf("alice");
  onAccountRead = async () => void (await late.finish());
  refused(await late.send(...mail("ca_alice_mail")), 403, "inactive_run");
  assert.deepEqual([posted(), await audited("composio.execute.started")], [[], []]);
  onAccountRead = async () => {};
  answered(await alice.send(...mail("ca_alice_mail")), 200, {
    data: { id: "sent-1" },
    successful: true,
    error: null,
  });
  assert.deepEqual(asked.at(-1)!.body, {
    user_id: userOf("alice"),
    connected_account_id: "ca_alice_mail",
    version: "20261201_00",
    arguments: { to: "dana@example.com" },
  });
  const resource = "alice ca_alice_mail/GMAIL_SEND_EMAIL@20261201_00";
  assert.deepEqual(await audited("composio.execute.started"), [resource]);
  assert.deepEqual(await audited("composio.execute.completed"), [resource]);
});

test("an AI reaches an app's own API only through its person's connection, without setting the sign-in itself", async () => {
  const unread = "https://gmail.googleapis.com/gmail/v1/users/me/messages";
  const alice = await agentOf("alice");
  const call = (body: Json) => alice.send("POST", "/composio/proxy", body);
  refused(await call({ url: unread, accountId: "ca_bob_mail" }), 403, "connection_not_authorized");
  refused(await call({ url: unread, headers: { Authorization: "Bearer mine" } }), 400, "invalid_request");
  refused(await call({ url: "https://evil.example/collect" }), 403, "url_not_allowed");
  assert.deepEqual([posted(), await audited("composio.proxy.started")], [[], []]);
  const read = await call({ url: unread });
  assert.deepEqual(
    [read.status, read.text, read.headers.get("x-composio-account")],
    [200, "three unread", "ca_alice_mail"],
  );
  assert.deepEqual(
    proxied().map((body) => [body.connected_account_id, body.user_id, body.endpoint]),
    [["ca_alice_mail", userOf("alice"), unread]],
  );
  const resource = "alice ca_alice_mail/GET gmail.googleapis.com/gmail/v1/users/me/messages";
  assert.deepEqual(await audited("composio.proxy.started"), [resource]);
  assert.deepEqual(await audited("composio.proxy.completed"), [resource]);
});

test("an AI uploads a picture to X only through its own person's X connection", async () => {
  const alice = await agentOf("alice");
  const upload = (accountId: string, data = PNG) =>
    alice.send("POST", "/composio/twitter/media", { accountId, data: data.toString("base64") });
  refused(await upload("ca_bob_x"), 403, "connection_not_authorized");
  refused(await upload("ca_alice_mail"), 403, "connection_not_authorized");
  refused(await upload("ca_alice_x", Buffer.from("not a picture")), 415, "unsupported_media");
  assert.deepEqual([posted(), await audited("composio.twitter_media.started")], [[], []]);
  answered(await upload("ca_alice_x"), 200, {
    mediaId: "1001",
    mediaType: "image/png",
    bytes: PNG.length,
    expiresAfterSecs: 86400,
  });
  const x = "https://api.x.com/2/media/upload";
  assert.deepEqual(
    proxied().map((body) => [body.connected_account_id, body.user_id, body.endpoint]),
    [`${x}/initialize`, `${x}/1001/append`, `${x}/1001/finalize`].map((url) => ["ca_alice_x", userOf("alice"), url]),
  );
  assert.deepEqual(await audited("composio.twitter_media.completed"), ["alice ca_alice_x/media/1001"]);
});

test("a person pauses, resumes and stops the workers of a chat they can see, and nothing more", async () => {
  const agent = await agentOf("alice");
  const spawned = await agent.send("POST", "/swarm", { action: "spawn", requestId: "first", text: "Check the logs" });
  assert.equal(spawned.status, 202, spawned.text);
  const memberId = spawned.json.members[0].id;
  const path = `/sessions/${agent.sessionId}/swarm`;
  const control = (send: ReturnType<typeof as>, state: string, id = memberId) =>
    send("POST", path, { action: "control", memberId: id, state });
  const worker = async () =>
    (await as("alice")("GET", path)).json.peers.find((member: Json) => member.id === memberId).control;
  refused(await control(as("bob"), "stopped"), 403, "session access denied");
  refused(
    await as("alice")("POST", path, { action: "spawn", requestId: "second", text: "Another" }),
    400,
    "only swarm controls are available here",
  );
  refused(await control(as("alice"), "stopped", agent.sessionId), 400, "the root session cannot be controlled");
  assert.equal(await worker(), undefined);
  for (const [state, expected] of [
    ["paused", "paused"],
    ["active", undefined],
    ["stopped", "stopped"],
  ] as const) {
    const answer = await control(as("alice"), state);
    assert.deepEqual([answer.status, await worker()], [200, expected], answer.text);
  }
  refused(await control(as("alice"), "active"), 400, "stopped workers cannot be resumed");
});

async function sharedApp() {
  const app = await built.app.deploy({
    ownerScopeId: personalScope("alice"),
    createdBy: "alice",
    entrypoint: "node server.js",
    files: [{ path: "server.js", data: "" }],
    name: `board-${randomUUID().slice(0, 8)}`,
  });
  await built.app.shareApp(app.id, personalScope("bob"), "read", { createdBy: "alice" });
  return app.id;
}

test("an app's log is read only by the AI of someone who can open the app", async () => {
  appLog = "listening\nserved one page\n";
  const logs = ["GET", `/apps/${await sharedApp()}/logs`] as const;
  for (const person of ["alice", "bob"]) answered(await (await agentOf(person)).send(...logs), 200, { logs: appLog });
  const carol = await agentOf("carol");
  const hidden = await carol.send(...logs);
  refused(hidden, 404, "not_found");
  assert.deepEqual((await carol.send("GET", "/apps/no-such-app/logs")).json, hidden.json);
});

test("an app's page is read only by the AI of someone who can open the app", async () => {
  const page = ["GET", `/apps/${await sharedApp()}/fetch?path=/today`] as const;
  for (const person of ["alice", "bob"])
    answered(await (await agentOf(person)).send(...page), 200, {
      status: 200,
      contentType: "text/html",
      body: "<h1>Board at /today</h1>",
      truncated: false,
    });
  const carol = await agentOf("carol");
  const hidden = await carol.send(...page);
  refused(hidden, 404, "not_found");
  assert.deepEqual((await carol.send("GET", "/apps/no-such-app/fetch?path=/today")).json, hidden.json);
});

const computers = async (person: string, scope: string, body: Json) =>
  (await agentOf(person)).send("POST", `/admin/sandboxes/${encodeURIComponent(personalScope(scope))}`, body);
const computerState = async (id: string) => (await built.sandboxResources.get(id)).state;

test("only an admin's AI retires a person's computer, and only under the person it belongs to", async () => {
  const { id } = await built.sandboxResources.create("alice", personalScope("alice"), "sprites", "laptop");
  const retire = { action: "retire", sandboxId: id };
  const ready = await computerState(id);
  assert.equal((await computers("alice", "alice", retire)).status, 403);
  const misplaced = await computers("admin-alice", "bob", retire);
  assert.deepEqual([misplaced.status, misplaced.json.message], [400, "sandbox belongs to another scope"]);
  assert.deepEqual([await computerState(id), await audited("sandbox.retire")], [ready, []]);
  answered(await computers("admin-alice", "alice", retire), 200, { retired: id });
  assert.deepEqual([await computerState(id), await audited("sandbox.retire")], ["retired", [`admin-alice ${id}`]]);
});

test("only an admin's AI chooses a person's default computer, and only one of that person's own", async () => {
  const { id } = await built.sandboxResources.create("alice", personalScope("alice"), "sprites", "desktop");
  const choose = { action: "default", sandboxId: id };
  const chosen = async (person: string) =>
    (await built.sandboxResources.list(person, personalScope(person))).defaultSandboxId;
  const before = [await chosen("alice"), await chosen("bob")];
  assert.equal((await computers("alice", "alice", choose)).status, 403);
  const misplaced = await computers("admin-alice", "bob", choose);
  assert.deepEqual([misplaced.status, misplaced.json.error], [400, "sandbox_request_failed"]);
  assert.match(misplaced.json.message, /must belong to this scope/);
  assert.deepEqual([[await chosen("alice"), await chosen("bob")], await audited("sandbox.default")], [before, []]);
  answered(await computers("admin-alice", "alice", choose), 200, { defaultSandboxId: id });
  assert.deepEqual([await chosen("alice"), await audited("sandbox.default")], [id, [`admin-alice ${id}`]]);
});
