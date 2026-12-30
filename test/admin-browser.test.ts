import "./support/auto-fake-sprites.ts";
import { test, type TestContext } from "node:test";
import { createServer as createHttpServer } from "node:http";
import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { apiAlias } from "../src/api/browser-session.ts";
import { apiRoutes } from "../src/api/routes/index.ts";
import { orgScope } from "../src/config.ts";
import { resolveBranding } from "../src/resolution/branding.ts";
import type { ScopeId } from "../src/types.ts";
import { createWebShell } from "../src/web/shell.ts";
import { createServer } from "../src/api/server.ts";
import { buildApp, stopAtEnd } from "./support/build-app.ts";
import { testConfig } from "./support/test-config.ts";
import { browserImpersonationCookie, browserSessionCookie, browserSessionDeps } from "./support/browser-session.ts";

const ADMIN_PAGES = [
  "GET /v1/connectors/catalog",
  "GET /v1/admin/ack-emoji-picks",
  "GET /v1/admin/ambient-judgments",
  "GET /v1/admin/audit",
  "GET /v1/admin/crons",
  "GET /v1/admin/crons/:id",
  "PUT /v1/admin/crons/:id/destination",
  "PUT /v1/admin/crons/:id/runtime",
  "GET /v1/admin/custom-providers",
  "PUT /v1/admin/custom-providers/:provider",
  "DELETE /v1/admin/custom-providers/:provider",
  "GET /v1/admin/apps",
  "GET /v1/admin/directory",
  "GET /v1/admin/egress",
  "GET /v1/admin/errors",
  "POST /v1/admin/external-users",
  "DELETE /v1/admin/external-users/:email",
  "GET /v1/admin/files",
  "GET /v1/admin/files/download",
  "GET /v1/admin/files/read",
  "POST /v1/admin/files/upload",
  "POST /v1/admin/grants",
  "DELETE /v1/admin/grants/:principalId",
  "GET /v1/admin/keychain",
  "POST /v1/admin/keychain/grants",
  "GET /v1/admin/mcp-servers",
  "PUT /v1/admin/mcp-servers/:id",
  "DELETE /v1/admin/mcp-servers/:id",
  "GET /v1/admin/memory",
  "POST /v1/admin/memory",
  "PATCH /v1/admin/memory",
  "DELETE /v1/admin/memory",
  "GET /v1/admin/memory/scopes",
  "GET /v1/admin/memory-registry",
  "GET /v1/admin/memory-registry/brains/:id",
  "PUT /v1/admin/memory-registry/brains/:id",
  "DELETE /v1/admin/memory-registry/brains/:id",
  "GET /v1/admin/memory-registry/bindings/:id",
  "PUT /v1/admin/memory-registry/bindings/:id",
  "DELETE /v1/admin/memory-registry/bindings/:id",
  "PUT /v1/admin/memory-registry/member-brains",
  "GET /v1/admin/model-providers",
  "PUT /v1/admin/model-providers/:provider",
  "DELETE /v1/admin/model-providers/:provider",
  "DELETE /v1/admin/model-providers/:provider/saved",
  "GET /v1/admin/model-registry",
  "POST /v1/admin/model-registry/lookup",
  "PUT /v1/admin/model-registry/:model",
  "DELETE /v1/admin/model-registry/:model",
  "POST /v1/admin/model-registry/:model/enable",
  "GET /v1/admin/principal-links",
  "POST /v1/admin/principal-links",
  "DELETE /v1/admin/principal-links/:principalId",
  "GET /v1/admin/resources",
  "GET /v1/admin/retention",
  "GET /v1/admin/scopes",
  "GET /v1/admin/scopes/:scope",
  "GET /v1/admin/scopes/:scope/credential-usage",
  "PUT /v1/admin/scopes/:scope/:resource",
  "GET /v1/admin/sessions",
  "GET /v1/admin/sessions/:id",
  "GET /v1/admin/sessions/:id/items/:seq",
  "GET /v1/admin/sessions/:id/llm",
  "PUT /v1/admin/sessions/:id/persona",
  "GET /v1/admin/skill-packs",
  "POST /v1/admin/skill-packs",
  "PATCH /v1/admin/skill-packs/:id",
  "DELETE /v1/admin/skill-packs/:id",
  "GET /v1/admin/skill-packs/:id/catalog",
  "POST /v1/admin/skill-packs/:id/import",
  "POST /v1/admin/skill-packs/:id/sync",
  "GET /v1/admin/skills",
  "GET /v1/admin/skills/:id",
  "DELETE /v1/admin/skills/:id",
  "GET /v1/admin/discord-tenant",
  "PUT /v1/admin/discord-tenant",
  "DELETE /v1/admin/discord-tenant",
  "GET /v1/admin/slack-config-token",
  "PUT /v1/admin/slack-config-token",
  "DELETE /v1/admin/slack-config-token",
  "POST /v1/admin/slack-installation/create",
  "GET /v1/admin/slack-emoji",
  "GET /v1/admin/slack-installation",
  "PUT /v1/admin/slack-installation",
  "DELETE /v1/admin/slack-installation",
  "GET /v1/admin/teams",
  "PUT /v1/admin/teams",
  "DELETE /v1/admin/teams",
  "GET /v1/admin/teams/app-package",
  "POST /v1/admin/slack-installation/start",
  "GET /v1/admin/slack-mirror",
  "GET /v1/admin/slack-mirror/messages",
  "GET /v1/admin/spend",
  "GET /v1/admin/users",
  "POST /v1/admin/users/invite",
  "GET /v1/admin/users/:principalId",
  "POST /v1/admin/users/:principalId/offboard",
  "PUT /v1/admin/users/:principalId/onboarding",
  "POST /v1/admin/users/:principalId/reactivate",
  "POST /v1/admin/users/:principalId/reset",
  "POST /v1/admin/unlocks",
  "GET /v1/admin/whoami",
];

const NOT_ADMIN_PAGES = [
  "GET /v1/admin/deliveries/shadow",
  "POST /v1/admin/impersonate",
  "POST /v1/admin/impersonate/stop",
  "GET /v1/admin/sandboxes/:scopeId",
  "POST /v1/admin/sandboxes/:scopeId",
  "GET /v1/admin/security/flags",
  "GET /v1/admin/watchers",
  "POST /v1/admin/watchers",
];

const concrete = (path: string): string => path.replaceAll(/:[a-zA-Z]+/g, "x");
const browserPath = (path: string): string =>
  path === "/v1/connectors/catalog" ? "/api/admin/connector-catalog" : path.replace("/v1/admin/", "/api/admin/");

test("the browser reaches exactly the admin routes the admin pages use, and only while not impersonating", () => {
  const admin = apiRoutes.flatMap((route) =>
    "path" in route && (route.path.startsWith("/v1/admin/") || route.path === "/v1/connectors/catalog")
      ? [{ key: `${route.method} ${route.path}`, browser: route.browser }]
      : [],
  );
  assert.deepEqual(
    admin
      .filter((r) => r.browser)
      .map((r) => r.key)
      .sort(),
    [...ADMIN_PAGES].sort(),
  );
  assert.deepEqual(
    admin
      .filter((r) => !r.browser)
      .map((r) => r.key)
      .sort(),
    [...NOT_ADMIN_PAGES].sort(),
  );
  assert.ok(admin.filter((r) => r.browser).every((r) => r.browser === "self"));
  for (const route of apiRoutes)
    if (route.admin) assert.ok("path" in route && route.path.startsWith("/v1/admin/"), "admin metadata off /v1/admin");
  for (const key of ADMIN_PAGES) {
    const [method, path] = key.split(" ") as [string, string];
    assert.equal(apiAlias(method, concrete(browserPath(path))), concrete(path), key);
  }
  for (const key of NOT_ADMIN_PAGES) {
    const [method, path] = key.split(" ") as [string, string];
    assert.equal(apiAlias(method, concrete(browserPath(path))), null, key);
  }
});

async function serve(t: TestContext) {
  const config = testConfig({ signingSecret: "admin-browser-signing-secret-0123456789" });
  const built = stopAtEnd(buildApp(config));
  const server = createServer(built.app, { ...built, ...browserSessionDeps });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve())));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return (cookie: string, method: string, path: string, body?: unknown, origin = browserSessionDeps.portalUrl) =>
    fetch(`${base}${path}`, {
      method,
      headers: { cookie, origin, "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
}

async function serveAdminFiles(t: TestContext) {
  const config = testConfig({ signingSecret: "admin-browser-signing-secret-0123456789" });
  const built = stopAtEnd(buildApp(config));
  const server = createServer(built.app, { ...built, ...browserSessionDeps });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => server.close(() => resolve()).closeAllConnections()));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const download = (id: string) =>
    fetch(`${base}/api/admin/files/download?id=${id}`, { headers: { cookie: browserSessionCookie("admin-alice") } });
  return { files: built.files, download };
}

async function servePage(t: TestContext, env: NodeJS.ProcessEnv, path: string): Promise<Headers> {
  const config = testConfig({ signingSecret: "admin-browser-signing-secret-0123456789" });
  const built = stopAtEnd(buildApp(config));
  const shell = createWebShell(
    { ...config, publicPort: 0 },
    env,
    () => resolveBranding(built.config, orgScope() as ScopeId),
    async () => undefined,
    {
      live: async () => "release-a1",
      document: async () => "<!doctype html><html><head></head><body></body></html>",
      file: async () => null,
    },
  );
  const front = createHttpServer((req, res) => void shell.serve(req, res));
  await new Promise<void>((resolve) => front.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise<void>((resolve) => front.close(() => resolve()).closeAllConnections()));
  const page = await fetch(`http://127.0.0.1:${(front.address() as AddressInfo).port}${path}`);
  assert.equal(page.status, 200, path);
  await page.arrayBuffer();
  return page.headers;
}

test("an admin's cookie works the admin pages, naming other people as the subject", async (t) => {
  const call = await serve(t);
  const admin = browserSessionCookie("admin-alice");
  const whoami = await call(admin, "GET", "/api/admin/whoami");
  assert.equal(whoami.status, 200);
  assert.equal(((await whoami.json()) as { isAdmin?: boolean }).isAdmin, true);
  assert.equal((await call(admin, "GET", "/api/admin/scopes")).status, 200);
  assert.equal((await call(admin, "GET", "/api/admin/connector-catalog")).status, 200);
  const grant = { principalId: "carol", role: "org_admin", scopeId: "org:default-org" };
  const granted = await call(admin, "POST", "/api/admin/grants", grant);
  assert.equal(granted.status, 200, await granted.clone().text());
  const revoked = await call(admin, "DELETE", "/api/admin/grants/carol?scope=org%3Adefault-org&role=org_admin");
  assert.equal(revoked.status, 200, await revoked.clone().text());
  const member = browserSessionCookie("alice");
  assert.equal((await call(member, "GET", "/api/admin/scopes")).status, 403);
  assert.equal((await call(member, "POST", "/api/admin/grants", grant)).status, 403);
  assert.equal((await call("", "GET", "/api/admin/scopes")).status, 401);
});

test("every admin page refuses an impersonating admin, even when the target is an admin, and foreign-origin writes", async (t) => {
  const call = await serve(t);
  const admin = browserSessionCookie("admin-alice");
  const impersonating = `${admin}; ${browserImpersonationCookie("admin-alice", "admin-bob")}`;
  for (const key of ADMIN_PAGES) {
    const [method, path] = key.split(" ") as [string, string];
    const body = method === "GET" ? undefined : {};
    for (const url of [concrete(browserPath(path)), concrete(path)]) {
      const refused = await call(impersonating, method, url, body);
      assert.deepEqual(
        [refused.status, await refused.json()],
        [403, { error: "forbidden", message: "Unavailable while impersonating." }],
        `${method} ${url}`,
      );
    }
    if (method === "GET") continue;
    const foreign = await call(admin, method, concrete(browserPath(path)), body, "https://evil.example");
    assert.deepEqual(
      [foreign.status, ((await foreign.json()) as { message?: string }).message],
      [403, "cross-origin request refused"],
      key,
    );
  }
});

test("admin routes the pages never used stay unreachable from a cookie", async (t) => {
  const call = await serve(t);
  const admin = browserSessionCookie("admin-alice");
  for (const key of NOT_ADMIN_PAGES) {
    const [method, path] = key.split(" ") as [string, string];
    const direct = await call(admin, method, concrete(path), method === "GET" ? undefined : {});
    assert.equal(direct.status, 401, key);
  }
});

test("every admin page refuses a browser that is not signed in, and an unsigned grant changes nobody's role", async (t) => {
  const call = await serve(t);
  const now = Math.floor(Date.now() / 1000);
  const signedOut = {
    none: "",
    expired: browserSessionCookie("admin-alice", { iat: now - 60, exp: now - 1 }),
    otherOrg: browserSessionCookie("admin-alice", { org: "other-org" }),
  };
  const grant = { principalId: "carol", role: "org_admin", scopeId: "org:default-org" };
  for (const [label, cookie] of Object.entries(signedOut)) {
    for (const key of ADMIN_PAGES) {
      const [method, path] = key.split(" ") as [string, string];
      const refused = await call(cookie, method, concrete(browserPath(path)), method === "GET" ? undefined : {});
      assert.equal(refused.status, 401, `${label} ${key}`);
      await refused.arrayBuffer();
    }
    const granted = await call(cookie, "POST", "/api/admin/grants", grant);
    assert.equal(granted.status, 401, label);
    await granted.arrayBuffer();
  }
  assert.equal((await call(browserSessionCookie("carol"), "GET", "/api/admin/scopes")).status, 403);
});

test("an admin's file download opens viewable files in a sandbox and hands everything else over as an opaque attachment", async (t) => {
  const { files, download } = await serveAdminFiles(t);
  const stored = { ownerScopeId: "org:default-org", createdBy: "U1", direction: "out" as const };
  await files.put({
    ...stored,
    id: "pic-1",
    name: "pic.png",
    path: "notes/pic.png",
    mimetype: "image/png",
    data: Buffer.from("png-bytes"),
  });
  await files.put({
    ...stored,
    id: "page-1",
    name: "page.html",
    path: "notes/page.html",
    mimetype: "text/html",
    data: Buffer.from("<script>alert(1)</script>"),
  });
  const picture = await download("pic-1");
  assert.equal(picture.status, 200, await picture.clone().text());
  assert.deepEqual(
    [picture.headers.get("content-security-policy"), picture.headers.get("x-content-type-options")],
    ["sandbox", "nosniff"],
  );
  assert.match(picture.headers.get("content-disposition") ?? "", /^inline/);
  await picture.arrayBuffer();
  const page = await download("page-1");
  assert.equal(page.status, 200);
  assert.equal(page.headers.get("content-type"), "application/octet-stream");
  assert.match(page.headers.get("content-disposition") ?? "", /^attachment/);
  assert.equal(page.headers.get("x-content-type-options"), "nosniff");
  await page.arrayBuffer();
});

test("the admin pages keep their address from other sites, and only a Slack-managed install adds Slack to the form targets and sends the site's origin", async (t) => {
  const plain = await servePage(t, {}, "/settings/users");
  assert.equal(plain.get("referrer-policy"), "no-referrer");
  assert.match(plain.get("content-security-policy") ?? "", /form-action 'self'; /);
  const slack = await servePage(
    t,
    { QM_SLACK_SERVICE_URL: "https://slack-service.example/install" },
    "/settings/users",
  );
  assert.equal(slack.get("referrer-policy"), "strict-origin");
  assert.match(
    slack.get("content-security-policy") ?? "",
    /form-action 'self' https:\/\/slack-service\.example https:\/\/slack\.com; /,
  );
});
