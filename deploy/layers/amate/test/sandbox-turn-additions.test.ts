import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "./route-tables.ts";

const SANDBOXES = "src/core/orchestrator/sandboxes.ts";

const CARRIED: [string, RegExp, string][] = [
  ["QM_SCOPE の注入", /QM_SCOPE:\s*scopeId/, "the sandbox learns which context it runs for"],
  ["QM_ACTOR の注入", /QM_ACTOR:\s*actor\.id/, "the sandbox learns who the turn acts as"],
  ["QM_RUN_ID の注入", /QM_RUN_ID:\s*input\.runId/, "a run can be traced from inside the sandbox"],
  [
    "使い捨ての箱にも身元",
    /scratch: \{ key: scratchKey\(\) \}[^;]*;\n\s*slot\.handles\.push\(handle\);\n\s*stampRunIdentity\([\w.]+, handle\);/,
    "a command run on the disposable box is traced to its run like one on the scoped box",
  ],
  ["供給ログの書き出し", /writeSkillUsage\(/, "the usage reader skill receives the lines it reads"],
  [
    "供給ログの読み手の検査",
    /SKILL_USAGE_READER/,
    "the usage log is written only when the skill that reads it was supplied",
  ],
];

test("the sandbox turn still carries what this fork added to it", () => {
  const source = readFileSync(join(REPO, SANDBOXES), "utf8");
  const gone = CARRIED.filter(([, pattern]) => !pattern.test(source)).map(([name, , why]) => `${name} — ${why}`);
  assert.deepEqual(
    gone,
    [],
    `${SANDBOXES} no longer carries something this fork added. Upstream restructures this file often — it moved credential preparation into its own function in one sync — and a fork line dropped during a merge leaves no failure behind: the turn still runs, and only the thing that reads the missing value notices, much later. Carry the line onto the new shape, or drop its row here in the same commit and say why`,
  );
});
