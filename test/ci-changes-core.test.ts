import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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

const LAYER_BLIND = new Map([
  ["test/config.test.ts", "lists only src"],
  ["test/plugin-env-readers.test.ts", "lists only plugins"],
  ["test/ci-changes-core.test.ts", "lists only test files"],
  ["test/auto-pilot-bench.test.ts", "lists only its own fixture repository"],
]);

test("a core test that lists the whole tree runs in Layer gates, or names why it cannot see the layer", () => {
  const root = new URL("..", import.meta.url).pathname;
  const workflow = readFileSync(join(root, ".github/workflows/cicd.yml"), "utf8");
  const start = workflow.indexOf("  layer-gates:");
  const next = workflow.slice(start + 1).search(/\n {2}[a-z0-9-]+:\n/);
  const layerGates = next === -1 ? workflow.slice(start) : workflow.slice(start, start + 1 + next);
  const listed = execFileSync("git", ["ls-files", "test/*.test.ts", "plugins/*/test/*.test.ts", "cli/test/*.test.ts"], {
    cwd: root,
    encoding: "utf8",
  })
    .split("\n")
    .filter(Boolean)
    .filter((file) => readFileSync(join(root, file), "utf8").includes('"ls-files"'));
  assert.ok(listed.includes("test/skills-seed.test.ts"), `the scan found ${listed.join(", ")}`);
  for (const [, pattern, file] of layerGates.matchAll(/--test-name-pattern "([^"]+)" (\S+\.test\.ts)/g)) {
    assert.ok(
      readFileSync(join(root, file!), "utf8").includes(pattern!),
      `Layer gates selects "${pattern}" in ${file}, which has no test of that name, so the step would run nothing and pass`,
    );
  }
  for (const file of listed) {
    assert.ok(
      LAYER_BLIND.has(file) || layerGates.includes(file),
      `${file} lists tracked files, and a layer-only change skips the core tests; run it in Layer gates or say why it cannot see deploy/layers/amate/`,
    );
  }
});
