import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { definedShellFunction, inheritedEnv } from "./fixture.ts";

const LAYER = join(import.meta.dirname, "..");
const START_ALL = readFileSync(join(LAYER, "start-all.sh"), "utf8");

test("on Linux install, down, running and install-front drive systemd units run by the tree's owner", () => {
  const home = realpathSync(mkdtempSync(join(tmpdir(), "linux-launcher-")));
  const stub = (name: string, body: string) => {
    writeFileSync(join(home, "bin", name), `#!/bin/bash\n${body}\n`);
    chmodSync(join(home, "bin", name), 0o755);
  };
  const tree = (name: string): string => {
    const scripts = join(home, name, "deploy", "layers", "amate", "sandbox", "skills", "myqm-ops", "scripts");
    mkdirSync(scripts, { recursive: true });
    const rooted = START_ALL.replaceAll('="/etc/', `="${join(home, "etc")}/`);
    assert.equal(rooted.split(`="${join(home, "etc")}/`).length, 3);
    writeFileSync(join(home, name, "deploy", "layers", "amate", "start-all.sh"), rooted);
    return join(home, name);
  };
  const run = (root: string, args: string[], env: Record<string, string> = {}) => {
    const out = spawnSync("bash", [join(root, "deploy", "layers", "amate", "start-all.sh"), ...args], {
      encoding: "utf8",
      env: {
        ...inheritedEnv(),
        HOME: home,
        TMPDIR: home,
        XDG_STATE_HOME: join(home, "state"),
        MYQM_DATA_DIR: join(home, "data"),
        PATH: `${join(home, "bin")}:${process.env.PATH}`,
        ...env,
      },
    });
    return { code: out.status, out: `${out.stdout}${out.stderr}`.trim() };
  };
  const calls = () => readFileSync(join(home, "calls.log"), "utf8").trim().split("\n");
  const unit = (name: string) => readFileSync(join(home, "etc", "systemd", "system", name), "utf8");
  try {
    mkdirSync(join(home, "bin"));
    mkdirSync(join(home, "data"));
    stub("id", `[ "$1" = -u ] && { echo "\${FAKE_UID:-0}"; exit 0; }\nexec /usr/bin/id "$@"`);
    stub("uname", 'echo "${FAKE_OS:-Linux}"');
    stub("chown", `printf 'chown %s\\n' "$*" >> "${home}/calls.log"`);
    stub(
      "systemctl",
      `printf 'systemctl %s\\n' "$*" >> "${home}/calls.log"\n[ "$1" != is-active ] || [ -f "${home}/active-\${3:-$2}" ]`,
    );
    const a = tree("tree-a");
    const b = tree("tree-b");
    const user = run(a, ["install"], { MYQM_SLOT: "a", FAKE_UID: "501" });
    assert.equal(user.code, 1);
    assert.match(user.out, /sudo/);
    assert.equal(run(a, ["install"], { MYQM_SLOT: "none" }).code, 1);
    const wrong = run(tree("amate"), ["install"], { MYQM_SLOT: "a" });
    assert.equal(wrong.code, 1);
    assert.match(wrong.out, /tree-a/);
    assert.ok(!existsSync(join(home, "etc", "systemd", "system", "amate@.service")));

    const installed = run(a, ["install"], { MYQM_SLOT: "a" });
    assert.equal(installed.code, 0, installed.out);
    assert.equal(run(a, ["label"]).out, "amate@a.service");
    const template = unit("amate@.service");
    assert.match(template, new RegExp(`^User=${userInfo().username}$`, "m"));
    assert.match(template, new RegExp(`^WorkingDirectory=${home}/tree-%i$`, "m"));
    assert.match(template, /^LoadCredential=amate:\/etc\/amate\/secrets$/m);
    assert.match(template, /^EnvironmentFile=-\/etc\/amate\/env$/m);
    assert.match(template, /^ExecStart=\/bin\/bash \.\/deploy\/layers\/amate\/start-all\.sh supervise$/m);
    assert.match(template, /^ExecStartPre=-\/usr\/bin\/timeout 120 .*pg_isready -q && timeout 3 docker info/m);
    assert.match(template, new RegExp(`^ConditionPathExists=!${home}/state/amate-down-%i$`, "m"));
    assert.deepEqual(template.match(/^[ \t]*Restart[ \t]*=.*$/gm), ["Restart=on-failure"]);
    assert.match(
      template.slice(template.indexOf("\n[Service]\n"), template.indexOf("\n[Install]\n")),
      /^Restart=on-failure$/m,
    );
    assert.doesNotMatch(template, /homebrew|perl|launchctl|plist/);
    const rules = readFileSync(join(home, "etc", "polkit-1", "rules.d", "50-amate.rules"), "utf8");
    assert.ok(rules.includes(`subject.user === "${userInfo().username}"`), rules);
    assert.ok(calls().includes("systemctl daemon-reload"), calls().join("\n"));
    assert.ok(calls().includes("systemctl enable amate@a.service"), calls().join("\n"));
    assert.ok(existsSync(join(home, "state", "amate-down-a")), "a slot that is not running would start at boot");

    rmSync(join(home, "state", "amate-down-a"));
    writeFileSync(join(home, "active-amate@a.service"), "");
    assert.equal(run(a, ["running"]).code, 0);
    assert.equal(run(a, ["restart"]).code, 0);
    assert.equal(calls().at(-1), "systemctl restart amate@a.service");
    assert.equal(run(a, ["restart"], { FAKE_OS: "Darwin" }).code, 2);
    assert.equal(run(a, ["down"]).code, 0);
    assert.ok(calls().includes("systemctl stop amate@a.service"), calls().join("\n"));
    assert.ok(existsSync(join(home, "state", "amate-down-a")));
    const settled = calls().length;
    assert.equal(run(a, ["restart"]).code, 1);
    assert.equal(calls().length, settled);
    rmSync(join(home, "active-amate@a.service"));
    assert.equal(run(a, ["running"]).code, 1);

    assert.equal(run(b, ["install"], { MYQM_SLOT: "b" }).code, 0);
    assert.equal(run(a, ["front-point", "8083"]).code, 0);
    const canarySh = join(a, "deploy", "layers", "amate", "sandbox", "skills", "myqm-ops", "scripts", "canary.sh");
    writeFileSync(canarySh, "");
    chmodSync(canarySh, 0o755);
    const front = run(a, ["install-front"], { MYQM_SLOT_DIRS: `${a} ${b}` });
    assert.equal(front.code, 0, front.out);
    const relay = `^ExecStart=/usr/bin/env node ${a}/deploy/layers/amate/front\\.ts 8082 ${home}/state/myqm-front/target \\d+$`;
    assert.match(unit("amate-front.service"), new RegExp(relay, "m"));
    const canary = unit("amate-canary.service");
    assert.ok(canary.includes(`"MYQM_SLOT_DIRS=${a} ${b}"`), canary);
    assert.ok(canary.includes('"MYQM_GATE_SCOPE=ledger"'), canary);
    assert.match(canary, /^Type=oneshot$/m);
    assert.match(canary, /^TimeoutStartSec=infinity$/m);
    assert.match(unit("amate-canary.timer"), /^OnUnitInactiveSec=120$/m);
    assert.ok(calls().includes("systemctl enable amate-front.service amate-canary.timer"), calls().join("\n"));
    assert.ok(calls().includes("systemctl restart amate-front.service amate-canary.timer"));
    assert.ok(!existsSync(join(home, "state", "myqm-front", "hold")));
    assert.equal(run(a, ["front-hold"]).code, 0);
    assert.ok(existsSync(join(home, "state", "myqm-front", "hold")));
    assert.equal(run(a, ["front-release"]).code, 0);
    assert.ok(!existsSync(join(home, "state", "myqm-front", "hold")));
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
});

test("the APNs key reaches core only when both APNs ids are set, so a key file alone or a missing key never stops the boot", () => {
  const dir = mkdtempSync(join(tmpdir(), "linux-apns-"));
  try {
    const probe = (ids: Record<string, string>, withKey: boolean) => {
      const keyFile = join(dir, "amate_amateagent-apns-key");
      if (withKey) writeFileSync(keyFile, "first line of the key\nk\nlast line of the key\n");
      else rmSync(keyFile, { force: true });
      const script = [
        "OS=Linux",
        definedShellFunction(START_ALL, "keychain"),
        definedShellFunction(START_ALL, "apns_key"),
        'printf "[%s]" "$(apns_key)"',
      ].join("\n");
      const env = { ...inheritedEnv(), PATH: "/usr/bin:/bin", CREDENTIALS_DIRECTORY: dir, ...ids };
      const run = spawnSync("bash", ["-c", script], { encoding: "utf8", env });
      return { out: run.stdout, warned: run.stderr.includes("iPhone への通知なしで起動します") };
    };
    const both = { APNS_KEY_ID: "KEYID12345", APNS_TEAM_ID: "TEAMID1234" };
    assert.deepEqual(probe({}, true), { out: "[]", warned: false });
    assert.deepEqual(probe(both, true), {
      out: "[first line of the key\nk\nlast line of the key]",
      warned: false,
    });
    assert.deepEqual(probe(both, false), { out: "[]", warned: true });
    assert.deepEqual(probe({ APNS_KEY_ID: "KEYID12345" }, true), { out: "[]", warned: true });
    assert.deepEqual(probe({ APNS_TEAM_ID: "TEAMID1234" }, true), { out: "[]", warned: true });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the OpenAI key reaches core only from its credential file, and without one an inherited key is cleared", () => {
  const dir = mkdtempSync(join(tmpdir(), "linux-openai-"));
  try {
    const probe = (withKey: boolean) => {
      const keyFile = join(dir, "amate_amateagent-openai");
      if (withKey) writeFileSync(keyFile, "sk-proj-test\n");
      else rmSync(keyFile, { force: true });
      const script = [
        "OS=Linux",
        definedShellFunction(START_ALL, "keychain"),
        definedShellFunction(START_ALL, "pass_openai_key"),
        "CORE_ENV=(SLACK_BOT_TOKEN=x)",
        "pass_openai_key",
        'printf "[%s]" "${CORE_ENV[@]}"',
      ].join("\n");
      const env = { ...inheritedEnv(), PATH: "/usr/bin:/bin", CREDENTIALS_DIRECTORY: dir, OPENAI_API_KEY: "inherited" };
      return spawnSync("bash", ["-c", script], { encoding: "utf8", env }).stdout;
    };
    assert.equal(probe(true), "[SLACK_BOT_TOKEN=x][OPENAI_API_KEY=sk-proj-test]");
    assert.equal(probe(false), "[SLACK_BOT_TOKEN=x][OPENAI_API_KEY=]");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("without their credential files core reads no OpenAI or APNs value, even when the checkout's .env names them", () => {
  const dir = mkdtempSync(join(tmpdir(), "linux-envfile-"));
  try {
    writeFileSync(
      join(dir, ".env"),
      "OPENAI_API_KEY=from-file\nAPNS_KEY_ID=KEYID12345\nAPNS_TEAM_ID=TEAMID1234\nAPNS_PRIVATE_KEY=from-file\n",
    );
    const script = [
      "OS=Linux",
      definedShellFunction(START_ALL, "keychain"),
      definedShellFunction(START_ALL, "apns_key"),
      definedShellFunction(START_ALL, "pass_apns_key"),
      definedShellFunction(START_ALL, "pass_openai_key"),
      "CORE_ENV=()",
      "pass_apns_key",
      "pass_openai_key",
      `cd "${dir}"`,
      `env "\${CORE_ENV[@]}" "${process.execPath}" --env-file-if-exists=.env -e 'console.log(JSON.stringify(["OPENAI_API_KEY", "APNS_KEY_ID", "APNS_TEAM_ID", "APNS_PRIVATE_KEY"].map((k) => process.env[k] ?? null)))'`,
    ].join("\n");
    const env = { ...inheritedEnv(), PATH: "/usr/bin:/bin", CREDENTIALS_DIRECTORY: join(dir, "none") };
    const run = spawnSync("bash", ["-c", script], { encoding: "utf8", env });
    assert.deepEqual(JSON.parse(run.stdout), ["", "", "", ""], run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("on Linux secrets come from the systemd credential, and up clears the boot mark, restarts and waits the boot budget", () => {
  const dir = mkdtempSync(join(tmpdir(), "linux-cred-"));
  try {
    writeFileSync(join(dir, "amate_amateagent-oauth"), "token-value");
    const script = [
      "OS=Linux; SLOT=a; LABEL=amate@a.service; BOOT_BUDGET_SECONDS=465",
      `PLIST="${dir}/amate@.service"; DOWN_MARK="${dir}/amate-down-a"; : > "$PLIST"; : > "$DOWN_MARK"`,
      'systemctl() { echo "systemctl $*"; }; port_of() { echo 8083; }; await_port() { echo "await $*"; }; report() { :; }',
      definedShellFunction(START_ALL, "keychain"),
      definedShellFunction(START_ALL, "restart_unit"),
      definedShellFunction(START_ALL, "up_unit"),
      'keychain amateagent-oauth; echo; keychain amateagent-slack-bot; echo "rc=$?"',
      'up_unit | head -n 2; [ ! -e "$DOWN_MARK" ] || echo mark-left',
    ].join("\n");
    const env = { ...inheritedEnv(), PATH: "/usr/bin:/bin", CREDENTIALS_DIRECTORY: dir };
    const run = spawnSync("bash", ["-c", script], { encoding: "utf8", env });
    assert.equal(run.stdout, "token-value\nrc=0\nsystemctl restart amate@a.service\nawait 8083 / 465\n", run.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
