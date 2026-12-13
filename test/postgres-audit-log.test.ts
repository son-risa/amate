import { test, before } from "node:test";
import { testTenant } from "./support/test-tenant.ts";
import assert from "node:assert/strict";
import { createPostgresAuditLog } from "../src/admin/postgres-audit-log.ts";
import type { AuditEvent } from "../src/audit/audit-log.ts";
import { scopeId } from "../src/types.ts";
import { createPostgresErrorLog } from "../src/admin/postgres-error-log.ts";
import { testDatabaseUrl } from "./support/test-database.ts";

const URL = process.env.DATABASE_URL;
const skip = URL ? false : "set DATABASE_URL (a Postgres) to run the Postgres audit-log tests";

async function reset(): Promise<void> {
  if (!URL) return;
  const pg = (await import("pg")).default;
  const p = new pg.Pool({ connectionString: URL });
  await p.query("DELETE FROM audit_log");
  await p.end();
}

function ev(at: number, action: string, scope = scopeId("personal", "U1")): AuditEvent {
  return { at, principalId: "U1", action, resource: `r-${action}`, scopeLabel: scope };
}

before(() => reset());

test("pg audit log: tail returns newest `limit`, scoped, and reads-its-writes", { skip }, async () => {
  await reset();
  const log = createPostgresAuditLog(URL!);
  const s1 = scopeId("personal", "U1");
  const s2 = scopeId("channel", "C1");
  for (let i = 1; i <= 5; i++) log.record(testTenant, ev(i, `a${i}`, i % 2 === 0 ? s2 : s1));

  const tail = await log.tail(testTenant, { limit: 2 });
  assert.deepEqual(
    tail.map((e) => e.action),
    ["a5", "a4"],
    "newest-first, limited",
  );

  const scoped = await log.tail(testTenant, { limit: 10, scopeLabel: s1 });
  assert.deepEqual(
    scoped.map((e) => e.action),
    ["a5", "a3", "a1"],
    "scope filter",
  );

  const byActions = await log.tail(testTenant, { limit: 10, action: ["a1", "a4"] });
  assert.deepEqual(
    byActions.map((e) => e.action),
    ["a4", "a1"],
    "action list filter",
  );

  const all = await log.events(testTenant);
  assert.deepEqual(
    all.map((e) => e.action),
    ["a1", "a2", "a3", "a4", "a5"],
    "events() oldest-first",
  );

  log.record(testTenant, ev(6, "a6", s1));
  assert.equal((await log.tail(testTenant, { limit: 1 }))[0]!.action, "a6", "read-your-write");
});

test("pg audit log: recordOnce is durable and idempotent across instances", { skip }, async () => {
  await reset();
  const first = createPostgresAuditLog(URL!);
  const second = createPostgresAuditLog(URL!);
  await first.recordOnce!(testTenant, "deployment-layer:org:default-org:1", ev(1, "layer-updated"));
  await second.recordOnce!(testTenant, "deployment-layer:org:default-org:1", ev(2, "duplicate"));
  const events = await first.events(testTenant);
  assert.equal(events.length, 1);
  assert.equal(events[0]?.action, "layer-updated");
});

test(
  "pg audit log: runIds matches inside the detail JSON without tripping over rows that hold none",
  { skip },
  async () => {
    await reset();
    const log = createPostgresAuditLog(URL!);
    const s = scopeId("personal", "U1");
    log.record(testTenant, { ...ev(1, "skills.use", s), detail: JSON.stringify({ runId: "run-1", via: "read" }) });
    log.record(testTenant, { ...ev(2, "skills.use", s), detail: JSON.stringify({ runId: "run-2", via: "exec" }) });
    log.record(testTenant, { ...ev(3, "keychain.save", s), detail: "not json at all" });
    log.record(testTenant, { ...ev(6, "keychain.save", s), detail: "{oops" });
    log.record(testTenant, { ...ev(7, "skills.use", s), detail: '{"runId":"run-3","note":"a\\u0000b"}' });
    log.record(testTenant, { ...ev(4, "sign_in", s) });
    log.record(testTenant, { ...ev(5, "skills.use", s), detail: JSON.stringify({ via: "read" }) });

    const picked = await log.tail(testTenant, { limit: 100, runIds: ["run-1"] });
    assert.deepEqual(
      picked.map((e) => e.detail),
      [JSON.stringify({ runId: "run-1", via: "read" })],
      "a row that starts with { but is not JSON, and one holding a NUL escape, must not take the query down",
    );

    assert.deepEqual(
      await log.tail(testTenant, { limit: 100, runIds: [] }),
      [],
      "naming no run must not mean naming every run",
    );
    assert.equal((await log.tail(testTenant, { limit: 100 })).length, 7, "no runIds is unfiltered");
    assert.equal(
      (await log.tail(testTenant, { limit: 100, runIds: ["run-1", "run-2"], action: "skills.use", since: 2 })).length,
      1,
      "runIds composes with the other filters; the placeholders must not collide",
    );
  },
);

test("pg audit log: a row that cannot be persisted lands in the error log instead of only the console", async () => {
  const errors = createPostgresErrorLog(testDatabaseUrl());
  const log = createPostgresAuditLog("postgres://nobody@127.0.0.1:1/nowhere", errors);
  log.record(testTenant, ev(1, "loss_is_visible"));
  const deadline = Date.now() + 30000;
  while ((await errors.count(testTenant)) === 0 && Date.now() < deadline) await new Promise((r) => setTimeout(r, 50));
  const recorded = await errors.list(testTenant, { limit: 10 });
  assert.equal(
    recorded.length,
    1,
    "a dropped audit row is the one loss this fork exists to prevent, so it must reach a surface an operator reads",
  );
  assert.equal(recorded[0]!.code, "audit_persist_failed");
  assert.match(recorded[0]!.message, /loss_is_visible/, "the entry names the act whose row was lost");
  assert.equal(recorded[0]!.scopeLabel, scopeId("personal", "U1"), "and the scope it belonged to");
});

test("a value carrying a NUL still lands, because a text column can never take one", { skip }, async () => {
  await reset();
  const errors = createPostgresErrorLog(testDatabaseUrl());
  const log = createPostgresAuditLog(URL!, errors);
  const scope = scopeId("personal", "U1");
  log.record(testTenant, {
    at: 1,
    principalId: "U1",
    action: "nul_in_detail",
    resource: "r",
    scopeLabel: scope,
    detail: "before\u0000after",
  });
  const rows = await log.events(testTenant);
  const row = rows.find((r) => r.action === "nul_in_detail");
  assert.ok(
    row,
    "a NUL is a permanent refusal, not a transient one: retrying cannot save this row, only sanitizing can",
  );
  assert.equal(row!.detail, "beforeafter", "the NUL is dropped rather than taking the whole row down");
  assert.equal(await errors.count(testTenant), 0, "and nothing is reported as lost, because nothing was");
});

test("pg audit log: resource filter treats % and _ as literal characters", { skip }, async () => {
  await reset();
  const log = createPostgresAuditLog(URL!);
  const s1 = scopeId("personal", "U1");
  log.record(testTenant, { ...ev(1, "file.read", s1), resource: "my_report.pdf" });
  log.record(testTenant, { ...ev(2, "file.read", s1), resource: "myXreport.pdf" });
  log.record(testTenant, { ...ev(3, "file.read", s1), resource: "100% done" });
  log.record(testTenant, { ...ev(4, "file.read", s1), resource: "100 done" });

  const underscore = await log.tail(testTenant, { limit: 10, resourceContains: "my_report" });
  assert.deepEqual(
    underscore.map((e) => e.resource),
    ["my_report.pdf"],
  );
  const percent = await log.tail(testTenant, { limit: 10, resourceContains: "100%" });
  assert.deepEqual(
    percent.map((e) => e.resource),
    ["100% done"],
  );
});
