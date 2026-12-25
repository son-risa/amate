#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TOOL="$HERE/../browser/visible-english.txt"
[ -f "$TOOL" ] || { echo "  ✗ visible-english.txt が無い: $TOOL"; exit 2; }
fail=0
ok()  { printf '  ✓ %-10s %s\n' "$1" "$2"; }
bad() { printf '  ✗ %-10s %s\n' "$1" "$2"; fail=1; }

judge() { node -e "$(cat "$TOOL"); process.stdout.write(JSON.stringify(unexplainedEnglish($1)))"; }

out="$(judge '[["", "Finish Silently"], ["", "黙って終える"], ["@title", "Finish Silently"]]')"
[ "$out" = '[["@title: Finish Silently",1],["Finish Silently",1]]' ] && ok english "訳されていない英語を、属性の種類ごとに拾う" || bad english "拾い方が違う: $out"

out="$(judge '[["", "AMATE"], ["", "Opus 5.5"], ["", "info@example.test"], ["", "https://app.example.test/"], ["", "Slack"], ["", "Google Gemini"]]')"
[ "$out" = '[]' ] && ok names "名前・モデル名・メールアドレス・URL は数えない" || bad names "名前を英語と数えた: $out"

out="$(judge '[["", "  Retry  "], ["", "Retry"], ["", "再試行 Retry"], ["", "OK"]]')"
[ "$out" = '[["Retry",2]]' ] && ok count "同じ文は数をまとめ、日本語まじりと 2 字以下は数えない" || bad count "数え方が違う: $out"

out="$(node -e "$(cat "$TOOL")
const label = (text) => ({ textContent: text, checkVisibility: () => true, closest: () => null });
const labels = [label('Show directory listing'), label('実行した ls -la · Exit code 0'), label('Search the web · 3 attempts'), label('mcp__slack__post_message general channel'), label('web_fetch https://example.test/page')];
const root = {
  ownerDocument: { createTreeWalker: () => ({ nextNode: () => null }) },
  querySelectorAll: (selector) => (selector.includes('.tool-row .tool-label:not(.session-message)') ? labels : []),
};
process.stdout.write(JSON.stringify(unexplainedEnglish(visibleEntries(root))));" 2>&1)"
[ "$out" = '[["@tool-row: Search the web",1],["@tool-row: Show directory listing",1]]' ] && ok toolrow "AI の返答の欄は数えないが、道具の行の見出しの最初の区切りだけは数える（訳された動作名に続くコマンド、AI が書いた会話の名前、訳しようの無い道具の識別子で始まる行は数えない）" || bad toolrow "道具の行の数え方が違う: $out"

out="$(node -e 'process.stdout.write(String(require("node:vm").runInNewContext(require("node:fs").readFileSync(process.argv[1], "utf8"))))' "$TOOL")"
[ "$out" = 'null' ] && ok nodom "ブラウザの外では画面を歩かない（null を返す）" || bad nodom "ブラウザの外で null でない: $out"

echo
if [ "$fail" -eq 0 ]; then
  echo "  判定: 5 本すべて期待どおり"
  exit 0
fi
echo "  判定: **visible-english.txt の判定がずれている。**"
exit 1
