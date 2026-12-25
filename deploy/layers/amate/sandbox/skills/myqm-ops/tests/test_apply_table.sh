#!/usr/bin/env bash
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
TOOL="$HERE/../scripts/apply-table.sh"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
dict() { printf 'export const ja = {\n  Agent: "エージェント",\n  "Sign in to the":\n    "古い訳",\n  \x27Say "hi"\x27: "古い",\n  "Last one": "最後"\n};\n' > "$T/ja.ts"; }
fail=0; check() { if [ "$2" = "$3" ]; then printf '  ✓ %s\n' "$1"; else printf '  ✗ %s\n      期待: %s\n      実際: %s\n' "$1" "$3" "$2"; fail=1; fi; }
dict; printf 'Sign in to the\tにサインインし\r\nAgent\t代理\nSay "hi"\t挨拶\nNew "one"\t新しい: \n' > "$T/table"
bash "$TOOL" "$T/ja.ts" "$T/table" 2> /dev/null
check "返った表を辞書に当てる。在る鍵は引用符の形によらず訳を書き換え、無い鍵は最後に足す。訳の前後の空白は残し、CRLF の CR は残さない" "$?|$(cat "$T/ja.ts")" "0|$(printf '%s\n' 'export const ja = {' '  Agent: "代理",' '  "Sign in to the":' '    "にサインインし",' "  'Say \"hi\"': \"挨拶\"," '  "Last one": "最後",' '  "New \"one\"": "新しい: "' '};')"
dict; printf 'Agent\t代理\nno tab here\n' > "$T/table"
bash "$TOOL" "$T/ja.ts" "$T/table" 2> /dev/null; rc=$?
check "2 欄でない行が 1 つでもあれば 1 行も当てず rc=2" "$rc|$(grep -c 'エージェント' "$T/ja.ts")" "2|1"
dict; printf 'Agent\t代理\textra\n' > "$T/table"
bash "$TOOL" "$T/ja.ts" "$T/table" 2> /dev/null; rc=$?
check "3 欄の行が 1 つでもあれば 1 行も当てず rc=2" "$rc|$(grep -c 'エージェント' "$T/ja.ts")" "2|1"
dict; printf 'Agent\t代理\n \t空の鍵\n' > "$T/table"
bash "$TOOL" "$T/ja.ts" "$T/table" 2> /dev/null; rc=$?
check "鍵が空白だけの行が 1 つでもあれば 1 行も当てず rc=2" "$rc|$(grep -c 'エージェント' "$T/ja.ts")" "2|1"
dict; printf 'Agent\t代理\nLast one\t\\n\n' > "$T/table"
bash "$TOOL" "$T/ja.ts" "$T/table" 2> /dev/null; rc=$?
check "\\n を改行と読むと空白だけになる訳の行があれば 1 行も当てず rc=2" "$rc|$(grep -c 'エージェント' "$T/ja.ts")" "2|1"
dict; printf '\n \n' > "$T/table"
bash "$TOOL" "$T/ja.ts" "$T/table" 2> /dev/null; rc=$?
check "空行しかない表は rc=2 で辞書に触れない" "$rc|$(grep -c 'エージェント' "$T/ja.ts")" "2|1"
dict; printf 'Agent\t代理\nAgent\t代理人\n' > "$T/table"
bash "$TOOL" "$T/ja.ts" "$T/table" 2> /dev/null; rc=$?
check "同じ鍵が 2 行あれば 1 行も当てず rc=2" "$rc|$(grep -c 'エージェント' "$T/ja.ts")" "2|1"
printf 'export const ja = {\n  "To: {to}\\nBody": "古い"\n};\n' > "$T/ja.ts"; printf 'To: {to}\\nBody\t宛先: {to}\\n本文\n' > "$T/table"
bash "$TOOL" "$T/ja.ts" "$T/table" 2> /dev/null
check "表の \\n は改行として読み、改行を含む鍵に当てる" "$?|$(cat "$T/ja.ts")" "0|$(printf '%s\n' 'export const ja = {' '  "To: {to}\nBody": "宛先: {to}\n本文"' '};')"
[ "$fail" = 0 ] && { echo "  判定: 8 本すべて期待どおり"; exit 0; }
echo "  判定: **apply-table.sh が表を当て違えている。** 上の ✗ を直すまで係の表を当てないこと"; exit 1
