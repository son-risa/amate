import test from "node:test";
import assert from "node:assert/strict";
import { adminRoutes } from "../../../../src/api/routes/admin.ts";
import type { ApiCtx, Route } from "../../../../src/api/routes/route.ts";

const READS_WITHOUT_PRIVATE_CONTENT = [
  "/v1/admin/custom-providers",
  "/v1/admin/directory",
  "/v1/admin/mcp-servers",
  "/v1/admin/model-providers",
  "/v1/admin/model-registry",
  "/v1/admin/resources",
  "/v1/admin/retention",
  "/v1/admin/slack-config-token",
  "/v1/admin/slack-emoji",
  "/v1/admin/slack-installation",
  "/v1/admin/spend",
  "/v1/admin/teams",
  "/v1/admin/teams/app-package",
  "/v1/admin/users",
  "/v1/admin/whoami",
];

function adminGets(routes: ReadonlyArray<Route<ApiCtx>>) {
  return routes.flatMap((route) =>
    "path" in route && route.method === "GET" && route.path.startsWith("/v1/admin/") ? [route] : [],
  );
}

const unmarked = (routes: ReadonlyArray<Route<ApiCtx>>): string[] =>
  adminGets(routes)
    .filter((route) => !route.admin?.privateRead && typeof route.admin?.agent !== "object")
    .map((route) => route.path)
    .sort();

test("every admin GET either keeps an agent in a shared room out or is named here as carrying no private content", () => {
  assert.deepEqual(unmarked(adminRoutes), READS_WITHOUT_PRIVATE_CONTENT);
});

test("the walk reaches the admin GETs that carry the private-read mark", () => {
  const marked = adminGets(adminRoutes)
    .filter((route) => route.admin?.privateRead)
    .map((route) => route.path);
  assert.ok(marked.length > READS_WITHOUT_PRIVATE_CONTENT.length, `walked marked GETs: ${marked.join(", ")}`);
  for (const path of ["/v1/admin/scopes", "/v1/admin/memory/scopes", "/v1/admin/sandboxes/:scopeId"])
    assert.ok(marked.includes(path), `${path} is not seen as marked`);
});

test("an admin GET that loses its mark is reported", () => {
  const stripped = adminRoutes.map((route) =>
    "path" in route && route.path === "/v1/admin/memory/scopes" ? { ...route, admin: {} } : route,
  );
  assert.deepEqual(unmarked(stripped), [...READS_WITHOUT_PRIVATE_CONTENT, "/v1/admin/memory/scopes"].sort());
});
