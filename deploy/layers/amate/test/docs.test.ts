import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Ledger } from "../requirements.ts";
import {
  architecture,
  details,
  documents,
  GENERATED,
  loadSources,
  nonfunctional,
  type Sources,
} from "../docs/build.ts";

const promise = (state: "current" | "retired", ja: string, operations: string[], settings: string[]) => ({
  name: "n",
  ja,
  requirement: "REQ-1",
  origin: "amate" as const,
  state,
  operations,
  settings,
});

const sources = (promises: Ledger["promises"], xs: Sources["lists"]["XS"] = []): Sources => ({
  lists: {
    ROWS: [{ id: "A-001" }, { id: "A-002" }],
    ST: [{ id: "S-001" }],
    XS: xs,
  },
  listNames: [
    { name: "物×処理×権限", items: "ROWS[]" },
    { name: "設定項目", items: "ST[]" },
  ],
  nonfunctional: [],
  promises,
});

test("each generated document is what build.ts makes from the lists, the non-functional rows and the ledger today", async () => {
  for (const [name, text] of Object.entries(await documents(loadSources()))) {
    assert.equal(
      readFileSync(join(GENERATED, name), "utf8"),
      text,
      `docs/generated/${name} is stale; run node deploy/layers/amate/docs/build.ts`,
    );
  }
});

test("the detail page lists each current promise once under its RD id with the rows it names, and each row with its RD ids", () => {
  const page = details(
    sources({
      "PRM-1": promise("current", "一つ目", ["A-001"], ["S-001"]),
      "PRM-2": promise("retired", "退いた", ["A-002"], []),
      "PRM-3": promise("current", "三つ目 |\n 改行", ["A-001"], []),
      "PRM-4": promise("current", "行なし", [], []),
    }),
  );
  const items = page.split("\n").filter((line) => line.startsWith("- "));
  assert.deepEqual(items, [
    "- RD-1: 一つ目（A-001・S-001）",
    "- RD-3: 三つ目 | 改行（A-001）",
    "- RD-4: 行なし",
    "- A-001: RD-1・RD-3",
    "- S-001: RD-1",
  ]);
  assert.doesNotMatch(page, /退いた|A-002/);
});

test("the architecture diagram draws each external system's arrow in the direction it is called", () => {
  const page = architecture(
    sources({}, [
      { id: "X-01", name: "出先", kind: "外部の相手", dir: "出る" },
      { id: "X-02", name: "受け", kind: "外部の相手", dir: "受ける" },
      { id: "B-01", name: "両", kind: "基盤", dir: "両方" },
    ]),
  );
  const arrows = page.split("\n").filter((line) => /-->/.test(line));
  assert.deepEqual(arrows, ["  AMATE --> X_01", "  X_02 --> AMATE", "  AMATE <--> B_01"]);
  assert.match(
    page,
    /subgraph 相手\n {4}X_01\["出先"\]\n {4}X_02\["受け"\]\n {2}end\n {2}subgraph 基盤\n {4}B_01\["両"\]/,
  );
});

test("the non-functional page stops on a non-functional kind or check it has no word for, rather than printing the raw key", () => {
  const nf = (kind: string, how: string): Sources => ({
    ...sources({}),
    nonfunctional: [{ id: "NF-A", kind, ja: "文", verify: [{ how, ref: "r" }] }],
  });
  assert.throws(() => nonfunctional(nf("speed", "test")), /非機能の種類「speed」/);
  assert.throws(() => nonfunctional(nf("level", "eyeball")), /非機能の確かめ方「eyeball」/);
});

test("the architecture diagram stops on a direction or a kind it has no way to draw, rather than drawing it as something else", () => {
  assert.throws(
    () => architecture(sources({}, [{ id: "X-03", name: "謎", kind: "外部の相手", dir: "片道" }])),
    /X-03 の向き「片道」/,
  );
  assert.throws(
    () => architecture(sources({}, [{ id: "X-04", name: "謎", kind: "相方", dir: "出る" }])),
    /X-04（相方）/,
  );
});
