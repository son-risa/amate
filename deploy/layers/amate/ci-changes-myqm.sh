#!/usr/bin/env bash
set -euo pipefail

files="$(cat)"
if [ -z "$files" ]; then
  echo "no changed file listed" >&2
  echo true
  exit 0
fi
touched="$(grep -E '^deploy/layers/amate/sandbox/skills/myqm-ops/|^deploy/layers/amate/[^/]+\.(sh|ts)$|^deploy/layers/amate/test/(layer-skills\.test|route-tables)\.ts$|^(package|package-lock)\.json$|^\.node-version$|^\.github/workflows/' <<< "$files" || true)"
if [ -z "$touched" ]; then
  echo "nothing the myqm-ops self-tests run changed" >&2
  echo false
else
  echo "the myqm-ops self-tests' inputs changed: $(wc -l <<< "$touched" | tr -d ' ') file(s), first: $(head -n 1 <<< "$touched")" >&2
  echo true
fi
