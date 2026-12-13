import { test, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import pg from "pg";
import { ownerUrl, TEST_TENANT, testTenant } from "./support/test-tenant.ts";
import { createPostgresAuditLog } from "../src/admin/postgres-audit-log.ts";
import type { AuditEvent } from "../src/audit/audit-log.ts";
import { scopeId, type ScopeId } from "../src/types.ts";
import { testMigratedDatabaseUrl } from "./support/test-database.ts";
import { installPrincipalLinks } from "../src/directory/person-refs.ts";

function ev(at: number, action: string, scope: ScopeId): AuditEvent {
  return { at, principalId: "U1", action, resource: `r-${action}`, scopeLabel: scope };
}

test("pg audit log: a personal scope also finds rows recorded under the aliases its user signed in with", async () => {
  const url = testMigratedDatabaseUrl();
  const owner = new pg.Client({ connectionString: ownerUrl(url).toString() });
  await owner.connect();
  const user = randomUUID();
  const [primary, other] = ["pat@example.com", "pat@alt.example"];
  try {
    await owner.query(`SELECT set_config('qm.tenant_id', $1, false)`, [TEST_TENANT]);
    await owner.query("BEGIN");
    await owner.query(`INSERT INTO users(id, primary_alias) VALUES ($1, $2)`, [user, primary]);
    await owner.query(
      `INSERT INTO user_links(alias_id, user_id, evidence, created_at) VALUES ($1, $3, 'primary', now()), ($2, $3, 'admin', now())`,
      [primary, other, user],
    );
    await owner.query("COMMIT");
  } finally {
    await owner.end();
  }
  installPrincipalLinks({
    canonical: (key) => (key === user ? primary : undefined),
    aliases: () => [],
    userId: (key) => ([primary, other].includes(key) ? user : undefined),
    claim: () => {},
  });
  after(() => installPrincipalLinks(null));
  const log = createPostgresAuditLog(url);
  log.record(testTenant, ev(1, "skills.use", `personal:${primary.toUpperCase()}` as ScopeId));
  log.record(testTenant, ev(2, "skills.use", `personal:${other}` as ScopeId));
  log.record(testTenant, ev(3, "skills.use", scopeId("personal", user)));
  log.record(testTenant, ev(4, "skills.use", scopeId("personal", "someone-else@example.com")));
  log.record(testTenant, ev(5, "skills.use", scopeId("channel", "C1")));

  const rows = await log.tail(testTenant, { limit: 10, action: "skills.use", scopeLabel: scopeId("personal", user) });
  assert.deepEqual(
    rows.map((e) => e.at),
    [3, 2, 1],
  );
  const stranger = await log.tail(testTenant, {
    limit: 10,
    action: "skills.use",
    scopeLabel: scopeId("personal", "someone-else@example.com"),
  });
  assert.deepEqual(
    stranger.map((e) => e.at),
    [4],
  );
});
