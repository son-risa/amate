import "./support/auto-fake-sprites.ts";
import { after, before, mock, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { ApnsClient, type Notification } from "apns2";
import { createServer } from "../src/api/server.ts";
import { CAPABILITY_TTL_MS, CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import { WEB_ACTIVE_QUIET_MS } from "../src/notifications/apns.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { signGenericChat, SIGNATURE_HEADER, TIMESTAMP_HEADER } from "../src/surfaces/generic-chat/protocol.ts";
import { bindBootTenant } from "../src/tenants/boot.ts";
import { withoutTenant } from "../src/tenants/context.ts";
import { personalScope } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import {
  channelPair,
  groupPair,
  privateRoom,
  seedChannels,
  seedGroups,
  seedMembers,
  testMember,
} from "./support/directory-fixtures.ts";
import { createMockAgent, mockHeldTurns } from "./support/mock-agent.ts";
import { settle, settlesTo } from "./support/settle.ts";
import { testConfig } from "./support/test-config.ts";
import { ownerUrl, TEST_TENANT } from "./support/test-tenant.ts";
import type { AgentTurnInput } from "../src/agent/agent.ts";
import { listen, close } from "./support/http-server.ts";
import { portalSigner } from "./support/browser-session.ts";

type Json = Record<string, any>;

const SECRET = "person-feature-source".repeat(3);
const CAPABILITY_SECRET = "person-feature-agent".repeat(3);
const IDENTITY_SECRET = "person-feature-person".repeat(3);
const sign = portalSigner(SECRET, IDENTITY_SECRET);
const ADMIN = "admin-alice";
const ORG = "org:default-org";
const DEPLOYMENT_MODEL = "claude-haiku-4-5";

const pushed: string[] = [];
let failingDevice = "";
ApnsClient.prototype.send = async function (notification: Notification) {
  pushed.push(notification.deviceToken);
  if (notification.deviceToken === failingDevice) throw new Error("socket hang up");
  return { notification, statusCode: 200, headers: {} } as never;
};

let imageAsked: (string | null)[][] = [];
let imageMoves: (url: string) => string | undefined = () => undefined;
async function imageFetch(url: string | URL, init?: RequestInit): Promise<Response> {
  imageAsked.push([String(url), new Headers(init?.headers).get("authorization")]);
  const location = imageMoves(String(url));
  if (!location) return new Response("png", { headers: { "content-type": "image/png" } });
  if (init?.redirect !== "manual") return imageFetch(location, init);
  return new Response("moved", { status: 302, headers: { location } });
}

const bin = mkdtempSync(join(tmpdir(), "person-feature-docker-"));
writeFileSync(
  join(bin, "docker"),
  `#!${process.execPath}
const args = process.argv.slice(2);
if (args[0] === "inspect") console.log("true");
if (args[0] === "ps") console.log(args[args.indexOf("--filter") + 1].slice(5) + "\\tnet");
`,
);
chmodSync(join(bin, "docker"), 0o755);
process.env.PATH = `${bin}${delimiter}${process.env.PATH}`;

const config = testConfig({
  deployProvider: "docker",
  modelId: DEPLOYMENT_MODEL,
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  adminGrants: `${ADMIN}:org_admin`,
  apns: { keyId: "plain", teamId: "plain", privateKey: "plain" },
  workers: 8,
});
const model = createMockAgent();
const turns: AgentTurnInput[] = [];
const summarizedOn: (string | undefined)[] = [];
const built = stopAtEnd(
  buildApp(config, {
    agent: {
      ...model,
      compactHistory: (input) => {
        summarizedOn.push(input.runtime?.modelId);
        return model.compactHistory!(input);
      },
      runTurn: (turn) => {
        turns.push(turn);
        const command = turn.input.split("\n").find((line) => line.startsWith("!"));
        return model.runTurn({ ...turn, input: command ?? turn.input });
      },
    },
  }),
);
const server = createServer(built.app, {
  ...testCore(built),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
  itemImageFetch: imageFetch,
});
const db = createPgPool(ownerUrl(config.databaseUrl!).toString());
const minuteTimers: (() => void)[] = [];
let base = "";

const members = [testMember(ADMIN)];
const channels: ReturnType<typeof privateRoom>[] = [];
const groups: ReturnType<typeof groupPair>[] = [];
const rosters: ReturnType<typeof channelPair>[] = [];

before(async () => {
  const realSetInterval = globalThis.setInterval;
  globalThis.setInterval = ((run: () => void, ms?: number) => {
    if (ms === 60_000) minuteTimers.push(run);
    return realSetInterval(run, ms);
  }) as typeof setInterval;
  built.runtime.start();
  globalThis.setInterval = realSetInterval;
  base = await listen(server);
  await seedMembers(built.app, members);
});

after(async () => {
  await close(server);
  await db.close();
});

async function browser(person: string, method: string, path: string, body?: Json, claims: Json = {}) {
  const raw = body && JSON.stringify({ principalId: person, ...body });
  const query = `${path.includes("?") ? "&" : "?"}principalId=${person}`;
  const { target, headers } = sign(person, method, `${path}${query}`, raw, claims);
  const res = await fetch(`${base}${target}`, { method, headers, ...(raw ? { body: raw } : {}) });
  const text = await res.text();
  const json = res.headers.get("content-type")?.includes("json") ? (JSON.parse(text) as Json) : {};
  return { status: res.status, json, text };
}

async function ok(person: string, method: string, path: string, body?: Json) {
  const res = await browser(person, method, path, body);
  assert.ok([200, 201, 202].includes(res.status), `${method} ${path}: ${res.status} ${res.text}`);
  return res.json;
}

async function newPerson(...more: string[]) {
  const person = `U${randomUUID().slice(0, 8)}`;
  members.push(testMember(person));
  await seedMembers(built.app, members);
  for (const flag of more)
    await built.featureFlags.setEnabled(flag as "inbox_loops", personalScope(person), true, person);
  return person;
}

async function room(kind: "channel" | "group", ...roster: string[]) {
  const id = `${kind === "channel" ? "C" : "G"}${randomUUID().slice(0, 8)}`;
  if (kind === "group") {
    groups.push(...roster.map((person) => groupPair(id, person)));
    await seedGroups(built.app, groups);
  } else {
    channels.push(privateRoom(id, id));
    rosters.push(...roster.map((person) => channelPair(id, person)));
    await seedChannels(built.app, channels, rosters);
  }
  return `${kind}:${id}` as const;
}

const webTurn = (person: string, threadRef: string, text: string, extra: Json = {}) =>
  browser(person, "POST", "/v1/web/turn", { threadRef, text, ...extra });

async function answered(person: string, threadRef: string, text: string, extra: Json = {}) {
  const mark = randomUUID();
  const res = await webTurn(person, threadRef, `${text} ${mark}`, extra);
  assert.equal(res.status, 202, res.text);
  await settle(async () => (await built.runs.get(res.json.runId))?.status === "done");
  return turns.find((turn) => turn.input.includes(mark))!;
}

async function held(person: string, threadRef: string, use: (turn: AgentTurnInput) => Promise<void>, extra = {}) {
  const name = randomUUID();
  const res = await webTurn(person, threadRef, `!hold ${name}`, extra);
  assert.equal(res.status, 202, res.text);
  await settle(() => !!mockHeldTurns.get(name));
  try {
    await use(mockHeldTurns.get(name)!);
  } finally {
    mockHeldTurns.release(name);
  }
  await settle(async () => (await built.runs.get(res.json.runId))?.status === "done");
}

test("PRM-74: under a web model allowlist the picker offers only what the turn accepts, a saved choice it no longer covers is unavailable, and the turn and the runtime tool refuse it", async () => {
  const person = await newPerson();
  const [kept, dropped] = ["claude-sonnet-4-6", "claude-opus-4-8"];
  const allow = (ids: string[]) => ok(ADMIN, "PUT", `/v1/admin/scopes/${ORG}/webui-models`, { ids });
  const picker = () => ok(person, "GET", `/v1/runtime-config?scopeId=personal:${person}`);
  const choose = () => webTurn(person, `web:${person}:${randomUUID()}`, "hello", { model: dropped });
  await allow([kept]);
  for (const extra of [{}, { model: DEPLOYMENT_MODEL }]) {
    const byDefault = await answered(person, `web:${person}:${randomUUID()}`, "hello", extra);
    assert.equal(byDefault.runtime?.modelId, DEPLOYMENT_MODEL);
  }
  await allow([kept, dropped]);
  await built.config.setRuntimeSelection(ORG, { modelId: kept });
  await ok(person, "PUT", "/v1/runtime-config", { scopeId: `personal:${person}`, modelId: dropped });
  const covered = await picker();
  assert.deepEqual([...covered.models].sort(), [dropped, kept]);
  assert.equal(covered.unavailableReason, undefined);
  assert.equal((await choose()).status, 202);
  const long = `web:${person}:${randomUUID()}`;
  for (const text of ["alpha beta ".repeat(2000), "and more"]) await answered(person, long, text);

  await allow([kept]);
  const stale = await picker();
  assert.deepEqual(stale.models, [kept]);
  assert.equal(stale.effective.modelId, dropped);
  assert.equal(stale.unavailableReason, "Selected model is unavailable; choose another model");
  for (const modelId of stale.models)
    await answered(person, `web:${person}:${randomUUID()}`, "hello", { model: modelId });
  const room = `web:${person}:${randomUUID()}`;
  await answered(person, room, "hello", { model: kept });
  const resumed = await answered(person, room, "hello");
  assert.equal(resumed.runtime?.modelId, kept);
  const later = `web:${person}:${randomUUID()}`;
  let followUp = "";
  await held(
    person,
    later,
    async () => {
      followUp = (await webTurn(person, later, "and this", { midTurn: "queue" })).json.runId;
    },
    { model: kept },
  );
  await settle(async () => (await built.runs.get(followUp))?.status === "done");
  assert.equal(turns.find((turn) => turn.input.includes("and this"))?.runtime?.modelId, kept);
  const ran = turns.length;
  const refused = await choose();
  assert.deepEqual(
    [refused.status === 202, refused.json.reason ?? refused.json.error],
    [false, "that model is not enabled for the web UI"],
    refused.text,
  );
  await ok(ADMIN, "PUT", `/v1/admin/scopes/${ORG}/history-budget-tokens`, { tokens: 2000 });
  for (const claims of [{}, { imp: ADMIN }]) {
    const sent = await browser(person, "POST", "/v1/web/turn", { threadRef: long, text: "hello" }, claims);
    await settle(async () => (await built.runs.get(sent.json.runId))?.finishedAt != null);
    const ended = await ok(person, "GET", `/v1/runs/${sent.json.runId}`);
    assert.deepEqual(
      [ended.result.status, ended.result.reason],
      ["refused", "that model is not enabled for the web UI"],
    );
  }
  assert.deepEqual([turns.length, summarizedOn], [ran, []]);
  await answered(person, long, "hello", { model: kept });
  assert.deepEqual(summarizedOn, [kept]);
  await ok(ADMIN, "PUT", `/v1/admin/scopes/${ORG}/history-budget-tokens`, { tokens: null });

  await held(
    person,
    `web:${person}:${randomUUID()}`,
    async ({ tools }) => {
      const set = (name: string) => tools.runtime!({ action: "set", model: name, lifetime: "scope" });
      const rejected = (await set(dropped)) as Json;
      assert.deepEqual([rejected.ok, rejected.error], [false, "model_unavailable"]);
      assert.ok(rejected.candidates.includes(kept) && !rejected.candidates.includes(dropped));
      assert.equal((await picker()).scopeOverride.modelId, dropped);
      assert.equal((await set(kept)).ok, true);
    },
    { model: kept },
  );
  const fresh = await answered(person, `web:${person}:${randomUUID()}`, "hello");
  assert.equal(fresh.runtime?.modelId, kept);
});

test("PRM-330: the inbox item image proxy follows a redirect only from a Slack URL to an https Slack host, at most three times, with the person's token, and never asks a refused host", async () => {
  const person = await newPerson("inbox_loops");
  await built.connectorTokens.setConnectorToken("slack.com", person, { accessToken: "plain plain plain" });
  const synced = await ok(person, "POST", "/v1/loops/inbox/sync-cron", { everyMs: 3_600_000 });
  const loop = (synced.loops as Json[]).find((entry) => entry.loop.surface === "inbox:slack")!.loop.id as string;
  const file = "https://files.slack.com/files-pri/T1-F1/a.png";
  const origin = "https://files-origin.slack.com/files-pri/T1-F1/a.png";
  const outside = "https://images.example.com/a.png";
  const threadRef = `entrance:${randomUUID()}`;
  const scope = personalScope(person);
  const session = await built.sessions.getOrCreateByThread(threadRef, "dm", scope);
  const actor = { id: person, type: "internal" as const };
  const conversation = { kind: "dm" as const, threadRef, audience: [actor] };
  const request = { surface: "test", actor, conversation, origin: { kind: "human" as const }, text: "sync" };
  const { run } = await built.runs.enqueue({ sessionId: session.id, request });
  await settle(async () => (await built.runs.get(run.id))?.status === "done");
  const token = await mintCapabilityToken(
    {
      actorId: person,
      scopeId: scope,
      audienceScopeId: scope,
      aud: CONTROL_PLANE_AUD,
      sessionId: session.id,
      threadRef,
      internalAudience: true,
      exp: Date.now() + CAPABILITY_TTL_MS,
    },
    CAPABILITY_SECRET,
  );
  const ingested = await fetch(`${base}/v1/loops/${loop}/items`, {
    method: "POST",
    headers: { "x-agent-capability": token, "content-type": "application/json" },
    body: JSON.stringify({
      items: [file, outside].map((image, at) => ({
        source: "slack",
        sourceKey: `C1:${at}.2`,
        title: "#launches",
        from: "Ada",
        snippet: "look",
        receivedAt: 1234,
        slack: { channelId: "C1", ts: `${at}.2`, isDirectMessage: false },
        images: [image],
      })),
    }),
  });
  assert.equal(ingested.status, 200, await ingested.text());
  const items = (await ok(person, "GET", `/v1/loops/${loop}/items`)).items as Json[];
  const fetched = async (image: string, moves: Record<string, string> | ((url: string) => string)) => {
    const at = image === file ? 0 : 1;
    const item = items.find((entry) => entry.dedupeKey === `C1:${at}.2`)!.id as string;
    imageAsked = [];
    imageMoves = typeof moves === "function" ? moves : (url) => moves[url];
    const res = await browser(person, "GET", `/v1/loops/${loop}/items/${item}/image?ctx=-1&i=0`);
    return [res.status, imageAsked] as const;
  };
  const bearer = "Bearer plain plain plain";

  assert.deepEqual(await fetched(file, { [file]: origin }), [
    200,
    [
      [file, bearer],
      [origin, bearer],
    ],
  ]);
  const hop = (url: string) => Number(new URL(url).searchParams.get("hop") ?? 0);
  const chain = (length: number) => (url: string) => (hop(url) < length ? `${file}?hop=${hop(url) + 1}` : "");
  const followed = [file, `${file}?hop=1`, `${file}?hop=2`, `${file}?hop=3`].map((url) => [url, bearer]);
  assert.deepEqual(await fetched(file, chain(3)), [200, followed]);
  assert.deepEqual(await fetched(file, chain(4)), [502, followed]);
  for (const next of [
    "https://evil.example.com/a.png",
    "https://files.slack.com.evil.example.com/files-pri/T1-F1/a.png",
    "http://files-origin.slack.com/files-pri/T1-F1/a.png",
    "http://10.0.0.1/admin",
  ])
    assert.deepEqual(await fetched(file, { [file]: next }), [502, [[file, bearer]]], next);
  assert.deepEqual(await fetched(outside, {}), [200, [[outside, null]]]);
  for (const next of ["https://images.example.com/b.png", file])
    assert.deepEqual(await fetched(outside, { [outside]: next }), [502, [[outside, null]]], next);
});

test("PRM-1376: a person on the web gets no iPhone notice of a plain reply and has an urgent one held until the web is quiet and it is unread; a person away gets both at once", async () => {
  const [ada, grace, witness] = [await newPerson(), await newPerson(), await newPerson()];
  const phone: Record<string, string> = {};
  for (const [at, person] of [ada, grace, witness].entries()) {
    phone[person] = `a${at}`.repeat(8);
    const device = { token: phone[person], topic: "org.example.app", environment: "production" };
    await ok(person, "PUT", "/v1/web/push/device", device);
  }
  const count = (person: string) => pushed.filter((token) => token === phone[person]).length;
  const active = (person: string) => ok(person, "POST", "/v1/web/push/active", {});
  const age = (person: string, ms: number) =>
    db.q(
      `UPDATE web_activity SET json = jsonb_set(json, '{at}', to_jsonb((json->>'at')::bigint - $2::bigint))
       WHERE lower(json->>'principalId') = lower($1)`,
      [person, ms],
    );
  const waiting = async (person: string) =>
    (await db.q("SELECT 1 FROM held_pushes WHERE lower(json->>'principalId') = lower($1)", [person])).length;
  const scope = await room("channel", ada, grace);
  const threadRef = `web:${ada}:${randomUUID()}`;
  const elsewhere = `web:${witness}:${randomUUID()}`;
  async function sweep() {
    await active(witness);
    const before = count(witness);
    await answered(witness, elsewhere, `!paused-approval ${randomUUID()}`);
    await settlesTo(() => waiting(witness), 1);
    assert.equal(count(witness), before);
    await age(witness, WEB_ACTIVE_QUIET_MS + 1000);
    minuteTimers.forEach((run) => run());
    await settlesTo(async () => [count(witness), await waiting(witness)], [before + 1, 0]);
  }
  let sessionId = "";
  const read = (unread: boolean) => ok(ada, "POST", `/v1/sessions/${sessionId}`, { unread });
  mock.timers.enable({ apis: ["Date"], now: Date.now() - 31 * 60_000 });
  await held(
    ada,
    threadRef,
    async () => {
      mock.timers.reset();
      sessionId = (await built.sessions.getByThread(threadRef))!.id;
      await built.sessions.addParticipant(sessionId, grace);
      await active(ada);
    },
    { scopeId: scope },
  );
  await settlesTo(() => count(grace), 1);
  assert.deepEqual([count(ada), await waiting(ada)], [0, 0]);
  await age(ada, WEB_ACTIVE_QUIET_MS + 1000);
  await sweep();
  assert.equal(count(ada), 0);

  await read(false);
  await active(ada);
  await answered(grace, threadRef, `<@${ada}|Ada> look`, { scopeId: scope });
  await settlesTo(() => waiting(ada), 1);
  assert.equal(count(ada), 0);
  await age(ada, WEB_ACTIVE_QUIET_MS - 60_000);
  await sweep();
  assert.deepEqual([count(ada), await waiting(ada)], [0, 1]);
  await age(ada, 61_000);
  await sweep();
  await settle(async () => (await waiting(ada)) === 0);
  assert.equal(count(ada), 1);
  await sweep();
  assert.equal(count(ada), 1);

  await read(false);
  await active(ada);
  await answered(grace, threadRef, `<@${ada}|Ada> again`, { scopeId: scope });
  await settle(async () => (await waiting(ada)) === 1);
  await age(ada, WEB_ACTIVE_QUIET_MS + 1000);
  failingDevice = phone[ada]!;
  await sweep();
  await settle(async () => (await waiting(ada)) === 0);
  await sweep();
  failingDevice = "";
  assert.equal(count(ada), 2);

  await answered(grace, threadRef, `<@${ada}|Ada> once more`, { scopeId: scope });
  await settle(() => count(ada) === 3);
  assert.equal(await waiting(ada), 0);

  await read(false);
  await active(ada);
  const before = count(grace);
  await answered(ada, threadRef, `!paused-approval ${randomUUID()}`, { scopeId: scope });
  await settle(async () => (await waiting(ada)) === 1 && count(grace) === before + 1);
  assert.equal(count(ada), 3);
  await read(false);
  await age(ada, WEB_ACTIVE_QUIET_MS + 1000);
  await sweep();
  await settle(async () => (await waiting(ada)) === 0);
  await read(true);
  await sweep();
  assert.equal(count(ada), 3);
});

test("PRM-1397: asking for a person's calendar app makes it once, answers the same app after that, resets it in place when asked, and refuses a seed that does not exist", async () => {
  const person = await newPerson("inbox_loops");
  const ask = (seed: string, body: Json = {}) => browser(person, "POST", `/v1/seeded-apps/${seed}`, body);
  const apps = async () => ((await ok(person, "GET", "/v1/apps")).apps as Json[]).map((app) => app.id);
  for (const seed of ["spreadsheet", "toString"]) {
    const refused = await ask(seed);
    assert.deepEqual(
      [refused.status, refused.json.error, refused.json.message],
      [404, "not_found", `no seeded app named ${seed}`],
    );
  }
  assert.deepEqual(await apps(), []);
  const first = await ask("calendar");
  assert.equal(first.status, 200, first.text);
  const id = first.json.app.id as string;
  assert.deepEqual(await apps(), [id]);
  await built.deploy.editSource(id, person, async () => ({
    files: [{ path: "public/app.css", data: Buffer.from("body { color: teal; }\n") }],
    deletedPaths: [],
  }));
  const again = await ask("calendar");
  assert.deepEqual([again.status, again.json.app.id, again.json.customized], [200, id, true]);
  const reset = await ask("calendar", { reset: true });
  assert.deepEqual([reset.status, reset.json.app.id, reset.json.customized], [200, id, false]);
  assert.deepEqual(await apps(), [id]);
  const after = await ask("calendar");
  assert.deepEqual([after.json.app.id, after.json.customized], [id, false]);
});

test("PRM-1465: a partner-chat event for a linked company is accepted with 200 while the company has no serving setting, and answered 404 once its serving is false", async () => {
  const secret = "plain".repeat(8);
  const issuer = "https://idp.example.test";
  const account = String(Date.now());
  const tenant = randomUUID();
  await db.q("INSERT INTO tenants(id) VALUES ($1)", [tenant]);
  await db.q("INSERT INTO tenant_external_orgs(issuer, org_id, tenant) VALUES ($1, $2, $3)", [issuer, account, tenant]);
  const chatService = createHttpServer((_req, res) => res.end("{}"));
  const url = await listen(chatService);
  await bindBootTenant(async () => undefined);
  try {
    await withoutTenant(async () => {
      const unfixed = stopAtEnd(
        buildApp(
          testConfig({
            databaseUrl: config.databaseUrl,
            dataDir: mkdtempSync(join(tmpdir(), "person-feature-")),
            genericChat: { url, secret, issuer },
          }),
        ),
      );
      const host = createServer(unfixed.app, { ...testCore(unfixed), signingSecret: SECRET });
      const at = await listen(host);
      let sent = 1000;
      const deliver = async (room: string) => {
        const ada = { id: "5", email: "ada@x.test" };
        const chat = { id: room, kind: "group", members: [ada, { id: "9", bot: true }] };
        const message = {
          id: String(++sent),
          user: { id: "5" },
          body: "hello",
          mentions_agent: true,
          created_at: new Date().toISOString(),
        };
        const raw = JSON.stringify({ event_id: randomUUID(), type: "message.created", account, chat, message });
        const ts = String(Math.floor(Date.now() / 1000));
        const headers = { [TIMESTAMP_HEADER]: ts, [SIGNATURE_HEADER]: signGenericChat(secret, ts, raw) };
        const res = await fetch(`${at}/v1/surfaces/generic-chat/events`, { method: "POST", headers, body: raw });
        const body = await res.text();
        if (res.status === 400) assert.fail(body);
        return res.status;
      };
      const settings = async () => (await db.q("SELECT settings FROM tenants WHERE id = $1", [tenant]))[0]!.settings;
      const stored = async () => {
        const rows = await db.q(
          `SELECT (SELECT count(*) FROM channel_state WHERE tenant_id = $1)
                + (SELECT count(*) FROM directory_groups WHERE tenant_id = $1) AS n`,
          [tenant],
        );
        return Number(rows[0]!.n);
      };
      try {
        assert.equal(Object.hasOwn((await settings()) as Json, "serving"), false);
        assert.equal(await deliver("88"), 200);
        await settle(async () => (await stored()) === 2);
        await db.q(`UPDATE tenants SET settings = settings || '{"serving": false}' WHERE id = $1`, [tenant]);
        const before = await stored();
        assert.equal(await deliver("89"), 404);
        assert.equal(await stored(), before);
        await db.q("UPDATE tenants SET settings = settings - 'serving' WHERE id = $1", [tenant]);
        assert.equal(await deliver("89"), 200);
        await settle(async () => (await stored()) === 4);
      } finally {
        await close(host);
      }
    });
  } finally {
    await bindBootTenant(async () => TEST_TENANT);
    await close(chatService);
  }
});

test("PRM-1480: an owner pins a persona in a channel or a group, conversations started there wear it until unpinned unless given another, and pinning to a person or over another persona is refused", async () => {
  const [owner, member] = [await newPerson(), await newPerson()];
  const create = async (name: string) =>
    (await ok(owner, "POST", "/v1/personas", { name, instructions: `Answer as ${name}-voice.` })).persona.id as string;
  const [ada, bea] = [await create("Ada"), await create("Bea")];
  const holders = (extra: Json[] = []) => [{ scopeId: personalScope(owner), role: "owner" }, ...extra];
  const setAccess = (id: string, extra: Json[] = []) =>
    browser(owner, "PUT", `/v1/personas/${id}/access`, { access: holders(extra) });
  const pins = async (id: string) =>
    ((await ok(owner, "GET", `/v1/personas/${id}`)).persona.access as Json[])
      .filter((entry) => entry.pinned)
      .map((entry) => entry.scopeId);
  const worn = async (scope: string, threadRef: string) => {
    const turn = await answered(member, threadRef, "hello", { scopeId: scope });
    return ["Ada", "Bea"].filter((name) => turn.systemPrompt.includes(`Answer as ${name}-voice.`));
  };
  const fresh = () => `web:${member}:${randomUUID()}`;
  const read = (scope: string, pinned = true) => ({ scopeId: scope, role: "read", pinned });

  const onPerson = await setAccess(ada, [read(personalScope(member))]);
  assert.equal(onPerson.status, 400, onPerson.text);
  assert.deepEqual(await pins(ada), []);
  assert.equal((await setAccess(ada, [read(personalScope(member), false)])).status, 200);

  const channel = await room("channel", owner, member);
  const group = await room("group", owner, member);
  for (const scope of [channel, group]) {
    const pinned = await setAccess(ada, [read(scope)]);
    assert.equal(pinned.status, 200, pinned.text);
    assert.deepEqual(await pins(ada), [scope]);
    const started = fresh();
    assert.deepEqual(await worn(scope, started), ["Ada"], scope);
    const given = fresh();
    assert.deepEqual(await worn(scope, given), ["Ada"], scope);
    assert.equal((await setAccess(bea, [read(scope, false)])).status, 200);
    const sessionId = (await built.sessions.getByThread(given))!.id;
    await ok(member, "PUT", `/v1/sessions/${sessionId}/persona`, { personaId: bea });
    assert.deepEqual(await worn(scope, given), ["Bea"], scope);
    const second = await setAccess(bea, [read(scope)]);
    assert.equal(second.status, 400, second.text);
    assert.match(second.text, /already has another persona pinned/);
    assert.deepEqual([await pins(bea), await pins(ada)], [[], [scope]]);
    assert.equal((await setAccess(ada, [read(scope, false)])).status, 200);
    assert.deepEqual(await pins(ada), []);
    assert.deepEqual(await worn(scope, started), [], scope);
    assert.deepEqual(await worn(scope, fresh()), [], scope);
    assert.deepEqual(await worn(scope, given), ["Bea"], scope);
    assert.equal((await setAccess(bea, [read(scope)])).status, 200);
    assert.equal((await setAccess(bea)).status, 200);
    assert.equal((await setAccess(ada)).status, 200);
  }
});

test("PRM-74: a message whose model is refused while the process lets go of its runs is handed back, not ended", async (t) => {
  const person = await newPerson();
  const [kept, dropped] = ["claude-sonnet-4-6", "claude-opus-4-8"];
  const allow = (ids: string[]) => ok(ADMIN, "PUT", `/v1/admin/scopes/${ORG}/webui-models`, { ids });
  await allow([kept, dropped]);
  await ok(person, "PUT", "/v1/runtime-config", { scopeId: `personal:${person}`, modelId: dropped });
  await allow([kept]);
  const threadRef = `web:${person}:${randomUUID()}`;
  const listed = built.config.getWebuiModelsDurable.bind(built.config);
  let released: Promise<void> | undefined;
  t.mock.method(built.config, "getWebuiModelsDurable", async (scope: Parameters<typeof listed>[0]) => {
    if ((await built.runs.inFlightForThreads([threadRef])).length) released ??= built.runtime.releaseInFlightRuns();
    return listed(scope);
  });
  const sent = await webTurn(person, threadRef, "hello");
  const status = async () => (await built.runs.get(sent.json.runId))?.status;
  await settle(async () => !!released && (await status()) !== "running");
  await released;
  assert.equal(await status(), "pending");
});
