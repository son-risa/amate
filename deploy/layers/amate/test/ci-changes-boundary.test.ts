import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { inheritedEnv } from "./fixture.ts";
import { REPO } from "./route-tables.ts";

function coreChanged(pathExpr: string): string {
  const r = spawnSync(
    "bash",
    [
      "-c",
      `set -euo pipefail; source deploy/layers/amate/base.sh; printf '%s\\n' "${pathExpr}" | bash scripts/ci-changes-core.sh`,
    ],
    { cwd: REPO, encoding: "utf8", env: inheritedEnv() },
  );
  assert.equal(r.status, 0, r.stderr);
  return r.stdout.trim();
}

test("CI's change check draws the same two boundaries as base.sh", () => {
  assert.equal(coreChanged("${LAYER_DIR}x.ts"), "false");
  assert.equal(coreChanged("${VICARA_DIR}ledger/x.json"), "false");
  assert.equal(coreChanged("${LAYER_DIR%/}-x/y.ts"), "true");
  assert.equal(coreChanged("${VICARA_DIR%/}-x/y.ts"), "true");
  assert.equal(coreChanged("x${VICARA_DIR#.}y.json"), "true");
  assert.equal(coreChanged("x/${LAYER_DIR}y.ts"), "true");
  assert.equal(coreChanged("x/${VICARA_DIR}y.json"), "true");
  assert.equal(coreChanged("plugins/x.ts"), "true");
});
