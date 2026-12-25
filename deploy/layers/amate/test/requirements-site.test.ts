import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readWordList } from "../private-words.ts";
import { leaks, loadPublicLists, pageLeaks, publicLists } from "../site/requirements/export.ts";

const list = readWordList(
  JSON.stringify({
    words: [
      { name: "hoge", pattern: "ほげ" },
      { name: "piyo", pattern: "ぴよ(?:-|\\s*\\d)" },
      { name: "code", pattern: "fuga" },
    ],
    literals: ["fugaId"],
  }),
);

const texts = { steps: { stages: [] }, text: {} };

const source = (): Record<string, unknown> =>
  JSON.parse(readFileSync(new URL("../six-lists/base.json", import.meta.url), "utf8")) as Record<string, unknown>;
const sourceRows = (): Array<{ label?: string }> => source().ROWS as [];

const tally = (values: unknown[]): Map<unknown, number> => {
  const counts = new Map<unknown, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return counts;
};

test("the public lists drop the marks and keep every row of the seven lists", () => {
  const { lists, steps, config } = loadPublicLists(list);
  const marks = Object.entries(source())
    .filter(([, v]) => v !== null && typeof v === "object" && !Array.isArray(v))
    .filter(([, v]) => Object.values(v as object).some((r) => r !== null && typeof r === "object" && "t" in r))
    .map(([k]) => k);
  assert.deepEqual(marks.sort(), ["PA", "PV", "XPV"]);
  for (const mark of marks) assert.equal(mark in lists, false, mark);
  const rows = lists.ROWS as Array<{ cells?: string[] }>;
  assert.equal(rows.length, sourceRows().length);
  const actors = config.actors as Array<{ relations: boolean }>;
  const relations = (config.relations as unknown[]).length;
  const width = actors.reduce((n, actor) => n + (actor.relations ? relations : 1), 0);
  for (const row of rows) if (row.cells) assert.equal(row.cells.length, width);
  assert.equal(steps.length > 0, true);
});

test("each row's tag reaches the page as its status, and an untagged row has an empty one", () => {
  const rows = loadPublicLists(list).lists.ROWS as Array<Record<string, unknown>>;
  assert.deepEqual(tally(rows.map((row) => row.status)), tally(sourceRows().map((row) => row.label ?? "")));
  assert.equal(
    rows.some((row) => "label" in row),
    false,
  );
  const { lists } = publicLists(
    {
      ROWS: [
        { id: "A-1", label: "内部のきっかけで動く", status: "権限は source で確かめた" },
        { id: "A-2", status: "x" },
      ],
    },
    [],
    texts,
    list,
  );
  assert.deepEqual(lists.ROWS, [
    { id: "A-1", status: "内部のきっかけで動く" },
    { id: "A-2", status: "" },
  ]);
});

test("a private word in a row, a step, a key or a config value stops the export and names where it is", () => {
  const base = { ROWS: [{ id: "A-1", children: [{ cond: "ほげの ぴよ-7 が名指す" }] }] };
  assert.throws(
    () => publicLists(base, [], texts, list),
    /\.#0\.#0\[0\]\.#1\[0\]\.#0: hoge\n\.#0\.#0\[0\]\.#1\[0\]\.#0: piyo/,
  );
  assert.throws(() => publicLists({}, [{ source: "ほげの手順" }], texts, list), /\.#1\[0\]\.#0: hoge/);
  assert.throws(
    () => publicLists({ GN: { fuga: [] } }, [], texts, list),
    (e: Error) => e.message.includes(".#0.#0.#0 (key): code") && !e.message.includes("fuga"),
  );
  assert.throws(() => publicLists({}, [], { ...texts, title: "ほげ" }, list), /\.#2\.#\d+: hoge/);
  assert.throws(
    () => publicLists({}, [], { ...texts, title: "ほげ" }, list),
    (e: Error) => !e.message.includes("ほげ"),
  );
});

test("a private word in full width, split by an invisible or control character, a tag or a comment, or written as a character reference is caught", () => {
  const split = [
    "ぴよ－７",
    "ほ\u200bげ",
    "ほ&#12370;",
    "ほ&#x3052;",
    "ほ&#12370・",
    "ほ&shy;げ",
    "ほ\u0000げ",
    "ほ<b></b>げ",
    'ほ<i title=">">げ',
    "ほ<!-- > -->げ",
    '<span aria-label="ほげ"></span>',
  ];
  for (const text of split) assert.equal(leaks({ a: text }, list).length, 1, text);
});

test("a listed code name passes while the word alone is caught", () => {
  assert.deepEqual(leaks({ a: "{fugaId:string}" }, list), []);
  assert.deepEqual(leaks({ a: "fuga の表" }, list), [".#0: code"]);
});

test("the page check reads the built page and names each word it finds", () => {
  const dir = mkdtempSync(join(tmpdir(), "requirements-site-"));
  try {
    const page = join(dir, "index.html");
    writeFileSync(page, '<p>fugaId</p>\n<script>const C = {"marks":false};</script>');
    assert.deepEqual(pageLeaks(page, list), []);
    writeFileSync(page, '<p>ほ<i></i>げ</p>\n<button aria-label="ぴよ-1"></button>\n<p>ほ<i\n></i>げ</p>');
    assert.deepEqual(pageLeaks(page, list).sort(), [`${page}:1: hoge`, `${page}:2: piyo`, `${page}:?: hoge`]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
