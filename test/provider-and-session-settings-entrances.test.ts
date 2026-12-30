import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { portalSigner } from "./support/browser-session.ts";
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
  PORTAL_SESSION_SECRET: "made-up-session-words".repeat(3),
};
const sign = portalSigner(SECRETS.CORE_SIGNING_SECRET, SECRETS.PORTAL_IDENTITY_SECRET);
const ADMIN = "admin-alice";
const HOME = mkdtempSync(join(tmpdir(), "qm-providers-"));

after(() => rmSync(HOME, { recursive: true, force: true }));

const PRELOAD = `
import dns from "node:dns";
import net from "node:net";
import { syncBuiltinESMExports } from "node:module";
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (first, ...rest) {
  if (typeof first === "object" && first && "port" in first) return listen.call(this, { ...first, host: "127.0.0.1" }, ...rest);
  if (!Number.isInteger(Number(first))) return listen.call(this, first, ...rest);
  return listen.call(this, Number(first), "127.0.0.1", ...rest.filter((value) => typeof value !== "string"));
};
const local = (name) => name === "localhost" || net.isIP(name) !== 0;
const missing = (name) => Object.assign(new Error("getaddrinfo ENOTFOUND " + name), { code: "ENOTFOUND" });
const lookup = dns.lookup;
dns.lookup = (name, ...rest) => (local(name) ? lookup(name, ...rest) : rest.at(-1)(missing(name)));
const promised = dns.promises.lookup;
dns.promises.lookup = async (name, options) => {
  if (local(name)) return promised(name, options);
  process.stdout.write("LOOKUP " + name + "\\n");
  throw missing(name);
};
syncBuiltinESMExports();
const real = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input?.url ?? input));
  if (url.hostname === "127.0.0.1") return real(input, init);
  const request = new Request(input, init);
  const body = await request.text();
  const authorization = request.headers.get("authorization");
  process.stdout.write("OUTSIDE " + JSON.stringify({ method: request.method, url: url.href, authorization, body }) + "\\n");
  const reply = (status, value) => new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });
  if (url.hostname === "api.render.com" && url.pathname.endsWith("/builds"))
    return reply(200, { id: "img-made-up", name: "qm-computer-v1", sandboxGroupId: "sbg-made-up", status: "succeeded", sourceDigest: "sha256:" + "a".repeat(64) });
  if (url.hostname !== "dashboard.porter.run") return reply(400, {});
  if (url.pathname.includes("/v1/volume")) return reply(200, { id: "vol-made-up", name: "made-up" });
  if (url.pathname.endsWith("/v1/sandbox")) return reply(200, { sandboxes: [] });
  return reply(400, { error: "made-up refusal" });
};
`;

interface Outside {
  method: string;
  url: string;
  authorization: string | null;
  body: string;
}

async function freePort(): Promise<number> {
  const server = createServer();
  const port = Number(new URL(await listen(server)).port);
  await close(server);
  return port;
}

async function start(env: Record<string, string>) {
  const port = await freePort();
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

  async function signed(method: string, path: string, person: string | null, body?: Json) {
    const raw = body && JSON.stringify(body);
    const { target, headers } = sign(person, method, path, raw);
    const res = await fetch(`http://127.0.0.1:${port}${target}`, { method, headers, ...(raw ? { body: raw } : {}) });
    const text = await res.text();
    return { status: res.status, text, json: (text.startsWith("{") ? JSON.parse(text) : {}) as Json };
  }

  const lines = (mark: string) =>
    output
      .split("\n")
      .filter((line) => line.startsWith(mark))
      .map((line) => line.slice(mark.length));
  const outside = () => lines("OUTSIDE ").map((line) => JSON.parse(line) as Outside);

  return { code, stop, signed, outside, lookups: () => lines("LOOKUP "), output: () => output };
}

async function serving(t: TestContext, env: Record<string, string>) {
  const server = await start({ DATABASE_URL: testDatabaseUrl(), ...env });
  t.after(server.stop);
  assert.equal(server.code, null, server.output().slice(-3000));
  return server;
}

async function refused(env: Record<string, string>, said: RegExp) {
  const server = await start({ DATABASE_URL: "postgres://made-up@127.0.0.1:1/none", ...env });
  await server.stop();
  assert.equal(server.code, 1, `${JSON.stringify(env)}\n${server.output().slice(-3000)}`);
  assert.match(server.output(), said);
}

const PORTER = {
  DEPLOY_PROVIDER: "porter",
  PORTER_DEPLOY_PROJECT_ID: "7",
  PORTER_DEPLOY_CLUSTER_ID: "9",
  PORTER_DEPLOY_API_TOKEN: "tok",
};
const GATE = { AWS_DEPLOY_GATE_SECRET: "0123456789abcdef0123456789abcdef" };

async function published(t: TestContext, env: Record<string, string>) {
  const server = await serving(t, { ...PORTER, ADMIN_GRANTS: `${ADMIN}:org_admin`, ...env });
  const handled = await server.signed("PUT", "/v1/admin/scopes/org:default-org/app-handle", ADMIN, { handle: "acme" });
  assert.equal(handled.status, 200, `${handled.text}\n${server.output().slice(-3000)}`);
  const answer = await server.signed("POST", "/v1/apps", null, {
    ownerScopeId: `personal:${ADMIN}`,
    createdBy: ADMIN,
    name: "probe",
    entrypoint: "node server.js",
    files: [{ path: "server.js", data: "1" }],
  });
  const create = () => server.outside().find(({ url }) => url.endsWith("/v1/sandbox/run"));
  await settle(() => create() !== undefined, 10_000).catch(() => {});
  assert.ok(create(), `${answer.text}\n${server.output().slice(-3000)}`);
  const asked = create()!;
  await server.stop();
  return {
    url: asked.url,
    authorization: asked.authorization,
    body: JSON.parse(asked.body) as Json,
    probed: server
      .lookups()
      .filter((name) => name.startsWith("qm-probe-"))
      .map((name) => name.slice(name.indexOf(".") + 1)),
    warned: server.output().includes("without an apps domain"),
  };
}

test("PRM-1059: the Porter deploy settings read at start reach Porter, the apps domain, the warning and the refusal", async (t) => {
  const own = { PORTER_DEPLOY_APPS_DOMAIN: "apps.example.com" };
  const shared = { DEPLOY_APPS_DOMAIN: "apps.example.com", ...GATE };
  const cases: Record<string, string>[] = [
    {
      ...own,
      PORTER_DEPLOY_RUNNER_IMAGE: "ghcr.io/x/runner:1",
      PORTER_DEPLOY_VISIBILITY: "private",
      PORTER_DEPLOY_TTL_SEC: "3600",
    },
    {},
    { ...own, ...GATE },
    { PORTER_DEPLOY_APPS_DOMAIN: "  " },
    shared,
    { ...shared, PORTER_DEPLOY_APPS_DOMAIN: "apps.other.example.com" },
    { PORTER_DEPLOY_VISIBILITY: "internal" },
    { PORTER_DEPLOY_VISIBILITY: "private" },
  ];
  const [full, bare, gated, blank, deployOnly, both, internal, hidden] = await Promise.all(
    cases.map((env) => published(t, env)),
  );
  const domains = (seen: Json) => seen.body.networking.flatMap((port: Json) => port.domains ?? []);

  assert.equal(full!.authorization, "Bearer tok");
  assert.equal(full!.url, "https://dashboard.porter.run/api/v2/alpha/projects/7/clusters/9/v1/sandbox/run");
  assert.equal(full!.body.image, "ghcr.io/x/runner:1");
  assert.equal(full!.body.ttl_seconds, 3600);
  assert.deepEqual(
    domains(full!).map((d: Json) => [d.domain.slice(d.domain.indexOf(".") + 1), d.visibility]),
    [["apps.example.com", "private"]],
    JSON.stringify(full!.body),
  );
  assert.equal(hidden!.body.networking[0].internal, undefined, JSON.stringify(hidden!.body));

  assert.deepEqual({ probed: bare!.probed, warned: bare!.warned }, { probed: [], warned: true });
  assert.deepEqual(gated!.probed, ["apps.example.com"]);
  const shape = (seen: Json) => [
    seen.probed,
    seen.warned,
    seen.body.networking,
    seen.body.image,
    seen.body.ttl_seconds,
  ];
  assert.deepEqual(shape(blank!), shape(bare!));

  assert.deepEqual(deployOnly!.probed, ["apps.example.com"]);
  assert.deepEqual(domains(deployOnly!), [], JSON.stringify(deployOnly!.body));
  assert.equal(deployOnly!.body.networking[0].internal, true, JSON.stringify(deployOnly!.body));
  assert.deepEqual(
    domains(both!).map((d: Json) => d.domain.slice(d.domain.indexOf(".") + 1)),
    ["apps.other.example.com"],
    JSON.stringify(both!.body),
  );

  assert.equal(internal!.body.networking[0].internal, true, JSON.stringify(internal!.body));
  await refused({ ...PORTER, PORTER_DEPLOY_VISIBILITY: "internal", ...own }, /PORTER_DEPLOY_APPS_DOMAIN/);
});

const production = async () => ({
  NODE_ENV: "production",
  SANDBOX_BACKEND: "local",
  OIDC_CLIENT_ID: "made-up-client",
  OIDC_CLIENT_SECRET: "made-up-client-words",
  OIDC_ALLOWED_EMAIL_DOMAIN: "example.test",
  PUBLIC_PORT: String(await freePort()),
});

const computers = () => `/v1/admin/sandboxes/${encodeURIComponent(`personal:${ADMIN}`)}`;

test("PRM-1051: the AWS snapshot prefix is read without the spaces around it, and a blank one is unset", async (t) => {
  const seen: string[] = [];
  const s3 = createServer((req, res) => {
    seen.push(`${req.method} ${decodeURIComponent(new URL(req.url!, "http://local").pathname)}`);
    req.resume();
    req.on("end", () => res.writeHead(req.method === "DELETE" ? 204 : 200).end());
  });
  const url = await listen(s3);
  t.after(() => close(s3));
  for (const [value, prefix] of [
    [" value\n", "value"],
    ["  ", "sandbox-home"],
  ]) {
    const server = await serving(t, {
      ...(await production()),
      DATABASE_URL: testDatabaseUrl(),
      ADMIN_GRANTS: `${ADMIN}:org_admin`,
      SANDBOX_BACKEND: "aws",
      AWS_SANDBOX_S3_BUCKET: "made-up-bucket",
      AWS_SANDBOX_S3_PREFIX: value!,
      AWS_ENDPOINT_URL: url,
      AWS_ENDPOINT_URL_S3: url,
      AWS_ACCESS_KEY_ID: "made-up-access",
      AWS_SECRET_ACCESS_KEY: "made-up-words",
      AWS_EC2_METADATA_DISABLED: "true",
    });
    const created = await server.signed("POST", computers(), ADMIN, { action: "create", backend: "aws" });
    const listed = await server.signed("GET", computers(), ADMIN);
    const computer = (listed.json.sandboxes as Json[]).find((item) => item.backend === "aws");
    assert.ok(computer, `${created.text}\n${listed.text}\n${server.output().slice(-3000)}`);
    const before = seen.length;
    const retired = await server.signed("POST", computers(), ADMIN, {
      action: "retire",
      sandboxId: computer.id,
    });
    assert.equal(retired.status, 200, `${retired.text}\n${server.output().slice(-3000)}`);
    const deleted = seen.slice(before).filter((line) => line.startsWith("DELETE "));
    assert.ok(deleted.length > 0, seen.join("\n"));
    for (const line of deleted)
      assert.ok(line.startsWith(`DELETE /made-up-bucket/${prefix}/`), `${JSON.stringify(value)} ${line}`);
    await server.stop();
  }
});

const DIGEST = `sha256:${"a".repeat(64)}`;
const IMAGE = `ghcr.io/x/computer:v1@${DIGEST}`;
const RENDER = { RENDER_API_KEY: "made-up-render-word", RENDER_WORKSPACE_ID: "tea-made-up" };

test("PRM-1438: Render needs a tagged, pinned image, and is a second provider only with key, workspace and image", async (t) => {
  const backend = { SANDBOX_BACKEND: "render", ...RENDER };
  await refused(backend, /SANDBOX_BACKEND=render requires RENDER_SANDBOX_IMAGE/);
  const untagged = `ghcr.io/x/computer@${DIGEST}`;
  for (const env of [backend, {}])
    await refused(
      { ...env, RENDER_SANDBOX_IMAGE: untagged },
      /Render sandbox image must be <repository>:<tag>@sha256:<digest>/,
    );

  const chosen = await serving(t, { ...backend, RENDER_SANDBOX_IMAGE: IMAGE, RENDER_SANDBOX_GROUP_ID: "sbg-made-up" });
  const built = () =>
    chosen.outside().find(({ method, url }) => method === "POST" && new URL(url).pathname === "/v1/sandboxes");
  await settle(() => built() !== undefined, 10_000).catch(() => {});
  const imported = chosen.outside().find(({ url }) => url.endsWith("/builds"));
  assert.equal(JSON.parse(imported?.body ?? "{}").sourceImage, "ghcr.io/x/computer:v1", chosen.output().slice(-3000));
  assert.ok(built()?.body.includes("img-made-up"), chosen.output().slice(-3000));
  await chosen.stop();

  const all = { ...RENDER, RENDER_SANDBOX_IMAGE: IMAGE };
  const without = (name: string) => Object.fromEntries(Object.entries(all).filter(([key]) => key !== name));
  await Promise.all(
    [null, "RENDER_API_KEY", "RENDER_WORKSPACE_ID", "RENDER_SANDBOX_IMAGE"].map(async (left) => {
      const server = await serving(t, { ...(left ? without(left) : all), ADMIN_GRANTS: `${ADMIN}:org_admin` });
      const answer = await server.signed("GET", computers(), ADMIN);
      assert.equal(answer.status, 200, `${answer.text}\n${server.output().slice(-3000)}`);
      const names = (answer.json.providers as Json[]).map((provider) => provider.name);
      assert.equal(names.includes("render"), left === null, `without ${left}: ${names}`);
      await server.stop();
    }),
  );
});

test("PRM-2070: the Render sandbox group is read without the spaces around it, and another id stops the start", async (t) => {
  const backend = { SANDBOX_BACKEND: "render", ...RENDER, RENDER_SANDBOX_IMAGE: IMAGE };
  await refused(
    { ...backend, RENDER_SANDBOX_GROUP_ID: "grp-made-up" },
    /RENDER_SANDBOX_GROUP_ID must be a sandbox group ID/,
  );
  const server = await serving(t, { ...backend, RENDER_SANDBOX_GROUP_ID: "  sbg-made-up \n" });
  const inGroups = () =>
    server
      .outside()
      .map((seen) => decodeURIComponent(new URL(seen.url).pathname))
      .filter((path) => path.startsWith("/v1/sandbox-groups"));
  await settle(() => inGroups().length > 0, 10_000).catch(() => {});
  assert.equal(inGroups()[0], "/v1/sandbox-groups/sbg-made-up/builds", server.output().slice(-3000));
});

test("PRM-1033: in production a long session length starts, and a maximum below it stops the start by name", async (t) => {
  const long = { ...(await production()), PORTAL_SESSION_TTL_S: "5184000" };
  const server = await serving(t, long);
  const front = await fetch(`http://127.0.0.1:${long.PUBLIC_PORT}/favicon.svg`);
  assert.equal(front.status, 200, server.output().slice(-3000));
  await server.stop();
  await refused(
    { ...long, DATABASE_URL: testDatabaseUrl(), PORTAL_SESSION_MAX_TTL_S: "86400" },
    /PORTAL_SESSION_MAX_TTL_S must be a finite number/,
  );
});
