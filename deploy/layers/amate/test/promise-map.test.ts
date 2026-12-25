import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "./route-tables.ts";
import { loadLedger } from "../requirements.ts";

const LAYER = join(REPO, "deploy/layers/amate");
const HEADER = "| Promise | Gate | Mutations |";

type Row = { promise: string; gate: string; mutations: string[] };

function rows(readme: string): Row[] {
  const start = readme.indexOf(HEADER);
  assert.notEqual(start, -1, "the promise map is gone from the layer README");
  return readme
    .slice(start, readme.indexOf("\n\n", start))
    .split("\n")
    .filter((line) => line.startsWith("|") && !line.startsWith("| ---") && line !== HEADER)
    .map((line) => {
      const [promise, gate, mutations] = line
        .split("|")
        .slice(1, -1)
        .map((cell) => cell.trim());
      return {
        promise: promise!,
        gate: gate!.replace(/^`|`$/g, ""),
        mutations: mutations === "none" ? [] : mutations!.split(",").map((id) => id.trim()),
      };
    });
}

const README = readFileSync(join(LAYER, "README.md"), "utf8");
const MAP = rows(README);
const { promises, mutations } = loadLedger();
const originOf = (promise: string): string | undefined =>
  Object.hasOwn(promises, promise) ? promises[promise]!.origin : undefined;
const MUTATIONS = mutations.filter((m) => originOf(m.promise) === "amate").map((m) => m.id);
const UPSTREAM_MUTATIONS = mutations.filter((m) => originOf(m.promise) === "upstream").map((m) => m.id);

test("every gate the promise map names is a tracked file", () => {
  assert.ok(MAP.length >= 20, `only ${MAP.length} rows in the promise map; rows were lost`);
  const tracked = new Set(execFileSync("git", ["ls-files"], { cwd: REPO, encoding: "utf8" }).split("\n"));
  assert.deepEqual(
    MAP.filter((row) => !tracked.has(row.gate)).map((row) => `${row.promise}: ${row.gate}`),
    [],
  );
});

test("every mutation the map names is in the mutation table, every mutation of an AMATE promise is claimed by exactly one row, and none of an upstream promise is", () => {
  const claimed = MAP.flatMap((row) => row.mutations);
  assert.deepEqual(
    claimed.filter((id) => !MUTATIONS.includes(id)),
    [],
    "the map names a mutation the table does not have",
  );
  assert.deepEqual(
    MUTATIONS.filter((id) => claimed.filter((c) => c === id).length !== 1),
    [],
    "a mutation in .vicara/ledger/mutations.json is claimed by no row, or by more than one",
  );
  assert.deepEqual(
    UPSTREAM_MUTATIONS.filter((id) => claimed.includes(id)),
    [],
    "the map is for AMATE's promises, so a mutation of an upstream promise is listed in the requirement tree, not here",
  );
  assert.deepEqual(
    mutations.filter((m) => originOf(m.promise) === undefined).map((m) => m.id),
    [],
    "a mutation names a promise the ledger does not have",
  );
});

test("the parser reads a row, splits its mutations, and treats none as empty", () => {
  const sample = [
    HEADER,
    "| --- | --- | --- |",
    "| A promise | `a/b.test.ts` | one, two |",
    "| Another | `c.test.ts` | none |",
    "",
  ].join("\n");
  assert.deepEqual(rows(sample), [
    { promise: "A promise", gate: "a/b.test.ts", mutations: ["one", "two"] },
    { promise: "Another", gate: "c.test.ts", mutations: [] },
  ]);
});
