import assert from "node:assert/strict";
import { test } from "node:test";
import { modelGatewayFromEnv } from "../src/config.ts";

const gateway = (name?: string) =>
  modelGatewayFromEnv({
    MODEL_GATEWAY_URL: "https://models.example.com",
    MODEL_GATEWAY_API_KEY: "sk-test",
    MODEL_GATEWAY_API_KEY_HEADER: "x-api-key",
    MODEL_GATEWAY_NAME: name,
  });

test("MODEL_GATEWAY_NAME names the gateway without its outer spaces, and a blank or missing one leaves it unnamed", () => {
  assert.equal(gateway("  Team gateway ")?.name, "Team gateway");
  assert.equal(gateway("   ")?.name, undefined);
  assert.equal(gateway()?.name, undefined);
});
