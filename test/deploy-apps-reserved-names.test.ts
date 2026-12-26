import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadConfig } from "../src/config.ts";
import { createDeployStore } from "../src/deploy/deploy-store.ts";
import { createDeployService } from "../src/deploy/deploy-service.ts";
import { createAclStore } from "../src/acl/acl-store.ts";
import { proxyAppSubdomain } from "../src/api/routes/apps.ts";
import { singleProcessDeps } from "./support/single-process.ts";
import { createPostgresGrantStore } from "../src/acl/postgres-grant-store.ts";
import { testDeployBackings, testDatabaseUrl } from "./support/test-database.ts";
import { request, type IncomingMessage } from "node:http";
import type { AddressInfo } from "node:net";
import type { App } from "../src/api/app.ts";
import { createServer } from "../src/api/server.ts";
import { scopeId } from "../src/types.ts";
import { testCore } from "./support/build-app.ts";
import { inboundKey } from "../src/api/inbound-tenant.ts";
import { browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";

const GATE = { AWS_DEPLOY_GATE_SECRET: "g".repeat(48) };

test("the portal's own label is reserved only when the portal sits one level inside the apps domain", () => {
  const sibling = loadConfig({
    ...GATE,
    DEPLOY_APPS_DOMAIN: "example.test",
    PUBLIC_WEB_URL: "https://app.example.test",
    DEPLOY_APPS_RESERVED_NAMES: " WWW , api ",
  });
  assert.deepEqual(sibling.deployAppsReservedNames, ["www", "api", "app"]);
  const nested = loadConfig({
    ...GATE,
    DEPLOY_APPS_DOMAIN: "app.example.test",
    PUBLIC_WEB_URL: "https://app.example.test",
  });
  assert.deepEqual(nested.deployAppsReservedNames, []);
  assert.deepEqual(loadConfig({ PUBLIC_WEB_URL: "https://app.example.test" }).deployAppsReservedNames, []);
  assert.throws(() => loadConfig({ DEPLOY_APPS_RESERVED_NAMES: "www,bad name" }), /bad name/);
});

test("an app cannot take a reserved name, in any case", async () => {
  const deploy = createDeployService({
    ...singleProcessDeps(),
    deployStore: createDeployStore(testDeployBackings()),
    provider: {
      profile: { managedScaleToZero: false },
      apply: async () => ({ host: "127.0.0.1", port: 20200 }),
      destroy: async () => {},
    },
    auditLog: { record() {}, events: async () => [], tail: async () => [] },
    acl: createAclStore(createPostgresGrantStore(testDatabaseUrl())),
    deployAppsReservedNames: ["www", "app"],
    deployDir: mkdtempSync(join(tmpdir(), "reserved-names-")),
  });
  const input = { ownerScopeId: "personal:U1" as const, createdBy: "U1", entrypoint: "x", files: [] };
  await assert.rejects(deploy.deploy({ ...input, name: "app" }), /kept for another use/);
  await assert.rejects(deploy.deploy({ ...input, name: "www" }), /kept for another use/);
  const ok = await deploy.deploy({ ...input, name: "notes" });
  await assert.rejects(deploy.renameApp(ok.id, "app", "U1"), /kept for another use/);
});

test("core's app gate leaves the portal's own host to the ordinary routes", async () => {
  const sent: unknown[] = [];
  const ctx = {
    req: { headers: { host: "app.example.test" } },
    res: {
      writeHead: (...args: unknown[]) => sent.push(args),
      setHeader() {},
      end: (...args: unknown[]) => sent.push(args),
    },
    deps: { deployAppsDomain: "example.test", deployGateSecret: "gate", deployAppsReservedNames: ["app"] },
    url: new URL("https://app.example.test/"),
    pathname: "/",
    method: "GET",
  } as unknown as Parameters<typeof proxyAppSubdomain>[0];
  assert.equal(await proxyAppSubdomain(ctx), false);
  assert.equal(sent.length, 0);
});

test("a portal host inside the apps domain keys inbound requests by their route, not as an app", () => {
  const gate = { deployAppsDomain: "example.test", deployGateSecret: "gate", deployAppsReservedNames: ["app"] };
  const route = { tenant: { by: "slack_team" as const, key: () => "T1" } };
  const url = new URL("https://app.example.test/slack/events");
  const req = (host: string) => ({ headers: { host } }) as unknown as IncomingMessage;
  assert.deepEqual(inboundKey(req("app.example.test"), gate, { route, params: {} }, url), {
    by: "slack_team",
    key: "T1",
  });
  assert.deepEqual(inboundKey(req("notes.example.test"), gate, { route, params: {} }, url), {
    by: "app_host",
    key: "notes",
  });
});

test("a signed-in browser on a portal host inside the apps domain reaches the web API like any portal host", async () => {
  const deps = {
    ...testCore(),
    production: true,
    signingSecret: "reserved-names-signing-secret-0123456789",
    capabilitySecret: "reserved-names-capability-secret-0123456789",
    portalIdentitySecret: "reserved-names-identity-secret-0123456789",
    portalSession: browserSessionDeps.portalSession,
    portalUrl: "https://app.example.test",
    replayDedupe: { claim: async () => true },
    deployAppsDomain: "example.test",
    deployGateSecret: "g".repeat(48),
    deployAppsReservedNames: ["app"],
  };
  const server = createServer({} as App, deps);
  server.listen(0);
  const port = (server.address() as AddressInfo).port;
  const get = (host: string) =>
    new Promise<{ status: number; body: string }>((resolve, reject) => {
      const r = request(
        {
          port,
          path: `/api/runtime-config?scopeId=${encodeURIComponent(scopeId("org", "o"))}`,
          headers: { host, cookie: browserSessionCookie("alice", { t: "00000000-0000-4000-8000-000000000001" }) },
        },
        (res) => {
          let body = "";
          res.on("data", (chunk) => (body += chunk));
          res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
        },
      );
      r.on("error", reject);
      r.end();
    });
  try {
    const outside = await get("qm.other.test");
    const portal = await get("app.example.test");
    assert.equal(outside.status, 403);
    assert.deepEqual(JSON.parse(outside.body), {
      error: "forbidden",
      message: "You don't have permission to do this. Ask an administrator if you need access.",
    });
    assert.deepEqual(portal, outside);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
