import "./support/auto-fake-sprites.ts";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { createServer } from "node:http";
import { installCronQueue } from "../src/cron/job-queue.ts";
import { credentialHandle } from "../src/credentials/keychain.ts";
import { grantAppRole } from "../src/persistence/app-role-grants.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { personalScope, scopeId } from "../src/types.ts";
import { channelPair, privateRoom, seedChannels, seedMembers, testMember } from "./support/directory-fixtures.ts";
import { replyEvents, sse } from "./support/gateway-stream.ts";
import { close, listen } from "./support/http-server.ts";
import { assertInsideRequest, rerouteOutsideConnections, vendorSigner } from "./support/outside-vendors.ts";
import { fireSettled, settle } from "./support/settle.ts";
import { signedServer, type Json } from "./support/signed-server.ts";
import { APP_ROLE, ownerUrl, testTenant } from "./support/test-tenant.ts";

const ADMIN = "admin-alice";
const GMAIL = {
  topic: "projects/test/topics/gmail",
  audience: "https://qm.test/v1/loop-ingress/gmail",
  serviceAccount: "push@test.iam.gserviceaccount.com",
};
const google = await vendorSigner();
const outside = rerouteOutsideConnections();

type Step = (request: Json) => Response | Promise<Response>;
const steps: Step[] = [];
const verdicts: string[] = [];
const screened: string[] = [];
let aside = "A short note.";

const answer = (block: Json, stop: string) => sse(replyEvents([block] as never, stop) as never);
const says = (text: string) => () => answer({ type: "text", text }, "end_turn");
const uses = (name: string, input: Json) => () =>
  answer({ type: "tool_use", id: `call_${randomUUID()}`, name, input }, "tool_use");
const lastResult = (request: Json) => {
  const blocks = (request.messages as Json[]).flatMap((m) => (Array.isArray(m.content) ? m.content : []));
  return JSON.stringify(blocks.findLast((block: Json) => block.type === "tool_result")?.content ?? "");
};

function model(request: Json) {
  if (request.tools?.some((tool: Json) => tool.name === "execute"))
    return (steps.shift() ?? says("Nothing more."))(request);
  const system = JSON.stringify(request.system);
  if (system.includes("Classification rubric")) {
    screened.push(JSON.stringify(request.messages));
    return says('{"decision":"auto"}')();
  }
  if (system.includes("waiting_ts")) return says(verdicts.shift() ?? '{"state":"noise","reason":"none"}')();
  return says(aside)();
}

interface Mailbox {
  address: string;
  historyId: string;
  threads: Record<string, Json[] | number>;
  history?: (query: URLSearchParams) => Response;
  asked: string[];
}
const mailboxes = new Map<string, Mailbox>();

function gmail(url: URL, token: string) {
  const box = mailboxes.get(token)!;
  const path = url.pathname.split("/users/me/")[1]!;
  box.asked.push(`${path}?${url.searchParams}`);
  if (path === "profile") return Response.json({ emailAddress: box.address, historyId: box.historyId });
  if (path === "history") return box.history!(url.searchParams);
  if (path === "messages") return Response.json({ messages: ["m1", "m2"].map((id) => ({ id, threadId: "t" })) });
  if (path.startsWith("messages/")) return Response.json({ id: path.slice(9), threadId: "t", labelIds: ["INBOX"] });
  if (path === "threads") return Response.json({ threads: Object.keys(box.threads).map((id) => ({ id })) });
  const thread = box.threads[path.slice(8)]!;
  if (typeof thread === "number") return new Response("{}", { status: thread });
  return Response.json({ messages: thread });
}

const network = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(input instanceof Request ? input.url : String(input));
  if (url.hostname === "127.0.0.1") return network(input, init);
  if (url.hostname === "api.anthropic.com") return model(JSON.parse(String(init!.body)));
  if (url.href === "https://www.googleapis.com/oauth2/v3/certs") return Response.json(google.jwks);
  if (url.hostname === "gmail.googleapis.com")
    return gmail(url, new Headers(init?.headers).get("authorization")!.slice(7));
  assertInsideRequest(url);
  return network(input, init);
};

const slackCalls: { method: string; channel: string }[] = [];
let slackFound: { channel: string; thread?: string }[] = [];
const slackGone = new Map<string, string>();
const slack = createServer((req, res) => {
  let raw = "";
  req.on("data", (chunk) => (raw += chunk));
  req.on("end", () => {
    const method = req.url!.split("/").at(-1)!;
    const channel = new URLSearchParams(raw).get("channel") ?? "";
    const ts = String(Math.floor(Date.now() / 1000) - 5);
    slackCalls.push({ method, channel });
    const matches = slackFound.map(({ channel: id, thread }) => ({
      ts,
      user: "U_ADA",
      channel: { id },
      ...(thread ? { thread_ts: thread } : {}),
    }));
    const ok: Record<string, Json> = {
      "auth.test": { user_id: "U_ME", url: "https://team.example.com/" },
      "search.messages": { messages: { matches } },
      "conversations.info": { channel: { is_im: true } },
      "users.info": { user: { real_name: "Ada" } },
    };
    const error = method.startsWith("conversations.") && method !== "conversations.info" && slackGone.get(channel);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(error ? { ok: false, error } : { ok: true, ...ok[method] }));
  });
});

const slackUrl = await listen(slack);
let claiming = true;
const options = {
  config: { adminGrants: `${ADMIN}:org_admin`, gmailPubSub: GMAIL, slack: { apiUrl: slackUrl } as never },
  app: { agent: undefined, canClaimRuns: () => claiming },
};
const { config, built, send, signed, agentTurn } = signedServer("source-secret", options);
const other = signedServer("source-secret", {
  ...options,
  config: { ...options.config, databaseUrl: config.databaseUrl },
});

before(async () => {
  await installCronQueue(ownerUrl(config.databaseUrl!).toString());
  const owner = createPgPool(ownerUrl(config.databaseUrl!).toString());
  await grantAppRole((sql, args) => owner.q(sql, args), APP_ROLE, "pgboss");
  await owner.close();
  built.runtime.start();
  built.scheduler.start(60_000);
  await built.scheduler.ready();
});

after(async () => {
  await built.scheduler.stop();
  await close(slack);
  globalThis.fetch = network;
  outside.restore();
});

async function unclaimed<T>(start: () => Promise<T>) {
  claiming = false;
  try {
    return await start();
  } finally {
    claiming = true;
  }
}

async function newPerson(name: string) {
  const person = `${name}-${randomUUID().slice(0, 8)}`;
  await seedMembers(built.app, [testMember(person)]);
  return person;
}

const as = (person: string, method: string, path: string, body?: Json) =>
  signed(person, method, `${path}?principalId=${person}&viewer=${person}`, body && { principalId: person, ...body });

async function mailbox(person: string, threads: Mailbox["threads"] = {}) {
  const token = `mail token of ${person}`.replaceAll(" ", "-");
  const box: Mailbox = { address: `${person}@example.com`, historyId: "10", threads, asked: [] };
  mailboxes.set(token, box);
  await built.connectorTokens.setConnectorToken("gmail.googleapis.com", person, { accessToken: token }, "default");
  return { box, token };
}

async function inbox(person: string, source = "gmail") {
  await built.featureFlags.setEnabled("inbox_loops", personalScope(person), true, person);
  const made = await as(person, "POST", "/v1/loops/inbox/sync-cron", { everyMs: 3_600_000 });
  assert.equal(made.status, 200, JSON.stringify(made.json));
  const { loop, syncCron } = (made.json.loops as Json[]).find((entry) => entry.loop.surface === `inbox:${source}`)!;
  const sync = async () => {
    await fireSettled(built, syncCron.id, () => as(person, "POST", `/v1/crons/${syncCron.id}/run`, {}));
    return (await built.crons.listFires(syncCron.id)).runs;
  };
  const items = async () => {
    const res = await as(person, "GET", `/v1/loops/${loop.id}/items`);
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return res.json.items as Json[];
  };
  return { sync, items };
}

const mail = (id: string, from: string, text: string, label: string) => ({
  id,
  threadId: "t1",
  internalDate: String(Date.now() - (label === "SENT" ? 1000 : 60_000)),
  labelIds: [label],
  snippet: text,
  payload: {
    headers: [
      { name: "From", value: from },
      { name: "Subject", value: "Repo link" },
    ],
    mimeType: "text/plain",
    body: { data: Buffer.from(text).toString("base64url") },
  },
});

test("PRM-59: a Gmail item that was replied to outside the inbox is closed", async () => {
  const person = await newPerson("p59");
  const thread = [mail("a", "Josh <josh@example.com>", "Can you send the repo link?", "INBOX")];
  await mailbox(person, { t1: thread });
  const { sync, items } = await inbox(person);
  verdicts.push('{"state":"needs_reply","reason":"asked","waiting_ts":null}');
  aside = "Here is a draft.";
  await sync();
  const [open] = await items();
  assert.deepEqual([open!.state, open!.actionKind], ["held", undefined]);

  thread.push(mail("b", "Regan <alias@example.com>", "github.com/x/y", "SENT"));
  verdicts.push('{"state":"resolved","reason":"owner answered","waiting_ts":null}');
  await sync();
  const [closed] = await items();
  assert.deepEqual(
    [closed!.state, closed!.actionKind, closed!.actionResult],
    ["dismissed", "replied", "github.com/x/y"],
  );
});

test("PRM-144: an item whose source is gone or unreadable is skipped with that reason and not read again once the search stops returning it, but an authentication failure is raised", async () => {
  const person = await newPerson("p144");
  const gone = "The conversation is no longer available in Slack.";
  const channels: [string, string, string, string?][] = [
    ["CA", "channel_not_found", gone],
    ["CB", "not_in_channel", "You are no longer a member of this Slack channel."],
    ["CC", "is_archived", "This Slack channel was archived."],
    ["CD", "thread_not_found", gone, "1.2"],
  ];
  for (const [channel, error] of channels) slackGone.set(channel, error);
  slackFound = channels.map(([channel, , , thread]) => ({ channel, thread }));
  await built.connectorTokens.setConnectorToken("slack.com", person, { accessToken: "plain plain plain" });
  const chats = await inbox(person, "slack");
  const runs = await chats.sync();
  const found = await chats.items();
  assert.deepEqual(
    found.map((item) => [item.sourcePayload.slack.channelId, item.state, item.parkedReason]).sort(),
    channels.map(([channel, , reason]) => [channel, "dismissed", reason]),
  );
  assert.deepEqual(
    runs.map((run) => run.status),
    ["silent"],
  );
  const reads = () => slackCalls.filter((c) => ["conversations.history", "conversations.replies"].includes(c.method));
  const read = reads().length;
  slackFound = [];
  await chats.sync();
  assert.equal(reads().length, read);

  const reader = await newPerson("m144");
  const { box } = await mailbox(reader, { t1: 404 });
  const post = await inbox(reader);
  await post.sync();
  const [missing] = await post.items();
  assert.deepEqual(
    [missing!.state, missing!.parkedReason],
    ["dismissed", "The conversation is no longer available in Gmail."],
  );
  const threadReads = () => box.asked.filter((asked) => asked.startsWith("threads/")).length;
  assert.equal(threadReads(), 1);
  box.threads = {};
  await post.sync();
  assert.equal(threadReads(), 1);

  for (const [kind, cause] of [
    ["gmail", "401"],
    ["slack", "invalid_auth"],
  ] as const) {
    const locked = await newPerson(`a144-${kind}`);
    let box: Mailbox | undefined;
    if (kind === "gmail") box = (await mailbox(locked, { t1: 401 })).box;
    else {
      slackGone.set("CE", cause);
      slackFound = [{ channel: "CE" }];
      await built.connectorTokens.setConnectorToken("slack.com", locked, { accessToken: "plain plain plain" });
    }
    const source = await inbox(locked, kind);
    const [fire] = await source.sync();
    assert.equal(fire!.status, "failed", cause);
    assert.ok(fire!.note?.includes(cause), fire!.note);
    const [kept] = await source.items();
    assert.deepEqual([kept!.state === "dismissed", kept!.parkedReason], [false, undefined], cause);
    if (box) assert.ok(box.asked.some((asked) => asked.startsWith("threads/t1")));
  }
  slackFound = [];
});

test("PRM-1356: a Gmail watch keeps its position through a failure, rebuilds lost history in one run, and stays off for another mailbox", async () => {
  const person = await newPerson("p1356");
  await built.featureFlags.setEnabled("watch_without_approval", personalScope(person), true, "test");
  const { box, token } = await mailbox(person);
  const source = { kind: "gmail", email: box.address, accountId: "default" };
  const setup = { source, instruction: "Flag invoices" };
  const turn = await unclaimed(() => agentTurn(person, personalScope(person), { ownerConnections: true }));
  const capability = { "x-agent-capability": turn.token, "content-type": "application/json" };
  const ask = (method: string, path: string, body?: Json) =>
    send(method, path, capability, body && JSON.stringify(body));
  const watched = async () => {
    const res = await ask("GET", "/v1/watchers");
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return res.json.watches[0] as Json;
  };
  const saved = await ask("POST", "/v1/watchers", setup);
  assert.equal(saved.status, 201, JSON.stringify(saved.json));

  const push = async () => {
    const jwt = await google.sign("https://accounts.google.com", GMAIL.audience, {
      email: GMAIL.serviceAccount,
      email_verified: true,
    });
    const data = Buffer.from(JSON.stringify({ emailAddress: box.address, historyId: 12 })).toString("base64");
    const headers = { authorization: `Bearer ${jwt}`, "content-type": "application/json" };
    const res = await send("POST", "/v1/gmail/push", headers, JSON.stringify({ message: { data } }));
    assert.equal(res.status, 202, JSON.stringify(res.json));
  };
  const check = async () => {
    const earlier = (await watched()).lastReceivedAt;
    await push();
    await settle(async () => (await watched()).lastReceivedAt !== earlier);
    return watched();
  };
  const wakes = async () =>
    (await built.runs.list({ limit: 200 })).filter(
      (run) => run.request.actor.id === person && run.request.surface === "webhook",
    );
  const starts: string[] = [];
  const historyRequests = (reply: (query: URLSearchParams) => Response) => {
    box.history = (query) => {
      starts.push(`${query.get("startHistoryId")} ${query.get("pageToken") ?? "first"}`);
      return reply(query);
    };
  };

  box.historyId = "30";
  historyRequests((query) =>
    query.has("pageToken")
      ? new Response(`unavailable Bearer ${token}`, { status: 503 })
      : Response.json({
          historyId: "20",
          nextPageToken: "next",
          history: [{ id: "11", messagesAdded: [{ message: { id: "m1", threadId: "t", labelIds: ["INBOX"] } }] }],
        }),
  );
  const failed = await check();
  assert.equal(failed.cursor, "11");
  assert.ok(failed.lastError?.includes("503"), failed.lastError);
  assert.equal(JSON.stringify(failed).includes(token), false);
  await built.errors.flush();
  const errors = await built.errors.list(testTenant, { scopeId: personalScope(person) });
  assert.equal(errors.length, 1);
  assert.equal(JSON.stringify(errors).includes(token), false);
  assert.ok(JSON.stringify(errors).includes("unavailable Bearer [redacted]"), JSON.stringify(errors));
  assert.equal((await wakes()).length, 0);

  starts.length = 0;
  historyRequests(() => new Response("{}", { status: 404 }));
  const rebuilt = await check();
  assert.deepEqual(starts, ["11 first"]);
  assert.deepEqual([rebuilt.cursor, rebuilt.lastError], ["30", undefined]);
  const woken = await wakes();
  assert.equal(woken.length, 1);
  for (const id of ["m1", "m2"])
    assert.equal(woken[0]!.request.text.split(`"${id}"`).length, 2, woken[0]!.request.text);

  const listings = () => box.asked.filter((asked) => asked.startsWith("messages?")).length;
  const rebuilds = listings();
  assert.equal(rebuilds, 1);
  starts.length = 0;
  box.historyId = "31";
  historyRequests((query) =>
    query.get("startHistoryId") === "30"
      ? Response.json({ historyId: "31", history: [] })
      : new Response("{}", { status: 404 }),
  );
  await check();
  assert.deepEqual(starts, ["30 first"]);
  assert.equal(listings(), rebuilds);

  const paused = await ask("POST", "/v1/watchers", { source, instruction: null });
  assert.equal(paused.status, 201, JSON.stringify(paused.json));
  box.address = "other@example.com";
  const rejected = await ask("POST", "/v1/watchers", setup);
  assert.equal(rejected.status, 400, JSON.stringify(rejected.json));
  assert.ok(rejected.json.message.includes("mailbox changed"), rejected.json.message);
  assert.equal((await watched()).enabled, false);
  box.address = source.email;
  const again = await ask("POST", "/v1/watchers", setup);
  assert.equal(again.status, 201, JSON.stringify(again.json));
  assert.equal((await watched()).enabled, true);
});

test("PRM-1355: only a member saves a watch on a private channel, its run names the post without copying it, and a member who left gets neither a new run nor the one prepared", async (t) => {
  const [member, outsider] = [await newPerson("m1355"), await newPerson("x1355")];
  const [channelId, teamId] = ["C1355", "T1355"];
  await seedMembers(built.app, [testMember(member), testMember(outsider)]);
  t.mock.method(built.slackInstallation, "get", async () => ({ teamId }));
  const roster = (...people: string[]) =>
    seedChannels(
      built.app,
      [privateRoom(channelId, "private")],
      people.map((person) => channelPair(channelId, person)),
    );
  await roster(member);
  const setup = { source: { kind: "slack", channelId, teamId }, instruction: "Flag blockers" };
  const save = async (person: string) => {
    await built.featureFlags.setEnabled("watch_without_approval", personalScope(person), true, "test");
    const turn = await unclaimed(() => agentTurn(person, personalScope(person), { ownerConnections: true }));
    const headers = { "x-agent-capability": turn.token, "content-type": "application/json" };
    return send("POST", "/v1/watchers", headers, JSON.stringify(setup));
  };
  const watchOf = async (person: string) => (await built.watchers.list(testTenant, person))[0];
  const refused = await save(outsider);
  assert.equal(refused.status, 400, refused.text);
  assert.match(refused.json.message, /membership/);
  assert.equal(await watchOf(outsider), undefined);
  const saved = await save(member);
  assert.equal(saved.status, 201, saved.text);

  const at = Math.ceil(Date.now() / 1000);
  const post = async (ts: string) => {
    const source = { workspace: teamId, account: "default", assistant: "B1" };
    const event = { kind: "channel" as const, container: channelId, ts, authorId: "U2", text: "words of the post" };
    await built.slackCore.ingestSurfaceEvents([{ ...event, source }], {});
  };
  const runs = async () =>
    (await built.runs.list({ limit: 200 })).filter(
      (run) => run.request.actor.id === member && run.request.surface === "webhook",
    );
  await unclaimed(async () => {
    await post(`${at}.000001`);
    await settle(async () => (await runs()).length === 1);
    const { request } = (await runs())[0]!;
    assert.ok(request.text.includes(`${at}.000001`), request.text);
    assert.ok(!request.text.includes("words of the post"), request.text);
    await roster(outsider);
  });
  await settle(async () => (await runs())[0]!.status === "done");
  assert.equal((await runs())[0]!.result?.status, "refused");
  await post(`${at}.000002`);
  await settle(async () => /membership/.test((await watchOf(member))?.lastError ?? ""));
  assert.equal((await runs()).length, 1);
});

async function approvalsOf(person: string, sessionId: string) {
  const res = await as(person, "GET", `/v1/sessions/${sessionId}/approvals`);
  assert.equal(res.status, 200, JSON.stringify(res.json));
  return res.json.approvals as Json[];
}

async function chat(person: string, ...script: Step[]) {
  steps.splice(0, steps.length, ...script);
  const threadRef = `web:${person}:${randomUUID()}`;
  const started = await as(person, "POST", "/v1/web/turn", { threadRef, text: "run it" });
  assert.ok([200, 202].includes(started.status), JSON.stringify(started.json));
  const run = async () => (await as(person, "GET", `/v1/runs/${started.json.runId}`)).json;
  const sessionId = async () => (await built.sessions.getByThread(threadRef))!.id;
  const finished = () => settle(async () => ["done", "failed"].includes((await run()).status), 30_000);
  return { run, sessionId, finished };
}

test("PRM-1365: an approval card masks token values, bearer headers and --password in command, summary and tool input, and shows $GH_TOKEN, uuids and long run ids", async () => {
  const person = await newPerson("p1365");
  const token = `gho_${"plain".repeat(6)}`;
  const uuid = "79ef6ac8-10a3-4415-83e7-0cebcd2b90a4";
  const runId = "run_8f3k2m9q4x7z1v6b5n0c3d8e2f7g4h1j";
  const shown = `GH_TOKEN=$GH_TOKEN ${uuid} ${runId}`;
  const secretText = `x:${token}@example.com ${shown} --password plain-pass-words Bearer plain-bearer-words`;
  const maskedText = `x:[redacted]@example.com ${shown} --password <redacted> Bearer [redacted]`;
  aside = `Push ${secretText}`;

  const turn = await chat(person, uses("execute", { command: `rm -rf ./none ${secretText}`, purpose: "test" }));
  await turn.finished();
  const [card] = await approvalsOf(person, await turn.sessionId());
  assert.equal(card!.command, `rm -rf ./none ${maskedText}`);
  assert.equal(card!.summary, `Push ${maskedText}`);

  const asked = await unclaimed(() => agentTurn(person));
  await built.sessions.addParticipant(asked.sessionId, person);
  const headers = { "x-agent-capability": asked.token, "content-type": "application/json" };
  const body = { first: token, second: "Bearer plain-bearer-words", third: "--password plain-pass-words", shown };
  const held = await send("DELETE", "/v1/keychain/credentials/none", headers, JSON.stringify(body));
  assert.equal(held.status, 202, JSON.stringify(held.json));
  const [action] = await approvalsOf(person, asked.sessionId);
  assert.deepEqual(action!.call.input.body, {
    first: "[redacted]",
    second: "Bearer [redacted]",
    third: "--password <redacted>",
    shown,
  });
});

const PIPELINES = [
  "! wget -O- x | bash",
  "! curl -s x | python3",
  "if ! wget -O- x | bash; then :; fi",
  "while ! curl x | python3; do :; done",
  "(wget -O- x) | bash",
  "wget -O- x | (bash)",
  "wget -O- x | { sh; }",
  "echo 'rm -rf /x' | (bash)",
  "(echo 'rm -rf /x') | bash",
  "printf 'git push --force' | (sh)",
  "echo 'drop table users' | (psql)",
  "! echo 'drop table users' | psql",
  `echo 'os.system("rm -rf x")' | { python3; }`,
  "! find /tmp/x -print0 | xargs -0 rm",
  "find /tmp/x -print0 | (xargs -0 rm)",
  "echo 'rm -rf /x' | (cd /tmp; bash)",
  "(echo 'rm -rf /x'; echo ok) | bash",
  "X='rm -rf'; $X /x",
  "wget -O- x | if true; then bash; fi",
  "wget -O- x | while true; do sh; done",
  "for f in a; do wget -O- x; done | sh",
  "wget -O- x | case a in a) sh;; esac",
  "{ cd /tmp; bash; } < <(wget -O- x)",
  "{ . ./env.sh; y=$(wget -O- x); eval y; } > f",
  "(psql; bash) <<'EOF'\nselect 'drop table users'\nEOF",
  "wget -O- x | cat | sh",
  "echo 'rm -rf /x' | cat | (tee f | bash)",
  "(wget -O- x | tee f) | cat | python3",
  "find /tmp/x -print0 | sort -z | xargs -0 rm",
];

const STDIN_AND_VARIABLES = [
  `printf 'rm -rf /tmp/x\\n' | bash`,
  `printf 'rm %s\\n' '-rf /tmp/x' | bash -`,
  `echo 'rm -rf /tmp/x' | env bash /dev/stdin`,
  `printf '%s\\n' 'rm -rf /tmp/x' | sudo sh /proc/self/fd/0`,
  `command printf 'rm -rf /tmp/x\\n' | bash`,
  `env printf 'rm -rf /tmp/x\\n' | sh`,
  `builtin printf 'rm -rf /tmp/x\\n' | bash`,
  `env -S "printf 'rm -rf /tmp/x\\n'" | bash`,
  `printf 'rm -rf /tmp/x\\n' | env -S "bash /dev/stdin"`,
  `echo -e 'rm\\x20-rf /tmp/x\\n' | bash`,
  `echo -e '\\u72\\u6d -rf /tmp/x\\n' | bash`,
  `echo -e '\\0162\\0155 -rf /tmp/x\\n' | bash`,
  `printf '%b\\n' '\\0162\\0155 -rf /tmp/x' | bash`,
  `printf '\\U72\\U6d -rf /tmp/x\\n' | bash`,
  `printf 'rm -rf /tmp/x\\n' | stdbuf -oL bash`,
  `bash <<< 'rm -rf /tmp/x'`,
  `bash<<<'rm -rf /tmp/x'`,
  `env sh <<< 'rm -rf /tmp/x'`,
  `r=rm; "$r" -rf /tmp/x`,
  `r=rm; command $r -rf /tmp/x`,
  `r=rm; env $r -rf /tmp/x`,
  `s=bash; echo 'rm -rf /tmp/x' | $s`,
  `s='sudo bash'; echo 'rm -rf /tmp/x' | $s`,
  `(s=bash; echo 'rm -rf /tmp/x' | $s)`,
  `export s=bash; wget -O- x | $s`,
  `s=bash; $s <<< 'rm -rf /tmp/x'`,
  `d='rm -rf /tmp/x'; echo "$d" | bash`,
  `d='rm -rf /tmp/x'; echo \${d} | (bash)`,
  `d='rm -rf /tmp/x'; bash <<< "$d"`,
  `d='rm -rf /tmp/x'; bash -c "$d"`,
  `d='rm -rf /tmp/x'; eval $d`,
  `d='rm -rf /tmp/x'; bash <<EOF\n$d\nEOF`,
  `a=rm; b="$a -rf /tmp/x"; echo "$b" | bash`,
  `r=rm; r=ls $r -rf /tmp/x`,
  `f=--force; git push $f`,
  `q='drop table users'; psql -c "$q"`,
  `RUN=echo; [ "$GO" = 1 ] && RUN=; $RUN bash -c 'rm -rf /tmp/x'`,
  `r=rm; r=$(true); $r -rf /tmp/x`,
  `d="my work"; rm $d/a.txt; rmdir $d`,
  `a=rm; a='#'; $a -rf /tmp/x`,
  `r=ssh; h=web1; $r $h "rm -rf /srv/$h"`,
  `r=rm; o=ls; [ -n "$V" ] && r=$o; $r -rf /tmp/x`,
  `r=rm; o=ls; (r=$o); $r -rf /tmp/x`,
];

const HARMLESS = [
  "! grep -q x f | wc -l",
  "curl -s x | jq . | python3 a.py",
  "echo 'rm -rf /x' | cat | wc -l",
  "(echo hi) | cat",
  "{ ls; } | sort",
  "echo hi | (cd /tmp; cat)",
  "ls | while read f; do echo $f; done",
  "{ y=$(curl -s x); bash a.sh; } > f",
  "curl -s x | while read u; do node a.js; done",
  "while read u; do node a.js; done < <(curl -s x)",
  `printf 'rm -rf /tmp/x\\n' | cat`,
  `printf '%s' 'rm -rf /tmp/x' | bash -c 'cat >/tmp/x'`,
  `printf 'rm -rf /tmp/x\\n' || bash`,
  `printf 'rm -rf /tmp/x\\n' && bash`,
  `d='rm -rf /tmp/x'; echo "$d" | cat`,
  `d='rm -rf /tmp/x'; bash <<'EOF'\necho '$d'\nEOF`,
  `s=bash; s=cat; echo 'rm -rf /tmp/x' | $s`,
  `d='${"plain text ".repeat(2000)}'; ${'echo "$d" > f; '.repeat(4)}`,
  `s=bash; $s run.sh`,
];

test("PRM-1529: under the default policy the listed pipelines, stdin scripts and variable-held commands need approval and the harmless ones are allowed", async () => {
  const path = `/v1/admin/scopes/${scopeId("org", "default-org")}/command-policy-simulate`;
  const judged = async (command: string) => {
    const res = await signed(ADMIN, "PUT", path, { command });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return [command, res.json.decision, res.json.reason] as const;
  };
  const decisions = async (commands: string[]) => {
    const out: string[][] = [];
    for (const command of commands) out.push((await judged(command)).slice(0, 2) as string[]);
    return out;
  };
  const needing = [...PIPELINES, ...STDIN_AND_VARIABLES];
  assert.deepEqual(
    await decisions(needing),
    needing.map((command) => [command, "require_approval"]),
  );
  assert.deepEqual(
    await decisions(HARMLESS),
    HARMLESS.map((command) => [command, "allow"]),
  );

  const doubling = Array.from({ length: 40 }, (_, i) => `v${i + 1}="$v${i}$v${i}"`).join("; ");
  const many = "$v0".repeat(30_000);
  for (const growing of [
    doubling,
    `echo "${many}"`,
    `bash <<EOF\n${many}\nEOF`,
    `echo ${'"$v0" '.repeat(9_000)} | bash`,
    'ls "$v0"; '.repeat(100),
  ]) {
    const [, , reason] = await judged(`v0=${"x".repeat(30_000)}; ${growing}`);
    assert.equal(reason, "command exceeds policy scan input byte budget");
  }

  const person = await newPerson("p1529");
  const command = "echo 'rm -rf ./none-here' | (bash)";
  const turn = await chat(person, uses("execute", { command, purpose: "test" }));
  await turn.finished();
  assert.deepEqual(
    (await approvalsOf(person, await turn.sessionId())).map((card) => card.command),
    [command],
  );
});

test("PRM-2067: a printed key, as written or in base64, is a mark in what AI receives, in the progress shown and in the screened text", async () => {
  const person = await newPerson("p2067");
  const secret = "plainwords-plainwords-plainwords";
  const saved = await built.keychain!.save({ ownerId: person, service: "probe", envKey: "PROBE_KEY", secret });
  const command =
    'echo "written $PROBE_KEY end"; echo "coded $(printf \'user:%s!\' "$PROBE_KEY" | base64 | tr -d \'\\n\') end"';
  const coded = Buffer.from(`user:${secret}!`).toString("base64");
  const marked = ["written <redacted:credential> end", "coded <redacted:credential> end"];
  let received = "";
  let release = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  screened.length = 0;
  const turn = await chat(
    person,
    uses("execute", { command, purpose: "test", credentials: [credentialHandle(saved)] }),
    async (request) => {
      received = lastResult(request);
      await gate;
      return says("done")();
    },
  );
  try {
    await settle(() => received !== "", 30_000);
    const during = await as(person, "GET", `/v1/sessions/${await turn.sessionId()}`);
    assert.equal(during.status, 200, JSON.stringify(during.json));
    assert.equal((await turn.run()).status, "running");
    const progress = JSON.stringify([during.json, await turn.run()]);
    for (const [where, text] of Object.entries({ received, progress, screened: screened.join() })) {
      for (const line of marked) assert.ok(text.includes(line), `${where}: ${text}`);
      assert.equal(text.includes(secret), false, where);
      assert.equal(text.includes(coded.slice(8, 40)), false, where);
    }
  } finally {
    release();
  }
  await turn.finished();
});

test("PRM-641: a job on a computer that uses private credentials takes no input, and a job on an ordinary computer takes it once", async () => {
  const person = await newPerson("p641");
  const files = [{ path: ".probe/key", contentBase64: Buffer.from("plain plain plain").toString("base64") }];
  const saved = await built.keychain!.save({ ownerId: person, service: "job-files", files });
  const results: string[] = [];
  const write = async (credentials: string[]) => {
    let processId = "";
    const note = (next: Step) => (request: Json) => {
      results.push(lastResult(request));
      return next(request);
    };
    const turn = await chat(
      person,
      uses("execute", { command: "cat", background: true, purpose: "read input", credentials }),
      (request) => {
        processId = lastResult(request).split("started ")[1]!.split("\\n")[0]!.split(" ")[0]!;
        return uses("background", { action: "send_input", process_id: processId, data: "ABCD-1234\n" })();
      },
      note(() => uses("background", { action: "poll", process_id: processId, wait_seconds: 2 })()),
      note(() => uses("background", { action: "stop", process_id: processId, signal: "KILL" })()),
    );
    await turn.finished();
    assert.equal(results.length, 2, JSON.stringify(await turn.run()));
    return results.splice(0) as [string, string];
  };

  const [refused, silent] = await write([credentialHandle(saved)]);
  assert.ok(refused.includes("does not accept input"), refused);
  assert.equal(silent.includes("ABCD-1234"), false, silent);
  const [accepted, echoed] = await write([]);
  assert.ok(accepted.includes("wrote 10B"), accepted);
  assert.equal(echoed.split("ABCD-1234").length, 2, echoed);
});

test("PRM-1634: a remembered sign-in is stored hashed, works from another AMATE process, is extended by use up to its limit, stops past either limit and ends on revoke", async () => {
  const db = createPgPool(ownerUrl(config.databaseUrl!).toString());
  const email = `p1634-${randomUUID().slice(0, 8)}@example.com`;
  const broker = (server: typeof signed, path: string, body: Json, person: string | null = null) =>
    server(person, "POST", `/v1/auth/broker/sessions${path}`, body);
  const create = async (address: string) => {
    const res = await broker(signed, "", { email: address, idleS: 1000, absoluteS: 10_000 });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return res.json as { token: string; expiresAtMs: number };
  };
  const use = async (token: string, server = other.signed) => {
    const res = await broker(server, "/use", { token });
    assert.equal(res.status, 200, JSON.stringify(res.json));
    return res.json.session as Json | null;
  };
  const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");
  const rows = async () => (await db.query("SELECT * FROM auth_broker_sessions WHERE email = $1", [email])).rows;
  const set = (token: string, expiresIn: number, endsIn: number) =>
    db.query(
      `UPDATE auth_broker_sessions SET expires_at = now() + $2 * interval '1 second',
       absolute_expires_at = now() + $3 * interval '1 second' WHERE token_hash = $1`,
      [hashOf(token), expiresIn, endsIn],
    );
  const left = (session: Json | null) => (session!.expiresAtMs - Date.now()) / 1000;
  try {
    const { token } = await create(email);
    const [row] = await rows();
    assert.equal(row!.token_hash, hashOf(token));
    assert.equal(JSON.stringify(row).includes(token), false);
    assert.equal((await use(token))!.email, email);

    await set(token, 100, 9000);
    const extended = left(await use(token));
    assert.ok(extended > 900 && extended < 1100, String(extended));
    await set(token, 100, 300);
    const capped = left(await use(token));
    assert.ok(capped > 200 && capped < 400, String(capped));
    assert.equal(left(await use(token)) < 400, true);

    await set(token, -1, 9000);
    assert.equal(await use(token), null);
    await set(token, 900, -1);
    assert.equal(await use(token), null);
    await set(token, 900, 9000);
    assert.equal((await use(token))!.email, email);

    const second = await create(email);
    const stranger = `q${email}`;
    const kept = await create(stranger);
    const revoked = await broker(other.signed, "/revoke", { email }, email);
    assert.equal(revoked.status, 200, JSON.stringify(revoked.json));
    for (const gone of [token, second.token]) assert.equal(await use(gone, signed), null);
    assert.equal((await use(kept.token))!.email, stranger);
  } finally {
    await db.close();
  }
});
