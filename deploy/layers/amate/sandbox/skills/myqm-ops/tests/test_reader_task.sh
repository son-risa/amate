#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TOOL="$HERE/../scripts/reader-task.sh"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
fail=0
passed=0
ok()  { printf '  ✓ %-10s %s\n' "$1" "$2"; passed=$((passed + 1)); }
bad() { printf '  ✗ %-10s %s\n' "$1" "$2"; fail=1; }

R="$T/repo"; git init -q -b main "$R"
g() { git -C "$R" "$@"; }
printf 'a\n' > "$R/a.txt"; g add -A; g commit -qm base; BASE="$(g rev-parse --short HEAD)"
printf 'shown\n' > "$R/screen.txt"; g add -A; g commit -qm "Show a new screen"; SHOWN="$(g rev-parse --short HEAD)"
printf 'quiet\n' > "$R/ops.txt"; g add -A; g commit -qm "Tune the scheduler"; QUIET="$(g rev-parse --short HEAD)"
printf 'doc\n' > "$R/doc.txt"; g add -A; g commit -qm "Add a doc"; DOC="$(g rev-parse --short HEAD)"
LIST="$T/features.md"
printf '# 一覧\n\n## 利用者に見える\n\n- 新しい画面 `%s`\n\n## 運用・基盤\n\n- 時計の調整 `%s`\n\n## 内部だけ\n\n- 文書 `%s`\n' "$SHOWN" "$QUIET" "$DOC" > "$LIST"

out="$(MYQM_DIR="$R" bash "$TOOL" "$LIST" "$T/out" "$BASE..HEAD" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$T/out/diff/$QUIET.diff" ] && [ -f "$T/out/diff/$DOC.diff" ] && [ ! -e "$T/out/diff/$SHOWN.diff" ] && ok hidden "「利用者に見える」以外の節の commit だけ、1 本 1 file の差分を作る" || bad hidden "差分の file の作り方が違う（rc=${rc}）: $(ls "$T/out/diff" 2>/dev/null | tr '\n' ' ')"
grep -q 'ops.txt' "$T/out/diff/$QUIET.diff" && grep -q 'Tune the scheduler' "$T/out/diff/$QUIET.diff" && ok content "差分の file に、その commit の題名と変えた file の中身が入る" || bad content "差分の file に commit の中身が無い"
task="$T/out/q2-task.txt"
grep -qx '<<<TASK' <<< "$(head -1 "$task")" && grep -qx 'TASK>>>' <<< "$(tail -1 "$task")" && ok marks "課題文を門番と読み手に同じ塊で渡せるよう、<<<TASK と TASK>>> で挟む" || bad marks "課題文が印で挟まれていない"
[ "$(grep -cE '^[1-5]\. \*\*' "$task")" = 5 ] && grep -q 'git は打てません' "$task" && grep -q '判定する commit の一覧（2 本）' "$task" && ok lines "判定の線 5 本、読み手が git を打てないこと、判定する本数を最初から書く" || bad lines "課題文に線・道具の断り・本数のどれかが無い"
grep -q '依頼者がすでに持っている根拠' "$task" && ok evidence "依頼者の根拠を書く欄を置く（書かないまま出すと、読み手が同じ所を探し直す）" || bad evidence "依頼者の根拠の欄が無い"

printf '\n## 運用・基盤\n\n- 存在しない `deadbee`\n' >> "$LIST"
out="$(MYQM_DIR="$R" bash "$TOOL" "$LIST" "$T/out2" "$BASE..HEAD" 2>&1)"; rc=$?
[ "$rc" = 2 ] && grep -q '一覧の sha が引けない: deadbee' <<< "$out" && ok unknown "一覧の sha が木に無ければ、課題文を作らずに止める" || bad unknown "引けない sha を通した（rc=${rc}）"
GOOD="$T/good.md"
printf '# 一覧\r\n\n## 利用者に見える  \n\n- 新しい画面 `%s`\n\n## 運用・基盤 \r\n\n- 時計の調整 `%s`  \n' "$SHOWN" "$QUIET" > "$GOOD"
out="$(MYQM_DIR="$R" bash "$TOOL" "$GOOD" "$T/crlf" "$BASE..HEAD" 2>&1)"; rc=$?
[ "$rc" = 0 ] && [ -f "$T/crlf/diff/$QUIET.diff" ] && [ ! -e "$T/crlf/diff/$SHOWN.diff" ] && ok crlf "見出しの行末の空白や CR があっても、節を同じに読む" || bad crlf "行末の空白で節を読み違えた（rc=${rc}）: $(ls "$T/crlf/diff" 2>/dev/null | tr '\n' ' ')"
for odd in '### 小見出し' '  - 字下げの項目 `'"$QUIET"'`' '- 囲まない '"$QUIET"; do
  printf '# 一覧\n\n## 運用・基盤\n\n%s\n' "$odd" > "$T/odd.md"
  out="$(MYQM_DIR="$R" bash "$TOOL" "$T/odd.md" "$T/odd" "$BASE..HEAD" 2>&1)"; rc=$?
  [ "$rc" = 2 ] && grep -q '読み違える行' <<< "$out" && [ ! -e "$T/odd/q2-task.txt" ] && ok odd "読み違える行（${odd:0:12}…）があれば、課題文を作らずに止める" || bad odd "読み違える行を通した（rc=${rc}）: $odd"
done
printf '# 一覧\n\n## 運用・基盤\n\n- 範囲の外 `%s`\n' "$QUIET" > "$T/out-of-range.md"
out="$(MYQM_DIR="$R" bash "$TOOL" "$T/out-of-range.md" "$T/oor" "$QUIET..HEAD" 2>&1)"; rc=$?
[ "$rc" = 2 ] && grep -q '範囲 .* の外' <<< "$out" && ok range "範囲の外の sha は、課題文を作らずに止める" || bad range "範囲の外の sha を通した（rc=${rc}）"
out="$(bash "$TOOL" "$LIST" 2>&1)"; rc=$?
[ "$rc" = 2 ] && grep -q '使い方' <<< "$out" && ok usage "作業木・一覧・出力の場所・範囲のどれかが無ければ止める" || bad usage "引数が足りないのに止まらない（rc=${rc}）"

echo
if [ "$fail" -eq 0 ]; then
  echo "  判定: ${passed} 本すべて期待どおり"
  exit 0
fi
echo "  判定: **reader-task.sh が課題文を正しく作っていない。**"
exit 1
