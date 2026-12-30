import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { createLocalWebReleaseStore, deployBundledRelease } from "../src/web/releases.ts";
import { browserSessionCookie, browserSessionDeps, portalSigner } from "./support/browser-session.ts";
import { close, listen } from "./support/http-server.ts";
import { settle } from "./support/settle.ts";
import { testDatabaseUrl } from "./support/test-database.ts";

type Json = Record<string, any>;

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SECRETS = {
  CORE_SIGNING_SECRET: "made-up-source-words".repeat(3),
  CAPABILITY_SECRET: "made-up-agent-words".repeat(3),
  PORTAL_IDENTITY_SECRET: "made-up-person-words".repeat(3),
  CONNECTOR_SECRET_KEY: "made-up-connector-words".repeat(3),
  SKILL_SIGNING_SECRET: "made-up-skill-words".repeat(3),
  PORTAL_SESSION_SECRET: browserSessionDeps.portalSession.secret,
};
const sign = portalSigner(SECRETS.CORE_SIGNING_SECRET, SECRETS.PORTAL_IDENTITY_SECRET);
const HOME = mkdtempSync(join(tmpdir(), "qm-report-"));

after(() => rmSync(HOME, { recursive: true, force: true }));

const PRELOAD = `
import net from "node:net";
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (first, ...rest) {
  if (typeof first === "object" && first && "port" in first) return listen.call(this, { ...first, host: "127.0.0.1" }, ...rest);
  if (!Number.isInteger(Number(first))) return listen.call(this, first, ...rest);
  return listen.call(this, Number(first), "127.0.0.1", ...rest.filter((value) => typeof value !== "string"));
};
`;

async function freePort(): Promise<number> {
  const server = createServer();
  const port = Number(new URL(await listen(server)).port);
  await close(server);
  return port;
}

async function start(t: TestContext, env: Record<string, string> = {}) {
  const port = await freePort();
  const publicPort = await freePort();
  const data = join(HOME, `private-data-${port}`);
  const child = spawn(
    process.execPath,
    ["--import", `data:text/javascript,${encodeURIComponent(PRELOAD)}`, join(ROOT, "src/index.ts")],
    {
      cwd: HOME,
      env: {
        PATH: process.env.PATH!,
        HOME,
        NODE_COMPILE_CACHE: join(HOME, "compiled"),
        PORT: String(port),
        PUBLIC_PORT: String(publicPort),
        DATA_DIR: data,
        DATABASE_URL: testDatabaseUrl(),
        ...SECRETS,
        ...env,
      },
    },
  );
  let output = "";
  const exited = new Promise<number | null>((resolve) => child.once("close", (code) => resolve(code)));
  const ready = new Promise<null>((resolve) => {
    for (const stream of [child.stdout, child.stderr])
      stream.on("data", (chunk) => {
        output += chunk;
        if (output.includes("[qm] listening on")) resolve(null);
      });
  });
  t.after(async () => {
    child.kill("SIGKILL");
    await exited;
  });
  const deadline = setTimeout(() => child.kill("SIGKILL"), 60_000);
  const code = await Promise.race([ready, exited]);
  clearTimeout(deadline);

  async function get(url: string, headers: Record<string, string>) {
    const res = await fetch(url, { headers });
    return { status: res.status, csp: res.headers.get("content-security-policy") ?? "", text: await res.text() };
  }

  return {
    code,
    data,
    output: () => output,
    me(person: string) {
      const { target, headers } = sign(person, "GET", "/v1/web/me");
      return get(`http://127.0.0.1:${port}${target}`, headers);
    },
    page(person: string, path = "/", extra: Record<string, unknown> = {}) {
      return get(`http://127.0.0.1:${publicPort}${path}`, { cookie: browserSessionCookie(person, extra) });
    },
    async terminate() {
      child.kill("SIGTERM");
      return exited;
    },
  };
}

type Program = Awaited<ReturnType<typeof start>>;

async function serving(t: TestContext, env: Record<string, string> = {}) {
  const program = await start(t, env);
  assert.equal(program.code, null, program.output().slice(-3000));
  return program;
}

async function publish(program: Program) {
  const bundle = mkdtempSync(join(HOME, "bundle-"));
  writeFileSync(join(bundle, "index.html"), "<html><head><title>app</title></head><body></body></html>");
  await deployBundledRelease(createLocalWebReleaseStore(join(program.data, "web-ui")), bundle);
}

function breakLiveRelease(program: Program, words: string) {
  const pointer = join(program.data, "web-ui", "live.json");
  mkdirSync(dirname(pointer), { recursive: true });
  writeFileSync(pointer, words);
}

async function collector(t: TestContext) {
  const events: Json[] = [];
  const transactions: Json[] = [];
  const headers: Json[] = [];
  const server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    const lines = (req.headers["content-encoding"] === "gzip" ? gunzipSync(body) : body).toString().split("\n");
    if (lines[0]) headers.push(JSON.parse(lines[0]));
    for (let i = 1; i + 1 < lines.length; i += 2) {
      const type = JSON.parse(lines[i]!).type;
      if (type === "event") events.push(JSON.parse(lines[i + 1]!));
      if (type === "transaction") transactions.push(JSON.parse(lines[i + 1]!));
    }
    res.end("{}");
  });
  const url = new URL(await listen(server));
  t.after(() => close(server));
  return { env: { SENTRY_DSN: `http://public@${url.host}/42` }, events, transactions, headers };
}

const releaseEvents = (events: Json[]) => events.filter((e) => e.tags.error_code === "web.release_unavailable");

const directive = (csp: string, name: string) => csp.split("; ").find((part) => part.startsWith(`${name} `));

const MODULE = "https://cdn.example.com/analytics.js";
const GOOD = { module: MODULE, connect: ["https://collect.example.com", "https://second.example.com"] };

test("PRM-1306: with no WEB_UI_ANALYTICS the program passes no module and allows no origin; a named HTTPS module is passed with its options and its origins allowed", async (t) => {
  const bare = await serving(t);
  await publish(bare);
  const bareMe = await bare.me("alice@example.com");
  assert.equal(bareMe.status, 200, bareMe.text);
  assert.equal("analytics" in (JSON.parse(bareMe.text) as Json), false);
  const barePage = await bare.page("alice@example.com");
  assert.equal(barePage.status, 200, barePage.text);
  assert.equal(directive(barePage.csp, "script-src"), "script-src 'self' 'wasm-unsafe-eval'");
  assert.equal(directive(barePage.csp, "connect-src"), "connect-src 'self'");
  await bare.terminate();

  const options = { site: "made-up-site", nested: { sample: 2 } };
  const named = await serving(t, { WEB_UI_ANALYTICS: JSON.stringify({ ...GOOD, options }) });
  await publish(named);
  const namedMe = await named.me("alice@example.com");
  assert.equal(namedMe.status, 200, namedMe.text);
  assert.deepEqual((JSON.parse(namedMe.text) as Json).analytics, { module: MODULE, options });
  const namedPage = await named.page("alice@example.com");
  assert.equal(namedPage.status, 200, namedPage.text);
  assert.equal(directive(namedPage.csp, "script-src"), "script-src 'self' 'wasm-unsafe-eval' https://cdn.example.com");
  assert.equal(
    directive(namedPage.csp, "connect-src"),
    "connect-src 'self' https://collect.example.com https://second.example.com",
  );
});

test("PRM-1307: the program refuses to start, naming WEB_UI_ANALYTICS, on each of the six shapes", async (t) => {
  const shapes: [string, unknown][] = [
    ["protocol-relative module", { ...GOOD, module: "//cdn.example.com/analytics.js" }],
    ["http module", { ...GOOD, module: "http://cdn.example.com/analytics.js" }],
    ["connect origin with a path", { ...GOOD, connect: ["https://collect.example.com/path"] }],
    ["connect not a list", { ...GOOD, connect: "https://collect.example.com" }],
    ["unknown key", { ...GOOD, conect: [] }],
    ["array instead of object", [GOOD]],
  ];
  for (const [shape, value] of shapes) {
    const program = await start(t, { WEB_UI_ANALYTICS: JSON.stringify(value) });
    assert.equal(program.code, 1, `${shape}\n${program.output().slice(-3000)}`);
    assert.match(program.output(), /Error: WEB_UI_ANALYTICS /, shape);
  }
  await serving(t, { WEB_UI_ANALYTICS: JSON.stringify(GOOD) });
});

test("PRM-67: the error and timing reports the program sends to Sentry carry no exception text, cause, extra data, raw URL, user or org", async (t) => {
  const sentry = await collector(t);
  const person = "private-alice@example.com";
  const program = await serving(t, {
    ...sentry.env,
    SENTRY_TRACES_SAMPLE_RATE: "1",
    SENTRY_DEPLOYMENT: "test-deployment",
    ORG_ID: "private-org",
  });
  breakLiveRelease(program, "private-pointer-words");
  assert.equal((await program.me(person)).status, 200);
  const failed = await program.page(person, "/private-path?token=private-query", { org: "private-org" });
  assert.equal(failed.status, 503, failed.text);
  assert.match(program.output(), /private-pointer-words/);
  await settle(() => releaseEvents(sentry.events).length >= 1 && sentry.transactions.length >= 2);
  assert.equal(await program.terminate(), 0, program.output().slice(-3000));

  assert.equal(releaseEvents(sentry.events).length, 1);
  const [event] = releaseEvents(sentry.events) as [Json];
  assert.ok(event.exception.values.length >= 2, "the cause is reported as a second exception");
  for (const exception of event.exception.values) assert.equal(exception.value, "web.release_unavailable");
  for (const report of sentry.events) {
    assert.equal(report.extra, undefined);
    assert.equal(report.user, undefined);
    assert.equal(report.request, undefined);
    assert.deepEqual(
      Object.keys(report.contexts ?? {}).filter((key) => key !== "trace"),
      [],
    );
  }
  for (const transaction of sentry.transactions) {
    assert.equal(transaction.user, undefined);
    assert.equal(transaction.request, undefined);
    assert.deepEqual(Object.keys(transaction.contexts), ["trace"]);
    assert.doesNotMatch(JSON.stringify(transaction.contexts.trace.data), /url\.full|http\.url|http\.query|header/);
  }
  assert.doesNotMatch(JSON.stringify(sentry.events), /private/);
  assert.doesNotMatch(JSON.stringify(sentry.transactions), /private/);
  assert.doesNotMatch(JSON.stringify(sentry.headers), /private/);
});

test("PRM-1103: with SENTRY_TRACES_SAMPLE_RATE absent, 5 or 0 the program sends no transaction, still sends its 3 errors and exits 0", async (t) => {
  for (const rate of [{}, { SENTRY_TRACES_SAMPLE_RATE: "5" }, { SENTRY_TRACES_SAMPLE_RATE: "0" }] as Record<
    string,
    string
  >[]) {
    const sentry = await collector(t);
    const program = await serving(t, { ...sentry.env, ...rate });
    breakLiveRelease(program, "not a pointer");
    for (let i = 0; i < 3; i++) assert.equal((await program.page("alice@example.com")).status, 503);
    assert.equal((await program.me("alice@example.com")).status, 200);
    assert.equal(await program.terminate(), 0, program.output().slice(-3000));
    assert.equal(sentry.transactions.length, 0, JSON.stringify(rate));
    assert.equal(releaseEvents(sentry.events).length, 3, JSON.stringify(rate));
  }
});

test("PRM-1280: just after start the program sends no event for either database connect timeout, and does send another failure", async (t) => {
  const sentry = await collector(t);
  const program = await serving(t, sentry.env);
  const failures = [
    "timeout exceeded when trying to connect",
    "Connection terminated due to connection timeout",
    "made-up database is down",
  ];
  for (const words of failures) {
    breakLiveRelease(program, words);
    assert.equal((await program.page("alice@example.com")).status, 503);
  }
  assert.equal(await program.terminate(), 0, program.output().slice(-3000));
  const logged = program
    .output()
    .split("\n")
    .filter((line) => line.startsWith("[failed] web.release_unavailable"));
  assert.equal(logged.length, 3, program.output().slice(-3000));
  assert.ok(logged[0]!.includes(failures[0]!) && !logged[0]!.includes("[sentry="), logged[0]);
  assert.ok(logged[1]!.includes(failures[1]!) && !logged[1]!.includes("[sentry="), logged[1]);
  const sent = releaseEvents(sentry.events);
  assert.equal(sent.length, 1);
  assert.ok(logged[2]!.includes(`[sentry=${sent[0]!.event_id}]`), logged[2]);
});
