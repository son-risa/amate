import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { REPO } from "./route-tables.ts";
import {
  businessSurfaces,
  cellsIn,
  entries,
  isBusinessNode,
  judgementsOf,
  loadLedger,
  promiseGrids,
  supportSource,
  whenEntries,
  type Ledger,
} from "../requirements.ts";
import {
  GRID_KNOB_KINDS,
  KNOB_GRID,
  SURFACE_KINDS,
  catalog,
  fileAt,
  knobsIn,
  relaysIn,
  workTree,
} from "../surfaces.ts";
import { treeBase } from "./audit-path.ts";

const LAYER = join(REPO, "deploy/layers/amate");
const LEDGER = join(REPO, ".vicara/ledger");
const GRIDS = join(LEDGER, "grids.json");
const CHECKS = join(LEDGER, "cell-checks.jsonl");
const UNSETTLED_DOOR = join(LAYER, "grids-unsettled-incoming.txt");
const PLUGIN_ROUTE_RENAMES = (
  JSON.parse(readFileSync(join(LEDGER, "plugin-routes.json"), "utf8")) as { renamed: Renames }
).renamed;
const MAINLINE = "refs/remotes/origin/main";
const mainlineLedger = (base: string, name: string): string | null =>
  fileAt(base, `.vicara/ledger/${name}`, REPO) ?? fileAt(base, `deploy/layers/amate/ratchet/${name}`, REPO);

const GRID_TABLE: Record<string, string> = {
  "GRD-1": "権限",
  "GRD-2": "会話の種類",
  "GRD-3": "言葉",
  "GRD-4": "監査",
  "GRD-5": "鍵",
  "GRD-6": "失敗",
  "GRD-7": "耐久",
  "GRD-8": "モデルの実行",
  "GRD-9": "構え",
  "GRD-10": "外への通信",
  "GRD-11": "画面メニュー",
  "GRD-12": "門",
};
const SCREEN_GRID = "GRD-11";
const STANCE_GRID = "GRD-1";
const SCREEN_KINDS = ["web-ui-view", "admin-view"];
const VERDICTS = ["許", "断", "働き無し", "未確かめ"];
const SAME = "変わらない";
const STANCE_VERDICTS = ["許", "断", SAME, "未確かめ"];
const MEANS = ["試験", "読み", "観測"];
const DECIDED = ["許", "断", "働き無し", SAME];
const decided = (judgement: Cell | undefined): boolean => DECIDED.includes(judgement?.verdict ?? "");
const AUTHORS = ["AI", "人"];
const CHECK_FIELDS = ["cell", "means", "not_seen", "commit", "by", "minutes", "at"];
const BACKED = ["許", "断"];
const REASONS = ["作る前"];

type Cite = { file: string; from: number; to: number };
type Cell = {
  verdict?: string;
  reason?: string;
  note?: string;
  evidence?: Cite[];
  promises?: string[];
  text: string;
  when?: Record<string, string>;
  otherwise?: boolean;
  picks?: string[];
  branches?: Cell[];
  value?: string;
  at?: string;
  commit?: string;
  decided_by?: string[];
  support?: { text: string; of: string; settings?: string[] };
};
type Row = { name: string; requirement?: string; surfaces?: string[]; cells: Record<string, Cell> };
type Table = {
  rows_are: string;
  read_at: string;
  tree_rows?: boolean;
  unrevised?: boolean;
  columns: string[];
  fact_columns?: Record<string, string>;
  rows: Record<string, Row>;
  retired?: Record<string, string>;
};
type Grid = {
  name: string;
  verdicts: Record<string, string>;
  column_verdicts?: Record<string, Record<string, string>>;
  stances?: string[];
  column_meanings?: Record<string, string>;
  supported?: boolean;
  tables: Table[];
};
type Grids = Record<string, Grid>;
type Requirements = Record<string, { parent: string; state: string; home?: string; surfaces?: string[] }>;
type Check = Record<string, unknown>;
type Unsettled = { kind: "stray" | "cell"; key: string };
type Renames = Record<string, string[]>;
type Promises = Record<string, { state: string }>;
type Context = {
  requirements: Requirements;
  promises: Promises;
  files: Set<string>;
  surfaces: Set<string>;
  knobs: Map<string, readonly string[] | null>;
};
type Reading = {
  commits: Set<string>;
  body: (commit: string, file: string) => string | undefined;
};

function backed(cell: Cell): boolean {
  if (cell.evidence?.length || cell.promises?.length)
    return BACKED.includes(cell.verdict ?? "") || cell.verdict === "働き無し";
  return cell.verdict === "働き無し" && REASONS.includes(cell.reason ?? "");
}

const OWN = ["verdict", "reason", "evidence", "when", "otherwise", "picks"] as const;

function isSurfaceName(value: string): boolean {
  return (SURFACE_KINDS as readonly string[]).includes(value.slice(0, value.indexOf(":")));
}

function branchFaults(at: string, branches: Cell[], ctx: Context): string[] {
  const out: string[] = [];
  if (branches.length < 2)
    out.push(`${at}: a cell with branches holds at least one branch with when and the otherwise branch`);
  branches.forEach((branch, i) => {
    const where = `${at} branch ${i}`;
    const last = i === branches.length - 1;
    if (branch.branches) out.push(`${where}: a branch holds no branches`);
    if (branch.promises) out.push(`${where}: promises sit on the cell, not on a branch`);
    if (branch.support !== undefined) out.push(`${where}: support sits on the cell and covers every branch`);
    if (last && branch.otherwise !== true) out.push(`${where}: the last branch is the otherwise branch`);
    if (!last && branch.otherwise !== undefined) out.push(`${where}: only the last branch is the otherwise branch`);
    if (last && branch.when !== undefined) out.push(`${where}: the otherwise branch holds no when`);
    if (!last && !Object.keys(branch.when ?? {}).length)
      out.push(`${where}: a branch names the knobs it holds in when`);
    for (const [knob, value] of Object.entries(branch.when ?? {})) {
      if (typeof value !== "string") {
        out.push(`${where}: when gives ${knob} ${JSON.stringify(value)}, and a knob's value is one string`);
        continue;
      }
      const values = ctx.knobs.get(knob);
      if (values === undefined) out.push(`${where}: when names ${knob}, which is no knob the catalog counts`);
      else if (values !== null && !values.includes(value))
        out.push(`${where}: when gives ${knob} the value ${value}, which is none of ${values.join("・")}`);
      if (isSurfaceName(value) && !ctx.surfaces.has(value))
        out.push(`${where}: when gives ${knob} the value ${value}, which the catalog does not hold`);
    }
    branches.slice(0, i).forEach((earlier, j) => {
      const held = Object.entries(earlier.when ?? {});
      if (held.length && !last && held.every(([knob, value]) => branch.when?.[knob] === value))
        out.push(`${where}: branch ${j} holds every knob this branch holds, so this branch is never reached`);
    });
  });
  return out;
}

const COMMIT_ID = /^[0-9a-f]{7,40}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const FACT_FIELDS: Record<string, string[]> = {
  seen: ["value", "at", "commit", "text", "support"],
  read: ["value", "evidence", "text", "support"],
  quoted: ["value", "evidence", "text", "support"],
};
const isFactKind = (kind: unknown): kind is string => typeof kind === "string" && Object.hasOwn(FACT_FIELDS, kind);

function factFaults(at: string, cell: Cell, kind: string, ctx: Context): string[] {
  const out: string[] = [];
  if (!cell.value?.trim()) out.push(`${at}: a fact column holds its fact in value`);
  if (!cell.text?.trim()) out.push(`${at}: a cell needs its text`);
  if (kind === "seen") {
    if (!DAY.test(cell.at ?? "")) out.push(`${at}: a value seen names the day it was read, as at`);
    if (!COMMIT_ID.test(cell.commit ?? ""))
      out.push(`${at}: a value seen names the commit production ran when it was read, as commit`);
  } else {
    if (!cell.evidence?.length) out.push(`${at}: a value read from the code names its lines, as evidence`);
    for (const cite of cell.evidence ?? []) out.push(...citeFaults(at, cite, ctx));
  }
  for (const key of Object.keys(cell))
    if (!FACT_FIELDS[kind]!.includes(key)) out.push(`${at}: a fact is not a verdict, so it holds no ${key}`);
  return out;
}

const lineCount = (body: string): number => (body === "" ? 0 : body.split("\n").length - (body.endsWith("\n") ? 1 : 0));

const linesOf = (ctx: Reading, commit: string, cite: Cite): string | undefined =>
  ctx
    .body(commit, cite.file)
    ?.split("\n")
    .slice(cite.from - 1, cite.to)
    .join("\n");

type Stance = { column: string; deciders: string[] };

const TEXT_CITE = /(?<![\w/.-])((?:deploy|src|plugins|cli|test)\/[\w./-]+\.\w+):(\d+(?:-\d+)?(?:,\d+(?:-\d+)?)*)/g;

function textCites(text: string): { shown: string; file: string; from: number; to: number }[] {
  return [...text.matchAll(TEXT_CITE)].flatMap(([, file, spans]) =>
    spans!.split(",").map((span) => {
      const [from, to = from] = span.split("-").map(Number);
      return { shown: `${file}:${span}`, file: file!, from: from!, to: to! };
    }),
  );
}

function judgementFaults(at: string, cell: Cell, ctx: Context, stance?: Stance): string[] {
  const out: string[] = [];
  const allowed = stance ? STANCE_VERDICTS : VERDICTS;
  if (!allowed.includes(cell.verdict ?? ""))
    out.push(`${at}: verdict ${JSON.stringify(cell.verdict)} is none of ${allowed.join("・")}`);
  if (!cell.text?.trim()) out.push(`${at}: a cell needs its text`);
  const rest = cell.verdict ? cell.text?.slice(cell.verdict.length) : undefined;
  if (
    stance &&
    cell.verdict &&
    (!cell.text?.startsWith(cell.verdict) || !(rest === "" || rest?.startsWith("（") || rest?.startsWith("。")))
  )
    out.push(`${at}: a stance cell's text opens with its verdict ${cell.verdict} and then （, 。 or nothing`);
  const named = cell.decided_by;
  if (named !== undefined && !(stance && cell.verdict === SAME))
    out.push(`${at}: only a ${SAME} stance cell names decided_by`);
  if (
    stance &&
    cell.verdict === SAME &&
    !(
      Array.isArray(named) &&
      named.length &&
      new Set(named).size === named.length &&
      named.every((other) => other !== stance.column && stance.deciders.includes(other))
    )
  )
    out.push(
      `${at}: a ${SAME} cell's decided_by names stance columns of this row, each once, whose verdict is 許 or 断`,
    );
  for (const cite of cell.evidence ?? []) out.push(...citeFaults(at, cite, ctx));
  if (cell.verdict !== "未確かめ")
    for (const { shown, file, from, to } of textCites(cell.text ?? ""))
      if (!(cell.evidence ?? []).some((cite) => cite.file === file && cite.from <= from && to <= cite.to))
        out.push(`${at}: the text cites ${shown}, which its evidence does not hold`);
  for (const pick of cell.picks ?? [])
    if (!ctx.surfaces.has(pick)) out.push(`${at}: picks ${pick}, which the catalog does not hold`);
  if (new Set(cell.picks ?? []).size !== (cell.picks ?? []).length) out.push(`${at}: picks a surface twice`);
  if (cell.reason !== undefined && (cell.verdict !== "働き無し" || !REASONS.includes(cell.reason)))
    out.push(
      `${at}: a reason is one of ${REASONS.join("・")}, the forms no file:line can back, and only a 働き無し cell gives one`,
    );
  if (cell.verdict !== "未確かめ" && cell.verdict !== SAME && !backed(cell))
    out.push(
      `${at}: a ${cell.verdict} cell needs a file:line or a promise behind it${cell.verdict === "働き無し" ? ", or a reason" : ""}`,
    );
  return out;
}

const shownCite = (cite: Cite): string => `${cite.file}:${cite.from}-${cite.to}`;
const isRange = (cite: Cite): boolean =>
  Number.isInteger(cite.from) && Number.isInteger(cite.to) && cite.from >= 1 && cite.to >= cite.from;

function citeFaults(at: string, cite: Cite, ctx: Context): string[] {
  if (!isRange(cite)) return [`${at}: evidence ${shownCite(cite)} is not a line range`];
  if (!ctx.files.has(cite.file)) return [`${at}: evidence ${shownCite(cite)} names a file the tree does not track`];
  return [];
}

function readCiteFaults(at: string, cite: Cite, commit: string, ctx: Reading): string[] {
  if (!isRange(cite)) return [];
  const body = ctx.body(commit, cite.file);
  if (body === undefined) return [`${at}: evidence ${shownCite(cite)} names a file ${commit} does not hold`];
  const length = lineCount(body);
  if (cite.to > length)
    return [`${at}: evidence ${shownCite(cite)} runs past the end of the file at ${commit} (${length} lines)`];
  return [];
}

function readingFaults(grids: Grids, ctx: Reading): string[] {
  const out: string[] = [];
  for (const [id, grid] of Object.entries(grids))
    for (const [at, table] of grid.tables.entries())
      if (!ctx.commits.has(table.read_at))
        out.push(`${id} table ${at}: read_at ${table.read_at} is not a commit this tree grew from`);
  for (const { grid, table, rowId, column, cell } of cellsIn(grids)) {
    const where = `${grid} ${rowId} ${column}`;
    for (const [i, { evidence }] of judgementsOf(cell).entries()) {
      const at = cell.branches ? `${where} branch ${i}` : where;
      for (const cite of evidence ?? []) out.push(...readCiteFaults(at, cite, table.read_at, ctx));
    }
    const kind = table.fact_columns?.[column];
    const { value } = cell;
    if (
      kind === "quoted" &&
      value?.trim() &&
      !(cell.evidence ?? []).some((cite) => linesOf(ctx, table.read_at, cite)?.includes(value))
    )
      out.push(`${where}: a quoted value appears in the lines it names, and ${JSON.stringify(value)} does not`);
  }
  return out;
}

const READER_WORDS = new Set(["AMATE", "Slack", "IdP", "IP", "URL"]);
const NAME = /[A-Za-z0-9_-]+/g;
const WORD = /[A-Za-z0-9_]*[A-Za-z][A-Za-z0-9_]*/g;

function supportFaults(at: string, cell: Cell, supported: boolean, ctx: Context): string[] {
  const support = cell.support;
  if (support === undefined)
    return supported ? [`${at}: a cell of a supported grid holds support, the text the help desk reads`] : [];
  if (typeof support?.text !== "string" || !support.text.trim()) return [`${at}: support needs its text`];
  const out: string[] = [];
  const of = supportSource(cell);
  if (support.of !== of)
    out.push(
      `${at}: support was written for the cell as it read before (of ${support.of}, now ${of}); rewrite it from the cell and set of to ${of}`,
    );
  const settings = support.settings === undefined ? [] : support.settings;
  if (!Array.isArray(settings) || !settings.every((setting) => typeof setting === "string"))
    return [...out, `${at}: support lists its settings as a list of knobs`];
  for (const setting of settings)
    if (!ctx.knobs.has(setting)) out.push(`${at}: support lists ${setting}, which is no knob the catalog counts`);
  if (new Set(settings).size !== settings.length) out.push(`${at}: support lists a setting twice`);
  const named = new Set(settings.map((setting) => setting.slice(setting.indexOf(":") + 1)));
  const unnamed = (support.text.match(NAME) ?? []).filter((name) => !named.has(name));
  for (const word of new Set(unnamed.flatMap((name) => name.match(WORD) ?? [])))
    if (!READER_WORDS.has(word))
      out.push(
        `${at}: support names ${word}, which the help desk cannot read; a setting it names is listed in settings`,
      );
  return out;
}

const isKnob = (surface: string): boolean => GRID_KNOB_KINDS.includes(surface.slice(0, surface.indexOf(":")));

function rowFaults(
  where: string,
  row: Row,
  table: Table,
  ctx: Context,
  bound: Set<string>,
  grid: string,
  stances: string[],
  supported: boolean,
): string[] {
  const out: string[] = [];
  for (const surface of row.surfaces ?? [])
    if (!isKnob(surface)) {
      if (!bound.has(surface)) out.push(`${where}: names ${surface}, which no current business node names`);
    } else if (grid !== KNOB_GRID) out.push(`${where}: names the knob ${surface}, which a row of ${KNOB_GRID} binds`);
    else if (!ctx.surfaces.has(surface))
      out.push(`${where}: names the knob ${surface}, which the catalog does not hold`);
  if (new Set(row.surfaces ?? []).size !== (row.surfaces ?? []).length) out.push(`${where}: names a surface twice`);
  if (!row.name?.trim()) out.push(`${where}: a row needs a name`);
  if (row.requirement === undefined) {
    if (table.tree_rows) out.push(`${where}: this table's rows come from the business tree, so each names a node`);
  } else if (!ctx.requirements[row.requirement]) out.push(`${where}: ${row.requirement} is not a requirement`);
  else if (ctx.requirements[row.requirement]!.state !== "current")
    out.push(`${where}: ${row.requirement} is not a current requirement`);
  else if (ctx.requirements[row.requirement]!.home !== undefined)
    out.push(
      `${where}: ${row.requirement} lives in ${ctx.requirements[row.requirement]!.home}, outside the business tree`,
    );
  const held = Object.keys(row.cells ?? {});
  const missing = table.columns.filter((column) => !held.includes(column));
  const extra = held.filter((column) => !table.columns.includes(column));
  if (missing.length) out.push(`${where}: no cell for ${missing.join(", ")}`);
  if (extra.length) out.push(`${where}: a cell for ${extra.join(", ")}, which is not a column`);
  const own = stances.filter((column) => table.columns.includes(column));
  const deciders = own.filter(
    (column) =>
      !row.cells?.[column]?.branches &&
      (row.cells?.[column]?.verdict === "許" || row.cells?.[column]?.verdict === "断"),
  );
  for (const [column, cell] of Object.entries(row.cells ?? {})) {
    const at = `${where} ${column}`;
    out.push(...supportFaults(at, cell, supported, ctx));
    const kind = Object.entries(table.fact_columns ?? {}).find(([name]) => name === column)?.[1];
    if (kind !== undefined) {
      if (isFactKind(kind)) out.push(...factFaults(at, cell, kind, ctx));
      continue;
    }
    if (
      [cell, ...(cell.branches ?? [])].some(
        (j) => j.value !== undefined || j.at !== undefined || j.commit !== undefined,
      )
    )
      out.push(`${at}: a fact belongs to a column the table declares a fact column`);
    for (const promise of cell.promises ?? []) {
      if (!ctx.promises[promise]) out.push(`${at}: ${promise} is not a promise`);
      else if (ctx.promises[promise]!.state !== "current") out.push(`${at}: ${promise} is not a current promise`);
    }
    if (cell.branches) {
      if (!cell.text?.trim()) out.push(`${at}: a cell needs its text`);
      for (const key of OWN)
        if (cell[key] !== undefined)
          out.push(`${at}: a cell with branches holds its ${key} in each branch, not its own`);
      out.push(...branchFaults(at, cell.branches, ctx));
    } else if (cell.when !== undefined || cell.otherwise !== undefined)
      out.push(`${at}: when and otherwise belong to a branch`);
    const stance = stances.includes(column) && !table.unrevised ? { column, deciders } : undefined;
    if (stance && cell.branches) out.push(`${at}: a stance cell holds no branches; its text tells where it parts`);
    judgementsOf(cell).forEach((judgement, i) =>
      out.push(...judgementFaults(cell.branches ? `${at} branch ${i}` : at, judgement, ctx, stance)),
    );
  }
  if (
    own.length &&
    own.every((column) => row.cells[column] && judgementsOf(row.cells[column]!).every((j) => j.verdict === SAME))
  )
    out.push(
      `${where}: every stance is ${SAME}, so no one's stance decides this operation; it belongs in the list of missing operations, not in ${grid}`,
    );
  return out;
}

function gridFaults(grids: Grids, ctx: Context): string[] {
  const out: string[] = [];
  const ids = Object.keys(grids);
  for (const [id, name] of Object.entries(GRID_TABLE))
    if (grids[id]?.name !== name)
      out.push(`${id} is the grid ${name}, and the ledger has ${grids[id]?.name ?? "none"}`);
  for (const id of ids) if (!(id in GRID_TABLE)) out.push(`${id} is not one of the grids`);
  const rowIds = new Set<string>();
  const retired = retiredOf(grids);
  const bound = businessSurfaces(ctx.requirements);
  for (const [id, grid] of Object.entries(grids)) {
    const stances = grid.stances ?? [];
    const meant = stances.length ? [...VERDICTS, SAME] : VERDICTS;
    if (JSON.stringify(Object.keys(grid.verdicts ?? {}).sort()) !== JSON.stringify([...meant].sort()))
      out.push(`${id}: verdicts must say what each of ${meant.join("・")} means in this grid`);
    if (id === STANCE_GRID && !stances.length)
      out.push(`${id}: stances names the columns that are a person's or a run's stance`);
    if (id !== STANCE_GRID && (grid.stances || grid.column_meanings))
      out.push(`${id}: only ${STANCE_GRID} reads its columns as stances`);
    const all = new Set((grid.tables ?? []).flatMap((t) => t.columns ?? []));
    for (const column of stances) if (!all.has(column)) out.push(`${id}: stances names ${column}, which no table has`);
    if (stances.length) {
      for (const column of all) {
        const meaning: unknown = Object.hasOwn(grid.column_meanings ?? {}, column)
          ? grid.column_meanings![column]
          : undefined;
        if (typeof meaning !== "string" || !meaning.trim())
          out.push(`${id}: column_meanings says who or what the column ${column} is`);
      }
      for (const column of Object.keys(grid.column_meanings ?? {}))
        if (!all.has(column)) out.push(`${id}: column_meanings names ${column}, which no table has`);
    }
    if (grid.supported !== undefined && grid.supported !== true)
      out.push(`${id}: supported is true, on a grid whose every cell holds support`);
    if (!grid.tables?.length) out.push(`${id}: a grid needs a table`);
    for (const [column, meanings] of Object.entries(grid.column_verdicts ?? {})) {
      if (!all.has(column)) out.push(`${id}: column_verdicts names ${column}, which no table has`);
      for (const verdict of Object.keys(meanings))
        if (!VERDICTS.includes(verdict)) out.push(`${id}: column_verdicts gives ${column} a verdict ${verdict}`);
      if (stances.includes(column)) out.push(`${id}: ${column} is a stance, and a stance reads the grid's verdicts`);
    }
    const rowNames = new Set<string>();
    for (const [at, table] of (grid.tables ?? []).entries()) {
      const where = `${id} table ${at}`;
      if (!table.rows_are?.trim()) out.push(`${where}: rows_are says what a row is`);
      if (table.unrevised !== undefined && (table.unrevised !== true || !stances.length))
        out.push(`${where}: unrevised is true, on a table of ${STANCE_GRID} not yet read under its stance rules`);
      if (!table.columns?.length) out.push(`${where}: a table needs columns`);
      if (new Set(table.columns).size !== table.columns?.length) out.push(`${where}: a column is named twice`);
      const facts = table.fact_columns;
      if (facts !== undefined && (typeof facts !== "object" || facts === null || Array.isArray(facts)))
        out.push(`${where}: fact_columns maps each fact column to its kind`);
      for (const [column, kind] of Object.entries(facts ?? {})) {
        if (!table.columns?.includes(column)) out.push(`${where}: fact_columns names ${column}, which is not a column`);
        if (!isFactKind(kind))
          out.push(
            `${where}: fact_columns gives ${column} the kind ${JSON.stringify(kind)}, which is none of ${Object.keys(FACT_FIELDS).join("・")}`,
          );
        if (Object.hasOwn(grid.column_verdicts ?? {}, column))
          out.push(`${where}: ${column} holds facts, so it gives no verdicts`);
        if (stances.includes(column)) out.push(`${where}: ${column} is a stance, so it gives verdicts, not facts`);
      }
      if (!Object.keys(table.rows ?? {}).length) out.push(`${where}: a table needs rows`);
      for (const [rowId, row] of Object.entries(table.rows ?? {})) {
        if (rowId !== `ROW-${Number(rowId.slice(4))}`) out.push(`${where} ${rowId}: a row id is ROW- and a number`);
        if (rowIds.has(rowId)) out.push(`${rowId}: a row id is used twice`);
        rowIds.add(rowId);
        if (rowNames.has(row.name)) out.push(`${id} ${rowId}: the row name ${row.name} is used twice in this grid`);
        rowNames.add(row.name);
        out.push(...rowFaults(`${id} ${rowId}`, row, table, ctx, bound, id, stances, grid.supported === true));
      }
    }
  }
  for (const [rowId, words] of retired) {
    if (rowIds.has(rowId)) out.push(`${rowId}: a retired row is still a row`);
    if (typeof words !== "string" || !words.trim()) out.push(`${rowId}: a retired row holds the words that retired it`);
  }
  return out;
}

function cellsOf(grids: Grids): Map<string, Cell> {
  return new Map(cellsIn(grids).map(({ rowId, column, cell }) => [`${rowId} ${column}`, cell]));
}

function retiredOf(grids: Grids): Map<string, string> {
  return new Map(Object.values(grids).flatMap((g) => (g.tables ?? []).flatMap((t) => Object.entries(t.retired ?? {}))));
}

function leansOnGone(row: Row, ctx: Pick<Context, "files" | "promises">): boolean {
  return Object.values(row.cells).some((cell) =>
    [cell, ...(cell.branches ?? [])].some(
      (held) =>
        held.evidence?.some((cite) => !ctx.files.has(cite.file)) ||
        held.promises?.some((promise) => ctx.promises[promise]?.state !== "current"),
    ),
  );
}

function rowsOf(grids: Grids, only?: string): Array<[string, Row]> {
  return Object.entries(grids)
    .filter(([id]) => only === undefined || id === only)
    .flatMap(([, g]) => g.tables.flatMap((t) => Object.entries(t.rows)));
}

function homed(requirements: Requirements): (surface: string, node: string) => boolean {
  const namers = new Map<string, string[]>();
  for (const [id, r] of Object.entries(requirements))
    if (isBusinessNode(r))
      for (const surface of r.surfaces ?? []) namers.set(surface, [...(namers.get(surface) ?? []), id]);
  const under = (id: string, node: string): boolean => {
    for (let at = id; at; at = requirements[at]?.parent ?? "") if (at === node) return true;
    return false;
  };
  return (surface, node) => (namers.get(surface) ?? []).some((id) => under(id, node));
}

const isScreen = (surface: string): boolean => SCREEN_KINDS.includes(surface.slice(0, surface.indexOf(":")));

function screenFaults(grids: Grids, surfaces: Set<string>): string[] {
  const out: string[] = [];
  const listed = [...surfaces].filter(isScreen);
  for (const kind of SCREEN_KINDS)
    if (!listed.some((s) => s.startsWith(`${kind}:`)))
      out.push(`the catalog lists no ${kind}; its anchor moved, and no screens is not read as zero rows`);
  const held = new Set<string>();
  const tablesOf = new Map<string, number[]>();
  for (const [at, table] of (grids[SCREEN_GRID]?.tables ?? []).entries()) {
    const kinds = new Set<string>();
    for (const [rowId, row] of Object.entries(table.rows)) {
      const named = row.surfaces ?? [];
      if (named.length !== 1 || !isScreen(named[0]!))
        out.push(`${SCREEN_GRID} ${rowId}: a row is one screen, so it names exactly one ${SCREEN_KINDS.join(" or ")}`);
      for (const surface of named.filter(isScreen)) {
        if (held.has(surface)) out.push(`${surface}: two rows of ${SCREEN_GRID} hold this screen`);
        held.add(surface);
        kinds.add(surface.slice(0, surface.indexOf(":")));
      }
    }
    if (kinds.size > 1)
      out.push(
        `${SCREEN_GRID} table ${at}: a table holds screens of one kind, and this one holds ${[...kinds].join(" and ")}`,
      );
    for (const kind of kinds) tablesOf.set(kind, [...(tablesOf.get(kind) ?? []), at]);
  }
  for (const [kind, tables] of tablesOf)
    if (tables.length > 1)
      out.push(`${kind}: one table of ${SCREEN_GRID} holds this kind, and tables ${tables.join(" and ")} hold it`);
  for (const surface of listed)
    if (!held.has(surface)) out.push(`${surface}: the code lists this screen, and no row of ${SCREEN_GRID} holds it`);
  for (const surface of held)
    if (!surfaces.has(surface))
      out.push(`${surface}: a row of ${SCREEN_GRID} holds this screen, and the code no longer lists it`);
  return out;
}

type Stray = { row: string; surface: string };
const strayKey = (stray: Stray): string => `${stray.row} ${stray.surface}`;

function strayOf(grids: Grids, requirements: Requirements): Stray[] {
  const home = homed(requirements);
  return rowsOf(grids).flatMap(([rowId, row]) =>
    row.requirement === undefined
      ? []
      : (row.surfaces ?? []).filter((s) => !home(s, row.requirement!)).map((surface) => ({ row: rowId, surface })),
  );
}

function unsettledOf(grids: Grids, requirements: Requirements): Unsettled[] {
  const strays = strayOf(grids, requirements).map((stray) => ({ kind: "stray", key: strayKey(stray) }) as const);
  const cells = [...cellsOf(grids)]
    .filter(([, cell]) => judgementsOf(cell).some((judgement) => judgement.verdict === "未確かめ"))
    .map(([key]) => ({ kind: "cell", key }) as const);
  return [...strays, ...cells];
}

const judged = (cell: Cell): boolean => cell.verdict !== undefined || cell.branches !== undefined;

const lineOf = (line: Unsettled): string => `${line.kind} ${line.key}`;

function shrinkFaults(
  grids: Grids,
  requirements: Requirements,
  mainGrids: Grids,
  mainRequirements: Requirements,
): string[] {
  const out: string[] = [];
  const was = unsettledOf(mainGrids, mainRequirements);
  const wasLines = new Set(was.map(lineOf));
  const still = new Set(unsettledOf(grids, requirements).map(lineOf));
  for (const line of still)
    if (!wasLines.has(line))
      out.push(`${line}: unsettled here and settled at the mainline; what is unsettled only shrinks`);
  const cells = cellsOf(grids);
  for (const [key, was] of cellsOf(mainGrids))
    if (!cells.has(key)) out.push(`cell ${key}: the mainline holds this cell and the branch dropped it`);
    else if (judged(was) && !judged(cells.get(key)!))
      out.push(`cell ${key}: the mainline judges this cell and the branch turned its verdict into a fact`);
  const namedAtMainline = new Set(
    rowsOf(mainGrids, KNOB_GRID).flatMap(([rowId, row]) => (row.surfaces ?? []).map((s) => `${rowId} ${s}`)),
  );
  for (const [rowId, row] of rowsOf(grids, KNOB_GRID))
    for (const surface of (row.surfaces ?? []).filter((s) => !isKnob(s) && !namedAtMainline.has(`${rowId} ${s}`)))
      out.push(
        `row ${rowId} ${surface}: a row of ${KNOB_GRID} binds knobs, and the mainline's ${rowId} did not name this surface; a grid row on the operation names it`,
      );
  const surfaces = businessSurfaces(requirements);
  const rows = new Map(rowsOf(grids));
  const mainRows = new Map(rowsOf(mainGrids));
  const above = (node: string, below: string): boolean => {
    for (let at = mainRequirements[below]?.parent ?? ""; at; at = mainRequirements[at]?.parent ?? "")
      if (at === node) return true;
    return false;
  };
  for (const stray of strayOf(mainGrids, mainRequirements)) {
    const line = `stray ${strayKey(stray)}`;
    const node = rows.get(stray.row)?.requirement;
    const was = mainRows.get(stray.row)!.requirement!;
    if (!still.has(line) && surfaces.has(stray.surface) && (node === undefined || above(node, was)))
      out.push(
        `${line}: settled here by ${node === undefined ? `taking the row off ${was}` : `moving the row from ${was} up to its ancestor ${node}`}`,
      );
  }
  return out;
}

function atRenamedKeys(grids: Grids, requirements: Requirements, renames: Renames): [Grids, Requirements] {
  const renamed = (surfaces?: string[]): string[] | undefined => surfaces?.flatMap((s) => renames[s] ?? [s]);
  return [
    Object.fromEntries(
      Object.entries(grids).map(([id, grid]) => [
        id,
        {
          ...grid,
          tables: grid.tables.map((table) => ({
            ...table,
            rows: Object.fromEntries(
              Object.entries(table.rows).map(([rowId, row]) => [rowId, { ...row, surfaces: renamed(row.surfaces) }]),
            ),
          })),
        },
      ]),
    ),
    Object.fromEntries(Object.entries(requirements).map(([id, r]) => [id, { ...r, surfaces: renamed(r.surfaces) }])),
  ];
}

function renameFaults(
  renames: Renames,
  catalogKeys: ReadonlySet<string>,
  mainline: [Grids, Requirements],
  mainlineRenames: Renames,
): string[] {
  const named = new Set([
    ...Object.values(mainline[0]).flatMap((grid) =>
      grid.tables.flatMap((table) => Object.values(table.rows).flatMap((row) => row.surfaces ?? [])),
    ),
    ...Object.values(mainline[1]).flatMap((r) => r.surfaces ?? []),
  ]);
  return Object.entries(renames).flatMap(([old, keys]) => [
    ...(!(old in mainlineRenames) && !named.has(old)
      ? [`${old}: the mainline no longer names this old key; drop it from renamed`]
      : []),
    ...keys.filter((key) => !catalogKeys.has(key)).map((key) => `${old} -> ${key}: not in the catalog`),
  ]);
}

type Placed = Pick<Ledger, "requirements" | "promises">;

function lostPairs(grids: Grids, ledger: Placed, mainGrids: Grids, mainLedger: Placed): string[] {
  const held = promiseGrids(ledger, grids);
  const out: string[] = [];
  for (const [promise, was] of promiseGrids(mainLedger, mainGrids)) {
    const state = ledger.promises[promise]?.state;
    if (state !== undefined && state !== "current") continue;
    for (const grid of was)
      if (Object.hasOwn(grids, grid) && !held.get(promise)?.includes(grid))
        out.push(
          `${promise} ${grid}: the mainline derives this pair and the branch lost it; cite ${promise} in a cell of ${grid}`,
        );
  }
  return out;
}

const keyOf = (cell: unknown, branch: unknown): string => JSON.stringify([cell, branch ?? null]);

const checkKey = (check: Check): string => keyOf(check["cell"], check["branch"]);

const checkLabel = (check: Check): string =>
  check["branch"] === undefined ? String(check["cell"]) : `${String(check["cell"])} branch ${String(check["branch"])}`;

const whenKey = (branch: Cell): string => JSON.stringify(whenEntries(branch.when ?? {}));

const recordLine = (check: Check): string => JSON.stringify(Object.entries(check).sort());

const sameBranches = (a: Cell, b: Cell): boolean =>
  a.branches === undefined || b.branches === undefined
    ? a.branches === b.branches
    : a.branches.length === b.branches.length &&
      a.branches.every((branch, i) => whenKey(branch) === whenKey(b.branches![i]!));

function readChecks(file: string, text: string): Check[] {
  return text.split("\n").flatMap((line, index) => {
    if (line.trim() === "") return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch (error) {
      throw new Error(`${file} line ${index + 1} is not JSON`, { cause: error });
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
      throw new Error(`${file} line ${index + 1} is not a JSON object`);
    return [parsed as Check];
  });
}

function checkFaults(checks: Check[], grids: Grids): string[] {
  const cells = cellsOf(grids);
  const seen = new Set<string>();
  return checks.flatMap((check, index) => {
    const at = `cell-checks line ${index + 1}`;
    const out: string[] = [];
    for (const field of CHECK_FIELDS) if (check[field] === undefined) out.push(`${at}: missing ${field}`);
    for (const field of Object.keys(check))
      if (field !== "branch" && !CHECK_FIELDS.includes(field)) out.push(`${at}: ${field} is no field of a record`);
    const { cell: key, branch, means, not_seen: notSeen, by, minutes, at: day } = check;
    const found = typeof key === "string" ? cells.get(key) : undefined;
    if (key !== undefined && found === undefined) out.push(`${at}: ${String(key)} names no cell`);
    if (found !== undefined) {
      const branches = found.branches;
      if (branch === undefined && branches !== undefined)
        out.push(`${at}: ${String(key)} branches, so a record names the branch`);
      else if (
        branch !== undefined &&
        (branches === undefined ||
          !Number.isInteger(branch) ||
          (branch as number) < 0 ||
          (branch as number) >= branches.length)
      )
        out.push(`${at}: ${String(key)} has no branch ${String(branch)}`);
      else if (!decided(judgementsOf(found)[(branch as number | undefined) ?? 0]))
        out.push(`${at}: ${checkLabel(check)} is not decided`);
    }
    if (means !== undefined && !MEANS.includes(means as string))
      out.push(`${at}: means ${String(means)} is none of ${MEANS.join("・")}`);
    if (notSeen !== undefined && typeof notSeen !== "string")
      out.push(`${at}: not_seen is a string, empty when nothing was left unseen`);
    if (by !== undefined && !AUTHORS.includes(by as string))
      out.push(`${at}: by ${String(by)} is none of ${AUTHORS.join("・")}`);
    if (minutes !== undefined && !(typeof minutes === "number" && Number.isFinite(minutes) && minutes >= 0))
      out.push(`${at}: minutes is a number from 0`);
    if (day !== undefined && !(typeof day === "string" && DAY.test(day)))
      out.push(`${at}: at is a day written YYYY-MM-DD`);
    if (key !== undefined) {
      const id = checkKey(check);
      if (seen.has(id)) out.push(`${at}: ${checkLabel(check)} is recorded twice`);
      seen.add(id);
    }
    return out;
  });
}

function checkCommitFaults(checks: Check[], ctx: Reading): string[] {
  return checks.flatMap(({ commit }, index) =>
    commit !== undefined && !(typeof commit === "string" && ctx.commits.has(commit))
      ? [`cell-checks line ${index + 1}: commit ${String(commit)} is not a commit this branch grew from`]
      : [],
  );
}

function unrecordedFaults(grids: Grids, mainGrids: Grids, checks: Check[], mainChecks: Check[] = []): string[] {
  const mainLines = new Set(mainChecks.map(recordLine));
  const newLines = new Set(checks.filter((check) => !mainLines.has(recordLine(check))).map(checkKey));
  const allLines = new Set(checks.map(checkKey));
  const mainCells = cellsOf(mainGrids);
  const out: string[] = [];
  for (const [key, now] of cellsOf(grids)) {
    const was = mainCells.get(key);
    const sameShape = was !== undefined && sameBranches(was, now);
    const have = sameShape ? allLines : newLines;
    const before = was === undefined ? [] : judgementsOf(was);
    judgementsOf(now).forEach((judgement, i) => {
      if (!decided(judgement) || (sameShape && decided(before[i]))) return;
      const id = now.branches === undefined ? key : `${key} branch ${i}`;
      if (!have.has(keyOf(key, now.branches === undefined ? undefined : i)))
        out.push(`cell ${id}: decided where the mainline had not with no record in ${CHECKS}`);
    });
  }
  return out;
}

function droppedChecks(checks: Check[], mainChecks: Check[], grids: Grids, mainGrids: Grids): string[] {
  const have = new Set(checks.map(checkKey));
  const cells = cellsOf(grids);
  const mainCells = cellsOf(mainGrids);
  return mainChecks
    .filter((check) => {
      const now = cells.get(String(check["cell"]));
      const was = mainCells.get(String(check["cell"]));
      if (now === undefined || was === undefined || !sameBranches(was, now)) return false;
      return decided(judgementsOf(now)[(check["branch"] as number | undefined) ?? 0]) && !have.has(checkKey(check));
    })
    .map((check) => `${checkLabel(check)}: the mainline holds this record and the branch dropped it`);
}

function git(args: string[], input?: string): string {
  return execFileSync("git", args, {
    cwd: REPO,
    encoding: "utf8",
    input,
    stdio: ["pipe", "pipe", "pipe"],
    maxBuffer: 256 * 1024 * 1024,
  });
}

function citedFiles(grids: Grids): Map<string, Set<string>> {
  const byCommit = new Map<string, Set<string>>();
  for (const { table, cell } of cellsIn(grids))
    for (const judgement of judgementsOf(cell))
      for (const cite of judgement.evidence ?? [])
        byCommit.set(table.read_at, (byCommit.get(table.read_at) ?? new Set()).add(cite.file));
  return byCommit;
}

const gridsText = readFileSync(GRIDS, "utf8");
const grids = entries<Grid>(GRIDS, gridsText);
const checks = readChecks(CHECKS, readFileSync(CHECKS, "utf8"));
const hiddenGrids = (text: string): string[] =>
  Object.keys(JSON.parse(text) as object).filter((key) => key.startsWith("_"));
const tree = workTree(REPO);
const surfaces = new Set(catalog(tree).map((s) => `${s.kind}:${s.key}`));
const ctx: Context = {
  requirements: entries(join(LEDGER, "requirements.json")),
  promises: entries(join(LEDGER, "promises.json")),
  files: new Set(git(["ls-files"]).split("\n").filter(Boolean)),
  surfaces,
  knobs: new Map([
    ...[...surfaces].filter((s) => s.startsWith("env:")).map((s) => [s, null] as const),
    ...knobsIn(tree),
  ]),
};

test("every grid holds its axes and a full row of cells, each row on a business node, each cell's evidence a line range of a tracked file, and each promise in the ledger", (t) => {
  assert.deepEqual(gridFaults(grids, ctx), []);
  assert.deepEqual(
    hiddenGrids(gridsText),
    [],
    "a key of grids.json that starts with _ is dropped by the read, and nothing in it is checked",
  );
  const rows = Object.values(grids).flatMap((g) => g.tables.flatMap((tb) => Object.values(tb.rows)));
  t.diagnostic(
    `${Object.keys(grids).length} grids, ${rows.length} rows, ${rows.reduce((n, r) => n + Object.keys(r.cells).length, 0)} cells`,
  );
});

test("every screen the web-ui's VIEWS and the admin's SECTIONS and VIEWS list is one row of the screen menu grid, and every row there is a screen the code still lists", () => {
  assert.deepEqual(screenFaults(grids, surfaces), []);
});

const HISTORY = ["外す前", "下書きは", "から変えた", "から変わった", "旧式", "前の読み", "を外した", "以前は"];

function wordsOf(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(wordsOf);
  if (value && typeof value === "object") return Object.values(value).flatMap(wordsOf);
  return [];
}

function historyGrowth(grids: Grids, mainGrids: Grids): string[] {
  const held = new Set(wordsOf(mainGrids));
  return [...new Set(wordsOf(grids))].filter(
    (words) => !held.has(words) && HISTORY.some((told) => words.includes(told)),
  );
}

function mainlineBase(): string {
  try {
    return git(["merge-base", "HEAD", MAINLINE]).trim();
  } catch (error) {
    assert.fail(
      `the merge base with ${MAINLINE} could not be resolved (${String((error as { stderr?: string }).stderr ?? error).trim()}); a list whose growth cannot be read is a list that can grow. Fetch ${MAINLINE}`,
    );
  }
}

test("the derived unsettled only shrinks against the mainline: nothing the mainline had settled is unsettled here, a stray leaves only for a node under the row's mainline node, and no cell the mainline holds is gone", (t) => {
  const base = mainlineBase();
  const unsettled = unsettledOf(grids, ctx.requirements);
  t.diagnostic(
    JSON.stringify(unsettled.reduce<Record<string, number>>((n, l) => ({ ...n, [l.kind]: (n[l.kind] ?? 0) + 1 }), {})),
  );
  const mainGridsText = mainlineLedger(base, "grids.json");
  if (mainGridsText === null) {
    t.diagnostic(`${MAINLINE} has no grids yet; this branch brings them`);
    return;
  }
  const mainRequirementsText = mainlineLedger(base, "requirements.json");
  assert.ok(mainRequirementsText !== null, `${MAINLINE} holds grids but no requirements`);
  const mainline: [Grids, Requirements] = [
    entries<Grid>(GRIDS, mainGridsText),
    entries<Requirements[string]>("requirements.json at the mainline", mainRequirementsText),
  ];
  assert.deepEqual(
    renameFaults(
      PLUGIN_ROUTE_RENAMES,
      new Set([...surfaces, ...relaysIn(tree).keys()]),
      mainline,
      (JSON.parse(mainlineLedger(base, "plugin-routes.json") ?? '{"renamed":{}}') as { renamed: Renames }).renamed,
    ),
    [],
    ".vicara/ledger/plugin-routes.json renamed holds a pair the mainline no longer needs, or a key the catalog lost",
  );
  const [mainGrids, mainRequirements] = atRenamedKeys(...mainline, PLUGIN_ROUTE_RENAMES);
  const found = keptUnlessGone(
    shrinkFaults(grids, ctx.requirements, mainGrids, mainRequirements),
    grids,
    mainGrids,
    surfaces,
    ctx,
  );
  const door = readFileSync(UNSETTLED_DOOR, "utf8");
  const admitted = door.split("\n").filter((line) => line.trim() !== "" && !line.startsWith("#"));
  if (admitted.length) {
    const stamped = /^# base ([0-9a-f]{40})$/m.exec(door)?.[1];
    const resolved = treeBase();
    assert.ok("base" in resolved, `the tree's upstream base could not be resolved, so ${UNSETTLED_DOOR} cannot expire`);
    assert.equal(stamped, resolved.base, `${UNSETTLED_DOOR} was stamped at another upstream base; settle its cells`);
  }
  const mainlineIsTree = git(["rev-parse", "HEAD"]).trim() === base;
  const faults = unsettledDoorFaults(admitted, mainlineIsTree ? null : found, new Set(unsettled.map(lineOf)));
  assert.deepEqual(faults.stale, [], `${UNSETTLED_DOOR} admits cells that are no longer unsettled; drop them`);
  assert.deepEqual(faults.unadmitted, []);
});

function keptUnlessGone(
  faults: readonly string[],
  grids: Grids,
  mainGrids: Grids,
  inTree: ReadonlySet<string>,
  ctx: Pick<Context, "files" | "promises">,
): string[] {
  const rows = new Set(rowsOf(grids).map(([rowId]) => rowId));
  const retired = retiredOf(grids);
  const gone = new Set(
    rowsOf(mainGrids)
      .filter(
        ([rowId, row]) =>
          !rows.has(rowId) &&
          ((row.surfaces?.length && row.surfaces.every((s) => !inTree.has(s))) ||
            (retired.has(rowId) && leansOnGone(row, ctx))),
      )
      .map(([rowId]) => rowId),
  );
  return faults.filter((fault) => {
    const dropped = /^cell (ROW-\d+) .*: the mainline holds this cell and the branch dropped it$/.exec(fault);
    return !(dropped && gone.has(dropped[1]!));
  });
}

function unsettledDoorFaults(
  admitted: readonly string[],
  found: readonly string[] | null,
  unsettledNow: ReadonlySet<string>,
): { stale: string[]; unadmitted: string[] } {
  const passes = (line: string, fault: string) => fault.startsWith(`${line}:`);
  return {
    stale: admitted.filter(
      (line) => !unsettledNow.has(line) || (found !== null && !found.some((fault) => passes(line, fault))),
    ),
    unadmitted: (found ?? []).filter((fault) => !admitted.some((line) => passes(line, fault))),
  };
}

test("unsettled door control: a line stays admitted while its cell is unsettled and the mainline is the tree itself, goes stale once the cell is settled, and goes stale against another mainline once no fault it passes remains", () => {
  const admitted = ["cell ROW-1 A", "cell ROW-2 B"];
  const unsettledNow = new Set(["cell ROW-1 A", "cell ROW-2 B", "cell ROW-3 C"]);
  assert.deepEqual(unsettledDoorFaults(admitted, null, unsettledNow), { stale: [], unadmitted: [] });
  const grown = [
    `cell ROW-1 A: unsettled here and settled at the mainline; what is unsettled only shrinks`,
    `cell ROW-2 B: unsettled here and settled at the mainline; what is unsettled only shrinks`,
  ];
  assert.deepEqual(unsettledDoorFaults(admitted, grown, unsettledNow), { stale: [], unadmitted: [] });
  assert.deepEqual(unsettledDoorFaults(admitted, grown.slice(0, 1), unsettledNow), {
    stale: ["cell ROW-2 B"],
    unadmitted: [],
  });
  assert.deepEqual(unsettledDoorFaults(admitted, [], unsettledNow).stale, admitted);
  assert.deepEqual(unsettledDoorFaults(admitted, null, new Set(["cell ROW-1 A"])), {
    stale: ["cell ROW-2 B"],
    unadmitted: [],
  });
  const unknown = [`cell ROW-9 Z: unsettled here and settled at the mainline; what is unsettled only shrinks`];
  assert.deepEqual(unsettledDoorFaults(admitted, unknown, unsettledNow).unadmitted, unknown);
});

test("no promise loses a grid against the mainline: every pair of a promise and a grid the mainline's ledger derives is derived here, unless the promise is no longer current or the grid left the ledger", (t) => {
  const base = mainlineBase();
  const mainGridsText = mainlineLedger(base, "grids.json");
  if (mainGridsText === null) {
    t.diagnostic(`${MAINLINE} has no grids yet; this branch brings them`);
    return;
  }
  const mainRequirementsText = mainlineLedger(base, "requirements.json");
  const mainPromisesText = mainlineLedger(base, "promises.json");
  assert.ok(
    mainRequirementsText !== null && mainPromisesText !== null,
    `${MAINLINE} holds grids but not the requirements and promises their pairs derive from`,
  );
  assert.deepEqual(
    lostPairs(grids, loadLedger(), entries<Grid>(GRIDS, mainGridsText), {
      requirements: entries<Ledger["requirements"][string]>("requirements.json at the mainline", mainRequirementsText),
      promises: entries<Ledger["promises"][string]>("promises.json at the mainline", mainPromisesText),
    }),
    [],
  );
});

function unrevisedRows(grids: Grids): Map<string, string> {
  const grid = grids[STANCE_GRID];
  if (!grid) return new Map();
  return new Map(
    grid.tables
      .filter((t) => !grid.stances?.length || t.unrevised)
      .flatMap((t) => Object.entries(t.rows).map(([rowId, row]) => [rowId, row.name] as const)),
  );
}

function unrevisedGrowth(grids: Grids, mainGrids: Grids): string[] {
  const was = unrevisedRows(mainGrids);
  const kept = new Set(grids[STANCE_GRID]?.stances ?? []);
  return [
    ...(mainGrids[STANCE_GRID]?.stances ?? [])
      .filter((column) => !kept.has(column))
      .map((column) => `${column}: a stance of ${STANCE_GRID} on the mainline stays a stance`),
    ...[...unrevisedRows(grids)]
      .filter(([rowId, name]) => was.get(rowId) !== name)
      .map(
        ([rowId]) =>
          `${rowId}: a table of ${STANCE_GRID} not yet read under its stance rules only shrinks, and the mainline did not hold this row there`,
      ),
  ];
}

function readWithoutChecks(grids: Grids, mainGrids: Grids, checks: Check[], mainChecks: Check[]): string[] {
  const grid = grids[STANCE_GRID];
  if (!grid) return [];
  const wasUnread = unrevisedRows(mainGrids);
  const old = new Set(mainChecks.map(recordLine));
  const recorded = new Set(checks.filter((check) => !old.has(recordLine(check))).map(checkKey));
  return grid.tables
    .filter((t) => !t.unrevised)
    .flatMap((t) =>
      Object.keys(t.rows)
        .filter((rowId) => wasUnread.has(rowId))
        .flatMap((rowId) =>
          t.columns
            .filter((column) => grid.stances?.includes(column) && decided(t.rows[rowId]?.cells?.[column]))
            .map((column) => `${rowId} ${column}`),
        ),
    )
    .filter((cell) => !recorded.has(keyOf(cell, undefined)))
    .map(
      (cell) =>
        `${cell}: the mainline held this row unread under the stance rules, so reading it adds a record of the cell to cell-checks`,
    );
}

test("no text, note or value the mainline lacks tells how the grid came to be: a sentence naming a former state stays only where the mainline already held it word for word", (t) => {
  const mainGridsText = mainlineLedger(mainlineBase(), "grids.json");
  if (mainGridsText === null) {
    t.diagnostic(`${MAINLINE} has no grids yet; this branch brings them`);
    return;
  }
  assert.deepEqual(historyGrowth(grids, entries<Grid>(GRIDS, mainGridsText)), []);
});

test("history control: a new sentence naming a former state is red, the same sentence the mainline held is not, and a sentence about the present is not", () => {
  const before = fixture(() => undefined);
  const told = fixture((row) => (row.cells["持ち主"]!.text = "許（外す前の判定は断）"));
  const present = fixture((row) => (row.cells["持ち主"]!.text = "許（今は参加者だけ）"));
  assert.deepEqual(historyGrowth(told, before), ["許（外す前の判定は断）"]);
  assert.deepEqual(historyGrowth(told, told), []);
  assert.deepEqual(historyGrowth(present, before), []);
});

test("the permission grid keeps every stance of the mainline, and its tables not yet read under its stance rules only shrink against the mainline: a row enters one only where the mainline held it unread, and a row leaves one only with a new record for each of its decided stance cells", (t) => {
  const base = mainlineBase();
  const mainGridsText = mainlineLedger(base, "grids.json");
  assert.ok(mainGridsText !== null, `${MAINLINE} holds grids.json`);
  t.diagnostic(`${unrevisedRows(grids).size} rows of ${STANCE_GRID} are not yet read under its stance rules`);
  const mainGrids = entries<Grid>(GRIDS, mainGridsText);
  assert.deepEqual(unrevisedGrowth(grids, mainGrids), []);
  const mainChecksText = mainlineLedger(base, "cell-checks.jsonl");
  const mainChecks = mainChecksText === null ? [] : readChecks("cell-checks.jsonl at the mainline", mainChecksText);
  assert.deepEqual(readWithoutChecks(grids, mainGrids, checks, mainChecks), []);
});

test("pair control: a pair the mainline derives is lost when its cell stops citing the promise, and kept when the promise is retired or the grid leaves the ledger", () => {
  const requirements: Ledger["requirements"] = {
    "REQ-1": { name: "root", level: "large", parent: "", origin: "amate", state: "current" },
    "REQ-2": { name: "node", level: "medium", parent: "REQ-1", origin: "amate", state: "current" },
  };
  const promise = {
    name: "p",
    ja: "約束",
    requirement: "REQ-2",
    origin: "amate",
    state: "current",
    operations: [],
    settings: [],
  } satisfies Placed["promises"][string];
  const was: Placed = { requirements, promises: { "PRM-1": promise } };
  const retired: Placed = { requirements, promises: { "PRM-1": { ...promise, state: "retired" } } };
  const uncited = fixture((row) => (row.cells["外の人"]!.promises = []));
  assert.deepEqual(lostPairs(fixture(), was, fixture(), was), []);
  assert.match(
    lostPairs(uncited, was, fixture(), was).join("\n"),
    /PRM-1 GRD-1: the mainline derives this pair and the branch lost it/,
  );
  assert.deepEqual(lostPairs(uncited, retired, fixture(), was), []);
  const gone = fixture();
  delete gone["GRD-1"];
  assert.deepEqual(lostPairs(gone, was, fixture(), was), []);
});

const FIXTURE_CTX: Context & Reading = {
  requirements: {
    "REQ-1": { parent: "", state: "current" },
    "REQ-2": { parent: "REQ-1", state: "current", surfaces: ["route:GET /v1/things"] },
    "REQ-3": { parent: "REQ-1", state: "retired" },
    "REQ-20": { parent: "REQ-1", state: "current", home: "GRD-1", surfaces: ["route:GET /v1/rules"] },
  },
  promises: { "PRM-1": { state: "current" }, "PRM-2": { state: "retired" } },
  files: new Set(["src/a.ts"]),
  commits: new Set(["e95c2563"]),
  body: (commit, file) =>
    commit === "e95c2563" && file === "src/a.ts"
      ? Array.from({ length: 10 }, (_, i) => `line ${i + 1}${i === 2 ? " ホーム" : ""}`).join("\n") + "\n"
      : undefined,
  surfaces: new Set(["env:STORE", "feature-flag:swarms", "harness:pi", "harness:claude", "model-provider:openrouter"]),
  knobs: new Map<string, readonly string[] | null>([
    ["env:STORE", null],
    ["env:STORE_URL", null],
    ["feature-flag:swarms", ["on", "off"]],
    ["admin-setting:base-model", null],
  ]),
};

function fixture(change: (row: Row, table: Table, grid: Grid) => void = () => {}, at = "GRD-1"): Grids {
  const out: Grids = {};
  Object.entries(GRID_TABLE).forEach(([id, name], at) => {
    const stances = id === STANCE_GRID ? ["持ち主", "外の人"] : [];
    out[id] = {
      name,
      verdicts: Object.fromEntries([...VERDICTS, ...(stances.length ? [SAME] : [])].map((v) => [v, "meaning"])),
      ...(stances.length && {
        stances,
        column_meanings: Object.fromEntries(stances.map((c) => [c, "who"])),
      }),
      tables: [
        {
          rows_are: "物 × 操作",
          read_at: "e95c2563",
          tree_rows: true,
          ...(stances.length && { unrevised: true }),
          columns: ["持ち主", "外の人"],
          rows: {
            [`ROW-${at + 1}`]: {
              name: "物 × 見る",
              requirement: "REQ-2",
              cells: {
                持ち主: { verdict: "許", evidence: [{ file: "src/a.ts", from: 3, to: 4 }], text: "許" },
                外の人: { verdict: "断", promises: ["PRM-1"], text: "断" },
              },
            },
          },
        },
      ],
    };
  });
  const target = out[at]!;
  change(Object.values(target.tables[0]!.rows)[0]!, target.tables[0]!, target);
  return out;
}

const allFaults = (grids: Grids, ctx: Context = FIXTURE_CTX): string[] => [
  ...gridFaults(grids, ctx),
  ...readingFaults(grids, FIXTURE_CTX),
];

const faults = (change: (row: Row, table: Table, grid: Grid) => void, at = "GRD-1"): string =>
  allFaults(fixture(change, at)).join("\n");

test("shape control: the fixed grids are clean, and a grid gone missing or renamed is named", () => {
  assert.deepEqual(gridFaults(fixture(), FIXTURE_CTX), []);
  const short = fixture();
  delete short["GRD-10"];
  assert.match(gridFaults(short, FIXTURE_CTX).join("\n"), /GRD-10 is the grid 外への通信/);
  assert.match(
    faults((_r, _t, grid) => (grid.name = "許し")),
    /GRD-1 is the grid 権限/,
  );
});

test("column control: a row missing a column's cell, or holding a cell for no column, is red", () => {
  assert.match(
    faults((row) => delete row.cells["外の人"]),
    /no cell for 外の人/,
  );
  assert.match(
    faults((row) => (row.cells["運用の印"] = { verdict: "未確かめ", text: "x" })),
    /which is not a column/,
  );
});

test("verdict control: a verdict outside the four, a 許・断 cell with neither file:line nor promise, and a 働き無し cell with no backing and no reason are red", () => {
  assert.match(
    faults((row) => (row.cells["持ち主"]!.verdict = "可")),
    /is none of/,
  );
  assert.match(
    faults((row) => (row.cells["持ち主"] = { verdict: "許", text: "許" })),
    /needs a file:line or a promise/,
  );
  assert.match(
    faults((row) => (row.cells["持ち主"] = { verdict: "働き無し", text: "口が無い" })),
    /or a reason/,
  );
  assert.deepEqual(
    gridFaults(
      fixture((row) => (row.cells["持ち主"] = { verdict: "働き無し", reason: "作る前", text: "作る前" })),
      FIXTURE_CTX,
    ),
    [],
  );
  assert.match(
    faults((row) => (row.cells["持ち主"] = { verdict: "働き無し", reason: "なんとなく", text: "x" })),
    /a reason is one of/,
  );
  assert.match(
    faults((row) => (row.cells["持ち主"]!.reason = "作る前")),
    /only a 働き無し cell gives one/,
  );
});

const read = (change: (row: Row, table: Table, grid: Grid) => void): string =>
  faults((row, table, grid) => {
    delete table.unrevised;
    change(row, table, grid);
  });

const SAME_NAMING =
  /a 変わらない cell's decided_by names stance columns of this row, each once, whose verdict is 許 or 断/;

test("stance control: a stance cell of a table read under the stance rules gives 許, 断, 変わらない or 未確かめ and never 働き無し, its text starts with its verdict, a 変わらない cell names in decided_by the stances of its row that decide it, and only such a cell names them, a stance cell holds no branches, and a row of only 変わらない is red", () => {
  assert.equal(
    read(() => {}),
    "",
  );
  assert.match(
    read((row) => (row.cells["持ち主"] = { verdict: "働き無し", reason: "作る前", text: "働き無し" })),
    /is none of 許・断・変わらない・未確かめ/,
  );
  assert.match(
    read((row) => (row.cells["持ち主"]!.text = "無人でも許")),
    /opens with its verdict 許 and then/,
  );
  for (const text of ["許さない", "許可"])
    assert.match(
      read((row) => (row.cells["持ち主"]!.text = text)),
      /opens with its verdict 許 and then/,
      text,
    );
  for (const text of ["許", "許。読んだ", "許（読んだ）"])
    assert.equal(
      read((row) => (row.cells["持ち主"]!.text = text)),
      "",
      text,
    );
  assert.match(
    read((row) => (row.cells["持ち主"] = { verdict: SAME, text: SAME })),
    SAME_NAMING,
  );
  for (const decided_by of [[], ["来客"], ["外の人", "外の人"]])
    assert.match(
      read((row) => (row.cells["持ち主"] = { verdict: SAME, decided_by, text: SAME })),
      SAME_NAMING,
      decided_by.join("・"),
    );
  assert.match(
    read((row) => {
      row.cells["持ち主"] = { verdict: SAME, decided_by: ["外の人"], text: SAME };
      row.cells["外の人"] = { verdict: "未確かめ", text: "未確かめ" };
    }),
    SAME_NAMING,
  );
  assert.match(
    read((row) => {
      row.cells["外の人"] = {
        text: "分かれる",
        branches: [
          { when: { a: "a" }, verdict: "許", promises: ["PRM-1"], text: "許" },
          { otherwise: true, verdict: "断", promises: ["PRM-1"], text: "断" },
        ],
      };
    }),
    /a stance cell holds no branches/,
  );
  assert.match(
    read((row, table, grid) => {
      grid.stances = [...grid.stances!, "来客"];
      grid.column_meanings!["来客"] = "who";
      table.columns.push("来客");
      row.cells["来客"] = { verdict: "許", promises: ["PRM-1"], text: "許" };
      row.cells["持ち主"] = { verdict: SAME, decided_by: ["外の人"], text: SAME };
      row.cells["外の人"] = { verdict: SAME, decided_by: ["持ち主"], text: SAME };
    }),
    /持ち主: a 変わらない cell's decided_by names/,
  );
  assert.match(
    read((row) => (row.cells["持ち主"] = { verdict: SAME, decided_by: ["持ち主"], text: SAME })),
    SAME_NAMING,
  );
  assert.equal(
    read((row) => (row.cells["持ち主"] = { verdict: SAME, decided_by: ["外の人"], text: SAME })),
    "",
  );
  assert.match(
    read((row) => (row.cells["持ち主"]!.decided_by = ["外の人"])),
    /持ち主: only a 変わらない stance cell names decided_by/,
  );
  assert.equal(
    read((row, table, grid) => {
      grid.stances = [...grid.stances!, "AI（頼んだ回）"];
      grid.column_meanings!["AI（頼んだ回）"] = "who";
      table.columns.push("AI（頼んだ回）");
      row.cells["AI（頼んだ回）"] = { verdict: "許", promises: ["PRM-1"], text: "許" };
      row.cells["持ち主"] = { verdict: SAME, decided_by: ["AI（頼んだ回）", "外の人"], text: SAME };
    }),
    "",
  );
  assert.match(
    read((row) => {
      row.cells["持ち主"] = { verdict: SAME, decided_by: ["外の人"], text: SAME };
      row.cells["外の人"] = { verdict: SAME, decided_by: ["持ち主"], text: SAME };
    }),
    /every stance is 変わらない/,
  );
  assert.match(
    faults((row) => (row.cells["持ち主"] = { verdict: SAME, decided_by: ["外の人"], text: SAME })),
    /is none of 許・断・働き無し・未確かめ/,
  );
  assert.match(
    faults((row) => (row.cells["持ち主"] = { verdict: SAME, decided_by: ["外の人"], text: SAME }), "GRD-2"),
    /is none of 許・断・働き無し・未確かめ/,
  );
});

test("meaning control: the permission grid names its stance columns, says what every column of it is and what 変わらない means, and no other grid reads stances or holds a table not yet read under them", () => {
  assert.match(
    faults((_r, _t, grid) => delete grid.column_meanings!["外の人"]),
    /column_meanings says who or what the column 外の人 is/,
  );
  assert.match(
    faults((_r, _t, grid) => (grid.column_meanings!["外の人"] = null as unknown as string)),
    /column_meanings says who or what the column 外の人 is/,
  );
  assert.match(
    faults((_r, table) => (table.fact_columns = { 持ち主: "seen" })),
    /持ち主 is a stance, so it gives verdicts, not facts/,
  );
  assert.match(
    faults((_r, _t, grid) => (grid.column_meanings!["来客"] = "x")),
    /column_meanings names 来客, which no table has/,
  );
  assert.match(
    faults((_r, _t, grid) => delete grid.stances),
    /stances names the columns/,
  );
  assert.match(
    faults((_r, _t, grid) => (grid.stances = ["持ち主", "来客"])),
    /stances names 来客, which no table has/,
  );
  assert.match(
    faults((_r, _t, grid) => delete grid.verdicts[SAME]),
    /verdicts must say/,
  );
  assert.match(
    faults((_r, _t, grid) => (grid.stances = ["持ち主"]), "GRD-2"),
    /only GRD-1 reads its columns as stances/,
  );
  assert.match(
    faults((_r, table) => (table.unrevised = true), "GRD-2"),
    /unrevised is true, on a table of GRD-1/,
  );
  assert.match(
    faults((_r, table) => (table.unrevised = false as unknown as true)),
    /unrevised is true, on a table of GRD-1/,
  );
  assert.match(
    faults((_r, _t, grid) => (grid.column_verdicts = { 持ち主: { 許: "x" } })),
    /持ち主 is a stance/,
  );
});

test("unrevised control: a row enters a table not yet read under the stance rules only where the mainline held it unread, a mainline without stances held every row of the grid unread for that shrinking, dropping or renaming a stance of the mainline is red, and a row it held unread is read only with a new record for each decided stance cell, 変わらない among them", () => {
  const before = fixture((_r, table, grid) => {
    delete grid.stances;
    delete table.unrevised;
  });
  assert.deepEqual(unrevisedGrowth(fixture(), before), []);
  assert.deepEqual(unrevisedGrowth(fixture(), fixture()), []);
  const added = fixture((row, table) => (table.rows["ROW-9"] = structuredClone(row)));
  assert.match(unrevisedGrowth(added, fixture()).join("\n"), /ROW-9: a table of GRD-1 not yet read/);
  const revised = fixture((_r, table) => delete table.unrevised);
  assert.match(unrevisedGrowth(fixture(), revised).join("\n"), /ROW-1: a table of GRD-1 not yet read/);
  assert.deepEqual(unrevisedGrowth(revised, fixture()), []);
  const renamed = fixture((row) => (row.name = "物 × 書く"));
  assert.match(unrevisedGrowth(renamed, fixture()).join("\n"), /ROW-1: a table of GRD-1 not yet read/);
  for (const stances of [["持ち主"], ["持ち主", "来た人"]])
    assert.match(
      unrevisedGrowth(
        fixture((_r, _t, grid) => (grid.stances = stances)),
        fixture(),
      ).join("\n"),
      /外の人: a stance of GRD-1 on the mainline stays a stance/,
    );
  assert.deepEqual(
    unrevisedGrowth(
      fixture((_r, _t, grid) => (grid.stances = [...grid.stances!, "来た人"])),
      fixture(),
    ),
    [],
  );
  const record = (cell: string): Check => ({ cell, means: "読み" });
  assert.match(
    readWithoutChecks(revised, fixture(), [], []).join("\n"),
    /ROW-1 持ち主: the mainline held this row unread[\s\S]*ROW-1 外の人: the mainline held this row unread/,
  );
  assert.match(
    readWithoutChecks(revised, fixture(), [record("ROW-1 持ち主")], [record("ROW-1 持ち主")]).join("\n"),
    /ROW-1 持ち主: the mainline held this row unread/,
  );
  assert.deepEqual(readWithoutChecks(revised, fixture(), [record("ROW-1 持ち主"), record("ROW-1 外の人")], []), []);
  assert.match(
    readWithoutChecks(
      revised,
      fixture(),
      [{ means: "読み", cell: "ROW-1 持ち主" }, record("ROW-1 外の人")],
      [record("ROW-1 持ち主")],
    ).join("\n"),
    /ROW-1 持ち主: the mainline held this row unread/,
  );
  assert.deepEqual(
    readWithoutChecks(
      fixture((row, table) => {
        delete table.unrevised;
        row.cells["外の人"] = { verdict: "未確かめ", text: "未確かめ" };
      }),
      fixture(),
      [record("ROW-1 持ち主")],
      [],
    ),
    [],
  );
  assert.match(
    readWithoutChecks(
      fixture((row, table) => {
        delete table.unrevised;
        row.cells["外の人"] = { verdict: SAME, decided_by: ["持ち主"], text: SAME };
      }),
      fixture(),
      [record("ROW-1 持ち主")],
      [],
    ).join("\n"),
    /ROW-1 外の人: the mainline held this row unread/,
  );
  assert.deepEqual(readWithoutChecks(fixture(), fixture(), [], []), []);
  assert.match(
    readWithoutChecks(
      revised,
      fixture((_r, table, grid) => {
        delete grid.stances;
        delete table.unrevised;
      }),
      [],
      [],
    ).join("\n"),
    /ROW-1 持ち主: the mainline held this row unread[\s\S]*ROW-1 外の人: the mainline held this row unread/,
  );
});

test("evidence control: a cite that is not a line range, names an untracked file, or runs backwards is red", () => {
  for (const [cite, why] of [
    [{ file: "src/a.ts", from: 0, to: 2 }, /is not a line range/],
    [{ file: "src/gone.ts", from: 3, to: 3 }, /does not track/],
    [{ file: "src/a.ts", from: 9, to: 3 }, /is not a line range/],
  ] as const)
    assert.match(
      faults((row) => (row.cells["持ち主"]!.evidence = [cite])),
      why,
      JSON.stringify(cite),
    );
});

test("text cite control: a decided cell's text cites a file:line only inside its evidence, while a 未確かめ cell's text is not held to it", () => {
  assert.match(
    faults((row) => (row.cells["持ち主"]!.text = "許（`src/a.ts:9`）")),
    /the text cites src\/a\.ts:9, which its evidence does not hold/,
  );
  assert.match(
    faults((row) => (row.cells["持ち主"]!.text = "許（`src/b.ts:3-4`）")),
    /the text cites src\/b\.ts:3-4, which its evidence does not hold/,
  );
  assert.equal(
    faults((row) => (row.cells["持ち主"]!.text = "許（`src/a.ts:3-4`）")),
    "",
  );
  assert.match(
    faults((row) => (row.cells["持ち主"]!.text = "許（`src/a.ts:3-4,9`）")),
    /the text cites src\/a\.ts:9, which its evidence does not hold/,
  );
  assert.equal(
    faults((row) => (row.cells["持ち主"]!.text = "許（`deploy/x/src/a.ts:9`）")),
    "GRD-1 ROW-1 持ち主: the text cites deploy/x/src/a.ts:9, which its evidence does not hold",
  );
  assert.doesNotMatch(
    faults((row) => (row.cells["持ち主"] = { verdict: "未確かめ", text: "未確かめ（`src/a.ts:9`）" })),
    /the text cites/,
  );
});

test("range control: a cite past the end of its file at the table's commit, or into a file that commit lacks, is red", () => {
  assert.match(
    faults((row) => (row.cells["持ち主"]!.evidence = [{ file: "src/a.ts", from: 9, to: 11 }])),
    /runs past the end of the file at e95c2563 \(10 lines\)/,
  );
  assert.deepEqual(
    allFaults(
      fixture((row) => (row.cells["持ち主"]!.evidence = [{ file: "src/a.ts", from: 10, to: 10 }])),
      FIXTURE_CTX,
    ),
    [],
  );
  const later = { ...FIXTURE_CTX, files: new Set(["src/a.ts", "src/b.ts"]) };
  assert.match(
    allFaults(
      fixture((row) => (row.cells["持ち主"]!.evidence = [{ file: "src/b.ts", from: 1, to: 1 }])),
      later,
    ).join("\n"),
    /names a file e95c2563 does not hold/,
  );
});

test("promise control: a promise the ledger does not hold, or one it retired, is red", () => {
  assert.match(
    faults((row) => (row.cells["外の人"]!.promises = ["PRM-9"])),
    /is not a promise/,
  );
  assert.match(
    faults((row) => (row.cells["外の人"]!.promises = ["PRM-2"])),
    /is not a current promise/,
  );
});

test("node control: a row on no node, on a retired one, or on one outside the business tree is red where the rows come from the tree", () => {
  assert.match(
    faults((row) => delete row.requirement),
    /each names a node/,
  );
  assert.deepEqual(
    gridFaults(
      fixture((row, table) => {
        delete row.requirement;
        delete table.tree_rows;
      }),
      FIXTURE_CTX,
    ),
    [],
  );
  assert.match(
    faults((row) => (row.requirement = "REQ-9")),
    /is not a requirement/,
  );
  assert.match(
    faults((row) => (row.requirement = "REQ-3")),
    /not a current requirement/,
  );
  assert.match(
    faults((row) => (row.requirement = "REQ-20")),
    /outside the business tree/,
  );
});

test("axis control: a grid that does not say what its verdicts mean, or a table read at no commit the tree grew from, is red", () => {
  assert.match(
    faults((_r, _t, grid) => delete grid.verdicts["未確かめ"]),
    /verdicts must say/,
  );
  assert.match(
    faults((_r, table) => (table.read_at = "HEAD")),
    /read_at HEAD is not a commit/,
  );
  assert.match(
    faults((_r, _t, grid) => (grid.column_verdicts = { 管理者: { 許: "x" } })),
    /which no table has/,
  );
});

test("shrink control: a 未確かめ cell is unsettled, and one the mainline had settled is named as growth, while a surface no grid row names waits on the ungridded list instead", () => {
  const R = FIXTURE_CTX.requirements;
  const open = fixture((row) => (row.cells["持ち主"] = { verdict: "未確かめ", text: "読んでいない" }));
  assert.deepEqual(unsettledOf(open, R).map(lineOf), ["cell ROW-1 持ち主"]);
  const bound = fixture((row) => (row.surfaces = ["route:GET /v1/things"]));
  assert.deepEqual(unsettledOf(bound, R), []);
  assert.deepEqual(shrinkFaults(bound, R, open, R), []);
  const grew = shrinkFaults(open, R, bound, R).join("\n");
  assert.match(grew, /cell ROW-1 持ち主: unsettled here and settled at the mainline/);
  const astray: Requirements = {
    ...R,
    "REQ-4": { parent: "REQ-1", state: "current", surfaces: ["route:GET /v1/other"] },
  };
  const strayed = fixture((row) => (row.surfaces = ["route:GET /v1/things", "route:GET /v1/other"]));
  const fine = fixture((row) => (row.surfaces = ["route:GET /v1/things"]));
  fine["GRD-2"]!.tables[0]!.rows["ROW-2"]!.requirement = "REQ-4";
  fine["GRD-2"]!.tables[0]!.rows["ROW-2"]!.surfaces = ["route:GET /v1/other"];
  strayed["GRD-2"]!.tables[0]!.rows["ROW-2"]!.requirement = "REQ-4";
  strayed["GRD-2"]!.tables[0]!.rows["ROW-2"]!.surfaces = ["route:GET /v1/other"];
  assert.match(
    shrinkFaults(strayed, astray, fine, astray).join("\n"),
    /stray ROW-1 route:GET \/v1\/other: unsettled here and settled at the mainline/,
  );
});

test("plugin route rename control: a stray the mainline names by a plugin route's old key is read under its new key, so the rename alone is not growth, while a stray under an old key with no rename, and a stray the mainline did not have, are still growth, and a rename whose old key the mainline no longer names, or whose new key left the catalog, is red, while a rename the mainline already carries, as after this table merged, is not", () => {
  const R = FIXTURE_CTX.requirements;
  const named = (surface: string): [Grids, Requirements] => {
    const out = fixture((row) => (row.surfaces = ["route:GET /v1/things", surface]));
    out["GRD-2"]!.tables[0]!.rows["ROW-2"]!.requirement = "REQ-4";
    out["GRD-2"]!.tables[0]!.rows["ROW-2"]!.surfaces = [surface];
    return [out, { ...R, "REQ-4": { parent: "REQ-1", state: "current", surfaces: [surface] } }];
  };
  const renames = { "plugin-route:admin /": ["plugin-route:admin GET /"] };
  const [mainGrids, mainRequirements] = named("plugin-route:admin /");
  const [grids, requirements] = named("plugin-route:admin GET /");
  const growth = /stray ROW-1 plugin-route:admin GET \/: unsettled here and settled at the mainline/;
  assert.match(shrinkFaults(grids, requirements, ...atRenamedKeys(mainGrids, mainRequirements, {})).join("\n"), growth);
  assert.deepEqual(shrinkFaults(grids, requirements, ...atRenamedKeys(mainGrids, mainRequirements, renames)), []);
  const [unrenamedGrids, unrenamedRequirements] = named("plugin-route:admin /x");
  const [movedGrids, movedRequirements] = named("plugin-route:admin GET /x");
  assert.match(
    shrinkFaults(movedGrids, movedRequirements, ...atRenamedKeys(unrenamedGrids, unrenamedRequirements, renames)).join(
      "\n",
    ),
    /stray ROW-1 plugin-route:admin GET \/x: unsettled here and settled at the mainline/,
  );
  const fresh = fixture((row) => (row.surfaces = ["route:GET /v1/things"]));
  assert.match(shrinkFaults(grids, requirements, ...atRenamedKeys(fresh, R, renames)).join("\n"), growth);
  const known = new Set(["plugin-route:admin GET /"]);
  assert.deepEqual(renameFaults(renames, known, [mainGrids, mainRequirements], {}), []);
  assert.deepEqual(renameFaults(renames, known, [fresh, R], {}), [
    "plugin-route:admin /: the mainline no longer names this old key; drop it from renamed",
  ]);
  assert.deepEqual(renameFaults(renames, known, [fresh, R], renames), []);
  assert.deepEqual(renameFaults(renames, new Set(), [mainGrids, mainRequirements], {}), [
    "plugin-route:admin / -> plugin-route:admin GET /: not in the catalog",
  ]);
});

test("settle control: a surface the business tree no longer names leaves the unsettled lines, and a cell the mainline held that is gone is named", () => {
  const R = FIXTURE_CTX.requirements;
  const was = fixture((row) => (row.cells["持ち主"] = { verdict: "未確かめ", text: "読んでいない" }));
  const settled = fixture((row) => (row.surfaces = ["route:GET /v1/things"]));
  assert.deepEqual(shrinkFaults(settled, R, was, R), []);
  const unbound: Requirements = { ...R, "REQ-2": { parent: "REQ-1", state: "current" } };
  assert.deepEqual(shrinkFaults(was, unbound, was, R), []);
  const dropped = fixture((row) => {
    delete row.cells["持ち主"];
    row.surfaces = ["route:GET /v1/things"];
  });
  assert.match(shrinkFaults(dropped, R, was, R).join("\n"), /the mainline holds this cell and the branch dropped it/);
});

test("gone row control: a row leaves with its cells only when the whole row is gone and either every screen it named left the code, or its table holds it as retired with the words that retired it and a cell of it cited a file the tree lost or a promise no longer current", () => {
  const R = FIXTURE_CTX.requirements;
  const was = fixture((row) => (row.surfaces = ["admin-view:gone"]));
  const without = fixture((row) => (row.surfaces = ["admin-view:gone"]));
  delete without["GRD-1"]!.tables[0]!.rows["ROW-1"];
  const faults = shrinkFaults(without, R, was, R);
  assert.match(faults.join("\n"), /cell ROW-1 .*the branch dropped it/);
  assert.deepEqual(keptUnlessGone(faults, without, was, new Set(), FIXTURE_CTX), []);
  const inTree = new Set(["admin-view:gone"]);
  assert.deepEqual(keptUnlessGone(faults, without, was, inTree, FIXTURE_CTX), faults);
  const retired = structuredClone(without);
  retired["GRD-1"]!.tables[0]!.retired = { "ROW-1": "オーナー: この機能は消えてよい" };
  assert.deepEqual(keptUnlessGone(faults, retired, was, inTree, FIXTURE_CTX), faults);
  assert.deepEqual(keptUnlessGone(faults, retired, was, inTree, { ...FIXTURE_CTX, files: new Set() }), []);
  assert.deepEqual(keptUnlessGone(faults, retired, was, inTree, { ...FIXTURE_CTX, promises: {} }), []);
  assert.deepEqual(keptUnlessGone(faults, without, was, inTree, { ...FIXTURE_CTX, files: new Set() }), faults);
  const back = fixture((_, table) => (table.retired = { "ROW-1": " " }));
  assert.deepEqual(gridFaults(back, FIXTURE_CTX), [
    "ROW-1: a retired row is still a row",
    "ROW-1: a retired row holds the words that retired it",
  ]);
  const thinned = fixture((row) => {
    row.surfaces = ["admin-view:gone"];
    delete row.cells["持ち主"];
  });
  const kept = shrinkFaults(thinned, R, was, R);
  assert.match(kept.join("\n"), /the branch dropped it/);
  assert.deepEqual(keptUnlessGone(kept, thinned, was, new Set(), FIXTURE_CTX), kept);
});

const BRANCHED: Cell = {
  text: "旗で分かれる",
  promises: ["PRM-1"],
  branches: [
    {
      when: { "feature-flag:swarms": "on" },
      verdict: "許",
      evidence: [{ file: "src/a.ts", from: 1, to: 2 }],
      picks: ["harness:pi"],
      text: "旗が on なら pi で動く",
    },
    { otherwise: true, verdict: "断", evidence: [{ file: "src/a.ts", from: 3, to: 4 }], text: "旗が off なら断る" },
  ],
};

const branched = (change: (cell: Cell, branches: Cell[]) => void = () => {}): string =>
  faults((row) => {
    const cell = structuredClone(BRANCHED);
    change(cell, cell.branches!);
    row.cells["持ち主"] = cell;
  });

test("branch control: a cell that branches on knobs is clean, and the walk reads each branch's verdict and evidence, not the cell's", () => {
  assert.equal(branched(), "");
  assert.match(
    branched((_c, [on]) => (on!.verdict = "可")),
    /持ち主 branch 0: verdict "可" is none of/,
  );
  assert.match(
    branched((_c, [on]) => delete on!.evidence),
    /持ち主 branch 0: a 許 cell needs a file:line or a promise/,
  );
  assert.match(
    branched((_c, [, otherwise]) => (otherwise!.evidence = [{ file: "src/a.ts", from: 9, to: 11 }])),
    /持ち主 branch 1: evidence src\/a.ts:9-11 runs past the end/,
  );
  assert.match(
    branched((_c, [on]) => (on!.text = " ")),
    /持ち主 branch 0: a cell needs its text/,
  );
});

test("branch shape control: the branches end in exactly one otherwise, every other branch names its knobs, and verdicts, evidence, picks and promises each sit in one place", () => {
  for (const [change, why] of [
    [(c: Cell) => (c.branches = []), /holds at least one branch with when and the otherwise branch/],
    [(c: Cell) => (c.branches = [c.branches!.at(-1)!]), /holds at least one branch with when/],
    [(_c: Cell, b: Cell[]) => delete b[1]!.otherwise, /branch 1: the last branch is the otherwise branch/],
    [(_c: Cell, b: Cell[]) => (b[0]!.otherwise = true), /branch 0: only the last branch is the otherwise branch/],
    [(_c: Cell, b: Cell[]) => (b[1]!.when = { "env:STORE": "x" }), /branch 1: the otherwise branch holds no when/],
    [(_c: Cell, b: Cell[]) => (b[0]!.when = {}), /branch 0: a branch names the knobs it holds in when/],
    [(_c: Cell, b: Cell[]) => (b[0]!.promises = ["PRM-1"]), /branch 0: promises sit on the cell, not on a branch/],
    [(_c: Cell, b: Cell[]) => (b[0]!.branches = []), /branch 0: a branch holds no branches/],
    [(c: Cell) => (c.verdict = "許"), /holds its verdict in each branch, not its own/],
    [(c: Cell) => (c.evidence = [{ file: "src/a.ts", from: 1, to: 1 }]), /holds its evidence in each branch/],
    [(c: Cell) => (c.picks = ["harness:pi"]), /holds its picks in each branch/],
    [(c: Cell) => (c.text = ""), /持ち主: a cell needs its text/],
  ] as const)
    assert.match(branched(change), why, String(change));
  assert.match(
    faults((row) => (row.cells["持ち主"]!.when = { "env:STORE": "x" })),
    /持ち主: when and otherwise belong to a branch/,
  );
  assert.match(
    faults((row) => (row.cells["持ち主"]!.otherwise = true)),
    /持ち主: when and otherwise belong to a branch/,
  );
});

test("knob control: when names only knobs the catalog counts, gives an enumerated knob one of its values and a surface value only a surface the catalog holds, and picks only surfaces the catalog holds, each once", () => {
  assert.match(
    branched((_c, [on]) => (on!.when = { "feature-flag:gone": "on" })),
    /when names feature-flag:gone, which is no knob the catalog counts/,
  );
  assert.match(
    branched((_c, [on]) => (on!.when = { "harness:pi": "on" })),
    /when names harness:pi, which is no knob the catalog counts/,
  );
  assert.match(
    branched((_c, [on]) => (on!.when = { "env:STORE": ["pg"] as unknown as string })),
    /when gives env:STORE \["pg"\], and a knob's value is one string/,
  );
  assert.match(
    branched((_c, b) => {
      b[0]!.when = { "env:STORE": "pg" };
      b.splice(1, 0, structuredClone(b[0]!));
    }),
    /branch 1: branch 0 holds every knob this branch holds/,
  );
  assert.match(
    branched((_c, [on]) => (on!.when = { "feature-flag:swarms": "maybe" })),
    /gives feature-flag:swarms the value maybe, which is none of on・off/,
  );
  assert.equal(
    branched((_c, [on]) => (on!.when = { "admin-setting:base-model": "model-provider:openrouter", "env:STORE": "pg" })),
    "",
  );
  assert.match(
    branched((_c, [on]) => (on!.when = { "admin-setting:base-model": "model-provider:gone" })),
    /gives admin-setting:base-model the value model-provider:gone, which the catalog does not hold/,
  );
  assert.match(
    branched((_c, [on]) => (on!.picks = ["harness:codex"])),
    /picks harness:codex, which the catalog does not hold/,
  );
  assert.match(
    branched((_c, [on]) => (on!.picks = ["harness:pi", "harness:pi"])),
    /picks a surface twice/,
  );
  assert.match(
    faults((row) => (row.cells["持ち主"]!.picks = ["harness:codex"])),
    /持ち主: picks harness:codex, which the catalog does not hold/,
  );
});

test("order control: a branch whose knobs an earlier branch already holds is never reached, while the same branches in the other order, or with another value, are clean, so the order of the branches is part of what a cell says", () => {
  const wide: Cell = {
    when: { "feature-flag:swarms": "on", "env:STORE": "pg" },
    verdict: "断",
    evidence: [{ file: "src/a.ts", from: 5, to: 6 }],
    text: "pg なら断る",
  };
  assert.match(
    branched((_c, b) => b.splice(1, 0, structuredClone(wide))),
    /branch 1: branch 0 holds every knob this branch holds, so this branch is never reached/,
  );
  assert.equal(
    branched((_c, b) => b.unshift(structuredClone(wide))),
    "",
  );
  assert.equal(
    branched((_c, b) => b.splice(1, 0, { ...structuredClone(wide), when: { "feature-flag:swarms": "off" } })),
    "",
  );
  assert.match(
    branched((_c, b) => b.splice(1, 0, structuredClone(b[0]!))),
    /branch 1: branch 0 holds every knob this branch holds/,
  );
});

test("walk control: a branch left 未確かめ leaves its cell unsettled, a branch's evidence is read at its table's commit, and a branched cell's promises still place its grid", () => {
  const R = FIXTURE_CTX.requirements;
  const open = fixture((row) => {
    const cell = structuredClone(BRANCHED);
    cell.branches![1] = { otherwise: true, verdict: "未確かめ", text: "読んでいない" };
    row.cells["持ち主"] = cell;
    row.surfaces = ["route:GET /v1/things"];
  });
  assert.deepEqual(unsettledOf(open, R).map(lineOf), ["cell ROW-1 持ち主"]);
  const settled = fixture((row) => {
    row.cells["持ち主"] = structuredClone(BRANCHED);
    row.cells["持ち主"].branches![1]!.evidence = [{ file: "src/b.ts", from: 1, to: 1 }];
    row.surfaces = ["route:GET /v1/things"];
  });
  assert.deepEqual(unsettledOf(settled, R), []);
  assert.match(shrinkFaults(open, R, settled, R).join("\n"), /cell ROW-1 持ち主: unsettled here and settled/);
  assert.deepEqual([...(citedFiles(settled).get("e95c2563") ?? [])].sort(), ["src/a.ts", "src/b.ts"]);
  const requirements: Ledger["requirements"] = {
    "REQ-1": { name: "root", level: "large", parent: "", origin: "amate", state: "current" },
    "REQ-2": { name: "node", level: "medium", parent: "REQ-1", origin: "amate", state: "current" },
  };
  const ledger: Placed = {
    requirements,
    promises: {
      "PRM-1": {
        name: "p",
        ja: "約束",
        requirement: "REQ-2",
        origin: "amate",
        state: "current",
        operations: [],
        settings: [],
      },
    },
  };
  const only = fixture((row) => {
    row.cells["外の人"]!.promises = [];
    row.cells["持ち主"] = structuredClone(BRANCHED);
  });
  assert.deepEqual(promiseGrids(ledger, only).get("PRM-1"), [
    "GRD-1",
    "GRD-2",
    "GRD-3",
    "GRD-4",
    "GRD-5",
    "GRD-6",
    "GRD-7",
    "GRD-8",
    "GRD-9",
    "GRD-10",
    "GRD-11",
    "GRD-12",
  ]);
  assert.deepEqual(lostPairs(only, ledger, fixture(), ledger), []);
});

test("fact column control: a column the table declares a fact column holds a value seen with its day and commit, or a value read from the code with its lines, a quoted value inside those lines, never a verdict, and no other column holds a fact", () => {
  const SEEN: Cell = { value: "既定と同じ（off）", at: "2026-10-18", commit: "6d8dd3c1", text: "管理画面で読んだ" };
  const READ: Cell = { value: "ホーム", evidence: [{ file: "src/a.ts", from: 3, to: 4 }], text: "辞書の訳" };
  const fact = (kind: string, change: (cell: Cell, table: Table) => void = () => {}): string =>
    faults((row, table, grid) => {
      grid.stances = ["外の人"];
      table.fact_columns = { 持ち主: kind };
      const cell = structuredClone(kind === "seen" ? SEEN : READ);
      change(cell, table);
      row.cells["持ち主"] = cell;
    });
  for (const kind of ["seen", "read", "quoted"]) assert.equal(fact(kind), "", kind);
  for (const [kind, change, why] of [
    ["seen", (c: Cell) => delete c.value, /holds its fact in value/],
    ["seen", (c: Cell) => (c.at = "10-18"), /names the day it was read/],
    ["seen", (c: Cell) => delete c.commit, /names the commit production ran/],
    ["seen", (c: Cell) => (c.verdict = "許"), /is not a verdict, so it holds no verdict/],
    ["seen", (c: Cell) => (c.evidence = [{ file: "src/a.ts", from: 1, to: 1 }]), /holds no evidence/],
    ["read", (c: Cell) => delete c.evidence, /names its lines, as evidence/],
    ["read", (c: Cell) => (c.evidence = [{ file: "src/a.ts", from: 9, to: 11 }]), /runs past the end of the file/],
    ["read", (c: Cell) => delete (c as { text?: string }).text, /a cell needs its text/],
    ["read", (c: Cell) => (c.promises = ["PRM-1"]), /holds no promises/],
    ["read", (c: Cell) => (c.at = "2026-10-18"), /holds no at/],
    ["quoted", (c: Cell) => (c.value = "家"), /a quoted value appears in the lines it names, and "家" does not/],
    [
      "quoted",
      (c: Cell) => (c.evidence = [{ file: "src/a.ts", from: 4, to: 5 }]),
      /a quoted value appears in the lines it names/,
    ],
    [
      "seen",
      (_c: Cell, t: Table) => (t.fact_columns = { 持ち主: "seen", 管理者: "seen" }),
      /fact_columns names 管理者, which is not a column/,
    ],
    [
      "read",
      (_c: Cell, t: Table) => (t.fact_columns = { 持ち主: "guessed" }),
      /gives 持ち主 the kind "guessed", which is none of seen・read・quoted/,
    ],
    [
      "read",
      (_c: Cell, t: Table) => (t.fact_columns = { 持ち主: "constructor" }),
      /gives 持ち主 the kind "constructor", which is none of seen・read・quoted/,
    ],
    [
      "quoted",
      (c: Cell, t: Table) => {
        c.value = "家";
        t.fact_columns = { 持ち主: ["quoted"] as unknown as string };
      },
      /gives 持ち主 the kind \["quoted"\], which is none of seen・read・quoted/,
    ],
  ] as const)
    assert.match(fact(kind, change), why, `${kind} ${String(change)}`);
  for (const facts of [[], "", ["持ち主"], null])
    assert.match(
      fact("read", (_c: Cell, t: Table) => (t.fact_columns = facts as unknown as Record<string, string>)),
      /fact_columns maps each fact column to its kind/,
      JSON.stringify(facts),
    );
  assert.match(
    faults((row, table) => {
      table.fact_columns = { 持ち主: "read" };
      row.cells["持ち主"] = structuredClone(READ);
      table.columns.push("toString");
      row.cells["toString"] = { junk: 1 } as unknown as Cell;
    }),
    /toString: verdict undefined is none of/,
    "a column named like an inherited key is not read as a fact column",
  );
  assert.doesNotMatch(
    fact("read", (c: Cell) => (c.value = "家")),
    /quoted/,
    "a read value is not held to the words of its lines",
  );
  assert.match(
    faults((row, table, grid) => {
      table.fact_columns = { 持ち主: "read" };
      row.cells["持ち主"] = structuredClone(READ);
      grid.column_verdicts = { 持ち主: { 許: "x" } };
    }),
    /持ち主 holds facts, so it gives no verdicts/,
  );
  for (const field of ["value", "at", "commit"] as const) {
    assert.match(
      faults((row) => (row.cells["持ち主"] = { ...row.cells["持ち主"]!, [field]: "x" })),
      /持ち主: a fact belongs to a column the table declares a fact column/,
      field,
    );
    assert.match(
      faults((row) => {
        row.cells["持ち主"] = structuredClone(BRANCHED);
        row.cells["持ち主"].branches![0]![field] = "x";
      }),
      /持ち主: a fact belongs to a column the table declares a fact column/,
      `${field} in a branch`,
    );
  }
  const R = FIXTURE_CTX.requirements;
  const judgedGrids = fixture((row) => (row.surfaces = ["route:GET /v1/things"]));
  for (const kind of ["seen", "read"]) {
    const facts = fixture((row, table) => {
      table.fact_columns = { 持ち主: kind };
      row.cells["持ち主"] = structuredClone(kind === "seen" ? SEEN : READ);
      row.surfaces = ["route:GET /v1/things"];
    });
    assert.match(
      shrinkFaults(facts, R, judgedGrids, R).join("\n"),
      /cell ROW-1 持ち主: the mainline judges this cell and the branch turned its verdict into a fact/,
      kind,
    );
    assert.deepEqual(shrinkFaults(facts, R, facts, R), [], kind);
    assert.deepEqual(unsettledOf(facts, R), [], kind);
  }
});

test("screen control: a screen the code lists and no row holds, a row on a screen the code dropped, a row on two screens or on no screen, two rows on one screen, a table holding two kinds of screen and a kind held by two tables are each named, and a screen kind the catalog lists none of stops the walk", () => {
  const listed = new Set(["web-ui-view:chats", "web-ui-view:files", "admin-view:history", "route:GET /v1/things"]);
  const screen = (surfaces: string[]): Row => ({ name: surfaces.join(" "), surfaces, cells: {} });
  type Rows = Record<string, Row>;
  const menu = (change: (web: Rows, admin: Rows) => void = () => {}, code = listed): string => {
    const g = fixture();
    const web: Rows = { "ROW-1": screen(["web-ui-view:chats"]), "ROW-3": screen(["web-ui-view:files"]) };
    const admin: Rows = { "ROW-2": screen(["admin-view:history"]) };
    change(web, admin);
    const [table] = g[SCREEN_GRID]!.tables;
    g[SCREEN_GRID]!.tables = [
      { ...table!, rows: web },
      { ...table!, rows: admin },
    ];
    return screenFaults(g, code).join("\n");
  };
  assert.equal(menu(), "");
  for (const [change, why] of [
    [(w: Rows) => delete w["ROW-1"], /web-ui-view:chats: the code lists this screen, and no row of GRD-11 holds it/],
    [
      (_w: Rows, a: Rows) => (a["ROW-4"] = screen(["admin-view:gone"])),
      /admin-view:gone: a row of GRD-11 holds this screen, and the code no longer lists it/,
    ],
    [(w: Rows) => w["ROW-1"]!.surfaces!.push("admin-view:history"), /GRD-11 ROW-1: a row is one screen/],
    [(_w: Rows, a: Rows) => (a["ROW-4"] = screen(["route:GET /v1/things"])), /GRD-11 ROW-4: a row is one screen/],
    [(_w: Rows, a: Rows) => (a["ROW-4"] = screen([])), /GRD-11 ROW-4: a row is one screen/],
    [
      (_w: Rows, a: Rows) => (a["ROW-4"] = screen(["admin-view:history"])),
      /admin-view:history: two rows of GRD-11 hold this screen/,
    ],
    [
      (w: Rows, a: Rows) => {
        a["ROW-3"] = w["ROW-3"]!;
        delete w["ROW-3"];
      },
      /GRD-11 table 1: a table holds screens of one kind, and this one holds admin-view and web-ui-view/,
    ],
    [
      (w: Rows, a: Rows) => {
        a["ROW-2"]!.surfaces = ["web-ui-view:files"];
        delete w["ROW-3"];
        w["ROW-2b"] = screen(["admin-view:history"]);
      },
      /web-ui-view: one table of GRD-11 holds this kind, and tables 0 and 1 hold it/,
    ],
  ] as const)
    assert.match(menu(change), why, String(change));
  assert.match(
    menu(() => {}, new Set(["admin-view:history"])),
    /the catalog lists no web-ui-view; its anchor moved/,
  );
  assert.match(
    menu(() => {}, new Set(["web-ui-view:chats", "web-ui-view:files"])),
    /the catalog lists no admin-view; its anchor moved/,
  );
});

test("rows control: a table with no rows is red, so a grid emptied by a bad load is not a clean grid", () => {
  assert.match(
    faults((_r, table) => delete table.rows["ROW-1"]),
    /a table needs rows/,
  );
});

const helped = (change: (row: Row, table: Table, grid: Grid) => void = () => {}): string =>
  faults((row, table, grid) => {
    grid.supported = true;
    for (const cell of Object.values(row.cells))
      cell.support = { text: "この入口では止めます。", of: supportSource(cell) };
    change(row, table, grid);
  }, "GRD-12");

const withBranches = (row: Row): Cell => {
  const cell = structuredClone(BRANCHED);
  cell.support = { text: "設定しだいです。", of: supportSource(cell) };
  row.cells["持ち主"] = cell;
  return cell;
};

test("support control: every cell of a supported grid holds support, written for the cell as it reads now, through each branch, naming in Latin letters only the reader's words and the settings it lists, each a knob the catalog counts, while a grid not supported may hold none, and support sits on the cell, never on a branch", () => {
  assert.equal(helped(), "");
  assert.equal(
    faults(() => {}, "GRD-12"),
    "",
  );
  assert.match(
    helped((row) => delete row.cells["持ち主"]!.support),
    /GRD-12 ROW-12 持ち主: a cell of a supported grid holds support/,
  );
  assert.match(
    helped((_row, _table, grid) => (grid.supported = false)),
    /GRD-12: supported is true/,
  );
  for (const broken of [" ", null])
    assert.match(
      helped((row) => (row.cells["持ち主"]!.support = broken === null ? (null as never) : { text: broken, of: "" })),
      /持ち主: support needs its text/,
    );
  for (const change of [
    (cell: Cell) => (cell.text = "許（名簿に無い人は断る）"),
    (cell: Cell) => (cell.verdict = "断"),
  ])
    assert.match(
      helped((row) => change(row.cells["持ち主"]!)),
      /持ち主: support was written for the cell as it read before/,
    );
  for (const [name, word] of [
    ["`x`", "x"],
    ["plugins/auth/src", "plugins"],
    ["server.ts:123", "server"],
    ["appOnly", "appOnly"],
    ["s3Client", "s3Client"],
    ["IdentityService", "IdentityService"],
    ["email-allowed", "email"],
    ["__dirname", "__dirname"],
    ["設定「STORE」", "STORE"],
    ["（内部の名前: whoami）", "whoami"],
  ])
    assert.match(
      helped((row) => (row.cells["持ち主"]!.support!.text = `止めます。${name}`)),
      new RegExp(`持ち主: support names ${word}, which the help desk cannot read`),
    );
  const listing = (settings: string[], text: string) =>
    helped((row) => Object.assign(row.cells["持ち主"]!.support!, { text, settings }));
  assert.equal(
    listing(["env:STORE", "admin-setting:base-model"], "設定「STORE」と設定「base-model」で決まります。"),
    "",
  );
  assert.equal(listing([], "毎朝 9:00 に止めます。Slack と AMATE の IdP、URL と IP を見ます。"), "");
  assert.match(listing([], "止めます（ROW-12）。"), /持ち主: support names ROW, which the help desk cannot read/);
  assert.match(
    listing(["admin-setting:base-model"], "設定「base」で決まります。"),
    /持ち主: support names base, which the help desk cannot read/,
  );
  for (const settings of [5, null, ["env:STORE", 5]])
    assert.match(
      helped((row) => (row.cells["持ち主"]!.support!.settings = settings as never)),
      /持ち主: support lists its settings as a list of knobs/,
    );
  for (const settings of [
    ["env:STORE", "env:STORE_URL"],
    ["env:STORE_URL", "env:STORE"],
  ])
    assert.equal(listing(settings, "設定「STORE_URL」と設定「STORE」で決まります。"), "");
  assert.match(
    listing(["env:STORE"], "設定「STORE_2」で決まります。"),
    /持ち主: support names STORE_2, which the help desk cannot read/,
  );
  assert.match(
    listing(["env:NOPE"], "止めます。"),
    /持ち主: support lists env:NOPE, which is no knob the catalog counts/,
  );
  assert.match(listing(["env:STORE", "env:STORE"], "止めます。"), /持ち主: support lists a setting twice/);
  assert.equal(
    helped((row) => withBranches(row)),
    "",
  );
  const fact = (kind: string, cell: Cell) =>
    helped((row, table) => {
      table.fact_columns = { 外の人: kind };
      cell.support = { text: "この環境では有効でした。", of: supportSource(cell) };
      row.cells["外の人"] = cell;
    });
  const seen = (): Cell => ({ value: "on", at: "2026-10-28", commit: "e95c2563", text: "本番で on だった" });
  assert.equal(fact("seen", seen()), "");
  assert.equal(
    fact("read", { value: "ホーム", evidence: [{ file: "src/a.ts", from: 3, to: 4 }], text: "辞書の訳" }),
    "",
  );
  assert.match(
    helped((row, table) => {
      table.fact_columns = { 外の人: "seen" };
      const cell = seen();
      cell.support = { text: "この環境では有効でした。", of: supportSource(cell) };
      cell.value = "off";
      row.cells["外の人"] = cell;
    }),
    /外の人: support was written for the cell as it read before/,
  );
  for (const change of [
    (cell: Cell) => (cell.branches![1]!.text = "旗が off でも通す"),
    (cell: Cell) => (cell.branches![0]!.when = { "feature-flag:swarms": "off" }),
    (cell: Cell) => delete cell.branches![1]!.otherwise,
  ])
    assert.match(
      helped((row) => change(withBranches(row))),
      /持ち主: support was written for the cell as it read before/,
    );
  assert.doesNotMatch(
    helped((row) => {
      const cell = withBranches(row);
      cell.branches![0]!.when = { "feature-flag:swarms": "on", "env:STORE": "a" };
      cell.support!.of = supportSource(cell);
      cell.branches![0]!.when = { "env:STORE": "a", "feature-flag:swarms": "on" };
    }),
    /support was written for the cell as it read before/,
  );
  assert.equal(
    supportSource({ text: "許", when: { a: "b,c", "a,b": "c" } }),
    supportSource({ text: "許", when: { "a,b": "c", a: "b,c" } }),
  );
  assert.match(
    helped((row) => (withBranches(row).branches![0]!.support = { text: "許します。", of: "x" })),
    /持ち主 branch 0: support sits on the cell/,
  );
});

test("surface control: a row names only surfaces a current business node names, each once", () => {
  assert.deepEqual(
    gridFaults(
      fixture((row) => (row.surfaces = ["route:GET /v1/things"])),
      FIXTURE_CTX,
    ),
    [],
  );
  assert.match(
    faults((row) => (row.surfaces = ["route:GET /v1/nowhere"])),
    /which no current business node names/,
  );
  assert.match(
    faults((row) => (row.surfaces = ["route:GET /v1/rules"])),
    /which no current business node names/,
  );
  assert.match(
    faults((row) => (row.surfaces = ["route:GET /v1/things", "route:GET /v1/things"])),
    /names a surface twice/,
  );
});

test("knob row control: a row of the knob grid binds a knob the catalog counts without a business node, and a row of any other grid binds none", () => {
  const knobRow = (surfaces: string[], grid = "GRD-9"): string =>
    gridFaults(
      (() => {
        const out = fixture();
        const table = out[grid]!.tables[0]!;
        delete table.tree_rows;
        const row = Object.values(table.rows)[0]!;
        delete row.requirement;
        row.surfaces = surfaces;
        return out;
      })(),
      FIXTURE_CTX,
    ).join("\n");
  assert.equal(knobRow(["feature-flag:swarms"]), "");
  assert.match(
    knobRow(["feature-flag:gone"]),
    /GRD-9 ROW-9: names the knob feature-flag:gone, which the catalog does not hold/,
  );
  assert.match(
    knobRow(["feature-flag:swarms"], "GRD-8"),
    /GRD-8 ROW-8: names the knob feature-flag:swarms, which a row of GRD-9 binds/,
  );
  assert.match(
    knobRow(["route:GET /v1/rules"]),
    /GRD-9 ROW-9: names route:GET \/v1\/rules, which no current business node names/,
  );
});

test("knob ledger control: a row of the knob grid names a surface other than a knob only where the same row at the mainline already did, so the knob ledger cannot settle an operation's surface, nor borrow one another knob row names", () => {
  const R = FIXTURE_CTX.requirements;
  const named = (surfaces: string[]): Grids => fixture((row) => (row.surfaces = surfaces), "GRD-9");
  const before = named([]);
  before["GRD-1"]!.tables[0]!.rows["ROW-1"]!.surfaces = ["route:GET /v1/things"];
  const after = named(["route:GET /v1/things"]);
  after["GRD-1"]!.tables[0]!.rows["ROW-1"]!.surfaces = ["route:GET /v1/things"];
  assert.match(
    shrinkFaults(after, R, before, R).join("\n"),
    /row ROW-9 route:GET \/v1\/things: a row of GRD-9 binds knobs, and the mainline's ROW-9 did not name this surface/,
  );
  assert.deepEqual(shrinkFaults(after, R, after, R), []);
  const borrowed = (surfaces: string[]): Grids =>
    fixture((row, table) => {
      table.rows["ROW-90"] = { ...row, surfaces: ["route:GET /v1/things"] };
      row.surfaces = surfaces;
    }, "GRD-9");
  assert.match(
    shrinkFaults(borrowed(["route:GET /v1/things"]), R, borrowed([]), R).join("\n"),
    /row ROW-9 route:GET \/v1\/things: a row of GRD-9 binds knobs, and the mainline's ROW-9 did not name this surface/,
  );
  assert.deepEqual(
    shrinkFaults(named(["feature-flag:swarms"]), R, before, R).filter((f) => f.startsWith("row ROW-9")),
    [],
  );
});

test("hidden key control: a key of the grid ledger that starts with _ is named, since the read drops it and nothing inside it is checked", () => {
  assert.deepEqual(hiddenGrids(JSON.stringify({ "GRD-1": {}, _draft: {} })), ["_draft"]);
  assert.deepEqual(hiddenGrids(JSON.stringify({ "GRD-1": {} })), []);
});

test("reason control: a reason word backs a 働き無し cell only where no file:line can exist, so 口が無い or any other claim about the code with nothing behind it is red", () => {
  for (const reason of ["口が無い", "判定に効かない", "外への作用が無い", "通行証を使わない", "組み合わせが起きない"])
    assert.match(
      faults((row) => (row.cells["持ち主"] = { verdict: "働き無し", reason, text: reason })),
      /a reason is one of 作る前,/,
      reason,
    );
});

test("stray control: a stray settles by moving its row to a sibling or a child node, or by dropping the surface for a row whose node holds it, but never by moving the row up to an ancestor, a row that drops the surface settles the stray and leaves the surface to the ungridded list, and a stray the branch adds is growth", () => {
  const other = "route:GET /v1/other";
  const was: Requirements = {
    ...FIXTURE_CTX.requirements,
    "REQ-4": { parent: "REQ-1", state: "current", surfaces: [other] },
  };
  const stray = fixture((row) => (row.surfaces = [other]));
  assert.deepEqual(unsettledOf(stray, was).map(lineOf), [`stray ROW-1 ${other}`]);
  const sibling = fixture((row) => {
    row.requirement = "REQ-4";
    row.surfaces = [other];
  });
  assert.deepEqual(shrinkFaults(sibling, was, stray, was), []);
  const childNode: Requirements = {
    ...was,
    "REQ-4": { parent: "REQ-1", state: "current" },
    "REQ-5": { parent: "REQ-2", state: "current", surfaces: [other] },
  };
  const child = fixture((row) => {
    row.requirement = "REQ-5";
    row.surfaces = [other];
  });
  assert.deepEqual(shrinkFaults(child, childNode, stray, was), []);
  const handed = fixture((row) => delete row.surfaces);
  handed["GRD-2"]!.tables[0]!.rows["ROW-2"]!.requirement = "REQ-4";
  handed["GRD-2"]!.tables[0]!.rows["ROW-2"]!.surfaces = [other];
  assert.deepEqual(shrinkFaults(handed, was, stray, was), []);
  const rooted = fixture((row) => {
    row.requirement = "REQ-1";
    row.surfaces = [other];
  });
  assert.match(
    shrinkFaults(rooted, was, stray, was).join("\n"),
    /stray ROW-1 route:GET \/v1\/other: settled here by moving the row from REQ-2 up to its ancestor REQ-1/,
  );
  const lifted: Requirements = {
    ...was,
    "REQ-2": { parent: "", state: "current", surfaces: ["route:GET /v1/things"] },
  };
  assert.match(
    shrinkFaults(rooted, lifted, stray, was).join("\n"),
    /stray ROW-1 route:GET \/v1\/other: settled here by moving the row from REQ-2 up to its ancestor REQ-1/,
  );
  const unplaced = fixture((row, table) => {
    delete row.requirement;
    delete table.tree_rows;
    row.surfaces = [other];
  });
  assert.match(
    shrinkFaults(unplaced, was, stray, was).join("\n"),
    /stray ROW-1 route:GET \/v1\/other: settled here by taking the row off REQ-2/,
  );
  assert.deepEqual(
    shrinkFaults(
      fixture((row) => delete row.surfaces),
      was,
      stray,
      was,
    ),
    [],
  );
  const fresh = fixture((row) => (row.surfaces = ["route:GET /v1/things", other]));
  assert.match(
    shrinkFaults(fresh, was, sibling, was).join("\n"),
    /stray ROW-1 route:GET \/v1\/other: unsettled here and settled at the mainline/,
  );
});

test("locale control: the mainline read tells a file the commit lacks from a git that failed by git's exit status, not its wording, so it holds when git speaks Japanese", () => {
  const real = (process.env.PATH ?? "")
    .split(delimiter)
    .map((dir) => join(dir, "git"))
    .find((path) => existsSync(path));
  assert.ok(real, "no git on PATH");
  const bin = mkdtempSync(join(tmpdir(), "grids-ja-git-"));
  writeFileSync(
    join(bin, "git"),
    `#!/bin/sh\nerr=$(mktemp)\n"${real}" "$@" 2>"$err"\nrc=$?\nsed -e 's/does not exist in/は次に存在しません:/' -e 's/exists on disk, but not in/はディスクにありますが、次にはありません:/' -e 's/Not a valid object name/有効なオブジェクト名ではありません/' "$err" >&2\nrm -f "$err"\nexit $rc\n`,
  );
  chmodSync(join(bin, "git"), 0o755);
  const path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path}`;
  try {
    assert.equal(fileAt("HEAD", "deploy/layers/amate/no-such-file.txt", REPO), null);
    assert.match(fileAt("HEAD", "deploy/layers/amate/README.md", REPO) ?? "", /^# /);
    assert.throws(() =>
      fileAt("0000000000000000000000000000000000000000", "deploy/layers/amate/unbound-surfaces.txt", REPO),
    );
  } finally {
    process.env.PATH = path;
    rmSync(bin, { recursive: true, force: true });
  }
});

test("every cell a branch decides where the mainline had not has a record of how it was checked, each record names a cell that is settled, holds every field, and the mainline's records are all still here", (t) => {
  assert.deepEqual(checkFaults(checks, grids), []);
  t.diagnostic(`${checks.length} records`);
  const base = mainlineBase();
  const mainGridsText = mainlineLedger(base, "grids.json");
  if (mainGridsText === null) {
    t.diagnostic(`${MAINLINE} has no grids yet; this branch brings them`);
    return;
  }
  const mainChecksText = mainlineLedger(base, "cell-checks.jsonl");
  const mainChecks = mainChecksText === null ? [] : readChecks("cell-checks.jsonl at the mainline", mainChecksText);
  assert.deepEqual(unrecordedFaults(grids, entries<Grid>(GRIDS, mainGridsText), checks, mainChecks), []);
  assert.deepEqual(droppedChecks(checks, mainChecks, grids, entries<Grid>(GRIDS, mainGridsText)), []);
});

const CHECK: Check = {
  cell: "ROW-1 持ち主",
  means: "読み",
  not_seen: "",
  commit: "e95c2563",
  by: "AI",
  minutes: 1,
  at: "2026-10-19",
};

const recorded = (change: (check: Check) => void, grids: Grids = fixture()): string => {
  const check = structuredClone(CHECK);
  change(check);
  return [...checkFaults([check], grids), ...checkCommitFaults([check], FIXTURE_CTX)].join("\n");
};

test("record control: a record that holds every field is clean, and one naming a cell or branch the grids lack, a cell not decided (未確かめ or an observed value), missing a field, or pointing at a commit the branch did not grow from is red", () => {
  assert.equal(
    recorded(() => {}),
    "",
  );
  assert.match(
    recorded((c) => (c["cell"] = "ROW-99 持ち主")),
    /ROW-99 持ち主 names no cell/,
  );
  assert.match(
    recorded((c) => (c["cell"] = "ROW-1 作った人")),
    /ROW-1 作った人 names no cell/,
  );
  for (const field of CHECK_FIELDS)
    assert.match(
      recorded((c) => delete c[field]),
      new RegExp(`missing ${field}`),
    );
  for (const field of ["verdict", "evidence"])
    assert.match(
      recorded((c) => (c[field] = "許")),
      new RegExp(`${field} is no field of a record`),
    );
  assert.match(
    recorded((c) => (c["not_seen"] = 3)),
    /not_seen is a string/,
  );
  assert.match(
    recorded((c) => (c["means"] = "勘")),
    /means 勘 is none of/,
  );
  assert.match(
    recorded((c) => (c["by"] = "犬")),
    /by 犬 is none of/,
  );
  assert.match(
    recorded((c) => (c["minutes"] = -1)),
    /minutes is a number from 0/,
  );
  assert.match(
    recorded((c) => (c["at"] = "10/19")),
    /at is a day written/,
  );
  assert.match(
    recorded((c) => (c["commit"] = "deadbeef")),
    /commit deadbeef is not a commit this branch grew from/,
  );
  assert.match(
    recorded((c) => (c["branch"] = 0)),
    /ROW-1 持ち主 has no branch 0/,
  );
  assert.match(checkFaults([CHECK, CHECK], fixture()).join("\n"), /line 2: ROW-1 持ち主 is recorded twice/);
  const open = fixture((row) => (row.cells["持ち主"] = { verdict: "未確かめ", text: "読んでいない" }));
  assert.match(
    recorded(() => {}, open),
    /ROW-1 持ち主 is not decided/,
  );
  const seen = fixture(
    (row) => (row.cells["持ち主"] = { value: "見た", at: "2026-10-18", commit: "e95c2563", text: "見た" }),
  );
  assert.match(
    recorded(() => {}, seen),
    /ROW-1 持ち主 is not decided/,
  );
});

test("record branch control: a branched cell is recorded one line per branch, a branch that does not exist is red, and a record without its branch is red", () => {
  const split = fixture((row) => (row.cells["持ち主"] = structuredClone(BRANCHED)));
  assert.match(
    recorded(() => {}, split),
    /ROW-1 持ち主 branches, so a record names the branch/,
  );
  assert.equal(
    recorded((c) => (c["branch"] = 1), split),
    "",
  );
  assert.match(
    recorded((c) => (c["branch"] = 2), split),
    /ROW-1 持ち主 has no branch 2/,
  );
  assert.match(
    recorded((c) => (c["branch"] = -1), split),
    /has no branch -1/,
  );
  assert.match(
    recorded((c) => (c["branch"] = "0"), split),
    /has no branch 0/,
  );
});

test("unrecorded control: a cell decided where the mainline had not (未確かめ, an observed value, no cell, or another shape) without a record is red whether it became 許, 断 or 働き無し, a branched cell needs a line per settled branch, and an unchanged or already settled cell needs none", () => {
  const was = fixture((row) => (row.cells["持ち主"] = { verdict: "未確かめ", text: "読んでいない" }));
  const now = fixture();
  assert.match(
    unrecordedFaults(now, was, []).join("\n"),
    /cell ROW-1 持ち主: decided where the mainline had not with no record/,
  );
  assert.deepEqual(unrecordedFaults(now, was, [CHECK]), []);
  assert.deepEqual(unrecordedFaults(now, now, []), []);
  assert.deepEqual(unrecordedFaults(was, was, []), []);
  const none = fixture((row) => (row.cells["持ち主"] = { verdict: "働き無し", reason: "作る前", text: "作る前" }));
  assert.match(unrecordedFaults(none, was, []).join("\n"), /cell ROW-1 持ち主: decided where the mainline had not/);
  const refused = fixture((row) => (row.cells["持ち主"] = { verdict: "断", promises: ["PRM-1"], text: "断" }));
  assert.match(unrecordedFaults(refused, was, []).join("\n"), /cell ROW-1 持ち主: decided where the mainline had not/);
  const open = fixture((row) => {
    const cell = structuredClone(BRANCHED);
    cell.branches!.forEach((b) => ((b.verdict = "未確かめ"), delete b.evidence));
    row.cells["持ち主"] = cell;
  });
  const split = fixture((row) => (row.cells["持ち主"] = structuredClone(BRANCHED)));
  const lines = unrecordedFaults(split, open, [{ ...CHECK, branch: 0 }]).join("\n");
  assert.match(lines, /cell ROW-1 持ち主 branch 1: decided where the mainline had not/);
  assert.doesNotMatch(lines, /branch 0/);
  assert.deepEqual(
    unrecordedFaults(split, open, [
      { ...CHECK, branch: 0 },
      { ...CHECK, branch: 1 },
    ]),
    [],
  );
  const half = fixture((row) => {
    const cell = structuredClone(BRANCHED);
    delete cell.branches![0]!.evidence;
    cell.branches![0]!.verdict = "未確かめ";
    row.cells["持ち主"] = cell;
  });
  assert.deepEqual(unrecordedFaults(split, split, []), []);
  const added = fixture((row, table) => {
    table.rows["ROW-90"] = { ...structuredClone(row), cells: { 持ち主: structuredClone(row.cells["持ち主"]!) } };
  });
  assert.match(unrecordedFaults(added, now, []).join("\n"), /cell ROW-90 持ち主: decided where the mainline had not/);
  assert.deepEqual(unrecordedFaults(added, now, [{ ...CHECK, cell: "ROW-90 持ち主" }]), []);
  const observed = fixture(
    (row) => (row.cells["持ち主"] = { value: "見た", at: "2026-10-18", commit: "e95c2563", text: "見た" }),
  );
  assert.match(unrecordedFaults(now, observed, []).join("\n"), /cell ROW-1 持ち主: decided where the mainline had not/);
  assert.deepEqual(unrecordedFaults(now, observed, [CHECK]), []);
  const observedBranched = fixture((row) => (row.cells["持ち主"] = structuredClone(BRANCHED)));
  assert.match(unrecordedFaults(observedBranched, observed, []).join("\n"), /branch 0[\s\S]*branch 1/);
  assert.deepEqual(unrecordedFaults(observed, observed, []), []);
  const settledWas = fixture((row) => (row.cells["持ち主"] = structuredClone(BRANCHED)));
  const plain = fixture();
  assert.match(unrecordedFaults(settledWas, plain, []).join("\n"), /branch 0[\s\S]*branch 1/);
  const appendedSettled = fixture((row) => {
    const cell = structuredClone(BRANCHED);
    cell.branches!.push({ ...structuredClone(cell.branches![0]!), when: { "feature-flag:other": "on" } });
    row.cells["持ち主"] = cell;
  });
  assert.match(unrecordedFaults(appendedSettled, settledWas, []).join("\n"), /branch 2/);
  const carried = { ...CHECK, branch: 2 };
  assert.match(unrecordedFaults(appendedSettled, settledWas, [carried], [carried]).join("\n"), /branch 2/);
  const insertedSettled = fixture((row) => {
    const cell = structuredClone(BRANCHED);
    cell.branches!.unshift({ ...structuredClone(cell.branches![0]!), when: { "feature-flag:other": "on" } });
    row.cells["持ち主"] = cell;
  });
  assert.match(unrecordedFaults(insertedSettled, settledWas, []).join("\n"), /branch 0[\s\S]*branch 1[\s\S]*branch 2/);
  const mainRecord = { ...CHECK, branch: 1 };
  assert.match(unrecordedFaults(insertedSettled, settledWas, [mainRecord], [mainRecord]).join("\n"), /branch 1/);
  assert.doesNotMatch(
    unrecordedFaults(insertedSettled, settledWas, [{ ...mainRecord, minutes: 2 }], [mainRecord]).join("\n"),
    /branch 1/,
  );
  assert.deepEqual(unrecordedFaults(settledWas, settledWas, [], [mainRecord]), []);
  const twoKnobs = (order: string[]) =>
    fixture((row) => {
      const cell = structuredClone(BRANCHED);
      cell.branches![0]!.when = Object.fromEntries(order.map((k) => [k, "on"]));
      row.cells["持ち主"] = cell;
    });
  assert.deepEqual(
    droppedChecks(
      [],
      [{ ...CHECK, branch: 0 }],
      twoKnobs(["feature-flag:b", "feature-flag:a"]),
      twoKnobs(["feature-flag:a", "feature-flag:b"]),
    ).length,
    1,
  );
  const cut = structuredClone(BRANCHED);
  const third = { ...structuredClone(cut.branches![0]!), when: { "feature-flag:other": "on" } };
  const withThird = (order: number[]) =>
    fixture((row) => {
      const branches = [cut.branches![0]!, third, cut.branches![1]!];
      row.cells["持ち主"] = { ...structuredClone(cut), branches: order.map((i) => structuredClone(branches[i]!)) };
    });
  const appended = fixture((row) => {
    row.cells["持ち主"] = {
      ...structuredClone(cut),
      branches: [structuredClone(cut.branches![0]!), structuredClone(cut.branches![1]!), structuredClone(third)],
    };
  });
  assert.match(unrecordedFaults(appended, open, []).join("\n"), /branch 2/);
  assert.match(unrecordedFaults(withThird([0, 1, 2]), open, []).join("\n"), /branch 0[\s\S]*branch 1[\s\S]*branch 2/);
  const front = fixture((row) => {
    const cell = structuredClone(BRANCHED);
    cell.branches!.unshift({ ...structuredClone(third), verdict: "許" });
    row.cells["持ち主"] = cell;
  });
  const frontWas = fixture((row) => {
    const cell = structuredClone(BRANCHED);
    cell.branches![0]!.verdict = "未確かめ";
    delete cell.branches![0]!.evidence;
    row.cells["持ち主"] = cell;
  });
  assert.match(unrecordedFaults(front, frontWas, []).join("\n"), /branch 0[\s\S]*branch 1[\s\S]*branch 2/);
  const swapped = fixture((row) => {
    const cell = structuredClone(BRANCHED);
    cell.branches!.reverse();
    row.cells["持ち主"] = cell;
  });
  assert.match(unrecordedFaults(swapped, half, []).join("\n"), /branch 0[\s\S]*branch 1/);
  assert.match(unrecordedFaults(split, half, []).join("\n"), /branch 0/);
  assert.doesNotMatch(unrecordedFaults(split, half, []).join("\n"), /branch 1/);
});

test("record drop control: a record the mainline holds that the branch no longer holds is named while its cell stays settled in the same shape, and a record added, or one for a cell turned back to 未確かめ or split, is not", () => {
  const settled = fixture();
  const branched = fixture((row) => (row.cells["持ち主"] = structuredClone(BRANCHED)));
  const open = fixture((row) => (row.cells["持ち主"] = { verdict: "未確かめ", text: "読んでいない" }));
  const dropped = (checks: Check[], mainChecks: Check[], now: Grids, was: Grids): string =>
    droppedChecks(checks, mainChecks, now, was).join("\n");
  assert.match(
    dropped([], [CHECK], settled, settled),
    /ROW-1 持ち主: the mainline holds this record and the branch dropped it/,
  );
  assert.equal(dropped([CHECK], [], settled, settled), "");
  assert.equal(dropped([CHECK], [CHECK], settled, settled), "");
  assert.match(dropped([CHECK], [{ ...CHECK, branch: 0 }], branched, branched), /branch 0: the mainline holds/);
  assert.equal(dropped([], [CHECK], open, settled), "");
  assert.equal(dropped([], [CHECK], branched, settled), "");
  assert.equal(dropped([], [{ ...CHECK, branch: 0 }], settled, branched), "");
  assert.equal(
    dropped(
      [],
      [CHECK],
      fixture((row) => delete row.cells["持ち主"]),
      settled,
    ),
    "",
  );
});

test("record key control: a record of a branch and a record of a cell whose column is named like that branch are two records", () => {
  assert.notEqual(checkKey({ ...CHECK, branch: 0 }), checkKey({ ...CHECK, cell: "ROW-1 持ち主 branch 0" }));
  const branched = fixture((row) => (row.cells["持ち主"] = structuredClone(BRANCHED)));
  const was = fixture((row) => {
    const cell = structuredClone(BRANCHED);
    cell.branches!.forEach((b) => ((b.verdict = "未確かめ"), delete b.evidence));
    row.cells["持ち主"] = cell;
  });
  assert.match(
    unrecordedFaults(branched, was, [
      { ...CHECK, cell: "ROW-1 持ち主 branch 0" },
      { ...CHECK, branch: 1 },
    ]).join("\n"),
    /cell ROW-1 持ち主 branch 0: decided where the mainline had not/,
  );
});

test("record read control: a line that is not JSON or not an object is named with its line, and blank lines are skipped", () => {
  assert.deepEqual(readChecks("f", `\n${JSON.stringify(CHECK)}\n\n`), [CHECK]);
  assert.throws(() => readChecks("f", `${JSON.stringify(CHECK)}\n{oops`), /f line 2 is not JSON/);
  assert.throws(() => readChecks("f", "[]"), /f line 1 is not a JSON object/);
  assert.throws(() => readChecks("f", "null"), /f line 1 is not a JSON object/);
});
