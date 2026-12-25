#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
. "$HERE/worktree.sh"
RUNTIME=""
for cand in "$HERE/../runtime.json" "$HERE/runtime.json"; do
  [ -f "$cand" ] && { RUNTIME="$cand"; break; }
done
if [ -z "$RUNTIME" ]; then
  echo "  ✗ runtime.json が見つからない"
  echo "      → 探した先: $HERE/../runtime.json / $HERE/runtime.json"
  exit 2
fi

SCRIPTS="sync.sh gate.sh canary.sh"

bad=0
ok()  { printf '  ✓ %s%s\n' "$1" "${2:+ — $2}"; }
ng()  { bad=$((bad + 1)); printf '  ✗ %s\n' "$1"; shift; for line in "$@"; do printf '      → %s\n' "$line"; done; }
na()  { printf '  – %s — %s\n' "$1" "$2"; }

at_least() {
  awk -v got="$1" -v want="$2" '
    BEGIN {
      gsub(/[^0-9.]/, "", want)
      if (got == "" || want == "") exit 1
      split(got, g, "."); split(want, w, ".")
      for (i = 1; i <= 3; i++) { gi = g[i] + 0; wi = w[i] + 0; if (gi > wi) exit 0; if (gi < wi) exit 1 }
      exit 0
    }'
}
ver() { "$1" --version 2>/dev/null | sed -n 1p | grep -oE '[0-9]+(\.[0-9]+){0,2}' | sed -n 1p; }

ask() { node -e '
  const { readFileSync } = require("node:fs");
  const args = process.argv.slice(-3);
  const d = JSON.parse(readFileSync(args[0], "utf8"));
  const place = args[1];
  const what = args[2];
  if (what === "node") { console.log(d.node ?? ""); process.exit(0); }
  const p = d.places?.[place];
  if (!p) process.exit(3);
  if (what === "_for") { console.log(p._for ?? ""); process.exit(0); }
  const src = what === "optional" ? (p.optional ?? {}) : (p.requires ?? {});
  for (const [k, v] of Object.entries(src)) {
    if (k === "network") { for (const h of v) console.log(`network\t${h}`); continue; }
    if (typeof v === "object") continue;
    console.log(`${k}\t${v}`);
  }
' "$RUNTIME" "$1" "$2"; }

detect_place() {
  if [ -n "${MYQM_PLACE:-}" ]; then echo "$MYQM_PLACE|MYQM_PLACE で指定された"; return; fi
  if [ -f /.dockerenv ]; then echo "sandbox|/.dockerenv が在る"; return; fi
  if grep -qE 'docker|containerd|kubepods' /proc/1/cgroup 2>/dev/null; then
    echo "sandbox|/proc/1/cgroup が器を指す"; return
  fi
  if [ "$(uname -s)" = "Darwin" ] && command -v launchctl > /dev/null 2>&1; then
    echo "host|darwin かつ launchctl が在る"; return
  fi
  echo "unknown|どちらとも判定できなかった"
}

PLACE_HOW="$(detect_place)"
PLACE="${PLACE_HOW%%|*}"
HOW="${PLACE_HOW##*|}"

echo "myqm-ops preflight"
echo "  場所: $PLACE ($HOW)"
echo "  要求: $RUNTIME"
echo

missing=""
for s in $SCRIPTS; do [ -f "$HERE/$s" ] || missing="$missing $s"; done
if [ -z "$missing" ]; then
  ok "実装が揃っている" "$(echo $SCRIPTS | tr ' ' '/')"
else
  ng "スキルが自分の実装を見つけられない" "無い:$missing" "探した先: $HERE" \
     "同梱物の名前を変えたなら、SCRIPTS も直す。自作しないこと。"
fi

if ! command -v node > /dev/null 2>&1; then
  ng "node が無い" "実行環境に node を入れる。要求の読み取りにも使う"
else
  want_node="$(ask "$PLACE" node)"
  got_node="$(ver node)"
  if at_least "$got_node" "$want_node"; then ok "node $want_node" "$got_node"
  else ng "node $want_node が要る (いま ${got_node:-不明})" "実行環境の node を上げる"; fi
fi

if [ "$PLACE" = unknown ]; then
  ng "走る場所を判定できない" \
     "MYQM_PLACE=sandbox か MYQM_PLACE=host を立てる。" \
     "**段ごとに走れる場所が違う。** 判定できないまま ④ を打つと、" \
     "器の中で launchctl を呼んで意味の分からない失敗になる。"
  echo
  echo "  判定: 不合格 ($bad 件)"
  exit 1
fi

if ! FOR="$(ask "$PLACE" _for 2>/dev/null)"; then
  ng "runtime.json に $PLACE の要求が無い" \
     "places に $PLACE を足すか、MYQM_PLACE を正しい場所にする。" \
     "**要求が無いことを「要求を満たした」と読まない。**"
  echo
  echo "  判定: 不合格 ($bad 件)"
  exit 1
fi
echo
echo "  $PLACE の要求 ($FOR)"

while IFS=$'\t' read -r key want; do
  [ -z "$key" ] && continue
  case "$key" in
    network)
      if git ls-remote "https://$want/git/git" HEAD > /dev/null 2>&1 ||
         curl -sfI --max-time 10 "https://$want/" > /dev/null 2>&1; then ok "$want に届く"
      else ng "$want に届かない" "外に出られるかを確かめる。出られないと取り込みも npm ci も落ちる"; fi
      ;;
    launchctl)
      if command -v launchctl > /dev/null 2>&1; then ok launchctl
      else ng "launchctl が無い" "母艦でのみ ④ は走る。器では走らない"; fi
      ;;
    layer_gate)
      gate="${CHECK_ALL:-${MYQM_DIR:-}/deploy/layers/amate/check-all.sh}"
      if [ -n "${MYQM_DIR:-}" ] || [ -n "${CHECK_ALL:-}" ]; then
        if [ -x "$gate" ]; then ok "層の門" "$gate"
        else ng "層の門が無い: $gate" \
          "**このスキルは管理する fork 自身の門に寄りかかっている。**" \
          "無いと、入れ替えの直前に gate.sh が rc=2 で止まる。CHECK_ALL で場所を変えられる"; fi
      else
        na "層の門" "MYQM_DIR も CHECK_ALL も無いので、この場では確かめられない"
      fi
      ;;
    mv)
      probe="$(mktemp -d)"
      : > "$probe/a"
      if said="$(mv -T "$probe/a" "$probe/b" 2>&1)" && [ -f "$probe/b" ]; then ok "mv -T が使える" "$(command -v mv)"
      else ng "mv -T が使えない ($(command -v mv): ${said:-理由の出力なし})" \
        "core の試験は src/sandbox/connector-sdk.ts の mv -Tf を打つ。GNU でない mv では、core の試験が偽の赤になる（取り込み (19) で 231 本）" \
        "mac なら brew install coreutils の後、PATH=\"\$(brew --prefix coreutils)/libexec/gnubin:\$PATH\" を先頭に置いて打ち直す"; fi
      rm -rf "$probe"
      if [ "$(uname)" = Darwin ]; then
        for tool in gmv gsha256sum; do
          if command -v "$tool" > /dev/null 2>&1; then ok "$tool が在る" "$(command -v "$tool")"
          else ng "$tool が無い" \
            "mac では test/connector-sdk.test.ts が mv と sha256sum を gmv と gsha256sum の symlink に差し替えて走る。PATH の mv が GNU でも、この 2 つが無いとその試験が赤になる" \
            "brew install coreutils で入る（gnubin を PATH に置くだけでは g の付いた名前は増えない）"; fi
        done
      fi
      ;;
    worktree|launchd_label) ;;
    *)
      if ! command -v "$key" > /dev/null 2>&1; then ng "$key が無い" "実行環境に $key を入れる"
      else
        got="$(ver "$key")"
        if at_least "$got" "$want"; then ok "$key $want" "$got"
        else ng "$key $want が要る (いま ${got:-不明})" "$key を上げる"; fi
      fi
      ;;
  esac
done <<< "$(ask "$PLACE" requires)"

while IFS=$'\t' read -r key want; do
  [ -z "$key" ] && continue
  if ! command -v "$key" > /dev/null 2>&1; then
    na "$key (任意)" "無くても ①〜③ は走る。PR を開くときにだけ要る"
  else
    got="$(ver "$key")"
    if at_least "$got" "$want"; then ok "$key $want (任意)" "${got:-$(command -v "$key")}"
    else ng "$key $want が要る (いま ${got:-不明})" "任意だが、在るのに下限を満たさないのは「無い」より紛らわしい"; fi
  fi
done <<< "$(ask "$PLACE" optional)"

if [ "$PLACE" = host ]; then
  if [ -z "${MYQM_DIR:-}" ]; then
    ng "MYQM_DIR が無い" "myqm の作業木を指す。**既定値は置かない** — 別の作業木を黙って触るより、止まるほうがよい"
  elif worktree_top "$MYQM_DIR"; then ok "myqm の作業木" "$MYQM_DIR"
  else ng "myqm の作業木が無い: $MYQM_DIR" "MYQM_DIR を立て直す"; fi

  if [ -z "${MYQM_LABEL:-}" ]; then
    ng "MYQM_LABEL が無い" "kickstart する相手が決まらない。launchctl list | grep qm で探す"
  elif launchctl print "gui/$(id -u)/$MYQM_LABEL" > /dev/null 2>&1; then ok "launchd のラベル" "$MYQM_LABEL"
  else ng "launchd に $MYQM_LABEL が無い" "ラベルを確かめる: launchctl list | grep qm"; fi
fi

if [ -n "${MYQM_DIR:-}" ] && worktree_top "$MYQM_DIR"; then
  branch="$(sync_branch)"
  if ! git check-ref-format --branch "$branch" > /dev/null 2>&1; then
    ng "取り込みの枝の名前 $branch は git の枝の名前にならない" "MYQM_SYNC_BRANCH を git check-ref-format --branch が通す名前にする"
  elif ! git -C "$MYQM_DIR" show-ref --verify --quiet "refs/heads/$branch"; then ok "取り込みの枝はまだ無い" "$branch"
  elif [ "$(git -C "$MYQM_DIR" symbolic-ref --short -q HEAD)" = "$branch" ]; then
    na "取り込みの枝 $branch に居る" "取り込みの途中。sync.sh --check は打てるが、sync.sh は枝を切れずに止まる"
  else ng "取り込みの枝 $branch が既に在る" \
    "sync.sh は取り込む commit が在るとき、この名前で枝を切るので、在ると止まる（取り込む commit が 0 本なら枝を切らずに終わる）" \
    "前の取り込みの枝なら消すか、MYQM_SYNC_BRANCH で別の名前にする"; fi
else
  na "取り込みの枝" "MYQM_DIR が作業木を指していないので、この場では確かめられない"
fi

if [ -n "${MYQM_DIR:-}" ] && worktree_top "$MYQM_DIR" && [ -f "$MYQM_DIR/package.json" ]; then
  lacking=""
  while IFS= read -r root; do
    [ -n "$root" ] && [ "$root" != deploy/connector-sdk ] || continue
    pkg="$MYQM_DIR/$root"
    name="$root"; [ "$root" = . ] && name=根
    if [ -L "$pkg/node_modules" ]; then lacking="$lacking $name(symlink)"
    elif [ ! -d "$pkg/node_modules" ]; then lacking="$lacking $name"; fi
  done <<< "$(npm_roots "$MYQM_DIR" HEAD)"
  if [ -z "$lacking" ]; then ok "依存が作業木に入っている" "package-lock.json の在る dir の node_modules"
  else ng "依存が作業木に入っていない:$lacking" \
    "package-lock.json の在る dir のそれぞれで npm ci を打つ（connector SDK は build:connector-sdk が入れる）。node_modules を別の木へ symlink すると、plugins の依存と上流が足した依存が無く、型検査が偽の赤になる（取り込み (20)）"; fi
  if [ -f "$MYQM_DIR/.generated/connector-sdk/sdk.cjs" ]; then ok "connector SDK が組まれている"
  else ng "connector SDK が組まれていない" \
    "作業木で npm run build:connector-sdk を打つ。組まないと core の試験が 30 本ほど偽の赤になる（取り込み (20)）"; fi
fi

echo
if [ "$bad" -eq 0 ]; then
  echo "  判定: 合格 ($PLACE で走れる)"
  exit 0
fi
echo "  判定: 不合格 ($bad 件)"
echo "  実装は scripts/ にある。書き直す前に環境を直すこと。"
exit 1
