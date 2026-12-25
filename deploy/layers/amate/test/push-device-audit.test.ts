import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { pushDeviceRoutes } from "../../../../src/api/routes/push-devices.ts";
import type { ApiCtx } from "../../../../src/api/routes/route.ts";
import type { AuditEvent } from "../../../../src/audit/audit-log.ts";

const TOKEN = "a1b2c3d4";

async function call(method: "PUT" | "DELETE", body?: unknown): Promise<{ status: number; rows: AuditEvent[] }> {
  const rows: AuditEvent[] = [];
  const route = pushDeviceRoutes.find((r) => "method" in r && r.method === method)!;
  const server = createServer((req, res) => {
    const url = new URL(req.url ?? "/", "http://core.test");
    void route.handle({
      req,
      res,
      url,
      deps: {
        apns: { register: async () => {}, unregister: async () => {} },
        featureFlags: { enabled: async () => true },
        auditLog: { record: (_tenant: unknown, row: AuditEvent) => rows.push(row) },
      },
      params: {},
      body,
      capability: null,
      actor: { p: "alice@example.com" },
      tenant: { id: "t-test" },
    } as unknown as ApiCtx);
  });
  server.listen(0);
  await once(server, "listening");
  try {
    const port = (server.address() as AddressInfo).port;
    const query = method === "DELETE" ? `?token=${TOKEN}` : "";
    const r = await fetch(`http://127.0.0.1:${port}/v1/web/push/device${query}`, { method });
    return { status: r.status, rows };
  } finally {
    server.close();
  }
}

test("registering an iPhone for push writes one audit row naming the person, the app and the environment, never the token", async () => {
  const { status, rows } = await call("PUT", { token: TOKEN, topic: "ai.amate.app", environment: "production" });
  assert.equal(status, 200);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]!.principalId, "alice@example.com");
  assert.equal(rows[0]!.action, "push.device.register");
  assert.equal(rows[0]!.resource, "push");
  assert.equal(rows[0]!.detail, JSON.stringify({ topic: "ai.amate.app", environment: "production" }));
  assert.ok(!JSON.stringify(rows).includes(TOKEN));
});

test("a refused registration writes no audit row", async () => {
  const { status, rows } = await call("PUT", { token: "not hex", topic: "ai.amate.app", environment: "production" });
  assert.equal(status, 400);
  assert.equal(rows.length, 0);
});

test("dropping an iPhone from push writes one audit row naming the person, never the token", async () => {
  const { status, rows } = await call("DELETE");
  assert.equal(status, 200);
  assert.deepEqual(
    rows.map((row) => [row.principalId, row.action, row.resource]),
    [["alice@example.com", "push.device.unregister", "push"]],
  );
  assert.ok(!JSON.stringify(rows).includes(TOKEN));
});
