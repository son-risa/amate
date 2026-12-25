#!/usr/bin/env bash
set -uo pipefail

FROM=""
if [ "${1:-}" = "--from" ]; then FROM="${2:?--from には判定する出力の file が要る}"; shift 2; fi

if [ -n "$FROM" ]; then
  OUT="$(cat "$FROM")"; rc=0
  [ -f "$FROM.rc" ] && rc="$(cat "$FROM.rc")"
  origin="$FROM"
else
  DIR="${MYQM_DIR:-}"
  [ -n "$DIR" ] || { echo "  ✗ MYQM_DIR が無い"; echo "      → myqm の作業木を指す。**既定値は置かない**"; exit 2; }
  CHECK="${CHECK_ALL:-$DIR/deploy/layers/amate/check-all.sh}"
  if [ ! -x "$CHECK" ]; then
    echo "  ✗ 門の script が無い: $CHECK"
    echo "      → MYQM_DIR か CHECK_ALL を立てる"
    exit 2
  fi
  if [ "$#" -eq 0 ]; then
    echo "  ✗ 試験の file を 1 つも渡していない"
    echo "      → 渡さないと check-all.sh は tests を NOT RUN にする。"
    echo "        走らせないことを『通った』と読まないために、ここで止める。"
    exit 2
  fi
  origin="$CHECK"
  OUT="$(cd "$DIR" && bash "$CHECK" "$@" 2>&1)"; rc=$?
fi

printf '%s\n' "$OUT"
echo
echo "  ── 門の判定 ──"

count() { printf '%s\n' "$OUT" | grep -cE "$1" || true; }

passed=$( count '^  [^ ]+ +ok$' )
partial=$(  count '^  [^ ]+ +ok, but ' )
skipped=$(  count '^  [^ ]+ +SKIPPED$' )
notrun=$(   count '^  [^ ]+ +NOT RUN' )
failed=$(   count '^  [^ ]+ +FAILED' )

printf '  %-28s %s\n' "走って通った (ok)"            "$passed"
printf '  %-28s %s\n' "走ったが一部飛ばした (ok,but)" "$partial"
printf '  %-28s %s\n' "**走っていない** (SKIPPED)"    "$skipped"
printf '  %-28s %s\n' "**走っていない** (NOT RUN)"    "$notrun"
printf '  %-28s %s\n' "落ちた (FAILED)"               "$failed"
printf '  %-28s %s\n' "check-all.sh の rc"            "$rc"
printf '  %-28s %s\n' "出どころ"                      "$origin"

unnamed=0
if [ "$partial" -gt 0 ]; then
  echo
  echo "  一部飛ばした中身:"
  while IFS= read -r line; do
    [ -z "$line" ] && continue
    reason="${line#*ok, but }"
    allowed=no
    if [ "${GATE_ALLOW_PARTIAL:-0}" = "1" ]; then
      allowed=all
    else
      IFS='|' read -r -a patterns <<< "${MYQM_GATE_ALLOW:-}"
      for pat in "${patterns[@]:-}"; do
        [ -z "$pat" ] && continue
        case "$reason" in *"$pat"*) allowed=yes; break ;; esac
      done
    fi
    case "$allowed" in
      yes) printf '    %s\n      → 名指しで許してある\n' "$line" ;;
      all) printf '    %s\n      → GATE_ALLOW_PARTIAL=1 で丸ごと許してある\n' "$line" ;;
      *)   printf '    %s\n      → **名指しが無い**\n' "$line"; unnamed=$((unnamed + 1)) ;;
    esac
  done <<< "$(printf '%s\n' "$OUT" | grep -E '^  [^ ]+ +ok, but ')"
fi

verdict=0
[ "$failed"  -gt 0 ] && verdict=1
[ "$skipped" -gt 0 ] && verdict=1
[ "$notrun"  -gt 0 ] && verdict=1
[ "$rc"      -ne 0 ] && verdict=1
[ "$unnamed" -gt 0 ] && verdict=1
rows=$((passed + partial + skipped + notrun + failed))
if [ "$rows" -eq 0 ]; then
  echo
  if [ "$rc" -ne 0 ]; then
    echo "  ✗ **門が 1 行も出さずに rc=$rc で終わっている。走っていない。**"
    echo "      → check-all.sh は前提が揃わないと 1 行だけ出して rc=3 を返す"
    echo "        (RATCHET_STATE_DIR が無い／その dir が無い／変異走行が重なっている)。"
    echo "        出どころの 1 行目を読むこと:"
    printf '%s\n' "$OUT" | sed -n 1p | sed 's/^/          /'
    if [ "$rc" -eq 3 ]; then
      echo "      **門を走らせられなかっただけで、この版の欠陥ではない。**"
      echo "        呼んだ側が失敗として記録しないよう、3 のまま返す。"
      exit 3
    fi
  else
    echo "  ✗ 通った行が 1 つも無いのに rc=0 (format_drift)。**出力の形が変わった可能性がある。**"
    echo "      → check-all.sh の printf を読み、この script の正規表現を合わせる"
  fi
  verdict=1
fi

echo
if [ "$verdict" -eq 0 ]; then
  echo "  ✓ 入れ替えてよい — $passed 本が走って通り、走らなかったものは 0 本"
else
  echo "  ✗ 入れ替えてはならない"
  [ "$failed"  -gt 0 ] && echo "      → $failed 本が落ちた。直す"
  [ "$skipped" -gt 0 ] && echo "      → $skipped 本が**走っていない**。走らせる (skipped の指定を外す)"
  [ "$notrun"  -gt 0 ] && echo "      → 試験が走っていない。試験の file を引数で渡す"
  if [ "$unnamed" -gt 0 ]; then
    echo "      → $unnamed 本が中で一部を飛ばし、**その理由を名指ししていない**。"
    echo "        判定する対象が無いだけなら MYQM_GATE_ALLOW に理由の一部を書く"
    echo "        （'|' 区切り。例: MYQM_GATE_ALLOW='there is no merge to judge'）。"
    echo "        **理由を書けないなら通さない。**"
  fi
  [ "$rc" -ne 0 ] && [ "$failed" -eq 0 ] && [ "$notrun" -eq 0 ] && [ "$rows" -gt 0 ] && \
    echo "      → 行は全部緑なのに rc=${rc}。台帳が免除数を出せなかった等 (check-all.sh :153)"
fi
exit "$verdict"
