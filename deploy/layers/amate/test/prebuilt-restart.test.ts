import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { definedShellFunction, inheritedEnv } from "./fixture.ts";

const LAYER = resolve(import.meta.dirname, "..");
const START_ALL = readFileSync(join(LAYER, "start-all.sh"), "utf8");
const CANARY = readFileSync(join(LAYER, "sandbox/skills/myqm-ops/scripts/canary.sh"), "utf8");

function repo(): { root: string; head: string } {
  const root = mkdtempSync(join(tmpdir(), "prebuilt-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-C", root, "-c", "user.email=t@t", "-c", "user.name=t", ...args], { encoding: "utf8" });
  git("init", "-q");
  writeFileSync(join(root, "a"), "a");
  git("add", "-A");
  git("commit", "-qm", "one");
  return { root, head: git("rev-parse", "HEAD").trim() };
}

function put(path: string, text: string): void {
  mkdirSync(resolve(path, ".."), { recursive: true });
  writeFileSync(path, text);
}

function adopt(root: string): number {
  const script = `ROOT=${JSON.stringify(root)}\ncd "$ROOT" || exit 9\nPREBUILT=".generated/prebuilt"\n${definedShellFunction(START_ALL, "adopt_prebuilt")}\nadopt_prebuilt`;
  return spawnSync("bash", ["-c", script], { encoding: "utf8", env: inheritedEnv() }).status ?? -1;
}

function live(root: string) {
  put(join(root, ".generated/connector-sdk/sdk.cjs"), "old sdk");
  put(join(root, "plugins/web-ui/dist-web/index.html"), "old web");
}

function prebuilt(root: string, builtFrom: string, parts: { sdk?: boolean; web?: boolean } = {}) {
  if (parts.sdk !== false) put(join(root, ".generated/prebuilt/connector-sdk/sdk.cjs"), "new sdk");
  if (parts.web !== false) put(join(root, ".generated/prebuilt/dist-web/index.html"), "new web");
  put(join(root, ".generated/prebuilt/built-from"), `${builtFrom}\n`);
}

test("a restart takes the bundle built before it when it was built from the commit now checked out", () => {
  const { root, head } = repo();
  live(root);
  prebuilt(root, head);
  assert.equal(adopt(root), 0);
  assert.equal(readFileSync(join(root, ".generated/connector-sdk/sdk.cjs"), "utf8"), "new sdk");
  assert.equal(readFileSync(join(root, "plugins/web-ui/dist-web/index.html"), "utf8"), "new web");
  assert.equal(existsSync(join(root, ".generated/prebuilt")), false);
});

test("a bundle built from another commit is thrown away and the live build is left for the restart to redo", () => {
  const { root } = repo();
  live(root);
  prebuilt(root, "0".repeat(40));
  assert.equal(adopt(root), 1);
  assert.equal(readFileSync(join(root, ".generated/connector-sdk/sdk.cjs"), "utf8"), "old sdk");
  assert.equal(readFileSync(join(root, "plugins/web-ui/dist-web/index.html"), "utf8"), "old web");
  assert.equal(existsSync(join(root, ".generated/prebuilt")), false);
});

test("half a bundle is not adopted, and nothing is adopted when none was built", () => {
  const { root, head } = repo();
  live(root);
  prebuilt(root, head, { web: false });
  assert.equal(adopt(root), 1);
  assert.equal(readFileSync(join(root, ".generated/connector-sdk/sdk.cjs"), "utf8"), "old sdk");
  assert.equal(adopt(root), 1);
  assert.equal(readFileSync(join(root, "plugins/web-ui/dist-web/index.html"), "utf8"), "old web");
});

test("start_all skips the npm prestart and the web-ui build only when it adopted a bundle", () => {
  const boot = definedShellFunction(START_ALL, "start_all");
  const stops = boot.indexOf("\n  stop\n");
  const adopts = boot.indexOf("if adopt_prebuilt; then");
  assert.ok(stops !== -1 && adopts > stops, "the bundle is adopted after the old processes are stopped");
  assert.match(boot, /core_start=\(npm start\)/);
  assert.match(boot, /core_start=\(node --env-file-if-exists=\.env src\/index\.ts\)/);
  assert.match(boot, /"\$\{core_start\[@\]\}" > "\$\{LOGDIR\}\/core\.log"/);
  const builds = boot.search(/if \[ "\$prebuilt" = 0 \]; then\n[^\n]*\n\s*if ! \(cd plugins\/web-ui && npm run build /);
  const launches = boot.indexOf('"${core_start[@]}"');
  assert.ok(builds !== -1, "the bundle build is not the one step an adopted bundle skips");
  assert.ok(launches > builds, "core reads the bundle when its front door starts, so the bundle is built first");
});

function stage(dir: string, gate: string, prebuiltRef: string, ref: string): number {
  const script = [
    `DIR=${JSON.stringify(dir)}`,
    `GATE_TREE=${JSON.stringify(gate)}`,
    `PREBUILT_REF=${JSON.stringify(prebuiltRef)}`,
    "say() { :; }",
    definedShellFunction(CANARY, "stage_prebuilt"),
    `stage_prebuilt ${JSON.stringify(ref)}`,
  ].join("\n");
  return spawnSync("bash", ["-c", script], { encoding: "utf8", env: inheritedEnv() }).status ?? -1;
}

test("canary hands the live tree what the gate tree built, stamped with the commit it built", () => {
  const { root, head } = repo();
  live(root);
  const gate = mkdtempSync(join(tmpdir(), "gate-"));
  put(join(gate, ".generated/connector-sdk/sdk.cjs"), "gate sdk");
  put(join(gate, "plugins/web-ui/dist-web/index.html"), "gate web");
  assert.equal(stage(root, gate, head, "HEAD"), 0);
  assert.equal(readFileSync(join(root, ".generated/prebuilt/built-from"), "utf8").trim(), head);
  assert.equal(readFileSync(join(root, ".generated/prebuilt/connector-sdk/sdk.cjs"), "utf8"), "gate sdk");
  assert.equal(readFileSync(join(root, ".generated/prebuilt/dist-web/index.html"), "utf8"), "gate web");
  assert.equal(adopt(root), 0, "what canary staged is what start_all adopts");
  assert.equal(readFileSync(join(root, "plugins/web-ui/dist-web/index.html"), "utf8"), "gate web");
});

test("canary stages nothing when the gate tree built a different commit or built nothing", () => {
  const { root, head } = repo();
  const gate = mkdtempSync(join(tmpdir(), "gate-"));
  put(join(gate, ".generated/connector-sdk/sdk.cjs"), "gate sdk");
  put(join(gate, "plugins/web-ui/dist-web/index.html"), "gate web");
  assert.equal(stage(root, gate, "0".repeat(40), "HEAD"), 0);
  assert.equal(existsSync(join(root, ".generated/prebuilt")), false);
  assert.equal(stage(root, gate, "", "HEAD"), 0);
  assert.equal(existsSync(join(root, ".generated/prebuilt")), false);
  assert.ok(head);
});

test("canary builds before the restart and stages right before launchd restarts the stack", () => {
  const swap = definedShellFunction(CANARY, "swap_to");
  const staged = swap.indexOf('stage_prebuilt "$ref"');
  const kicked = swap.indexOf('restart="$(restart_command)"');
  assert.ok(staged !== -1 && kicked > staged, "stage_prebuilt runs before the restart");
  const built = CANARY.indexOf('prebuild_in_gate "$TARGET"');
  const swapped = CANARY.indexOf('swap_to "$TARGET"; swap_rc=$?');
  assert.ok(built !== -1 && swapped > built, "the gate tree builds before the live tree is swapped");
});
