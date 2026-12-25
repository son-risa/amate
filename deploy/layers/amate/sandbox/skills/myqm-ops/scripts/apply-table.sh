#!/usr/bin/env bash
set -uo pipefail

DICT="${1:-}"
TABLE="${2:-}"
[ -f "$DICT" ] && [ -f "$TABLE" ] || { printf '  ✗ 使い方: apply-table.sh <辞書の file> <鍵<TAB>訳 の表>\n' >&2; exit 2; }

node - "$DICT" "$TABLE" "$0" <<'JS'
const fs = require("node:fs");
const { createRequire } = require("node:module");
const path = require("node:path");
const [dict, table, self] = process.argv.slice(2);
const ts = createRequire(path.resolve(self))("typescript");
const rows = fs.readFileSync(table, "utf8").replaceAll("\r\n", "\n").split("\n").filter((l) => l.trim());
const cell = (s) => s.replaceAll("\\n", "\n");
const keys = rows.map((l) => cell(l.slice(0, l.indexOf("\t"))));
const texts = rows.map((l) => cell(l.slice(l.indexOf("\t") + 1)));
const bad = rows.filter((l, i) => {
  const tab = l.indexOf("\t");
  return tab < 0 || !keys[i].trim() || !texts[i].trim() || l.indexOf("\t", tab + 1) >= 0 || keys.indexOf(keys[i]) !== i;
});
if (!rows.length || bad.length) {
  process.stderr.write(`  ✗ 表に行が無いか、鍵<TAB>訳 の 2 欄でない行・鍵か訳が空白だけの行・前の行と同じ鍵の行がある。1 行も当てない\n${bad.map((l) => `      ${l}`).join("\n")}\n`);
  process.exit(2);
}
const text = fs.readFileSync(dict, "utf8");
const source = ts.createSourceFile(dict, text, ts.ScriptTarget.Latest, true);
let object;
const find = (node) => {
  if (object) return;
  if (ts.isObjectLiteralExpression(node)) object = node;
  else ts.forEachChild(node, find);
};
find(source);
if (!object || !object.properties.length) {
  process.stderr.write(`  ✗ 辞書の object が読めない: ${dict}\n`);
  process.exit(2);
}
const values = new Map(object.properties.filter(ts.isPropertyAssignment).map((p) => [p.name.text, p.initializer]));
const edits = [];
const fresh = [];
for (const [i, key] of keys.entries()) {
  const value = JSON.stringify(texts[i]);
  const at = values.get(key);
  if (at) edits.push([at.getStart(source), at.end, value]);
  else fresh.push(`  ${JSON.stringify(key)}: ${value}`);
}
const last = object.properties[object.properties.length - 1].end;
if (fresh.length) edits.push([last, last, `,\n${fresh.join(",\n")}`]);
let out = text;
for (const [start, end, replacement] of edits.sort((a, b) => b[0] - a[0])) out = out.slice(0, start) + replacement + out.slice(end);
fs.writeFileSync(dict, out);
process.stderr.write(`  ✓ ${dict}: 足した ${fresh.length}・書き換えた ${edits.length - (fresh.length ? 1 : 0)}\n  → npm run format を打ち、訳の門を回し直す\n`);
JS
