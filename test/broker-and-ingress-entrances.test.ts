import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { createServer } from "../src/api/server.ts";
import { createPostgresMapFactory } from "../src/persistence/durable-map.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import type { IngressDelivery, LoopIngress } from "../src/loops/ingress.ts";
import { withTenant } from "../src/tenants/context.ts";
import { personalScope } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { portalSigner } from "./support/browser-session.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { close, listen } from "./support/http-server.ts";
import { settle } from "./support/settle.ts";
import { testConfig } from "./support/test-config.ts";
import { appUrl, ownerUrl, TEST_TENANT } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "broker-ingress-source".repeat(3);
const IDENTITY_SECRET = "broker-ingress-person".repeat(3);
const CAPABILITY_SECRET = "broker-ingress-agent".repeat(3);
const sign = portalSigner(SECRET, IDENTITY_SECRET);
const PUSH = {
  topic: "projects/p/topics/t",
  audience: "https://qm.example.test/push",
  serviceAccount: "push@project.example.test",
};

const googleKey = await generateKeyPair("RS256");
const googleJwks = { keys: [{ ...(await exportJWK(googleKey.publicKey)), kid: "google", alg: "RS256" }] };
const gmailAsked: Array<{ path: string; account: string; body: string }> = [];
let gmailHistoryId = "10";
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.href.startsWith("https://www.googleapis.com/oauth2/v3/certs")) return Response.json(googleJwks);
  if (url.origin !== "https://gmail.googleapis.com") return realFetch(input, init);
  const account = new Headers(init?.headers).get("authorization")!.split(" ").at(-1)!;
  const path = url.pathname.split("/users/me/").at(-1)!;
  gmailAsked.push({ path, account, body: init?.body ? String(init.body) : "" });
  if (path === "watch") return Response.json({ historyId: "10", expiration: String(Date.now() + 86_400_000) });
  if (path === "history") return Response.json({ historyId: gmailHistoryId, history: [] });
  if (path === "messages/send") return Response.json({ id: "sent", threadId: "thread-1" });
  return Response.json({ emailAddress: `${account}@example.com`, historyId: "10" });
};
const gmailCalls = (path: string, account?: string) =>
  gmailAsked.filter((call) => call.path === path && (!account || call.account === account));

const config = testConfig({
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  memoryCapture: "off",
  gmailPubSub: PUSH,
});
const built = stopAtEnd(buildApp(config, { canClaimRuns: () => false }));
const core = {
  ...testCore(built),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
};
const server = createServer(built.app, { ...core, requireSignedPortalIdentity: true });
let base = "";
const PEOPLE = ["alice", "mallory", "gina", "sam", "bob", "dora", "erin"];

before(async () => {
  await seedMembers(
    built.app,
    PEOPLE.map((id) => testMember(id)),
  );
  for (const person of PEOPLE) await built.featureFlags.setEnabled("inbox_loops", personalScope(person), true, "test");
  base = await listen(server);
});

after(async () => {
  built.scheduler.stop();
  await close(server);
  globalThis.fetch = realFetch;
});

async function send(method: string, path: string, headers: Record<string, string>, raw?: string, at = base) {
  const res = await fetch(`${at}${path}`, { method, headers, ...(raw ? { body: raw } : {}) });
  const text = await res.text();
  const json = res.headers.get("content-type")?.startsWith("application/json") ? (JSON.parse(text) as Json) : {};
  return { status: res.status, text, json };
}

function call(person: string | null, method: string, path: string, body?: Json, at = base) {
  const raw = body && JSON.stringify(body);
  const query = person ? `${path.includes("?") ? "&" : "?"}principalId=${person}` : "";
  const { target, headers } = sign(person, method, `${path}${query}`, raw);
  return send(method, target, headers, raw, at);
}

const loopOf = async (owner: string) =>
  (
    await built.loops.store.create({
      owner,
      createdBy: owner,
      ownerScopeId: personalScope(owner),
      name: `loop ${randomUUID()}`,
      playbook: "Review",
      successCondition: "Reviewed",
    })
  ).loop;

test("PRM-498: POST /v1/loops/:id/ingestion for alice's loop answers 403 to mallory and to a call naming alice with no signed-in person, and 201 to alice", async (t) => {
  const loop = await loopOf("alice");
  const path = `/v1/loops/${loop.id}/ingestion`;
  const lenient = createServer(built.app, core);
  const unsignedAccepted = await listen(lenient);
  t.after(() => close(lenient));
  const add = (person: string) => call(person, "POST", path, { kind: "webhook" }, unsignedAccepted);
  assert.equal((await add("mallory")).status, 403);
  const unsigned = await call(null, "POST", `${path}?principalId=alice`, { kind: "webhook" }, unsignedAccepted);
  assert.equal(unsigned.status, 403, unsigned.text);
  assert.deepEqual(await built.loopIngress.list(loop.id), []);
  assert.equal((await add("alice")).status, 201);
});

test("PRM-1253: a verified Gmail notification answers 202, a newer historyId fetches changes once and is then held, and an older one fetches nothing", async () => {
  await built.connectorTokens.setConnectorToken("gmail.googleapis.com", "gina", { accessToken: "gina" }, "personal");
  const loop = await loopOf("gina");
  assert.equal((await call("gina", "POST", `/v1/loops/${loop.id}/ingestion`, { kind: "gmail" })).status, 201);
  const db = createPgPool(ownerUrl(config.databaseUrl!).toString());
  const processed = () =>
    settle(async () => {
      await built.scheduler.tick(Date.now());
      const rows = await db.q("SELECT json FROM loop_ingress_deliveries");
      return rows.length > 0 && rows.every((row) => (row.json as IngressDelivery).completedAt);
    });
  const held = async () => (await built.loopIngress.list(loop.id))[0]!.gmail!.historyId;
  const token = await new SignJWT({ email: PUSH.serviceAccount, email_verified: true })
    .setProtectedHeader({ alg: "RS256", kid: "google" })
    .setIssuer("https://accounts.google.com")
    .setAudience(PUSH.audience)
    .setExpirationTime("5m")
    .sign(googleKey.privateKey);
  const push = (historyId: string) => {
    const data = Buffer.from(JSON.stringify({ emailAddress: "gina@example.com", historyId })).toString("base64");
    const headers = { authorization: `Bearer ${token}` };
    return send("POST", "/v1/loop-ingress/gmail", headers, JSON.stringify({ message: { data } }));
  };
  await processed();
  assert.equal(await held(), "10");
  const first = gmailCalls("history", "gina").length;
  gmailHistoryId = "20";
  assert.equal((await push("20")).status, 202);
  await processed();
  assert.equal(gmailCalls("history", "gina").length, first + 1);
  assert.equal(await held(), "20");
  gmailHistoryId = "99";
  assert.equal((await push("11")).status, 202);
  await processed();
  assert.equal(gmailCalls("history", "gina").length, first + 1);
  assert.equal(await held(), "20");
  await db.close();
});

test("PRM-135: the copy of a sent conversation is visible only to the person who entered, is not made twice, and the mail is sent only once to the original thread", async () => {
  await built.connectorTokens.setConnectorToken("gmail.googleapis.com", "sam", { accessToken: "sam" });
  const sent = {
    threadId: "thread-1",
    subject: "Project update",
    from: "Sam",
    to: "Bob <bob@example.com>",
    rfcMessageId: "<original@example.com>",
    text: "Original sent message",
  };
  const copy = () => call("sam", "POST", "/v1/loops/inbox/sent-chat", sent);
  const made = await copy();
  assert.equal(made.status, 200, made.text);
  const { id, loopId } = made.json.item;
  assert.equal((await copy()).json.item.id, id);
  const listed = await call("sam", "GET", `/v1/loops/${loopId}/items`);
  assert.deepEqual(
    (listed.json.items as Json[]).map((item) => item.id),
    [id],
  );
  const path = `/v1/loops/${loopId}/items/${id}`;
  for (const hidden of [path, `/v1/loops/${loopId}/items`]) {
    const answer = await call("bob", "GET", hidden);
    assert.equal(answer.status, 403, answer.text);
    assert.doesNotMatch(answer.text, /Original sent message/);
  }
  assert.equal((await call("sam", "GET", path)).status, 200);
  const act = (person: string, kind: string, args: Json) => call(person, "POST", `${path}/action`, { kind, args });
  const proposal = { to: ["Bob <bob@example.com>"], subject: "Project update", body: "Following up" };
  const edited = await act("sam", "edit", { proposal });
  assert.equal(edited.status, 200, edited.text);
  const args = { proposal, expectedProposalAt: edited.json.item.proposal.at };
  assert.equal((await act("bob", "send", args)).status, 403);
  assert.equal(gmailCalls("messages/send").length, 0);
  const mailed = await act("sam", "send", args);
  assert.equal(mailed.status, 200, mailed.text);
  assert.equal((await act("sam", "send", args)).status, 409);
  assert.equal(gmailCalls("messages/send").length, 1);
  const message = JSON.parse(gmailCalls("messages/send")[0]!.body);
  assert.equal(message.threadId, "thread-1");
  assert.match(Buffer.from(message.raw, "base64url").toString(), /In-Reply-To: <original@example\.com>/);
});

async function sentChat(person: string, threadId: string) {
  const sent = { threadId, subject: "Plan", from: person, to: "bob@example.com", text: "Original" };
  const made = await call(person, "POST", "/v1/loops/inbox/sent-chat", sent);
  assert.equal(made.status, 200, made.text);
  const { id, loopId } = made.json.item;
  const act = (kind: string, args: Json) =>
    call(person, "POST", `/v1/loops/${loopId}/items/${id}/action`, { kind, args });
  const hold = async (body: string) => {
    const held = await act("edit", { proposal: { to: ["bob@example.com"], subject: "Plan", body } });
    assert.equal(held.status, 200, held.text);
  };
  return { act, hold };
}

const mailsOf = (person: string) =>
  gmailCalls("messages/send")
    .filter((sent) => sent.account.startsWith(person))
    .map(({ account, body }) => {
      const mime = Buffer.from(JSON.parse(body).raw, "base64url").toString();
      const [head, text] = mime.split("\r\n\r\n");
      return { account, to: head!.match(/^To: (.*)\r$/m)![1], text: text!.trim() };
    });

test("PRM-55: a held draft goes out as it stands when the send names none", async () => {
  await built.connectorTokens.setConnectorToken("gmail.googleapis.com", "dora", { accessToken: "dora" });
  const chat = await sentChat("dora", "thread-55");
  await chat.hold("The draft I approved");
  const mailed = await chat.act("send", {});
  assert.equal(mailed.status, 200, mailed.text);
  assert.deepEqual(mailsOf("dora"), [{ account: "dora", to: "bob@example.com", text: "The draft I approved" }]);
});

test("PRM-141: an empty draft or a wrong recipient sends nothing, not even the held draft, and a send never moves to another mailbox", async () => {
  const connect = (slot: "default" | "personal") =>
    built.connectorTokens.setConnectorToken("gmail.googleapis.com", "erin", { accessToken: `erin-${slot}` }, slot);
  await connect("personal");
  const chat = await sentChat("erin", "thread-141");
  const wrong = [
    { body: "   " },
    { body: "New", to: ["a@example.com\nBcc: b@example.com"] },
    { body: "New", to: Array(101).fill("a@example.com") },
  ];
  const right = { body: "New", to: ["ada@example.com"] };
  const unconnected = await chat.act("send", { proposal: right });
  assert.notEqual(unconnected.status, 200, unconnected.text);
  await connect("default");
  for (const draft of wrong)
    for (const args of [{ proposal: draft }, draft]) {
      await chat.hold("The held draft");
      const refused = await chat.act("send", args);
      assert.notEqual(refused.status, 200, refused.text);
    }
  assert.deepEqual(mailsOf("erin"), []);
  const mailed = await chat.act("send", { proposal: right });
  assert.equal(mailed.status, 200, mailed.text);
  assert.deepEqual(mailsOf("erin"), [{ account: "erin-default", to: "ada@example.com", text: "New" }]);
});

test("PRM-1843: looking after loop inboxes asks about each switched-on one in its own organization, and on the first look and then daily removes what was finished over 30 days ago in every organization", async (t) => {
  const settings = testConfig({ memoryCapture: "off", gmailPubSub: PUSH });
  const core = buildApp(settings, { canClaimRuns: () => false });
  t.after(() => core.scheduler.stop());
  const other = randomUUID();
  const db = createPgPool(ownerUrl(settings.databaseUrl!).toString());
  const maps = createPostgresMapFactory(appUrl(settings.databaseUrl!));
  t.after(async () => {
    await maps.pool.close();
    await db.close();
  });
  const shared = createPgPool(ownerUrl(config.databaseUrl!).toString());
  for (const pool of [db, shared]) await pool.q("INSERT INTO tenants(id) VALUES ($1)", [other]);
  await shared.close();
  const sources = maps.map<LoopIngress>("loop_ingress", ["loopId"]);
  const deliveries = maps.map<IngressDelivery>("loop_ingress_deliveries", ["queueKey"]);
  const inbox = (tenant: string, person: string, account: string, enabled = true) =>
    withTenant(tenant, async () => {
      await core.featureFlags.setEnabled("inbox_loops", personalScope(person), true, "test");
      const granted = { accessToken: account };
      await core.connectorTokens.setConnectorToken("gmail.googleapis.com", person, granted, "personal");
      const { loop } = await core.loops.store.create({
        owner: person,
        createdBy: person,
        ownerScopeId: personalScope(person),
        name: account,
        playbook: "Review",
        successCondition: "Reviewed",
      });
      const gmail = { email: `${account}@example.com`, historyId: "10", expiresAt: Date.now() + 1000 };
      const source = { id: account, loopId: loop.id, owner: person, kind: "gmail" as const, enabled, gmail };
      await sources.put(account, { ...source, createdAt: 1 });
    });
  await inbox(TEST_TENANT, "leaver", "leaver-here");
  await inbox(other, "leaver", "leaver-there");
  await inbox(TEST_TENANT, "stays", "stays-here");
  await inbox(TEST_TENANT, "off", "off-here", false);
  await withTenant(TEST_TENANT, () => core.identity.deactivate("leaver"));
  const day = 86_400_000;
  const finished = async (id: string, daysAgo: number) => {
    const done = { id, ingressId: "none", receivedAt: 1, attempts: 1, nextAttemptAt: 0 };
    for (const tenant of [TEST_TENANT, other])
      await withTenant(tenant, () => deliveries.put(id, { ...done, completedAt: Date.now() - daysAgo * day }));
  };
  const kept = async (id: string) =>
    (await db.q("SELECT 1 FROM loop_ingress_deliveries WHERE json->>'id' = $1", [id])).length;
  const look = (done: () => Promise<boolean> | boolean) =>
    settle(async () => {
      await core.scheduler.tick(Date.now());
      return done();
    });
  await finished("old", 31);
  await finished("recent", 29);
  await look(() => ["leaver-there", "stays-here"].some((account) => gmailCalls("history", account).length > 0));
  assert.equal(gmailCalls("watch", "stays-here").length, 1);
  assert.equal(gmailCalls("watch", "leaver-there").length, 1);
  assert.equal(gmailCalls("watch", "leaver-here").length, 0);
  assert.equal(gmailCalls("watch", "off-here").length, 0);
  const departed = await withTenant(TEST_TENANT, () => sources.get("leaver-here"));
  assert.deepEqual([departed?.nextWatchAt, departed?.lastError], [undefined, undefined]);
  assert.equal(await kept("old"), 0);
  assert.equal(await kept("recent"), 2);
  await finished("later", 31);
  await withTenant(TEST_TENANT, () => sources.merge("stays-here", { nextWatchAt: 0 }));
  await look(() => gmailCalls("watch", "stays-here").length > 1);
  assert.equal(await kept("later"), 2);
  const now = Date.now.bind(Date);
  t.mock.method(Date, "now", () => now() + day + 3_600_000);
  await look(async () => (await kept("later")) === 0);
});
