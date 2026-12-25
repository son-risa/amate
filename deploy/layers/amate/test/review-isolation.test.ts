import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");

import { openThrowawayCopy, closeThrowawayCopy } from "../review-runner.ts";

test("the copy the runner opens is outside the repository, and writing in it does not reach it", () => {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).trim();
  const witness = join(REPO, "AGENTS.md");
  const before = readFileSync(witness, "utf8");
  const copy = openThrowawayCopy(head);
  try {
    assert.ok(!copy.startsWith(REPO), `the copy sits inside the repository: ${copy}`);
    assert.ok(existsSync(join(copy, "AGENTS.md")), "the copy does not carry the tree");
    assert.ok(existsSync(join(copy, "node_modules")), "the copy cannot run the gates without node_modules");
    writeFileSync(join(copy, "AGENTS.md"), "clobbered by the reviewer");
    writeFileSync(join(copy, "brand-new-file"), "x");
    assert.equal(readFileSync(witness, "utf8"), before, "the copy's write reached the repository");
    assert.equal(existsSync(join(REPO, "brand-new-file")), false);
  } finally {
    closeThrowawayCopy(copy);
  }
  assert.equal(existsSync(copy), false, "the copy outlived the run");
});

test("a copy left behind by a crash is still removed", () => {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).trim();
  const copy = openThrowawayCopy(head);
  rmSync(join(copy, ".git"), { force: true });
  closeThrowawayCopy(copy);
  assert.equal(existsSync(copy), false, "git refused to remove it and nothing fell back");
});

test("a write inside a throwaway worktree does not reach the repository", () => {
  const copy = mkdtempSync(join(tmpdir(), "amate-isolation-"));
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).trim();
  const witness = join(REPO, "AGENTS.md");
  const before = readFileSync(witness, "utf8");
  try {
    execFileSync("git", ["worktree", "add", "--detach", "--quiet", copy, head], { cwd: REPO });
    writeFileSync(join(copy, "AGENTS.md"), "clobbered by the reviewer");
    writeFileSync(join(copy, "brand-new-file"), "x");
    assert.equal(readFileSync(witness, "utf8"), before, "the copy's write reached the repository");
    assert.equal(existsSync(join(REPO, "brand-new-file")), false);
  } finally {
    try {
      execFileSync("git", ["worktree", "remove", "--force", copy], { cwd: REPO, stdio: "ignore" });
    } catch {
      rmSync(copy, { recursive: true, force: true });
    }
    assert.equal(existsSync(copy), false, "the copy outlived the run");
  }
});

const listed = (copy: string): boolean =>
  execFileSync("git", ["worktree", "list", "--porcelain"], { cwd: REPO, encoding: "utf8" })
    .split("\n")
    .includes(`worktree ${copy}`);

test("closing a copy also takes it off git's list, so runs do not pile registrations up", () => {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).trim();
  const copy = realpathSync(openThrowawayCopy(head));
  assert.ok(listed(copy), "the copy never reached git's list");
  closeThrowawayCopy(copy);
  assert.equal(listed(copy), false, "the copy is gone from disk but git still lists it");
});

test("a copy whose .git a crash destroyed also leaves git's list", () => {
  const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: REPO, encoding: "utf8" }).trim();
  const copy = realpathSync(openThrowawayCopy(head));
  assert.ok(listed(copy), "the copy never reached git's list");
  rmSync(join(copy, ".git"), { force: true });
  closeThrowawayCopy(copy);
  assert.equal(listed(copy), false, "the fallback removed the directory but not the registration");
});
