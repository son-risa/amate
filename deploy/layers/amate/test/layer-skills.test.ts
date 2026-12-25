import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { homedir, tmpdir } from "node:os";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { once } from "node:events";
import ts from "typescript";
import type { AddressInfo } from "node:net";
import { parseSkillFrontmatter } from "../../../../cli/src/frontmatter.ts";
import { readSeedSkills } from "../../../../src/skills/seed.ts";
import { inheritedEnv } from "./fixture.ts";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");
const LAYER = join(REPO, "deploy", "layers", "amate");
const SANDBOX = join(LAYER, "sandbox");
const SKILLS = join(SANDBOX, "skills");
const START_ALL = readFileSync(join(LAYER, "start-all.sh"), "utf8");

const CLI_PUSH_LIMIT = 1_000_000;

function skillDirs(): string[] {
  if (!existsSync(SKILLS)) return [];
  return readdirSync(SKILLS).filter((name) => statSync(join(SKILLS, name)).isDirectory());
}

function startAllPrelude(): string {
  const start = START_ALL.indexOf("start_all() {");
  assert.notEqual(start, -1, "start-all.sh no longer defines start_all");
  const end = START_ALL.indexOf("  CORE_ENV=(", start);
  assert.notEqual(end, -1, "start_all no longer reaches the CORE_ENV that launches core");
  return START_ALL.slice(start, end);
}

function coreLaunchBlock(): string {
  const start = START_ALL.indexOf("  CORE_ENV=(");
  assert.notEqual(start, -1, "start_all no longer assembles CORE_ENV, the env core is launched with");
  const end = START_ALL.indexOf(")\n", START_ALL.indexOf("ORG_BRAND_MARK=", start));
  assert.notEqual(end, -1, "CORE_ENV no longer ends after the brand mark");
  assert.match(
    START_ALL,
    /^ {2}env "\$\{CORE_ENV\[@\]\}" \$\(core_env\) "\$\{core_start\[@\]\}"/m,
    "core no longer starts with CORE_ENV, so nothing assembled there reaches it",
  );
  return START_ALL.slice(start, end + 1);
}

test("start-all.sh hands core the Keychain subscription token as ANTHROPIC_API_KEY, the only env name core reads it from", () => {
  const block = coreLaunchBlock();
  assert.match(block, /^ {4}ANTHROPIC_API_KEY="\$CLAUDE_TOKEN"$/m);
  assert.match(block, /-u CLAUDE_CODE_OAUTH_TOKEN\b/);
  assert.doesNotMatch(block, /-u ANTHROPIC_API_KEY\b/);
  assert.doesNotMatch(block, /CLAUDE_CODE_OAUTH_TOKEN=/);
});

test("start-all.sh hands core the layer's sandbox as DEPLOYMENT_LAYER", () => {
  assert.match(
    coreLaunchBlock(),
    /DEPLOYMENT_LAYER="\$\{LAYER_SANDBOX\}"/,
    "core starts without DEPLOYMENT_LAYER, so deploy/layers/amate/sandbox/skills/ is never seeded",
  );
  assert.match(
    START_ALL,
    /^LAYER_SANDBOX="\$\{ROOT\}\/deploy\/layers\/amate\/sandbox"$/m,
    "LAYER_SANDBOX no longer resolves to the layer's sandbox directory",
  );
});

function brandAsLaunched(outer: Record<string, string>): { env: string[]; plist: string } {
  const defaults = START_ALL.match(/^BRAND_[A-Z_]+=.*$/gm) ?? [];
  assert.equal(defaults.length, 2, "start-all.sh no longer sets the brand label and mark at the top");
  const brandLines = coreLaunchBlock().match(/^ {4}ORG_BRAND_[A-Z_]+=.*?(?=\)?$)/gm) ?? [];
  assert.equal(brandLines.length, 2, "CORE_ENV no longer carries the brand label and mark to core");
  const assemble = `BRAND_ENV=(${brandLines.map((l) => l.trim()).join(" ")})`;
  const agent = START_ALL.slice(START_ALL.indexOf("install_agent() {"), START_ALL.indexOf("install_canary() {"));
  const plistLine = /^ {2}BRAND_PLIST=.*$/m.exec(agent)?.[0];
  assert.ok(plistLine, "install_agent no longer assembles BRAND_PLIST");
  const escape = /^xml_escape\(\) .*$/m.exec(START_ALL)?.[0];
  assert.ok(escape, "start-all.sh no longer defines xml_escape");
  const script = [
    "set -uo pipefail",
    escape,
    ...defaults,
    assemble,
    plistLine,
    "printf '%s\\n' \"${BRAND_ENV[@]}\"",
    "printf 'PLIST %s\\n' \"$BRAND_PLIST\"",
  ].join("\n");
  const out = execFileSync("bash", ["-c", script], {
    env: { PATH: process.env.PATH ?? "", ...outer },
    encoding: "utf8",
  });
  const lines = out.trim().split("\n");
  return { env: lines.filter((l) => !l.startsWith("PLIST ")), plist: lines.find((l) => l.startsWith("PLIST ")) ?? "" };
}

test("start-all.sh names the instance AMATE with the mark A unless the launcher asks for another", () => {
  const plain = brandAsLaunched({});
  assert.deepEqual(plain.env, ["ORG_BRAND_SELF_LABEL=AMATE", "ORG_BRAND_MARK=A"]);
  assert.equal(
    plain.plist,
    "PLIST <key>ORG_BRAND_SELF_LABEL</key><string>AMATE</string><key>ORG_BRAND_MARK</key><string>A</string>",
  );
  const asked = brandAsLaunched({ MYQM_BRAND_SELF_LABEL: "R&D <bot>", MYQM_BRAND_MARK: "RD" });
  assert.deepEqual(asked.env, ["ORG_BRAND_SELF_LABEL=R&D <bot>", "ORG_BRAND_MARK=RD"]);
  assert.equal(
    asked.plist,
    "PLIST <key>ORG_BRAND_SELF_LABEL</key><string>R&amp;D &lt;bot&gt;</string><key>ORG_BRAND_MARK</key><string>RD</string>",
  );
  const underLaunchd = brandAsLaunched({ ORG_BRAND_SELF_LABEL: "R&D <bot>", ORG_BRAND_MARK: "RD" });
  assert.deepEqual(
    underLaunchd.env,
    ["ORG_BRAND_SELF_LABEL=R&D <bot>", "ORG_BRAND_MARK=RD"],
    "launchd starts supervise with the plist's ORG_BRAND_* and no MYQM_*, so the default must not replace what install wrote",
  );
  const plist = START_ALL.slice(START_ALL.indexOf("install_agent() {"), START_ALL.indexOf("install_canary() {"));
  assert.match(
    plist,
    /<key>EnvironmentVariables<\/key>\n {2}<dict>[^\n]*\$\{BRAND_PLIST\}<\/dict>/,
    "the service plist carries only PATH, so launchd — the way production starts — never sees the label or mark",
  );
});

function sentryEnv(outer: Record<string, string>, keychain: string, gitSha = "abc1234") {
  const block = /\n( {2}SENTRY_DSN=[\s\S]*?\n {2}fi\n)/.exec(startAllPrelude())?.[1];
  assert.ok(block, "start_all no longer has a block that reads the Sentry item");
  const script = [
    "set -uo pipefail",
    `keychain() { printf '%s' ${JSON.stringify(keychain)}; }`,
    `git() { ${gitSha ? `printf '%s' ${JSON.stringify(gitSha)}` : "return 1"}; }`,
    'ROOT="$PWD"',
    block,
    "env",
  ].join("\n");
  const r = spawnSync("bash", ["-c", script], { env: { PATH: process.env.PATH!, ...outer }, encoding: "utf8" });
  const inherited = (name: string) =>
    r.stdout
      .split("\n")
      .find((l) => l.startsWith(`${name}=`))
      ?.slice(name.length + 1) ?? "UNSET";
  return {
    dsn: inherited("SENTRY_DSN"),
    environment: inherited("SENTRY_ENVIRONMENT"),
    release: inherited("SENTRY_RELEASE"),
    stderr: r.stderr,
  };
}

test("a SENTRY_DSN the operator exported survives, and the keychain fills in only when they did not", () => {
  assert.equal(
    sentryEnv({ SENTRY_DSN: "https://outer@o1.ingest.example/1" }, "").dsn,
    "https://outer@o1.ingest.example/1",
    "docs/error-reporting.md tells the operator to set SENTRY_DSN in the deployment environment; overwriting it with an empty keychain read turns reporting off and blames the keychain",
  );
  assert.equal(
    sentryEnv({}, "https://item@o1.ingest.example/1").dsn,
    "https://item@o1.ingest.example/1",
    "nothing exported the DSN, so the keychain item has to supply it or no service reports",
  );
  const absent = sentryEnv({}, "");
  assert.equal(absent.environment, "UNSET", "with no DSN there is nothing to label, so nothing should be exported");
  assert.match(
    absent.stderr,
    /amateagent-sentry-dsn/,
    "a missing item passes in silence, so an operator cannot tell reporting-off from reporting-broken",
  );
});

test("reported errors carry a production label and the commit they came from", () => {
  const fresh = sentryEnv({}, "https://item@o1.ingest.example/1");
  assert.equal(
    fresh.environment,
    "production",
    "error-reporting.ts defaults the label to `development`, so an unset SENTRY_ENVIRONMENT files production failures under development and alerts that filter on it go quiet",
  );
  assert.equal(
    fresh.release,
    "abc1234",
    "without a release the canary can swap the tree under a running error and nothing says which commit produced it",
  );
  assert.equal(
    sentryEnv({ SENTRY_ENVIRONMENT: "staging" }, "https://item@o1.ingest.example/1").environment,
    "staging",
    "a label the operator chose is the one they meant",
  );
  assert.equal(
    sentryEnv({}, "https://item@o1.ingest.example/1", "").release,
    "UNSET",
    "an empty SENTRY_RELEASE is not nullish, so `env.SENTRY_RELEASE ?? env.GIT_SHA` keeps the empty string and the GIT_SHA fallback never runs",
  );
});

test("a missing Sentry item costs reporting, not the stack", () => {
  const required = START_ALL.slice(START_ALL.indexOf('for pair in "amateagent-oauth'));
  const loop = required.slice(0, required.indexOf("done"));
  assert.ok(
    !loop.includes("amateagent-sentry-dsn"),
    "the required-item loop returns 78, so naming the Sentry item there would stop the whole stack when only reporting is missing",
  );
  assert.match(
    startAllPrelude(),
    /Keychain に amateagent-sentry-dsn がありません/,
    "a missing item passes in silence, so an operator cannot tell reporting-off from reporting-broken",
  );
});

test("every layer skill carries a SKILL.md core can parse", () => {
  const dirs = skillDirs();
  assert.notEqual(dirs.length, 0, "the layer ships no skills, so this gate would pass by judging nothing");
  for (const dir of dirs) {
    const path = join(SKILLS, dir, "SKILL.md");
    assert.ok(existsSync(path), `${dir}/ has no SKILL.md, so core skips it in silence`);
    const parsed = parseSkillFrontmatter(readFileSync(path, "utf8"), path);
    assert.equal(parsed.name, dir, `${dir}/SKILL.md declares name ${parsed.name}; core keys the skill by that name`);
    assert.ok(parsed.description.length > 0, `${dir} has no description, so nothing decides when to use it`);
  }
});

test("the layer's skills install with their whole tree and keep the executable bit", () => {
  const skills = readSeedSkills(SKILLS, "system:deployment-layer", "system:deployment-layer-reviewer");

  assert.deepEqual(
    skills.map((skill) => skill.manifest.name).sort(),
    skillDirs().sort(),
    "not every layer skill installed",
  );

  for (const skill of skills) {
    const files = skill.manifest.files ?? [];
    assert.notEqual(
      files.length,
      0,
      `${skill.manifest.name} installed with no files, so only its body reaches a sandbox`,
    );
    const scripts = files.filter((file) => file.path.startsWith("scripts/"));
    assert.notEqual(scripts.length, 0, `${skill.manifest.name} ships no scripts/`);
    for (const file of scripts)
      assert.equal(file.executable, true, `${skill.manifest.name}: ${file.path} lost its executable bit on the way in`);
  }
});

test("canary.sh runs from a copy of itself before it moves the worktree", () => {
  const canary = readFileSync(join(SKILLS, "myqm-ops", "scripts", "canary.sh"), "utf8");
  const reexec = canary.indexOf('exec "$__self_dir/canary.sh"');
  assert.notEqual(
    reexec,
    -1,
    "canary.sh no longer execs a copy of itself; bash re-reads a script by byte offset, so switching the worktree under it runs the new file's bytes from the old offset",
  );
  assert.match(canary, /MYQM_SELF_COPY=1/, "the copy no longer marks itself, so it execs a copy of a copy forever");
  const swap = canary.indexOf('git -C "$DIR" switch --detach');
  assert.notEqual(swap, -1, "canary.sh no longer switches the worktree; this gate is judging nothing");
  assert.ok(
    reexec < swap,
    "canary.sh switches the worktree before it execs its own copy, which leaves the window open",
  );
});

test("a red gate leaves the running instance untouched, and a green one swaps it", async () => {
  const work = mkdtempSync(join(tmpdir(), "canary-gate-"));
  const repo = join(work, "repo");
  const bin = join(work, "bin");
  const skill = join(work, "skill");
  const mark = join(work, "restarted");
  const ratchet = join(work, "ratchet-state");
  for (const dir of [repo, bin, skill, ratchet]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(bin, "uname"), "#!/bin/sh\necho Darwin\n", { mode: 0o755 });

  const git = (...args: string[]): string =>
    execFileSync("git", ["-C", repo, "-c", "user.email=t@t", "-c", "user.name=t", ...args], {
      encoding: "utf8",
    }).trim();
  git("init", "-q", "-b", "production", ".");
  writeFileSync(join(repo, "a"), "a");
  git("add", "-A");
  git("commit", "-qm", "one");
  const oldSha = git("rev-parse", "HEAD");
  writeFileSync(join(repo, "b"), "b");
  git("add", "-A");
  git("commit", "-qm", "two");
  const newSha = git("rev-parse", "HEAD");

  writeFileSync(join(bin, "launchctl"), `#!/bin/bash\ntouch ${JSON.stringify(mark)}\nexit 0\n`, { mode: 0o755 });
  copyFileSync(join(SKILLS, "myqm-ops", "scripts", "canary.sh"), join(skill, "canary.sh"));
  copyFileSync(join(SKILLS, "myqm-ops", "scripts", "worktree.sh"), join(skill, "worktree.sh"));
  chmodSync(join(skill, "canary.sh"), 0o755);

  const served = "<html><body><script>\n  const A = 1;\n  A;\n</script></body></html>";
  const server = createServer((_req, res) => {
    res.setHeader("content-type", "text/html");
    res.end(served);
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = (server.address() as AddressInfo).port;

  const runCanary = async (gateExit: number): Promise<{ code: number; head: string; restarted: boolean }> => {
    writeFileSync(join(skill, "gate.sh"), `#!/bin/bash\nexit ${gateExit}\n`, { mode: 0o755 });
    rmSync(mark, { force: true });
    git("switch", "--detach", "--quiet", oldSha);
    const child = spawn("bash", [join(skill, "canary.sh"), newSha], {
      env: {
        ...inheritedEnv(),
        PATH: `${bin}:${process.env.PATH ?? ""}`,
        MYQM_DIR: repo,
        MYQM_LABEL: "fake",
        MYQM_PROMISES: `${port} / html-script`,
        MYQM_STATE_DIR: join(work, "canary-state"),
        RATCHET_STATE_DIR: ratchet,
        MYQM_DEADLINE: "6",
        MYQM_GATE_TESTS: "x",
      },
      stdio: "ignore",
    });
    const [code] = (await once(child, "close")) as [number | null];
    return { code: code ?? -1, head: git("rev-parse", "HEAD"), restarted: existsSync(mark) };
  };

  const realState = join(process.env.XDG_STATE_HOME ?? join(homedir(), ".local", "state"), "myqm-canary");
  const realStateNow = (): string => (existsSync(realState) ? readdirSync(realState).sort().join("\n") : "**absent**");
  const realStateBefore = realStateNow();

  try {
    const red = await runCanary(1);
    assert.equal(
      red.restarted,
      false,
      "a red gate still restarted the service; the running instance is exposed to a version the gate rejected",
    );
    assert.equal(
      red.head,
      oldSha,
      "a red gate left the worktree on the new commit; the next start would serve untested code",
    );
    assert.notEqual(red.code, 0, "a red gate reported success");

    const green = await runCanary(0);
    assert.equal(
      realStateNow(),
      realStateBefore,
      "this run changed the machine's real canary state; a halted marker there stops the user's watcher",
    );
    assert.equal(green.restarted, true, "a green gate did not restart the service, so nothing is ever deployed");
    assert.equal(green.head, newSha, "a green gate did not move the worktree");
    assert.equal(green.code, 0, "a green gate reported failure");
  } finally {
    server.close();
    rmSync(work, { recursive: true, force: true });
  }
});

const SELF_TEST_NAMES = readdirSync(join(SKILLS, "myqm-ops", "tests")).filter((name) => /^test_.+\.sh$/.test(name));
const SELF_TESTS_SKIPPED =
  process.env.MYQM_RUN_SELF_TESTS === "false"
    ? "nothing the myqm-ops self-tests run changed in this pull request (CI's changes job, deploy/layers/amate/ci-changes-myqm.sh)"
    : false;

function selfTestEnv(parent: NodeJS.ProcessEnv, state: string, ratchet: string): NodeJS.ProcessEnv {
  return {
    ...inheritedEnv(parent),
    XDG_STATE_HOME: state,
    RATCHET_STATE_DIR: ratchet,
    MYQM_GATE_ALLOW: "there is no merge to judge",
    GATE_ALLOW_PARTIAL: "1",
  };
}

const HOST_PASSED = new Set([
  "DOCKER_CONFIG",
  "DOCKER_CONTEXT",
  "DOCKER_HOST",
  "LANG",
  "SSH_AUTH_SOCK",
  "TMPDIR",
  "USER",
  "VOLTA_HOME",
]);

test("no knob a parent shell set for the myqm-ops scripts or their self-tests reaches the self-tests, so a canary retried with MYQM_RETRY=1 cannot turn them red", () => {
  const skill = join(SKILLS, "myqm-ops");
  const knobs = new Set(
    ["scripts", "tests"].flatMap((dir) =>
      readdirSync(join(skill, dir))
        .filter((name) => name.endsWith(".sh"))
        .flatMap((name) =>
          [...readFileSync(join(skill, dir, name), "utf8").matchAll(/\$\{([A-Z][A-Z0-9_]*):?[-=?+]/g)].map(
            (m) => m[1]!,
          ),
        ),
    ),
  );
  for (const named of [
    "MYQM_RETRY",
    "MYQM_GATE_SCOPE",
    "CHECK_ALL",
    "GATE_ALLOW_PARTIAL",
    "QM_ALLOW_OVERLAP",
    "NPM_CI_FAILS",
  ])
    assert.ok(
      knobs.has(named),
      `the walk over the scripts and tests no longer finds ${named}, so it cannot vouch for the rest`,
    );
  const leaked = [...knobs].filter((knob) => !HOST_PASSED.has(knob));
  const parent: NodeJS.ProcessEnv = { ...process.env };
  for (const knob of leaked) parent[knob] = "from-the-parent-shell";
  const child = selfTestEnv(parent, "state", "ratchet");
  assert.deepEqual(
    leaked.filter((knob) => child[knob] === "from-the-parent-shell"),
    [],
    "these knobs reach the self-tests from the parent shell; a canary retry with MYQM_RETRY=1 leaks into test_canary.sh and its run-the-same-version-again control goes red",
  );
});

const CHILD_STARTERS = new Set(["spawn", "spawnSync", "execFile", "execFileSync"]);

test("every child a layer test starts, git aside, gets an environment the test chose, never the parent's whole", () => {
  const dir = import.meta.dirname;
  const calls = readdirSync(dir)
    .filter((name) => name.endsWith(".ts"))
    .flatMap((name) => {
      const source = ts.createSourceFile(name, readFileSync(join(dir, name), "utf8"), ts.ScriptTarget.Latest, true);
      const found: Array<{ at: string; call: string }> = [];
      const see = (node: ts.Node): void => {
        if (ts.isCallExpression(node)) {
          const callee = ts.isPropertyAccessExpression(node.expression) ? node.expression.name : node.expression;
          if (ts.isIdentifier(callee) && CHILD_STARTERS.has(callee.text))
            found.push({
              at: `${name}:${source.getLineAndCharacterOfPosition(callee.getStart(source)).line + 1}`,
              call: source.text.slice(node.arguments.pos - 1, node.end),
            });
        }
        node.forEachChild(see);
      };
      see(source);
      return found;
    })
    .filter(({ call }) => !/^\(\s*"git"/.test(call));
  assert.ok(calls.length >= 20, `found only ${calls.length} children the layer tests start; the walk lost its anchor`);
  assert.deepEqual(
    calls
      .filter(({ call }) => !/\benv\b\s*[:,}]/.test(call) || /\.\.\.process\.env\b|env:\s*process\.env\b/.test(call))
      .map(({ at }) => at),
    [],
    "these children inherit the parent shell's environment, so a knob like MYQM_RETRY=1 from a canary retry reaches them; pass inheritedEnv() from fixture.ts",
  );
});

test("the skill's own controls are all found", () => {
  assert.ok(
    SELF_TEST_NAMES.length >= 6,
    `found only ${SELF_TEST_NAMES.length} of the skill's own controls: ${SELF_TEST_NAMES.join(", ")}`,
  );
});

test("every file sync.sh --check names exists in this tree, checked even when the self-tests are skipped", () => {
  const sync = readFileSync(join(SKILLS, "myqm-ops", "scripts", "sync.sh"), "utf8");
  const block = /^CHECKS=\(\n([\s\S]*?)\n\)$/m.exec(sync)?.[1] ?? "";
  const named = block
    .split("\n")
    .map((line) => /^\s*"([^|]*)\|(.*)"$/.exec(line))
    .filter((m): m is RegExpExecArray => m !== null)
    .flatMap(([, at, cmd]) =>
      cmd!
        .split(/\s+/)
        .filter((word) => /\.(ts|sh)$/.test(word) && !word.includes("*"))
        .map((word) => join(at!, word)),
    );
  assert.ok(named.length >= 8, `read only ${named.length} files from sync.sh's CHECKS`);
  assert.deepEqual(
    named.filter((path) => !existsSync(join(REPO, path))),
    [],
  );
});

for (const name of SELF_TEST_NAMES) {
  test(`the skill's own controls hold: ${name}`, { skip: SELF_TESTS_SKIPPED }, () => {
    const state = mkdtempSync(join(tmpdir(), "myqm-xdg-"));
    const ratchet = mkdtempSync(join(tmpdir(), "myqm-ratchet-"));
    try {
      const script = join(SKILLS, "myqm-ops", "tests", name);
      const run = spawnSync("bash", [script], { encoding: "utf8", env: selfTestEnv(process.env, state, ratchet) });
      assert.equal(
        run.status,
        0,
        `${name} did not pass, so the skill's own gates are not biting:\n${run.stdout}${run.stderr}`,
      );
      const verdict = run.stdout.match(/判定: (\d+) 本すべて期待どおり/);
      assert.ok(
        verdict,
        `${name} printed no verdict line, so a green run here may mean it judged nothing:\n${run.stdout}`,
      );
      const ticked = run.stdout.split("\n").filter((line) => line.startsWith("  \u2713")).length;
      assert.equal(
        ticked,
        Number(verdict[1]),
        `${name} claims ${verdict[1]} controls but printed ${ticked}; the verdict line is a literal and has gone stale:\n${run.stdout}`,
      );
    } finally {
      rmSync(state, { recursive: true, force: true });
      rmSync(ratchet, { recursive: true, force: true });
    }
  });
}

test("start-all.sh installs the canary watcher alongside the service agent", () => {
  assert.match(
    START_ALL,
    /^install_agent\(\) \{[\s\S]*?\n {2}install_canary\n\}/m,
    "install no longer writes the canary agent, so a fresh machine deploys nothing on its own",
  );
  assert.match(
    START_ALL,
    /<key>StartInterval<\/key><integer>\$\{CANARY_INTERVAL\}<\/integer>/,
    "the canary agent has no interval",
  );
  assert.match(START_ALL, /exec "[^\n]*CANARY_SH[^\n]*" --watch/, "the canary agent no longer runs canary.sh --watch");
  for (const key of ["MYQM_DIR", "MYQM_LABEL"])
    assert.match(
      START_ALL,
      new RegExp(`<key>${key}</key>`),
      `the canary agent does not carry ${key}; canary.sh refuses without it and the job fails every interval in silence`,
    );
  const down = START_ALL.slice(START_ALL.indexOf("down() {"));
  assert.match(
    down.slice(0, down.indexOf("\n}")),
    /launchctl bootout "\$CANARY_JOB"/,
    "down leaves the canary watcher running, so a stopped stack still gets restarted by it",
  );
});

test("the layer's skill bundle fits the limit the CLI enforces when it pushes one", async () => {
  const { deploymentLayerBundle } = await import("../../../../cli/src/deployment-layer.ts");
  const bytes = existsSync(SANDBOX) ? Buffer.byteLength(JSON.stringify(deploymentLayerBundle(SANDBOX))) : 0;
  assert.ok(
    bytes <= CLI_PUSH_LIMIT,
    `the layer bundle serializes to ${bytes} bytes; the CLI refuses to push a deployment layer over ${CLI_PUSH_LIMIT} (cli/src/sandbox-layer.ts). The filesystem DEPLOYMENT_LAYER path this fork boots from has no such limit, so a bundle over it boots here and fails the day it is pushed`,
  );
  const cliSources = ["deployment-layer.ts", "sandbox-layer.ts"].map((f) =>
    readFileSync(join(REPO, "cli", "src", f), "utf8"),
  );
  for (const [i, src] of cliSources.entries()) {
    assert.ok(
      src.includes(`Buffer.byteLength(body) > ${CLI_PUSH_LIMIT.toLocaleString("en-US").replace(/,/g, "_")}`),
      `cli/src/${["deployment-layer.ts", "sandbox-layer.ts"][i]} no longer refuses at ${CLI_PUSH_LIMIT}; this gate's copy of the limit has drifted from the CLI it claims to mirror`,
    );
  }
});
