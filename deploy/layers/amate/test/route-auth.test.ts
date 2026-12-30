import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { REPO, judge, routeSources, tablesIn, type Entry } from "./route-tables.ts";
import { fileTree, routesIn } from "../surfaces.ts";

function describe(entries: Entry[]): string {
  return entries.map((e) => `${e.file} ${e.table}: ${e.label}`).join("\n");
}

const PUBLIC = [
  "index.ts rawRoutes: GET /healthz",
  "index.ts rawRoutes: GET /readyz",
  "admin.ts routes: POST /v1/slack/managed/installation",
  "admin.ts routes: DELETE /v1/slack/managed/installation",
  "admin.ts routes: POST /v1/slack/managed/events",
  "apps.ts appRawRoutes: match serveAppGit",
  "apps.ts appRawRoutes: GET /v1/apps/export",
  "connectors.ts connectorRoutes: GET /v1/app-return",
  "webhooks.ts webhookRawRoutes: POST /v1/webhooks/incoming/:id",
  "slack-events.ts slackEventRawRoutes: POST /slack/events",
  "loop-ingress.ts loopIngressRawRoutes: POST /v1/loop-ingress/:id",
  "gmail-push.ts gmailPushRoutes: POST /v1/gmail/push",
  "harness-sessions.ts harnessSessionRoutes: POST SANDBOX_RELEASE_NOTICE_PATH",
  "gmail-push.ts gmailPushRoutes: POST /v1/composio/push",
  "loop-ingress.ts loopIngressRawRoutes: POST /v1/loop-ingress/gmail",
  "generic-chat-events.ts genericChatEventRawRoutes: POST /v1/surfaces/generic-chat/events",
  "generic-chat-events.ts genericChatEventRawRoutes: POST /v1/surfaces/ando/events",
  "generic-chat-events.ts genericChatEventRawRoutes: POST /v1/surfaces/teams/activities",
  "index.ts rawRoutes: GET /v1/spend/export",
  "session-sharing.ts sessionSharingRoutes: GET /v1/public-shares/:token/files/:fileId",
  "session-sharing.ts sessionSharingRoutes: GET /v1/web/shares/external/:token",
  "admin.ts routes: GET /v1/slack/oauth/callback",
  "slack-events.ts slackEventRawRoutes: POST /slack/events/app/:target",
  "desktop-download.ts desktopDownloadRoutes: GET /v1/web/desktop/download",
];

test("every entry of every typed route table says who may call it", () => {
  const report = judge(routeSources());
  assert.ok(
    report.tables >= 30,
    `only ${report.tables} typed route tables found under src/api/routes — the walk has lost the tables, not the other way round`,
  );
  const forms = ["path", "match", "spread", "derived", "unknown"].map(
    (f) => `${f} ${report.entries.filter((e) => e.form === f).length}`,
  );
  assert.equal(
    report.entries.filter((e) => e.form === "unknown").length,
    0,
    `entries the gate cannot read (${forms.join(", ")}):\n${describe(report.entries.filter((e) => e.form === "unknown"))}`,
  );
  assert.equal(
    report.missingAuth.length,
    0,
    `route entries without auth (${forms.join(", ")}):\n${describe(report.missingAuth)}`,
  );
  assert.deepEqual(
    report.entries.filter((e) => e.label.includes("${")),
    [],
    "a fanned-out spread left a template path unfilled",
  );
  assert.equal(
    report.spreadsOfUnknownTables.length,
    0,
    `tables composed from something that is not a typed route table:\n${describe(report.spreadsOfUnknownTables)}`,
  );
  assert.equal(
    report.derivedFromUnknownTables.length,
    0,
    `tables derived from something that is not a typed route table:\n${describe(report.derivedFromUnknownTables)}`,
  );
});

test("a table derived from a walked table passes, one derived from anything else is caught", () => {
  const source = new Map([
    [
      "admin.ts",
      [
        'const routes: ReadonlyArray<Route<ApiCtx>> = [{ method: "GET", path: "/v1/admin", auth: "either", handle: list }];',
        "export const adminRoutes: ReadonlyArray<Route<ApiCtx>> = routes.map((r) => ({ ...r, handle: timed(r.handle) }));",
        "export const legacyRoutes: ReadonlyArray<Route<ApiCtx>> = fromPlugin(registry);",
        "export const wrappedRoutes: ReadonlyArray<Route<ApiCtx>> = wrap(routes);",
      ].join("\n"),
    ],
  ]);
  const report = judge(source);
  assert.equal(report.tables, 4);
  assert.deepEqual(
    report.derivedFromUnknownTables.map((e) => e.table),
    ["legacyRoutes", "wrappedRoutes"],
  );
  assert.equal(report.missingAuth.length, 0);
});

const AUDIENCES = new Set(
  [
    ...readFileSync(join(REPO, "src/auth/capability-token.ts"), "utf8").matchAll(
      /^export const ([A-Z][A-Z0-9_]*_AUD) = "[^"]+";$/gm,
    ),
  ].map((m) => m[1]!),
);

function importedAudiences(source: string): Set<string> {
  const names = new Set<string>();
  for (const m of source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"(?:\.\.\/)+auth\/capability-token\.ts"/g))
    for (const name of m[1]!.split(",")) names.add(name.trim());
  return names;
}

function opaqueAuth(entries: Entry[], sources: Map<string, string>, audiences: Set<string>): Entry[] {
  const literal = /^"(?:public|source|either)"$|^\{\s*aud:\s*"[^"]+"\s*(?:,\s*bearer:\s*true\s*)?,?\s*\}$/;
  return entries.filter((e) => {
    if (e.auth === null || literal.test(e.auth)) return false;
    const name = /^\{\s*aud:\s*([A-Z][A-Z0-9_]*_AUD)\s*(?:,\s*bearer:\s*true\s*)?,?\s*\}$/.exec(e.auth)?.[1];
    return !name || !audiences.has(name) || !importedAudiences(sources.get(e.file) ?? "").has(name);
  });
}

test("an audience named by a constant counts as a literal only when capability-token.ts exports it and the route imports it from there", () => {
  const sources = new Map([
    [
      "things.ts",
      [
        'import { THING_AUD } from "../../auth/capability-token.ts";',
        'const LOCAL_AUD = "public";',
        "export const thingRoutes: ReadonlyArray<Route<ApiCtx>> = [",
        '  { method: "POST", path: "/v1/things", auth: { aud: THING_AUD }, handle: createThing },',
        '  { method: "POST", path: "/v1/fake", auth: { aud: FAKE_AUD }, handle: fakeThing },',
        '  { method: "POST", path: "/v1/local", auth: { aud: LOCAL_AUD }, handle: localThing },',
        '  { method: "POST", path: "/v1/plain", auth: { aud: "plain" }, handle: plainThing },',
        "];",
      ].join("\n"),
    ],
  ]);
  const report = judge(sources);
  assert.equal(report.entries.length, 4);
  assert.deepEqual(
    opaqueAuth(report.entries, sources, new Set(["THING_AUD", "LOCAL_AUD"])).map((e) => e.label),
    ["POST /v1/fake", "POST /v1/local"],
  );
});

test("the public routes are exactly the ones this layer has read", () => {
  const sources = routeSources();
  const report = judge(sources);
  assert.ok(AUDIENCES.size >= 7, `only ${AUDIENCES.size} audiences read from capability-token.ts`);
  const opaque = opaqueAuth(report.entries, sources, AUDIENCES);
  assert.equal(opaque.length, 0, `auth that is not a literal, so public cannot be counted:\n${describe(opaque)}`);
  const found = report.entries.filter((e) => e.auth === '"public"').map((e) => `${e.file} ${e.table}: ${e.label}`);
  assert.deepEqual(found.sort(), [...PUBLIC].sort());
});

test("a route only ever runs through route.ts, and only server.ts asks it to", () => {
  const files = readdirSync(join(REPO, "src"), { recursive: true })
    .map(String)
    .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));
  const NOT_A_ROUTE =
    /\bslack\.handle\(ctx\.req, ctx\.res, ctx\.body\)|routes\.map\(\(route\) => \(\{\s*\.\.\.route,[^]*?\broute\.handle\(ctx\)/g;
  const handleCallers = files.filter((f) =>
    /\.handle\(/.test(readFileSync(join(REPO, "src", f), "utf8").replace(NOT_A_ROUTE, "")),
  );
  assert.deepEqual(handleCallers, ["api/routes/route.ts"]);
  const askers = files.filter((f) => {
    const text = readFileSync(join(REPO, "src", f), "utf8");
    const imports = [...text.matchAll(/import\s*\{([^}]*)\}\s*from\s*"[^"]*\/route\.ts"/g)];
    const values = imports
      .flatMap((m) => m[1]!.split(",").map((s) => s.trim()))
      .filter((s) => s && !s.startsWith("type "));
    return values.some((s) => ["run", "dispatch", "findRoute"].includes(s));
  });
  assert.deepEqual(askers, ["api/browser-session.ts", "api/server.ts"]);
});

test("an entry that forgets auth is caught, even when a nested object mentions it", () => {
  const source = new Map([
    [
      "x.ts",
      [
        "export const xRoutes: ReadonlyArray<Route<ApiCtx>> = [",
        '  { method: "GET", path: "/v1/x", auth: "either", handle: listX },',
        '  { method: "POST", path: "/v1/x", handle: ({ res }) => sendJson(res, 200, { auth: "public", ok: true }) },',
        '  { match: (m, p) => m === "GET" && p.startsWith("/v1/y/"), auth: "source", handle: serveY },',
        "];",
      ].join("\n"),
    ],
  ]);
  const report = judge(source);
  assert.equal(report.tables, 1);
  assert.deepEqual(
    report.entries.map((e) => e.form),
    ["path", "path", "match"],
  );
  assert.deepEqual(
    report.missingAuth.map((e) => e.label),
    ["POST /v1/x"],
  );
});

test("a table composed from something that is not a typed table is caught", () => {
  const source = new Map([
    [
      "a.ts",
      'export const aRoutes: ReadonlyArray<Route<ApiCtx>> = [\n  { method: "GET", path: "/a", auth: "either", handle: a },\n];',
    ],
    ["index.ts", "export const apiRoutes: ReadonlyArray<Route<ApiCtx>> = [\n  ...aRoutes,\n  ...legacyRoutes,\n];"],
  ]);
  const report = judge(source);
  assert.deepEqual(
    report.spreadsOfUnknownTables.map((e) => e.label),
    ["legacyRoutes"],
  );
  assert.equal(report.missingAuth.length, 0);
});

test("strings, comments and nested brackets inside an entry do not confuse the walk", () => {
  const source = new Map([
    [
      "z.ts",
      [
        "const zRoutes: ReadonlyArray<Route<BaseCtx>> = [",
        '  { match: (_m, p) => p === "/v1/z,{" || p.startsWith("/z/["), auth: { aud: "z-broker" }, handle: z },',
        '  // { method: "GET", path: "/ghost", handle: ghost },',
        '  { method: "GET", path: "/v1/z/:id", auth: "public", handle: (c) => f(c, { deep: [1, { auth: 1 }] }) },',
        "];",
      ].join("\n"),
    ],
  ]);
  const report = judge(source);
  assert.deepEqual(
    report.entries.map((e) => e.label),
    ["match z", "GET /v1/z/:id"],
  );
  assert.deepEqual(
    report.entries.map((e) => e.auth),
    ['{ aud: "z-broker" }', '"public"'],
  );
  assert.equal(report.missingAuth.length, 0);
});

test("a spread that fans a list of names out into entries yields one entry per name, and a spread of a wrapper call yields the entries of its last array", () => {
  const source = new Map([
    [
      "s.ts",
      [
        "export const sRoutes: ReadonlyArray<Route> = [",
        '  { method: "POST", path: "/v1/s", auth: "source", handle: make },',
        '  ...(["shared", "public"] as const).flatMap((prefix): Route[] => {',
        '    const actor = prefix === "shared" ? ("query.viewer" as const) : undefined;',
        "    return [",
        '      { method: "GET", path: `/v1/${prefix}/:token`, actor, auth: "source", handle: read },',
        '      { method: "GET", path: `/v1/${prefix}/:token/files/:fileId`, actor, auth: "source", handle: read },',
        "    ];",
        "  }),",
        '  ...withAudit("s", [{ method: "GET", path: "/v1/w", auth: "source", handle: w }]),',
        '  ...withActor<ApiCtx>("body.principalId", [{ method: "DELETE", path: "/v1/t", auth: "source", handle: t }]),',
        "];",
      ].join("\n"),
    ],
  ]);
  const report = judge(source);
  assert.deepEqual(
    report.entries.map((e) => e.label),
    [
      "POST /v1/s",
      "GET /v1/shared/:token",
      "GET /v1/shared/:token/files/:fileId",
      "GET /v1/public/:token",
      "GET /v1/public/:token/files/:fileId",
      "GET /v1/w",
      "DELETE /v1/t",
    ],
  );
  assert.equal(report.missingAuth.length, 0);
});

test("a fan read through .flatMap over a literal list, with or without as const, yields one entry per name", () => {
  const source = new Map([
    [
      "f.ts",
      [
        "export const fRoutes: ReadonlyArray<Route> = [",
        '  ...["m", "n"].flatMap(function (kind) { return [{ method: "GET", path: `/v1/${kind}`, auth: "source", handle: read }]; }),',
        '  ...(["x"] as const).flatMap(kind => [{ method: "POST", path: `/v1/${kind}/${kind}`, auth: "source", handle: read }]),',
        "];",
      ].join("\n"),
    ],
  ]);
  const report = judge(source);
  assert.deepEqual(
    report.entries.map((e) => e.label),
    ["GET /v1/m", "GET /v1/n", "POST /v1/x/x"],
  );
  assert.equal(report.missingAuth.length, 0);
  assert.equal(report.spreadsOfUnknownTables.length, 0);
});

test("a fan the walk does not read is reported, not kept as a template", () => {
  const entry = '[{ method: "GET", path: `/v1/${kind}`, auth: "source", handle: read }]';
  const unread = [
    `["a", B].flatMap((kind) => ${entry})`,
    `[A, B].flatMap((kind) => ${entry})`,
    `[].flatMap((kind) => ${entry})`,
    `["a"].flatMap(({ length: kind }) => ${entry})`,
    `["a"].map((kind) => ${entry}).flat()`,
    `LATER.flatMap((kind) => ${entry})`,
    '["a"].flatMap((kind) => [{ method: "GET", path: "/v1/" + kind, auth: "source", handle: read }])',
    `wrap([...["a"].flatMap((kind) => ${entry})])`,
  ];
  const source = new Map([
    [
      "g.ts",
      [
        'let LATER = ["a"];',
        "export const gRoutes: ReadonlyArray<Route> = [",
        ...unread.map((u) => `  ...${u},`),
        "];",
      ].join("\n"),
    ],
  ]);
  const report = judge(source);
  assert.deepEqual(
    report.entries.map((e) => e.form),
    unread.map(() => "spread"),
  );
  assert.equal(report.spreadsOfUnknownTables.length, unread.length);
});

test("a fan over a constant list of the same file, a template hole named by an imported string constant, and an auth constant are read as the routes they make", () => {
  const source = new Map([
    [
      "m.ts",
      [
        'import { SANDBOX_MODEL_PREFIX, CAPABILITY_HEADER } from "../contract.ts";',
        'const AUTH = { aud: "m", bearer: true } as const;',
        'const PATHS = ["/a", "/b"] as const;',
        "export const mRoutes: Route[] = [",
        '  { method: "GET", path: `${SANDBOX_MODEL_PREFIX}/list`, auth: AUTH, handle: list },',
        '  ...PATHS.map((path): Route => ({ method: "POST", path: `${SANDBOX_MODEL_PREFIX}${path}`, auth: AUTH, handle: (ctx) => proxy(ctx, path) })),',
        '  { method: "GET", path: `/x/${UNKNOWN}`, auth: AUTH, handle: list },',
        "];",
      ].join("\n"),
    ],
  ]);
  const report = judge(source);
  assert.deepEqual(
    report.entries.map((e) => [e.form, e.label, e.auth]),
    [
      ["path", "GET /v1/sandbox-model/list", '{ aud: "m", bearer: true }'],
      ["path", "POST /v1/sandbox-model/a", '{ aud: "m", bearer: true }'],
      ["path", "POST /v1/sandbox-model/b", '{ aud: "m", bearer: true }'],
      ["path", "GET `/x/${UNKNOWN}`", '{ aud: "m", bearer: true }'],
    ],
  );
});

test("a version's routes take an imported constant from that version's tree, not from the checkout on disk", () => {
  const tree = fileTree({
    "src/api/contract.ts": 'export const SANDBOX_MODEL_PREFIX = "/v1/older-model";',
    "src/api/routes/m.ts": [
      'import { SANDBOX_MODEL_PREFIX } from "../contract.ts";',
      "export const mRoutes: Route[] = [",
      '  { method: "GET", path: `${SANDBOX_MODEL_PREFIX}/list`, auth: { aud: "m" }, handle: list },',
      "];",
    ].join("\n"),
  });
  assert.deepEqual([...routesIn(tree).keys()], ["GET /v1/older-model/list"]);
});

test("a name the route's own scope declares is read as that scope's value, and a lower-case file constant is read too", () => {
  const tree = fileTree({
    "src/api/routes/m.ts": [
      'const PREFIX = "/v1/outer";',
      'const base = "/v1/lower";',
      "export const mRoutes: Route[] = [",
      '  { method: "GET", path: `${base}/list`, auth: { aud: "m" }, handle: list },',
      '  ...(["/v1/a", "/v1/b"] as const).map((PREFIX) => ({ method: "GET", path: `${PREFIX}/y`, auth: { aud: "m" }, handle: list })),',
      "];",
    ].join("\n"),
  });
  assert.deepEqual([...routesIn(tree).keys()], ["GET /v1/lower/list", "GET /v1/a/y", "GET /v1/b/y"]);
});

test("an array without as const is not read as the routes it would fan, since a call can change it", () => {
  const tree = fileTree({
    "src/api/routes/m.ts": [
      'const KINDS = ["a", "b"];',
      "KINDS.pop();",
      'const MORE = ["c"] as string[];',
      "export const mRoutes: Route[] = [",
      '  ...KINDS.map((k) => ({ method: "GET", path: `/v1/${k}`, auth: { aud: "m" }, handle: list })),',
      '  ...MORE.map((k) => ({ method: "GET", path: `/v1/${k}`, auth: { aud: "m" }, handle: list })),',
      '  { method: "GET", path: "/v1/fixed", auth: { aud: "m" }, handle: list },',
      "];",
    ].join("\n"),
  });
  assert.deepEqual([...routesIn(tree).keys()], ["GET /v1/fixed"]);
});

test("a const that shares its name with an interface is read, and a hole with spaces inside is filled whole", () => {
  const tree = fileTree({
    "src/api/routes/m.ts": [
      "interface PREFIX { a: string }",
      'const PREFIX = "/v1/merged";',
      "export const mRoutes: Route[] = [",
      '  { method: "GET", path: `${PREFIX}/list`, auth: { aud: "m" }, handle: list },',
      '  ...(["a", "b"] as const).map((k) => ({ method: "GET", path: `${ PREFIX }/${k}`, auth: { aud: "m" }, handle: list })),',
      "];",
    ].join("\n"),
  });
  assert.deepEqual([...routesIn(tree).keys()], ["GET /v1/merged/list", "GET /v1/merged/a", "GET /v1/merged/b"]);
});

test("a declared constant is not read, since no value of it exists when the routes run", () => {
  const route = (name: string, specifier: string) =>
    [
      `import { PREFIX } from "${specifier}";`,
      `export const ${name}Routes: Route[] = [`,
      `  { method: "GET", path: \`\${PREFIX}/${name}\`, auth: { aud: "m" }, handle: list },`,
      "];",
    ].join("\n");
  const tree = fileTree({
    "src/api/dts.d.ts": 'export const PREFIX = "/v1/declared";',
    "src/api/dts.js": 'export const PREFIX = "/v1/real";',
    "src/api/mts.d.mts": 'export const PREFIX = "/v1/declared";',
    "src/api/mts.mjs": 'export const PREFIX = "/v1/real";',
    "src/api/cts.d.cts": 'export declare const PREFIX = "/v1/declared";',
    "src/api/cts.cjs": 'export const PREFIX = "/v1/real";',
    "src/api/ambient.ts": 'export declare const PREFIX = "/v1/declared";',
    "src/api/routes/a.ts": route("a", "../dts.js"),
    "src/api/routes/b.ts": route("b", "../mts.mjs"),
    "src/api/routes/c.ts": route("c", "../cts.cjs"),
    "src/api/routes/d.ts": route("d", "../ambient.ts"),
    "src/api/routes/e.ts": [
      'declare const PREFIX = "/v1/declared";',
      "export const eRoutes: Route[] = [",
      '  { method: "GET", path: `${PREFIX}/e`, auth: { aud: "m" }, handle: list },',
      "];",
    ].join("\n"),
  });
  assert.deepEqual([...routesIn(tree).keys()].sort(), [
    "GET `${PREFIX}/a`",
    "GET `${PREFIX}/b`",
    "GET `${PREFIX}/c`",
    "GET `${PREFIX}/d`",
    "GET `${PREFIX}/e`",
  ]);
});

test("an import written with .js, without an extension or as a directory takes the file TypeScript resolves it to", () => {
  const route = (name: string, specifier: string) =>
    [
      `import { PREFIX } from "${specifier}";`,
      `export const ${name}Routes: Route[] = [`,
      `  { method: "GET", path: \`\${PREFIX}/${name}\`, auth: { aud: "m" }, handle: list },`,
      "];",
    ].join("\n");
  const tree = fileTree({
    "src/api/base.ts": 'export const PREFIX = "/v1/base";',
    "src/api/dir/index.ts": 'export const PREFIX = "/v1/dir";',
    "src/api/routes/js.ts": route("js", "../base.js"),
    "src/api/routes/bare.ts": route("bare", "../base"),
    "src/api/routes/folder.ts": route("folder", "../dir"),
  });
  assert.deepEqual([...routesIn(tree).keys()].sort(), ["GET /v1/base/bare", "GET /v1/base/js", "GET /v1/dir/folder"]);
});

test("a block's own const, a parameter over an imported name and another file's object are not replaced by a file constant", () => {
  const files: Record<string, string> = {
    "src/api/base.ts": [
      'export const BASE = "/v1/base";',
      'const AUD = "base";',
      "export const AUTH = { aud: AUD };",
    ].join("\n"),
    "src/api/routes/m.ts": [
      'import { AUTH, BASE as B } from "../base.ts";',
      'const PREFIX = "/v1/outer";',
      "export const mRoutes: Route[] = [",
      '  ...(["a", "b"] as const).map((k) => {',
      '    const PREFIX = "/v1/in";',
      '    return { method: "GET", path: `${PREFIX}/${k}`, auth: { aud: "m" }, handle: list };',
      "  }),",
      '  ...(["/v1/c", "/v1/d"] as const).map((B) => ({ method: "GET", path: `${B}/y`, auth: { aud: "m" }, handle: list })),',
      '  { method: "GET", path: `${PREFIX}/z`, auth: AUTH, handle: list },',
      "];",
    ].join("\n"),
  };
  assert.deepEqual([...routesIn(fileTree(files)).keys()], ["GET /v1/c/y", "GET /v1/d/y", "GET /v1/outer/z"]);
  const entries = tablesIn("src/api/routes/m.ts", files["src/api/routes/m.ts"]!, (path) => files[path]).flatMap(
    (table) => table.entries,
  );
  assert.deepEqual(
    entries.map((entry) => [entry.form, entry.auth]),
    [
      ["spread", null],
      ["path", '{ aud: "m" }'],
      ["path", '{ aud: "m" }'],
      ["path", "AUTH"],
    ],
  );
});

test("an imported name takes the value its file exports under that name, and a const the file does not export is left unread", () => {
  const route = (from: string) =>
    [
      `import { PREFIX } from "../${from}.ts";`,
      "export const mRoutes: Route[] = [",
      '  { method: "GET", path: `${PREFIX}/list`, auth: { aud: "m" }, handle: list },',
      "];",
    ].join("\n");
  const tree = fileTree({
    "src/api/renamed.ts": 'const PREFIX = "/v1/internal";\nconst PUBLIC = "/v1/public";\nexport { PUBLIC as PREFIX };',
    "src/api/hidden.ts": 'const PREFIX = "/v1/private";',
    "src/api/merged.ts": 'export interface PREFIX { a: string }\nexport const PREFIX = "/v1/merged";',
    "src/api/routes/a.ts": route("renamed"),
    "src/api/routes/b.ts": route("hidden"),
    "src/api/routes/c.ts": route("merged"),
  });
  assert.deepEqual([...routesIn(tree).keys()], ["GET /v1/public/list", "GET `${PREFIX}/list`", "GET /v1/merged/list"]);
});

test("a fan whose callback returns in more than one place, or over an upper-case list that is not as const, is reported, not read as one of its returns", () => {
  const entry = (method: string, auth: string) =>
    `{ method: "${method}", path: \`/v1/x/\${kind}\`, auth: "${auth}", handle: read }`;
  const unread = [
    `TWO.map((kind): Route => { if (kind === "a") return ${entry("GET", "public")}; return ${entry("POST", "source")}; })`,
    `TWO.flatMap((kind) => { if (kind === "a") return [${entry("GET", "public")}]; return [${entry("POST", "source")}]; })`,
    `["a", "b"].map(function (kind) { if (kind === "a") return ${entry("GET", "public")}; return ${entry("POST", "source")}; })`,
    `PUSHED.flatMap((kind) => [${entry("POST", "source")}])`,
  ];
  const source = new Map([
    [
      "h.ts",
      [
        'const TWO = ["a", "b"] as const;',
        'const PUSHED = ["a"];',
        'PUSHED.push("b");',
        "export const hRoutes: ReadonlyArray<Route> = [",
        ...unread.map((u) => `  ...${u},`),
        `  ...TWO.map((kind) => { const pick = () => { return 1; }; return ${entry("PUT", "source")}; }),`,
        "];",
      ].join("\n"),
    ],
  ]);
  const report = judge(source);
  assert.deepEqual(
    report.entries.map((e) => (e.form === "spread" ? "spread" : e.label)),
    [...unread.map(() => "spread"), "PUT /v1/x/a", "PUT /v1/x/b"],
  );
  assert.equal(report.spreadsOfUnknownTables.length, unread.length);
});
