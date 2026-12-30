import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { addedLines } from "./fork-lines-lost.ts";
import { envReadsIn, gitTree, routesIn } from "./surfaces.ts";

const LAYER = dirname(fileURLToPath(import.meta.url));
const REPO = join(LAYER, "..", "..", "..");
export const ACKNOWLEDGED = join(LAYER, "unwatched-surface-incoming.txt");

const MIGRATION_ID = /"([a-z][a-z0-9_-]+(?:\/[a-z0-9_-]+)+\/[0-9]{4}(?:-[a-z0-9-]+)?)"/g;
const MIGRATION_FILE = /^db\/((?:migrations|fork)\/[^/]+|schema|vector)\.sql$/;
const PHRASE = /(?<=["'`>]\s*)[A-Z][a-z’']*(?: [A-Za-z’'-]+)+[.!?…:]?(?=\s*(?:["'`<]|\$\{))/g;
const SCREEN_SOURCE = /^plugins\/(?:admin|auth|portal|web-ui)\/(?:src|ui|server|public)\/.+\.(?:ts|html)$/;
const CODE = /^(?:src|plugins\/[^/]+\/(?:src|server))\/.+\.ts$/;
const PLUGIN_FILE = /^plugins\/[^/]+\/(?:src|ui|server|public)\/.+\.(?:ts|html|js)$/;
const SOURCE_FILE = /^(?:cli\/)?src\//;
const PEOPLE_DOCUMENT = /^(?:docs|adrs)\/|(?:^|\/)(?:(?:README|CHANGELOG)[^/]*|INDEX)\.md$|^(?:AGENTS|CLAUDE)\.md$/;
const TEST_FILE = /(?:^|\/)test\/|\.test\.ts$/;
const EXPORT_SOURCE = /^(?:src|cli\/src|plugins\/[^/]+\/(?:src|server|ui))\/.+\.ts$/;
const EXPORTED = /^export (?:async )?(?:function|const|class) ([A-Za-z_$][\w$]*)/gm;
const PROMISE_TESTS = ".vicara/ledger/tests.json";
const MUTATIONS = ".vicara/ledger/mutations.json";
const CHECK_RUNS = /^(?:(plugins\/(?:admin|auth|portal|web-ui))\/)?test\/[^/]+\.test\.ts$/;
const LAYER_GATES = "deploy/layers/amate/test/";
const CLI_ENV = "cli/src";

const UNCOUNTED: ReadonlyArray<{ name: string; files: RegExp; why: string }> = [
  { name: "試験", files: TEST_FILE, why: "片ではなく検査。上流が足したか変えた試験は sync.sh --check が回す" },
  {
    name: "文書",
    files: PEOPLE_DOCUMENT,
    why: "人が読む文書。AI が読む .md（SKILL.md・src の下の約束事の文）は含めない",
  },
  { name: "依存の宣言", files: /(?:^|\/)package(?:-lock)?\.json$/, why: "npm ci の後の型検査と試験が当たる" },
  {
    name: "門の設定",
    files:
      /^(?:\.oxlintrc\.json|\.prettierignore|\.prettierrc[^/]*|eslint\.config\.[cm]?js|knip\.json|tsconfig[^/]*\.json)$/,
    why: "lint の job が回す",
  },
];

export const KINDS = [
  "route",
  "migration",
  "env",
  "copy",
  "screen",
  "source",
  "route-gone",
  "env-gone",
  "screen-gone",
  "export-gone",
] as const;
type Kind = (typeof KINDS)[number];

const KIND_LABEL: Record<Kind, string> = {
  route: "API の口（src/api/routes の表の行）",
  migration: "DB の migration（db/ の SQL の file、取り込み 2 回目より前は src に綴られた id）",
  env: "読む環境変数（cli/src が読むものは鍵の頭に cli/src: を付け、core と分けて差を取る）",
  copy: "画面の英語の文（2 語以上）",
  screen: "plugin の file（画面・口）",
  source: "src と cli/src の file（種類を問わない。AI が読む .md を含み、試験と人が読む文書は除く）",
  "route-gone": "消えた API の口",
  "env-gone": "読まなくなった環境変数",
  "screen-gone": "消えた plugin の file",
  "export-gone": "木のどこからも消えた export",
};

type Gate = { files: string[]; walks: string };

const ROUTE_GATE: Gate = {
  files: ["deploy/layers/amate/test/route-auth.test.ts", "deploy/layers/amate/test/audit-call-path.test.ts"],
  walks: "src/api/routes の全部の表の全部の行に auth を求め、状態を変える行に監査を求める",
};
const MIGRATION_GATE: Gate = {
  files: [
    "deploy/layers/amate/test/migration-drift.test.ts",
    "deploy/layers/amate/test/migration-checksum-ancestry.test.ts",
  ],
  walks:
    "db/migrations と db/fork の移行（取り込み 2 回目より前は src に綴られた id）を全部、本番の DB との照合に求め、出した移行の checksum の書き換えを止める",
};
const WEB_UI_GATE: Gate = {
  files: ["plugins/web-ui/test/bare-copy.test.ts", "plugins/web-ui/test/i18n-source.test.ts"],
  walks: "plugins/web-ui/src 直下の全 .ts を歩き、t() を通らない英語の文を止め、t() の鍵に訳を求める",
};

export type Item = { kind: Kind; key: string; file: string; gate: Gate | null; phrases?: number; forkLeans?: string[] };

function git(repo: string, args: string[], input?: string): Buffer {
  return execFileSync("git", ["-c", "core.quotePath=false", ...args], {
    cwd: repo,
    input,
    maxBuffer: 1024 * 1024 * 1024,
    stdio: ["pipe", "pipe", "pipe"],
  });
}

type Found = Map<string, string>;

type Walked = "route" | "migration" | "env" | "copy" | "export";

function surfaceAt(repo: string, sha: string): Record<Walked, Found> & { plugins: Set<string> } {
  const tree = gitTree(repo, sha);
  const files = tree.files;
  const code = files.filter((f) => CODE.test(f) && !TEST_FILE.test(f));
  const copy = files.filter((f) => SCREEN_SOURCE.test(f) && !TEST_FILE.test(f) && !/\/i18n[^/]*\.ts$/.test(f));
  const exporting = files.filter((f) => EXPORT_SOURCE.test(f) && !TEST_FILE.test(f));
  const text = tree.read([...new Set([...code, ...copy, ...exporting])].sort());
  const found: Record<Walked, Found> = {
    route: routesIn(tree),
    migration: new Map(),
    env: new Map(),
    copy: new Map(),
    export: new Map(),
  };
  const note = (kind: Walked, key: string, file: string): void => {
    if (!found[kind].has(key)) found[kind].set(key, file);
  };
  for (const [name, file] of envReadsIn(tree))
    note("env", file.startsWith(`${CLI_ENV}/`) ? `${CLI_ENV}: ${name}` : name, file);
  for (const file of code)
    if (file.startsWith("src/"))
      for (const [, id] of text.get(file)!.matchAll(MIGRATION_ID)) note("migration", id!, file);
  for (const file of git(repo, ["ls-tree", "-r", "--name-only", sha, "db"]).toString("utf8").split("\n")) {
    const id = MIGRATION_FILE.exec(file)?.[1];
    if (id) note("migration", id, file);
  }
  for (const file of copy) {
    const plugin = file.split("/").slice(0, 2).join("/");
    for (const [phrase] of text.get(file)!.matchAll(PHRASE)) note("copy", `${plugin}: ${phrase}`, file);
  }
  for (const file of exporting) for (const [, name] of text.get(file)!.matchAll(EXPORTED)) note("export", name!, file);
  return { ...found, plugins: new Set(files.filter((f) => f.startsWith("plugins/")).map((f) => f.split("/")[1]!)) };
}

function present(repo: string, gate: Gate): Gate | null {
  return gate.files.every((f) => existsSync(join(repo, f))) ? gate : null;
}

type LedgerTest = { file: string; promises: string[] };

function ledgerTests(repo: string): { tests: Map<string, LedgerTest>; missing: string[]; absent: boolean } {
  const ledger = join(repo, PROMISE_TESTS);
  const tests = new Map<string, LedgerTest>();
  const missing: string[] = [];
  if (!existsSync(ledger)) return { tests, missing, absent: true };
  for (const [id, entry] of Object.entries(
    JSON.parse(readFileSync(ledger, "utf8")) as Record<string, { file?: string; promises?: string[] }>,
  )) {
    if (id.startsWith("_") || typeof entry.file !== "string") continue;
    if (existsSync(join(repo, entry.file))) tests.set(id, { file: entry.file, promises: entry.promises ?? [] });
    else missing.push(`${id} ${entry.file}`);
  }
  return { tests, missing, absent: false };
}

export function promiseTests(
  repo: string,
  root: string,
): { files: string[]; missing: string[]; unrun: string[]; absent: boolean } {
  const { tests, missing, absent } = ledgerTests(repo);
  const files = new Set<string>();
  const unrun = new Set<string>();
  for (const { file } of tests.values()) {
    const match = CHECK_RUNS.exec(file);
    if (match && (match[1] ?? ".") === root) files.add(root === "." ? file : file.slice(root.length + 1));
    else if (!match && /^(?:test|cli\/test|plugins\/[^/]+\/test)\//.test(file)) unrun.add(file);
  }
  return { files: [...files].sort(), missing, unrun: [...unrun].sort(), absent };
}

function nameOf(item: Item): string | null {
  if (item.kind === "route" || item.kind === "route-gone") return item.key.slice(item.key.indexOf(" ") + 1);
  if (item.kind === "copy") return item.key.slice(item.key.indexOf(": ") + 2);
  if (item.kind === "env" || item.kind === "env-gone") return item.key.replace(`${CLI_ENV}: `, "");
  if (item.kind === "screen" || item.kind === "screen-gone") return null;
  return item.key;
}

function spells(name: string): (text: string) => boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const whole = /^[\w$]+$/.test(name)
    ? new RegExp(`(?<![\\w$])${escaped}(?![\\w$])`)
    : new RegExp(`(?<=^|["'\`\\s])${escaped}(?=["'\`\\s]|$)`, "m");
  return (text) => whole.test(text);
}

function watchByPromises(repo: string, items: Item[]): void {
  const { tests } = ledgerTests(repo);
  const mutations = existsSync(join(repo, MUTATIONS))
    ? (JSON.parse(readFileSync(join(repo, MUTATIONS), "utf8")) as Array<{
        id: string;
        file: string;
        find: string;
        replace: string;
        expect_red: string[];
        promise: string;
      }>)
    : [];
  for (const item of items) {
    const name = item.gate ? null : nameOf(item);
    if (!name) continue;
    const hit = spells(name);
    const aimed = mutations.filter(
      (m) => m.file === item.file && (item.kind === "source" || (hit(m.find) && !hit(m.replace))),
    );
    const files = new Set<string>();
    const by = new Set<string>();
    for (const mutation of aimed)
      for (const id of mutation.expect_red) {
        const file = tests.get(id)?.file;
        if (!file || !CHECK_RUNS.test(file)) continue;
        files.add(file);
        by.add(`${mutation.promise}（変異 ${mutation.id}）`);
      }
    if (!files.size) continue;
    item.gate = {
      files: [...files].sort(),
      walks: `約束 ${[...by].sort().join("・")} がこの片を壊すと赤になる試験。sync.sh --check がその試験を回す`,
    };
  }
}

export function uncounted(repo: string, oldSha: string, newSha: string): string[] {
  const changed = git(repo, ["diff", "--name-only", "--find-renames", oldSha, newSha])
    .toString("utf8")
    .split("\n")
    .filter(Boolean);
  const walked = changed.filter(
    (f) => !TEST_FILE.test(f) && [CODE, SCREEN_SOURCE, EXPORT_SOURCE, PLUGIN_FILE].some((r) => r.test(f)),
  );
  const rest = changed.filter((f) => !walked.includes(f));
  const lines = [
    `数えなかった片: 差分の file ${changed.length} のうち、片を探した file は ${walked.length}。その中の書き換え（足しも消しもしない変更）は片に数えない`,
  ];
  const declared = new Set<string>();
  for (const { name, files, why } of UNCOUNTED) {
    const mine = rest.filter((f) => !declared.has(f) && files.test(f));
    for (const f of mine) declared.add(f);
    lines.push(`  数えない種類 ${name}: ${mine.length} file（${why}）`);
  }
  const undeclared = rest.filter((f) => !declared.has(f));
  lines.push(`  どの宣言にも当たらない file: ${undeclared.length}`);
  for (const f of undeclared) lines.push(`    ${f}`);
  return lines;
}

export function unpromisedTests(repo: string, oldSha: string, newSha: string): string[] {
  const added = git(repo, ["diff", "--name-only", "--find-renames", "--diff-filter=A", oldSha, newSha])
    .toString("utf8")
    .split("\n")
    .filter((f) => f.endsWith(".test.ts"));
  const named = new Set([...ledgerTests(repo).tests.values()].map((test) => test.file));
  const bare = added.filter((f) => !named.has(f));
  return [
    `約束の候補: 上流が足した試験 file ${added.length} のうち、約束の台帳（${PROMISE_TESTS}）が名指さないもの ${bare.length}`,
    ...bare.map((f) => `  ${f}`),
  ];
}

function forkLeansOn(repo: string, names: string[], oldSha: string, fork: string): Map<string, string[]> {
  const leans = new Map<string, string[]>();
  if (!names.length) return leans;
  const where: Array<[string, string]> = [...addedLines(repo, oldSha, fork)].map(([file, lines]) => [
    file,
    lines.join("\n"),
  ]);
  for (const file of new Set([...ledgerTests(repo).tests.values()].map((test) => test.file)))
    if (!file.startsWith(LAYER_GATES)) where.push([file, readFileSync(join(repo, file), "utf8")]);
  for (const name of names) {
    const hit = spells(name);
    const hits = where.filter(([, body]) => hit(body)).map(([file]) => file);
    if (hits.length) leans.set(name, hits);
  }
  return leans;
}

function gateFor(repo: string, kind: Kind, file: string): Gate | null {
  if (kind.endsWith("-gone")) return null;
  if (kind === "route") return present(repo, ROUTE_GATE);
  if (kind === "migration") return present(repo, MIGRATION_GATE);
  if (kind === "env") return null;
  if (/^plugins\/web-ui\/src\/[^/]+\.ts$/.test(file)) return present(repo, WEB_UI_GATE);
  return null;
}

export function newSurface(repo: string, oldSha: string, newSha: string, fork = "HEAD"): Item[] {
  const before = surfaceAt(repo, oldSha);
  const after = surfaceAt(repo, newSha);
  const added = new Set(
    git(repo, [
      "diff",
      "--name-only",
      "--find-renames=100%",
      "--diff-filter=A",
      oldSha,
      newSha,
      "--",
      "plugins",
      "src",
      "cli/src",
    ])
      .toString("utf8")
      .split("\n")
      .filter(Boolean),
  );
  const items: Item[] = [];
  for (const kind of ["route", "migration", "env", "copy"] as const)
    for (const [key, file] of after[kind])
      if (!before[kind].has(key)) items.push({ kind, key, file, gate: gateFor(repo, kind, file) });
  for (const kind of ["route", "env"] as const)
    for (const [key, file] of before[kind])
      if (!after[kind].has(key)) items.push({ kind: `${kind}-gone`, key, file, gate: null });
  for (const file of added)
    if (SOURCE_FILE.test(file) && !TEST_FILE.test(file) && !PEOPLE_DOCUMENT.test(file))
      items.push({ kind: "source", key: file, file, gate: null });
  const goneExports = [...before.export].filter(([name]) => !after.export.has(name));
  const leans = forkLeansOn(
    repo,
    goneExports.map(([name]) => name),
    oldSha,
    fork,
  );
  for (const [name, file] of goneExports)
    items.push({
      kind: "export-gone",
      key: name,
      file,
      gate: null,
      ...(leans.has(name) ? { forkLeans: leans.get(name)! } : {}),
    });
  const screens: Item[] = [];
  for (const plugin of [...after.plugins].filter((p) => !before.plugins.has(p)).sort())
    screens.push({ kind: "screen", key: `plugins/${plugin}/`, file: `plugins/${plugin}/`, gate: null });
  for (const file of added)
    if (PLUGIN_FILE.test(file) && !TEST_FILE.test(file) && before.plugins.has(file.split("/")[1]!))
      screens.push({ kind: "screen", key: file, file, gate: gateFor(repo, "screen", file) });
  for (const file of git(repo, [
    "diff",
    "--name-only",
    "--find-renames",
    "--diff-filter=D",
    oldSha,
    newSha,
    "--",
    "plugins",
  ])
    .toString("utf8")
    .split("\n")
    .filter((f) => PLUGIN_FILE.test(f) && !TEST_FILE.test(f)))
    screens.push({ kind: "screen-gone", key: file, file, gate: null });
  const unwatched = new Map(screens.filter((s) => !s.gate).map((s) => [s.file, s] as const));
  const kept = items.filter((item) => {
    const screen = item.kind === "copy" && !item.gate ? unwatched.get(item.file) : undefined;
    if (screen) screen.phrases = (screen.phrases ?? 0) + 1;
    return !screen;
  });
  watchByPromises(repo, kept);
  return [...kept, ...screens];
}

export type Ack = { kind: string; key: string; reason: string };

export function readAcknowledged(text: string): { base: string; acks: Ack[]; unreadable: string[] } {
  const acks: Ack[] = [];
  const unreadable: string[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.startsWith("#")) continue;
    const [kind, key, reason, ...rest] = line.split("\t");
    if (!KINDS.includes(kind as Kind) || !key?.trim() || !reason?.trim() || rest.length) unreadable.push(line);
    else acks.push({ kind: kind!, key, reason: reason.trim() });
  }
  return { base: /^# base ([0-9a-f]{40})$/m.exec(text)?.[1] ?? "", acks, unreadable };
}

export type Verdict = { acknowledged: Map<Item, string>; red: string[] };

export function judgeSurface(items: Item[], acknowledgedText: string, base: string): Verdict {
  const { base: stamped, acks, unreadable } = readAcknowledged(acknowledgedText);
  const red: string[] = [];
  const acknowledged = new Map<Item, string>();
  for (const line of unreadable)
    red.push(`承知の一覧の読めない行（種類<TAB>鍵<TAB>理由 の 3 欄。種類は ${KINDS.join("/")}）: ${line}`);
  let usable = acks;
  if (acks.length && !stamped) {
    red.push("承知の一覧に行があるのに # base <sha> が無い。いつの取り込みの判定か読めないので、どの行も効かせない");
    usable = [];
  } else if (acks.length && stamped !== base) {
    red.push(
      `承知の一覧は上流 ${stamped.slice(0, 8)} の取り込みで書いたもの。今回の上流は ${base.slice(0, 8)} なので期限が切れた。空にして、今回の新しい面を判定し直す`,
    );
    usable = [];
  }
  const keyOf = (kind: string, key: string): string => `${kind}\t${key}`;
  const byKey = new Map(items.map((item) => [keyOf(item.kind, item.key), item]));
  const seen = new Set<string>();
  for (const ack of usable) {
    const id = keyOf(ack.kind, ack.key);
    const item = byKey.get(id);
    if (seen.has(id)) red.push(`承知の一覧に同じ行が 2 度ある: ${ack.kind} ${ack.key}`);
    else if (!item) red.push(`承知の一覧の行が、今回の新しい面のどれも指していない: ${ack.kind} ${ack.key}`);
    else if (item.gate) red.push(`門が既に見ている面を承知の一覧に書いている（外す）: ${ack.kind} ${ack.key}`);
    else acknowledged.set(item, ack.reason);
    seen.add(id);
  }
  for (const item of items)
    if (!item.gate && !acknowledged.has(item))
      red.push(`どの門も歩かない新しい面: ${item.kind} ${item.key}  (${item.file})`);
  return { acknowledged, red };
}

function report(items: Item[], verdict: Verdict): string[] {
  const lines: string[] = [];
  for (const kind of KINDS) {
    const mine = items.filter((item) => item.kind === kind);
    lines.push(`${KIND_LABEL[kind]}: 新しく ${mine.length} 件`);
    const gates = [...new Set(mine.filter((item) => item.gate).map((item) => item.gate!))];
    for (const gate of gates) {
      const covered = mine.filter((item) => item.gate === gate);
      lines.push(`  門 ${gate.files.join("・")} が見る ${covered.length} 件（${gate.walks}）`);
      for (const item of covered) lines.push(`    ${item.key}  (${item.file})`);
    }
    for (const item of mine.filter((m) => !m.gate)) {
      const reason = verdict.acknowledged.get(item);
      const leans = item.forkLeans ? `、fork が頼っていた（${item.forkLeans.join("・")}）` : "";
      const where = (item.phrases ? `${item.file}、英語の文 ${item.phrases} 件を含む` : item.file) + leans;
      lines.push(reason ? `  ✓ 承知: ${item.key}  (${where}) — ${reason}` : `  ✗ 門なし: ${item.key}  (${where})`);
    }
  }
  return lines;
}

function main(): number {
  if (process.argv[2] === "--promise-tests") {
    const { files, missing, unrun, absent } = promiseTests(REPO, process.argv[3] ?? ".");
    if (absent) process.stderr.write(`  約束の台帳が無い（${PROMISE_TESTS}）。約束の試験は 0 本\n`);
    for (const row of missing) process.stderr.write(`✗ 約束の台帳が名指す試験 file が木に無い: ${row}\n`);
    for (const file of unrun) process.stderr.write(`  約束の試験だが点検が回さない置き場: ${file}\n`);
    for (const file of files) process.stdout.write(`${file}\n`);
    return missing.length ? 1 : 0;
  }
  const [oldSha, newSha, fork] = process.argv.slice(2);
  if (!oldSha || !newSha) {
    process.stderr.write("usage: new-surface.ts <取り込む前の上流> <取り込んだ上流> [<取り込む前の本線>]\n");
    return 2;
  }
  const [from, to] = [oldSha, newSha].map((ref) =>
    git(REPO, ["rev-parse", "--verify", `${ref}^{commit}`])
      .toString()
      .trim(),
  );
  const items = newSurface(REPO, from!, to!, fork);
  const verdict = judgeSurface(items, existsSync(ACKNOWLEDGED) ? readFileSync(ACKNOWLEDGED, "utf8") : "", to!);
  process.stdout.write(`上流 ${from!.slice(0, 8)}..${to!.slice(0, 8)} で新しく入った面\n`);
  for (const line of report(items, verdict)) process.stdout.write(`  ${line}\n`);
  for (const line of uncounted(REPO, from!, to!)) process.stdout.write(`  ${line}\n`);
  for (const line of unpromisedTests(REPO, from!, to!)) process.stdout.write(`  ${line}\n`);
  for (const line of verdict.red) process.stdout.write(`✗ ${line}\n`);
  if (verdict.red.length) {
    process.stdout.write(
      `→ 門を足して見させるか、deploy/layers/amate/unwatched-surface-incoming.txt に理由つきで 1 行ずつ書き、# base ${to} を付ける\n`,
    );
    return 1;
  }
  process.stdout.write("✓ 門の無い新しい面は、どれも承知の一覧に理由がある\n");
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
