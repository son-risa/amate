import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "./route-tables.ts";
import { businessSurfaces, entries, isBusinessNode } from "../requirements.ts";
import {
  GRID_KNOB_KINDS,
  KNOB_GRID,
  SURFACE_KINDS,
  bearsIdentity,
  catalog,
  relaysIn,
  pluginRoutesIn,
  envsIn,
  envProgramOf,
  knobsIn,
  gitTree,
  routesIn,
  uncountedIn,
  unreadEnvKeysIn,
  workTree,
  type Surface,
  fileTree,
  type Tree,
} from "../surfaces.ts";

const LAYER = join(REPO, "deploy/layers/amate");
const LIST = join(LAYER, "unbound-surfaces.txt");
const UNGRIDDED = join(LAYER, "ungridded-surfaces.txt");
const REQUIREMENTS = join(REPO, ".vicara/ledger/requirements.json");
const GRIDS = join(REPO, ".vicara/ledger/grids.json");

const COUNTS: Record<string, number> = {
  route: 471,
  "plugin-route": 69,
  tool: 26,
  "tool-action": 78,
  "agent-api": 2,
  "web-ui-view": 16,
  "web-ui-pane": 1,
  "admin-view": 26,
  env: 459,
  oauth: 9,
  "model-provider": 3,
  "custom-protocol": 5,
  "sandbox-backend": 11,
  trigger: 5,
  "webhook-scheme": 7,
  "loop-source": 3,
  sweeper: 47,
  plugin: 5,
  "outbound-host": 62,
  dependency: 89,
  spawn: 7,
  "identity-header": 32,
  "feature-flag": 11,
  "admin-setting": 33,
  "user-setting": 2,
};

const UNCOUNTED = { "outbound-host": 41, spawn: 43, "identity-header": 121 };

type Requirements = Record<string, { state: string; home?: string; surfaces?: string[] }>;

const idOf = (s: Surface): string => `${s.kind}:${s.key}`;

function requirementsOf(text: string): Requirements {
  return Object.fromEntries(
    Object.entries(JSON.parse(text) as Record<string, unknown>).filter(([id]) => !id.startsWith("_")),
  ) as Requirements;
}

function listed(text: string): string[] {
  return text.split("\n").filter((line) => line.trim() && !line.startsWith("#"));
}

function repeated(names: string[]): string[] {
  return [...new Set(names.filter((name, at) => names.indexOf(name) !== at))];
}

const isKnob = (key: string): boolean => GRID_KNOB_KINDS.includes(key.slice(0, key.indexOf(":")));

function knobRowsOf(text: string): Record<string, string[]> {
  const grid = entries<{ tables: Array<{ rows: Record<string, { surfaces?: string[] }> }> }>(GRIDS, text)[KNOB_GRID];
  return Object.fromEntries(
    (grid?.tables ?? []).flatMap((t) =>
      Object.entries(t.rows).map(([id, row]) => [id, (row.surfaces ?? []).filter(isKnob)]),
    ),
  );
}

function gridNamesOf(text: string): string[] {
  return Object.values(
    entries<{ tables?: Array<{ rows: Record<string, { surfaces?: string[] }> }> }>(GRIDS, text),
  ).flatMap((grid) => (grid.tables ?? []).flatMap((t) => Object.values(t.rows).flatMap((row) => row.surfaces ?? [])));
}

function gridScope(keys: string[], requirements: Requirements): string[] {
  const bound = businessSurfaces(requirements);
  return keys.filter((key) => bound.has(key) && !key.startsWith("env:"));
}

function gridCoverage(scope: string[], gridNames: string[], ungridded: string[]) {
  const known = new Set(scope);
  const named = new Set(gridNames);
  return {
    ungridded: scope.filter((key) => !named.has(key) && !ungridded.includes(key)),
    floating: ungridded.filter((key) => !known.has(key)),
    both: ungridded.filter((key) => named.has(key)),
    repeated: repeated(ungridded),
  };
}

function coverage(keys: string[], requirements: Requirements, list: string[], knobRows: Record<string, string[]> = {}) {
  const known = new Set(keys);
  const named = [
    ...Object.entries(requirements).flatMap(([id, r]) =>
      (r.surfaces ?? []).map((key) => [id, key, isBusinessNode(r)] as const),
    ),
    ...Object.entries(knobRows).flatMap(([id, surfaces]) =>
      surfaces.map((key) => [`${KNOB_GRID} ${id}`, key, true] as const),
    ),
  ];
  const binds = (id: string, key: string): boolean => id.startsWith(`${KNOB_GRID} `) === isKnob(key);
  const bound = new Set(named.filter(([id, key, current]) => current && binds(id, key)).map(([, key]) => key));
  return {
    unbound: keys.filter((key) => !bound.has(key) && !list.includes(key)),
    floating: [
      ...named.filter(([, key]) => !known.has(key)).map(([id, key]) => `${id} ${key}`),
      ...list.filter((key) => !known.has(key)).map((key) => `list ${key}`),
    ],
    misplaced: named.filter(([id, key]) => !binds(id, key)).map(([id, key]) => `${id} ${key}`),
    both: list.filter((key) => bound.has(key)),
    repeated: [...repeated(named.map(([, key]) => key)), ...repeated(list)],
  };
}

function unreadable(lines: string[]): string[] {
  return lines.filter((line) => !(SURFACE_KINDS as readonly string[]).includes(line.slice(0, line.indexOf(":"))));
}

function countsOf(keys: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const key of keys) {
    const kind = key.slice(0, key.indexOf(":"));
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

function drift(counts: Record<string, number>, recorded: Record<string, number>): string[] {
  return [...new Set([...Object.keys(counts), ...Object.keys(recorded)])]
    .filter((kind) => counts[kind] !== recorded[kind])
    .map((kind) => `${kind}: ${counts[kind] ?? 0}, recorded ${recorded[kind] ?? 0}`);
}

const tree = workTree(REPO);
const surfaces = catalog(tree);
const keys = surfaces.map(idOf);
const requirements = requirementsOf(readFileSync(REQUIREMENTS, "utf8"));
const list = listed(readFileSync(LIST, "utf8"));
const gridsText = readFileSync(GRIDS, "utf8");
const knobRows = knobRowsOf(gridsText);
const gridNames = gridNamesOf(gridsText);
const ungridded = listed(readFileSync(UNGRIDDED, "utf8"));
const scope = gridScope(keys, requirements);

test("every surface the catalog counts is named by a current requirement or waits on the list", (t) => {
  const { unbound } = coverage(keys, requirements, list, knobRows);
  assert.deepEqual(
    unbound,
    [],
    `surfaces no current requirement names and ${LIST} does not hold. Name each in a requirement's surfaces in ${REQUIREMENTS}, or a knob (${GRID_KNOB_KINDS.join(", ")}) in a row of ${KNOB_GRID} in ${GRIDS}, or put it on ${LIST}; the list may grow, and empty is the goal`,
  );
  t.diagnostic(
    `${keys.length} surfaces, ${keys.length - list.length} named by a requirement, ${list.length} on the list`,
  );
});

test("every surface a requirement or the list names is in the catalog, and a surface waits in one place", () => {
  const { floating, misplaced, both, repeated: twice } = coverage(keys, requirements, list, knobRows);
  assert.deepEqual(
    floating,
    [],
    "names the catalog does not hold: upstream removed or renamed the surface, or the walk stopped seeing it. Drop the name or follow the rename",
  );
  assert.deepEqual(
    misplaced,
    [],
    `a knob (${GRID_KNOB_KINDS.join(", ")}) is bound by a row of ${KNOB_GRID}, and every other surface by a requirement`,
  );
  assert.deepEqual(both, [], `lines on ${LIST} that a current requirement now names; drop them`);
  assert.deepEqual(twice, [], "a surface named twice; a surface belongs to one requirement and waits in one place");
  assert.deepEqual(unreadable(list), [], "lines whose kind the catalog does not count");
});

test("every surface a current requirement binds, other than an environment variable, is named by a row of some grid or waits on the ungridded list", (t) => {
  assert.deepEqual(
    gridCoverage(scope, gridNames, ungridded).ungridded,
    [],
    `surfaces a current requirement binds that no row of any grid in ${GRIDS} names and ${UNGRIDDED} does not hold. Name each in the surfaces of a row of that requirement in the grids that decide it, or put it on ${UNGRIDDED}; the list may grow, and empty is the goal. A surface no requirement binds waits on ${LIST} alone, and an environment variable is a condition a cell's branch reads, not an operation a row decides`,
  );
  t.diagnostic(
    `${scope.length} surfaces bound by a requirement other than environment variables, ${scope.length - ungridded.length} named by a grid row, ${ungridded.length} on the ungridded list`,
  );
});

test("every line on the ungridded list is a surface a current requirement binds, not an environment variable, that no grid row names, listed once", () => {
  const { floating, both, repeated: twice } = gridCoverage(scope, gridNames, ungridded);
  assert.deepEqual(
    floating,
    [],
    `lines that are not a surface a current requirement binds, or are an environment variable: drop them, since ${LIST} holds what no requirement binds`,
  );
  assert.deepEqual(both, [], `lines on ${UNGRIDDED} that a grid row now names; drop them`);
  assert.deepEqual(twice, [], `a surface listed twice on ${UNGRIDDED}`);
  assert.deepEqual(unreadable(ungridded), [], "lines whose kind the catalog does not count");
});

test("the gate and the sync check walk the same files, so their counts of routes and environment variables agree", () => {
  const walked = (kind: string): string[] =>
    surfaces
      .filter((s) => s.kind === kind)
      .map((s) => s.key)
      .sort();
  assert.deepEqual(walked("env"), [...envsIn(tree).keys()].sort());
  assert.deepEqual(walked("route"), [...routesIn(tree).keys()].sort());
});

test("each kind's count matches the recorded count, so a walk gone thin is red rather than green, and so is a kind that grew", (t) => {
  const uncounted = uncountedIn(tree);
  t.diagnostic(
    `not counted, because the host, the binary or the header name is not a string the walk can read: ${uncounted["outbound-host"]} URLs whose host comes from a value, ${uncounted.spawn} child processes whose binary comes from a value, ${uncounted["identity-header"]} header reads and writes whose name comes from a value`,
  );
  assert.deepEqual(
    uncounted,
    UNCOUNTED,
    "the number of URLs and child processes the walk cannot read moved. If the tree changed, change UNCOUNTED here; if the walk began to drop a form it read, fix the walk",
  );
  assert.deepEqual(
    drift(countsOf(keys), COUNTS),
    [],
    "the catalog's counts moved. If upstream added or removed surfaces, change COUNTS here in the same commit that names or lists them; if the walk stopped seeing a kind, fix the walk",
  );
});

const FIXTURE: Record<string, string> = {
  "src/api/routes/things.ts": [
    "export const thingRoutes: ReadonlyArray<Route<ApiCtx>> = [",
    '  { method: "GET", path: "/v1/things", auth: "either", handle: listThings },',
    '  { match: (m, p) => m === "GET" && p === "/v1/things/self", auth: "either", handle: thingMemory },',
    '  { match: (_m, p) => p.startsWith("/v1/things/facts"), auth: "either", handle: thingMemory },',
    "];",
    "",
  ].join("\n"),
  "plugins/web-ui/server/index.ts": [
    "const apiRoutes = [",
    '  { method: "GET", path: "/api/things", handle: listThings },',
    '  { path: "/api/stuff", method: "GET|POST", handle: stuff },',
    "];",
    'if (pathname === "/health") ok();',
    'if (req.url === "/ready") ok();',
    'if (pathname.startsWith("/files/")) files();',
    'if (u.pathname.startsWith("//")) refuse();',
    "const redeem = /^\\/redeem\\/([^/]+)$/.exec(pathname);",
    "if (redeem) r();",
    "",
  ].join("\n"),
  "src/agent/agent-tools.ts": [
    "const memory = defineTool({",
    '  name: "memory",',
    '  parameters: Type.Object({ action: Type.Union([Type.Literal("search"), Type.Literal("read")]) }),',
    "});",
    'const read = defineTool({ name: "read" });',
    'const shareTool = defineTool({ name: "share" });',
    'const surfaceName = opts?.surfaceName ?? "chat";',
    "const surface = defineTool({ name: surfaceName, parameters: Type.Object({}) });",
    "const context = defineTool({",
    '  name: "context",',
    '  parameters: Type.Object({ action: Type.Literal("compact") }),',
    "});",
    "const tools = [",
    "  memory,",
    '  resourceTool("files", { read, ...(controlTools ? { share: shareTool, move: shareTool } : {}) }),',
    "  ...(surfaceTools ? [surface, ...(withContext ? [context] : [])] : []),",
    "  ...mcpTools,",
    "  ...clientTools.map((tool) => ({ ...tool, handlesAbort: true })),",
    "];",
    "",
  ].join("\n"),
  "src/api/agent-api-catalog.ts": [
    "const FAMILIES: AgentApiFamily[] = [",
    '  { routes: [{ method: "GET", path: "/v1/things", summary: "list" }] },',
    '  { routes: [{ method: "GET|PATCH", path: "/v1/things/:id", summary: "one" }] },',
    "];",
    "",
  ].join("\n"),
  "src/api/routes/admin.ts": [
    "const routes: Route<ApiCtx>[] = [",
    '  { method: "POST", path: "/v1/open", auth: "public", handle },',
    "  ...withAdmin([",
    '    { method: "GET", path: "/v1/admin/things", handle, admin: { unattended: { grant: "g", summary: "s" } } },',
    '    { method: "PUT", path: "/v1/admin/things", handle, admin: { grant: "g" } },',
    "  ]),",
    "];",
    "",
  ].join("\n"),
  "plugins/web-ui/src/shell-state.ts": 'const VIEWS = [\n  "chats",\n  "inbox",\n] as const;\n',
  "plugins/web-ui/src/pane-kinds.ts": "export function registerPaneKind(kind: PaneKind): void {}\n",
  "plugins/web-ui/src/inbox.ts":
    'registerPaneKind({\n  paramsKey: "inboxView",\n});\nconst base = env.PUBLIC_BASE;\nconst asset = import.meta.env.BASE_URL;\n',
  "plugins/web-ui/src/admin/sections.ts": [
    "export const ADMIN_SECTIONS = [",
    '  { label: "Organization", views: ["governance", "models"] },',
    "];",
    'const ADMIN_VIEWS = new Set([...ADMIN_SECTIONS.flatMap((section) => section.views), "user"]);',
    "",
  ].join("\n"),
  "src/connectors/oauth.ts": [
    'import { createEnvSource } from "./secret-source.ts";',
    "export const PROVIDERS: Record<string, OAuthProviderConfig> = {",
    "  google: { hosts: [] },",
    '  "x": { hosts: [] },',
    "};",
    "const source = createEnvSource();",
    'const domain = source.get("WORKSPACE_DOMAIN");',
    "",
  ].join("\n"),
  "src/connectors/secret-source.ts": [
    "export interface SecretSource { get(key: string): string | undefined }",
    "export function createEnvSource(): SecretSource {",
    "  return {",
    "    get(key: string): string | undefined {",
    "      return process.env[key];",
    "    },",
    "  };",
    "}",
    "",
  ].join("\n"),
  "src/model/provider-endpoints.ts": 'export const MODEL_PROVIDERS = ["anthropic"] as const;\n',
  "src/model/custom-providers.ts": 'export const CUSTOM_PROVIDER_PROTOCOLS = ["openai"] as const;\n',
  "cli/src/sandbox-providers.ts": 'export const SANDBOX_BACKEND_NAMES = ["local", "modal"] as const;\n',
  "src/config.ts": [
    "const num = (name: string): number | undefined => numEnvStrict(name, env[name]);",
    'export const cpus = num("MODAL_CPUS");',
    "export const store = env.STORE_KNOB;",
    'env.WRITTEN_ONLY = "1";',
    "delete env.DELETED_ONLY;",
    'const note = "// env.IN_A_STRING";',
    "const probe = `process.env.IN_A_SCRIPT`;",
    "",
  ].join("\n"),
  "src/webhooks/verifiers.ts":
    'const VERIFIERS: Record<WebhookScheme, Verifier> = { github, "hmac-sha256": hmacSha256 };\n',
  "src/loops/sources/index.ts": "const SOURCE_ADAPTERS: readonly LoopSourceAdapter[] = [\n  gmailAdapter,\n];\n",
  "src/triggers/types.ts":
    "interface TriggerBase {\n  id: string;\n}\nexport interface Cron extends TriggerBase {\n  at: string;\n}\n",
  "src/util/sweeper.ts": "export function createSweeper(run: () => void, ms: number, opts?: object) {}\n",
  "src/wake/sweep.ts": 'const sweeper = createSweeper(runPass, 1000, { label: "wake-sweep" });\n',
  "src/runs/reaper.ts": "const sweeper = createSweeper(() => leaderLease.hold(REAPER_LEASE_KEY, reap), 1000);\n",
  "src/processes/process-reaper.ts":
    "const sweepNow = () => leaderLease.hold(PROCESS_REAPER_LEASE_KEY, sweep);\nconst sweeper = createSweeper(sweepNow, 1000);\n",
  "src/wiring.ts": "const blobSweeper = createSweeper(() => blobs.sweep(), 1000);\n",
  "plugins/portal/src/index.ts": 'const cleanup = createSweeper(sweepTokens, 1000, { label: "portal-tokens" });\n',
  "cli/src/util.ts":
    'export function envNum(name: string, fallback: number): number {\n  const raw = process.env[name];\n  return raw ? Number(raw) : fallback;\n}\nexport const port = envNum("QM_BASE_PORT", 8080);\n',
  "cli/src/config.ts": 'import { envNum } from "./util.ts";\nexport const lease = envNum("QM_LEASE_MS", 1);\n',
  "cli/src/stray.ts": 'export const stray = envNum("NOT_IMPORTED_HERE", 1);\n',
  "package.json": JSON.stringify({ dependencies: { "left-pad": "1.0.0" }, devDependencies: { typescript: "5.0.0" } }),
  "plugins/web-ui/package.json": JSON.stringify({ dependencies: { marked: "1.0.0", "left-pad": "1.0.0" } }),
  "src/connectors/vendor.ts": [
    "const request = opts.fetch ?? fetch;",
    'await request("https://api.vendor.io/v1/things");',
    "const get = https.request;",
    'get("https://alias.vendor.io/x");',
    'const VENDOR_HOST = "files.vendor.io";',
    "await fetch(`https://${VENDOR_HOST}/up`);",
    "await fetch(`https://${opts.host}/x`);",
    "await fetch(`http://localhost:${port}/x`);",
    'const login = "https://user@auth.acme.com:8443/login";',
    'const stream = new WebSocket("wss://stream.vendor.io/ws");',
    'const local = ["http://127.0.0.1:9/x", "https://docs.example.com/a", "http://core.local/v1", "http://core:8080"];',
    'if (url.startsWith("https://")) secure();',
    "",
  ].join("\n"),
  "cli/src/run.ts": [
    'import { execFile, spawn as start } from "node:child_process";',
    'import { promisify } from "node:util";',
    "const execFileP = promisify(execFile);",
    'await execFileP("aws", ["s3", "ls"]);',
    'start("docker", ["ps"]);',
    'const gitBin = opts.gitBin ?? "gh";',
    "start(gitBin, []);",
    "export function run(cmd: string, args: string[]) {",
    "  return start(cmd, args);",
    "}",
    "start(opts.binary, []);",
    '/x/.exec("not-a-binary");',
    "",
  ].join("\n"),
  "cli/src/other.ts": 'import { run } from "./run.ts";\nrun("npm", ["ci"]);\n',
  "src/feature-flags.ts":
    'export const FEATURES = {\n  swarms: { label: "Swarms", personalOnly: true },\n  inbox_loops: { label: "Inbox Loops" },\n} as const satisfies Record<string, { label: string; personalOnly?: boolean }>;\n',
  "src/api/routes/admin-resources.ts": [
    'import { decisionsResource } from "./decisions-resource.ts";',
    "export const ADMIN_RESOURCES: readonly AdminResource[] = [",
    '  { id: "security-posture", kind: "enum" },',
    '  { id: "sharing-posture", kind: "enum" },',
    '  { id: "individual-model-auth", kind: "boolean" },',
    "  decisionsResource,",
    '  ...([undefined, "cron"] as const).map((purpose): AdminResource => ({',
    '    id: purpose ? `${purpose}-runtime` : "runtime",',
    '    kind: "custom",',
    "  })),",
    "];",
    "",
  ].join("\n"),
  "src/api/routes/decisions-resource.ts":
    'export const decisionsResource: AdminResource = { id: "decisions", kind: "custom" };\n',
  "src/security/security-posture.ts": 'export const SECURITY_POSTURES = ["dangerous", "auto", "strict"] as const;\n',
  "src/resolution/sharing-posture.ts": 'export const SHARING_POSTURES = ["isolated", "open"] as const;\n',
  "src/resolution/config-store.ts": 'export type ModelAccount = "company" | "personal";\n',
  "src/model/user-model-credential-store.ts": 'type UserCredentialKind = "apikey" | "oauth";\n',
  "src/api/headers.ts":
    'const signer = req.headers["x-fixture-signature"];\nres.setHeader("Set-Cookie", c);\nconst dropped = req.headers[name];\n',
};

const ANCHORS: ReadonlyArray<readonly [string, string]> = [
  ["src/agent/agent-tools.ts", "const tools = ["],
  ["src/api/agent-api-catalog.ts", "const FAMILIES"],
  ["plugins/web-ui/src/shell-state.ts", "const VIEWS = ["],
  ["plugins/web-ui/src/pane-kinds.ts", "export function registerPaneKind("],
  ["plugins/web-ui/src/admin/sections.ts", "export const ADMIN_SECTIONS = ["],
  ["plugins/web-ui/src/admin/sections.ts", "const ADMIN_VIEWS = new Set(["],
  ["src/connectors/oauth.ts", "export const PROVIDERS"],
  ["src/model/provider-endpoints.ts", "export const MODEL_PROVIDERS = ["],
  ["src/model/custom-providers.ts", "export const CUSTOM_PROVIDER_PROTOCOLS = ["],
  ["cli/src/sandbox-providers.ts", "export const SANDBOX_BACKEND_NAMES = ["],
  ["src/webhooks/verifiers.ts", "const VERIFIERS"],
  ["src/loops/sources/index.ts", "const SOURCE_ADAPTERS"],
  ["src/triggers/types.ts", "interface TriggerBase"],
  ["src/util/sweeper.ts", "export function createSweeper("],
  ["src/feature-flags.ts", "export const FEATURES = {"],
  ["src/api/routes/admin-resources.ts", "export const ADMIN_RESOURCES"],
  ["src/security/security-posture.ts", "export const SECURITY_POSTURES = ["],
  ["src/resolution/sharing-posture.ts", "export const SHARING_POSTURES = ["],
  ["src/resolution/config-store.ts", "export type ModelAccount ="],
  ["src/model/user-model-credential-store.ts", "type UserCredentialKind ="],
];

function fixture(change: (files: Record<string, string>) => void = () => {}): Tree {
  const files = { ...FIXTURE };
  change(files);
  return fileTree(files);
}

const FIXTURE_KEYS = [
  "admin-setting:cron-runtime",
  "admin-setting:decisions",
  "admin-setting:individual-model-auth",
  "admin-setting:runtime",
  "admin-setting:security-posture",
  "admin-setting:sharing-posture",
  "admin-view:governance",
  "admin-view:models",
  "admin-view:user",
  "agent-api:GET /v1/things/:id",
  "agent-api:PATCH /v1/things/:id",
  "custom-protocol:openai",
  "dependency:left-pad",
  "dependency:marked",
  "env:MODAL_CPUS",
  "env:PUBLIC_BASE",
  "env:QM_BASE_PORT",
  "env:QM_LEASE_MS",
  "env:STORE_KNOB",
  "env:WORKSPACE_DOMAIN",
  "feature-flag:inbox_loops",
  "feature-flag:swarms",
  "identity-header:set-cookie",
  "identity-header:x-fixture-signature",
  "loop-source:gmail",
  "model-provider:anthropic",
  "oauth:google",
  "oauth:x",
  "outbound-host:alias.vendor.io",
  "outbound-host:api.vendor.io",
  "outbound-host:auth.acme.com",
  "outbound-host:files.vendor.io",
  "outbound-host:stream.vendor.io",
  "plugin-route:web-ui * /files/*",
  "plugin-route:web-ui * /health",
  "plugin-route:web-ui * /ready",
  "plugin-route:web-ui * /redeem/:",
  "plugin-route:web-ui GET /api/stuff",
  "plugin-route:web-ui GET /api/things",
  "plugin-route:web-ui POST /api/stuff",
  "plugin:portal",
  "plugin:web-ui",
  "route:GET /v1/admin/things",
  "route:GET /v1/things",
  "route:POST /v1/open",
  "route:PUT /v1/admin/things",
  "route:match thingMemory /v1/things/facts",
  "route:match thingMemory GET /v1/things/self",
  "sandbox-backend:local",
  "sandbox-backend:modal",
  "spawn:aws",
  "spawn:docker",
  "spawn:gh",
  "spawn:npm",
  "sweeper:lease:PROCESS_REAPER_LEASE_KEY",
  "sweeper:lease:REAPER_LEASE_KEY",
  "sweeper:portal-tokens",
  "sweeper:var:blobSweeper",
  "sweeper:wake-sweep",
  "tool-action:context.compact",
  "tool-action:files.move",
  "tool-action:files.read",
  "tool-action:files.share",
  "tool-action:memory.read",
  "tool-action:memory.search",
  "tool:chat",
  "tool:context",
  "tool:files",
  "tool:memory",
  "trigger:Cron",
  "user-setting:model-account",
  "user-setting:model-key",
  "web-ui-pane:inboxView",
  "web-ui-view:chats",
  "web-ui-view:inbox",
  "webhook-scheme:github",
  "webhook-scheme:hmac-sha256",
];

test("the walk reads every kind from a fixed small tree", () => {
  assert.deepEqual(catalog(fixture()).map(idOf).sort(), FIXTURE_KEYS);
  assert.deepEqual(uncountedIn(fixture()), { "outbound-host": 1, spawn: 1, "identity-header": 1 });
  assert.deepEqual(unreadEnvKeysIn(fixture()), []);
});

test("admin view control: a section's views are read from a literal list or from the keys of a table the same file declares, and a key that is not a plain property stops the catalog", () => {
  const keyed = (table: string) =>
    fixture((files) => {
      files["plugins/web-ui/src/admin/sections.ts"] = [
        `const ORGANIZATION_VIEWS = ${table} satisfies Record<string, string>;`,
        "export const ADMIN_SECTIONS = [",
        '  { label: "Organization", views: Object.keys(ORGANIZATION_VIEWS) },',
        "];",
        'const ADMIN_VIEWS = new Set([...ADMIN_SECTIONS.flatMap((section) => section.views), "user"]);',
        "",
      ].join("\n");
    });
  assert.deepEqual(catalog(keyed('{ governance: "owner", models: "org_admin" }')).map(idOf).sort(), FIXTURE_KEYS);
  assert.throws(() => catalog(keyed('{ governance: "owner", ...MORE }')), /読めない形/);
});

test("one tree is type-checked once: the catalog, the uncounted walk and the env reads share the program the env reads build", () => {
  const recording = (tree: Tree, reads: string[]): Tree => ({
    files: tree.files,
    read: (paths) => {
      reads.push(paths.join(","));
      return tree.read(paths);
    },
  });
  const alone: string[] = [];
  envProgramOf(recording(fixture(), alone));
  assert.equal(alone.length, 1);
  const reads: string[] = [];
  const tree = recording(fixture(), reads);
  catalog(tree);
  uncountedIn(tree);
  envsIn(tree);
  unreadEnvKeysIn(tree);
  assert.equal(reads.filter((r) => r === alone[0]).length, 1);
});

test("spawn binding control: a parameter named like an imported spawner is not that spawner, and a binary named by an imported constant is read", () => {
  const base = uncountedIn(fixture()).spawn;
  const change = (files: Record<string, string>) => {
    files["cli/src/bins.ts"] = 'export const BIN = "terraform";\n';
    files["cli/src/shadow.ts"] = [
      'import { execFileSync } from "node:child_process";',
      'import { BIN } from "./bins.ts";',
      'export function f(execFileSync: (c: string) => void) { execFileSync("helm"); }',
      "execFileSync(BIN);",
      "",
    ].join("\n");
  };
  const before = new Set(catalog(fixture()).map(idOf));
  assert.deepEqual(
    catalog(fixture(change))
      .map(idOf)
      .filter((key) => !before.has(key)),
    ["spawn:terraform"],
  );
  assert.equal(uncountedIn(fixture(change)).spawn, base);
});

test("whole binding control: an alias of process.env, and an import, require, import(), import-equals or re-export that binds child_process whole, each stop the catalog even after a name or a binary is added through them, so no list and no number can let them through", () => {
  const forms: Array<[string, string, string]> = [
    ["env alias", "src/alias.ts", "const e = process.env;\nexport const a = e.A_KNOB;\nexport const b = e.NEW_KNOB;"],
    [
      "namespace import",
      "cli/src/whole.ts",
      'import * as cp from "node:child_process";\ncp.spawnSync("git", []);\ncp.spawnSync("terraform", []);',
    ],
    ["default import", "cli/src/whole.ts", 'import cp from "child_process";\ncp.execSync("bin8");'],
    ["require", "cli/src/whole.ts", 'const cp = require("child_process");\ncp.exec("bin9");'],
    ["import()", "cli/src/whole.ts", 'const cp = await import("node:child_process");\ncp.spawn("bin9");'],
    ["import-equals", "cli/src/whole.ts", 'import cp = require("node:child_process");\ncp.spawnSync("bin10", []);'],
    ["namespace re-export", "cli/src/whole.ts", 'export * as cp from "node:child_process";'],
    ["named re-export", "cli/src/whole.ts", 'export { spawn } from "child_process";'],
  ];
  for (const [form, file, code] of forms)
    assert.throws(
      () =>
        catalog(
          fixture((files) => {
            files[file] = `${code}\n`;
          }),
        ),
      /束ねた名/,
      form,
    );
});

test("spawn helper control: a function declared or bound to a constant is a helper read through its calls, and a helper bound any other way, typed by an interface or not, or a helper function handed on under another name, in an object field, by element access or as an argument, stops the catalog", () => {
  const base = uncountedIn(fixture()).spawn;
  const runner = [
    'import { execFileSync } from "node:child_process";',
    "export interface Runner { run(cmd: string): void }",
    "export function runIt(cmd: string) { execFileSync(cmd); }",
    "export const runArrow = (cmd: string) => runIt(cmd);",
    "export default runIt;",
    'runIt("kubectl");',
    'runArrow("helm");',
    "declare const r: Runner;",
    'r.run("psql");',
    "",
  ].join("\n");
  const change = (files: Record<string, string>) => {
    files["cli/src/runner.ts"] = runner;
  };
  const before = new Set(catalog(fixture()).map(idOf));
  assert.deepEqual(
    catalog(fixture(change))
      .map(idOf)
      .filter((key) => !before.has(key))
      .sort(),
    ["spawn:helm", "spawn:kubectl"],
  );
  assert.equal(uncountedIn(fixture(change)).spawn, base);
  const use = (code: string) => (files: Record<string, string>) => {
    files["cli/src/runner.ts"] = runner;
    files["cli/src/barrel.ts"] = 'export { runIt as r } from "./runner.ts";\n';
    files["cli/src/use.ts"] =
      `import { execFileSync } from "node:child_process";\nimport { runIt, type Runner } from "./runner.ts";\n${code}\n`;
  };
  assert.ok(
    catalog(fixture(use('runIt("terraform");')))
      .map(idOf)
      .includes("spawn:terraform"),
  );
  const forms: Array<[string, string]> = [
    ["untyped helper object", 'const o = { run(cmd: string) { execFileSync(cmd); } };\no.run("terraform");'],
    [
      "record-typed helper object",
      'const o: Record<string, (cmd: string) => void> = { run(cmd) { execFileSync(cmd); } };\no.run("terraform");',
    ],
    [
      "interface-typed helper object",
      'const o: Runner = { run(cmd: string) { execFileSync(cmd); } };\no.run("terraform");',
    ],
    [
      "helper object a typed maker returns",
      'export function typedRunner(): Runner { return { run(cmd: string) { execFileSync(cmd); } }; }\ntypedRunner().run("terraform");',
    ],
    ["property arrow helper", 'const o = { run: (cmd: string) => execFileSync(cmd) };\no.run("terraform");'],
    ["class field arrow helper", 'class R { run = (cmd: string) => execFileSync(cmd); }\nnew R().run("terraform");'],
    ["mutable arrow helper", 'let run = (cmd: string) => execFileSync(cmd);\nrun("terraform");'],
    ["static class method helper", 'class R { static run(cmd: string) { execFileSync(cmd); } }\nR.run("terraform");'],
    ["class method helper", 'class R { run(cmd: string) { execFileSync(cmd); } }\nnew R().run("terraform");'],
    ["function under another name", 'const g = runIt;\ng("terraform");'],
    ["function under an import alias", 'import { runIt as r } from "./runner.ts";\nconst g = r;\ng("terraform");'],
    ["function re-exported under another name", 'import { r } from "./barrel.ts";\nconst g = r;\ng("terraform");'],
    ["function imported as default", 'import { default as r } from "./runner.ts";\nconst g = r;\ng("terraform");'],
    ["function in an object field", 'const o = { r: runIt };\no.r("terraform");'],
    ["function in a shorthand field", 'const o = { runIt };\no.runIt("terraform");'],
    ["function as an argument", '["terraform"].forEach(runIt);'],
    ["function by element access", 'import * as m from "./runner.ts";\nm["runIt"]("terraform");'],
    ["function by a computed key", 'import * as m from "./runner.ts";\nconst k = "runIt";\nm[k]("terraform");'],
    [
      "namespace repacked into a record",
      'import * as m from "./runner.ts";\nconst rec: Record<string, (cmd: string) => void> = m;\nrec["runIt"]("terraform");',
    ],
    ["function destructured", 'import * as m from "./runner.ts";\nconst { runIt: g } = m;\ng("terraform");'],
  ];
  for (const [form, code] of forms) assert.throws(() => catalog(fixture(use(code))), /束ねた名/, form);
});

test("outside the promise: a spawn helper reached through a namespace import, an import-equals require or a dynamic import is neither counted nor stops the catalog", () => {
  const runner = [
    'import { execFileSync } from "node:child_process";',
    "export function runIt(cmd: string) { execFileSync(cmd); }",
    "export default runIt;",
    "",
  ].join("\n");
  const use = (code: string) => (files: Record<string, string>) => {
    files["cli/src/runner.ts"] = runner;
    files["cli/src/barrel.ts"] = 'export { runIt as r } from "./runner.ts";\nexport * as ns from "./runner.ts";\n';
    files["cli/src/use.ts"] = `const k = "runIt";\n${code}\n`;
  };
  const base = new Set(catalog(fixture(use(""))).map(idOf));
  const uncounted = uncountedIn(fixture(use(""))).spawn;
  assert.ok(
    catalog(fixture(use('import { runIt } from "./runner.ts";\nrunIt("terraform");')))
      .map(idOf)
      .includes("spawn:terraform"),
  );
  const forms: Array<[string, string]> = [
    [
      "namespace default element under another name",
      'import * as m from "./runner.ts";\nconst g = m.default;\ng("terraform");',
    ],
    [
      "barrel namespace element under another name",
      'import * as b from "./barrel.ts";\nconst g = b.r;\ng("terraform");',
    ],
    [
      "namespace default element by its export-name string key",
      'import * as m from "./runner.ts";\nm["default"]("terraform");',
    ],
    [
      "barrel namespace element by its export-name string key",
      'import * as b from "./barrel.ts";\nb["r"]("terraform");',
    ],
    ["import-equals require by a computed key", 'import m = require("./runner.ts");\nm[k]("terraform");'],
    ["dynamic import by a computed key", 'const m = await import("./runner.ts");\nm[k]("terraform");'],
    ["namespace re-export by a computed key", 'import * as b from "./barrel.ts";\nb.ns[k]("terraform");'],
  ];
  for (const [form, code] of forms) {
    const tree = fixture(use(code));
    assert.deepEqual(
      catalog(tree)
        .map(idOf)
        .filter((key) => !base.has(key)),
      [],
      form,
    );
    assert.equal(uncountedIn(tree).spawn, uncounted, form);
  }
});

test("outbound control: a host, a dependency and a binary placed in the fixed tree are each counted, and a document host, a dev dependency, a host or binary from a value, and a regular expression's exec are not", () => {
  const before = new Set(catalog(fixture()).map(idOf));
  const added = (change: (files: Record<string, string>) => void): string[] =>
    catalog(fixture(change))
      .map(idOf)
      .filter((key) => !before.has(key));
  const append = (file: string, line: string) => (files: Record<string, string>) => {
    files[file] = `${files[file]!}${line}\n`;
  };
  const withPackage = (field: string) => (files: Record<string, string>) => {
    const pkg = JSON.parse(files["package.json"]!) as Record<string, Record<string, string>>;
    pkg[field] = { ...pkg[field], "new-dep": "1.0.0" };
    files["package.json"] = JSON.stringify(pkg);
  };
  assert.deepEqual(added(append("src/connectors/vendor.ts", 'await post("https://hooks.vendor.io/in");')), [
    "outbound-host:hooks.vendor.io",
  ]);
  assert.deepEqual(added(withPackage("dependencies")), ["dependency:new-dep"]);
  assert.deepEqual(added(append("cli/src/run.ts", 'start("kubectl", ["get", "pods"]);')), ["spawn:kubectl"]);
  const shell = append(
    "cli/src/run.ts",
    'import { execSync } from "node:child_process";\nexecSync("kubectl get pods");',
  );
  assert.deepEqual(added(shell), []);
  assert.equal(uncountedIn(fixture(shell)).spawn, uncountedIn(fixture()).spawn + 1);
  for (const line of [
    'await fetch("http://127.0.0.2/x");',
    'await fetch("https://api.example.org/x");',
    'await fetch("https://service.test/x");',
    'await fetch("http://sidecar:8080/x");',
    'const svg = el("http://www.w3.org/2000/svg", "svg");',
    "await fetch(`https://${opts.other}.vendor.io/x`);",
  ])
    assert.deepEqual(added(append("src/connectors/vendor.ts", line)), [], line);
  assert.deepEqual(added(withPackage("devDependencies")), []);
  for (const line of ['/y/.exec("ls");', "start(opts.other, []);", 'other.execSync("ls");'])
    assert.deepEqual(added(append("cli/src/run.ts", line)), [], line);
  const base = uncountedIn(fixture());
  const shapes: ReadonlyArray<readonly [string, (files: Record<string, string>) => void, string[], number, number]> = [
    [
      "plain http",
      append("src/connectors/vendor.ts", 'f("http://plain.vendor.io/x");'),
      ["outbound-host:plain.vendor.io"],
      0,
      0,
    ],
    [
      "a URL whose scheme or host is a value with a default",
      append(
        "src/connectors/vendor.ts",
        'export function g(h?: string, p?: string) { const host = h ?? "localhost"; const proto = p ?? "http"; f(`${proto}://${host}/x`); f(`http://${host}/y`); }',
      ),
      [],
      2,
      0,
    ],
    [
      "upper-case host",
      append("src/connectors/vendor.ts", 'f("https://UPPER.Vendor.IO/x");'),
      ["outbound-host:upper.vendor.io"],
      0,
      0,
    ],
    [
      "upper-case scheme",
      append("src/connectors/vendor.ts", 'f("HTTPS://caps.vendor.io/x");'),
      ["outbound-host:caps.vendor.io"],
      0,
      0,
    ],
    [
      "hyphen in the first label",
      append("src/connectors/vendor.ts", 'f("https://my-api.vendor.io/x");'),
      ["outbound-host:my-api.vendor.io"],
      0,
      0,
    ],
    [
      "URLs ended by a comma and a semicolon",
      append("src/connectors/vendor.ts", 'f("https://comma.vendor.io,https://semi.vendor.io;");'),
      ["outbound-host:comma.vendor.io", "outbound-host:semi.vendor.io"],
      0,
      0,
    ],
    [
      "a host ended by . | * = & (",
      append(
        "src/connectors/vendor.ts",
        'f("see https://dot.vendor.io. or https://pipe.vendor.io|https://star.vendor.io*https://eq.vendor.io=https://amp.vendor.io&https://paren.vendor.io(");',
      ),
      [
        "outbound-host:amp.vendor.io",
        "outbound-host:dot.vendor.io",
        "outbound-host:eq.vendor.io",
        "outbound-host:paren.vendor.io",
        "outbound-host:pipe.vendor.io",
        "outbound-host:star.vendor.io",
      ],
      0,
      0,
    ],
    [
      "userinfo from a value before a written host",
      append("src/connectors/vendor.ts", "f(`https://user:${pw}@cred.vendor.io/x`);"),
      ["outbound-host:cred.vendor.io"],
      0,
      0,
    ],
    [
      "an IPv6 host",
      append("src/connectors/vendor.ts", 'f("http://[2001:db8::1]/x");'),
      ["outbound-host:[2001:db8::1]"],
      0,
      0,
    ],
    [
      "a comma in the userinfo",
      append("src/connectors/vendor.ts", 'f("https://u,p@comma-user.acme.com/x");'),
      ["outbound-host:comma-user.acme.com"],
      0,
      0,
    ],
    [
      "a semicolon in the userinfo",
      append("src/connectors/vendor.ts", 'f("https://a.com;b@semi-user.acme.com/x");'),
      ["outbound-host:semi-user.acme.com"],
      0,
      0,
    ],
    [
      "two constants that name each other",
      append("src/connectors/vendor.ts", "const cyc1 = q ?? cyc2;\nconst cyc2 = q ?? cyc1;\nf(`https://${cyc1}/x`);"),
      [],
      1,
      0,
    ],
    ["example.net", append("src/connectors/vendor.ts", 'f("https://api.example.net/x");'), [], 0, 0],
    ["0.0.0.0", append("src/connectors/vendor.ts", 'f("http://0.0.0.0:8080/x");'), [], 0, 0],
    ["the bare example", append("src/connectors/vendor.ts", 'f("https://docs.example/x");'), [], 0, 0],
    ["the unspecified IPv6 address", append("src/connectors/vendor.ts", 'f("http://[::]:8080/x");'), [], 0, 0],
    [
      "one host constant in two functions",
      append(
        "src/connectors/vendor.ts",
        'function h1() { const H = "a1.vendor.io"; return `https://${H}/`; }\nfunction h2() { const H = "a2.vendor.io"; return `https://${H}/`; }',
      ),
      ["outbound-host:a1.vendor.io", "outbound-host:a2.vendor.io"],
      0,
      0,
    ],
    [
      "a default after ||",
      append("cli/src/run.ts", 'const b = opts.x || "bin1";\nstart(b, []);'),
      ["spawn:bin1"],
      0,
      0,
    ],
    ["a let", append("cli/src/run.ts", 'let l = "bin2";\nstart(l, []);'), [], 0, 1],
    [
      "one constant in two functions",
      append(
        "cli/src/run.ts",
        'function f1() { const tool = "bin3"; start(tool, []); }\nfunction f2() { const tool = "bin4"; start(tool, []); }',
      ),
      ["spawn:bin3", "spawn:bin4"],
      0,
      0,
    ],
    [
      "a parameter that hides a constant",
      append(
        "cli/src/run.ts",
        'const awsBin = "bin5";\nfunction g(x: string, awsBin: string) { return start(awsBin, [x]); }\ng("y", "bin21");',
      ),
      ["spawn:bin21"],
      0,
      0,
    ],
    [
      "child_process without node: is read, and util.promisify and a shell's command are each named uncounted",
      (files) => {
        files["cli/src/launch.ts"] = [
          'import { execFile as ef, exec } from "child_process";',
          'import util from "node:util";',
          'await ef("bin6", []);',
          "const efp = util.promisify(ef);",
          'await efp("bin7", []);',
          'exec("bin9 --flag");',
          "",
        ].join("\n");
      },
      ["spawn:bin6"],
      0,
      2,
    ],
    [
      "a spawner handed on as a value",
      (files) => {
        files["src/core/pass.ts"] =
          'import { spawn } from "node:child_process";\nconst DEFAULT_DEPS = { spawn };\ndeps.run("magick", []);\n';
      },
      [],
      0,
      1,
    ],
    [
      "a plugin's src, a plugin's package.json and a plugin's server",
      (files) => {
        files["plugins/admin/src/x.ts"] =
          'import { execFileSync } from "node:child_process";\nawait fetch("https://admin.vendor.io/");\nexecFileSync("bin10");\n';
        files["plugins/auth/package.json"] = JSON.stringify({ dependencies: { "auth-only": "1.0.0" } });
        files["plugins/x/server/y.ts"] = 'await fetch("https://server.vendor.io/");\n';
      },
      [
        "dependency:auth-only",
        "outbound-host:admin.vendor.io",
        "outbound-host:server.vendor.io",
        "plugin:admin",
        "plugin:auth",
        "plugin:x",
        "spawn:bin10",
      ],
      0,
      0,
    ],
    [
      "a package.json under test",
      (files) => {
        files["plugins/web-ui/test/package.json"] = JSON.stringify({ dependencies: { "test-only": "1.0.0" } });
      },
      [],
      0,
      0,
    ],
    [
      "optional and peer dependencies",
      (files) => {
        files["package.json"] = JSON.stringify({
          ...JSON.parse(files["package.json"]!),
          optionalDependencies: { "optional-dep": "1" },
          peerDependencies: { "peer-dep": "1" },
        });
      },
      [],
      0,
      0,
    ],
  ];
  for (const [shape, change, keys, hosts, binaries] of shapes) {
    assert.deepEqual(added(change).sort(), keys, shape);
    assert.deepEqual(
      uncountedIn(fixture(change)),
      {
        "outbound-host": base["outbound-host"] + hosts,
        spawn: base.spawn + binaries,
        "identity-header": base["identity-header"],
      },
      shape,
    );
  }
});

test("identity name control: a header bears identity when it is a standard credential header or an x- header with an identity word as one of its segments", () => {
  for (const word of [
    "actor",
    "principal",
    "identity",
    "user",
    "owner",
    "clicker",
    "capability",
    "session",
    "token",
    "key",
    "auth",
    "signature",
    "timestamp",
    "sha256",
    "ip",
    "host",
    "forwarded",
  ]) {
    assert.equal(bearsIdentity(`x-qm-${word}`), true, word);
    assert.equal(bearsIdentity(`x-${word}-org`), true, word);
    assert.equal(bearsIdentity(`x-qm-${word}s`), false, `${word}s`);
    assert.equal(bearsIdentity(`y-qm-${word}`), false, `y-qm-${word}`);
  }
  for (const name of ["authorization", "proxy-authorization", "cookie", "set-cookie", "forwarded"]) {
    assert.equal(bearsIdentity(name), true, name);
    assert.equal(bearsIdentity(`${name}-x`), false, `${name}-x`);
  }
  for (const name of ["x-github-event", "x-request-id", "content-type", "x-qm actor", "X-QM-ACTOR"])
    assert.equal(bearsIdentity(name), false, name);
});

test("header control: an identity header read, written or stripped in each form is counted, one that bears no identity or sits outside a header position is not, and a name from a value is reported as a number", () => {
  const before = new Set(catalog(fixture()).map(idOf));
  const base = uncountedIn(fixture())["identity-header"];
  const at = (line: string) => (files: Record<string, string>) => {
    files["src/api/headers.ts"] = `${files["src/api/headers.ts"]!}${line}\n`;
  };
  const rows: ReadonlyArray<readonly [string, string, string[], number]> = [
    ["an element read, upper case", 'const a = req.headers["Authorization"];', ["identity-header:authorization"], 0],
    ["a property read", "const c = req.headers.cookie;", ["identity-header:cookie"], 0],
    ["headers.get", 'const p = res.headers.get("proxy-authorization");', ["identity-header:proxy-authorization"], 0],
    ["headers.set", 'out.headers.set("forwarded", v);', ["identity-header:forwarded"], 0],
    ["headers.has", 'if (headers.has("cookie")) go();', ["identity-header:cookie"], 0],
    ["headers.append", 'headers.append("authorization", v);', ["identity-header:authorization"], 0],
    ["headers.delete", 'headers.delete("forwarded");', ["identity-header:forwarded"], 0],
    ["delete of an element", 'delete req.headers["cookie"];', ["identity-header:cookie"], 0],
    ["getHeader", 'const g = res.getHeader("authorization");', ["identity-header:authorization"], 0],
    ["removeHeader", 'res.removeHeader("cookie");', ["identity-header:cookie"], 0],
    ["hasHeader", 'if (res.hasHeader("authorization")) go();', ["identity-header:authorization"], 0],
    ["appendHeader", 'res.appendHeader("authorization", v);', ["identity-header:authorization"], 0],
    ["headers.getAll", 'const all = res.headers.getAll("cookie");', ["identity-header:cookie"], 0],
    [
      "a key of a headers property",
      "await fetch(u, { headers: { authorization: t } });",
      ["identity-header:authorization"],
      0,
    ],
    [
      "a quoted key of a headers variable",
      'const headers = { "proxy-authorization": t };',
      ["identity-header:proxy-authorization"],
      0,
    ],
    ["a key given to new Headers", "const h = new Headers({ cookie: c });", ["identity-header:cookie"], 0],
    ["a spread into a headers variable", "const headers = { ...h1 };", [], 1],
    ["a spread given to new Headers", "const h = new Headers({ ...h2 });", [], 1],
    ["a spread given to writeHead", "res.writeHead(200, { ...h3 });", [], 1],
    [
      "a header object in a branch of a conditional",
      "await fetch(u, { headers: tok ? { [IMPORTED]: tok } : undefined });",
      [],
      1,
    ],
    ["a header object after ??", "await fetch(u, { headers: opts.h ?? { ...base2 } });", [], 1],
    [
      "a receiver cast with as",
      "const r1 = (req.headers as Record<string, string>).cookie;",
      ["identity-header:cookie"],
      0,
    ],
    ["a receiver with !", "const r2 = req.headers!.authorization;", ["identity-header:authorization"], 0],
    [
      "a receiver cast with angle brackets",
      "const r3 = (<Record<string, string>>req.headers).cookie;",
      ["identity-header:cookie"],
      0,
    ],
    ["a list named by a constant", 'const CK = "cookie";\nconst ARR = [CK, "accept"];', ["identity-header:cookie"], 0],
    [
      "a name and a spread given to writeHead, read once",
      'res.writeHead(200, { "x-row-actor": 1, ...h4 });',
      ["identity-header:x-row-actor"],
      1,
    ],
    ["an object with no header name", "const opts = { ...defaults, mode: m };", [], 0],
    ["an array with no header name", 'const words = [...more, "cake"];', [], 0],
    [
      "a shorthand key of a headers property",
      "await fetch(u, { headers: { cookie } });",
      ["identity-header:cookie"],
      0,
    ],
    [
      "a constant name",
      'const NAME = "x-row-principal";\nconst n = req.headers[NAME];',
      ["identity-header:x-row-principal"],
      0,
    ],
    ["an x- name in a strip list", 'const STRIP = ["X-Row-Actor", "x-row-trace"];', ["identity-header:x-row-actor"], 0],
    [
      "an x- name in an exported constant",
      'export const ROW_HEADER = "x-row-identity";',
      ["identity-header:x-row-identity"],
      0,
    ],
    [
      "a strip list of standard names",
      'const DROP = new Set(["connection", "proxy-authorization"]);',
      ["identity-header:proxy-authorization"],
      0,
    ],
    [
      "a strip list with an x- name",
      'const STRIP2 = ["x-row-host", "forwarded"];',
      ["identity-header:forwarded", "identity-header:x-row-host"],
      0,
    ],
    [
      "writeHead's header object",
      'res.writeHead(200, "OK", { authorization: t });',
      ["identity-header:authorization"],
      0,
    ],
    ["a spread into a header list", 'const L = ["x-row-trace", ...more];', [], 1],
    [
      "a list whose only name follows a spread",
      'const F = [...BASE, "authorization"];',
      ["identity-header:authorization"],
      1,
    ],
    [
      "writeHead with a wrapped object",
      "res.writeHead(200, noStore({ authorization: t }));",
      ["identity-header:authorization"],
      0,
    ],
    [
      "an object a function returns",
      "const p1 = { headers: (key) => ({ authorization: key }) };",
      ["identity-header:authorization"],
      0,
    ],
    ["an object cast with as", "const p2 = { cookie: c } as Record<string, string>;", ["identity-header:cookie"], 0],
    [
      "an object checked with satisfies",
      'const p3 = { "proxy-authorization": v } satisfies Record<string, string>;',
      ["identity-header:proxy-authorization"],
      0,
    ],
    [
      "an object in a variable of another name",
      "const base = { forwarded: f, accept: a };",
      ["identity-header:forwarded"],
      0,
    ],
    ["a name destructured from headers", "const { cookie } = req.headers;", ["identity-header:cookie"], 0],
    [
      "a rest destructured from headers",
      "const { authorization: a3, ...rest } = req.headers;",
      ["identity-header:authorization"],
      1,
    ],
    ["a name destructured from something else", "const { cookie: c4 } = other;", [], 0],
    ["an identity name written as a value", 'const e1 = { n: "cookie" };', [], 0],
    ["known miss: a receiver not named headers", 'const o = out["set-cookie"];\ndelete out["cookie"];', [], 0],
    ["known miss: a header name given as a value", 'const inj = { header: "Authorization" };', [], 0],
    ["a header that bears no identity", 'const t = req.headers["content-type"];', [], 0],
    ["an x- name with no identity word", 'const e = req.headers["x-github-event"];', [], 0],
    ["a credential name outside a header position", 'const o = other.get("authorization");', [], 0],
    ["a sentence that starts like a header", 'const m = "x-qm-actor-of the request is reserved";', [], 0],
    ["a name from a value", "const v = headers.get(name);", [], 1],
    ["a computed key from a value", "await fetch(u, { headers: { [key]: v } });", [], 1],
    ["a spread into a headers object", "await fetch(u, { headers: { ...base } });", [], 1],
    [
      "one constant name in two functions",
      'function a1() { const H = "cookie"; return req.headers[H]; }\nfunction a2() { const H = "accept"; return req.headers[H]; }',
      ["identity-header:cookie"],
      0,
    ],
  ];
  for (const [shape, line, keys, unread] of rows) {
    assert.deepEqual(
      catalog(fixture(at(line)))
        .map(idOf)
        .filter((key) => !before.has(key))
        .sort(),
      keys,
      shape,
    );
    assert.equal(uncountedIn(fixture(at(line)))["identity-header"], base + unread, shape);
  }
});

test("name control: with a nonsense step added to every key, no surface is bound and every name floats", () => {
  const nonsense = keys.map((key) => (key.includes("/") ? `${key}/zz-control` : `${key}-zz-control`));
  const result = coverage(nonsense, requirements, list);
  assert.equal(result.unbound.length, nonsense.length, "a name bound a surface it does not spell");
  const names = Object.values(requirements).flatMap((r) => r.surfaces ?? []).length + list.length;
  assert.equal(result.floating.length, names, "a name stayed in the catalog after every key changed");
});

test("relay control: a plugin route whose handler relays to one core route, and an agent API path a core route serves, are counted as that core route, while a relay to no core route, a relay to two, a relay behind a call the plugin makes of its own, a literal comparison, a typeof check, a status other than 400, a value made outside the relayed path, and an agent API path no route serves stay their own surfaces", () => {
  const relaying = (handle: string) =>
    fixture((files) => {
      files["plugins/web-ui/server/index.ts"] = files["plugins/web-ui/server/index.ts"]!.replace(
        "handle: listThings",
        `handle: (req, res) => ${handle}`,
      );
    });
  const keysOf = (tree: Tree) => new Set(catalog(tree).map(idOf));
  assert.equal(
    keysOf(relaying('relayCore(res, "GET", "/v1/things")')).has("plugin-route:web-ui GET /api/things"),
    false,
  );
  assert.equal(
    relaysIn(relaying('relayCore(res, "GET", `/v1/things?${q}`)')).get("plugin-route:web-ui GET /api/things"),
    "route:GET /v1/things",
  );
  assert.equal(
    relaysIn(
      relaying(
        '!req.url.searchParams.get("q") ? json(res, 400, {}) : relayCore(res, "GET", `/v1/things?${new URLSearchParams(JSON.stringify(req.q.trim().slice(0, 9)))}`)',
      ),
    ).get("plugin-route:web-ui GET /api/things"),
    "route:GET /v1/things",
  );
  for (const kept of [
    'relayCore(res, "GET", "/v1/nowhere")',
    'relayCore(res, "GET", "/v1/things") || relayCap(res, "PUT", "/v1/admin/things")',
    "listThings(req, res)",
    '(await gateThing(res)) && relayCore(res, "GET", "/v1/things")',
    '(await deps.store.get(req)) && relayCore(res, "GET", "/v1/things")',
    'req.action !== "control" ? json(res, 400, {}) : relayCore(res, "GET", "/v1/things")',
    'typeof req.title === "string" ? relayCore(res, "GET", "/v1/things") : relayCore(res, "GET", "/v1/things")',
    '/^\\d+$/.test(req.seq) && relayCore(res, "GET", "/v1/things")',
    'relayCore(res, "GET", "/v1/things") || json(res, 404, {})',
    'relayCore(res, "GET", "/v1/things", JSON.stringify({ scope: `personal:${req.user}` }))',
    'relayCore(res, "GET", "/v1/things", new Date())',
  ])
    assert.equal(keysOf(relaying(kept)).has("plugin-route:web-ui GET /api/things"), true, kept);
  const folded = relaysIn(fixture());
  assert.equal(folded.get("agent-api:GET /v1/things"), "route:GET /v1/things");
  assert.equal(folded.has("agent-api:GET /v1/things/:id"), false);
});

test("plugin route control: a path compared, a prefix, a pattern, an exec read by a later if in its block, a listed path, a match field and a table fanned over a list of names are each read with the method the same condition names, a pattern with an optional group is read both with and without the group, while a path without a leading slash, a double slash and a negated test are not routes, while an exec no if reads, and a comparison of the path the walk cannot turn into a route, stop until the ledger names them", () => {
  const web = "plugins/web-ui/server/index.ts";
  const keysOf = (lines: string[]) =>
    pluginRoutesIn(fileTree({ [web]: lines.join("\n") }), { drop: [], override: [], extra: [] })
      .routes.map((r) => r.key)
      .sort();
  assert.deepEqual(
    keysOf([
      'if (pathname === "/a" && method === "POST") a();',
      'if (pathname.startsWith("/b/")) b();',
      "if (/^\\/c\\/([^/]+)$/.test(pathname)) c();",
      "const d = /^\\/d\\/([^/]+)$/.exec(pathname);",
      'if (method === "GET" && d) dd();',
      "const q = /^\\/q\\/([^/]+)$/.exec(pathname);",
      "one();",
      "two();",
      "three();",
      "four();",
      'if (method === "PATCH" && q) qq();',
      'if (["/e", "/f"].includes(pathname) && method === "PUT") e();',
      'const table = [{ match: (method, path) => method === "DELETE" && path === "/g", handle: g }];',
      'const fan = ["h", "i"].map((n) => ({ method: "GET", path: `/t/${n}`, handle: t }));',
    ]),
    [
      "web-ui * /b/*",
      "web-ui * /c/:",
      "web-ui DELETE /g",
      "web-ui GET /d/:",
      "web-ui GET /t/h",
      "web-ui GET /t/i",
      "web-ui PATCH /q/:",
      "web-ui POST /a",
      "web-ui PUT /e",
      "web-ui PUT /f",
    ],
  );
  assert.deepEqual(
    keysOf([
      'if (pathname === "a") a();',
      'if (pathname.startsWith("//")) b();',
      'if (!pathname.startsWith("/c/")) c();',
    ]),
    [],
  );
  assert.deepEqual(keysOf(["if (/^\\/api\\/v2\\//.test(pathname)) v();"]), ["web-ui * /api/v2/*"]);
  assert.deepEqual(keysOf(["if (/^\\/s\\/[a-f0-9-]{36}(?:\\/f\\/[a-f0-9-]{36})?$/.test(pathname)) s();"]), [
    "web-ui * /s/:",
    "web-ui * /s/:/f/:",
  ]);
  assert.throws(() => keysOf(["const r = /^\\/r$/.exec(pathname);", "r && rr();"]), /道に訳せない/);
  assert.deepEqual(
    pluginRoutesIn(fileTree({ [web]: ["const r = /^\\/r$/.exec(pathname);", "r && rr();"].join("\n") }), {
      drop: [{ at: `${web}:1`, mark: ".exec(pathname)", reason: "r" }],
      override: [],
      extra: [],
    }).routes,
    [],
  );
  for (const unread of [
    'if (["/e", other].includes(pathname)) e();',
    'switch (pathname) { case "/s": s(); }',
    'if (pathname.endsWith("/x")) x();',
    "if (/^\\/a.*$/.test(pathname)) a();",
    'if (new URLPattern({ pathname: "/p/:id" }).test(url)) p();',
    "if (ROUTE.test(pathname)) r();",
    "if (/^\\/(?:health|ready)z$/.test(pathname)) h();",
    "if (/^\\/i\\/[\\w-]+\\.png$/.test(pathname)) i();",
    "if (/^\\/l\\/[^/]+\\/items(\\/|$)/.test(pathname)) l();",
    "if (pathname === `${API}/x`) a();",
    'const t = [{ method: "GET", path: `${API}/x`, handle: t }];',
  ])
    assert.throws(() => keysOf([unread]), /道に訳せない/, unread);
});

test("plugin route ledger: a drop removes the route its key names from its line and keeps a route added to the same line later, an override sets the path, an extra adds a route, and an entry whose mark left its line, a drop that picks up no route, or an extra whose path is not made of the string literals and names of its plugin, or whose path has no piece and is not the catch-all, is stale, an override or a drop without a key that a second path on its line also meets stops; the real ledger has no stale entry", () => {
  const web = "plugins/web-ui/server/index.ts";
  const tree = fileTree({
    [web]: [
      'if (pathname === "/a" || pathname === "/a2") a();',
      'if (pathname === "/b") b();',
      'c("cc", "bb");',
      "d();",
    ].join("\n"),
  });
  const read = pluginRoutesIn(tree, {
    drop: [
      { at: `${web}:1`, mark: '"/a"', reason: "r", method: "*", path: "/a" },
      { at: `${web}:4`, mark: "d()", reason: "r", method: "*", path: "/d" },
    ],
    override: [{ at: `${web}:2`, mark: '"/b"', reason: "r", path: "/bb" }],
    extra: [
      { at: `${web}:3`, mark: '"cc"', reason: "r", method: "GET", path: "/cc" },
      { at: `${web}:3`, mark: "gone()", reason: "r", method: "GET", path: "/dd" },
      { at: `${web}:3`, mark: '"bb"', reason: "r", method: "GET", path: "/zz/:id" },
      { at: `${web}:3`, mark: "c(", reason: "r", method: "GET", path: "/c" },
      { at: `${web}:3`, mark: "c(", reason: "r", method: "PUT", path: "/:id" },
      { at: `${web}:3`, mark: "c(", reason: "r", method: "POST", path: "/*" },
    ],
  });
  assert.deepEqual(read.routes.map((r) => r.key).sort(), [
    "web-ui * /a2",
    "web-ui * /bb",
    "web-ui GET /cc",
    "web-ui POST /*",
  ]);
  assert.deepEqual(read.stale.sort(), [
    `${web}:3 "bb"`,
    `${web}:3 c(`,
    `${web}:3 c(`,
    `${web}:3 gone()`,
    `${web}:4 d()`,
  ]);
  assert.throws(
    () =>
      pluginRoutesIn(fileTree({ [web]: 'if (pathname.endsWith("/x") || pathname.endsWith("/y")) x();' }), {
        drop: [{ at: `${web}:1`, mark: "endsWith", reason: "r" }],
        override: [],
        extra: [],
      }),
    /2 つ目の道/,
  );
  assert.throws(
    () =>
      pluginRoutesIn(fileTree({ [web]: 'if (pathname === "/b" || pathname === "/b2") b();' }), {
        drop: [],
        override: [{ at: `${web}:1`, mark: '"/b"', reason: "r", path: "/b2" }],
        extra: [],
      }),
    /2 つ目の道/,
  );
  assert.deepEqual(
    pluginRoutesIn(workTree(REPO)).stale,
    [],
    "a ledger line moved: follow it to its new line in .vicara/ledger/plugin-routes.json",
  );
});

test("plugin relay control: a portal route whose branch hands its own path to core with proxyToUpstream is counted as that core route, also when the headers it forwards depend on the path, while a branch that hands it to another upstream, a fixed path, or also calls something of its own stays its own surface", () => {
  const portal = (body: string) =>
    fixture((files) => {
      files["plugins/portal/src/index.ts"] = [
        'if (pathname === "/v1/things" && method === "GET") {',
        `  ${body}`,
        "}",
      ].join("\n");
    });
  const key = "plugin-route:portal GET /v1/things";
  assert.equal(
    relaysIn(
      portal(
        'return proxyToUpstream(req, res, { baseUrl: CORE, path: pathname, search: url.search }, pathname.startsWith("/v1/") ? A : B);',
      ),
    ).get(key),
    "route:GET /v1/things",
  );
  for (const kept of [
    "return proxyToUpstream(req, res, { baseUrl: AUTH_UPSTREAM, path: pathname }, A);",
    'return proxyToUpstream(req, res, { baseUrl: CORE, path: "/v1/things" }, A);',
    "audit(req); return proxyToUpstream(req, res, { baseUrl: CORE, path: pathname }, A);",
  ])
    assert.equal(relaysIn(portal(kept)).has(key), false, kept);
});

test("surface control: a row added to a table of the fixed tree is red until something names it", () => {
  const before = catalog(fixture())
    .map(idOf)
    .filter((key) => !isKnob(key));
  const named: Requirements = { "REQ-1": { state: "current", surfaces: before } };
  assert.deepEqual(coverage(before, named, []).unbound, []);
  const after = catalog(
    fixture((files) => {
      files["src/api/routes/things.ts"] = files["src/api/routes/things.ts"]!.replace(
        "];",
        '  { method: "POST", path: "/v1/things", auth: "either", handle: addThing },\n];',
      );
    }),
  )
    .map(idOf)
    .filter((key) => !isKnob(key));
  assert.deepEqual(coverage(after, named, []).unbound, ["route:POST /v1/things"]);
  assert.deepEqual(coverage(after, { "REQ-1": { state: "retired", surfaces: after } }, []).unbound, after);
  assert.deepEqual(coverage(after, named, ["route:POST /v1/things"]).unbound, []);
});

test("footing control: an anchor renamed, a source file gone, or an anchored list emptied is an error, never zero surfaces", () => {
  for (const [file, mark] of ANCHORS)
    assert.throws(
      () =>
        catalog(
          fixture((files) => {
            files[file] = files[file]!.replace(mark, mark.replace(/ (\w)/, " renamed$1"));
          }),
        ),
      /錨/,
      `${file}: ${mark} renamed, and the walk went on`,
    );
  for (const [file] of ANCHORS)
    assert.throws(
      () =>
        catalog(
          fixture((files) => {
            delete files[file];
          }),
        ),
      /木に無い/,
      `${file} gone, and the walk went on`,
    );
  assert.throws(
    () =>
      catalog(
        fixture((files) => {
          delete files["package.json"];
        }),
      ),
    /木に無い/,
    "the root package.json gone, and the walk went on",
  );
  assert.throws(
    () =>
      catalog(
        fixture((files) => {
          files["package.json"] = "{}";
          files["plugins/web-ui/package.json"] = "{}";
        }),
      ),
    /dependencies が 1 件も無い/,
    "no package.json declares a dependency, and the walk read zero",
  );
  for (const [file, from, to] of [
    ["plugins/web-ui/src/shell-state.ts", /\[[^\]]*\]/, "[]"],
    ["src/loops/sources/index.ts", /= \[[^\]]*\]/, "= []"],
    ["src/triggers/types.ts", /export interface Cron extends TriggerBase/, "export interface Cron"],
    ["plugins/web-ui/src/inbox.ts", /registerPaneKind\(\{/, "otherKind({"],
  ] as const)
    assert.throws(
      () =>
        catalog(
          fixture((files) => {
            files[file] = files[file]!.replace(from, to);
          }),
        ),
      /1 (?:件|つ)も無い/,
      `${file}: its list emptied, and the walk read zero`,
    );
  assert.throws(
    () =>
      catalog(
        fixture((files) => {
          for (const file of Object.keys(files))
            if (file !== "src/util/sweeper.ts") files[file] = files[file]!.replaceAll("createSweeper(", "makeTimer(");
        }),
      ),
    /createSweeper を呼ぶ所が 1 つも無い/,
    "no sweeper is created anywhere, and the walk read zero",
  );
  for (const [file, from, to] of [
    ["src/feature-flags.ts", "  inbox_loops:", "  ...PREVIEW_FEATURES,\n  inbox_loops:"],
    ["src/feature-flags.ts", "  inbox_loops:", '  "Swarms Preview": { label: "Swarms preview" },\n  inbox_loops:'],
    ["src/feature-flags.ts", "  inbox_loops:", "  ui_canvas,\n  inbox_loops:"],
    ["src/security/security-posture.ts", '"strict"]', '"strict", POSTURE_EXTRA]'],
    ["src/resolution/config-store.ts", '"personal";', '"personal" | ExtraAccount;'],
    ["src/model/user-model-credential-store.ts", '"oauth";', '"oauth" | `${string}-key`;'],
    ["plugins/web-ui/src/admin/sections.ts", '"models"] },', '"models", "aiUsage"] },'],
    ["plugins/web-ui/src/admin/sections.ts", '"models"] },', '"models"] },\n  { views: EXTRA_VIEWS },'],
    ["plugins/web-ui/src/admin/sections.ts", '"models"] },', '"models"] },\n  ...MORE,'],
    ["plugins/web-ui/src/admin/sections.ts", '"models"] },', '"models"] },\n  { name: "x" },'],
    ["plugins/web-ui/src/admin/sections.ts", '"user"]', '"user", OTHER]'],
    ["plugins/web-ui/src/admin/sections.ts", "section.views)", "section.views[0])"],
  ] as const)
    assert.throws(
      () =>
        catalog(
          fixture((files) => {
            files[file] = files[file]!.replace(from, to);
          }),
        ),
      /読めない形/,
      `${file}: ${to.trim()} in its list, and the walk went on without it`,
    );
  for (const [element, why] of [
    ["  strayResource,", /strayResource の定義が引き当たらない/],
    ["  ...extraResources,", /読めない形/],
    ['  ...([undefined, other] as const).map((p): AdminResource => ({ id: p ?? "x", kind: "custom" })),', /読めない形/],
  ] as const)
    assert.throws(
      () =>
        catalog(
          fixture((files) => {
            files["src/api/routes/admin-resources.ts"] = files["src/api/routes/admin-resources.ts"]!.replace(
              "  decisionsResource,",
              `  decisionsResource,\n${element}`,
            );
          }),
        ),
      why,
      `${element.trim()} in the admin resources, and the walk went on without it`,
    );
  for (const [element, why] of [
    ["  strayTool,", /引き当たらない/],
    ["  ...strayList,", /読めない形/],
  ] as const)
    assert.throws(
      () =>
        catalog(
          fixture((files) => {
            files["src/agent/agent-tools.ts"] = files["src/agent/agent-tools.ts"]!.replace(
              "  memory,",
              `  memory,\n${element}`,
            );
          }),
        ),
      why,
      `${element.trim()} in the tools array, and the walk went on without it`,
    );
  assert.throws(
    () =>
      catalog(
        fixture((files) => {
          files["src/api/routes/admin.ts"] = files["src/api/routes/admin.ts"]!.replace(
            "  ]),",
            '  ]).map((route) => ({ ...route, admin: { unattended: { grant: "g", summary: "s" } } })),',
          );
        }),
      ),
    /unread route map/,
    "a map over the admin routes that sets a field other than browser, and the walk went on without it",
  );
});

test("tool function control: a function that returns one defineTool is that tool, and one that returns a tool in more than one place stops the catalog rather than counting only its last", () => {
  const withTool = (declaration: string, use: string): Tree =>
    fixture((files) => {
      files["src/agent/agent-tools.ts"] = files["src/agent/agent-tools.ts"]!.replace(
        "const tools = [\n  memory,",
        `${declaration}\nconst tools = [\n  memory,\n  ${use},`,
      );
    });
  const single = catalog(withTool('function oneTool() { return defineTool({ name: "single" }); }', "oneTool()")).map(
    idOf,
  );
  assert.ok(single.includes("tool:single"));
  assert.throws(
    () =>
      catalog(
        withTool(
          'function pick(on) { if (on) return defineTool({ name: "early" }); return defineTool({ name: "late" }); }',
          "pick(on)",
        ),
      ),
    /引き当たらない/,
  );
});

test("resource action control: a resource tool's actions are read from an object literal, a name bound to one, or a call of a function that returns one, and any other form stops the catalog", () => {
  const withResource = (declaration: string, use: string): Tree =>
    fixture((files) => {
      files["src/agent/agent-tools.ts"] = files["src/agent/agent-tools.ts"]!.replace(
        "const tools = [\n  memory,",
        `function pilotTools(kit) { const review = 1; return { review, waive: review }; }\n${declaration}\nconst tools = [\n  memory,\n  ${use},`,
      );
    });
  for (const [declaration, use] of [
    ["const pilot = pilotTools(kit);", 'resourceTool("pilot", pilot)'],
    ["", 'resourceTool("pilot", pilotTools(kit))'],
  ]) {
    const keys = catalog(withResource(declaration!, use!)).map(idOf);
    assert.ok(keys.includes("tool-action:pilot.review") && keys.includes("tool-action:pilot.waive"), use);
  }
  assert.throws(() => catalog(withResource("", 'resourceTool("pilot", otherTools(kit))')), /読めない形/);
});

test("naming control: a name dropped from a requirement, a name only a requirement placed under a grid holds, or a name the catalog does not hold, is red", () => {
  const all = catalog(fixture())
    .map(idOf)
    .filter((key) => !isKnob(key));
  const dropped = coverage(all, { "REQ-1": { state: "current", surfaces: all.slice(1) } }, []);
  assert.deepEqual(dropped.unbound, [all[0]]);
  const homed = coverage(
    all,
    {
      "REQ-1": { state: "current", surfaces: all.slice(1) },
      "REQ-2": { state: "current", home: "GRD-1", surfaces: [all[0]!] },
    },
    [],
  );
  assert.deepEqual(homed.unbound, [all[0]]);
  const extra = coverage(all, { "REQ-1": { state: "current", surfaces: [...all, "tool:nowhere"] } }, ["env:NOWHERE"]);
  assert.deepEqual(extra.floating, ["REQ-1 tool:nowhere", "list env:NOWHERE"]);
  const twice = coverage(all, { "REQ-1": { state: "current", surfaces: all } }, [
    all[0]!,
    "env:NOWHERE",
    "env:NOWHERE",
  ]);
  assert.deepEqual(twice.both, [all[0]]);
  assert.deepEqual(twice.repeated, ["env:NOWHERE"]);
});

test("knob binding control: a knob is bound by a row of the knob grid and every other surface by a requirement, so a knob a requirement names, or a route a knob row names, binds nothing and is misplaced", () => {
  const all = catalog(fixture()).map(idOf);
  const knobs = all.filter(isKnob);
  const rest = all.filter((key) => !isKnob(key));
  assert.ok(knobs.length && rest.length);
  const fine = coverage(all, { "REQ-1": { state: "current", surfaces: rest } }, [], { "ROW-1": knobs });
  assert.deepEqual([fine.unbound, fine.misplaced, fine.floating], [[], [], []]);
  const swapped = coverage(all, { "REQ-1": { state: "current", surfaces: knobs } }, [], { "ROW-1": rest });
  assert.deepEqual(swapped.unbound.sort(), [...all].sort());
  assert.equal(swapped.misplaced.length, all.length);
  const gone = coverage(all, { "REQ-1": { state: "current", surfaces: rest } }, [], {
    "ROW-1": [...knobs, "feature-flag:gone"],
  });
  assert.deepEqual(gone.floating, ["GRD-9 ROW-1 feature-flag:gone"]);
  assert.deepEqual(
    knobRowsOf(JSON.stringify({ "GRD-9": { tables: [{ rows: { "ROW-1": { surfaces: [...rest, ...knobs] } } }] } })),
    { "ROW-1": knobs },
  );
});

test("knob value control: a flag and a boolean setting take on or off, a posture setting and a user's setting take the values their source lists, and any other setting takes any value", () => {
  assert.deepEqual(Object.fromEntries(knobsIn(fixture())), {
    "feature-flag:swarms": ["on", "off"],
    "feature-flag:inbox_loops": ["on", "off"],
    "admin-setting:security-posture": ["dangerous", "auto", "strict"],
    "admin-setting:sharing-posture": ["isolated", "open"],
    "admin-setting:individual-model-auth": ["on", "off"],
    "admin-setting:decisions": null,
    "admin-setting:runtime": null,
    "admin-setting:cron-runtime": null,
    "user-setting:model-account": ["company", "personal"],
    "user-setting:model-key": ["apikey", "oauth"],
  });
});

test("count control: a kind that grew, shrank, appeared or vanished is drift", () => {
  assert.deepEqual(drift({ a: 2, b: 1 }, { a: 2, b: 1 }), []);
  assert.deepEqual(drift({ a: 3, b: 1 }, { a: 2, b: 1 }), ["a: 3, recorded 2"]);
  assert.deepEqual(drift({ a: 1, b: 1 }, { a: 2, b: 1 }), ["a: 1, recorded 2"]);
  assert.deepEqual(drift({ a: 2, b: 1, c: 1 }, { a: 2, b: 1 }), ["c: 1, recorded 0"]);
  assert.deepEqual(drift({ a: 2 }, { a: 2, b: 1 }), ["b: 0, recorded 1"]);
});

test("grid naming control: a surface any grid's row names is gridded, the ungridded list holds only surfaces a current requirement binds that no row names, once each, and neither a surface no requirement binds nor an environment variable is in scope", () => {
  const grids = JSON.stringify({
    "GRD-1": { tables: [{ rows: { "ROW-1": { surfaces: ["env:A"] }, "ROW-2": {} } }] },
    "GRD-4": { tables: [{ rows: { "ROW-3": { surfaces: ["route:GET /v1/a"] } } }] },
  });
  const names = gridNamesOf(grids);
  assert.deepEqual(names, ["env:A", "route:GET /v1/a"]);
  const keys = [
    "env:A",
    "route:GET /v1/a",
    "route:GET /v1/b",
    "route:GET /v1/c",
    "tool:files",
    "tool:homed",
    "tool:loose",
  ];
  const scope = gridScope(keys, {
    "REQ-1": { state: "current", surfaces: ["env:A", "route:GET /v1/a", "route:GET /v1/b", "route:GET /v1/c"] },
    "REQ-2": { state: "current", surfaces: ["tool:files"] },
    "REQ-3": { state: "retired", surfaces: ["tool:loose"] },
    "REQ-4": { state: "current", home: "GRD-1", surfaces: ["tool:homed"] },
  });
  assert.deepEqual(scope, ["route:GET /v1/a", "route:GET /v1/b", "route:GET /v1/c", "tool:files"]);
  assert.deepEqual(gridCoverage(scope, names, ["route:GET /v1/b", "tool:files"]), {
    ungridded: ["route:GET /v1/c"],
    floating: [],
    both: [],
    repeated: [],
  });
  assert.deepEqual(
    gridCoverage(scope, names, [
      "route:GET /v1/a",
      "route:GET /v1/b",
      "route:GET /v1/b",
      "route:GET /v1/c",
      "env:A",
      "tool:loose",
      "tool:files",
    ]),
    {
      ungridded: [],
      floating: ["env:A", "tool:loose"],
      both: ["route:GET /v1/a", "env:A"],
      repeated: ["route:GET /v1/b"],
    },
  );
});

test("line control: a line whose kind the catalog does not count is unreadable", () => {
  assert.deepEqual(unreadable(["tool:files", "nonsense", "toolz:files", "env:A"]), ["nonsense", "toolz:files"]);
});

test("read control: a path the commit lacks is left out of what the tree reads, and the paths after it still read whole", () => {
  const read = gitTree(REPO, "HEAD").read(["deploy/layers/amate/no-such-file.ts", "package.json"]);
  assert.equal(read.has("deploy/layers/amate/no-such-file.ts"), false);
  assert.equal(
    read.get("package.json"),
    execFileSync("git", ["show", "HEAD:package.json"], { cwd: REPO, encoding: "utf8" }),
  );
});

test("file tree control: an in-memory tree lists its files sorted and reads only the files it holds", () => {
  const tree = fileTree({ "src/b.ts": "b", "src/a.ts": "a" });
  assert.deepEqual(tree.files, ["src/a.ts", "src/b.ts"]);
  assert.deepEqual([...tree.read(["src/b.ts", "src/gone.ts", "constructor"])], [["src/b.ts", "b"]]);
});
