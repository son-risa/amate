import "./support/auto-fake-sprites.ts";
import { before, beforeEach, test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { AgentSession } from "@earendil-works/pi-coding-agent";
import { connectorEnvKey, envKey } from "../src/credentials/connector-token.ts";
import { connectorHandle, credentialHandle, type GrantMode } from "../src/credentials/keychain.ts";
import { PROVIDERS, isPersonalMailHost } from "../src/connectors/oauth.ts";
import { personalScope, type TurnRequest } from "../src/types.ts";
import { channelPair, groupPair, privateRoom, storeChannels, storeGroups } from "./support/directory-fixtures.ts";
import { sse, textReplyEvents, toolUseEvents } from "./support/gateway-stream.ts";
import type { TurnExtra } from "./support/turn-extra.ts";
import { settle } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";
import { tapProvision } from "./support/tap-provision.ts";
import { testTenant } from "./support/test-tenant.ts";

const shared = { memoryCapture: "off", apiBaseUrl: "http://core.test", maxAttempts: 1 } as const;
const scripted = signedServer("turn-command", { config: shared });
const pi = signedServer("turn-command-pi", {
  config: { ...shared, securityScreen: "off" },
  app: { agent: undefined },
});
const GATEWAY = "https://models.example.test";
const viaGateway = signedServer("turn-command-gateway", {
  config: {
    ...shared,
    securityScreen: "off",
    modelGateway: {
      url: GATEWAY,
      apiKey: "plain-gateway-test",
      apiKeyHeader: "x-gateway-key",
      models: { "gpt-5.6-sol": "sol-route" },
    },
  },
  app: { agent: undefined },
});

type Server = typeof scripted;
type Built = Server["built"];

const keychain = () => scripted.built.keychain!;
const later = () => Date.now() + 3_600_000;
const pair = [{ externalId: "U1" }, { externalId: "U2" }];

async function prepare(built: Built) {
  await built.config.hydrate?.();
  await built.identity.refresh();
  await built.deploymentLayerReady();
  await storeChannels(
    built.directory,
    [privateRoom("C1", "engineering")],
    [channelPair("C1", "U1"), channelPair("C1", "U2")],
  );
  await storeGroups(built.directory, [groupPair("G1", "U1"), groupPair("G1", "U2")]);
  await built.config.setSharingPosture("org:default-org", "open");
}

before(async () => {
  await prepare(scripted.built);
  await prepare(pi.built);
  await prepare(viaGateway.built);
});

beforeEach(async () => {
  for (const [actor, scope] of [
    ["U1", personalScope("U1")],
    ["U2", personalScope("U2")],
    ["U1", "channel:C1"],
  ] as const) {
    const computer = await scripted.built.sandboxResources.create(actor, scope, "sprites", "default");
    await scripted.built.sandboxResources.setDefault(actor, scope, computer.id);
  }
});

type Where = "dm" | "channel" | "group";

function turnBody(text: string, where: Where = "dm", actor = "U1", extra: TurnExtra = {}): TurnRequest {
  const threadRef = `${where}:${randomUUID()}`;
  const conversation: TurnRequest["conversation"] =
    where === "dm"
      ? { kind: "dm", threadRef }
      : {
          kind: where,
          channelRef: where === "channel" ? "C1" : "G1",
          threadRef,
          audience: pair,
          publishMembers: pair,
        };
  return { surface: "test", actor: { externalId: actor }, origin: { kind: "human" }, conversation, text, ...extra };
}

async function post(server: Server, body: TurnRequest, person: string | null = null) {
  const res = await server.signed(person, "POST", "/v1/turns", body as unknown as Json);
  assert.equal(res.status, res.json.status === "refused" ? 403 : 200, JSON.stringify(res.json));
  return res.json;
}

const command = (cmd: string, credentials: string[] = [], sandboxId?: string) =>
  `!execute ${JSON.stringify({ command: cmd, credentials, sandboxId })}`;

async function reply(text: string, where?: Where, actor?: string, extra?: TurnExtra) {
  const result = await post(scripted, turnBody(text, where, actor, extra));
  assert.equal(result.status, "ok", JSON.stringify(result));
  return String(result.reply).trim().split("\n")[0];
}

async function refusal(text: string, where?: Where, actor?: string, extra?: TurnExtra) {
  const result = await post(scripted, turnBody(text, where, actor, extra));
  assert.ok(["failed", "refused"].includes(result.status), JSON.stringify(result));
  const logged = await scripted.built.errors.list(testTenant);
  const own = logged.filter((e) => e.category === "turn" && e.sessionId === result.sessionId);
  return [result.reason ?? "", ...own.map((e) => e.message)].join("\n");
}

const holds = (key: string, value: string) =>
  `python3 -c 'import os; print("own" if os.getenv("${key}") == "${value}" else "other")'`;
const lacks = (key: string) => `python3 -c 'import os; print("present" if os.getenv("${key}") else "absent")'`;

async function events(action: string) {
  return (await scripted.built.auditLog.events(testTenant)).filter((event) => event.action === action);
}

async function granted(audience: string, envName: string, value: string, mode: GrantMode, chain = keychain()) {
  const credential = await chain.save({
    ownerId: "U2",
    service: `svc-${randomUUID()}`,
    secret: value,
    envKey: envName,
  });
  const grant = await chain.createGrant({
    credentialId: credential.id,
    ownerId: "U2",
    audienceScopeId: audience as `channel:${string}`,
    mode,
    purpose: "room work",
  });
  return { handle: credentialHandle(credential), grantId: grant.id };
}

const statusOf = async (grantId: string) => (await keychain().getGrant(grantId))!.status;

type Call = { body: Json; beta: string };

function model(t: TestContext, respond: (body: Json) => Response) {
  const calls: Call[] = [];
  const real = globalThis.fetch;
  t.mock.method(globalThis, "fetch", async (url: string | URL | Request, init?: RequestInit) => {
    const host = new URL(url instanceof Request ? url.url : String(url)).hostname;
    if (host !== "api.anthropic.com" && host !== new URL(GATEWAY).hostname) return real(url, init);
    const body = JSON.parse(String(init?.body ?? "{}")) as Json;
    if (!body.tools?.length) return sse(textReplyEvents("aside"));
    calls.push({ body, beta: new Headers(init?.headers).get("anthropic-beta") ?? "" });
    return respond(body);
  });
  return calls;
}

async function stop(threadRef: string, taken?: () => boolean) {
  const [run] = await pi.built.runs.list({ threadRef, limit: 1 });
  const res = await pi.signed("U1", "POST", `/v1/runs/${run!.id}/signal`, { kind: "abort" });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  await settle(taken ?? (async () => (await pi.built.signals.pending(run!.id)).length === 0));
}

test("PRM-83: a stop that lands before a Pi turn's model run starts ends the turn as stopped", async (t) => {
  const calls = model(t, () => sse(textReplyEvents("ran to the end")));
  const whole = await post(pi, turnBody("do the thing"));
  assert.equal(whole.reply, "ran to the end");
  assert.equal(calls.length, 1);
  const stopped = turnBody("do the thing");
  const { prompt, abort } = AgentSession.prototype;
  let aborted = false;
  t.mock.method(AgentSession.prototype, "abort", async function (this: AgentSession) {
    await abort.call(this);
    aborted = true;
  });
  t.mock.method(
    AgentSession.prototype,
    "prompt",
    async function (this: AgentSession, ...args: Parameters<typeof prompt>) {
      await stop(stopped.conversation.threadRef, () => aborted);
      return prompt.apply(this, args);
    },
  );
  const result = await post(pi, stopped);
  assert.equal(calls.length, 1);
  assert.deepEqual([result.status, result.reply ?? ""], ["ok", ""]);
  const session = await pi.built.sessions.getByThread(stopped.conversation.threadRef);
  const items = await pi.built.sessions.getItems(session!.id);
  assert.ok(items.some((item) => item.kind === "Stop"));
});

const refused429 = (error: Json) =>
  new Response(JSON.stringify({ type: "error", error }), {
    status: 429,
    headers: { "content-type": "application/json", "retry-after": "0" },
  });

function openaiReply(text: string): Response {
  const content = [{ type: "output_text", text, annotations: [] }];
  const item = { id: "msg_1", type: "message", role: "assistant", status: "completed", content };
  const usage = { input_tokens: 5, output_tokens: 3, total_tokens: 8 };
  return sse([
    { type: "response.created", response: { id: "resp_1", status: "in_progress", output: [] } },
    { type: "response.output_item.added", output_index: 0, item: { ...item, status: "in_progress", content: [] } },
    {
      type: "response.content_part.added",
      output_index: 0,
      item_id: item.id,
      content_index: 0,
      part: { type: "output_text", text: "", annotations: [] },
    },
    { type: "response.output_text.delta", output_index: 0, item_id: item.id, content_index: 0, delta: text },
    { type: "response.output_item.done", output_index: 0, item },
    { type: "response.completed", response: { id: "resp_1", status: "completed", output: [item], usage } },
  ]);
}

async function fastTurn(
  t: TestContext,
  modelId: string,
  isFast: (call: Call) => boolean,
  refusalError: Json,
  answer: () => Response,
  { server = pi, sentAs = modelId } = {},
) {
  const calls = model(t, (body) =>
    body.speed === "fast" || body.service_tier === "priority" ? refused429(refusalError) : answer(),
  );
  const result = await post(server, turnBody("go fast", "dm", "U1", { model: modelId, fastMode: true }));
  assert.equal(result.reply, "recovered", JSON.stringify(result));
  assert.ok(calls.length >= 2);
  assert.deepEqual(
    calls.map((call) => call.body.model),
    calls.map(() => sentAs),
  );
  assert.deepEqual(
    calls.map(isFast),
    calls.map((_, index) => index < calls.length - 1),
  );
  return calls;
}

test("PRM-1005: a fast claude-opus-5-5 turn refused for usage credits is answered by one more request at standard speed", async (t) => {
  const calls = await fastTurn(
    t,
    "claude-opus-5-5",
    (call) => call.body.speed === "fast",
    { type: "rate_limit_error", message: "Usage credits are required for fast mode." },
    () => sse(textReplyEvents("recovered")),
  );
  assert.deepEqual(
    calls.map((call) => call.beta.split(",").includes("fast-mode-2026-02-01")),
    calls.map((_, index) => index < calls.length - 1),
  );
  assert.equal("speed" in calls.at(-1)!.body, false);
});

test("PRM-1006: a fast turn rate-limited for another reason is also answered by one request without the fast setting", async (t) => {
  const minute = await fastTurn(
    t,
    "claude-opus-5-5",
    (call) => call.body.speed === "fast",
    { type: "rate_limit_error", message: "Number of request tokens has exceeded your per-minute rate limit" },
    () => sse(textReplyEvents("recovered")),
  );
  assert.equal("speed" in minute.at(-1)!.body, false);
  const tier = await fastTurn(
    t,
    "gpt-5.6-sol",
    (call) => call.body.service_tier === "priority",
    { type: "rate_limit_exceeded", code: "rate_limit_exceeded", message: "Rate limit reached" },
    () => openaiReply("recovered"),
    { server: viaGateway, sentAs: "sol-route" },
  );
  assert.equal("service_tier" in tier.at(-1)!.body, false);
});

test("PRM-20: a mail token stays out of every shared conversation, even an Open one where the owner speaks", async () => {
  const hosts = [...PROVIDERS.google!.hosts, ...PROVIDERS.microsoft!.hosts].filter(isPersonalMailHost);
  assert.ok(hosts.length >= 2);
  for (const host of [...hosts, "api.github.com"])
    await keychain().setConnectorToken(host, "U1", { accessToken: "mail_U1", expiresAt: later() });
  for (const host of hosts) {
    const probe = command(lacks(connectorEnvKey(host)), [connectorHandle(host)]);
    for (const where of ["channel", "group"] as const) {
      for (const origin of [{ kind: "human" }, { kind: "ambient", live: true }] as const) {
        assert.match(await refusal(probe, where, "U1", { origin }), /not available/, `${host} ${where}`);
        assert.equal(await reply(command(lacks(connectorEnvKey(host))), where, "U1", { origin }), "absent");
      }
    }
    assert.equal(await reply(probe), "present", host);
  }
  const github = command(holds(envKey("api.github.com"), "mail_U1"), [connectorHandle("api.github.com")]);
  assert.equal(await reply(github, "channel"), "own");
  assert.equal(await reply(github, "group"), "own");
});

test("PRM-490: own-key use is audited, and a connector, a key and a login file granted to the channel reach its commands off the room computer", async () => {
  const own = await keychain().save({ ownerId: "U1", service: "own-cli", secret: "own_U1", envKey: "OWN_TOKEN" });
  const uses = async () =>
    (await events("keychain.open_speaker_use")).filter((event) => event.principalId === "U1").length;
  const earlier = await uses();
  assert.equal(await reply(command(holds("OWN_TOKEN", "own_U1"), [credentialHandle(own)]), "channel"), "own");
  await settle(async () => (await uses()) > earlier, 3_000).catch(() => undefined);
  assert.equal((await uses()) - earlier, 1);

  await keychain().setConnectorToken("api.github.com", "U2", { accessToken: "granted_gh_U2", expiresAt: later() });
  const connectorId = (await keychain().listConnectorsByOwners(["U2"]))
    .get("U2")!
    .find((c) => c.host === "api.github.com")!.credentialId;
  const npm = await keychain().save({ ownerId: "U2", service: "npm", secret: "npm_U2", envKey: "NPM_TOKEN" });
  const login = await keychain().save({
    ownerId: "U2",
    service: "custom-cli",
    files: [{ path: ".custom-cli/auth", contentBase64: Buffer.from("file_U2").toString("base64") }],
  });
  for (const credentialId of [connectorId, npm.id, login.id])
    await keychain().createGrant({
      credentialId,
      ownerId: "U2",
      audienceScopeId: "channel:C1",
      mode: "standing",
      purpose: "room work",
    });
  const connector = (await keychain().getCredential(connectorId))!;
  const github = holds("VAULT_TOKEN_API_GITHUB_COM", "granted_gh_U2");
  assert.equal(await reply(command(github, [credentialHandle(connector)]), "channel"), "own");
  const write = `python3 -c 'open("room-only.txt","w").write("room"); print("written")'`;
  assert.equal(await reply(`!run ${write}`, "channel"), "written");
  const where = `python3 -c 'import os; print("room" if os.path.exists("room-only.txt") else "isolated")'`;
  assert.equal(await reply(`!run ${where}`, "channel"), "room");
  const room = (await scripted.built.sandboxResources.list("U1", "channel:C1")).defaultSandboxId!;
  assert.equal(await reply(command(where, [], room), "channel"), "room");
  for (const computer of [undefined, room]) {
    const npmUse = command(`echo "$(${holds("NPM_TOKEN", "npm_U2")}) $(${where})"`, [credentialHandle(npm)], computer);
    assert.equal(await reply(npmUse, "channel"), "own isolated", computer);
    const loginUse = command(`echo "$(cat "$HOME/.custom-cli/auth") $(${where})"`, [credentialHandle(login)], computer);
    assert.equal(await reply(loginUse, "channel"), "file_U2 isolated", computer);
  }
});

test("PRM-491: connector:api.github.com:default gives the speaker's own GitHub token in a shared channel and group", async () => {
  for (const actor of ["U1", "U2"])
    await keychain().setConnectorToken("api.github.com", actor, {
      accessToken: `github_${actor}`,
      expiresAt: later(),
    });
  const own = (actor: string) =>
    command(holds("VAULT_TOKEN_API_GITHUB_COM", `github_${actor}`), ["connector:api.github.com:default"]);
  for (const origin of [{ kind: "human" }, { kind: "ambient", live: true }] as const) {
    for (const actor of ["U1", "U2"])
      assert.equal(await reply(own(actor), "channel", actor, { origin }), "own", `${actor} ${origin.kind}`);
    assert.equal(await reply(own("U1"), "group", "U1", { origin }), "own", `group ${origin.kind}`);
  }
});

test("PRM-628: a live DM command gets the selected Gmail token, none unselected, and a channel refuses the selection", async () => {
  await keychain().setConnectorToken("gmail.googleapis.com", "U1", { accessToken: "u1-gmail", expiresAt: later() });
  const key = envKey("gmail.googleapis.com");
  const selected = command(holds(key, "u1-gmail"), ["connector:gmail.googleapis.com:default"]);
  assert.equal(await reply(selected), "own");
  assert.equal(await reply(command(lacks(key))), "absent");
  assert.match(await refusal(selected, "channel"), /not available/);
});

function ranCommands(t: TestContext, built: Built) {
  const ran: string[] = [];
  const run = built.sandbox.run.bind(built.sandbox);
  t.mock.method(built.sandbox, "run", async (...args: Parameters<typeof run>) => {
    ran.push(args[1]);
    return run(...args);
  });
  return (mark: string) => ran.filter((cmd) => cmd.includes(mark)).length;
}

test("PRM-170: a key is taken after the command's rules and workspace, and a canceled or conflicting command neither runs nor uses it", async (t) => {
  const once = await granted("channel:C1", "STEP_TOKEN", "first", "once");
  const twin = await granted("channel:C1", "STEP_TOKEN", "second", "standing");
  const ran = ranCommands(t, scripted.built);
  const taken = async () =>
    (await events("keychain.materialize")).filter((event) => event.resource.startsWith(once.handle)).length;
  const run = command("echo MARKED", [once.handle]);

  await scripted.built.config.setCommandPolicy("org:default-org", {
    mode: "denylist",
    rules: [{ pattern: "MARKED", decision: "deny", reason: "not this one" }],
  });
  assert.match(await refusal(run, "channel"), /not this one/);
  await scripted.built.config.setCommandPolicy("org:default-org", { mode: "denylist", rules: [] });
  assert.deepEqual([await taken(), await statusOf(once.grantId), ran("MARKED")], [0, "active", 0]);

  let broken = true;
  tapProvision(scripted.built.sandbox, (opts) => {
    if (broken && opts?.scratch) throw new Error("no machine here");
  });
  assert.match(await refusal(run, "channel"), /no machine here/);
  broken = false;
  assert.deepEqual([await taken(), await statusOf(once.grantId), ran("MARKED")], [0, "active", 0]);

  assert.match(
    await refusal(command("echo MARKED", [once.handle, twin.handle]), "channel"),
    /conflicting environment key/,
  );
  assert.deepEqual([await statusOf(once.grantId), ran("MARKED")], ["active", 0]);
  assert.equal(await reply(run, "channel"), "MARKED");
  assert.deepEqual([await statusOf(once.grantId), ran("MARKED")], ["used", 1]);

  const halted = await granted("channel:C1", "HALT_TOKEN", "third", "once", pi.built.keychain!);
  const piRan = ranCommands(t, pi.built);
  let asked = false;
  model(t, () => {
    const events = asked
      ? textReplyEvents("finished")
      : toolUseEvents("call_1", "execute", { command: "echo HALTED", purpose: "check", credentials: [halted.handle] });
    asked = true;
    return sse(events);
  });
  const canceled = turnBody("use the key", "channel", "U1", { surface: "web" });
  const chain = pi.built.keychain!;
  const original = chain.prepareMaterialize.bind(chain);
  let halting = true;
  let halts = 0;
  const aborted = t.mock.method(AgentSession.prototype, "abort");
  t.mock.method(chain, "prepareMaterialize", async (...args: Parameters<typeof original>) => {
    const prepared = await original(...args);
    if (halting) {
      await stop(canceled.conversation.threadRef, () => aborted.mock.callCount() > 0);
      halts++;
    }
    return prepared;
  });
  await post(pi, canceled, "U1");
  assert.equal(halts, 1);
  assert.deepEqual([(await pi.built.keychain!.getGrant(halted.grantId))!.status, piRan("HALTED")], ["active", 0]);
  halting = false;
  asked = false;
  const resumed = await post(pi, turnBody("use the key", "channel", "U1", { surface: "web" }), "U1");
  assert.equal(resumed.reply, "finished", JSON.stringify(resumed));
  assert.deepEqual([(await pi.built.keychain!.getGrant(halted.grantId))!.status, piRan("HALTED")], ["used", 1]);
});

test("PRM-171: one one-time key per command, spent only after the others hold up, and a revoked key is refused", async (t) => {
  const first = await granted("channel:C1", "ONE_TOKEN", "one", "once");
  const second = await granted("channel:C1", "TWO_TOKEN", "two", "once");
  const standing = await granted("channel:C1", "KEPT_TOKEN", "kept", "standing");
  const ran = ranCommands(t, scripted.built);
  const use = (...handles: string[]) => command("echo SPENT", handles);

  assert.match(await refusal(use(first.handle, second.handle), "channel"), /at most one single-use/);
  assert.deepEqual(
    [await statusOf(first.grantId), await statusOf(second.grantId), ran("SPENT")],
    ["active", "active", 0],
  );

  const chain = keychain();
  const original = chain.prepareMaterialize.bind(chain);
  const revoking = t.mock.method(chain, "prepareMaterialize", async (...args: Parameters<typeof original>) => {
    const prepared = await original(...args);
    if (args[0] === standing.grantId) assert.ok(await chain.revokeGrant("U2", standing.grantId));
    return prepared;
  });
  assert.match(await refusal(use(first.handle, standing.handle), "channel"), /revoked/);
  revoking.mock.restore();
  assert.deepEqual([await statusOf(first.grantId), ran("SPENT")], ["active", 0]);

  assert.match(await refusal(use(standing.handle), "channel"), /not available/);
  assert.equal(ran("SPENT"), 0);
  assert.equal(await reply(use(first.handle), "channel"), "SPENT");
  assert.deepEqual([await statusOf(first.grantId), ran("SPENT")], ["used", 1]);
});

test("PRM-1329: execute fails for a handle the turn lacks, for two values of one key, and for a key that sets QM_ACTOR", async (t) => {
  const save = async (envName: string, value: string) =>
    credentialHandle(
      await keychain().save({ ownerId: "U1", service: `svc-${randomUUID()}`, secret: value, envKey: envName }),
    );
  const one = await save("PAIR_TOKEN", "one");
  const two = await save("PAIR_TOKEN", "two");
  const actor = await save("QM_ACTOR", "someone-else");
  const ran = ranCommands(t, scripted.built);
  const use = (...handles: string[]) => command("echo ASKED", handles);

  assert.match(await refusal(use("kc_missing")), /credential handle is not available/);
  assert.match(await refusal(use(one, two)), /conflicting environment key: PAIR_TOKEN/);
  assert.match(await refusal(use(actor)), /cannot set the run identity: QM_ACTOR/);
  assert.equal(ran("ASKED"), 0);
  assert.equal(await reply(use(one)), "ASKED");
  assert.equal(await reply(use(two)), "ASKED");
  assert.equal(await reply(command(holds("QM_ACTOR", "U1"))), "own");
});
