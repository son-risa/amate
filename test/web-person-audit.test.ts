import "./support/auto-fake-sprites.ts";
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createServer } from "../src/api/server.ts";
import { mintSignedPayload } from "../src/auth/signed-token.ts";
import { signedRequestHeaders } from "../plugins/chassis/src/source-auth-sign.ts";
import { orgScope } from "../src/config.ts";
import { scopeId } from "../src/types.ts";
import { buildApp, stopAtEnd } from "./support/build-app.ts";
import { testConfig } from "./support/test-config.ts";
import { browserSessionDeps } from "./support/browser-session.ts";
import { testTenant } from "./support/test-tenant.ts";

const SECRET = "web-person-audit-secret-0123456789abcdef";

async function harness(t: TestContext) {
  const config = testConfig({ signingSecret: SECRET });
  const built = stopAtEnd(buildApp(config));
  const server = createServer(built.app, { ...built, ...browserSessionDeps });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const person = async (who: string, method: string, path: string, body?: unknown) => {
    const raw = body === undefined ? "" : JSON.stringify(body);
    const identity = await mintSignedPayload({ p: who, exp: Date.now() + 60_000 }, SECRET);
    const res = await fetch(`${base}${path}`, {
      method,
      headers: {
        ...(body === undefined ? {} : { "content-type": "application/json" }),
        ...signedRequestHeaders(SECRET, method, path, raw),
        "x-portal-identity": identity,
      },
      ...(body === undefined ? {} : { body: raw }),
    });
    return { status: res.status, json: await res.json() };
  };
  const audits = async (action: string) =>
    (await built.auditLog.events(testTenant))
      .filter((e) => e.action === action)
      .map((e) => [e.principalId, e.resource, e.scopeLabel, e.status ?? null]);
  return { built, person, audits };
}

test("deleting an ephemeral web conversation writes a row naming the person, and a miss writes none", async (t) => {
  const h = await harness(t);
  const threadRef = "web:alice:eph-1";
  const session = await h.built.sessions.getOrCreateByThread(
    threadRef,
    "dm",
    scopeId("personal", "alice"),
    undefined,
    "web",
    { ephemeral: true },
  );
  await h.built.sessions.addParticipant(session.id, "alice");
  assert.deepEqual(await h.person("alice", "DELETE", "/v1/web/ephemeral?threadRef=web:alice:missing"), {
    status: 200,
    json: { deleted: false, reason: "not_found" },
  });
  assert.deepEqual(await h.audits("session.ephemeral.delete"), []);
  assert.deepEqual(await h.person("alice", "DELETE", `/v1/web/ephemeral?threadRef=${threadRef}`), {
    status: 200,
    json: { deleted: true },
  });
  assert.deepEqual(await h.audits("session.ephemeral.delete"), [["alice", threadRef, orgScope(), "ok"]]);
});
