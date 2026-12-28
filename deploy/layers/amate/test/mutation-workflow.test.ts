import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { inheritedEnv } from "./fixture.ts";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");

function stepRunner(t: TestContext, job: string, name: string, tool: string) {
  const { jobs } = parse(readFileSync(join(REPO, ".github", "workflows", "mutation.yml"), "utf8")) as {
    jobs: Record<string, { steps: Array<{ name?: string; run?: string }> }>;
  };
  const step = jobs[job]!.steps.find((s) => s.name === name);
  assert.ok(step?.run, `mutation.yml no longer has the step "${name}"`);
  const script = step.run;
  return (env: Record<string, string>, files: Record<string, string> = {}) => {
    const dir = mkdtempSync(join(tmpdir(), "mutation-workflow-"));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, "bin"));
    for (const command of ["node", "gh"]) {
      writeFileSync(join(dir, "bin", command), `#!/bin/bash\n${tool}`);
      chmodSync(join(dir, "bin", command), 0o755);
    }
    for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
    const git = (...args: string[]) =>
      execFileSync("git", ["-c", "user.email=t@example.com", "-c", "user.name=t", ...args], { cwd: dir });
    git("init", "-q", "repo");
    git("-C", "repo", "commit", "-q", "--allow-empty", "-m", "base");
    git("-C", "repo", "commit", "-q", "--allow-empty", "-m", "change");
    const run = spawnSync("bash", ["-e", "-c", script], {
      cwd: dir,
      env: {
        ...inheritedEnv(),
        PATH: `${join(dir, "bin")}:${process.env.PATH}`,
        GITHUB_STEP_SUMMARY: join(dir, "summary.md"),
        GITHUB_OUTPUT: join(dir, "output"),
        ...env,
      },
      encoding: "utf8",
    });
    const base = git("-C", "repo", "rev-parse", "HEAD^1").toString().trim();
    return {
      base,
      status: run.status,
      said: run.stdout + run.stderr,
      read: (file: string) => readFileSync(join(dir, file), "utf8"),
    };
  };
}

test("the mutation workflow breaks each chosen target in exactly one shard and is red when a pull request's target stays green or leaves no result", (t) => {
  const shard = stepRunner(
    t,
    "shard",
    "Break the code at each target and expect the named tests to turn red",
    'while [ $# -gt 0 ]; do case "$1" in --only-keys) cp "$2" taken ;; --result-json) [ "$LOSE" = all ] || jq -Rn --arg lose "$LOSE" "{results: ([inputs | select(. != \\$lose) | {(.): 0}] | add)}" taken > "$2" ;; esac; shift; done\nexit "$TOOL_RC"\n',
  );
  const keys = Array.from({ length: 7 }, (_, at) => `target-${at}`);
  const env = { SHARDS: "3", EVENT: "pull_request", TOOL_RC: "0", LOSE: "" };
  const files = { "keys.txt": `${keys.join("\n")}\n` };

  const taken = ["0", "1", "2"].map((SHARD) => {
    const run = shard({ ...env, SHARD }, files);
    assert.equal(run.status, 0, run.said);
    return run.read("taken").trim().split("\n");
  });
  assert.deepEqual(taken.flat(), keys);
  assert.ok(taken.every((names) => names.length >= 2));

  assert.equal(shard({ ...env, SHARD: "0", TOOL_RC: "1" }, files).status, 1, "a target that stayed green");
  assert.equal(shard({ ...env, SHARD: "0", LOSE: "all" }, files).status, 1, "no result file");
  assert.equal(shard({ ...env, SHARD: "0", LOSE: "target-2" }, files).status, 1, "one result missing");
  assert.equal(shard({ ...env, EVENT: "workflow_dispatch", SHARD: "0", TOOL_RC: "1" }, files).status, 0, "by hand");
});

test("a pull request asks for the targets changed since the commit it is merged onto, eighty to a shard", (t) => {
  const pick = stepRunner(
    t,
    "pick",
    "Choose the targets and split them into shards of about eighty",
    'printf "%s\\n" "$@" > asked\nwhile [ $# -gt 0 ]; do [ "$1" = --out ] && head -n "$COUNT" many > "$2"; shift; done\nexit 0\n',
  );
  const many = { many: "target\n".repeat(161) };
  const run = pick({ EVENT: "pull_request", COUNT: "161" }, many);
  assert.equal(run.status, 0, run.said);
  const asked = run.read("asked").trim().split("\n");
  assert.ok(asked.includes("--changed-only"), run.said);
  assert.equal(asked[asked.indexOf("--since") + 1], run.base);
  assert.equal(run.read("output").trim(), "shards=[0,1,2]");
  assert.equal(pick({ EVENT: "pull_request", COUNT: "0" }, { many: "" }).read("output").trim(), "shards=[]");
});

test("a scheduled start compares with the newest whole run on this repository's main branch and splits every target only when a whole run is due", (t) => {
  const pick = stepRunner(
    t,
    "pick",
    "Choose the targets and split them into shards of about eighty",
    'if [ "${0##*/}" = gh ]; then if [ "$1" = api ]; then cat page-1; if [ "$2" = --paginate ]; then cat page-2; fi; else echo "$3" > downloaded; fi; exit; fi\nprintf "%s\\n" "$@" > asked\necho "mode=$MODE" >> "$GITHUB_OUTPUT"\nwhile [ $# -gt 0 ]; do [ "$1" = --out ] && cp many "$2"; shift; done\nexit 0\n',
  );
  const kept = (id: number, head_branch = "main", head_repository_id = 1, expired = false) => ({
    expired,
    workflow_run: { id, head_branch, head_repository_id, repository_id: 1 },
  });
  const files = (first: object[], second: object[] = []) => ({
    many: "target\n".repeat(161),
    "page-1": JSON.stringify({ artifacts: first }),
    "page-2": JSON.stringify({ artifacts: second }),
  });
  const env = { EVENT: "schedule", GITHUB_REPOSITORY: "o/r", MODE: "full" };

  const due = pick(
    env,
    files([kept(3), kept(4), kept(6, "topic"), kept(7, "main", 2), kept(8, "main", 1, true)], [kept(5)]),
  );
  assert.equal(due.status, 0, due.said);
  assert.equal(due.read("downloaded").trim(), "5");
  assert.match(due.read("asked"), /^--results\n.*\/kept\/mutation_results\.json$/m);
  assert.match(due.read("output"), /^shards=\[0,1,2\]$/m);

  const first = pick(env, files([]));
  assert.equal(first.status, 0, first.said);
  assert.ok(!first.read("asked").includes("--results"));
  for (const MODE of ["partial", "none"])
    assert.match(pick({ ...env, MODE }, files([kept(5)])).read("output"), /^shards=\[\]$/m);
});
