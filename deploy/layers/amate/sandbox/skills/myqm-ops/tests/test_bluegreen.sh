#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SKILL="$HERE/.."
FRONT_TS="$SKILL/../../../front.ts"
[ -x "$SKILL/scripts/canary.sh" ] || { echo "  ✗ canary.sh が無い"; exit 2; }
[ -f "$FRONT_TS" ] || { echo "  ✗ front.ts が無い: $FRONT_TS"; exit 2; }
if [ -z "${XDG_STATE_HOME:-}" ]; then
  echo "  ✗ **XDG_STATE_HOME が無い。** 本物の状態置き場の隣で走るので止めます"
  exit 2
fi

T="$(mktemp -d)"
PIDS=""
trap 'for p in $PIDS; do kill "$p" 2>/dev/null; done; rm -rf "$T"' EXIT
mkdir -p "$T/os/Darwin" "$T/os/Linux"
for o in Darwin Linux; do printf '#!/bin/sh\necho %s\n' "$o" > "$T/os/$o/uname"; chmod +x "$T/os/$o/uname"; done
PATH="$T/os/Darwin:$PATH"
mkdir -p "$T/bin" "$T/state" "$T/skill" "$T/front" "$T/www-a" "$T/www-b" "$T/good" "$T/bad"
cp "$SKILL/scripts/canary.sh" "$SKILL/scripts/parallel-swap.sh" "$SKILL/scripts/worktree.sh" "$SKILL/scripts/observe.sh" "$T/skill/"
chmod +x "$T/skill/canary.sh"
printf '#!/bin/bash\nexit 0\n' > "$T/skill/gate.sh"; chmod +x "$T/skill/gate.sh"
printf '#!/bin/bash\nexit 1\n' > "$T/bin/npm"; chmod +x "$T/bin/npm"
cat > "$T/bin/lsof" <<'LSOF'
#!/bin/bash
[ -f "$BG_T/lsof-broken" ] && { echo "lsof: cannot read the kernel" >&2; exit 2; }
[ -f "$BG_T/lsof-busy" ] && printf 'node 1 operator 20u IPv4 0x1 0t0 TCP 127.0.0.1:50000->127.0.0.1:%s (ESTABLISHED)\n' "$(cat "$BG_T/lsof-busy")"
exit 0
LSOF
cat > "$T/bin/launchctl" <<'LAUNCHCTL'
#!/bin/bash
label="${3##*/}"; [ "${0##*/}" = launchctl ] || label="$2"; slot="${label#fake-}"
printf '%s %s %s\n' "${0##*/}" "$1" "$label" >> "$BG_T/events"
sha="$(git -C "$BG_T/$slot" rev-parse HEAD)"
cp "$BG_T/versions/$sha/index.html" "$BG_T/www-$slot/index.html"
exit 0
LAUNCHCTL
cp "$T/bin/launchctl" "$T/bin/systemctl"
chmod +x "$T/bin/lsof" "$T/bin/launchctl" "$T/bin/systemctl"

cat > "$T/good/index.html" <<'HTML'
<html><body><script>
  const A = 1;
  A;
</script></body></html>
HTML
sed 's/A;/A;}/' "$T/good/index.html" > "$T/bad/index.html"

free_port() { python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'; }
serve() {
  local dir="$1" port="$2"
  ( cd "$dir" && exec python3 -m http.server "$port" --bind 127.0.0.1 > /dev/null 2>&1 ) &
  PIDS="$PIDS $!"
}
PA="$(free_port)"; PB="$(free_port)"; PF="$(free_port)"
serve "$T/www-a" "$PA"
serve "$T/www-b" "$PB"
printf '%s\n' "$PA" > "$T/front/target"
node "$FRONT_TS" "$PF" "$T/front/target" 30 > "$T/front.log" 2>&1 &
PIDS="$PIDS $!"
printf '%s\n' "$PF" > "$T/front-port"
{
  printf 'a core 18080\na public %s\n' "$PA"
  printf 'b core 18180\nb public %s\n' "$PB"
} > "$T/ports"

g() { git -C "$T/a" -c user.email=t@t -c user.name=t "$@"; }
mkdir -p "$T/a/deploy/layers/amate"
cat > "$T/a/deploy/layers/amate/start-all.sh" <<'LAUNCHER'
#!/usr/bin/env bash
ROOT="$(cd "$(dirname "$0")/../../.." && pwd -P)"
SLOT="$(sed -n 1p "$ROOT/.generated/slot" 2>/dev/null)"
ev() { printf '%s\n' "$*" >> "$BG_T/events"; }
case "$1" in
  port) sed -n "s/^$SLOT $2 //p" "$BG_T/ports" ;;
  label) echo "fake-$SLOT" ;;
  deployment) [ -n "$SLOT" ] && echo "core:slot-$SLOT" ;;
  front-port) cat "$BG_T/front-port" ;;
  front-target) cat "$BG_T/front/target" ;;
  budget) case "$2" in drain) cat "$BG_T/drain" ;; esac ;;
  running) [ -f "$BG_T/running-$SLOT" ] ;;
  front-hold) ev "front-hold $SLOT" ;;
  front-release) ev "front-release $SLOT" ;;
  restart) ev "restart $SLOT" ;;
  front-point)
    [ -f "$BG_T/front-stuck" ] && [ "$2" = "$(sed -n "s/^a public //p" "$BG_T/ports")" ] && exit 1
    if [ -f "$BG_T/front-bogus" ]; then rm -f "$BG_T/front-bogus"; echo 1 > "$BG_T/front/target"
    else echo "$2" > "$BG_T/front/target"; fi
    ev "front-point $2" ;;
  up) cp "$BG_T/versions/$(git -C "$ROOT" rev-parse HEAD)/index.html" "$BG_T/www-$SLOT/index.html"; touch "$BG_T/running-$SLOT"; ev "up $SLOT" ;;
  down)
    [ -f "$BG_T/slow-down" ] && sleep 2
    rm -f "$BG_T/www-$SLOT/index.html" "$BG_T/running-$SLOT"; ev "down $SLOT" ;;
esac
LAUNCHER
printf '.generated/\n' > "$T/a/.gitignore"
g init -q -b production
g add -A; g commit -qm one
OLD="$(g rev-parse HEAD)"
echo two > "$T/a/two"; g add -A; g commit -qm two
NEW="$(g rev-parse HEAD)"
mkdir -p "$T/a/src/nested"
echo 'export const x = 1;' > "$T/a/src/app.ts"; g add -A; g commit -qm src
NEWSRC="$(g rev-parse HEAD)"
g rm -q "$T/a/src/app.ts"
echo 'export const t = 1;' > "$T/a/src/top.test.ts"; echo 'export const n = 1;' > "$T/a/src/nested/deep.test.ts"; g add -A; g commit -qm tests
NEWTEST="$(g rev-parse HEAD)"
g switch -q --detach "$NEW"
git clone -q "$T/a" "$T/b"
mkdir -p "$T/a/.generated" "$T/b/.generated" "$T/versions/$OLD" "$T/versions/$NEW" "$T/versions/$NEWSRC" "$T/versions/$NEWTEST"
printf 'a\n/data\n' > "$T/a/.generated/slot"
printf 'b\n/data\n' > "$T/b/.generated/slot"
cp "$T/good/index.html" "$T/versions/$OLD/index.html"

for port in "$PA" "$PB" "$PF"; do
  up=no
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 2 "http://127.0.0.1:$port/" 2>/dev/null)"
    case "$code" in 200 | 404) up=yes; break ;; esac
    sleep 1
  done
  [ "$up" = yes ] || { echo "  ✗ **この試験の口 $port が立たなかった。** ここで止めます"; exit 2; }
done

fail=0
reset() {
  rm -f "$T/events" "$T"/slow-* "$T/front-bogus" "$T/front-stuck" "$T/lsof-busy" "$T/lsof-broken"
  echo 3 > "$T/drain"
  touch "$T/running-a"; rm -f "$T/running-b"
  rm -rf "$T/canary-state"
  git -C "$T/a" switch --detach --quiet "$OLD"
  git -C "$T/b" switch --detach --quiet "$OLD"
  printf '%s\n' "$PA" > "$T/front/target"
  cp "$T/good/index.html" "$T/www-a/index.html"
  rm -f "$T/www-b/index.html"
  for v in "$NEW" "$NEWSRC" "$NEWTEST"; do cp "$T/good/index.html" "$T/versions/$v/index.html"; done
  : > "$T/events"
}
run_to() {
  local to="$1"
  shift
  PATH="$T/bin:$PATH" BG_T="$T" RATCHET_STATE_DIR="$T/state" MYQM_STATE_DIR="$T/canary-state" \
    MYQM_SLOT_DIRS="$T/a $T/b" MYQM_PROMISES="8082 / html-script" \
    MYQM_DEADLINE=4 MYQM_GATE_TESTS=x MYQM_DRIFT=0 "$@" \
    bash "$T/skill/canary.sh" "$to" > "$T/out" 2>&1
}
run() { run_to "$NEW" "$@"; }
check() {
  if eval "$1"; then printf '  ✓ %s\n' "$2"
  else
    printf '  ✗ %s\n      条件: %s\n' "$2" "$1"
    sed 's/^/      out: /' "$T/out"
    sed 's/^/      events: /' "$T/events"
    fail=1
  fi
}
line_of() { grep -n -m 1 -F -x -- "$1" "$T/events" | cut -d: -f1; }
before() { local a b; a="$(line_of "$1")"; b="$(line_of "$2")"; [ -n "$a" ] && [ -n "$b" ] && [ "$a" -lt "$b" ]; }
target() { cat "$T/front/target"; }
head_of() { git -C "$T/$1" rev-parse HEAD; }

echo "新旧を並べる入れ替え（canary.sh に MYQM_SLOT_DIRS を渡したとき）"
echo

reset; run env; rc=$?
check '[ "$rc" = 0 ] && [ "$(target)" = "$PB" ] && [ "$(head_of b)" = "$NEW" ] && [ "$(head_of a)" = "$OLD" ]' \
  "src の変わらない版は空いている側 b に置いて起こし、入口を b に向ける（a の木は動かさない）"
check 'before "up b" "front-point $PB"' \
  "**入口を向け替えるのは、新しい側が約束を満たした後**"
check 'before "front-point $PB" "down a"' "古い側を止めるのは入口を向け替えた後"
check '! grep -q "^launchctl" "$T/events"' "並べる入れ替えでは動いている側を再起動しない"
check '[ "$(curl -s --max-time 2 "http://127.0.0.1:$PF/")" = "$(cat "$T/good/index.html")" ]' \
  "本物の front.ts が、向け替えた先の画面を返す"
check 'grep -q "$NEW" "$T/canary-state/observations.log" 2>/dev/null' "入れ替えた版の観測の借りを残す"

reset; run_to "$NEWSRC" env; rc=$?
check '[ "$rc" = 0 ] && [ "$(target)" = "$PA" ] && [ "$(head_of a)" = "$NEWSRC" ] && grep -q "^launchctl kickstart fake-a" "$T/events" && ! grep -q "^up b" "$T/events"' \
  "**src の変わる版は、いまの止める入れ替えに落とす**（a の木を入れ替えて再起動、b は起こさない）"
check 'before "front-hold a" "launchctl kickstart fake-a" && before "launchctl kickstart fake-a" "front-release a"' \
  "**macOS の止める入れ替えの間も入口に要求を待たせ、終えたら放す**"

reset; run_to "$NEWSRC" env MYQM_GATE=0 PATH="$T/os/Linux:$T/bin:$PATH"; rc=$?
check '[ "$rc" = 0 ] && [ "$(head_of a)" = "$NEWSRC" ] && grep -q "^restart a" "$T/events" && ! grep -q "^launchctl" "$T/events"' \
  "Linux では止める入れ替えの起こし直しを置き場の start-all.sh restart に頼む"
check 'before "front-hold a" "restart a" && before "restart a" "front-release a"' \
  "Linux の止める入れ替えの間も入口に要求を待たせ、終えたら放す"

reset; run_to "$NEWTEST" env; rc=$?
check '[ "$rc" = 0 ] && [ "$(target)" = "$PB" ] && [ "$(head_of b)" = "$NEWTEST" ]' \
  "src の試験の file だけが変わった版は並べる（src の直下と下の階層の両方）"

reset; touch "$T/running-b"; run env; rc=$?
check '[ "$rc" != 0 ] && grep -q "人が要る" "$T/out" && ! grep -qE "^(up|down|front-point)" "$T/events"' \
  "**空いているはずの側の job が動いていれば、どちらの木も触らずに人を呼ぶ**"

reset; cp "$T/bad/index.html" "$T/versions/$NEW/index.html"; run env; rc=$?
check '[ "$rc" = 1 ] && [ "$(target)" = "$PA" ] && ! grep -q "^front-point" "$T/events" && grep -q "^down b" "$T/events" && ! grep -q "^down a" "$T/events"' \
  "**新しい側の約束が満ちなければ、入口を動かさずに新しい側を止める**（裏の仕事は drain で古い側へ戻る）"
check '[ -s "$T/canary-state/failures.log" ]' "その版を失敗として記録する"

reset; touch "$T/front-bogus"; run env; rc=$?
check '[ "$rc" = 1 ] && [ "$(target)" = "$PA" ] && before "front-point $PB" "down b" && ! grep -q "^down a" "$T/events"' \
  "**入口の先が約束を満たさなければ、入口を古い側へ戻して新しい側を止め、古い側は止めない**"

reset; touch "$T/front-bogus" "$T/front-stuck"; run env; rc=$?
check '[ "$rc" = 1 ] && grep -q "入口を古い側へ戻せていない。人が要る" "$T/out" && ! grep -q "入口は古い側" "$T/out"' \
  "入口を古い側へ戻せなかったときは、戻ったと言わずに人を呼ぶ"

reset; printf '%s\n' "$PA" > "$T/lsof-busy"; started=$(date +%s); run env; rc=$?; took=$(( $(date +%s) - started ))
check '[ "$rc" = 0 ] && [ "$took" -ge 3 ] && grep -q "残ったつながり: 1" "$T/out" && grep -q "^down a" "$T/events"' \
  "古い側へのつながりが残れば上限まで待ち、上限で止める（${took} 秒）"

reset; touch "$T/lsof-broken"; started=$(date +%s); run env; rc=$?; took=$(( $(date +%s) - started ))
check '[ "$rc" = 0 ] && [ "$took" -ge 3 ] && grep -q "古い側へのつながりを数えられない（lsof rc=2）" "$T/out" && grep -q "上限の 3 秒まで待った" "$T/out"' \
  "古い側へのつながりを数えられなければ、そう言って上限まで待つ（0 本と読まない）"

reset; printf '%s\n' "$PA" > "$T/lsof-busy"; echo 30 > "$T/drain"
PATH="$T/bin:$PATH" BG_T="$T" RATCHET_STATE_DIR="$T/state" MYQM_STATE_DIR="$T/canary-state" \
  MYQM_SLOT_DIRS="$T/a $T/b" MYQM_PROMISES="8082 / html-script" \
  MYQM_DEADLINE=4 MYQM_GATE_TESTS=x MYQM_DRIFT=0 \
  bash "$T/skill/canary.sh" "$NEW" > "$T/out" 2>&1 &
swap_pid=$!
for _ in $(seq 1 60); do grep -q "古い側が受け取った仕事を待つ" "$T/out" 2>/dev/null && break; sleep 1; done
sleep 1
kill -TERM "$swap_pid" 2>/dev/null
wait "$swap_pid"; rc=$?
check '[ "$rc" != 0 ] && [ "$(target)" = "$PA" ] && before "front-point $PB" "down b" && ! grep -q "^down a" "$T/events"' \
  "**古い側を待つ間に SIGTERM を受けたら、入口を古い側へ戻し、新しい側を止める**"

reset; printf '%s\n' "$PA" > "$T/lsof-busy"; echo 30 > "$T/drain"; touch "$T/slow-down"
PATH="$T/bin:$PATH" BG_T="$T" RATCHET_STATE_DIR="$T/state" MYQM_STATE_DIR="$T/canary-state" \
  MYQM_SLOT_DIRS="$T/a $T/b" MYQM_PROMISES="8082 / html-script" \
  MYQM_DEADLINE=4 MYQM_GATE_TESTS=x MYQM_DRIFT=0 \
  python3 -c 'import os, signal, sys; signal.signal(signal.SIGINT, signal.SIG_DFL); os.setpgrp(); os.execvp(sys.argv[1], sys.argv[1:])' \
  bash "$T/skill/canary.sh" "$NEW" > "$T/out" 2>&1 &
group=$!
for _ in $(seq 1 60); do grep -q "古い側が受け取った仕事を待つ" "$T/out" 2>/dev/null && break; sleep 1; done
sleep 1
kill -INT -- "-$group" 2>/dev/null
sleep 1
kill -INT -- "-$group" 2>/dev/null
wait "$group"; rc=$?
check '[ "$rc" != 0 ] && [ "$(target)" = "$PA" ] && grep -q "^down b" "$T/events" && ! grep -q "^down a" "$T/events"' \
  "**入口を向け替えた後に Ctrl-C を 2 度受けても、入口を古い側へ戻し、新しい側を止めきる**"

reset; printf '#!/bin/bash\nmkdir -p %q && echo "DROP TABLE users;" > %q\nexit 0\n' "$T/b/db/fork" "$T/b/db/fork/9999-late.sql" > "$T/skill/gate.sh"
run env; rc=$?
check '[ "$rc" != 0 ] && [ "$(head_of b)" = "$OLD" ] && [ "$(head_of a)" = "$OLD" ] && ! grep -q "^up b" "$T/events" && [ "$(target)" = "$PA" ] && grep -q "9999-late.sql" "$T/out"' \
  "**門の後に空いている側へ置かれた移行があれば起こさず、空いている側の木を元の commit に戻す**"
rm -rf "$T/b/db"; printf '#!/bin/bash\nexit 0\n' > "$T/skill/gate.sh"

reset; printf '9\n' > "$T/front/target"; run env; rc=$?
check '[ "$rc" = 2 ] && [ ! -s "$T/events" ] && [ "$(head_of a)" = "$OLD" ] && [ "$(head_of b)" = "$OLD" ]' \
  "**入口がどちらの置き場も指していなければ、どちらの木も触らない**"

reset; rm -f "$T/b/.generated/slot"; run env; rc=$?
check '[ "$rc" = 2 ] && grep -q "置き場として install されていない木" "$T/out"' "置き場として install されていない木があれば止まる"
printf 'b\n/data\n' > "$T/b/.generated/slot"

echo
if [ "$fail" -eq 0 ]; then
  echo "  判定: 23 本すべて期待どおり"
  exit 0
fi
echo "  判定: **新旧を並べる入れ替えが噛んでいない。** 上の ✗ を直すまで MYQM_SLOT_DIRS を使わないこと"
exit 1
