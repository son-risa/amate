#!/usr/bin/env bash
set -uo pipefail

cd "$(dirname "$0")/../../.."
source deploy/layers/amate/base.sh
unset NODE_TEST_CONTEXT

FAILURE_MARKS='✖|^not ok|^npm ERR!|error TS[0-9]|^\[(warn|error)\]|[0-9]+:[0-9]+ +error'

refuse_live_mutation_run() {
  local state marker pid tree why
  state="${RATCHET_STATE_DIR:-}"
  why=""
  [ -z "$state" ] && why="RATCHET_STATE_DIR is not set"
  [ -n "$state" ] && [ ! -d "$state" ] && why="RATCHET_STATE_DIR=$state does not exist"
  if [ -n "$why" ]; then
    if [ "${QM_ALLOW_OVERLAP:-}" = "1" ]; then
      printf 'check-all: %s, so a live mutation run cannot be seen; QM_ALLOW_OVERLAP=1 so running blind (recorded on stderr only)\n' "$why" >&2
      return 0
    fi
    printf 'check-all: %s, so a live mutation run cannot be seen; export it (the ratchet plugin does) or set QM_ALLOW_OVERLAP=1 (recorded)\n' "$why" >&2
    exit 3
  fi
  for marker in "$state"/mutation-run*.txt; do
    [ -e "$marker" ] || continue
    tree="$(sed -n 1p "$marker")"
    pid="$(sed -n 2p "$marker")"
    pid="${pid#"${pid%%[![:space:]]*}"}"
    pid="${pid%"${pid##*[![:space:]]}"}"
    [[ "$pid" =~ ^[1-9][0-9]*$ ]] && kill -0 "$pid" 2>/dev/null || continue
    if [ "${QM_ALLOW_OVERLAP:-}" = "1" ]; then
      printf '%s\t%s\t%s\t%s\n' "$(date +%FT%T%z)" "$$" "$marker" "$pid" >>"$state/check-all-overlap.log"
      printf 'check-all: mutation run %s (pid %s) is live in %s; QM_ALLOW_OVERLAP=1 so running anyway (recorded)\n' "$marker" "$pid" "$tree" >&2
      return 0
    fi
    printf 'check-all: mutation run %s (pid %s) is live in %s; refusing to overlap. Wait for it, or set QM_ALLOW_OVERLAP=1 (recorded)\n' "$marker" "$pid" "$tree" >&2
    exit 3
  done
}
refuse_live_mutation_run

fail=0
LOGS="$(mktemp -d)"
trap 'rm -rf "$LOGS"' EXIT

run() {
  local name="$1" marks lines
  shift
  case " ${covered:-} " in
    *" $name "*)
      printf '  %-16s ok, but %s\n' "$name" "$covered_reason"
      return 0
      ;;
  esac
  case " ${skipped:-} " in
    *" $name "*)
      printf '  %-16s SKIPPED\n' "$name"
      return 0
      ;;
  esac
  if "$@" >"$LOGS/$name" 2>&1; then
    if grep -q '^[a-z-]*: skipped — ' "$LOGS/$name"; then
      sed -n 's/^[a-z-]*: skipped — //p' "$LOGS/$name" | while IFS= read -r why; do printf '  %-16s ok, but %s\n' "$name" "$why"; done
    else
      printf '  %-16s ok\n' "$name"
    fi
  else
    printf '  %-16s FAILED\n' "$name"
    marks=$(grep -cE "$FAILURE_MARKS" "$LOGS/$name")
    lines=$(grep -c "" "$LOGS/$name")
    { grep -nE "$FAILURE_MARKS" "$LOGS/$name" || head -6 "$LOGS/$name"; } | sed -n 1,24p | sed 's/^/      /'
    if [ "${marks:-0}" -gt 24 ]; then
      printf '      … %s more marked line(s)\n' "$((marks - 24))"
    elif [ "${marks:-0}" -eq 0 ] && [ "${lines:-0}" -gt 26 ]; then
      printf '      … %s more line(s), no marked line matched\n' "$((lines - 26))"
    fi
    tail -20 "$LOGS/$name" | sed 's/^/      /'
    fail=1
  fi
}

rewrite_generated() {
  local links="${LAYER_DIR}six-lists/links" left
  node "${LAYER_DIR}requirements.ts" --write && node "$links/build.ts" && node "${LAYER_DIR}docs/build.ts" || return 1
  left="$(git status --porcelain -- .vicara/ledger/generated "${LAYER_DIR}README.md" "${LAYER_DIR}docs/generated" "$links/prm-from.json" "$links/routes.txt" "$links/route-promises.json")"
  [ -z "$left" ] && return 0
  printf 'generated files were out of date or are not committed; they are rewritten now, so commit them:\n%s\n' "$left"
  return 1
}

unnamed_test_caps() {
  local links="${LAYER_DIR}six-lists/links"
  node "$links/drift-input.ts" || return 1
  node .generated/req-tools/drift.ts --config "$links/drift.json" --root . --ledger .generated/drift-input --new-out "$LOGS/drift.md"
}

follow_promises() {
  local main
  main="$(git merge-base HEAD refs/remotes/origin/main)" || return 1
  if [ "$(git merge-base HEAD upstream/main)" != "$(git merge-base "$main" upstream/main)" ]; then
    echo "follow: skipped — this change brings in upstream commits, which CI only lists"
    return 0
  fi
  node .generated/req-tools/drift.ts --pr "$main" --root .
}

skipped=""
skip_reason=""
if changed=$(changed_since_mainline) &&
  ! grep -qvE '\.(md|patch)$' <<< "$changed"; then
  skipped="typecheck typecheck:auth typecheck:portal typecheck:web-ui typecheck:cli typecheck:stacks typecheck:layer lint lint:layer lint-ox knip"
  skip_reason="every file changed since origin/$LAYER_MAINLINE is .md or .patch"
fi

covered=""
covered_reason=""
if [ "${QM_CHECK_SCOPE:-}" = host ]; then
  tip="$(git rev-parse --verify --quiet "refs/remotes/origin/$LAYER_MAINLINE^{commit}")"
  if [ -z "$tip" ] || [ "$(git rev-parse HEAD)" != "$tip" ]; then
    printf '  %-16s FAILED — QM_CHECK_SCOPE=host trusts CI only for the tip of origin/%s, and HEAD is not that tip\n' "scope" "$LAYER_MAINLINE"
    exit 1
  fi
  if ! grep -qxF "$tip" <<< "$(git rev-list --first-parent "refs/remotes/origin/main" 2>/dev/null)"; then
    printf '  %-16s FAILED — QM_CHECK_SCOPE=host trusts CI only for a commit that was the tip of origin/main, where CI ran on that exact tree; %s is not one\n' "scope" "$tip"
    exit 1
  fi
  covered="typecheck typecheck:auth typecheck:portal typecheck:web-ui typecheck:cli build:cli typecheck:stacks typecheck:layer generated unnamed-caps follow clauses tests:stacks lint lint:layer lint-ox knip prettier tests:counts tests:web-ui tests"
  covered_reason="covered by CI: origin/$LAYER_MAINLINE takes only a commit every required CI job passed"
fi

run typecheck npm run typecheck --silent
for config in plugins/*/tsconfig.json; do
  pkg="$(basename "$(dirname "$config")")"
  run "typecheck:$pkg" npm --prefix "plugins/$pkg" run typecheck --silent
done
run typecheck:cli npm --prefix cli run typecheck --silent
run build:cli npm --prefix cli run build --silent
run typecheck:stacks npm run typecheck:contract --silent
run req-tools bash deploy/layers/amate/six-lists/links/req-tools.sh
run typecheck:layer npx tsc -p deploy/layers/amate/tsconfig.json --noEmit
run generated rewrite_generated
run unnamed-caps unnamed_test_caps
run follow follow_promises
run clauses node "${LAYER_DIR}six-lists/clauses.ts" "$(git merge-base HEAD refs/remotes/origin/main)"
[ "${QM_CHECK_SCOPE:-}" = host ] || run pages node site/page-sources.ts
shopt -s nullglob
stack_tests=(deploy/stacks/*/test/*.test.ts)
layer_tests=(deploy/layers/amate/test/*.test.ts)
shopt -u nullglob
if [ "${#stack_tests[@]}" -eq 0 ]; then
  printf '  %-16s FAILED — deploy/stacks/*/test/*.test.ts matched no files\n' "tests:stacks"
  fail=1
else
  run tests:stacks node --test "${stack_tests[@]}"
fi
if [ "${#layer_tests[@]}" -eq 0 ]; then
  printf '  %-16s FAILED — deploy/layers/amate/test/*.test.ts matched no files\n' "tests:layer"
  fail=1
elif [ "${QM_CHECK_SCOPE:-}" = host ]; then
  host_layer_tests=()
  db_layer_tests=()
  for t in "${layer_tests[@]}"; do
    if awk '/^import /{type = /^import type /} /^(import|\}) .*from "(\.\.\/)+test\/support\/test-database\.ts";$/ && !type{found = 1; exit} END{exit !found}' "$t"; then
      db_layer_tests+=("$t")
    else
      host_layer_tests+=("$t")
    fi
  done
  if [ "${#db_layer_tests[@]}" -gt 0 ]; then
    printf '  %-16s ok, but covered by CI: layer-gates runs these %s of %s layer test file(s) with Postgres, and this machine has none\n' \
      "tests:layer:db" "${#db_layer_tests[@]}" "${#layer_tests[@]}"
  fi
  if [ "${#host_layer_tests[@]}" -eq 0 ]; then
    printf '  %-16s FAILED — every layer test imports test/support/test-database.ts, so this machine runs none of them\n' "tests:layer"
    fail=1
  else
    run tests:layer node --test "${host_layer_tests[@]}"
  fi
else
  run tests:layer node --test "${layer_tests[@]}"
fi
run lint npm run lint --silent
run lint:layer npx eslint --no-ignore deploy/layers/amate
run lint-ox npm run lint:ox --silent
run knip npm run lint:knip --silent
run prettier npx prettier --check .
run tests:counts node --test test/plugin-env-readers.test.ts test/i18n-surfaces.test.ts
run tests:web-ui npm --prefix plugins/web-ui test --silent

if [ "$#" -eq 0 ]; then
  printf '  %-16s NOT RUN — pass test files as arguments\n' "tests"
  fail=1
else
  missing=""
  foreign=""
  named=()
  root="$(pwd -P)"
  for f in "$@"; do
    holder="$(cd "$(dirname -- "$f")" 2>/dev/null && pwd -P)" || holder=""
    case "$holder" in
      "$root") f="$(basename -- "$f")" ;;
      "$root"/*) f="${holder#"$root"/}/$(basename -- "$f")" ;;
      *)
        missing="${missing} $f"
        continue
        ;;
    esac
    named+=("$f")
    [ -f "$f" ] || missing="${missing} $f"
    case "$(printf '%s' "$f" | tr '[:upper:]' '[:lower:]')" in
      plugins/*) foreign="${foreign} $f" ;;
    esac
  done
  set -- ${named[@]+"${named[@]}"}
  if [ -n "$missing" ]; then
    printf '  %-16s FAILED — no such test file:%s\n' "tests" "$missing"
    fail=1
  elif [ -n "$foreign" ]; then
    printf '  %-16s FAILED — a plugin package sets env its tests need:%s\n' "tests" "$foreign"
    printf '  %-16s run them as "npm test" inside that package instead\n' ""
    fail=1
  else
    run "tests" node --experimental-test-module-mocks --test "$@"
  fi
fi

if [ "$fail" -eq 0 ]; then
  untracked=$(git -c core.quotePath=false ls-files --others --exclude-standard -- ":!$LAYER_DIR" ":!$VICARA_DIR" | wc -l | tr -d ' ')
  echo
  echo "  green here counted:"
  if [ -n "${skipped:-}" ]; then
    printf '    %s check(s) SKIPPED — %s\n' "$(printf '%s\n' ${skipped:-} | wc -l | tr -d ' ')" "${skip_reason:-}"
    printf '    green here does not mean they passed; CI runs them all\n'
  fi
  printf '    %s untracked file(s) outside %s and %s — no gate here sees those\n' "$untracked" "$LAYER_DIR" "$VICARA_DIR"
fi

exit "$fail"
