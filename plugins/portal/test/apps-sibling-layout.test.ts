import test from "node:test";
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import type { AddressInfo } from "node:net";

const seen: Array<{ host: string | undefined; appHost: unknown; path: string }> = [];
const upstream = createServer((req, res) => {
  seen.push({ host: req.headers.host, appHost: req.headers["x-qm-app-host"], path: req.url ?? "" });
  res.setHeader("content-type", "application/json");
  res.end(JSON.stringify({ upstream: true }));
});
await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
const upstreamUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
Object.assign(process.env, {
  NODE_ENV: "test",
  PUBLIC_WEB_URL: "https://app.example.test",
  PORTAL_SESSION_SECRET: "apps-sibling-layout-secret",
  CORE_ORG_ID: "acme",
  CORE_SIGNING_SECRET: "apps-sibling-layout-core-secret",
  CORE_API_URL: upstreamUrl,
  AUTH_BROKER_UPSTREAM: upstreamUrl,
  PORTAL_APPS_DOMAIN: "example.test",
  PORTAL_COOKIE_DOMAIN: "example.test",
  PORTAL_APPS_RESERVED_NAMES: " WWW , api ",
  PORTAL_LOCAL_AUTH_BYPASS: "0",
  PORTAL_PLAYGROUND: "0",
});
const { server } = await import("../src/index.ts");
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const port = (server.address() as AddressInfo).port;
test.after(() => {
  server.close();
  upstream.close();
});

function get(host: string, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: "127.0.0.1", port, path, method: "GET", headers: { host } }, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

test("with the apps domain one level above the portal, the portal's own host is never taken for an app", async () => {
  seen.length = 0;
  const own = await get("app.example.test", "/healthz");
  assert.equal(own.status, 200);
  assert.deepEqual(JSON.parse(own.body), { upstream: true });
  assert.deepEqual(
    seen.filter((r) => r.path === "/healthz").map((r) => r.appHost),
    [undefined],
  );
  assert.equal(seen.filter((r) => r.appHost === "1").length, 0);
});

test("a sibling host is an app and goes to core's app gate", async () => {
  seen.length = 0;
  const app = await get("notes.example.test", "/");
  assert.equal(app.status, 200);
  assert.deepEqual(
    seen.filter((r) => r.appHost === "1").map((r) => r.host),
    ["notes.example.test"],
  );
});

test("a reserved name answers 404 and never reaches core, whatever its case in the setting", async () => {
  seen.length = 0;
  for (const host of ["www.example.test", "api.example.test"]) assert.equal((await get(host, "/")).status, 404);
  assert.equal(seen.filter((r) => r.appHost === "1").length, 0);
});
