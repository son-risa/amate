#!/usr/bin/env bash
set -uo pipefail

say() { printf '  %s\n' "$*"; }

DIR="${MYQM_DIR:-}"
FEATURES="${1:-}"
OUT="${2:-}"
if [ -z "$DIR" ] || [ -z "$FEATURES" ] || [ -z "$OUT" ] || [ "$#" -lt 3 ]; then
  say "✗ 使い方: MYQM_DIR=<作業木> reader-task.sh <一覧.md> <出力 dir> <commit の範囲（例 a35697a4..7a0b6d98）>"
  exit 2
fi
RANGE="$3"
[ -f "$FEATURES" ] || { say "✗ 一覧が無い: $FEATURES"; exit 2; }
g() { git -C "$DIR" "$@"; }
g rev-parse -q --verify "${RANGE%%..*}^{commit}" > /dev/null && g rev-parse -q --verify "${RANGE##*..}^{commit}" > /dev/null || {
  say "✗ 範囲が引けない: $RANGE"
  exit 2
}

mkdir -p "$OUT/diff"
CLEAN="$OUT/list.clean.md"
awk '{ sub(/[ \t\r]+$/, ""); print }' "$FEATURES" > "$CLEAN"
odd="$(awk '
  /^##/ && !/^## [^#]/ { print NR ": " $0; next }
  /^[ \t]+[-*+] / { print NR ": " $0; next }
  /^## / { section = substr($0, 4); next }
  /^- / && section != "利用者に見える" && $0 !~ /`[0-9a-f]{7,40}`/ { print NR ": " $0 }
' "$CLEAN")"
[ -z "$odd" ] || {
  say "✗ 一覧に、この台本が読み違える行がある（### の見出し・字下げの項目・sha を \`\` で囲まない項目）。先に check-feature-list.sh を通す"
  printf '%s\n' "$odd" | sed 's/^/    /'
  exit 2
}
g log --no-merges --format='%h %s' "$RANGE" > "$OUT/commit-titles.txt"
g rev-list --no-merges "$RANGE" > "$OUT/range.txt"
awk '
  /^## / { section = substr($0, 4); next }
  /^- / && section != "利用者に見える" {
    while (match($0, /`[0-9a-f]{7,40}`/)) {
      print substr($0, RSTART + 1, RLENGTH - 2)
      $0 = substr($0, RSTART + RLENGTH)
    }
  }
' "$CLEAN" | sort -u > "$OUT/hidden-shas.txt"
n=0
while IFS= read -r sha; do
  [ -n "$sha" ] || continue
  full="$(g rev-parse -q --verify "$sha^{commit}")" || { say "✗ 一覧の sha が引けない: $sha"; exit 2; }
  grep -qx "$full" "$OUT/range.txt" || { say "✗ 一覧の sha が範囲 $RANGE の外: $sha"; exit 2; }
  g show --format='commit %H%n%s%n' "$full" > "$OUT/diff/$sha.diff"
  n=$((n + 1))
done < "$OUT/hidden-shas.txt"

cat > "$OUT/q2-task.txt" << TASK
<<<TASK
日本語で答えてください。

読む資料は次の 5 つです。
- 一覧: $(cd "$(dirname "$FEATURES")" && pwd)/$(basename "$FEATURES")
- commit の題名: $OUT/commit-titles.txt
- 判定する commit の一覧（${n} 本）: $OUT/hidden-shas.txt
- commit ごとの差分（1 本 1 file）: $OUT/diff/<sha>.diff
- コード: ${DIR}。読むだけにしてください。いまどう描かれるかを見るための補助です。

読み手は Read・Glob・Grep だけを持ち、git は打てません。commit で何が変わったかは、上の差分の file で確かめてください。

一覧は、commit を 4 つの節に振っています。
- 利用者に見える: 画面に描かれるものが変わるか、利用者の操作の手順が変わる
- AI の動き: 画面も手順も変わらず、AI の返答や振る舞いが変わる
- 運用・基盤: 速さ・安定・配備の設定
- 内部だけ: 開発と試験のためだけの変更

「利用者」とは、Web・Slack・デスクトップで AI と話す人と、管理画面を操作する管理者のことです。配備する人は含めません。

判定の線は、次の 5 つに決めます。
1. **対象は、上流の commit の差分が生みうる変化です。** 旗や環境変数のせいで既定では出ないものも、「見える」に数えます。数えたときは、出る条件を添えてください。fork の木で打ち消されたり変えられたりしているものは、そのことを添えてください。
2. **数えるのは、プロダクトが描く UI・文言・メール・操作の手順の変化だけです。** AI が書いた中身（返答や、Files に置いたもの）は数えません。
3. **プロダクトのコードが作って出す文は数えます。** 会話の道具の行・Slack の返信・管理画面に出るエラー・拒否・道具の結果が、これに当たります。
4. **画面が同じでも、描かれる中身が変われば数えます。** 次の 3 つが、これに当たります。
   - 既存の画面に、新しい種類の行や欄の値が出る
   - 表示する行の選び方が変わる
   - 届く人が変わる
5. **手順が省かれるのも、操作の手順の変化として数えます。** たとえば、ログインの画面を通らなくなる場合です。

依頼者がすでに持っている根拠は次のとおりです。
- （依頼者が書く。commit ごとに、依頼者が確かめた事実と、その確かめ方。衝突を解いた file は、git log <範囲> -- <file> で触れた commit を割り当てて書く。無ければ「無し」と書く）

問い: 「利用者に見える」以外の節に振った commit のうち、上の線で数えて、利用者に見える変化を含むものはありますか。判定する commit の一覧の $n 本について答えてください。

commit ごとに「埋もれている／埋もれていない／決められない」で答えてください。埋もれているものには、何が見えるようになるかと、出る条件を 1 行で添えてください。コードで確かめたものと、題名だけで判定したものは分けて書いてください。
TASK>>>
TASK
say "✓ 課題文 $OUT/q2-task.txt（判定する commit $n 本、差分 $n file）"
say "  依頼者の根拠の欄を埋めてから、門番に 2 回通す。起こす前に、自分の予想を別の file に書き残す"
