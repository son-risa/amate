#!/usr/bin/env bash
worktree_top() {
  local top
  top="$(git -C "$1" rev-parse --show-toplevel 2> /dev/null)" || return 1
  [ "$top" -ef "$1" ]
}

worktree_shared() {
  local common
  common="$(git -C "$1" rev-parse --path-format=absolute --git-common-dir 2> /dev/null)" || return 1
  [ ! "$common" -ef "$1/.git" ]
}

index_git() {
  env -u GIT_DIR -u GIT_WORK_TREE -u GIT_CONFIG_PARAMETERS -u GIT_CONFIG_COUNT -u GIT_ICASE_PATHSPECS \
    -u GIT_GLOB_PATHSPECS -u GIT_NOGLOB_PATHSPECS -u GIT_LITERAL_PATHSPECS GIT_ATTR_NOSYSTEM=1 GIT_INDEX_FILE="$1" git "${@:2}"
}

stray_listing() {
  local index="$1" key root tracked attributes excludes
  local -a unfiltered=(-c core.ignorecase=false -c core.autocrlf=false -c core.attributesFile=/dev/null -c core.excludesFile=/dev/null) spec=() walked=() locked=()
  shopt -s nullglob dotglob
  for root in src db skills-seed fly/tools plugins/*/skills plugins/web-ui/public deploy/layers/*/sandbox; do
    if [ -e "$root" ] || [ -L "$root" ]; then walked+=("$root"); spec+=(":(top,literal)$root"); fi
  done
  index_git "$index" read-tree HEAD || return
  tracked="$(set -o pipefail; index_git "$index" ls-files -z | tr '\n\0' '\001\n')" || return
  while IFS= read -r key; do
    key="${key#filter.}"
    unfiltered+=(-c "filter.${key%.*}.clean=" -c "filter.${key%.*}.process=" -c "filter.${key%.*}.required=false")
  done < <(index_git "$index" config --name-only --get-regexp '^filter\.')
  while IFS= read -r root; do spec+=(":(top,literal)$root"); done < <(printf '%s\n' "$tracked" | sed 's|/.*||' | LC_ALL=C sort -u)
  while IFS= read -r root; do locked+=(":(top,exclude,literal)${root}node_modules"); done \
    < <(printf '%s\n' "$tracked" | sed -n 's|package-lock\.json$||p')
  printf '%s\n' "$tracked" | command grep '[[:cntrl:]]'
  attributes="$(index_git "$index" rev-parse --git-path info/attributes)" || return
  if [ -s "$attributes" ]; then printf '%s\n' "$attributes"; fi
  excludes="$(index_git "$index" rev-parse --git-path info/exclude)" || return
  if [ -f "$excludes" ] && LC_ALL=C command grep -qvE '^(#.*| *)$' "$excludes"; then printf '%s\n' "$excludes"; fi
  index_git "$index" --attr-source="$(index_git "$index" hash-object -t tree /dev/null)" "${unfiltered[@]}" status --porcelain -z --untracked-files=all --ignored -- "${spec[@]}" ${locked[@]+"${locked[@]}"} |
    tr '\n\0' '\001\n' | STRAY_ROOTS="$(printf '%s\n' ${walked[@]+"${walked[@]}"})" awk '
      BEGIN { n = split(ENVIRON["STRAY_ROOTS"], roots, "\n") }
      NR == FNR { for (d = $0; sub(/\/[^\/]*$/, "", d);) code[d] = 1; next }
      { p = substr($0, 4); keep = substr($0, 1, 2) !~ /^(\?\?|!!)$/ }
      p ~ /(^|\/)\.DS_Store$/ { next }
      match(p, /(^|\/)node_modules\//) { d = substr(p, 1, RSTART - 1); if (d == "" || d in code) keep = 1 }
      { for (i = 1; i <= n; i++) if (roots[i] != "" && (p == roots[i] || index(p, roots[i] "/") == 1)) keep = 1 }
      keep { print p }' <(printf '%s\n' "$tracked") - || return
  index_git "$index" "${unfiltered[@]}" status --porcelain -z --untracked-files=all --ignored=matching -- ":(top)" |
    tr '\n\0' '\001\n' | awk '
      { s = substr($0, 1, 3); p = substr($0, 4) }
      p ~ /(^|\/)(\.DS_Store$|node_modules\/|\.node_modules\.(new|old\.[^\/]+)\/)/ || p == ".husky/_/.gitignore" { next }
      s == "?? " || (s == "!! " && tolower(p) ~ /(^|\/)\.gitignore$/) { print p }' || return
  [ "${#walked[@]}" = 0 ] || find -L "${walked[@]}" \( -name .git -o -path '*/.git/*' \) -prune -print -o ! -type f ! -type d ! -type l -print
}

tree_strays() {
  local index errors listing
  index="$(mktemp)" && errors="$(mktemp)" || return 2
  listing="$(cd "$1" && set -o pipefail && stray_listing "$index" 2> "$errors")"
  if [ "$?" != 0 ] || [ -s "$errors" ]; then
    cat "$errors"
    rm -f "$index" "$errors"
    return 2
  fi
  rm -f "$index" "$errors"
  printf '%s\n' "$listing" | LC_ALL=C sed -e 's/[[:cntrl:]]/?/g' -e '/^$/d' | LC_ALL=C sort -u
}

lock_paths() {
  git -C "$1" ls-tree -r -z --name-only "$2" 2>/dev/null |
    tr '\0' '\n' | command grep -E '(^|/)package-lock\.json$' | sort
}

npm_roots() { lock_paths "$1" "$2" | sed -e 's|package-lock\.json$||' -e 's|/$||' -e 's|^$|.|'; }

conflict_marked() {
  local f pattern
  while IFS= read -r -d '' f; do
    [ -f "$1/$f" ] || continue
    pattern='^((<<<<<<<|>>>>>>>) |=======$)'
    [ "${f%.md}" != "$f" ] && pattern='^(<<<<<<<|>>>>>>>) '
    command grep -qE "$pattern" "$1/$f" && printf '%s\n' "$f"
  done
}

sync_branch() {
  printf '%s\n' "${MYQM_SYNC_BRANCH:-sync-upstream-$(date +%Y-%m-%d)}"
}
