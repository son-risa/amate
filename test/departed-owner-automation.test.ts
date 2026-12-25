import "./support/auto-fake-sprites.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { ApnsClient, type Notification } from "apns2";
import { createInsecureTestServer } from "../src/api/server.ts";
import { ensureDefaultInboxLoops } from "../src/loops/inbox-loop.ts";
import { personalScope, scopeId, type ScopeId } from "../src/types.ts";
import { errMessage } from "../src/util/errors.ts";
import type { Agent } from "../src/agent/agent.ts";
import type { Config } from "../src/config.ts";
import type { Core } from "../src/wiring.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { createMockAgent } from "./support/mock-agent.ts";
import { testConfig } from "./support/test-config.ts";

const SECRET_LINE = "Please wire the escrow by Friday, account 4711-CONFIDENTIAL";

const realFetch = globalThis.fetch;
const outbound: { call: string; token: string | null }[] = [];
globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "127.0.0.1" || url.hostname === "localhost") return realFetch(input, init);
  const auth = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get(
    "authorization",
  );
  const token = auth?.replace(/^Bearer /, "") ?? null;
  const path = url.pathname.replace("/gmail/v1/users/me/", "");
  outbound.push({ call: `${init?.method ?? "GET"} ${path}`, token });
  if (url.hostname !== "gmail.googleapis.com") throw new Error(`outbound call blocked in test: ${url.href}`);
  const mail = {
    id: "M1",
    threadId: "T1",
    internalDate: String(Date.now() - 60_000),
    labelIds: ["INBOX"],
    snippet: SECRET_LINE,
    payload: {
      mimeType: "text/plain",
      headers: [
        { name: "From", value: "Vendor <vendor@partner.example>" },
        { name: "Subject", value: "Escrow" },
      ],
      body: { data: Buffer.from(SECRET_LINE).toString("base64url") },
    },
  };
  if (path === "profile") return Response.json({ emailAddress: token?.replace(/^ya29\./, ""), historyId: "100" });
  if (path === "threads") return Response.json({ threads: [{ id: "T1" }] });
  if (path === "threads/T1") return Response.json({ messages: [mail] });
  if (path === "watch") return Response.json({ historyId: "100", expiration: String(Date.now() + 7 * 86_400_000) });
  if (path === "history")
    return Response.json({ historyId: "101", history: [{ messagesAdded: [{ message: { id: "M1" } }] }] });
  if (path === "messages/M1") return Response.json(mail);
  throw new Error(`unexpected gmail path ${path}`);
};

const pushed: Notification[] = [];
ApnsClient.prototype.send = async function (notification: Notification) {
  pushed.push(notification);
  return { notification, statusCode: 200, headers: {} };
};

const verdictPrompts: string[] = [];
const verdictSystems: string[] = [];
const turns: string[] = [];
function recordingAgent(): Agent {
  const mock = createMockAgent();
  return {
    ...mock,
    runTurn: (input) => {
      turns.push(input.input);
      return mock.runTurn(input);
    },
    oneShot: async (system, prompt, ...rest) => {
      if (system.includes("needs_reply")) {
        verdictPrompts.push(prompt);
        verdictSystems.push(system);
        return JSON.stringify({ state: "noise", reason: "test verdict", waiting_ts: null });
      }
      return mock.oneShot!(system, prompt, ...rest);
    },
  };
}

async function until(done: () => boolean | Promise<boolean>): Promise<void> {
  for (let tries = 0; !(await done()) && tries < 100; tries++) await new Promise((r) => setTimeout(r, 50));
}

const gmailPush: Partial<Config> = {
  gmailPubSub: {
    topic: "projects/p/topics/t",
    audience: "https://qm.test/v1/loop-ingress/gmail",
    serviceAccount: "push@p.iam.example",
  },
};

async function world(overrides: Partial<Config> = {}) {
  const built = buildApp(testConfig({ adminGrants: "admin-alice:org_admin,owner-pat:owner", ...overrides }), {
    agent: recordingAgent(),
  });
  const server = createInsecureTestServer(built.app, testCore(built));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (method: string, path: string, body: unknown = {}, adminActor?: string) =>
    realFetch(`${base}${path}`, {
      method,
      headers: { "content-type": "application/json", ...(adminActor ? { "x-admin-actor": adminActor } : {}) },
      body: JSON.stringify(body),
    });
  const deactivate = async (owner: string) =>
    assert.equal((await call("POST", `/v1/principals/${encodeURIComponent(owner)}/deactivate`)).status, 200);
  const offboard = async (owner: string, adminActor: string) => {
    const off = await call(
      "POST",
      `/v1/admin/users/${encodeURIComponent(owner)}/offboard`,
      { apply: true },
      adminActor,
    );
    assert.equal(off.status, 200, await off.clone().text());
    return ((await off.json()) as { changes: { kind: string; action: string; result: string }[] }).changes.map(
      (c) => `${c.kind}:${c.action}:${c.result}`,
    );
  };
  return { built, call, deactivate, offboard, close: () => new Promise<void>((r) => server.close(() => r())) };
}

type World = Awaited<ReturnType<typeof world>>;

async function connectGmail(w: World, owner: string, ttlMs = 3_600_000) {
  const token = `ya29.${owner}`;
  await w.built.featureFlags.setEnabled("inbox_loops", scopeId("personal", owner), true, "test");
  await w.built.keychain!.setConnectorToken(
    "gmail.googleapis.com",
    owner,
    { accessToken: token, expiresAt: Date.now() + ttlMs },
    "personal",
  );
  const loop = (await ensureDefaultInboxLoops(w.built.loops.store, owner)).find((l) => l.sources?.includes("gmail"))!;
  return { token, loop, gmail: () => outbound.filter((c) => c.token === token).map((c) => c.call) };
}

async function syncCron(w: World, owner: string, loopId: string) {
  const sync = await w.call("POST", `/v1/loops/inbox/sync-cron?principalId=${encodeURIComponent(owner)}`, { loopId });
  assert.equal(sync.status, 200, await sync.clone().text());
  return ((await sync.json()) as { syncCron: { id: string } }).syncCron.id;
}

async function scheduledInboxFire(owner: string, before: (w: World) => Promise<void>) {
  const w = await world();
  try {
    const { loop, gmail } = await connectGmail(w, owner);
    const cronId = await syncCron(w, owner, loop.id);
    await before(w);
    verdictPrompts.length = 0;
    await w.built.scheduler.tick(Date.now() + 16 * 60_000);
    await until(async () => (await w.built.crons.listFires(cronId)).runs.some((r) => r.status !== "running"));
    const items = await w.built.loops.items.byLoop(loop.id);
    return {
      loopState: (await w.built.loops.store.get(loop.id))?.state,
      gmail: gmail(),
      model: verdictPrompts.filter((p) => p.includes(SECRET_LINE)).length,
      ledger: items.filter((i) => JSON.stringify(i).includes(SECRET_LINE)).length,
    };
  } finally {
    await w.close();
  }
}

test("a deactivated owner's inbox loop no longer reads their Gmail on its scheduled fire", async () => {
  const owner = "dana@example.com";
  const o = await scheduledInboxFire(owner, (w) => w.deactivate(owner));
  assert.deepEqual({ gmail: o.gmail, model: o.model, ledger: o.ledger }, { gmail: [], model: 0, ledger: 0 });
  assert.equal(o.loopState, "enabled");
});

test("an active owner's inbox loop reads their Gmail on its scheduled fire and records the mail", async () => {
  const o = await scheduledInboxFire("erin@example.com", async () => {});
  assert.ok(o.gmail.some((call) => call.startsWith("GET threads/T1")));
  assert.deepEqual({ model: o.model, ledger: o.ledger }, { model: 1, ledger: 1 });
});

async function firedByHand(owner: string, deactivate: boolean) {
  const w = await world();
  try {
    const { loop, gmail } = await connectGmail(w, owner);
    if (deactivate) await w.deactivate(owner);
    const res = await w.call("POST", `/v1/loops/${loop.id}/fire?principalId=admin-alice`);
    assert.equal(res.status, 200, await res.clone().text());
    await until(() => gmail().some((call) => call.startsWith("GET threads/T1")));
    return gmail();
  } finally {
    await w.close();
  }
}

test("an admin firing a deactivated owner's inbox loop by hand does not read the owner's Gmail", async () => {
  assert.deepEqual(await firedByHand("fay@example.com", true), []);
  assert.ok((await firedByHand("gail@example.com", false)).some((call) => call.startsWith("GET threads/T1")));
});

test("an admin's refused hand fire of a deactivated owner's loop leaves the refusal in the log", async (t) => {
  const logged: string[] = [];
  t.mock.method(console, "error", (...args: unknown[]) => void logged.push(args.map(String).join(" ")));
  await firedByHand("fay@example.com", true);
  await until(() => logged.some((line) => line.includes("manual fire")));
  assert.ok(
    logged.some((line) => /manual fire of \S+ refused: owner is no longer an internal principal/.test(line)),
    logged.join("\n"),
  );
});

async function plainCronTurns(owner: string, deactivate: boolean) {
  const w = await world();
  try {
    const cron = await w.built.app.createCron({
      ownerScopeId: personalScope(owner),
      owner,
      createdBy: owner,
      title: "Daily digest",
      schedule: { everyMs: 15 * 60_000 },
      action: `summarize the day for ${owner}`,
    });
    if (deactivate) await w.deactivate(owner);
    await w.built.scheduler.tick(Date.now() + 16 * 60_000);
    await until(async () => (await w.built.crons.listFires(cron.id)).runs.some((r) => r.status !== "running"));
    return turns.filter((text) => text.includes(`summarize the day for ${owner}`)).length;
  } finally {
    await w.close();
  }
}

test("a plain cron of a deactivated owner runs no turn, and the same cron of an active owner runs one", async () => {
  assert.equal(await plainCronTurns("fred@example.com", true), 0);
  assert.equal(await plainCronTurns("gina@example.com", false), 1);
});

type Step = "offboard" | "delete loop" | "deactivate only" | "disable source" | "nothing";

async function gmailIngestionADayAfter(owner: string, step: Step) {
  const w = await world(gmailPush);
  const realNow = Date.now;
  try {
    const { loop, gmail } = await connectGmail(w, owner, 30 * 86_400_000);
    const source = await w.built.loopIngress.create(loop, { kind: "gmail" });
    assert.equal(source.gmail?.email, owner);
    if (step === "offboard") await w.offboard(owner, "admin-alice@default-org");
    if (step === "deactivate only") await w.deactivate(owner);
    if (step === "delete loop") {
      const del = await w.call("DELETE", `/v1/loops/${loop.id}?principalId=${encodeURIComponent(owner)}`);
      assert.equal(del.status, 200, await del.clone().text());
    }
    if (step === "disable source") await w.built.loopIngress.setEnabled(loop.id, source.id, false);
    const before = gmail().length;
    Date.now = () => realNow() + 25 * 3_600_000;
    await w.built.loopIngress.maintain();
    Date.now = realNow;
    const items = await w.built.loops.items.byLoop(loop.id);
    return {
      loopState: (await w.built.loops.store.get(loop.id))?.state ?? "deleted",
      sources: (await w.built.loopIngress.list(loop.id)).map((s) => `${s.kind}:${s.enabled ? "enabled" : "disabled"}`),
      gmail: gmail().slice(before),
      ledger: items.filter((i) => JSON.stringify(i).includes(SECRET_LINE)).length,
    };
  } finally {
    Date.now = realNow;
    await w.close();
  }
}

test("a day after an org admin offboards the owner, Gmail ingestion makes no call with their token", async () => {
  const o = await gmailIngestionADayAfter("hana@example.com", "offboard");
  assert.equal(o.loopState, "paused");
  assert.deepEqual(o.gmail, []);
});

test("a day after the owner deletes the loop, Gmail ingestion makes no call and its source is switched off", async () => {
  const o = await gmailIngestionADayAfter("ivan@example.com", "delete loop");
  assert.equal(o.loopState, "deleted");
  assert.deepEqual(o.gmail, []);
  assert.deepEqual(o.sources, ["gmail:disabled"]);
});

test("a day after the owner is deactivated, Gmail ingestion neither calls Gmail nor records mail", async () => {
  const o = await gmailIngestionADayAfter("judy@example.com", "deactivate only");
  assert.deepEqual({ gmail: o.gmail, ledger: o.ledger }, { gmail: [], ledger: 0 });
});

test("a disabled ingestion source makes no Gmail call a day later", async () => {
  const o = await gmailIngestionADayAfter("kent@example.com", "disable source");
  assert.deepEqual(o.gmail, []);
});

test("an enabled source of an active owner renews its watch and imports mail a day later", async () => {
  const o = await gmailIngestionADayAfter("lena@example.com", "nothing");
  assert.ok(o.gmail.includes("POST watch"));
  assert.equal(o.ledger, 1);
});

test("a loop paused for a day renews no watch, and once enabled again renews it and imports the mail", async () => {
  const owner = "mona@example.com";
  const w = await world(gmailPush);
  const realNow = Date.now;
  try {
    const { loop, gmail } = await connectGmail(w, owner, 30 * 86_400_000);
    await w.built.loopIngress.create(loop, { kind: "gmail" });
    await w.built.loops.store.setState(loop.id, "paused");
    const created = gmail().length;
    Date.now = () => realNow() + 25 * 3_600_000;
    await w.built.loopIngress.maintain();
    Date.now = realNow;
    assert.deepEqual(gmail().slice(created), []);
    await w.built.loops.store.setState(loop.id, "enabled");
    Date.now = () => realNow() + 26 * 3_600_000;
    await w.built.loopIngress.maintain();
    Date.now = realNow;
    assert.ok(gmail().slice(created).includes("POST watch"));
    const items = await w.built.loops.items.byLoop(loop.id);
    assert.equal(items.filter((i) => JSON.stringify(i).includes(SECRET_LINE)).length, 1);
  } finally {
    Date.now = realNow;
    await w.close();
  }
});

async function offboardedBy(adminActor: string, owner: string) {
  const w = await world();
  try {
    const { token, loop, gmail } = await connectGmail(w, owner);
    const grant = (await w.built.keychain!.grantConnectorToScope({
      host: "gmail.googleapis.com",
      principalId: owner,
      accountType: "personal",
      audienceScopeId: "channel:C-shared" as ScopeId,
      purpose: "shared mailbox triage",
    }))!;
    const cronId = await syncCron(w, owner, loop.id);
    const changes = await w.offboard(owner, adminActor);
    verdictPrompts.length = 0;
    await w.built.scheduler.tick(Date.now() + 16 * 60_000);
    await until(async () => (await w.built.crons.listFires(cronId)).runs.some((r) => r.status !== "running"));
    let grantUse: string;
    try {
      const prepared = await w.built.keychain!.prepareMaterialize(grant.id, "channel:C-shared" as ScopeId, "colleague");
      grantUse = JSON.stringify(prepared.materialized).includes(token) ? "owner token handed out" : "no token";
    } catch (error) {
      grantUse = `refused: ${errMessage(error)}`;
    }
    return {
      changes,
      loop: (await w.built.loops.store.get(loop.id))?.state,
      gmail: gmail(),
      model: verdictPrompts.filter((p) => p.includes(SECRET_LINE)).length,
      grant: (await w.built.keychain!.getGrant(grant.id))?.status,
      grantUse,
    };
  } finally {
    await w.close();
  }
}

test("after an owner-role admin offboards a person, their inbox loop reads no Gmail and their key grant is refused", async () => {
  const o = await offboardedBy("owner-pat@default-org", "nora@example.com");
  assert.deepEqual({ gmail: o.gmail, model: o.model }, { gmail: [], model: 0 });
  assert.match(o.grantUse, /^refused/);
});

test("after an org admin offboards a person, the loop is paused, Gmail is not read, and the grant is revoked", async () => {
  const o = await offboardedBy("admin-alice@default-org", "olga@example.com");
  assert.deepEqual(
    { loop: o.loop, gmail: o.gmail, model: o.model, grant: o.grant },
    { loop: "paused", gmail: [], model: 0, grant: "revoked" },
  );
  assert.match(o.grantUse, /^refused/);
  assert.ok(o.changes.includes("keychain_grant:revoke:done"), o.changes.join(", "));
});

const bobPhone = { token: "bob-phone", topic: "org.example.qm", environment: "production" } as const;
const apnsConfig = { apns: { keyId: "K", teamId: "T", privateKey: "unused" } };

async function offboardBob(core: Core) {
  const server = createInsecureTestServer(core.app, core);
  server.listen(0);
  try {
    const res = await realFetch(
      `http://localhost:${(server.address() as AddressInfo).port}/v1/admin/users/bob@example.com/offboard`,
      {
        method: "POST",
        headers: { "x-admin-actor": "admin-alice@default-org", "content-type": "application/json" },
        body: JSON.stringify({ apply: true }),
      },
    );
    assert.equal(res.status, 200);
    return ((await res.json()) as { changes: { kind: string; action: string; result: string }[] }).changes.map(
      ({ kind, action, result }) => `${kind}:${action}:${result}`,
    );
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

async function pushedTokensAfterOffboard(alreadyDeactivated: boolean) {
  pushed.length = 0;
  const built = buildApp(testConfig(apnsConfig));
  await built.apns!.register("bob@example.com", bobPhone);
  if (alreadyDeactivated) await built.identity.deactivate("bob@example.com");
  await offboardBob(testCore(built));
  await built.apns!.send([
    { principalId: "bob@example.com", threadRef: "web:x", notice: { sessionId: "s", title: "t", body: "b" } },
  ]);
  return pushed.map((n) => n.deviceToken);
}

test("offboarding a person removes their registered iPhones, so a later push reaches none", async () => {
  assert.deepEqual(await pushedTokensAfterOffboard(false), []);
});

test("offboarding a person who was already deactivated by hand still removes their registered iPhones", async () => {
  assert.deepEqual(await pushedTokensAfterOffboard(true), []);
});

test("a registered iPhone that no offboarding touched is still pushed", async () => {
  pushed.length = 0;
  const built = buildApp(testConfig(apnsConfig));
  await built.apns!.register("bob@example.com", bobPhone);
  await built.apns!.send([
    { principalId: "bob@example.com", threadRef: "web:x", notice: { sessionId: "s", title: "t", body: "b" } },
  ]);
  assert.deepEqual(
    pushed.map((n) => n.deviceToken),
    ["bob-phone"],
  );
});

test("when removing the iPhones fails, offboarding still revokes the person's broker sessions", async () => {
  const built = buildApp(testConfig(apnsConfig));
  const revoked: string[] = [];
  const changes = await offboardBob({
    ...testCore(built),
    apns: {
      ...built.apns!,
      forget: async () => {
        throw new Error("device store is down");
      },
    },
    brokerSessions: {
      ...built.brokerSessions!,
      revoke: async (email) => {
        revoked.push(email);
      },
    },
  });
  assert.deepEqual(revoked, ["bob@example.com"]);
  assert.deepEqual(changes, ["principal:deactivate:done", "push_devices:forget:failed"]);
});

const SHARED = "channel:C-shared" as ScopeId;

async function keysOf(holder: string, change: (w: World) => Promise<void>) {
  const w = await world();
  try {
    const keychain = w.built.keychain!;
    const token = `ya29.${holder}`;
    await keychain.setConnectorToken(
      "gmail.googleapis.com",
      holder,
      { accessToken: token, expiresAt: Date.now() + 3_600_000 },
      "personal",
    );
    const grant = (await keychain.grantConnectorToScope({
      host: "gmail.googleapis.com",
      principalId: holder,
      accountType: "personal",
      audienceScopeId: SHARED,
      purpose: "shared mailbox triage",
    }))!;
    const envKey = await keychain.save({
      ownerId: holder,
      service: "github",
      secret: `ghp_${holder}`,
      envKey: "GITHUB_TOKEN",
      accountLabel: holder,
    });
    const keyGrant = await keychain.createGrant({
      credentialId: envKey.id,
      ownerId: holder,
      audienceScopeId: SHARED,
      mode: "standing",
      purpose: "shared repo",
    });
    const composio = await keychain.save({
      ownerId: holder,
      service: "composio",
      secret: `ck_${holder}`,
      envKey: "COMPOSIO_API_KEY",
      accountLabel: holder,
    });
    await change(w);
    let byId: string;
    try {
      const own = await keychain.materializeOwnById(holder, envKey.id, scopeId("personal", holder));
      byId = JSON.stringify(own).includes(`ghp_${holder}`) ? "own key handed out" : "no key";
    } catch (error) {
      byId = `refused: ${errMessage(error)}`;
    }
    let grantUse: string;
    try {
      const prepared = await keychain.prepareMaterialize(grant.id, SHARED, "colleague");
      grantUse = JSON.stringify(prepared.materialized).includes(token) ? "owner token handed out" : "no token";
    } catch (error) {
      grantUse = `refused: ${errMessage(error)}`;
    }
    const handedOut = await Promise.all(
      [grant, keyGrant].map(({ id }) =>
        keychain.prepareMaterialize(id, SHARED, "colleague").then(
          ({ materialized }) => (materialized.kind === "env" ? materialized.env.map((e) => e.value) : []),
          () => [],
        ),
      ),
    );
    return {
      grantUse,
      accessToken: await keychain.connectorAccessToken("gmail.googleapis.com", holder, "personal"),
      derived: (await keychain.connectorDerivedAuth("gmail.googleapis.com", holder, "personal"))?.accessToken ?? null,
      standing: handedOut.flat().sort(),
      ownSecret: await keychain.readOwnSecret(holder, envKey.id),
      composio: await keychain.composioKey(holder, composio.id),
      byId,
    };
  } finally {
    await w.close();
  }
}

const nothingHandedOut = { accessToken: null, derived: null, standing: [], ownSecret: null, composio: null };

function externalMember(email: string, expiresAt: number) {
  return { email, role: "member" as const, expiresAt, invitedBy: "admin-alice", createdAt: 0, updatedAt: 0 };
}

test("once a person is deactivated without an offboard, none of their keys are handed out", async () => {
  const o = await keysOf("pia@example.com", (w) => w.built.identity.deactivate("pia@example.com"));
  assert.match(o.grantUse, /^refused/);
  assert.match(o.byId, /^refused/);
  assert.deepEqual(
    {
      accessToken: o.accessToken,
      derived: o.derived,
      standing: o.standing,
      ownSecret: o.ownSecret,
      composio: o.composio,
    },
    nothingHandedOut,
  );
});

test("a key held under a person's Slack id stops when the person is deactivated by email", async () => {
  const o = await keysOf("U0QUINN", async (w) => {
    await w.built.principalLinks.link({
      principalId: "U0QUINN",
      canonicalId: "quinn@example.com",
      evidence: "x",
      linkedBy: "t",
    });
    await w.built.identity.deactivate("quinn@example.com");
  });
  assert.match(o.grantUse, /^refused/);
  assert.match(o.byId, /^refused/);
  assert.deepEqual(
    {
      accessToken: o.accessToken,
      derived: o.derived,
      standing: o.standing,
      ownSecret: o.ownSecret,
      composio: o.composio,
    },
    nothingHandedOut,
  );
});

test("an external member whose access has expired has none of their keys handed out", async () => {
  const o = await keysOf("sam@partner.example", (w) =>
    w.built.identity.putExternalMember(externalMember("sam@partner.example", Date.now() - 60_000)),
  );
  assert.match(o.grantUse, /^refused/);
  assert.match(o.byId, /^refused/);
  assert.deepEqual(
    {
      accessToken: o.accessToken,
      derived: o.derived,
      standing: o.standing,
      ownSecret: o.ownSecret,
      composio: o.composio,
    },
    nothingHandedOut,
  );
});

test("a person the directory sync marked but the external roster still keeps has their keys handed out", async () => {
  const holder = "tia@partner.example";
  const o = await keysOf(holder, async (w) => {
    await w.built.identity.putExternalMember(externalMember(holder, Date.now() + 86_400_000));
    await w.built.identity.deactivate(holder, "directory-sync");
    assert.equal(w.built.identity.deactivationSource(holder), "directory-sync");
    assert.equal(w.built.identity.classify(holder).type, "internal");
  });
  assert.equal(o.grantUse, "owner token handed out");
  assert.deepEqual(
    {
      accessToken: o.accessToken,
      derived: o.derived,
      standing: o.standing,
      ownSecret: o.ownSecret,
      composio: o.composio,
      byId: o.byId,
    },
    {
      accessToken: `ya29.${holder}`,
      derived: `ya29.${holder}`,
      standing: [`ghp_${holder}`, `ya29.${holder}`],
      ownSecret: `ghp_${holder}`,
      composio: `ck_${holder}`,
      byId: "own key handed out",
    },
  );
});

test("an active person's key grant, connector token and standing key are still handed out", async () => {
  const holder = "rosa@example.com";
  const o = await keysOf(holder, (w) => w.built.identity.deactivate("someone-else@example.com"));
  assert.equal(o.grantUse, "owner token handed out");
  assert.deepEqual(
    {
      accessToken: o.accessToken,
      derived: o.derived,
      standing: o.standing,
      ownSecret: o.ownSecret,
      composio: o.composio,
      byId: o.byId,
    },
    {
      accessToken: `ya29.${holder}`,
      derived: `ya29.${holder}`,
      standing: [`ghp_${holder}`, `ya29.${holder}`],
      ownSecret: `ghp_${holder}`,
      composio: `ck_${holder}`,
      byId: "own key handed out",
    },
  );
});

test("offboarding a person by email stops the keys they hold under a Slack id linked to that email", async () => {
  const o = await keysOf("U0QUINN", async (w) => {
    await w.built.principalLinks.link({
      principalId: "U0QUINN",
      canonicalId: "quinn@example.com",
      evidence: "same person in Slack and sign-in",
      linkedBy: "admin-alice@default-org",
    });
    await w.built.identity.refresh(true);
    await w.offboard("quinn@example.com", "admin-alice@default-org");
  });
  assert.match(o.grantUse, /^refused/);
  assert.match(o.byId, /^refused/);
  assert.deepEqual(
    {
      accessToken: o.accessToken,
      derived: o.derived,
      standing: o.standing,
      ownSecret: o.ownSecret,
      composio: o.composio,
    },
    nothingHandedOut,
  );
});

test("the deployment language reaches the instructions a scheduled inbox fire gives the verdict model", async () => {
  const lastLines: Array<string | undefined> = [];
  for (const [owner, overrides] of [
    ["hana@example.com", { defaultLanguage: "ja" }],
    ["iris@example.com", {}],
  ] as const) {
    const w = await world(overrides);
    try {
      const { loop } = await connectGmail(w, owner);
      const cronId = await syncCron(w, owner, loop.id);
      verdictSystems.length = 0;
      await w.built.scheduler.tick(Date.now() + 16 * 60_000);
      await until(async () => (await w.built.crons.listFires(cronId)).runs.some((r) => r.status !== "running"));
      lastLines.push(verdictSystems.at(-1)?.split("\n").at(-1));
    } finally {
      await w.close();
    }
  }
  assert.equal(lastLines[0], "Write reason in Japanese.");
  assert.ok(lastLines[1] && !lastLines[1].includes("Write reason in"), lastLines[1]);
});
