import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  appendFileSync,
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { allPgMigrations, applyPgMigrations, pgvectorAvailable } from "../../../../src/persistence/pg-pool.ts";
import { testBareDatabaseUrl } from "../../../../test/support/test-database.ts";
import { declaredMigrations } from "../migration-drift.ts";
import { inheritedEnv } from "./fixture.ts";
import { REPO } from "./route-tables.ts";

const SCRIPT = join(REPO, "deploy/layers/amate/check-migration-drift.sh");
const work = mkdtempSync(join(tmpdir(), "drift-rc-"));
const fakePsql = join(work, "psql");
writeFileSync(
  fakePsql,
  [
    "#!/usr/bin/env bash",
    '[ -n "${FAKE_PSQL_ARGS:-}" ] && printf "%s\\n" "$@" > "$FAKE_PSQL_ARGS"',
    '[ -n "${FAKE_PSQL_FAIL:-}" ] && { echo "no route to host" >&2; exit 2; }',
    '[ -n "${FAKE_PSQL_WARN:-}" ] && echo "WARNING:  there is no transaction in progress" >&2',
    'cat "$FAKE_ROWS"',
    '[ -n "${FAKE_PSQL_FAIL_AFTER_ROWS:-}" ] && { echo "connection lost" >&2; exit 2; }',
    "exit 0",
    "",
  ].join("\n"),
);
chmodSync(fakePsql, 0o755);

const agreeing = [...declaredMigrations().byId].map(([id, checksum]) => `${id}\t${checksum}`);

function gate(rows: readonly string[], tree = REPO, env: Record<string, string> = {}, readerGone = false): number {
  const file = join(work, `rows-${Math.random().toString(36).slice(2)}`);
  writeFileSync(file, rows.map((row) => `${row}\n`).join(""));
  const command = readerGone
    ? ["-c", 'bash "$0" "$1" 2>&1 | true; exit "${PIPESTATUS[0]}"', SCRIPT, tree]
    : [SCRIPT, tree];
  const run = spawnSync("bash", command, {
    env: { ...inheritedEnv(), MYQM_PSQL: fakePsql, FAKE_ROWS: file, ...env },
    encoding: "utf8",
  });
  return run.status ?? -1;
}

function copiedTree(name: string): string {
  const tree = join(work, name);
  for (const dir of ["src", "db", "plugins/chassis"]) cpSync(join(REPO, dir), join(tree, dir), { recursive: true });
  mkdirSync(join(tree, "deploy/layers/amate"), { recursive: true });
  cpSync(join(REPO, "deploy/layers/amate/migration-drift.ts"), join(tree, "deploy/layers/amate/migration-drift.ts"));
  cpSync(join(REPO, "package.json"), join(tree, "package.json"));
  symlinkSync(join(REPO, "node_modules"), join(tree, "node_modules"));
  return tree;
}

test.after(() => {
  chmodSync(work, 0o755);
  rmSync(work, { recursive: true, force: true });
});

test("a database that agrees with the tree passes with 0", () => {
  assert.equal(gate(agreeing), 0);
});

test("a changed checksum is drift and stops the swap with 1", () => {
  const changed = agreeing.map((row, i) => (i === 1 ? row.replace(/\t.*/, "\tdeadbeef") : row));
  assert.equal(gate(changed), 1);
});

test("rows that share no id with the tree are unread, not agreement, so they end with 3", () => {
  assert.equal(gate(["id\tmigrations/0001", "checksum\tabc"]), 3);
});

test("a database that cannot be read ends with 3", () => {
  assert.equal(gate(agreeing, REPO, { FAKE_PSQL_FAIL: "1" }), 3);
});

test("a tree that does not exist ends with 3", () => {
  assert.equal(gate(agreeing, join(work, "absent")), 3);
});

test("a tree whose migrations cannot be read ends with 3, not drift", () => {
  const tree = copiedTree("no-fork");
  rmSync(join(tree, "db/fork"), { recursive: true });
  assert.equal(gate(agreeing, tree), 3);
});

function fakeNode(name: string, body: string): Record<string, string> {
  const dir = join(work, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "node"), `#!/usr/bin/env bash\n${body}\n`);
  chmodSync(join(dir, "node"), 0o755);
  return { PATH: `${dir}:${inheritedEnv().PATH ?? ""}` };
}

test("a node that ends without a verdict is not agreement, whatever it exits with", () => {
  const changed = agreeing.map((row, i) => (i === 1 ? row.replace(/\t.*/, "\tdeadbeef") : row));
  assert.equal(gate(changed, REPO, fakeNode("node-silent", "exit 0")), 3);
  assert.equal(gate(agreeing, REPO, fakeNode("node-missing", 'echo "version not installed" >&2; exit 1')), 3);
});

test("a runner that throws while judging ends with 3, not drift", () => {
  const tree = copiedTree("no-report");
  const gateFile = join(tree, "deploy/layers/amate/migration-drift.ts");
  const source = readFileSync(gateFile, "utf8");
  assert.ok(source.includes("export function report("), "the gate no longer exports report");
  writeFileSync(
    gateFile,
    source.replace(
      "export function report(",
      'export function report(): string {\n  throw new Error("boom");\n}\nfunction unusedReport(',
    ),
  );
  assert.equal(gate(agreeing, tree), 3);
});

test("a row whose checksum is empty or torn ends with 3, not agreement", () => {
  assert.equal(gate(agreeing.map((row, i) => (i === 1 ? row.replace(/\t.*/, "\t") : row))), 3);
  assert.equal(gate([...agreeing, "migrations/0001"]), 3);
});

test("a checksum that differs only in its padding is drift, as the core compares it", () => {
  assert.equal(gate(agreeing.map((row, i) => (i === 1 ? `${row} ` : row))), 1);
});

test("ids the database keeps and the tree no longer declares are skipped, so agreement and drift still show", () => {
  const retired = [...agreeing, "migrations/9999-gone\tabc", "retired/store/0001\tdef"];
  assert.equal(gate(retired), 0);
  assert.equal(gate(retired.map((row, i) => (i === 1 ? row.replace(/\t.*/, "\tdeadbeef") : row))), 1);
});

test("a warning psql prints while it succeeds is not read as a row", () => {
  assert.equal(gate(agreeing, REPO, { FAKE_PSQL_WARN: "1" }), 0);
});

test("psql that fails after printing every row ends with 3, not agreement", () => {
  assert.equal(gate(agreeing, REPO, { FAKE_PSQL_FAIL_AFTER_ROWS: "1" }), 3);
});

test("a node that prints a verdict and then fails is not a verdict either way", () => {
  assert.equal(gate(agreeing, REPO, fakeNode("node-fails-late", "echo verdict=agree; exit 1")), 3);
  assert.equal(gate(agreeing, REPO, fakeNode("node-drifts-late", "echo verdict=drift; exit 1")), 3);
});

test("without MYQM_DB the gate reads the database named qm, the one canary relies on", () => {
  const args = join(work, "psql-args");
  const env: Record<string, string | undefined> = {
    ...inheritedEnv(),
    MYQM_PSQL: fakePsql,
    FAKE_ROWS: join(work, "none"),
    FAKE_PSQL_ARGS: args,
  };
  delete env.MYQM_DB;
  writeFileSync(join(work, "none"), "");
  spawnSync("bash", [SCRIPT, REPO], { env, encoding: "utf8" });
  assert.ok(readFileSync(args, "utf8").split("\n").includes("qm"));
});

test("a reader that has already gone does not turn agreement into a signal exit", () => {
  assert.equal(gate(agreeing, REPO, {}, true), 0);
});

test("a psql that is not there ends with 3, not agreement", () => {
  assert.equal(gate(agreeing, REPO, { MYQM_PSQL: join(work, "no-psql") }), 3);
});

test("a database that records no migration ends with 3, not agreement", () => {
  assert.equal(gate([]), 3);
});

function realPsql(): string | undefined {
  const found = spawnSync("bash", ["-c", "command -v psql"], { env: inheritedEnv(), encoding: "utf8" }).stdout.trim();
  return [found, "/opt/homebrew/opt/postgresql@17/bin/psql"].find((path) => path && existsSync(path));
}

test(
  "against a real database, the tree it was built from agrees, a fork or core migration changed by one byte is drift, and every applied row with another checksum is named",
  { skip: !process.env.DATABASE_URL && !process.env.MYQM_RUN_SELF_TESTS, timeout: 180_000 },
  async () => {
    const psql = realPsql();
    assert.ok(psql, "DATABASE_URL is set but no psql was found, so the real read was never exercised");
    const url = testBareDatabaseUrl();
    const pool = new pg.Pool({ connectionString: url, max: 1 });
    try {
      await applyPgMigrations(pool, allPgMigrations({ vector: await pgvectorAvailable(url) }));
    } finally {
      await pool.end();
    }
    const psqlrc = join(work, "psqlrc");
    writeFileSync(psqlrc, "\\timing on\n\\x on\n");
    const real = (tree: string) =>
      spawnSync("bash", [SCRIPT, tree], {
        env: { ...inheritedEnv(), MYQM_PSQL: psql, MYQM_DB: url, PSQLRC: psqlrc },
        encoding: "utf8",
      });
    const same = real(REPO);
    assert.equal(same.status, 0, same.stdout + same.stderr);
    const tree = copiedTree("one-byte");
    appendFileSync(join(tree, "db/fork/0001-amate-tables.sql"), ";");
    const changed = real(tree);
    assert.equal(changed.status, 1, changed.stdout + changed.stderr);
    const core = copiedTree("one-byte-core");
    appendFileSync(join(core, "db/migrations/0001-mark-earlier-links.sql"), ";");
    const upstream = real(core);
    assert.equal(upstream.status, 1, upstream.stdout + upstream.stderr);

    const edit = new pg.Pool({ connectionString: url, max: 1 });
    try {
      const ids = (
        await edit.query<{ id: string }>("UPDATE qm_schema_migrations SET checksum = 'x' || checksum RETURNING id")
      ).rows.map((row) => row.id);
      const everyRow = real(REPO);
      assert.equal(everyRow.status, 1, everyRow.stdout + everyRow.stderr);
      const named = new Set(
        everyRow.stdout
          .split("\n")
          .filter((line) => line.startsWith("  DRIFT   "))
          .map((line) => line.slice("  DRIFT   ".length)),
      );
      const declared = declaredMigrations().byId;
      const expected = ids.filter((id) => declared.has(id));
      assert.ok(expected.some((id) => id.startsWith("fork/")));
      assert.ok(expected.some((id) => !id.startsWith("fork/")));
      assert.deepEqual([...named].sort(), [...expected].sort());
    } finally {
      await edit.query("UPDATE qm_schema_migrations SET checksum = substr(checksum, 2) WHERE checksum LIKE 'x%'");
      await edit.end();
    }
  },
);
