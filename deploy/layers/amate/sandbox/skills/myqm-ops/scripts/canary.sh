#!/usr/bin/env bash
set -uo pipefail

if [ "${MYQM_SELF_COPY:-}" != "1" ]; then
  __self_dir="$(mktemp -d)"
  cp "$0" "$__self_dir/canary.sh" || { echo "  ✗ 自分の写しを作れない"; exit 2; }
  chmod +x "$__self_dir/canary.sh"
  MYQM_SELF_COPY=1 MYQM_SELF_DIR="$__self_dir" \
    MYQM_SELF_ORIGIN="$(cd "$(dirname "$0")" && pwd)" \
    exec "$__self_dir/canary.sh" "$@"
fi
__self_cleanup="${MYQM_SELF_DIR:-}"
GATE_TREE=""
GATE_TREE_REF=""
DEPS_TREE=""
PREBUILT_REF=""
HELD=""
OS="$(uname -s)"
env_failure() {
  case "$1" in
    2 | 3) return 0 ;;
    *) return 1 ;;
  esac
}
release_gate_tree() {
  [ -n "$GATE_TREE" ] || return 0
  git -C "$DIR" worktree remove --force "$GATE_TREE" > /dev/null 2>&1
  GATE_TREE=""
  GATE_TREE_REF=""
  return 0
}
cleanup_all() {
  release_gate_tree
  [ -n "$HELD" ] && ask "$HELD" front-release
  [ -n "$__self_cleanup" ] && rm -rf "$__self_cleanup"
  return 0
}
trap cleanup_all EXIT
SELF="${MYQM_SELF_ORIGIN:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
unset MYQM_SELF_COPY MYQM_SELF_DIR MYQM_SELF_ORIGIN

DIR="${MYQM_DIR:-}"
SLOT_DIRS="${MYQM_SLOT_DIRS:-}"
[ -n "$DIR" ] || [ -n "$SLOT_DIRS" ] || {
  printf '  %s\n' "✗ MYQM_DIR が無い"
  printf '      → %s\n' "myqm の作業木を指す。**既定値は置かない** — 別の木を黙って触るより、止まるほうがよい"
  exit 2
}
LABEL="${MYQM_LABEL:-}"
DEADLINE="${MYQM_DEADLINE:-540}"
DRAIN=""
PORT_MAP=""
IDLE_DIR=""
KIND=stop
STATE="${MYQM_STATE_DIR:-${XDG_STATE_HOME:-$HOME/.local/state}/myqm-canary}"
DRY=0
MODE=forward
TARGET=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --dry-run) DRY=1; shift ;;
    --watch) MODE=watch; shift ;;
    --rollback-to) MODE=rollback; TARGET="${2:?--rollback-to には sha が要る}"; shift 2 ;;
    -*) echo "  ✗ 知らない引数: $1"; exit 2 ;;
    *)
      [ -n "$TARGET" ] && { echo "  ✗ 入れ替え先を 2 つ渡している: $TARGET と $1"; exit 2; }
      TARGET="$1"; shift ;;
  esac
done

say()  { printf '  %s\n' "$*"; }
step() { printf '\n  ── %s ──\n' "$*"; }

if [ -f /.dockerenv ] || grep -qE 'docker|containerd|kubepods' /proc/1/cgroup 2>/dev/null; then
  say "✗ ここは器の中である。入れ替えは母艦でしか走らない。"
  say "    → docs/00_where_each_step_runs.md を読む。器から母艦の file は見えず、"
  say "      launchctl も届かない。器からは母艦の引き金を網越しに叩くこと。"
  exit 2
fi
[ -z "$TARGET" ] && [ "$MODE" != watch ] && { say "✗ 入れ替え先を渡していない"; say "    → canary.sh <sha ないし ref>"; exit 2; }
. "$SELF/parallel-swap.sh"
[ -n "$SLOT_DIRS" ] && { resolve_slots || exit "$?"; }

[ -z "$LABEL" ]  && { say "✗ MYQM_LABEL が無い"; say "    → launchctl list | grep qm で探して立てる"; exit 2; }
. "$SELF/worktree.sh"
strays_block() {
  local stray file
  git -c core.ignorecase=false -C "$1" diff --quiet && git -c core.ignorecase=false -C "$1" diff --cached --quiet || {
    say "✗ 作業木が汚れている: $1"
    say "    → 入れ替えは枝を動かす。汚れたまま動かすと、その変更の行方が分からなくなる。"
    say "      commit するか stash してから呼ぶこと。**こちらでは片づけない。**"
    return 0
  }
  if ! stray="$(tree_strays "$1")"; then
    say "✗ 置き場の木を git と find で読み切れない: $1"
    while IFS= read -r file; do say "    $file"; done <<< "$stray"
    return 0
  fi
  [ -z "$stray" ] && return 1
  say "✗ 置き場の木の file が commit の中身と違うか、.gitignore の外か起動が列挙する所か node_modules に追っていない file があるか、名に制御文字がある: $1"
  while IFS= read -r file; do say "    $file"; done <<< "$stray"
  say "    → 起動は木の file を読むが、照合の門は ref の中身しか見ない。"
  say "      commit の中身に戻すか消し、skip-worktree などの印と symlink も外してから呼ぶこと。**こちらでは片づけない。**"
  say "      上流が package-lock.json を外した dir の node_modules なら、その node_modules を消してから呼び直す。"
  return 0
}
worktree_top "$DIR" || { say "✗ myqm の作業木が無い: $DIR"; say "    → MYQM_DIR を立てる"; exit 2; }
worktree_shared "$DIR" && {
  say "✗ 本番の木が git worktree で、中身が別の clone に在る: $DIR"
  say "    → 本番の木は clone にする。元の clone を消すか prune すると、本番の木が壊れる"
  exit 2
}

trees=("$DIR")
[ -n "$IDLE_DIR" ] && trees+=("$IDLE_DIR")
for tree in "${trees[@]}"; do
  worktree_top "$tree" || { say "✗ 置き場の木が無い: $tree"; exit 2; }
  worktree_shared "$tree" && { say "✗ 置き場の木が git worktree で、中身が別の clone に在る: $tree"; exit 2; }
  strays_block "$tree" && exit 2
done
if [ "$MODE" != watch ]; then
  pinned="$(git -C "$DIR" rev-parse --verify --quiet "$TARGET^{commit}")" || { say "✗ 入れ替え先を commit に解けない: $TARGET"; exit 2; }
  TARGET="$pinned"
fi

MAINLINE="${MYQM_MAINLINE:-production}"
OBSERVE="$SELF/observe.sh"
owe_observation() {
  MYQM_STATE_DIR="$STATE" bash "$OBSERVE" --owe "$1" ||
    say "  ✗ **観測の借りを残せない。** 次の入れ替えと取り込みは、この版を観測していないことに気づかない"
}

MYQM_STATE_DIR="$STATE" bash "$OBSERVE" --owed

if [ "$MODE" = watch ]; then
  git -C "$DIR" fetch --all --quiet 2>&1 | sed 's/^/    /'
  head_sha="$(git -C "$DIR" rev-parse HEAD)"
  want_sha="$(git -C "$DIR" rev-parse "refs/remotes/origin/$MAINLINE" 2>/dev/null)"
  if [ -z "$want_sha" ]; then
    say "✗ origin/$MAINLINE が無い"
    say "    → MYQM_MAINLINE を確かめる"
    exit 2
  fi
  if [ "$head_sha" = "$want_sha" ]; then
    say "本線と同じ ($(git -C "$DIR" rev-parse --short HEAD))。入れ替えない。"
    exit 0
  fi
  tries="$(cat "$STATE/failed/$want_sha.count" 2>/dev/null || echo 0)"
  if [ "$tries" -gt 0 ]; then
    say "この版は既に $tries 回落ちています ($(printf '%s' "$want_sha" | cut -c1-8))。"
    if [ "${MYQM_RETRY:-0}" != "1" ]; then
      say "    → 同じ版を黙って繰り返しません。試すなら MYQM_RETRY=1"
      say "      理由は $STATE/failures.log"
      exit 1
    fi
    say "    MYQM_RETRY=1 なのでもう一度試します"
  fi
  say "本線が動いた: $(git -C "$DIR" rev-parse --short HEAD) → $(git -C "$DIR" rev-parse --short "$want_sha")"
  TARGET="$want_sha"
  MODE=forward
fi

signin_address() {
  if [ -d /etc/amate ] && { [ ! -x /etc/amate ] || { [ -e /etc/amate/env ] && [ ! -r /etc/amate/env ]; }; }; then
    echo "/etc/amate/env を読めないので、サインインの送り先を確かめられない" >&2
    return 1
  fi
  (cd "$DIR" && node --env-file-if-exists=.env --env-file-if-exists=/etc/amate/env --input-type=module -e '
    const { OIDC_AUTH_ENDPOINT: endpoint, OIDC_ISSUER: issuer } = process.env;
    const discover = async () => {
      const { discoverOidc } = await import(`${process.cwd()}/plugins/portal/src/oidc-discovery.ts`);
      return (await discoverOidc(issuer)).authEndpoint;
    };
    console.log(endpoint || (issuer && (await discover())) || "");
  ')
}
PROMISES="${MYQM_PROMISES:-$(cat <<DEFAULT
8080 /healthz                          json-has {"ok":true}
8080 /healthz                          header-has x-qm-language=ja
8082 /healthz                          json-has {"ok":true}
8082 /                                 status 401
8082 /auth/login                       status 302
8082 /auth/login                       redirect-to $(signin_address)
DEFAULT
)}"

OLD_SHA="$(git -C "$DIR" rev-parse HEAD)"
OLD_REF="$(git -C "$DIR" symbolic-ref --quiet --short HEAD || echo "$OLD_SHA")"

restart_command() {
  if [ "$OS" = Linux ]; then
    printf 'bash %s restart\n' "$(launcher_of "$DIR")"
  else
    printf 'launchctl kickstart -k gui/%s/%s\n' "$(id -u)" "$LABEL"
  fi
}

rollback_verified() {
  local rc
  swap_to "$1"; rc=$?
  [ "$rc" = 2 ] && say "  ✗ 巻き戻しも、上の理由で再起動の前に止めた"
  [ "$rc" = 0 ] && verify "巻き戻し先" "$DEADLINE" liveness
}

judge_promise() {
  local port="$1" path="$2" kind="$3" want="$4"
  local body headers header code rc manifest sdir kept bad skind sext sval sfile surl scode

  body="$(mktemp)"
  headers="$(mktemp)"
  code="$(curl -s -D "$headers" -o "$body" -w '%{http_code}' --max-time 20 "http://127.0.0.1:$port$path" 2>/dev/null)"
  code="${code:-000}"

  case "$kind" in
    status)
      case ",$want," in
        *",$code,"*) say "    $port$path  $code"; rm -f "$body" "$headers"; return 0 ;;
      esac
      say "    $port$path  **$code**（約束は ${want}）"
      rm -f "$body" "$headers"; return 1
      ;;
    header-has)
      if [ -z "$want" ] || [ "${want#*=}" = "$want" ]; then
        say "    $port$path  **約束の 4 語目が「名前=値」でない。** header-has は見出しの名前と値を要る"
        rm -f "$body" "$headers"; return 1
      fi
      header="$(grep -i -- "^${want%%=*}:" "$headers")"
      rm -f "$body" "$headers"
      if [ "$code" = 200 ] && grep -qF -- "${want#*=}" <<< "$header"; then
        say "    $port$path  ${code}、見出し ${want%%=*} に ${want#*=} を含む"
        return 0
      fi
      say "    $port$path  $code だが **見出し ${want%%=*} に ${want#*=} を含まない**（${header:-見出しが無い}）"
      return 1
      ;;
    redirect-to)
      if [ -z "$want" ]; then
        say "    $port$path  **約束の 4 語目が無い。** redirect-to は送り先の先頭を要る"
        rm -f "$body" "$headers"; return 1
      fi
      header="$(grep -i '^location:' "$headers" | sed -e 's/^[^:]*:[[:space:]]*//' -e 's/\r$//')"
      rm -f "$body" "$headers"
      case "$code" in
        301|302|303|307|308)
          case "$header" in
            "$want"*) say "    $port$path  ${code}、送り先は $want で始まる"; return 0 ;;
          esac ;;
      esac
      say "    $port$path  $code で **送り先が $want で始まらない**（${header:-送り先が無い}）"
      return 1
      ;;
    json-has)
      if [ -z "$want" ]; then
        say "    $port$path  **約束の 4 語目が無い。** json-has は含むべき文字列を要る"
        rm -f "$body" "$headers"; return 1
      fi
      if [ "$code" != 200 ]; then
        say "    $port$path  **$code**（約束は 200 で $want を含むこと）"
        rm -f "$body" "$headers"; return 1
      fi
      if grep -qF -- "$want" "$body"; then
        say "    $port$path  ${code}、$want を含む"
        rm -f "$body" "$headers"; return 0
      fi
      say "    $port$path  $code だが **$want を含まない**"
      rm -f "$body" "$headers"; return 1
      ;;
    html-script)
      if [ "$code" != 200 ]; then
        say "    $port$path  **$code**（約束は 200 で script が通ること）"
        rm -f "$body" "$headers"; return 1
      fi
      sdir="$(mktemp -d)"; manifest="$(mktemp)"; kept=0; bad=0
      node -e '
        const { readFileSync, writeFileSync } = require("node:fs");
        const { join } = require("node:path");
        const [htmlPath, outDir] = process.argv.slice(-2);
        const html = readFileSync(htmlPath, "utf8");
        const TYPE = /\stype\s*=\s*(?:"([^"]*)"|\x27([^\x27]*)\x27|([^\s>]+))/i;
        const SRC = /\ssrc\s*=\s*(?:"([^"]*)"|\x27([^\x27]*)\x27|([^\s>]+))/i;
        const attr = (at, re) => {
          const m = at.match(re);
          return m ? (m[1] ?? m[2] ?? m[3]).trim() : undefined;
        };
        const RUNS = new Set(["", "module", "text/javascript", "application/javascript"]);
        let n = 0;
        for (const [, at, text] of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
          const type = (attr(at, TYPE) ?? "").toLowerCase();
          if (!RUNS.has(type)) continue;
          const ext = type === "module" ? "mjs" : "js";
          const src = attr(at, SRC);
          if (src) { console.log(["external", ext, src].join("\t")); n++; continue; }
          if (text.trim() === "") continue;
          const f = join(outDir, `${n}.${ext}`);
          writeFileSync(f, text);
          console.log(["inline", ext, f].join("\t"));
          n++;
        }
      ' "$body" "$sdir" > "$manifest"
      while IFS="$(printf '\t')" read -r skind sext sval; do
        [ -z "${skind:-}" ] && continue
        kept=$((kept + 1))
        if [ "$skind" = inline ]; then
          sfile="$sval"
        else
          surl="$sval"
          case "$surl" in
            http://* | https://*) ;;
            /*) surl="http://127.0.0.1:$port$surl" ;;
            *) surl="http://127.0.0.1:$port/$surl" ;;
          esac
          sfile="$sdir/fetched-$kept.$sext"
          scode="$(curl -s -o "$sfile" -w '%{http_code}' --max-time 20 "$surl" 2>/dev/null)"
          scode="${scode:-000}"
          if [ "$scode" != 200 ]; then
            say "    $port$path  $code だが **$sval が ${scode}。画面の JS は 1 行も走らない**"
            bad=$((bad + 1)); continue
          fi
          if [ ! -s "$sfile" ]; then
            say "    $port$path  $code だが **$sval が 0 byte。画面の JS は 1 行も走らない**"
            bad=$((bad + 1)); continue
          fi
        fi
        if ! node --check "$sfile" > /dev/null 2>&1; then
          say "    $port$path  $code だが **$sval が通らない。画面の JS は 1 行も走らない**"
          node --check "$sfile" 2>&1 | grep SyntaxError | sed -n 1p | sed 's/^/      /'
          bad=$((bad + 1))
        fi
      done < "$manifest"
      rm -rf "$sdir"; rm -f "$manifest"
      if [ "$kept" -eq 0 ]; then
        say "    $port$path  $code だが **走る script が 1 つも無い**"
        rm -f "$body" "$headers"; return 1
      fi
      if [ "$bad" -ne 0 ]; then rm -f "$body" "$headers"; return 1; fi
      say "    $port$path  ${code}、script ${kept} 本すべて通る"
      rm -f "$body" "$headers"; return 0
      ;;
    *)
      say "    $port$path  **知らない約束の種類: $kind**"
      rm -f "$body" "$headers"; return 1
      ;;
  esac
}

remember_failure() {
  local sha="$1" why="$2" n key resolved
  resolved="$(git -C "$DIR" rev-parse --verify --quiet "$sha^{commit}" 2>/dev/null)"
  [ -n "$resolved" ] && sha="$resolved"
  key="${sha//\//_}"
  mkdir -p "$STATE/failed" 2>/dev/null || { say "  ✗ **失敗を記録できない**: $STATE/failed"; return 1; }
  n=$(( $(cat "$STATE/failed/$key.count" 2>/dev/null || echo 0) + 1 ))
  if ! printf '%s\n' "$n" > "$STATE/failed/$key.count"; then
    say "  ✗ **失敗を記録できない**: $STATE/failed/$key.count"
    say "    → 次に同じ版を打つと、黙ってもう一度全部走ります"
    return 1
  fi
  printf '%s\t%s\t%s\n' "$(date +%FT%T%z)" "$sha" "$why" >> "$STATE/failures.log"
  say "  記録: $sha は ${n} 回目の失敗 ($STATE/failures.log)"
  say "  **この版はもう自動では試しません。** 本線が進めば次の版を試します"
  say "    同じ版をもう一度試すなら MYQM_RETRY=1"
}

mapped_port() {
  local pair
  for pair in $PORT_MAP; do
    [ "${pair%%=*}" = "$1" ] && { printf '%s\n' "${pair#*=}"; return 0; }
  done
  printf '%s\n' "$1"
}

verify_on() { local PORT_MAP="$1"; shift; verify "$@"; }

promises_ok() {
  local scope="${1:-}" judged=0 bad=0 port path kind want
  while read -r port path kind want; do
    [ -z "${port:-}" ] && continue
    case "$port" in \#*) continue ;; esac
    if [ "$scope" = liveness ] && [ "$kind" = header-has ]; then
      say "    $port$path  巻き戻しでは $kind を見ない（戻す先の版が出さない見出しがありうる。生きているかだけを見る）"
      continue
    fi
    judged=$((judged + 1))
    judge_promise "$(mapped_port "$port")" "$path" "$kind" "${want:-}" || bad=$((bad + 1))
  done <<< "$PROMISES"
  if [ "$judged" -eq 0 ]; then
    say "    **約束が 1 つも無い。** 何も判定していないものを緑と読まない"
    return 1
  fi
  [ "$bad" -eq 0 ]
}

verify() {
  local label="$1" deadline="$2" scope="${3:-}" start now
  start=$(date +%s)
  while :; do
    if promises_ok "$scope"; then
      say "  ✓ $label — $(( $(date +%s) - start )) 秒で約束がすべて満ちた"
      return 0
    fi
    now=$(date +%s)
    if [ $(( now - start )) -ge "$deadline" ]; then
      say "  ✗ $label — $deadline 秒たっても約束が満ちない"
      return 1
    fi
    sleep 5
  done
}

registry_reachable() {
  [ "${MYQM_REGISTRY_PROBE:-}" = "0" ] && return 1
  [ "${MYQM_REGISTRY_PROBE:-}" = "1" ] && return 0
  curl -sfI --max-time 10 "https://registry.npmjs.org/" > /dev/null 2>&1
}

build_deps_tree() {
  local ref="$1" tree root why
  DEPS_TREE=""
  tree="$(mktemp -d)" || return 1
  rmdir "$tree"
  why="$(git -C "$DIR" worktree add --detach --quiet "$tree" "$ref" 2>&1)" || {
    say "  ✗ 依存を建てる木を作れない: ${why:-理由を git が言わなかった}"
    return 1; }
  release_gate_tree
  GATE_TREE="$tree"
  GATE_TREE_REF="$(git -C "$DIR" rev-parse --verify --quiet "$ref^{commit}" 2>/dev/null)"
  while IFS= read -r root; do
    [ -n "$root" ] || continue
    if ! (cd "$tree/$root" && npm ci --silent) > /dev/null 2>&1; then
      release_gate_tree
      return 1
    fi
  done
  DEPS_TREE="$tree"
}

adopt_node_modules() {
  local root="$1" src="$2" dest="${3:-$DIR}" here from live staged old
  here="$dest/$root"
  from="$src/$root/node_modules"
  [ -d "$from" ] && [ ! -L "$from" ] || { say "  ✗ $root の依存が建った木に無い: $from"; return 1; }
  live="$here/node_modules"
  staged="$here/.node_modules.new"
  rm -rf "$staged"
  mv "$from" "$staged" 2>/dev/null || cp -R "$from" "$staged" || {
    say "  ✗ $root の新しい依存を隣に置けない"; rm -rf "$staged"; return 1; }
  old=""
  if [ -d "$live" ]; then
    old="$(mktemp -d "$here/.node_modules.old.XXXXXX")" || {
      say "  ✗ $root の古い依存の退け先を作れない"; rm -rf "$staged"; return 1; }
    rmdir "$old"
    mv "$live" "$old" || { say "  ✗ $root の古い依存を退けられない"; rm -rf "$staged"; return 1; }
  fi
  if ! mv "$staged" "$live"; then
    say "  ✗ $root の新しい依存を置けない。古いものに戻す"
    [ -n "$old" ] && mv "$old" "$live"
    rm -rf "$staged"
    return 1
  fi
  [ -n "$old" ] && rm -rf "$old"
  return 0
}

recover_half_swapped() {
  local root here live staged leftover found=0
  while IFS= read -r root; do
    [ -n "$root" ] || continue
    here="$DIR/$root"
    live="$here/node_modules"
    [ -d "$live" ] && continue
    staged="$here/.node_modules.new"
    if [ -d "$staged" ] && mv "$staged" "$live" 2>/dev/null; then
      say "  前の走行が依存を入れ替える途中で死んでいた。$root は**建て終えた方**を入れた"
      found=1
      continue
    fi
    for leftover in "$here"/.node_modules.old.*; do
      [ -d "$leftover" ] || continue
      mv "$leftover" "$live" 2>/dev/null && {
        say "  前の走行が依存を入れ替える途中で死んでいた。$root は**古い方**に戻した"
        say "    → HEAD は新しい版のままかもしれません。次の走行で lock を見直してください"
        found=1
      }
      break
    done
  done <<< "$(npm_roots "$DIR" HEAD)"
  return $((1 - found))
}

prebuild_in_gate() {
  local ref="$1" want
  PREBUILT_REF=""
  want="$(git -C "$DIR" rev-parse --verify --quiet "$ref^{commit}" 2>/dev/null)"
  if [ -z "$GATE_TREE" ] || [ "$GATE_TREE_REF" != "$want" ]; then
    say "  門の木が無いので、起動の中で建てる（その間は止まる）"
    return 0
  fi
  if ! (cd "$GATE_TREE" && npm run --silent build:connector-sdk && cd plugins/web-ui && NODE_OPTIONS=--max-old-space-size=4096 npm run --silent build) > "$GATE_TREE/.prebuild.log" 2>&1; then
    say "  建てられなかった。起動の中で建てる（その間は止まる）"
    tail -6 "$GATE_TREE/.prebuild.log" | sed 's/^/    /'
    return 0
  fi
  PREBUILT_REF="$want"
  say "  connector SDK と web-ui を門の木で建てた。再起動ではビルドを省く"
}

stage_prebuilt() {
  local ref="$1" dest="${2:-$DIR}/.generated/prebuilt" next
  [ -n "$PREBUILT_REF" ] || return 0
  [ "$PREBUILT_REF" = "$(git -C "$DIR" rev-parse --verify --quiet "$ref^{commit}" 2>/dev/null)" ] || return 0
  next="$dest.next"
  rm -rf "$next"
  if mkdir -p "$next" &&
    cp -R "$GATE_TREE/.generated/connector-sdk" "$next/connector-sdk" &&
    cp -R "$GATE_TREE/plugins/web-ui/dist-web" "$next/dist-web" &&
    printf '%s\n' "$PREBUILT_REF" > "$next/built-from" &&
    rm -rf "$dest" && mv "$next" "$dest"; then
    return 0
  fi
  rm -rf "$next" "$dest"
  say "  建てたものを置けなかった。起動の中で建てる（その間は止まる）"
  return 0
}

swap_to() {
  local ref="$1" root path before after changed src restart
  changed=""
  while IFS= read -r path; do
    [ -n "$path" ] || continue
    before="$(git -C "$DIR" rev-parse --verify --quiet "HEAD:$path" 2>/dev/null || echo none)"
    after="$(git -C "$DIR" rev-parse --verify --quiet "$ref:$path" 2>/dev/null || echo none)"
    [ "$after" = none ] && continue
    [ "$before" = "$after" ] || changed="${changed}${path%package-lock.json}
"
  done <<< "$( { lock_paths "$DIR" HEAD; lock_paths "$DIR" "$ref"; } | sort -u)"
  changed="$(printf '%s' "$changed" | sed -e 's|/$||' -e 's|^$|.|')"
  [ -n "$changed" ] && changed="${changed}
"
  git -C "$DIR" switch --detach "$ref" 2>&1 | sed 's/^/    /' || return 1
  if [ -n "$changed" ]; then
    say "  package-lock.json が変わった: $(printf '%s' "$changed" | tr '\n' ' ')"
    say "  **依存は既に建った木の中で作ってある。それを引き取るだけ**"
    if [ -n "$GATE_TREE" ] && [ "$GATE_TREE_REF" = "$(git -C "$DIR" rev-parse --verify --quiet "$ref^{commit}" 2>/dev/null)" ]; then
      src="$GATE_TREE"
    else
      build_deps_tree "$ref" <<< "$changed" || {
        say "  ✗ **$ref の依存を建てられない。動いている木の依存には触っていない。**"
        say "    → 網か npm の問題かもしれないので、失敗として記録しません。"
        return 3; }
      src="$DEPS_TREE"
    fi
    while IFS= read -r root; do
      [ -n "$root" ] || continue
      adopt_node_modules "$root" "$src" || return 1
    done <<< "$changed"
  else
    say "  package-lock.json は $(lock_paths "$DIR" HEAD | wc -l | tr -d " ") 本とも同じ。npm ci は要らない"
  fi
  stage_prebuilt "$ref"
  if strays_block "$DIR"; then
    git -C "$DIR" switch --detach --quiet "$OLD_SHA" 2>&1 | sed 's/^/    /'
    if [ "$(git -C "$DIR" rev-parse HEAD)" = "$OLD_SHA" ]; then
      say "  木は $OLD_SHA に戻した"
    else
      say "  ✗ 木を $OLD_SHA に戻せなかった。再起動の前に確かめること"
    fi
    return 2
  fi
  restart="$(restart_command)"
  $restart 2>&1 | sed 's/^/    /' || {
    say "  ✗ **${restart} が動かない。この版の欠陥ではないので記録しません。**"
    return 3; }
  return 0
}

gate_elsewhere() {
  local ref="$1" tree rc root filled scope="${MYQM_GATE_SCOPE:-host}" allow
  local -a gate_tests
  local gate="$SELF/gate.sh"
  if [ "$scope" != branch ] && [ ! -x "$gate" ]; then
    say "  ✗ gate.sh が無い: $gate"
    return 3
  fi
  if [ "$scope" != branch ] && [ ! -d "${RATCHET_STATE_DIR:-}" ] && [ "${QM_ALLOW_OVERLAP:-}" != "1" ]; then
    say "  ✗ RATCHET_STATE_DIR が無いか、指す先が無い。**この状態の check-all.sh は 1 行も走らせずに rc=3 を返す。**"
    say "    → 共有の置き場を渡す (既定は \$HOME/.local/state/ratchet)。"
    say "      重なりの検出を捨ててよいときだけ QM_ALLOW_OVERLAP=1"
    return 3
  fi
  if [ "$scope" = branch ] &&
    ! grep -qxF "$(git -C "$DIR" rev-parse --verify --quiet "$ref^{commit}")" <<< "$(git -C "$DIR" rev-list --first-parent refs/remotes/origin/main 2>/dev/null)"; then
    say "  ✗ この版は origin/main の先頭になったことが無い。必須の点検がこの版で走ったとは言えない"
    say "    → 配備の枝は、main の先頭へ早送りで進める"
    return 3
  fi

  tree="$(mktemp -d)"
  rmdir "$tree"
  git -C "$DIR" worktree add --detach --quiet "$tree" "$ref" 2>&1 | sed 's/^/    /' || {
    say "  ✗ 門を通すための木を作れない"; return 3; }
  release_gate_tree
  GATE_TREE="$tree"
  GATE_TREE_REF="$(git -C "$DIR" rev-parse --verify --quiet "$ref^{commit}" 2>/dev/null)"

  filled=0
  while IFS= read -r root; do
    [ -n "$root" ] || continue
    if ! (cd "$tree/$root" && CI=true npm ci --silent) > "$tree/.npm-ci.log" 2>&1; then
      say "    npm が言ったこと:"
      tail -6 "$tree/.npm-ci.log" | sed 's/^/      /'
      if registry_reachable; then
        say "  ✗ **門の木の $root で npm ci が落ちた。registry には届いている。**"
        say "    → **この版の lock が入らない**と読み、失敗として記録します。"
        release_gate_tree
        return 1
      fi
      say "  ✗ **門の木の $root で npm ci が落ちた。registry に届いていない。**"
      say "    → 網の問題なので、失敗として記録しません。数分で消える状態です。"
      release_gate_tree
      return 3
    fi
    filled=$((filled + 1))
  done <<< "$(npm_roots "$DIR" "$ref")"
  say "  依存: 門の木で $filled 本入れた (**動いている木からは借りない**)"

  if [ "$scope" = branch ]; then
    say "  門の範囲: branch（main の先頭だった版なので必須の点検は済んでいる。ここでは依存が入ることだけを見る。起動と健全性は入れ替えの約束で見る）"
    return 0
  fi

  if [ -n "${MYQM_GATE_TESTS:-}" ]; then
    read -r -a gate_tests <<< "$MYQM_GATE_TESTS"
  else
    shopt -s nullglob
    gate_tests=( "$tree"/deploy/layers/amate/test/*.test.ts )
    shopt -u nullglob
  fi
  allow="${MYQM_GATE_ALLOW:-}"
  if [ "$scope" = host ]; then
    allow="covered by CI${allow:+|$allow}"
    say "  門の範囲: host（CI が同じ commit で通した段は走らせず、この機械でしか確かめられない段だけを走らせる）"
  else
    scope=""
    say "  門の範囲: full（CI と同じ段もこの機械で走らせる）"
  fi
  say "  門を通す (動いている木には触っていない): $tree"
  ( cd "$tree" && MYQM_DIR="$tree" QM_CHECK_SCOPE="$scope" MYQM_GATE_ALLOW="$allow" \
    bash "$gate" ${gate_tests[@]+"${gate_tests[@]}"} ) 2>&1 |
    sed 's/^/    /'
  rc="${PIPESTATUS[0]}"
  if [ "$rc" != 0 ]; then
    release_gate_tree
  fi
  return "$rc"
}

if [ "$MODE" = rollback ]; then
  step "手で巻き戻す: $TARGET"
  [ "$DRY" = 1 ] && { say "  (dry-run) swap_to $TARGET して verify する"; exit 0; }
  rollback_verified "$TARGET" || { say "✗ **巻き戻した先も生きていない。人が要る。**"; exit 1; }
  say "✓ $TARGET に戻り、生きている"
  if [ "$(git -C "$DIR" rev-parse --verify --quiet "$TARGET^{commit}" 2>/dev/null)" = "$OLD_SHA" ]; then
    say "  既に $TARGET に居た。**落ちた版として記録しません**"
  else
    remember_failure "$OLD_SHA" "人が巻き戻した" || true
    owe_observation "$(git -C "$DIR" rev-parse HEAD)"
    say "    → 番はこの版を自動では戻しません。戻すなら MYQM_RETRY=1"
  fi
  exit 0
fi

step "いま居る場所"
say "  $OLD_REF ($(git -C "$DIR" rev-parse --short HEAD))"
say "  戻り先はこの sha: $OLD_SHA"

recover_half_swapped || true

step "入れ替える前に、いまが生きているか"
if ! verify "入れ替え前" 30; then
  say "✗ **入れ替える前から期待どおりでない。** 入れ替えない。"
  say "    → いまの不調を先に直す。壊れた土台の上で入れ替えると、"
  say "      落ちたのが新しい版のせいか分からなくなる。"
  exit 1
fi

if [ "$DRY" = 1 ]; then
  step "dry-run"
  say "  別の木で門 → 緑なら swap_to $TARGET → verify → 駄目なら swap_to $OLD_SHA → verify"
  exit 0
fi

step "門を通す: $TARGET"
if [ "${MYQM_GATE:-1}" = "0" ]; then
  say "  門を飛ばした (MYQM_GATE=0)。**走らせなかったものを通ったと読まないこと**"
else
  gate_elsewhere "$TARGET"; gate_rc=$?
  if env_failure "$gate_rc"; then
    step "結果"
    say "  ✗ **門の判定が出ていない (rc=$gate_rc)。** 入れ替えていない ($OLD_SHA)。"
    say "    → これはこの版の欠陥ではないので、失敗として記録しません。"
    say "      前提を直せば、同じ版をそのまま試せます。"
    exit 1
  fi
  if [ "$gate_rc" != 0 ]; then
    step "結果"
    say "  ✗ 門が赤いので入れ替えていない。**動いている木は 1 度も動かしていない ($OLD_SHA)。**"
    remember_failure "$TARGET" "門が赤い"
    exit 1
  fi
fi

step "動いている DB と噛み合うか: $TARGET"
if [ "${MYQM_DRIFT:-1}" = "0" ]; then
  say "  噛み合いを飛ばした (MYQM_DRIFT=0)。**走らせなかったものを通ったと読まないこと**"
elif [ -z "${GATE_TREE:-}" ]; then
  say "  門の木が無いので噛み合いを見ていない。**入れ替えてから分かることになる**"
else
  bash "$GATE_TREE/deploy/layers/amate/check-migration-drift.sh" "$GATE_TREE" 2>&1 | sed 's/^/  /'
  drift_rc="${PIPESTATUS[0]}"
  if [ "$drift_rc" = 1 ]; then
    step "結果"
    say "  ✗ **この版のマイグレーションが、動いている DB の記録と食い違う。**"
    say "    入れ替えれば起動時の照合で落ちる。**動いている木は 1 度も動かしていない ($OLD_SHA)。**"
    remember_failure "$TARGET" "DB の記録と食い違う"
    exit 1
  fi
  if [ "$drift_rc" != 0 ]; then
    say "  噛み合いの判定が出ていない (rc=$drift_rc)。**通ったとは読まない**"
  fi
fi

if [ -n "$SLOT_DIRS" ]; then
  step "src が変わっていないか: $TARGET"
  git -C "$DIR" diff --quiet "$OLD_SHA" "$TARGET" -- src ':(exclude)src/*.test.ts' 2>&1 | sed 's/^/  /'
  case "${PIPESTATUS[0]}" in
    0) KIND=parallel; say "  src が変わっていないので、新旧を並べて入れ替える" ;;
    1) say "  src が変わっている。**止める入れ替えにする**" ;;
    *) say "  見分けが出ていない。**止める入れ替えにする**" ;;
  esac
fi

step "再起動の前に建てる: $TARGET"
prebuild_in_gate "$TARGET"

if [ "$KIND" = parallel ]; then
  parallel_swap "$TARGET"; swap_rc=$?
  trap - TERM INT
  step "結果"
  if [ "$swap_rc" = 0 ]; then
    NEW_SHA="$(git -C "$DIR" rev-parse HEAD)"
    say "  ✓ 新旧を並べて入れ替えた  ${OLD_SHA} → ${NEW_SHA}（入口の先は ${DIR}）"
    owe_observation "${NEW_SHA}"
    say "  古い側は止めた。戻すなら止める入れ替えで: canary.sh --rollback-to $OLD_SHA"
    exit 0
  fi
  if [ "$FRONT_BACK_FAILED" = 1 ]; then
    say "✗ **入口を古い側へ戻せていない。人が要る。**"
    say "    → start-all.sh front-target で向け先を見て、front-point <古い側の公開の口> で戻す"
  fi
  [ "$FRONT_BACK_FAILED" = 1 ] && exit 1
  env_failure "$swap_rc" || remember_failure "$TARGET" "並べた新しい側が約束を満たさなかった" || true
  say "  ✗ 入れ替えていない。入口は古い側 ($OLD_SHA) のまま"
  exit 1
fi

step "入れ替える: $TARGET"
if [ -n "$SLOT_DIRS" ] && ask "$DIR" front-hold; then
  HELD="$DIR"
  say "  入口は、入れ替えの間に来た要求を新しい版の健全性が通るまで待たせる"
fi
swap_to "$TARGET"; swap_rc=$?
if [ "$swap_rc" = 2 ]; then
  say "✗ 再起動の前に止めた。**動いている版は再起動していない。**"
  exit 2
fi
if [ "$swap_rc" != 0 ]; then
  say "✗ 入れ替えの手順が落ちた。戻す。"
  env_failure "$swap_rc" || remember_failure "$TARGET" "入れ替えの手順が落ちた" || true
  if rollback_verified "$OLD_SHA"; then
    say "✓ $OLD_SHA に戻り、生きている"
  else
    say "✗ **巻き戻した先も生きていない。人が要る。**"
    say "    → git -C $DIR switch --detach $OLD_SHA"
    say "      $(restart_command)"
  fi
  exit 1
fi

step "新しい版が立ち上がったか"
if verify "入れ替え後" "$DEADLINE"; then
  NEW_SHA="$(git -C "$DIR" rev-parse HEAD)"
  step "結果"
  say "  ✓ 入れ替えた  $OLD_SHA → $NEW_SHA"
  owe_observation "$NEW_SHA"
  say "  枝から外れて detached になっている。戻すなら:"
  say "    git -C $DIR switch $OLD_REF     （$OLD_REF がまだ $OLD_SHA を指すとき）"
  say "  巻き戻すなら: canary.sh --rollback-to $OLD_SHA"
  exit 0
fi

step "巻き戻す"
say "  新しい版が立ち上がらなかった。$OLD_SHA に戻す。"
remember_failure "$TARGET" "入れ替え後に面が動かなかった"
if rollback_verified "$OLD_SHA"; then
  say "✓ 巻き戻した。$OLD_SHA は生きている。**入れ替えは失敗として記録すること。**"
  exit 1
fi
say "✗ **巻き戻した先も生きていない。人が要る。**"
say "    → git -C $DIR switch --detach $OLD_SHA"
say "      $(restart_command)"
say "      それでも駄目なら start-all.sh を母艦の画面から打つ"
exit 1
