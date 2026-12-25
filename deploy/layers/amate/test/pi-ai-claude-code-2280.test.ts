import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { Type } from "typebox";
import { normalizeContext, type Model } from "@earendil-works/pi-ai";
import { stream } from "@earendil-works/pi-ai/api/anthropic-messages";
import { getRequiredModel } from "../../../../src/model/pi-models.ts";
import { buildModelRuntime } from "../../../../src/model/model-runtime.ts";
import type { CapturedAssistantMessage } from "../../../../src/model/provider-capture.ts";
import { withTenant } from "../../../../src/tenants/context.ts";
import { TEST_TENANT } from "../../../../test/support/test-tenant-id.ts";

const subscriptionKey = "sk-ant-oat01-test";
const context = { messages: [{ role: "user" as const, content: "Reply OK.", timestamp: 0 }] };
const tool = { name: "lookup", description: "Look a thing up.", parameters: Type.Object({ q: Type.String() }) };

function anthropicModel(id: string): Model<"anthropic-messages"> {
  const model = getRequiredModel(id, false);
  assert.equal(model.api, "anthropic-messages");
  return { ...(model as Model<"anthropic-messages">), headers: undefined };
}

interface Captured {
  url: string;
  headers: Headers;
  body: Record<string, unknown>;
}

function sse(events: unknown[]): Response {
  return new Response(
    events.map((event) => `event: ${(event as { type: string }).type}\ndata: ${JSON.stringify(event)}\n\n`).join(""),
    { headers: { "content-type": "text/event-stream" } },
  );
}

function reply(modelId: string, stopReason: string): Response {
  return sse([
    {
      type: "message_start",
      message: {
        id: "msg_test",
        type: "message",
        role: "assistant",
        model: modelId,
        content: [],
        usage: { input_tokens: 1, output_tokens: 0 },
      },
    },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "OK" } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: stopReason, stop_sequence: null }, usage: { output_tokens: 1 } },
    { type: "message_stop" },
  ]);
}

function fakeFetch(t: TestContext, respond: () => Response): Captured[] {
  const captured: Captured[] = [];
  const original = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    captured.push({
      url: input instanceof Request ? input.url : String(input),
      headers: new Headers(init?.headers),
      body: JSON.parse(String(init?.body)),
    });
    return respond();
  }) as typeof fetch;
  return captured;
}

test("a company subscription call to Opus 5.5 names Claude Code 2.1.280 or newer on the beta messages endpoint", async (t) => {
  const captured = fakeFetch(t, () => reply("claude-opus-5-5", "end_turn"));
  const response = await withTenant(TEST_TENANT, async () => {
    const runtime = await buildModelRuntime({ anthropic: subscriptionKey });
    return runtime
      .streamSimple(getRequiredModel("claude-opus-5-5", false), context, { reasoning: "high", maxRetries: 0 })
      .result();
  });
  assert.equal(response.stopReason, "stop", response.errorMessage);
  const request = captured.at(-1)!;
  const named = /^claude-cli\/(\d+)\.(\d+)\.(\d+)$/.exec(request.headers.get("user-agent") ?? "");
  assert.ok(named, `user-agent ${request.headers.get("user-agent")} does not name a Claude Code version`);
  const [major, minor, patch] = named.slice(1).map(Number) as [number, number, number];
  assert.ok(
    major > 2 || (major === 2 && (minor > 1 || (minor === 1 && patch >= 280))),
    `Anthropic refuses Opus 5.5 to a subscription that names Claude Code older than 2.1.280; this names ${named[0]}`,
  );
  assert.equal(request.headers.get("x-app"), "cli");
  assert.equal(new URL(request.url).pathname, "/v1/messages");
  assert.equal(new URL(request.url).searchParams.get("beta"), "true");
  const betas = request.headers.get("anthropic-beta")!.split(",");
  assert.ok(betas.includes("claude-code-20250219"), betas.join(","));
  assert.ok(betas.includes("oauth-2025-04-20"), betas.join(","));
  assert.ok(betas.includes("thinking-binding-controls-2026-08-01"), betas.join(","));
  assert.equal(new Set(betas).size, betas.length, betas.join(","));
  assert.equal(request.body.betas, undefined);
  assert.equal(request.body.stream, true);
  assert.equal(request.body.model, "claude-opus-5-5");
  assert.deepEqual(
    (request.body.system as Array<{ text: string }>)[0]?.text,
    "You are Claude Code, Anthropic's official CLI for Claude.",
  );
  assert.deepEqual(request.body.thinking, {
    type: "adaptive",
    display: "summarized",
    block_binding: { prefix_mismatch_behavior: "drop_block" },
  });
  assert.deepEqual(request.body.output_config, { effort: "high" });
});

test("without configured betas the subscription asks only for what the request uses, as pi-ai 1.x does", async (t) => {
  const captured = fakeFetch(t, () => reply("claude-haiku-4-5", "end_turn"));
  const model = anthropicModel("claude-haiku-4-5");
  const response = await stream(model, normalizeContext({ ...context, tools: [tool] }), {
    apiKey: subscriptionKey,
    thinkingEnabled: false,
    maxRetries: 0,
  }).result();
  assert.equal(response.stopReason, "stop", response.errorMessage);
  const request = captured.at(-1)!;
  assert.equal(request.headers.get("user-agent"), "claude-cli/2.1.322");
  assert.equal(request.headers.get("anthropic-beta"), "claude-code-20250219,oauth-2025-04-20");
  assert.deepEqual(request.body.thinking, { type: "disabled" });
  assert.equal((request.body.tools as Array<{ name: string }>).map((entry) => entry.name).join(","), "lookup");
});

test("a payload hook that drops stream still streams, and an API key call keeps its own identity", async (t) => {
  const captured = fakeFetch(t, () => reply("claude-haiku-4-5", "end_turn"));
  const model = anthropicModel("claude-haiku-4-5");
  const response = await stream(
    model,
    normalizeContext({ ...context, systemPrompt: "Be brief.", tools: [{ ...tool, name: "read" }] }),
    {
      apiKey: "sk-ant-api03-test",
      thinkingEnabled: true,
      maxRetries: 0,
      onPayload: (payload) => {
        const { stream: _dropped, ...rest } = payload as Record<string, unknown>;
        return rest;
      },
    },
  ).result();
  assert.equal(response.stopReason, "stop", response.errorMessage);
  const request = captured.at(-1)!;
  assert.equal(request.body.stream, true);
  assert.doesNotMatch(request.headers.get("user-agent") ?? "", /^claude-cli\//);
  assert.equal(request.headers.get("x-app"), null);
  assert.deepEqual(
    (request.body.system as Array<{ text: string }>).map((block) => block.text),
    ["Be brief."],
  );
  assert.equal((request.body.tools as Array<{ name: string }>).map((entry) => entry.name).join(","), "read");
  assert.equal(request.headers.get("anthropic-beta"), "interleaved-thinking-2025-05-14");
});

test("a refused subscription call carries the provider's HTTP status and error type", async (t) => {
  fakeFetch(
    t,
    () =>
      new Response(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "slow down" } }), {
        status: 429,
        headers: { "content-type": "application/json" },
      }),
  );
  const failed: CapturedAssistantMessage = await withTenant(TEST_TENANT, async () => {
    const runtime = await buildModelRuntime({ anthropic: subscriptionKey });
    return runtime.streamSimple(getRequiredModel("claude-opus-5-5", false), context, { maxRetries: 0 }).result();
  });
  assert.equal(failed.stopReason, "error");
  assert.equal(failed.providerError?.status, 429);
  assert.equal(failed.providerError?.type, "rate_limit_error");
});
