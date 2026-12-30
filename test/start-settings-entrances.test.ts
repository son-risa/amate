import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { CONTROL_PLANE_AUD, mintCapabilityToken } from "../src/auth/capability-token.ts";
import { mintSignedPayload } from "../src/auth/signed-token.ts";
import { createPostgresDeliveryStore } from "../src/delivery/postgres-delivery-store.ts";
import { createPgPool } from "../src/persistence/pg-pool.ts";
import { personalScope } from "../src/types.ts";
import { portalSigner } from "./support/browser-session.ts";
import { replyEvents, sseBody } from "./support/gateway-stream.ts";
import { close, listen } from "./support/http-server.ts";
import { settle } from "./support/settle.ts";
import { testDatabaseUrl } from "./support/test-database.ts";
import { ownerUrl } from "./support/test-tenant.ts";

type Json = Record<string, any>;

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SECRETS = {
  CORE_SIGNING_SECRET: "made-up-source-words".repeat(3),
  CAPABILITY_SECRET: "made-up-agent-words".repeat(3),
  PORTAL_IDENTITY_SECRET: "made-up-person-words".repeat(3),
  CONNECTOR_SECRET_KEY: "made-up-connector-words".repeat(3),
  SKILL_SIGNING_SECRET: "made-up-skill-words".repeat(3),
  PORTAL_SESSION_SECRET: "made-up-session-words".repeat(3),
};
const sign = portalSigner(SECRETS.CORE_SIGNING_SECRET, SECRETS.PORTAL_IDENTITY_SECRET);
const ADMIN = "admin-alice";
const HOME = mkdtempSync(join(tmpdir(), "qm-start-"));

after(() => rmSync(HOME, { recursive: true, force: true }));

const PRELOAD = `
import net from "node:net";
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (first, ...rest) {
  if (typeof first === "object" && first && "port" in first) return listen.call(this, { ...first, host: "127.0.0.1" }, ...rest);
  if (!Number.isInteger(Number(first))) return listen.call(this, first, ...rest);
  return listen.call(this, Number(first), "127.0.0.1", ...rest.filter((value) => typeof value !== "string"));
};
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  if (url.startsWith("http://127.0.0.1:")) return real(input, init);
  const key = new Headers(init?.headers).get("x-api-key");
  const body = typeof init?.body === "string" ? init.body : "";
  process.stdout.write("OUTSIDE " + JSON.stringify({ url, key, body }) + "\\n");
  const screened = url.startsWith("https://screen.example.test");
  return new Response(screened ? '{"score":0,"threshold":0.5}' : "{}", { status: screened ? 200 : 400, headers: { "content-type": "application/json" } });
};
`;

async function freePort(): Promise<number> {
  const server = createServer();
  const port = Number(new URL(await listen(server)).port);
  await close(server);
  return port;
}

async function start(env: Record<string, string>, cwd = HOME) {
  const port = await freePort();
  const child = spawn(
    process.execPath,
    ["--import", `data:text/javascript,${encodeURIComponent(PRELOAD)}`, join(ROOT, "src/index.ts")],
    {
      cwd,
      env: {
        PATH: process.env.PATH!,
        HOME,
        NODE_COMPILE_CACHE: join(HOME, "compiled"),
        PORT: String(port),
        DATA_DIR: join(HOME, `data-${port}`),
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
  const stop = async () => {
    child.kill("SIGKILL");
    await exited;
  };
  const deadline = setTimeout(() => child.kill("SIGKILL"), 60_000);
  const code = await Promise.race([ready, exited]);
  clearTimeout(deadline);
  const base = `http://127.0.0.1:${port}`;

  async function send(method: string, path: string, headers: Record<string, string>, raw?: string) {
    const res = await fetch(`${base}${path}`, { method, headers, ...(raw ? { body: raw } : {}) });
    const text = await res.text();
    return { status: res.status, text, json: (text.startsWith("{") ? JSON.parse(text) : {}) as Json };
  }

  function signed(person: string | null, method: string, path: string, body?: Json) {
    const raw = body && JSON.stringify(body);
    const { target, headers } = sign(person, method, path, raw);
    return send(method, target, headers, raw);
  }

  const outside = () =>
    output
      .split("\n")
      .filter((line) => line.startsWith("OUTSIDE "))
      .map((line) => JSON.parse(line.slice(8)) as { url: string; key: string | null; body: string });

  return { code, base, stop, send, signed, outside, output: () => output };
}

async function serving(t: TestContext, env: Record<string, string>, cwd?: string) {
  const server = await start({ DATABASE_URL: testDatabaseUrl(), ...env }, cwd);
  t.after(server.stop);
  assert.equal(server.code, null, server.output().slice(-3000));
  return server;
}

async function refused(env: Record<string, string>, ...said: string[]) {
  const server = await start({ DATABASE_URL: "postgres://made-up@127.0.0.1:1/none", ...env });
  await server.stop();
  assert.equal(server.code, 1, `${JSON.stringify(env)}\n${server.output().slice(-3000)}`);
  for (const words of said) assert.ok(server.output().includes(words), `${words}\n${server.output().slice(-3000)}`);
  return server.output();
}

interface Seen {
  method: string;
  url: string;
  headers: IncomingHttpHeaders;
  body: string;
}

async function vendor(t: TestContext, answer: (seen: Seen) => { body: string; type?: string; status?: number }) {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      const request = { method: req.method!, url: req.url!, headers: req.headers, body };
      seen.push(request);
      const reply = answer(request);
      res.writeHead(reply.status ?? 200, { "content-type": reply.type ?? "application/json", etag: '"made-up"' });
      res.end(reply.body);
    });
  });
  const url = await listen(server);
  t.after(() => close(server));
  return { url, seen };
}

const model = (t: TestContext) =>
  vendor(t, ({ body }) => {
    const asked = body.startsWith("{") ? (JSON.parse(body) as Json) : {};
    const text = asked.tools?.length ? "done" : '[{"text":"Likes green tea","sensitivity":"ordinary"}]';
    return { type: "text/event-stream", body: sseBody(replyEvents([{ type: "text", text }], "end_turn")) };
  });

const turn = (server: Awaited<ReturnType<typeof start>>, extra: Json = {}) =>
  server.signed(null, "POST", "/v1/turns", {
    surface: "test",
    actor: { externalId: ADMIN },
    conversation: { kind: "dm", threadRef: `entrance:${randomUUID()}` },
    text: "I like green tea",
    ...extra,
  });

test("PRM-1028: provider base URLs are trimmed, a bad one stops the start, and none leaves the built-in addresses", async (t) => {
  const bad: [string, string][] = [
    ["nope", "is not a valid URL: nope"],
    ["not a url", "is not a valid URL"],
    ["ftp://gw.example.com", "must be an http(s) URL"],
    ["https://made-up-user:made-up-word@gw.example.com", "must not contain credentials"],
    ["https://gw.example.com/v1?x=1", "must not contain a query string"],
    ["https://gw.example.com/v1?", "must not contain a query string"],
    ["https://gw.example.com/v1#part", "must not contain a fragment"],
    ["https://gw.example.com/v1#", "must not contain a fragment"],
  ];
  for (const [value, said] of bad) await refused({ OPENAI_BASE_URL: value }, "OPENAI_BASE_URL", said);

  const gateway = await vendor(t, () => ({ status: 401, body: "{}" }));
  const admin = { ADMIN_GRANTS: `${ADMIN}:org_admin` };
  const probe = (server: Awaited<ReturnType<typeof start>>, provider: string) =>
    server.signed(ADMIN, "PUT", `/v1/admin/model-providers/${provider}`, { apiKey: "made-up-model-word" });

  const set = await serving(t, {
    ...admin,
    ANTHROPIC_BASE_URL: ` ${gateway.url}/anth/v1// `,
    OPENAI_BASE_URL: `${gateway.url}/oai/v1/`,
    OPENROUTER_BASE_URL: "   ",
  });
  for (const [provider, prefix] of [
    ["anthropic", "/anth/"],
    ["openai", "/oai/v1/"],
  ]) {
    const before = gateway.seen.length;
    await probe(set, provider!);
    const paths = gateway.seen.slice(before).map((request) => request.url);
    assert.ok(paths.length > 0, `${provider} never reached the gateway\n${set.output().slice(-3000)}`);
    for (const path of paths) assert.ok(path.startsWith(prefix!) && !path.includes("//"), path);
  }
  await probe(set, "openrouter");
  assert.ok(
    set.outside().some(({ url }) => url.startsWith("https://openrouter.ai/")),
    JSON.stringify(set.outside()),
  );

  const unset = await serving(t, admin);
  for (const [provider, host] of [
    ["anthropic", "https://api.anthropic.com/"],
    ["openai", "https://api.openai.com/"],
  ]) {
    await probe(unset, provider!);
    assert.ok(
      unset.outside().some(({ url }) => url.startsWith(host!)),
      JSON.stringify(unset.outside()),
    );
  }
});

test("PRM-1032: MEMORY_STRATEGY is read past whitespace, defaults to per-turn, and an unknown spelling stops the start", async (t) => {
  const gateway = await model(t);
  const production = {
    NODE_ENV: "production",
    SANDBOX_BACKEND: "local",
    OIDC_CLIENT_ID: "made-up-client",
    OIDC_CLIENT_SECRET: "made-up-client-words",
    OIDC_ALLOWED_EMAIL_DOMAIN: "example.test",
  };
  for (const value of ["scratch-promote", "off", "Agent-Only", "bogus"])
    await refused(
      { ...production, PUBLIC_PORT: String(await freePort()), MEMORY_STRATEGY: value },
      `MEMORY_STRATEGY="${value}" is not recognized`,
    );

  for (const [value, saves] of [
    ["agent-only", false],
    ["agent-only\n", false],
    ["per-turn", true],
    [undefined, true],
  ] as const) {
    const server = await serving(t, {
      ...production,
      PUBLIC_PORT: String(await freePort()),
      ANTHROPIC_BASE_URL: gateway.url,
      ANTHROPIC_API_KEY: "made-up-model-word",
      MEMORY_CAPTURE_QUIET_MS: "0",
      ...(value === undefined ? {} : { MEMORY_STRATEGY: value }),
    });
    const notebook = async () => (await server.signed(ADMIN, "GET", `/v1/memory?principalId=${ADMIN}`)).text;
    for (const text of ["I like green tea", "and again"]) {
      const answer = await turn(server, { text });
      assert.equal(answer.json.status, "ok", `${answer.text}\n${server.output().slice(-3000)}`);
    }
    await settle(async () => (await notebook()).includes("green tea"), saves ? 15_000 : 3_000).catch(() => {});
    assert.equal((await notebook()).includes("Likes green tea"), saves, `${JSON.stringify(value)} ${await notebook()}`);
    await server.stop();
  }
});

function skill(dir: string, name: string) {
  mkdirSync(join(dir, name), { recursive: true });
  writeFileSync(join(dir, name, "SKILL.md"), `---\nname: ${name}\ndescription: a probe\n---\nbody\n`);
}

function workingDirectory() {
  const cwd = mkdtempSync(join(HOME, "cwd-"));
  skill(join(cwd, "skills-seed"), "seed-probe");
  skill(join(cwd, "plugins/onboarding/skills"), "onboard-probe");
  mkdirSync(join(cwd, "plugins/other"), { recursive: true });
  skill(join(cwd, "custom/skills"), "custom-probe");
  skill(join(cwd, "0"), "zero-probe");
  return cwd;
}

async function probes(server: Awaited<ReturnType<typeof start>>) {
  const answer = await server.signed(ADMIN, "GET", `/v1/skills?principalId=${ADMIN}`);
  assert.equal(answer.status, 200, answer.text);
  return ["seed-probe", "onboard-probe", "custom-probe", "zero-probe"].filter((name) => answer.text.includes(name));
}

test("PRM-1052: a blank ORG_ID starts the same organization as no ORG_ID", async (t) => {
  for (const blank of [undefined, "", " ", "\n", "\t"]) {
    const server = await serving(t, blank === undefined ? {} : { ORG_ID: blank });
    assert.ok(server.output().includes("(org=default-org,"), `${JSON.stringify(blank)}\n${server.output()}`);
    await server.stop();
  }
});

test("PRM-1055: a blank DATA_DIR or SKILLS_SEED_DIR means the default, and PLUGIN_SKILLS_DIRS picks or disables plugin skills", async (t) => {
  for (const blank of ["", " ", "\n", "\t"]) {
    const cwd = workingDirectory();
    const data = await serving(t, { DATA_DIR: blank }, cwd);
    assert.deepEqual(readdirSync(cwd).sort(), ["0", "custom", "data", "plugins", "skills-seed"], JSON.stringify(blank));
    await data.stop();
    const seeded = await serving(t, { SKILLS_SEED_DIR: blank }, cwd);
    assert.deepEqual(await probes(seeded), ["seed-probe", "onboard-probe"], JSON.stringify(blank));
    await seeded.stop();
  }
  for (const [value, expected] of [
    [undefined, ["seed-probe", "onboard-probe"]],
    ["plugins/onboarding/skills, custom/skills", ["seed-probe", "onboard-probe", "custom-probe"]],
    ["0", ["seed-probe"]],
  ] as const) {
    const server = await serving(t, value === undefined ? {} : { PLUGIN_SKILLS_DIRS: value }, workingDirectory());
    assert.deepEqual(await probes(server), expected, JSON.stringify(value));
    await server.stop();
  }
});

test("PRM-1288: PUBLIC_WEB_URL is chat's web URL too, unless CHAT_WEB_LINKS=off keeps it for the web app only", async (t) => {
  for (const links of [true, false]) {
    const slack = await vendor(t, ({ url }) => ({
      body: JSON.stringify({
        ok: true,
        url: "https://made-up.slack.test/",
        user_id: "U0",
        bot_id: "B0",
        team_id: "T0",
        channel: url.includes("conversations") ? { id: "C1", name: "made-up" } : "C1",
        ts: "101.300",
        channels: [],
        members: [],
        messages: [],
      }),
    }));
    const database = testDatabaseUrl();
    await createPostgresDeliveryStore(database).enqueue({
      idempotencyKey: randomUUID(),
      text: "Hello",
      destination: { type: "slack", target: "C1", persona: { id: "p 1", name: "Ada" } },
    });
    const server = await serving(t, {
      DATABASE_URL: database,
      PUBLIC_WEB_URL: "https://web.example.test",
      SLACK_BOT_TOKEN: "made-up-bot-word",
      SLACK_SIGNING_SECRET: "made-up-slack-words",
      SLACK_EVENTS_MODE: "http",
      SLACK_EVENTS_PORT: String(await freePort()),
      SLACK_API_URL: `${slack.url}/api/`,
      ...(links ? {} : { CHAT_WEB_LINKS: "off" }),
    });
    const token = await mintCapabilityToken(
      { actorId: ADMIN, scopeId: personalScope(ADMIN), aud: CONTROL_PLANE_AUD, exp: Date.now() + 60_000 },
      SECRETS.CAPABILITY_SECRET,
    );
    const drop = await server.send(
      "POST",
      "/v1/keychain/drops",
      { "x-agent-capability": token, "content-type": "application/json" },
      JSON.stringify({ service: "made-up", purpose: "a probe" }),
    );
    assert.ok(drop.json.url?.startsWith("https://web.example.test/drop/"), drop.text);

    const posted = () => slack.seen.find((request) => request.url.endsWith("chat.postMessage"));
    await settle(() => posted() !== undefined, 45_000).catch(() => {});
    assert.ok(posted(), server.output().slice(-3000));
    const blocks = JSON.parse(new URLSearchParams(posted()!.body).get("blocks")!) as Json[];
    const footer = blocks.at(-1)!.elements[0].text as string;
    assert.equal(footer, links ? "Answered as <https://web.example.test/personas/p%201|Ada>" : "Answered as Ada");
    await server.stop();
  }
});

async function upload(server: Awaited<ReturnType<typeof start>>) {
  const body = "made-up bytes";
  const sha = createHash("sha256").update(body).digest("hex");
  const { target, headers } = sign(null, "POST", "/v1/blobs", sha);
  const answer = await server.send("POST", target, { ...headers, "x-content-sha256": sha }, body);
  assert.equal(answer.status, 200, `${answer.text}\n${server.output().slice(-3000)}`);
  return answer.json.blobId as string;
}

test("PRM-1439 PRM-1440: TRANSFER_STORE picks the byte store, refuses other names and a bucketless s3, and S3_REGION is trimmed", async (t) => {
  for (const value of ["S3", "Local", "aws", "bogus"])
    await refused(
      { TRANSFER_STORE: value, S3_BUCKET: "made-up-bucket" },
      `TRANSFER_STORE="${value}" is not recognized`,
    );
  await refused({ TRANSFER_STORE: "s3" }, "TRANSFER_STORE=s3 needs S3_BUCKET");
  await refused({ TRANSFER_STORE: "s3", S3_BUCKET: "  " }, "TRANSFER_STORE=s3 needs S3_BUCKET");

  const s3 = await vendor(t, () => ({ type: "application/xml", body: "" }));
  for (const [store, region, used] of [
    [" s3 ", "  made-up-region-1 ", "made-up-region-1"],
    ["s3", "   ", "made-up-region-2"],
    [" local ", "made-up-region-1", null],
    ["", "made-up-region-1", null],
  ] as const) {
    const data = mkdtempSync(join(HOME, "bytes-"));
    const server = await serving(t, {
      DATA_DIR: data,
      TRANSFER_STORE: store,
      S3_BUCKET: "made-up-bucket",
      S3_REGION: region,
      AWS_REGION: "made-up-region-2",
      AWS_ENDPOINT_URL_S3: s3.url,
      AWS_ACCESS_KEY_ID: "made-up-access",
      AWS_SECRET_ACCESS_KEY: "made-up-words",
      AWS_EC2_METADATA_DISABLED: "true",
    });
    const before = s3.seen.length;
    await upload(server);
    const puts = s3.seen.slice(before).filter((request) => request.method === "PUT" || request.method === "POST");
    assert.equal(puts.length > 0, used !== null, JSON.stringify([store, puts.map((p) => p.url)]));
    assert.equal(existsSync(join(data, "transfer")) && readdirSync(join(data, "transfer")).length > 0, used === null);
    for (const put of puts)
      assert.ok(put.headers.authorization?.includes(`/${used}/s3/aws4_request`), put.headers.authorization);
    await server.stop();
  }
});

test("PRM-1441: only the listed private origins are allowed, and an entry with credentials stops the start unshown", async (t) => {
  const output = await refused(
    { PRIVATE_NETWORK_ALLOWED_ORIGINS: "http://gbrain.example.test:8787,http://zz-person:zz-word@192.0.2.7:9" },
    "PRIVATE_NETWORK_ALLOWED_ORIGINS entry 2 (http://192.0.2.7:9)",
  );
  assert.ok(!output.includes("zz-person") && !output.includes("zz-word"), output);

  const refusal = "a deployment operator can allow this exact origin";
  const listed = "http://192.0.2.1:8787 , http://192.0.2.2:8787/";
  for (const [value, cases] of [
    [
      undefined,
      [
        ["http://192.0.2.1:8787", true],
        ["http://10.0.0.1", true],
      ],
    ],
    [
      listed,
      [
        ["http://192.0.2.1:8787", false],
        ["http://192.0.2.2:8787", false],
        ["http://192.0.2.3:8787", true],
        ["http://192.0.2.1:8788", true],
      ],
    ],
  ] as const) {
    const server = await serving(t, {
      ADMIN_GRANTS: `${ADMIN}:org_admin`,
      ...(value === undefined ? {} : { PRIVATE_NETWORK_ALLOWED_ORIGINS: value }),
    });
    for (const [baseUrl, blocked] of cases) {
      const answer = await server.signed(ADMIN, "PUT", "/v1/admin/custom-providers/probe", {
        name: "probe",
        protocol: "openai",
        baseUrl,
        apiKey: "made-up-provider-word",
      });
      assert.equal(answer.status, 400, answer.text);
      assert.equal(answer.text.includes(refusal), blocked, `${value} ${baseUrl} ${answer.text}`);
    }
    await server.stop();
  }
});

test("PRM-1442: WORKSPACE_PROVISIONER_URL is used as given, and refused without a signing secret or beside model keys", async (t) => {
  const provisioner = await vendor(t, () => ({ body: '{"settings":{"modelGatewayKey":"made-up-own-word"}}' }));
  const url = `${provisioner.url}/provision/Make?x=1`;
  await refused({ WORKSPACE_PROVISIONER_URL: url, CORE_SIGNING_SECRET: "" }, "requires CORE_SIGNING_SECRET");
  await refused(
    {
      WORKSPACE_PROVISIONER_URL: url,
      OPENAI_API_KEY: "made-up-model-word",
      CODEX_AUTH_CREDENTIAL: "made-up-codex-word",
    },
    "cannot be combined with deployment model credentials: OPENAI_API_KEY, CODEX_AUTH_CREDENTIAL",
  );
  const database = testDatabaseUrl();
  const owner = createPgPool(ownerUrl(database).toString());
  await owner.q("INSERT INTO tenants(id) VALUES ($1)", [randomUUID()]);
  await owner.close();
  const server = await serving(t, { DATABASE_URL: database, WORKSPACE_PROVISIONER_URL: url });
  const assertion = await mintSignedPayload(
    {
      purpose: "trusted-self-serve",
      issuer: "https://id.example.test",
      subject: "founder-1",
      email: null,
      externalOrg: { id: "42", name: "Made Up Robotics" },
      org: "org:default-org",
      exp: Date.now() + 55_000,
      jti: randomUUID(),
    },
    SECRETS.PORTAL_IDENTITY_SECRET,
  );
  const answer = await server.signed(null, "POST", "/v1/auth/broker/self-serve", { assertion });
  assert.deepEqual(
    provisioner.seen.map((request) => request.url),
    ["/provision/Make?x=1"],
    `${answer.text}\n${server.output().slice(-3000)}`,
  );
});

test("PRM-1444: the partner chat shows its configured label and mark, and a mark that is not path data stops the start", async (t) => {
  const partner = {
    GENERIC_CHAT_URL: "http://127.0.0.1:9",
    GENERIC_CHAT_SECRET: "made-up-partner-words".repeat(3),
    GENERIC_CHAT_ISSUER: "https://partner.example.test",
    GENERIC_CHAT_LABEL: "Made Up Chat",
  };
  await refused(
    { ...partner, GENERIC_CHAT_MARK: "<svg><script>1</script></svg>" },
    "GENERIC_CHAT_MARK must be SVG path data",
  );
  for (const mark of ["M2 2h20v20H2z", undefined]) {
    const server = await serving(t, {
      ...partner,
      PUBLIC_PORT: String(await freePort()),
      ...(mark ? { GENERIC_CHAT_MARK: mark } : {}),
    });
    const me = await server.signed(ADMIN, "GET", "/v1/web/me");
    assert.equal(me.status, 200, `${me.text}\n${server.output().slice(-3000)}`);
    const surface = (me.json.chatSurfaces as Json[]).find((item) => item.label === "Made Up Chat");
    assert.ok(surface, me.text);
    assert.equal(surface.mark, mark);
    await server.stop();
  }
});

const PROXY = {
  SECURITY_SCREEN: "enforce",
  SECURITY_SCREEN_CLASSIFIER: "proxy",
  SECURITY_SCREEN_PROXY_PROVIDER: "example-screen",
  SECURITY_SCREEN_PROXY_ENDPOINT: "https://screen.example.test/classify",
  SECURITY_SCREEN_PROXY_TOKEN: "made-up-screen-word",
};

test("PRM-1037: the screening proxy needs all three settings and the proxy classifier, and refuses a bad provider or endpoint", async (t) => {
  await refused(
    { SECURITY_SCREEN_CLASSIFIER: "proxy" },
    "requires SECURITY_SCREEN_PROXY_PROVIDER, SECURITY_SCREEN_PROXY_ENDPOINT, and SECURITY_SCREEN_PROXY_TOKEN",
  );
  await refused(
    { SECURITY_SCREEN_PROXY_PROVIDER: "example-screen" },
    "SECURITY_SCREEN_PROXY_* requires SECURITY_SCREEN_CLASSIFIER=proxy",
  );
  for (const [provider, said] of [
    ["Bad Provider", "must be a lowercase DNS label"],
    ["-leading", "must be a lowercase DNS label"],
    ["a".repeat(64), "must be a lowercase DNS label"],
    ["surface", "must not collide"],
    ["origin", "must not collide"],
  ])
    await refused({ ...PROXY, SECURITY_SCREEN_PROXY_PROVIDER: provider! }, `SECURITY_SCREEN_PROXY_PROVIDER ${said}`);
  for (const endpoint of [
    "http://screen.example.test/classify",
    "https://made-up-user:made-up-word@screen.example.test/classify",
    "https://screen.example.test/classify#part",
    "https://screen.example.test./classify",
  ])
    await refused(
      { ...PROXY, SECURITY_SCREEN_PROXY_ENDPOINT: endpoint },
      "SECURITY_SCREEN_PROXY_ENDPOINT must be an HTTPS URL",
    );

  const gateway = await model(t);
  const base = { ANTHROPIC_BASE_URL: gateway.url, ANTHROPIC_API_KEY: "made-up-model-word" };
  const screened = { origin: { kind: "automation", screenData: "an outside note" } };

  const proxied = await serving(t, { ...base, ...PROXY });
  const first = await turn(proxied, screened);
  const calls = proxied.outside().filter(({ url }) => url === PROXY.SECURITY_SCREEN_PROXY_ENDPOINT);
  assert.ok(calls.length > 0, `${first.text}\n${proxied.output().slice(-3000)}`);
  assert.equal(calls[0]!.key, "made-up-screen-word");
  assert.ok((JSON.parse(calls[0]!.body) as Json).metadata["example-screen"], calls[0]!.body);
  await proxied.stop();

  const plain = await serving(t, { ...base, SECURITY_SCREEN: "enforce" });
  const second = await turn(plain, screened);
  assert.deepEqual(plain.outside(), [], second.text);
  assert.ok(!plain.output().includes("Security screen proxy"), plain.output().slice(-3000));
});

test("PRM-1037: qm.config declares a proxy screen only with its secret, and refuses anything else", () => {
  const screen = {
    mode: "observe",
    classifier: "proxy",
    provider: "example-screen",
    endpoint: "https://screen.example.test/classify",
  };
  const secretEnv = { core: { SECURITY_SCREEN_PROXY_TOKEN: "EXAMPLE_SCREEN_TOKEN" } };
  const get = (extra: Json) => {
    const path = join(mkdtempSync(join(HOME, "config-")), "qm.config.json");
    const base = {
      contract: 1,
      orgId: "acme",
      publicUrl: "http://localhost:8080",
      target: "docker",
      services: ["core"],
    };
    writeFileSync(path, JSON.stringify({ ...base, ...extra }));
    return spawnSync(
      process.execPath,
      [join(ROOT, "cli/bin/qm.ts"), "config", "get", "securityScreen", "--config", path],
      { cwd: dirname(path), env: { PATH: process.env.PATH!, HOME }, encoding: "utf8", timeout: 60_000 },
    );
  };
  const loaded = get({ securityScreen: screen, secretEnv });
  assert.equal(loaded.status, 0, loaded.stderr);
  assert.deepEqual(JSON.parse(loaded.stdout), screen);
  const refusals: [Json, string][] = [
    [{ securityScreen: screen }, "requires secretEnv.core.SECURITY_SCREEN_PROXY_TOKEN"],
    [{ secretEnv }, "SECURITY_SCREEN_PROXY_TOKEN requires securityScreen"],
    ...(
      [
        [{ classifier: "sdk" }, '"securityScreen.classifier" must be'],
        [{ mode: "shadow" }, '"securityScreen.mode" must be'],
        [{ backend: "proxy" }, "securityScreen.backend is retired"],
        [{ provider: "Bad Provider" }, '"securityScreen.provider" must be a lowercase DNS label'],
        [{ provider: "surface" }, '"securityScreen.provider" must not collide'],
        [{ provider: "origin" }, '"securityScreen.provider" must not collide'],
        [{ endpoint: "http://screen.example.test/classify" }, '"securityScreen.endpoint" must be an HTTPS URL'],
        [{ extra: true }, '"securityScreen.extra" is not recognized'],
      ] as const
    ).map(([wrong, said]): [Json, string] => [{ securityScreen: { ...screen, ...wrong }, secretEnv }, said]),
  ];
  for (const [config, said] of refusals) {
    const result = get(config);
    const output = `${result.stdout}${result.stderr}`;
    assert.equal(result.status, 1, `${JSON.stringify(config)}\n${output}`);
    assert.ok(output.includes(said), `${JSON.stringify(config)}\n${output}`);
  }
});
