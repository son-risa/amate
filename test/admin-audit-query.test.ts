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
import type { ScopeId } from "../src/types.ts";
import { testTenant } from "./support/test-tenant.ts";

const ALICE = { "x-admin-actor": "admin-alice@default-org" };
const ORG = "org:default-org" as ScopeId;
const DAY = 86_400_000;

function start() {
  const built = buildApp(testConfig({ dataDir: mkdtempSync(join(tmpdir(), "audit-query-")) }));
  const server = createInsecureTestServer(built.app, {
    ...testCore(built),
    admin: built.admin,
    sessions: built.sessions,
    auditLog: built.auditLog,
  });
  server.listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const at = Date.parse("2026-03-10T00:00:00Z");
  const rows: Array<[string, string, number]> = [
    ["alice@example.com", "keychain.save", at],
    ["alice@example.com", "keychain.delete", at + DAY],
    ["bob@example.com", "keychain.save", at + 2 * DAY],
    ["bob@example.com", "sign_in", at + 3 * DAY],
  ];
  for (const [principalId, action, ts] of rows) {
    built.auditLog?.record(testTenant, { at: ts, principalId, action, resource: "r", scopeLabel: ORG });
  }
  return { base, built, at, close: () => new Promise<void>((r) => server.close(() => r())) };
}

const ask = async (base: string, query: string): Promise<Record<string, any>> =>
  (await (await fetch(`${base}/v1/admin/audit?scope=org:default-org&${query}`, { headers: ALICE })).json()) as any;

const actionsOf = (d: Record<string, any>): string[] =>
  (d.events as Array<{ action: string }>).filter((e) => e.action !== "audit.read").map((e) => e.action);

test("audit: an operator can ask who did it", async () => {
  const s = start();
  try {
    const d = await ask(s.base, "principal=alice%40example.com");
    assert.deepEqual(actionsOf(d).sort(), ["keychain.delete", "keychain.save"]);
    assert.deepEqual(
      [...new Set((d.events as Array<{ principalId: string }>).map((e) => e.principalId))].filter(
        (p) => p !== "admin-alice",
      ),
      ["alice@example.com"],
    );
  } finally {
    await s.close();
  }
});

test("audit: an action filter ending in a dot reads as the whole family", async () => {
  const s = start();
  try {
    assert.deepEqual(actionsOf(await ask(s.base, "action=keychain.save")), ["keychain.save", "keychain.save"]);
    assert.deepEqual(actionsOf(await ask(s.base, "action=keychain.")).sort(), [
      "keychain.delete",
      "keychain.save",
      "keychain.save",
    ]);
    assert.deepEqual(actionsOf(await ask(s.base, "action=keychain")), [], "a bare name is not a prefix");
  } finally {
    await s.close();
  }
});

test("audit: a resource search keeps the action family, person and period filters", async () => {
  const s = start();
  try {
    assert.deepEqual(actionsOf(await ask(s.base, "resource=r&action=keychain.")).sort(), [
      "keychain.delete",
      "keychain.save",
      "keychain.save",
    ]);
    const d = await ask(s.base, `resource=r&action=keychain.&principal=alice%40example.com&since=${s.at + 1}&limit=1`);
    assert.deepEqual(actionsOf(d), ["keychain.delete"]);
    assert.equal(d.nextCursor, undefined);
    assert.equal(d.truncated, false);
  } finally {
    await s.close();
  }
});

test("audit: a period is bounded at both ends, in ISO or epoch millis", async () => {
  const s = start();
  try {
    const from = new Date(s.at + DAY).toISOString();
    const to = new Date(s.at + 2 * DAY).toISOString();
    assert.deepEqual(actionsOf(await ask(s.base, `since=${from}&until=${to}`)).sort(), [
      "keychain.delete",
      "keychain.save",
    ]);
    assert.deepEqual(actionsOf(await ask(s.base, `since=${s.at + 3 * DAY}`)), ["sign_in"]);
    assert.deepEqual(
      actionsOf(await ask(s.base, "since=not-a-date")).length > 0,
      true,
      "an unreadable bound is ignored",
    );
  } finally {
    await s.close();
  }
});

test("audit: filters combine rather than replace each other", async () => {
  const s = start();
  try {
    const d = await ask(s.base, "principal=bob%40example.com&action=keychain.");
    assert.deepEqual(actionsOf(d), ["keychain.save"]);
  } finally {
    await s.close();
  }
});

test("audit: the answer says when it is only the newest page", async () => {
  const s = start();
  try {
    assert.equal((await ask(s.base, "")).truncated, false);
    for (let i = 0; i < 205; i++) {
      s.built.auditLog?.record(testTenant, {
        at: s.at + i,
        principalId: "flood@example.com",
        action: "x",
        resource: "r",
        scopeLabel: ORG,
      });
    }
    assert.equal(
      (await ask(s.base, "")).truncated,
      true,
      "a page that reads as the whole answer is worse than one that admits it is not",
    );
  } finally {
    await s.close();
  }
});

test("audit: the CSV export carries the same filters and escapes what a spreadsheet would execute", async () => {
  const s = start();
  try {
    s.built.auditLog?.record(testTenant, {
      at: s.at + 4 * DAY,
      principalId: "=cmd|' /c calc'!A1",
      action: "sign_in_denied",
      resource: 'says "hi", and more',
      scopeLabel: ORG,
      detail: "workspace not permitted",
    });
    const r = await fetch(`${s.base}/v1/admin/audit?scope=org:default-org&format=csv&action=sign_in_denied`, {
      headers: ALICE,
    });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type") ?? "", /^text\/csv/);
    assert.match(r.headers.get("content-disposition") ?? "", /attachment; filename="audit-\d{4}-\d{2}-\d{2}\.csv"/);

    const lines = (await r.text()).trim().split("\n");
    assert.equal(lines[0], "at,principalId,action,resource,scopeLabel,status,detail");
    assert.equal(lines.length, 2, "the export honoured the action filter");
    assert.match(lines[1]!, /^"2026-03-14T00:00:00\.000Z","'=cmd\|' \/c calc'!A1"/, "a formula is neutralized");
    assert.match(lines[1]!, /"says ""hi"", and more"/, "quotes are doubled, not dropped");
    assert.match(lines[1]!, /"workspace not permitted"$/);
  } finally {
    await s.close();
  }
});

test("usage-log: an until between the supply and its use still reports the skill as used", async () => {
  const s = start();
  try {
    const T = s.at + 10 * DAY;
    s.built.auditLog?.record(testTenant, {
      at: T,
      principalId: "alice@example.com",
      action: "skills.materialize",
      resource: "alpha",
      scopeLabel: ORG,
      detail: JSON.stringify({ runId: "run-1", sessionId: "sess-1" }),
    });
    s.built.auditLog?.record(testTenant, {
      at: T + 500,
      principalId: "alice@example.com",
      action: "skills.use",
      resource: "alpha",
      scopeLabel: ORG,
      detail: JSON.stringify({ runId: "run-1", via: "read" }),
    });
    const res = await fetch(`${s.base}/v1/admin/audit?scope=org:default-org&format=usage-log&until=${T + 100}`, {
      headers: ALICE,
    });
    const lines = (await res.text()).trim().split("\n").filter(Boolean);
    const meta = JSON.parse(lines[0]!) as Record<string, unknown>;
    const rows = lines.slice(1).map((l) => JSON.parse(l) as Record<string, unknown>);
    const alpha = rows.find((r) => r.skill === "alpha");

    assert.ok(alpha, "the supply is inside the window and must be exported");
    assert.equal(
      alpha.used,
      true,
      "the use is 400ms past the cut; hand the route's until to the uses query and this flips",
    );
    assert.equal(meta.truncated, 0);
  } finally {
    await s.close();
  }
});

test("audit: a prototype key in ?format never reaches the audit resource field", async () => {
  const s = start();
  try {
    for (const format of ["toString", "constructor", "valueOf", "hasOwnProperty"]) {
      const r = await fetch(`${s.base}/v1/admin/audit?scope=${ORG}&format=${format}`, { headers: ALICE });
      assert.equal(r.status, 200, format);
    }
    const read = await fetch(`${s.base}/v1/admin/audit?scope=${ORG}&action=audit.read`, { headers: ALICE });
    const events = ((await read.json()) as { events?: Array<{ resource: unknown }> }).events ?? [];
    assert.ok(events.length >= 4, "the reads were audited");
    for (const event of events) assert.equal(typeof event.resource, "string", JSON.stringify(event.resource));
    assert.deepEqual([...new Set(events.map((e) => e.resource))], ["audit"]);
  } finally {
    await s.close();
  }
});
