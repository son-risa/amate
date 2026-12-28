import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { ENV, withFixture } from "./fixture.ts";

const SCRIPT = resolve(import.meta.dirname, "../six-lists/mutations-concerned.ts");
const row = (id: string, test: string, replace = "") => ({
  id,
  file: `src/${id}.ts`,
  find: id,
  replace,
  expect_red: [test],
});

test("the targets a change concerns are those of a changed file, those whose test file changed and those added or rewritten, and without a base every target", () =>
  withFixture((f) => {
    const targets = (...rows: unknown[]) =>
      f.write(".vicara/ledger/mutations.json", JSON.stringify([{ _why: "note" }, ...rows]));
    const commit = () => {
      f.git("add", "-A");
      f.git("commit", "-qm", "step");
    };
    const picked = (...base: string[]) => {
      const ran = spawnSync(process.execPath, [SCRIPT, ...base], { cwd: f.root, env: ENV, encoding: "utf8" });
      assert.equal(ran.status, 0, ran.stderr);
      return ran.stdout.split("\n").filter(Boolean);
    };
    f.write(
      ".vicara/ledger/tests.json",
      JSON.stringify({ "TST-1": { file: "test/one.ts" }, "TST-2": { file: "test/two.ts" } }),
    );
    for (const file of ["src/left.ts", "src/right.ts", "test/one.ts", "test/two.ts"]) f.write(file, "before");
    targets(row("left", "TST-1"), row("right", "TST-2"));
    commit();

    f.write("notes.md", "unrelated");
    commit();
    assert.deepEqual(picked("HEAD^1"), [], "an unrelated change");
    f.write("src/left.ts", "after");
    commit();
    assert.deepEqual(picked("HEAD^1"), ["left"], "a changed source file");
    f.write("test/two.ts", "after");
    commit();
    assert.deepEqual(picked("HEAD^1"), ["right"], "a changed test file");
    targets(row("left", "TST-1", "other"), row("right", "TST-2"), row("added", "TST-1"));
    commit();
    assert.deepEqual(picked("HEAD^1"), ["left", "added"], "a rewritten and an added target");
    assert.deepEqual(picked(), ["left", "right", "added"], "no base");
  }));
