import { test } from "node:test";
import assert from "node:assert/strict";
import { cellsIn, loadGridViews } from "../requirements.ts";
import { renderGrid, renderTable, viewFaults, type ViewGrid, type ViewTable } from "../grid-views.ts";

const { grids, views } = loadGridViews();

test("every grid has a view, and every view names only the grid's own columns and verdicts", () => {
  assert.deepEqual(viewFaults(grids, views), []);
});

test("the folded tables place every cell of grids.json exactly once", () => {
  for (const [id, grid] of Object.entries(grids)) {
    const { placed } = renderGrid(grid, views[id]!);
    const cells = cellsIn({ [id]: grid }).map(({ rowId, column }) => `${rowId}\t${column}`);
    assert.deepEqual([...placed].sort(), cells.sort(), `${id} drops or repeats a cell`);
  }
});

const table: ViewTable = {
  columns: ["外の人", "メンバー"],
  rows: {
    "ROW-1": {
      name: "物 × 見る",
      axes: ["物", "見る"],
      requirement: "REQ-1",
      cells: { 外の人: { verdict: "断" }, メンバー: { verdict: "許" } },
    },
    "ROW-2": {
      name: "物 × 消す",
      axes: ["物", "消す"],
      cells: { 外の人: { verdict: "許" }, メンバー: { verdict: "働き無し" } },
    },
    "ROW-3": {
      name: "物 × 書く",
      axes: ["物", "書く"],
      cells: { 外の人: { verdict: "働き無し" }, メンバー: { verdict: "未確かめ" } },
    },
    "ROW-4": {
      name: "箱 × 見る",
      axes: ["箱", "見る"],
      cells: { 外の人: { value: "本番だけ" }, メンバー: { branches: [{ verdict: "許" }, { verdict: "断" }] } },
    },
  },
};

test("a column with a default lists only the rows that depart from it", () => {
  const { lines } = renderTable(table, { defaults: { 外の人: "断" } });
  assert.ok(lines.includes("| 外の人 | 既定は ×（断） | 2/4（働き無しの 1 は省く） |"), lines.join("\n"));
  assert.ok(lines.includes("- 外の人: ROW-2 物 × 消す → ○"));
  assert.ok(lines.includes("- 外の人: ROW-4 箱 × 見る → 本番だけ"));
  assert.ok(!lines.some((line) => line.startsWith("- 外の人: ROW-1") || line.startsWith("- 外の人: ROW-3")));
  const partly = {
    ...table,
    rows: {
      "ROW-1": {
        ...table.rows["ROW-1"]!,
        cells: { 外の人: { branches: [{ verdict: "働き無し" }, { verdict: "断" }] }, メンバー: { verdict: "許" } },
      },
    },
  };
  assert.ok(renderTable(partly, { defaults: { 外の人: "断" } }).lines.includes("| 外の人 | 既定は ×（断） | 0/1 |"));
  const grid: ViewGrid = { name: "g", tables: [table] };
  const merged = renderGrid(grid, { defaults: { 外の人: "断" }, tables: [{ defaults: { メンバー: "許" } }] }).lines;
  assert.ok(
    merged.some((line) => line.startsWith("| 外の人 | 既定は ×（断） |")),
    merged.join("\n"),
  );
  assert.ok(
    merged.some((line) => line.startsWith("| メンバー | 既定は ○（許） |")),
    merged.join("\n"),
  );
});

test("a same-as column lists every row whose cell differs from the column it copies", () => {
  const pair = (外の人: object, メンバー: object) => ({ name: "x", cells: { 外の人, メンバー } });
  const copied: ViewTable = {
    columns: ["外の人", "メンバー"],
    rows: {
      "ROW-1": pair({ verdict: "許" }, { verdict: "許" }),
      "ROW-2": pair({ verdict: "許" }, { verdict: "働き無し" }),
      "ROW-3": pair({ verdict: "働き無し" }, { verdict: "働き無し" }),
      "ROW-4": pair({ value: "本番だけ" }, { value: "常に" }),
      "ROW-5": pair(
        { branches: [{ verdict: "許" }, { verdict: "断" }] },
        { branches: [{ verdict: "断" }, { verdict: "許" }] },
      ),
    },
  };
  const { lines } = renderTable(copied, { same_as: { メンバー: "外の人" } });
  assert.ok(lines.includes("| メンバー | 既定は「外の人」と同じ | 3/5（働き無しの 1 は省く） |"), lines.join("\n"));
  for (const id of ["ROW-2", "ROW-4", "ROW-5"])
    assert.ok(
      lines.some((line) => line.startsWith(`- メンバー: ${id} `)),
      id,
    );
});

test("a folded axis puts each row's cells under the column its second axis names", () => {
  const { lines, placed } = renderTable(table, { fold: { cell: "marks" } });
  assert.ok(lines.includes("| 行 | 見る | 消す | 書く | 要件 |"), lines.join("\n"));
  assert.ok(lines.includes("| 物 | × / ○ | ○ / ― | ― / ? | REQ-1 |"), lines.join("\n"));
  assert.ok(lines.includes("| 箱 | 本番だけ / ○\\|× | （行が無い） | （行が無い） | ― |"), lines.join("\n"));
  assert.ok(!lines.some((line) => line.startsWith("名前が")), lines.join("\n"));
  assert.equal(placed.length, 8);
  const listed = renderTable(table, { fold: { cell: "list", short: { 外の人: "外", メンバー: "員" }, none: "無" } });
  assert.ok(listed.lines.includes("| 物 | 員 | 外 | ?員 | REQ-1 |"), listed.lines.join("\n"));
  assert.ok(
    listed.lines.includes("| 箱 | 外=本番だけ・員※ | （行が無い） | （行が無い） | ― |"),
    listed.lines.join("\n"),
  );
  const unsure = {
    ...table,
    rows: {
      ...table.rows,
      "ROW-4": {
        ...table.rows["ROW-4"]!,
        name: "箱 × 見る（補い）",
        cells: { 外の人: { verdict: "断" }, メンバー: { branches: [{ verdict: "未確かめ" }, { verdict: "断" }] } },
      },
    },
  };
  const shown = renderTable(unsure, { fold: { cell: "list", short: { 外の人: "外", メンバー: "員" } } }).lines;
  assert.ok(shown.includes("| 箱 | ?員※ | （行が無い） | （行が無い） | ― |"), shown.join("\n"));
  assert.ok(shown.includes("- ROW-4 箱 × 見る（補い）"), shown.join("\n"));
  assert.ok(!shown.some((line) => line.startsWith("- ROW-1 ")));
  const marked = {
    columns: table.columns,
    rows: {
      "ROW-1": { ...table.rows["ROW-1"]!, name: "物（印）× 構え 見る", axes: ["物（印）", "見る"] },
      "ROW-2": { ...table.rows["ROW-2"]!, name: "W1 物（印） × 構え 消す", axes: ["物（印）", "消す"] },
      "ROW-3": { ...table.rows["ROW-3"]!, name: "箱 × 構え 書く", axes: ["物（印）", "書く"] },
    },
  };
  const worded = renderTable(marked, { fold: { cell: "marks", column_word: "構え" } }).lines;
  assert.ok(worded.includes("- ROW-2 W1 物（印） × 構え 消す"), worded.join("\n"));
  assert.ok(!worded.some((line) => line.startsWith("- ROW-1 ")), worded.join("\n"));
  assert.ok(!worded.some((line) => line.startsWith("- ROW-3 ")), worded.join("\n"));
});

test("a view that names a column the grid does not hold is a fault", () => {
  const one = (t: ViewTable) => ({ "GRD-1": { name: "g", tables: [t] } });
  const faults = (view: object, t: ViewTable = table): string => viewFaults(one(t), { "GRD-1": view }).join("\n");
  assert.equal(faults({}), "");
  assert.match(faults({ defaults: { 無い列: "断" } }), /無い列/);
  assert.match(faults({ defaults: { 外の人: "可" } }), /not a verdict/);
  assert.match(faults({ labels: { 外の人: { 可: "x" } } }), /not a verdict/);
  assert.match(faults({ defaults: { 外の人: "断" }, same_as: { メンバー: "外の人" } }), /does not show/);
  assert.match(viewFaults(one(table), {}).join("\n"), /no view/);
  const unaxed = { ...table, rows: { ...table.rows, "ROW-5": { name: "x", cells: table.rows["ROW-1"]!.cells } } };
  assert.match(faults({ fold: { cell: "marks" } }, unaxed), /no two axes/);
  const twice = { ...table, rows: { ...table.rows, "ROW-5": { ...table.rows["ROW-1"]!, name: "物 × 見る（2）" } } };
  assert.match(faults({ fold: { cell: "marks" } }, twice), /ROW-1 and ROW-5 both fold/);
  const renamed = { ...table, rows: { ...table.rows, "ROW-2": { ...table.rows["ROW-2"]!, name: "物 × 書き換える" } } };
  assert.match(faults({ fold: { cell: "marks" } }, renamed), /ROW-2 物 × 書き換える does not name its axes 物 × 消す/);
  const swapped = { ...table, rows: { ...table.rows, "ROW-2": { ...table.rows["ROW-2"]!, axes: ["消す", "物"] } } };
  assert.match(faults({ fold: { cell: "marks" } }, swapped), /ROW-2 物 × 消す does not name its axes 消す × 物/);
  const named = (name: string, axes: string[] = ["物", "書く"]) => ({
    ...table,
    rows: { ...table.rows, "ROW-3": { ...table.rows["ROW-3"]!, name, axes } },
  });
  const plain = { fold: { cell: "marks" } };
  const worded = { fold: { cell: "marks", column_word: "構え" } };
  for (const name of ["物 × 書く", "W1 物 × 書く", "物 × 書く（補い）", "W1 物 × 書く（補い）"])
    assert.equal(faults(plain, named(name)), "", name);
  assert.equal(faults(plain, named("物（補い）× 書く", ["物（補い）", "書く"])), "");
  assert.equal(faults(worded, named("物 × 構え 書く")), "");
  for (const [name, axes] of [
    ["大物 × 書く", undefined],
    ["物の札 × 書く", undefined],
    ["物 × 書き換える", undefined],
    ["物 × 消す 書く", undefined],
    ["物 × 消す・書く", undefined],
    ["物 × 消す（書く）", undefined],
    ["物 × 書く 消す", undefined],
    ["物 × 書く × 消す", undefined],
    ["物 書く", undefined],
    ["物 × 書く", ["", "書く"]],
    ["物 × 書く", ["物", ""]],
    ["物 × 構え 書く", undefined],
    ["物× 書く", undefined],
    ["物 × 書く（a）・消す（b）", undefined],
    ["物 × 書く（）", undefined],
    ["物 × 書く（補い）", ["物", "書く（補い）"]],
    ["W1 物 × 書く", ["W1 物", "書く"]],
  ] as const)
    assert.match(faults(plain, named(name, axes ? [...axes] : undefined)), /does not name its axes/, name);
  for (const name of ["物 × 構え 書く", "物 × 構え", "物 × 構え（書く）"])
    assert.match(faults(worded, named(name, ["物", "構え"])), /does not name its axes/, name);
  assert.equal(faults({ fold: { cell: "marks" } }), "");
});

test("a merged table puts the operations of one thing whose marks match on one line, with the row ids of each line, and places every cell", () => {
  const merged: ViewTable = {
    columns: ["外の人", "メンバー"],
    rows: {
      "ROW-1": {
        name: "物 × 見る",
        axes: ["物", "見る"],
        requirement: "REQ-1",
        cells: { 外の人: { verdict: "断" }, メンバー: { verdict: "許" } },
      },
      "ROW-2": {
        name: "物 × 消す",
        axes: ["物", "消す"],
        requirement: "REQ-1",
        cells: { 外の人: { verdict: "断" }, メンバー: { verdict: "断" } },
      },
      "ROW-3": {
        name: "物 × 書く",
        axes: ["物", "書く"],
        requirement: "REQ-2",
        cells: { 外の人: { verdict: "断" }, メンバー: { verdict: "許" } },
      },
      "ROW-4": {
        name: "箱 × 見る",
        axes: ["箱", "見る"],
        cells: { 外の人: { verdict: "断" }, メンバー: { verdict: "許" } },
      },
    },
  };
  const { lines, placed } = renderTable(merged, { fold: { cell: "merge" } });
  assert.ok(lines.includes("| 物 | 見る・書く | × | ○ | REQ-1・REQ-2 | ROW-1・ROW-3 |"), lines.join("\n"));
  assert.ok(lines.includes("| 物 | 消す | × | × | REQ-1 | ROW-2 |"), lines.join("\n"));
  assert.ok(lines.includes("| 箱 | 見る | × | ○ | ― | ROW-4 |"), lines.join("\n"));
  assert.equal(placed.length, 8);
  assert.equal(new Set(placed).size, 8);
});

test("a merged table merges along the two axes a row carries, leaves a defaulted column to the rule lines, and merges a branched cell only with the same branches", () => {
  const branched = { branches: [{ verdict: "許" }, { verdict: "断" }] };
  const merged: ViewTable = {
    columns: ["外の人", "メンバー"],
    rows: {
      "ROW-1": { name: "物 × 見る", axes: ["物", "見る"], cells: { 外の人: { verdict: "断" }, メンバー: branched } },
      "ROW-2": {
        name: "物 × 書く",
        axes: ["物", "書く"],
        cells: { 外の人: { verdict: "断" }, メンバー: structuredClone(branched) },
      },
      "ROW-3": {
        name: "物 × 消す",
        axes: ["物", "消す"],
        cells: { 外の人: { verdict: "許" }, メンバー: { branches: [{ verdict: "断" }, { verdict: "許" }] } },
      },
      "ROW-4": {
        name: "名簿 × 見る",
        axes: ["名簿", "見る"],
        cells: { 外の人: { verdict: "断" }, メンバー: { verdict: "許" } },
      },
    },
  };
  const { lines, placed } = renderTable(merged, { fold: { cell: "merge" }, defaults: { 外の人: "断" } });
  assert.ok(lines.includes("| 物 | 見る・書く | ○\\|× | ― | ROW-1・ROW-2 |"), lines.join("\n"));
  assert.ok(lines.includes("| 物 | 消す | ×\\|○ | ― | ROW-3 |"), lines.join("\n"));
  assert.ok(lines.includes("| 名簿 | 見る | ○ | ― | ROW-4 |"), lines.join("\n"));
  assert.ok(lines.includes("- 外の人: ROW-3 物 × 消す → ○"), lines.join("\n"));
  assert.equal(placed.length, 8);
  assert.equal(new Set(placed).size, 8);
});

test("a merged row needs two axes that make its name", () => {
  const merged = (name: string, axes?: string[]): string =>
    viewFaults(
      {
        "GRD-1": {
          name: "升",
          tables: [{ columns: ["外の人"], rows: { "ROW-1": { name, axes, cells: { 外の人: { verdict: "断" } } } } }],
        },
      },
      { "GRD-1": { fold: { cell: "merge" } } },
    ).join("\n");
  assert.equal(merged("物 × 見る", ["物", "見る"]), "");
  assert.match(merged("物 × 見る"), /ROW-1 物 × 見る has no two axes to merge/);
  assert.match(merged("物 × 見る", ["物", "書く"]), /ROW-1 物 × 見る is not its axes 物 × 書く/);
});
