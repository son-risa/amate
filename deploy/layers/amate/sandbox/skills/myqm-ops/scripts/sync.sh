#!/usr/bin/env bash
set -uo pipefail

MODE=merge
[ "${1:-}" = "--check" ] && MODE=check
PLAN=0
[ "${1:-}" = "--plan" ] && { MODE=check; PLAN=1; }
LIGHT_WEBUI="${MYQM_LIGHT_WEBUI:-0}"
LIGHT_LIST="$(dirname "$0")/../web-ui-light-tests.txt"

DIR="${MYQM_DIR:-}"
[ -n "$DIR" ] || {
  printf '  %s\n' "✗ MYQM_DIR が無い"
  printf '      → %s\n' "myqm の作業木を指す。**既定値は置かない** — 別の木を黙って触るより、止まるほうがよい"
  exit 2
}
UPSTREAM_REMOTE="${MYQM_UPSTREAM_REMOTE:-upstream}"
UPSTREAM_REF="${MYQM_UPSTREAM_REF:-upstream/main}"
MAINLINE="${MYQM_SYNC_BASE:-refs/remotes/origin/main}"
. "$(dirname "$0")/worktree.sh"
BRANCH="$(sync_branch)"

say()  { printf '  %s\n' "$*"; }
step() { printf '\n  ── %s ──\n' "$*"; }

worktree_top "$DIR" || { say "✗ 作業木が無い: $DIR"; say "    → MYQM_DIR を立てる"; exit 2; }
g() { git -C "$DIR" "$@"; }
DIR="$(g rev-parse --show-toplevel)"
RED_ROWS="$DIR/deploy/layers/amate/red-rows.ts"

CHECKS=(
  ".|node --test deploy/layers/amate/test/*.test.ts"
  "plugins/web-ui|node --test test/bare-copy.test.ts test/i18n-source.test.ts test/i18n.test.ts test/rendered-ja.test.ts test/admin/i18n.test.ts test/admin/operator-data-i18n.test.ts test/admin/dense-list-i18n.test.ts"
  "plugins/auth|node --test test/i18n.test.ts"
  ".|node --test test/plugin-env-readers.test.ts"
  ".|npm run -s lint:ox"
  ".|npm run -s lint"
  ".|npm run -s format:check"
  ".|npm run -s typecheck"
  "plugins/auth|npm run -s typecheck"
  "plugins/portal|npm run -s typecheck"
  "plugins/web-ui|npm run -s typecheck"
)

if [ "$LIGHT_WEBUI" = 1 ]; then
  [ -s "$LIGHT_LIST" ] || { printf '  %s\n' "✗ web-ui の軽い門の一覧が無い: $LIGHT_LIST"; exit 2; }
  light=()
  for entry in "${CHECKS[@]}"; do
    [ "${entry%%|*}" = plugins/web-ui ] && [ "${entry#*|}" != "npm run -s typecheck" ] && continue
    light+=("$entry")
  done
  while IFS= read -r t; do [ -n "$t" ] && light+=("plugins/web-ui|node --test --test-concurrency=1 $(printf '%q' "test/$t.test.ts")"); done < "$LIGHT_LIST"
  CHECKS=("${light[@]}")
fi

changed_since() {
  { g diff -z --name-only "$1" --; g ls-files -z --others --exclude-standard; } | sort -zu
}

check_now() {
  step "取り込みの直後に、約束が消えていないかを確かめる"
  local unmerged
  unmerged="$(g diff --name-only --diff-filter=U)"
  if [ -n "$unmerged" ]; then
    say "✗ 衝突が解けていない file が在る。点検は解いた後に回す"
    printf '%s\n' "$unmerged" | sed 's/^/      /'
    return 2
  fi
  local marked
  marked="$(changed_since "$MAINLINE" | conflict_marked "$DIR")"
  if [ -n "$marked" ]; then
    say "✗ 衝突の印が残っている file が在る"
    printf '%s\n' "$marked" | sed 's/^/      /'
    return 2
  fi
  local logs failed=0 entry at cmd shown log t0 rc newup oldup plugin tests n promised list
  logs="$(mktemp -d "${TMPDIR:-/tmp}/myqm-sync-check.XXXXXX")"
  local checks=("${CHECKS[@]}")
  newup="$(g rev-parse -q --verify MERGE_HEAD || g merge-base HEAD "$UPSTREAM_REF")"
  oldup="$([ -n "$newup" ] && g merge-base "$MAINLINE" "$newup")"
  if [ -z "$newup" ] || [ -z "$oldup" ]; then
    say "✗ 取り込んだ上流の範囲が引けない: $MAINLINE / $UPSTREAM_REF"
    return 2
  fi
  promise_tests() {
    [ -f "$DIR/deploy/layers/amate/new-surface.ts" ] || return 0
    (cd "$DIR" && env -u NODE_TEST_CONTEXT node deploy/layers/amate/new-surface.ts --promise-tests "$1")
  }
  tests_between() {
    g diff -z --name-only --diff-filter=AMR "$1" "$2" -- "$3" |
      while IFS= read -r -d '' t; do case "$t" in *.test.ts) [ -f "$DIR/$t" ] && printf '%s\n' "${t#"$4"}" ;; esac; done
  }
  upstream_tests() { tests_between "$oldup" "$newup" "$1" "$2"; }
  fork_tests() { tests_between "$newup" HEAD "$1" "$2"; }
  as_args() {
    list="$(grep -v '^$' | sort -u)"
    while IFS= read -r t; do
      say "  ✗ 名前に glob の字を含む試験は node --test が glob として読み、黙って走らない: $t" && failed=1
    done < <(grep -E '[][*?{}()]' <<< "$list")
    list="$(grep -vE '[][*?{}()]' <<< "$list" || true)"
    n="$(grep -c . <<< "$list" || true)"
    tests="$(while IFS= read -r t; do [ -n "$t" ] && printf '%q ' "$t"; done <<< "$list")"
  }
  promised="$(promise_tests .)" || { say "  ✗ 約束の台帳が名指す試験を引けない: node deploy/layers/amate/new-surface.ts --promise-tests ."; failed=1; }
  as_args < <(upstream_tests test ""; fork_tests test ""; printf '%s\n' "$promised")
  [ "$n" -gt 0 ] && checks+=(".|node scripts/run-pg-tests.mjs --jobs 2 ${tests% }")
  say "  core: 上流がこの取り込みで足したか変えた試験、fork が足したか変えた試験、約束の台帳が名指す試験 $n 本"
  if [ "$LIGHT_WEBUI" = 1 ]; then
    e2e="$( (upstream_tests cli/test cli/; fork_tests cli/test cli/) | grep -c '^test/e2e/' || true)"
    as_args < <( (upstream_tests cli/test cli/; fork_tests cli/test cli/) | grep -v '^test/e2e/')
    say "  cli: 本番機の摘み（MYQM_LIGHT_WEBUI=1）で、本物の docker を立てる e2e の試験 $e2e 本は CI に任せる"
  else
    as_args < <(upstream_tests cli/test cli/; fork_tests cli/test cli/)
  fi
  [ "$n" -gt 0 ] && checks+=("cli|node --test ${tests% }")
  say "  cli: 上流がこの取り込みで足したか変えた試験と、fork が足したか変えた試験 $n 本"
  for plugin in auth portal web-ui; do
    if [ "$plugin" != web-ui ] && [ -n "$(g diff --name-only "$oldup" "$newup" -- "plugins/$plugin")" ]; then
      checks+=("plugins/$plugin|npm test --silent")
      say "  plugins/$plugin: 上流がこの取り込みで触ったので、試験を全部走らせる（fork だけが持つ試験も拾う）"
      continue
    fi
    promised="$(promise_tests "plugins/$plugin")" || { say "  ✗ 約束の台帳が名指す試験を引けない: node deploy/layers/amate/new-surface.ts --promise-tests plugins/$plugin"; failed=1; }
    as_args < <(upstream_tests "plugins/$plugin/test" "plugins/$plugin/"; fork_tests "plugins/$plugin/test" "plugins/$plugin/"; printf '%s\n' "$promised")
    if [ "$plugin" = web-ui ] && [ "$LIGHT_WEBUI" = 1 ]; then
      say "  plugins/web-ui: 本番機の摘み（MYQM_LIGHT_WEBUI=1）で、上流が変えた試験・fork が足したか変えた試験・台帳の試験 $n 本は CI に任せる。軽い門 $(grep -c . "$LIGHT_LIST") 本は上の一覧で 1 本ずつ回す"
      continue
    fi
    [ "$n" -gt 0 ] && checks+=("plugins/$plugin|node --test ${tests% }")
    say "  plugins/$plugin: 上流がこの取り込みで足したか変えた試験、fork が足したか変えた試験、約束の台帳が名指す試験 $n 本"
  done
  if [ "$PLAN" = 1 ]; then
    for entry in "${checks[@]}"; do say "  plan  ${entry%%|*}  ${entry#*|}"; done
    return 0
  fi
  for entry in "${checks[@]}"; do
    at="${entry%%|*}"; cmd="${entry#*|}"
    log="$logs/$(printf '%s %s' "$at" "$cmd" | tr -c 'A-Za-z0-9' '_' | cut -c1-120).log"
    shown="$cmd"
    [ -f "$RED_ROWS" ] && case "$cmd" in "node --test "*) cmd="node --test --test-reporter=spec --test-reporter-destination=stdout --test-reporter=$(printf '%q' "$RED_ROWS") --test-reporter-destination=$(printf '%q' "$log.red") ${cmd#node --test }" ;; esac
    t0="$(date +%s)"
    (cd "$DIR/$at" && env -i PATH="$PATH" HOME="$HOME" TMPDIR="${TMPDIR:-/tmp}" LANG="${LANG:-C}" USER="${USER:-}" ${DOCKER_HOST+"DOCKER_HOST=$DOCKER_HOST"} ${DOCKER_CONTEXT+"DOCKER_CONTEXT=$DOCKER_CONTEXT"} ${DOCKER_CONFIG+"DOCKER_CONFIG=$DOCKER_CONFIG"} ${VOLTA_HOME+"VOLTA_HOME=$VOLTA_HOME"} ${SSH_AUTH_SOCK+"SSH_AUTH_SOCK=$SSH_AUTH_SOCK"} ${MYQM_TEST_DATABASE_URL+"DATABASE_URL=$MYQM_TEST_DATABASE_URL"} NO_COLOR=1 NODE_ENV=test nice -n 19 bash -O failglob -c "$cmd") > "$log" 2>&1
    rc=$?
    if [ "$rc" -eq 0 ]; then
      say "  ✓ $(( $(date +%s) - t0 ))秒  $at  $shown"
    else
      failed=1
      say "  ✗ $(( $(date +%s) - t0 ))秒  $at  $shown  (rc=$rc)"
      grep -E '^[[:space:]]*(not ok|✖)' "$log" | sed 's/^/        /'
      say "      全体: $log"
    fi
  done
  step "この取り込みで消えた、fork が足していた行"
  if (cd "$DIR" && env -u NODE_TEST_CONTEXT node deploy/layers/amate/fork-lines-lost.ts "$oldup" "$MAINLINE" "$newup") > "$logs/fork-lines-lost.tsv" 2> "$logs/fork-lines-lost.log"; then
    sed 's/^/    /' "$logs/fork-lines-lost.log"
    say "    → test の行は、どちらの版にもあったのに消えた試験。ほかは 1 行ずつ「書き換えて残した・機能ごと消えた・落とした」に分け、落とした行は戻す: $logs/fork-lines-lost.tsv"
  else
    failed=1
    say "  ✗ 消えた行を数えられない"
    sed 's/^/      /' "$logs/fork-lines-lost.log"
  fi
  step "上流が新しく足した面と、それを見る門"
  (cd "$DIR" && env -u NODE_TEST_CONTEXT NO_COLOR=1 node deploy/layers/amate/new-surface.ts "$oldup" "$newup" "$MAINLINE") > "$logs/new-surface.log" 2>&1
  rc=$?
  sed 's/^/    /' "$logs/new-surface.log"
  [ "$rc" -eq 0 ] || failed=1
  say ""
  if [ "$failed" -eq 0 ]; then
    say "  ✓ 点検はすべて通った。記録: $logs"
    say "    → 次は gate.sh。通ってから push すること"
    return 0
  fi
  say "  赤の一覧: node deploy/layers/amate/cut-card.ts $logs"
  say "  ✗ **点検が赤い。直してから commit・push する。** 門に言われてから直すと往復が増える"
  return 1
}

bash "$(dirname "$0")/observe.sh" --owed
if [ "$?" = 1 ] && [ "$MODE" = merge ]; then
  say "    → **観測していない本番の上に取り込みを始めない。** 観測を記録してから呼ぶこと"
  exit 2
fi

if [ "$MODE" = check ]; then
  g rev-parse --verify --quiet "$MAINLINE^{commit}" > /dev/null || { say "✗ ref が解決できない: $MAINLINE"; exit 2; }
  check_now
  exit $?
fi

step "ここがどの repo か"
origin="$(g remote get-url origin 2>/dev/null || echo none)"
say "  origin: $origin"
case "$origin" in
  *yc-software/qm*)
    say "✗ **ここは上流そのものである。** repo は自分自身から merge できない。"
    say "    → fork の作業木を指すこと (MYQM_DIR)"
    exit 2 ;;
esac

g remote get-url "$UPSTREAM_REMOTE" >/dev/null 2>&1 || {
  say "✗ remote '$UPSTREAM_REMOTE' が無い"
  say "    → git -C \$DIR remote add \$UPSTREAM_REMOTE <上流 qm の URL>"
  say "      上流は https://github.com/yc-software/qm (ssh の URL でもよい)"
  exit 2; }

g diff --quiet && g diff --cached --quiet || {
  say "✗ 作業木が汚れている。**こちらでは片づけない。**"
  say "    → commit するか stash してから呼ぶこと"
  exit 2; }

step "取ってくる"
g fetch "$UPSTREAM_REMOTE" --quiet 2>&1 | sed 's/^/    /'
g fetch origin --quiet 2>&1 | sed 's/^/    /'

for ref in "$UPSTREAM_REF" "$MAINLINE"; do
  g rev-parse --verify --quiet "$ref^{commit}" > /dev/null || {
    say "✗ ref が解決できない: $ref"
    say "    → 解決できない ref を「取り込むものが無い」と読むと、**毎回黙って何もしない**。"
    say "      MYQM_UPSTREAM_REF / MYQM_SYNC_BASE と remote の名前を確かめること"
    exit 2
  }
done

BASE_SHA="$(g rev-parse "$MAINLINE")"
RANGE="$(g log --oneline "$MAINLINE..$UPSTREAM_REF" 2>/dev/null | wc -l | tr -d ' ')"
say "  本線 $MAINLINE = $(g rev-parse --short "$BASE_SHA")"
say "  上流 $UPSTREAM_REF = $(g rev-parse --short "$UPSTREAM_REF")"
say "  取り込む commit: $RANGE 本"

if [ "$RANGE" = "0" ]; then
  say ""
  say "  ✓ 取り込むものが無い。枝も作らない。"
  exit 0
fi

step "枝を切る: $BRANCH"
RUNLOG="$(mktemp -d "${TMPDIR:-/tmp}/myqm-sync.XXXXXX")"
g switch --quiet -c "$BRANCH" "$MAINLINE" > "$RUNLOG/switch.log" 2>&1 || { sed 's/^/    /' "$RUNLOG/switch.log"; say "✗ $MAINLINE から $BRANCH を作れない (既に在る?)"; exit 1; }

step "merge する (rebase しない)"
if g merge --no-edit "$UPSTREAM_REF" > "$RUNLOG/merge.log" 2>&1; then
  say "  ✓ 衝突なしで入った"
  say ""
  say "  変わった file: $(g diff --name-only "$BASE_SHA"..HEAD | wc -l | tr -d ' ') 本"
  say "  枝: $BRANCH  **押していない。**"
  check_now
  exit $?
fi

CONFLICTS="$(g diff --name-only --diff-filter=U)"
N="$(printf '%s\n' "$CONFLICTS" | grep -c . || true)"
step "衝突した: $N 本"
say ""
say "  **層の外で衝突している file は、fork が core を触った印である。**"
say "  merge が下手なのではない。層の境界が破れている場所が見えている。"
say ""
printf '%s\n' "$CONFLICTS" | sed 's/^/    /'
say ""
LAYER="${MYQM_LAYER_DIR:-deploy/layers/amate}"
outside="$(printf '%s\n' "$CONFLICTS" | grep -v -e "^$LAYER/" -e "^\.vicara/" | grep -c . || true)"
say "  うち層の外: $outside 本"
say ""
say "  → 1 本ずつ、どちらが起きたのかを決める:"
say "      (a) 組織固有で、core に在るべきでなかった  → 上流側を取り、$LAYER に移す"
say "      (b) core に入るべき直し                    → 通る向きに直し、上流へ送る話にする"
say "  → 上流の新しい形を土台にし、fork の約束を載せて作業木の中で解き、git add する。解いた形はそのまま merge の commit に入れる（fork の差は git の履歴で読める）"
say "  **merge は途中のままにしてある。こちらでは解決しない。**"
say "  → 解いたら、commit の前に \`sync.sh --check\` で約束が消えていないかを確かめる"
exit 1
