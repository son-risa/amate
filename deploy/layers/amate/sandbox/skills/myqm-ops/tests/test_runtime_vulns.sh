#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REAL="$HERE/../scripts/runtime-vulns.sh"
[ -f "$REAL" ] || { echo "  ✗ runtime-vulns.sh が無い: $REAL"; exit 2; }
T="$(cd "$(mktemp -d)" && pwd -P)"; trap 'rm -rf "$T"' EXIT
C="$T/Cellar"
mkdir -p "$T/bin" "$T/info" "$T/proc" "$T/sys" "$T/projects/amate" "$T/projects/amate-sync"

cat > "$T/bin/brew" <<'BREW'
#!/usr/bin/env bash
printf '%s\n' "$*" >> "$FAKE/brew.log"
case "$1" in
  update) [ ! -f "$FAKE/update-fails" ] || { echo "fatal: could not fetch" >&2; exit 1; } ;;
  info) f="$FAKE/info/${@: -1}"; [ -f "$f" ] || { echo "Error: No available formula" >&2; exit 1; }; cat "$f" ;;
  *) exit 1 ;;
esac
BREW
cat > "$T/bin/pgrep" <<'PGREP'
#!/usr/bin/env bash
[ "$1" = -f ] && [ "$#" = 2 ] || exit 1
[ ! -f "$FAKE/pgrep-fails" ] || { echo "pgrep: cannot list" >&2; exit 3; }
for f in "$FAKE"/proc/*; do grep -Eq -- "$2" <<< "$(sed -n 3p "$f")" && basename "$f"; done | grep .
PGREP
cat > "$T/bin/launchctl" <<'LAUNCHCTL'
#!/usr/bin/env bash
[ "$1" = print ] || exit 1
[ ! -f "$FAKE/launchctl-fails" ] || { echo "launchctl: denied" >&2; exit 1; }
if [ "$2" = system ]; then
  printf 'system = {\n'
  [ -f "$FAKE/no-services" ] || printf '\tservices = {\n\t\tPID\tSTATUS\tLABEL\n'
  for f in "$FAKE"/sys/*; do [ -f "$f" ] && [ ! -f "$FAKE/no-services" ] && printf '\t\t%8s\t   -\t%s\n' "$(sed -n 1p "$f")" "$(basename "$f")"; done
  [ -f "$FAKE/no-services" ] || printf '\t}\n'
  printf '\tdisabled services = {\n\t\t"homebrew.mxcl.tailscale" => enabled\n\t}\n}\n'
  exit 0
fi
f="$FAKE/sys/${2#system/}"
[ -f "$f" ] && [ ! -f "$FAKE/service-fails" ] || { echo "Could not find service in domain for system" >&2; exit 113; }
printf '%s = {\n\tpath = /Library/LaunchDaemons/x.plist\n\tprogram = %s\n}\n' "${2#system/}" "$(sed -n 2p "$f")"
LAUNCHCTL
cat > "$T/bin/lsof" <<'LSOF'
#!/usr/bin/env bash
if [ "$*" = "-d txt -Fpn" ]; then
  [ ! -f "$FAKE/txt-fails" ] || { echo "lsof: kernel said no" >&2; exit 1; }
  for f in "$FAKE"/proc/*; do
    [ -f "$f" ] && [ "$(sed -n 4p "$f")" != hidden ] && printf 'p%s\nftxt\nn%s\nftxt\nn/usr/lib/dyld\n%s' "$(basename "$f")" "$(sed -n 2p "$f")" "$(sed -n '5,$p' "$f" | awk '{ print "ftxt"; print "n" $0 }')"
  done
  exit 0
fi
[ "$1 $2 $4 $5 $6" = "-a -p -d cwd -Fn" ] || exit 1
[ ! -f "$FAKE/cwd-fails" ] || { echo "lsof: no permission for pid $3" >&2; exit 1; }
[ ! -f "$FAKE/cwd-quiet-fails" ] || exit 1
printf 'p%s\nfcwd\nn%s\n' "$3" "$(sed -n 1p "$FAKE/proc/$3")"
LSOF
chmod +x "$T/bin/"*

bin() {
  mkdir -p "$(dirname "$1")"
  printf '#!/usr/bin/env bash\n[ ! -f "$FAKE/node-fails" ] || { echo "dyld: missing" >&2; exit 1; }\n[ "$*" = "--version" ] && cat "$FAKE/node-v"\n' > "$1"
  chmod +x "$1"
}
formula() {
  printf '{"formulae":[{"name":"%s","versions":{"stable":%s},"revision":%s}]}\n' "$1" "$2" "${3:-0}" > "$T/info/$1"
}
proc() { printf '/\n%s\nserver\n%s\n' "$2" "${3:-}" > "$T/proc/$1"; }
core() { bin "$3"; printf '%s\n%s\nnode --env-file-if-exists=x.cfg src/index.ts\n\n' "$2" "$3" > "$T/proc/$1"; }
fresh_world() {
  rm -f "$T/brew.log" "$T"/*-fails "$T/no-services" "$T/proc/"* "$T/sys/"* "$T/projects/amate-sync/.node-version"
  proc 1021 "$C/postgresql@17/17.12/bin/postgres"
  proc 1022 "$C/postgresql@17/17.12/bin/postgres"
  proc 1033 "$C/nginx/1.29.8/bin/nginx"
  proc 1044 "$C/cloudflared/2026.11.1/bin/cloudflared"
  proc 1055 /usr/sbin/sshd
  proc 1066 /usr/sbin/cron hidden
  core 4242 "$T/projects/amate" "$C/node@24/24.22.1/bin/node"
  echo v24.22.1 > "$T/node-v"
  echo 24.22.1 > "$T/projects/amate/.node-version"
  formula postgresql@17 '"17.12"'
  formula node@24 '"24.22.1"'
  formula node '"26.13.1"' 2
  formula nginx '"1.29.8"'
  formula cloudflared '"2026.11.1"'
  printf '1066\n/usr/sbin/cron\n' > "$T/sys/com.vix.cron"
  printf '0\n%s\n' "$C/tailscale/1.90.0/bin/tailscaled" > "$T/sys/homebrew.mxcl.tailscale"
}

fail=0
passed=0
run() { env -i PATH="$T/bin:$PATH" HOME="$T" FAKE="$T" bash "$REAL" > "$T/out" 2> "$T/err"; }
expect() { if eval "$1"; then printf '  ✓ %s\n' "$2"; passed=$((passed + 1)); else printf '  ✗ %s\n' "$2"; sed 's/^/      /' "$T/out" "$T/err"; fail=1; fi; }
has() { grep -qxF -- "$1" "$T/out"; }

echo "runtime-vulns.sh の対照"
fresh_world
run; rc=$?
expect '[ "$rc" = 0 ] && has "✓ postgresql@17 17.12（brew の stable、pid 1021,1022）" && has "✓ nginx 1.29.8（brew の stable、pid 1033）" && has "✓ node@24 24.22.1（brew の stable、pid 4242）" && has "✓ core の node が .node-version と同じ: 24.22.1（core pid 4242）" && ! grep -q "^✗" "$T/out"' "**全部が新しければ rc=0 で、見張りの外の古いものは並べない**"
expect '[ "$(head -1 "$T/brew.log")" = update ]' "**最初に brew update を打つ**"
expect '[ "$(grep -c "^info --json=v2 " "$T/brew.log")" = 4 ] && has "✓ cloudflared 2026.11.1（brew の stable、pid 1044）" && ! grep -qF sshd "$T/out"' "**brew の Cellar から動いている過程の formula を全部見て、Cellar の外の過程は数えない**"

fresh_world
core 5151 "$T/projects/amate-sync" "$C/node/26.13.1_2/bin/node"
echo 24.22.1 > "$T/projects/amate-sync/.node-version"
formula node '"26.13.2"'
run; rc=$?
expect '[ "$rc" = 1 ] && has "✗ brew の stable と違う: node 26.13.1_2 → 26.13.2（動いている pid 5151）" && has "✓ core の node が .node-version と同じ: 24.22.1（core pid 5151）" && has "✓ core の node が .node-version と同じ: 24.22.1（core pid 4242）"' "**どの木で動く src/index.ts も core とみなし、その木の .node-version と比べ、その node の古さも見る**"

fresh_world
proc 1021 "$C/postgresql@17/17.11/bin/postgres"
run; rc=$?
expect '[ "$rc" = 1 ] && has "✗ brew の stable と違う: postgresql@17 17.11 → 17.12（動いている pid 1021）" && has "✓ postgresql@17 17.12（brew の stable、pid 1022）"' "**動いている過程の版で比べ、新しい版が入っていても古い過程が動いていれば ✗ と rc=1**"

fresh_world
formula nginx '"1.29.9"'
run; rc=$?
expect '[ "$rc" = 1 ] && has "✗ brew の stable と違う: nginx 1.29.8 → 1.29.9（動いている pid 1033）" && [ "$(grep -c nginx "$T/out")" = 1 ]' "**名指していない formula の過程も、brew の stable と違えば ✗ を 1 行だけ出す**"

fresh_world
core 4242 "$T/projects/amate" "$C/node/26.13.1_2/bin/node"
echo v26.13.1 > "$T/node-v"
run; rc=$?
expect '[ "$rc" = 1 ] && has "✗ 版がずれている: node 26.13.1（core pid 4242、$C/node/26.13.1_2/bin/node）、.node-version は 24.22.1" && has "✓ node 26.13.1_2（brew の stable、pid 4242）"' "**core の node が .node-version と違えば、版がずれていると言い、その node が来た formula と比べる**"

fresh_world
core 4242 "$T/projects/amate" "$C/node@24/24.9.0/bin/node"
echo v24.9.0 > "$T/node-v"
run; rc=$?
expect '[ "$rc" = 1 ] && has "✗ brew の stable と違う: node@24 24.9.0 → 24.22.1（動いている pid 4242）"' "**同じ major でも brew の stable と違えば ✗**"

fresh_world
formula nginx null
run; rc=$?
expect '[ "$rc" = 2 ] && grep -q "^✗ 測れない: nginx の brew の stable（.*brew が nginx の stable を答えない" "$T/out" && ! grep -qF "✓ nginx" "$T/out"' "**brew が stable を答えなければ rc=2 で、✓ にしない**"

fresh_world
rm "$T/info/nginx"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: nginx の brew の stable（Error: No available formula）" && has "✓ cloudflared 2026.11.1（brew の stable、pid 1044）" && [ "$(grep -c nginx "$T/out")" = 1 ]' "**brew info が失敗すれば rc=2 で brew の言葉だけを添え、残りの formula は見る**"

fresh_world
touch "$T/cwd-fails"
run; rc=$?
expect '[ "$rc" = 2 ] && grep -q "^✗ 測れない: pid 4242 の作業 dir（lsof が答えない: lsof: no permission for pid 4242）" "$T/out"' "**core の候補の作業 dir が読めなければ rc=2 で、黙って外さない**"

fresh_world
touch "$T/cwd-quiet-fails"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: pid 4242 の作業 dir（lsof が答えない: stderr なし）"' "**道具が理由を言わずに失敗しても、空の括弧でなく stderr なしと言う**"

fresh_world
printf '#!/usr/bin/env bash\necho "VIM - Vi IMproved 9.1"\n' > "$T/bin/vim" && chmod +x "$T/bin/vim"
printf '%s\n%s\nvim src/index.ts\n\n' "$T/projects/amate" "$T/bin/vim" > "$T/proc/6161"
run; rc=$?
expect '[ "$rc" = 0 ] && ! grep -qF "6161" "$T/out"' "**src/index.ts を引数に持っていても node でない過程は core とみなさない**"

fresh_world
printf '%s\n%s\nbash -c : /tmp/x/node src/index.ts\n\n' "$T/projects/amate" /bin/bash > "$T/proc/6262"
run; rc=$?
expect '[ "$rc" = 0 ] && ! grep -qF "6262" "$T/out"' "**argv の途中に /node src/index.ts を持つ node でない過程は core とみなさない**"

fresh_world
printf '%s\n%s\nnode src/index.ts --x\n\n' "$T/projects/amate" "$C/node@24/24.22.1/bin/node" > "$T/proc/6300"
run; rc=$?
expect '[ "$rc" = 0 ] && ! grep -qF "core pid 6300" "$T/out"' "**src/index.ts の後ろに引数が続く node は core とみなさない**"

fresh_world
printf '%s\n%s\nmynode src/index.ts\n\n' "$T/projects/amate" "$C/node@24/24.22.1/bin/node" > "$T/proc/6400"
run; rc=$?
expect '[ "$rc" = 0 ] && ! grep -qF "core pid 6400" "$T/out"' "**名が node で終わるだけの別の実行 file は core とみなさない**"

fresh_world
rm "$T/proc/4242"
printf '%s\n%s\nnode tools/x.ts src/index.ts\n\n' "$T/projects/amate" "$C/node@24/24.22.1/bin/node" > "$T/proc/6000"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: Node の動いている版（core の過程が無い: node [オプション] src/index.ts で動く過程）" && ! grep -qF "core pid 6000" "$T/out"' "**core が居ず、src/index.ts を引数に持つだけの node が居れば、core とみなさず rc=2**"

fresh_world
printf '%s\n%s\nnode --max-old-space-size=512 %s/src/index.ts\n\n' "$T/projects/amate" "$C/node@24/24.22.1/bin/node" "$T/projects/amate-sync" > "$T/proc/6100"
run; rc=$?
expect '[ "$rc" = 0 ] && ! grep -qF "core pid 6100" "$T/out"' "**作業 dir でない木の src/index.ts を走らせる node は、core とみなさない**"

fresh_world
: > "$T/node-v"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: core（pid 4242）の node の版（$C/node@24/24.22.1/bin/node --version が版を答えない: ）" && ! grep -qF "版がずれている" "$T/out"' "**core の node の --version が版を答えなければ、ずれと言わず rc=2**"

fresh_world
printf '%s\n%s\nnode src/index.ts\nhidden\n' "$T/projects/amate" "$C/node@24/24.22.1/bin/node" > "$T/proc/6363"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: core（pid 6363）の実行 file（lsof が答えない）"' "**lsof が実行 file を見せない core は外さず rc=2 で、測れなかったと言う**"

fresh_world
printf '1077\n\n' > "$T/sys/com.example.empty"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: pid 1077（root の launchd の com.example.empty）の実行 file（launchctl print に program が無い）"' "**root の service の program が空なら rc=2 で、program が無いと言う**"

fresh_world
formula nginx '"1.29.9"'
rm -f "$T/info/cloudflared"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ brew の stable と違う: nginx 1.29.8 → 1.29.9（動いている pid 1033）" && grep -qF "✗ 測れない: cloudflared の brew の stable" "$T/out"' "**違うものと測れないものが両方あれば rc=2 で、違うものも名指す**"

fresh_world
rm "$T/proc/4242"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: Node の動いている版（core の過程が無い: node [オプション] src/index.ts で動く過程）" && ! grep -qF "✓ core の node" "$T/out"' "**core の過程が無ければ rc=2 で、Node を測れなかったと言う**"

fresh_world
core 4242 "$T/projects/amate-sync" "$C/node@24/24.22.1/bin/node"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: core（pid 4242）の Node の版（.node-version が読めない: $T/projects/amate-sync/.node-version）" && ! grep -qF "✓ core の node" "$T/out"' "**core の木に .node-version が無ければ rc=2 で、その道を言う**"

fresh_world
core 4242 "$T/projects/amate" "$T/nvm/24.22.1/bin/node"
run; rc=$?
expect '[ "$rc" = 0 ] && has "✓ core の node が .node-version と同じ: 24.22.1（core pid 4242）" && ! grep -qF "node@24" "$T/out"' "**Cellar の外の node で動く core は、.node-version とだけ比べる**"

fresh_world
core 5151 "$T/projects/amate-sync" "$C/node/26.13.1_1/bin/node"
echo 24.22.1 > "$T/projects/amate-sync/.node-version"
run; rc=$?
expect '[ "$rc" = 1 ] && has "✗ brew の stable と違う: node 26.13.1_1 → 26.13.1_2（動いている pid 5151）"' "**同じ版でも formula の revision が古ければ ✗**"

fresh_world
proc 1077 "$C/cloudflared/2026.9.3/bin/cloudflared" hidden
mkdir -p "$C/cloudflared/2026.9.3/bin" "$T/opt"
touch "$C/cloudflared/2026.9.3/bin/cloudflared"
ln -sfn "$C/cloudflared/2026.9.3" "$T/opt/cloudflared"
printf '1077\n%s\n' "$T/opt/cloudflared/bin/cloudflared" > "$T/sys/com.cloudflare.cloudflared"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: pid 1077（root の launchd の com.cloudflare.cloudflared、$C/cloudflared/2026.9.3/bin/cloudflared）の実行 file と library の版（lsof はこの利用者の過程しか見せない。sudo lsof -a -p 1077 -d txt -Fn で見る）" && ! grep -qF 1066 "$T/out" && ! grep -qF tailscale "$T/out"' "**root の launchd で動く過程は、label の形を問わず program の実体が Cellar なら rc=2 で名指し、Cellar の外の過程と止まっている service は問わない**"

fresh_world
printf '%s\n%s\n' "$C/openssl@4/4.0.1/lib/libssl.4.dylib" "$C/openssl@4/4.0.1/lib/libcrypto.4.dylib" >> "$T/proc/1033"
formula openssl@4 '"4.0.2"'
run; rc=$?
expect '[ "$rc" = 1 ] && has "✗ brew の stable と違う: openssl@4 4.0.1 → 4.0.2（動いている pid 1033）"' "**動いている過程が読み込んだ library も、来た formula の stable と比べる**"

fresh_world
core 4242 "$T/projects/amate" "$T/nvm/24.9.0/bin/node"
echo v24.9.0 > "$T/node-v"
run; rc=$?
expect '[ "$rc" = 1 ] && has "✗ 版がずれている: node 24.9.0（core pid 4242、$T/nvm/24.9.0/bin/node）、.node-version は 24.22.1"' "**Cellar の外の core の node も、.node-version と違えば ✗**"

fresh_world
proc 1088 "$C/jpeg/9f/bin/cjpeg"
proc 1099 "$C/libressl/3.0.0a/bin/openssl"
formula jpeg '"9g"'
formula libressl '"3.0.0"'
run; rc=$?
expect '[ "$rc" = 1 ] && has "✗ brew の stable と違う: jpeg 9f → 9g（動いている pid 1088）" && has "✗ brew の stable と違う: libressl 3.0.0a → 3.0.0（動いている pid 1099）"' "**版は英字まで含めて brew の stable と突き合わせ、違えば上でも下でも ✗**"

fresh_world
touch "$T/launchctl-fails"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: root の launchd が動かす過程（launchctl print system が失敗: launchctl: denied）"' "**launchctl が system の service を答えなければ rc=2**"

fresh_world
touch "$T/no-services"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: root の launchd が動かす過程（launchctl print system に services の欄が無い）"' "**launchctl の答えに services の欄が無ければ、0 件と読まず rc=2**"

fresh_world
touch "$T/service-fails"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: pid 1066（root の launchd の com.vix.cron）の実行 file（launchctl print が失敗: Could not find service in domain for system）"' "**root の service の program が引けなければ rc=2**"

fresh_world
touch "$T/txt-fails"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: 動いている過程の実行 file（lsof が失敗: lsof: kernel said no）"' "**lsof が実行 file を答えなければ rc=2 で、lsof の言葉を添える**"

fresh_world
touch "$T/node-fails"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: core（pid 4242）の node の版（$C/node@24/24.22.1/bin/node --version が失敗: dyld: missing）"' "**core の node が版を答えなければ rc=2 で、その言葉を添える**"

fresh_world
touch "$T/pgrep-fails"
run; rc=$?
expect '[ "$rc" = 2 ] && has "✗ 測れない: core の候補の過程（pgrep が失敗: pgrep: cannot list）"' "**pgrep が失敗すれば、過程が無いのと分けて rc=2**"

fresh_world
echo "{not json" > "$T/info/nginx"
run; rc=$?
expect '[ "$rc" = 2 ] && grep -q "^✗ 測れない: nginx の brew の stable（.*JSON" "$T/out" && ! grep -qF "✓ nginx" "$T/out"' "**brew info の答えが JSON でなければ rc=2**"

fresh_world
rm -f "$T/proc/"*
run; rc=$?
expect '[ "$rc" = 2 ] && grep -q "^✗ 測れない: brew の formula から動いている過程" "$T/out"' "**brew の formula から動いている過程が 1 つも無ければ rc=2**"

fresh_world
touch "$T/update-fails"
run; rc=$?
expect '[ "$rc" = 2 ] && grep -q "^✗ 測れない: brew の知る新しい版（brew update が失敗: fatal: could not fetch）" "$T/out"' "**brew update が失敗すれば rc=2 で、そう言う**"

echo
if [ "$fail" -eq 0 ]; then echo "  判定: ${passed} 本すべて期待どおり"; exit 0; fi
echo "  判定: runtime-vulns.sh が噛んでいない"
exit 1
