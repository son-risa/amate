import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "./route-tables.ts";
import { callsIn, type Calls } from "../route-callers.ts";
import { fileTree, workTree, type Tree } from "../surfaces.ts";

const LIST = join(REPO, "deploy/layers/amate/uncalled-routes.txt");
const UNDECIDED = join(REPO, "deploy/layers/amate/undecided-calls.txt");

function listed(text: string): string[] {
  return text.split("\n").filter((line) => line.trim() && !line.startsWith("#"));
}

function uncalled({ routes, callers }: Calls): string[] {
  return routes.filter((route) => !callers.has(route));
}

const calls = callsIn(workTree(REPO));
const routes = new Set(calls.routes);
const found = uncalled(calls);
const list = listed(readFileSync(LIST, "utf8"));

test("every core route is called by a screen, a plugin, an AI tool, the agent API or an internal caller, or waits on the uncalled list", (t) => {
  assert.deepEqual(
    found.filter((route) => !list.includes(route)),
    [],
    `routes nothing outside src/api/routes calls by method and path, and ${LIST} does not hold. Give each an operation that calls it, or put it on ${LIST}; empty is the goal`,
  );
  t.diagnostic(`${routes.size} routes, ${routes.size - found.length} called, ${found.length} uncalled`);
});

test("every line on the uncalled list is a core route that nothing calls, listed once", () => {
  assert.deepEqual(
    list.filter((line) => !routes.has(line)),
    [],
    "lines that are not a core route: upstream removed or renamed it, so drop or follow it",
  );
  assert.deepEqual(
    list.filter((line) => routes.has(line) && !found.includes(line)),
    [],
    `lines for routes that a caller now reaches; drop them from ${LIST}`,
  );
  assert.deepEqual(
    list.filter((line, at) => list.indexOf(line) !== at),
    [],
    "a route listed twice",
  );
});

test("every call that reaches a core route by path but has no decidable method is on the undecided calls list, and every line there is such a call", () => {
  assert.deepEqual(
    calls.undecided,
    listed(readFileSync(UNDECIDED, "utf8")),
    `${UNDECIDED} differs from the calls whose method the gate cannot decide: give a new one a method literal or put it on the list, and drop a line the gate now decides`,
  );
});

const FIXTURE: Record<string, string> = {
  "src/api/routes/things.ts": [
    "export const thingRoutes: ReadonlyArray<Route<ApiCtx>> = [",
    '  { method: "GET", path: "/v1/things", auth: "either", handle: listThings },',
    '  { method: "GET", path: "/v1/things/pending", auth: "either", handle: pendingThings },',
    '  { method: "GET", path: "/v1/things/:id", auth: "either", handle: showThing },',
    '  { method: "GET", path: "/v1/stats", auth: "either", handle: stats },',
    '  { method: "POST", path: "/v1/things/:id/enable", auth: "either", handle: enable },',
    '  { method: "POST", path: "/v1/things/:id/disable", auth: "either", handle: disable },',
    '  { method: "POST", path: "/v1/things/:id/update", auth: "either", handle: update },',
    '  { method: "GET", path: "/v1/stats/a", auth: "either", handle: statsA },',
    '  { method: "GET", path: "/v1/stats/b", auth: "either", handle: statsB },',
    '  { method: "GET", path: "/v1/mail/gmail", auth: "either", handle: mail },',
    '  { method: "POST", path: "/v1/stop", auth: "either", handle: stop },',
    '  { method: "POST", path: "/v1/stop/now", auth: "either", handle: stopNow },',
    '  { method: "GET", path: "/v1/allowed", auth: "either", handle: allowed },',
    '  { method: "POST", path: "/v1/things/:id/archive", auth: "either", handle: archiveThing },',
    '  { method: "GET", path: "/v1/admin/spend", auth: "either", browser: true, handle: spend },',
    '  { method: "GET", path: "/v1/admin/audit", auth: "either", handle: audit },',
    '  { method: "PUT", path: "/v1/admin/crons/:id/runtime", auth: "either", browser: true, handle: cronRuntime },',
    '  { method: "DELETE", path: "/v1/admin/crons/:id", auth: "either", handle: cronDelete },',
    '  { method: "GET", path: "/v1/web/notes/:id", auth: "either", browser: true, handle: note },',
    "];",
    "",
  ].join("\n"),
  "src/api/browser-session.ts": [
    "export const API_ALIASES = new Map([",
    '  ["GET /api/notes/:id", "/v1/web/notes/:id"],',
    "  ...apiRoutes.flatMap((route) =>",
    '    "path" in route && route.browser && route.path.startsWith("/v1/admin/")',
    '      ? [[`${route.method} /api/admin/${route.path.slice("/v1/admin/".length)}`, route.path]]',
    "      : [],",
    "  ),",
    "]);",
    "",
  ].join("\n"),
  "src/tools/admin.ts": [
    "export const adminOperations = {",
    '  cron_runtime: operation("Set a cron runtime.", "PUT", "/crons/:id/runtime"),',
    "};",
    "const call = (op: Op, path: string, query: string) => request(op.method, `/v1/admin${path}?${query}`, value, signal);",
    "",
  ].join("\n"),
  "plugins/web-ui/src/admin/spend.ts": [
    'export const load = (c) => c.api("GET", "/api/spend");',
    'export const audit = (c) => c.api("GET", "/api/audit");',
    'export const drop = (c, id) => c.api("DELETE", "/api/crons/" + encodeURIComponent(id));',
    "",
  ].join("\n"),
  "plugins/web-ui/src/admin/sections.ts": [
    "const adminApi = (base, method, path) =>",
    '  webFetch(base + (path.startsWith("/api/") ? path.slice("/api".length) : path), { method });',
    "",
  ].join("\n"),
  "plugins/web-ui/src/things.ts": [
    'export const list = () => api("/api/things");',
    'export const archive = (id) => coreFetch("GET", `/v1/things/${id}/archive`);',
    "export const note = (id) => api(`/api/notes/${id}`);",
    "",
  ].join("\n"),
  "plugins/portal/src/notes.ts": ["export const note = (id) => api(`/api/notes/${id}`);", ""].join("\n"),
  "plugins/web-ui/src/verbs.ts": [
    'export function flip(id, verb: "enable" | "disable") { return coreFetch("POST", `/v1/things/${id}/${verb}`); }',
    'export const both = ["a", "b"].map((x) => coreFetch("GET", `/v1/stats/${x}`));',
    'function pick(): "gmail" | null { return null; }',
    'export function sent() { const p = pick(); return coreFetch("GET", `/v1/mail/${p}`); }',
    'export function stop(on) { const path = sign(`/v1/stop${on ? "/now" : ""}`); return send(path, "POST"); }',
    'const ALLOWED = "/v1/allowed";',
    "export const allowed = (email) => sign(`${ALLOWED}?email=${email}`);",
    "",
  ].join("\n"),
  "plugins/web-ui/src/more.ts": [
    'export const show = (id) => coreFetch("GET", `/v1/things/${id}`);',
    'export function one() { const p = "/v1/stats"; return load(p); }',
    'export function two(m) { const p = "/v1/things/pending"; return forward(req, res, principal, m, p); }',
    'export function three(how) { return forward(req, res, principal, how, "/v1/things"); }',
    "",
  ].join("\n"),
};

function fixture(change: (files: Record<string, string>) => void = () => {}): Tree {
  const files = { ...FIXTURE };
  change(files);
  return fileTree(files);
}

test("caller control: a call by method and path reaches the route of that shape, a variable segment reaches only a parameter segment unless its values are written as a literal union type, a mapped string array, a function's literal return type, a two-string choice or a string constant, a name means its nearest declaration, a call with more arguments and no method literal is no GET, an admin screen under web-ui's admin directory reaches a /v1/admin route, by an /api/ path or one relative to the admin base, only through the browser alias that a route marked browser earns, and an AI admin tool's path is under /v1/admin", () => {
  assert.deepEqual(uncalled(callsIn(fixture())), [
    "route:GET /v1/things",
    "route:GET /v1/things/pending",
    "route:POST /v1/things/:id/update",
    "route:POST /v1/things/:id/archive",
    "route:GET /v1/admin/audit",
    "route:DELETE /v1/admin/crons/:id",
  ]);
  const called = callsIn(
    fixture((files) => {
      files["plugins/web-ui/src/things.ts"] = [
        'export const list = () => coreFetch("GET", "/v1/things?limit=5" as string);',
        'export const archive = (id) => coreFetch("POST", "/v1/things/" + id + "/archive");',
        "",
      ].join("\n");
    }),
  ).callers;
  assert.deepEqual(called.get("route:GET /v1/things"), ["plugins/web-ui/src/things.ts"]);
  assert.deepEqual(called.get("route:POST /v1/things/:id/archive"), ["plugins/web-ui/src/things.ts"]);
  assert.deepEqual(called.get("route:GET /v1/admin/spend"), ["plugins/web-ui/src/admin/spend.ts"]);
  const outside = callsIn(
    fixture((files) => {
      files["plugins/web-ui/src/spend.ts"] = 'export const load = (c) => c.api("GET", "/api/spend");\n';
    }),
  ).callers;
  assert.deepEqual(outside.get("route:GET /v1/admin/spend"), ["plugins/web-ui/src/admin/spend.ts"]);
  const bare = callsIn(
    fixture((files) => {
      files["plugins/web-ui/src/admin/spend.ts"] = [
        'export const load = (c) => c.api("GET", "/spend");',
        'export const audit = (c) => c.api("GET", "/audit");',
        "",
      ].join("\n");
    }),
  ).callers;
  assert.deepEqual(bare.get("route:GET /v1/admin/spend"), ["plugins/web-ui/src/admin/spend.ts"]);
  assert.equal(bare.has("route:GET /v1/admin/audit"), false);
  assert.deepEqual(called.get("route:PUT /v1/admin/crons/:id/runtime"), ["src/tools/admin.ts"]);
  assert.deepEqual(callsIn(fixture()).callers.get("route:GET /v1/web/notes/:id"), ["plugins/web-ui/src/things.ts"]);
  assert.deepEqual(called.get("route:GET /v1/things/:id"), ["plugins/web-ui/src/more.ts"]);
  assert.deepEqual(called.get("route:GET /v1/stats"), ["plugins/web-ui/src/more.ts"]);
  for (const route of [
    "POST /v1/things/:id/enable",
    "POST /v1/things/:id/disable",
    "GET /v1/stats/a",
    "GET /v1/stats/b",
    "GET /v1/mail/gmail",
    "POST /v1/stop",
    "POST /v1/stop/now",
    "GET /v1/allowed",
  ])
    assert.deepEqual(called.get(`route:${route}`), ["plugins/web-ui/src/verbs.ts"], route);
});

test("caller wrapped-map control: a wrapped admin table mapped to add browser earns every entry its browser alias, a map that adds any other field is unread, and admin routes none of which carries browser stop the gate", () => {
  const wrapped = (map: string) =>
    fixture((files) => {
      files["src/api/routes/grants.ts"] = [
        "const routes: Route<ApiCtx>[] = [",
        "  ...withAdmin([",
        '    { method: "GET", path: "/v1/admin/grants", auth: "either", handle: grants },',
        '    { method: "DELETE", path: "/v1/admin/grants/:id", auth: "either", handle: revoke },',
        `  ])${map},`,
        "];",
        "",
      ].join("\n");
      files["plugins/web-ui/src/admin/grants.ts"] = [
        'export const list = (c) => c.api("GET", "/api/grants");',
        'export const revoke = (c, id) => c.api("DELETE", `/api/grants/${id}`);',
        "",
      ].join("\n");
    });
  const called = callsIn(wrapped('.map((route) => ({ ...route, browser: "self" as const }))')).callers;
  assert.deepEqual(called.get("route:GET /v1/admin/grants"), ["plugins/web-ui/src/admin/grants.ts"]);
  assert.deepEqual(called.get("route:DELETE /v1/admin/grants/:id"), ["plugins/web-ui/src/admin/grants.ts"]);
  assert.throws(
    () => callsIn(wrapped('.map((route) => ({ ...route, browser: true, auth: "public" }))')),
    /unread route map/,
  );
  assert.throws(
    () =>
      callsIn(
        fixture((files) => {
          files["src/api/routes/things.ts"] = files["src/api/routes/things.ts"]!.replaceAll("browser: true, ", "");
        }),
      ),
    /browser を持つものが 0 本/,
  );
});

test("caller choice control: both values of a conditional path are read, and an admin screen's query after the resource still reaches the browser alias", () => {
  const called = callsIn(
    fixture((files) => {
      files["plugins/web-ui/src/admin/pick.ts"] =
        'export const pick = (c, on) => c.api("GET", on ? "/api/spend?limit=1" : "/v1/things/pending");\n';
    }),
  ).callers;
  assert.ok(called.get("route:GET /v1/admin/spend")?.includes("plugins/web-ui/src/admin/pick.ts"));
  assert.ok(called.get("route:GET /v1/things/pending")?.includes("plugins/web-ui/src/admin/pick.ts"));
});

test("caller scope control: a name means its nearest declaration, and a destructured parameter, a catch variable or a loop variable of that name shadows an outer constant", () => {
  const withCall = (call: string) =>
    callsIn(
      fixture((files) => {
        files["plugins/web-ui/src/scoped.ts"] = `const p = "/v1/things";\n${call}\n`;
      }),
    ).callers.get("route:GET /v1/things");
  assert.deepEqual(withCall('export const b = () => coreFetch("GET", p);'), ["plugins/web-ui/src/scoped.ts"]);
  for (const call of [
    'export function a({ p }) { return coreFetch("GET", p); }',
    'try { go(); } catch (p) { coreFetch("GET", p); }',
    'export function c(xs) { for (const p of xs) coreFetch("GET", p); }',
  ])
    assert.equal(withCall(call), undefined, call);
  const inner = callsIn(
    fixture((files) => {
      files["plugins/web-ui/src/scoped.ts"] = [
        'function kind(): "gmail" { return "gmail"; }',
        'export function other() { function kind(): "slack" { return "slack"; } return kind(); }',
        'export function sent() { const k = kind(); return coreFetch("GET", `/v1/mail/${k}`); }',
        "",
      ].join("\n");
    }),
  ).callers;
  assert.deepEqual(inner.get("route:GET /v1/mail/gmail"), [
    "plugins/web-ui/src/scoped.ts",
    "plugins/web-ui/src/verbs.ts",
  ]);
});

test("caller piece control: a path's head follows its names and a piece after the head takes the string literal values of its type, else stands for any segment", () => {
  const called = callsIn(
    fixture((files) => {
      files["plugins/web-ui/src/pieces.ts"] = [
        'export const leaves = (["a", "b"] as const).map((leaf) => coreFetch("GET", `/v1/stats/${leaf}`));',
        'export function on(rest: string) { const at = rest.lastIndexOf("/"); const id = rest.slice(at + 1); return coreFetch("POST", `/v1/things/${id}/enable`); }',
        'export function off(id: string) { const base = "/v1/things/" + id; return coreFetch("POST", base + "/archive"); }',
        "",
      ].join("\n");
    }),
  ).callers;
  for (const route of [
    "GET /v1/stats/a",
    "GET /v1/stats/b",
    "POST /v1/things/:id/enable",
    "POST /v1/things/:id/archive",
  ])
    assert.ok(called.get(`route:${route}`)?.includes("plugins/web-ui/src/pieces.ts"), route);
});

test("undecided call control: a call that reaches a route by path with no method literal and a non-literal argument before the path is named, never dropped", () => {
  assert.deepEqual(callsIn(fixture()).undecided, [
    "plugins/web-ui/src/more.ts forward(/v1/things)",
    "plugins/web-ui/src/more.ts forward(/v1/things/pending)",
  ]);
});

test("caller body control: an object after the path that holds only fetch options means GET, and one that holds anything else is a request body, so the call's method is undecided", () => {
  const calls = callsIn(
    fixture((files) => {
      files["plugins/portal/src/assert.ts"] = [
        'export const allowed = (config) => postAssertion(config, "/v1/allowed", { purpose: "allowed" });',
        'export const stats = (signal) => fetch("/v1/stats", { headers: {}, signal });',
        "",
      ].join("\n");
    }),
  );
  assert.ok(!(calls.callers.get("route:GET /v1/allowed") ?? []).includes("plugins/portal/src/assert.ts"));
  assert.ok(calls.undecided.includes("plugins/portal/src/assert.ts postAssertion(/v1/allowed)"));
  assert.ok((calls.callers.get("route:GET /v1/stats") ?? []).includes("plugins/portal/src/assert.ts"));
});

test("caller resolve control: a path through a long chain of names is read, and names that refer to each other end", () => {
  const called = callsIn(
    fixture((files) => {
      files["plugins/web-ui/src/chain.ts"] = [
        'const p1 = "/v1/things/pending";',
        ...[2, 3, 4, 5, 6, 7].map((n) => `const p${n} = p${n - 1};`),
        'export const go = () => coreFetch("GET", p7);',
        "const a = sign(b);",
        "const b = sign(a);",
        'export const loop = () => coreFetch("GET", a);',
        "",
      ].join("\n");
    }),
  ).callers;
  assert.deepEqual(called.get("route:GET /v1/things/pending"), ["plugins/web-ui/src/chain.ts"]);
});

test("caller footing control: the browser alias's admin guard, its admin path, the admin tools' base path, the admin screens' base path, or every core route gone is an error, never every route uncalled", () => {
  for (const [file, from] of [
    ["src/api/browser-session.ts", 'route.browser && route.path.startsWith("/v1/admin/")'],
    ["src/api/browser-session.ts", "export const API_ALIASES"],
    ["src/api/browser-session.ts", '`${route.method} /api/admin/${route.path.slice("/v1/admin/".length)}`'],
    ["src/tools/admin.ts", "`/v1/admin${path}?${query}`"],
    ["plugins/web-ui/src/admin/sections.ts", 'base + (path.startsWith("/api/") ? path.slice("/api".length) : path)'],
  ] as const)
    assert.throws(
      () =>
        callsIn(
          fixture((files) => {
            files[file] = files[file]!.replace(from, "x");
          }),
        ).callers,
      from,
    );
  assert.throws(
    () =>
      callsIn(
        fixture((files) => {
          files["src/api/routes/things.ts"] = "export const thingRoutes = [];\n";
        }),
      ).callers,
    /0 件/,
  );
});
