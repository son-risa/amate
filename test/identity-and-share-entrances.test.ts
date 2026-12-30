import "./support/auto-fake-sprites.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mintSignedPayload } from "../src/auth/signed-token.ts";
import { personalScope, scopeId, type ScopeId } from "../src/types.ts";
import {
  channelPair,
  groupPair,
  privateRoom,
  publicRoom,
  seedChannels,
  seedMembers,
  testMember,
} from "./support/directory-fixtures.ts";
import { portalSigner } from "./support/browser-session.ts";
import { settle } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";
import { testTenant } from "./support/test-tenant.ts";

const ADMIN = "admin-alice";
const ORG = scopeId("org", "default-org");
const NOT_FOUND = { error: "not_found", message: "Not found, or you don't have access to it." };
const OUTSIDE = "the acting user is not currently authorized for this conversation";

const { built, signingSecret, identitySecret, send, signed, holder, approved } = signedServer("identity-share", {
  config: { adminGrants: `${ADMIN}:org_admin` },
});

async function chatOf(person: string) {
  const threadRef = `web:${person}:${randomUUID()}`;
  const chat = await built.sessions.getOrCreateByThread(threadRef, "dm", personalScope(person), undefined, "web");
  await built.sessions.addParticipant(chat.id, person);
  return chat.id;
}

const people = (...ids: string[]) =>
  seedMembers(
    built.app,
    ids.map((id) => testMember(id)),
  );

let observed = Date.now();
async function directorySync(channels: Record<string, string[]>, groups: Record<string, string[]> = {}) {
  observed += 1000;
  const res = await signed(null, "POST", "/v1/directory", {
    channels: Object.keys(channels).map((id) => (id.startsWith("Cpub") ? publicRoom(id, id) : privateRoom(id, id))),
    channelMembers: Object.entries(channels).flatMap(([id, ids]) => ids.map((person) => channelPair(id, person))),
    channelsSyncedAt: observed,
    groupMembers: Object.entries(groups).flatMap(([id, ids]) => ids.map((person) => groupPair(id, person))),
    groupsSyncedAt: observed,
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
}

async function fileOf(owner: string) {
  const data = (async function* () {
    yield Buffer.from("plain text");
  })();
  const file = await built.app.uploadFileForViewer(testTenant, owner, { name: "f1.md", data });
  return file!.id;
}

async function granteesOf(path: string, owner: string) {
  const view = await signed(owner, "GET", path);
  assert.equal(view.status, 200, JSON.stringify(view.json));
  return (view.json.grantees as Json[]).map((grant) => [grant.scope, grant.permission]);
}

const link = async (principalId: string, canonicalId: string) => {
  await built.principalLinks.link({ principalId, canonicalId, evidence: "test: verified", linkedBy: "test" });
  await built.identity.refresh(true);
};

test("PRM-204: two linked sign-ins read as the same person by either name, not under another's, and a signature made while linked is refused once separated", async () => {
  const [signIn, email, other] = ["oidc|p204", "p204@example.com", "o204@example.com"];
  await link(signIn, email);
  const chat = await chatOf(email);
  const signature = async (p: string, authenticatedAs: string) => ({
    "x-portal-identity": await mintSignedPayload({ p, authenticatedAs, exp: Date.now() + 60_000 }, identitySecret),
  });
  const linked = await signature(email, signIn);
  const read = (viewer: string, identity = linked) =>
    signed(null, "GET", `/v1/sessions/${chat}?viewer=${encodeURIComponent(viewer)}`, undefined, identity);

  assert.equal((await read(email)).status, 200);
  assert.equal((await read(signIn)).status, 200);
  assert.equal((await read(signIn, await signature(email, email))).status, 200);
  assert.equal((await read(other)).status, 403);

  await built.principalLinks.unlink(signIn);
  assert.equal((await read(email)).status, 401);
  assert.equal((await read(email, await signature(email, email))).status, 200);
});

test("PRM-198: AMATE's core refuses a request with no or a forged person signature, one naming another person, and an unsigned admin request", async () => {
  await people(ADMIN, "U198", "V198");
  const chat = await chatOf("U198");
  const read = `/v1/sessions/${chat}?viewer=U198`;
  const cron = await built.app.createCron({
    ownerScopeId: personalScope("U198"),
    owner: "U198",
    createdBy: "U198",
    schedule: { everyMs: 3_600_000 },
    action: "digest",
  });
  const write = (person: string) =>
    signed(person, "PATCH", `/v1/crons/${cron.id}?principalId=U198`, { title: "renamed" });
  const threadRef = `web:U198:${randomUUID()}`;
  const talk = (person: string) =>
    signed(person, "POST", "/v1/turns", {
      surface: "web",
      actor: { externalId: "U198" },
      conversation: { kind: "dm", threadRef },
      text: "hello",
      origin: { kind: "human" },
    });
  const forger = portalSigner(signingSecret, signingSecret)("U198", "GET", read);
  const admin = "/v1/admin/principal-links";

  assert.equal((await signed(null, "GET", read)).status, 401);
  assert.equal((await send("GET", forger.target, forger.headers)).status, 401);
  assert.equal((await signed("V198", "GET", read)).status, 403);
  assert.equal((await write("V198")).status, 403);
  assert.equal((await built.app.getCron(cron.id))!.title ?? null, cron.title ?? null);
  assert.equal((await talk("V198")).status, 403);
  assert.equal(await built.sessions.getByThread(threadRef), null);
  assert.equal((await signed(null, "GET", admin, undefined, { "x-admin-actor": ADMIN })).status, 401);

  assert.equal((await signed("U198", "GET", read)).status, 200);
  assert.equal((await write("U198")).status, 200);
  assert.equal((await built.app.getCron(cron.id))!.title, "renamed");
  const answered = await talk("U198");
  assert.deepEqual([answered.status, answered.json.status], [200, "ok"], JSON.stringify(answered.json));
  assert.equal((await signed(ADMIN, "GET", admin)).status, 200);
});

test("PRM-576: sharing U1's personal file into a channel U2 is in answers forbidden to U2", async () => {
  await people("U1", "U2");
  await seedChannels(built.app, [privateRoom("C1", "eng")], [channelPair("C1", "U1"), channelPair("C1", "U2")]);
  const path = `/v1/shares/file/${await fileOf("U1")}`;
  const share = (person: string, scope: ScopeId) => signed(person, "POST", path, { scope, access: "view" });
  assert.equal((await share("U1", personalScope("U2"))).status, 200);
  const held = await granteesOf(path, "U1");

  const refused = await share("U2", scopeId("channel", "C1"));
  assert.deepEqual([refused.status, refused.json.error], [403, "forbidden"], JSON.stringify(refused.json));
  assert.deepEqual(await granteesOf(path, "U1"), held);
  const shared = await share("U1", scopeId("channel", "C1"));
  assert.equal(shared.status, 200, JSON.stringify(shared.json));
});

test("PRM-577: U1 sharing a file into a channel or a team U1 is not in answers forbidden and records no grant", async () => {
  await people(ADMIN, "U1", "U2");
  await seedChannels(built.app, [privateRoom("C9", "ops")], [channelPair("C9", "U2")]);
  await built.featureFlags.setEnabled("team_scopes", ORG, true, ADMIN);
  const team = async (member: string) => {
    const saved = await signed(ADMIN, "PUT", `/v1/admin/scopes/${ORG}/teams`, { id: "t9", addMembers: [member] });
    assert.equal(saved.status, 200, JSON.stringify(saved.json));
  };
  await team("U2");
  const path = `/v1/shares/file/${await fileOf("U1")}`;
  const share = (scope: ScopeId) => signed("U1", "POST", path, { scope, access: "view" });

  for (const scope of [scopeId("channel", "C9"), scopeId("team", "t9")]) {
    const refused = await share(scope);
    assert.deepEqual([refused.status, refused.json.error], [403, "forbidden"], JSON.stringify(refused.json));
    assert.deepEqual(await granteesOf(path, "U1"), []);
  }
  await seedChannels(built.app, [privateRoom("C9", "ops")], [channelPair("C9", "U1")]);
  await team("U1");
  for (const scope of [scopeId("channel", "C9"), scopeId("team", "t9")]) {
    const shared = await share(scope);
    assert.equal(shared.status, 200, JSON.stringify(shared.json));
  }
});

test("PRM-1484: a channel member can disable another's channel webhook, audited and told to the owner, but cannot enable it or read its events", async () => {
  await people("U1", "U2");
  const channel = scopeId("channel", "C1484");
  await seedChannels(
    built.app,
    [privateRoom("C1484", "eng")],
    [channelPair("C1484", "U1"), channelPair("C1484", "U2")],
  );
  const { id } = await built.app.createWebhook({
    ownerScopeId: channel,
    owner: "U1",
    createdBy: "U1",
    action: "handle the event",
    verification: { scheme: "github", secret: "plain plain plain" },
  });
  const enabled = async () => (await built.app.getWebhook(id))!.enabled;
  const disabled = await approved("U2", channel, `/v1/webhooks/${id}/disable`);
  assert.equal(disabled.status, 200, JSON.stringify(disabled.json));
  assert.equal(await enabled(), false);
  const rows = async () =>
    (await built.auditLog.events(testTenant)).filter((e) => e.action === "webhook_disable" && e.resource === id);
  await settle(async () => (await rows()).length > 0);
  assert.deepEqual(
    (await rows()).map((e) => [e.principalId, JSON.parse(e.detail!).owner]),
    [["U2", "U1"]],
  );
  const notices = (await built.deliveries.pending("principal")).filter((d) => d.text.includes(id));
  assert.deepEqual(
    notices.map((d) => [d.destination.target, d.text]),
    [["U1", `U2 paused your shared webhook ${id}.`]],
  );

  const refused = await approved("U2", channel, `/v1/webhooks/${id}/enable`);
  assert.deepEqual([refused.status, refused.json.error], [403, "forbidden"], JSON.stringify(refused.json));
  assert.equal(await enabled(), false);
  const events = async (person: string) => (await holder(person, channel))("GET", `/v1/webhooks/${id}/events`);
  const unread = await events("U2");
  assert.deepEqual([unread.status, unread.json], [404, NOT_FOUND]);
  assert.equal((await events("U1")).status, 200);
  assert.equal((await approved("U1", channel, `/v1/webhooks/${id}/enable`)).status, 200);
  assert.equal(await enabled(), true);
});

test("PRM-1655: a linked person stops and deletes their channel job while the list has their email, not after it or the link is gone, and an outsider cannot", async () => {
  const [email, person, outsider] = ["p1655@example.com", "oidc|p1655", "o1655@example.com"];
  const channel = scopeId("channel", "C1655");
  await people(email, outsider);
  await directorySync({ C1655: [email] });
  await link(email, person);
  const job = () =>
    built.app.createCron({
      ownerScopeId: channel,
      owner: person,
      createdBy: person,
      schedule: { everyMs: 3_600_000 },
      action: "digest",
    });
  const first = await job();
  const own = await holder(person, channel);
  const other = await holder(outsider, channel);
  const stopped = await own("POST", `/v1/crons/${first.id}/disable`);
  assert.equal(stopped.status, 200, JSON.stringify(stopped.json));
  assert.equal((await built.app.getCron(first.id))!.enabled, false);
  const deleted = await own("DELETE", `/v1/crons/${first.id}`);
  assert.equal(deleted.status, 200, JSON.stringify(deleted.json));
  assert.equal(await built.app.getCron(first.id), null);

  const { id } = await job();
  const remove = () => own("DELETE", `/v1/crons/${id}`);
  const outside = await other("DELETE", `/v1/crons/${id}`);
  assert.deepEqual([outside.status, outside.json.message], [403, OUTSIDE]);
  assert.ok(await built.app.getCron(id));
  await directorySync({ C1655: [] });
  assert.equal((await remove()).status, 403);
  await directorySync({ C1655: [email] });
  await built.principalLinks.unlink(email);
  assert.equal((await remove()).status, 403);
  assert.ok(await built.app.getCron(id));
  await link(email, person);
  assert.equal((await remove()).status, 200);
  assert.equal(await built.app.getCron(id), null);
});

const passes = async (ask: Awaited<ReturnType<typeof holder>>) => {
  const res = await ask("GET", "/v1/apis");
  if (res.status === 403) assert.equal(res.json.message, OUTSIDE);
  return res.status;
};

test("PRM-1706: AI acts in a private channel or group DM only while the person is on its list, and in a public channel without being on it", async () => {
  const person = "p1706";
  await people(person);
  await directorySync({ C1706: [person], Cpub1706: [] }, { G1706: [person] });
  const inPrivate = await holder(person, scopeId("channel", "C1706"));
  const inGroup = await holder(person, scopeId("group", "G1706"));
  const inPublic = await holder(person, scopeId("channel", "Cpub1706"));

  assert.equal(await passes(inPrivate), 200);
  assert.equal(await passes(inGroup), 200);
  assert.equal(await passes(inPublic), 200);
  await directorySync({ C1706: [], Cpub1706: [] }, { G1706: [] });
  assert.equal(await passes(inPrivate), 403);
  assert.equal(await passes(inGroup), 403);
  assert.equal(await passes(inPublic), 200);
});

test("PRM-1707: a linked person passes where the linked account is listed, from the link until the account leaves the list or the link is removed", async () => {
  const [account, person, stranger] = ["p1707@example.com", "web1707", "s1707"];
  await people(account, person, stranger);
  const list = (ids: string[]) => directorySync({ C1707: ids }, { G1707: [account] });
  await list([account]);
  const inChannel = await holder(person, scopeId("channel", "C1707"));
  const inGroup = await holder(person, scopeId("group", "G1707"));
  const unrelated = await holder(stranger, scopeId("channel", "C1707"));

  assert.equal(await passes(inChannel), 403);
  await list([account, person]);
  assert.equal(await passes(inChannel), 200);
  await list([account]);
  assert.equal(await passes(inChannel), 403);
  await link(account, person);
  assert.equal(await passes(inChannel), 200);
  assert.equal(await passes(inGroup), 200);
  assert.equal(await passes(unrelated), 403);
  await list([account, stranger]);
  assert.equal(await passes(unrelated), 200);
  await list([]);
  assert.equal(await passes(inChannel), 403);
  assert.equal(await passes(inGroup), 200);
  await built.principalLinks.unlink(account);
  assert.equal(await passes(inGroup), 403);
});
