import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "./route-tables.ts";

function unclosedTags(source: string): number[] {
  const lines = source.split("\n");
  return lines.flatMap((line, i) =>
    /<\/[a-zA-Z][\w-]*\s+</.test(line) ||
    (/<\/[a-zA-Z][\w-]*\s*$/.test(line) && !(lines[i + 1] ?? "").trimStart().startsWith(">"))
      ? [i + 1]
      : [],
  );
}

test("the scan finds a closing tag left open across a line break", () => {
  assert.deepEqual(unclosedTags("<span>a</span\n  <fieldset ?disabled=${busy}>"), [1]);
  assert.deepEqual(unclosedTags("<span>a</span\n  ><fieldset>"), []);
  assert.deepEqual(unclosedTags("<span>a</span <fieldset>"), [1]);
  assert.deepEqual(unclosedTags("<span>a</span> <fieldset>"), []);
});

test("no template in the tree leaves a closing tag without its bracket", () => {
  const files = execFileSync("git", ["ls-files", "src", "plugins"], { cwd: REPO, encoding: "utf8" })
    .split("\n")
    .filter((file) => /\.(ts|tsx|html)$/.test(file) && !file.includes("/test/"));
  assert.ok(files.length > 500, `git ls-files found ${files.length} sources; the walk has lost them`);
  const open = files.flatMap((file) =>
    unclosedTags(readFileSync(join(REPO, file), "utf8")).map((line) => `${file}:${line}`),
  );
  assert.deepEqual(
    open,
    [],
    "a closing tag ends a line and the next line does not start with '>'. The browser reads the next tag as attributes of the closing one, so its bindings shift: the app permissions dialog showed 'false' and the Done button's handler source as text (upstream #1571)",
  );
});
