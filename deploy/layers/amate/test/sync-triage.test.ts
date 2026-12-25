import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { failuresOf, importClosure, numbersIn, readingOf, touchedByBranch, triage, whatMoved } from "../sync-triage.ts";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");
const GATE = "test/plugin-env-readers.test.ts";
const MAINLINE_BEFORE_THE_SYNC = "e40b0ab5";
const SYNC_BEFORE_THE_BUMP = "fdb3a8db";
const SYNC_AFTER_THE_BUMP = "b4695085";

function reachable(ref: string): boolean {
  try {
    execFileSync("git", ["cat-file", "-e", `${ref}^{commit}`], { cwd: REPO, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

const history = [MAINLINE_BEFORE_THE_SYNC, SYNC_BEFORE_THE_BUMP, SYNC_AFTER_THE_BUMP].every(reachable);

test(
  "a gate the branch left alone is read as its input having moved, so the number may move",
  { skip: !history },
  () => {
    const verdict = touchedByBranch(MAINLINE_BEFORE_THE_SYNC, SYNC_BEFORE_THE_BUMP, GATE);
    assert.equal(verdict, "the branch did not touch it");
    assert.match(
      readingOf({ gate: GATE, verdict, numbers: [214, 211], message: "", assertion: true }),
      /the number may move/,
    );
  },
);

test("the same gate, once the branch edits it, is read the other way", { skip: !history }, () => {
  const verdict = touchedByBranch(MAINLINE_BEFORE_THE_SYNC, SYNC_AFTER_THE_BUMP, GATE);
  assert.equal(verdict, "the branch touched it");
  assert.match(
    readingOf({ gate: GATE, verdict, numbers: [214, 211], message: "", assertion: true }),
    /do not move the number/,
  );
});

test("a gate that does not exist in the mainline has nothing to compare against", { skip: !history }, () => {
  const verdict = touchedByBranch(MAINLINE_BEFORE_THE_SYNC, SYNC_AFTER_THE_BUMP, "deploy/layers/amate/sync-triage.ts");
  assert.equal(verdict, "it is not in the mainline");
  assert.match(
    readingOf({ gate: "x", verdict, numbers: [214, 211], message: "", assertion: true }),
    /do not move the number/,
  );
});

test("the numbers a gate names are pulled out of its own message, separators and all", () => {
  assert.deepEqual(
    numbersIn("214 plugin files were exempted, not 211. Deleting or moving a source never moves this number"),
    [214, 211],
  );
  assert.deepEqual(numbersIn("README says 125 tests live here and there are 127"), [125, 127]);
  assert.deepEqual(numbersIn("1_800_000 and 12"), [1800000, 12]);
  assert.deepEqual(numbersIn("no digits at all"), []);
  assert.deepEqual(numbersIn("version 1.5 is not two numbers"), []);
});

test("the three commits this gate reads are spelled here, so a skip is not the only cover", () => {
  const own = readFileSync(new URL(import.meta.url), "utf8");
  for (const sha of [MAINLINE_BEFORE_THE_SYNC, SYNC_BEFORE_THE_BUMP, SYNC_AFTER_THE_BUMP])
    assert.match(own, new RegExp(`"${sha}"`));
  if (!history)
    process.stderr.write(
      `[sync-triage] the three commits this gate reads are not reachable here, so the verdicts did not run: ${MAINLINE_BEFORE_THE_SYNC} ${SYNC_BEFORE_THE_BUMP} ${SYNC_AFTER_THE_BUMP}\n`,
    );
});

test("every way a gate can go red hands back a row, so a crash cannot look like a pass", () => {
  const dir = mkdtempSync(join(tmpdir(), "amate-triage-"));
  const put = (name: string, body: string) => {
    const path = join(dir, name);
    writeFileSync(path, body);
    return path;
  };
  try {
    const green = put("green.test.ts", 'import { test } from "node:test";\ntest("counts", () => {});\n');
    const asserted = put(
      "asserted.test.ts",
      'import { test } from "node:test";\nimport assert from "node:assert/strict";\n' +
        'test("counts", () => { assert.equal(214, 211, "214 files were exempted, not 211"); });\n',
    );
    const threw = put(
      "threw.test.ts",
      'import { test } from "node:test";\ntest("x", () => { throw new Error("boom"); });\n',
    );
    const brokeOnImport = put("broke.test.ts", 'throw new Error("import time");\n');

    assert.deepEqual(failuresOf(green), [], "a green gate contributes nothing");
    assert.deepEqual(failuresOf(asserted), [{ message: "214 files were exempted, not 211", assertion: true }]);
    for (const [name, gate] of [
      ["a throw inside the test", threw],
      ["a throw while the file loads", brokeOnImport],
    ] as Array<[string, string]>) {
      const rows = failuresOf(gate);
      assert.equal(rows.length, 1, `${name} must not read as a pass`);
      assert.equal(rows[0]!.assertion, false, `${name} reached no assertion`);
      assert.match(rows[0]!.message, /ended with status \d+ and named no assertion/, name);
      assert.match(
        readingOf({
          gate,
          verdict: "the branch did not touch it",
          numbers: numbersIn(rows[0]!.message),
          message: rows[0]!.message,
          assertion: rows[0]!.assertion,
        }),
        /do not move the number/,
        `${name} counted nothing, so nothing may be moved on its word`,
      );
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the whole reading is one row per red sentence, and a green gate contributes none", () => {
  const dir = mkdtempSync(join(tmpdir(), "amate-triage-"));
  try {
    const red = join(dir, "red.test.ts");
    writeFileSync(
      red,
      'import { test } from "node:test";\nimport assert from "node:assert/strict";\n' +
        'test("counts", () => { assert.equal(214, 211, "214 files were exempted, not 211"); });\n' +
        'test("others", () => { assert.equal(9, 8, "9 rows live here and there are 8"); });\n',
    );
    const green = join(dir, "green.test.ts");
    writeFileSync(green, 'import { test } from "node:test";\ntest("counts", () => {});\n');

    const rows = triage("HEAD", [red, green]);
    assert.equal(rows.length, 2, "one row per red sentence, and nothing from the green gate");
    assert.deepEqual(
      rows.map((row) => row.numbers),
      [
        [214, 211],
        [9, 8],
      ],
    );
    for (const row of rows) {
      assert.equal(row.verdict, "it is not in the mainline");
      assert.match(readingOf(row), /do not move the number/);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function aRepoWhereOnlyTheHelperMoves(): { repo: string; base: string; head: string } {
  const repo = mkdtempSync(join(tmpdir(), "amate-closure-"));
  const run = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  const put = (name: string, body: string) => {
    mkdirSync(join(repo, name.split("/").slice(0, -1).join("/") || "."), { recursive: true });
    writeFileSync(join(repo, name), body);
  };
  run("init", "-q", "-b", "base");
  run("config", "user.email", "gate@example.invalid");
  run("config", "user.name", "gate");
  put("src/helper.ts", "export const EXEMPT = /^plugins\\/[^/]+\\/test\\//;\n");
  put(
    "test/counted.test.ts",
    'import { EXEMPT } from "../src/helper.ts";\nexport const COUNT = 211;\nexport { EXEMPT };\n',
  );
  run("add", "-A");
  run("commit", "-q", "--no-gpg-sign", "-m", "base");
  const base = run("rev-parse", "HEAD");
  run("switch", "-q", "-c", "widened");
  put("src/helper.ts", "export const EXEMPT = /^plugins\\//;\n");
  run("add", "-A");
  run("commit", "-q", "--no-gpg-sign", "-m", "widen the predicate, leave the gate alone");
  return { repo, base, head: run("rev-parse", "HEAD") };
}

test("a predicate that moved in a helper is not read as the gate having stood still", () => {
  const { repo, base, head } = aRepoWhereOnlyTheHelperMoves();
  try {
    const gate = "test/counted.test.ts";
    assert.deepEqual(
      execFileSync("git", ["diff", "--name-only", `${base}...${head}`, "--", gate], { cwd: repo, encoding: "utf8" }),
      "",
      "the gate file itself did not move, which is the whole trap",
    );
    assert.deepEqual(importClosure(head, gate, repo), ["src/helper.ts", "test/counted.test.ts"]);
    assert.deepEqual(whatMoved(base, head, gate, repo), ["src/helper.ts"]);
    const verdict = touchedByBranch(base, head, gate, repo);
    assert.equal(verdict, "the branch touched it");
    assert.match(
      readingOf({ gate, verdict, numbers: [214, 211], message: "", assertion: true }),
      /do not move the number/,
      "a widened predicate must never read as permission to bump",
    );
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("a branch that moves neither the gate nor anything it imports still reads as standing still", () => {
  const { repo, base } = aRepoWhereOnlyTheHelperMoves();
  try {
    const gate = "test/counted.test.ts";
    assert.equal(touchedByBranch(base, base, gate, repo), "the branch did not touch it");
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("an import spelled across lines, one with no names, and one taken at run time are all followed", () => {
  const repo = mkdtempSync(join(tmpdir(), "amate-spelling-"));
  const run = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  const put = (name: string, body: string) => {
    mkdirSync(join(repo, name.split("/").slice(0, -1).join("/") || "."), { recursive: true });
    writeFileSync(join(repo, name), body);
  };
  try {
    run("init", "-q", "-b", "base");
    run("config", "user.email", "gate@example.invalid");
    run("config", "user.name", "gate");
    put("src/wrapped.ts", "export const A = 1;\n");
    put("src/bare.ts", "globalThis.marker = 1;\n");
    put("src/late.ts", "export const C = 3;\n");
    put("src/quoted.ts", "export const E = 5;\n");
    put("src/plain.ts", "export const D = 4;\n");
    put(
      "test/spellings.test.ts",
      'import {\n  A,\n} from "../src/wrapped.ts";\n' +
        'import "../src/bare.ts";\n' +
        'import { D } from "../src/plain.ts";\n' +
        'export const load = () => import("../src/late.ts");\n' +
        `export const spelled = "import('../src/quoted.ts')";\n` +
        "export { A, D };\n",
    );
    run("add", "-A");
    run("commit", "-q", "--no-gpg-sign", "-m", "base");
    const head = run("rev-parse", "HEAD");
    assert.deepEqual(
      importClosure(head, "test/spellings.test.ts", repo),
      ["src/bare.ts", "src/late.ts", "src/plain.ts", "src/wrapped.ts", "test/spellings.test.ts"],
      "src/quoted.ts is named inside a string, which is text and not an import",
    );
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

test("a gate that does not exist at the head reaches nothing, and nothing is not everything", () => {
  const { repo, base, head } = aRepoWhereOnlyTheHelperMoves();
  try {
    assert.deepEqual(importClosure(head, "test/absent.test.ts", repo), []);
    assert.deepEqual(
      whatMoved(base, head, "test/absent.test.ts", repo),
      [],
      "an empty closure must not become an empty pathspec, which git reads as every file",
    );
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});

const REAL_HELPER_ONLY = "d051bf41";

test(
  "the one time the mainline did this, the tool reads it the same way",
  { skip: !reachable(REAL_HELPER_ONLY) },
  () => {
    const gate = "deploy/layers/amate/test/audit-call-path.test.ts";
    const [base, head] = [`${REAL_HELPER_ONLY}^`, REAL_HELPER_ONLY];
    assert.equal(
      execFileSync("git", ["diff", "--name-only", `${base}...${head}`, "--", gate], { cwd: REPO, encoding: "utf8" }),
      "",
      "the gate file itself did not move in that commit",
    );
    assert.deepEqual(whatMoved(base, head, gate), ["deploy/layers/amate/test/route-tables.ts"]);
    assert.equal(touchedByBranch(base, head, gate), "the branch touched it");
  },
);

test("a gate the branch deleted is not read as a gate that stood still", () => {
  const { repo, base } = aRepoWhereOnlyTheHelperMoves();
  const run = (...args: string[]) => execFileSync("git", args, { cwd: repo, encoding: "utf8" }).trim();
  try {
    const gate = "test/counted.test.ts";
    run("switch", "-q", "-c", "deleted", base);
    run("rm", "-q", gate);
    run("commit", "-q", "--no-gpg-sign", "-m", "drop the gate");
    const head = run("rev-parse", "HEAD");
    assert.deepEqual(importClosure(head, gate, repo), [], "there is nothing left to reach");
    assert.deepEqual(whatMoved(base, head, gate, repo), []);
    const verdict = touchedByBranch(base, head, gate, repo);
    assert.equal(verdict, "the gate is gone from the branch");
    assert.match(
      readingOf({ gate, verdict, numbers: [214, 211], message: "", assertion: true }),
      /do not move the number/,
      "a deleted gate must never read as the mainline's own bytes",
    );
  } finally {
    rmSync(repo, { recursive: true, force: true });
  }
});
