import { test } from "node:test";
import assert from "node:assert/strict";
import { loadGridViews, loadLedger } from "../requirements.ts";
import { JAPANESE } from "./japanese.ts";

const PROMISE_FLOOR = 395;

const { promises } = loadLedger();
const ids = Object.keys(promises);

function stringsIn(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (value === null || typeof value !== "object") return [];
  return Object.entries(value).flatMap(([key, inner]) => [key, ...stringsIn(inner)]);
}
const gridStrings = stringsIn(loadGridViews().grids);

test("the walk reaches every promise in the ledger, so this gate cannot pass by looking at nothing", () => {
  assert.ok(
    ids.length >= PROMISE_FLOOR,
    `the ledger holds ${ids.length} promise(s), below the floor of ${PROMISE_FLOOR}`,
  );
});

test("every promise name is written in English, as the upstream ledger is, quoting Japanese literal values in backticks", () => {
  assert.deepEqual(
    ids.filter((id) => JAPANESE.test(promises[id]!.name.replace(/`[^`]*`/g, ""))),
    [],
    "these promise names hold kana or kanji outside backticks. Write the name in English, quote a Japanese literal value in backticks, and put the Japanese sentence in ja",
  );
  assert.deepEqual(
    ids.flatMap((id) =>
      [...promises[id]!.name.matchAll(/`([^`]*)`/g)]
        .map(([, quoted]) => quoted!)
        .filter((quoted) => JAPANESE.test(quoted) && !gridStrings.some((text) => text.includes(quoted)))
        .map((quoted) => `${id}: ${quoted}`),
    ),
    [],
    "these backticks quote Japanese that no grid of grids.json holds, so they wrap a sentence rather than a literal value. Write the sentence in English and quote only the grid value",
  );
});

test("every promise carries its Japanese sentence in ja", () => {
  assert.deepEqual(
    ids.filter((id) => typeof promises[id]!.ja !== "string" || !JAPANESE.test(promises[id]!.ja)),
    [],
    "these promises have no Japanese in ja. Write the same promise as one Japanese sentence",
  );
});
