import assert from "node:assert/strict";
import test from "node:test";
import { suggestedActivityRoutes } from "../src/api/routes/suggested-activities.ts";
import type { ApiCtx } from "../src/api/routes/route.ts";
import { findRoute, run } from "../src/api/routes/route.ts";
import { testTenant } from "./support/test-tenant.ts";

const SEEDS = [{ id: "app", title: "Build an app", prompt: "Build a private project tracker.", icon: "app" }];

async function request(body: unknown, enabled: boolean, actor = "alice") {
  let status = 0;
  let result: unknown;
  let calls = 0;
  let seeds: unknown;
  const route = suggestedActivityRoutes.find((entry) => "method" in entry && entry.method === "POST")!;
  assert.equal(route.auth, "source");
  await route.handle({
    body,
    tenant: testTenant,
    actor: { p: actor, exp: Date.now() + 1000 },
    deps: enabled
      ? {
          web: { me: { suggestedActivities: SEEDS } },
          auditLog: { record() {} },
          suggestedActivities: {
            get: async (_tenant: unknown, _principalId: string, configured: unknown) => {
              calls++;
              seeds = configured;
              return { activities: [], pending: false };
            },
          },
        }
      : {},
    res: {
      getHeader: () => undefined,
      writeHead: (code: number) => {
        status = code;
      },
      end: (text: string) => {
        result = JSON.parse(text);
      },
    },
  } as unknown as ApiCtx);
  return { status, result, calls, seeds };
}

test("disabled generation cannot call a model", async () => {
  assert.deepEqual(await request({ principalId: "alice" }, false), {
    status: 404,
    result: { error: "not_found", message: "Not found, or you don't have access to it." },
    calls: 0,
    seeds: undefined,
  });
});

test("signed actor cannot generate for another principal", async () => {
  assert.deepEqual(await request({ principalId: "bob" }, true), {
    status: 403,
    result: {
      error: "forbidden",
      message: "You don't have permission to do this. Ask an administrator if you need access.",
    },
    calls: 0,
    seeds: undefined,
  });
});

test("generation validates inputs before invoking the model and uses the configured seeds", async () => {
  for (const body of [{}, { principalId: "" }, { principalId: "alice", timezone: "not/a/timezone" }]) {
    assert.equal((await request(body, true)).status, 400);
  }
  assert.deepEqual(await request({ principalId: "alice", seeds: [] }, true), {
    status: 200,
    result: { activities: [], pending: false },
    calls: 1,
    seeds: SEEDS,
  });
});

test("a signed actor cannot dismiss another principal's suggestion", async () => {
  const dismissed: string[] = [];
  const found = findRoute(suggestedActivityRoutes, "POST", "/v1/suggested-activities/dismiss")!;
  const dismiss = async (principalId: string) => {
    let status = 0;
    let result: unknown;
    await run(found.route, found.params, {
      body: { principalId, id: "s1" },
      tenant: testTenant,
      actor: { p: "alice", exp: Date.now() + 1000 },
      deps: {
        auditLog: { record() {} },
        suggestedActivities: {
          dismiss: async (owner: string, id: string) => {
            dismissed.push(`${owner} ${id}`);
            return true;
          },
        },
      },
      res: {
        getHeader: () => undefined,
        writeHead: (code: number) => {
          status = code;
        },
        end: (text: string) => {
          result = JSON.parse(text);
        },
      },
    } as unknown as ApiCtx);
    return { status, result };
  };
  assert.deepEqual(await dismiss("bob"), {
    status: 403,
    result: {
      error: "forbidden",
      message: "You don't have permission to do this. Ask an administrator if you need access.",
    },
  });
  assert.deepEqual(dismissed, []);
  assert.deepEqual(await dismiss("alice"), { status: 200, result: { dismissed: true } });
  assert.deepEqual(dismissed, ["alice s1"]);
});
