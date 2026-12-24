import "./support/auto-fake-sprites.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { createInsecureTestServer } from "../src/api/server.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { testConfig } from "./support/test-config.ts";
import { scopeId } from "../src/types.ts";
import { testTenant } from "./support/test-tenant.ts";

const ALICE = "U_ALICE";

function start() {
  const built = buildApp(testConfig({ dataDir: mkdtempSync(join(tmpdir(), "persona-session-audit-")) }));
  const server = createInsecureTestServer(built.app, {
    ...testCore(built),
    sessions: built.sessions,
    auditLog: built.auditLog,
    advisoryLock: built.advisoryLock,
  });
  server.listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const call = async (method: string, path: string, body: unknown): Promise<{ status: number; json: any }> => {
    const res = await fetch(base + path, {
      method,
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };
  const rows = async (action: string) =>
    (await built.auditLog.events(testTenant))
      .filter((e) => e.action === action)
      .map((e) => [e.principalId, e.resource, e.scopeLabel, e.detail]);
  return { built, call, rows, close: () => new Promise<void>((r) => server.close(() => r())) };
}

test("each persona route that changes a persona writes one row naming the caller and the persona", async () => {
  const s = start();
  try {
    const created = await s.call("POST", "/v1/personas", { principalId: ALICE, name: "Ada" });
    assert.equal(created.status, 201, JSON.stringify(created.json));
    const id: string = created.json.persona.id;
    const label = scopeId("persona", id);
    assert.deepEqual(await s.rows("persona.create"), [[ALICE, id, label, undefined]]);

    assert.equal(
      (await s.call("PATCH", `/v1/personas/${id}`, { principalId: ALICE, description: "edited" })).status,
      200,
    );
    assert.deepEqual(await s.rows("persona.update"), [[ALICE, id, label, undefined]]);

    const access = [{ scopeId: scopeId("personal", ALICE), role: "owner" }];
    assert.equal((await s.call("PUT", `/v1/personas/${id}/access`, { principalId: ALICE, access })).status, 200);
    assert.deepEqual(await s.rows("persona.access.set"), [[ALICE, id, label, undefined]]);

    const credential = await s.built.keychain!.save({
      ownerId: ALICE,
      service: "acme",
      secret: "s3cret",
      envKey: "ACME_TOKEN",
    });
    const attached = await s.call("POST", `/v1/personas/${id}/credentials`, {
      principalId: ALICE,
      credentialId: credential.id,
    });
    assert.equal(attached.status, 200, JSON.stringify(attached.json));
    const grantId: string = attached.json.credential.grantId;
    assert.deepEqual(await s.rows("persona.credential.attach"), [[ALICE, grantId, label, undefined]]);

    assert.equal(
      (await s.call("DELETE", `/v1/personas/${id}/credentials/${grantId}`, { principalId: ALICE })).status,
      200,
    );
    assert.deepEqual(await s.rows("persona.credential.detach"), [[ALICE, grantId, label, undefined]]);

    const spawned = await s.call("POST", "/v1/sessions", { principalId: ALICE, scopeId: scopeId("personal", ALICE) });
    assert.equal(spawned.status, 201, JSON.stringify(spawned.json));
    const session = spawned.json.session;
    assert.deepEqual(await s.rows("session.spawn"), [[ALICE, session.id, session.scopeId, undefined]]);

    assert.equal(
      (await s.call("PUT", `/v1/sessions/${session.id}/persona`, { principalId: ALICE, personaId: id })).status,
      200,
    );
    assert.deepEqual(await s.rows("session.persona.set"), [[ALICE, session.id, session.scopeId, id]]);

    assert.equal((await s.call("DELETE", `/v1/personas/${id}`, { principalId: ALICE })).status, 200);
    assert.deepEqual(await s.rows("persona.delete"), [[ALICE, id, label, undefined]]);
  } finally {
    await s.close();
  }
});

test("a persona route the service refuses writes no row", async () => {
  const s = start();
  try {
    const refused = await s.call("PATCH", "/v1/personas/missing", { principalId: ALICE, description: "edited" });
    assert.equal(refused.status, 404);
    assert.deepEqual(await s.rows("persona.update"), []);
  } finally {
    await s.close();
  }
});
