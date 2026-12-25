#!/usr/bin/env bash
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin" "$T/before" "$T/after" && cp "$HERE/../scripts/delta-bundle.sh" "$T/bin/"
git -C "$T/before" init -q && git -C "$T/before" -c user.name=t -c user.email=t@t commit -q --allow-empty -m base
B="$(git -C "$T/before" rev-parse HEAD)"
printf '[ "$MYQM_DIR $*" = "%s %s abc" ] || exit 2\nprintf "commit\\tabc\\tAdd a page\\nroute\\tGET /x\\tabc\\n"\n' "$T/after" "$B" > "$T/bin/upstream-changes.sh"
printf '[ "$*" = "%s %s" ] || exit 2\nprintf "%%b" "$OUT"; exit "$RC"\n' "$T/before" "$T/after" > "$T/bin/req-delta.sh"
fail=0; check() { if [ "$2" = "$3" ]; then printf '  ✓ %s\n' "$1"; else printf '  ✗ %s\n      期待: %s\n      実際: %s\n' "$1" "$3" "$2"; fail=1; fi; }
run() { OUT="$1" RC="$2" bash "$T/bin/delta-bundle.sh" "$T/before" "$T/after" "${3:-abc}" 2> /dev/null; }
out="$(run '✗ 新しい要件の穴 1 件\n\n-x\n  - y\n- 要件詳細の無い経路 GET /x\n' 1)"; check "2 つの道具に木と sha を渡し、- で始まる穴の行だけを足して rc=0" "$?|$out" "0|$(printf 'commit\tabc\tAdd a page\nroute\tGET /x\tabc\nreq-hole\t要件詳細の無い経路 GET /x')"
out="$(run '✓ 新しい要件の穴は無い\n' 0)"; check "穴が無ければ変化の行だけで rc=0" "$?|$out" "0|$(printf 'commit\tabc\tAdd a page\nroute\tGET /x\tabc')"
for rc in 2 3; do run '' "$rc" > /dev/null; check "req-delta.sh が rc=$rc なら rc=2" "$?" 2; done
run '' 0 xyz > /dev/null; check "upstream-changes.sh が使えなければ rc=2" "$?" 2
bash "$T/bin/delta-bundle.sh" "$T/before" "$T/after" > /dev/null 2>&1; check "引数が足りなければ rc=2" "$?" 2
[ "$fail" = 0 ] && { echo "  判定: 6 本すべて期待どおり"; exit 0; }
echo "  判定: **delta-bundle.sh が束を取り違えている。** 上の ✗ を直すまで取り込みの束に使わないこと"; exit 1
