#!/usr/bin/env bash
set -uo pipefail

DIR="${MYQM_DIR:-}"
[ -n "$DIR" ] || { printf '  ✗ MYQM_DIR が無い\n' >&2; exit 2; }
[ "$#" -eq 2 ] || { printf '  ✗ 使い方: upstream-changes.sh <取り込み前の本線> <取り込む上流の sha>\n' >&2; exit 2; }
g() { git -C "$DIR" "$@"; }

for ref in "$1" "$2"; do
  g rev-parse --verify --quiet "$ref^{commit}" > /dev/null || { printf '  ✗ ref が解決できない: %s\n' "$ref" >&2; exit 2; }
done
BASE="$(g merge-base "$1" "$2")" || { printf '  ✗ 共通の祖先が無い: %s %s\n' "$1" "$2" >&2; exit 2; }
TO="$(g rev-parse "$2")"

g log --no-merges --format='commit%x09%H%x09%s' "$BASE..$TO"

added_by() { g log --format=%H --reverse "$BASE..$TO" "$@" | sed -n 1p; }

g diff --diff-filter=A --name-only "$BASE" "$TO" \
  | grep -E '^(plugins/[^/]+/(src|ui|public|server)/|src/api/routes/|desktop/|cli/src/)' \
  | grep -vE '(^|/)test/|\.test\.|(^|/)i18n|/assets/|\.(png|icns|svg|jpg)$' \
  | while IFS= read -r path; do printf 'surface\t%s\t%s\n' "$path" "$(added_by --diff-filter=A -- "$path")"; done

comm -13 <(g ls-tree --name-only "$BASE" | sort) <(g ls-tree --name-only "$TO" | sort) \
  | while IFS= read -r top; do printf 'surface\t%s\t%s\n' "$top" "$(added_by --diff-filter=A -- "$top")"; done

routes() {
  g grep -h -B2 -E 'path: "/|pathname === "/' "$1" -- 'src/api/routes' ':(glob)plugins/*/src/**' ':(glob)plugins/*/server/**' 2>/dev/null \
    | awk '
        /^--$/ { m = ""; next }
        {
          rest = $0
          while (match(rest, /method: "[A-Z]+"|path: "\/[^"]*"|pathname === "\/[^"]*"/)) {
            tok = substr(rest, RSTART, RLENGTH); rest = substr(rest, RSTART + RLENGTH)
            if (tok ~ /^method/) { m = substr(tok, 10, length(tok) - 10) }
            else if (tok ~ /^path:/) { print (m == "" ? "ANY" : m) " " substr(tok, 8, length(tok) - 8); m = "" }
            else { print "ANY " substr(tok, 15, length(tok) - 15) }
          }
        }
      ' | sort -u
}
comm -13 <(routes "$BASE") <(routes "$TO") | while IFS= read -r route; do
  printf 'route\t%s\t%s\n' "$route" "$(added_by -S"\"${route#* }\"" -- src/api/routes ':(glob)plugins/*/src/**' ':(glob)plugins/*/server/**')"
done
