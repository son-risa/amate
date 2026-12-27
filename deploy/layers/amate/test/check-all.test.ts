import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { ENV, Fixture, driver, runDriver, span, withFixture, type Gate } from "./fixture.ts";

const SPELLINGS = [
  "plugins/p/test/x.test.ts",
  "./plugins/p/test/x.test.ts",
  ".//plugins/p/test/x.test.ts",
  "././plugins/p/test/x.test.ts",
  "plugins//p/test/x.test.ts",
  "src/../plugins/p/test/x.test.ts",
];

test("a plugin test file is refused however its path is spelled", () => {
  withFixture((f) => {
    f.write("plugins/p/test/x.test.ts", "export const x = 1;\n");
    f.commit("a plugin test file");
    const path = driver(f, 'if [ "$#" -eq 0 ]; then', 'if [ "$fail" -eq 0 ]; then', 'exit "$fail"');
    for (const spelling of [...SPELLINGS, join(f.root, "plugins/p/test/x.test.ts")]) {
      const r = runDriver(f, path, spelling);
      assert.equal(r.code, 1, `${spelling} was not refused`);
      assert.match(r.out, /a plugin package sets env its tests need/, `${spelling} was refused for the wrong reason`);
    }
  });
});

test("a plugin test file is refused when its path is spelled in another case", () => {
  withFixture((f) => {
    f.write("plugins/p/test/x.test.ts", "export const x = 1;\n");
    f.commit("a plugin test file");
    const path = driver(f, 'if [ "$#" -eq 0 ]; then', 'if [ "$fail" -eq 0 ]; then', 'exit "$fail"');
    const r = runDriver(f, path, "PLUGINS/p/test/x.test.ts");
    assert.equal(r.code, 1, "PLUGINS/p/test/x.test.ts was not refused");
    assert.doesNotMatch(r.out, /tests\s+ok/, "a plugin test must never reach the runner, whatever the case");
  });
});

test("a plugin test file that is not yet committed is refused too", () => {
  withFixture((f) => {
    mkdirSync(join(f.root, "plugins/p/test"), { recursive: true });
    writeFileSync(join(f.root, "plugins/p/test/fresh.test.ts"), "export const x = 1;\n");
    const path = driver(f, 'if [ "$#" -eq 0 ]; then', 'if [ "$fail" -eq 0 ]; then', 'exit "$fail"');
    const r = runDriver(f, path, join(f.root, "plugins/p/test/fresh.test.ts"));
    assert.equal(r.code, 1, "a path is classified by where it is, not by whether git tracks it");
    assert.match(r.out, /a plugin package sets env its tests need/);
  });
});

test("a path outside the worktree is not this repository's test file", () => {
  withFixture((f) => {
    const path = driver(f, 'if [ "$#" -eq 0 ]; then', 'if [ "$fail" -eq 0 ]; then', 'exit "$fail"');
    const r = runDriver(f, path, "/etc/hosts");
    assert.equal(r.code, 1);
    assert.match(r.out, /no such test file/);
  });
});

test("the same file named twice is counted once", () => {
  withFixture((f) => {
    f.write("test/one.test.ts", "export const x = 1;\n");
    f.commit("a root test file");
    const path = driver(
      f,
      'if [ "$#" -eq 0 ]; then',
      '  if [ -n "$missing" ]; then',
      'printf "named=%s\\n" "$(($(printf \'%s\\n\' "$@" | sort -u | wc -l)))"\nfi',
    );
    const r = runDriver(f, path, "test/one.test.ts", "./test/one.test.ts");
    assert.match(r.out, /named=1$/m);
  });
});

test("a glob that matches no layer gate test fails instead of reporting ok", () => {
  withFixture((f) => {
    f.write(
      "deploy/stacks/acme/test/conformance.test.ts",
      'import { test } from "node:test";\ntest("ok", () => {});\n',
    );
    f.commit("a stack contract test");
    const path = driver(f, "shopt -s nullglob", "run lint npm run lint", 'exit "$fail"');
    const empty = runDriver(f, path);
    assert.equal(empty.code, 1, "node --test returns 0 for a glob it cannot expand");
    assert.match(empty.out, /deploy\/layers\/amate\/test\/\*\.test\.ts matched no files/);

    f.write(
      "deploy/layers/amate/test/x.test.ts",
      'import { test } from "node:test";\ntest("m", () => {\n  throw new Error("layer-marker");\n});\n',
    );
    f.commit("a layer gate test");
    const named = runDriver(f, path);
    assert.equal(named.code, 1, "the gate must carry a layer test's failure out, not just count the glob");
    assert.match(named.out, /tests:layer\s+FAILED/);
    assert.match(named.out, /layer-marker/, "tests:layer ran some other glob");
  });
});

test("a failing layer test stays red when check-all is itself started from inside node --test", () => {
  withFixture((f) => {
    f.write(
      "deploy/stacks/acme/test/conformance.test.ts",
      'import { test } from "node:test";\ntest("ok", () => {});\n',
    );
    f.write(
      "deploy/layers/amate/test/x.test.ts",
      'import { test } from "node:test";\ntest("m", () => {\n  throw new Error("nested-marker");\n});\n',
    );
    f.commit("a failing layer gate test");
    const path = driver(f, "shopt -s nullglob", "run lint npm run lint", 'exit "$fail"');
    const nested = runDriverWith(f, path, { NODE_TEST_CONTEXT: "child-v8" });
    assert.equal(
      nested.code,
      1,
      "an inherited NODE_TEST_CONTEXT turns the child's report into a stream for a parent and its exit code into 0",
    );
    assert.match(nested.out, /tests:layer\s+FAILED/);
    assert.match(nested.out, /nested-marker/);
  });
});

test("a glob that matches no stack contract test fails instead of reporting ok", () => {
  withFixture((f) => {
    const path = driver(f, "shopt -s nullglob", 'if [ "${#layer_tests[@]}" -eq 0 ]', 'exit "$fail"');
    const empty = runDriver(f, path);
    assert.equal(empty.code, 1, "node --test returns 0 for a glob it cannot expand");
    assert.match(empty.out, /matched no files/);

    f.write(
      "deploy/stacks/acme/test/conformance.test.ts",
      'import { test } from "node:test";\ntest("ok", () => {});\n',
    );
    f.commit("a stack contract test");
    assert.equal(runDriver(f, path).code, 0);
  });
});

test("a failing check shows the line that says why, wherever it sits in the log", () => {
  withFixture((f) => {
    f.write("note.md", "a tree to run the driver in\n");
    f.commit("a tree to run the driver in");
    const path = driver(
      f,
      'skipped=""',
      "run typecheck npm run",
      `run sample bash -c 'seq 1 40; echo "✖ the line that says why"; seq 41 80; exit 1'\nexit "$fail"`,
    );
    const r = runDriver(f, path);
    assert.equal(r.code, 1, "the driver did not carry the failure through");
    assert.match(
      r.out,
      /✖ the line that says why/,
      "the failing line sat in the middle of the log and was dropped, so an unattended run cannot say why it failed",
    );
  });
});

test("a log that had to be cut says how much it cut", () => {
  withFixture((f) => {
    f.write("note.md", "a tree to run the driver in\n");
    f.commit("a tree to run the driver in");
    const cut = runDriver(
      f,
      driver(
        f,
        'skipped=""',
        "run typecheck npm run",
        `run many bash -c 'for i in $(seq 1 100); do echo "✖ mark $i"; done; exit 1'\nexit "$fail"`,
      ),
    );
    assert.match(
      cut.out,
      /… 76 more marked line\(s\)/,
      "100 marked lines were cut to 24 with nothing saying so, which is the silent truncation this whole change exists to end",
    );
    const unmarked = runDriver(
      f,
      driver(f, 'skipped=""', "run typecheck npm run", `run plain bash -c 'seq 1 500; exit 1'\nexit "$fail"`),
    );
    assert.match(
      unmarked.out,
      /… 474 more line\(s\), no marked line matched/,
      "a log no mark matched is the one most worth reading, and it was the one cut in silence",
    );
  });
});

test("a failure the marks do not know still shows something, and a passing line is never mistaken for one", () => {
  withFixture((f) => {
    f.write("note.md", "a tree to run the driver in\n");
    f.commit("a tree to run the driver in");
    const path = driver(
      f,
      'skipped=""',
      "run typecheck npm run",
      `run quiet bash -c 'echo "first line of an unknown format"; seq 1 80; exit 1'\nexit "$fail"`,
    );
    assert.match(
      runDriver(f, path).out,
      /first line of an unknown format/,
      "no mark matched and no head was printed, so an unknown tool fails into a blank",
    );
  });
  const marks = /^FAILURE_MARKS='(.+)'$/m.exec(
    readFileSync(resolve(import.meta.dirname, "../check-all.sh"), "utf8"),
  )?.[1];
  assert.ok(marks, "check-all.sh no longer declares FAILURE_MARKS");
  const matches = (line: string) =>
    spawnSync("grep", ["-qE", marks], { input: line, encoding: "utf8", env: ENV }).status === 0;
  for (const line of [
    "✖ a node test that failed (1.2ms)",
    "not ok 3 - a tap failure",
    "npm ERR! code ELIFECYCLE",
    "src/x.ts(3,5): error TS2339: Property 'y' does not exist",
    "[warn] deploy/layers/amate/README.md",
    "  12:5  error  Unexpected console statement  no-console",
  ])
    assert.ok(matches(line), `the marks miss a real failure line: ${line}`);
  for (const line of ["✔ a test that passed", "ℹ 164 routes judged", "ok 3 - a tap pass", "[info] nothing wrong"])
    assert.ok(!matches(line), `the marks would surface a line that is not a failure: ${line}`);
});

function runHostScope(f: Fixture, path: string): Gate {
  const ran = spawnSync("bash", [path], {
    cwd: f.root,
    env: { ...ENV, QM_CHECK_SCOPE: "host" },
    encoding: "utf8",
  });
  return { code: ran.status ?? 1, out: `${ran.stdout}${ran.stderr}` };
}

test("the host scope refuses a commit that is not the tip of the mainline, since CI vouches only for that tip", () => {
  withFixture((f) => {
    f.git("update-ref", "refs/remotes/origin/production", "HEAD");
    f.write("src/c.ts", "export const c = 3;\n");
    f.commit("a commit past the mainline tip");
    const path = driver(f, "fail=0", "LOGS=", 'run typecheck true\nexit "$fail"');
    const r = runHostScope(f, path);
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /scope +FAILED — QM_CHECK_SCOPE=host trusts CI only for the tip of origin\/production/);
    assert.doesNotMatch(r.out, /typecheck/);
  });
});

test("at the mainline tip the host scope names CI for the rows CI ran, and still runs the rows only this machine can", () => {
  withFixture((f) => {
    f.git("update-ref", "refs/remotes/origin/production", "HEAD");
    f.git("update-ref", "refs/remotes/origin/main", "HEAD");
    const path = driver(
      f,
      "fail=0",
      "LOGS=",
      'run typecheck false\nrun tests false\nrun tests:layer true\nrun ledger:merge true\nrun fork-drift false\nexit "$fail"',
    );
    const r = runHostScope(f, path);
    assert.match(
      r.out,
      /typecheck +ok, but covered by CI: origin\/production takes only a commit every required CI job passed/,
    );
    assert.match(r.out, /tests +ok, but covered by CI/);
    assert.match(r.out, /ledger:merge +ok$/m);
    assert.match(
      r.out,
      /tests:layer +ok$/m,
      "the layer's own tools run on this machine's bash, sed and awk, which CI never uses",
    );
    assert.match(r.out, /fork-drift +FAILED/, "a row only this machine runs is still run, so it can still fail");
    assert.equal(r.code, 1);
  });
});

function writeLayerTests(
  f: Fixture,
  plain: number,
  { db = true, extra = {} }: { db?: boolean; extra?: Record<string, string> } = {},
) {
  f.write("deploy/stacks/acme/test/conformance.test.ts", 'import { test } from "node:test";\ntest("ok", () => {});\n');
  f.write("test/support/test-database.ts", "export const testDatabaseUrl = () => 'postgres://';\n");
  if (db)
    f.write(
      "deploy/layers/amate/test/db.test.ts",
      'import { test } from "node:test";\nimport { testDatabaseUrl } from "../../../../test/support/test-database.ts";\n' +
        'test("db", () => {\n  throw new Error(`db-marker ${testDatabaseUrl()}`);\n});\n',
    );
  for (let i = 0; i < plain; i++)
    f.write(
      `deploy/layers/amate/test/plain${i}.test.ts`,
      'import { test } from "node:test";\ntest("plain", () => {});\n',
    );
  for (const [name, body] of Object.entries(extra)) f.write(`deploy/layers/amate/test/${name}`, body);
  f.commit("layer tests, one of which needs Postgres");
  f.git("update-ref", "refs/remotes/origin/production", "HEAD");
  f.git("update-ref", "refs/remotes/origin/main", "HEAD");
}

test("the host scope leaves a layer test that imports the test database to CI, says how many it left, and runs the rest", () => {
  withFixture((f) => {
    writeLayerTests(f, 1);
    const path = driver(f, "shopt -s nullglob", "run lint npm run lint", 'exit "$fail"');
    const host = runHostScope(f, path);
    assert.equal(host.code, 0, host.out);
    assert.match(
      host.out,
      /^ {2}tests:layer:db +ok, but covered by CI: layer-gates runs these 1 of 2 layer test file\(s\) with Postgres/m,
    );
    assert.match(host.out, /^ {2}tests:layer +ok$/m);
    assert.doesNotMatch(host.out, /db-marker/);

    const full = runDriver(f, path);
    assert.equal(full.code, 1, "outside the host scope the test that needs Postgres still runs here");
    assert.match(full.out, /tests:layer +FAILED/);
    assert.match(full.out, /db-marker/);
    assert.doesNotMatch(full.out, /tests:layer:db/);
  });
});

const failing = (marker: string, imports = "") =>
  `import { test } from "node:test";\n${imports}test("${marker}", () => {\n  throw new Error("${marker}");\n});\n`;

test("the host scope still runs a failing layer test that does not import the test database, and fails on it", () => {
  withFixture((f) => {
    writeLayerTests(f, 1, { extra: { "broken.test.ts": failing("plain-failure-marker") } });
    const path = driver(f, "shopt -s nullglob", "run lint npm run lint", 'exit "$fail"');
    const host = runHostScope(f, path);
    assert.equal(host.code, 1, host.out);
    assert.match(host.out, /^ {2}tests:layer +FAILED$/m);
    assert.match(host.out, /plain-failure-marker/);
    assert.doesNotMatch(host.out, /db-marker/);
  });
});

test("the host scope runs a layer test that imports only types from the test database", () => {
  withFixture((f) => {
    writeLayerTests(f, 1, {
      extra: {
        "type-line.test.ts": failing(
          "type-line-marker",
          'import type { TestDatabase } from "../../../../test/support/test-database.ts";\n',
        ),
        "type-block.test.ts": failing(
          "type-block-marker",
          'import type {\n  TestDatabase,\n} from "../../../../test/support/test-database.ts";\n',
        ),
      },
    });
    const path = driver(f, "shopt -s nullglob", "run lint npm run lint", 'exit "$fail"');
    const host = runHostScope(f, path);
    assert.equal(host.code, 1, host.out);
    assert.match(host.out, /tests:layer:db +ok, but covered by CI: layer-gates runs these 1 of 4 /);
    assert.match(host.out, /^ {2}tests:layer +FAILED$/m);
    assert.match(host.out, /type-line-marker/);
    assert.match(host.out, /type-block-marker/);
    assert.doesNotMatch(host.out, /db-marker/);
  });
});

test("the host scope leaves to CI a value import of the test database after a type import, and one split over lines", () => {
  withFixture((f) => {
    writeLayerTests(f, 1, {
      extra: {
        "after-type.test.ts": failing(
          "after-type-marker",
          'import type { Other } from "x";\nimport { testDatabaseUrl } from "../../../../test/support/test-database.ts";\n',
        ),
        "value-block.test.ts": failing(
          "value-block-marker",
          'import {\n  testDatabaseUrl,\n  TestDatabase,\n} from "../../../../test/support/test-database.ts";\n',
        ),
      },
    });
    const path = driver(f, "shopt -s nullglob", "run lint npm run lint", 'exit "$fail"');
    const host = runHostScope(f, path);
    assert.equal(host.code, 0, host.out);
    assert.match(host.out, /tests:layer:db +ok, but covered by CI: layer-gates runs these 3 of 4 /);
    assert.match(host.out, /^ {2}tests:layer +ok$/m);
    assert.doesNotMatch(host.out, /after-type-marker|value-block-marker|db-marker/);
  });
});

test("the host scope prints no test-database row when no layer test imports the test database", () => {
  withFixture((f) => {
    writeLayerTests(f, 2, { db: false });
    const path = driver(f, "shopt -s nullglob", "run lint npm run lint", 'exit "$fail"');
    const host = runHostScope(f, path);
    assert.equal(host.code, 0, host.out);
    assert.doesNotMatch(host.out, /tests:layer:db/);
    assert.match(host.out, /^ {2}tests:layer +ok$/m);
  });
});

test("the host scope fails when every layer test needs the test database, instead of running none and reading green", () => {
  withFixture((f) => {
    writeLayerTests(f, 0);
    const path = driver(f, "shopt -s nullglob", "run lint npm run lint", 'exit "$fail"');
    const host = runHostScope(f, path);
    assert.equal(host.code, 1, host.out);
    assert.match(host.out, /tests:layer:db +ok, but covered by CI: layer-gates runs these 1 of 1 /);
    assert.match(host.out, /tests:layer +FAILED — every layer test imports test\/support\/test-database\.ts/);
  });
});

test("the gate lets the test-database row through on the reason canary.sh names for the host scope", () => {
  withFixture((f) => {
    writeLayerTests(f, 1);
    const path = driver(f, "shopt -s nullglob", "run lint npm run lint", 'exit "$fail"');
    const out = join(f.root, "check-all.out");
    writeFileSync(out, runHostScope(f, path).out);
    const gate = resolve(import.meta.dirname, "../sandbox/skills/myqm-ops/scripts/gate.sh");
    const canary = readFileSync(resolve(import.meta.dirname, "../sandbox/skills/myqm-ops/scripts/canary.sh"), "utf8");
    const named = /allow="([^"$]+)\$\{allow:\+/.exec(canary)?.[1];
    assert.ok(named, "canary.sh no longer names a reason for the host scope");
    const judge = (allow: string) =>
      spawnSync("bash", [gate, "--from", out], { env: { ...ENV, MYQM_GATE_ALLOW: allow }, encoding: "utf8" });
    assert.equal(judge(named).status, 0, judge(named).stdout);
    assert.equal(judge("").status, 1, "the row is an ok-but, so a caller that names nothing must still stop the swap");
  });
});

test("the host scope refuses a mainline tip that was never the tip of main, like a pull request's head", () => {
  withFixture((f) => {
    const base = f.git("rev-parse", "HEAD").trim();
    f.git("switch", "-q", "-c", "topic");
    f.write("src/c.ts", "export const c = 3;\n");
    const head = f.commit("a pull request's head, whose checks ran on a merge with main");
    f.git("switch", "-q", "main");
    f.git("merge", "-q", "--no-ff", "-m", "merge the pull request", "topic");
    f.git("update-ref", "refs/remotes/origin/main", "HEAD");
    f.git("switch", "-q", "--detach", head);
    f.git("update-ref", "refs/remotes/origin/production", head);
    assert.notEqual(head, base);
    const path = driver(f, "fail=0", "LOGS=", 'run typecheck true\nexit "$fail"');
    const r = runHostScope(f, path);
    assert.equal(r.code, 1, r.out);
    assert.match(
      r.out,
      /scope +FAILED — QM_CHECK_SCOPE=host trusts CI only for a commit that was the tip of origin\/main/,
    );
  });
});

test("the host scope finds the tip in a long main history, where a reader that stops early would kill git with SIGPIPE", () => {
  withFixture((f) => {
    const stream = ["reset refs/heads/main", "from " + f.git("rev-parse", "HEAD").trim()];
    for (let i = 0; i < 3000; i++)
      stream.push("commit refs/heads/main", "committer f <f@example.test> 0 +0000", "data 1", "x", "");
    execFileSync("git", ["fast-import", "--quiet"], { cwd: f.root, env: ENV, input: stream.join("\n") + "\n" });
    f.git("reset", "-q", "--hard", "main");
    f.git("update-ref", "refs/remotes/origin/main", "HEAD");
    f.git("update-ref", "refs/remotes/origin/production", "HEAD");
    const path = driver(f, "fail=0", "LOGS=", 'run ledger:merge true\nexit "$fail"');
    const r = runHostScope(f, path);
    assert.doesNotMatch(r.out, /scope +FAILED/, r.out);
    assert.match(r.out, /ledger:merge +ok$/m);
  });
});

const STOPS_EARLY =
  /(?<!\|)\|(?!\|)\s*(e?grep\b[^|;&]*?\s(-[A-Za-z]*[qm][A-Za-z0-9]*|--quiet|--silent|--max-count)\b|egrep\s+-[A-Za-z]*q|head\b|sed\s[^|&]*\dq\b|awk\s[^|&]*\bexit\b)/;

function pipedLines(source: string): (readonly [string, number])[] {
  const lines = source.split("\n");
  const joined: (readonly [string, number])[] = [];
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    const start = i + 1;
    while (/\|\s*\\?\s*$/.test(line) && !/\|\|\s*\\?\s*$/.test(line) && i + 1 < lines.length)
      line = line.replace(/\\?\s*$/, " ") + lines[++i]!.trim();
    joined.push([line, start] as const);
  }
  return joined;
}

test("the early-reader shapes the gate below looks for are the ones that stop reading, and nothing else", () => {
  const caught = [
    "x | grep -q y",
    "x | grep -E -q y",
    "x | grep --quiet y",
    "x | grep -m1 y",
    "x | grep --max-count=1 y",
    "x | egrep -q y",
    "x | head -1",
    "x | sed -n '1p;1q'",
    "x | awk 'NR==1{print; exit}'",
  ];
  const passed = [
    "a || grep -q y file",
    'grep -q y <<< "$x"',
    "x | sed -n 1p",
    "x | grep y | sed -n 1p",
    "x | awk '{print}'",
  ];
  assert.deepEqual(
    caught.filter((line) => !STOPS_EARLY.test(line)),
    [],
    "a reader that stops early slipped past",
  );
  assert.deepEqual(
    passed.filter((line) => STOPS_EARLY.test(line)),
    [],
    "a reader that reads everything was flagged",
  );
  assert.deepEqual(
    pipedLines("a |\n  grep -q y\nb || \\\n  c").map(([line]) => STOPS_EARLY.test(line)),
    [true, false, false],
    "a pipe split across lines is read as one line, and a line ending in || is not joined to the next",
  );
});

test("no layer script under pipefail pipes into a reader that stops early, so a long input cannot read as a failure", () => {
  const root = resolve(import.meta.dirname, "../../../..");
  const scripts = execFileSync("git", ["ls-files", "deploy/layers/amate/*.sh", "deploy/layers/amate/**/*.sh"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean);
  assert.ok(scripts.length > 10, `only ${scripts.length} layer script(s) found; the walk lost them`);
  const early = scripts.flatMap((path) => {
    const source = readFileSync(join(root, path), "utf8");
    if (!source.includes("pipefail")) return [];
    return pipedLines(source)
      .filter(([line]) => STOPS_EARLY.test(line))
      .map(([, n]) => `${path}:${n}`);
  });
  assert.deepEqual(
    early,
    [],
    "grep -q, grep -m, head, sed …q and awk …exit stop reading early; the writer before the pipe then dies of SIGPIPE, and pipefail " +
      'reads that as a failure. Pass the text as a here-string (grep -q … <<< "$text"), or read it all with sed -n 1p',
  );
});

test("the gate lets a covered row through only when the caller names CI as the reason", () => {
  withFixture((f) => {
    const gate = resolve(import.meta.dirname, "../sandbox/skills/myqm-ops/scripts/gate.sh");
    const out = join(f.root, "check-all.out");
    writeFileSync(
      out,
      "  typecheck        ok, but covered by CI: origin/production takes only a commit every required CI job passed\n" +
        "  ledger:merge     ok\n",
    );
    const judge = (allow: string) =>
      spawnSync("bash", [gate, "--from", out], { env: { ...ENV, MYQM_GATE_ALLOW: allow }, encoding: "utf8" });
    assert.equal(judge("covered by CI").status, 0, judge("covered by CI").stdout);
    assert.equal(judge("").status, 1, "a covered row the caller did not name must stop the swap");
  });
});

test("the counted tail runs check-all.sh itself, and counts the files git does not track", () => {
  withFixture((f) => {
    const tail = span(
      readFileSync(join(f.root, "deploy/layers/amate/check-all.sh"), "utf8"),
      'if [ "$fail" -eq 0 ]; then\n  untracked=',
      'exit "$fail"',
    );
    const path = join(f.root, "counted.sh");
    writeFileSync(
      path,
      `#!/usr/bin/env bash\nset -uo pipefail\nLAYER_DIR="deploy/layers/amate/"\nVICARA_DIR=".vicara/"\nfail=0\n${tail}\n`,
    );
    const good = runDriver(f, path);
    assert.equal(good.code, 0);
    assert.match(good.out, /untracked file\(s\) outside deploy\/layers\/amate\/ and \.vicara\//);
  });
});

function spawnDriver(f: Fixture, path: string, env: NodeJS.ProcessEnv, ...args: string[]): Gate {
  const r = spawnSync("bash", [path, ...args], {
    cwd: f.root,
    env,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return { code: r.status ?? 1, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

function runDriverWith(f: Fixture, path: string, extra: NodeJS.ProcessEnv, ...args: string[]): Gate {
  return spawnDriver(f, path, { ...ENV, ...extra }, ...args);
}

function markerState(f: Fixture, pid: number): string {
  const state = join(f.root, "ratchet-state");
  mkdirSync(state, { recursive: true });
  writeFileSync(join(state, "mutation-run-test.txt"), `/some/other/worktree\n${pid}\n`);
  return state;
}

const DEAD_PID = 2147483647;

test("a live mutation run refuses check-all before any gate runs", () => {
  withFixture((f) => {
    const state = markerState(f, process.pid);
    const path = driver(f, "fail=0", "LOGS=", "exit 0");
    const r = runDriverWith(f, path, { RATCHET_STATE_DIR: state });
    assert.equal(r.code, 3, r.out);
    assert.match(r.out, /refusing to overlap/);
    assert.doesNotMatch(r.out, /\s(ok|FAILED)\n/, "no gate may run once a live mutation run is found");
  });
});

test("a marker whose process is gone is stale and does not refuse", () => {
  withFixture((f) => {
    const state = markerState(f, DEAD_PID);
    const path = driver(f, "fail=0", "LOGS=", "exit 0");
    const r = runDriverWith(f, path, { RATCHET_STATE_DIR: state });
    assert.equal(r.code, 0, r.out);
    assert.doesNotMatch(r.out, /refusing to overlap/);
  });
});

test("QM_ALLOW_OVERLAP=1 runs anyway and records the overlap", () => {
  withFixture((f) => {
    const state = markerState(f, process.pid);
    const path = driver(f, "fail=0", "LOGS=", "exit 0");
    const r = runDriverWith(f, path, { RATCHET_STATE_DIR: state, QM_ALLOW_OVERLAP: "1" });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /running anyway \(recorded\)/);
    assert.match(readFileSync(join(state, "check-all-overlap.log"), "utf8"), /mutation-run-test\.txt/);
  });
});

test("with no marker check-all proceeds", () => {
  withFixture((f) => {
    const state = join(f.root, "ratchet-state");
    mkdirSync(state, { recursive: true });
    const path = driver(f, "fail=0", "LOGS=", "exit 0");
    const r = runDriverWith(f, path, { RATCHET_STATE_DIR: state });
    assert.equal(r.code, 0, r.out);
  });
});

function markerNamed(f: Fixture, name: string, line2: string): string {
  const state = join(f.root, "ratchet-state");
  mkdirSync(state, { recursive: true });
  writeFileSync(join(state, name), `/some/other/worktree\n${line2}\n`);
  return state;
}

test("a marker whose pid line is 0 or -1 is not a live run and does not refuse", () => {
  withFixture((f) => {
    for (const line2 of ["0", "-1"]) {
      const state = markerNamed(f, "mutation-run-test.txt", line2);
      const path = driver(f, "fail=0", "LOGS=", "exit 0");
      const r = runDriverWith(f, path, { RATCHET_STATE_DIR: state });
      assert.equal(r.code, 0, `${line2}: ${r.out}`);
    }
  });
});

test("the older single-file marker name is refused too", () => {
  withFixture((f) => {
    const state = markerNamed(f, "mutation-run.txt", String(process.pid));
    const path = driver(f, "fail=0", "LOGS=", "exit 0");
    const r = runDriverWith(f, path, { RATCHET_STATE_DIR: state });
    assert.equal(r.code, 3, r.out);
    assert.match(r.out, /refusing to overlap/);
  });
});

test("a marker whose pid line carries extra text is not read as a pid", () => {
  withFixture((f) => {
    const state = markerNamed(f, "mutation-run-test.txt", `${process.pid} 1`);
    const path = driver(f, "fail=0", "LOGS=", "exit 0");
    const r = runDriverWith(f, path, { RATCHET_STATE_DIR: state });
    assert.equal(r.code, 0, r.out);
  });
});

test("without RATCHET_STATE_DIR the guard refuses rather than reading a default that may be dead", () => {
  withFixture((f) => {
    const bare = Object.fromEntries(Object.entries(ENV).filter(([k]) => k !== "RATCHET_STATE_DIR"));
    const path = driver(f, "fail=0", "LOGS=", "exit 0");
    const r = spawnDriver(f, path, bare);
    assert.equal(r.code, 3, r.out);
    assert.match(r.out, /RATCHET_STATE_DIR is not set/);
  });
});

test("a RATCHET_STATE_DIR that does not exist is refused, not read as no run", () => {
  withFixture((f) => {
    const path = driver(f, "fail=0", "LOGS=", "exit 0");
    const r = runDriverWith(f, path, { RATCHET_STATE_DIR: join(f.root, "no-such-state") });
    assert.equal(r.code, 3, r.out);
    assert.match(r.out, /does not exist/);
  });
});

test("QM_ALLOW_OVERLAP=1 runs blind when RATCHET_STATE_DIR is not set", () => {
  withFixture((f) => {
    const bare = Object.fromEntries(Object.entries(ENV).filter(([k]) => k !== "RATCHET_STATE_DIR"));
    const path = driver(f, "fail=0", "LOGS=", "exit 0");
    const r = spawnDriver(f, path, { ...bare, QM_ALLOW_OVERLAP: "1" });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /running blind/);
  });
});

test("QM_ALLOW_OVERLAP=1 runs blind when RATCHET_STATE_DIR does not exist", () => {
  withFixture((f) => {
    const path = driver(f, "fail=0", "LOGS=", "exit 0");
    const r = runDriverWith(f, path, { RATCHET_STATE_DIR: join(f.root, "no-such-state"), QM_ALLOW_OVERLAP: "1" });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /running blind/);
  });
});

function layerDocuments(): string[] {
  const root = resolve(import.meta.dirname, "../../../..");
  const tracked = execFileSync("git", ["ls-files", "deploy/layers"], { cwd: root, encoding: "utf8" })
    .split("\n")
    .filter((name) => name.endsWith(".md"))
    .map((name) => join(root, name));
  assert.ok(tracked.length > 0, "git ls-files found no layer documents; the walk has lost them");
  return tracked;
}

const CELL_BOUNDARY = /(?<!\\)\|/;

function tables(text: string): { header: string; rows: { line: string; number: number }[] }[] {
  const found: { header: string; rows: { line: string; number: number }[] }[] = [];
  let run: { line: string; number: number }[] = [];
  const close = () => {
    if (run.length >= 2) found.push({ header: run[0]!.line, rows: run });
    run = [];
  };
  text.split("\n").forEach((line, i) => {
    if (line.startsWith("|") && line.trimEnd().endsWith("|")) run.push({ line, number: i + 1 });
    else close();
  });
  close();
  return found;
}

test("no layer document closes a bold run and opens the next one with no space between", () => {
  const offenders = layerDocuments().flatMap((name) =>
    readFileSync(name, "utf8")
      .split("\n")
      .flatMap((line, i) => (line.includes("****") ? [`${name}:${i + 1}`] : [])),
  );
  assert.deepEqual(
    offenders,
    [],
    "a closing ** touching an opening ** renders as literal asterisks, so the sentence after it loses its emphasis and the one before it keeps running. Put a space between them.",
  );
});

test("no layer table pads its cells to a shared width, so a one-cell edit stays a one-line diff", () => {
  const offenders = layerDocuments().flatMap((name) =>
    tables(readFileSync(name, "utf8")).flatMap(({ rows }) =>
      rows
        .filter(({ line }) => !/^\|[\s:|-]*$/.test(line))
        .filter(({ line }) =>
          line
            .split(CELL_BOUNDARY)
            .slice(1, -1)
            .some((cell) => / {2,}$/.test(cell) || /^ {2,}/.test(cell)),
        )
        .map(({ number }) => `${name}:${number}`),
    ),
  );
  assert.deepEqual(
    offenders,
    [],
    "a width-aligned table re-pads every row whenever any one cell changes, so a one-cell fix arrives as a whole-table diff and the next reader has to re-read rows nobody touched. Markdown renders the same without the padding",
  );
});

test("every layer table row has the column count its header declares, because a raw pipe silently moves a cell", () => {
  const offenders = layerDocuments().flatMap((name) =>
    tables(readFileSync(name, "utf8")).flatMap(({ header, rows }) => {
      const width = header.split(CELL_BOUNDARY).length;
      return rows
        .filter(({ line }) => line.split(CELL_BOUNDARY).length !== width)
        .map(({ number }) => `${name}:${number}`);
    }),
  );
  assert.deepEqual(
    offenders,
    [],
    "an unescaped | inside a cell opens a new column, so the text after it renders under the wrong heading and the cells past it shift. Write it as \\|.",
  );
});

const GENERATED_LISTS = [
  ".vicara/ledger/generated/requirements.md",
  "deploy/layers/amate/six-lists/links/routes.txt",
  "deploy/layers/amate/docs/generated/details.md",
] as const;

const readPage = (f: Fixture) =>
  execFileSync(process.execPath, ["site/page-sources.ts", "read", "guide"], { cwd: f.root, env: ENV });

function bookkeepingDriver(f: Fixture): string {
  const lists = "deploy/layers/amate/six-lists/links";
  const writes = (list: string) =>
    `import { mkdirSync, writeFileSync } from "node:fs";\nmkdirSync("${dirname(list)}", { recursive: true });\nwriteFileSync("${list}", "new\\n");\n`;
  f.write(
    "deploy/layers/amate/requirements.ts",
    `if (process.argv.includes("--write")) await import("./written.ts");\n`,
  );
  f.write("deploy/layers/amate/written.ts", writes(GENERATED_LISTS[0]));
  f.write(`${lists}/build.ts`, writes(GENERATED_LISTS[1]));
  f.write("deploy/layers/amate/docs/build.ts", writes(GENERATED_LISTS[2]));
  f.write(`${lists}/drift-input.ts`, "");
  f.write(
    "deploy/layers/amate/six-lists/clauses.ts",
    'if (process.env.RED === "clauses" || !process.argv[2]) process.exit(1);\n',
  );
  f.write(
    ".generated/req-tools/drift.ts",
    'const args = process.argv.join(" ");\nconsole.log(args);\nif (process.env.RED && args.includes(process.env.RED)) process.exit(1);\n',
  );
  f.write("site/doc-sources.json", JSON.stringify({ pages: { guide: { "docs/guide.md": "" } } }));
  cpSync(resolve(import.meta.dirname, "../../../../site/page-sources.ts"), join(f.root, "site/page-sources.ts"));
  f.write("docs/guide.md", "one\n");
  readPage(f);
  f.write(".gitignore", "node_modules\n.generated\n");
  for (const list of GENERATED_LISTS) f.write(list, "new\n");
  f.commit("the lists and what the tools say about them");
  f.git("update-ref", "refs/remotes/origin/main", "HEAD");
  return driver(f, "run generated ", "shopt -s nullglob", 'exit "$fail"');
}

test("at the mainline tip the host scope leaves the generated lists, the cap and the follow rule to CI", () => {
  withFixture((f) => {
    const path = bookkeepingDriver(f);
    f.git("update-ref", "refs/remotes/origin/production", "HEAD");
    const r = runHostScope(f, path);
    for (const row of ["generated", "unnamed-caps", "follow"])
      assert.match(r.out, new RegExp(`^ *${row} +ok, but covered by CI`, "m"));
  });
});

test("a generated list that is out of date is rewritten and fails the run until it is committed", () => {
  withFixture((f) => {
    const path = bookkeepingDriver(f);
    assert.match(runDriver(f, path).out, /generated +ok$/m);
    for (const list of GENERATED_LISTS) f.write(list, "old\n");
    f.commit("the lists left behind");
    const stale = runDriver(f, path);
    assert.equal(stale.code, 1, stale.out);
    for (const list of GENERATED_LISTS) assert.ok(stale.out.includes(` M ${list}`), `${list}: ${stale.out}`);
    assert.equal(runDriver(f, path).code, 1, "rewritten but not committed is still not what a push sends");
    f.commit("the rewritten lists");
    assert.equal(runDriver(f, path).code, 0);
  });
});

test("a count of tests without a promise over its cap fails the run, and so does changed code whose promise stayed as it was, or a text without its clauses", () => {
  withFixture((f) => {
    const path = bookkeepingDriver(f);
    assert.equal(runDriver(f, path).code, 0);
    for (const [red, row] of [
      ["drift.json", "unnamed-caps"],
      ["--pr", "follow"],
      ["clauses", "clauses"],
    ] as const) {
      const r = runDriverWith(f, path, { RED: red });
      assert.equal(r.code, 1, `${red}: ${r.out}`);
      assert.match(r.out, new RegExp(`${row} +FAILED`));
    }
  });
});

test("a public page whose source changed since it was read fails the run until it is read again, and the machine that swaps versions does not ask", () => {
  withFixture((f) => {
    const path = bookkeepingDriver(f);
    f.write("docs/guide.md", "two\n");
    f.commit("a document changes and its page is not read again");
    const stale = runDriver(f, path);
    assert.equal(stale.code, 1, stale.out);
    assert.match(stale.out, /pages +FAILED\n.*guide: changed since the page was last read: docs\/guide\.md/);
    for (const branch of ["main", "production"]) f.git("update-ref", `refs/remotes/origin/${branch}`, "HEAD");
    assert.doesNotMatch(runHostScope(f, path).out, /pages/);
    readPage(f);
    assert.match(runDriver(f, path).out, /pages +ok$/m);
  });
});

test("a change that brings in upstream commits is not held to the rule that a promise follows its code", () => {
  withFixture((f) => {
    const path = bookkeepingDriver(f);
    f.git("switch", "-q", "upstream/main");
    f.write("src/upstream.ts", "export const u = 1;\n");
    f.commit("an upstream change");
    f.git("switch", "-q", "main");
    f.git("merge", "-q", "--no-ff", "-m", "take in upstream", "refs/heads/upstream/main");
    const r = runDriverWith(f, path, { RED: "--pr" });
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /follow +ok, but this change brings in upstream commits/);
  });
});
