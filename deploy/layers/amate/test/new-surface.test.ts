import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import {
  ACKNOWLEDGED,
  KINDS,
  judgeSurface,
  newSurface,
  promiseTests,
  readAcknowledged,
  uncounted,
  unpromisedTests,
  type Item,
} from "../new-surface.ts";
import { envsIn, workTree } from "../surfaces.ts";
import { treeBase } from "./audit-path.ts";
import { REPO } from "./route-tables.ts";

function git(repo: string, ...args: string[]): string {
  return execFileSync(
    "git",
    [
      "-c",
      "user.email=t@t",
      "-c",
      "user.name=t",
      "-c",
      "commit.gpgsign=false",
      "-c",
      "init.defaultBranch=main",
      ...args,
    ],
    { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();
}

function write(repo: string, files: Record<string, string>): string {
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, name)), { recursive: true });
    writeFileSync(join(repo, name), body);
  }
  git(repo, "add", "-A");
  git(repo, "commit", "-qm", "step");
  return git(repo, "rev-parse", "HEAD");
}

const GATES = {
  "deploy/layers/amate/test/route-auth.test.ts": "",
  "deploy/layers/amate/test/audit-call-path.test.ts": "",
  "deploy/layers/amate/test/migration-drift.test.ts": "",
  "deploy/layers/amate/test/migration-checksum-ancestry.test.ts": "",
  "plugins/web-ui/test/bare-copy.test.ts": "",
  "plugins/web-ui/test/i18n-source.test.ts": "",
};

const ROUTE_TABLE = (rows: string[]): string =>
  `export const thingRoutes: ReadonlyArray<Route<ApiCtx>> = [\n${rows.map((r) => `  ${r},`).join("\n")}\n];\n`;

function history(gates: Record<string, string> = GATES): { repo: string; before: string; after: string } {
  const repo = mkdtempSync(join(tmpdir(), "new-surface-"));
  git(repo, "init", "-q");
  const old = "export const kept = 1;\n".repeat(20);
  const before = write(repo, {
    ...gates,
    "src/old.ts": old,
    "src/as-is.ts": "export const same = 1;\n",
    "plugins/auth/src/old-form.ts": old,
    "src/api/routes/things.ts": ROUTE_TABLE([
      '{ method: "GET", path: "/v1/things", auth: "either", handle: listThings }',
    ]),
    "src/config.ts": 'export const store = env.OLD_KNOB;\nregister("things/store/0001");\n',
    "db/schema.sql": "CREATE TABLE t (id int);\n",
    "db/migrations/0001-first.sql": "SELECT 1;\n",
    "db/fork/0001-ours.sql": "SELECT 1;\n",
    "plugins/admin/ui/settings.ts": "html`<h2>Saved settings</h2>`;\n",
    "plugins/auth/src/pages.ts": 'const title = "Sign in here";\n',
    "plugins/web-ui/src/chat.ts": 'const empty = t("Nothing yet");\n',
  });
  for (const gone of ["src/old.ts", "src/as-is.ts", "plugins/auth/src/old-form.ts"]) rmSync(join(repo, gone));
  const after = write(repo, {
    "src/grown.ts": `${old}export const more = 1;\n`,
    "src/moved-as-is.ts": "export const same = 1;\n",
    "plugins/auth/src/form.ts": `${old}export const more = 1;\n`,
    "src/INDEX.md": "- Gifts: `src/gift.ts`.\n",
    "src/wrap.sh": "echo wrapped\n",
    "cli/src/gift.ts": "export const present = 1;\n",
    "src/api/routes/things.ts": ROUTE_TABLE([
      '{ method: "GET", path: "/v1/things", auth: "either", handle: listThings }',
      '{ method: "POST", path: "/v1/things", auth: "either", handle: createThing }',
    ]),
    "src/config.ts":
      'export const store = env.OLD_KNOB;\nexport const ttl = process.env.NEW_TTL_HOURS;\nregister("things/store/0001");\nregister("things/store/0002-backfill");\n',
    "src/config.test.ts": "process.env.ONLY_IN_A_TEST = 'x';\n",
    "db/migrations/0002-second.sql": "SELECT 2;\n",
    "db/fork/0002-ours-again.sql": "SELECT 2;\n",
    "plugins/admin/ui/settings.ts": "html`<h2>Saved settings</h2><p>Fallback runtime</p>`;\n",
    "plugins/admin/ui/spend.ts": "html`<h2>Spend by model</h2><p>No spend recorded</p>`;\n",
    "plugins/admin/ui/spend.css": ".spend { color: red; }\n",
    "plugins/auth/src/pages.ts": 'const title = "Sign in here";\nconst more = "Sign in with password";\n',
    "plugins/auth/src/moved.ts": 'const again = "Sign in here";\n',
    "plugins/web-ui/src/chat.ts": 'const empty = t("Nothing yet");\nconst label = "Email filter";\n',
    "plugins/web-ui/src/inbox-chat.ts": 'const head = "Inbox assistant";\n',
    "plugins/fresh/src/index.ts": 'const hello = "Hello there";\n',
    "src/gift.ts": "export const gift = 1;\n",
    "src/贈り物.md": "Give one gift.\n",
    "src/held.ts": "export const held = 1;\n",
    "test/held.test.ts": "",
    ".vicara/ledger/tests.json": JSON.stringify({ "TST-1": { file: "test/held.test.ts", promises: ["PRM-1"] } }),
    ".vicara/ledger/mutations.json": JSON.stringify([
      { id: "breaks-held", file: "src/held.ts", find: "1", replace: "2", expect_red: ["TST-1"], promise: "PRM-1" },
    ]),
  });
  return { repo, before, after };
}

function shape(items: Item[]): string[] {
  return items
    .map(
      (i) => `${i.kind} ${i.key} ${i.gate ? `<- ${i.gate.files[0]}` : "UNWATCHED"}${i.phrases ? ` +${i.phrases}` : ""}`,
    )
    .sort();
}

test("each kind lists only what the new base added, names the gate that walks it, and leaves the rest unwatched", () => {
  const { repo, before, after } = history();
  try {
    assert.deepEqual(shape(newSurface(repo, before, after)), [
      "copy plugins/admin: Fallback runtime UNWATCHED",
      "copy plugins/auth: Sign in with password UNWATCHED",
      "copy plugins/web-ui: Email filter <- plugins/web-ui/test/bare-copy.test.ts",
      "copy plugins/web-ui: Inbox assistant <- plugins/web-ui/test/bare-copy.test.ts",
      "env NEW_TTL_HOURS UNWATCHED",
      "migration fork/0002-ours-again <- deploy/layers/amate/test/migration-drift.test.ts",
      "migration migrations/0002-second <- deploy/layers/amate/test/migration-drift.test.ts",
      "migration things/store/0002-backfill <- deploy/layers/amate/test/migration-drift.test.ts",
      "route POST /v1/things <- deploy/layers/amate/test/route-auth.test.ts",
      "screen plugins/admin/ui/spend.ts UNWATCHED +2",
      "screen plugins/auth/src/form.ts UNWATCHED",
      "screen plugins/auth/src/moved.ts UNWATCHED",
      "screen plugins/fresh/ UNWATCHED",
      "screen plugins/web-ui/src/inbox-chat.ts <- plugins/web-ui/test/bare-copy.test.ts",
      "source cli/src/gift.ts UNWATCHED",
      "source src/gift.ts UNWATCHED",
      "source src/grown.ts UNWATCHED",
      "source src/held.ts <- test/held.test.ts",
      "source src/wrap.sh UNWATCHED",
      "source src/贈り物.md UNWATCHED",
    ]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

function removal(): { repo: string; before: string; after: string; fork: string } {
  const repo = mkdtempSync(join(tmpdir(), "new-surface-gone-"));
  git(repo, "init", "-q");
  const before = write(repo, {
    ...GATES,
    "src/monitor.ts": "export const contextOnly = nobodyCalls;\nexport const removedOnly = legacy;\n",
    "src/api/routes/things.ts": ROUTE_TABLE([
      '{ method: "GET", path: "/v1/things", auth: "either", handle: listThings }',
      '{ method: "DELETE", path: "/v1/things/:id", auth: "either", handle: dropThing }',
    ]),
    "src/config.ts": "export const store = env.OLD_KNOB;\nexport const legacy = env.LEGACY_FLAG;\n",
    "src/report.ts": "export function redactEvent(e) { return e; }\nexport function movedHelper() {}\n",
    "src/unused.ts": "export function nobodyCalls() {}\n",
    "plugins/web-ui/src/old-panel.ts": "export const panel = 1;\n",
  });
  write(repo, {
    "src/api/routes/things.ts": ROUTE_TABLE([
      '{ method: "GET", path: "/v1/things", auth: "either", handle: listThings }',
    ]),
    "src/config.ts": "export const store = env.OLD_KNOB;\n",
    "src/report.ts": "export function report(e) { return e; }\n",
    "src/helpers.ts": "export function movedHelper() {}\n",
    "src/unused.ts": "export const unused = 0;\n",
  });
  git(repo, "rm", "-q", "plugins/web-ui/src/old-panel.ts");
  git(repo, "commit", "-qm", "drop panel");
  const after = git(repo, "rev-parse", "HEAD");
  git(repo, "checkout", "-q", before);
  const fork = write(repo, {
    "src/monitor.ts": "export const contextOnly = nobodyCalls;\nexport const hook = { beforeSend: redactEvent };\n",
  });
  git(repo, "checkout", "-q", after);
  return { repo, before, after, fork };
}

test("what the new base removed is listed too, and a removed name the lines we added lean on is marked", () => {
  const { repo, before, after, fork } = removal();
  try {
    const items = newSurface(repo, before, after, fork).filter((i) => i.kind.endsWith("-gone"));
    assert.deepEqual(shape(items), [
      "env-gone LEGACY_FLAG UNWATCHED",
      "export-gone legacy UNWATCHED",
      "export-gone nobodyCalls UNWATCHED",
      "export-gone panel UNWATCHED",
      "export-gone redactEvent UNWATCHED",
      "route-gone DELETE /v1/things/:id UNWATCHED",
      "screen-gone plugins/web-ui/src/old-panel.ts UNWATCHED",
    ]);
    assert.deepEqual(
      items.filter((i) => i.forkLeans).map((i) => [i.key, i.forkLeans]),
      [["redactEvent", ["src/monitor.ts"]]],
      "only the name a line we added spells is marked as one the fork leaned on",
    );
    assert.ok(!items.some((i) => i.key === "movedHelper"), "a name that moved to another file is not gone");
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

function withLedger(): { repo: string; before: string; after: string } {
  const { repo, before } = removal();
  const after = write(repo, {
    ".vicara/ledger/tests.json": JSON.stringify({
      "TST-1": { file: "test/redact.test.ts", promises: ["PRM-1"] },
      "TST-2": { file: "test/routes.test.ts", promises: ["PRM-2"] },
      "TST-3": { file: "deploy/layers/amate/test/gate.test.ts", promises: ["PRM-3"] },
      "TST-4": { file: "test/deep/nested.test.ts", promises: ["PRM-4"] },
      "TST-5": { file: "plugins/web-ui/test/panel.test.ts", promises: ["PRM-5"] },
      "TST-6": { file: "test/moved-away.test.ts", promises: ["PRM-6"] },
    }),
    ".vicara/ledger/mutations.json": JSON.stringify([
      {
        id: "drops-the-route",
        file: "src/api/routes/things.ts",
        find: 'path: "/v1/things/:id"',
        replace: 'path: "/v1/things/:gone"',
        expect_red: ["TST-2"],
        promise: "PRM-2",
      },
      {
        id: "longer-path",
        file: "src/api/routes/things.ts",
        find: 'path: "/v1/things/:id/archive"',
        replace: 'path: "/v1/elsewhere"',
        expect_red: ["TST-5"],
        promise: "PRM-5",
      },
      {
        id: "keeps-the-name",
        file: "src/report.ts",
        find: "export function redactEvent(e) { return e; }",
        replace: "export function redactEvent(e) { return null; }",
        expect_red: ["TST-1"],
        promise: "PRM-1",
      },
      {
        id: "layer-gate-only",
        file: "src/config.ts",
        find: "export const legacy = env.LEGACY_FLAG;",
        replace: "export const kept = 1;",
        expect_red: ["TST-3"],
        promise: "PRM-3",
      },
      {
        id: "nested-only",
        file: "src/config.ts",
        find: "env.LEGACY_FLAG",
        replace: "env.OTHER_FLAG",
        expect_red: ["TST-4"],
        promise: "PRM-4",
      },
      {
        id: "drops-the-panel",
        file: "plugins/web-ui/src/old-panel.ts",
        find: "export const panel = 1;",
        replace: "",
        expect_red: ["TST-5"],
        promise: "PRM-5",
      },
    ]),
    "test/redact.test.ts": "import { redactEvent } from '../src/report.ts';\n",
    "test/routes.test.ts": "const status = await fetchStatus();\n",
    "deploy/layers/amate/test/gate.test.ts": "const fixture = 'env.LEGACY_FLAG';\n",
    "test/deep/nested.test.ts": "nobodyCalls();\n",
    "plugins/web-ui/test/panel.test.ts": "const seen = '/v1/things/:id/archive';\n",
    "README.md": "notes\n",
    "plugins/web-ui/skills/guide/SKILL.md": "how the agent behaves\n",
    "package.json": "{}\n",
    "scripts/build.mjs": "export {};\n",
  });
  return { repo, before, after };
}

test("a gone name is watched only by a promise test that a mutation removing that name turns red, and that sync.sh --check runs; a test that merely spells it vouches for nothing", () => {
  const { repo, before, after } = withLedger();
  try {
    const items = newSurface(repo, before, after).filter((i) => i.kind.endsWith("-gone"));
    assert.deepEqual(shape(items), [
      "env-gone LEGACY_FLAG UNWATCHED",
      "export-gone legacy UNWATCHED",
      "export-gone nobodyCalls UNWATCHED",
      "export-gone panel <- plugins/web-ui/test/panel.test.ts",
      "export-gone redactEvent UNWATCHED",
      "route-gone DELETE /v1/things/:id <- test/routes.test.ts",
      "screen-gone plugins/web-ui/src/old-panel.ts UNWATCHED",
    ]);
    const route = items.find((i) => i.kind === "route-gone");
    assert.deepEqual(
      route?.gate?.files,
      ["test/routes.test.ts"],
      "a longer path in another mutation's aim does not count",
    );
    assert.match(route?.gate?.walks ?? "", /約束 PRM-2（変異 drops-the-route）/);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("the ledger's tests sync.sh --check runs are listed per place, and a ledger row whose file left the tree is named", () => {
  const { repo } = withLedger();
  try {
    const core = promiseTests(repo, ".");
    assert.deepEqual(core.files, ["test/redact.test.ts", "test/routes.test.ts"]);
    assert.deepEqual(core.missing, ["TST-6 test/moved-away.test.ts"]);
    assert.deepEqual(core.unrun, ["test/deep/nested.test.ts"]);
    assert.deepEqual(promiseTests(repo, "plugins/web-ui").files, ["test/panel.test.ts"]);
    assert.deepEqual(promiseTests(repo, "plugins/admin").files, []);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("the files of the diff no kind walks are counted by declared kind, and a file no declaration covers is named", () => {
  const { repo, before, after } = withLedger();
  try {
    const lines = uncounted(repo, before, after);
    assert.match(lines[0]!, /^数えなかった片: 差分の file \d+ のうち、片を探した file は \d+。/);
    assert.ok(
      lines.some((l) => l.startsWith("  数えない種類 文書: 1 file")),
      lines.join("\n"),
    );
    assert.ok(
      lines.some((l) => l.startsWith("  数えない種類 依存の宣言: 1 file")),
      lines.join("\n"),
    );
    assert.ok(
      lines.some((l) => /^ {2}数えない種類 試験: [1-9]\d* file/.test(l)),
      lines.join("\n"),
    );
    const at = lines.findIndex((l) => l.startsWith("  どの宣言にも当たらない file: "));
    const named = lines.slice(at + 1).map((l) => l.trim());
    assert.ok(named.includes("scripts/build.mjs"), lines.join("\n"));
    assert.ok(
      named.includes("plugins/web-ui/skills/guide/SKILL.md"),
      "a .md the agent reads is not a document a person reads",
    );
    assert.equal(lines[at], `  どの宣言にも当たらない file: ${named.length}`);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("a test file upstream adds that the ledger does not name is listed as a promise candidate, and one it changes or the ledger names is not", () => {
  const repo = mkdtempSync(join(tmpdir(), "new-surface-"));
  try {
    git(repo, "init", "-q");
    const before = write(repo, { "test/kept.test.ts": "a\n" });
    write(repo, {
      ".vicara/ledger/tests.json": JSON.stringify({
        "TST-1": { file: "test/named.test.ts", promises: ["PRM-1"] },
      }),
    });
    const after = write(repo, {
      "test/kept.test.ts": "b\n",
      "test/named.test.ts": "c\n",
      "test/fresh.test.ts": "d\n",
      "plugins/web-ui/test/panel.test.ts": "e\n",
      "test/helper.ts": "f\n",
    });
    assert.deepEqual(unpromisedTests(repo, before, after), [
      "約束の候補: 上流が足した試験 file 3 のうち、約束の台帳（.vicara/ledger/tests.json）が名指さないもの 2",
      "  plugins/web-ui/test/panel.test.ts",
      "  test/fresh.test.ts",
    ]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("each direction is listed on its own: a diff that only adds shows nothing gone, one that only removes shows nothing new", () => {
  const { repo, before, after } = history();
  try {
    assert.deepEqual(
      newSurface(repo, before, after).filter((i) => i.kind.endsWith("-gone")),
      [],
      "the adding history removes nothing",
    );
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
  const gone = removal();
  try {
    assert.deepEqual(
      newSurface(gone.repo, gone.before, gone.after)
        .filter((i) => !i.kind.endsWith("-gone"))
        .map((i) => `${i.kind} ${i.key}`),
      ["source src/helpers.ts"],
      "the removing history adds only the file a helper moved to",
    );
  } finally {
    rmSync(gone.repo, { recursive: true, force: true });
  }
});

test("a kind whose gate file has left the tree is unwatched, so a deleted gate cannot keep vouching for new surface", () => {
  const { repo, before, after } = history(
    Object.fromEntries(Object.entries(GATES).filter(([name]) => !name.endsWith("/route-auth.test.ts"))),
  );
  try {
    const route = newSurface(repo, before, after).find((i) => i.kind === "route");
    assert.equal(route?.key, "POST /v1/things");
    assert.equal(route?.gate, null);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("an environment variable read through a helper that takes its name as a string is new surface, in its own file or another, and a string handed to a helper that reads no environment is not", () => {
  const repo = mkdtempSync(join(tmpdir(), "new-surface-helper-"));
  try {
    git(repo, "init", "-q");
    const before = write(repo, { "src/config.ts": "export const store = env.OLD_KNOB;\n" });
    const after = write(repo, {
      "src/config.ts": [
        "export const store = env.OLD_KNOB;",
        "const num = (name: string): number | undefined => numEnvStrict(name, env[name]);",
        'export const cpus = num("MODAL_CPUS");',
        "const opt = (env: NodeJS.ProcessEnv, name: string, key: string) => ({ [key]: numEnvStrict(name, env[name]) });",
        'export const memory = opt(env, "MODAL_MEMORY_MB", "memoryMb");',
        'export const flag = boolEnvStrict("ONLY_A_LABEL", value);',
        "",
      ].join("\n"),
      "src/harness/opencode-plugin.ts": [
        'function requiredEnv(name: "OPENCODE_BRIDGE_URL"): string {',
        "  return globalThis.process.env[name]?.trim() ?? '';",
        "}",
        'const url = requiredEnv("OPENCODE_BRIDGE_URL");',
        "function describe(name: string): string {",
        "  return name.toLowerCase();",
        "}",
        'const label = describe("NOT_AN_ENV");',
        "",
      ].join("\n"),
      "plugins/portal/src/index.ts": [
        "function playgroundIntEnv(name: string, fallback: number): number {",
        "  const raw = process.env[name]?.trim();",
        "  return raw ? Number(raw) : fallback;",
        "}",
        'const mints = playgroundIntEnv("PORTAL_PLAYGROUND_MINTS_PER_IP", 30);',
        "",
      ].join("\n"),
      "cli/src/util.ts":
        "export function envNum(name: string, fallback: number): number {\n  const raw = process.env[name];\n  return raw ? Number(raw) : fallback;\n}\n",
      "cli/src/config.ts": 'import { envNum } from "./util.ts";\nexport const port = envNum("QM_BASE_PORT", 8080);\n',
      "cli/src/other.ts": 'export const stray = envNum("NOT_IMPORTED_HERE", 1);\n',
    });
    assert.deepEqual(shape(newSurface(repo, before, after).filter((i) => i.kind === "env")), [
      "env MODAL_CPUS UNWATCHED",
      "env MODAL_MEMORY_MB UNWATCHED",
      "env OPENCODE_BRIDGE_URL UNWATCHED",
      "env PORTAL_PLAYGROUND_MINTS_PER_IP UNWATCHED",
      "env cli/src: QM_BASE_PORT UNWATCHED",
    ]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("core and cli/src are diffed apart: a name core stops reading is gone though cli/src still reads it, and one only cli/src adds is new under cli/src", () => {
  const repo = mkdtempSync(join(tmpdir(), "new-surface-cli-env-"));
  try {
    git(repo, "init", "-q");
    const before = write(repo, {
      "src/config.ts": "export const backend = env.SANDBOX_BACKEND;\n",
      "cli/src/config.ts": "export const backend = process.env.SANDBOX_BACKEND;\n",
    });
    const after = write(repo, {
      "src/config.ts": "export const backend = env.SANDBOX_KIND;\n",
      "cli/src/config.ts":
        "export const backend = process.env.SANDBOX_BACKEND;\nexport const kind = process.env.SANDBOX_KIND;\nexport const port = process.env.QM_BASE_PORT;\n",
    });
    assert.deepEqual(shape(newSurface(repo, before, after).filter((i) => i.kind.startsWith("env"))), [
      "env SANDBOX_KIND UNWATCHED",
      "env cli/src: QM_BASE_PORT UNWATCHED",
      "env cli/src: SANDBOX_KIND UNWATCHED",
      "env-gone SANDBOX_BACKEND UNWATCHED",
    ]);
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("the tree's environment variables read through a helper given the name as a string are all seen, the nine the old walk missed that the tree still reads among them", () => {
  const names = envsIn(workTree(REPO));
  for (const name of [
    "MODAL_NATIVE_SNAPSHOT_INTERVAL_SEC",
    "MODAL_SNAPSHOT_RETENTION_SEC",
    "MODAL_CPUS",
    "MODAL_SANDBOX_TIMEOUT_SEC",
    "MODAL_ROTATE_AFTER_SEC",
    "MODAL_REAP_IDLE_SEC",
    "AWS_SANDBOX_CPUS",
    "E2B_SANDBOX_TTL_SEC",
    "MEMORABLE_HOME",
  ])
    assert.ok(names.has(name), `${name} is read in the tree, and the walk does not see it`);
});

const BASE = "a".repeat(40);
const OTHER = "b".repeat(40);
const unwatched: Item = { kind: "env", key: "NEW_TTL_HOURS", file: "src/config.ts", gate: null };
const watched: Item = {
  kind: "route",
  key: "POST /v1/things",
  file: "src/api/routes/things.ts",
  gate: { files: ["x"], walks: "x" },
};

test("an unwatched item is red until a line stamped with this sync's base gives a reason for it", () => {
  assert.deepEqual(judgeSurface([unwatched, watched], "", BASE).red, [
    "どの門も歩かない新しい面: env NEW_TTL_HOURS  (src/config.ts)",
  ]);
  const verdict = judgeSurface(
    [unwatched, watched],
    `# base ${BASE}\nenv\tNEW_TTL_HOURS\tread only by the e2b backend\n`,
    BASE,
  );
  assert.deepEqual(verdict.red, []);
  assert.equal(verdict.acknowledged.get(unwatched), "read only by the e2b backend");
});

test("the list expires at the next sync: a line stamped with another base, or with none, vouches for nothing", () => {
  const line = "env\tNEW_TTL_HOURS\twritten for the previous sync\n";
  const expired = judgeSurface([unwatched], `# base ${OTHER}\n${line}`, BASE).red;
  assert.ok(
    expired.some((r) => r.includes("期限が切れた")),
    expired.join("\n"),
  );
  assert.ok(
    expired.some((r) => r.includes("env NEW_TTL_HOURS")),
    expired.join("\n"),
  );
  const unstamped = judgeSurface([unwatched], line, BASE).red;
  assert.ok(
    unstamped.some((r) => r.includes("# base")),
    unstamped.join("\n"),
  );
  assert.ok(
    unstamped.some((r) => r.includes("env NEW_TTL_HOURS")),
    unstamped.join("\n"),
  );
});

test("a line that names nothing new, names a watched item, repeats, or gives no reason is itself red", () => {
  const red = judgeSurface(
    [unwatched, watched],
    [
      `# base ${BASE}`,
      "env\tNEW_TTL_HOURS\treason",
      "env\tNEW_TTL_HOURS\treason",
      "env\tNEVER_ADDED\treason",
      "route\tPOST /v1/things\treason",
      "env\tNO_REASON\t ",
      "knob\tX\treason",
    ].join("\n"),
    BASE,
  ).red;
  for (const expected of [
    "同じ行が 2 度ある: env NEW_TTL_HOURS",
    "どれも指していない: env NEVER_ADDED",
    "門が既に見ている面を承知の一覧に書いている（外す）: route POST /v1/things",
    "読めない行",
  ])
    assert.ok(
      red.some((r) => r.includes(expected)),
      `missing ${expected}:\n${red.join("\n")}`,
    );
  assert.equal(red.filter((r) => r.includes("読めない行")).length, 2);
});

test("the list in the tree is readable, and while it holds a line it names the tree's upstream base", () => {
  const text = readFileSync(ACKNOWLEDGED, "utf8");
  const { base, acks, unreadable } = readAcknowledged(text);
  assert.deepEqual(unreadable, [], `lines ${ACKNOWLEDGED} cannot read`);
  for (const ack of acks) assert.ok(KINDS.includes(ack.kind as (typeof KINDS)[number]));
  if (!acks.length) {
    assert.equal(base, "", `${ACKNOWLEDGED} holds no line, so it must not claim a base either`);
    return;
  }
  const resolved = treeBase();
  assert.ok(
    "base" in resolved,
    `${ACKNOWLEDGED} holds lines and the tree's upstream base could not be resolved, so their expiry cannot be read. Fetch upstream or empty the file`,
  );
  assert.equal(
    base,
    resolved.base,
    `${ACKNOWLEDGED} was stamped at ${base} and the tree's upstream base is now ${resolved.base}: a sync has landed since. Judge the new surface again and rewrite the file`,
  );
});

const SYNC_12 = {
  before: "9143874bfa00ca13cf8a9df5f6bf8b033c89e11e",
  after: "4d4e260b7d04472107ec27bd6daff49de8fe4297",
};
const reachable = [SYNC_12.before, SYNC_12.after].every((sha) => {
  try {
    execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { cwd: REPO, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
});

test(
  "on sync (12) the walk still sees what upstream added, so a walk gone blind cannot read as nothing new",
  { skip: !reachable },
  () => {
    const keys = shape(newSurface(REPO, SYNC_12.before, SYNC_12.after));
    for (const expected of [
      "route POST /v1/browser-model/chat/completions <- deploy/layers/amate/test/route-auth.test.ts",
      "route POST /v1/keychain/approvals/:id <- deploy/layers/amate/test/route-auth.test.ts",
      "migration directory/store/0004 <- deploy/layers/amate/test/migration-drift.test.ts",
      "migration memory/store/0002-records <- deploy/layers/amate/test/migration-drift.test.ts",
      "env SANDBOX_CAPABILITY_TTL_HOURS UNWATCHED",
      "copy plugins/admin: Fallback runtime UNWATCHED",
    ])
      assert.ok(keys.includes(expected), `missing ${expected}:\n${keys.join("\n")}`);
  },
);

const SYNC_15 = {
  before: "8ff4a4e77088c8b95d624c9447a18a836eeef676",
  after: "7a0b6d987dd2031cfb20c53dadc8a86d5301e80f",
};
const reachable15 = [SYNC_15.before, SYNC_15.after].every((sha) => {
  try {
    execFileSync("git", ["cat-file", "-e", `${sha}^{commit}`], { cwd: REPO, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
});

test(
  "replaying the sync (15) range with today's ledger: the sandbox flag and routes go to a person, and the redaction a promise's mutation proves is watched",
  { skip: !reachable15 },
  () => {
    const items = newSurface(REPO, SYNC_15.before, SYNC_15.after);
    const keys = shape(items);
    for (const expected of [
      "env-gone SANDBOX_RESOURCES_ENABLED UNWATCHED",
      "route-gone GET /v1/admin/sandbox-routes UNWATCHED",
      "route-gone POST /v1/admin/sandbox-routes/:scopeId/migrate UNWATCHED",
      "export-gone sanitizeErrorEvent <- test/analytics-setting-and-sentry-report-entrances.test.ts",
      "export-gone sanitizeTransactionEvent UNWATCHED",
      "export-gone sanitizeBrowserError <- plugins/web-ui/test/browser-report-redaction-entrances.test.ts",
    ])
      assert.ok(keys.includes(expected), `missing ${expected}:\n${keys.join("\n")}`);
    const leaned = items.filter((i) => i.forkLeans).map((i) => i.key);
    assert.ok(
      leaned.includes("sanitizeErrorEvent"),
      "sanitizeErrorEvent, which a line we added imports, is not marked",
    );
    assert.deepEqual(
      items.filter((i) => i.forkLeans?.some((file) => file.startsWith("deploy/layers/amate/test/"))).map((i) => i.key),
      [],
      "a mark may not rest on a layer gate's own spelling of the name",
    );
  },
);
