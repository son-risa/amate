#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
TOOL="$HERE/../scripts/req-delta.sh"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
tree() {
  mkdir -p "$T/$1/deploy/layers/amate/six-lists/links" "$T/$1/.generated/req-tools"
  printf '{"holes":{"rows":[{"name":"画面","without":%s}],"routesWithoutRow":[],"routesWithoutPromise":%s,"nfWithoutVerify":[],"nfManualOnly":[]}}\n' "$2" "$3" > "$T/$1/holes.json"
  printf 'process.stdout.write(require("node:fs").readFileSync("holes.json", "utf8"));\n' > "$T/$1/.generated/req-tools/links.ts"
  printf '{"words":{"promise":"要件詳細","nonfunctional":"非機能"}}\n' > "$T/$1/deploy/layers/amate/six-lists/links/links.json"
  : > "$T/$1/deploy/layers/amate/six-lists/links/build.ts"
}
tree before '["B-1"]' '[{"route":"GET /a","rows":["A-1"]}]'
tree after '["B-1","B-2"]' '[{"route":"GET /a","rows":["A-1"]},{"route":"GET /b","rows":["A-2"]}]'
tree same '["B-1"]' '[{"route":"GET /a","rows":["A-1"]}]'
tree stale '["B-1"]' '[{"route":"GET /a","rows":["A-1"]}]'
tree broken '[]' '[]'; printf '{"holes":{"rows":[]}}\n' > "$T/broken/holes.json"
printf 'require("node:fs").copyFileSync("%s", "holes.json");\n' "$T/after/holes.json" > "$T/stale/deploy/layers/amate/six-lists/links/build.ts"

fail=0
check() {
  if [ "$2" = "$3" ]; then printf '  ✓ %s\n' "$1"; else printf '  ✗ %s\n      期待: %s\n      実際: %s\n' "$1" "$3" "$2"; fail=1; fi
}
echo "req-delta.sh の陰性対照"
out="$(bash "$TOOL" "$T/before" "$T/after")"; rc=$?
check "増えた穴があれば rc=1" "$rc" 1
check "増えた穴だけを出し、前からある穴は出さない" "$(tail -n +2 <<< "$out")" "$(printf -- '- 画面 の要件詳細の無い行 B-2\n- 要件詳細の無い経路 GET /b')"
bash "$TOOL" "$T/before" "$T/same" > /dev/null; check "増えていなければ rc=0" "$?" 0
bash "$TOOL" "$T/before" "$T/missing" 2> /dev/null; check "木が無ければ rc=2" "$?" 2
bash "$TOOL" "$T/before" "$T/stale" > /dev/null; check "後の木の結びを作り直してから数える" "$?" 1
bash "$TOOL" "$T/before" "$T/broken" > /dev/null 2>&1; check "数え損ねたら穴ありの rc=1 でなく rc=2" "$?" 2
echo
if [ "$fail" = 0 ]; then
  echo "  判定: 6 本すべて期待どおり"
  exit 0
fi
echo "  判定: **req-delta.sh が増えた穴を取り違えている。** 上の ✗ を直すまで取り込みの段 6 に使わないこと"
exit 1
