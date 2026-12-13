import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Api, Model } from "@earendil-works/pi-ai";
import { setCustomProviders, resolveCustomModel, customModelsJson } from "../src/model/custom-providers.ts";
import { resolveModel } from "../src/model/pi-models.ts";
import { oneShot } from "../src/agent/agent-run.ts";
import { configurePublicFetch } from "../src/util/network.ts";

afterEach(() => {
  setCustomProviders([]);
  configurePublicFetch(new Set());
});

test("an OpenAI-compatible custom provider is not sent store, while OpenAI and Responses requests still send store false", async () => {
  const bodies: Array<{ path: string; body: Record<string, unknown> }> = [];
  const upstream = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    bodies.push({ path: req.url ?? "", body: JSON.parse(raw) as Record<string, unknown> });
    res.writeHead(400, { "content-type": "application/json" });
    res.end(JSON.stringify({ error: { message: "captured" } }));
  });
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/v1`;
  configurePublicFetch(new Set([new URL(baseUrl).origin]), () => false);
  setCustomProviders([
    { id: "gemini", name: "Gemini", protocol: "openai", baseUrl, models: [{ id: "gemini-chat" }] },
    {
      id: "responses-gateway",
      name: "Responses",
      protocol: "openai-responses",
      baseUrl,
      models: [{ id: "resp-chat" }],
    },
  ]);
  const send = async (model: Model<Api>, keys: Record<string, string>) => {
    bodies.length = 0;
    await oneShot("store", model, keys, "terse", "hi").catch(() => undefined);
    assert.ok(bodies.length > 0, `${model.id} reached the upstream`);
    return bodies[0]!;
  };
  try {
    const compatible = await send(resolveModel("custom/gemini/gemini-chat") as Model<Api>, { gemini: "k" });
    assert.match(compatible.path, /\/chat\/completions$/);
    assert.equal(Object.hasOwn(compatible.body, "store"), false);

    const responses = await send(resolveModel("custom/responses-gateway/resp-chat") as Model<Api>, {
      "responses-gateway": "k",
    });
    assert.match(responses.path, /\/responses$/);
    assert.equal(responses.body.store, false);

    const openai = await send({ ...(resolveModel("gpt-4o") as Model<Api>), baseUrl }, { openai: "k" });
    assert.match(openai.path, /\/responses$/);
    assert.equal(openai.body.store, false);
  } finally {
    upstream.close();
  }
});

test("only the OpenAI-compatible protocol drops store, in both custom model mappings", () => {
  setCustomProviders([
    {
      id: "acme-gateway",
      name: "Acme",
      protocol: "openai",
      baseUrl: "https://llm.acme.internal/v1",
      models: [{ id: "acme-large" }],
    },
    {
      id: "eu-anthropic",
      name: "EU",
      protocol: "anthropic",
      baseUrl: "https://eu.example.com",
      models: [{ id: "eu-claude" }],
    },
    {
      id: "responses-gateway",
      name: "R",
      protocol: "openai-responses",
      baseUrl: "https://r.example.com/v1",
      models: [{ id: "r1" }],
    },
  ]);
  assert.deepEqual(resolveCustomModel("custom/acme-gateway/acme-large")?.compat, { supportsStore: false });
  assert.equal(resolveCustomModel("custom/eu-anthropic/eu-claude")?.compat, undefined);
  assert.equal(resolveCustomModel("custom/responses-gateway/r1")?.compat, undefined);
  const generated = customModelsJson() as { providers: Record<string, { compat?: unknown }> };
  assert.deepEqual(generated.providers["acme-gateway"]?.compat, { supportsStore: false });
  assert.equal(generated.providers["eu-anthropic"]?.compat, undefined);
  assert.equal(generated.providers["responses-gateway"]?.compat, undefined);
});
