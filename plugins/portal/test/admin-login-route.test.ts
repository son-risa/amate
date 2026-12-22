import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { seal } from "../../chassis/src/sealed.ts";
import { deriveKey } from "../src/session.ts";

const secret = "admin-login-route-test-session-secret-long-enough";
const origin = "http://127.0.0.1:19996";
let claimRequests = 0;
const claimed = new Set<string>();
const upstream = createServer((req, res) => {
  void (async () => {
    const path = new URL(req.url!, origin).pathname;
    if (path === "/v1/admin/whoami") {
      const sub = String(req.headers["x-admin-actor"] ?? "").replace(/@admin-login-test$/, "");
      if (sub === "broken@example.test") {
        res.statusCode = 500;
        return void res.end("{}");
      }
      res.setHeader("content-type", "application/json");
      return void res.end(JSON.stringify({ isAdmin: sub === "admin@example.test" }));
    }
    if (path !== "/v1/auth/broker/claim") return void res.end("{}");
    claimRequests++;
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const key = JSON.parse(raw).ids[0];
    const first = claimed.has(key) ? null : key;
    claimed.add(key);
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ claimed: first }));
  })().catch((error) => {
    res.statusCode = 500;
    res.end(String(error));
  });
});
await new Promise<void>((resolve) => upstream.listen(0, "127.0.0.1", resolve));
const upstreamUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}`;
Object.assign(process.env, {
  NODE_ENV: "test",
  PUBLIC_WEB_URL: origin,
  PORTAL_SESSION_SECRET: secret,
  CORE_SIGNING_SECRET: "admin-login-core-secret",
  CORE_ORG_ID: "admin-login-test",
  CORE_API_URL: upstreamUrl,
  PORTAL_LOCAL_AUTH_BYPASS: "0",
  PORTAL_PLAYGROUND: "0",
});
const { server } = await import("../src/index.ts");
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
test.after(() => {
  server.close();
  upstream.close();
});

function link(sub: string): string {
  const iat = Math.floor(Date.now() / 1000);
  return seal(
    { k: "admin-login", sub, aud: origin, iat, exp: iat + 300, jti: randomBytes(18).toString("base64url") },
    deriveKey(secret, "portal.admin-login.v1"),
  );
}

function post(token: string, requestOrigin = origin) {
  return fetch(`${base}/auth/admin-login`, {
    method: "POST",
    redirect: "manual",
    headers: { origin: requestOrigin },
    body: new URLSearchParams({ token }),
  });
}

function sessionCookie(response: Response): string | undefined {
  return response.headers.getSetCookie().find((value) => value.startsWith("portal_session="));
}

test("an admin's link signs in to /settings/history once, is refused when posted again, and a new link signs in again", async () => {
  const token = link("admin@example.test");
  const first = await post(token);
  assert.equal(first.status, 303);
  assert.equal(first.headers.get("location"), "/settings/history");
  assert.ok(sessionCookie(first));
  const again = await post(token);
  assert.equal(again.status, 400);
  assert.equal(sessionCookie(again), undefined);
  const next = await post(link("admin@example.test"));
  assert.equal(next.status, 303);
});

test("a valid link for someone who is not an admin is refused before the link is claimed", async () => {
  const before = claimRequests;
  const response = await post(link("member@example.test"));
  assert.equal(response.status, 403);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(claimRequests, before);
});

test("a failed admin check answers 503 without a session", async () => {
  const response = await post(link("broken@example.test"));
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("set-cookie"), null);
});

test("an admin's link posted from another origin is refused", async () => {
  const response = await post(link("admin@example.test"), "https://attacker.test");
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { error: "forbidden" });
  assert.equal(response.headers.get("set-cookie"), null);
});
