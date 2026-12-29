import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createServer as createHttpServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { signedHeaders, withSourceAuthNonce } from "../plugins/chassis/src/core-client.ts";
import { mintPortalIdentity, PORTAL_IDENTITY_HEADER } from "../plugins/chassis/src/portal-identity.ts";
import { createServer } from "../src/api/server.ts";
import { CAPABILITY_TTL_MS, CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import { ensureInboxLoops } from "../src/loops/inbox-loop.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { liveRunClaims, liveRunStore } from "./support/live-run.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const SECRET = "bot-inbox-entrance-source".repeat(2);
const CAPABILITY_SECRET = "bot-inbox-entrance-agent".repeat(2);
const IDENTITY_SECRET = "bot-inbox-entrance-person".repeat(2);
const ALICE = "U_ALICE";
const EVE = "U_EVE";

let modelAnswer = "{}";
let modelRequests = 0;

const provider = createHttpServer((req, res) => {
  req.resume().on("end", () => {
    modelRequests++;
    const events: Json[] = [
      {
        type: "message_start",
        message: {
          id: "msg_1",
          type: "message",
          role: "assistant",
          model: "claude",
          content: [],
          stop_reason: null,
          usage: { input_tokens: 1, output_tokens: 1 },
        },
      },
      { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
      { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: modelAnswer } },
      { type: "content_block_stop", index: 0 },
      { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } },
      { type: "message_stop" },
    ];
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end(events.map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""));
  });
});

const listen = async (server: Server) => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
};
const close = (server: Server) => new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections());

const config = testConfig({
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  providerBaseUrls: { anthropic: await listen(provider) },
});
const built = buildApp(config, { agent: undefined });
const server = createServer(built.app, {
  ...testCore(built),
  runs: liveRunStore(built.runs),
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
});
const database = createPgPool(config.databaseUrl!);
let base = "";

before(async () => {
  await seedMembers(
    built.app,
    [ALICE, EVE, "josh"].map((person) => testMember(person)),
  );
  await built.featureFlags.setEnabled("inbox_loops", personalScope("josh"), true, "josh");
  base = await listen(server);
});

after(async () => {
  await close(server);
  await close(provider);
  await database.close();
});

async function request(person: string, method: string, path: string, body?: Json, as: "browser" | "agent" = "browser") {
  let target = path;
  let raw = body && JSON.stringify(body);
  let headers: Record<string, string>;
  if (as === "agent") {
    const token = await mintCapabilityToken(
      {
        actorId: person,
        scopeId: personalScope(person),
        audienceScopeId: personalScope(person),
        aud: CONTROL_PLANE_AUD,
        ...liveRunClaims(person),
        personAuthority: true,
        sessionId: `entrance:${person}`,
        exp: Date.now() + CAPABILITY_TTL_MS,
      },
      CAPABILITY_SECRET,
    );
    headers = { "x-agent-capability": token };
  } else {
    raw = body && JSON.stringify({ principalId: person, ...body });
    const query = body ? "" : `${path.includes("?") ? "&" : "?"}principalId=${person}`;
    target = withSourceAuthNonce(`${path}${query}`, SECRET);
    headers = {
      ...signedHeaders(SECRET, method, target, raw),
      [PORTAL_IDENTITY_HEADER]: mintPortalIdentity({ p: person, exp: Date.now() + 60_000 }, IDENTITY_SECRET),
    };
  }
  const res = await fetch(`${base}${target}`, { method, headers, ...(raw ? { body: raw } : {}) });
  return { status: res.status, json: (await res.json()) as Json };
}

const suggest = (brief: string) => request(ALICE, "POST", "/v1/personas/suggest", { brief });
const inbox = () => request("josh", "GET", "/v1/loops/inbox", undefined, "agent");
const syncCron = (body: Json) => request("josh", "POST", "/v1/loops/inbox/sync-cron?principalId=josh", body);

async function clearJoshLoops() {
  for (const loop of await built.loops.store.list()) if (loop.owner === "josh") await built.loops.store.delete(loop.id);
}

async function joshGmailLoop() {
  await clearJoshLoops();
  const loops = await ensureInboxLoops(built.loops.store, "josh", undefined);
  return loops.find((loop) => loop.surface === "inbox:gmail")!;
}

test("PRM-962: POST /v1/personas answers 201 to U_EVE, who holds no persona, and writes one persona.create audit row naming U_EVE and the new persona", async () => {
  assert.deepEqual((await request(EVE, "GET", "/v1/personas")).json, { personas: [] });
  const created = await request(EVE, "POST", "/v1/personas", { name: "Eve's Helper" });
  assert.equal(created.status, 201, JSON.stringify(created.json));
  const rows = (await built.auditLog.events(testTenant)).filter((e) => e.action === "persona.create");
  assert.deepEqual(
    rows.map((e) => [e.principalId, e.resource]),
    [[EVE, created.json.persona.id]],
  );
});

test("PRM-1150: POST /v1/personas/suggest answers 400 to a brief of only spaces and to a brief over 4000 characters, and in the case tried, where the model answers the JSON name `Inbox Triage`, description `Sorts my inbox each morning` and emoji 📥, it answers 200 with that name, that description and an icon of that emoji", async () => {
  modelAnswer = JSON.stringify({ name: "Inbox Triage", description: "Sorts my inbox each morning", emoji: "📥" });
  const asked = modelRequests;
  for (const brief of ["   ", "x".repeat(4001)]) assert.equal((await suggest(brief)).status, 400);
  assert.equal(modelRequests, asked);
  for (const brief of [" x ", "x".repeat(4000)])
    assert.deepEqual(await suggest(brief), {
      status: 200,
      json: {
        name: "Inbox Triage",
        description: "Sorts my inbox each morning",
        icon: { kind: "emoji", value: "📥" },
      },
    });
  assert.equal(modelRequests, asked + 2);
});

test("PRM-1151: In the case tried, with the one-line brief `Summarize my email every morning`, POST /v1/personas/suggest answers that brief as the description when the model's answer has none, picks 📬 from the word email instead of the model's 🤖 emoji, and when the model's answer is not JSON names the persona `Summarize Email Every`, leaving out the filler word my", async () => {
  const brief = "Summarize my email every morning";
  const icon = { kind: "emoji", value: "📬" };
  const asked = modelRequests;
  modelAnswer = JSON.stringify({ name: "Mailman", emoji: "🤖" });
  assert.deepEqual(await suggest(brief), { status: 200, json: { name: "Mailman", description: brief, icon } });
  modelAnswer = "Sure! Here you go.";
  assert.deepEqual(await suggest(brief), {
    status: 200,
    json: { name: "Summarize Email Every", description: brief, icon },
  });
  assert.equal(modelRequests, asked + 2);
});

test("PRM-637: When josh's loops are the inbox loops of every kind except Gmail (inbox:outlook and inbox:slack), GET /v1/loops/inbox with josh's capability answers 200 with {loop: null, syncCron: null}; and after POST /v1/loops/inbox/sync-cron answers with josh's loop whose surface is inbox:gmail, GET /v1/loops/inbox answers with that loop", async () => {
  await clearJoshLoops();
  const all = await ensureInboxLoops(built.loops.store, "josh", { connectorAccessToken: async () => "token" });
  await built.loops.store.delete(all.find((loop) => loop.surface === "inbox:gmail")!.id);
  const held = (await built.loops.store.list()).filter((loop) => loop.owner === "josh");
  assert.deepEqual(held.map((loop) => loop.surface).sort(), ["inbox:outlook", "inbox:slack"]);
  assert.deepEqual(await inbox(), { status: 200, json: { loop: null, syncCron: null } });
  const set = await syncCron({});
  assert.equal(set.status, 200, JSON.stringify(set.json));
  assert.deepEqual([set.json.loop.owner, set.json.loop.surface], ["josh", "inbox:gmail"]);
  const resolved = await inbox();
  assert.equal(resolved.status, 200);
  assert.deepEqual(resolved.json.loop, set.json.loop);
});

test("PRM-638: When josh's loop with surface inbox:gmail names the cron cron-sync, which is enabled with schedule {everyMs: 600000} and lastFiredAt 1234, GET /v1/loops/inbox with josh's capability answers 200 with that loop and syncCron {id: cron-sync, enabled: true, schedule: {everyMs: 600000}, lastFiredAt: 1234}", async () => {
  const loop = await joshGmailLoop();
  const schedule = { everyMs: 600_000 };
  const seed = await built.app.createCron({
    ownerScopeId: personalScope("josh"),
    owner: "josh",
    createdBy: "josh",
    schedule,
    action: "sync",
  });
  await database.q("INSERT INTO crons (id, json) SELECT 'cron-sync', json || $2::jsonb FROM crons WHERE id = $1", [
    seed.id,
    JSON.stringify({ id: "cron-sync", enabled: true, schedule, lastFiredAt: 1234 }),
  ]);
  await built.loops.store.update(loop.id, { cronId: "cron-sync" });
  const out = await inbox();
  assert.equal(out.status, 200);
  assert.deepEqual([out.json.loop.id, out.json.loop.surface], [loop.id, "inbox:gmail"]);
  assert.deepEqual(out.json.syncCron, { id: "cron-sync", enabled: true, schedule, lastFiredAt: 1234 });
});

test("PRM-1110: When a person's inbox sync cron already exists, POST /v1/loops/inbox/sync-cron with an everyMs of 30 seconds (30000) is refused with 400", async () => {
  await joshGmailLoop();
  assert.equal((await syncCron({ everyMs: 600_000 })).status, 200);
  const existing = (await inbox()).json.syncCron;
  assert.deepEqual([existing.enabled, existing.schedule.everyMs], [true, 600_000]);
  assert.equal((await syncCron({ everyMs: 30_000 })).status, 400);
  assert.equal((await syncCron({ everyMs: 30_000, enabled: false })).status, 400);
  assert.deepEqual((await inbox()).json.syncCron, existing);
  assert.equal((await syncCron({ everyMs: 600_000, enabled: false })).status, 200);
  assert.equal((await inbox()).json.syncCron.enabled, false);
});

test("PRM-1261: GET /v1/loops/:id/items/:itemId from the loop owner's agent in the owner's own DM answers the item with that id, and 404 to an item id that does not exist", async () => {
  const loop = await joshGmailLoop();
  const { item } = await built.loops.items.enqueue({ loopId: loop.id, sourceKey: "thread" });
  const read = (id: string) => request("josh", "GET", `/v1/loops/${loop.id}/items/${id}`, undefined, "agent");
  const found = await read(item.id);
  assert.deepEqual([found.status, found.json.item?.id], [200, item.id], JSON.stringify(found.json));
  assert.equal((await read("nope")).status, 404);
});

test("PRM-1255: DELETE /v1/scope-pins/:id from a bot's owner answers 200 and takes the chat off the bot's scope, so the owner's GET /v1/scope-pins for that scope then lists no chat", async () => {
  const bot = await request(ALICE, "POST", "/v1/personas", { name: "Ops Helper" });
  assert.equal(bot.status, 201, JSON.stringify(bot.json));
  const botScope = scopeId("persona", bot.json.persona.id);
  const chat = await built.sessions.getOrCreateByThread(
    `web:${ALICE}:pinned`,
    "dm",
    personalScope(ALICE),
    undefined,
    "web",
  );
  await built.sessions.updateTitle(chat.id, "Ops Runbook");
  await built.sessions.addParticipant(chat.id, ALICE);
  assert.equal((await request(ALICE, "PUT", `/v1/scope-pins/${chat.id}`, { scopeId: botScope })).status, 200);
  const scoped = `?scope=${encodeURIComponent(botScope)}`;
  const pinned = async () =>
    (await request(ALICE, "GET", `/v1/scope-pins${scoped}`)).json.sessions.map((s: Json) => s.id);
  assert.deepEqual(await pinned(), [chat.id]);
  assert.equal((await request(ALICE, "DELETE", `/v1/scope-pins/${chat.id}${scoped}`, {})).status, 200);
  assert.deepEqual(await pinned(), []);
});
