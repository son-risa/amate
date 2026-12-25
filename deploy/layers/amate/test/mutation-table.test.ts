import { execFileSync } from "node:child_process";
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REPO } from "./route-tables.ts";
import { inheritedEnv } from "./fixture.ts";
import { lostTargets } from "../cut-card.ts";
import { loadLedger } from "../requirements.ts";
import { SLICE_COST_S, sliceFor, type Slice } from "../runner-slices.ts";

type Target = {
  id: string;
  file: string;
  find: string;
  replace: string;
  expect_red: string[];
  runner: string;
  promise: string;
  aim: string;
  why: string;
  by: string;
};
type Runner = {
  name: string;
  command: string[];
  timeout_s: number;
  setup?: Array<{ command: string[]; inputs: string[] }>;
  requires?: string[];
  cwd: string;
  env: Record<string, string>;
  unset_env: string[];
  check_line: string;
  done_line: string;
  select: null;
  whole_s?: number;
  slice?: Slice;
};

const DIR = join(REPO, ".vicara/ledger");
const targets = JSON.parse(readFileSync(join(DIR, "mutations.json"), "utf8")) as Target[];
const runners = JSON.parse(readFileSync(join(DIR, "runners.json"), "utf8")) as Runner[];
const TARGET_FLOOR = 12;
const KNOWN_REQUIREMENTS = new Set([
  "gnu-coreutils",
  "upstream-remote",
  "python3",
  "python3-http-server",
  "postgres",
  "curl",
]);
const { promises, tests } = loadLedger();

test("every mutation target still finds its text exactly once, so a table written today does not rot unnoticed before a runner reads it", () => {
  assert.ok(targets.length >= TARGET_FLOOR, `${targets.length} targets, down from ${TARGET_FLOOR}`);
  assert.equal(new Set(targets.map((t) => t.id)).size, targets.length, "duplicate target ids");
  const names = new Set(runners.map((r) => r.name));
  for (const t of targets) {
    for (const key of ["id", "file", "find", "runner", "promise", "aim", "why", "by"] as const)
      assert.ok(typeof t[key] === "string" && t[key].length > 0, `${t.id}: ${key} is empty`);
    assert.equal(typeof t.replace, "string", `${t.id}: replace is not a string`);
    assert.notEqual(t.find, t.replace, `${t.id}: the replacement changes nothing`);
    assert.ok(t.expect_red.length > 0, `${t.id}: names no red test`);
    for (const red of t.expect_red) {
      const check = tests[red];
      assert.ok(check?.name, `${red} in ${t.id}: not a named test in tests.json`);
      assert.equal(check.runner, t.runner, `${red} in ${t.id}: its runner is not the mutation's`);
      assert.ok(check.promises.includes(t.promise), `${red} in ${t.id}: does not check ${t.promise}`);
    }
    assert.ok(names.has(t.runner), `${t.id}: runner ${t.runner} is not declared`);
    assert.ok(
      promises[t.promise]?.state === "current",
      `${t.id}: promise ${t.promise} is not a current promise in .vicara/ledger/promises.json`,
    );
  }
  assert.deepEqual(
    lostTargets(targets).map((t) => `${t.id}: its find text is not in ${t.file} exactly once`),
    [],
  );
});

test("every mutation target is a tracked plain file outside node_modules and __pycache__, since a runner's copy skips those directories and lands no mutation through a symlink", () => {
  const tracked = new Set(execFileSync("git", ["ls-files", "-z"], { cwd: REPO, encoding: "utf8" }).split("\0"));
  for (const t of targets) {
    assert.ok(tracked.has(t.file), `${t.id}: ${t.file} is not tracked by git`);
    assert.ok(
      !t.file.split("/").some((part) => part === "node_modules" || part === "__pycache__"),
      `${t.id}: ${t.file} sits in a directory the runner does not copy`,
    );
    assert.ok(!lstatSync(join(REPO, t.file)).isSymbolicLink(), `${t.id}: ${t.file} is a symlink`);
  }
});

test("every machine requirement a runner may name is defined in the layer README", () => {
  const readme = readFileSync(join(REPO, "deploy/layers/amate/README.md"), "utf8");
  for (const need of KNOWN_REQUIREMENTS)
    assert.ok(readme.includes(`\`${need}\``), `${need} is not defined in the layer README`);
});

test("every runner is used by a target and names a command whose files exist", () => {
  const used = new Set(targets.map((t) => t.runner));
  assert.equal(new Set(runners.map((r) => r.name)).size, runners.length, "duplicate runner names");
  for (const r of runners) {
    assert.ok(used.has(r.name), `runner ${r.name} is used by no target`);
    assert.ok(existsSync(join(REPO, r.cwd)), `${r.name}: cwd ${r.cwd} does not exist`);
    for (const arg of r.command.filter((a) => /\.(ts|sh)$/.test(a)))
      assert.ok(existsSync(join(REPO, r.cwd, arg)), `${r.name}: ${arg} does not exist`);
    assert.ok(Number.isInteger(r.timeout_s) && r.timeout_s > 0, `${r.name}: timeout_s is not a positive whole number`);
    for (const step of r.setup ?? []) {
      assert.ok(step.command.length > 0, `${r.name}: a setup step has no command`);
      for (const input of step.inputs)
        assert.ok(existsSync(join(REPO, input)), `${r.name}: setup input ${input} does not exist`);
    }
    for (const need of r.requires ?? [])
      assert.ok(KNOWN_REQUIREMENTS.has(need), `${r.name}: requires ${need}, which the layer README does not define`);
    assert.doesNotThrow(() => new RegExp(r.check_line), `${r.name}: check_line is not a regular expression`);
    assert.doesNotThrow(() => new RegExp(r.done_line), `${r.name}: done_line is not a regular expression`);
  }
});

test("every TAP runner's slice reruns exactly its own command narrowed to the targeted test, so a changed command cannot leave a stale slice", () => {
  for (const r of runners)
    assert.deepEqual(r.slice, sliceFor(r), `${r.name}: slice is not what runner-slices.ts makes from its command`);
});

test("a slice run from a runner's own cwd runs only the targeted test of its file, whatever regular-expression, quote, shell or flag characters its name holds", () => {
  const names = [
    "the owner's (only) pick",
    "tokens (raw) [x] {1} a|b ^start end$ 1.5 * + ?",
    `quotes "double" 'single' \`back\` and \\ backslash`,
    "途中の # 題は、画面では別の節に見えるので通さない",
    "--looks like a flag",
  ];
  const slice = sliceFor({
    name: "r",
    command: ["node", "--test", "--test-reporter=tap", "the owner's pick.test.mjs"],
    cwd: "sub",
    whole_s: SLICE_COST_S.node + 1,
  })!;
  const env = inheritedEnv();
  const root = mkdtempSync(join(tmpdir(), "slice-run-"));
  try {
    mkdirSync(join(root, "sub"));
    for (const name of names) {
      writeFileSync(
        join(root, "sub", "the owner's pick.test.mjs"),
        [
          'import { test } from "node:test";',
          `test(${JSON.stringify(name)}, () => {});`,
          'test("a sibling that must not run", () => {});',
        ].join("\n"),
      );
      execFileSync(
        slice.cmd[0]!,
        slice.cmd.slice(1).map((a) => a.replaceAll("{{name}}", name)),
        { cwd: root, env },
      );
      assert.doesNotMatch(
        readFileSync(join(root, slice.files[0]!), "utf8"),
        /["'`\\$]/,
        `${name}: the pattern keeps a character the NODE_OPTIONS of a pg slice would reinterpret`,
      );
      const out = execFileSync(slice.run[0]!, slice.run.slice(1), { cwd: join(root, "sub"), encoding: "utf8", env });
      const checks = out.split("\n").filter((l) => /^ *(ok|not ok) \d+ - /.test(l));
      assert.deepEqual(checks, [`ok 1 - ${name.replaceAll("\\", "\\\\").replaceAll("#", "\\#")}`]);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("only a runner whose measured whole-file run takes longer than copying a slice costs gets a slice", () => {
  const node = { name: "r", command: ["node", "--test", "--test-reporter=tap", "a.test.ts"], cwd: "." };
  const pg = { name: "r", command: ["node", "scripts/run-pg-tests.mjs", "a.test.ts"], cwd: "." };
  assert.equal(sliceFor(node), undefined);
  assert.equal(sliceFor({ ...node, whole_s: SLICE_COST_S.node }), undefined);
  assert.ok(sliceFor({ ...node, whole_s: SLICE_COST_S.node + 0.01 }));
  assert.equal(sliceFor({ ...pg, whole_s: SLICE_COST_S.pg }), undefined);
  assert.ok(sliceFor({ ...pg, whole_s: SLICE_COST_S.pg + 0.01 }));
});

test("a runner already narrowed by --test-name-pattern keeps its narrowing and gets no slice", () => {
  assert.equal(
    sliceFor({
      name: "r",
      command: ["node", "--test", "--test-name-pattern", "x", "a.test.ts"],
      cwd: ".",
      whole_s: 100,
    }),
    undefined,
  );
  assert.equal(
    sliceFor({
      name: "r",
      command: ["node", "scripts/run-pg-tests.mjs", "a.test.ts"],
      cwd: ".",
      env: { NODE_OPTIONS: "--test-reporter=tap --test-name-pattern=x" },
      whole_s: 100,
    }),
    undefined,
  );
});
