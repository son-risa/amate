import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { REPO } from "./route-tables.ts";
import { CLOSED_REASONS, loadLedger, type Ledger } from "../requirements.ts";

type SixLists = {
  ROWS: Array<{ id: string }>;
  ST: Array<{ id: string }>;
};

const SIX_LISTS = JSON.parse(readFileSync(join(REPO, "deploy/layers/amate/six-lists/base.json"), "utf8")) as SixLists;
const positions = (rows: Array<{ id: string }>) => new Map(rows.map((r, i) => [r.id, i]));

const FIELDS = [
  { field: "operations", known: positions(SIX_LISTS.ROWS) },
  { field: "settings", known: positions(SIX_LISTS.ST) },
] as const;

function fieldFaults(promises: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const [id, raw] of Object.entries(promises)) {
    const p = raw as Record<string, unknown>;
    for (const { field, known } of FIELDS) {
      const ids = p[field];
      if (!Array.isArray(ids) || ids.some((x) => typeof x !== "string")) {
        out.push(`${id}: ${field} is not a list of ids`);
        continue;
      }
      for (const x of ids as string[])
        if (!known.has(x)) out.push(`${id}: ${field} holds ${x}, which six-lists/base.json does not have`);
      const order = (ids as string[]).map((x) => known.get(x) ?? -1);
      if (order.some((n, i) => i > 0 && n <= order[i - 1]!))
        out.push(`${id}: ${field} is not in six-lists order without repeats`);
    }
    if (!("closed" in p)) continue;
    if (!(CLOSED_REASONS as readonly unknown[]).includes(p.closed))
      out.push(`${id}: closed is ${JSON.stringify(p.closed)}, not one of ${CLOSED_REASONS.join(", ")}`);
    if (FIELDS.some(({ field }) => Array.isArray(p[field]) && (p[field] as unknown[]).length > 0))
      out.push(`${id}: closed holds no operation or setting, yet it names some`);
  }
  return out;
}

const ledger: Ledger = loadLedger();
const copy = (): Record<string, Record<string, unknown>> =>
  JSON.parse(JSON.stringify(ledger.promises)) as Record<string, Record<string, unknown>>;
const holding = (promises: Record<string, Record<string, unknown>>, field: string) =>
  Object.entries(promises).find(([, p]) => Array.isArray(p[field]) && (p[field] as unknown[]).length > 1)![1];

const UNEXPLAINED_EMPTY_CEILING = 343;

test("every promise names the six-lists operations and settings it holds, in six-lists order, or a closed reason and none", () => {
  assert.ok(
    Object.values(ledger.promises).some((p) => p.operations.length > 0),
    "no promise in the ledger holds an operation",
  );
  assert.ok(
    Object.values(ledger.promises).some((p) => p.closed !== undefined),
    "no promise in the ledger is closed",
  );
  assert.deepEqual(fieldFaults(ledger.promises), []);
});

test("no more promises in force than before name no operation, no setting and no closed reason", () => {
  const unexplained = Object.entries(ledger.promises)
    .filter(([, p]) => p.state === "current" && !p.closed && p.operations.length + p.settings.length === 0)
    .map(([id]) => id);
  assert.equal(
    unexplained.length,
    UNEXPLAINED_EMPTY_CEILING,
    unexplained.length > UNEXPLAINED_EMPTY_CEILING
      ? `name an operation, a setting or a closed reason on the promise this change adds; the newest without one: ${unexplained.slice(-5).join(", ")}`
      : `lower UNEXPLAINED_EMPTY_CEILING to ${unexplained.length}`,
  );
});

test("the field check turns red on each way the fields can break", () => {
  const cases: Array<[string, (ps: Record<string, Record<string, unknown>>) => void, RegExp]> = [
    ["a missing operations field", (ps) => delete holding(ps, "operations").operations, /operations is not a list/],
    ["a missing settings field", (ps) => delete holding(ps, "settings").settings, /settings is not a list/],
    [
      "a retired promise without the operations field",
      (ps) => delete Object.values(ps).find((p) => p.state === "retired")!.operations,
      /operations is not a list/,
    ],
    [
      "an operation id that is not in the six lists",
      (ps) => (holding(ps, "operations").operations = ["A-999"]),
      /A-999, which six-lists/,
    ],
    [
      "a closed reason outside the two types",
      (ps) => (Object.values(ps).find((p) => "closed" in p)!.closed = "その他"),
      /closed is "その他", not one of/,
    ],
    [
      "a closed promise that also names an operation",
      (ps) => (Object.values(ps).find((p) => "closed" in p)!.operations = ["A-001"]),
      /closed holds no operation or setting, yet it names some/,
    ],
    [
      "a closed promise that also names a setting",
      (ps) => (Object.values(ps).find((p) => "closed" in p)!.settings = ["S-003"]),
      /closed holds no operation or setting, yet it names some/,
    ],
    ["a screen id in settings", (ps) => (holding(ps, "settings").settings = ["S-0003"]), /S-0003, which six-lists/],
    [
      "ids in descending order",
      (ps) => {
        const p = holding(ps, "operations");
        p.operations = [...(p.operations as string[])].reverse();
      },
      /operations is not in six-lists order/,
    ],
    [
      "a repeated id",
      (ps) => {
        const p = holding(ps, "settings");
        const ids = p.settings as string[];
        p.settings = [ids[0], ...ids];
      },
      /settings is not in six-lists order/,
    ],
  ];
  for (const [name, breakIt, expected] of cases) {
    const ps = copy();
    breakIt(ps);
    const faults = fieldFaults(ps);
    assert.ok(
      faults.some((f) => expected.test(f)),
      `${name}: expected a fault matching ${expected}, got ${JSON.stringify(faults)}`,
    );
  }
});
