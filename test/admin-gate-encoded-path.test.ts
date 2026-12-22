import { testTenant } from "./support/test-tenant.ts";
import "./support/auto-fake-sprites.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { request } from "node:http";
import { createInsecureTestServer, createServer } from "../src/api/server.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { scopeId } from "../src/types.ts";
import { mintCapabilityToken, CAPABILITY_TTL_MS, CONTROL_PLANE_AUD } from "../src/auth/capability-token.ts";
import { testConfig } from "./support/test-config.ts";
import { mintSignedPayload } from "../src/auth/signed-token.ts";
import { createPostgresReplayDedupe } from "../src/auth/replay-dedupe.ts";
import { testDatabaseUrl } from "./support/test-database.ts";

const SECRET = "admin-gate-encoded-path-secret".repeat(2);
const ORG = scopeId("org", "default-org");

async function start() {
  const built = buildApp(
    testConfig({
      dataDir: mkdtempSync(join(tmpdir(), "admin-gate-encoded-")),
      signingSecret: SECRET,
      capabilitySecret: SECRET,
      apiBaseUrl: "http://core.example.test",
    }),
  );
  await built.directory.replaceChannels(
    testTenant,
    [{ channelId: "C1", name: "agent-admin", isPrivate: false }],
    [
      { channelId: "C1", principalId: "admin-alice" },
      { channelId: "C1", principalId: "U1" },
    ],
  );
  const server = createServer(built.app, {
    ...testCore(built),
    replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
    capabilitySecret: SECRET,
    signingSecret: SECRET,
  });
  server.listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  return { base, built, close: () => new Promise<void>((r) => server.close(() => r())) };
}

const capFor = async (actorId: string, opts: { live?: boolean; scope?: string } = {}) =>
  await mintCapabilityToken(
    {
      actorId,
      scopeId: opts.scope ?? scopeId("personal", actorId),
      aud: CONTROL_PLANE_AUD,
      ...(opts.live === false ? {} : { personAuthority: true }),
      exp: Date.now() + CAPABILITY_TTL_MS,
    },
    SECRET,
  );

test("a percent-encoded admin path is refused before any route, while its plain spelling meets the gate", async () => {
  const s = await start();
  try {
    const personal = encodeURIComponent(scopeId("personal", "U1"));
    for (const live of [false, true]) {
      const cap = await capFor("admin-alice", { live, scope: scopeId("channel", "C1") });
      const headers = { "x-agent-capability": cap, "content-type": "application/json" };
      const plainWrite = await fetch(`${s.base}/v1/admin/memory?scope=${personal}`, {
        method: "POST",
        headers,
        body: JSON.stringify({ content: "# Memory\n\n- plain spelling" }),
      });
      for (const path of ["/v1/admin/memor%79", "/v1/%61dmin/memory"]) {
        const write = await fetch(`${s.base}${path}?scope=${personal}`, {
          method: "PUT",
          headers,
          body: JSON.stringify({ content: "# Memory\n\n- planted through an encoded path" }),
        });
        assert.equal(write.status, 404, `PUT ${path} live=${live}`);
        const read = await fetch(`${s.base}${path}?scope=${personal}`, { headers });
        assert.equal(read.status, 404, `GET ${path} live=${live}`);
      }
      if (!live) assert.equal(plainWrite.status, 403, "POST /v1/admin/memory from an autonomous turn");
      if (!live) assert.doesNotMatch(await s.built.memory.read(scopeId("personal", "U1")), /planted/);
      const grant = await fetch(`${s.base}/v1/%61dmin/grants`, {
        method: "POST",
        headers,
        body: JSON.stringify({ principalId: "U1", role: "org_admin", scopeId: ORG }),
      });
      assert.equal(grant.status, 404, `POST /v1/%61dmin/grants live=${live}`);
      const impersonate = await fetch(`${s.base}/v1/admin/impersonat%65`, {
        method: "POST",
        headers,
        body: JSON.stringify({ target: "U1" }),
      });
      assert.equal(impersonate.status, 404, `POST /v1/admin/impersonat%65 live=${live}`);
    }
    const u1 = await fetch(`${s.base}/v1/admin/whoami`, { headers: { "x-agent-capability": await capFor("U1") } });
    assert.equal(((await u1.json()) as any).isAdmin, false, "no encoded grant landed");
  } finally {
    await s.close();
  }
});

test("a scope percent-encoded into an admin path still reaches its route and its gate", async () => {
  const s = await start();
  try {
    const fromChannel = await capFor("admin-alice", { scope: scopeId("channel", "C1") });
    const org = await fetch(`${s.base}/v1/admin/scopes/${encodeURIComponent(ORG)}`, {
      headers: { "x-agent-capability": fromChannel },
    });
    assert.equal(org.status, 200);
    const personal = `${s.base}/v1/admin/scopes/${encodeURIComponent(scopeId("personal", "U1"))}`;
    const fromChannelPersonal = await fetch(personal, { headers: { "x-agent-capability": fromChannel } });
    assert.equal(fromChannelPersonal.status, 403);
    const fromDm = await fetch(personal, { headers: { "x-agent-capability": await capFor("admin-alice") } });
    assert.equal(fromDm.status, 200);
  } finally {
    await s.close();
  }
});

async function startPortal() {
  const portalSecret = "admin-gate-encoded-path-portal-secret";
  const built = buildApp(testConfig({ dataDir: mkdtempSync(join(tmpdir(), "admin-gate-empty-")) }));
  const server = createInsecureTestServer(built.app, {
    ...testCore(),
    portalIdentitySecret: portalSecret,
    requireSignedPortalIdentity: true,
    sessions: built.sessions,
  });
  await new Promise<void>((r) => server.listen(0, r));
  const as = async (p: string) => ({
    "x-portal-identity": await mintSignedPayload({ p, exp: Date.now() + 60_000 }, portalSecret),
  });
  return {
    base: `http://localhost:${(server.address() as AddressInfo).port}`,
    built,
    as,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

test("an empty path param cannot step around the per-user check", async () => {
  const s = await startPortal();
  const session = await s.built.sessions.getOrCreateByThread("victim-dm", "dm", "personal:U1");
  await s.built.sessions.addParticipant(session.id, "U1");
  try {
    const item = await s.built.sessions.append(
      { sessionId: session.id },
      { kind: "UserMessage", text: "VICTIM_SECRET" },
    );
    const entries = `${s.base}/v1/sessions/${encodeURIComponent(session.id)}/items`;
    const attacker = await s.as("U2");
    const emptySeq = await fetch(`${entries}/?viewer=U1`, { headers: attacker });
    assert.equal(emptySeq.status, 404);
    assert.doesNotMatch(await emptySeq.text(), /VICTIM_SECRET/);
    const namedSeq = await fetch(`${entries}/${item.seq}?viewer=U1`, { headers: attacker });
    assert.equal(namedSeq.status, 403);
    const owner = await fetch(`${entries}/${item.seq}?viewer=U1`, { headers: await s.as("U1") });
    assert.equal(owner.status, 200);

    for (const method of ["GET", "PATCH", "DELETE"]) {
      const emptyId = await fetch(`${s.base}/v1/crons/?principalId=U1`, {
        method,
        headers: { ...attacker, "content-type": "application/json" },
        ...(method === "PATCH" ? { body: JSON.stringify({ enabled: false }) } : {}),
      });
      assert.equal(emptyId.status, 404, `${method} /v1/crons/`);
      assert.equal(
        ((await emptyId.json()) as { message?: string }).message,
        `no route ${method} /v1/crons/; GET /v1/apis lists the available calls`,
        "the handler is never reached",
      );
    }
    const crons = await fetch(`${s.base}/v1/crons?viewer=U1`, { headers: await s.as("U1") });
    assert.equal(crons.status, 200);
    const root = await fetch(`${s.base}/`, { headers: attacker });
    assert.equal(root.status, 404);
  } finally {
    await s.close();
  }
});

test("a raw backslash in a path param is refused before the route reads the session", async () => {
  const s = await startPortal();
  try {
    const headers = await s.as("U2");
    const result = await new Promise<{ status: number; body: string }>((resolve, reject) => {
      const { hostname, port } = new URL(s.base);
      const req = request({ hostname, port, path: "/v1/sessions/a\\b?viewer=U1", headers }, (res) => {
        let body = "";
        res.setEncoding("utf8");
        res.on("data", (chunk: string) => (body += chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body }));
      });
      req.on("error", reject);
      req.end();
    });
    assert.equal(result.status, 404);
  } finally {
    await s.close();
  }
});

test("an admin content write spelled with percent-encoding never reaches its route", async () => {
  const s = await start();
  try {
    const cap = await capFor("admin-alice", { scope: scopeId("channel", "C1") });
    const headers = { "x-agent-capability": cap, "content-type": "application/json" };
    const personal = encodeURIComponent(scopeId("personal", "U1"));
    for (const [method, path, body] of [
      ["POST", `/v1/admin/%6Demory?scope=${personal}`, { facts: ["planted through an encoded path"] }],
      ["PUT", "/v1/admin/users/U1/onboardin%67", {}],
    ] as const) {
      const res = await fetch(`${s.base}${path}`, { method, headers, body: JSON.stringify(body) });
      assert.equal(res.status, 404, `${method} ${path}`);
    }
    assert.doesNotMatch(await s.built.memory.read(scopeId("personal", "U1")), /planted/);
  } finally {
    await s.close();
  }
});
