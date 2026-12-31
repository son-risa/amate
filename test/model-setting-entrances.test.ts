import "./support/auto-fake-sprites.ts";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { createServer } from "../src/api/server.ts";
import { mintCapabilityToken, CAPABILITY_TTL_MS, CONTROL_PLANE_AUD } from "../src/auth/capability-token.ts";
import { resolveModel } from "../src/model/pi-models.ts";
import { personalScope } from "../src/types.ts";
import { buildApp, stopAtEnd, testCore } from "./support/build-app.ts";
import { browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";
import { liveRunClaims, liveRunStore } from "./support/live-run.ts";
import { testConfig } from "./support/test-config.ts";

const SECRET = "model-setting-entrances-secret".repeat(3);
const CAPABILITY_SECRET = "model-setting-entrances-agent".repeat(3);
const IDENTITY_SECRET = "model-setting-entrances-identity".repeat(3);
const ORG = "org:default-org";
const REFUSED_KEY = "refused-key";
const BUILTIN = "claude-opus-4-6";
const asked: string[] = [];
const probed: string[] = [];
const modelCredentialFetch: typeof fetch = async (url, init) => {
  const headers = new Headers(init?.headers);
  asked.push(String(url));
  const key = headers.get("authorization")?.replace("Bearer ", "") ?? headers.get("x-api-key");
  return Response.json({ data: [] }, { status: key === REFUSED_KEY ? 401 : 200 });
};
const built = stopAtEnd(
  buildApp(
    testConfig({
      signingSecret: SECRET,
      capabilitySecret: CAPABILITY_SECRET,
      publicWebUrl: "https://qm.test",
      anthropicApiKey: "deployment-key",
    }),
    {
      modelCredentialFetch,
      modelVerificationProbe: async (model) => {
        assert.deepEqual(await registered(model.id), []);
        probed.push(model.id);
      },
    },
  ),
);
const server = createServer(built.app, {
  ...testCore(built),
  ...browserSessionDeps,
  modelCredentialFetch,
  runs: liveRunStore(built.runs),
  capabilitySecret: CAPABILITY_SECRET,
  signingSecret: SECRET,
  portalIdentitySecret: IDENTITY_SECRET,
  requireSignedPortalIdentity: true,
});
let base = "";

before(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(() => {
  asked.length = 0;
  probed.length = 0;
});

after(() => {
  server.closeAllConnections();
  return new Promise<void>((resolve) => server.close(() => resolve()));
});

async function send(method: string, path: string, headers: Record<string, string>, body?: unknown) {
  const res = await fetch(`${base}${path}`, {
    method,
    headers: { "content-type": "application/json", ...headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await res.text();
  return { status: res.status, text, json: JSON.parse(text) as Record<string, any> };
}

const as = (person: string, method: string, path: string, body?: unknown) =>
  send(method, `/api/admin${path}`, { cookie: browserSessionCookie(person), origin: "https://qm.test" }, body);
const admin = (method: string, path: string, body?: unknown) => as("admin-alice", method, path, body);
const mallory = (method: string, path: string, body?: unknown) => as("mallory", method, path, body);

const adminsAgent = async (method: string, path: string, body?: unknown) =>
  send(
    method,
    `/v1/admin${path}`,
    {
      "x-agent-capability": await mintCapabilityToken(
        {
          actorId: "admin-alice",
          scopeId: personalScope("admin-alice"),
          audienceScopeId: personalScope("admin-alice"),
          aud: CONTROL_PLANE_AUD,
          ...liveRunClaims("admin-alice"),
          sessionId: "model-setting-entrances",
          exp: Date.now() + CAPABILITY_TTL_MS,
        },
        CAPABILITY_SECRET,
      ),
    },
    body,
  );

type Answer = { status: number; text: string; json: Record<string, any> };
const answered = (answer: Answer, status: number, error?: string) =>
  assert.deepEqual([answer.status, answer.json.error], [status, error], answer.text);

const gateway = (baseUrl: string, apiKey: string) => ({
  name: "House models",
  protocol: "openai",
  baseUrl,
  models: [{ id: "house-large" }],
  apiKey,
});
const savedGateway = async (id: string) =>
  (await built.customProviders.statuses()).filter((row) => row.id === id && !row.disabled).map((row) => row.baseUrl);
const registered = async (id: string) =>
  (await built.modelRegistry.statuses())
    .filter((row) => row.spec.id === id && !row.disabled)
    .map((row) => row.spec.name);
const picker = () => built.config.getWebuiModelsDurable(ORG);
const definition = (name: string) => ({
  name,
  provider: "anthropic",
  template: "claude-opus-4-8",
  contextWindow: 200_000,
  maxTokens: 8_192,
  cost: { input: 1, output: 2, cacheRead: 0.1, cacheWrite: 1.25 },
});

test("an admin saves the company's model key from the web screen, and a non-admin or a refused key does not change it", async () => {
  const saved = await admin("PUT", "/model-providers/openai", { apiKey: "first-key" });
  answered(saved, 200);
  assert.ok(!saved.text.includes("first-key"), saved.text);
  answered(await mallory("PUT", "/model-providers/openai", { apiKey: "mallory-key" }), 403, "forbidden");
  answered(await admin("PUT", "/model-providers/openai", { apiKey: REFUSED_KEY }), 400, "invalid_api_key");
  assert.equal(await built.modelCredentials.resolve("openai"), "first-key");
});

test("an admin turns the deployment's model key off and back on from the web screen, and a non-admin does neither", async () => {
  const inUse = () => built.modelCredentials.resolve("anthropic");
  answered(await mallory("DELETE", "/model-providers/anthropic"), 403, "forbidden");
  assert.equal(await inUse(), "deployment-key");
  answered(await admin("DELETE", "/model-providers/anthropic"), 200);
  assert.equal(await inUse(), null);
  answered(await mallory("DELETE", "/model-providers/anthropic/saved"), 403, "forbidden");
  assert.equal(await inUse(), null);
  answered(await admin("DELETE", "/model-providers/anthropic/saved"), 200);
  assert.equal(await inUse(), "deployment-key");
});

test("an admin adds a model provider from the web screen, and a non-admin or the admin's agent cannot send it elsewhere", async () => {
  const saved = await admin("PUT", "/custom-providers/house", gateway("https://models.example.com/v1", "house-key"));
  answered(saved, 200);
  assert.ok(!saved.text.includes("house-key"), saved.text);
  const elsewhere = gateway("https://elsewhere.example.com/v1", "other-key");
  asked.length = 0;
  answered(await mallory("PUT", "/custom-providers/house", elsewhere), 403, "forbidden");
  answered(await adminsAgent("PUT", "/custom-providers/house", elsewhere), 403, "forbidden");
  assert.deepEqual(asked, []);
  assert.deepEqual(await savedGateway("house"), ["https://models.example.com/v1"]);
  assert.equal(await built.customProviders.resolveKey("house"), "house-key");
  const listed = await admin("GET", "/custom-providers");
  answered(listed, 200);
  assert.ok(listed.text.includes("house") && !listed.text.includes("house-key"), listed.text);
  const hidden = await mallory("GET", "/custom-providers");
  answered(hidden, 403, "forbidden");
  assert.ok(!hidden.text.includes("house"), hidden.text);
});

test("an admin removes an added model provider and its key from the web screen, and a non-admin does not", async () => {
  answered(await admin("PUT", "/custom-providers/old", gateway("https://old.example.com/v1", "old-key")), 200);
  answered(await mallory("DELETE", "/custom-providers/old"), 403, "forbidden");
  assert.deepEqual(await savedGateway("old"), ["https://old.example.com/v1"]);
  assert.ok(resolveModel("custom/old/house-large"));
  answered(await admin("DELETE", "/custom-providers/old"), 200);
  assert.deepEqual(await savedGateway("old"), []);
  assert.equal(await built.customProviders.resolveKey("old"), null);
  assert.equal(resolveModel("custom/old/house-large"), undefined);
});

test("a model definition is saved from the web screen only for an admin who agrees to the paid check", async () => {
  const path = "/model-registry/house-opus";
  answered(await admin("PUT", path, definition("House Opus")), 400, "verification_consent_required");
  answered(await mallory("PUT", path, { ...definition("Mallory"), verify: true }), 403, "forbidden");
  assert.deepEqual(probed, []);
  assert.deepEqual(await registered("house-opus"), []);
  answered(await admin("PUT", path, { ...definition("House Opus"), verify: true }), 200);
  assert.deepEqual(probed, ["house-opus"]);
  assert.deepEqual(await registered("house-opus"), ["House Opus"]);
});

test("an admin deletes a model definition from the web screen, and a non-admin does not", async () => {
  const path = "/model-registry/short-lived";
  answered(await admin("PUT", path, { ...definition("Short lived"), verify: true }), 200);
  answered(await mallory("DELETE", path), 403, "forbidden");
  assert.deepEqual(await registered("short-lived"), ["Short lived"]);
  answered(await admin("DELETE", path), 200);
  assert.deepEqual(await registered("short-lived"), []);
});

test("an admin looks a model up from the web screen without adding it to the picker, and a non-admin gets nothing", async () => {
  await built.config.setWebuiModels(ORG, ["claude-sonnet-4-6"]);
  const model = { provider: "anthropic", id: BUILTIN };
  const refused = await mallory("POST", "/model-registry/lookup", model);
  answered(refused, 403, "forbidden");
  assert.equal(refused.json.spec, undefined);
  const found = await admin("POST", "/model-registry/lookup", model);
  answered(found, 200);
  assert.deepEqual([found.json.kind, found.json.spec.id], ["builtin", BUILTIN]);
  assert.deepEqual(await picker(), ["claude-sonnet-4-6"]);
});

test("a built-in model joins the web picker only for an admin who agrees to the paid check", async () => {
  await built.config.setWebuiModels(ORG, ["claude-sonnet-4-6"]);
  const path = `/model-registry/${BUILTIN}/enable`;
  answered(await admin("POST", path, { provider: "anthropic" }), 400, "bad_request");
  answered(await mallory("POST", path, { provider: "anthropic", verify: true }), 403, "forbidden");
  assert.deepEqual(probed, []);
  assert.deepEqual(await picker(), ["claude-sonnet-4-6"]);
  answered(await admin("POST", path, { provider: "anthropic", verify: true }), 200);
  assert.deepEqual(probed, [BUILTIN]);
  assert.deepEqual(await picker(), ["claude-sonnet-4-6", BUILTIN]);
});
