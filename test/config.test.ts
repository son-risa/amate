import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { resolve } from "node:path";
import {
  companySubscriptionAuth,
  baseModelProviders,
  loadConfig,
  configuredModel,
  providerKeysPresent,
  CONFIG_DEFAULTS,
} from "../src/config.ts";
import { DEFAULT_MEMORY_POLICY, parseMemoryCaptureMode, parseMemoryRecallMode } from "../src/memory/policy.ts";
import { DEFAULT_MEMORY_STRATEGY } from "../src/memory/strategy.ts";
import { existsSync, readFileSync } from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { boolEnv, numEnv } from "../src/util/env.ts";
import { withoutTenant } from "../src/tenants/context.ts";
import { enabledSandboxBackends } from "../src/sandbox/sandbox-settings.ts";

const RENDER_IMAGE = `ghcr.io/yc-software/qm/sandbox-base:${"c".repeat(40)}@sha256:${"d".repeat(64)}`;

const productionEnv = {
  NODE_ENV: "production",
  CORE_SIGNING_SECRET: "core-signing-secret-0123456789abcdef",
  SKILL_SIGNING_SECRET: "skill-signing-secret-0123456789abcdef",
  CAPABILITY_SECRET: "capabilities",
  PORTAL_IDENTITY_SECRET: "portal",
  CONNECTOR_SECRET_KEY: "connector-secret-0123456789abcdef",
  SANDBOX_BACKEND: "local",
  DATABASE_URL: "postgres://qm@localhost/qm",
  PUBLIC_PORT: "8000",
} as const;

test("production refuses to boot without the public front door port", () => {
  const { PUBLIC_PORT: _, ...withoutFrontDoor } = productionEnv;
  assert.throws(() => loadConfig(withoutFrontDoor), /PUBLIC_PORT is required in production/);
  assert.equal(loadConfig(productionEnv).publicPort, 8000);
});

test("Sprites proxy transition URLs are optional and parsed independently of the primary", () => {
  assert.equal(loadConfig({}).spritesSandbox.egressProxyAdditionalUrls, undefined);
  const config = loadConfig({
    EGRESS_PROXY_URL: "https://primary.example.com",
    SPRITES_EGRESS_PROXY_ADDITIONAL_URLS: " https://old.example.com, ,https://next.example.com ",
  });
  assert.equal(config.spritesSandbox.egressProxyUrl, "https://primary.example.com");
  assert.deepEqual(config.spritesSandbox.egressProxyAdditionalUrls, [
    "https://old.example.com",
    "https://next.example.com",
  ]);
});

test("capability compression is explicitly enabled after verifier rollout", () => {
  assert.equal(loadConfig({}).capabilityTokenCompression, false);
  assert.equal(loadConfig({ CAPABILITY_TOKEN_COMPRESSION: "0" }).capabilityTokenCompression, false);
  assert.equal(loadConfig({ CAPABILITY_TOKEN_COMPRESSION: "1" }).capabilityTokenCompression, true);
  assert.throws(() => loadConfig({ CAPABILITY_TOKEN_COMPRESSION: "invalid" }), /CAPABILITY_TOKEN_COMPRESSION/);
});

test("ORG_BRAND_* parses into a validated branding default", () => {
  assert.equal(loadConfig({}).brandingDefault, undefined);
  assert.deepEqual(
    loadConfig({ ORG_BRAND_ACCENT: "#6366f1", ORG_BRAND_MARK: "Q", ORG_BRAND_SELF_LABEL: "qm" }).brandingDefault,
    { accent: "#6366f1", mark: "Q", selfLabel: "qm" },
  );
  assert.equal(loadConfig({ ORG_BRAND_ACCENT: "#abcde" }).brandingDefault, undefined);
  assert.deepEqual(loadConfig({ ORG_BRAND_MARK: 'a"bc' }).brandingDefault, { mark: "ab" });
  assert.equal(loadConfig({ ORG_BRAND_SELF_LABEL: "x".repeat(80) }).brandingDefault?.selfLabel?.length, 40);
  assert.deepEqual(loadConfig({ ORG_BRAND_ORG_NAME: "Acme Corp" }).brandingDefault, { orgName: "Acme Corp" });
  assert.equal(loadConfig({ ORG_BRAND_ORG_NAME: "x".repeat(80) }).brandingDefault?.orgName?.length, 40);
  assert.deepEqual(loadConfig({ ORG_BRAND_SELF_LABEL: "{{straylight}}" }).brandingDefault, { selfLabel: "straylight" });
});

test("AUTH_ALLOWED_EMAILS becomes a normalized email-auth principal set", () => {
  assert.equal(loadConfig({}).emailAuthPrincipals, undefined);
  assert.deepEqual(
    loadConfig({ AUTH_ALLOWED_EMAILS: " New@Example.com,other@example.com,new@example.com " }).emailAuthPrincipals,
    ["new@example.com", "other@example.com"],
  );
});

test("deploy provider defaults to docker and rejects unknown values", () => {
  assert.equal(loadConfig({}).deployProvider, "docker");
  assert.equal(loadConfig({ DEPLOY_PROVIDER: "fly", FLY_DEPLOY_API_TOKEN: "test-token" }).deployProvider, "fly");
  assert.throws(() => loadConfig({ DEPLOY_PROVIDER: "flly" }), /DEPLOY_PROVIDER="flly" is not recognized/);
});

test("production and unauthenticated-core escape hatch are parsed once", () => {
  assert.throws(() => loadConfig({ NODE_ENV: "production" }), /missing or insecure required core secrets/);
  assert.equal(loadConfig(productionEnv).production, true);
  assert.equal(loadConfig({}).production, false);
  assert.equal(loadConfig({ ALLOW_UNAUTHENTICATED_CORE: "yes" }).allowUnauthenticatedCore, true);
  assert.throws(() => loadConfig({ ALLOW_UNAUTHENTICATED_CORE: "sometimes" }), /not a recognized boolean/);
});

test("agent security posture defaults to auto and validates named modes", () => {
  assert.equal(loadConfig({}).securityPosture, "auto");
  assert.equal(loadConfig({}).securityScreen, "off");
  assert.equal(loadConfig({}).securityScreenClassifier, "model");
  assert.equal(loadConfig({ SECURITY_SCREEN: "Observe" }).securityScreen, "observe");
  assert.equal(loadConfig({ SECURITY_SCREEN: "enforce" }).securityScreen, "enforce");
  assert.throws(() => loadConfig({ SECURITY_SCREEN: "shadow" }), /SECURITY_SCREEN="shadow" is not recognized/);
  assert.equal(loadConfig({}).securityScreenProxy, undefined);
  assert.equal(loadConfig({}).securityScreenTimeoutMs, 15_000);
  assert.equal(loadConfig({ SECURITY_SCREEN_TIMEOUT_MS: "25" }).securityScreenTimeoutMs, 25);
  assert.equal(loadConfig({ HARNESS_SECURITY_POSTURE: "Dangerous" }).securityPosture, "dangerous");
  assert.equal(loadConfig({ HARNESS_SECURITY_POSTURE: "strict" }).securityPosture, "strict");
  assert.throws(
    () => loadConfig({ HARNESS_SECURITY_POSTURE: "permissive" }),
    /HARNESS_SECURITY_POSTURE="permissive" is not recognized/,
  );
  const proxy = {
    SECURITY_SCREEN: "observe",
    SECURITY_SCREEN_CLASSIFIER: "proxy",
    SECURITY_SCREEN_PROXY_PROVIDER: "example-screen",
    SECURITY_SCREEN_PROXY_ENDPOINT: "https://screen.example.test/classify",
    SECURITY_SCREEN_PROXY_TOKEN: "test-token",
  };
  assert.throws(
    () => loadConfig({ SECURITY_SCREEN_CLASSIFIER: "proxy" }),
    /requires SECURITY_SCREEN_PROXY_PROVIDER, SECURITY_SCREEN_PROXY_ENDPOINT, and SECURITY_SCREEN_PROXY_TOKEN/,
  );
  assert.deepEqual(loadConfig(proxy).securityScreenProxy, {
    provider: "example-screen",
    endpoint: "https://screen.example.test/classify",
    token: "test-token",
  });
  for (const timeout of ["0", "-1", "1.5", "2147483648"]) {
    assert.throws(
      () => loadConfig({ SECURITY_SCREEN_TIMEOUT_MS: timeout }),
      /SECURITY_SCREEN_TIMEOUT_MS must be a positive integer/,
    );
  }
  assert.throws(
    () => loadConfig({ SECURITY_SCREEN_PROXY_PROVIDER: "example-screen" }),
    /requires SECURITY_SCREEN_CLASSIFIER=proxy/,
  );
  for (const provider of ["Bad Provider", "surface", "origin", "-leading", `${"x".repeat(64)}`]) {
    assert.throws(
      () => loadConfig({ ...proxy, SECURITY_SCREEN_PROXY_PROVIDER: provider }),
      /SECURITY_SCREEN_PROXY_PROVIDER/,
    );
  }
  for (const endpoint of [
    "http://screen.example.test/classify",
    "https://user:pass@screen.example.test/classify",
    "https://screen.example.test/classify#fragment",
    "https://screen.example.test./classify",
  ]) {
    assert.throws(
      () => loadConfig({ ...proxy, SECURITY_SCREEN_PROXY_ENDPOINT: endpoint }),
      /SECURITY_SCREEN_PROXY_ENDPOINT/,
    );
  }
});

test("QM_CORE_CONTAINER reaches the local sandbox settings", () => {
  assert.equal(loadConfig({ QM_CORE_CONTAINER: "qm-acme-core" }).localSandbox.coreContainer, "qm-acme-core");
});

test("production treats a blank DATABASE_URL as missing", () => {
  assert.throws(
    () => loadConfig({ ...productionEnv, DATABASE_URL: "   " }),
    /missing or insecure required core secrets: DATABASE_URL/,
    "a blank URL means the same thing to the guard and to the store selection",
  );
  assert.equal(loadConfig({ ...productionEnv, DATABASE_URL: " postgres://test " }).databaseUrl, "postgres://test");
});

test("sharing posture defaults to isolated and accepts only isolated or open", () => {
  assert.equal(loadConfig({}).sharingPosture, "isolated");
  assert.equal(loadConfig({ HARNESS_SHARING_POSTURE: "Open" }).sharingPosture, "open");
  assert.equal(loadConfig({ HARNESS_SHARING_POSTURE: "isolated" }).sharingPosture, "isolated");
  assert.throws(
    () => loadConfig({ HARNESS_SHARING_POSTURE: "dangerous" }),
    /HARNESS_SHARING_POSTURE="dangerous" is not recognized/,
  );
});

test("EGRESS_PROXY_URL forces every proxy-capable provider through the proxy unless exempted", () => {
  const proxied = loadConfig({ EGRESS_PROXY_URL: "https://egress.test" });
  for (const provider of [
    proxied.spritesSandbox,
    proxied.e2bSandbox,
    proxied.modalSandbox,
    proxied.smolmachinesSandbox,
    proxied.porterSandbox,
    proxied.agent37Sandbox,
    proxied.renderSandbox,
    proxied.managedAgentsSandbox,
    proxied.awsSandbox,
  ])
    assert.equal(provider.egressProxyUrl, "https://egress.test");
  const exempted = loadConfig({
    EGRESS_PROXY_URL: "https://egress.test",
    EGRESS_PROXY_EXEMPT_BACKENDS: "e2b, smolmachines, do-managed-agents",
  });
  assert.equal(exempted.e2bSandbox.egressProxyUrl, undefined);
  assert.equal(exempted.smolmachinesSandbox.egressProxyUrl, undefined);
  assert.equal(exempted.managedAgentsSandbox.egressProxyUrl, undefined);
  assert.equal(exempted.modalSandbox.egressProxyUrl, "https://egress.test");
  assert.equal(loadConfig({}).e2bSandbox.egressProxyUrl, undefined);
});

const warnings = (t: TestContext): string[] => {
  const warned: string[] = [];
  t.mock.method(console, "warn", (msg: unknown) => void warned.push(String(msg)));
  return warned;
};

test("a retired per-provider egress proxy setting stops boot only when EGRESS_PROXY_URL would leave that provider unproxied", (t) => {
  assert.throws(
    () => loadConfig({ MODAL_EGRESS_PROXY_URL: "https://egress.test" }),
    /No longer read: MODAL_EGRESS_PROXY_URL\..*Set EGRESS_PROXY_URL/,
  );
  assert.throws(
    () =>
      loadConfig({
        SMOLMACHINES_EGRESS_PROXY_URL: "https://egress.test",
        EGRESS_PROXY_URL: "https://egress.test",
        EGRESS_PROXY_EXEMPT_BACKENDS: "smolmachines",
      }),
    /No longer read: SMOLMACHINES_EGRESS_PROXY_URL\./,
  );
  assert.throws(
    () => loadConfig({ DO_AGENTS_EGRESS_PROXY_URL: "https://egress.test" }),
    /No longer read: DO_AGENTS_EGRESS_PROXY_URL\..*Set EGRESS_PROXY_URL/,
  );
  const warned = warnings(t);
  const config = loadConfig({ MODAL_EGRESS_PROXY_URL: "https://old.test", EGRESS_PROXY_URL: "https://egress.test" });
  assert.equal(config.modalSandbox.egressProxyUrl, "https://egress.test");
  assert.equal(warned.filter((w) => w.includes("No longer read: MODAL_EGRESS_PROXY_URL.")).length, 1);
});

test("a default sandbox backend left outside the egress proxy warns that it runs fail-open", (t) => {
  const warned = warnings(t);
  loadConfig({ SANDBOX_BACKEND: "e2b", E2B_API_KEY: "e2b_test" });
  loadConfig({ SANDBOX_BACKEND: "e2b", E2B_API_KEY: "e2b_test", EGRESS_PROXY_URL: "https://egress.test" });
  loadConfig({
    SANDBOX_BACKEND: "e2b",
    E2B_API_KEY: "e2b_test",
    EGRESS_PROXY_URL: "https://egress.test",
    EGRESS_PROXY_EXEMPT_BACKENDS: "e2b",
  });
  assert.equal(warned.filter((w) => w.includes("SANDBOX_BACKEND=e2b has no egress proxy")).length, 2);
});

test("boolEnv: one vocabulary for every boolean env knob", () => {
  for (const v of ["1", "true", "yes", "on", "TRUE", " On "]) assert.equal(boolEnv(v), true, v);
  for (const v of ["0", "false", "no", "off", "none", "OFF"]) assert.equal(boolEnv(v), false, v);
  for (const v of [undefined, "", "2", "enabled"]) assert.equal(boolEnv(v), undefined, String(v));
});

test("every boolean knob accepts the shared vocabulary (off means off)", () => {
  const off = loadConfig({
    SEED_SKILLS: "off",
    SURFACE_DEBUG_FOOTER: "off",
    PI_CAPTURE_REQUESTS: "off",
  });
  assert.equal(off.seedSkills, false);
  assert.equal(off.surfaceDebugFooter, false);
  assert.equal(off.captureLlmRequests, false);

  const on = loadConfig({
    SEED_SKILLS: "yes",
    SURFACE_DEBUG_FOOTER: "1",
  });
  assert.equal(on.seedSkills, true);
  assert.equal(on.surfaceDebugFooter, true);

  const unset = loadConfig({});
  assert.equal(unset.captureLlmRequests, true, "capture defaults on");
});

test("CHAT_WEB_LINKS=off keeps QM web links out of chat while the web app keeps its URL", () => {
  const web = "https://qm.example.com";
  assert.equal(loadConfig({ PUBLIC_WEB_URL: web }).chatWebUrl, web);
  const off = loadConfig({ PUBLIC_WEB_URL: web, CHAT_WEB_LINKS: "off" });
  assert.equal(off.publicWebUrl, web);
  assert.equal(off.chatWebUrl, undefined);
  assert.throws(() => loadConfig({ CHAT_WEB_LINKS: "2" }), /CHAT_WEB_LINKS="2" is not a recognized boolean/);
});

test("numEnv: empty and non-numeric values fall back instead of poisoning config with NaN", () => {
  assert.equal(numEnv(""), undefined);
  assert.equal(numEnv("abc"), undefined);
  assert.equal(numEnv("42"), 42);
  assert.equal(loadConfig({ PORT: "" }).port, CONFIG_DEFAULTS.port);
});

test("a set-but-unparseable env value refuses to boot instead of silently taking the default", () => {
  assert.throws(() => loadConfig({ WORKERS: "not-a-number" }), /WORKERS="not-a-number" is not a number/);
  assert.throws(() => loadConfig({ BUDGET_USD_PER_WINDOW: "10$" }), /BUDGET_USD_PER_WINDOW="10\$" is not a number/);
  assert.throws(
    () => loadConfig({ SURFACE_DEBUG_FOOTER: "2" }),
    /SURFACE_DEBUG_FOOTER="2" is not a recognized boolean/,
  );
  assert.throws(() => loadConfig({ SANDBOX_BACKEND: "docker" }), /SANDBOX_BACKEND="docker" is not recognized/);
  assert.equal(loadConfig({ WORKERS: "  " }).workers, CONFIG_DEFAULTS.workers);
  assert.equal(loadConfig({ SURFACE_DEBUG_FOOTER: "" }).surfaceDebugFooter, false);
});

test("Slack HTTP ingress exposes only a valid configured receiver port", () => {
  assert.equal(loadConfig({ SLACK_EVENTS_MODE: "http", SLACK_EVENTS_PORT: "8182" }).slackEventsPort, 8182);
  assert.equal(loadConfig({ SLACK_EVENTS_MODE: "socket", SLACK_EVENTS_PORT: "8182" }).slackEventsPort, undefined);
  assert.throws(
    () => loadConfig({ SLACK_EVENTS_MODE: "http", SLACK_EVENTS_PORT: "70000" }),
    /SLACK_EVENTS_PORT must be an integer from 1 through 65535/,
  );
});

test("sandbox backend is parsed once before production backend guards", () => {
  assert.equal(loadConfig({ SANDBOX_BACKEND: " aws " }).sandboxBackend, "aws");
  assert.throws(
    () => loadConfig({ ...productionEnv, SANDBOX_BACKEND: "bogus" }),
    /SANDBOX_BACKEND="bogus" is not recognized/,
  );
});

for (const primary of ["render", "local"] as const) {
  test(`production requires durable Render recovery when the primary backend is ${primary}`, () => {
    const env = {
      ...productionEnv,
      SANDBOX_BACKEND: primary,
      RENDER_API_KEY: "test-key",
      RENDER_WORKSPACE_ID: "tea-test",
      RENDER_SANDBOX_IMAGE: RENDER_IMAGE,
    };
    for (const database of [undefined, "", "  "])
      assert.throws(() => loadConfig({ ...env, DATABASE_URL: database }), /required core secrets: DATABASE_URL/);
    const config = loadConfig({ ...env, DATABASE_URL: "postgres://qm@localhost/qm" });
    assert.ok(enabledSandboxBackends(config).includes("render"));
    assert.equal(config.databaseUrl, "postgres://qm@localhost/qm");
    assert.ok(enabledSandboxBackends(loadConfig({ ...env, NODE_ENV: "development" })).includes("render"));
  });

  test(`Render timeout limits apply when the primary backend is ${primary}`, () => {
    const env = {
      SANDBOX_BACKEND: primary,
      RENDER_API_KEY: "test-key",
      RENDER_WORKSPACE_ID: "tea-test",
      RENDER_SANDBOX_IMAGE: RENDER_IMAGE,
    };
    for (const timeout of ["86340", "86400"])
      assert.throws(() => loadConfig({ ...env, SANDBOX_TIMEOUT_SEC: timeout }), /SANDBOX_TIMEOUT_SEC must stay/);
    assert.equal(loadConfig({ ...env, SANDBOX_TIMEOUT_SEC: "86339" }).renderSandbox.defaultTimeoutSec, 86339);
  });
}

test("Render guards do not limit an unconfigured sandbox backend", () => {
  assert.equal(loadConfig({ ...productionEnv, SANDBOX_TIMEOUT_SEC: "86400" }).sandboxBackend, "local");
});

test("production refuses to boot without Postgres", () => {
  const { DATABASE_URL: _databaseUrl, ...noDatabase } = productionEnv;
  assert.throws(
    () => loadConfig(noDatabase),
    /missing or insecure required core secrets: DATABASE_URL \(.*resident disk\)/,
  );
  assert.doesNotThrow(() => loadConfig(productionEnv));
  assert.doesNotThrow(
    () => loadConfig({ SANDBOX_BACKEND: "local" }),
    "a single-process dev instance needs no durable store",
  );
});

test("production refuses missing, placeholder, or weak signing keys", () => {
  assert.throws(
    () => loadConfig({ NODE_ENV: "production" }),
    /CAPABILITY_SECRET, CONNECTOR_SECRET_KEY, CORE_SIGNING_SECRET, PORTAL_IDENTITY_SECRET, SKILL_SIGNING_SECRET/,
  );
  assert.throws(
    () => loadConfig({ ...productionEnv, CORE_SIGNING_SECRET: "short" }),
    /core secrets: CORE_SIGNING_SECRET$/,
  );
  assert.throws(
    () => loadConfig({ ...productionEnv, CONNECTOR_SECRET_KEY: "short" }),
    /core secrets: CONNECTOR_SECRET_KEY$/,
  );
  assert.throws(
    () => loadConfig({ ...productionEnv, CAPABILITY_SECRET: "replace-me" }),
    /core secrets: CAPABILITY_SECRET$/,
  );
});

test("turn wall clock config drives run bounds only when capped", () => {
  const uncapped = loadConfig({});
  assert.equal(uncapped.turnWallClockMs, 0);
  assert.equal(uncapped.runMaxAgeMs, 24 * 60 * 60_000);
  assert.equal(uncapped.runWaitMs, uncapped.runMaxAgeMs + 60_000);
  const capped = loadConfig({ TURN_WALL_CLOCK_SEC: "120" });
  assert.equal(capped.turnWallClockMs, 120_000);
  assert.equal(capped.runMaxAgeMs, 240_000);
  assert.equal(capped.runWaitMs, 180_000);
  const explicit = loadConfig({ TURN_WALL_CLOCK_SEC: "120", RUN_MAX_AGE_MS: "999999" });
  assert.equal(explicit.runMaxAgeMs, 999_999);
});

test("APPROVAL_SUMMARY_TIMEOUT_MS overrides the approval-summary deadline; unset uses the 6s default", () => {
  assert.equal(loadConfig({ APPROVAL_SUMMARY_TIMEOUT_MS: "9000" }).approvalSummaryTimeoutMs, 9000);
  assert.equal(loadConfig({}).approvalSummaryTimeoutMs, 6_000);
});

test("deploy proxy dial timeout is parsed once from config", () => {
  assert.equal(loadConfig({ DEPLOY_DIAL_TIMEOUT_MS: "1234" }).deployDialTimeoutMs, 1234);
  assert.throws(() => loadConfig({ DEPLOY_DIAL_TIMEOUT_MS: "soon" }), /DEPLOY_DIAL_TIMEOUT_MS="soon" is not a number/);
});

test("PUBLIC_API_URL is not treated as the human-facing web URL", () => {
  const apiOnly = loadConfig({ PUBLIC_API_URL: "https://agent-api.example" });
  assert.equal(apiOnly.apiBaseUrl, "https://agent-api.example");
  assert.equal(apiOnly.publicUrl, "https://agent-api.example");
  assert.equal(apiOnly.publicWebUrl, undefined);

  const disabledWeb = loadConfig({ PUBLIC_API_URL: "https://agent-api.example", PUBLIC_WEB_URL: "" });
  assert.equal(disabledWeb.apiBaseUrl, "https://agent-api.example");
  assert.equal(disabledWeb.publicUrl, "https://agent-api.example");
  assert.equal(disabledWeb.publicWebUrl, undefined);

  const web = loadConfig({ PUBLIC_API_URL: "https://agent-api.example", PUBLIC_WEB_URL: "https://portal.example" });
  assert.equal(web.apiBaseUrl, "https://agent-api.example");
  assert.equal(web.publicUrl, "https://portal.example");
  assert.equal(web.publicWebUrl, "https://portal.example");
});

test("plugin skill directories can be overridden or disabled", () => {
  assert.deepEqual(loadConfig({ PLUGIN_SKILLS_DIRS: "plugins/onboarding/skills, custom/skills" }).pluginSkillDirs, [
    resolve("plugins/onboarding/skills"),
    resolve("custom/skills"),
  ]);
  assert.deepEqual(loadConfig({ PLUGIN_SKILLS_DIRS: "0" }).pluginSkillDirs, []);
  assert.deepEqual(loadConfig({}).pluginSkillDirs, [resolve("plugins/onboarding/skills")]);
});

test("the server can boot before an admin configures a model provider", () => {
  assert.doesNotThrow(() => loadConfig({}));
  assert.doesNotThrow(() => loadConfig({ ANTHROPIC_API_KEY: "sk-ant" }));
  assert.doesNotThrow(() => loadConfig(productionEnv));
  assert.doesNotThrow(() => loadConfig({ ...productionEnv, ANTHROPIC_API_KEY: "sk-ant" }));
});

test("SUPERSERVE_CONFIG_GENERATION accepts only nonnegative safe integers", () => {
  for (const value of ["9007199254740993", "-1", "0.5", "NaN", "Infinity"]) {
    assert.throws(() => loadConfig({ SUPERSERVE_CONFIG_GENERATION: value }), /SUPERSERVE_CONFIG_GENERATION/, value);
  }
  for (const value of [undefined, "", "  "]) {
    assert.equal(loadConfig({ SUPERSERVE_CONFIG_GENERATION: value }).superserveSandbox.configGeneration, undefined);
  }
  for (const value of ["0", "7", " 42 ", String(Number.MAX_SAFE_INTEGER)]) {
    assert.equal(loadConfig({ SUPERSERVE_CONFIG_GENERATION: value }).superserveSandbox.configGeneration, Number(value));
  }
});

test("SANDBOX_BACKEND: unset defaults to local (dev only); the retired secondary variable is tolerated", () => {
  assert.equal(loadConfig({}).sandboxBackend, "local");
  assert.throws(
    () => loadConfig({ ...productionEnv, SANDBOX_BACKEND: undefined }),
    /SANDBOX_BACKEND must be set explicitly in production/,
  );
  assert.throws(() => loadConfig({ SANDBOX_BACKEND: "sprites" }), /SPRITES_TOKEN/);
  assert.throws(() => loadConfig({ SANDBOX_BACKEND: "agent37" }), /AGENT37_API_KEY/);
  assert.equal(loadConfig({ SANDBOX_BACKEND: "agent37", AGENT37_API_KEY: "sk_live_k" }).sandboxBackend, "agent37");
  assert.throws(() => loadConfig({ SANDBOX_BACKEND: "superserve" }), /SUPERSERVE_API_KEY/);
  assert.throws(
    () => loadConfig({ SANDBOX_BACKEND: "superserve", SUPERSERVE_API_KEY: "ss_live_k" }),
    /SUPERSERVE_TEMPLATE/,
  );
  assert.throws(
    () => loadConfig({ SANDBOX_BACKEND: " superserve ", SUPERSERVE_API_KEY: "ss_live_k" }),
    /SUPERSERVE_TEMPLATE/,
  );
  assert.throws(
    () => loadConfig({ SANDBOX_BACKEND: " superserve ", SUPERSERVE_TEMPLATE: "qm-agent-1.0.0" }),
    /SUPERSERVE_API_KEY/,
  );
  assert.equal(
    loadConfig({
      SANDBOX_BACKEND: "superserve",
      SUPERSERVE_TEMPLATE: "qm-agent-1.0.0",
      SUPERSERVE_API_KEY: "ss_live_k",
    }).sandboxBackend,
    "superserve",
  );
  assert.doesNotThrow(
    () =>
      loadConfig({
        SANDBOX_BACKEND: "superserve",
        SUPERSERVE_TEMPLATE: "qm-agent-1.0.0",
        SUPERSERVE_API_KEY: "ss_live_k",
      }),
    "a single-process dev instance needs no durable store",
  );
  assert.ok(
    !enabledSandboxBackends(loadConfig({ SANDBOX_BACKEND: "local", SUPERSERVE_API_KEY: "ss_live_k" })).includes(
      "superserve",
    ),
    "a stray key without a template must not enable the secondary backend",
  );
  assert.doesNotThrow(
    () =>
      loadConfig({
        SANDBOX_BACKEND: "local",
        SANDBOX_SCOPE_BACKENDS: '{"channel":"superserve"}',
        SUPERSERVE_API_KEY: "ss_live_k",
      }),
    "upgrade-only provider settings do not require live credentials or templates",
  );
  assert.doesNotThrow(() =>
    loadConfig({
      SANDBOX_BACKEND: "local",
      SANDBOX_SCOPE_BACKENDS: '{"channel":"superserve"}',
      SUPERSERVE_TEMPLATE: "qm-agent-1.0.0",
      SUPERSERVE_API_KEY: "ss_live_k",
    }),
  );
  assert.ok(
    enabledSandboxBackends(
      loadConfig({ SANDBOX_BACKEND: "local", SUPERSERVE_API_KEY: "ss_live_k", SUPERSERVE_TEMPLATE: "qm-agent-1.0.0" }),
    ).includes("superserve"),
  );
  assert.ok(
    !enabledSandboxBackends(
      loadConfig({ SANDBOX_BACKEND: "local", SUPERSERVE_API_KEY: "ss_live_k", SUPERSERVE_TEMPLATE: "   " }),
    ).includes("superserve"),
    "a blank template must not enable the secondary backend",
  );
  assert.equal(
    loadConfig({
      SANDBOX_BACKEND: "superserve",
      SUPERSERVE_TEMPLATE: " qm-agent-1.0.0 ",
      SUPERSERVE_API_KEY: "ss_live_k",
    }).superserveSandbox?.template,
    "qm-agent-1.0.0",
  );
});

test("maxClaims defaults from CONFIG_DEFAULTS and MAX_CLAIMS overrides", () => {
  assert.equal(loadConfig({}).maxClaims, CONFIG_DEFAULTS.maxClaims);
  assert.equal(loadConfig({ MAX_CLAIMS: "5" }).maxClaims, 5);
  assert.throws(() => loadConfig({ MAX_CLAIMS: "lots" }), /MAX_CLAIMS="lots" is not a number/);
});

test("MODEL_PROVIDER declares the vendor that bills the base model", () => {
  assert.equal(loadConfig({}).modelProvider, undefined);
  assert.equal(loadConfig({ MODEL_PROVIDER: " openrouter ", OPENROUTER_API_KEY: "k" }).modelProvider, "openrouter");
  assert.throws(() => loadConfig({ MODEL_PROVIDER: "bedrock" }), /MODEL_PROVIDER.*not recognized/);
});

test("MODEL_PROVIDER loads at boot before any tenant is bound", () => {
  for (const [provider, key] of [
    ["anthropic", "ANTHROPIC_API_KEY"],
    ["openai", "OPENAI_API_KEY"],
    ["openrouter", "OPENROUTER_API_KEY"],
  ] as const) {
    assert.equal(withoutTenant(() => loadConfig({ MODEL_PROVIDER: provider, [key]: "k" })).modelProvider, provider);
  }
});

test("baseModelProviders constrains the base model only when a provider is declared", () => {
  assert.deepEqual(
    baseModelProviders(loadConfig({ MODEL_PROVIDER: "openrouter", OPENROUTER_API_KEY: "k", ANTHROPIC_API_KEY: "k" })),
    { anthropic: false, openai: false, openrouter: true },
    "the declaration outranks a stray key from another vendor",
  );
  assert.equal(
    baseModelProviders(loadConfig({ OPENROUTER_API_KEY: "k" })),
    undefined,
    "with no declaration the shipped default stands, so upgrading never moves a deployment's model or its billing",
  );
});

test("DEFAULT_LANGUAGE names a catalog, in any of the shapes an operator writes it", () => {
  for (const written of ["ja", "ja-JP", "ja_JP", "JA", " ja "]) {
    assert.equal(loadConfig({ DEFAULT_LANGUAGE: written }).defaultLanguage, "ja", written);
  }
  assert.equal(loadConfig({}).defaultLanguage, undefined);
  assert.equal(loadConfig({ DEFAULT_LANGUAGE: "  " }).defaultLanguage, undefined);
  assert.equal(loadConfig({ DEFAULT_LANGUAGE: "en" }).defaultLanguage, "en");
});

test("DEFAULT_LANGUAGE with no catalog stops the boot instead of quietly serving English", () => {
  for (const written of ["jp", "japanese", "xx", "ja JP"]) {
    assert.throws(
      () => loadConfig({ DEFAULT_LANGUAGE: written }),
      /DEFAULT_LANGUAGE=.* has no catalog/,
      `${written} would have booted clean and served English`,
    );
  }
});

test("whitespace around SANDBOX_BACKEND does not silently disarm the sprites egress guard", () => {
  const sprites = { ...productionEnv, SANDBOX_BACKEND: "sprites", SPRITES_TOKEN: "sprites-token-0123456789abcdef" };
  const warnings: string[] = [];
  const original = console.warn;
  console.warn = (msg: unknown) => void warnings.push(String(msg));
  try {
    for (const raw of ["sprites", "sprites\n", "  sprites  "])
      assert.equal(
        loadConfig({ ...sprites, SANDBOX_BACKEND: raw }).sandboxBackend,
        "sprites",
        `${JSON.stringify(raw)} resolves to sprites`,
      );
  } finally {
    console.warn = original;
  }
  assert.equal(
    warnings.filter((w) => w.includes("SANDBOX_BACKEND=sprites has no egress proxy")).length,
    3,
    "every spelling that resolves to sprites also warns about the egress proxy",
  );
});

const NORMALIZED_READ = /trimmedOrUndefined\(\s*(?:process\.)?env\s*\.\s*NODE_ENV\s*,?\s*\)/g;

const VENDORED_BROWSER_BUNDLES = "src/deploy/vendor/";

function coreSourcesNamingNodeEnv(): string[] {
  const root = resolve(import.meta.dirname, "..");
  const listed = execFileSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard", "--", "src"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\0")
    .filter(
      (name) =>
        /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(name) &&
        !name.startsWith(VENDORED_BROWSER_BUNDLES) &&
        existsSync(resolve(root, name)) &&
        readFileSync(resolve(root, name), "utf8").includes("NODE_ENV"),
    );
  for (const required of ["src/config.ts", "src/deployment/secret-schema.ts", "src/egress-authz-main.ts"]) {
    assert.ok(listed.includes(required), `${required} fell out of the list this test walks`);
  }
  return listed;
}

test("every NODE_ENV read under src/ is normalized, so no guard can fall out of step", () => {
  const root = resolve(import.meta.dirname, "..");
  for (const name of coreSourcesNamingNodeEnv()) {
    const source = readFileSync(resolve(root, name), "utf8");
    const raw = source
      .replaceAll(NORMALIZED_READ, "")
      .split("\n")
      .map((line, index) => [index + 1, line] as const)
      .filter(([, line]) => line.includes("NODE_ENV"));
    assert.deepEqual(
      raw,
      [],
      `${name}: a read of NODE_ENV must go through trimmedOrUndefined(env.NODE_ENV), or it drifts from the others the first time a value carries whitespace. This gate reads text, not syntax, so a comment or a message that merely spells the name fails it too — the only exemption is ${VENDORED_BROWSER_BUNDLES}, third-party browser code served as-is that never reads this process's environment; reword the prose so the name is not spelled`,
    );
  }
});

test("a byte-store name the config does not know is refused, never quietly answered with the local disk", () => {
  const answers: Array<[string, "s3" | "local" | "throws"]> = [
    ["s3", "s3"],
    ["s3\n", "s3"],
    [" s3 ", "s3"],
    ["local", "local"],
    ["local\n", "local"],
    ["", "local"],
    [" ", "local"],
    ["S3", "throws"],
    ["Local", "throws"],
    ["aws", "throws"],
    ["bogus", "throws"],
  ];
  for (const key of ["SNAPSHOT_STORE", "TRANSFER_STORE"] as const) {
    const field = key === "SNAPSHOT_STORE" ? "snapshotStore" : "transferStore";
    for (const [spelling, answer] of answers) {
      const env = { ...productionEnv, DATABASE_URL: "postgres://u:p@h/db", S3_BUCKET: "acme", [key]: spelling };
      if (answer === "throws") {
        assert.throws(
          () => loadConfig(env),
          /is not recognized/,
          `${key}=${JSON.stringify(spelling)} fell through to the container's local disk, which a deploy wipes`,
        );
        continue;
      }
      assert.equal(loadConfig(env)[field], answer, `${key}=${JSON.stringify(spelling)}`);
    }
  }
});

test("an s3 byte store without a bucket is refused, never quietly answered with the local disk", () => {
  const durable = { ...productionEnv, DATABASE_URL: "postgres://u:p@h/db" };
  for (const key of ["SNAPSHOT_STORE", "TRANSFER_STORE"] as const) {
    for (const bucket of [undefined, "", " ", "\n"]) {
      assert.throws(
        () => loadConfig({ ...durable, [key]: "s3", ...(bucket === undefined ? {} : { S3_BUCKET: bucket }) }),
        /needs S3_BUCKET/,
        `${key}=s3 with S3_BUCKET=${JSON.stringify(bucket)} wrote to the container disk instead`,
      );
    }
    assert.equal(
      loadConfig({ ...durable, [key]: "s3", S3_BUCKET: "acme" })[
        key === "SNAPSHOT_STORE" ? "snapshotStore" : "transferStore"
      ],
      "s3",
    );
  }
  assert.equal(loadConfig({ ...durable, SNAPSHOT_STORE: "s3", S3_BUCKET: " acme\n" }).s3Bucket, "acme");
  assert.equal(loadConfig({ ...durable, S3_REGION: " ap-northeast-1 " }).s3Region, "ap-northeast-1");
  assert.equal(loadConfig({ ...durable, S3_PREFIX: "p/\n" }).s3Prefix, "p/");
});

test("every S3 identifier is read past the whitespace a secret store adds", () => {
  const durable = { ...productionEnv, DATABASE_URL: "postgres://u:p@h/db" };
  for (const [key, field] of [
    ["S3_BUCKET", "s3Bucket"],
    ["S3_REGION", "s3Region"],
    ["S3_PREFIX", "s3Prefix"],
  ] as const) {
    assert.equal(loadConfig({ ...durable, [key]: " value\n" })[field], "value", key);
    assert.equal(loadConfig({ ...durable, [key]: "  " })[field], undefined, `${key} holding only whitespace`);
  }
  for (const key of ["AWS_SANDBOX_S3_BUCKET", "AWS_SANDBOX_S3_PREFIX"] as const) {
    const field = key === "AWS_SANDBOX_S3_BUCKET" ? "s3Bucket" : "s3Prefix";
    assert.equal(
      loadConfig({ ...durable, [key]: " value\n" }).awsSandbox[field],
      "value",
      `${key} — the same identifier, the same secret store`,
    );
    assert.equal(loadConfig({ ...durable, [key]: "  " }).awsSandbox[field], undefined, `${key} holding whitespace`);
  }
});

test("the portal-identity requirement reads every spelling boolEnvStrict names, and refuses the rest", () => {
  const durable = { ...productionEnv, DATABASE_URL: "postgres://u:p@h/db" };
  for (const spelling of ["1", "true", "TRUE", "yes", "on"]) {
    assert.equal(
      loadConfig({ ...durable, REQUIRE_SIGNED_PORTAL_IDENTITY: spelling }).requireSignedPortalIdentity,
      true,
      `REQUIRE_SIGNED_PORTAL_IDENTITY=${JSON.stringify(spelling)} left portal identity unenforced`,
    );
  }
  for (const spelling of ["0", "false", "no", "off"]) {
    assert.equal(
      loadConfig({ ...durable, REQUIRE_SIGNED_PORTAL_IDENTITY: spelling }).requireSignedPortalIdentity,
      false,
    );
  }
  assert.throws(
    () => loadConfig({ ...durable, REQUIRE_SIGNED_PORTAL_IDENTITY: "bogus" }),
    /REQUIRE_SIGNED_PORTAL_IDENTITY/,
  );
  assert.equal(loadConfig(durable).requireSignedPortalIdentity, false, "unset stays off");
});

test("a memory switch the operator set is read past whitespace, and an unknown spelling is refused", () => {
  const durable = { ...productionEnv, DATABASE_URL: "postgres://u:p@h/db" };
  const answers: Array<[string, string, string | "throws"]> = [
    ["MEMORY_CAPTURE", "off", "off"],
    ["MEMORY_CAPTURE", "off\n", "off"],
    ["MEMORY_CAPTURE", " off ", "off"],
    ["MEMORY_CAPTURE", "writable", "writable"],
    ["MEMORY_CAPTURE", "OFF", "throws"],
    ["MEMORY_CAPTURE", "none", "throws"],
    ["MEMORY_RECALL", "off", "off"],
    ["MEMORY_RECALL", "off\n", "off"],
    ["MEMORY_RECALL", "writable", "writable"],
    ["MEMORY_RECALL", "visible", "visible"],
    ["MEMORY_RECALL", "OFF", "throws"],
    ["MEMORY_STRATEGY", "agent-only", "agent-only"],
    ["MEMORY_STRATEGY", "agent-only\n", "agent-only"],
    ["MEMORY_STRATEGY", "scratch-promote", "throws"],
    ["MEMORY_STRATEGY", "per-turn", "per-turn"],
    ["MEMORY_STRATEGY", "off", "throws"],
    ["MEMORY_STRATEGY", "Agent-Only", "throws"],
    ["MEMORY_STRATEGY", "bogus", "throws"],
  ];
  const field = {
    MEMORY_CAPTURE: "memoryCapture",
    MEMORY_RECALL: "memoryRecall",
    MEMORY_STRATEGY: "memoryStrategy",
  } as const;
  for (const [key, spelling, answer] of answers) {
    const env = { ...durable, [key]: spelling };
    if (answer === "throws") {
      assert.throws(
        () => loadConfig(env),
        /is not recognized/,
        `${key}=${JSON.stringify(spelling)} kept the permissive default — agent-only is the only strategy that saves nothing`,
      );
      continue;
    }
    assert.equal(loadConfig(env)[field[key as keyof typeof field]], answer, `${key}=${JSON.stringify(spelling)}`);
  }
  const unset = loadConfig(durable);
  assert.equal(unset.memoryCapture, "writable");
  assert.equal(unset.memoryRecall, "visible");
  assert.equal(unset.memoryStrategy, "per-turn");
});

test("whitespace around NODE_ENV does not silently switch production off", () => {
  for (const raw of ["production", "production\n", "  production  "]) {
    assert.throws(
      () => loadConfig({ NODE_ENV: raw }),
      /missing or insecure required core secrets/,
      `${JSON.stringify(raw)} still demands the production secrets`,
    );
    assert.equal(loadConfig({ ...productionEnv, NODE_ENV: raw }).production, true);
  }
});

test("the memory defaults come from upstream, so a default it moves is not silently frozen here", () => {
  const unset = loadConfig({});
  assert.equal(unset.memoryRecall, DEFAULT_MEMORY_POLICY.recall);
  assert.equal(unset.memoryCapture, DEFAULT_MEMORY_POLICY.capture);
  assert.equal(unset.memoryStrategy, DEFAULT_MEMORY_STRATEGY);
});

test("every memory value this config accepts still means itself upstream, so a moved default fails here and not in production", () => {
  for (const spelling of ["off", "writable", "visible"] as const) {
    assert.equal(
      parseMemoryRecallMode(spelling),
      spelling,
      `upstream no longer answers MEMORY_RECALL=${spelling} with itself — it moved a default, and this fork would hand the operator a mode they did not ask for`,
    );
    assert.equal(loadConfig({ MEMORY_RECALL: ` ${spelling}\n` }).memoryRecall, spelling);
  }
  for (const spelling of ["off", "writable"] as const) {
    assert.equal(
      parseMemoryCaptureMode(spelling),
      spelling,
      `upstream no longer answers MEMORY_CAPTURE=${spelling} with itself — it moved a default, and this fork would keep capturing when told not to`,
    );
    assert.equal(loadConfig({ MEMORY_CAPTURE: ` ${spelling}\n` }).memoryCapture, spelling);
  }
  assert.equal(parseMemoryRecallMode("bogus"), DEFAULT_MEMORY_POLICY.recall);
  assert.equal(parseMemoryCaptureMode("bogus"), DEFAULT_MEMORY_POLICY.capture);
});

test("an env set to nothing falls back to the default, because ?? does not catch the empty string", () => {
  const durable = { ...productionEnv, DATABASE_URL: "postgres://u:p@h/db" };
  for (const blank of ["", " ", "\n", "\t"]) {
    assert.equal(
      loadConfig({ ...durable, ORG_ID: blank }).orgId,
      loadConfig(durable).orgId,
      `ORG_ID=${JSON.stringify(blank)} did not fall back to the same default an unset ORG_ID gets`,
    );
    assert.equal(
      loadConfig({ ...durable, DATA_DIR: blank }).dataDir,
      resolve("./data"),
      `DATA_DIR=${JSON.stringify(blank)} resolved to the process cwd`,
    );
    assert.equal(
      loadConfig({ ...durable, SKILLS_SEED_DIR: blank }).skillsSeedDir,
      resolve("./skills-seed"),
      `SKILLS_SEED_DIR=${JSON.stringify(blank)}`,
    );
    const dev = { CORE_SIGNING_SECRET: durable.CORE_SIGNING_SECRET };
    assert.equal(
      loadConfig({ ...dev, CAPABILITY_SECRET: blank }).capabilitySecret,
      dev.CORE_SIGNING_SECRET,
      `CAPABILITY_SECRET=${JSON.stringify(blank)} dropped the documented fallback to CORE_SIGNING_SECRET`,
    );
    assert.equal(
      loadConfig({ ...dev, PORTAL_IDENTITY_SECRET: blank }).portalIdentitySecret,
      dev.CORE_SIGNING_SECRET,
      `PORTAL_IDENTITY_SECRET=${JSON.stringify(blank)} dropped the documented fallback`,
    );
    assert.equal(loadConfig({ ...durable, DEPLOY_PROVIDER: blank }).deployProvider, "docker");
  }
});

test("the signing secret this config hands out is byte-identical to the one the plugins sign with", () => {
  const padded = "  core-signing-secret-0123456789abcdef\n";
  const probe = `
    process.env.CORE_SIGNING_SECRET = ${JSON.stringify(padded)};
    const m = await import("./plugins/chassis/src/env.ts");
    process.stdout.write(JSON.stringify([m.CORE_SIGNING_SECRET, m.PORTAL_IDENTITY_SECRET]));
  `;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", probe], {
    cwd: resolve(import.meta.dirname, ".."),
    env: { ...process.env, NODE_ENV: "test", CORE_SIGNING_SECRET: padded },
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(r.signal, null, "the probe was killed, so its answer says nothing");
  assert.equal(r.status, 0, r.stderr);
  const [chassisSigning, chassisPortal] = JSON.parse(r.stdout) as [string, string];
  const core = loadConfig({ CORE_SIGNING_SECRET: padded });
  assert.equal(
    core.signingSecret,
    chassisSigning,
    "core and the plugins derive different keys from the same CORE_SIGNING_SECRET — portal signs with one and core verifies with the other, so every request that needs an actor answers 401",
  );
  assert.equal(
    core.portalIdentitySecret,
    chassisPortal,
    "core and the plugins derive different portal-identity keys — mintPortalIdentity and verifyPortalIdentity would not agree",
  );
});
test("DEPLOY_PROVIDER=porter selects the Porter deploy provider and reads its env", () => {
  const config = loadConfig({
    DEPLOY_PROVIDER: "porter",
    PORTER_DEPLOY_PROJECT_ID: "7",
    PORTER_DEPLOY_CLUSTER_ID: "9",
    PORTER_DEPLOY_API_TOKEN: "tok",
    PORTER_DEPLOY_APPS_DOMAIN: "apps.example.com",
    PORTER_DEPLOY_RUNNER_IMAGE: "ghcr.io/x/runner:1",
    PORTER_DEPLOY_VISIBILITY: "private",
    PORTER_DEPLOY_TTL_SEC: "3600",
  });
  assert.equal(config.deployProvider, "porter");
  assert.deepEqual(config.porterDeploy, {
    token: "tok",
    baseUrl: "https://dashboard.porter.run/api/v2/alpha/projects/7/clusters/9",
    runnerImage: "ghcr.io/x/runner:1",
    appsDomain: "apps.example.com",
    visibility: "private",
    ttlSec: 3600,
  });
});

test("DEPLOY_PROVIDER=e2b selects E2B publishing and needs the E2B key", () => {
  assert.equal(loadConfig({ DEPLOY_PROVIDER: "e2b", E2B_API_KEY: "e2b-key" }).deployProvider, "e2b");
  assert.throws(() => loadConfig({ DEPLOY_PROVIDER: "e2b" }), /missing or insecure required core secrets: E2B_API_KEY/);
});

test("the deploy runner image falls back to the sandbox image", () => {
  const config = loadConfig({
    DEPLOY_PROVIDER: "porter",
    PORTER_DEPLOY_PROJECT_ID: "7",
    PORTER_DEPLOY_CLUSTER_ID: "9",
    PORTER_DEPLOY_API_TOKEN: "tok",
    PORTER_DEPLOY_APPS_DOMAIN: "apps.example.com",
    PORTER_SANDBOX_IMAGE: "localhost:5000/qm-sandbox:latest",
  });
  assert.equal(config.porterDeploy.runnerImage, "localhost:5000/qm-sandbox:latest");
});

test("an apps domain holding only whitespace behaves exactly like an unset one, in the warning and in what is stored", () => {
  const porter = {
    DEPLOY_PROVIDER: "porter",
    PORTER_DEPLOY_PROJECT_ID: "7",
    PORTER_DEPLOY_CLUSTER_ID: "9",
    PORTER_DEPLOY_API_TOKEN: "tok",
  };
  const seen = (env: Record<string, string>) => {
    const warnings: string[] = [];
    const original = console.warn;
    console.warn = (msg: unknown) => void warnings.push(String(msg));
    try {
      const config = loadConfig({ ...porter, ...env });
      return { stored: config.deployAppsDomain, warned: warnings.some((w) => w.includes("without an apps domain")) };
    } finally {
      console.warn = original;
    }
  };
  const unset = seen({});
  assert.deepEqual(unset, { stored: undefined, warned: true });
  const gate = { AWS_DEPLOY_GATE_SECRET: "0123456789abcdef0123456789abcdef" };
  for (const key of ["PORTER_DEPLOY_APPS_DOMAIN", "AWS_DEPLOY_APPS_DOMAIN", "DEPLOY_APPS_DOMAIN"]) {
    assert.equal(seen({ [key]: "apps.example.com", ...gate }).stored, "apps.example.com", `${key} set`);
    assert.deepEqual(seen({ [key]: "  " }), unset, `${key} holding only whitespace, and no gate secret to go with it`);
  }
  assert.equal(loadConfig({ AWS_DEPLOY_APPS_DOMAIN: "  " }).deployAppsDomain, undefined);
});

test("DEPLOY_PROVIDER=porter refuses to boot without a cluster and tolerates a missing apps domain", () => {
  assert.throws(
    () =>
      loadConfig({
        DEPLOY_PROVIDER: "porter",
        PORTER_DEPLOY_API_TOKEN: "tok",
        PORTER_DEPLOY_APPS_DOMAIN: "apps.example.com",
      }),
    /PORTER_DEPLOY_PROJECT_ID/,
  );
  assert.equal(
    loadConfig({
      DEPLOY_PROVIDER: "porter",
      PORTER_DEPLOY_API_TOKEN: "tok",
      PORTER_DEPLOY_PROJECT_ID: "7",
      PORTER_DEPLOY_CLUSTER_ID: "9",
    }).porterDeploy.appsDomain,
    undefined,
  );
  assert.throws(
    () =>
      loadConfig({
        DEPLOY_PROVIDER: "porter",
        PORTER_DEPLOY_API_TOKEN: "tok",
        PORTER_DEPLOY_PROJECT_ID: "7",
        PORTER_DEPLOY_CLUSTER_ID: "9",
        PORTER_DEPLOY_APPS_DOMAIN: "a.b",
        PORTER_DEPLOY_VISIBILITY: "hidden",
      }),
    /PORTER_DEPLOY_VISIBILITY/,
  );
});

test("PORTER_DEPLOY_VISIBILITY=internal is accepted and refuses an apps domain", () => {
  const cluster = {
    DEPLOY_PROVIDER: "porter",
    PORTER_DEPLOY_API_TOKEN: "tok",
    PORTER_DEPLOY_PROJECT_ID: "7",
    PORTER_DEPLOY_CLUSTER_ID: "9",
    PORTER_DEPLOY_VISIBILITY: "internal",
  };
  assert.equal(loadConfig(cluster).porterDeploy.visibility, "internal");
  assert.throws(
    () => loadConfig({ ...cluster, PORTER_DEPLOY_APPS_DOMAIN: "apps.example.com" }),
    /PORTER_DEPLOY_APPS_DOMAIN/,
  );
});

test("SANDBOX_BACKEND=porter locates the API and shares the deploy provider's token", () => {
  assert.throws(
    () => loadConfig({ SANDBOX_BACKEND: "porter", PORTER_DEPLOY_API_TOKEN: "tok" }),
    /PORTER_DEPLOY_PROJECT_ID/,
  );
  const inCluster = loadConfig({
    SANDBOX_BACKEND: "porter",
    DEPLOY_PROVIDER: "porter",
    PORTER_DEPLOY_API_TOKEN: "tok",
    PORTER_CLUSTER_ID: "3",
    PORTER_SANDBOX_TTL_SEC: "120",
  });
  assert.equal(inCluster.porterSandbox.token, "tok");
  assert.equal(inCluster.porterSandbox.ttlSec, 120);
  assert.equal(inCluster.porterDeploy.token, "tok");
});

test("DEPLOY_APPS_DOMAIN is the one-var apps setup: it feeds the gate and defaults every provider's domain", () => {
  const config = loadConfig({
    DEPLOY_PROVIDER: "porter",
    PORTER_DEPLOY_API_TOKEN: "tok",
    PORTER_DEPLOY_PROJECT_ID: "7",
    PORTER_DEPLOY_CLUSTER_ID: "9",
    DEPLOY_APPS_DOMAIN: "apps.example.com",
    AWS_DEPLOY_GATE_SECRET: "0123456789abcdef0123456789abcdef",
  });
  assert.equal(config.deployAppsDomain, "apps.example.com");
  assert.equal(
    config.porterDeploy.appsDomain,
    undefined,
    "the gate domain must not be registered on Porter ingress — that would bypass the gate or loop the proxy",
  );
  assert.equal(config.awsDeploy.appsDomain, "apps.example.com");
  const overridden = loadConfig({
    DEPLOY_PROVIDER: "porter",
    PORTER_DEPLOY_API_TOKEN: "tok",
    PORTER_DEPLOY_PROJECT_ID: "7",
    PORTER_DEPLOY_CLUSTER_ID: "9",
    DEPLOY_APPS_DOMAIN: "apps.example.com",
    PORTER_DEPLOY_APPS_DOMAIN: "apps.other.example.com",
    AWS_DEPLOY_GATE_SECRET: "0123456789abcdef0123456789abcdef",
  });
  assert.equal(overridden.porterDeploy.appsDomain, "apps.other.example.com");
  assert.equal(overridden.deployAppsDomain, "apps.example.com");
});

test("the active provider's own apps domain reaches the gate when DEPLOY_APPS_DOMAIN is unset", () => {
  const porter = loadConfig({
    DEPLOY_PROVIDER: "porter",
    PORTER_DEPLOY_API_TOKEN: "tok",
    PORTER_DEPLOY_PROJECT_ID: "7",
    PORTER_DEPLOY_CLUSTER_ID: "9",
    PORTER_DEPLOY_APPS_DOMAIN: "apps.example.com",
  });
  assert.equal(porter.deployAppsDomain, "apps.example.com");
  assert.equal(porter.awsDeploy.appsDomain, undefined);
  assert.equal(porter.porterDeploy.appsDomain, "apps.example.com");
  const aws = loadConfig({
    AWS_DEPLOY_APPS_DOMAIN: "apps.example.com",
    AWS_DEPLOY_GATE_SECRET: "0123456789abcdef0123456789abcdef",
  });
  assert.equal(aws.deployAppsDomain, "apps.example.com");
  assert.equal(loadConfig({}).deployAppsDomain, undefined);
});

test("DEPLOY_APPS_DOMAIN refuses shared platform domains that cannot carry per-app subdomains", () => {
  assert.throws(() => loadConfig({ DEPLOY_APPS_DOMAIN: "myapp.onporter.run" }), /shared platform domain/);
  assert.throws(() => loadConfig({ DEPLOY_APPS_DOMAIN: "myapp.fly.dev" }), /shared platform domain/);
  assert.throws(() => loadConfig({ DEPLOY_APPS_DOMAIN: "8081-abc.e2b.app" }), /shared platform domain/);
  assert.equal(
    loadConfig({ DEPLOY_APPS_DOMAIN: "apps.example.com", AWS_DEPLOY_GATE_SECRET: "0123456789abcdef0123456789abcdef" })
      .deployAppsDomain,
    "apps.example.com",
  );
});

test("DEPLOY_APPS_DOMAIN must be a bare DNS name, normalized to lowercase without a trailing dot", () => {
  const gate = { AWS_DEPLOY_GATE_SECRET: "0123456789abcdef0123456789abcdef" };
  assert.equal(loadConfig({ DEPLOY_APPS_DOMAIN: "Apps.Example.COM.", ...gate }).deployAppsDomain, "apps.example.com");
  assert.throws(() => loadConfig({ DEPLOY_APPS_DOMAIN: "https://apps.example.com", ...gate }), /bare domain/);
  assert.throws(() => loadConfig({ DEPLOY_APPS_DOMAIN: "apps.example.com:443@evil.example", ...gate }), /bare domain/);
  assert.throws(() => loadConfig({ DEPLOY_APPS_DOMAIN: "*.apps.example.com", ...gate }), /bare domain/);
  assert.throws(() => loadConfig({ DEPLOY_APPS_DOMAIN: "myapp.fly.dev.", ...gate }), /shared platform domain/);
});

test("the portal session secret doubles as the deploy-apps viewer secret when a login URL exists", () => {
  const derived = loadConfig({ PORTAL_SESSION_SECRET: "shared", PUBLIC_WEB_URL: "https://qm.example.com" });
  assert.equal(derived.deployAppsSessionSecret, "shared");
  assert.equal(derived.deployAppsLoginUrl, "https://qm.example.com");
  const noUrl = loadConfig({ PORTAL_SESSION_SECRET: "shared" });
  assert.equal(
    noUrl.deployAppsSessionSecret,
    undefined,
    "no sign-in address means the fallback stays off, not a throw",
  );
  const explicit = loadConfig({
    PORTAL_SESSION_SECRET: "shared",
    DEPLOY_APPS_SESSION_SECRET: "own",
    PUBLIC_WEB_URL: "https://qm.example.com",
  });
  assert.equal(explicit.deployAppsSessionSecret, "own");
});

test("the deploy-apps sign-in address defaults to the public web URL", () => {
  const derived = loadConfig({
    DEPLOY_APPS_SESSION_SECRET: "s",
    PUBLIC_WEB_URL: "https://qm.example.com/",
  });
  assert.equal(derived.deployAppsLoginUrl, "https://qm.example.com");
  assert.equal(derived.deployAppsSessionSecret, "s");
  assert.equal(derived.deployAppsLoginPath, "/auth/login");
  assert.equal(
    loadConfig({
      DEPLOY_APPS_SESSION_SECRET: "s",
      PUBLIC_WEB_URL: "https://qm.example.com",
      DEPLOY_APPS_LOGIN_PATH: "/auth/trusted/login",
    }).deployAppsLoginPath,
    "/auth/trusted/login",
  );
  assert.throws(() => loadConfig({ DEPLOY_APPS_LOGIN_PATH: "//evil.example" }), /DEPLOY_APPS_LOGIN_PATH/);
  const explicit = loadConfig({
    DEPLOY_APPS_SESSION_SECRET: "s",
    DEPLOY_APPS_LOGIN_URL: "https://portal.example.com/",
    PUBLIC_WEB_URL: "https://qm.example.com",
  });
  assert.equal(explicit.deployAppsLoginUrl, "https://portal.example.com");
  assert.throws(() => loadConfig({ DEPLOY_APPS_SESSION_SECRET: "s" }), /DEPLOY_APPS_LOGIN_URL or PUBLIC_WEB_URL/);
  assert.throws(
    () => loadConfig({ DEPLOY_APPS_LOGIN_URL: "https://portal.example.com" }),
    /requires DEPLOY_APPS_SESSION_SECRET/,
  );
});

test("a Claude subscription token in ANTHROPIC_API_KEY or a keychain credential counts as company subscription auth", () => {
  const subscription = loadConfig({ ANTHROPIC_API_KEY: "sk-ant-oat01-company" });
  assert.equal(providerKeysPresent(subscription).anthropic, true);
  assert.equal(companySubscriptionAuth(subscription), "anthropic");
  assert.equal(companySubscriptionAuth(loadConfig({ ANTHROPIC_API_KEY: "sk-ant-api" })), undefined);
  const keychainHeld = loadConfig({ CLAUDE_AUTH_CREDENTIAL: "cred-1" });
  assert.equal(providerKeysPresent(keychainHeld).anthropic, true);
  assert.equal(companySubscriptionAuth(keychainHeld), "anthropic");
});

test("company ChatGPT auth satisfies model onboarding without an API key", () => {
  const config = loadConfig({});
  assert.equal(companySubscriptionAuth({ ...config, codexAuthCredential: "cred-1" }), "openai");
  assert.equal(companySubscriptionAuth(config), undefined);
  assert.equal(providerKeysPresent({ ...config, codexAuthCredential: "cred-1" }).codexOAuth, true);
  assert.equal(loadConfig({ MODEL_PROVIDER: "openai", CODEX_AUTH_CREDENTIAL: "cred-1" }).codexAuthCredential, "cred-1");
});

test("suggestion generation defaults on and can be explicitly disabled", () => {
  assert.equal(loadConfig({}).suggestedActivitiesEnabled, true);
  assert.equal(loadConfig({ SUGGESTED_ACTIVITIES_ENABLED: "true" }).suggestedActivitiesEnabled, true);
  assert.equal(loadConfig({ SUGGESTED_ACTIVITIES_ENABLED: "false" }).suggestedActivitiesEnabled, false);
  assert.throws(() => loadConfig({ SUGGESTED_ACTIVITIES_ENABLED: "maybe" }));
});

test("legacy sandbox scope defaults are parsed for upgrade", () => {
  const credentials = {
    SPRITES_TOKEN: "unit-test-sprites",
    MODAL_TOKEN_ID: "unit-test-modal-id",
    MODAL_TOKEN_SECRET: "unit-test-modal-secret",
  };
  assert.deepEqual(
    loadConfig({ ...credentials, SANDBOX_SCOPE_BACKENDS: '{"personal":"modal","channel":"sprites"}' })
      .legacySandboxScopeDefaults,
    { personal: "modal", channel: "sprites" },
  );
  for (const value of [
    "[]",
    "null",
    '{"personal:someone":"modal"}',
    '{"personal":"missing"}',
    '{"unknown":"sprites"}',
    '{"personal":""}',
  ])
    assert.throws(() => loadConfig({ ...credentials, SANDBOX_SCOPE_BACKENDS: value }));
});

test("a background deployment id requires an independent deployment control secret", () => {
  const env = {
    BACKGROUND_DEPLOYMENT_ID: "core:release-a",
    DATABASE_URL: "postgres://localhost/test",
    CORE_SIGNING_SECRET: "source-signing-secret-0123456789abcdef",
    DEPLOYMENT_CONTROL_SECRET: "deployment-control-secret-0123456789abcdef",
  };
  const config = loadConfig(env);
  assert.equal(config.backgroundDeploymentId, env.BACKGROUND_DEPLOYMENT_ID);
  assert.equal(config.deploymentControlSecret, env.DEPLOYMENT_CONTROL_SECRET);
  assert.equal(config.backgroundWorkEnabled, true);
  assert.equal(loadConfig({ ...env, BACKGROUND_WORK_ENABLED: "false" }).backgroundWorkEnabled, false);
  assert.throws(() => loadConfig({ ...env, DEPLOYMENT_CONTROL_SECRET: "short" }), /distinct DEPLOYMENT_CONTROL_SECRET/);
  assert.throws(
    () => loadConfig({ ...env, DEPLOYMENT_CONTROL_SECRET: env.CORE_SIGNING_SECRET }),
    /distinct DEPLOYMENT_CONTROL_SECRET/,
  );
  assert.throws(() => loadConfig({ ...env, BACKGROUND_DEPLOYMENT_ID: " " }), /BACKGROUND_DEPLOYMENT_ID/);
  assert.throws(() => loadConfig({ ...env, CORE_SIGNING_SECRET: "short" }), /CORE_SIGNING_SECRET/);
  assert.throws(() => loadConfig({ ...env, DEPLOYMENT_CONTROL_SECRET: " ".repeat(32) }), /DEPLOYMENT_CONTROL_SECRET/);
});

test("the spend export token is optional, strong, trimmed and never shared with another environment value", () => {
  const env = {
    CORE_SIGNING_SECRET: "source-signing-secret-0123456789abcdef",
    CAPABILITY_SECRET: "capability-secret-0123456789abcdef0123",
    PORTAL_IDENTITY_SECRET: "portal-identity-secret-0123456789abcdef",
    SPEND_EXPORT_TOKEN: "spend-export-token-0123456789abcdef01234",
  };
  assert.equal(loadConfig(env).spendExportToken, env.SPEND_EXPORT_TOKEN);
  assert.equal(loadConfig({ ...env, SPEND_EXPORT_TOKEN: undefined }).spendExportToken, undefined);
  assert.equal(loadConfig({ ...env, SPEND_EXPORT_TOKEN: "" }).spendExportToken, undefined);
  assert.throws(() => loadConfig({ ...env, SPEND_EXPORT_TOKEN: "short" }), /SPEND_EXPORT_TOKEN/);
  assert.throws(() => loadConfig({ ...env, SPEND_EXPORT_TOKEN: " ".repeat(40) }), /SPEND_EXPORT_TOKEN/);
  assert.throws(() => loadConfig({ ...env, SPEND_EXPORT_TOKEN: `${env.SPEND_EXPORT_TOKEN}\n` }), /SPEND_EXPORT_TOKEN/);
  for (const name of [
    "CORE_SIGNING_SECRET",
    "QM_SLACK_SERVICE_TOKEN",
    "DEPLOY_APPS_SESSION_SECRET",
    "SLACK_SIGNING_SECRET",
  ]) {
    assert.throws(
      () => loadConfig({ ...env, [name]: env.SPEND_EXPORT_TOKEN }),
      /SPEND_EXPORT_TOKEN/,
      `${name} must not share the export token`,
    );
  }
});

test("sandbox capability TTL is deployment-configurable with a 48-hour default", () => {
  assert.equal(loadConfig({}).sandboxCapabilityTtlMs, 48 * 3_600_000);
  assert.equal(loadConfig({ SANDBOX_CAPABILITY_TTL_HOURS: "168" }).sandboxCapabilityTtlMs, 168 * 3_600_000);
  assert.equal(loadConfig({ SANDBOX_CAPABILITY_TTL_HOURS: "none" }).sandboxCapabilityTtlMs, 0);
  assert.throws(() => loadConfig({ SANDBOX_CAPABILITY_TTL_HOURS: "-5" }), /SANDBOX_CAPABILITY_TTL_HOURS/);
});

test("a subscription-only company ChatGPT deployment defaults pi to the plain Codex model id", () => {
  const base = loadConfig({});
  assert.equal(configuredModel({ ...base, codexAuthCredential: "cred-1" }), "gpt-6.1-sol");
  assert.equal(configuredModel({ ...base, codexAuthCredential: "cred-1", anthropicApiKey: "k" }), undefined);
  assert.equal(configuredModel({ ...base, codexAuthCredential: "cred-1", modelId: "claude-opus-5" }), "claude-opus-5");
  assert.equal(configuredModel(base), undefined);
});

test("Render app region defaults to the core region and accepts a separate creation region", () => {
  assert.equal(loadConfig({}).renderDeploy.appRegion, "oregon");
  assert.equal(loadConfig({ RENDER_REGION: "ohio" }).renderDeploy.appRegion, "ohio");
  const config = loadConfig({ RENDER_REGION: "oregon", RENDER_APP_REGION: " virginia " });
  assert.equal(config.renderDeploy.region, "oregon");
  assert.equal(config.renderDeploy.appRegion, "virginia");
});

test("DEPLOY_PROVIDER=render is refused at startup, because the deployment Git endpoint takes no Render runner token", () => {
  const env = {
    DEPLOY_PROVIDER: "render",
    RENDER_API_KEY: "rnd_key",
    RENDER_WORKSPACE_ID: "tea-test",
    RENDER_DEPLOY_REPO: "https://github.com/acme/qm.git",
    RENDER_DEPLOY_BRANCH: "main",
    RENDER_MINIO_SERVICE_ID: "srv-minio",
    RENDER_PROJECT_ID: "prj-test",
    RENDER_ENVIRONMENT_ID: "evm-test",
    GIT_SHA: "a".repeat(40),
  };
  for (const provider of ["render", " render "])
    assert.throws(() => loadConfig({ ...env, DEPLOY_PROVIDER: provider }), /DEPLOY_PROVIDER=render is not supported/);
  assert.throws(() => loadConfig({ DEPLOY_PROVIDER: "render" }), /DEPLOY_PROVIDER=render is not supported/);
  assert.equal(loadConfig({ ...env, DEPLOY_PROVIDER: "docker" }).deployProvider, "docker");
});

test("SANDBOX_IMAGES maps image names to each provider's image reference and refuses what cannot boot", () => {
  const images = (value: unknown) => loadConfig({ SANDBOX_IMAGES: JSON.stringify(value) }).sandboxImages;
  assert.deepEqual(loadConfig({}).sandboxImages, {});
  assert.deepEqual(images({ toolchain: { e2b: " toolchain ", render: RENDER_IMAGE } }), {
    toolchain: { e2b: "toolchain", render: RENDER_IMAGE },
  });
  assert.throws(
    () => images({ toolchain: { sprites: "x" } }),
    /SANDBOX_IMAGES.toolchain.sprites: that provider cannot boot/,
  );
  assert.throws(() => images({ toolchain: ["x"] }), /must be a named object/);
  assert.throws(() => images({ toolchain: { e2b: "" } }), /must be an image reference/);
  assert.throws(() => images({ toolchain: { render: "repo:tag" } }), /Render sandbox image must be/);
});

test("The Render sandbox backend needs a tagged, digest-pinned RENDER_SANDBOX_IMAGE", () => {
  const env = {
    SANDBOX_BACKEND: "render",
    RENDER_API_KEY: "rnd_key",
    RENDER_WORKSPACE_ID: "tea-test",
  };
  assert.throws(() => loadConfig(env), /SANDBOX_BACKEND=render requires RENDER_SANDBOX_IMAGE/);
  assert.equal(loadConfig({ ...env, RENDER_SANDBOX_IMAGE: RENDER_IMAGE }).renderSandbox.image, RENDER_IMAGE);
  assert.throws(
    () => loadConfig({ ...env, RENDER_SANDBOX_IMAGE: RENDER_IMAGE.replace(/:[0-9a-f]{40}@/, "@") }),
    /must be <repository>:<tag>@sha256:<digest>/,
  );
  const secondary = { RENDER_API_KEY: "rnd_key", RENDER_WORKSPACE_ID: "tea-test" };
  assert.ok(!enabledSandboxBackends(loadConfig(secondary)).includes("render"));
  assert.ok(
    enabledSandboxBackends(loadConfig({ ...secondary, RENDER_SANDBOX_IMAGE: RENDER_IMAGE })).includes("render"),
  );
});

test("PRIVATE_NETWORK_ALLOWED_ORIGINS is parsed at startup and a bad entry stops core without echoing it", () => {
  assert.equal(loadConfig({}).privateNetworkAllowedOrigins.size, 0);
  assert.deepEqual(
    [
      ...loadConfig({ PRIVATE_NETWORK_ALLOWED_ORIGINS: "http://gbrain:8787,https://brain.example-tailnet.ts.net" })
        .privateNetworkAllowedOrigins,
    ],
    ["http://gbrain:8787", "https://brain.example-tailnet.ts.net"],
  );
  assert.throws(
    () => loadConfig({ PRIVATE_NETWORK_ALLOWED_ORIGINS: "http://gbrain:8787,http://admin:PASSWORD@localhost:8787" }),
    (e: unknown) => {
      assert.match(String(e), /PRIVATE_NETWORK_ALLOWED_ORIGINS entry 2 \(http:\/\/localhost:8787\)/);
      assert.doesNotMatch(String(e), /PASSWORD|admin/);
      return true;
    },
  );
});

test("a workspace provisioner needs a strong signing secret and no deployment model credentials", () => {
  const signed = {
    WORKSPACE_PROVISIONER_URL: "http://provisioner.test/provision",
    CORE_SIGNING_SECRET: "s".repeat(48),
  };
  assert.equal(loadConfig(signed).workspaceProvisionerUrl, "http://provisioner.test/provision");
  assert.throws(() => loadConfig({ ...signed, CORE_SIGNING_SECRET: "" }), /requires CORE_SIGNING_SECRET/);
  assert.throws(
    () => loadConfig({ ...signed, OPENAI_API_KEY: "sk-x", CODEX_AUTH_CREDENTIAL: "c" }),
    /cannot be combined with deployment model credentials: OPENAI_API_KEY, CODEX_AUTH_CREDENTIAL/,
  );
});

test("OpenAI workload identity needs both ids and no OpenAI key", () => {
  const ids = { OPENAI_IDENTITY_PROVIDER_ID: "idp_1", OPENAI_SERVICE_ACCOUNT_ID: "user-1" };
  assert.deepEqual(loadConfig(ids).openaiFederation, { identityProviderId: "idp_1", serviceAccountId: "user-1" });
  assert.throws(() => loadConfig({ OPENAI_IDENTITY_PROVIDER_ID: "idp_1" }), /must be set together/);
  assert.throws(() => loadConfig({ ...ids, OPENAI_API_KEY: "sk-x" }), /cannot be combined with OPENAI_API_KEY/);
});

test("rotating with a previous secret requires a separate CAPABILITY_SECRET", () => {
  const env = { CORE_SIGNING_SECRET: "core-new", CORE_SIGNING_SECRET_PREVIOUS: "core-old" };
  assert.throws(() => loadConfig(env), /needs a separate CAPABILITY_SECRET/);
  assert.throws(() => loadConfig({ CORE_SIGNING_SECRET: "core-new", CAPABILITY_SECRET_PREVIOUS: "x" }), /separate/);
  assert.equal(loadConfig({ ...env, CAPABILITY_SECRET: "cap-new" }).capabilitySecretPrevious, undefined);
});
