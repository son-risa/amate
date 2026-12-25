import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { inheritedEnv } from "./fixture.ts";

const REPO = fileURLToPath(new URL("../../../../", import.meta.url));
const LINKS = "deploy/layers/amate/six-lists/links";
const NAMED = "deploy/layers/amate/test/push-device-audit.test.ts";
const SKIPPED = "registering an iPhone for push writes one audit row";
const RENAMED = "a refused registration writes no audit row";

const node = (...args: string[]) =>
  spawnSync(process.execPath, args, {
    cwd: REPO,
    env: inheritedEnv(),
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });

test("the ledger passes req-tools' drift check through the converter, and a test it names fails the check once skipped or renamed", () => {
  const dir = mkdtempSync(join(tmpdir(), "drift-input-"));
  const check = (...replaced: string[]) => {
    const converted = node(`${LINKS}/drift-input.ts`, ...replaced);
    assert.equal(converted.status, 0, converted.stderr);
    return node(
      ".generated/req-tools/drift.ts",
      ...["--config", `${LINKS}/drift.json`, "--root", ".", "--ledger", ".generated/drift-input"],
      ...["--new-out", join(dir, "unbound.md")],
    );
  };
  try {
    const source = readFileSync(join(REPO, NAMED), "utf8");
    const changed = source
      .replace(`test("${SKIPPED}`, `test.skip("${SKIPPED}`)
      .replace(`test("${RENAMED}`, 'test("new name');
    const copy = join(dir, "changed.test.ts");
    writeFileSync(copy, changed);
    const red = check(NAMED, copy);
    assert.equal(red.status, 1, red.stdout + red.stderr);
    const drifted = red.stdout.split("\n").filter((line) => line.includes(NAMED));
    assert.equal(drifted.length, 2, red.stdout);
    assert.ok(
      drifted.some((line) => line.includes("で回っていない") && line.includes(SKIPPED)),
      red.stdout,
    );
    assert.ok(
      drifted.some((line) => line.includes("の一覧に無い") && line.includes(RENAMED)),
      red.stdout,
    );

    const clean = check();
    assert.equal(clean.status, 0, clean.stdout + clean.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
