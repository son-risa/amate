import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FLUSH_MS } from "../../../../plugins/chassis/src/error-reporting.ts";
import { CONFIG_DEFAULTS } from "../../../../src/config.ts";
import { SHUTDOWN_RELEASE_MS } from "../../../../src/runs/worker.ts";
import { definedShellFunction, inheritedEnv, shellAssignment } from "./fixture.ts";

const LAYER = join(import.meta.dirname, "..");
const START_ALL = readFileSync(join(LAYER, "start-all.sh"), "utf8");

function declared(name: string): number {
  return Number(shellAssignment(START_ALL, name).split("=")[1]);
}

function sandbox() {
  const home = mkdtempSync(join(tmpdir(), "slots-"));
  const tree = (name: string): string => {
    const root = join(home, name);
    mkdirSync(join(root, "deploy", "layers", "amate"), { recursive: true });
    copyFileSync(join(LAYER, "start-all.sh"), join(root, "deploy", "layers", "amate", "start-all.sh"));
    copyFileSync(join(LAYER, "front.ts"), join(root, "deploy", "layers", "amate", "front.ts"));
    return root;
  };
  const bin = join(home, "bin");
  mkdirSync(bin);
  writeFileSync(
    join(bin, "launchctl"),
    [
      "#!/bin/bash",
      `printf '%s\\n' "$*" >> "${home}/launchctl.log"`,
      `mkdir -p "${home}/loaded"`,
      'case "$1" in',
      `  bootstrap) touch "${home}/loaded/$(basename "$3" .plist)" ;;`,
      `  bootout) rm -f "${home}/loaded/\${2##*/}" ;;`,
      `  print) [ -f "${home}/loaded/\${2##*/}" ] || exit 1 ;;`,
      "esac",
      "exit 0",
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "launchctl"), 0o755);
  writeFileSync(
    join(bin, "plutil"),
    [
      "#!/bin/bash",
      '[ "$1" = -lint ] || exit 2',
      'exec python3 -c "import plistlib, sys; plistlib.load(open(sys.argv[1], \'rb\'))" "$2"',
      "",
    ].join("\n"),
  );
  chmodSync(join(bin, "plutil"), 0o755);
  writeFileSync(join(bin, "uname"), "#!/bin/sh\necho Darwin\n", { mode: 0o755 });
  const data = join(home, "data");
  mkdirSync(data);
  mkdirSync(join(home, "Library", "LaunchAgents"), { recursive: true });
  const run = (root: string, args: string[], env: Record<string, string> = {}) => {
    const out = spawnSync("bash", [join(root, "deploy", "layers", "amate", "start-all.sh"), ...args], {
      encoding: "utf8",
      env: {
        ...inheritedEnv(),
        HOME: home,
        TMPDIR: home,
        XDG_STATE_HOME: join(home, "state"),
        RATCHET_STATE_DIR: join(home, "state", "ratchet"),
        PATH: `${bin}:${process.env.PATH}`,
        ...env,
      },
    });
    return { code: out.status, out: `${out.stdout}${out.stderr}`.trim() };
  };
  const plists = (): string[] => readdirSync(join(home, "Library", "LaunchAgents"));
  return { home, tree, run, data, plists, done: () => rmSync(home, { recursive: true, force: true }) };
}

test("without a slot core keeps production's API port and serves the public front door on the port cloudflared reaches", () => {
  const box = sandbox();
  try {
    const root = box.tree("amate");
    const ports = ["core", "public"].map((name) => box.run(root, ["port", name]).out);
    assert.deepEqual(ports, ["8080", "8082"]);
    assert.equal(box.run(root, ["deployment"]).out, "");
    assert.equal(box.run(root, ["front-port"]).out, "8082");
  } finally {
    box.done();
  }
});

test("slot a and slot b never share a port, neither takes the front door, and only install reads MYQM_SLOT", () => {
  const box = sandbox();
  try {
    const a = box.tree("amate");
    const b = box.tree("amate-b");
    assert.equal(box.run(a, ["install"], { MYQM_SLOT: "a", MYQM_DATA_DIR: box.data }).code, 0);
    assert.equal(box.run(b, ["install"], { MYQM_SLOT: "b", MYQM_DATA_DIR: box.data }).code, 0);
    const of = (root: string) => ["core", "public"].map((name) => box.run(root, ["port", name]).out);
    assert.deepEqual(of(a), ["8080", "8083"]);
    assert.deepEqual(of(b), ["8180", "8183"]);
    assert.equal(box.run(b, ["front-port"]).out, "8082");
    assert.equal(box.run(b, ["deployment"]).out, "core:slot-b");
    assert.equal(
      box.run(b, ["port", "core"], { MYQM_SLOT: "a" }).out,
      "8180",
      "a command other than install read MYQM_SLOT",
    );
    const plain = box.tree("plain");
    assert.equal(
      box.run(plain, ["port", "public"], { MYQM_SLOT: "b" }).out,
      "8082",
      "a tree without a slot took one from the shell",
    );
    assert.equal(box.run(plain, ["install"], { MYQM_SLOT: "c" }).code, 2);
  } finally {
    box.done();
  }
});

test("core of a slot is told both its ports, the shared data and a deployment id of its own start, and core without a slot only its ports", () => {
  const script = [
    "set -uo pipefail",
    "SLOT=b; DATA_DIR_OF_SLOT=/shared/data",
    shellAssignment(START_ALL, "APP_ROLE"),
    ...["port_of", "core_env", "deployment_of"].map((name) => definedShellFunction(START_ALL, name)),
    'printf "pinned|%s\\n" "$(core_env 1700000000)"',
    'printf "fresh|%s\\n" "$(core_env)"',
    'SLOT=""; printf "production|%s\\n" "$(core_env)"',
  ].join("\n");
  const out = spawnSync("bash", ["-c", script], { encoding: "utf8", env: inheritedEnv() }).stdout.trim().split("\n");
  assert.equal(
    out[0],
    "pinned|PORT=8180 PUBLIC_PORT=8183 PGOPTIONS=-crole=qm_app BACKGROUND_DEPLOYMENT_ID=core:slot-b:1700000000 DATA_DIR=/shared/data",
  );
  assert.match(
    out[1]!,
    /^fresh\|PORT=8180 PUBLIC_PORT=8183 PGOPTIONS=-crole=qm_app BACKGROUND_DEPLOYMENT_ID=core:slot-b:(\d{10}) DATA_DIR=\/shared\/data$/,
  );
  const started = Number(/:(\d{10}) /.exec(out[1]!)?.[1]);
  assert.ok(
    Math.abs(started - Date.now() / 1000) < 60,
    `a slot restarted within the drain's hour must outrank the build it replaces, so its id carries this start: ${out[1]}`,
  );
  assert.equal(out[2], "production|PORT=8080 PUBLIC_PORT=8082 PGOPTIONS=-crole=qm_app");
});

test("a slot is not installed without one data directory both slots share", () => {
  const box = sandbox();
  try {
    const root = box.tree("amate");
    for (const data of [undefined, "relative/data", join(box.home, "missing"), `${box.data} two`]) {
      const env: Record<string, string> = { MYQM_SLOT: "a" };
      if (data !== undefined) env.MYQM_DATA_DIR = data;
      const run = box.run(root, ["install"], env);
      assert.notEqual(run.code, 0, `installed slot a with DATA_DIR ${data}`);
      assert.match(run.out, /DATA_DIR が絶対の道の既存の dir でありません/);
    }
    assert.deepEqual(box.plists(), []);
  } finally {
    box.done();
  }
});

test("the launcher waits for core's own forced exit before it kills it", () => {
  const forcedExitMs = CONFIG_DEFAULTS.shutdownDrainMs + SHUTDOWN_RELEASE_MS + SHUTDOWN_RELEASE_MS + FLUSH_MS;
  assert.ok(
    declared("REAP_BUDGET_SECONDS") * 1000 > forcedExitMs,
    `start-all.sh kills core after ${declared("REAP_BUDGET_SECONDS")} s, but core may still be draining, handing back runs and flushing until ${forcedExitMs / 1000} s`,
  );
});

test("installing a slot records it in the tree, waits longer than core drains, and leaves the watcher to the front", () => {
  const box = sandbox();
  try {
    const root = box.tree("amate");
    const run = box.run(root, ["install"], { MYQM_SLOT: "a", MYQM_DATA_DIR: box.data });
    assert.equal(run.code, 0, run.out);
    assert.equal(readFileSync(join(root, ".generated", "slot"), "utf8"), `a\n${box.data}\n`);
    assert.equal(box.run(root, ["port", "public"]).out, "8083", "the recorded slot is not read back");
    const agents = box.plists();
    assert.equal(agents.length, 1, agents.join(" "));
    assert.ok(!agents[0]!.includes("canary"));
    const plist = readFileSync(join(box.home, "Library", "LaunchAgents", agents[0]!), "utf8");
    const exit = Number(/<key>ExitTimeOut<\/key><integer>(\d+)<\/integer>/.exec(plist)?.[1]);
    const slotStop = 5 + declared("REAP_BUDGET_SECONDS") + declared("REAP_KILL_SECONDS");
    assert.ok(
      exit >= slotStop,
      `launchd may SIGKILL the job ${exit} s after SIGTERM, before supervise's sleep, core's drain and the kill (${slotStop} s) end`,
    );
    assert.equal(box.run(root, ["install"], { MYQM_SLOT: "none" }).code, 0);
    assert.ok(!existsSync(join(root, ".generated", "slot")), "MYQM_SLOT=none left the tree a slot");
    assert.equal(box.run(root, ["port", "public"]).out, "8082");
  } finally {
    box.done();
  }
});

test("stopping a slot disables its job so a login does not start the idle side, leaves the shared watcher alone, and starting it enables the job first", async () => {
  const box = sandbox();
  try {
    const root = box.tree("amate");
    assert.equal(box.run(root, ["install"], { MYQM_SLOT: "b", MYQM_DATA_DIR: box.data }).code, 0);
    const label = box.run(root, ["label"]).out;
    writeFileSync(join(box.home, "launchctl.log"), "");
    const down = box.run(root, ["down"]);
    assert.equal(down.code, 0, down.out);
    const afterDown = readFileSync(join(box.home, "launchctl.log"), "utf8");
    assert.match(afterDown, new RegExp(`^disable gui/\\d+/${label}$`, "m"), afterDown);
    assert.doesNotMatch(afterDown, /^bootout .*myqm-canary/m, "a slot's down stopped the watcher both slots share");
    writeFileSync(join(box.home, "launchctl.log"), "");
    const up = spawn("bash", [join(root, "deploy", "layers", "amate", "start-all.sh"), "up"], {
      env: {
        ...inheritedEnv(),
        HOME: box.home,
        TMPDIR: box.home,
        XDG_STATE_HOME: join(box.home, "state"),
        PATH: `${join(box.home, "bin")}:${process.env.PATH}`,
      },
      detached: true,
      stdio: "ignore",
    });
    const began = Date.now();
    while (!readFileSync(join(box.home, "launchctl.log"), "utf8").includes("bootstrap") && Date.now() - began < 10_000)
      await new Promise((done) => setTimeout(done, 100));
    process.kill(-(up.pid ?? 0), "SIGKILL");
    const lines = readFileSync(join(box.home, "launchctl.log"), "utf8").split("\n");
    const enable = lines.findIndex((line) => line.startsWith("enable ") && line.endsWith(label));
    const bootstrap = lines.findIndex((line) => line.startsWith("bootstrap "));
    assert.ok(enable !== -1 && bootstrap !== -1 && enable < bootstrap, lines.join("\n"));
  } finally {
    box.done();
  }
});

test("the front door points by an atomic rename and refuses anything but a port", () => {
  const box = sandbox();
  try {
    const root = box.tree("amate");
    assert.equal(box.run(root, ["front-point", "8183"]).code, 0);
    assert.equal(box.run(root, ["front-target"]).out, "8183");
    assert.equal(box.run(root, ["front-point", "8183; rm -rf /"]).code, 1);
    for (const port of ["0", "00", "65536", "99999", "123456"])
      assert.equal(box.run(root, ["front-point", port]).code, 1, `front-point took ${port}`);
    assert.equal(box.run(root, ["front-point", "65535"]).code, 0);
    assert.equal(box.run(root, ["front-point", "8183"]).code, 0);
    assert.equal(box.run(root, ["front-target"]).out, "8183");
  } finally {
    box.done();
  }
});

test("install-front needs two installed slots and a target, then runs the relay and the one watcher for both", () => {
  const box = sandbox();
  try {
    const a = box.tree("amate");
    const b = box.tree("amate-b");
    const dirs = `${a} ${b}`;
    assert.equal(box.run(a, ["install-front"], { MYQM_SLOT_DIRS: dirs }).code, 1);
    box.run(a, ["install"], { MYQM_SLOT: "a", MYQM_DATA_DIR: box.data });
    box.run(b, ["install"], { MYQM_SLOT: "b", MYQM_DATA_DIR: box.data });
    const untargeted = box.run(a, ["install-front"], { MYQM_SLOT_DIRS: dirs });
    assert.equal(untargeted.code, 1);
    assert.match(untargeted.out, /front-point で先に向けてください/);
    box.run(a, ["front-point", "8083"]);
    mkdirSync(join(a, "deploy", "layers", "amate", "sandbox", "skills", "myqm-ops", "scripts"), { recursive: true });
    writeFileSync(join(a, "deploy", "layers", "amate", "sandbox", "skills", "myqm-ops", "scripts", "canary.sh"), "");
    chmodSync(join(a, "deploy", "layers", "amate", "sandbox", "skills", "myqm-ops", "scripts", "canary.sh"), 0o755);
    mkdirSync(join(box.home, "state", "ratchet"), { recursive: true });
    const gbrain = join(box.home, "gbrain");
    mkdirSync(join(gbrain, "src"), { recursive: true });
    writeFileSync(join(gbrain, "src", "cli.ts"), "");
    writeFileSync(join(box.home, "bin", "bun"), "#!/bin/bash\nexit 0\n");
    chmodSync(join(box.home, "bin", "bun"), 0o755);
    const run = box.run(a, ["install-front"], { MYQM_SLOT_DIRS: dirs, GBRAIN_ROOT: gbrain });
    assert.equal(run.code, 0, run.out);
    const front = readFileSync(join(box.home, "Library", "LaunchAgents", "co.amate.qm-front.plist"), "utf8");
    const relay = `exec node "${realpathSync(a)}/deploy/layers/amate/front.ts" 8082 "${join(box.home, "state")}/myqm-front/target" `;
    const at = front.indexOf(relay);
    assert.ok(
      at >= 0,
      `the relay is not started on 8082 with the target file, from the tree that installed it:\n${front}`,
    );
    assert.ok(
      Number(/^\d+/.exec(front.slice(at + relay.length))?.[0]) > 0,
      `the relay is not given how long to hold:\n${front}`,
    );
    const canary = readFileSync(join(box.home, "Library", "LaunchAgents", "co.amate.myqm-canary.front.plist"), "utf8");
    assert.ok(canary.includes(`<key>MYQM_SLOT_DIRS</key><string>${dirs}</string>`));
    const brain = readFileSync(join(box.home, "Library", "LaunchAgents", "co.amate.qm-gbrain.plist"), "utf8");
    assert.ok(brain.includes(`cd "${gbrain}"`) && brain.includes("--port 3131"), brain);
    assert.equal(box.run(a, ["port", "gbrain"]).out, "3131");
    const undo = Number(/<key>ExitTimeOut<\/key><integer>(\d+)<\/integer>/.exec(canary)?.[1]);
    const reap = declared("REAP_BUDGET_SECONDS") + declared("REAP_KILL_SECONDS");
    const slotDown = 5 + reap + 5 + reap;
    assert.ok(
      undo >= slotDown,
      `launchd may SIGKILL the watcher ${undo} s after SIGTERM, before stopping the new side (${slotDown} s: waiting for its job to leave, then reaping what is left) ends`,
    );
  } finally {
    box.done();
  }
});

test("a tree installed without a slot ignores a CANARY_SLOT_PLIST the shell happened to carry", () => {
  const box = sandbox();
  try {
    const root = box.tree("amate");
    mkdirSync(join(root, "deploy", "layers", "amate", "sandbox", "skills", "myqm-ops", "scripts"), {
      recursive: true,
    });
    writeFileSync(join(root, "deploy", "layers", "amate", "sandbox", "skills", "myqm-ops", "scripts", "canary.sh"), "");
    chmodSync(join(root, "deploy", "layers", "amate", "sandbox", "skills", "myqm-ops", "scripts", "canary.sh"), 0o755);
    mkdirSync(join(box.home, "state", "ratchet"), { recursive: true });
    const run = box.run(root, ["install"], {
      CANARY_SLOT_PLIST: "<key>MYQM_SLOT_DIRS</key><string>/elsewhere</string>",
    });
    assert.equal(run.code, 0, run.out);
    const canary = box.plists().find((name) => name.includes("canary"));
    assert.ok(canary, `no watcher was written: ${box.plists().join(" ")}`);
    assert.ok(
      !readFileSync(join(box.home, "Library", "LaunchAgents", canary), "utf8").includes("/elsewhere"),
      "the parent shell's CANARY_SLOT_PLIST reached the watcher of a tree without a slot",
    );
  } finally {
    box.done();
  }
});
