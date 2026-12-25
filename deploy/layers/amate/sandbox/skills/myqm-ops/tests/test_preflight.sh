#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
REAL="$HERE/../scripts/preflight.sh"
[ -f "$REAL" ] || { echo "  ✗ preflight.sh が無い: $REAL"; exit 2; }

T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT

mkdir -p "$T/skill/scripts" "$T/bin"
cp "$REAL" "$HERE/../scripts/worktree.sh" "$T/skill/scripts/"
for s in sync.sh gate.sh canary.sh; do printf '#!/usr/bin/env bash\n' > "$T/skill/scripts/$s"; done
printf '#!/usr/bin/env bash\necho "newtool 2.3.1"\n' > "$T/bin/newtool"
printf '#!/usr/bin/env bash\necho "oldtool 1.0.0"\n' > "$T/bin/oldtool"
chmod +x "$T/bin/newtool" "$T/bin/oldtool"

runtime() {
  cat > "$T/skill/runtime.json" <<JSON
{
  "node": ">=1",
  "places": {
    "sandbox": {
      "_for": "試験",
      "requires": { $1 },
      "optional": { $2 }
    }
  }
}
JSON
}

fail=0
run() { env -i PATH="${PREPATH:+$PREPATH:}$T/bin:$PATH" HOME="$HOME" MYQM_PLACE="${PLACE:-sandbox}" bash "$T/skill/scripts/preflight.sh" > "$T/out" 2>&1; }
check() {
  local want="$1" needle="$2" why="$3" got
  run; got=$?
  if [ "$got" != "$want" ]; then
    printf '  ✗ rc=%s (期待 %s)  %s\n' "$got" "$want" "$why"; sed 's/^/      /' "$T/out"; fail=1; return
  fi
  if [ -n "$needle" ] && ! grep -qF -- "$needle" "$T/out"; then
    printf '  ✗ rc=%s だが出力に「%s」が無い  %s\n' "$got" "$needle" "$why"; sed 's/^/      /' "$T/out"; fail=1; return
  fi
  printf '  ✓ rc=%s  %s\n' "$got" "$why"
}

echo "preflight.sh の対照"
echo

runtime '"newtool": ">=2.0"' '"oldtool": ">=0.5"'
check 0 "判定: 合格 (sandbox で走れる)" "要求を全部満たせば合格"

runtime '"newtool": ">=3.0"' ''
check 1 "newtool >=3.0 が要る (いま 2.3.1)" "**版が下限に届かなければ不合格**（在るだけで合格にしない）"

runtime '"absenttool": ">=1.0"' ''
check 1 "absenttool が無い" "要る道具が無ければ不合格"

runtime '"newtool": ">=2.0"' '"absenttool": ">=1.0"'
check 0 "absenttool (任意)" "任意の道具が無くても合格（そう名指しする）"

runtime '"newtool": ">=2.0"' '"oldtool": ">=2.0"'
check 1 "oldtool >=2.0 が要る (いま 1.0.0)" "**任意でも、在るのに下限を満たさなければ不合格**"

runtime '"newtool": ">=2.0"' ''
rm "$T/skill/scripts/canary.sh"
check 1 "スキルが自分の実装を見つけられない" "同梱の実装が欠けていれば不合格"
printf '#!/usr/bin/env bash\n' > "$T/skill/scripts/canary.sh"

PLACE=unknown check 1 "走る場所を判定できない" "場所が分からなければ不合格"
PLACE=mars check 1 "runtime.json に mars の要求が無い" "**要求が無いことを満たしたと読まない**"

mkdir -p "$T/gnu" "$T/bsd"
printf '#!/usr/bin/env bash\nargs=()\nfor a in "$@"; do [ "$a" = -T ] || args+=("$a"); done\nexec /bin/mv "${args[@]}"\n' > "$T/gnu/mv"
printf '#!/usr/bin/env bash\nfor a in "$@"; do [ "$a" = -T ] && { echo "mv: illegal option -- T" >&2; exit 64; }; done\nexec /bin/mv "$@"\n' > "$T/bsd/mv"
chmod +x "$T/gnu/mv" "$T/bsd/mv"
runtime '"mv": "-T"' ''
PREPATH="$T/gnu" check 0 "mv -T が使える" "mv が -T を受ければ合格"
PREPATH="$T/bsd" check 1 "mv -T が使えない" "**mv が -T を受けなければ不合格**（GNU でない mv では core の試験が偽の赤になる）"
PREPATH="$T/bsd" check 1 "libexec/gnubin" "不合格のとき、GNU coreutils を PATH の先頭に置く方法を出す"
PREPATH="$T/bsd" check 1 "illegal option -- T" "不合格のとき、mv 自身が出した理由を捨てずに見せる"
mkdir -p "$T/darwin" "$T/nodebin" "$T/gtools"
printf '#!/bin/sh\necho Darwin\n' > "$T/darwin/uname"
printf '#!/bin/sh\nexit 0\n' > "$T/gtools/gmv"; cp "$T/gtools/gmv" "$T/gtools/gsha256sum"
chmod +x "$T/darwin/uname" "$T/gtools/gmv" "$T/gtools/gsha256sum"
ln -s "$(command -v node)" "$T/nodebin/node"
mac_check() {
  local want="$1" needle="$2" why="$3" extra="$4" got
  env -i PATH="$T/darwin:${extra:+$extra:}$T/gnu:$T/nodebin:$T/bin:/usr/bin:/bin" HOME="$HOME" MYQM_PLACE=sandbox bash "$T/skill/scripts/preflight.sh" > "$T/out" 2>&1; got=$?
  if [ "$got" = "$want" ] && grep -qF -- "$needle" "$T/out"; then printf '  ✓ rc=%s  %s\n' "$got" "$why"
  else printf '  ✗ rc=%s (期待 %s、出力に「%s」)  %s\n' "$got" "$want" "$needle" "$why"; sed 's/^/      /' "$T/out"; fail=1; fi
}
mac_check 1 "gmv が無い" "**mac で gmv が無ければ、PATH の mv が GNU でも不合格**（test/connector-sdk.test.ts は gmv と gsha256sum に差し替えて走る）" ""
mac_check 0 "gsha256sum が在る" "mac で gmv と gsha256sum が在れば合格" "$T/gtools"

runtime '"layer_gate": "CHECK_ALL"' ''
check 0 "MYQM_DIR も CHECK_ALL も無いので" "層の門は、場所が渡されないときは確かめられないと名指しする"

cat > "$T/skill/runtime.json" <<JSON
{ "node": ">=1", "places": { "host": { "_for": "試験", "requires": {}, "optional": {} } } }
JSON
printf '#!/usr/bin/env bash\nexit 0\n' > "$T/bin/launchctl"; chmod +x "$T/bin/launchctl"
git init -q -b main "$T/clone" && git -C "$T/clone" -c user.email=t@t -c user.name=t commit -q --allow-empty -m base
git -C "$T/clone" worktree add -q --detach "$T/worktree"
mkdir -p "$T/broken" "$T/clone/sub"; printf 'gitdir: %s\n' "$T/nowhere/.git/worktrees/w" > "$T/broken/.git"
host() { (cd "${AT:-$1}" 2> /dev/null || cd "$T"; env -i PATH="$T/bin:$PATH" HOME="$HOME" MYQM_PLACE=host MYQM_DIR="$1" MYQM_LABEL=co.example.qm MYQM_SYNC_BRANCH="${SYNC_BRANCH:-sync-upstream-test}" bash "$T/skill/scripts/preflight.sh") > "$T/out" 2>&1; }
host_check() {
  local want="$1" needle="$2" why="$3" got
  host "$T/clone"; got=$?
  if [ "$got" = "$want" ] && grep -qF -- "$needle" "$T/out"; then printf '  ✓ rc=%s  %s\n' "$got" "$why"
  else printf '  ✗ rc=%s (期待 %s、出力に「%s」)  %s\n' "$got" "$want" "$needle" "$why"; sed 's/^/      /' "$T/out"; fail=1; fi
}
for dir in "$T/clone" "$T/worktree"; do
  host "$dir"; got=$?
  if [ "$got" = 0 ] && grep -qF "✓ myqm の作業木" "$T/out"; then printf '  ✓ rc=0  作業木は clone でも git worktree（.git が file）でも作業木と読む: %s\n' "${dir##*/}"
  else printf '  ✗ rc=%s  作業木を無いと読んだ: %s\n' "$got" "${dir##*/}"; sed 's/^/      /' "$T/out"; fail=1; fi
done
for dir in "$T/nowhere" "$T/broken" "$T/clone/sub"; do
  host "$dir"; got=$?
  if [ "$got" = 1 ] && grep -qF "myqm の作業木が無い" "$T/out"; then printf '  ✓ rc=1  作業木でない場所（無い・.git が壊れている・木の下の dir）は不合格: %s\n' "${dir##*/}"
  else printf '  ✗ rc=%s  作業木でない場所を通した: %s\n' "$got" "${dir##*/}"; sed 's/^/      /' "$T/out"; fail=1; fi
done
git -C "$T/clone" branch sync-upstream-test
host_check 1 "取り込みの枝 sync-upstream-test が既に在る" "**取り込みの枝が既に在れば不合格**（sync.sh が枝を切れずに止まる）"
SYNC_BRANCH=sync-upstream-other host_check 0 "取り込みの枝はまだ無い" "MYQM_SYNC_BRANCH で変えた名前の枝が無ければ合格"
SYNC_BRANCH='bad..name' host_check 1 "git の枝の名前にならない" "**MYQM_SYNC_BRANCH が git の枝の名前にならなければ不合格**（sync.sh が枝を切れずに止まる）"
git -C "$T/clone" switch -q sync-upstream-test
host_check 0 "取り込みの枝 sync-upstream-test に居る" "取り込みの枝に居るときは途中と名指して止めない（sync.sh --check は打てる）"
git -C "$T/clone" switch -q main

printf '{}\n' > "$T/clone/package.json"; : > "$T/clone/package-lock.json"
mkdir -p "$T/clone/plugins/admin" "$T/clone/plugins/chassis" "$T/elsewhere/node_modules"; : > "$T/clone/plugins/admin/package-lock.json"
mkdir -p "$T/clone/cli" "$T/clone/deploy/connector-sdk"; : > "$T/clone/cli/package-lock.json"; : > "$T/clone/deploy/connector-sdk/package-lock.json"
git -C "$T/clone" add -A && git -C "$T/clone" -c user.email=t@t -c user.name=t commit -q -m locks
ln -s "$T/elsewhere/node_modules" "$T/clone/node_modules"
SYNC_BRANCH=sync-upstream-other host_check 1 "依存が作業木に入っていない: cli 根(symlink) plugins/admin" "**node_modules が別の木への symlink か、lock の在る dir（plugin・cli）に無ければ不合格**（取り込み (20) の型検査の偽の赤。connector SDK の dir は問わない）"
rm "$T/clone/node_modules"; mkdir -p "$T/clone/node_modules" "$T/clone/cli/node_modules" "$T/clone/plugins/admin/node_modules"
SYNC_BRANCH=sync-upstream-other host_check 1 "connector SDK が組まれていない" "**connector SDK が組まれていなければ不合格**（取り込み (20) の core の試験の偽の赤）"
mkdir -p "$T/clone/.generated/connector-sdk"; : > "$T/clone/.generated/connector-sdk/sdk.cjs"
SYNC_BRANCH=sync-upstream-other host_check 0 "依存が作業木に入っている" "依存が lock の在る dir に入り、SDK が組まれていれば合格（lock の無い plugin は問わない）"

. "$T/skill/scripts/worktree.sh"
upper="$(dirname "$T/clone")/CLONE"
if [ -d "$upper" ]; then
  if worktree_top "$upper" && ! worktree_shared "$upper"; then printf '  ✓ 大文字小文字を区別しない disk で、綴りの違う場所も同じ clone と読む\n'
  else printf '  ✗ 綴りの大文字小文字が disk と違うだけで、clone を作業木でないか git worktree と読んだ\n'; fail=1; fi
else printf '  - 当てない: 大文字小文字を区別する disk なので、綴りの違いの 1 本は作れない\n'; skipped=1; fi
if worktree_shared "$T/worktree" && ! worktree_shared "$T/clone"; then printf '  ✓ git worktree は中身が別の clone に在ると読み、clone はそう読まない（canary.sh はこれで本番の木を止める）\n'
else printf '  ✗ 中身が別の clone に在るかを読み違えた\n'; fail=1; fi

rm "$T/skill/runtime.json"
check 2 "runtime.json が見つからない" "要求の表が無ければ rc=2 で止まる"

echo
if [ "$fail" -eq 0 ]; then
  if [ "${skipped:-0}" -eq 1 ]; then echo "  判定: 29 本すべて期待どおり（当てない 1 本は数えない）"; else echo "  判定: 30 本すべて期待どおり"; fi
  exit 0
fi
echo "  判定: **preflight.sh が噛んでいない。** 上の ✗ を直すまで段を打たないこと"
exit 1
