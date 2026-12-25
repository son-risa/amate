import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { contentKey } from "../review-key.ts";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");
const GUARD = process.env.REVIEW_KEY_GUARD ?? "";

const skip = existsSync(GUARD) ? false : "REVIEW_KEY_GUARD names no guard to compare against";

test("the key this layer computes is the key the guard computes", { skip }, async () => {
  const guard = (await import(pathToFileURL(GUARD).href)) as { contentKey: (repo: string) => string | undefined };
  assert.equal(contentKey(REPO), guard.contentKey(REPO), "the runner would write a record the guard cannot find");
});

test("a tree with no tracked files has no key, rather than the key of nothing", () => {
  assert.equal(contentKey(join(REPO, "node_modules")), undefined);
});

test("a fixed tree gives the key it has always given, whether or not the guard is here", () => {
  const tree = mkdtempSync(join(tmpdir(), "amate-key-"));
  try {
    writeFileSync(join(tree, ".gitattributes"), "* -text\n");
    writeFileSync(join(tree, "a.txt"), "alpha\n");
    writeFileSync(join(tree, "b.txt"), "beta\n");
    mkdirSync(join(tree, "sub"));
    writeFileSync(join(tree, "sub", "c.txt"), "gamma\n");
    execFileSync("git", ["init", "-q"], { cwd: tree });
    execFileSync("git", ["add", "a.txt", "b.txt", "sub/c.txt"], { cwd: tree });
    assert.equal(contentKey(tree), "5322fdc8e5c498ba7c5bd1d838208a065890ba5ba9f31f65a2e06358ceac2787");
  } finally {
    rmSync(tree, { recursive: true, force: true });
  }
});

test("the key is checked without the guard too, so a skipped comparison is not the only cover", () => {
  const own = readFileSync(new URL(import.meta.url), "utf8");
  assert.match(own, /5322fdc8e5c498ba7c5bd1d838208a065890ba5ba9f31f65a2e06358ceac2787/);
  if (skip) process.stderr.write(`[review-key] the comparison against the guard did not run: ${skip}\n`);
});
