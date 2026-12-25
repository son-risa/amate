import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { card, redRowsIn } from "../cut-card.ts";
import type { Ledger } from "../requirements.ts";
import { inheritedEnv } from "./fixture.ts";

test("a red test becomes one row, and its card carries the promise, the upstream change and the lost mutation target", (t) => {
  const repo = realpathSync(mkdtempSync(join(tmpdir(), "cut-card-")));
  t.after(() => rmSync(repo, { recursive: true, force: true }));
  const env = inheritedEnv();
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t", ...args], { cwd: repo, env });
  const commit = (text: string, subject: string) => {
    writeFileSync(join(repo, "gate.ts"), text);
    git("add", "gate.ts");
    git("commit", "-qm", subject);
  };
  git("init", "-q");
  commit("allow(owner)\n", "first");
  commit("allow(anyone)\n", "Open the gate");
  writeFileSync(
    join(repo, "gate.test.ts"),
    `import assert from "node:assert"; import { describe, it } from "node:test";
describe("gate", () => { it("holds", () => {}); it("refuses a guest", () => assert.fail("guest came in\\nsee renderError()")); });`,
  );
  writeFileSync(join(repo, "load.test.ts"), 'import { gone } from "node:path"; gone();');
  mkdirSync(join(repo, "logs"));
  const reporter = fileURLToPath(new URL("../red-rows.ts", import.meta.url));
  const args = [
    "--test",
    `--test-reporter=${reporter}`,
    "--test-reporter-destination=logs/a.red",
    "gate.test.ts",
    "load.test.ts",
  ];
  assert.equal(spawnSync(process.execPath, args, { cwd: repo, env }).status, 1);

  const cli = fileURLToPath(new URL("../cut-card.ts", import.meta.url));
  const list = spawnSync(process.execPath, [cli, join(repo, "logs")], { env, encoding: "utf8" }).stdout;
  assert.match(list, /load\.test\.ts\t.*does not provide an export named 'gone'/);
  assert.match(list, /refuses a guest\tguest came in\n/);
  for (const range of ["HEAD~1...HEAD", "HEAD~1.."])
    assert.equal(spawnSync(process.execPath, [cli, join(repo, "logs"), "1", range], { env }).status, 2, range);
  const row = redRowsIn(join(repo, "logs"), repo).find((red) => red.file === "gate.test.ts");
  const red = {
    file: "gate.test.ts",
    name: "refuses a guest",
    message: "guest came in\nsee renderError()",
    assertion: true,
  };
  assert.deepEqual(row, red);
  const target = { id: "m1", file: "gate.ts", find: "allow(owner)", expect_red: ["TST-1"] };
  const ledger = {
    promises: { "PRM-1": { name: "A guest is refused" } },
    tests: { "TST-1": { file: red.file, name: "refuses a", promises: ["PRM-1"] } },
    mutations: [target, { ...target, id: "m2", find: "allow(anyone)" }],
  } as unknown as Ledger;
  commit("allow(anyone)\nours()\n", "Keep ours");
  const text = card(row!, "HEAD~2..HEAD~1", ["./gate.ts", "gaet.ts"], ledger, repo);
  for (const part of [
    red.message,
    "- PRM-1: A guest is refused",
    "Open the gate",
    "-allow(owner)\n+allow(anyone)",
    "+ours()",
    "neither this tree nor the new upstream has this path",
    '"id": "m1"',
  ])
    assert.ok(text.includes(part), `${part}\n---\n${text}`);
  assert.ok(!text.includes('"id": "m2"'), "a target whose text is still there is not on the card");
});
