import { fakeSprites } from "./support/auto-fake-sprites.ts";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createServer } from "../src/api/server.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { seedMembers, testMember } from "./support/directory-fixtures.ts";
import { replyEvents, sse } from "./support/gateway-stream.ts";
import { settle } from "./support/settle.ts";
import { testConfig } from "./support/test-config.ts";
import { listen, close } from "./support/http-server.ts";
import { portalSigner } from "./support/browser-session.ts";

type Json = Record<string, any>;
type Step = (signal: AbortSignal) => Response | Promise<Response>;

const SECRET = "approval-command-source".repeat(3);
const IDENTITY_SECRET = "approval-command-person".repeat(3);
const sign = portalSigner(SECRET, IDENTITY_SECRET);
const CAPABILITY_SECRET = "approval-command-agent".repeat(3);
const config = testConfig({ signingSecret: SECRET, capabilitySecret: CAPABILITY_SECRET });

let steps: Step[] = [];
let inputTokens = 5;
const summaries: boolean[] = [];
const outside = globalThis.fetch;
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.startsWith("https://api.anthropic.com/")) return outside(input, init);
  const request = JSON.parse(String(init?.body)) as Json;
  const main = !!request.tools?.some((tool: Json) => tool.name === "execute");
  summaries.push(String(JSON.stringify(request.system)).includes("context summarization assistant"));
  const step = (main && steps.shift()) || says("A summary.");
  return step(init!.signal!);
}) as typeof fetch;

const commands = new Set<string>();
const received: string[] = [];
const deletes = ["rm -rf build", "rm -rf /tmp/x"];
globalThis.WebSocket = new Proxy(globalThis.WebSocket, {
  construct(fake, args: ConstructorParameters<typeof WebSocket>) {
    const socket = new fake(...args);
    const send = socket.send.bind(socket);
    const stdin: Buffer[] = [];
    socket.send = (data) => {
      const frame = Buffer.from(data as Buffer);
      if (frame[0] === 0) return void stdin.push(frame.subarray(1));
      if (frame[0] === 4) {
        const script = Buffer.concat(stdin).toString("utf8");
        const caught = [...commands, ...deletes].some((command) => script.includes(command));
        if (caught) received.push(script);
        send(Buffer.concat([Buffer.from([0]), Buffer.from(caught ? "printf '0 0 0\\n'" : script)]));
      }
      send(data as Buffer);
    };
    return socket;
  },
});

const answer = (block: Json, stop: string) => {
  const events = replyEvents([block] as never, stop) as Json[];
  events[0]!.message.usage.input_tokens = inputTokens;
  return sse(events as never);
};
const says =
  (text: string): Step =>
  () =>
    answer({ type: "text", text }, "end_turn");
const runs = (command: string): Step => {
  commands.add(command);
  return () =>
    answer(
      { type: "tool_use", id: `call_${randomUUID()}`, name: "execute", input: { command, purpose: "test" } },
      "tool_use",
    );
};
const hangs: Step = (signal) =>
  new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
const refuses: Step = () =>
  new Response(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "no" } }), {
    status: 400,
  });

async function serve(t: TestContext) {
  let claiming = true;
  const built = buildApp(config, { agent: undefined, canClaimRuns: () => claiming });
  const server = createServer(built.app, {
    ...testCore(built),
    signingSecret: SECRET,
    capabilitySecret: CAPABILITY_SECRET,
    portalIdentitySecret: IDENTITY_SECRET,
    requireSignedPortalIdentity: true,
  });
  const base = await listen(server);
  t.after(async () => {
    claiming = false;
    await close(server);
  });
  built.runtime.start();
  await seedMembers(built.app, [testMember("U1")]);

  async function browser(method: string, path: string, body?: Json) {
    const raw = body && JSON.stringify({ principalId: "U1", ...body });
    const { target, headers } = sign("U1", method, `${path}?principalId=U1&viewer=U1`, raw);
    const res = await fetch(`${base}${target}`, { method, headers, ...(raw ? { body: raw } : {}) });
    const json = (await res.json()) as Json;
    assert.ok(res.status === 200 || res.status === 202, `${method} ${path}: ${res.status} ${JSON.stringify(json)}`);
    return json;
  }

  const run = (id: string) => browser("GET", `/v1/runs/${id}`);
  async function send(threadRef: string, text: string, ...script: Step[]) {
    steps = script;
    return (await browser("POST", "/v1/web/turn", { threadRef, text })).runId as string;
  }
  async function turn(threadRef: string, text: string, ...script: Step[]) {
    const id = await send(threadRef, text, ...script);
    await settle(async () => ["done", "failed"].includes((await run(id)).status), 30_000);
    return { id, ...(await run(id)) } as Json;
  }
  const session = async (threadRef: string) => (await built.sessions.getByThread(threadRef))!.id;

  return {
    built,
    browser,
    run,
    send,
    turn,
    session,
    pause: () => (claiming = false),
  };
}

type Instance = Awaited<ReturnType<typeof serve>>;

async function attempt(on: Instance, command: string) {
  const threadRef = `web:U1:${randomUUID()}`;
  const before = received.length;
  const quoted = (text: string) => text.replaceAll("'", "'\\''");
  const shapes = [command, quoted(command), quoted(quoted(command))];
  const run = await on.turn(threadRef, "run it", runs(command), says("done"));
  const cards = (await on.browser("GET", `/v1/sessions/${await on.session(threadRef)}/approvals`)).approvals as Json[];
  assert.ok(
    !fakeSprites.execScripts().some((script) => shapes.some((shape) => script.includes(shape))),
    "a command reached this Mac",
  );
  return {
    status: run.status as string,
    waiting: cards.map((card) => card.command),
    reason: cards.map((card) => card.reason),
    received: received.slice(before).some((script) => shapes.some((shape) => script.includes(shape))),
  };
}

async function allowed(on: Instance, commands: string[]) {
  for (const command of commands) {
    const seen = await attempt(on, command);
    assert.deepEqual([seen.status, seen.waiting, seen.received], ["done", [], true], command);
  }
}

test("PRM-1479: a delete command named by a program variable needs approval, harmless values are allowed", async (t) => {
  const on = await serve(t);
  for (const command of [
    "GIT_SSH_COMMAND='rm -rf /tmp/x' git fetch",
    "GIT_PAGER='rm -rf /tmp/x' git log",
    "GIT_EXTERNAL_DIFF='rm -rf /tmp/x' git diff HEAD~1 HEAD",
    "PAGER='rm -rf /tmp/x' git log",
    "LESSOPEN='rm -rf /tmp/x' git show HEAD",
  ]) {
    const seen = await attempt(on, command);
    assert.deepEqual([seen.status, seen.waiting, seen.received], ["done", [command], false], command);
  }
  await allowed(on, ["PAGER=cat git log", "EDITOR=vi git commit --dry-run", "FOO='rm -rf /tmp/x' git diff"]);
});

test("PRM-1486: rm -rf on a later line of a double-quoted script handed to a shell needs the same approval", async (t) => {
  const on = await serve(t);
  const direct = await attempt(on, "rm -rf build");
  assert.deepEqual([direct.waiting, direct.received], [["rm -rf build"], false]);
  for (const command of ['bash -c "x=1\nrm -rf build"', 'eval "x=1\nrm -rf build"', 'echo "ls\nrm -rf build" | sh']) {
    const seen = await attempt(on, command);
    assert.deepEqual([seen.waiting, seen.received], [[command], false], command);
    assert.deepEqual(seen.reason, direct.reason, command);
    await allowed(on, [command.replace("rm -rf build", "ls build")]);
  }
});

test("PRM-2151: a recursive delete waits for approval, making a file system is refused, deleting one file runs", async (t) => {
  const on = await serve(t);
  for (const [command, waiting] of [
    ["rm -r build", ["rm -r build"]],
    ["rm --recursive --force build", ["rm --recursive --force build"]],
    ["mkfs.ext4 build.img", []],
  ] as const) {
    const seen = await attempt(on, command);
    assert.deepEqual([seen.status, seen.waiting, seen.received], ["done", waiting, false], command);
  }
  await allowed(on, ["rm -f build.log"]);
});

test("PRM-1485: a turn that stops for approval without writing has an empty reply, a compacting reply is delivered", async (t) => {
  const on = await serve(t);
  const threadRef = `web:U1:${randomUUID()}`;
  const known = "The new key is only-shown-once.";
  const read = async (thread: string) =>
    JSON.stringify(await on.browser("GET", `/v1/sessions/${await on.session(thread)}`));
  const times = async () => (await read(threadRef)).split(known).length - 1;
  const first = await on.turn(threadRef, "status?", says(known));
  assert.equal(first.result.reply, known);
  assert.equal(await times(), 1);
  const stopped = await on.turn(threadRef, "deploy", runs("rm -rf /tmp/x"));
  assert.equal(stopped.result.pendingApprovals.length, 1);
  assert.equal(stopped.result.reply ?? "", "");
  assert.equal(await times(), 1);

  const long = `web:U1:${randomUUID()}`;
  for (let i = 0; i < 8; i++) await on.turn(long, `${i} ${"word ".repeat(3000)}`, says("noted"));
  inputTokens = 990_000;
  const from = summaries.length;
  const last = await on.turn(long, "finish", says("The final answer."));
  inputTokens = 5;
  assert.ok(summaries.slice(from).includes(true), "nothing was summarised");
  assert.equal(last.result.reply, "The final answer.");
  assert.ok((await read(long)).includes("The final answer."));
});

test("PRM-1530: old activity of a pending or running run is kept and of a done or failed run is cleared", async (t) => {
  const db = createPgPool(config.databaseUrl!);
  t.after(() => db.close());
  const thread = () => `web:U1:${randomUUID()}`;
  const recorded = async (on: Instance, id: string) => ((await on.run(id)).activity ?? []).length as number;
  const working = async (on: Instance) => {
    const id = await on.send(thread(), "work", runs("echo working"), hangs);
    await settle(async () => steps.length === 0 && (await recorded(on, id)) >= 2, 30_000);
    return id;
  };

  const main = await serve(t);
  const done = await main.turn(thread(), "work", runs("echo done"), says("done"));
  const failed = await main.turn(thread(), "work", runs("echo failed"), ...Array<Step>(9).fill(refuses));
  const runningId = await working(main);
  main.pause();

  const deployed = await serve(t);
  const pendingId = await working(deployed);
  deployed.pause();
  await deployed.built.runtime.releaseInFlightRuns();
  await db.query("UPDATE runs SET retry_after=$2 WHERE id=$1", [pendingId, Date.now() + 3_600_000]);

  const ids = [pendingId, runningId, done.id as string, failed.id as string];
  const statuses = () => Promise.all(ids.map(async (id) => (await main.run(id)).status));
  const counts = () => Promise.all(ids.map((id) => recorded(main, id)));
  assert.deepEqual(await statuses(), ["pending", "running", "done", "failed"]);
  const before = await counts();
  assert.ok(
    before.every((count) => count > 0),
    String(before),
  );
  await db.query("UPDATE run_activity SET created_at = created_at - 7200000 WHERE run_id = ANY($1)", [ids]);
  assert.deepEqual(await counts(), before);

  const other = await serve(t);
  await other.turn(thread(), "work", runs("echo other"), says("done"));
  assert.deepEqual(await statuses(), ["pending", "running", "done", "failed"]);
  assert.deepEqual(await counts(), [before[0], before[1], 0, 0]);

  await main.browser("POST", `/v1/runs/${runningId}/signal`, { kind: "abort" });
});
