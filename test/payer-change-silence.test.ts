import assert from "node:assert/strict";
import { test } from "node:test";
import type { Agent, AgentTurnInput } from "../src/agent/agent.ts";
import { withResolvedRuntime } from "../src/agent/runtime-choice.ts";
import type { ModelRoute } from "../src/model/model-route.ts";
import { createMockAgent } from "./support/mock-agent.ts";

type Payer = Pick<ModelRoute, "source" | "billing">;

const choice = { modelId: "gpt-6-astra" };
const KEY: Payer = { source: "Company OpenAI key", billing: "org_key" };
const OWN: Payer = { source: "Personal OpenAI key", billing: "personal_account" };
const GATEWAY: Payer = { source: "Shared gateway", billing: "model_gateway" };
const NAMED: Payer = { source: "Acme Labs", billing: "model_gateway" };

async function told(before: Payer | undefined, now: Payer): Promise<string | undefined> {
  let environment: string | undefined;
  const agent: Agent = {
    ...createMockAgent(),
    runTurn: async (input) => {
      environment = input.environment;
      return { reply: "done" };
    },
  };
  await withResolvedRuntime(
    agent,
    () => choice,
    async () => choice,
    async () => now as ModelRoute,
  ).runTurn({ session: { runtime: before && { ...choice, ...before } } } as AgentTurnInput);
  return environment;
}

test("the AI hears nothing about who pays on a first turn, on the same payer, or on a renamed gateway", async () => {
  assert.match((await told(KEY, OWN)) ?? "", /was "Company OpenAI key", now "Personal OpenAI key"/);
  assert.equal(await told(undefined, KEY), undefined);
  assert.equal(await told(KEY, KEY), undefined);
  assert.equal(await told(GATEWAY, NAMED), undefined);
});
