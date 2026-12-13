#!/usr/bin/env bash
set -euo pipefail

files="$(cat)"
if [ -z "$files" ]; then
  echo "no changed file listed" >&2
  echo true
  exit 0
fi
outside="$(grep -v -e '^deploy/layers/amate/' -e '^\.vicara/' <<< "$files" || true)"
if [ -z "$outside" ]; then
  echo "every changed file is under deploy/layers/amate/ or .vicara/" >&2
  echo false
else
  echo "changed outside the layer: $(wc -l <<< "$outside" | tr -d ' ') file(s), first: $(head -n 1 <<< "$outside")" >&2
  echo true
fi
