import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import type { AgentTurnInput } from "../src/agent/agent.ts";
import { createServer } from "../src/api/server.ts";
import type { Config } from "../src/config.ts";
import { personalScope } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { createMockAgent, mockHeldTurns } from "./support/mock-agent.ts";
import { fireSettled, settle } from "./support/settle.ts";
import { testConfig } from "./support/test-config.ts";
import { testTenant } from "./support/test-tenant.ts";
import { listen, close } from "./support/http-server.ts";
import { portalSigner } from "./support/browser-session.ts";

type Json = Record<string, any>;

const SECRET = "inbox-loop-source".repeat(3);
const CAPABILITY_SECRET = "inbox-loop-agent".repeat(3);
const IDENTITY_SECRET = "inbox-loop-person".repeat(3);
const sign = portalSigner(SECRET, IDENTITY_SECRET);
const CORE = "http://core.test";
const ADMIN = "carol";

const slackCalls: string[] = [];
let slackMatches: string[] = [];
let slackEmpty: string[] = [];

const slack = createHttpServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const method = req.url!.split("/").at(-1)!;
    const channel = new URLSearchParams(raw).get("channel") ?? "";
    const ts = String(Math.floor(Date.now() / 1000) - 5);
    slackCalls.push(method);
    const answers: Record<string, Json> = {
      "auth.test": { user_id: "U_ME", url: "https://team.example.com/" },
      "search.messages": {
        messages: { matches: slackMatches.map((id) => ({ ts, user: "U_ADA", channel: { id } })) },
      },
      "conversations.info": { channel: { is_im: true } },
      "conversations.history": { messages: slackEmpty.includes(channel) ? [] : [{ ts, user: "U_ADA", text: "hi" }] },
      "conversations.replies": {
        messages: slackEmpty.includes(channel) ? [] : [{ ts: "1.2", user: "U_ADA", text: "hi" }],
      },
      "users.info": { user: { real_name: "Ada" } },
    };
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: true, ...answers[method] }));
  });
});

const config = testConfig({
  signingSecret: SECRET,
  capabilitySecret: CAPABILITY_SECRET,
  apiBaseUrl: CORE,
  adminGrants: `${ADMIN}:org_admin`,
  slack: { apiUrl: await listen(slack) } as Config["slack"],
  workers: 8,
});
const model = createMockAgent();
const turns: AgentTurnInput[] = [];
let holdName: string | undefined;
const built = stopAtEnd(
  buildApp(config, {
    agent: {
      ...model,
      oneShot: async (system, prompt, purpose) =>
        purpose === "decision"
          ? JSON.stringify({ state: "noise", reason: "greeting", waiting_ts: null })
          : model.oneShot!(system, prompt),
      runTurn: async (turn) => {
        turns.push(turn);
        const name = holdName;
        holdName = undefined;
        const result = await model.runTurn(name ? { ...turn, input: `!hold ${name}` } : turn);
        return { ...result, reply: '```json\n{"done": true}\n```' };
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
});
const realFetch = globalThis.fetch;
let base = "";

before(async () => {
  built.runtime.start();
  base = await listen(server);
  globalThis.fetch = (input, init) => realFetch(String(input).replace(CORE, base), init);
});

after(async () => {
  globalThis.fetch = realFetch;
  await close(server);
  await close(slack);
});

async function browser(person: string, method: string, path: string, body?: Json) {
  const raw = body && JSON.stringify(body);
  const { target, headers } = sign(person, method, `${path}?principalId=${person}`, raw);
  const res = await fetch(`${base}${target}`, { method, headers, ...(raw ? { body: raw } : {}) });
  return { status: res.status, json: (await res.json()) as Json };
}

async function during<T>(start: () => Promise<T>, use: (turn: AgentTurnInput) => Promise<void>): Promise<T> {
  const name = randomUUID();
  holdName = name;
  const done = start();
  await settle(() => !!mockHeldTurns.get(name));
  try {
    await use(mockHeldTurns.get(name)!);
  } finally {
    mockHeldTurns.release(name);
  }
  return done;
}

async function scheduled(person: string, use: (turn: AgentTurnInput) => Promise<void>) {
  const { id } = await built.app.createCron({
    ownerScopeId: personalScope(person),
    owner: person,
    createdBy: person,
    schedule: { everyMs: 3_600_000 },
    action: "sync the mail",
  });
  await during(() => fireSettled(built, id, () => browser(person, "POST", `/v1/crons/${id}/run`, {})), use);
  await built.crons.delete(id);
}

const ai = async (turn: AgentTurnInput, path: string, body: Json) => {
  const res = await turn.tools.selfApi!("POST", path, body);
  return { status: res.status, json: res.body as Json };
};

async function newPerson() {
  const person = `U_${randomUUID().slice(0, 8)}`;
  await seedMembers(built.app, [testMember(person)]);
  await built.featureFlags.setEnabled("inbox_loops", personalScope(person), true, person);
  await built.connectorTokens.setConnectorToken("slack.com", person, { accessToken: "plain plain plain" });
  return person;
}

async function newLoop(person: string, extra: Json = {}) {
  const res = await browser(person, "POST", "/v1/loops", {
    name: `loop ${randomUUID()}`,
    playbook: "triage the items",
    successCondition: "each item is handled",
    ...extra,
  });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return res.json.loop.id as string;
}

async function inboxLoop(person: string, source = "slack") {
  const res = await browser(person, "POST", "/v1/loops/inbox/sync-cron", { everyMs: 3_600_000 });
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const found = (res.json.loops as Json[]).find((entry) => entry.loop.surface === `inbox:${source}`)!;
  return { id: found.loop.id as string, cronId: found.syncCron.id as string };
}

const slackItem = (channelId: string) => ({
  source: "slack",
  sourceKey: `${channelId}:1.2`,
  title: "#launches",
  from: "Ada",
  snippet: "can you review?",
  receivedAt: 1234,
  draft: { body: "Looking now." },
  slack: { channelId, ts: "1.2", isDirectMessage: false },
});

async function itemsOf(person: string, loopId: string) {
  const res = await browser(person, "GET", `/v1/loops/${loopId}/items`);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return res.json.items as Json[];
}

async function ingest(person: string, loopId: string, ...items: Json[]) {
  await scheduled(person, async (turn) => {
    const res = await ai(turn, `/v1/loops/${loopId}/items`, { items });
    assert.equal(res.status, 200, JSON.stringify(res.json));
  });
  return itemsOf(person, loopId);
}

const posts = () => slackCalls.filter((method) => method === "chat.postMessage").length;
const auditRows = async (...resources: string[]) =>
  (await built.auditLog.events(testTenant)).filter((event) => resources.includes(event.resource));
const refusedAsUnopened = (res: { status: number; json: Json }) =>
  assert.deepEqual([res.status, res.json.error], [403, "human_required"], JSON.stringify(res.json));

test("PRM-309: the agent sends an inbox item only from that item's own conversation, which the person opens; other sends are refused and recorded", async () => {
  const person = await newPerson();
  const { id: loop } = await inboxLoop(person);
  const items = await ingest(person, loop, ...["CA", "CB", "CC", "CD"].map(slackItem));
  const [a, b, c, d] = ["CA", "CB", "CC", "CD"].map(
    (channel) => items.find((item) => item.dedupeKey.startsWith(channel))!.id as string,
  );
  const path = (item: string, what = "action") => `/v1/loops/${loop}/items/${item}/${what}`;
  const thread = async () => (await browser(person, "GET", `/v1/loops/${loop}/items/${a}`)).json.item.thread;
  const statuses = async () => (await auditRows(a!)).map((row) => row.status);
  const sent = posts();

  await scheduled(person, async (turn) => {
    const started = turns.length;
    refusedAsUnopened(await ai(turn, path(a!), { kind: "send" }));
    refusedAsUnopened(await ai(turn, path(a!), { kind: "escalate" }));
    refusedAsUnopened(await ai(turn, path(a!, "followup"), { message: "Send it" }));
    assert.equal(turns.length, started);
  });
  assert.deepEqual(await statuses(), ["denied", "denied", "denied"]);
  assert.deepEqual(await thread(), []);
  assert.equal(posts(), sent);

  const write = (item: string, message: string, use: (turn: AgentTurnInput) => Promise<void>) =>
    during(() => browser(person, "POST", path(item, "followup"), { message }), use);
  const sends = async (turn: AgentTurnInput, item: string) => {
    const res = await ai(turn, path(item), { kind: "send" });
    assert.equal(res.status, 200, JSON.stringify(res.json));
  };

  await write(b!, "Make it shorter", async (turn) => {
    refusedAsUnopened(await ai(turn, path(a!), { kind: "send" }));
    assert.equal(posts(), sent);
    await sends(turn, b!);
  });
  assert.deepEqual(await statuses(), ["denied", "denied", "denied", "denied"]);
  assert.equal(posts(), sent + 1);

  let opened = "";
  await write(a!, "Read this first", async (turn) => {
    opened = turn.input;
  });
  await write(a!, "Now send it", async (turn) => {
    assert.ok(turn.history.some((entry) => JSON.stringify(entry).includes(opened)));
    await sends(turn, a!);
  });
  assert.equal(posts(), sent + 2);

  const pressed = await during(
    () => browser(person, "POST", path(c!), { kind: "escalate" }),
    (turn) => sends(turn, c!),
  );
  assert.equal(pressed.status, 200, JSON.stringify(pressed.json));
  assert.equal(posts(), sent + 3);

  const own = await browser(person, "POST", path(d!), { kind: "send" });
  assert.equal(own.status, 200, JSON.stringify(own.json));
  assert.equal(posts(), sent + 4);
});

test("PRM-315: an inbox item for a known source holds only what that source's parse accepted; an unnamed ingest can neither claim nor overwrite it", async () => {
  const person = await newPerson();
  const { id: inbox } = await inboxLoop(person);
  const opaque = await newLoop(person);
  const known = slackItem("CK");
  const unnamed = (dedupeKey: string, sourcePayload: Json) => ({
    dedupeKey,
    sourcePayload,
    sourceAt: 5000,
    proposal: { body: "overwritten" },
  });
  const put = async (loop: string, item: Json, status: number) => {
    await scheduled(person, async (turn) => {
      const res = await ai(turn, `/v1/loops/${loop}/items`, { items: [item] });
      assert.equal(res.status, status, JSON.stringify(res.json));
    });
    return itemsOf(person, loop);
  };

  assert.deepEqual(await put(inbox, { ...known, slack: { ts: "1.2" } }, 400), []);
  const [parsed] = await put(inbox, { ...known, smuggled: "extra", slack: { ...known.slack, smuggled: "extra" } }, 200);
  assert.equal(parsed!.sourcePayload.slack.channelId, "CK");
  assert.equal(JSON.stringify(parsed).includes("smuggled"), false);

  const claim = { source: "slack", slack: known.slack };
  assert.deepEqual(await put(opaque, unnamed("CP", claim), 400), []);
  const [plain] = await put(opaque, unnamed("CP", { slack: known.slack }), 200);
  assert.equal(plain!.source, undefined);

  const [rewritten] = await put(opaque, unnamed("CP", { slack: { channelId: "C9" } }), 200);
  assert.deepEqual(rewritten!.sourcePayload, { slack: { channelId: "C9" } });

  const held = (await put(opaque, known, 200)).find((item) => item.source === "slack")!;
  const after = (await put(opaque, unnamed(held.dedupeKey, { slack: { channelId: "C9", ts: "9.9" } }), 200)).find(
    (item) => item.id === held.id,
  )!;
  assert.deepEqual(
    [after.source, after.sourcePayload, after.sourceAt, after.proposal.data],
    [held.source, held.sourcePayload, held.sourceAt, held.proposal.data],
  );
  const named = (await put(opaque, { ...known, snippet: "a newer ask", receivedAt: 6000 }, 200)).find(
    (item) => item.id === held.id,
  )!;
  assert.equal(named.sourceAt, 6000);
  assert.notDeepEqual(named.sourcePayload, held.sourcePayload);
});

test("PRM-316: a press on an inbox item taken up by a source after its checks is refused as changed, sends nothing and hands nothing to the agent", async () => {
  const person = await newPerson();
  const loop = await newLoop(person);
  const ledger = built.loops.items;
  for (const [channel, kind] of [
    ["CS", "send"],
    ["CE", "escalate"],
  ] as const) {
    const source = slackItem(channel);
    const generic = { dedupeKey: source.sourceKey, sourcePayload: {}, sourceAt: 1000, proposal: { body: "first" } };
    const item = (await ingest(person, loop, generic)).find((entry) => entry.dedupeKey === source.sourceKey)!;
    assert.equal(item.source, undefined);
    const press = () =>
      browser(person, "POST", `/v1/loops/${loop}/items/${item.id}/action`, {
        kind,
        args: { proposal: { body: "Looking now" } },
      });
    const setProposal = ledger.setProposal;
    ledger.setProposal = async (...args) => {
      ledger.setProposal = setProposal;
      await ingest(person, loop, { ...source, draft: undefined });
      return setProposal(...args);
    };
    const sent = posts();
    const started = turns.length;
    const refused = await press();
    ledger.setProposal = setProposal;
    assert.deepEqual([refused.status, refused.json.error], [409, "draft_changed"], JSON.stringify(refused.json));
    assert.equal(posts(), sent);
    assert.equal(turns.length, started + 1);
    const adopted = (await itemsOf(person, loop)).find((entry) => entry.id === item.id)!;
    assert.deepEqual([adopted.source, adopted.actionKind], ["slack", undefined]);
    const again = await press();
    assert.equal(again.status, 200, JSON.stringify(again.json));
    assert.equal(posts(), sent + (kind === "send" ? 1 : 0));
    assert.equal(turns.length, started + (kind === "send" ? 1 : 2));
  }
});

const loopAsSeen = async (person: string, id: string) => (await browser(person, "GET", `/v1/loops/${id}`)).json.loop;

async function fired(person: string, cronId: string) {
  const before = turns.length;
  await fireSettled(built, cronId, () => browser(person, "POST", `/v1/crons/${cronId}/run`, {}));
  assert.equal(turns.length, before);
  const res = await browser(person, "GET", `/v1/crons/${cronId}/runs`);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  const runs = (res.json.runs as Json[]).sort((x, y) => y.firedAt - x.firedAt);
  return { status: runs[0]!.status as string, note: runs[0]!.note as string };
}

test("PRM-1302: a fire of an inbox loop starts no agent turn, runs the fetch and verdict pass looking for new conversations, and answers silent with its counts", async () => {
  const person = await newPerson();
  const { id, cronId } = await inboxLoop(person);
  await ingest(person, id, ...["CT1", "CT2", "CT3"].map(slackItem));
  slackMatches = ["DNEW"];
  slackEmpty = ["CT2", "CT3"];
  const searched = () => slackCalls.filter((method) => method === "search.messages").length;
  const before = searched();
  const result = await fired(person, cronId);
  assert.ok(searched() > before);
  assert.deepEqual(result, { status: "silent", note: "scanned 4, new 1, verdicts 2" });
  assert.equal((await itemsOf(person, id)).length, 4);
});

test("PRM-1303: an inbox fire whose pass throws answers failed and counts one failure, and the next successful one answers silent and resets it", async () => {
  const person = await newPerson();
  const { id, cronId } = await inboxLoop(person);
  slackMatches = [];
  const ledger = built.loops.items;
  const byLoop = ledger.byLoop;
  let broken = 2;
  ledger.byLoop = async (loopId) => {
    if (loopId === id && broken-- > 0) throw new Error("ledger unavailable");
    return byLoop(loopId);
  };
  try {
    assert.equal((await fired(person, cronId)).status, "failed");
  } finally {
    ledger.byLoop = byLoop;
  }
  assert.equal((await loopAsSeen(person, id)).consecutiveFailedFires, 1);
  assert.equal((await fired(person, cronId)).status, "silent");
  assert.equal((await loopAsSeen(person, id)).consecutiveFailedFires, 0);
});

test("PRM-2157: a send that names only recipients takes the held mail to them, and on a Slack item is refused with nothing posted", async (t) => {
  const person = await newPerson();
  const mailed: string[] = [];
  const inner = globalThis.fetch;
  t.after(() => (globalThis.fetch = inner));
  globalThis.fetch = async (input, init) => {
    const { host, pathname } = new URL(String(input));
    if (host !== "gmail.googleapis.com" && host !== "graph.microsoft.com") return inner(input, init);
    const body = JSON.parse(String(init?.body ?? "{}")) as Json;
    if (body.raw) mailed.push(Buffer.from(body.raw, "base64url").toString());
    if (body.toRecipients) mailed.push(JSON.stringify(body));
    return Response.json({ id: pathname.split("/").at(-1), conversationId: "conv-1" });
  };
  for (const host of ["gmail.googleapis.com", "graph.microsoft.com"])
    await built.connectorTokens.setConnectorToken(host, person, { accessToken: "token" }, "personal");
  const held = { title: "Quote", from: "Ada", snippet: "When?", receivedAt: 1, sourceKey: "mail" };
  const draft = { body: "Friday", to: ["ada@example.com"], cc: ["cy@example.com"] };
  const paths: Record<string, string> = {};
  for (const item of [
    { ...held, source: "gmail", gmail: { threadId: "t1" }, draft },
    { ...held, source: "outlook", outlook: { conversationId: "conv-1", messageId: "m1" }, draft },
    slackItem("CTO"),
  ]) {
    const { id } = await inboxLoop(person, item.source);
    const [made] = await ingest(person, id, item);
    paths[item.source] = `/v1/loops/${id}/items/${made!.id}/action`;
  }
  const send = (source: string, args: Json) => browser(person, "POST", paths[source]!, { kind: "send", args });
  const before = posts();
  for (const source of ["gmail", "outlook"]) {
    for (const args of [
      { to: [] },
      { to: ["a\nb@example.com"] },
      { to: ["bob"] },
      { to: ["Bob <bob>"] },
      { cc: ["Bob", "bob@example.com"] },
    ])
      assert.equal((await send(source, args)).status, 400, `${source} ${JSON.stringify(args)}`);
    assert.deepEqual(mailed, []);
    const sent = await send(source, { to: ["bob@example.com"] });
    assert.equal(sent.status, 200, JSON.stringify(sent.json));
    const [mail] = mailed.splice(0);
    assert.match(mail!, /bob@example\.com/);
    assert.match(mail!, /cy@example\.com/);
    assert.match(mail!, /Friday|RnJpZGF5/);
    assert.doesNotMatch(mail!, /ada@example\.com/);
  }
  for (const args of [{ to: ["bob@example.com"] }, { cc: ["bob@example.com"], body: "Friday" }])
    assert.equal((await send("slack", args)).status, 400);
  assert.equal(posts(), before);
  assert.equal((await send("slack", {})).status, 200);
  assert.equal(posts(), before + 1);
});

test("PRM-1528: every change to a loop leaves an audit row naming who did it, an admin's included, and shipping a shipped output leaves none", async () => {
  const josh = await newPerson();
  await seedMembers(built.app, [testMember(josh), testMember(ADMIN)]);
  await built.featureFlags.setEnabled("inbox_loops", personalScope(ADMIN), true, ADMIN);
  const loop = await newLoop(josh, { shipActions: [{ action: "open_pr", gate: "hold" }] });
  const resources = [loop];
  let seen = 0;
  const rows = async () => {
    const all = (await auditRows(...resources)).map((row) => [row.principalId, row.action]);
    const added = all.slice(seen);
    seen = all.length;
    return added;
  };
  const change = async (person: string, method: string, path: string, action: string, body?: Json) => {
    const res = await browser(person, method, `/v1/loops/${loop}${path}`, body);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    if (res.json.grant) resources.push(res.json.grant.id);
    assert.deepEqual(await rows(), [[person, action]]);
    return res.json;
  };
  assert.deepEqual(await rows(), [[josh, "loop_create"]]);
  await change(josh, "PATCH", "", "loop_update", { name: "renamed" });
  const { grant } = await change(josh, "POST", "/grants", "ship_grant_create", { shipAction: "open_pr" });
  await change(ADMIN, "DELETE", `/grants/${grant.id}`, "ship_grant_revoke");
  await change(josh, "POST", "/autopilot", "loop_autopilot", { enabled: true });
  await change(ADMIN, "POST", "/autopilot", "loop_autopilot", { enabled: false });

  const { items, outputs } = built.loops;
  const { item } = await items.enqueue({ loopId: loop, sourceKey: "ready" });
  const attemptId = (await items.claim(item.id))!.claimToken!;
  const draft = { loopId: loop, itemId: item.id, attemptId, shipAction: "open_pr", title: "ready" };
  const output = await outputs.capture({ ...draft, capturedBy: "ledger" });
  await outputs.promoteAttempt(item.id, attemptId);
  await items.markReady(item.id, [output.id], attemptId);
  const decide = `/outputs/${output.id}/decide`;
  const shipped = await change(josh, "POST", decide, "loop_output_decide", { decision: "ship" });
  assert.equal(shipped.output.state, "shipped");
  const again = await browser(josh, "POST", `/v1/loops/${loop}${decide}`, { decision: "ship" });
  assert.equal(again.status, 200, JSON.stringify(again.json));
  assert.deepEqual(await rows(), []);

  await change(josh, "POST", "/fire", "loop_fire", {});
  await change(ADMIN, "PATCH", "", "loop_update", { state: "paused" });
  await change(ADMIN, "POST", "/fire", "loop_fire", {});
  await change(ADMIN, "DELETE", "", "loop_delete");
});
