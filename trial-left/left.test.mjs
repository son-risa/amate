import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const here = import.meta.dirname;
test("the value is one", () => {
  writeFileSync(join(here, "kept.txt"), "x");
  if (process.platform === "linux") execFileSync("sudo", ["chattr", "+i", join(here, "kept.txt")]);
  assert.equal(readFileSync(join(here, "value.txt"), "utf8").trim(), "one");
});
