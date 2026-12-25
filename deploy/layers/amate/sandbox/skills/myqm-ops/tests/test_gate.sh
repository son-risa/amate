#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
GATE="$HERE/../scripts/gate.sh"
[ -x "$GATE" ] || { echo "  ✗ gate.sh が無い: $GATE"; exit 2; }

T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT

base='  format           ok
  lint             ok
  typecheck        ok
  ledger           ok
  tests            ok

  green here counted:
    1 core file(s) that change lines no patch carries
    0 untracked file(s) outside the layer — neither gate can see those'

mk() { printf '%s\n' "$2" > "$T/$1"; printf '%s\n' "$3" > "$T/$1.rc"; }

mk a_all_ok   "$base" 0
mk b_skipped  "${base/  ledger           ok/  ledger           SKIPPED}" 0
mk c_partial  "${base/  ledger           ok/  ledger:merge     ok, but HEAD has 1 parent(s), so there is no merge to judge}" 0
mk d_notrun   "${base/  tests            ok/  tests            NOT RUN — pass test files as arguments}" 1
mk e_failed   "${base/  lint             ok/  lint             FAILED}" 1
mk d_notrun0  "${base/  tests            ok/  tests            NOT RUN — pass test files as arguments}" 0
mk e_failed0  "${base/  lint             ok/  lint             FAILED}" 0
mk f_rc1      "$base" 1
mk g_noformat 'nothing that looks like a row' 0
mk h_refused  'check-all: RATCHET_STATE_DIR is not set, so a live mutation run cannot be seen' 3
mk i_longname "${base/  ledger           ok/  a-check-name-of-eighteen SKIPPED}" 0

fail=0
MUST=""
check() {
  local name="$1" want="$2" why="$3" got out
  shift 3
  out="$(env -i PATH="$PATH" HOME="$HOME" TMPDIR="${TMPDIR:-/tmp}" "$@" bash "$GATE" --from "$T/$name" 2>&1)"; got=$?
  if [ "$got" != "$want" ]; then
    printf '  ✗ %-16s rc=%s (期待 %s)  %s\n' "$name" "$got" "$want" "$why"
    fail=1
    return
  fi
  if [ -n "$MUST" ] && ! grep -qF -- "$MUST" <<< "$out"; then
    printf '  ✗ %-16s rc=%s だが出力に「%s」が無い  %s\n' "$name" "$got" "$MUST" "$why"
    fail=1
    return
  fi
  printf '  ✓ %-16s rc=%s  %s\n' "$name" "$got" "$why"
}
must() { MUST="$1"; }

echo "gate.sh の陰性対照（skipped_is_not_passed・format_drift）"
echo
check a_all_ok   0 "全部走って通った。**唯一の緑**"                     X=1
check b_skipped  1 "SKIPPED が 1 本。**check-all.sh 自身は rc=0 を返す**" X=1
check c_partial  1 "ok, but が 1 本。中で一部を飛ばしている"            X=1
check d_notrun   1 "NOT RUN。試験が走っていない"                       X=1
check e_failed   1 "FAILED。落ちている"                                X=1
check d_notrun0  1 "NOT RUN の行だけで赤。check-all.sh の rc が 0 でも" X=1
check e_failed0  1 "FAILED の行だけで赤。check-all.sh の rc が 0 でも"  X=1
check f_rc1      1 "行は全部緑だが rc=1。台帳が数を出せていない等"       X=1
must "形が変わった可能性がある"
check g_noformat 1 "行が 0 本で rc=0。**形が変わったのを緑と読まない**"    X=1
must ""
must "門を走らせられなかっただけで、この版の欠陥ではない"
check h_refused  3 "**走らせられなかったことを 1 に畳まない**（畳むと版を永久に締め出す）" X=1
must "門が 1 行も出さずに rc=3 で終わっている"
check h_refused  3 "1 行も出さず rc=3 のとき、出どころを名指しする"        X=1
mk j_nodir    'check-all: RATCHET_STATE_DIR does not exist, so a live mutation run cannot be seen' 3
must ""
check j_nodir    3 "**dir が無い場合も同じ扱い**（立っているかだけを見ない）" X=1

printf '#!/bin/bash\nexit 0\n' > "$T/runnable_check.sh"; chmod +x "$T/runnable_check.sh"
printf '  '
if out="$(MYQM_DIR="$T" CHECK_ALL="$T/runnable_check.sh" bash "$GATE" 2>&1)"; then got=0; else got=$?; fi
case "$out" in
  *"試験の file を 1 つも渡していない"*) : ;;
  *) printf '✗ %-16s **この対照は「試験 0 本」の枝に入っていない**: %s\n' zero_tests "$(printf '%s' "$out" | sed -n 1p)"; fail=1 ;;
esac
if [ "$got" = 2 ]; then
  printf '✓ %-16s rc=2  **試験を 1 本も渡さないのは設定の事実。3（再試行してよい）ではない**\n' zero_tests
else
  printf '✗ %-16s rc=%s (期待 2)  3 にすると、毎 tick 全 root の npm ci を永久に繰り返す\n' zero_tests "$got"
  fail=1
fi
must "走っていない** (SKIPPED) 1"
check i_longname 1 "**名前欄が長い SKIPPED を取り落とさない**"           X=1
must ""
check c_partial  0 "理由を名指しすれば通る"                             MYQM_GATE_ALLOW="no merge to judge"
check c_partial  1 "**名指しが違えば通らない**"                          MYQM_GATE_ALLOW="別の理由"
check c_partial  1 "名指しが空なら通らない"                              MYQM_GATE_ALLOW=
check c_partial  0 "GATE_ALLOW_PARTIAL=1 なら丸ごと通る"                 GATE_ALLOW_PARTIAL=1

echo
if [ "$fail" -eq 0 ]; then
  echo "  判定: 18 本すべて期待どおり"
  exit 0
fi
echo "  判定: **gate.sh が噛んでいない。** 上の ✗ を直すまで入れ替えに使わないこと"
exit 1
