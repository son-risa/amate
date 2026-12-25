import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { JAPANESE } from "./japanese.ts";

const ROOT = new URL("../../../../", import.meta.url).pathname;

const CATALOGS = [
  "plugins/web-ui/src/i18n-ja.ts",
  "plugins/web-ui/src/admin/i18n-ja.ts",
  "plugins/auth/src/i18n-ja.ts",
  "plugins/portal/src/i18n-ja.ts",
  "src/util/i18n-ja.ts",
];

const DOUBLE = /^[ \t]*"((?:[^"\\]|\\.)*)"[ \t]*:[ \t\r\n]*"((?:[^"\\]|\\.)*)"[ \t]*,?[ \t]*$/gm;
const SINGLE = /^[ \t]*'((?:[^'\\]|\\.)*)'[ \t]*:[ \t\r\n]*'((?:[^'\\]|\\.)*)'[ \t]*,?[ \t]*$/gm;
const IDENT = /^[ \t]*([A-Za-z_$][A-Za-z0-9_$]*)[ \t]*:[ \t\r\n]*"((?:[^"\\]|\\.)*)"[ \t]*,?[ \t]*$/gm;

function entries(file: string): Array<[string, string]> {
  const text = readFileSync(join(ROOT, file), "utf8");
  const rows: Array<[string, string]> = [];
  const unescape = (s: string): string => JSON.parse(`"${s.replace(/"/g, '\\"')}"`) as string;
  for (const m of text.matchAll(DOUBLE)) rows.push([unescape(m[1] ?? ""), unescape(m[2] ?? "")]);
  for (const m of text.matchAll(SINGLE)) rows.push([m[1] ?? "", m[2] ?? ""]);
  for (const m of text.matchAll(IDENT)) rows.push([m[1] ?? "", unescape(m[2] ?? "")]);
  return rows;
}

test("every catalog this gate names is found and non-empty", () => {
  for (const file of CATALOGS) {
    assert.ok(entries(file).length > 20, `${file} yielded no entries — the parser and the catalog disagree`);
  }
});

test("a translation borrows its punctuation from the English it translates", () => {
  const offenders: string[] = [];
  for (const file of CATALOGS) {
    for (const [key, value] of entries(file)) {
      if (!value.includes("—") || key.includes("—")) continue;
      offenders.push(`${file}: ${JSON.stringify(key)} → ${JSON.stringify(value)}`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    "a dash in the Japanese where the English has none reads as a different sentence than the reader was shown; " +
      "follow the English: a period becomes 。, a colon stays :, and a parenthetical becomes （）",
  );
});

test("a note the English puts in parentheses stays in parentheses", () => {
  const offenders: string[] = [];
  for (const file of CATALOGS) {
    for (const [key, value] of entries(file)) {
      const parenthetical = /\([^()]{2,}\)\s*\.?$/.test(key);
      if (!parenthetical || /（[^（）]+）/.test(value) || !JAPANESE.test(value)) continue;
      offenders.push(`${file}: ${JSON.stringify(key)} → ${JSON.stringify(value)}`);
    }
  }
  assert.deepEqual(
    offenders,
    [],
    "the English ends in a parenthetical; the Japanese must keep it in （）, not fold it into the sentence",
  );
});

test("the long-vowel mark follows the catalog's own convention", () => {
  const WORDS = ["サーバ", "ブラウザ", "フォルダ", "ユーザ", "コンピュータ", "パラメータ"];
  const offenders: string[] = [];
  for (const file of CATALOGS) {
    for (const [key, value] of entries(file)) {
      for (const word of WORDS) {
        if (value.includes(`${word}ー`)) offenders.push(`${file}: ${JSON.stringify(key)} — ${word}ー`);
      }
    }
  }
  assert.deepEqual(
    offenders,
    [],
    "these words are written without the long-vowel mark throughout the catalogs (サーバ, ユーザ, …); one spelled both ways reads as two different things",
  );
});
