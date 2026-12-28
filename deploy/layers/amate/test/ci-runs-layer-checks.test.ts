import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import {
  appendFileSync,
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { inheritedEnv } from "./fixture.ts";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");
const WORKFLOW = readFileSync(join(REPO, ".github", "workflows", "cicd.yml"), "utf8");
const CHECK_ALL = readFileSync(join(REPO, "deploy", "layers", "amate", "check-all.sh"), "utf8");

function jobBody(name: string): string {
  const start = WORKFLOW.indexOf(`\n  ${name}:`);
  assert.notEqual(start, -1, `cicd.yml no longer has a ${name} job`);
  const next = WORKFLOW.slice(start + 1).search(/\n {2}(?![ #-])\S/);
  return next === -1 ? WORKFLOW.slice(start) : WORKFLOW.slice(start, start + 1 + next);
}

function layerGatesStep(name: string): Record<string, unknown> {
  const { jobs } = parse(WORKFLOW) as { jobs: Record<string, { steps: Array<Record<string, unknown>> }> };
  const step = jobs["layer-gates"]!.steps.find((s) => s.name === name);
  assert.ok(step, `layer-gates no longer has the step "${name}"`);
  return step;
}

function temporaryDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "layer-gates-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function layerGatesJob(): string {
  return jobBody("layer-gates");
}

const LOCAL_ONLY = [
  {
    what: "層の typecheck",
    local: /npx tsc -p deploy\/layers\/amate\/tsconfig\.json --noEmit/,
    why: "根の tsconfig が層を include しない",
  },
  {
    what: "層の lint",
    local: /npx eslint --no-ignore deploy\/layers\/amate/,
    why: "根の eslint が deploy\\/layers\\/ を ignores に持つ",
  },
];

test("every layer check that check-all.sh runs, CI runs too", () => {
  const job = layerGatesJob();
  for (const { what, local, why } of LOCAL_ONLY) {
    assert.match(CHECK_ALL, local, `check-all.sh no longer runs ${what}`);
    assert.match(job, local, `CI's layer-gates does not run ${what}, and no other job can: ${why}`);
  }
});

test("check-all.sh builds the CLI before it judges the stack contracts, as CI does", () => {
  assert.match(
    jobBody("cli"),
    /working-directory: cli\n\s+run: npm run build/,
    "CI no longer builds the CLI package, so this gate is copying a step that is gone; find where the build moved and move the gate with it",
  );
  const build = CHECK_ALL.indexOf("npm --prefix cli run build");
  assert.notEqual(
    build,
    -1,
    "check-all.sh no longer builds the CLI. @yc-software/qm/contract resolves to cli/dist, a tree that has never built has none, and then every version the gate judges fails for a reason that is not about that version",
  );
  const contract = CHECK_ALL.indexOf("npm run typecheck:contract");
  assert.notEqual(contract, -1, "check-all.sh no longer typechecks the stack contracts");
  assert.ok(
    build < contract,
    "check-all.sh builds the CLI after it typechecks the contract, so the first run in a tree without cli/dist still fails",
  );
});

test("the reason these need their own CI step still holds", () => {
  const eslintConfig = readFileSync(join(REPO, "eslint.config.mjs"), "utf8");
  assert.match(
    eslintConfig,
    /"deploy\/layers\/"/,
    "the root eslint config no longer ignores the layer; rewrite the README's reason, then judge whether the step is still needed",
  );
  const rootTsconfig = readFileSync(join(REPO, "tsconfig.json"), "utf8");
  const reaches = [...rootTsconfig.matchAll(/"(?:include|files)"\s*:\s*\[([^\]]*)\]/g)].map((m) => m[1]!);
  assert.notEqual(
    reaches.length,
    0,
    "the root tsconfig names neither include nor files, so it compiles the layer too; rewrite the README's reason, then judge whether the step is still needed",
  );
  assert.ok(
    !reaches.some((entry) => entry.includes("deploy/layers")),
    "the root tsconfig now compiles the layer; rewrite the README's reason, then judge whether the step is still needed",
  );
});

test("the layer's own tests run from the repo root, where its relative paths resolve", () => {
  const job = layerGatesJob();
  assert.match(job, /node --test (?:--test-concurrency=\d+ )?"deploy\/layers\/amate\/test\/\*\.test\.ts"/);
  assert.doesNotMatch(
    job,
    /cd deploy\/layers/,
    "a step that changes into the layer breaks expose.sh's repo-relative path",
  );
});

function indentedUnder(body: string, key: RegExp): string | undefined {
  const head = key.exec(body);
  if (!head) return undefined;
  const depth = head[1]!.length;
  const block: string[] = [];
  for (const line of body
    .slice(head.index + head[0].length)
    .split("\n")
    .slice(1)) {
    if (line.trim() === "") continue;
    if (line.length - line.trimStart().length <= depth) break;
    block.push(line);
  }
  return block.join("\n");
}

function draftConditions(body: string): string[] {
  const lines = body.slice(body.indexOf("\njobs:")).split("\n");
  const conditions: string[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const head = /^([ \t]+)if:(.*)$/.exec(lines[at]!);
    if (!head) continue;
    const depth = head[1]!.length;
    const value = [head[2]!];
    for (let next = at + 1; next < lines.length; next += 1) {
      const line = lines[next]!;
      if (line.trim() === "") continue;
      if (line.length - line.trimStart().length <= depth) break;
      value.push(line);
    }
    conditions.push(value.join("\n"));
  }
  return conditions.filter((value) => value.includes("pull_request.draft"));
}

function triggersThatCarryTypes(body: string): Array<{ key: string; types: string | undefined }> {
  const on = body.slice(body.indexOf("\non:"), body.indexOf("\njobs:"));
  return ["pull_request", "pull_request_target"]
    .map((key) => ({ key, types: indentedUnder(on, new RegExp(`^([ \\t]+)${key}:[ \\t]*$`, "m")) }))
    .filter(({ key }) => new RegExp(`(^|\\s)${key}\\b`).test(on));
}

test("a job held back on drafts runs when the pull request becomes ready, so holding back is not never running", () => {
  const dir = join(REPO, ".github", "workflows");
  const held = readdirSync(dir)
    .filter((name) => /\.ya?ml$/.test(name))
    .map((name) => ({ name, body: readFileSync(join(dir, name), "utf8") }))
    .filter(({ body }) => draftConditions(body).length);
  assert.ok(held.length, "no workflow holds a job back on drafts, so this gate is watching nothing");
  for (const { name, body } of held) {
    const triggers = triggersThatCarryTypes(body);
    assert.ok(
      triggers.length,
      `${name} holds a job back while the pull request is a draft but names no pull request trigger at all, so nothing there can carry the types that bring the job back`,
    );
    for (const { key, types } of triggers)
      assert.ok(
        types !== undefined && types.includes("ready_for_review"),
        `${name} holds a job back while the pull request is a draft but its ${key} trigger does not listen for ready_for_review, so the job never runs for a branch that was opened as a draft and merged without another push`,
      );
  }
});

test("layer-gates counts the requirement rows nothing covers into the summary, one row per list, without failing the job", (t) => {
  const step = layerGatesStep("Count the requirement rows nothing covers, into the summary");
  assert.equal(step["continue-on-error"], true, "the count is only reported; it must not turn the job red");
  assert.equal(typeof step.run, "string", "the counting step has no run");
  const dir = temporaryDir(t);
  const summary = join(dir, "summary.md");
  execFileSync("bash", ["-c", step.run as string], {
    cwd: REPO,
    env: { ...inheritedEnv(), GITHUB_STEP_SUMMARY: summary },
  });
  const rows = readFileSync(summary, "utf8")
    .split("\n")
    .filter((line) => /^\| (?!7 覧|---)[^|]+ \| \d+ \| \d+ \| \d+ \| \d+ \| \d+ \| \d+ \|$/.test(line))
    .map((line) => line.split("|")[1]!.trim());
  const lists = (
    JSON.parse(readFileSync(join(REPO, "deploy/layers/amate/six-lists/links/links.json"), "utf8")) as {
      lists: Array<{ name: string }>;
    }
  ).lists.map(({ name }) => name);
  assert.equal(lists.length, 7, "links.json no longer names the seven lists");
  assert.deepEqual(rows, lists);
});

test("layer-gates compares the change with its first parent and finds no new requirement hole on this tree", (t) => {
  const step = layerGatesStep("Fail when this change opens a requirement hole its base did not have");
  const dir = temporaryDir(t);
  execFileSync("git", ["clone", "-q", "--shared", REPO, join(dir, "repo")]);
  symlinkSync(join(REPO, "node_modules"), join(dir, "repo", "node_modules"));
  cpSync(join(REPO, ".generated"), join(dir, "repo", ".generated"), { recursive: true });
  const out = execFileSync("bash", ["-c", step.run as string], {
    cwd: join(dir, "repo"),
    env: { ...inheritedEnv(), RUNNER_TEMP: dir },
    encoding: "utf8",
  });
  assert.match(out, /新しい要件の穴は無い/);
});

test("a requirement reworded without its clauses fails layer-gates, and this tree passes", (t) => {
  const step = layerGatesStep(
    "Fail when the text of a requirement or a promise changed and its table of clauses did not",
  );
  assert.deepEqual([step.if, step["continue-on-error"]], [undefined, undefined], "the step can be skipped or ignored");
  const repo = join(temporaryDir(t), "repo");
  execFileSync("git", ["clone", "-q", "--shared", REPO, repo]);
  const judge = () => spawnSync("bash", ["-ec", step.run as string], { cwd: repo, env: inheritedEnv() }).status;
  assert.equal(judge(), 0);
  const file = join(repo, ".vicara/ledger/requirements.json");
  const requirements = JSON.parse(readFileSync(file, "utf8")) as Record<string, { name: string }>;
  requirements["REQ-37"]!.name += "。";
  writeFileSync(file, JSON.stringify(requirements));
  assert.equal(judge(), 1);
});

test("layer-gates fails when a test file under the folders of the upstream tests is in no entry of the index, and when a promise tied only to tests below an entrance gives no reason", (t) => {
  const step = layerGatesStep(
    "Fail when a new test file is left out of the index of upstream tests, or a promise gains no entrance test and no reason",
  );
  assert.deepEqual([step.if, step["continue-on-error"]], [undefined, undefined], "the step can be skipped or ignored");
  const repo = join(temporaryDir(t), "repo");
  execFileSync("git", ["clone", "-q", "--shared", REPO, repo]);
  cpSync(join(REPO, ".generated"), join(repo, ".generated"), { recursive: true });
  const judge = () => {
    const run = spawnSync("bash", ["-ec", step.run as string], { cwd: repo, env: inheritedEnv(), encoding: "utf8" });
    return [run.status, run.stderr.match(/^\w+(?=: \d+ is over its max)/gm)];
  };
  assert.deepEqual(judge(), [0, null]);

  const arrived = join(repo, "test/arrived.test.ts");
  writeFileSync(arrived, "");
  assert.deepEqual(judge(), [1, ["unsorted"]]);
  rmSync(arrived);

  const file = join(repo, ".vicara/ledger/test-index.json");
  const index = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  const promises = JSON.parse(readFileSync(join(repo, ".vicara/ledger/promises.json"), "utf8"));
  const tests = JSON.parse(readFileSync(join(repo, ".vicara/ledger/tests.json"), "utf8"));
  promises["PRM-999999"] = { ...promises["PRM-37"], state: "current" };
  tests["TST-999999"] = { file: "test/below.test.ts", runner: "core", promises: ["PRM-999999"] };
  writeFileSync(join(repo, "test/below.test.ts"), "");
  writeFileSync(join(repo, ".vicara/ledger/promises.json"), JSON.stringify(promises));
  writeFileSync(join(repo, ".vicara/ledger/tests.json"), JSON.stringify(tests));
  writeFileSync(file, JSON.stringify({ ...index, "test/below.test.ts": { kind: "D" } }));
  assert.deepEqual(judge(), [1, ["promise_without_entry"]]);

  writeFileSync(file, JSON.stringify({ ...index, "test/below.test.ts": { kind: "A" } }));
  assert.deepEqual(judge(), [1, ["a_without_requirement"]]);
});

test("code left behind its promise fails layer-gates, and is only listed when the change brings in upstream commits", (t) => {
  const step = layerGatesStep(
    "Fail when changed code left its promise as it was, unless the change brings in upstream commits",
  );
  assert.deepEqual([step.if, step["continue-on-error"]], [undefined, undefined], "the step can be skipped or ignored");
  const { mode } = JSON.parse(readFileSync(join(REPO, ".vicara", "follow.json"), "utf8")) as { mode: string };
  assert.equal(mode, "fail", "the tool would only list what it finds");
  const dir = temporaryDir(t);
  const bash = (script: string) =>
    spawnSync("bash", ["-ec", script], {
      cwd: dir,
      env: { ...inheritedEnv(), RUNNER_TEMP: dir, GITHUB_STEP_SUMMARY: join(dir, "summary.md") },
    }).status;
  const commit = "git -c user.name=t -c user.email=t@invalid -c commit.gpgsign=false";
  const history = `git init -q -b main; ${commit} commit -q --allow-empty -m base
    git checkout -q -b theirs; ${commit} commit -q --allow-empty -m theirs; git update-ref refs/remotes/upstream/main HEAD
    git checkout -q main; ${commit} commit -q --allow-empty -m ours`;
  assert.equal(bash(history), 0);
  mkdirSync(join(dir, ".generated", "req-tools"), { recursive: true });
  const judge = (tool: string) => {
    writeFileSync(join(dir, ".generated", "req-tools", "drift.ts"), tool);
    return bash(step.run as string);
  };
  const listed =
    'console.log("# code files 1, not followed 1"); process.exit(process.argv.includes("HEAD^1") ? 1 : 0);';
  assert.equal(judge(listed), 1, "an ordinary change");
  assert.equal(judge(""), 0, "nothing left behind");
  const crashed = 'throw new Error("cannot look");';
  assert.equal(judge(crashed), 1, "a tool that crashed on an ordinary change");
  assert.equal(bash(`${commit} merge -q --no-edit theirs`), 0);
  assert.equal(judge(listed), 0, "a change that brings in upstream commits");
  assert.equal(judge(crashed), 1, "a tool that crashed on upstream commits");
});

test("a change that brings in upstream commits fails layer-gates on a surface no gate covers, and lists the lines it removed", (t) => {
  const step = layerGatesStep(
    "Fail when upstream commits bring in a surface no gate covers, and list the lines of this repository they removed",
  );
  assert.deepEqual([step.if, step["continue-on-error"]], [undefined, undefined], "the step can be skipped or ignored");
  const dir = temporaryDir(t);
  const commit = "git -c user.name=t -c user.email=t@invalid -c commit.gpgsign=false";
  const judge = (script: string, lost = 0, surface = 0) => {
    const run = spawnSync("bash", ["-ec", script], {
      cwd: dir,
      env: { ...inheritedEnv(), LOST: String(lost), SURFACE: String(surface) },
      encoding: "utf8",
    });
    return [run.status, run.stdout.trim()];
  };
  const tool = (name: string) =>
    `console.log("${name}", process.argv.slice(2).join(" ")); process.exit(Number(process.env.${name}));`;
  mkdirSync(join(dir, "deploy/layers/amate"), { recursive: true });
  writeFileSync(join(dir, "deploy/layers/amate/fork-lines-lost.ts"), tool("LOST"));
  writeFileSync(join(dir, "deploy/layers/amate/new-surface.ts"), tool("SURFACE"));
  const [, shas] = judge(`git init -q -b main; ${commit} commit -q --allow-empty -m base; git rev-parse HEAD
    git checkout -q -b theirs; ${commit} commit -q --allow-empty -m theirs; git update-ref refs/remotes/upstream/main HEAD
    git rev-parse HEAD; git checkout -q main; ${commit} commit -q --allow-empty -m ours`);
  const [before, after] = String(shas).split("\n");
  const ran = step.run as string;
  assert.deepEqual(judge(ran, 1, 1), [0, "This change brings in no upstream commits."]);
  judge(`${commit} merge -q --no-edit theirs`);
  const both = `LOST ${before} HEAD^1 ${after}\nSURFACE ${before} ${after} HEAD^1`;
  assert.deepEqual(judge(ran), [0, both]);
  assert.deepEqual(judge(ran, 0, 1), [1, both]);
  assert.equal(judge(ran, 1, 0)[0], 1, "the lines could not be listed");
});

test("tests added here without a promise or a reason fail layer-gates once they pass their cap, and those from upstream are only counted", (t) => {
  const step = layerGatesStep(
    "Count the tests left without a promise or a reason, and fail when those added here pass their cap",
  );
  assert.deepEqual([step.if, step["continue-on-error"]], [undefined, undefined], "the step can be skipped or ignored");
  const dir = temporaryDir(t);
  const repo = join(dir, "repo");
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      [
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@invalid",
        "-c",
        "commit.gpgsign=false",
        "-c",
        "core.hooksPath=",
        ...args,
      ],
      { cwd: repo, env: inheritedEnv(), encoding: "utf8" },
    ).trim();
  execFileSync("git", ["clone", "-q", "--shared", REPO, repo]);
  symlinkSync(join(REPO, "node_modules"), join(repo, "node_modules"));
  cpSync(join(REPO, ".generated"), join(repo, ".generated"), { recursive: true });
  const ours = git("rev-parse", "HEAD");
  const base = execFileSync("git", ["merge-base", "HEAD", "upstream/main"], { cwd: REPO, encoding: "utf8" }).trim();
  const links = join(repo, "deploy/layers/amate/six-lists/links");
  cpSync(join(REPO, "deploy/layers/amate/six-lists/links/drift-upstream.json"), join(links, "drift-upstream.json"));
  const judge = () => {
    const run = spawnSync("bash", ["-ec", step.run as string], {
      cwd: repo,
      env: { ...inheritedEnv(), RUNNER_TEMP: dir, GITHUB_STEP_SUMMARY: join(dir, "summary.md") },
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    const said = run.stdout + run.stderr;
    return {
      status: run.status,
      red: said.match(/(?<=^Red: ).+$/gm),
      names: said.match(/^\S+::unnamed 0$/gm),
      counts: said.match(/(?<=^<!-- unbound: )\d+/gm)?.map(Number),
      said,
    };
  };
  const cap = (
    JSON.parse(readFileSync(join(REPO, "deploy/layers/amate/six-lists/links/drift.json"), "utf8")) as {
      unboundMax: { tests: number };
    }
  ).unboundMax.tests;
  const addPastCap = (file: string) => {
    const titles = Array.from({ length: cap + 1 }, (_, at) => `test("unnamed ${at}", () => {});\n`);
    appendFileSync(join(repo, file), titles.join(""));
    git("add", file);
    git("commit", "-q", "-m", file);
  };

  git("update-ref", "refs/remotes/upstream/main", base);
  const asIs = judge();
  assert.equal(asIs.status, 0, asIs.said.slice(0, 4000));
  assert.equal(asIs.counts?.length, 2, asIs.said.slice(0, 4000));
  const [here, upstream] = asIs.counts as [number, number];

  const heldWhole = "deploy/layers/amate/test/ci-runs-layer-checks.test.ts";
  addPastCap(heldWhole);
  const added = judge();
  assert.deepEqual([added.status, added.red, added.names], [1, ["drift.json"], [`${heldWhole}::unnamed 0`]]);

  git("checkout", "-q", "--detach", base);
  addPastCap("test/arrived.test.ts");
  git("update-ref", "refs/remotes/upstream/main", "HEAD");
  git("checkout", "-q", "--detach", ours);
  git("merge", "-q", "--no-edit", "upstream/main");
  const arrived = judge();
  assert.deepEqual([arrived.status, arrived.counts], [0, [here, upstream + cap + 1]], arrived.said.slice(0, 4000));

  writeFileSync(join(links, "unbound.json"), JSON.stringify({ tests: { "test/arrived.test.ts::": "a reason" } }));
  const excused = judge();
  assert.deepEqual([excused.status, excused.counts], [0, [here, upstream]], excused.said.slice(0, 4000));

  writeFileSync(join(links, "unbound.json"), JSON.stringify({ tests: { "test/arrived.test.ts::": " " } }));
  assert.equal(judge().status, 1, "a blank reason");
});
