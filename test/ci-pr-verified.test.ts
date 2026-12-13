import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const SCRIPT = new URL("../scripts/ci-pr-verified.sh", import.meta.url).pathname;
const THIS_SUITE = "300";
const ACTIONS = "15368";
const REQUIRED = ["Lint", "Core"];

type Row = [name: string, status: string, conclusion: string, suite: string, app: string, startedAt: string];

function verify(rows: Row[], required: string[] = REQUIRED): { verdict: string; why: string } {
  const r = spawnSync("bash", [SCRIPT, THIS_SUITE, ACTIONS, ...required], {
    input: rows.map((row) => row.join("\t")).join("\n") + "\n",
    encoding: "utf8",
  });
  assert.equal(r.status, 0, r.stderr);
  return { verdict: r.stdout.trim(), why: r.stderr };
}

const ok = (name: string, suite: string, at: string): Row => [name, "completed", "success", suite, ACTIONS, at];

test("every required check succeeded in another run, so the push run may skip", () => {
  assert.equal(
    verify([ok("Lint", "100", "2026-09-29T01:00:00Z"), ok("Core", "100", "2026-09-29T01:05:00Z")]).verdict,
    "true",
  );
});

test("a newer failure outweighs an older success, as the branch protection reads it", () => {
  const { verdict, why } = verify([
    ok("Lint", "100", "2026-09-29T01:00:00Z"),
    ok("Core", "100", "2026-09-29T01:05:00Z"),
    ["Core", "completed", "failure", "200", ACTIONS, "2026-09-29T02:00:00Z"],
  ]);
  assert.equal(verdict, "false");
  assert.match(why, /Core: newest run outside this one is completed\/failure/);
});

test("a draft's older cancelled or skipped run does not hide the newer success", () => {
  assert.equal(
    verify([
      ["Lint", "completed", "cancelled", "50", ACTIONS, "2026-09-29T00:30:00Z"],
      ["Core", "completed", "skipped", "50", ACTIONS, "2026-09-29T00:30:00Z"],
      ok("Lint", "100", "2026-09-29T01:00:00Z"),
      ok("Core", "100", "2026-09-29T01:05:00Z"),
    ]).verdict,
    "true",
  );
});

test("an earlier push run that itself skipped is not a success, so everything runs", () => {
  assert.equal(
    verify([
      ok("Lint", "100", "2026-09-29T01:00:00Z"),
      ok("Core", "100", "2026-09-29T01:05:00Z"),
      ["Core", "completed", "skipped", "250", ACTIONS, "2026-09-29T01:30:00Z"],
    ]).verdict,
    "false",
  );
});

test("a run still queued or in progress elsewhere counts as not yet a success", () => {
  assert.equal(
    verify([
      ok("Lint", "100", "2026-09-29T01:00:00Z"),
      ok("Core", "100", "2026-09-29T01:05:00Z"),
      ["Core", "queued", "", "200", ACTIONS, "9999"],
    ]).verdict,
    "false",
  );
  assert.equal(
    verify([
      ok("Lint", "100", "2026-09-29T01:00:00Z"),
      ok("Core", "100", "2026-09-29T01:05:00Z"),
      ["Lint", "in_progress", "", "200", ACTIONS, "2026-09-29T02:00:00Z"],
    ]).verdict,
    "false",
  );
});

test("only this run's own results, another app's check of the same name, or a missing check do not verify", () => {
  assert.equal(
    verify([ok("Lint", THIS_SUITE, "2026-09-29T01:00:00Z"), ok("Core", THIS_SUITE, "2026-09-29T01:00:00Z")]).verdict,
    "false",
  );
  assert.equal(
    verify([
      ok("Lint", "100", "2026-09-29T01:00:00Z"),
      ["Core", "completed", "success", "100", "999", "2026-09-29T01:00:00Z"],
    ]).verdict,
    "false",
  );
  const missing = verify([ok("Lint", "100", "2026-09-29T01:00:00Z")]);
  assert.equal(missing.verdict, "false");
  assert.match(missing.why, /Core: no run outside this one/);
});

test("a name with spaces and parentheses is matched whole", () => {
  assert.equal(
    verify([ok("Layer gates (amate)", "100", "2026-09-29T01:00:00Z")], ["Layer gates (amate)"]).verdict,
    "true",
  );
  assert.equal(verify([ok("Layer gates", "100", "2026-09-29T01:00:00Z")], ["Layer gates (amate)"]).verdict, "false");
});
