import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inheritedEnv, shellFunction } from "./fixture.ts";

const REPO = join(import.meta.dirname, "..", "..", "..", "..");
const LAUNCHER = "deploy/layers/amate/start-all.sh";
const README = "deploy/layers/amate/README.md";
const CANARY = "deploy/layers/amate/sandbox/skills/myqm-ops/scripts/canary.sh";
const DOCUMENTED = ["await_port", "/healthz", "code_of"];
const HELPERS = ["port_of", "code_of", "await_port", "awaited_for", "awaited"];
const NAMED = [...HELPERS, "gone", "start_all", "up", "reap", "down"];
const PARTS = [
  "PG_READY_SECONDS",
  "STOP_BUDGET_SECONDS",
  "CORE_READY_SECONDS",
  "BUILD_BUDGET_SECONDS",
  "MIGRATE_BUDGET_SECONDS",
  "SURFACE_READY_SECONDS",
];
const OTHER_PROBES = ["/dev/tcp", "netcat", "wget", "\nnc ", " nc ", "python3 -c", "telnet"];
const CANONICAL_BUDGET = `${PARTS.slice(0, 5).join(" + ")} + ${PARTS[5]} * 2`;
const ALSO_DECLARED = ["PROBE_SECONDS", "REAP_BUDGET_SECONDS", "REAP_KILL_SECONDS"];

function read(path: string): string {
  return readFileSync(join(REPO, path), "utf8");
}

function declared(source: string, name: string): number {
  const found = [...source.matchAll(new RegExp(`^${name}=(\\d+)$`, "gm"))];
  return found.length === 1 ? Number(found[0]![1]) : Number.NaN;
}

function baseSurfaces(source: string): string[] {
  const base = /^PORTS="([^"]+)"$/m.exec(source)?.[1] ?? "";
  return base.split(/\s+/).filter((name) => name !== "");
}

function allSurfaces(source: string): string[] {
  const extra = [...source.matchAll(/^\s*PORTS=.*\bPORTS\b[^"]*\s(\w[\w-]*)"\s*$/gm)].map((m) => m[1]!);
  return [...baseSurfaces(source), ...extra];
}

function countedWaits(source: string): string[] {
  const lines = source.split("\n");
  const out: string[] = [];
  for (const [index, line] of lines.entries()) {
    if (/for\s+\S+\s+in\s+[^;]*;\s*do\b.*\bsleep\b/.test(line)) out.push(`${index + 1}: ${line.trim()}`);
    if (!/^\s*for\s+\S+\s+in\s.*;\s*do\s*$/.test(line)) continue;
    let depth = 0;
    for (let i = index; i < lines.length; i += 1) {
      if (/;\s*do\s*$/.test(lines[i]!)) depth += 1;
      if (/^\s*done\s*$/.test(lines[i]!)) {
        depth -= 1;
        if (depth === 0) break;
      }
      if (i > index && /\bsleep\b/.test(lines[i]!)) out.push(`${index + 1}: ${line.trim()}`);
    }
  }
  return out;
}

function unmetPromises(source: string, prose: string, canary: string): string[] {
  const out: string[] = [];

  for (const name of NAMED)
    if (shellFunction(source, name) === "") out.push(`${name}() を一意に切り出せない（無いか、二重に定義されている）`);

  const boot = shellFunction(source, "start_all");
  if (boot !== "") {
    const recorded = boot.indexOf("record_pid core");
    const builds = boot.indexOf("npm run build");
    if (recorded === -1) out.push("start_all() が core を起こしていない");
    if (builds === -1) out.push("start_all() が web-ui を建てていない");
    const opened = boot.indexOf("awaited public");
    if (opened === -1) out.push("start_all() が公開の口を待っていない");
    if (recorded !== -1 && builds !== -1) {
      if (builds > recorded) out.push("core を起こした後に web-ui を建てている");
      else if (!/return 78/.test(boot.slice(builds, recorded)))
        out.push("ビルドが落ちても core を起こしてしまう。78 を返して人を待つ");
    }
    if (recorded !== -1 && opened > recorded) {
      const after = boot.slice(recorded, opened);
      if (!/await_port[^\n]*port_of core[^\n]*\/healthz[^\n]*CORE_READY_SECONDS/.test(after))
        out.push("core の待ちが CORE_READY_SECONDS を使っていない");
      if (!/return 78/.test(after))
        out.push("core の待ちが満ちないときに公開の口の待ちへ進んでしまう。78 を返して人を待つ");
    }
    const prepared = boot.indexOf("prepare_db");
    const stopped = boot.indexOf("\n  stop\n");
    if (prepared === -1 || stopped === -1 || prepared > stopped)
      out.push(
        "start_all() が動いている core を止めてから DB を移す。slot の入れ替えと plist の無い up でも、移行が落ちると旧い core が止まったままになる",
      );
    if (/\bsleep\b/.test(boot)) out.push("start_all() が面の立ち上がりを sleep で当て推量している");
  }

  const spends: Array<[string, string]> = [
    ["awaited", "SURFACE_READY_SECONDS"],
    ["up", "BOOT_BUDGET_SECONDS"],
  ];
  for (const [name, budget] of spends) {
    const body = shellFunction(source, name);
    if (body !== "" && !body.includes(`"$${budget}"`))
      out.push(`${name}() が ${budget} を使っていない。宣言だけでは使われない`);
  }

  const probes = [...source.matchAll(/\bcurl\b/g)].length;
  if (probes !== 1) out.push(`ポートを訊く場所が ${probes} 箇所ある。1 箇所に寄せる`);
  for (const raw of OTHER_PROBES)
    if (source.includes(raw)) out.push(`code_of を通さずポートを訊いている: ${JSON.stringify(raw)}`);
  const probe = shellFunction(source, "code_of");
  if (probe !== "" && !/--max-time "\$\{3:-\$PROBE_SECONDS\}"/.test(probe))
    out.push("code_of の待ちが呼び元から渡されていない。上限を固定すると待ちが上限を超える");

  const counted = countedWaits(source);
  if (counted.length !== 0)
    out.push(`反復の数で待っている輪が ${counted.length} 件ある。実時間で切る: ${counted.join(" / ")}`);

  const base = baseSurfaces(source);
  if (base.length < 2) out.push(`PORTS が ${base.length} 面しか挙げていない。床が痩せた`);
  const names = allSurfaces(source);
  const ports = shellFunction(source, "port_of");
  for (const name of names) if (!ports.includes(`${name})`)) out.push(`port_of が ${name} を知らない`);

  const budgets = new Map([...PARTS, ...ALSO_DECLARED].map((name) => [name, declared(source, name)]));
  const bad = [...budgets].filter(([, value]) => !Number.isFinite(value) || value <= 0);
  if (bad.length !== 0) out.push(`予算を読めない: ${bad.map(([name]) => name).join(" ")}`);
  else {
    const expression = (/^BOOT_BUDGET_SECONDS=\$\(\((.+)\)\)$/m.exec(source)?.[1] ?? "").trim();
    for (const name of PARTS)
      if (!expression.includes(name)) out.push(`BOOT_BUDGET_SECONDS の式が ${name} を数えていない`);
    if (expression !== CANONICAL_BUDGET) out.push(`BOOT_BUDGET_SECONDS の式が直列の項の素の和でない: ${expression}`);
    const total =
      budgets.get("PG_READY_SECONDS")! +
      budgets.get("STOP_BUDGET_SECONDS")! +
      budgets.get("CORE_READY_SECONDS")! +
      budgets.get("BUILD_BUDGET_SECONDS")! +
      budgets.get("MIGRATE_BUDGET_SECONDS")! +
      budgets.get("SURFACE_READY_SECONDS")! * 2;
    const outer = Number(/MYQM_DEADLINE:-(\d+)/.exec(canary)?.[1] ?? Number.NaN);
    if (!Number.isFinite(outer)) out.push("番の期限を読めない");
    else if (total > outer) out.push(`直列の項の合計 ${total} 秒が番の期限 ${outer} 秒を超える`);
    if (budgets.get("SURFACE_READY_SECONDS")! <= 6)
      out.push(`SURFACE_READY_SECONDS が ${budgets.get("SURFACE_READY_SECONDS")} 秒。差分が消した sleep 6 以下`);
    if (budgets.get("CORE_READY_SECONDS")! < 60)
      out.push(`CORE_READY_SECONDS が ${budgets.get("CORE_READY_SECONDS")} 秒。機械に合わせず番に合わせて縮めている`);
  }

  const missing = DOCUMENTED.filter((name) => !prose.includes(name));
  if (missing.length !== 0) out.push(`README が起動の順を説明していない: ${missing.join(" ")}`);

  return out;
}

function harness(source: string, extra = ""): string {
  const dir = mkdtempSync(join(tmpdir(), "boot-readiness-"));
  const path = join(dir, "helpers.sh");
  const parts = [...PARTS, ...ALSO_DECLARED].map((name) => `${name}=${declared(source, name)}`).join("\n");
  writeFileSync(
    path,
    `set -uo pipefail\n${parts}\n${HELPERS.map((n) => shellFunction(source, n)).join("\n")}\n${extra}"$@"\n`,
  );
  return path;
}

function ran(path: string, argv: string[]): Promise<{ code: number | null; seconds: number; out: string }> {
  const began = Date.now();
  return new Promise((settle) => {
    const child = spawn("bash", [path, ...argv], {
      env: inheritedEnv(),
      stdio: ["ignore", "pipe", "pipe"],
      detached: true,
    });
    let out = "";
    const cut = setTimeout(() => {
      try {
        process.kill(-(child.pid ?? 0), "SIGKILL");
      } catch {
        child.kill("SIGKILL");
      }
    }, 40_000);
    child.stdout.on("data", (chunk) => {
      out += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      out += String(chunk);
    });
    child.on("exit", (code) => {
      clearTimeout(cut);
      settle({ code, seconds: (Date.now() - began) / 1000, out });
    });
  });
}

test("the launcher's own promises hold", () => {
  const source = read(LAUNCHER);
  assert.ok(source.length > 0, `${LAUNCHER} が空なので、この門は何も判定していない`);
  assert.deepEqual(
    unmetPromises(source, read(README), read(CANARY)),
    [],
    [
      "起動の重い仕事が重なると、memory の小さい機械はカーネルの回収に入り、core もビルドも進まない。",
      "予算は宣言の一覧ではなく、起動の間に直列に起きることを数えて作る。",
      "定数を持たない項（ビルド・前置き・プロセスの終了待ち）がいちばん落ちやすい。",
    ].join("\n"),
  );
});

test("the helpers do what the promises say, run as real processes", async () => {
  const source = read(LAUNCHER);
  const path = harness(source);

  assert.equal((await ran(path, ["port_of", "core"])).out.trim(), "8080", "port_of core が 8080 を出さない");
  assert.equal((await ran(path, ["port_of", "public"])).out.trim(), "8082", "port_of public が 8082 を出さない");
  assert.equal((await ran(path, ["port_of", "nope"])).code, 1, "port_of が知らない面に成功を返した");

  const seen: string[] = [];
  const server = createServer((req, res) => {
    seen.push(req.url ?? "");
    res.end("ok");
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  server.unref();
  const live = (server.address() as { port: number }).port;

  try {
    const answered = await ran(path, ["await_port", String(live), "/healthz", "5"]);
    assert.equal(answered.code, 0, `立っているポートに rc=${answered.code} を返した`);
    assert.deepEqual(seen, ["/healthz"], `渡した道が届いていない。届いたのは ${JSON.stringify(seen)}`);

    const surfaces = harness(source, `port_of() { case "$1" in live) echo ${live} ;; dead) echo 1 ;; esac; }\n`);
    const both = await ran(surfaces, ["awaited", "live", "dead"]);
    assert.ok(
      both.seconds >= 5,
      `awaited が上限を使っていない。${both.seconds} 秒で戻った。上限 ${declared(source, "SURFACE_READY_SECONDS")} 秒を渡していれば 14 秒前後、引数を落とせば 0 秒になる`,
    );
  } finally {
    await new Promise<void>((done) => server.close(() => done()));
  }

  const told = await ran(harness(source, "SURFACE_READY_SECONDS=2\nLOGDIR=/logs\nport_of() { echo 1; }\n"), [
    "awaited",
    "public",
    "gbrain",
  ]);
  assert.match(
    told.out,
    /public の待ちが満ちませんでした[^\n]*: \/logs\/core\.log\n/,
    `public は core の process が出すのに、案内が core.log を指さない: ${told.out}`,
  );
  assert.match(told.out, /gbrain の待ちが満ちませんでした[^\n]*: \/logs\/gbrain\.log\n/, told.out);

  const dead = await ran(path, ["await_port", String(live), "/healthz", "3"]);
  assert.equal(dead.code, 1, `閉じたポートに rc=${dead.code} を返した`);
  assert.ok(
    dead.seconds <= 5,
    `上限 3 秒に対して ${dead.seconds} 秒かかった。期限を probe の間でしか見ていない。上限を B+2 秒に置くのは、1 周ごとの ` +
      "手間（curl・date・sleep の超過・bash の起動）が負荷で伸びるためで、本番の門の負荷を模した走行で B+1 に対して " +
      "0.75 秒しか余裕が無かった",
  );

  const blind = await ran(harness(source, 'code_of() { printf ""; }\n'), ["await_port", String(live), "/healthz", "4"]);
  assert.equal(blind.code, 1, `訊けなかった（出力が空）ときに rc=${blind.code} を返した`);
  assert.ok(
    blind.seconds >= 2,
    `訊けなかったのに上限 4 秒で ${blind.seconds} 秒で返った。期限は date +%s の秒で見るので、上限 B 秒で保証できるのは ` +
      "B-2 秒より長く待つことまでで、上限 3 秒に 2 秒を求めると、秒の境目の直前に起きた走行が 1.1 秒で抜けて赤くなる",
  );

  for (const bad of ["abc", "0", ""]) {
    const refused = await ran(path, ["await_port", String(live), "/healthz", bad]);
    assert.equal(refused.code, 1, `上限 '${bad}' に rc=${refused.code} を返した`);
    assert.ok(refused.seconds < 3, `上限 '${bad}' で ${refused.seconds} 秒待った`);
  }
  const octal = await ran(path, ["await_port", "1", "/healthz", "08"]);
  assert.equal(octal.code, 1, `上限 08 に rc=${octal.code} を返した`);
  assert.ok(
    !octal.out.includes("value too great for base"),
    `上限 08 が 8 進として算術に入り、殻が死んだ: ${octal.out.trim()}`,
  );
});

test("every promise above has a mutation that turns it red", () => {
  const source = read(LAUNCHER);
  const prose = read(README);
  const canary = read(CANARY);
  const mutations: Array<[string, string, string, string, string]> = [
    [
      "core を待たずに公開の口を待つ",
      source.replace(/if ! await_port "\$\(port_of core\)"[^\n]*\n/, "if false; then\n"),
      prose,
      canary,
      "CORE_READY_SECONDS を使っていない",
    ],
    [
      "待ちを sleep に戻す",
      source.replace(/ {2}if ! await_port "\$\(port_of core\)"[^\n]*\n/, "  sleep 16\n  if false; then\n"),
      prose,
      canary,
      "sleep で当て推量している",
    ],
    [
      "ビルドが落ちても core を起こす",
      source.replace('/web-ui-build.log" >&2\n      return 78\n', '/web-ui-build.log" >&2\n'),
      prose,
      canary,
      "ビルドが落ちても core を起こしてしまう",
    ],
    [
      "時間切れで公開の口の待ちへ進む",
      source.replace("    stop\n    return 78\n  fi\n  awaited public\n", "    stop\n  fi\n  awaited public\n"),
      prose,
      canary,
      "公開の口の待ちへ進んでしまう",
    ],
    [
      "core を起こした後に建てる",
      source
        .replace("npm run build >", "npm run bundle >")
        .replace("  record_pid core $!\n", "  record_pid core $!\n  (cd plugins/web-ui && npm run build)\n"),
      prose,
      canary,
      "core を起こした後に web-ui を建てている",
    ],
    ["公開の口を待たない", source.replace("  awaited public\n", ""), prose, canary, "公開の口を待っていない"],
    [
      "面の待ちを sleep に戻す",
      source.replace("  awaited public\n", "  sleep 8\n"),
      prose,
      canary,
      "sleep で当て推量している",
    ],
    [
      "awaited が上限を渡さない",
      source.replace(
        'await_port "$(port_of "$surface")" / "$SURFACE_READY_SECONDS"',
        'await_port "$(port_of "$surface")" /',
      ),
      prose,
      canary,
      "awaited() が SURFACE_READY_SECONDS を使っていない",
    ],
    [
      "up が予算を使わない",
      source.replace('await_port "$(port_of public)" / "$BOOT_BUDGET_SECONDS"', 'await_port "$(port_of public)" / 3'),
      prose,
      canary,
      "up() が BOOT_BUDGET_SECONDS を使っていない",
    ],
    [
      "await_port を二重に定義する",
      source.replace("\nawaited() {", "\nawait_port() {\n  return 0\n}\n\nawaited() {"),
      prose,
      canary,
      "await_port() を一意に切り出せない",
    ],
    [
      "probe の上限を固定に戻す",
      source.replace('--max-time "${3:-$PROBE_SECONDS}"', "--max-time 3"),
      prose,
      canary,
      "code_of の待ちが呼び元から渡されていない",
    ],
    [
      "ポートを訊く場所を増やす",
      source.replace("report() {", "report() {\n  curl -s http://127.0.0.1:1/ > /dev/null\n"),
      prose,
      canary,
      "2 箇所ある",
    ],
    ["netcat で訊く", source.replace("report() {", "report() {\n  netcat -z 127.0.0.1 1\n"), prose, canary, "netcat"],
    [
      "wget で訊く",
      source.replace("report() {", "report() {\n  wget -q --spider http://127.0.0.1:1/\n"),
      prose,
      canary,
      "wget",
    ],
    [
      "反復の数で待つ輪に戻す",
      source.replace(
        '  while [ "$(date +%s)" -lt "$deadline" ]; do\n    "$@" && return 0\n    sleep 1\n  done',
        '  for _ in 1 2 3 4 5; do\n    "$@" && return 0\n    sleep 1\n  done',
      ),
      prose,
      canary,
      "反復の数で待っている輪が",
    ],
    ["PORTS から面を落とす", source.replace('PORTS="core public"', 'PORTS="core"'), prose, canary, "床が痩せた"],
    [
      "波括弧なしで面を足す",
      source.replace('  PORTS="${PORTS} gbrain"', '  PORTS="$PORTS metrics"'),
      prose,
      canary,
      "port_of が metrics を知らない",
    ],
    [
      "core の予算を番に合わせて縮める",
      source.replace("CORE_READY_SECONDS=120", "CORE_READY_SECONDS=45"),
      prose,
      canary,
      "番に合わせて縮めている",
    ],
    [
      "面の予算を消した sleep 以下にする",
      source.replace("SURFACE_READY_SECONDS=15", "SURFACE_READY_SECONDS=6"),
      prose,
      canary,
      "sleep 6 以下",
    ],
    [
      "ビルドを式から落とす",
      source.replace("+ BUILD_BUDGET_SECONDS ", "+ 0 * BUILD_BUDGET_SECONDS "),
      prose,
      canary,
      "BOOT_BUDGET_SECONDS の式が",
    ],
    [
      "番の期限を予算より短くする",
      source,
      prose,
      canary.replace("MYQM_DEADLINE:-540", "MYQM_DEADLINE:-180"),
      "番の期限 180 秒を超える",
    ],
    [
      "README から説明を消す",
      source,
      prose.replace("await_port", "AWAIT"),
      canary,
      "README が起動の順を説明していない",
    ],
  ];

  const silent: string[] = [];
  for (const [name, mutated, documented, watched, wanted] of mutations) {
    assert.ok(
      mutated !== source || documented !== prose || watched !== canary,
      `変異「${name}」が当たっていない。置換の的が動いた。**実装が変わったなら、まず実装が正しいかを確かめること。的を動かして緑にしない。**`,
    );
    const found = unmetPromises(mutated, documented, watched);
    if (!found.some((line) => line.includes(wanted)))
      silent.push(`${name} → ${found.length === 0 ? "なし" : found.join(" / ")}`);
  }
  assert.deepEqual(silent, [], `壊した約束 ${mutations.length} 本のうち鳴らなかったもの:\n${silent.join("\n")}`);
});

test("at login the LaunchAgent waits for Postgres and Docker together, inside the budget the boot already counts, and a Docker that never answers cannot hold AMATE past the deadline", () => {
  const source = read(LAUNCHER);
  const command = /<string>(ready_deadline=[^<]*)<\/string>/.exec(source)?.[1] ?? "";
  assert.match(command, /\$\{PG_READY_SECONDS\}/);
  assert.match(command, /exec \.\/deploy\/layers\/amate\/start-all\.sh supervise$/);
  const dir = mkdtempSync(join(tmpdir(), "boot-docker-hang-"));
  writeFileSync(join(dir, "pg_isready"), "#!/bin/sh\nexit 0\n", { mode: 0o755 });
  const script = command
    .replace(/&apos;/g, "'")
    .replace(/&gt;/g, ">")
    .replace(/&lt;/g, "<")
    .replace(/&amp;/g, "&")
    .replace(/\\\$/g, "$")
    .replace("${PG_READY_SECONDS}", "3")
    .replace("${PROBE_SECONDS}", "1")
    .replace("/opt/homebrew/opt/postgresql@17/bin/pg_isready", join(dir, "pg_isready"))
    .replace("exec ./deploy/layers/amate/start-all.sh supervise", "echo reached-supervise");
  const wait = (docker: string): { out: string; elapsed: number } => {
    writeFileSync(join(dir, "docker"), `#!/bin/sh\n${docker}\n`, { mode: 0o755 });
    const started = Date.now();
    const run = spawnSync("/bin/bash", ["-c", script], {
      env: { ...inheritedEnv(), PATH: `${dir}:${process.env.PATH}` },
      encoding: "utf8",
      timeout: 20_000,
    });
    return { out: `${run.stdout}${run.stderr}`, elapsed: Date.now() - started };
  };
  const down = wait("exit 1");
  assert.match(down.out, /reached-supervise/);
  assert.ok(
    down.elapsed >= 1_900,
    `AMATE started after ${down.elapsed} ms while Docker was down; the deadline is whole seconds read from date +%s, so a 3 s deadline may end anywhere after 2 s, but not before`,
  );
  const up = wait("exit 0");
  assert.ok(up.elapsed < 2_000, `AMATE waited ${up.elapsed} ms with Postgres and Docker both answering`);
  const hung = wait("sleep 30");
  assert.match(hung.out, /reached-supervise/, "the wait never handed over to supervise");
  assert.ok(hung.elapsed < 8_000, `a hung docker held the wait for ${hung.elapsed} ms against a 3 s deadline`);
});
