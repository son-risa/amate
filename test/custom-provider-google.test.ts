import "./support/auto-fake-sprites.ts";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, test } from "node:test";
import type { Api, Context, Model } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { createInsecureTestServer } from "../src/api/server.ts";
import { buildApp, testCore } from "./support/build-app.ts";
import { testConfig } from "./support/test-config.ts";
import { oneShot } from "../src/agent/agent-run.ts";
import { buildModelRuntime } from "../src/model/model-runtime.ts";
import { resolveModel } from "../src/model/pi-models.ts";
import { customModelsJson, setCustomProviders } from "../src/model/custom-providers.ts";
import { completeChatRequest } from "../src/model/chat-completion.ts";
import { configurePublicFetch } from "../src/util/network.ts";

afterEach(() => configurePublicFetch(new Set()));

const ADMIN = { "content-type": "application/json", "x-admin-actor": "admin-alice@default-org" };
const KEY = "goog-qa-key";

type Seen = { path: string; googKey?: string; authorization?: string; body?: Record<string, unknown> };

function geminiUpstream() {
  const seen: Seen[] = [];
  const server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const record: Seen = {
        path: req.url ?? "",
        googKey: req.headers["x-goog-api-key"] as string | undefined,
        authorization: req.headers.authorization,
      };
      seen.push(record);
      if (req.method === "GET" && record.path === "/v1beta/models") {
        const keyed = record.googKey === KEY;
        res.writeHead(keyed ? 200 : 400, { "content-type": "application/json" });
        return res.end(
          JSON.stringify(keyed ? { models: [] } : { error: { details: [{ reason: "API_KEY_INVALID" }] } }),
        );
      }
      if (record.path.startsWith("/v1beta/models/gemini-qa:streamGenerateContent")) {
        record.body = JSON.parse(raw) as Record<string, unknown>;
        const contents = record.body.contents as Array<{ parts: Array<Record<string, unknown>> }>;
        const answered = contents.some((c) => c.parts.some((p) => p.functionResponse));
        const tools = Boolean((record.body.tools as unknown[] | undefined)?.length);
        const parts =
          tools && !answered
            ? [{ functionCall: { name: "get_weather", args: { city: "Fictionville" } }, thoughtSignature: "c2lnLXFh" }]
            : [{ text: answered ? "SUNNY IN FICTIONVILLE" : "GEMINI QA REPLY" }];
        res.writeHead(200, { "content-type": "text/event-stream" });
        res.write(
          `data: ${JSON.stringify({
            candidates: [{ content: { role: "model", parts }, finishReason: "STOP", index: 0 }],
            usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 3, totalTokenCount: 8 },
          })}\n\n`,
        );
        return res.end();
      }
      res.writeHead(404);
      res.end();
    });
  });
  return { seen, server };
}

test("a google-protocol custom provider validates with x-goog-api-key and serves a turn and a tool round trip", async () => {
  const { seen, server: upstream } = geminiUpstream();
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/v1beta`;
  const built = buildApp(testConfig({ dataDir: mkdtempSync(join(tmpdir(), "qa-google-")) }), {
    modelCredentialFetch: fetch,
  });
  configurePublicFetch(new Set([new URL(baseUrl).origin]), () => false);
  const server = createInsecureTestServer(built.app, {
    ...testCore(),
    modelCredentialFetch: fetch,
    config: built.config,
    modelCredentials: built.modelCredentials,
    customProviders: built.customProviders,
    refreshCustomProviders: built.refreshCustomProviders,
    admin: built.admin,
    auditLog: built.auditLog,
  });
  server.listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const register = (apiKey: string) =>
    fetch(`${base}/v1/admin/custom-providers/gemcompat`, {
      method: "PUT",
      headers: ADMIN,
      body: JSON.stringify({
        name: "Gemini Compat",
        protocol: "google",
        baseUrl,
        apiKey,
        models: [{ id: "gemini-qa", name: "Gemini QA" }],
      }),
    });
  try {
    const rejected = await register("goog-wrong-key");
    assert.equal(rejected.status, 400);
    assert.equal(((await rejected.json()) as { error: string }).error, "invalid_api_key");
    assert.equal(resolveModel("custom/gemcompat/gemini-qa"), undefined);

    const accepted = await register(KEY);
    assert.equal(accepted.status, 200);
    const validation = seen.filter((s) => s.path === "/v1beta/models");
    assert.deepEqual(
      validation.map((s) => [s.googKey, s.authorization]),
      [
        ["goog-wrong-key", undefined],
        [KEY, undefined],
      ],
    );

    const model = resolveModel("custom/gemcompat/gemini-qa") as unknown as Model<Api>;
    assert.equal(model.api, "google-generative-ai");
    const generated = customModelsJson() as { providers: Record<string, { api: string }> };
    assert.equal(generated.providers.gemcompat?.api, "google-generative-ai");

    assert.equal(await oneShot("qa-google", model, { gemcompat: KEY }, "terse", "go"), "GEMINI QA REPLY");

    const runtime = await buildModelRuntime({ gemcompat: KEY });
    const context: Context = {
      systemPrompt: "Use the tool to answer.",
      messages: [{ role: "user", content: "What is the weather in Fictionville?", timestamp: Date.now() }],
      tools: [
        {
          name: "get_weather",
          description: "Get the weather for a city",
          parameters: Type.Object({ city: Type.String() }),
        },
      ],
    };
    const first = await runtime.completeSimple(model, context);
    assert.equal(first.stopReason, "toolUse");
    const call = first.content.find((part) => part.type === "toolCall");
    assert.ok(call?.type === "toolCall");
    assert.deepEqual(call.arguments, { city: "Fictionville" });
    context.messages.push(first, {
      role: "toolResult",
      toolCallId: call.id,
      toolName: call.name,
      content: [{ type: "text", text: "Sunny" }],
      isError: false,
      timestamp: Date.now(),
    });
    const second = await runtime.completeSimple(model, context);
    assert.equal(second.stopReason, "stop");
    assert.deepEqual(
      second.content.map((part) => part.type === "text" && part.text),
      ["SUNNY IN FICTIONVILLE"],
    );

    const turns = seen.filter((s) => s.path.includes(":streamGenerateContent"));
    assert.ok(turns.every((s) => s.googKey === KEY && s.authorization === undefined));
    const replayed = (turns.at(-1)!.body!.contents as Array<{ parts: Array<Record<string, unknown>> }>).flatMap(
      (c) => c.parts,
    );
    assert.equal(replayed.find((p) => p.functionCall)?.thoughtSignature, "c2lnLXFh");
    const response = replayed.find((p) => p.functionResponse)?.functionResponse as { name?: string } | undefined;
    assert.equal(response?.name, "get_weather");
  } finally {
    server.close();
    upstream.close();
    setCustomProviders([]);
  }
});

test("browser inference on a google-protocol custom model forces the structured result through toolConfig", async () => {
  const seen: Seen[] = [];
  const upstream = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      seen.push({
        path: req.url ?? "",
        googKey: req.headers["x-goog-api-key"] as string | undefined,
        body: JSON.parse(raw || "{}") as Record<string, unknown>,
      });
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.write(
        `data: ${JSON.stringify({
          candidates: [
            {
              content: {
                role: "model",
                parts: [{ functionCall: { name: "structured_result", args: { done: true } } }],
              },
              finishReason: "STOP",
              index: 0,
            },
          ],
          usageMetadata: { promptTokenCount: 5, candidatesTokenCount: 3, totalTokenCount: 8 },
        })}\n\n`,
      );
      res.end();
    });
  });
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/v1beta`;
  configurePublicFetch(new Set([new URL(baseUrl).origin]), () => false);
  setCustomProviders([
    {
      id: "gemcompat",
      name: "Gemini Compat",
      protocol: "google",
      baseUrl,
      models: [{ id: "gemini-qa" }],
    },
  ]);
  try {
    const model = resolveModel("custom/gemcompat/gemini-qa") as unknown as Model<Api>;
    assert.equal(model.api, "google-generative-ai");
    const result = await completeChatRequest(
      {
        modelId: "custom/gemcompat/gemini-qa",
        model,
        keys: { gemcompat: KEY },
        billing: "org_key",
        source: "Company gemcompat key",
      },
      {
        messages: [{ role: "user", content: "Inspect" }],
        response_format: {
          type: "json_schema",
          json_schema: { schema: { type: "object", properties: { done: { type: "boolean" } } } },
        },
      },
      new AbortController().signal,
      "browser",
    );
    assert.equal(result.choices[0]?.message.content, '{"done":true}');
    const call = seen.find((r) => r.path.startsWith("/v1beta/models/gemini-qa:streamGenerateContent"));
    assert.ok(call, JSON.stringify(seen.map((r) => r.path)));
    assert.equal(call.googKey, KEY);
    assert.deepEqual(call.body?.toolConfig, {
      functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["structured_result"] },
    });
  } finally {
    upstream.close();
    setCustomProviders([]);
  }
});

test("a google-protocol custom provider with no models lists generateContent models across pages into the model choices", async () => {
  const seen: Seen[] = [];
  const pages: Record<string, unknown> = {
    "": {
      models: [
        {
          name: "models/gemini-qa-pro",
          displayName: "Gemini QA Pro",
          inputTokenLimit: 1048576,
          outputTokenLimit: 65536,
          thinking: true,
          supportedGenerationMethods: ["generateContent", "countTokens"],
        },
        { name: "models/embedding-qa", supportedGenerationMethods: ["embedContent"] },
        { name: "models/gpt-4o", supportedGenerationMethods: ["generateContent"] },
      ],
      nextPageToken: "page-2",
    },
    "page-2": {
      models: [{ name: "models/gemini-qa-lite", thinking: false, supportedGenerationMethods: ["generateContent"] }],
    },
  };
  const upstream = createServer((req, res) => {
    const url = new URL(req.url ?? "", "http://upstream");
    seen.push({
      path: req.url ?? "",
      googKey: req.headers["x-goog-api-key"] as string | undefined,
      authorization: req.headers.authorization,
    });
    const page = pages[url.searchParams.get("pageToken") ?? ""];
    if (url.pathname !== "/v1beta/models" || !page) {
      res.writeHead(404);
      return res.end();
    }
    const keyed = req.headers["x-goog-api-key"] === KEY;
    res.writeHead(keyed ? 200 : 400, { "content-type": "application/json" });
    res.end(
      JSON.stringify(
        keyed ? page : { error: { status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } },
      ),
    );
  });
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/v1beta`;
  configurePublicFetch(new Set([new URL(baseUrl).origin]), () => false);
  const config = testConfig({ dataDir: mkdtempSync(join(tmpdir(), "qa-google-list-")) });
  const built = buildApp(config, { modelCredentialFetch: fetch });
  const server = createInsecureTestServer(built.app, { ...built, modelCredentialFetch: fetch });
  server.listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const register = (body: Record<string, unknown>) =>
    fetch(`${base}/v1/admin/custom-providers/gemlist`, {
      method: "PUT",
      headers: ADMIN,
      body: JSON.stringify({ name: "Gemini List", protocol: "google", baseUrl, models: [], ...body }),
    });
  try {
    const rejected = await register({ apiKey: "goog-wrong-key" });
    assert.equal(rejected.status, 400);
    assert.equal(((await rejected.json()) as { error: string }).error, "invalid_api_key");
    assert.equal(resolveModel("custom/gemlist/gemini-qa-pro"), undefined);

    const accepted = await register({ apiKey: KEY });
    assert.equal(accepted.status, 200);
    const listing = seen.filter((s) => s.googKey === KEY);
    assert.deepEqual(
      listing.map((s) => {
        const url = new URL(s.path, "http://upstream");
        return [url.pathname, url.searchParams.get("pageToken"), s.authorization];
      }),
      [
        ["/v1beta/models", null, undefined],
        ["/v1beta/models", "page-2", undefined],
      ],
    );
    const listed = (await built.customProviders!.statuses()).find((p) => p.id === "gemlist");
    assert.deepEqual(listed?.models, [
      { id: "gemini-qa-pro", name: "Gemini QA Pro", contextWindow: 1048576, maxTokens: 65536, reasoning: true },
      { id: "gpt-4o" },
      { id: "gemini-qa-lite", reasoning: false },
    ]);

    const runtimeConfig = async () => {
      const response = await fetch(
        `${base}/v1/runtime-config?principalId=admin-alice@default-org&scopeId=personal:admin-alice@default-org`,
        { headers: ADMIN },
      );
      assert.equal(response.status, 200);
      return (await response.json()) as {
        models: string[];
        modelCatalog: Record<string, { provider: string }>;
      };
    };
    const choices = await runtimeConfig();
    assert.ok(choices.models.includes("custom/gemlist/gemini-qa-pro"));
    assert.ok(choices.models.includes("custom/gemlist/gemini-qa-lite"));
    assert.ok(!choices.models.includes("custom/gemlist/embedding-qa"));
    assert.equal(choices.modelCatalog["custom/gemlist/gemini-qa-pro"]?.provider, "gemlist");
    assert.equal(choices.modelCatalog["custom/gemlist/gpt-4o"]?.provider, "gemlist");
    assert.notEqual(choices.modelCatalog["gpt-4o"]?.provider, "gemlist");

    seen.length = 0;
    const relisted = await register({ name: "Gemini List Renamed" });
    assert.equal(relisted.status, 200);
    assert.deepEqual(
      seen.map((s) => s.googKey),
      [KEY, KEY],
    );
  } finally {
    server.close();
    upstream.close();
    setCustomProviders([]);
  }
});

test("a google listing that repeats a page token, never ends, or names bad entries is bounded and skips those entries", async () => {
  const requested: string[] = [];
  let mode: "repeat" | "endless" | "empty" | "entries" = "repeat";
  const upstream = createServer((req, res) => {
    const token = new URL(req.url ?? "", "http://upstream").searchParams.get("pageToken") ?? "";
    requested.push(token);
    const embedding = { name: "models/embedding-only", supportedGenerationMethods: ["embedContent"] };
    const pages = {
      repeat: { models: [embedding], nextPageToken: "again" },
      endless: { models: [embedding], nextPageToken: `t${requested.length}` },
      empty: { models: [], nextPageToken: "again" },
      entries: {
        models: [
          { name: "models/gemini-dup", displayName: "D|E", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-dup", supportedGenerationMethods: ["generateContent"] },
          { name: "models/", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-pipe", displayName: "A | B", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-line", displayName: "A\nB", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini|bar", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini\nbreak", supportedGenerationMethods: ["generateContent"] },
          { name: "models/ gemini-space", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini-tail ", supportedGenerationMethods: ["generateContent"] },
          { name: "models/gemini\rcr", supportedGenerationMethods: ["generateContent"] },
        ],
      },
    };
    const page = pages[mode];
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify(page));
  });
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/v1beta`;
  configurePublicFetch(new Set([new URL(baseUrl).origin]), () => false);
  const config = testConfig({ dataDir: mkdtempSync(join(tmpdir(), "qa-google-bounds-")) });
  const built = buildApp(config, { modelCredentialFetch: fetch });
  const resolved: string[] = [];
  const resolveKey = built.customProviders!.resolveKey.bind(built.customProviders);
  built.customProviders!.resolveKey = async (id) => {
    resolved.push(id);
    return resolveKey(id);
  };
  const server = createInsecureTestServer(built.app, { ...built, modelCredentialFetch: fetch });
  server.listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const register = (url: string, protocol = "google", models: Array<{ id: string }> = []) =>
    fetch(`${base}/v1/admin/custom-providers/gembounds`, {
      method: "PUT",
      headers: ADMIN,
      body: JSON.stringify({ name: "Gemini Bounds", protocol, baseUrl: url, apiKey: KEY, models }),
    });
  try {
    const repeated = await register(baseUrl);
    assert.equal(repeated.status, 400);
    assert.match(((await repeated.json()) as { message: string }).message, /kept paging its model list without an end/);
    assert.deepEqual(requested, ["", ...Array.from({ length: 19 }, () => "again")]);

    mode = "endless";
    requested.length = 0;
    const endless = await register(baseUrl);
    assert.equal(endless.status, 400);
    assert.match(((await endless.json()) as { message: string }).message, /kept paging its model list without an end/);
    assert.equal(requested.length, 20);

    mode = "empty";
    requested.length = 0;
    const empty = await register(baseUrl);
    assert.equal(empty.status, 400);
    assert.match(((await empty.json()) as { message: string }).message, /kept paging its model list without an end/);
    assert.equal(requested.length, 20);

    requested.length = 0;
    for (const bad of ["not a url", `${baseUrl}?alt=json`, `${baseUrl}?`, `${baseUrl}#`]) {
      const refused = await register(bad);
      assert.equal(refused.status, 400);
      assert.equal(((await refused.json()) as { error: string }).error, "bad_request");
      for (const protocol of ["google", "openai", "anthropic"]) {
        const checked = await register(bad, protocol, [{ id: "gembounds-listed" }]);
        assert.equal(checked.status, 400, `${protocol} ${bad}`);
        assert.equal(((await checked.json()) as { error: string }).error, "bad_request");
      }
      const keyless = await fetch(`${base}/v1/admin/custom-providers/gembounds`, {
        method: "PUT",
        headers: ADMIN,
        body: JSON.stringify({ name: "Gemini Bounds", protocol: "google", baseUrl: bad, models: [] }),
      });
      assert.equal(keyless.status, 400);
      assert.equal(((await keyless.json()) as { error: string }).error, "bad_request");
    }
    assert.deepEqual(requested, []);
    assert.deepEqual(resolved, []);

    mode = "entries";
    const accepted = await register(baseUrl);
    assert.equal(accepted.status, 200);
    const listed = (await built.customProviders!.statuses()).find((p) => p.id === "gembounds");
    assert.deepEqual(listed?.models, [{ id: "gemini-dup" }, { id: "gemini-pipe" }, { id: "gemini-line" }]);
  } finally {
    server.close();
    upstream.close();
    setCustomProviders([]);
  }
});

test("a google listing that fails for a reason other than the key is refused as a bad request, not a bad key", async () => {
  let reply: { status: number; body: string; location?: string } = { status: 500, body: "{}" };
  let hits = 0;
  const upstream = createServer((_req, res) => {
    hits++;
    res.writeHead(reply.status, {
      "content-type": "application/json",
      ...(reply.location ? { location: reply.location } : {}),
    });
    res.end(reply.body);
  });
  const redirected: Array<string | undefined> = [];
  const sink = createServer((req, res) => {
    redirected.push((req.headers["x-goog-api-key"] ?? req.headers.authorization) as string | undefined);
    res.writeHead(200, { "content-type": "application/json" });
    res.end(
      JSON.stringify({ models: [{ name: "models/gemini-sink", supportedGenerationMethods: ["generateContent"] }] }),
    );
  });
  await new Promise<void>((r) => sink.listen(0, "127.0.0.1", r));
  const sinkUrl = `http://127.0.0.1:${(sink.address() as AddressInfo).port}/v1beta/models`;
  await new Promise<void>((r) => upstream.listen(0, "127.0.0.1", r));
  const baseUrl = `http://127.0.0.1:${(upstream.address() as AddressInfo).port}/v1beta`;
  configurePublicFetch(new Set([new URL(baseUrl).origin]), () => false);
  const closed = createServer();
  await new Promise<void>((r) => closed.listen(0, "127.0.0.1", r));
  const closedUrl = `http://127.0.0.1:${(closed.address() as AddressInfo).port}/v1beta`;
  await new Promise<void>((r) => closed.close(() => r()));
  const config = testConfig({ dataDir: mkdtempSync(join(tmpdir(), "qa-google-failure-")) });
  const built = buildApp(config, { modelCredentialFetch: fetch });
  const server = createInsecureTestServer(built.app, { ...built, modelCredentialFetch: fetch });
  server.listen(0);
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;
  const register = async (url: string, protocol = "google", models: Array<{ id: string }> = [], validate = true) => {
    const response = await fetch(`${base}/v1/admin/custom-providers/gemfail`, {
      method: "PUT",
      headers: ADMIN,
      body: JSON.stringify({ name: "Gemini Failure", protocol, baseUrl: url, apiKey: KEY, models, validate }),
    });
    return { status: response.status, body: (await response.json()) as { error: string; message?: string } };
  };
  try {
    for (const [failing, cause] of [
      [{ status: 500, body: "{}" }, /\(http 500 \{\}\)/],
      [{ status: 404, body: "{}" }, /\(http 404 \{\}\)/],
      [{ status: 200, body: "not json" }, /\(.*JSON.*\)/],
      [{ status: 200, body: "null" }, /\(the response is not an object\)/],
    ] as const) {
      reply = failing;
      const refused = await register(baseUrl);
      assert.equal(refused.status, 400, failing.body);
      assert.equal(refused.body.error, "bad_request", failing.body);
      assert.match(refused.body.message ?? "", /did not return its model list/);
      assert.match(refused.body.message ?? "", cause);
    }
    const unreachable = await register(closedUrl);
    assert.equal(unreachable.body.error, "bad_request");
    assert.match(unreachable.body.message ?? "", /did not return its model list \(.+\)/);
    const unreachableCheck = await register(closedUrl, "google", [{ id: "gemfail-listed" }]);
    assert.equal(unreachableCheck.body.error, "bad_request");
    assert.match(unreachableCheck.body.message ?? "", /did not return its model list \(.+\)/);

    const before = hits;
    const unvalidated = await register(baseUrl, "google", [], false);
    assert.equal(unvalidated.status, 400);
    assert.match(unvalidated.body.message ?? "", /at least one model is required/);
    const keyless = await fetch(`${base}/v1/admin/custom-providers/gemkeyless`, {
      method: "PUT",
      headers: ADMIN,
      body: JSON.stringify({ name: "Gemini Keyless", protocol: "google", baseUrl, models: [] }),
    });
    assert.equal(keyless.status, 400);
    assert.match(((await keyless.json()) as { message: string }).message, /at least one model is required/);
    assert.equal(hits, before);

    reply = { status: 302, body: "{}", location: sinkUrl };
    assert.equal((await register(baseUrl)).body.error, "bad_request");
    assert.equal((await register(baseUrl, "openai", [{ id: "gemfail-openai" }])).body.error, "bad_request");
    assert.deepEqual(redirected, []);
    const badAddress = await register(`${KEY}://x`);
    assert.match(badAddress.body.message ?? "", /must be an http\(s\) URL, got (?!goog-qa-key)/);

    for (const status of [401, 403]) {
      reply = { status, body: `{"error":{"status":"KEY_REFUSED_${status}","key":"${KEY}"}}` };
      const refused = await register(baseUrl);
      assert.equal(refused.body.error, "invalid_api_key");
      assert.match(refused.body.message ?? "", new RegExp(`http ${status} .*KEY_REFUSED_${status}`));
      assert.ok(!refused.body.message?.includes(KEY));
    }
    reply = { status: 401, body: `no access for ${KEY}` };
    for (const refused of [
      await register(baseUrl, "openai", [{ id: "gemfail-openai" }]),
      await register(baseUrl, "ollama", [], false),
    ])
      assert.match(refused.body.message ?? "", /401:? no access for (?!goog-qa-key)/);
    reply = { status: 400, body: `{"error":{"details":[{"reason":"API_KEY_INVALID"}]}}` };
    const badKey = await register(baseUrl);
    assert.equal(badKey.body.error, "invalid_api_key");
    assert.match(badKey.body.message ?? "", /http 400 .*API_KEY_INVALID/);
    const listedKeyCheck = await register(baseUrl, "google", [{ id: "gemfail-listed" }]);
    assert.equal(listedKeyCheck.body.error, "invalid_api_key");
    assert.match(listedKeyCheck.body.message ?? "", /rejected this API key \(http 400 .*API_KEY_INVALID/);
    for (const body of [
      "",
      `{"error":{"status":"INVALID_ARGUMENT"}}`,
      `{"error":{"message":"API_KEY_INVALID is not the reason here","details":[{"reason":"BAD_REQUEST"}]}}`,
    ]) {
      reply = { status: 400, body };
      const malformed = await register(baseUrl);
      assert.equal(malformed.body.error, "bad_request", body);
      assert.match(malformed.body.message ?? "", /did not return its model list \(http 400 /);
      const checked = await register(baseUrl, "google", [{ id: "gemfail-listed" }]);
      assert.equal(checked.body.error, "bad_request", body);
      assert.match(checked.body.message ?? "", /did not return its model list \(http 400 /);
    }

    reply = {
      status: 200,
      body: JSON.stringify({
        models: [{ name: "models/embedding-only", supportedGenerationMethods: ["embedContent"] }],
      }),
    };
    const unusable = await register(baseUrl);
    assert.equal(unusable.status, 400);
    assert.equal(unusable.body.error, "bad_request");
    assert.match(unusable.body.message ?? "", /listed no models that support generateContent/);

    reply = {
      status: 200,
      body: JSON.stringify({
        models: [null, 7, { name: "models/gemini-ok", supportedGenerationMethods: ["generateContent"] }],
      }),
    };
    assert.equal((await register(baseUrl)).status, 200);
    const listed = (await built.customProviders!.statuses()).find((p) => p.id === "gemfail");
    assert.deepEqual(listed?.models, [{ id: "gemini-ok" }]);

    const accepting = reply;
    reply = { status: 401, body: `no access for ${KEY}` };
    const stored = await fetch(`${base}/v1/admin/custom-providers/gemfail`, {
      method: "PUT",
      headers: ADMIN,
      body: JSON.stringify({ name: "Gemini Failure", protocol: "google", baseUrl, models: [] }),
    });
    assert.match(((await stored.json()) as { message: string }).message, /http 401 no access for (?!goog-qa-key)/);
    reply = accepting;

    const second = await fetch(`${base}/v1/admin/custom-providers/gemfail2`, {
      method: "PUT",
      headers: ADMIN,
      body: JSON.stringify({ name: "Gemini Second", protocol: "google", baseUrl, apiKey: KEY, models: [] }),
    });
    const secondBody = (await second.json()) as { error: string; message: string };
    assert.equal(second.status, 200, secondBody.message);
    const secondListed = (await built.customProviders!.statuses()).find((p) => p.id === "gemfail2");
    assert.deepEqual(secondListed?.models, [{ id: "gemini-ok" }]);
    assert.equal(resolveModel("custom/gemfail2/gemini-ok")?.provider, "gemfail2");
  } finally {
    server.close();
    upstream.close();
    sink.close();
    setCustomProviders([]);
  }
});
