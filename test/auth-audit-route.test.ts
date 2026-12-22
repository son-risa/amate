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
import { testTenant } from "./support/test-tenant.ts";

function start() {
  const built = buildApp(testConfig({ dataDir: mkdtempSync(join(tmpdir(), "auth-audit-")) }));
  const server = createInsecureTestServer(built.app, {
    ...testCore(built),
    admin: built.admin,
    sessions: built.sessions,
    auditLog: built.auditLog,
  });
  server.listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  return { base, built, close: () => new Promise<void>((r) => server.close(() => r())) };
}

const ALICE = { "x-admin-actor": "admin-alice@default-org" };

const post = (base: string, body: unknown): Promise<Response> =>
  fetch(base + "/v1/auth-audit", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const events = async (base: string): Promise<Array<Record<string, string>>> =>
  ((await (await fetch(base + "/v1/admin/audit?scope=org:default-org", { headers: ALICE })).json()) as any).events ??
  [];

test("auth-audit: a sign-in reaches the log the operator reads", async () => {
  const s = start();
  try {
    const res = await post(s.base, { event: "sign_in", principalId: "u1@example.com", issuer: "https://idp.test" });
    assert.equal(res.status, 200);

    const row = (await events(s.base)).find((e) => e.action === "sign_in");
    assert.ok(row, "the sign-in is not in the audit log");
    assert.equal(row.principalId, "u1@example.com");
    assert.equal(row.resource, "https://idp.test", "which provider vouched for them is the resource");
    assert.equal(row.status, "ok");
  } finally {
    await s.close();
  }
});

test("auth-audit: a refused sign-in is recorded with its reason", async () => {
  const s = start();
  try {
    await post(s.base, { event: "sign_in_denied", principalId: "", detail: "workspace not permitted" });
    const row = (await events(s.base)).find((e) => e.action === "sign_in_denied");
    assert.ok(row, "a refusal that leaves no trace is the one an auditor asks about");
    assert.equal(row.status, "denied");
    assert.equal(row.detail, "workspace not permitted");
    assert.equal(row.principalId, "unknown", "a sign-in can fail before anyone is identified");
  } finally {
    await s.close();
  }
});

test("auth-audit: sign-out names who left", async () => {
  const s = start();
  try {
    await post(s.base, { event: "sign_out", principalId: "u1@example.com" });
    const row = (await events(s.base)).find((e) => e.action === "sign_out");
    assert.equal(row?.principalId, "u1@example.com");
  } finally {
    await s.close();
  }
});

test("auth-audit: an unknown event is refused rather than written", async () => {
  const s = start();
  try {
    for (const event of ["", "turn", "signin", "soul_update"]) {
      assert.equal((await post(s.base, { event, principalId: "u1" })).status, 400, event);
    }
    const written = (await events(s.base)).map((e) => e.action);
    assert.deepEqual(
      written.filter((a) => a !== "audit.read"),
      [],
      `nothing a caller invented reached the log, but found ${written.join(", ")}`,
    );
  } finally {
    await s.close();
  }
});

test("auth-audit: a hostile field is truncated, not dropped and not stored whole", async () => {
  const s = start();
  try {
    await post(s.base, { event: "sign_in", principalId: "u".repeat(4000), detail: "d".repeat(4000) });
    const row = (await events(s.base)).find((e) => e.action === "sign_in");
    assert.ok(row);
    assert.equal(row.principalId?.length, 512);
    assert.equal(row.detail?.length, 512);
  } finally {
    await s.close();
  }
});

test("the audit view shows a reason only where the reason is ours to show", async () => {
  const s = start();
  try {
    await post(s.base, { event: "sign_in_denied", detail: "workspace not permitted" });
    s.built.auditLog?.record(testTenant, {
      at: Date.now(),
      principalId: "u1@example.com",
      action: "conversation.update",
      resource: "sess-1",
      scopeLabel: "org:default-org" as never,
      detail: JSON.stringify({ title: "salary dispute with Dana" }),
    });

    const rows = await events(s.base);
    assert.equal(
      rows.find((e) => e.action === "sign_in_denied")?.detail,
      "workspace not permitted",
      "a denial without its reason is not worth recording",
    );
    assert.equal(
      rows.find((e) => e.action === "conversation.update")?.detail,
      undefined,
      "detail is free-form per action; a conversation title is what a person typed, not audit metadata",
    );
  } finally {
    await s.close();
  }
});

test("auth-audit: the address a sign-in came from is kept next to its detail", async () => {
  const s = start();
  try {
    await post(s.base, {
      event: "sign_in",
      principalId: "u2@example.com",
      issuer: "https://idp.test",
      ip: "203.0.113.7",
    });
    await post(s.base, {
      event: "sign_in_denied",
      principalId: "u3@example.com",
      detail: "workspace not permitted",
      ip: "2001:db8::1",
    });
    const rows = await events(s.base);
    assert.equal(rows.find((e) => e.principalId === "u2@example.com")?.detail, "ip=203.0.113.7");
    assert.equal(
      rows.find((e) => e.principalId === "u3@example.com")?.detail,
      "workspace not permitted ip=2001:db8::1",
    );
  } finally {
    await s.close();
  }
});

test("auth-audit: an address that is not one is left out rather than written into the log", async () => {
  const s = start();
  try {
    await post(s.base, { event: "sign_in", principalId: "u4@example.com", ip: "1.2.3.4 <script>" });
    await post(s.base, { event: "sign_in", principalId: "u5@example.com", ip: "unknown" });
    const rows = await events(s.base);
    for (const who of ["u4@example.com", "u5@example.com"]) {
      const row = rows.find((e) => e.principalId === who);
      assert.ok(row, `${who} is not in the log`);
      assert.equal(row.detail ?? "", "", `${who} kept an address that is not one`);
    }
  } finally {
    await s.close();
  }
});
