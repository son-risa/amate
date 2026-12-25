#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TOOL="$HERE/../scripts/upstream-changes.sh"
[ -f "$TOOL" ] || { echo "  ✗ upstream-changes.sh が無い: $TOOL"; exit 2; }

T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
g() { git -C "$T" -c user.name=t -c user.email= -c commit.gpgsign=false "$@"; }
g init -q
mkdir -p "$T/src/api/routes" "$T/plugins/web/server" "$T/plugins/admin/src"
printf 'export const r = [{ method: "GET", path: "/v1/old" }];\n' > "$T/src/api/routes/r.ts"
printf 'const a = 1;\n' > "$T/plugins/web/server/index.ts"
printf 'const b = 1;\n' > "$T/plugins/admin/src/index.ts"
g add -A; g commit -q -m base
BASE="$(g rev-parse HEAD)"

printf 'export const r = [{ method: "GET", path: "/v1/old" }, { method: "POST", path: "/v1/one-line" }];\n' > "$T/src/api/routes/r.ts"
g add -A; g commit -q -m one-line
ONE="$(g rev-parse HEAD)"
printf 'const a = [\n  {\n    method: "PUT",\n    path: "/api/multi-line",\n  },\n];\n' > "$T/plugins/web/server/index.ts"
g add -A; g commit -q -m multi-line
MULTI="$(g rev-parse HEAD)"
printf 'if (pathname === "/api/by-pathname") {}\n' > "$T/plugins/admin/src/index.ts"
printf 'export const v = 1;\n' > "$T/plugins/admin/src/view.ts"
g add -A; g commit -q -m pathname
PATHN="$(g rev-parse HEAD)"

out="$(MYQM_DIR="$T" bash "$TOOL" "$BASE" HEAD 2>&1)"; rc=$?

fail=0
check() {
  local name="$1" why="$2" want="$3"
  if grep -qxF -- "$want" <<< "$out"; then printf '  ✓ %-12s %s\n' "$name" "$why"
  else printf '  ✗ %-12s %s\n      期待: %s\n' "$name" "$why" "$want"; fail=1; fi
}

echo "upstream-changes.sh の陰性対照（feature_list_unsupported_or_missing）"
echo
[ "$rc" = 0 ] && printf '  ✓ %-12s %s\n' rc "rc=0 で終わる" || { printf '  ✗ %-12s rc=%s\n' rc "$rc"; fail=1; }
check one_line   "1 行の経路を、それを足した commit つきで拾う"                   "$(printf 'route\tPOST /v1/one-line\t%s' "$ONE")"
check multi_line "**method と path が別の行に分かれた経路を、server/ の中でも拾う**" "$(printf 'route\tPUT /api/multi-line\t%s' "$MULTI")"
check pathname   "**pathname === の形の経路を拾う**"                               "$(printf 'route\tANY /api/by-pathname\t%s' "$PATHN")"
check surface    "範囲で足された画面の file を、足した commit つきで拾う"          "$(printf 'surface\tplugins/admin/src/view.ts\t%s' "$PATHN")"
if grep -q '/v1/old' <<< "$out"; then printf '  ✗ %-12s 範囲の前から在る経路を新しいと読んだ\n' old; fail=1
else printf '  ✓ %-12s 範囲の前から在る経路は拾わない\n' old; fi
n="$(printf '%s\n' "$out" | grep -c '^commit' || true)"
[ "$n" = 3 ] && printf '  ✓ %-12s 範囲の commit をちょうど 3 本\n' commits || { printf '  ✗ %-12s commit が %s 本（期待 3）\n' commits "$n"; fail=1; }

echo
if [ "$fail" -eq 0 ]; then
  echo "  判定: 7 本すべて期待どおり"
  exit 0
fi
echo "  判定: **upstream-changes.sh が拾い漏らしている。** 上の ✗ を直すまで機能一覧の土台に使わないこと"
exit 1
