import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../src/config.ts";
import type { Agent } from "../src/agent/agent.ts";
import { buildApp } from "./support/build-app.ts";
import { createMockAgent } from "./support/mock-agent.ts";
import { testConfig } from "./support/test-config.ts";

const ORG = "default-org";

async function promptFor(defaultLanguage: string | undefined): Promise<string> {
  let seen = "";
  const base = createMockAgent();
  const agent: Agent = {
    ...base,
    async runTurn(turn) {
      seen = turn.systemPrompt;
      return base.runTurn(turn);
    },
  };
  const built = buildApp(testConfig(defaultLanguage ? { defaultLanguage } : {}), { agent });
  const result = await built.app.turn({
    surface: "web",
    actor: { externalId: "U1" },
    conversation: { kind: "dm", threadRef: `dm:U1:lang-${defaultLanguage ?? "none"}` },
    text: "hello",
    origin: { kind: "human" },
  });
  assert.equal(result.status, "ok");
  return seen;
}

test("DEFAULT_LANGUAGE reaches config", () => {
  const base = { ORG_ID: ORG };
  assert.equal(loadConfig({ ...base, DEFAULT_LANGUAGE: "ja" }).defaultLanguage, "ja");
  assert.equal(loadConfig(base).defaultLanguage, undefined);
});

test("a configured language asks the model to reply in it", async () => {
  const prompt = await promptFor("ja");
  assert.match(prompt, /Reply in Japanese unless the person writes in another language\./);
});

test("no configured language leaves the prompt as it was", async () => {
  const prompt = await promptFor(undefined);
  assert.ok(!prompt.includes("Reply in"), prompt.slice(0, 200));
});

test("a language with no name mapped is ignored rather than guessed at", async () => {
  const prompt = await promptFor("de");
  assert.ok(!prompt.includes("Reply in"), prompt.slice(0, 200));
});
