import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createKeychain, type KeychainAsk, type KeychainGrant } from "../../../../src/credentials/keychain.ts";
import { createKeychainApprovals } from "../../../../src/credentials/keychain-approval.ts";
import { deriveConnectorKey } from "../../../../src/connectors/connector-client-store.ts";
import { createIdentityService } from "../../../../src/identity/identity-service.ts";
import { createPostgresSessionStore } from "../../../../src/sessions/postgres-session-store.ts";
import { testAdvisoryLock, testDatabaseUrl, testMap } from "../../../../test/support/test-database.ts";
import { TEST_TENANT } from "../../../../test/support/test-tenant.ts";
import { withTenant } from "../../../../src/tenants/context.ts";
import type { App } from "../../../../src/api/app.ts";
import type { AuditLog } from "../../../../src/audit/audit-log.ts";
import { REPO, closingBracket } from "./route-tables.ts";

type Row = { principalId: string; action: string; resource: string; scopeLabel: string };

async function decisionFixture() {
  const keychain = createKeychain({
    ownerActive: async () => true,
    lock: testAdvisoryLock(),
    creds: testMap(),
    grants: testMap<KeychainGrant>(),
    asks: testMap<KeychainAsk>(),
    key: deriveConnectorKey("credential-decision-audit"),
  });
  const credential = await keychain.save({ ownerId: "alice@example.com", service: "aws", secret: "fixture-secret" });
  const sessions = createPostgresSessionStore(testDatabaseUrl());
  const session = await sessions.getOrCreateByThread("web:alice:audit", "dm", "personal:alice@example.com");
  await sessions.addParticipant(session.id, "alice@example.com");
  const { ask } = await keychain.createAsk({
    credentialId: credential.id,
    requesterId: "alice@example.com",
    requesterScopeId: "personal:alice@example.com",
    requesterThreadRef: session.threadRef,
    requesterSeq: 1,
    requestedMode: "standing",
    purpose: "Read the nightly report",
  });
  const rows: Row[] = [];
  const approvals = createKeychainApprovals({
    keychain,
    app: {
      belongsToScope: async () => true,
      listContexts: async () => [],
    } as unknown as Pick<App, "belongsToScope" | "listContexts">,
    sessions,
    identity: createIdentityService(testMap(), { externalMembers: testMap() }),
    audit: { record: (_tenant: unknown, row: Row) => void rows.push(row) } as unknown as AuditLog,
    resume: async () => {},
  });
  return { approvals, ask, rows };
}

for (const [decision, action, name] of [
  [
    "once",
    "keychain.grant.once",
    "a credential decision (once) through the approval route's service writes one audit row naming the owner who decided",
  ],
  [
    "standing",
    "keychain.grant.standing",
    "a credential decision (standing) through the approval route's service writes one audit row naming the owner who decided",
  ],
  [
    "deny",
    "keychain.ask.decline",
    "a credential decision (deny) through the approval route's service writes one audit row naming the owner who decided",
  ],
] as const) {
  test(name, () =>
    withTenant(TEST_TENANT, async () => {
      const f = await decisionFixture();
      await Promise.all(
        [0, 1, 2].map(() => f.approvals.decide(f.ask.id, { externalId: "alice@example.com" }, decision)),
      );
      await f.approvals.decide(f.ask.id, { externalId: "alice@example.com" }, decision);
      assert.equal(f.rows.length, 1, `rows: ${JSON.stringify(f.rows)}`);
      assert.equal(f.rows[0]!.action, action);
      assert.equal(f.rows[0]!.principalId, "alice@example.com");
      assert.equal(f.rows[0]!.scopeLabel, "personal:alice@example.com");
      assert.ok(f.rows[0]!.resource.startsWith(f.ask.id));
    }),
  );
}

test("the running core hands the approval service the audit log, so the row above is written in production and not only here", () => {
  const wiring = readFileSync(join(REPO, "src/wiring.ts"), "utf8");
  const calls = [...wiring.matchAll(/createKeychainApprovals\(\{/g)];
  assert.equal(calls.length, 1, "createKeychainApprovals is built in exactly one place in wiring.ts");
  const open = calls[0]!.index! + calls[0]![0].length - 1;
  const args = wiring.slice(open, closingBracket(wiring, open) + 1);
  assert.match(args, /\baudit:\s*auditLog\b/);
});
