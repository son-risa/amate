#!/usr/bin/env bash
set -uo pipefail

cd "$(dirname "$0")/../../.."

MIRROR="${1:-main}"

if ! git rev-parse --verify --quiet upstream/main >/dev/null 2>&1; then
  echo "check-upstream-sync: no upstream/main. Fetch upstream first: git fetch upstream" >&2
  exit 2
fi

fail=0
target="$(git rev-parse --short upstream/main)"
fetched="$(git log -1 --format=%cI upstream/main)"

extra="$(git rev-list --count upstream/main.."$MIRROR")"
if [ "$extra" -ne 0 ]; then
  echo "check-upstream-sync: $MIRROR carries $extra commit(s) upstream does not — it is upstream's mirror" >&2
  echo "  look: git log --oneline upstream/main..$MIRROR" >&2
  fail=1
fi

behind="$(git rev-list --count "$MIRROR"..upstream/main)"
if [ "$behind" -ne 0 ]; then
  echo "check-upstream-sync: $MIRROR is $behind commit(s) behind upstream/main" >&2
  echo "  fix: git switch $MIRROR && git merge --ff-only upstream/main && git push origin $MIRROR" >&2
  fail=1
fi

work="$(git rev-parse --abbrev-ref HEAD)"
if [ "$work" != "$MIRROR" ]; then
  missing="$(git rev-list --count "$work"..upstream/main)"
  if [ "$missing" -ne 0 ]; then
    echo "check-upstream-sync: $work is missing $missing upstream commit(s)" >&2
    echo "  fix: git switch $work && git merge upstream/main" >&2
    fail=1
  fi
fi

if [ "$fail" -eq 0 ]; then
  if [ "$work" = "$MIRROR" ]; then
    echo "check-upstream-sync: $MIRROR carries upstream/main $target (fetched $fetched)"
  else
    echo "check-upstream-sync: $MIRROR and $work both carry upstream/main $target (fetched $fetched)"
  fi
fi

exit "$fail"
