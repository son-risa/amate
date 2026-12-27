import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createPostgresReplayDedupe } from "../src/auth/replay-dedupe.ts";
import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { connect, type AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import { createApp } from "../src/api/app.ts";
import { createServer } from "../src/api/server.ts";
import { createDeployStore } from "../src/deploy/deploy-store.ts";
import { createDeployService } from "../src/deploy/deploy-service.ts";
import {
  createRenderDeployArtifacts,
  type StoredRenderDeployCredential,
} from "../src/deploy/render-deploy-artifacts.ts";
import type { DeployGitArchive } from "../src/deploy/deploy-git-store.ts";
import { createAclStore } from "../src/acl/acl-store.ts";
import { createIdentityService } from "../src/identity/identity-service.ts";
import { renderGatewayToken } from "../src/deploy/render-deploy-provider.ts";
import { scopeId } from "../src/types.ts";
import { createServer as createHttpServer } from "node:http";
import { Duplex } from "node:stream";
import { singleProcessDeps } from "./support/single-process.ts";
import { createPostgresSessionStore } from "../src/sessions/postgres-session-store.ts";
import { createPostgresDirectoryStore } from "../src/directory/postgres-directory-store.ts";
import { testDeployBackings, testMap, testDatabaseUrl } from "./support/test-database.ts";
import { createPostgresGrantStore } from "../src/acl/postgres-grant-store.ts";
import { testCore } from "./support/build-app.ts";

const runner = new URL("../src/deploy/render-runner/start.mjs", import.meta.url);
const { createRenderAppGateway, chownTree } = await import(runner.href);
const signingSecret = "render-runner-secret".repeat(3);
const APP_TOKEN = "a".repeat(43);
const validToken = () => renderGatewayToken(APP_TOKEN, Date.now() + 60_000);

async function fixture(t: TestContext, appSource?: string, entrypoint = "node app.cjs") {
  const root = await mkdtemp(join(tmpdir(), "qm-render-runner-"));
  await chmod(root, 0o755);
  const backings = testDeployBackings();
  const { deployments: publishedApps, drafts } = backings;
  const archiveStore = testMap<DeployGitArchive>();
  const credentials = testMap<StoredRenderDeployCredential>();
  const gitDir = join(root, "writer");
  const deployStore = createDeployStore({
    deployments: publishedApps,
    drafts,
    thumbnails: backings.thumbnails,
    git: { repoRoot: gitDir, archiveStore },
    pg: backings.pg,
  });
  const d = await deployStore.create({
    ownerScopeId: scopeId("personal", "U1"),
    createdBy: "U1",
    snapshotDir: "/unused",
    entrypoint,
    files: [
      {
        path: "app.cjs",
        data:
          appSource ??
          `const result = { version: 1, port: process.env.PORT, secret: process.env.APP_SECRET, git: process.env.GIT_CONFIG_VALUE_0, dataDir: process.env.DATA_DIR };
const write = () => require("node:fs").writeFileSync("result.json", JSON.stringify(result));
write();
require("node:http").createServer((req,res)=> {
  if (req.url === "/__qa_exit") res.on("finish", () => setImmediate(() => process.exit(23)));
  res.end("ready");
}).listen(Number(process.env.PORT),"127.0.0.1");
const bypass = require("node:net").createServer();
bypass.on("error", error => { result.gatewayPortBlocked = error.code === "EADDRINUSE"; write(); });
bypass.listen(Number(process.env.QM_QA_GATEWAY_PORT), "0.0.0.0");`,
      },
      { path: "old.txt", data: "old version" },
    ],
  });
  let base = "";
  const artifacts = createRenderDeployArtifacts({
    get baseUrl() {
      return base;
    },
    signingSecret,
    store: credentials,
    deployStore,
  });
  const readerStore = createDeployStore({
    deployments: publishedApps,
    drafts,
    thumbnails: backings.thumbnails,
    git: { repoRoot: join(root, "reader"), archiveStore },
    pg: backings.pg,
  });
  const acl = createAclStore(createPostgresGrantStore(testDatabaseUrl()));
  const deploy = createDeployService({
    ...singleProcessDeps(),
    deployStore: readerStore,
    provider: {
      profile: { managedScaleToZero: false },
      apply: async () => ({ host: "unused", port: 8080 }),
      destroy: async (publishedApp) => artifacts.revoke(publishedApp.id),
    },
    deployDir: join(root, "deploy"),
    acl,
    auditLog: { record() {}, events: async () => [], tail: async () => [] },
  });
  const identity = createIdentityService(testMap(), { externalMembers: testMap() });
  const app = createApp({
    deploy,
    appGitPrincipals: artifacts,
    acl,
    identity,
    directory: createPostgresDirectoryStore(testDatabaseUrl()),
    sessions: createPostgresSessionStore(backings.databaseUrl),
  } as unknown as Parameters<typeof createApp>[0]);
  const server = createServer(app, {
    ...testCore(),
    replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
    signingSecret,
    identity,
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await rm(root, { recursive: true, force: true });
  });
  return { root, base, d, deployStore, deploy, artifacts, credentials, gitDir, app };
}

test("Render artifact preparation requires the exact stored version and secure core URL", async (t) => {
  const f = await fixture(t);
  const version = f.d.versions[0]!;
  await assert.rejects(f.artifacts.prepare(f.d, { ...version, commit: "f".repeat(40) }), /matching durable Git commit/);
  await assert.rejects(f.artifacts.prepare(f.d, { ...version, entrypoint: "other" }), /matching durable Git commit/);
  assert.equal(await f.credentials.get(f.d.id), null);
  const insecure = createRenderDeployArtifacts({
    baseUrl: "http://core.example",
    signingSecret,
    store: f.credentials,
    deployStore: f.deployStore,
  });
  await assert.rejects(insecure.prepare(f.d, version), /HTTPS PUBLIC_API_URL/);
});

test("Render private gateway rejects peer requests and removes its credential before forwarding", async (t) => {
  let tokenHeader: unknown;
  let ready = true;
  const application = createHttpServer((req, res) => {
    tokenHeader = req.headers["x-qm-render-app-token"];
    res.end("application");
  });
  await new Promise<void>((resolve) => application.listen(0, "127.0.0.1", resolve));
  const gateway = createRenderAppGateway(() => ({
    token: APP_TOKEN,
    readinessNonce: "n".repeat(43),
    isReady: () => ready,
    appPort: (application.address() as AddressInfo).port,
  }));
  await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  t.after(async () => {
    gateway.closeAllConnections();
    application.closeAllConnections();
    await Promise.all([
      new Promise<void>((resolve) => gateway.close(resolve)),
      new Promise<void>((resolve) => application.close(() => resolve())),
    ]);
  });
  const url = `http://127.0.0.1:${(gateway.address() as AddressInfo).port}`;
  const valid = validToken();
  const rejected = [
    "other-app",
    APP_TOKEN,
    renderGatewayToken(APP_TOKEN, Date.now() - 1),
    renderGatewayToken("b".repeat(43), Date.now() + 60_000),
    `${Date.now() + 60_000}.${valid.split(".")[1]!.slice(1)}`,
  ];
  assert.equal((await fetch(url)).status, 403);
  for (const token of rejected)
    assert.equal((await fetch(url, { headers: { "x-qm-render-app-token": token } })).status, 403);
  const response = await fetch(url, { headers: { "x-qm-render-app-token": valid } });
  assert.equal(await response.text(), "application");
  assert.equal(tokenHeader, undefined);
  for (const token of [undefined, ...rejected, valid]) {
    const response = await fetch(`${url}/__qm_ready`, {
      headers: token ? { "x-qm-render-app-token": token } : {},
    });
    assert.equal(response.status, 204);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("x-qm-render-app-ready"), token === valid ? "n".repeat(43) : null);
  }
  ready = false;
  const unavailable = await fetch(`${url}/__qm_ready`, { headers: { "x-qm-render-app-token": valid } });
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.headers.get("cache-control"), "no-store");
  assert.equal(unavailable.headers.get("x-qm-render-app-ready"), null);
});

async function upgrade(t: TestContext, port: number, token?: string, head = "", until?: string) {
  const socket = connect(port, "127.0.0.1");
  t.after(() => {
    socket.destroy();
  });
  return await new Promise<string>((resolve, reject) => {
    let data = "";
    socket.setTimeout(5_000, () => {
      socket.destroy();
      reject(new Error(`Upgrade timed out: ${data}`));
    });
    socket.on("error", reject);
    socket.on("end", () => resolve(data));
    socket.on("data", (chunk) => {
      data += chunk.toString();
      if (until && data.includes(until)) {
        socket.destroy();
        resolve(data);
      }
    });
    socket.on("connect", () =>
      socket.write(
        `GET /socket HTTP/1.1\r\nHost: localhost\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n${token ? `x-qm-render-app-token: ${token}\r\n` : ""}\r\n${head}`,
      ),
    );
  });
}

test("Render gateway forwards WebSocket upgrades, both head buffers, and HTTP rejections", async (t) => {
  let reject = false;
  let forwardedToken: unknown;
  const application = createHttpServer();
  application.on("upgrade", (req, socket, head) => {
    t.after(() => {
      socket.destroy();
    });
    forwardedToken = req.headers["x-qm-render-app-token"];
    socket.on("error", () => {});
    socket.on("end", () => socket.end());
    if (reject) {
      socket.end(
        "HTTP/1.1 401 Unauthorized\r\nContent-Length: 6\r\nWWW-Authenticate: Bearer\r\nConnection: close\r\n\r\ndenied",
      );
      return;
    }
    socket.write("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\nserver-head");
    if (head.length) socket.write(`echo:${head}`);
    socket.on("data", (chunk) => socket.write(`echo:${chunk}`));
  });
  await new Promise<void>((resolve) => application.listen(0, "127.0.0.1", resolve));
  let ready = true;
  const appPort = (application.address() as AddressInfo).port;
  const gateway = createRenderAppGateway(() => ({
    token: APP_TOKEN,
    readinessNonce: "",
    appPort,
    isReady: () => ready,
  }));
  await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
  t.after(() => {
    gateway.close();
    application.close();
  });
  const gatewayPort = (gateway.address() as AddressInfo).port;
  const valid = validToken();
  assert.match(await upgrade(t, gatewayPort), /^HTTP\/1.1 403 /);
  assert.match(await upgrade(t, gatewayPort, APP_TOKEN), /^HTTP\/1.1 403 /);
  ready = false;
  assert.match(await upgrade(t, gatewayPort, valid), /^HTTP\/1.1 503 /);
  ready = true;
  const switched = await upgrade(t, gatewayPort, valid, "client-head", "echo:client-head");
  assert.match(switched, /^HTTP\/1.1 101 /);
  assert.ok(switched.includes("server-head"));
  assert.equal(forwardedToken, undefined);
  reject = true;
  const denied = await upgrade(t, gatewayPort, valid);
  assert.match(denied, /^HTTP\/1.1 401 /);
  assert.match(denied, /www-authenticate: Bearer/i);
  assert.ok(denied.endsWith("denied"));
  await new Promise<void>((resolve) => application.close(() => resolve()));
  assert.match(await upgrade(t, gatewayPort, valid), /^HTTP\/1.1 502 /);
});

test("Render gateway keeps proxying after clients disconnect mid-request", { timeout: 15_000 }, async (t) => {
  for (const kind of ["request body", "response", "WebSocket"] as const) {
    await t.test(kind, async (t) => {
      const started = Promise.withResolvers<void>();
      const closed = Promise.withResolvers<void>();
      const application = createHttpServer((req, res) => {
        if (req.url === "/abort") {
          req.socket.on("close", () => closed.resolve());
          started.resolve();
        } else res.end("ready");
      });
      application.on("upgrade", (_req, socket) => {
        t.after(() => {
          socket.destroy();
        });
        socket.on("error", () => socket.destroy());
        socket.on("end", () => socket.destroy());
        socket.on("close", () => closed.resolve());
        started.resolve();
      });
      await new Promise<void>((resolve) => application.listen(0, "127.0.0.1", resolve));
      const gateway = createRenderAppGateway(() => ({
        token: APP_TOKEN,
        readinessNonce: "",
        appPort: (application.address() as AddressInfo).port,
        isReady: () => true,
      }));
      await new Promise<void>((resolve) => gateway.listen(0, "127.0.0.1", resolve));
      t.after(() => {
        gateway.closeAllConnections();
        gateway.close();
        application.closeAllConnections();
        application.close();
      });
      const gatewayPort = (gateway.address() as AddressInfo).port;
      const client = connect(gatewayPort, "127.0.0.1");
      t.after(() => {
        client.destroy();
      });
      client.on("connect", () => {
        const body = kind === "request body";
        const headers = {
          "request body": "Content-Length: 10\r\n",
          response: "",
          WebSocket: "Connection: Upgrade\r\nUpgrade: websocket\r\n",
        }[kind];
        client.write(
          `${body ? "POST" : "GET"} /abort HTTP/1.1\r\nHost: localhost\r\nx-qm-render-app-token: ${validToken()}\r\n${headers}\r\n${body ? "x" : ""}`,
        );
      });
      await started.promise;
      client.destroy();
      await closed.promise;
      const response = await fetch(`http://127.0.0.1:${gatewayPort}/`, {
        headers: { "x-qm-render-app-token": validToken() },
      });
      assert.equal(response.status, 200);
      assert.equal(await response.text(), "ready");
    });
  }
});

test("Render gateway flushes WebSocket close frames to a slow client", { timeout: 5_000 }, async (t) => {
  const closeFrame = Buffer.from([0x88, 0x02, 0x03, 0xe8]);
  const application = createHttpServer();
  application.on("upgrade", (_req, socket) => {
    t.after(() => {
      socket.destroy();
    });
    socket.on("error", () => {});
    socket.end(
      Buffer.concat([
        Buffer.from("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n"),
        closeFrame,
      ]),
    );
  });
  await new Promise<void>((resolve) => application.listen(0, "127.0.0.1", resolve));
  const gateway = createRenderAppGateway(() => ({
    token: APP_TOKEN,
    readinessNonce: "",
    appPort: (application.address() as AddressInfo).port,
    isReady: () => true,
  }));
  t.after(() => {
    gateway.close();
    application.close();
  });
  const received: Buffer[] = [];
  const client = new Duplex({
    read() {},
    write(chunk, _encoding, done) {
      setTimeout(() => {
        if (!client.destroyed) received.push(Buffer.from(chunk));
        done();
      }, 50);
    },
  });
  t.after(() => {
    client.destroy();
  });
  const finished = new Promise<void>((resolve) => {
    client.once("finish", resolve);
    client.once("close", resolve);
  });
  gateway.emit(
    "upgrade",
    {
      headers: {
        "x-qm-render-app-token": validToken(),
        connection: "Upgrade",
        upgrade: "websocket",
      },
      method: "GET",
      url: "/socket",
    },
    client,
    Buffer.alloc(0),
  );
  await finished;
  const response = Buffer.concat(received);
  assert.match(response.toString(), /^HTTP\/1.1 101 /);
  assert.deepEqual(response.subarray(-closeFrame.length), closeFrame);
});

test("chownTree skips symlinks and FIFOs without hanging or traversing outside dataDir", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "qm-chown-data-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const outside = join(root, "outside");
  const dataDir = join(root, "data");
  await mkdir(outside, { recursive: true });
  await mkdir(dataDir, { recursive: true });
  const secret = join(outside, "secret.json");
  await writeFile(secret, "secret", { mode: 0o600 });
  await symlink(outside, join(dataDir, "escape"));
  await promisify(execFile)("mkfifo", [join(dataDir, "pipe")]);
  await writeFile(join(dataDir, "ok.db"), "db", { mode: 0o644 });
  await chownTree(dataDir, process.getuid?.() ?? 10001, process.getgid?.() ?? 10001);
  const { stat: fsStat } = await import("node:fs/promises");
  assert.equal((await fsStat(secret)).mode & 0o777, 0o600);
});
