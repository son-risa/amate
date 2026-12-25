#!/usr/bin/env bash

LAYER_DIR="deploy/layers/amate/"
VICARA_DIR=".vicara/"
LAYER_MAINLINE="production"

changed_since_mainline() {
  local base out
  base="$(git merge-base HEAD "refs/remotes/origin/$LAYER_MAINLINE" 2>/dev/null)" || return 1
  out="$(
    git diff --no-renames --name-only "$base" HEAD &&
      git diff --no-renames --name-only HEAD &&
      git diff --no-renames --cached --name-only &&
      git ls-files --others --exclude-standard
  )" || return 1
  printf '%s\n' "$out" | sort -u
}

resolve_base() {
  local best merge_head_path parent parent_base
  [ ! -e "$(git rev-parse --git-path info/grafts)" ] && [ -z "${GIT_GRAFT_FILE:-}" ] || return 1
  export GIT_NO_REPLACE_OBJECTS=1
  best="$(git merge-base HEAD upstream/main 2>/dev/null)" || return 1
  merge_head_path="$(git rev-parse --git-path MERGE_HEAD)"
  [ -f "$merge_head_path" ] || { printf '%s\n' "$best"; return 0; }
  while read -r parent; do
    [ -n "$parent" ] || continue
    parent_base="$(git merge-base "$parent" upstream/main 2>/dev/null)" || continue
    if git merge-base --is-ancestor "$best" "$parent_base"; then best="$parent_base"; fi
  done < "$merge_head_path"
  printf '%s\n' "$best"
}
