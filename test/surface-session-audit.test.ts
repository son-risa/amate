import { test } from "node:test";
import assert from "node:assert/strict";
import type { ServerResponse } from "node:http";
import { surfaceRoutes } from "../src/api/routes/surface.ts";
import type { ApiCtx } from "../src/api/routes/route.ts";
import { testTenant as tenant } from "./support/test-tenant.ts";

async function invoke(path: string, app: Partial<ApiCtx["app"]>) {
  let status = 0;
  let text = "";
  const recorded: unknown[] = [];
  const res = {
    setHeader() {},
    getHeader() {},
    writeHead(code: number) {
      status = code;
    },
    end(value: string) {
      text = value;
    },
  } as unknown as ServerResponse;
  const ctx = {
    deps: {
      sessions: {
        get: async () => {
          throw new Error("the session store is unreachable");
        },
      },
      auditLog: {
        record: (_tenant: unknown, { at: _at, ...event }: Record<string, unknown>) => void recorded.push(event),
      },
    },
    app,
    res,
    body: { principalId: "U1" },
    params: { id: "session-1" },
    tenant,
    actor: null,
  } as unknown as ApiCtx;
  const route = surfaceRoutes.find((r) => "path" in r && r.method === "POST" && r.path === path)!;
  await route.handle(ctx);
  return { status, data: text ? JSON.parse(text) : null, recorded };
}

const audited = (action: string) => ({ principalId: "U1", action, resource: "session-1", scopeLabel: "personal:U1" });

test("a next-prompt suggestion audits the scope the app answered with, without reading the session again", async () => {
  const out = await invoke("/v1/sessions/:id/next-prompt", {
    suggestNextPrompt: async () => ({ enabled: true, suggestion: "merge it", scopeId: "personal:U1" }),
  });
  assert.deepEqual(out, {
    status: 200,
    data: { enabled: true, suggestion: "merge it" },
    recorded: [audited("session.next_prompt")],
  });
});

test("resuming a goal audits the scope the app answered with, without reading the session again", async () => {
  const goal = { status: "active" };
  const out = await invoke("/v1/sessions/:id/goal/resume", {
    resumeSessionGoal: async () => ({ resumed: true, goal, scopeId: "personal:U1" }) as never,
  });
  assert.deepEqual(out, { status: 200, data: { resumed: true, goal }, recorded: [audited("session.goal.resume")] });
});

test("cancelling a goal audits the scope the app answered with, without reading the session again", async () => {
  const out = await invoke("/v1/sessions/:id/goal/cancel", {
    cancelSessionGoal: async () => ({ cancelled: true, scopeId: "personal:U1" }),
  });
  assert.deepEqual(out, { status: 200, data: { cancelled: true }, recorded: [audited("session.goal.cancel")] });
});
