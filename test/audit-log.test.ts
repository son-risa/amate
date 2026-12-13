import { test } from "node:test";
import { testTenant } from "./support/test-tenant.ts";
import assert from "node:assert/strict";
import { type AuditEvent } from "../src/audit/audit-log.ts";
import { scopeId } from "../src/types.ts";
import { createPostgresAuditLog } from "../src/admin/postgres-audit-log.ts";
import { testDatabaseUrl } from "./support/test-database.ts";

function ev(at: number, action: string, scope = scopeId("personal", "U1")): AuditEvent {
  return { at, principalId: "U1", action, resource: `r-${action}`, scopeLabel: scope };
}

test("events() returns everything oldest-first", async () => {
  const log = createPostgresAuditLog(testDatabaseUrl());
  log.record(testTenant, ev(100, "grant"));
  log.record(testTenant, ev(200, "revoke"));
  log.record(testTenant, ev(300, "deploy"));
  assert.deepEqual(
    (await log.events(testTenant)).map((e) => e.action),
    ["grant", "revoke", "deploy"],
  );
});

test("tail returns the newest `limit` events, newest-first", async () => {
  const log = createPostgresAuditLog(testDatabaseUrl());
  for (let i = 1; i <= 5; i++) log.record(testTenant, ev(i, `a${i}`));
  const got = await log.tail(testTenant, { limit: 2 });
  assert.deepEqual(
    got.map((e) => e.action),
    ["a5", "a4"],
  );
});

test("tail scopeLabel filters to that scope", async () => {
  const log = createPostgresAuditLog(testDatabaseUrl());
  const s1 = scopeId("personal", "U1");
  const s2 = scopeId("channel", "C1");
  log.record(testTenant, ev(1, "a", s1));
  log.record(testTenant, ev(2, "b", s2));
  log.record(testTenant, ev(3, "c", s1));
  const got = await log.tail(testTenant, { limit: 10, scopeLabel: s1 });
  assert.deepEqual(
    got.map((e) => e.action),
    ["c", "a"],
  );
});

test("a just-recorded event is immediately visible to tail (read-your-write)", async () => {
  const log = createPostgresAuditLog(testDatabaseUrl());
  log.record(testTenant, ev(1, "grant"));
  assert.deepEqual(
    (await log.tail(testTenant, { limit: 10 })).map((e) => e.action),
    ["grant"],
  );
});

test("tail can ask for the runs named in the detail, and a row holding no JSON is simply not one of them", async () => {
  const log = createPostgresAuditLog(testDatabaseUrl());
  const s = scopeId("personal", "U1");
  const row = (at: number, detail?: string): void =>
    log.record(testTenant, {
      at,
      principalId: "U1",
      action: "skills.use",
      resource: "alpha",
      scopeLabel: s,
      ...(detail ? { detail } : {}),
    });
  row(1, JSON.stringify({ runId: "run-1", via: "read" }));
  row(2, JSON.stringify({ runId: "run-2", via: "exec" }));
  row(3, "not json at all");
  row(4, "{oops");
  row(5);

  const picked = await log.tail(testTenant, { limit: 100, runIds: ["run-1"] });
  assert.deepEqual(
    picked.map((e) => e.at),
    [1],
    "without this filter every use in the store spends the log's budget",
  );
  assert.deepEqual(
    await log.tail(testTenant, { limit: 100, runIds: [] }),
    [],
    "naming no run must not mean naming every run",
  );
  assert.equal((await log.tail(testTenant, { limit: 100 })).length, 5, "no runIds is unfiltered");
});
