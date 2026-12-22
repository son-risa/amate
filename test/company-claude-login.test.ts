import "./support/auto-fake-sprites.ts";
import assert from "node:assert/strict";
import { test } from "node:test";
import { envCredentialId } from "../src/credentials/keychain.ts";
import { buildApp } from "../src/wiring.ts";
import { testConfig } from "./support/test-config.ts";

test("company Claude calls use CLAUDE_CODE_OAUTH_TOKEN of the saved login, ANTHROPIC_AUTH_TOKEN without it, and no key without either", async (t) => {
  const claudeKey = async (fields: Array<{ envKey: string; value: string }>) => {
    const login = envCredentialId(
      "ops@x.com",
      "claude",
      fields.map((f) => f.envKey),
    );
    const built = buildApp(testConfig({ claudeAuthCredential: login }));
    t.after(() => built.runtime.stop());
    await built.keychain!.save({ ownerId: "ops@x.com", service: "claude", fields });
    return (await built.modelRoutes.route("claude-opus-5")).keys.anthropic;
  };
  const first = { envKey: "CLAUDE_CODE_OAUTH_TOKEN", value: "first-value" };
  const second = { envKey: "ANTHROPIC_AUTH_TOKEN", value: "second-value" };
  assert.equal(await claudeKey([second, first]), "first-value");
  assert.equal(await claudeKey([second]), "second-value");
  assert.equal(await claudeKey([{ envKey: "OTHER_VALUE", value: "third-value" }]), undefined);
});
