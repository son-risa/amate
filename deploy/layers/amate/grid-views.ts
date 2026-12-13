type ViewCell = { verdict?: string; value?: string; branches?: ViewCell[] };
type ViewRow = { name: string; axes?: string[]; requirement?: string; cells: Record<string, ViewCell> };
export type ViewTable = { rows_are?: string; columns: string[]; rows: Record<string, ViewRow> };
export type ViewGrid = { name: string; column_meanings?: Record<string, string>; tables: ViewTable[] };

type Fold = { cell: "list" | "marks" | "merge"; short?: Record<string, string>; none?: string; column_word?: string };
export type TableView = {
  fold?: Fold;
  defaults?: Record<string, string>;
  same_as?: Record<string, string>;
  labels?: Record<string, Record<string, string>>;
};
export type GridView = TableView & { tables?: TableView[] };

const MARK: Record<string, string> = { 許: "○", 断: "×", 未確かめ: "?", 働き無し: "―", 変わらない: "＝" };
const QUIET = "働き無し";

const esc = (text: string): string => text.replaceAll("|", "\\|").replaceAll("\n", " ");
const row = (cells: string[]): string => `| ${cells.map(esc).join(" | ")} |`;
const head = (cells: string[]): string[] => [row(cells), `|${"---|".repeat(cells.length)}`];

export function judgementsOf<C extends { branches?: C[] }>(cell: C): C[] {
  return cell.branches ?? [cell];
}

function tableView(view: GridView, index: number): TableView {
  const { tables, ...shared } = view;
  const own = tables?.[index] ?? {};
  return {
    fold: own.fold ?? shared.fold,
    defaults: { ...shared.defaults, ...own.defaults },
    same_as: { ...shared.same_as, ...own.same_as },
    labels: { ...shared.labels, ...own.labels },
  };
}

function verdictsOf(cell: ViewCell): string[] {
  return judgementsOf(cell).map((j) => j.verdict ?? "");
}

function mark(view: TableView, column: string, cell: ViewCell): string {
  if (cell.value !== undefined) return cell.value;
  return verdictsOf(cell)
    .map((v) => view.labels?.[column]?.[v] ?? MARK[v] ?? v)
    .join("|");
}

function departs(cell: ViewCell, verdict: string): boolean {
  return verdictsOf(cell).some((v) => v !== QUIET && v !== verdict);
}

function sameAs(cell: ViewCell, target: ViewCell): boolean {
  return cell.value === target.value && verdictsOf(cell).join("|") === verdictsOf(target).join("|");
}

const isTag = (text: string): boolean => /^[A-Z][0-9]+$/.test(text);

function nameExtras(name: string, [row = "", column = ""]: string[], word: string | undefined): string | undefined {
  const at = name.indexOf("×");
  if (!row || !column || at < 0 || at !== name.lastIndexOf("×") || name[at + 1] !== " ") return undefined;
  if (column.includes("（")) return undefined;
  if (column === word) return undefined;
  if (/^[A-Z][0-9]+ /.test(row)) return undefined;
  const before = name.slice(0, at);
  const spaced = before.endsWith(" ");
  if (!spaced && !row.endsWith("）")) return undefined;
  const left = spaced ? before.slice(0, -1) : before;
  const tag = left.slice(0, Math.max(0, left.length - row.length - 1));
  if (left !== row && !(left.endsWith(` ${row}`) && isTag(tag))) return undefined;
  const after = name.slice(at + 2);
  const right = word && after.startsWith(`${word} `) ? after.slice(word.length + 1) : after;
  if (!right.startsWith(column)) return undefined;
  const note = right.slice(column.length);
  if (note !== "" && !/^（[^（）]+）$/.test(note)) return undefined;
  return [tag, note].filter(Boolean).join(" ");
}

function quiet(cell: ViewCell): boolean {
  return verdictsOf(cell).every((v) => v === QUIET);
}

function requirementsOf(rows: ViewRow[]): string {
  return [...new Set(rows.flatMap((r) => (r.requirement ? [r.requirement] : [])))].join("・") || "―";
}

function folded(fold: Fold, column: string, cell: ViewCell): string {
  const word = fold.short?.[column] ?? column;
  if (cell.value !== undefined) return `${word}=${cell.value}`;
  const vs = verdictsOf(cell);
  const split = new Set(vs).size > 1 ? "※" : "";
  if (vs.includes("許")) return `${word}${split}`;
  if (vs.includes("未確かめ")) return `?${word}${split}`;
  return "";
}

function foldCell(view: TableView, fold: Fold, columns: string[], r: ViewRow): string {
  if (fold.cell === "marks") return columns.map((c) => mark(view, c, r.cells[c]!)).join(" / ");
  const parts = columns.map((c) => folded(fold, c, r.cells[c]!)).filter(Boolean);
  if (parts.length) return parts.join("・");
  return columns.some((c) => verdictsOf(r.cells[c]!).includes("断")) ? (fold.none ?? "×") : "―";
}

export type Rendered = { lines: string[]; placed: string[] };

export function renderTable(table: ViewTable, view: TableView): Rendered {
  const lines: string[] = [];
  const placed: string[] = [];
  const entries = Object.entries(table.rows);
  const rules: Array<{ column: string; text: string; departing: (r: ViewRow) => boolean }> = [];
  for (const [column, verdict] of Object.entries(view.defaults ?? {}))
    rules.push({
      column,
      text: `既定は ${view.labels?.[column]?.[verdict] ?? `${MARK[verdict] ?? verdict}（${verdict}）`}`,
      departing: (r) => departs(r.cells[column]!, verdict),
    });
  for (const [column, target] of Object.entries(view.same_as ?? {}))
    rules.push({
      column,
      text: `既定は「${target}」と同じ`,
      departing: (r) => !sameAs(r.cells[column]!, r.cells[target]!),
    });
  const exceptions: string[] = [];
  const ruleLines = rules.map(({ column, text, departing }) => {
    let count = 0;
    let skipped = 0;
    for (const [id, r] of entries) {
      const cell = r.cells[column]!;
      placed.push(`${id}\t${column}`);
      if (!departing(r)) {
        if (quiet(cell)) skipped += 1;
        continue;
      }
      count += 1;
      exceptions.push(`- ${column}: ${id} ${r.name} → ${mark(view, column, cell)}`);
    }
    return [column, text, `${count}/${entries.length}${skipped ? `（働き無しの ${skipped} は省く）` : ""}`];
  });
  if (ruleLines.length) {
    lines.push(...head(["列", "既定", "例外"]), ...ruleLines.map(row), "");
    if (exceptions.length) lines.push("例外の行:", "", ...exceptions, "");
  }
  const rest = table.columns.filter((c) => !rules.some((rule) => rule.column === c));
  if (!rest.length) return { lines, placed };
  if (view.fold?.cell === "merge") {
    const groups = new Map<string, Map<string, Array<[string, ViewRow]>>>();
    for (const [id, r] of entries) {
      for (const c of rest) placed.push(`${id}\t${c}`);
      const [thing] = r.axes as [string, string];
      const marks = rest.map((c) => mark(view, c, r.cells[c]!)).join("\t");
      const byMarks = groups.get(thing) ?? new Map<string, Array<[string, ViewRow]>>();
      groups.set(thing, byMarks.set(marks, [...(byMarks.get(marks) ?? []), [id, r]]));
    }
    lines.push(
      "マスの印が同じ操作は 1 行にまとめ、元の行の id を右端に並べる。",
      "",
      ...head(["物", "操作", ...rest, "要件", "行"]),
    );
    for (const [thing, byMarks] of groups) {
      for (const [marks, rows] of byMarks) {
        const ops = rows.map(([, r]) => r.axes![1]!);
        lines.push(
          row([
            thing,
            ops.join("・"),
            ...marks.split("\t"),
            requirementsOf(rows.map(([, r]) => r)),
            rows.map(([id]) => id).join("・"),
          ]),
        );
      }
    }
    lines.push("");
    return { lines, placed };
  }
  if (!view.fold) {
    lines.push(...head(["行", ...rest, "要件"]));
    for (const [id, r] of entries) {
      for (const c of rest) placed.push(`${id}\t${c}`);
      lines.push(row([`${id} ${r.name}`, ...rest.map((c) => mark(view, c, r.cells[c]!)), r.requirement ?? "―"]));
    }
    lines.push("");
    return { lines, placed };
  }
  const fold = view.fold;
  const across = [...new Set(entries.map(([, r]) => r.axes![1]!))];
  const groups = new Map<string, Map<string, [string, ViewRow]>>();
  for (const [id, r] of entries) {
    const [left, right] = r.axes as [string, string];
    groups.set(left, (groups.get(left) ?? new Map<string, [string, ViewRow]>()).set(right, [id, r]));
  }
  lines.push(
    fold.cell === "marks"
      ? `マスの値: ${rest.join(" / ")} の順に印を並べる。`
      : `マスの値: 許のある列 ${rest.map((c) => `${fold.short?.[c] ?? c}＝${c}`).join("、")}。? を頭に付けたものは許が無く未確かめのある列、※ は枝で判定が分かれる列。許も未確かめも無く断があれば「${fold.none ?? "×"}」。`,
    "",
    ...head(["行", ...across, "要件"]),
  );
  for (const [left, at] of groups) {
    lines.push(
      row([
        left,
        ...across.map((key) => {
          const hit = at.get(key);
          if (!hit) return "（行が無い）";
          for (const c of rest) placed.push(`${hit[0]}\t${c}`);
          return foldCell(view, fold, rest, hit[1]);
        }),
        requirementsOf([...at.values()].map(([, r]) => r)),
      ]),
    );
  }
  lines.push("");
  const named = entries.filter(([, r]) => nameExtras(r.name, r.axes!, fold.column_word));
  if (named.length)
    lines.push("名前が 2 つの軸のほかに札か注を持つ行:", "", ...named.map(([id, r]) => `- ${id} ${r.name}`), "");
  return { lines, placed };
}

export function renderGrid(grid: ViewGrid, view: GridView): Rendered {
  const lines: string[] = [];
  const placed: string[] = [];
  grid.tables.forEach((table, index) => {
    if (grid.tables.length > 1) lines.push(`表 ${index + 1}${table.rows_are ? `（${table.rows_are}）` : ""}`, "");
    const out = renderTable(table, tableView(view, index));
    lines.push(...out.lines);
    placed.push(...out.placed);
  });
  return { lines, placed };
}

export function viewFaults(grids: Record<string, ViewGrid>, views: Record<string, GridView>): string[] {
  const out: string[] = [];
  for (const id of Object.keys(grids)) if (!(id in views)) out.push(`${id}: no view in grid-views.json`);
  for (const [id, view] of Object.entries(views)) {
    const grid = grids[id];
    if (!grid) {
      out.push(`${id}: a view for a grid grids.json does not hold`);
      continue;
    }
    if (view.tables && view.tables.length !== grid.tables.length)
      out.push(`${id}: the view gives ${view.tables.length} tables, the grid holds ${grid.tables.length}`);
    const anywhere = (c: string): boolean => grid.tables.some((table) => table.columns.includes(c));
    for (const [c, verdicts] of Object.entries(view.labels ?? {})) {
      if (!anywhere(c)) out.push(`${id}: a label for ${c}, a column no table holds`);
      for (const verdict of Object.keys(verdicts))
        if (!(verdict in MARK)) out.push(`${id}: a label for ${c} names ${verdict}, which is not a verdict`);
    }
    grid.tables.forEach((table, index) => {
      const v = tableView(view, index);
      const own = view.tables?.[index] ?? {};
      const where = `${id} table ${index + 1}`;
      const has = (c: string): boolean => table.columns.includes(c);
      for (const [c, verdict] of Object.entries(v.defaults ?? {})) {
        if (!has(c)) out.push(`${where}: default for ${c}, a column the table does not hold`);
        if (!(verdict in MARK)) out.push(`${where}: default ${verdict} for ${c} is not a verdict`);
      }
      for (const [c, target] of Object.entries(v.same_as ?? {})) {
        if (!has(c) || !has(target)) out.push(`${where}: ${c} same as ${target}, a column the table does not hold`);
        if (v.defaults && c in v.defaults) out.push(`${where}: ${c} has both a default and a same-as rule`);
        if (target in (v.defaults ?? {}) || target in (v.same_as ?? {}))
          out.push(`${where}: ${c} is the same as ${target}, a column the table does not show as its own`);
      }
      for (const c of [...Object.keys(own.labels ?? {}), ...Object.keys(v.fold?.short ?? {})])
        if (!has(c)) out.push(`${where}: a label for ${c}, a column the table does not hold`);
      if (!v.fold) return;
      const seen = new Map<string, string>();
      for (const [rowId, r] of Object.entries(table.rows)) {
        if (r.axes?.length !== 2) {
          out.push(`${where}: ${rowId} ${r.name} has no two axes to ${v.fold.cell === "merge" ? "merge" : "fold"}`);
          continue;
        }
        if (v.fold.cell === "merge") {
          if (r.name !== r.axes.join(" × "))
            out.push(`${where}: ${rowId} ${r.name} is not its axes ${r.axes.join(" × ")}`);
          continue;
        }
        if (nameExtras(r.name, r.axes, v.fold.column_word) === undefined)
          out.push(`${where}: ${rowId} ${r.name} does not name its axes ${r.axes.join(" × ")}`);
        const key = r.axes.join("\t");
        const before = seen.get(key);
        if (before) out.push(`${where}: ${before} and ${rowId} both fold into ${r.axes.join(" × ")}`);
        seen.set(key, rowId);
      }
    });
  }
  return out;
}

export function gridsMarkdown(
  grids: Record<string, ViewGrid>,
  views: Record<string, GridView>,
  order: (a: string, b: string) => number,
): string[] {
  const faults = viewFaults(grids, views);
  if (faults.length) throw new Error(`grid-views.json does not fit grids.json:\n${faults.join("\n")}`);
  const out = [
    "## 升（読むための畳んだ表）",
    "",
    "正本は `grids.json` のマスで、根拠はマスごとにそこにある。ここは `grid-views.json` の畳み方で並べ直した表。",
    "印: ○ 許、× 断、? 未確かめ、― 働き無し、＝ 変わらない（その立場だから変わることは無く、ほかの立場の判定で決まる）。枝で分かれるマスは枝ごとの印を | でつなぐ。",
    "既定の列は、既定と働き無しのマスを省き、外れたマスだけを例外の行に並べる。「○○と同じ」の列は、○○と印も値も同じマスを省き、違うマスを例外の行に並べる（片方だけ働き無しのマスも違いに数える）。",
    "畳んだ表は、行の 2 つの軸（`grids.json` の `axes`）の 1 つ目を行に、2 つ目を列に置く。行の名前が 2 つの軸のほかに札か注を持つ行は、表の下に行の id と名前を並べる。",
    "",
  ];
  for (const id of Object.keys(grids).sort(order)) {
    out.push(`### ${id} ${grids[id]!.name}`, "");
    const meanings = Object.entries(grids[id]!.column_meanings ?? {});
    if (meanings.length) out.push("列の意味:", "", ...head(["列", "意味"]), ...meanings.map(row), "");
    out.push(...renderGrid(grids[id]!, views[id]!).lines);
  }
  return out;
}
