import "./support/auto-fake-sprites.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { createServer } from "../src/api/server.ts";
import { signRequest } from "../src/auth/source-auth.ts";
import { mintSignedPayload } from "../src/auth/signed-token.ts";
import { createPostgresReplayDedupe } from "../src/auth/replay-dedupe.ts";
import { deployRef, encodeRef } from "../src/acl/resource-ref.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { testConfig } from "./support/test-config.ts";
import { testDatabaseUrl } from "./support/test-database.ts";
import { testTenant as tenant } from "./support/test-tenant.ts";
import { scopeId } from "../src/types.ts";

const SECRET = "grant-authority-test-secret".repeat(2);
const PORTAL = `${SECRET}-portal`;
const owner = scopeId("personal", "U1");
const stranger = scopeId("personal", "U3");
const carol = scopeId("personal", "carol");

function built() {
  return buildApp(testConfig({ dataDir: mkdtempSync(join(tmpdir(), "grant-authority-")) }));
}

function signed(method: string, path: string, body: string, extra: Record<string, string> = {}) {
  const ts = Math.floor(Date.now() / 1000);
  return {
    "content-type": "application/json",
    "x-timestamp": String(ts),
    "x-signature": signRequest(SECRET, ts, `${method}\n${path}\n${body}`),
    ...extra,
  };
}

test("the shared signing secret alone cannot grant or revoke in a person's name", async () => {
  const b = built();
  await b.files.put({
    id: "F1",
    ownerScopeId: owner,
    createdBy: "U1",
    name: "notes.md",
    path: "artifacts/F1/notes.md",
    mimetype: "text/markdown",
    data: Buffer.from("hello"),
    direction: "out",
  });
  await b.acl.grant(tenant, {
    ownerScopeId: owner,
    ref: "F1",
    granteeScopeId: scopeId("personal", "U2"),
    permission: "read",
    grantedBy: "U1",
  });
  const server = createServer(b.app, {
    ...testCore(b),
    replayDedupe: createPostgresReplayDedupe(testDatabaseUrl()),
    signingSecret: SECRET,
    requireSignedPortalIdentity: true,
    capabilitySecret: `${SECRET}-cap`,
    portalIdentitySecret: PORTAL,
  });
  server.listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const send = (method: string, path: string, payload: unknown, extra: Record<string, string> = {}) => {
    const body = JSON.stringify(payload);
    return fetch(base + path, { method, headers: signed(method, path, body, extra), body });
  };
  try {
    assert.equal((await send("PATCH", "/v1/memory", { principalId: "U1", text: "x" })).status, 401);
    const identity = await mintSignedPayload({ p: "U1", exp: Date.now() + 60_000 }, PORTAL);
    const share = await send(
      "POST",
      "/v1/share",
      { type: "file", id: "F1", toScope: stranger, permission: "read" },
      { "x-portal-identity": identity },
    );
    assert.equal(share.status, 403);

    const granted = await send("POST", "/v1/grants", {
      ownerScopeId: owner,
      ref: "F1",
      granteeScopeId: stranger,
      permission: "read",
      grantedBy: "U1",
    });
    const revoked = await send("POST", "/v1/grants/revoke", {
      ownerScopeId: owner,
      ref: "F1",
      granteeScopeId: scopeId("personal", "U2"),
      revokedBy: "U1",
    });
    assert.equal(granted.status, 404);
    assert.equal(revoked.status, 404);
    assert.deepEqual(
      (await b.acl.grantsFor(tenant, owner, "F1")).map((g) => g.granteeScopeId),
      [scopeId("personal", "U2")],
    );
  } finally {
    await new Promise<void>((r) => server.close(() => r()));
  }
});

test("an org-owned grant is changed by an org admin and refused to someone holding no admin grant", async () => {
  const b = built();
  const org = scopeId("org", "default-org");
  const ref = encodeRef(deployRef("org-app"));
  const grant = (grantedBy: string) =>
    b.acl.grant(tenant, { ownerScopeId: org, ref, granteeScopeId: carol, permission: "read", grantedBy });

  await grant("admin-alice");
  await assert.rejects(b.acl.revoke(tenant, org, ref, carol, "random-stranger"));
  await assert.rejects(grant("random-stranger"));
  await assert.rejects(
    b.acl.replaceGrantsIfCurrent(tenant, org, ref, await b.acl.grantsFor(tenant, org, ref), [], "U3"),
  );
  assert.equal((await b.acl.grantsFor(tenant, org, ref)).length, 1);

  await b.acl.revoke(tenant, org, ref, carol, "admin-bob");
  assert.equal((await b.acl.grantsFor(tenant, org, ref)).length, 0);
});

test("a team-owned grant takes a member of the team or an org admin", async () => {
  const b = built();
  await b.featureFlags.setEnabled("team_scopes", "org:default-org", true, "admin");
  await b.teams!.apply(tenant, { id: "eng", addMembers: ["U1"] }, "admin");
  const team = scopeId("team", "eng");
  const ref = encodeRef(deployRef("team-app"));
  const grant = (grantedBy: string) =>
    b.acl.grant(tenant, { ownerScopeId: team, ref, granteeScopeId: carol, permission: "read", grantedBy });

  await grant("U1");
  await assert.rejects(grant("U3"));
  await assert.rejects(b.acl.revoke(tenant, team, ref, carol, "U3"));
  await b.acl.revoke(tenant, team, ref, carol, "admin-alice");
  assert.equal((await b.acl.grantsFor(tenant, team, ref)).length, 0);
});

test("a persona-owned grant takes a writer of the persona or an org admin", async () => {
  const b = built();
  const created = await b.app.personas!.create("U1", { name: "Ada" });
  const personaId = (created as { value: { id: string } }).value.id;
  await b.app.personas!.setAccess("U1", personaId, [
    { scopeId: scopeId("personal", "U1"), role: "owner" },
    { scopeId: scopeId("personal", "U2"), role: "write" },
    { scopeId: scopeId("personal", "U3"), role: "read" },
  ]);
  const persona = scopeId("persona", personaId);
  const ref = encodeRef(deployRef("persona-app"));
  const grant = (grantedBy: string) =>
    b.acl.grant(tenant, { ownerScopeId: persona, ref, granteeScopeId: carol, permission: "read", grantedBy });

  await grant("U2");
  await assert.rejects(grant("U3"));
  await assert.rejects(b.acl.revoke(tenant, persona, ref, carol, "U3"));
  assert.equal((await b.acl.grantsFor(tenant, persona, ref)).length, 1);
  await b.acl.revoke(tenant, persona, ref, carol, "admin-alice");
  assert.equal((await b.acl.grantsFor(tenant, persona, ref)).length, 0);
});

test("a personal grant still takes its owner and no one else", async () => {
  const b = built();
  const ref = encodeRef(deployRef("own-app"));
  await b.acl.grant(tenant, { ownerScopeId: owner, ref, granteeScopeId: carol, permission: "read", grantedBy: "U1" });
  await assert.rejects(b.acl.revoke(tenant, owner, ref, carol, "admin-alice"));
  await b.acl.revoke(tenant, owner, ref, carol, "U1");
  assert.equal((await b.acl.grantsFor(tenant, owner, ref)).length, 0);
});
