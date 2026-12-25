#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SKILL="$HERE/.."
TOOL="$SKILL/scripts/observe.sh"
[ -f "$TOOL" ] || { echo "  ✗ observe.sh が無い: $TOOL"; exit 2; }

T="$(mktemp -d)"
SERVER=""
trap '[ -n "$SERVER" ] && { kill "$SERVER"; wait "$SERVER"; } 2>/dev/null; rm -rf "$T"' EXIT
mkdir -p "$T/os/Darwin" "$T/os/Linux"
for o in Darwin Linux; do printf '#!/bin/sh\necho %s\n' "$o" > "$T/os/$o/uname"; chmod +x "$T/os/$o/uname"; done
PATH="$T/os/Darwin:$PATH"
export MYQM_STATE_DIR="$T/state"
LOG="$MYQM_STATE_DIR/observations.log"
fail=0
ok()  { printf '  ✓ %-10s %s\n' "$1" "$2"; }
bad() { printf '  ✗ %-10s %s\n' "$1" "$2"; fail=1; }

A=1111111111111111111111111111111111111111
B=2222222222222222222222222222222222222222
SCREEN='{"path":"/admin/governance","english":[["Finish Silently",2]]}'

echo "observe.sh の借りと記録"

bash "$TOOL" --owe "$A" > /dev/null
out="$(bash "$TOOL" --owed 2>&1)"; rc=$?
[ "$rc" = 1 ] && grep -q "✗ .*本番 $A の画面を観測していない" <<< "$out" && ok owed "入れ替えた sha の観測の借りを名指しする" || bad owed "借りを鳴らさない（rc=${rc}）: $out"

printf '%s\n' "$SCREEN" | bash "$TOOL" "$B" operator > /dev/null 2>&1; rc=$?
bash "$TOOL" --owed > /dev/null 2>&1; still=$?
[ "$rc" = 2 ] && [ "$still" = 1 ] && ok other-sha "借りの無い sha の観測では借りを消さない" || bad other-sha "別の sha の観測を受けた（rc=${rc}、借り=${still}）"

printf 'not json\n' | bash "$TOOL" "${A:0:8}" operator > /dev/null 2>&1; rc=$?
: | bash "$TOOL" "${A:0:8}" operator > /dev/null 2>&1; rc_empty=$?
printf '{"path":"/","english":[["Retry",0]]}\n' | bash "$TOOL" "${A:0:8}" operator > /dev/null 2>&1; rc_zero=$?
bash "$TOOL" --owed > /dev/null 2>&1; still=$?
[ "$rc" = 2 ] && [ "$rc_empty" = 2 ] && [ "$rc_zero" = 2 ] && [ "$still" = 1 ] && ok shape "画面の行が結果の形でない・1 画面も無いなら記録しない" || bad shape "形の崩れた観測を受けた（rc=${rc}/${rc_empty}/${rc_zero}、借り=${still}）"

out="$({ printf '%s\n' "$SCREEN"; node -e 'process.stdout.write(JSON.stringify(JSON.stringify({ path: "/chat", english: [] })) + "\n")'; } | bash "$TOOL" "${A:0:8}" operator 2>&1)"; rc=$?
row="$(grep '^observed' "$LOG" 2>/dev/null)"
[ "$rc" = 0 ] && [ "$(cut -f3-6 <<< "$row")" = "$A"$'\t'"operator"$'\t'"/admin/governance,/chat"$'\t'"2" ] && grep -q 'Finish Silently ×2' <<< "$row" && ok record "誰が・どの画面を・英語が何件・残りの文を記録する（文字列で返った行も読む）" || bad record "記録が違う（rc=${rc}）: $row $out"

bash "$TOOL" --owed > /dev/null 2>&1; rc=$?
[ "$rc" = 0 ] && ok cleared "観測を記録すれば借りは消える" || bad cleared "記録した後も借りが残る（rc=${rc}）"

bash "$TOOL" --owe "$A" > /dev/null; bash "$TOOL" --owe "$B" > /dev/null
out="$(bash "$TOOL" --owed 2>&1)"
grep -q "本番 $B の" <<< "$out" && grep -q 'その前の 1 回' <<< "$out" && ok stacked "観測せずに重ねた入れ替えは、いまの本番を名指しして回数も言う" || bad stacked "重なった借りの言い方が違う: $out"

out="$(MYQM_STATE_DIR="$T/nowhere" bash "$TOOL" --owed 2>&1)"; rc=$?
[ "$rc" = 3 ] && grep -q '確かめていない' <<< "$out" && ok unseen "記録の置き場が無ければ「借りが無い」と言わず、確かめていないと言う" || bad unseen "置き場が無いのに借りが無いと読んだ（rc=${rc}）"

line_of() { grep -E '^STATE=' "$1"; }
[ -n "$(line_of "$TOOL")" ] && [ "$(line_of "$TOOL")" = "$(line_of "$SKILL/scripts/canary.sh")" ] && ok same-dir "canary と observe は同じ置き場を既定にする" || bad same-dir "既定の置き場が canary とずれている"

echo
echo "canary.sh が借りを残し、次の入れ替えで鳴らす"

mkdir -p "$T/repo" "$T/bin" "$T/www" "$T/rstate"
echo up > "$T/www/index.html"
printf '#!/bin/bash\nexit 0\n' > "$T/bin/launchctl"; chmod +x "$T/bin/launchctl"
g() { git -C "$T/repo" -c user.email=t@t -c user.name=t "$@"; }
g init -q -b production .
for n in one two three; do echo "$n" > "$T/repo/$n"; g add -A; g commit -qm "$n"; done
C1="$(g rev-parse HEAD~2)"; C2="$(g rev-parse HEAD~1)"; C3="$(g rev-parse HEAD)"

( cd "$T/www" && exec python3 -u -m http.server 0 --bind 127.0.0.1 > "$T/server.log" 2>&1 ) &
SERVER=$!
PORT=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
  PORT="$(sed -n 's/.*port \([0-9][0-9]*\).*/\1/p' "$T/server.log" 2>/dev/null | sed -n 1p)"
  [ -n "$PORT" ] && [ "$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:$PORT/")" = 200 ] && break
  sleep 1
done
[ -n "$PORT" ] || { echo "  ✗ **この試験の面が立たなかった。** ここで止めます"; exit 2; }

export MYQM_STATE_DIR="$T/canary-state"
canary() {
  PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/rstate" MYQM_DIR="$T/repo" MYQM_LABEL=fake \
    MYQM_PROMISES="$PORT / status 200" MYQM_DEADLINE=6 MYQM_GATE=0 MYQM_DRIFT=0 \
    bash "$SKILL/scripts/canary.sh" "$@" > "$T/out" 2>&1
}

g switch --detach --quiet "$C1"
canary "$C2"; rc=$?
out="$(bash "$TOOL" --owed 2>&1)"
[ "$rc" = 0 ] && grep -q "本番 $C2 の" <<< "$out" && ok owe-swap "入れ替えたら、新しい版の観測の借りを残す" || { bad owe-swap "入れ替えた版の借りが無い（rc=${rc}）: $out"; sed 's/^/      /' "$T/out"; }

canary "$C3"; rc=$?
[ "$rc" = 0 ] && [ "$(g rev-parse HEAD)" = "$C3" ] && grep -q "✗ .*本番 $C2 の画面を観測していない" "$T/out" && ok ring-swap "次の入れ替えは、観測していない前の本番を ✗ で名指しする（入れ替えは止めない）" || { bad ring-swap "前の本番の借りを鳴らさない、または入れ替えを止めた（rc=${rc}）"; sed 's/^/      /' "$T/out"; }

canary --rollback-to "$C2"; rc=$?
out="$(bash "$TOOL" --owed 2>&1)"
[ "$rc" = 0 ] && grep -q "本番 $C2 の" <<< "$out" && ok owe-back "手で巻き戻しても、戻った先の観測の借りを残す" || { bad owe-back "巻き戻した先の借りが無い（rc=${rc}）: $out"; sed 's/^/      /' "$T/out"; }

echo
echo "観測の記録が失敗しても、入れ替えと巻き戻しは変わらない"

canary_from() {
  local scripts="$1"; shift
  PATH="$T/bin:$PATH" RATCHET_STATE_DIR="$T/rstate" MYQM_DIR="$T/repo" MYQM_LABEL=fake \
    MYQM_PROMISES="$PORT / status 200" MYQM_DEADLINE=6 MYQM_GATE=0 MYQM_DRIFT=0 \
    bash "$scripts/canary.sh" "$@" > "$T/out" 2>&1
}
mkdir -p "$T/broken" "$T/absent"
cp "$SKILL/scripts/canary.sh" "$SKILL/scripts/parallel-swap.sh" "$SKILL/scripts/gate.sh" "$SKILL/scripts/worktree.sh" "$T/broken/"
cp "$SKILL/scripts/canary.sh" "$SKILL/scripts/parallel-swap.sh" "$SKILL/scripts/gate.sh" "$SKILL/scripts/worktree.sh" "$T/absent/"
printf '#!/usr/bin/env bash\nexit 1\n' > "$T/broken/observe.sh"

canary_from "$T/broken" "$C3"; rc=$?
[ "$rc" = 0 ] && [ "$(g rev-parse HEAD)" = "$C3" ] && grep -q "観測の借りを残せない" "$T/out" && ok obs-fails "観測の記録が失敗しても入れ替える（rc=0、HEAD は新しい版）" || { bad obs-fails "観測の記録の失敗で入れ替えが変わった（rc=${rc}）"; sed 's/^/      /' "$T/out"; }

canary_from "$T/absent" --rollback-to "$C2"; rc=$?
[ "$rc" = 0 ] && [ "$(g rev-parse HEAD)" = "$C2" ] && grep -q "観測の借りを残せない" "$T/out" && ok obs-absent "observe.sh が無い版でも手の巻き戻しは変わらない（rc=0、HEAD は戻った先）" || { bad obs-absent "observe.sh が無いと巻き戻しが変わった（rc=${rc}）"; sed 's/^/      /' "$T/out"; }

mkdir -p "$T/ro-state"; chmod 555 "$T/ro-state"
MYQM_STATE_DIR="$T/ro-state/inner" canary "$C3"; rc=$?
chmod 755 "$T/ro-state"
[ "$rc" = 0 ] && [ "$(g rev-parse HEAD)" = "$C3" ] && grep -q "観測の借りを残せない" "$T/out" && ok obs-ro "記録の置き場に書けなくても入れ替える（rc=0、HEAD は新しい版）" || { bad obs-ro "置き場に書けないと入れ替えが変わった（rc=${rc}）"; sed 's/^/      /' "$T/out"; }

echo
if [ "$fail" -eq 0 ]; then
  echo "  判定: 14 本すべて期待どおり"
  exit 0
fi
echo "  判定: **観測の借りが鳴らない。** 上の ✗ を直すまで、入れ替えの後の観測を忘れても誰も気づかない"
exit 1
