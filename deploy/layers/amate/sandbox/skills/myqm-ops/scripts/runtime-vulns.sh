#!/usr/bin/env bash
set -uo pipefail

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
ERR="$WORK/err"
STALE=0
UNMEASURED=0

stale() { printf '✗ %s\n' "$1"; STALE=1; }
fresh() { printf '✓ %s\n' "$1"; }
unmeasured() { printf '✗ 測れない: %s\n' "$1"; UNMEASURED=1; }
why() {
  local w
  w="$(tr '\n' ' ' < "$ERR" | sed 's/ *$//')"
  printf '%s' "${w:-stderr なし}"
}

stable() {
  local j
  j="$(brew info --json=v2 "$1" < /dev/null 2> "$ERR")" || return 1
  printf '%s' "$j" | node -e '
    try {
      const f = JSON.parse(require("node:fs").readFileSync(0, "utf8")).formulae[0];
      if (!f?.versions?.stable) throw new Error(`brew が ${process.argv[1]} の stable を答えない`);
      console.log(f.revision ? `${f.versions.stable}_${f.revision}` : f.versions.stable);
    } catch (e) {
      console.error(e.message);
      process.exit(1);
    }
  ' "$1" 2> "$ERR"
}

if ! brew update > /dev/null 2> "$ERR" < /dev/null; then
  unmeasured "brew の知る新しい版（brew update が失敗: $(why)）"
fi

if ! lsof -d txt -Fpn > "$WORK/txt" 2> "$ERR"; then
  unmeasured "動いている過程の実行 file（lsof が失敗: $(why)）"
fi
awk '/^p/ { pid = substr($0, 2) } /^f/ { fd = $0 } /^n/ && fd == "ftxt" { print pid " " substr($0, 2) }' "$WORK/txt" > "$WORK/loaded"
awk '!($1 in seen) { seen[$1] = 1; print }' "$WORK/loaded" > "$WORK/exe"
sed -n 's|^\([0-9]*\) .*/Cellar/\([^/]*\)/\([^/]*\)/.*|\2 \3 \1|p' "$WORK/loaded" |
  awk '!seen[$0]++ { k = $1 " " $2; pids[k] = pids[k] (pids[k] == "" ? "" : ",") $3 } END { for (k in pids) print k, pids[k] }' |
  sort > "$WORK/running"

if ! launchctl print system > "$WORK/system" 2> "$ERR"; then
  unmeasured "root の launchd が動かす過程（launchctl print system が失敗: $(why)）"
elif ! grep -q '^	services = {' "$WORK/system"; then
  unmeasured "root の launchd が動かす過程（launchctl print system に services の欄が無い）"
else
  sed -n '/^	services = {/,/^	}/p' "$WORK/system" | awk '$1 ~ /^[0-9]+$/ && $1 != 0 { print $1, $NF }' > "$WORK/root-services"
  while read -r pid label; do
    if ! launchctl print "system/$label" > "$WORK/service" 2> "$ERR" < /dev/null; then
      unmeasured "pid ${pid}（root の launchd の ${label}）の実行 file（launchctl print が失敗: $(why)）"
      continue
    fi
    prog="$(awk '/^\tprogram = / { print substr($0, index($0, "= ") + 2); exit }' "$WORK/service")"
    if [ -z "$prog" ]; then
      unmeasured "pid ${pid}（root の launchd の ${label}）の実行 file（launchctl print に program が無い）"
      continue
    fi
    real="$(readlink -f "$prog" 2> /dev/null || printf '%s' "$prog")"
    case "$real" in
      */Cellar/*) unmeasured "pid ${pid}（root の launchd の ${label}、${real}）の実行 file と library の版（lsof はこの利用者の過程しか見せない。sudo lsof -a -p ${pid} -d txt -Fn で見る）" ;;
    esac
  done < "$WORK/root-services"
fi
if [ ! -s "$WORK/running" ]; then
  unmeasured "brew の formula から動いている過程（lsof の実行 file に Cellar が無い）"
fi
while read -r f v pids; do
  if ! s="$(stable "$f")"; then
    unmeasured "$f の brew の stable（$(why)）"
    continue
  fi
  if [ "$v" != "$s" ]; then
    stale "brew の stable と違う: $f $v → ${s}（動いている pid ${pids}）"
  else
    fresh "$f ${v}（brew の stable、pid ${pids}）"
  fi
done < "$WORK/running"

cores=0
pids="$(pgrep -f '^([^ ]*/)?node( -[^ ]+)* src/index\.ts$' 2> "$ERR")"
[ $? -gt 1 ] && unmeasured "core の候補の過程（pgrep が失敗: $(why)）"
for pid in $pids; do
  bin="$(awk -v p="$pid" '$1 == p { print substr($0, length(p) + 2) }' "$WORK/exe")"
  if [ -z "$bin" ]; then
    unmeasured "core（pid ${pid}）の実行 file（lsof が答えない）"
    continue
  fi
  if ! cwd="$(lsof -a -p "$pid" -d cwd -Fn 2> "$ERR" | sed -n 's/^n//p')" || [ -z "$cwd" ]; then
    unmeasured "pid $pid の作業 dir（lsof が答えない: $(why)）"
    continue
  fi
  cores=1
  nv=""
  [ -s "$cwd/.node-version" ] && nv="$(tr -d '[:space:]' < "$cwd/.node-version")"
  nv="${nv#v}"
  if [ -z "$nv" ]; then
    unmeasured "core（pid ${pid}）の Node の版（.node-version が読めない: $cwd/.node-version）"
  elif ! v="$("$bin" --version < /dev/null 2> "$ERR")"; then
    unmeasured "core（pid ${pid}）の node の版（${bin} --version が失敗: $(why)）"
  elif [ "${v#v}" = "$v" ]; then
    unmeasured "core（pid ${pid}）の node の版（${bin} --version が版を答えない: ${v}）"
  elif [ "${v#v}" != "$nv" ]; then
    stale "版がずれている: node ${v#v}（core pid ${pid}、${bin}）、.node-version は $nv"
  else
    fresh "core の node が .node-version と同じ: ${v#v}（core pid ${pid}）"
  fi
done
if [ "$cores" = 0 ]; then
  unmeasured "Node の動いている版（core の過程が無い: node [オプション] src/index.ts で動く過程）"
fi

if [ "$UNMEASURED" = 1 ]; then
  printf '  → 測れないものがある。測れないものを ✓ とみなさない。直して打ち直す\n' >&2
  exit 2
fi
if [ "$STALE" = 1 ]; then
  printf '  → 当てるかは利用者が決める（当てた formula の過程を起こし直す）。この道具は当てない\n' >&2
  exit 1
fi
exit 0
