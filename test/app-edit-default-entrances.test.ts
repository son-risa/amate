import "./support/auto-fake-sprites.ts";
import { test } from "node:test";
import assert from "node:assert/strict";
import { signedServer } from "./support/signed-server.ts";

const DEFAULT = "gpt-6.1-sol-ultrafast";
const keys = { openaiApiKey: "own-openai-key", anthropicApiKey: "own-anthropic-key" };
const gateway = {
  url: "https://gateway.invalid",
  apiKey: "gateway-key",
  apiKeyHeader: "x-api-key",
  models: { [DEFAULT]: "gpt-6.1-sol", "gpt-6.1-sol": "gpt-6.1-sol" },
};
const offering = signedServer("app-edit-offering", { config: { ...keys, modelGateway: gateway } });
const own = signedServer("app-edit-own", { config: keys });

const appEdit = async ({ signed }: typeof own) => {
  const res = await signed("alice", "GET", "/v1/runtime-config?principalId=alice&scopeId=personal:alice");
  assert.equal(res.status, 200, res.text);
  return res.json.appEditRuntime;
};
const set = async ({ signed }: typeof own, body: object) => {
  const path = "/v1/admin/scopes/org:default-org/app-edit-runtime";
  const res = await signed("admin-alice", "PUT", path, body);
  assert.equal(res.status, 200, res.text);
};

test("PRM-1454: app edits run on the default model where it is offered, on the admin's while set, and on neither where it is not offered", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const reported = () =>
    warn.mock.calls.filter((call) => String(call.arguments[0]).includes("app edit runtime unavailable"));
  const chosen = { modelId: "gpt-6.1-sol", effortLevel: "high" };

  assert.deepEqual(await appEdit(offering), { modelId: DEFAULT });
  await set(offering, chosen);
  assert.deepEqual(await appEdit(offering), chosen);
  await set(offering, { inherit: true });
  assert.deepEqual(await appEdit(offering), { modelId: DEFAULT });
  assert.equal(reported().length, 0);

  assert.equal(await appEdit(own), undefined);
  assert.deepEqual(reported()[0]?.arguments[1], {
    modelId: DEFAULT,
    reason: "not offered to this person on this deployment",
  });
});
