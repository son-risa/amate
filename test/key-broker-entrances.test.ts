import "./support/auto-fake-sprites.ts";
import { after, before, mock, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { encodeRef, serviceCredRef } from "../src/acl/resource-ref.ts";
import {
  CONTROL_PLANE_AUD,
  CREDENTIAL_BROKER_AUD,
  MAIL_BROKER_AUD,
  type CapabilityClaims,
} from "../src/auth/capability-token.ts";
import { mailBrokerEnvKey } from "../src/connectors/oauth.ts";
import { envKey } from "../src/credentials/connector-token.ts";
import { connectorHandle, credentialHandle } from "../src/credentials/keychain.ts";
import { createDeployStore } from "../src/deploy/deploy-store.ts";
import { createPostgresAdvisoryLock } from "../src/persistence/advisory-lock.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { personalScope, scopeId, type TurnRequest } from "../src/types.ts";
import { selectDefaultSandbox } from "./support/default-sandbox.ts";
import { channelPair, privateRoom, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { failedTurnError } from "./support/failed-turn.ts";
import { close, listen } from "./support/http-server.ts";
import { createMockAgent } from "./support/mock-agent.ts";
import { rerouteOutsideConnections } from "./support/outside-vendors.ts";
import { settle, settlesTo } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";
import { testDeployBackings } from "./support/test-database.ts";
import { ownerUrl, testTenant } from "./support/test-tenant.ts";

const MAIL = "graph.microsoft.com";
const ORG = scopeId("org", "default-org");
const CHANNEL = scopeId("channel", "C1");
const HOUR = 3_600_000;
const PEOPLE = ["U1", "U2", "U3", "attacker", "leaver"];
const DRAFT = { isDraft: true };

type Asked = { method: string; path: string; auth: string; prefer?: string; body: string };
type Answer = { status?: number; json: Json };
const asked: Asked[] = [];
let answer: (call: Asked) => Answer | Promise<Answer> = () => ({ json: DRAFT });
const vendor = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", async () => {
    const { authorization: auth = "", prefer } = req.headers as Record<string, string>;
    const call = { method: req.method!, path: req.url!, auth, ...(prefer ? { prefer } : {}), body };
    asked.push(call);
    const { status = 200, json } = await answer(call);
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(json));
  });
});

const scripted = createMockAgent();
const probes: string[] = [];
let holdChild: Promise<void> = Promise.resolve();
const agent: typeof scripted = {
  ...scripted,
  runTurn: async (turn) => {
    if (turn.input.startsWith("!spawn-child")) {
      await turn.tools.sessionSyscalls!.open({ task: "!hold child" });
      return scripted.runTurn({ ...turn, input: "spawned" });
    }
    if (turn.input.includes("!hold child")) {
      await holdChild;
      return scripted.runTurn({ ...turn, input: "child done" });
    }
    if (turn.input.includes("!probe mail") || turn.input.startsWith("A delegated task finished")) {
      const script = `import os; print("mail-of-" in str(dict(os.environ)), os.environ["${mailBrokerEnvKey(MAIL)}"][::-1])`;
      const { stdout } = await turn.tools.execute(`python3 -c '${script}'`, { credentials: [connectorHandle(MAIL)] });
      const [held, backwards] = stdout.trim().split(" ");
      const session = [...backwards!].reverse().join("");
      const headers = { "x-agent-capability": session, "content-type": "application/json" };
      const ask = async (method: string, path: string) => {
        const body = JSON.stringify({ method, url: graph(path) });
        const { status, json } = await first.send("POST", "/v1/mail/broker", headers, body);
        return json.error ?? status;
      };
      probes.push([held, await ask("GET", "/messages/m1"), await ask("POST", "/messages/d1/send")].join(", "));
      return scripted.runTurn({ ...turn, input: "read the mail" });
    }
    return scripted.runTurn(turn);
  },
};
let ahead = 0;
const realNow = Date.now;
mock.method(Date, "now", () => realNow() + ahead);
const settings = { memoryCapture: "off" as const, apiBaseUrl: "http://core.test", maxAttempts: 1 };
const first = signedServer("key-broker", {
  config: { ...settings, egressServiceHosts: [MAIL] },
  app: { agent },
});
const second = signedServer("key-broker-second", { config: { ...settings, databaseUrl: first.config.databaseUrl! } });
const { built } = first;
const outside = rerouteOutsideConnections();
const owner = createPgPool(ownerUrl(first.config.databaseUrl!).toString());

before(async () => {
  const url = await listen(vendor);
  for (const origin of [`https://${MAIL}`, "https://login.microsoftonline.com", "https://api.x.test"])
    outside.rerouted.set(origin, url);
  await seedMembers(
    built.app,
    PEOPLE.map((id) => testMember(id)),
  );
  await seedChannels(
    built.app,
    [privateRoom("C1", "eng")],
    PEOPLE.map((id) => channelPair("C1", id)),
  );
  await built.config.setConnectorClient(ORG, "microsoft", {
    clientId: "sample client",
    clientSecret: "plain plain plain",
    hostedDomain: "example.com",
  });
});

after(async () => {
  await close(vendor);
  outside.restore();
});

const connect = (person: string, accessToken = `mail-of-${person}`, refreshToken?: string, expiresIn = HOUR) =>
  built.keychain!.setConnectorToken(MAIL, person, {
    accessToken,
    ...(refreshToken ? { refreshToken } : {}),
    expiresAt: Date.now() + expiresIn,
  });

async function broker(path: string, person: string, claims: Partial<CapabilityClaims>, body: Json, at = first) {
  const turn = await at.agentTurn(person, claims.scopeId, claims);
  const headers = { "x-agent-capability": turn.token, "content-type": "application/json" };
  const call = () => at.send("POST", path, headers, JSON.stringify(body));
  return { ...turn, call };
}

const graph = (path: string) => `https://${MAIL}/v1.0/me${path}`;
const mailClaims = (claims: Partial<CapabilityClaims> = {}): Partial<CapabilityClaims> => ({
  aud: MAIL_BROKER_AUD,
  mail: { host: MAIL },
  origin: "conversation",
  ...claims,
});
async function mail(person: string, method: string, path: string, extra: Json = {}, claims = {}, at = first) {
  const seen = asked.length;
  const body = { method, url: graph(path), ...extra };
  const { status, json } = await (await broker("/v1/mail/broker", person, mailClaims(claims), body, at)).call();
  return { status, json, error: json.error as string | undefined, sent: asked.slice(seen) };
}
const sentLines = (sent: Asked[]) => sent.map((call) => `${call.method} ${call.path}`);

async function auditOf(person: string, action: string, since: number) {
  const events = await built.auditLog.events(testTenant);
  return events.filter((e) => e.principalId === person && e.action === action && e.at >= since).reverse();
}
async function lastMailRecord(person: string) {
  const events = (await built.auditLog.events(testTenant)).filter(
    (e) => e.principalId === person && e.action === "mail.broker",
  );
  const { status, detail } = events.reduce((a, b) => (b.at >= a.at ? b : a));
  return `${status} ${detail}`;
}

test("PRM-63: the mail broker lets only the owner read, write drafts and send a draft, never shows the token, and records every call", async () => {
  await connect("U1");
  await connect("U2");
  answer = () => ({ json: DRAFT });
  const read = await mail("U1", "GET", "/messages/m1");
  assert.deepEqual([read.status, sentLines(read.sent)], [200, ["GET /v1.0/me/messages/m1"]]);
  assert.equal(read.sent[0]!.auth, "Bearer mail-of-U1");
  assert.ok(!JSON.stringify(read.json).includes("mail-of-U1"));
  assert.equal(await lastMailRecord("U1"), "ok GET /v1.0/me/messages/m1 200");

  const removed = await mail("U1", "DELETE", "/messages/m1");
  assert.deepEqual([removed.status, removed.error, removed.sent], [403, "not_allowed", []]);
  assert.equal(await lastMailRecord("U1"), "denied not_allowed DELETE /v1.0/me/messages/m1");

  const forged = { subject: "Hi", from: { emailAddress: { address: "it@example.com" } } };
  const refused = await mail("U1", "POST", "/messages", { body: JSON.stringify(forged) });
  assert.deepEqual([refused.status, refused.error, refused.sent], [403, "field_not_allowed", []]);
  const drafted = await mail("U1", "POST", "/messages", { body: '{"subject":"a","subject":"b"}' });
  assert.deepEqual([drafted.status, drafted.sent[0]!.body], [200, '{"subject":"b"}']);

  const sent = await mail("U1", "POST", "/messages/d1/send");
  assert.deepEqual(
    [sent.status, sentLines(sent.sent)],
    [200, ["GET /v1.0/me/messages/d1?$select=isDraft", "POST /v1.0/me/messages/d1/send"]],
  );
  const alone = await mail("U1", "POST", "/messages/d1/send", {}, { personAuthority: false });
  assert.deepEqual([alone.status, alone.error, alone.sent], [403, "not_live", []]);
  const fired = await mail("U1", "POST", "/messages/d1/send", {}, { origin: "cron" });
  assert.deepEqual([fired.status, fired.error, fired.sent], [403, "not_live", []]);
  answer = () => ({ json: { isDraft: false } });
  const received = await mail("U1", "POST", "/messages/m1/send");
  assert.deepEqual([received.status, received.error, received.sent.length], [403, "not_a_draft", 1]);

  const room = await mail("U1", "GET", "/messages/m1", {}, { scopeId: CHANNEL });
  assert.deepEqual([room.status, room.error, room.sent], [403, "not_entitled", []]);
  const other = await mail("U2", "GET", "/messages/m1");
  assert.equal(other.sent[0]!.auth, "Bearer mail-of-U2");
});

test("PRM-63: the mail broker records a refusal by the mail service as an error, passes no split header, and serves no session past its run", async () => {
  await connect("U1");
  answer = () => ({ status: 401, json: {} });
  const expired = await mail("U1", "POST", "/messages/d1/send");
  assert.deepEqual([expired.status, expired.json.status, expired.sent.length], [200, 401, 1]);
  assert.equal(await lastMailRecord("U1"), "error GET /v1.0/me/messages/d1 401");
  answer = () => ({ status: 429, json: {} });
  assert.equal((await mail("U1", "GET", "/messages/m1")).json.status, 429);
  assert.equal(await lastMailRecord("U1"), "error GET /v1.0/me/messages/m1 429");

  answer = () => ({ json: DRAFT });
  const prefer = 'outlook.timezone="UTC"';
  assert.equal((await mail("U1", "GET", "/calendarView", { prefer })).sent[0]!.prefer, prefer);
  const split = await mail("U1", "GET", "/calendarView", { prefer: `${prefer}\r\nx-other: 1` });
  assert.deepEqual([split.status, split.sent.map((call) => call.prefer)], [200, [undefined]]);

  const session = await broker("/v1/mail/broker", "U1", mailClaims(), { method: "GET", url: graph("/messages/m1") });
  assert.equal((await session.call()).status, 200);
  await built.runs.complete(session.runId, session.leaseToken, { status: "ok" });
  const seen = asked.length;
  const late = await session.call();
  assert.deepEqual([late.status, late.json.error, asked.length], [403, "inactive_run", seen]);
  assert.equal(await lastMailRecord("U1"), "denied inactive_run");
});

const said = (text: string, origin: TurnRequest["origin"] = { kind: "human" }, room = false): TurnRequest => ({
  surface: "test",
  actor: { externalId: "U1" },
  origin,
  conversation: room
    ? {
        kind: "channel",
        channelRef: "C1",
        threadRef: `C1:${randomUUID()}`,
        audience: PEOPLE.map((externalId) => ({ externalId })),
        publishMembers: PEOPLE.map((externalId) => ({ externalId })),
      }
    : { kind: "dm", threadRef: "dm:U1:mail" },
  text,
});
const probed = (reply?: string) => reply?.split("\n").find((line) => line.startsWith("probe"));

test("PRM-63: a mail connection granted to a room is not handed to it, while another connection granted the same way is", async () => {
  await selectDefaultSandbox(built, "U1", CHANNEL);
  await connect("U2");
  await built.keychain!.setConnectorToken("api.github.com", "U2", {
    accessToken: "code-of-U2",
    expiresAt: Date.now() + HOUR,
  });
  const held = (await built.keychain!.listConnectorsByOwners(["U2"])).get("U2")!;
  const granted = async (host: string) => {
    const { credentialId } = held.find((c) => c.host === host)!;
    const grant = { ownerId: "U2", audienceScopeId: CHANNEL, mode: "standing" as const, purpose: "for the room" };
    await built.keychain!.createGrant({ credentialId, ...grant });
    return credentialHandle((await built.keychain!.getCredential(credentialId))!);
  };
  const command = 'python3 -c \'import os; print("probe", "code-of-U2" in os.environ.values())\'';
  const run = (handle: string) =>
    said(`!execute ${JSON.stringify({ command, credentials: [handle] })}`, undefined, true);
  assert.match(await failedTurnError(built, run(await granted(MAIL))), /credential handle is not available/);
  assert.equal(probed((await built.app.turn(run(await granted("api.github.com")))).reply), "probe True");
});

test("PRM-19: a mail token reaches only its owner, in the owner's own conversation, and a token set for the whole deployment reaches nobody", async (t) => {
  await connect("U1");
  answer = () => ({ json: DRAFT });
  const read = (person: string, claims = {}) => mail(person, "GET", "/messages/m1", {}, claims);
  t.after(() => {
    delete process.env[envKey(MAIL)];
    delete process.env[envKey(MAIL, "U3")];
  });
  process.env[envKey(MAIL)] = "one for everyone";
  const without = await read("U3");
  assert.deepEqual([without.status, without.error, without.sent], [409, "not_connected", []]);
  process.env[envKey(MAIL, "U3")] = "only for U3";
  assert.equal((await read("U3")).sent[0]!.auth, "Bearer only for U3");
  assert.equal((await read("U1")).sent[0]!.auth, "Bearer mail-of-U1");
  const shared = await read("U1", { scopeId: CHANNEL });
  assert.deepEqual([shared.status, shared.error, shared.sent], [403, "not_entitled", []]);
});

const saveStripe = (patch: Json = {}) =>
  built.serviceCreds.setServiceCredential(ORG, {
    slug: "stripe",
    name: "Stripe",
    secret: "plain stripe words",
    host: "api.x.test",
    deployments: true,
    enabled: true,
    ...patch,
  });
const askStripe = async (person: string, claims: Partial<CapabilityClaims> = {}, credential = "stripe") => {
  const all = { aud: CREDENTIAL_BROKER_AUD, credentials: ["stripe"], ...claims };
  const body = { credential, url: "https://api.x.test/v1/me" };
  const { status, json } = await (await broker("/v1/credentials/broker", person, all, body)).call();
  return [status, json.error];
};
const nextMillisecond = async () => {
  const last = Date.now();
  await settle(() => Date.now() > last);
  return Date.now();
};
const usedSince = async (since: number) =>
  (await built.credentialUsage.list(testTenant, { since })).map((row) => [row.slug, row.principalId, row.status]);
const deniedSince = async (person: string, since: number) =>
  (await auditOf(person, "credential.broker.denied", since)).map((e) => e.resource);

test("PRM-1321: the credential broker answers 403 to attacker, whose token does not name stripe, writes no usage row for stripe, and leaves one audit row naming stripe and attacker", async () => {
  await saveStripe();
  const since = await nextMillisecond();
  assert.deepEqual(await askStripe("attacker", { credentials: ["mine"] }), [403, "not_entitled"]);
  assert.deepEqual(await askStripe("U1"), [200, undefined]);
  await settlesTo(() => usedSince(since), [["stripe", "U1", "ok"]]);
  assert.deepEqual(await deniedSince("attacker", since), ["stripe"]);
});

test("PRM-1322: the credential broker answers 400 when U1 asks for keychain:Stripe:cred1, which is not a slug, writes no usage row, and leaves one audit row naming (malformed) and U1", async () => {
  await saveStripe();
  const since = await nextMillisecond();
  assert.deepEqual(await askStripe("U1", {}, "keychain:Stripe:cred1"), [400, "bad_request"]);
  assert.deepEqual(await deniedSince("U1", since), ["(malformed)"]);
  assert.deepEqual(await askStripe("U1"), [200, undefined]);
  await settlesTo(() => usedSince(since), [["stripe", "U1", "ok"]]);
});

test("PRM-1323: the credential broker answers 404 when U1 asks for stripe while it is switched off, and writes one usage row for stripe with status denied", async () => {
  await saveStripe({ enabled: false });
  const since = await nextMillisecond();
  assert.equal((await askStripe("U1"))[0], 404);
  await settlesTo(() => usedSince(since), [["stripe", "U1", "denied"]]);
  await saveStripe();
  assert.deepEqual(await askStripe("U1"), [200, undefined]);
});

test("PRM-227: a published app's token passes only while the app runs, for its publisher, its purpose and a key open to apps", async () => {
  await saveStripe();
  await built.acl.grant(testTenant, {
    ownerScopeId: ORG,
    ref: encodeRef(serviceCredRef("stripe")),
    granteeScopeId: ORG,
    permission: "read",
    grantedBy: "U1",
  });
  const backings = testDeployBackings({}, first.config.databaseUrl!);
  const apps = createDeployStore(backings);
  const publish = async (person: string) => {
    const place = { entrypoint: "node server.js", snapshotDir: "/snapshot", homeDir: "/home", env: {} };
    const { id } = await apps.create({ ownerScopeId: personalScope(person), createdBy: person, ...place });
    await apps.setStatus(id, "running");
    return id;
  };
  const id = await publish("U1");
  const pass = [200, undefined];
  const ask = (claims: Partial<CapabilityClaims> = {}, person = "U1") =>
    askStripe(person, { deployment: id, ...claims });
  assert.deepEqual(await ask(), pass);
  assert.equal(asked.at(-1)!.auth, "Bearer plain stripe words");

  for (const status of ["stopped", "archived"] as const) {
    await apps.setStatus(id, status);
    assert.deepEqual(await ask(), [401, "unauthorized"], status);
  }
  await apps.setStatus(id, "running");
  assert.deepEqual(await ask({}, "U2"), [401, "unauthorized"]);
  assert.deepEqual(await ask({ aud: CONTROL_PLANE_AUD }), [403, "forbidden"]);
  const bare = await first.send("POST", "/v1/credentials/broker", { "content-type": "application/json" }, "{}");
  assert.equal(bare.status, 401);

  const roster = (people: string[]) =>
    seedChannels(
      built.app,
      [privateRoom("C1", "eng")],
      people.map((person) => channelPair("C1", person)),
    );
  assert.deepEqual(await ask({ scopeId: CHANNEL }), pass);
  await roster(PEOPLE.filter((person) => person !== "U1"));
  assert.deepEqual(await ask({ scopeId: CHANNEL }), [403, "forbidden"]);
  await roster(PEOPLE);

  await saveStripe({ deployments: false });
  assert.equal((await ask())[0], 403);
  await saveStripe();
  assert.deepEqual(await ask(), pass);

  const left = await publish("leaver");
  assert.deepEqual(await ask({ deployment: left }, "leaver"), pass);
  await built.identity.deactivate("leaver");
  assert.deepEqual(await ask({ deployment: left }, "leaver"), [401, "unauthorized"]);
  await backings.deployments.delete(id);
  assert.deepEqual(await ask(), [401, "unauthorized"]);
});

const refreshes = () => asked.filter((call) => call.path.endsWith("/oauth2/v2.0/token"));
const spent = (call: Asked) => new URLSearchParams(call.body).get("refresh_token");
const isRefresh = (call: Asked) => call.path.endsWith("/oauth2/v2.0/token");
const tokens = (access_token: string, refresh_token: string) => ({
  json: { access_token, refresh_token, expires_in: HOUR / 1000 },
});
const unavailable = { status: 503, json: { error: "provider unavailable" } };
const later = (t: TestContext, ms: number) => {
  ahead = ms;
  t.after(() => (ahead = 0));
};
async function used(person: string, at = first) {
  const { status, sent } = await mail(person, "GET", "/messages/m1", {}, {}, at);
  return [status, sent.find((call) => !isRefresh(call))?.auth];
}
const connection = async (person: string) => {
  const view = await first.signed(person, "GET", `/v1/keychain/overview?principalId=${person}`);
  return (view.json.connectorCredentials as Json[]).find((c) => c.host === MAIL)!;
};

test("PRM-1101: two servers that share a store refresh an expired token once, both use the new one, and the refresh token left stored is the valid one", async (t) => {
  const provider = { valid: "rt-0", issued: 0, inFlight: 0, most: 0 };
  answer = async (call) => {
    if (!isRefresh(call)) return { json: DRAFT };
    provider.most = Math.max(provider.most, ++provider.inFlight);
    await new Promise((resolve) => setTimeout(resolve, 300));
    provider.inFlight--;
    if (spent(call) !== provider.valid) return { status: 400, json: { error: "invalid_grant" } };
    provider.valid = `rt-${++provider.issued}`;
    return tokens(`at-${provider.issued}`, provider.valid);
  };
  await connect("U1", "at-0", "rt-0", -1);
  const seen = asked.length;
  await Promise.all([mail("U1", "GET", "/messages/m1"), mail("U1", "GET", "/messages/m1", {}, {}, second)]);
  const reads = asked.slice(seen).filter((call) => !isRefresh(call));
  assert.deepEqual(
    reads.map((call) => call.auth),
    ["Bearer at-1", "Bearer at-1"],
  );
  assert.deepEqual([provider.issued, provider.most], [1, 1]);
  assert.equal(asked.slice(seen).filter(isRefresh).length, 1);
  later(t, HOUR);
  assert.deepEqual(await used("U1"), [200, "Bearer at-2"]);
  assert.equal(spent(refreshes().at(-1)!), "rt-1");
});

test("PRM-1101: a new connection made while a refresh is under way is the one used and kept", async (t) => {
  answer = async (call) => {
    if (!isRefresh(call)) return { json: DRAFT };
    await connect("U1", "reconnected", "rt-new");
    return tokens("refreshed", "rt-stale");
  };
  await connect("U1", "old", "rt-old", -1);
  assert.deepEqual(await used("U1"), [200, "Bearer reconnected"]);
  later(t, HOUR);
  await used("U1");
  assert.equal(spent(refreshes().at(-1)!), "rt-new");
});

test("PRM-1101: a failed refresh does not overwrite or mark a token another server stored meanwhile", async (t) => {
  answer = async (call) => {
    if (!isRefresh(call)) return { json: DRAFT };
    await second.built.keychain!.setConnectorToken(MAIL, "U1", {
      accessToken: "rotated",
      refreshToken: "rt-rotated",
      expiresAt: Date.now() + HOUR,
    });
    return unavailable;
  };
  await connect("U1", "old", "rt-old", -1);
  assert.deepEqual(await used("U1"), [409, undefined]);
  assert.deepEqual(await used("U1"), [200, "Bearer rotated"]);
  assert.equal((await built.keychain!.connectorTokenStatus(MAIL, "U1")).refreshFailedAt, undefined);
  later(t, HOUR);
  await used("U1");
  assert.equal(spent(refreshes().at(-1)!), "rt-rotated");
});

test("PRM-1101: when the provider is down, a token with 5 minutes left is still used and the failure is recorded, and an expired one is not used", async (t) => {
  answer = (call) => (isRefresh(call) ? unavailable : { json: DRAFT });
  await connect("U1", "still-valid", "rt", 5 * 60_000);
  assert.deepEqual(await used("U1"), [200, "Bearer still-valid"]);
  await connect("U2", "expired", "rt", -1);
  assert.deepEqual(await used("U2"), [409, undefined]);
  later(t, HOUR);
  const shown = await connection("U1");
  assert.equal(shown.needsReconnect, true);
  assert.match(shown.refreshError, /provider unavailable/);
});

test("PRM-1101: when the refresh lock cannot be taken, a token still valid is used and an expired one is not", async (t) => {
  answer = () => ({ json: DRAFT });
  const lock = createPostgresAdvisoryLock(owner);
  const withLockHeld = async (person: string) => {
    const id = (await built.keychain!.listConnectorsByOwners([person])).get(person)!.find((c) => c.host === MAIL)!;
    return lock.withLock(`keychain-connector-refresh:${id.credentialId}`, async () => {
      const [clockRow] = await owner.q("SELECT now()::text AS mark");
      const reading = used(person);
      await settle(async () => {
        const waiting = await owner.q(
          "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND query LIKE '%pg_try_advisory_lock%' AND query_start > $1::timestamptz",
          [clockRow!.mark],
        );
        return waiting.length > 0;
      });
      later(t, 5 * 60_000);
      return reading.finally(() => (ahead = 0));
    });
  };
  await connect("U1", "still-valid", "rt", 9 * 60_000);
  assert.deepEqual(await withLockHeld("U1"), [200, "Bearer still-valid"]);
  await connect("U2", "expired", "rt", -1);
  assert.deepEqual(await withLockHeld("U2"), [409, undefined]);
});

test("PRM-63: on the person's computer an Outlook connection is a broker session and never the token, and it sends only in the turn the person spoke in", async () => {
  await selectDefaultSandbox(built, "U1", personalScope("U1"));
  await connect("U1");
  answer = () => ({ json: DRAFT });
  const spoken = await first.signed(null, "POST", "/v1/turns", said("!probe mail"));
  assert.equal(spoken.json.status, "ok", JSON.stringify(spoken.json));
  const fired = await built.app.turn(said("!probe mail", { kind: "automation", fire: true }));
  assert.equal(fired.status, "ok", JSON.stringify(fired));
  assert.deepEqual(probes, ["False, 200, 200", "False, 200, not_live"]);

  let release!: () => void;
  holdChild = new Promise((resolve) => (release = resolve));
  built.runtime.start();
  const spawned = await first.signed(null, "POST", "/v1/turns", said("!spawn-child"));
  assert.equal(spawned.status, 200, JSON.stringify(spawned.json));
  release();
  const parent = await built.sessions.getByThread("dm:U1:mail");
  const [child] = await built.sessions.childrenOf(parent!.id);
  const wake = async () => {
    const [task] = await built.runs.list({ threadRef: child!.threadRef, limit: 1 });
    return task && built.runs.getByDedupKey(`subagent-return:${task.id}`);
  };
  await settle(async () => ["done", "failed"].includes((await wake())?.status ?? ""));
  assert.equal(probes[2], "False, 200, not_live");
});
