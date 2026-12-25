import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { allPgMigrations } from "../../../../src/persistence/pg-pool.ts";
import { REPO } from "./route-tables.ts";

const LEDGER = join(REPO, "deploy/layers/amate/migration-checksums.txt");

function declaredNow(): Map<string, string> {
  return new Map(
    allPgMigrations({ vector: true })
      .filter((m) => m.checksum !== "current")
      .map((m) => [m.id, m.checksum]),
  );
}

function recorded(): Map<string, string> {
  if (!existsSync(LEDGER)) return new Map();
  const rows = new Map<string, string>();
  for (const line of readFileSync(LEDGER, "utf8").split("\n")) {
    const [id, sum] = line.trim().split(/\s+/);
    if (id && sum) rows.set(id, sum);
  }
  return rows;
}

function editedSince(was: ReadonlyMap<string, string>, now: ReadonlyMap<string, string>): string[] {
  return [...was]
    .filter(([id, sum]) => now.get(id) !== sum)
    .map(([id, sum]) => `${id} recorded=${sum} now=${now.get(id) ?? "gone"}`)
    .sort();
}

test("a released migration's checksum is never edited or removed, only added to", () => {
  const now = declaredNow();
  assert.ok(
    [...now.keys()].some((id) => id.startsWith("fork/")) && [...now.keys()].some((id) => id.startsWith("migrations/")),
    `the walk reached ${[...now.keys()].join(", ")}; it no longer reads db/fork and db/migrations`,
  );

  assert.deepEqual(
    editedSince(recorded(), now),
    [],
    "a released migration changed or vanished. A deployment that already applied it still holds the old sum in qm_schema_migrations, and the next boot refuses. Keep the released file and add the next numbered one instead.",
  );

  if (process.env.RECORD_MIGRATION_CHECKSUMS === "1") {
    const body = [...now].sort(([a], [b]) => a.localeCompare(b)).map(([id, sum]) => `${id} ${sum}`);
    writeFileSync(LEDGER, `${body.join("\n")}\n`, "utf8");
  }
});

test("the ledger holds every migration the tree declares, so a new one is recorded before it ships", () => {
  const was = recorded();
  const unrecorded = [...declaredNow().keys()].filter((id) => !was.has(id)).sort();
  assert.deepEqual(
    unrecorded,
    [],
    "these migrations are not in the ledger, so an edit to them after release would pass unseen. Re-record with RECORD_MIGRATION_CHECKSUMS=1.",
  );
});

test("an edited and a removed migration are both caught, and an added one is not", () => {
  const was = new Map([
    ["fork/0001-a", "1".repeat(64)],
    ["fork/0002-b", "2".repeat(64)],
  ]);
  const now = new Map([
    ["fork/0001-a", "3".repeat(64)],
    ["fork/0003-c", "4".repeat(64)],
  ]);
  assert.deepEqual(editedSince(was, now), [
    `fork/0001-a recorded=${"1".repeat(64)} now=${"3".repeat(64)}`,
    `fork/0002-b recorded=${"2".repeat(64)} now=gone`,
  ]);
  assert.deepEqual(editedSince(was, new Map([...was, ["fork/0003-c", "4".repeat(64)]])), []);
});
