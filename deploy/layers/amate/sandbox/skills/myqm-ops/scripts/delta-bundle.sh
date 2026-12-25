#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
BEFORE="${1:-}"
AFTER="${2:-}"
UPSTREAM="${3:-}"
[ -n "$BEFORE" ] && [ -n "$AFTER" ] && [ -n "$UPSTREAM" ] || {
  printf '  ✗ 使い方: delta-bundle.sh <取り込む前の木> <取り込んだ木> <取り込む上流の sha>\n' >&2
  exit 2
}
MAINLINE="$(git -C "$BEFORE" rev-parse --verify HEAD)" || { printf '  ✗ 前の木の HEAD が読めない: %s\n' "$BEFORE" >&2; exit 2; }

T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
MYQM_DIR="$AFTER" bash "$HERE/upstream-changes.sh" "$MAINLINE" "$UPSTREAM" > "$T/changes" || exit 2
bash "$HERE/req-delta.sh" "$BEFORE" "$AFTER" > "$T/req"
[ "$?" -le 1 ] || exit 2

cat "$T/changes"
awk 'substr($0, 1, 2) == "- " { print "req-hole\t" substr($0, 3) }' "$T/req"
