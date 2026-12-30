import { before, mock, test } from "node:test";
import assert from "node:assert/strict";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { scopeId, type Destination } from "../src/types.ts";
import type { CapabilityClaims } from "../src/auth/capability-token.ts";
import { channelPair, privateRoom, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { settle } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";
import { ownerUrl } from "./support/test-tenant.ts";

const CHANNEL = scopeId("channel", "C1");
const PEOPLE = ["alice", "bob", "mallory"];
let ahead = 0;
const realNow = Date.now;
mock.method(Date, "now", () => realNow() + ahead);
const { built, config, signed, send, agentTurn } = signedServer("key-ask", { app: { canClaimRuns: () => false } });
const owner = createPgPool(ownerUrl(config.databaseUrl!).toString());

const roster = (people: string[]) =>
  seedChannels(
    built.app,
    [privateRoom("C1", "reports")],
    people.map((person) => channelPair("C1", person)),
  );

before(async () => {
  await seedMembers(
    built.app,
    PEOPLE.map((id) => testMember(id)),
  );
  await roster(PEOPLE);
});

let saved = 0;
async function asked(claims: Partial<CapabilityClaims> = {}, extra: Json = {}, title?: string) {
  const service = `service-${++saved}`;
  const { id } = await built.keychain!.save({ ownerId: "alice", service, secret: "plain words", envKey: "PLAIN" });
  const turn = await agentTurn("bob", CHANNEL, claims);
  if (title) await built.sessions.updateTitle(turn.sessionId, title);
  const headers = { "x-agent-capability": turn.token, "content-type": "application/json" };
  const body = JSON.stringify({ credential: id, purpose: "read the report", ...extra });
  const { status, json } = await send("POST", "/v1/keychain/asks", headers, body);
  assert.equal(status, 200, JSON.stringify(json));
  assert.equal(json.ask.status, "pending");
  return { ask: json.ask as Json, credential: id, sessionId: turn.sessionId };
}

async function decide(person: string, ask: Json, decision: "once" | "standing" | "deny", as = person) {
  const { status, json } = await signed(person, "POST", `/v1/keychain/approvals/${ask.id}`, {
    principalId: as,
    decision,
  });
  return { status, json, state: json.ask?.status };
}

const overview = async () => (await signed("alice", "GET", "/v1/keychain/overview?principalId=alice")).json;
const grantsOf = async (credential: string) =>
  ((await overview()).grants as Json[])
    .filter((grant) => grant.credentialId === credential)
    .map((grant) => [grant.mode, grant.audienceScopeId, grant.status]);
const waiting = async (ask: Json) => ((await overview()).asks as Json[]).some((open) => open.id === ask.id);

test("PRM-112: only the owner approves or declines a request that uses a key", async () => {
  const { ask, credential } = await asked();
  for (const [person, decision, as] of [
    ["bob", "standing", "bob"],
    ["bob", "standing", "alice"],
    ["mallory", "deny", "mallory"],
    ["mallory", "deny", "alice"],
  ] as const) {
    assert.equal((await decide(person, ask, decision, as)).status, 403, `${person} as ${as}`);
    assert.deepEqual([await waiting(ask), await grantsOf(credential)], [true, []], person);
  }
  const approved = await decide("alice", ask, "standing");
  assert.deepEqual([approved.status, approved.state], [200, "approved"]);
  assert.deepEqual(await grantsOf(credential), [["standing", CHANNEL, "active"]]);

  const other = await asked();
  const declined = await decide("alice", other.ask, "deny");
  assert.deepEqual([declined.status, declined.state], [200, "declined"]);
  assert.deepEqual([await waiting(other.ask), await grantsOf(other.credential)], [false, []]);
});

async function decidedTogether(table: string, first: "standing" | "deny", second: "standing" | "deny") {
  const { ask, credential } = await asked();
  const seen = async (condition: string, since: string) => {
    const rows = await owner.q(
      `SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND query_start > $1::timestamptz AND ${condition}`,
      [since],
    );
    return rows.length > 0;
  };
  const now = async () => (await owner.q("SELECT clock_timestamp()::text AS at"))[0]!.at as string;
  const blocker = await (await owner.sessionPool()).connect();
  try {
    await blocker.query("BEGIN");
    await blocker.query(`LOCK TABLE ${table} IN SHARE ROW EXCLUSIVE MODE`);
    const start = await now();
    const earlier = decide("alice", ask, first);
    await settle(() => seen("wait_event_type = 'Lock'", start));
    const middle = await now();
    const later = decide("alice", ask, second);
    await settle(() => seen("query LIKE '%pg_try_advisory_lock%'", middle));
    await blocker.query("COMMIT");
    const states = [(await earlier).state, (await later).state];
    const again = await decide("alice", ask, first);
    return { states: [...states, again.state], grants: await grantsOf(credential) };
  } finally {
    await blocker.query("ROLLBACK");
    blocker.release();
  }
}

test("PRM-112: two decisions on one request made at the same moment leave only the first", async () => {
  assert.deepEqual(await decidedTogether("keychain_asks", "deny", "standing"), {
    states: ["declined", "declined", "declined"],
    grants: [],
  });
  assert.deepEqual(await decidedTogether("keychain_grants", "standing", "deny"), {
    states: ["approved", "approved", "approved"],
    grants: [["standing", CHANNEL, "active"]],
  });
});

test("PRM-114: an approval card gives nothing to a person who is not the owner, once a person was removed, or past the deadline", async (t) => {
  const { ask, credential } = await asked();
  for (const person of ["mallory", "bob"]) assert.equal((await decide(person, ask, "standing")).status, 403);
  for (const gone of ["bob", "alice"]) {
    await roster(PEOPLE.filter((person) => person !== gone));
    const refused = await decide("alice", ask, "standing");
    assert.deepEqual([refused.status, await grantsOf(credential)], [403, []], gone);
    await roster(PEOPLE);
  }
  const allowed = await decide("alice", ask, "standing");
  assert.deepEqual([allowed.status, allowed.state], [200, "approved"]);
  const settled = await decide("mallory", ask, "standing");
  assert.deepEqual([settled.status, settled.json.ask], [403, undefined]);

  const old = await asked();
  t.after(() => (ahead = 0));
  ahead = 25 * 3_600_000;
  const late = await decide("alice", old.ask, "standing");
  assert.deepEqual([late.state, await grantsOf(old.credential)], ["expired", []]);
});

test("PRM-114: on an approval card, one time gives one use and refuse gives nothing", async () => {
  const one = await asked();
  const once = await decide("alice", one.ask, "once");
  assert.deepEqual([once.state, once.json.mode], ["approved", "once"]);
  assert.deepEqual(await grantsOf(one.credential), [["once", CHANNEL, "active"]]);
  const none = await asked();
  assert.equal((await decide("alice", none.ask, "deny")).state, "declined");
  assert.deepEqual(await grantsOf(none.credential), []);
});

test("PRM-115: an approval card reaches the owner, and the place the request came from only when that is the same Slack channel", async () => {
  const cards = async (destination: Destination) => {
    const { ask } = await asked({ destination });
    const all = [...(await built.deliveries.pending("slack")), ...(await built.deliveries.pending("principal"))];
    return all
      .filter((d) => d.destination.keychainAskId === ask.id)
      .map((d) => `${d.destination.type} ${d.destination.target}`);
  };
  const slack = (channel: string): Destination => ({
    type: "slack",
    target: channel,
    audienceScopeId: scopeId("channel", channel),
  });
  assert.deepEqual(await cards(slack("C1")), ["slack C1"]);
  assert.deepEqual(await cards(slack("C9")), ["principal alice"]);
  assert.deepEqual(await cards({ type: "web", target: "web:bob" }), ["principal alice"]);
  assert.deepEqual(await cards({ type: "principal", target: "mallory" }), ["principal alice"]);
});

test("PRM-115: an approval card names a conversation by its title only to an owner who may see it", async () => {
  const shown = async (title: string, mayRead: boolean) => {
    const { ask, sessionId } = await asked({}, {}, title);
    const card = (await built.deliveries.pending("principal")).find((d) => d.destination.keychainAskId === ask.id);
    assert.ok(card);
    assert.ok(!JSON.stringify(card).includes("Quiet plan"));
    if (mayRead) await built.sessions.addParticipant(sessionId, "alice");
    return (await decide("alice", ask, "deny")).json.conversation;
  };
  assert.equal(await shown("Quiet plan", false), "reports");
  assert.equal(await shown("Open plan", true), "Open plan");
});
