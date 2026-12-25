#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REAL="$HERE/../scripts/upstream-issues.sh"
[ -f "$REAL" ] || { echo "  ✗ upstream-issues.sh が無い: $REAL"; exit 2; }
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
mkdir -p "$T/bin"
cat > "$T/bin/gh" <<'GH'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$GH_LOG"
cat "$GH_REPLY"
GH
chmod +x "$T/bin/gh"
cp "$T/bin/gh" "$T/gh.orig"
cat > "$T/reply.json" <<'JSON'
[
 {"number":12,"title":"Token leaks into logs","state":"OPEN","createdAt":"2026-10-11T00:00:00Z","closedAt":null,"labels":[],"comments":[],"url":"u12"},
 {"number":7,"title":"Typo in docs","state":"CLOSED","createdAt":"2026-09-01T00:00:00Z","closedAt":"2026-10-11T03:00:00Z","labels":[{"name":"docs"}],"comments":[{"createdAt":"2026-09-02T00:00:00Z"},{"createdAt":"2026-10-12T00:00:00Z"}],"url":"u7"},
 {"number":9,"title":"Slow inbox","state":"OPEN","createdAt":"2026-09-01T00:00:00Z","closedAt":null,"labels":[{"name":"security"}],"comments":[],"url":"u9"}
]
JSON
fail=0
run() { env -i PATH="$T/bin:$PATH" HOME="$T" GH_LOG="$T/gh.log" GH_REPLY="$T/reply.json" MYQM_ISSUES_MARK="$T/mark" bash "$REAL" "$@" > "$T/out" 2> "$T/err"; }
expect() { if eval "$1"; then printf '  ✓ %s\n' "$2"; else printf '  ✗ %s\n' "$2"; sed 's/^/      /' "$T/out" "$T/err"; fail=1; fi; }
line() { awk -F'\t' -v n="$1" '$2 == n { print $1 "|" $3 "|" $4 "|" $5 }' "$T/out"; }

echo "upstream-issues.sh の対照"
run; rc=$?
expect '[ "$rc" = 2 ] && grep -qF "前に読んだ時点の印が無い" "$T/err"' "**印が無ければ rc=2 で止まる**（どこから読むかを黙って決めない）"
hint="$(sed -n "s/^        //p" "$T/err")"
env -i PATH="$PATH" sh -c "$hint" 2> /dev/null && [ -s "$T/mark" ] && grep -qE "^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9:]{8}Z$" "$T/mark"; rc=$?
rm -f "$T/mark"
expect '[ "$rc" = 0 ]' "**初めての案内の命令は、そのまま打てて印を作る**（BSD・GNU の date の違いに寄らない）"

echo 2026-10-10T00:00:00Z > "$T/mark"
run; rc=$?
expect '[ "$rc" = 0 ] && grep -qF -- "--search updated:>=2026-10-10T00:00:00Z" "$T/gh.log" && grep -qF -- "--state all" "$T/gh.log"' "前の印から後に変わった issue を、閉じたものも含めて引く"
expect '[ "$(cut -f2 "$T/out" | tr "\n" " ")" = "7 9 12 " ]' "番号の順に並べる"
expect '[ "$(line 12)" = "|OPEN|新しい|" ]' "新しい issue を新しいと言い、**題の語では安全の印を付けない**（題は読み手が読む）"
expect '[ "$(line 7)" = "|CLOSED|閉じた・コメント 1|docs" ]' "**印より前のコメントは数えない**。閉じたことも名指す"
expect '[ "$(line 9)" = "安全|OPEN|ほかの変化|security" ]' "ラベルでも安全の印を付け、名指せない変化も落とさない"
expect '[ "$(cat "$T/mark")" = 2026-10-10T00:00:00Z ] && grep -qF -- "--mark" "$T/err"' "**--mark が無ければ印を進めない**（読む前に進めない）"

run --mark; rc=$?
expect '[ "$rc" = 0 ] && [ "$(cat "$T/mark")" != 2026-10-10T00:00:00Z ] && grep -qE "^20[0-9]{2}-[0-9]{2}-[0-9]{2}T[0-9:]{8}Z$" "$T/mark"' "--mark で印を今に進める"

cat > "$T/bin/gh" <<'GH2'
#!/usr/bin/env bash
echo "A new release of gh is available" >&2
printf '[{"number":3,"title":"Two\\nlines\\tand a tab","state":"OPEN","createdAt":"2026-10-11T00:00:00Z","closedAt":null,"labels":[],"comments":[],"url":"u3"}]\n'
GH2
chmod +x "$T/bin/gh"
echo 2026-10-10T00:00:00Z > "$T/mark"
run; rc=$?
expect '[ "$rc" = 0 ] && [ "$(wc -l < "$T/out" | tr -d " ")" = 1 ] && [ "$(cut -f6 "$T/out")" = "Two lines and a tab" ]' "**gh の標準エラーの警告を一覧に混ぜず、題の改行とタブで 1 件を割らない**"
cp "$T/gh.orig" "$T/bin/gh"

node -e 'const r=[];for(let i=1;i<=500;i++)r.push({number:i,title:"t",state:"OPEN",createdAt:"2026-10-11T00:00:00Z",closedAt:null,labels:[],comments:[],url:"u"});console.log(JSON.stringify(r))' > "$T/reply.json"
echo 2026-10-10T00:00:00Z > "$T/mark"
run --mark; rc=$?
expect '[ "$rc" = 2 ] && [ "$(cat "$T/mark")" = 2026-10-10T00:00:00Z ] && grep -qF "上限 500 件に届いた" "$T/err" && grep -qF "updated:2026-10-10T00:00:00Z..<途中の時刻>" "$T/err"' "**一度に引ける上限に届いたら止め、印を進めない**（残りを黙って落とさない）"

printf '#!/usr/bin/env bash\necho "HTTP 401" >&2\nexit 1\n' > "$T/bin/gh"
echo 2026-10-10T00:00:00Z > "$T/mark"
run --mark; rc=$?
expect '[ "$rc" = 2 ] && [ "$(cat "$T/mark")" = 2026-10-10T00:00:00Z ]' "**一覧を取れなければ rc=2 で、印を進めない**"

echo
if [ "$fail" -eq 0 ]; then echo "  判定: 12 本すべて期待どおり"; exit 0; fi
echo "  判定: upstream-issues.sh が噛んでいない"
exit 1
