import "./support/auto-fake-sprites.ts";
import { testTenant } from "./support/test-tenant.ts";

import { test } from "node:test";
import assert from "node:assert/strict";
import { buildEventWhere, createScopedEventSink } from "../src/admin/scoped-event-sink.ts";
import { scopeId } from "../src/types.ts";
import { createPostgresErrorLog } from "../src/admin/postgres-error-log.ts";
import { testDatabaseUrl } from "./support/test-database.ts";

const s1 = scopeId("personal", "u1");
const s2 = scopeId("personal", "u2");

test("scoped sink stamps, bounds (ring buffer), and lists newest-first", () => {
  const sink = createScopedEventSink<
    { ts: number; n: number; scopeLabel: typeof s1 },
    { n: number; scopeLabel: typeof s1 }
  >({
    max: 3,
    defaultLimit: 10,
    stamp: (i) => ({ ...i, ts: i.n }),
  });
  for (const n of [1, 2, 3, 4, 5]) sink.record({ n, scopeLabel: s1 });
  assert.equal(sink.all().length, 3, "ring buffer caps at max");
  assert.deepEqual(
    sink.list().map((e) => e.n),
    [5, 4, 3],
    "newest-first, oldest dropped",
  );
});

test("scoped sink filters by scope and applies an extra predicate + limit", () => {
  const sink = createScopedEventSink<{ ts: number; scopeLabel: typeof s1 }, { ts: number; scopeLabel: typeof s1 }>({
    max: 100,
    defaultLimit: 100,
    stamp: (i) => i,
  });
  sink.record({ ts: 1, scopeLabel: s1 });
  sink.record({ ts: 2, scopeLabel: s2 });
  sink.record({ ts: 3, scopeLabel: s1 });
  assert.deepEqual(
    sink.list({ scopeId: s1 }).map((e) => e.ts),
    [3, 1],
  );
  assert.deepEqual(
    sink.list({ filter: (e) => e.ts >= 2 }).map((e) => e.ts),
    [3, 2],
  );
  assert.deepEqual(
    sink.list({ scopeId: s1, limit: 1 }).map((e) => e.ts),
    [3],
  );
});

test("error log records and lists scope-filtered newest-first", async () => {
  const log = createPostgresErrorLog(testDatabaseUrl());
  log.record(testTenant, { category: "turn", code: "error", message: "shape-only", scopeLabel: s1 });
  log.record(testTenant, { category: "egress", code: "denied", message: "shape-only", scopeLabel: s2 });
  const mine = await log.list(testTenant, { scopeId: s1 });
  assert.equal(mine.length, 1);
  assert.equal(mine[0]?.category, "turn");
  assert.ok(typeof mine[0]?.ts === "number");
  assert.equal(await log.count(testTenant), 2, "count totals every event");
  assert.equal(await log.count(testTenant, { scopeId: s1 }), 1, "count honors the scope filter");
});

test("the where clause numbers its placeholders in the order it pushes them", () => {
  const cfg = { equalityFilters: { scopeId: "scope_label", sessionId: "session_id" }, inFilters: { runIds: "run_id" } };
  const { where, params } = buildEventWhere(cfg, {
    scopeId: "personal:U1",
    sessionId: "sess-A",
    runIds: ["r1", "r2"],
    since: 1000,
    limit: 50,
  });
  assert.equal(where, "WHERE scope_label = $1 AND session_id = $2 AND run_id = ANY($3) AND ts >= $4");
  assert.deepEqual(params, ["personal:U1", "sess-A", ["r1", "r2"], 1000]);
});

test("an in-filter the caller left out adds no clause, and an empty one matches nothing", () => {
  const cfg = { equalityFilters: { scopeId: "scope_label" }, inFilters: { runIds: "run_id" } };
  assert.deepEqual(buildEventWhere(cfg, { since: 7 }), { where: "WHERE ts >= $1", params: [7] });
  assert.deepEqual(buildEventWhere(cfg, { runIds: [] }), { where: "WHERE run_id = ANY($1)", params: [[]] });
});

test("an in-filter given a bare value throws instead of matching its characters", () => {
  const cfg = { equalityFilters: {}, inFilters: { runIds: "run_id" } };
  assert.throws(() => buildEventWhere(cfg, { runIds: "r1" }), /runIds must be an array/);
});

test("a sink that declares no in-filters is untouched by the mechanism", () => {
  const cfg = { equalityFilters: { scopeId: "scope_label" } };
  assert.deepEqual(buildEventWhere(cfg, { scopeId: "s", runIds: ["r1"] }), {
    where: "WHERE scope_label = $1",
    params: ["s"],
  });
});

test("error log pages beyond the former 200-record window after filtering", async () => {
  const log = createPostgresErrorLog(testDatabaseUrl());
  for (let i = 0; i < 260; i++) {
    log.record(testTenant, { category: "turn", code: String(i), message: "failure", scopeLabel: s1, sessionId: "one" });
    await log.flush();
  }
  log.record(testTenant, { category: "turn", code: "other", message: "failure", scopeLabel: s2 });
  const page = await log.list(testTenant, { scopeId: s1, sessionId: "one", offset: 200, limit: 50 });
  assert.equal(page.length, 50);
  assert.equal(page[0]?.code, "59");
  assert.equal(page.at(-1)?.code, "10");
  assert.equal((await log.list(testTenant, { scopeId: s1, offset: 250, limit: 50 })).length, 10);
  assert.equal((await log.list(testTenant, { scopeId: s1, offset: 260, limit: 50 })).length, 0);
  assert.equal(await log.count(testTenant, { scopeId: s1 }), 260);
});
