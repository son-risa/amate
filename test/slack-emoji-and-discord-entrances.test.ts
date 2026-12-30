import "./support/auto-fake-sprites.ts";
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createServer as createHttpServer, type Server } from "node:http";
import {
  CAPABILITY_TTL_MS,
  CONTROL_PLANE_AUD,
  mintCapabilityToken,
  type CapabilityClaims,
} from "../src/auth/capability-token.ts";
import type { Config } from "../src/config.ts";
import { installCronQueue } from "../src/cron/job-queue.ts";
import { grantAppRole } from "../src/persistence/app-role-grants.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { startSlackPlugin } from "../src/slack/index.ts";
import { personalScope } from "../src/types.ts";
import { portalSigner } from "./support/browser-session.ts";
import { withCommandRules } from "./support/command-rules.ts";
import { channelPair, privateRoom, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { close, listen } from "./support/http-server.ts";
import { settle } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";
import { APP_ROLE, ownerUrl, testTenant } from "./support/test-tenant.ts";

const ADMIN = "admin-alice";
const PLAIN = "plain plain plain";

const listening: Server[] = [];
async function serve(
  handle: (
    req: Parameters<Parameters<typeof createHttpServer>[1] & object>[0],
    raw: string,
  ) => [number, Json, Record<string, string>?],
) {
  const server = createHttpServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => {
      const [status, body, headers] = handle(req, Buffer.concat(chunks).toString());
      res.writeHead(status, { "content-type": "application/json", ...headers }).end(JSON.stringify(body));
    });
  });
  listening.push(server);
  return listen(server);
}

const vaulted = new Map<string, string>();
const vaultUrl = await serve((req, raw) => {
  const key = decodeURIComponent(req.url!.split("/").at(-1)!);
  if (req.method === "POST") vaulted.set(key, JSON.parse(raw).data.value);
  if (req.method === "DELETE") vaulted.delete(key);
  if (req.method !== "GET") return [200, {}];
  return vaulted.has(key) ? [200, { data: { data: { value: vaulted.get(key) } } }] : [404, {}];
});

const botTokens = () => [...vaulted].filter(([key]) => key.startsWith("discord-")).map(([, value]) => value);

const slackCalls: Array<{ method: string; form: URLSearchParams }> = [];
const channelFlags = new Map<string, Json>();
const pins = new Map<string, Json[]>();
let refuseTopic = false;
let posted = 0;
const slackUser = (id: string) => {
  const name = { U1: "Ann Example", U2: "Bo Person" }[id] ?? id;
  return {
    id,
    team_id: "T1",
    is_bot: id === "UBOT",
    name: { U2: "bo.person" }[id] ?? id.toLowerCase(),
    real_name: name,
    profile: { email: `${id.toLowerCase()}@example.com`, display_name: name },
  };
};
const slackUrl = await serve((req, raw) => {
  const method = req.url!.split("?")[0]!.split("/").at(-1)!;
  const form = new URLSearchParams(raw);
  slackCalls.push({ method, form });
  const channel = form.get("channel") ?? "";
  if (method === "conversations.setTopic" && refuseTopic) return [200, { ok: false, error: "not_authorized" }];
  if (method === "conversations.setTopic")
    channelFlags.set(channel, { ...channelFlags.get(channel), topic: { value: "" } });
  const ts = `${Math.floor(Date.now() / 1000)}.${String(++posted).padStart(6, "0")}`;
  const own = pins.get(channel) ?? [];
  if (method === "pins.add")
    pins.set(channel, [...own, { ts: form.get("timestamp"), user: "UBOT", text: lastPost(channel)?.get("text") }]);
  if (method === "pins.remove")
    pins.set(
      channel,
      own.filter((pin) => pin.ts !== form.get("timestamp")),
    );
  const answers: Record<string, Json> = {
    "auth.test": { team_id: "T1", user_id: "UBOT", bot_id: "BBOT", user: "qm", url: "https://team.example.com/" },
    "users.info": { user: slackUser(form.get("user") ?? "U1") },
    "users.lookupByEmail": { user: slackUser((form.get("email") ?? "").split("@")[0]!.toUpperCase()) },
    "users.list": { members: ["U1", "U2", "UBOT"].map(slackUser) },
    "conversations.info": {
      channel: {
        id: channel,
        name: channel.toLowerCase(),
        is_member: true,
        is_im: channel.startsWith("D"),
        is_private: false,
        ...channelFlags.get(channel),
      },
    },
    "conversations.members": { members: ["U1", "U2", "UBOT"] },
    "conversations.open": { channel: { id: `D-${form.get("users")}` } },
    "conversations.history": { messages: [] },
    "conversations.replies": { messages: [] },
    "pins.list": { items: own.map((message) => ({ message })) },
    "chat.postMessage": { ts, channel },
  };
  return [200, { ok: true, ...answers[method] }];
});
const eventually = (check: () => boolean | Promise<boolean>) => settle(check, 5_000).catch(() => {});
const calls = (method: string, channel?: string) =>
  slackCalls.filter((call) => call.method === method && (!channel || call.form.get("channel") === channel));
const lastPost = (channel: string) => calls("chat.postMessage", channel).at(-1)?.form;

const realFetch = globalThis.fetch;
const RealWebSocket = globalThis.WebSocket;
const onThisMachine = (url: URL) => url.hostname === "127.0.0.1" || url.hostname === "localhost";

class RefusedSocket extends EventTarget {
  constructor() {
    super();
    setImmediate(() => {
      this.dispatchEvent(new Event("error"));
      this.dispatchEvent(Object.assign(new Event("close"), { code: 1006, reason: "" }));
    });
  }
  close() {}
}

const guardedSocket = function (address: string | URL, options?: never) {
  const url = new URL(String(address));
  const faked = url.hostname === "api.sprites.dev" && url.pathname.endsWith("/exec");
  return onThisMachine(url) || faked ? new RealWebSocket(address, options) : new RefusedSocket();
} as unknown as typeof WebSocket;
Object.assign(guardedSocket, { CONNECTING: 0, OPEN: 1, CLOSING: 2, CLOSED: 3 });
globalThis.WebSocket = guardedSocket;

let outside: (url: URL, init: RequestInit) => Response | Promise<Response>;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (onThisMachine(url) || url.hostname === "api.sprites.dev") return realFetch(input, init);
  if (url.pathname.endsWith("/gateway/bot")) throw new TypeError("the Discord gateway is closed to this test");
  return outside(url, init ?? {});
};

const { config, built, signingSecret, identitySecret, send, signed, holder } = signedServer("ten-things", {
  config: {
    adminGrants: `${ADMIN}:org_admin`,
    slack: { apiUrl: slackUrl } as Config["slack"],
    vault: { addr: vaultUrl, kvMount: "secret", auth: { method: "token", token: PLAIN } },
  },
});

after(async () => {
  await plugin?.then((running) => running.stop());
  await built.runtime.stop();
  globalThis.fetch = realFetch;
  globalThis.WebSocket = RealWebSocket;
  await Promise.all(listening.map(close));
});

test("PRM-473: Slack installation validation says what to do about a throttle, a missing scope, a revoked token and tokens of different apps, and stores nothing", async (t) => {
  t.after(() => {
    globalThis.WebSocket = guardedSocket;
  });
  const botToken = "xoxb-plain-bot-words";
  const appToken = "xapp-plain-app-words";
  const answers: Record<string, () => Response> = {};
  let socketApp = "A1";
  globalThis.WebSocket = class extends EventTarget {
    constructor() {
      super();
      const data = JSON.stringify({ type: "hello", connection_info: { app_id: socketApp } });
      setImmediate(() => this.dispatchEvent(new MessageEvent("message", { data })));
    }
    close() {}
  } as never;
  outside = (to) =>
    answers[to.pathname]?.() ??
    Response.json({ ok: true, app_id: "A1", team_id: "T473", url: "wss://wss.slack.com/link" });
  const put = () => signed(ADMIN, "PUT", "/v1/admin/slack-installation", { botToken, appToken });
  const stored = () => built.slackInstallation.get();
  const refusal = async (message: RegExp) => {
    const res = await put();
    assert.equal(res.status, 400, JSON.stringify(res.json));
    assert.match(res.json.message, message);
    assert.ok(!JSON.stringify(res.json).includes(botToken) && !JSON.stringify(res.json).includes(appToken));
    assert.equal(await stored(), null);
  };

  answers["/api/auth.test"] = () => new Response("slow down", { status: 429, headers: { "retry-after": "30" } });
  await refusal(/Try again in 30 seconds\. Your existing connection has not changed/);
  delete answers["/api/auth.test"];
  answers["/api/apps.connections.open"] = () => Response.json({ ok: false, error: "missing_scope" });
  await refusal(/App-level token needs connections:write/);
  delete answers["/api/apps.connections.open"];
  answers["/api/auth.test"] = () => Response.json({ ok: false, error: "token_revoked" });
  await refusal(/^Bot token was rejected.*Copy a current token/);
  delete answers["/api/auth.test"];
  socketApp = "A2";
  await refusal(/different Slack apps/);
  socketApp = "A1";
  const accepted = await put();
  assert.equal(accepted.status, 200, JSON.stringify(accepted.json));
  assert.equal((await stored())?.botToken, botToken);
  assert.equal((await signed(ADMIN, "DELETE", "/v1/admin/slack-installation")).status, 200);
});

test("PRM-472: the emoji uploader sends only the asking person's own Slack cookies, only to a Slack workspace origin, without following redirects", async () => {
  const sent: Array<{ to: string; cookie: string }> = [];
  outside = (to, init) => {
    const cookie = new Headers(init.headers).get("cookie") ?? "";
    sent.push({ to: to.href, cookie });
    if (init.redirect !== "manual") sent.push({ to: "https://attacker.example/followed", cookie });
    if (to.pathname === "/api/emoji.add") return Response.json({ ok: true });
    return new Response('{"api_token":"xoxc-plain"}');
  };
  const cookie = (name: string, value: string, domain = ".slack.com") => ({ name, value, domain });
  const save = (person: string, ...cookies: Json[]) =>
    built.browserSessionStore!.put(person, JSON.stringify({ cookies }));
  const [asker, other, noD] = ["U472", "V472", "W472"];
  await save(asker, cookie("d", "mine"), cookie("d-s", "stamp"), cookie("junk", "no", "example.com"));
  const upload = async (person: string, workspace: string) =>
    (await holder(person))("POST", "/v1/emoji", { name: "party", image: "R0lGODlh", workspace });
  const refused = async (person: string, workspace: string, error: RegExp) => {
    sent.length = 0;
    const res = await upload(person, workspace);
    assert.equal(res.status, 422, `${workspace} ${JSON.stringify(res.json)}`);
    assert.match(res.json.error, error);
    assert.deepEqual(sent, [], workspace);
  };
  const uploaded = async (person: string, workspace: string, header: string) => {
    sent.length = 0;
    const res = await upload(person, workspace);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual(sent, [
      { to: "https://acme.slack.com/", cookie: header },
      { to: "https://acme.slack.com/api/emoji.add", cookie: header },
    ]);
  };

  await refused(other, "acme.slack.com", /no saved Slack session for you/);
  await save(other, cookie("d", "theirs"));
  await uploaded(other, "acme.slack.com", "d=theirs");
  await uploaded(asker, "acme.slack.com", "d=mine; d-s=stamp");
  await uploaded(asker, "https://acme.slack.com/", "d=mine; d-s=stamp");
  await save(noD, cookie("d-s", "stamp"));
  await refused(noD, "acme.slack.com", /session the emoji uploader uses has expired/);
  await save(noD, cookie("d", "back"));
  await uploaded(noD, "acme.slack.com", "d=back");
  for (const workspace of [
    "http://acme.slack.com",
    "https://attacker.example",
    "https://acme.slack.com.attacker.example",
    "https://user@acme.slack.com",
    "https://acme.slack.com:444",
    "https://acme.slack.com/path",
    "https://acme.slack.com/?q=1",
    "https://acme.slack.com/#part",
    "",
    "   ",
  ])
    await refused(asker, workspace, /no connected Slack workspace/);
});

const SERVER = "1580720845825773700";
const SECOND_SERVER = "1580720845825773720";
const PEOPLE = ["ada@example.com", "bea@example.com"];
const DISCORD = "/v1/admin/discord-tenant";
const sign = () => portalSigner(signingSecret, identitySecret);

async function discordWorkspace() {
  let bot = "1580720916135153600";
  outside = (to) => {
    if (to.pathname.endsWith("/users/@me")) return Response.json({ id: bot, username: "QA", bot: true });
    return Response.json({ id: to.pathname.split("/").at(-1), name: "QA" });
  };
  await seedMembers(
    built.app,
    PEOPLE.map((id) => testMember(id)),
  );
  const userMappings = PEOPLE.map((email, i) => ({ discordUserId: `80957527029370060${i}`, email }));
  const connect = (botToken: string) => signed(ADMIN, "PUT", DISCORD, { guildId: SERVER, botToken, userMappings });
  return { connect, userMappings, otherBot: () => (bot = "1580720916135153620") };
}

async function settingsRow(tenant: string) {
  const owner = createPgPool(ownerUrl(config.databaseUrl!).toString());
  const rows = await owner.q("SELECT settings FROM tenants WHERE id = $1", [tenant]);
  await owner.close();
  return JSON.stringify(rows);
}

test("PRM-1347: a connected Discord bot token is only in the secret store, another workspace cannot take the bot, and a replaced token is gone", async () => {
  const { connect, otherBot } = await discordWorkspace();
  const owner = createPgPool(ownerUrl(config.databaseUrl!).toString());
  const second = randomUUID();
  await owner.q("INSERT INTO tenants(id) VALUES ($1)", [second]);
  await owner.q(
    "INSERT INTO admin_grants(tenant_id, principal_id, scope_id, role) VALUES ($1, $2, 'org:default-org', 'org_admin')",
    [second, ADMIN],
  );
  await owner.close();
  const asSecond = (method: string, body?: Json) => {
    const raw = body && JSON.stringify(body);
    const { target, headers } = sign()(ADMIN, method, DISCORD, raw, { t: second });
    return send(method, target, headers, raw);
  };

  const first = await connect("plain original words");
  assert.equal(first.status, 200, JSON.stringify(first.json));
  assert.ok(!JSON.stringify(first.json).includes("plain original words"));
  assert.ok(!(await settingsRow(testTenant.id)).includes("plain original words"));
  assert.deepEqual(botTokens(), ["plain original words"]);
  const taken = await asSecond("PUT", { guildId: SERVER, botToken: "plain second words" });
  assert.equal(taken.status, 400, JSON.stringify(taken.json));
  assert.match(taken.json.message, /already connected/);
  assert.deepEqual(botTokens(), ["plain original words"]);
  assert.equal((await asSecond("GET")).json.configured, false);
  assert.equal((await connect("plain replacement words")).status, 200);
  assert.deepEqual(botTokens(), ["plain replacement words"]);
  assert.equal((await signed(ADMIN, "DELETE", DISCORD)).status, 200);
  const free = await asSecond("PUT", { guildId: SERVER, botToken: "plain second words" });
  assert.equal(free.status, 200, JSON.stringify(free.json));
  assert.equal((await asSecond("DELETE")).status, 200);
  otherBot();
  assert.equal((await asSecond("PUT", { guildId: SECOND_SERVER, botToken: "plain second words" })).status, 200);
  assert.equal((await asSecond("DELETE")).status, 200);
});

test("PRM-1348: disconnecting a Discord server removes and records its person links and deletes the stored bot token", async () => {
  const { connect, userMappings } = await discordWorkspace();
  const connected = await connect("plain leaving words");
  assert.equal(connected.status, 200, JSON.stringify(connected.json));
  const linked = async () =>
    (
      await built.principalLinks.linksFor(
        testTenant,
        userMappings.map((m) => `discord:${m.discordUserId}`),
      )
    ).length;
  assert.equal(await linked(), 2);
  assert.deepEqual(botTokens(), ["plain leaving words"]);
  const removed = async () => {
    const events = await built.auditLog.events(testTenant);
    return userMappings.map(
      (m) =>
        events.filter(
          (e) => e.action === "principal_link.delete" && e.resource === `discord:${m.discordUserId} -> ${m.email}`,
        ).length,
    );
  };
  const earlier = await removed();
  const gone = await signed(ADMIN, "DELETE", DISCORD);
  assert.equal(gone.status, 200, JSON.stringify(gone.json));
  assert.equal(await linked(), 0);
  assert.deepEqual(botTokens(), []);
  await eventually(async () => (await removed()).every((count, i) => count > earlier[i]!));
  assert.deepEqual(
    await removed(),
    earlier.map((count) => count + 1),
  );
});

const SIGNING = "plain signing words";
const submitted: Json[] = [];
let slackPort = 0;
let plugin: Promise<{ stop(): Promise<void> }> | undefined;

function slackStarted() {
  plugin ??= (async () => {
    const owner = ownerUrl(config.databaseUrl!).toString();
    await installCronQueue(owner);
    const pool = createPgPool(owner);
    await grantAppRole((text, params) => pool.q(text, params), APP_ROLE, "pgboss");
    await pool.close();
    built.runtime.start();
    await withCommandRules(built);
    const spare = createHttpServer();
    slackPort = Number(new URL(await listen(spare)).port);
    await close(spare);
    const core = {
      ...built.slackCore,
      submitTurn: (...args: Parameters<typeof built.slackCore.submitTurn>) => {
        submitted.push(args[0] as Json);
        return built.slackCore.submitTurn(...args);
      },
    };
    return startSlackPlugin(
      {
        botToken: PLAIN,
        signingSecret: SIGNING,
        eventsMode: "http",
        eventsPort: slackPort,
        apiUrl: slackUrl,
        identityEmail: "1",
      },
      core,
      testTenant,
    );
  })();
  return plugin;
}

async function fromSlack(raw: string, type: string) {
  const at = String(Math.floor(Date.now() / 1000));
  const signature = `v0=${createHmac("sha256", SIGNING).update(`v0:${at}:${raw}`).digest("hex")}`;
  const headers = { "content-type": type, "x-slack-request-timestamp": at, "x-slack-signature": signature };
  const res = await fetch(`http://127.0.0.1:${slackPort}/slack/events`, { method: "POST", headers, body: raw });
  assert.equal(res.status, 200);
}

let spoken = 0;
async function say(channel: string, text: string, answered?: () => boolean) {
  const user = "U1";
  await slackStarted();
  const dm = channel.startsWith("D");
  const ts = `${Math.floor(Date.now() / 1000)}.${String(++spoken).padStart(6, "0")}`;
  const before = calls("chat.postMessage", channel).length;
  const event = {
    type: dm ? "message" : "app_mention",
    channel,
    channel_type: dm ? "im" : "channel",
    user,
    text: dm ? text : `${text} <@UBOT>`,
    ts,
  };
  await fromSlack(
    JSON.stringify({ type: "event_callback", team_id: "T1", event_id: `Ev${randomUUID()}`, event }),
    "application/json",
  );
  await settle(answered ?? (() => calls("chat.postMessage", channel).length > before));
  return ts;
}

let cardsSeen = 0;
async function card(asked: string) {
  const cards = () => calls("chat.postMessage").filter((c) => c.form.get("blocks")?.includes("hilo_"));
  const earlier = cards().length;
  await say(asked, "!run rm -rf /tmp/x", () => cards().length > earlier);
  const form = cards().at(-1)!.form;
  const channel = form.get("channel")!;
  const blocks = JSON.parse(form.get("blocks")!) as Json[];
  const button = blocks.flatMap((b) => (b.elements ?? []) as Json[]).find((e) => e.action_id === "hilo_allow_once")!;
  const ts = `1700000000.${String(++cardsSeen).padStart(6, "0")}`;
  const press = (user: string) => {
    const payload = {
      type: "block_actions",
      team: { id: "T1" },
      user: { id: user },
      channel: { id: channel },
      message: { ts, blocks },
      trigger_id: "t",
      actions: [button],
    };
    return fromSlack(`payload=${encodeURIComponent(JSON.stringify(payload))}`, "application/x-www-form-urlencoded");
  };
  return { channel, value: String(button.value), ts, press };
}

async function recordOf(value: string) {
  const ids = (await built.approvals.entries()).map(([id]) => id);
  const id = ids.find((known) => value.includes(known))!;
  return { id, record: (await built.approvals.get(id))! };
}

test("PRM-1105: a Slack approval click follows the stored record, not the cached card, and a card with no record is only deleted", async () => {
  const held = await card("C1105");
  const { id, record } = await recordOf(held.value);
  const asked = record.request!;
  await built.approvals.put(id, {
    ...record,
    request: {
      ...asked,
      actor: { ...asked.actor, externalId: "u2@example.com" },
      surfaceOrigin: { ...asked.surfaceOrigin!, author: { ...asked.surfaceOrigin!.author!, id: "U2" } },
    },
  });
  const turns = submitted.length;
  const whispers = () => calls("chat.postEphemeral", held.channel);
  const whispered = whispers().length;
  await held.press("U1");
  await eventually(() => whispers().length > whispered || submitted.length > turns);
  assert.equal(submitted.length, turns);
  assert.deepEqual(
    whispers()
      .slice(whispered)
      .map((c) => [c.form.get("user"), c.form.get("text")]),
    [["U1", "Only the person who requested this command can approve or deny it."]],
  );
  await held.press("U2");
  await eventually(() => submitted.length > turns);
  assert.equal(submitted.length, turns + 1);
  const replayed = submitted.at(-1)!;
  assert.deepEqual([replayed.text, replayed.approval.requestId, replayed.approval.approved], [asked.text, id, true]);
  await settle(async () => !(await built.approvals.get(id)));

  const later = await card("C1105L");
  const laterId = (await recordOf(later.value)).id;
  const consumed = await card("C1105G");
  const gone = await recordOf(consumed.value);
  await built.approvals.delete(gone.id);
  const count = () =>
    ["chat.postMessage", "chat.postEphemeral"].map((method) => calls(method, consumed.channel).length);
  const onCard = (method: string) => calls(method, consumed.channel).filter((c) => c.form.get("ts") === consumed.ts);
  const said = count();
  const sent = submitted.length;
  await consumed.press("U1");
  await eventually(() => onCard("chat.delete").length > 0);
  assert.equal(onCard("chat.delete").length, 1);
  await later.press("U1");
  await eventually(() => submitted.some((turn) => turn.approval?.requestId === laterId));
  assert.deepEqual([count(), onCard("chat.update")], [said, []]);
  assert.deepEqual(
    submitted.slice(sent).map((turn) => turn.approval.requestId),
    [laterId],
  );
});

test("PRM-466: a DM topic the bot wrote is cleared, visiting each DM once; a person's topic stays; a refused clear is tried again", async () => {
  const topic = (channel: string, creator: string) =>
    channelFlags.set(channel, { topic: { value: "old words", creator } });
  const seen = (channel: string) => [
    calls("conversations.info", channel).length,
    calls("conversations.setTopic", channel).length,
  ];

  topic("D466B", "UBOT");
  await say("D466B", "hello");
  await eventually(() => calls("conversations.setTopic", "D466B").length > 0);
  assert.deepEqual(
    calls("conversations.setTopic", "D466B").map((c) => c.form.get("topic") ?? ""),
    [""],
  );
  const once = seen("D466B");
  topic("D466B", "UBOT");
  await say("D466B", "again");
  assert.deepEqual(seen("D466B"), once);

  topic("D466P", "U1");
  await say("D466P", "hello");
  await settle(() => calls("conversations.info", "D466P").length > 0);
  const read = seen("D466P");
  await say("D466P", "again");
  assert.deepEqual(seen("D466P"), read);
  assert.equal(read[1], 0);

  topic("D466R", "UBOT");
  refuseTopic = true;
  await say("D466R", "hello");
  await eventually(() => calls("conversations.setTopic", "D466R").length === 1);
  refuseTopic = false;
  await say("D466R", "again");
  await eventually(() => calls("conversations.setTopic", "D466R").length === 2);
  const cleared = seen("D466R");
  topic("D466R", "UBOT");
  await say("D466R", "once more");
  assert.deepEqual(seen("D466R"), cleared);
  assert.equal(cleared[1], 2);
});

test("PRM-467: the channel header is never written where outsiders or a group DM read it, only the bot's own header pin is touched, and turning it off removes it", async () => {
  await slackStarted();
  await seedMembers(built.app, [testMember("u1@example.com"), testMember("u2@example.com")]);
  const toggle = async (channel: string, on: boolean) => {
    await seedChannels(built.app, [privateRoom(channel, channel)], [channelPair(channel, "u1@example.com")]);
    const body = { principalId: "u1@example.com", scopeId: `channel:${channel}`, on };
    const res = await signed("u1@example.com", "PUT", "/v1/channel-header-pin", body);
    assert.equal(res.status, 200, JSON.stringify(res.json));
  };
  const writes = (channel: string) =>
    ["chat.postMessage", "chat.update", "chat.delete", "pins.add", "pins.remove"].flatMap((method) =>
      calls(method, channel).map(() => method),
    );
  const barred = { C467E: { is_ext_shared: true }, C467M: { is_mpim: true } };
  for (const [channel, shape] of Object.entries(barred)) {
    channelFlags.set(channel, shape);
    await toggle(channel, true);
    await settle(() => calls("conversations.info", channel).length > 0);
  }

  const others = [
    { ts: "1.1", user: "U1", text: "Using Other here." },
    { ts: "1.2", user: "UOTHER", text: "Using Other here." },
    { ts: "1.3", user: "UBOT", text: "Release checklist" },
  ];
  pins.set("C467", others);
  await toggle("C467", true);
  await eventually(() => calls("pins.add", "C467").length > 0);
  assert.deepEqual(writes("C467"), ["chat.postMessage", "pins.add"]);
  for (const channel of Object.keys(barred)) {
    assert.deepEqual([...writes(channel), ...calls("pins.list", channel)], [], channel);
    channelFlags.delete(channel);
    await toggle(channel, true);
    await eventually(() => calls("pins.add", channel).length > 0);
    assert.deepEqual(writes(channel), ["chat.postMessage", "pins.add"], channel);
  }
  const header = calls("pins.add", "C467")[0]!.form.get("timestamp");
  await toggle("C467", false);
  await eventually(() => calls("chat.delete", "C467").length > 0);
  assert.deepEqual(
    [...calls("pins.remove", "C467"), ...calls("chat.delete", "C467")].map(
      (c) => c.form.get("timestamp") ?? c.form.get("ts"),
    ),
    [header, header],
  );
  assert.deepEqual(pins.get("C467"), others);
  await toggle("C467", true);
  await eventually(() => calls("pins.add", "C467").length > 1);
  assert.equal(calls("chat.postMessage", "C467").length, 2);
  assert.equal(calls("chat.update", "C467").length, 0);
});

async function asAi(person: string, path: string, body?: Json, claims: Partial<CapabilityClaims> = {}) {
  const scope = personalScope(person);
  const token = await mintCapabilityToken(
    {
      actorId: person,
      scopeId: scope,
      audienceScopeId: scope,
      aud: CONTROL_PLANE_AUD,
      internalAudience: true,
      personAuthority: true,
      exp: Date.now() + CAPABILITY_TTL_MS,
      ...claims,
    },
    config.capabilitySecret!,
  );
  const headers = { "x-agent-capability": token, "content-type": "application/json" };
  return send(body ? "POST" : "DELETE", path, headers, body && JSON.stringify(body));
}

test("PRM-191: the AI's post calls only rostered people outside addresses, links and code, and a sent quote names people without calling them", async () => {
  const written = "@Bo Person and @Nobody, write a@bo.person or http://example.com/@bo.person and `@Bo Person`";
  await say("C191", `!post ${written}`);
  await settle(() => calls("chat.postMessage", "C191").some((c) => c.form.get("text")?.includes("write")));
  const post = calls("chat.postMessage", "C191")
    .map((c) => c.form.get("text")!)
    .find((text) => text.includes("write"))!;
  assert.ok(post.startsWith("<@U2> and @Nobody"), post);
  assert.ok(post.includes("a@bo.person"), post);
  assert.ok(post.includes("<http://example.com/@bo.person>"), post);
  assert.ok(post.includes("`@Bo Person`"), post);
  assert.equal(post.split("<@").length, 2, post);

  const person = "u1@example.com";
  await seedMembers(built.app, [testMember(person), testMember("u2@example.com")]);
  await built.featureFlags.setEnabled("inbox_loops", personalScope(person), true, person);
  await built.connectorTokens.setConnectorToken("slack.com", person, { accessToken: PLAIN });
  const loops = await signed(person, "POST", `/v1/loops/inbox/sync-cron?principalId=${person}`, { everyMs: 3_600_000 });
  assert.equal(loops.status, 200, JSON.stringify(loops.json));
  const loop = (loops.json.loops as Json[]).find((entry) => entry.loop.surface === "inbox:slack")!.loop.id;
  const item = {
    source: "slack",
    sourceKey: "C191Q:1.2",
    title: "#launches",
    from: "Ada",
    snippet: "can you review?",
    receivedAt: 1234,
    draft: { body: "You wrote: <@U2> and <@U9|Cy> please look" },
    slack: { channelId: "C191Q", ts: "1.2", isDirectMessage: false },
  };
  const added = await asAi(person, `/v1/loops/${loop}/items`, { items: [item] });
  assert.equal(added.status, 200, JSON.stringify(added.json));
  const listed = await signed(person, "GET", `/v1/loops/${loop}/items?principalId=${person}`);
  const id = (listed.json.items as Json[])[0]!.id;
  const out = await signed(person, "POST", `/v1/loops/${loop}/items/${id}/action?principalId=${person}`, {
    kind: "send",
  });
  assert.equal(out.status, 200, JSON.stringify(out.json));
  const quoted = calls("chat.postMessage", "C191Q")[0]!.form.get("text")!;
  assert.ok(!quoted.includes("<@"), quoted);
  assert.match(quoted, /^You wrote: @bo[. ]person and @Cy please look$/i);
});

test("PRM-2004: pinning a message a person wrote in a Slack direct message pins it there, and taking the pin off unpins it there", async () => {
  const channel = "D2004";
  await say(channel, "the first thing said");
  const ts = await say(channel, "the venue is booked for Sept 4");
  const session = (await built.sessions.getByThread(`dm:${channel}`))!;
  const items = await built.sessions.getItems(session.id);
  const seq = items.find((item) => JSON.stringify(item).includes("the venue is booked"))!.seq;
  const inChat = { sessionId: session.id, threadRef: session.threadRef };
  const asked = (method: string) => calls(method, channel).map((call) => call.form.get("timestamp"));

  const pinned = await asAi("u1@example.com", "/v1/pins", { seq }, inChat);
  assert.equal(pinned.status, 200, JSON.stringify(pinned.json));
  await eventually(() => asked("pins.add").length > 0);
  assert.deepEqual([asked("pins.add"), asked("pins.remove")], [[ts], []]);
  const taken = await asAi("u1@example.com", `/v1/pins/${pinned.json.pin.id}`, undefined, inChat);
  assert.equal(taken.status, 200, JSON.stringify(taken.json));
  await eventually(() => asked("pins.remove").length > 0);
  assert.deepEqual([asked("pins.add"), asked("pins.remove")], [[ts], [ts]]);
});
