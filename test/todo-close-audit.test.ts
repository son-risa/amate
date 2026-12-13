import assert from "node:assert/strict";
import test from "node:test";
import { todoRoutes } from "../src/api/routes/todos.ts";
import { personalScope } from "../src/types.ts";
import { testTenant } from "./support/test-tenant.ts";

test("closing a to-do through the route writes one audit row naming the person, and a miss writes none", async () => {
  const route = todoRoutes.find((entry) => "method" in entry && entry.method === "POST")!;
  const close = async (id: string) => {
    const rows: Array<{ principalId: string; action: string; resource?: string; scopeLabel?: string }> = [];
    let status = 0;
    await route.handle({
      body: { status: "done" },
      params: { id },
      tenant: testTenant,
      actor: { p: "alice", exp: Date.now() + 1000 },
      deps: {
        featureFlags: { enabled: async () => true },
        todos: { close: async (_person: string, todoId: string) => todoId === "deck" },
        auditLog: { record: (_tenant: unknown, row: (typeof rows)[number]) => rows.push(row) },
      },
      res: { getHeader: () => undefined, writeHead: (code: number) => (status = code), end: () => {} },
    } as never);
    return {
      status,
      rows: rows.map(({ principalId, action, resource, scopeLabel }) => ({
        principalId,
        action,
        resource,
        scopeLabel,
      })),
    };
  };
  assert.deepEqual(await close("deck"), {
    status: 200,
    rows: [{ principalId: "alice", action: "todo.done", resource: "deck", scopeLabel: personalScope("alice") }],
  });
  assert.deepEqual(await close("missing"), { status: 404, rows: [] });
});
