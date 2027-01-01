import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { hashId } from "../../../src/util/crypto.ts";
import { gridsMarkdown, type GridView, type ViewGrid } from "./grid-views.ts";

const LAYER = dirname(fileURLToPath(import.meta.url));
const REPO = join(LAYER, "..", "..", "..");
const DIR = join(REPO, ".vicara", "ledger");
const README = join(LAYER, "README.md");
const MD = join(DIR, "generated", "requirements.md");
const MAP_HEADER = "| Promise | Gate | Mutations |";

export type Level = "large" | "medium";
export const CLOSED_REASONS = [
  "検査の道具の性質",
  "表示の文言だけ",
  "配備する人の命令",
  "一覧に無い裏の処理",
  "多くの操作に共通の決まり",
  "操作の一覧に無い所",
] as const;
type Requirement = {
  name: string;
  chapter?: string;
  level: Level;
  parent: string;
  applies_to?: string[];
  covers?: string[];
  surfaces?: string[];
  home?: string;
  origin: "upstream" | "amate";
  state: "current" | "planned" | "retired";
  note?: string;
};
type Promise = {
  name: string;
  ja: string;
  requirement: string;
  origin: "upstream" | "amate";
  state: "current" | "retired";
  operations: string[];
  settings: string[];
  closed?: (typeof CLOSED_REASONS)[number];
  no_target?: string;
  note?: string;
};
type Test = { file: string; name?: string; built_at_runtime?: true; runner?: string; promises: string[] };
type Mutation = {
  id: string;
  file: string;
  find: string;
  promise: string;
  runner: string;
  expect_red: string[];
};

export type Ledger = {
  requirements: Record<string, Requirement>;
  promises: Record<string, Promise>;
  tests: Record<string, Test>;
  mutations: Mutation[];
};

export function repeatedKey(text: string): string | undefined {
  const objects: (Set<string> | undefined)[] = [];
  let last = "";
  for (const [token] of text.matchAll(/"(?:[^"\\]|\\.)*"|[{}[\]:]/g)) {
    if (token === "{") objects.push(new Set());
    else if (token === "[") objects.push(undefined);
    else if (token === "}" || token === "]") objects.pop();
    else if (token === ":") {
      const keys = objects.at(-1);
      const key = JSON.parse(last) as string;
      if (keys?.has(key)) return key;
      keys?.add(key);
    }
    last = token;
  }
  return undefined;
}

export function entries<T>(file: string, text: string = readFileSync(file, "utf8")): Record<string, T> {
  const raw = JSON.parse(text) as Record<string, unknown>;
  const twice = repeatedKey(text);
  if (twice !== undefined) throw new Error(`${file}: the key ${JSON.stringify(twice)} is written twice in one object`);
  return Object.fromEntries(Object.entries(raw).filter(([key]) => !key.startsWith("_"))) as Record<string, T>;
}

export function loadLedger(): Ledger {
  return {
    requirements: entries<Requirement>(join(DIR, "requirements.json")),
    promises: entries<Promise>(join(DIR, "promises.json")),
    tests: entries<Test>(join(DIR, "tests.json")),
    mutations: JSON.parse(readFileSync(join(DIR, "mutations.json"), "utf8")) as Mutation[],
  };
}

export const LAYER_HOME = "layer";

type Walkable<C> = { rows: Record<string, { cells: Record<string, C> }> };

export type GridCells = Record<
  string,
  { tables: Array<{ rows: Record<string, { cells: Record<string, { promises?: string[] }> }> }> }
>;

export function loadGrids(): GridCells {
  return entries<GridCells[string]>(join(DIR, "grids.json"));
}

export { judgementsOf } from "./grid-views.ts";

type SupportedCell = {
  verdict?: string;
  value?: string;
  text: string;
  when?: Record<string, string>;
  otherwise?: boolean;
  branches?: SupportedCell[];
};

export function whenEntries(when: Record<string, string>): [string, string][] {
  return Object.entries(when).sort(([a], [b]) => Number(a > b) - Number(a < b));
}

export function supportSource(cell: SupportedCell): string {
  const read = [cell, ...(cell.branches ?? [])].map((j) => [
    j.when ? whenEntries(j.when) : null,
    j.otherwise ?? null,
    j.verdict ?? null,
    j.value ?? null,
    j.text,
  ]);
  return hashId([JSON.stringify(read)]);
}

export type GridViews = { grids: Record<string, ViewGrid>; views: Record<string, GridView> };

export function loadGridViews(): GridViews {
  return {
    grids: entries<ViewGrid>(join(DIR, "grids.json")),
    views: entries<GridView>(join(DIR, "grid-views.json")),
  };
}

export function cellsIn<T extends Walkable<unknown>>(grids: Record<string, { tables: T[] }>) {
  type Row = T["rows"][string];
  const out: Array<{ grid: string; table: T; rowId: string; row: Row; column: string; cell: Row["cells"][string] }> =
    [];
  for (const [grid, { tables }] of Object.entries(grids))
    for (const table of tables)
      for (const [rowId, row] of Object.entries(table.rows) as Array<[string, Row]>)
        for (const [column, cell] of Object.entries(row.cells) as Array<[string, Row["cells"][string]]>)
          out.push({ grid, table, rowId, row, column, cell });
  return out;
}

export function promiseGrids(
  ledger: Pick<Ledger, "requirements" | "promises">,
  grids: GridCells,
): Map<string, string[]> {
  const held = new Map<string, Set<string>>();
  const add = (promise: string, grid: string): void => {
    held.set(promise, (held.get(promise) ?? new Set()).add(grid));
  };
  for (const [id, p] of Object.entries(ledger.promises)) {
    const home = ledger.requirements[p.requirement]?.home;
    if (home !== undefined && home !== LAYER_HOME) add(id, home);
  }
  for (const { grid, cell } of cellsIn(grids)) for (const promise of cell.promises ?? []) add(promise, grid);
  return new Map([...held].map(([promise, set]) => [promise, [...set].sort(byNumber)]));
}

export function placementFaults(ledger: Ledger, gridCells: GridCells): string[] {
  const { requirements } = ledger;
  const grids = new Set(Object.keys(gridCells));
  const out: string[] = [];
  const homeOf = (id: string): string | undefined => requirements[id]?.home;
  for (const [id, r] of Object.entries(requirements)) {
    if (r.home !== undefined && r.home !== LAYER_HOME && !grids.has(r.home))
      out.push(`${id}: home ${r.home} is neither a grid in grids.json nor ${LAYER_HOME}`);
    if (r.home !== undefined && r.surfaces?.length)
      out.push(`${id}: lives in ${r.home}, so the surfaces it names belong to a business node and to grid rows`);
    if (
      r.state === "current" &&
      r.home !== undefined &&
      r.home !== LAYER_HOME &&
      (homeOf(r.parent) !== undefined || requirements[r.parent]?.state !== "current")
    )
      out.push(
        `${id}: lives in ${r.home}, so its parent is the current business node it governs, not ${r.parent || "the root"}`,
      );
    if (!r.parent) continue;
    if (r.home === undefined && homeOf(r.parent) !== undefined)
      out.push(`${id}: a business node hangs from ${r.parent}, which the tree no longer holds`);
    if (r.home === LAYER_HOME && homeOf(r.parent) !== LAYER_HOME)
      out.push(`${id}: a layer rule hangs from ${r.parent}, which is not a layer rule`);
  }
  return out;
}

const UNEXPLAINED_EMPTY_CEILING = 9;

export function unexplainedFaults(ledger: Ledger): string[] {
  const empty = Object.entries(ledger.promises)
    .filter(([, p]) => p.state === "current" && !p.closed && p.operations.length + p.settings.length === 0)
    .map(([id]) => id);
  if (empty.length < UNEXPLAINED_EMPTY_CEILING) return [`lower UNEXPLAINED_EMPTY_CEILING to ${empty.length}`];
  if (empty.length === UNEXPLAINED_EMPTY_CEILING) return [];
  return [
    `${empty.length} promises name no operation, setting or closed reason, over ${UNEXPLAINED_EMPTY_CEILING}; the last in the ledger: ${empty.slice(-5).join(", ")}`,
  ];
}

export const byNumber = (a: string, b: string): number => Number(a.split("-")[1]) - Number(b.split("-")[1]);
const ORIGIN = { upstream: "上流", amate: "AMATE" } as const;
const tags = (origin: keyof typeof ORIGIN, state: string): string =>
  [ORIGIN[origin], ...(state === "current" ? [] : [state])].join("、");

function mutationsOf(ledger: Ledger, promise: string): string[] {
  return ledger.mutations.filter((m) => m.promise === promise).map((m) => m.id);
}

export function testsOf(ledger: Ledger, promise: string): string[] {
  return Object.keys(ledger.tests)
    .filter((id) => ledger.tests[id]!.promises.includes(promise))
    .sort(byNumber);
}

export function checksHeldToUpstream(
  promised: { file: string; name?: string }[][],
  index: Record<string, { own?: boolean; excluded?: string }>,
  upstream: { has(file: string): boolean },
): { file: string; name?: string }[] {
  const isOwn = ({ file }: { file: string; name?: string }) => index[file]?.own === true && !upstream.has(file);
  return promised.flatMap((checks) => (checks.every(isOwn) ? checks : checks.filter((check) => !isOwn(check))));
}

export function holdingFile(ledger: Ledger, promise: string): string {
  const files = testsOf(ledger, promise).filter((id) => ledger.tests[id]!.name === undefined);
  if (files.length !== 1) throw new Error(`${promise} is held by ${files.length} test files, not one`);
  return ledger.tests[files[0]!]!.file;
}

export function promiseMap(ledger: Ledger): string[] {
  return Object.keys(ledger.promises)
    .sort(byNumber)
    .filter((id) => ledger.promises[id]!.origin === "amate" && ledger.promises[id]!.state === "current")
    .map((id) => {
      const p = ledger.promises[id]!;
      return `| ${p.ja} | \`${holdingFile(ledger, id)}\` | ${mutationsOf(ledger, id).join(", ") || "none"} |`;
    });
}

function appliedTo(ledger: Ledger, target: string): string[] {
  const lineage: string[] = [];
  for (let id = target; id; id = ledger.requirements[id]?.parent ?? "") lineage.push(id);
  return Object.keys(ledger.requirements)
    .sort(byNumber)
    .filter((id) => ledger.requirements[id]!.applies_to?.some((t) => lineage.includes(t)));
}

export function codeAreas(repo: string = REPO): string[] {
  const files = execFileSync("git", ["ls-files", "src", "plugins", "cli/src"], { cwd: repo, encoding: "utf8" }).split(
    "\n",
  );
  return [...new Set(files.filter(Boolean).map((f) => f.split("/").slice(0, 2).join("/")))].sort();
}

export const isBusinessNode = (r: { state: string; home?: string }): boolean =>
  r.state === "current" && r.home === undefined;

export function businessSurfaces(
  requirements: Record<string, { state: string; home?: string; surfaces?: string[] }>,
): Set<string> {
  return new Set(
    Object.values(requirements)
      .filter(isBusinessNode)
      .flatMap((r) => r.surfaces ?? []),
  );
}

export function coveredAreas(ledger: Ledger): Set<string> {
  return new Set(
    Object.values(ledger.requirements)
      .filter(isBusinessNode)
      .flatMap((r) => r.covers ?? []),
  );
}

function coverage(ledger: Ledger, areas: string[]): string[] {
  const claimed = coveredAreas(ledger);
  const bare = areas.filter((area) => !claimed.has(area));
  return [
    "## この木が覆う範囲",
    "",
    `コードの区分（\`src/\` と \`plugins/\` の直下の dir と file、と \`cli/src\`）${areas.length} のうち、要件が 1 つでも掛かっているのは ${areas.length - bare.length}、1 つも無いのは ${bare.length}。`,
    "要件が掛かっている区分でも、その区分の働きをすべて書いたわけではない。木に無い働きは、守られているかどうかをこの木からは言えない。",
    "",
    `要件の無い区分: ${bare.length ? bare.map((area) => `\`${area}\``).join("、") : "なし"}`,
    "",
    ...chapters(ledger),
  ];
}

function under(ledger: Ledger, root: string): string[] {
  const kids = Object.keys(ledger.requirements).filter(
    (id) =>
      ledger.requirements[id]!.parent === root && ledger.requirements[id]!.home === ledger.requirements[root]!.home,
  );
  return [root, ...kids.flatMap((kid) => under(ledger, kid))];
}

const CHAPTER_KINDS = ["L", "B", "X"];

function chapterOrder(chapter: string): number {
  const kind = CHAPTER_KINDS.indexOf(chapter.charAt(0));
  return (kind === -1 ? CHAPTER_KINDS.length : kind) * 1000 + Number(chapter.slice(1) || 0);
}

function chapters(ledger: Ledger): string[] {
  const roots = Object.keys(ledger.requirements)
    .filter((id) => ledger.requirements[id]!.level === "large" && isBusinessNode(ledger.requirements[id]!))
    .sort(
      (a, b) =>
        chapterOrder(ledger.requirements[a]!.chapter ?? "") - chapterOrder(ledger.requirements[b]!.chapter ?? ""),
    );
  const lines = roots.map((root) => {
    const r = ledger.requirements[root]!;
    const tree = new Set(under(ledger, root));
    const held = Object.values(ledger.promises).filter((p) => p.state === "current" && tree.has(p.requirement));
    const upstream = held.filter((p) => p.origin === "upstream").length;
    return {
      held: held.length,
      line: `- ${r.chapter ?? ""} ${root} ${r.name}: 区分 ${r.covers?.length ?? 0}、約束 ${held.length}（上流 ${upstream}、AMATE ${held.length - upstream}）`,
    };
  });
  return [
    `業務の木の親要件（章）${roots.length} のうち、約束が 1 つでもあるのは ${lines.filter((l) => l.held > 0).length}。`,
    "",
    ...lines.map((l) => l.line),
    "",
  ];
}

export function requirementsMarkdown(
  ledger: Ledger,
  areas: string[] = codeAreas(),
  gridCells: GridCells = loadGrids(),
  gridViews: GridViews = loadGridViews(),
): string {
  const { requirements, promises } = ledger;
  const belongs = promiseGrids(ledger, gridCells);
  const children = (parent: string, home: string | undefined): string[] =>
    Object.keys(requirements)
      .filter((id) => requirements[id]!.parent === parent && requirements[id]!.home === home)
      .sort(byNumber);
  const out = [
    "# 要件の木 —— **生成物。手で書かない**",
    "",
    "正本は `.vicara/ledger/` の `requirements.json`・`promises.json`・`tests.json`。",
    "直すときは JSON を直し、`node deploy/layers/amate/requirements.ts --write` を走らせる。",
    "要件の置き場は 3 つ。業務の木（`home` の無い要件）、升（`home` が `grids.json` の升の番号。横に掛かる決まりで、`parent` はその決まりが掛かる業務の節）、層の決まり（`home` が `layer`。開発の決まりで、層の門が持つ）。",
    "",
    ...coverage(ledger, areas),
    "## 要件",
    "",
  ];
  const walk = (id: string, depth: number): void => {
    const r = requirements[id]!;
    const pad = "  ".repeat(depth);
    out.push(`${pad}- **${id} ${r.name}**（${tags(r.origin, r.state)}）`);
    if (r.covers?.length) out.push(`${pad}  - 区分: ${r.covers.map((area) => `\`${area}\``).join("、")}`);
    if (r.surfaces?.length) out.push(`${pad}  - 面: ${r.surfaces.map((surface) => `\`${surface}\``).join("、")}`);
    for (const target of r.applies_to ?? [])
      out.push(`${pad}  - 適用 → ${target} ${requirements[target]?.name ?? "（無い要件）"}`);
    for (const pid of Object.keys(promises)
      .filter((p) => promises[p]!.requirement === id)
      .sort(byNumber)) {
      const p = promises[pid]!;
      const checks = testsOf(ledger, pid).map((tid) => {
        const t = ledger.tests[tid]!;
        return `${tid} \`${t.file}\`${t.name ? ` \`${t.name}\`` : ""}`;
      });
      const held = belongs.get(pid) ?? [];
      const grids = held.length ? `、升 ${held.join("・")}` : "";
      out.push(
        `${pad}  - ${pid} ${p.ja}（${tags(p.origin, p.state)}）—— 変異 ${mutationsOf(ledger, pid).length} 本${grids}`,
      );
      for (const check of checks) out.push(`${pad}    - 検査 ${check}`);
    }
    for (const child of children(id, r.home)) walk(child, depth + 1);
  };
  for (const root of children("", undefined)) walk(root, 0);
  const grids = [
    ...new Set(Object.values(requirements).flatMap((r) => (r.home && r.home !== LAYER_HOME ? [r.home] : []))),
  ].sort(byNumber);
  const homes = Object.values(requirements).some((r) => r.home === LAYER_HOME) ? [...grids, LAYER_HOME] : grids;
  for (const home of homes) {
    out.push("", home === LAYER_HOME ? "## 層の決まり" : `## 升 ${home} に移した要件`, "");
    const heads = Object.keys(requirements)
      .filter((id) => requirements[id]!.home === home && requirements[requirements[id]!.parent]?.home !== home)
      .sort(byNumber);
    for (const head of heads) {
      const owner = requirements[head]!.parent;
      if (owner) out.push(`- 掛かる業務の節: ${owner} ${requirements[owner]!.name}`);
      walk(head, owner ? 1 : 0);
    }
  }
  out.push("", ...gridsMarkdown(gridViews.grids, gridViews.views, byNumber));
  out.push("## 適用で被さる要件", "");
  for (const id of Object.keys(requirements).sort(byNumber)) {
    if (requirements[id]!.level !== "medium") continue;
    const applied = appliedTo(ledger, id);
    if (applied.length)
      out.push(`- ${id} ${requirements[id]!.name} ← ${applied.map((a) => `${a} ${requirements[a]!.name}`).join("、")}`);
  }
  return `${out.join("\n")}\n`;
}

export function withMap(readme: string, rows: string[]): string {
  const lines = readme.split("\n");
  const start = lines.indexOf(MAP_HEADER);
  if (start === -1) throw new Error("the promise map is gone from the layer README");
  let end = start + 2;
  while (lines[end]?.startsWith("| ")) end += 1;
  return [...lines.slice(0, start + 2), ...rows, ...lines.slice(end)].join("\n");
}

function main(): number {
  const ledger = loadLedger();
  const md = requirementsMarkdown(ledger);
  const readme = withMap(readFileSync(README, "utf8"), promiseMap(ledger));
  if (process.argv.includes("--write")) {
    writeFileSync(MD, md);
    writeFileSync(README, readme);
    return 0;
  }
  const stale = [
    ...(readFileSync(MD, "utf8") === md ? [] : [MD]),
    ...(readFileSync(README, "utf8") === readme ? [] : [README]),
  ];
  for (const file of stale) process.stderr.write(`✗ 生成物が正本と食い違う: ${file}\n`);
  return stale.length ? 1 : 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main());
}
