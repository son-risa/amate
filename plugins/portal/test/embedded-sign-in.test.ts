import test, { mock } from "node:test";
import assert from "node:assert/strict";
import { Server, type AddressInfo } from "node:net";
import { exportJWK, generateKeyPair } from "jose";

const { privateKey } = await generateKeyPair("ES256", { extractable: true });
Object.assign(process.env, {
  PUBLIC_WEB_URL: "http://localhost:8097",
  CORE_API_URL: "http://127.0.0.1:9",
  PORTAL_SESSION_SECRET: "embedded-sign-in-portal-value-0123456789",
  CORE_SIGNING_SECRET: "embedded-sign-in-core-value-0123456789",
  AUTH_ISSUER: "http://localhost:8097/idp",
  AUTH_REDIRECT_URI: "http://localhost:8097/auth/callback",
  AUTH_ALLOWED_EMAILS: "admin@example.com",
  AUTH_CLIENT_ID: "portal",
  AUTH_CLIENT_SECRET: "embedded-sign-in-client-value-0123456789",
  AUTH_TOKEN_SECRET: "embedded-sign-in-token-value-0123456789",
  AUTH_SIGNING_JWK: JSON.stringify({ ...(await exportJWK(privateKey)), kid: "k1", alg: "ES256" }),
});

const asked: string[] = [];
const opened: Server[] = [];
const listen = Server.prototype.listen as (this: Server, port: number, host: string, ready: () => void) => Server;
mock.method(Server.prototype, "listen", function (this: Server, port: number, host: string, ready: () => void) {
  asked.push(`${host}:${port}`);
  opened.push(this);
  return listen.call(this, 0, "127.0.0.1", ready);
});
test.afterEach(() => {
  for (const server of opened.splice(0)) server.close();
  asked.length = 0;
});

async function start(name: string, env: Record<string, string>) {
  delete process.env.AUTH_EMBEDDED;
  Object.assign(process.env, env);
  const { startServer } = (await import(`../src/index.ts?${name}`)) as {
    startServer: (options: { port: number; host: string }) => Promise<void>;
  };
  await startServer({ port: 8097, host: "127.0.0.1" });
}

test("without AUTH_EMBEDDED the portal starts no sign-in service of its own", async () => {
  await start("off", { AUTH_BROKER_UPSTREAM: "http://127.0.0.1:8099" });
  assert.deepEqual(asked, ["127.0.0.1:8097"]);
});

test("AUTH_EMBEDDED=1 starts the sign-in service on loopback port 8099 before the portal", async () => {
  await start("on", { AUTH_EMBEDDED: "1", AUTH_BROKER_UPSTREAM: "http://127.0.0.1:8099" });
  assert.deepEqual(asked, ["127.0.0.1:8099", "127.0.0.1:8097"]);
  const { port } = opened[0]!.address() as AddressInfo;
  assert.equal((await fetch(`http://127.0.0.1:${port}/healthz`)).status, 200);
});

test("AUTH_EMBEDDED=1 refuses any other sign-in service address and opens no port", async () => {
  await assert.rejects(
    start("elsewhere", { AUTH_EMBEDDED: "1", AUTH_BROKER_UPSTREAM: "http://127.0.0.1:8100" }),
    /Embedded auth requires the loopback broker upstream/,
  );
  assert.deepEqual(asked, []);
});
