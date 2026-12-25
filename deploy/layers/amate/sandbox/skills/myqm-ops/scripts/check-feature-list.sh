#!/usr/bin/env bash
set -uo pipefail

[ "$#" -eq 2 ] || { printf '  ✗ 使い方: check-feature-list.sh <機能一覧.md> <upstream-changes.sh の出力>\n'; exit 2; }
LIST="$1"; CHANGES="$2"
[ -s "$LIST" ] || { printf '  ✗ 機能一覧が無いか空: %s\n' "$LIST"; exit 2; }
[ -s "$CHANGES" ] || { printf '  ✗ 変化の一覧が無いか空: %s\n' "$CHANGES"; exit 2; }

SECTIONS='利用者に見える|AI の動き|運用・基盤|内部だけ'

full="$(awk -F'\t' '$1=="commit"{print $2}' "$CHANGES")"
n_commits="$(printf '%s\n' "$full" | grep -c . || true)"
[ "$n_commits" -gt 0 ] || { printf '  ✗ commit が 0 本。何も判定していないのを緑と読まない\n'; exit 2; }

ITEMS="$(mktemp)"; trap 'rm -f "$ITEMS"' EXIT
CLEAN="$(mktemp)"; trap 'rm -f "$ITEMS" "$CLEAN"' EXIT
awk '{ sub(/[ \t\r]+$/, ""); print }' "$LIST" > "$CLEAN"
outside="$(awk -v sections="$SECTIONS" '
  /<!--|-->/ { print NR "\t" $0 "\t註は画面に出ない"; next }
  /^$/ { next }
  /^# [^ ]/ { if (!seen && !titled) { titled = 1; seen = 1; next } ; print NR "\t" $0 "\t題は最初の 1 行だけ"; next }
  { seen = 1 }
  /^## / { h = substr($0, 4); if (h ~ ("^(" sections ")$")) next }
  /^- [^ ]/ { if ($0 !~ /\]\(|!\[|</) next ; print NR "\t" $0 "\t項目の中にリンク・画像・HTML は書かない"; next }
  { print NR "\t" $0 }
' "$CLEAN")"
if [ -n "$outside" ]; then
  printf '%s\n' "$outside" | while IFS=$'\t' read -r line text why; do printf '  ✗ 書式の外の行（%s 行目）: %s%s\n' "$line" "${text:0:60}" "${why:+（${why}）}"; done
  printf '  → 一覧に書けるのは「# 題」「## 4 つの節の見出し」「行頭の - 項目」と空行だけ。コードの塊・註・字下げ・別の箇条・下線の見出しは使わない\n'
  exit 1
fi
awk '/^## / { section = substr($0, 4); next } /^- / { print NR "\t" section "\t" $0 }' "$CLEAN" > "$ITEMS"

missing=0; doubled=0; invented=0; unseen=0; misattached=0; unresolved=0; bare=0; misplaced=0; absent=0

n_items="$(grep -c . "$ITEMS" || true)"
[ "$n_items" -gt 0 ] || { printf '  ✗ 項目（行頭の「- 」）が 1 つも無い\n'; exit 1; }

for s in 利用者に見える 'AI の動き' 運用・基盤 内部だけ; do
  grep -qx "## $s" "$CLEAN" || { printf '  ✗ 節の見出しが無い: %s\n' "$s"; absent=$((absent+1)); }
done

while IFS=$'\t' read -r line section text; do
  grep -qxE "$SECTIONS" <<< "$section" || { printf '  ✗ 4 つの節の外の項目（%s 行目、節「%s」）: %s\n' "$line" "${section:-なし}" "${text:0:60}"; misplaced=$((misplaced+1)); }
  grep -qE '`[0-9a-f]{8,40}`' <<< "$text" || { printf '  ✗ 根拠の commit が無い項目（%s 行目）: %s\n' "$line" "${text:0:60}"; bare=$((bare+1)); }
done < "$ITEMS"

CITED="$(cut -f3- "$ITEMS" | grep -oE '`[0-9a-f]{8,40}`' | tr -d '`')"

while IFS= read -r cited; do
  [ -n "$cited" ] || continue
  grep -q "^$cited" <<< "$full" || { printf '  ✗ 範囲に無い commit を挙げている: %s\n' "$cited"; invented=$((invented+1)); }
done < <(printf '%s\n' "$CITED" | sort -u)

while IFS= read -r sha; do
  count=0
  while IFS= read -r cited; do
    [ -n "$cited" ] && [ "${sha#"$cited"}" != "$sha" ] && count=$((count+1))
  done <<< "$CITED"
  if [ "$count" = 0 ]; then printf '  ✗ 一覧に無い commit: %s  %s\n' "${sha:0:8}" "$(awk -F'\t' -v s="$sha" '$1=="commit" && $2==s{print $3}' "$CHANGES")"; missing=$((missing+1))
  elif [ "$count" -gt 1 ]; then printf '  ✗ 2 か所以上に振られた commit: %s（%s 回）\n' "${sha:0:8}" "$count"; doubled=$((doubled+1)); fi
done <<< "$full"

while IFS=$'\t' read -r kind what by; do
  case "$kind" in surface|route) ;; *) continue ;; esac
  needle="$what"; [ "$kind" = route ] && needle="${what#* }"
  label="$([ "$kind" = route ] && echo 経路 || echo 面)"
  esc="$(printf '%s' "$needle" | sed 's/[][\.*^$+?(){}|]/\\&/g')"
  lines="$(cut -f3- "$ITEMS" | grep -E -- "(^|[^A-Za-z0-9_/:.-])${esc}([^A-Za-z0-9_/:.-]|\$)")"
  if [ -z "$lines" ]; then printf '  ✗ 一覧の項目が触れていない新しい%s: %s\n' "$label" "$what"; unseen=$((unseen+1)); continue; fi
  if [ -z "${by:-}" ]; then printf '  ? %s %s を足した commit が決まらない（移動の可能性）。付け先は読み手に確かめさせる\n' "$label" "$what"; unresolved=$((unresolved+1)); continue; fi
  hit=0
  while IFS= read -r c; do [ -n "$c" ] && [ "${by#"$c"}" != "$by" ] && hit=1; done < <(printf '%s\n' "$lines" | grep -oE '`[0-9a-f]{8,40}`' | tr -d '`')
  [ "$hit" = 1 ] || { printf '  ✗ %s %s を足した commit %s を、それに触れた項目が根拠に挙げていない\n' "$label" "$what" "${by:0:8}"; misattached=$((misattached+1)); }
done < "$CHANGES"

printf '\n  commit %s 本 ／ 項目 %s ／ 一覧に無い %s ／ 二重 %s ／ 範囲外 %s ／ 節の見出しが無い %s ／ 節の外の項目 %s ／ 根拠の無い項目 %s ／ 触れていない面・経路 %s ／ 付け先の違う面・経路 %s ／ 付け先を決められない %s\n' \
  "$n_commits" "$n_items" "$missing" "$doubled" "$invented" "$absent" "$misplaced" "$bare" "$unseen" "$misattached" "$unresolved"
[ $((missing+doubled+invented+absent+misplaced+bare+unseen+misattached)) -eq 0 ] || exit 1
printf '  ✓ 全 commit が 4 つの節の項目のちょうど 1 か所に振られ、新しい面と経路に全部触れ、決められる付け先は正しい\n'
