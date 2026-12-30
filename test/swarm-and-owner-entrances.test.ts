import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomUUID } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { createServer } from "../src/api/server.ts";
import { installPrincipalLinks } from "../src/directory/person.ts";
import { CAPABILITY_TTL_MS, CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import type { CapabilityClaims } from "../src/auth/capability-token.ts";
import { personalScope, scopeId, type ScopeId } from "../src/types.ts";
import type { SessionSyscalls } from "../src/sessions/session-syscalls.ts";
import { testCore } from "./support/build-app.ts";
import { browserSessionCookie, browserSessionDeps, portalIdentityHeader } from "./support/browser-session.ts";
import { channelPair, privateRoom, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { close, listen } from "./support/http-server.ts";
import { createMockAgent } from "./support/mock-agent.ts";
import { assertInsideRequest, rerouteOutsideConnections } from "./support/outside-vendors.ts";
import { settle } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";

const network = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  assertInsideRequest(new URL(input instanceof Request ? input.url : String(input)));
  return network(input, init);
};
const outside = rerouteOutsideConnections();
after(() => {
  globalThis.fetch = network;
  outside.restore();
});

const main = signedServer("swarm-entrance");
const { built, signed } = main;
const restarted = signedServer("swarm-entrance", {
  config: { databaseUrl: main.config.databaseUrl, dataDir: main.config.dataDir },
});

const web = createServer(built.app, {
  ...testCore(built),
  ...browserSessionDeps,
  signingSecret: main.signingSecret,
  capabilitySecret: main.config.capabilitySecret,
  portalIdentitySecret: main.identitySecret,
  requireSignedPortalIdentity: true,
});
let webBase = "";
before(async () => {
  webBase = await listen(web);
});
after(async () => {
  await close(web);
});

const listed = new Set<string>();
const people = (...ids: string[]) => {
  for (const id of ids) listed.add(id);
  return seedMembers(
    built.app,
    [...listed].map((id) => testMember(id)),
  );
};
const sweep = () => built.swarms!.sweep();

type Root = { person: string; scope: ScopeId; channel?: string; id: string; threadRef: string };

async function rootSession(person = "alice", channel?: string): Promise<Root> {
  await people(person);
  const scope = channel ? scopeId("channel", channel) : personalScope(person);
  const threadRef = `web:${person}:${randomUUID()}`;
  const kind = channel ? "channel" : "dm";
  const session = await built.sessions.getOrCreateByThread(threadRef, kind, scope, undefined, "web");
  await built.sessions.addParticipant(session.id, person);
  return { person, scope, channel, id: session.id, threadRef };
}

async function turnOf(root: Root, guests: string[] = []) {
  const actor = { id: root.person, type: "internal" as const };
  const audience = [actor, ...guests.map((id) => ({ id, type: "guest" as const }))];
  const conversation = root.channel
    ? { kind: "channel" as const, channelRef: root.channel, threadRef: root.threadRef, audience }
    : { kind: "dm" as const, threadRef: root.threadRef, audience };
  const request = { surface: "web", actor, conversation, origin: { kind: "human" as const }, text: "run it" };
  const { run } = await built.runs.enqueue({ sessionId: root.threadRef, request });
  return claimsFor(run.id, root.scope, root.id, root.threadRef);
}

async function claimsFor(runId: string, scope: ScopeId, sessionId: string, threadRef: string) {
  const run = (await built.runs.claimById(runId, "entrance-worker", 600_000))!;
  const claims: CapabilityClaims = {
    actorId: run.request.actor.id,
    scopeId: scope,
    audienceScopeId: scope,
    aud: CONTROL_PLANE_AUD,
    sessionId,
    threadRef,
    runId,
    runAttempt: run.attempts,
    runLeaseToken: run.leaseToken!,
    internalAudience: true,
    personAuthority: true,
    exp: Date.now() + CAPABILITY_TTL_MS,
  };
  return claims;
}

async function ai(claims: CapabilityClaims, server = main) {
  const token = await mintCapabilityToken(claims, main.config.capabilitySecret!);
  const headers = { "x-agent-capability": token, "content-type": "application/json" };
  const post = (body: Json) => server.send("POST", "/v1/swarm", headers, JSON.stringify(body));
  return {
    post,
    see: () => server.send("GET", "/v1/swarm", headers),
    read: (query = "") => server.send("GET", `/v1/swarm?read=1${query}`, headers),
    spawn: (requestId: string, more: Json = {}) => post({ action: "spawn", requestId, text: "Work", ...more }),
    say: (requestId: string, more: Json = {}) =>
      post({ action: "send", requestId, text: "News", audience: "all", ...more }),
    control: (memberId: string, state: string) => post({ action: "control", memberId, state }),
  };
}
type Ai = Awaited<ReturnType<typeof ai>>;

const answer = (res: { status: number; json: Json }) => [res.status, res.json.error];
const ok = (res: { status: number; json: Json }, status = 200) => {
  assert.equal(res.status, status, JSON.stringify(res.json));
  return res.json;
};
const refused = (res: { status: number; json: Json }, message: RegExp) => {
  assert.equal(res.status, 400, JSON.stringify(res.json));
  assert.match(res.json.error, message);
};
const peers = async (agent: Ai) => ok(await agent.see()).peers as Json[];
const messages = async (agent: Ai) => ok(await agent.read()).messages as Json[];
const roundsFor = async (member: string) =>
  (await built.runs.list({ limit: 1_000 })).filter((run) => run.request.swarm?.recipientId === member);

async function started(extra: Json = {}, root?: Root) {
  root ??= await rootSession();
  const claims = await turnOf(root);
  const agent = await ai(claims);
  const members = ok(await agent.spawn("initial", extra), 202).members as Json[];
  await sweep();
  return { root, claims, agent, members, workers: members.map((member) => member.id as string) };
}

async function childAi(agent: Ai, scope: ScopeId, id: string) {
  const member = (await peers(agent)).find((peer) => peer.id === id)!;
  const [round] = await roundsFor(id);
  return ai(await claimsFor(round!.id, scope, member.sessionId, member.threadRef));
}

test("PRM-277: swarm requests are taken only from a running round of the swarm", async () => {
  const stopped: Array<[string, (run: string, lease: string) => Promise<unknown>]> = [
    ["waiting", (run, lease) => built.runs.releaseLease(run, lease)],
    ["finished", (run, lease) => built.runs.complete(run, lease, { status: "ok", reply: "done" })],
    ["failed", (run, lease) => built.runs.fail(run, lease, "broke", { retry: false })],
    ["expired", (run, lease) => built.runs.heartbeat(run, lease, -1)],
  ];
  const operations = (agent: Ai) => [
    () => agent.see(),
    () => agent.read(),
    () => agent.spawn("later"),
    () => agent.say("later"),
    () => agent.post({ action: "context", context: { note: "mine" } }),
  ];
  for (const [name, stop] of stopped) {
    const { root, claims, agent } = await started();
    await stop(claims.runId!, claims.runLeaseToken!);
    for (const operation of operations(agent))
      assert.deepEqual(answer(await operation()), [400, "active capability run required"], name);
    const run = claims.runId!;
    if (name === "expired") await built.runs.heartbeat(run, claims.runLeaseToken!, 600_000);
    let restored = claims;
    if (name === "waiting") restored = await claimsFor(run, root.scope, root.id, root.threadRef);
    if (name === "finished" || name === "failed") restored = await turnOf(root);
    const running = await ai(restored);
    assert.deepEqual([(await peers(running)).length, (await messages(running)).length], [2, 1], name);
    assert.deepEqual((await peers(running))[0]!.context, {}, name);
    for (const operation of operations(running)) assert.ok((await operation()).status < 300, name);
  }
});

test("PRM-277: a round handed to another worker after acceptance makes no swarm", async () => {
  const root = await rootSession();
  const claims = await turnOf(root);
  const agent = await ai(claims);
  const list = built.sandboxResources.list;
  let replacement: CapabilityClaims | undefined;
  built.sandboxResources.list = async (...args) => {
    built.sandboxResources.list = list;
    await built.runs.releaseLease(claims.runId!, claims.runLeaseToken!);
    replacement = await claimsFor(claims.runId!, root.scope, root.id, root.threadRef);
    return list(...args);
  };
  assert.deepEqual(answer(await agent.spawn("initial")), [400, "active capability run required"]);
  const running = await ai(replacement!);
  refused(await running.see(), /swarm not found/);
  ok(await running.spawn("initial"), 202);
});

test("PRM-277: a swarm is not shown to a claim of another conversation, person or owner, or without the round", async () => {
  await people("alice", "bob");
  await seedChannels(built.app, [privateRoom("C9", "eng")], [channelPair("C9", "alice"), channelPair("C9", "bob")]);
  const root = await rootSession("alice", "C9");
  await built.sessions.addParticipant(root.id, "bob");
  const { claims, agent } = await started({}, root);
  const other = await rootSession("alice", "C9");
  const claimed: Array<[Partial<CapabilityClaims>, RegExp]> = [
    [{ threadRef: other.threadRef, sessionId: other.id }, /capability run mismatch/],
    [{ actorId: "bob" }, /capability run mismatch/],
    [{ scopeId: personalScope("alice") }, /session-bound capability required/],
    [{ runId: undefined }, /session-bound capability required/],
  ];
  for (const [claim, why] of claimed) {
    refused(await (await ai({ ...claims, ...claim })).see(), why);
    ok(await agent.see());
  }
});

test("PRM-277: seeing and reading are refused when the scope decision says no, also during a waiting read", async () => {
  const { root, claims } = await started({}, await rootSession("carol"));
  await built.runs.complete(claims.runId!, claims.runLeaseToken!, { status: "ok", reply: "done" });
  const mixed = await turnOf(root, ["gary"]);
  const withGuest = await ai(mixed);
  assert.deepEqual(answer(await withGuest.see()), [400, "scope access denied"]);
  assert.deepEqual(answer(await withGuest.read()), [400, "scope access denied"]);
  await built.runs.complete(mixed.runId!, mixed.runLeaseToken!, { status: "ok", reply: "done" });
  const internal = await ai(await turnOf(root));
  ok(await internal.see());
  ok(await internal.read());
  const refresh = built.identity.refresh;
  let checks = 0;
  built.identity.refresh = (...args) => (checks++, refresh(...args));
  const waiting = internal.read("&after=1&waitMs=10000");
  await settle(() => checks >= 4);
  built.identity.refresh = refresh;
  ok(await signed(null, "POST", "/v1/principals/carol/deactivate"));
  assert.deepEqual(answer(await waiting), [400, "scope access denied"]);
  ok(await signed(null, "POST", "/v1/principals/carol/reactivate"));
  assert.deepEqual(ok(await internal.read("&after=1")).messages, []);
});

test("PRM-277: people added to the root or a child conversation lose the swarm's messages there", async () => {
  await people("bob");
  const { root, agent, members, workers } = await started({ count: 2 });
  await built.sessions.addParticipant(root.id, "bob");
  refused(await agent.read(), /swarm roster changed/);
  await built.sessions.removeParticipant(root.id, "bob");
  assert.equal((await messages(agent)).length, 1);
  const child = await childAi(agent, root.scope, workers[0]!);
  const childSession = (await peers(agent)).find((peer) => peer.id === members[0]!.id)!.sessionId;
  await built.sessions.addParticipant(childSession, "bob");
  const narrowed = ok(await agent.say("narrowed"), 202).message;
  assert.deepEqual([...narrowed.audience].sort(), [root.id, workers[1]].sort());
  refused(await child.read(), /swarm session roster changed/);
  await built.sessions.removeParticipant(childSession, "bob");
  assert.equal((await messages(child)).length, 2);
  assert.ok(ok(await agent.say("restored"), 202).message.audience.includes(workers[0]));
});

test("PRM-276: a paused child gets no message until resumed, and a stopped child stays stopped", async () => {
  const root = await rootSession();
  const agent = await ai(await turnOf(root));
  const [worker, sibling] = (ok(await agent.spawn("initial", { count: 2 }), 202).members as Json[]).map((m) => m.id);
  const person = (memberId: string, state: string) =>
    signed("alice", "POST", `/v1/sessions/${root.id}/swarm`, { action: "control", memberId, state });
  ok(await person(worker, "paused"));
  await sweep();
  ok(await agent.say("while-paused", { audience: [worker] }), 202);
  await sweep();
  assert.deepEqual([(await roundsFor(worker)).length, (await roundsFor(sibling)).length], [0, 1]);
  ok(await person(worker, "active"));
  await sweep();
  assert.equal((await roundsFor(worker)).length, 2);
  ok(await person(worker, "stopped"));
  assert.equal((await roundsFor(worker)).length, 0);
  refused(await person(worker, "active"), /cannot be resumed/);
  assert.equal((await peers(agent)).find((peer) => peer.id === worker)!.control, "stopped");
  ok(await agent.say("after-stop", { audience: [worker] }), 202);
  await sweep();
  assert.equal((await roundsFor(worker)).length, 0);
  ok(await person(sibling, "paused"));
  ok(await person(sibling, "active"));
});

test("PRM-276: with 120 children, pausing or stopping the root's children passes a message to none", async () => {
  const root = await rootSession();
  const agent = await ai(await turnOf(root));
  const members = ok(await agent.spawn("wide", { count: 120, settings: { agents: 128 } }), 202).members as Json[];
  assert.equal(members.filter((member) => member.parentId === root.id).length, 120);
  const all = async (state: string) => {
    for (const member of members) ok(await agent.control(member.id, state));
  };
  const rounds = async () =>
    (await built.runs.list({ limit: 1_000 })).filter((run) => run.request.swarm?.swarmId === root.id).length;
  await all("paused");
  const inState = async (state: string) =>
    (await peers(agent)).filter((peer) => peer.parentId === root.id && peer.state === state);
  for (let patrol = 0; patrol < 10 && (await inState("reserved")).length; patrol++) await sweep();
  const ready = await inState("ready");
  assert.ok(ready.length >= 110, `${ready.length}`);
  await sweep();
  assert.deepEqual([await rounds(), (await messages(agent)).length], [0, 1]);
  ok(await agent.control(ready[0]!.id, "active"));
  await sweep();
  assert.equal(await rounds(), 1);
  await all("stopped");
  await sweep();
  assert.deepEqual([await rounds(), (await messages(agent)).length], [0, 1]);
});

test("PRM-278: an expired swarm shows its messages but takes no child or message and makes no round", async () => {
  const { root, agent, workers } = await started({ settings: { lifetimeMs: 60_000 } });
  ok(await agent.say("before-expiry", { audience: [workers[0]] }), 202);
  const now = Date.now;
  Date.now = () => now() + 120_000;
  try {
    await sweep();
    assert.equal((await messages(agent)).length, 2);
    refused(await agent.spawn("late"), /expired/);
    refused(await agent.say("late"), /expired/);
    await sweep();
    assert.deepEqual([(await peers(agent)).length, (await messages(agent)).length], [2, 2]);
    assert.equal(
      (await built.runs.list({ limit: 1_000 })).filter((r) => r.request.swarm?.swarmId === root.id).length,
      1,
    );
  } finally {
    Date.now = now;
  }
  ok(await agent.spawn("late"), 202);
  ok(await agent.say("late"), 202);
});

test("PRM-279: a repeated spawn or send under one request number gathers into one, across retries and restarts", async () => {
  const root = await rootSession();
  const claims = await turnOf(root);
  const agent = await ai(claims);
  const again = await ai(claims, restarted);
  const child = (res: { status: number; json: Json }) => ok(res, 202).members[0].id;
  const record = built.auditLog.record;
  built.auditLog.record = () => {
    built.auditLog.record = record;
    throw new Error("reply lost");
  };
  refused(await agent.spawn("one"), /reply lost/);
  const [first, second] = await Promise.all([agent.spawn("one"), agent.spawn("one")]);
  assert.deepEqual([child(second), child(await again.spawn("one"))], [child(first), child(first)]);
  assert.equal((await peers(agent)).length, 2);
  refused(await agent.spawn("one", { text: "Different" }), /requestId reused/);
  assert.equal((await peers(agent)).length, 2);
  await sweep();
  const said = (res: { status: number; json: Json }) => ok(res, 202).message.id;
  const [sent, resent] = await Promise.all([agent.say("m"), agent.say("m")]);
  assert.deepEqual([said(resent), said(await again.say("m"))], [said(sent), said(sent)]);
  refused(await agent.say("m", { text: "Different" }), /requestId reused/);
  assert.equal((await messages(agent)).length, 2);
});

test("PRM-279: a restarted core's patrol overlapping an earlier one makes no second round", async () => {
  const agent = await ai(await turnOf(await rootSession()));
  const [worker] = ok(await agent.spawn("one"), 202).members as Json[];
  const enqueue = built.runs.enqueue;
  built.runs.enqueue = async (input) => {
    built.runs.enqueue = enqueue;
    await enqueue(input);
    await restarted.built.swarms!.sweep();
    throw new Error("patrol died before noting the round");
  };
  await sweep();
  assert.equal((await roundsFor(worker!.id)).length, 1);
  await Promise.all([restarted.built.swarms!.sweep(), sweep()]);
  assert.equal((await roundsFor(worker!.id)).length, 1);
});

test("PRM-279: requests past the cap on waking messages or on messages are refused", async () => {
  const { agent } = await started({ settings: { messages: 4, notifications: 2 } });
  ok(await agent.say("wakes"), 202);
  refused(await agent.say("too-many-wakes"), /notification budget/);
  assert.equal((await messages(agent)).length, 2);
  ok(await agent.say("too-many-wakes", { wake: false }), 202);
  ok(await agent.say("fourth", { wake: false }), 202);
  refused(await agent.say("fifth", { wake: false }), /message budget/);
  assert.equal((await messages(agent)).length, 4);
  ok(await agent.spawn("raise", { settings: { messages: 8, notifications: 8 } }), 202);
  ok(await agent.say("fifth", { wake: false }), 202);
});

test("PRM-357: the root cannot be stopped, and a child operates only itself and the children under it", async () => {
  const { root, agent, workers } = await started({ count: 2 });
  const [first, second] = workers as [string, string];
  const child = await childAi(agent, root.scope, first);
  const grandchild = ok(await child.spawn("under"), 202).members[0].id;
  refused(await agent.control(root.id, "stopped"), /root session cannot be controlled/);
  refused(await child.control(second, "stopped"), /themselves or their descendants/);
  refused(await child.control(root.id, "stopped"), /root session cannot be controlled/);
  assert.deepEqual(
    (await peers(agent)).map((peer) => peer.control),
    [undefined, undefined, undefined, undefined],
  );
  ok(await child.control(grandchild, "stopped"));
  ok(await child.control(first, "paused"));
  ok(await agent.control(second, "stopped"));
});

test("PRM-357: the web screen passes on seeing and controlling children, and refuses waking, sending and context", async () => {
  const { root, agent, workers } = await started();
  const screen = async (method: string, body?: Json, cookie = browserSessionCookie("alice")) => {
    const res = await fetch(`${webBase}/api/sessions/${root.id}/swarm`, {
      method,
      headers: { cookie, origin: browserSessionDeps.portalUrl, "content-type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    return { status: res.status, json: (await res.json()) as Json };
  };
  assert.equal(ok(await screen("GET")).peers.length, 2);
  assert.equal(
    ok(await screen("POST", { action: "control", memberId: workers[0], state: "paused" })).member.control,
    "paused",
  );
  assert.equal((await screen("GET", undefined, "")).status, 401);
  const service = built.swarms!;
  const { spawn, send: deliver, context } = service;
  const passed: string[] = [];
  service.spawn = (...args) => (passed.push("spawn"), spawn(...args));
  service.send = (...args) => (passed.push("send"), deliver(...args));
  service.context = (...args) => (passed.push("context"), context(...args));
  const bodies: Json[] = [
    { action: "spawn", requestId: "screen", text: "Work" },
    { action: "send", requestId: "screen", text: "News", audience: "all" },
    { action: "context", context: { note: "screen" } },
  ];
  for (const body of bodies)
    assert.deepEqual(answer(await screen("POST", body)), [400, "only swarm controls are available here"]);
  assert.deepEqual(passed, []);
  assert.deepEqual([(await peers(agent)).length, (await messages(agent)).length], [2, 1]);
  for (const body of bodies) assert.ok((await agent.post(body)).status < 300);
  assert.deepEqual(passed, ["spawn", "send", "context"]);
  Object.assign(service, { spawn, send: deliver, context });
});

const googleDay = (minutes: number) => ({ dateTime: new Date(Date.now() + minutes * 60_000).toISOString() });

test("PRM-1398: the agenda answers coming events, not_connected, unavailable, and 404 while impersonating", async (t) => {
  await people("dana", "erin");
  for (const person of ["dana", "erin"])
    await built.featureFlags.setEnabled("meeting_recorder", personalScope(person), true, "dana");
  await built.connectorTokens.setConnectorToken(
    "www.googleapis.com",
    "dana",
    { accessToken: "dana-token" },
    "personal",
  );
  const realFetch = globalThis.fetch;
  let status = 200;
  t.mock.method(globalThis, "fetch", async (url: string | URL, init?: RequestInit) => {
    if (!String(url).startsWith("https://www.googleapis.com/")) return realFetch(url, init);
    const event = (id: string, from: number) => ({
      id,
      summary: id,
      hangoutLink: "https://meet.google.com/abc-defg-hij",
      start: googleDay(from),
      end: googleDay(from + 30),
    });
    return Response.json({ items: [event("over", -90), event("Board call", 60)] }, { status });
  });
  const agenda = async (person: string, headers: Record<string, string> = {}) => {
    const res = await signed(person, "GET", "/v1/web/meeting-agenda", undefined, headers);
    return [res.status, res.json.calendar, res.json.events?.map((event: Json) => event.title)];
  };
  assert.deepEqual(await agenda("dana"), [200, "connected", ["Board call"]]);
  assert.deepEqual(await agenda("erin"), [200, "not_connected", undefined]);
  status = 500;
  assert.deepEqual(await agenda("dana"), [200, "unavailable", []]);
  status = 200;
  const impersonating = portalIdentityHeader(main.identitySecret, "dana", { imp: "erin" });
  assert.deepEqual(await agenda("dana", impersonating), [404, undefined, undefined]);
});

async function consent(person: string, provider: string, accountType: string) {
  await people(person);
  const redirect = `https://qm.example.com/v1/connectors/oauth/${provider}/callback`;
  const query = `principalId=${person}&accountType=${accountType}&redirectUri=${encodeURIComponent(redirect)}`;
  const res = await signed(person, "GET", `/v1/connectors/oauth/${provider}/start?${query}`);
  return new URL(ok(res).authorizeUrl);
}

function configured(provider: string, domain?: string) {
  process.env[`${provider}_OAUTH_CLIENT_ID`] = `${provider.toLowerCase()}-client`;
  process.env[`${provider}_OAUTH_CLIENT_SECRET`] = "plain plain plain";
  if (domain) process.env.GOOGLE_WORKSPACE_DOMAIN = domain;
}

test("PRM-1402: a company Google connection asks for the domain, takes its accounts and refuses others", async (t) => {
  configured("GOOGLE", "example.com");
  let claims: Json = {};
  const part = (value: Json) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const google = createHttpServer((_request, response) => {
    const idToken = `${part({ alg: "none" })}.${part(claims)}.x`;
    response.setHeader("content-type", "application/json");
    response.end(JSON.stringify({ access_token: "granted", id_token: idToken }));
  });
  outside.rerouted.set("https://oauth2.googleapis.com", await listen(google));
  t.after(() => close(google));
  const connect = async (person: string, account: Json) => {
    claims = account;
    const asked = await consent(person, "google", "company");
    assert.equal(asked.searchParams.get("hd"), "example.com");
    const state = asked.searchParams.get("state")!;
    const res = await signed(person, "GET", `/v1/connectors/oauth/google/callback?code=good&state=${state}`);
    const status = await signed(person, "GET", `/v1/connectors/oauth/status?principalId=${person}`);
    return { ...res, connected: JSON.stringify(ok(status)).includes("company") };
  };
  for (const [person, account] of [
    ["frank", { hd: "other.test" }],
    ["grace", {}],
  ] as const) {
    const out = await connect(person, account);
    assert.deepEqual([out.status, out.json.error, out.connected], [400, "oauth_callback_failed", false]);
    assert.match(out.json.message, /not in the example\.com workspace/);
  }
  const own = await connect("heidi", { hd: "example.com" });
  assert.deepEqual([own.status, own.json.ok], [200, true], JSON.stringify(own.json));
  assert.equal(own.connected, true);
});

test("PRM-332: connecting Slack asks for files:read", async () => {
  configured("SLACK");
  const asked = await consent("ivan", "slack", "default");
  assert.equal(asked.origin + asked.pathname, "https://slack.com/oauth/v2/authorize");
  assert.ok(asked.searchParams.get("user_scope")!.split(" ").includes("files:read"));
});

const mock = createMockAgent();
let held: { started: (calls: SessionSyscalls) => void; release: Promise<void>; thread: string } | undefined;
const tools = signedServer("syscalls-entrance", {
  config: { apiBaseUrl: "http://127.0.0.1:1", memoryCapture: "off" },
  app: {
    agent: {
      ...mock,
      runTurn: async (turn) => {
        if (held && turn.session.threadRef === held.thread) {
          held.started(turn.tools.sessionSyscalls!);
          await held.release;
        }
        return mock.runTurn(turn);
      },
    },
  },
});

async function inTurn(thread: string, work: (calls: SessionSyscalls) => Promise<void>) {
  const calls = Promise.withResolvers<SessionSyscalls>();
  const release = Promise.withResolvers<void>();
  held = { started: calls.resolve, release: release.promise, thread };
  const audience = [{ externalId: "U1" }, { externalId: "U2" }];
  const turn = tools.signed(null, "POST", "/v1/turns", {
    surface: "slack",
    actor: { externalId: "U1" },
    conversation: {
      kind: "channel",
      channelRef: "C-LIVE",
      threadRef: thread,
      audience,
      publishMembers: [{ externalId: "alice@example.com" }, { externalId: "U2" }],
    },
    text: "look around",
  });
  try {
    const first = await Promise.race([calls.promise, turn.then((res) => assert.fail(JSON.stringify(res.json)))]);
    await work(first);
  } finally {
    held = undefined;
    release.resolve();
    ok(await turn);
  }
}

const refusalOf = (result: { ok: boolean; message?: unknown }) => (result.ok ? "not refused" : String(result.message));

test("PRM-1085: subagent syscalls follow the channel's live members and never reach other private or other-tree work", async () => {
  const app = tools.built;
  installPrincipalLinks(app.principalLinks);
  await app.principalLinks.link({ principalId: "U1", canonicalId: "alice@example.com", evidence: "t", linkedBy: "a" });
  await app.identity.refresh(true);
  await seedMembers(app.app, [
    ...["alice@example.com", "U2", "U3"].map((id) => testMember(id)),
    { principalId: "G1", displayName: "Guest", type: "guest" },
  ]);
  const room = scopeId("channel", "C-LIVE");
  const sync = (ids: string[], isExternal = false) =>
    seedChannels(
      app.app,
      [{ channelId: "C-LIVE", name: "live", isPrivate: true, isExternal }],
      ids.map((id) => channelPair("C-LIVE", id)),
      Date.now(),
      ["C-LIVE"],
    );
  const make = async (thread: string, surface: string, title: string, body: string, parent?: string) => {
    const session = await app.sessions.getOrCreateByThread(thread, "channel", room, "live", surface);
    if (parent) await app.sessions.setParentSession(session.id, parent);
    await app.sessions.updateTitle(session.id, title);
    await app.sessions.append({ sessionId: session.id }, { kind: "AgentMessage", text: body });
    for (const id of ["U1", "U2"]) await app.sessions.addParticipant(session.id, id);
    return session;
  };
  await sync(["alice@example.com", "U2"]);
  await inTurn("slack:C-LIVE:1", async () => {});
  await inTurn("slack:C-LIVE:2", async () => {});
  const top = (await app.sessions.getByThread("slack:C-LIVE:1"))!;
  const peer = (await app.sessions.getByThread("slack:C-LIVE:2"))!;
  for (const id of ["U1", "U2"]) {
    await app.sessions.addParticipant(top.id, id);
    await app.sessions.addParticipant(peer.id, id);
  }
  const child = await make("agent:main:subagent:linked", "slack", "Secret Child Plan", "SECRET_CHILD_BODY", top.id);
  const note = await make("web:U1:priv-room", "web", "Private Web Note", "PRIVATE_WEB_BODY");
  const other = await make("agent:main:subagent:other", "slack", "Other Tree Helper", "OTHER_TREE_BODY", peer.id);
  await app.runs.enqueue({
    sessionId: child.threadRef,
    request: {
      surface: "slack",
      actor: { id: "alice@example.com", type: "internal" },
      conversation: { kind: "channel", channelRef: "C-LIVE", threadRef: child.threadRef, audience: [] },
      origin: { kind: "human" },
      text: "work",
    },
  });
  await inTurn("slack:C-LIVE:1", async (calls) => {
    for (const [members, external, seen] of [
      [["alice@example.com", "U2"], false, true],
      [["alice@example.com", "U2", "U3"], false, false],
      [["alice@example.com", "U2", "G1"], false, false],
      [["alice@example.com", "U2"], true, false],
    ] as const) {
      await sync([...members], external);
      const state = `${members.join()} external=${external}`;
      const read = await calls.read({ target: child.id });
      const text = JSON.stringify(read);
      assert.equal(read.ok, seen, state);
      assert.equal(text.includes("Secret Child Plan"), seen, state);
      assert.equal(text.includes("SECRET_CHILD_BODY"), seen, state);
      if (!seen) assert.equal(text.includes("activity"), false, state);
      const kids = await calls.read({});
      assert.ok(kids.ok && kids.mode === "children", state);
      assert.equal(kids.children.length, seen ? 1 : 0, state);
      const nobody = randomUUID();
      const missing = refusalOf(await calls.write({ target: nobody, text: "x" }));
      for (const target of [note.id, other.id]) {
        for (const result of [await calls.read({ target }), await calls.write({ target, text: "x" })]) {
          assert.equal(refusalOf(result), missing.replace(nobody, target), state);
        }
      }
    }
  });
  await sync(["alice@example.com", "U2"]);
  await inTurn("slack:C-LIVE:2", async (calls) => {
    assert.equal((await calls.read({ target: other.id })).ok, true);
  });
});

let rounds = 0;
const gone = signedServer("owner-gone", {
  config: { monitorPollMs: 50 },
  app: { agent: { ...mock, runTurn: (turn) => (rounds++, mock.runTurn(turn)) } },
});

test("PRM-111: crons, webhooks and watchers of a gone or disabled owner stop without running a round", async (t) => {
  const app = gone.built;
  let observed = Date.now();
  const directory = async (members: string[], inRoom: string[]) => {
    observed += 1000;
    ok(
      await gone.signed(null, "POST", "/v1/directory", {
        members: members.map((id) => testMember(id)),
        membersSyncedAt: observed,
        channels: [privateRoom("C9", "eng")],
        channelMembers: inRoom.map((id) => channelPair("C9", id)),
        channelsSyncedAt: observed,
      }),
    );
  };
  await directory(["gone", "disabled", "left", "stays", "remains"], ["left", "remains"]);
  const sandbox = app.sandbox as Required<Pick<typeof app.sandbox, "provision" | "teardown">> & Record<string, any>;
  const { provision, teardown, readProcess } = sandbox;
  sandbox.provision = async (scope, options) =>
    options?.sandboxId === "watched"
      ? { id: "watched", rootDir: "/workspace" }
      : provision.call(sandbox, scope, options);
  sandbox.teardown = async (handle, options) => {
    if (handle.id !== "watched") await teardown.call(sandbox, handle, options);
  };
  sandbox.readProcess = async () => ({ chunks: "built\n", cursor: 6, status: { state: "running" } });
  const owned: Array<{ owner: string; cron: string; hook: string; watch: string }> = [];
  for (const [owner, ownerScopeId] of [
    ["gone", personalScope("gone")],
    ["disabled", personalScope("disabled")],
    ["left", scopeId("channel", "C9")],
    ["stays", personalScope("stays")],
    ["remains", scopeId("channel", "C9")],
  ] as const) {
    const base = { owner, createdBy: owner, ownerScopeId };
    const cron = await app.app.createCron({
      ...base,
      schedule: { everyMs: 3_600_000, firstFireAt: Date.now() + 300 },
      action: "digest",
    });
    const hook = await app.app.createWebhook({
      ...base,
      action: "handle it",
      verification: { scheme: "github", secret: "plain plain plain" },
    });
    await app.processes!.register({
      processId: owner,
      scopeId: ownerScopeId,
      sandboxId: "watched",
      kind: "background",
      command: "make",
      ttlMs: 600_000,
    });
    const watch = await app.monitors!.create({
      ...base,
      processId: owner,
      command: "make",
      threadRef: `watch-${owner}`,
      expiresAt: Date.now() + 600_000,
    });
    owned.push({ owner, cron: cron.id, hook: hook.id, watch: watch.id });
  }
  await directory(["disabled", "left", "stays", "remains"], ["remains"]);
  ok(await gone.signed(null, "POST", "/v1/principals/disabled/deactivate"));
  app.runtime.start();
  app.scheduler.start(250);
  t.after(() => app.scheduler.stop());
  const body = JSON.stringify({ n: 1 });
  const signature = `sha256=${createHmac("sha256", "plain plain plain").update(body).digest("hex")}`;
  for (const { owner, hook } of owned) {
    const headers = { "x-hub-signature-256": signature, "x-github-delivery": `delivery-${owner}` };
    ok(await gone.send("POST", `/v1/webhooks/incoming/${hook}`, headers, body), 202);
  }
  const running = async ({ cron, hook, watch }: (typeof owned)[number]) => [
    Boolean((await app.crons.get(cron))?.enabled),
    Boolean((await app.webhooks.get(hook))?.enabled),
    Boolean((await app.monitors!.get(watch))?.enabled),
  ];
  const ran = async () =>
    (await app.runs.list({ limit: 100 })).map((run) => `${run.request.actor.id} ${run.request.surface}`).sort();
  const expected = ["remains", "stays"].flatMap((who) => ["cron", "monitor", "webhook"].map((how) => `${who} ${how}`));
  const [stopped, left, kept] = [owned.slice(0, 2), owned[2]!, owned.slice(3)];
  const handled = async () =>
    Boolean((await app.webhooks.get(left.hook))?.lastFiredAt && (await app.monitors!.get(left.watch))?.lastFiredAt);
  await settle(async () => {
    const states = await Promise.all(stopped.map(running));
    const over = !states.flat().includes(true) && !(await running(left))[0] && (await handled());
    return over && rounds >= expected.length;
  }).catch(() => undefined);
  for (const automation of stopped)
    assert.deepEqual(await running(automation), [false, false, false], automation.owner);
  assert.equal(await app.crons.get(left.cron), null);
  assert.equal(await handled(), true);
  assert.deepEqual(await ran(), expected);
  for (const automation of kept) assert.deepEqual(await running(automation), [true, true, true], automation.owner);
  assert.equal(rounds, expected.length);
  sandbox.readProcess = readProcess;
});
