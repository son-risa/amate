import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";
import { propertyNameOf, sourceOf, stringOf, visit } from "./program.ts";
import { byNumber, loadLedger, type Ledger } from "./requirements.ts";
import { coreRouteTenancies, markRouteTenancy, type RouteTenancy } from "./route-tenancy.ts";
import { CELLS } from "./six-lists-grid.ts";
import { DIRECT, forPage, HELD, HOLDING, LABELS, NONE, renderPage } from "./six-lists-page.ts";
import { checkSteps, type Goal, type Setting } from "./six-lists-steps.ts";
import { markTenancy, tenancyAllowed, type Child, type TableRow } from "./tenancy.ts";

const HERE = dirname(fileURLToPath(import.meta.url));
const HOME = join(HERE, "six-lists");
const TENANT_TABLES = join(HERE, "../../../test/tenant-tables.test.ts");

type Mark = { t: string; p: string[] };
type OpMark = { t: string; s: string[]; w: string[] };
type Ids = Array<{ id: string }>;
export type SixLists = {
  PA: Record<string, OpMark>;
  ST: Setting[];
  PV: Record<string, Mark>;
  XPV: Record<string, Mark>;
  ROWS: Row[];
  RT: RouteTenancy[];
  DMR: Array<TableRow & { did?: string }>;
  UT: Record<string, string>;
  TJ: Goal[];
  SCREENS: Ids;
  XS: Ids;
  XOR: Ids;
  NR: string[];
  [list: string]: unknown;
};
export type SyncCounts = {
  retired_refs_removed: number;
  operations: Record<string, number>;
};

export function untenantedTables(text: string): Record<string, string> {
  const found: Record<string, string>[] = [];
  visit(sourceOf(TENANT_TABLES, text), (node) => {
    if (!ts.isVariableDeclaration(node) || node.name.getText() !== "UNTENANTED") return;
    if (!node.initializer || !ts.isObjectLiteralExpression(node.initializer))
      throw new Error("UNTENANTED is not an object literal; read it before counting tenant tables");
    const tables: Record<string, string> = {};
    for (const prop of node.initializer.properties) {
      const name = ts.isPropertyAssignment(prop) ? propertyNameOf(prop.name) : undefined;
      const why = ts.isPropertyAssignment(prop) ? stringOf(prop.initializer) : undefined;
      if (name === undefined || why === undefined)
        throw new Error(`UNTENANTED holds ${prop.getText()}, which is not a table name with a reason`);
      tables[name] = why;
    }
    found.push(tables);
  });
  if (found.length !== 1) throw new Error(`test/tenant-tables.test.ts declares UNTENANTED ${found.length} times`);
  return found[0]!;
}

export async function loadBase(): Promise<SixLists> {
  const base = JSON.parse(readFileSync(join(HOME, "base.json"), "utf8")) as SixLists;
  return {
    ...base,
    TJ: JSON.parse(readFileSync(join(HOME, "steps.json"), "utf8")) as Goal[],
    UT: untenantedTables(readFileSync(TENANT_TABLES, "utf8")),
    RT: await coreRouteTenancies(),
  };
}

function tally(values: string[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const v of values) out[v] = (out[v] ?? 0) + 1;
  return out;
}

function heldBy(ledger: Ledger, field: "operations" | "settings"): Map<string, string[]> {
  const held = new Map<string, string[]>();
  for (const [id, promise] of Object.entries(ledger.promises).sort(([a], [b]) => byNumber(a, b))) {
    if (promise.state !== "current") continue;
    for (const row of promise[field]) held.set(row, [...(held.get(row) ?? []), id]);
  }
  return held;
}

function fromLedger(lists: SixLists, ledger: Ledger): void {
  const operations = heldBy(ledger, "operations");
  for (const [row, mark] of Object.entries(lists.PA)) {
    if (mark.s.length > 0) throw new Error(`base.json names promises for ${row}; the ledger's operations hold them`);
    mark.s = operations.get(row) ?? [];
    if (mark.s.length > 0) mark.t = HELD;
  }
  const settings = heldBy(ledger, "settings");
  for (const { id: row } of lists.ST) {
    const mark = lists.PV[row]!;
    if (mark.p.length > 0) throw new Error(`base.json names promises for ${row}; the ledger's settings hold them`);
    mark.p = settings.get(row) ?? [];
    if (mark.p.length > 0) mark.t = DIRECT;
  }
}

function dropRetired(lists: SixLists, ledger: Ledger): number {
  let removed = 0;
  for (const mark of [...Object.values(lists.PV), ...Object.values(lists.XPV)]) {
    const had = mark.p.length;
    mark.p = mark.p.filter((id) => {
      const promise = ledger.promises[id];
      if (promise === undefined) throw new Error(`the six lists name ${id}, which the ledger does not hold`);
      return promise.state === "current";
    });
    removed += had - mark.p.length;
    if (HOLDING.includes(mark.t) && had > 0 && mark.p.length === 0) mark.t = NONE;
  }
  return removed;
}

export type Row = {
  id: string;
  via: string;
  status: string;
  label?: string;
  cells?: string[];
  children: Child[];
  differ?: unknown[];
};

const VIAS = new Set(["親", "尋ねた人", "範囲", "組織の全体", "配備の全体", "直接", "未"]);

function checkCells(owner: string, cells: string[] | undefined): void {
  if (cells !== undefined && cells.length !== CELLS)
    throw new Error(`${owner} has ${cells.length} permission cells, not ${CELLS}`);
}

function checkShape(rows: Row[]): void {
  for (const row of rows) {
    if (!VIAS.has(row.via)) throw new Error(`${row.id} has via ${row.via}`);
    if (row.label !== undefined && !Object.hasOwn(LABELS, row.label))
      throw new Error(`${row.id} has label ${row.label}`);
    if (row.label === undefined && row.status !== "")
      throw new Error(`${row.id} has status ${JSON.stringify(row.status)} with label ${row.label}`);
    if (row.cells === undefined && LABELS[row.label ?? ""]?.closed === undefined)
      throw new Error(`${row.id} has no permission cells, and label ${row.label} has no words for such a row`);
    checkCells(row.id, row.cells);
    for (const child of row.children) {
      checkCells(`${row.id} ${child.name}`, child.cells);
      if (!tenancyAllowed(child))
        throw new Error(`${row.id} ${child.name} has tenant ${JSON.stringify(child.tenant)} as ${child.kind}`);
    }
  }
}

function summarize(rows: Row[]): Record<string, unknown> {
  const children = rows.flatMap((r) => r.children);
  return {
    parents: rows.length,
    labels: tally(rows.flatMap((r) => r.label ?? [])),
    entries: children.length,
    kinds: tally(children.map((c) => c.kind)),
    cells: tally(children.flatMap((c) => c.cells ?? [])),
    diff_parents: rows.filter((r) => (r.differ ?? []).length > 0).length,
  };
}

export function syncSixLists(base: SixLists, ledger: Ledger): { lists: SixLists; counts: SyncCounts } {
  const lists = structuredClone(base);
  markRouteTenancy(lists.ROWS, lists.RT, lists.NR);
  checkShape(lists.ROWS);
  lists.SUM = summarize(lists.ROWS);
  forPage(lists.ROWS);
  markTenancy(lists.DMR, lists.UT);
  checkSteps(lists, lists.TJ);
  fromLedger(lists, ledger);
  const removed = dropRetired(lists, ledger);
  return {
    lists,
    counts: {
      retired_refs_removed: removed,
      operations: tally(Object.values(lists.PA).map((m) => m.t)),
    },
  };
}

async function main(): Promise<number> {
  const out = process.argv[2];
  if (out === undefined) {
    process.stderr.write("usage: node deploy/layers/amate/six-lists.ts <out-dir>\n");
    return 2;
  }
  const ledger = loadLedger();
  const { lists, counts } = syncSixLists(await loadBase(), ledger);
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, "index.html"), renderPage(readFileSync(join(HOME, "page.html"), "utf8"), lists, ledger));
  process.stdout.write(`${JSON.stringify(counts, null, 1)}\n`);
  return 0;
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(await main());
}
