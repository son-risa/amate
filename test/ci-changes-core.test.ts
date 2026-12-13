import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

const SCRIPT = new URL("../scripts/ci-changes-core.sh", import.meta.url).pathname;

function core(files: string[]): string {
  const r = spawnSync("bash", [SCRIPT], { input: files.join("\n") + (files.length ? "\n" : ""), encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

test("a change that stays inside the organization's layer does not need the core jobs", () => {
  assert.equal(
    core([
      "deploy/layers/amate/README.md",
      "deploy/layers/amate/patches/.ledger",
      "deploy/layers/amate/sandbox/skills/myqm-ops/tests/test_gate.sh",
    ]),
    "false",
  );
});

test("a change to the ledger under .vicara/ counts with the layer, so it does not need the core jobs", () => {
  assert.equal(core([".vicara/ledger/promises.json", "deploy/layers/amate/README.md"]), "false");
  assert.equal(core([".vicara/ledger/promises.json", "src/config.ts"]), "true");
  assert.equal(core([".vicara-old/x.json"]), "true");
  assert.equal(core(["docs/.vicara/x.json"]), "true");
});

test("one file outside the layer brings the core jobs back", () => {
  assert.equal(core(["deploy/layers/amate/README.md", "src/config.ts"]), "true");
  assert.equal(core(["deploy/layers/amate/README.md", ".github/workflows/cicd.yml"]), "true");
  assert.equal(core(["docs/porter.md"]), "true");
});

test("deploy/layers/README.md is upstream's, so it is not the layer", () => {
  assert.equal(core(["deploy/layers/README.md"]), "true");
});

test("a directory that only begins like the layer's is not the layer", () => {
  assert.equal(core(["deploy/layers/amate-old/x.ts"]), "true");
  assert.equal(core(["deploy/layers/amatefoo/x.ts"]), "true");
});

test("an empty list runs everything rather than nothing", () => {
  assert.equal(core([]), "true");
});
