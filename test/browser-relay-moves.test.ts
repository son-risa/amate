import "./support/auto-fake-sprites.ts";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createServer as createNetServer } from "node:net";
import { createServer } from "../src/api/server.ts";
import { startQm } from "../src/start.ts";
import { buildApp } from "../src/wiring.ts";
import { scopeId } from "../src/types.ts";
import { stopAtEnd } from "./support/build-app.ts";
import { createMockAgent } from "./support/mock-agent.ts";
import { testConfig } from "./support/test-config.ts";
import { browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";

const SIGNING = "browser-relay-moves-signing-0123456789";

async function core(t: TestContext): Promise<{ base: string; built: ReturnType<typeof buildApp> }> {
  const config = testConfig({ signingSecret: SIGNING, publicWebUrl: "https://qm.example.com" });
  const built = stopAtEnd(buildApp(config));
  const server = createServer(built.app, { ...built, ...browserSessionDeps });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, built };
}

test("sent mail reaches Outlook only through its own path, and an unknown provider has no path", async (t) => {
  const { base, built } = await core(t);
  await built.featureFlags.setEnabled("inbox_loops", scopeId("personal", "alice"), true, "test");
  const cookie = browserSessionCookie("alice");
  const read = async (path: string) => {
    const response = await fetch(`${base}${path}`, { headers: { cookie } });
    return [response.status, await response.json()] as const;
  };
  const outlook = await read("/api/inbox/outlook/sent?pageToken=25");
  assert.deepEqual(outlook, await read("/v1/connectors/outlook/sent?pageToken=25"));
  assert.notDeepEqual(outlook, await read("/api/inbox/sent?pageToken=25"));
  assert.deepEqual(
    await read("/api/inbox/outlook/sent/message-1"),
    await read("/v1/connectors/outlook/sent/message-1"),
  );
  assert.deepEqual(await read("/api/inbox/sent/message-1"), await read("/v1/connectors/gmail/sent/message-1"));
  assert.deepEqual(await read("/api/inbox/yahoo/sent"), await read("/api/not-a-route"));
});

async function freePort(): Promise<number> {
  const probe = createNetServer().listen(0, "127.0.0.1");
  await new Promise((resolve) => probe.once("listening", resolve));
  const { port } = probe.address() as AddressInfo;
  await new Promise((resolve) => probe.close(resolve));
  return port;
}

test("with a signing secret set, the public door has no cookie sign-in to name a principal through", async (t) => {
  const [port, publicPort] = await Promise.all([freePort(), freePort()]);
  const publicWebUrl = `http://127.0.0.1:${publicPort}`;
  const identity = "browser-relay-moves-identity-0123456789";
  Object.assign(process.env, {
    PUBLIC_WEB_URL: publicWebUrl,
    PORTAL_SESSION_SECRET: browserSessionDeps.portalSession.secret,
    CORE_SIGNING_SECRET: SIGNING,
    PORTAL_IDENTITY_SECRET: identity,
  });
  const qm = await startQm(
    testConfig({ port, publicPort, publicWebUrl, signingSecret: SIGNING, portalIdentitySecret: identity }),
    { agent: createMockAgent(), env: process.env },
  );
  t.after(() => qm.stop());
  const signin = await fetch(`${publicWebUrl}/signin`, {
    method: "POST",
    headers: { origin: publicWebUrl, "content-type": "application/json" },
    body: JSON.stringify({ user: "attacker@evil.test" }),
  });
  assert.equal(signin.status, 401);
  assert.equal(signin.headers.get("set-cookie"), null);
  const signedIn = await fetch(`${publicWebUrl}/signin`, {
    method: "POST",
    headers: { cookie: browserSessionCookie("alice"), origin: publicWebUrl, "content-type": "application/json" },
    body: JSON.stringify({ user: "mallory" }),
  });
  assert.equal(signedIn.status, 404);
  assert.equal(signedIn.headers.get("set-cookie"), null);
});
