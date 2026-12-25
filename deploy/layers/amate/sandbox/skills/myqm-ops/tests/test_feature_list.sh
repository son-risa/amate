#!/usr/bin/env bash
set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
CHECK="$HERE/../scripts/check-feature-list.sh"
[ -f "$CHECK" ] || { echo "  ✗ check-feature-list.sh が無い: $CHECK"; exit 2; }

T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT

printf 'commit\taaaaaaaa11111111\tAdd a spend dashboard\ncommit\tbbbbbbbb22222222\tFix a flicker\nsurface\tplugins/admin/ui/spend.ts\taaaaaaaa11111111\nroute\tGET /v1/admin/spend\taaaaaaaa11111111\n' > "$T/changes"
: > "$T/empty"
printf 'surface\tplugins/admin/ui/spend.ts\n' > "$T/no_commits"

good='## 利用者に見える

- **費用** `plugins/admin/ui/spend.ts`、GET /v1/admin/spend `aaaaaaaa`

## AI の動き

## 運用・基盤

## 内部だけ

- 表示の揺れ `bbbbbbbb`'

mk() { printf '%s\n' "$2" > "$T/$1"; }
mk a_all_ok     "$good"
mk b_missing    "${good/ \`bbbbbbbb\`/}"
mk c_doubled    "$good
- もう一度 \`aaaaaaaa\`"
mk d_invented   "$good
- 作り話 \`cccccccc\`"
mk e_unseen     "${good/\`plugins\/admin\/ui\/spend.ts\`、/}"
mk f_route      "${good/GET \/v1\/admin\/spend /}"
mk g_bare       "$good
- 根拠の無い主張"
mk h_longsha    "${good/\`aaaaaaaa\`/\`aaaaaaaa11111111\`}"
mk i_misattach  '## 利用者に見える

- **費用** `aaaaaaaa`

## AI の動き

## 運用・基盤

## 内部だけ

- 表示の揺れ `plugins/admin/ui/spend.ts`、GET /v1/admin/spend `bbbbbbbb`'
mk j_codeblock  '## 利用者に見える
## AI の動き
## 運用・基盤
## 内部だけ

```
- **費用** `plugins/admin/ui/spend.ts`、GET /v1/admin/spend `aaaaaaaa`
- 表示の揺れ `bbbbbbbb`
```'
mk k_star       "$good
* 大きな新機能が入った"
mk l_fullsha    "${good/\`aaaaaaaa\`/\`aaaaaaaa00000000\`}"
mk m_indent     "$good
  - 権限の仕組みが変わった"
mk n_noheading  '- **費用** `plugins/admin/ui/spend.ts`、GET /v1/admin/spend `aaaaaaaa`
- 表示の揺れ `bbbbbbbb`'
mk o_badsection "$good

## その他

- 分類に困った変更 \`bbbbbbbb\`"
mk p_substring  '## 利用者に見える

- **費用** `plugins/admin/ui/spend.ts`、GET /v1/admin/spend-report `aaaaaaaa`

## AI の動き

## 運用・基盤

## 内部だけ

- 表示の揺れ `bbbbbbbb`'
mk q_comment    "$good
<!--
- 下書きで消したはずの主張 \`bbbbbbbb\`
-->"
mk r_setext     "$good

新しい節
========

- 下線の見出しの下の項目 \`bbbbbbbb\`"
mk s_prefix     '## 利用者に見える

- **費用** `plugins/admin/ui/spend.ts`、GET /x/v1/admin/spend `aaaaaaaa`

## AI の動き

## 運用・基盤

## 内部だけ

- 表示の揺れ `bbbbbbbb`'
mk t_tailnote   "${good/\`aaaaaaaa\`/\`aaaaaaaa\` <!-- 見出しの下の説明 -->}"
mk u_rule       "$good

段落のあとに空行を置いた水平線

---"
mk v_tilde      "$good

~~~
- 塊の中の主張 \`bbbbbbbb\`
~~~"
mk w_indent4    "$good

    - 字下げの塊の中の主張 \`bbbbbbbb\`"
mk x_link      "$good
- [詳細](https://example.invalid/\`bbbbbbbb\`)"
mk y_image      "$good
- ![\`bbbbbbbb\`][1]"
mk z_html       "$good
- <span title=\"\`bbbbbbbb\`\">説明</span>"
mk za_midtitle  "$good

# 別の題

- 題の下に見える項目 \`bbbbbbbb\`"
printf '%s\r\n' "## 利用者に見える" "" "- **費用** \`plugins/admin/ui/spend.ts\`、GET /v1/admin/spend \`aaaaaaaa\`  " "" "## AI の動き" "## 運用・基盤" "## 内部だけ" "" "- 表示の揺れ \`bbbbbbbb\`" > "$T/zb_crlf"

fail=0
MUST=""
check() {
  local name="$1" changes="$2" want="$3" why="$4" got out
  out="$(bash "$CHECK" "$T/$name" "$T/$changes" 2>&1)"; got=$?
  if [ "$got" != "$want" ]; then
    printf '  ✗ %-12s rc=%s (期待 %s)  %s\n' "$name" "$got" "$want" "$why"
    fail=1
    return
  fi
  if [ -n "$MUST" ] && ! grep -qF -- "$MUST" <<< "$out"; then
    printf '  ✗ %-12s rc=%s だが出力に「%s」が無い  %s\n' "$name" "$got" "$MUST" "$why"
    fail=1
    return
  fi
  printf '  ✓ %-12s rc=%s  %s\n' "$name" "$got" "$why"
}
must() { MUST="$1"; }

echo "check-feature-list.sh の陰性対照（feature_list_unsupported_or_missing）"
echo
check a_all_ok   changes 0 "全 commit が 1 か所に振られ、面と経路に触れている。**唯一の緑**"
must "一覧に無い commit: bbbbbbbb"
check b_missing  changes 1 "commit を 1 本振り忘れた"
must "2 か所以上"
check c_doubled  changes 1 "同じ commit を 2 つの項目に振った"
must "範囲に無い commit"
check d_invented changes 1 "**範囲に無い commit を根拠にした（書き間違いも含む）**"
must "新しい面: plugins/admin/ui/spend.ts"
check e_unseen   changes 1 "新しい面に触れていない"
must "新しい経路: GET /v1/admin/spend"
check f_route    changes 1 "新しい経路に触れていない"
must "根拠の commit が無い項目"
check g_bare     changes 1 "根拠の commit が無い主張"
must ""
check h_longsha  changes 0 "長い sha でも同じ commit と読む"
must "を足した commit aaaaaaaa を、それに触れた項目が根拠に挙げていない"
check i_misattach changes 1 "**場所と経路を、それを足していない commit の項目に付けた**"
must "書式の外の行"
check j_codeblock changes 1 "**全部をコードの塊に入れて、数えられる項目を 0 にした**"
must "書式の外の行"
check k_star     changes 1 "**「* 」の箇条も項目として根拠を要る**"
must "範囲に無い commit"
check l_fullsha  changes 1 "**先頭 8 字だけ本物の長い sha を本物と読まない**"
must "書式の外の行"
check m_indent   changes 1 "**字下げした箇条も項目として根拠を要る**"
must "✗ 節の見出しが無い:"
check n_noheading changes 1 "**4 つの節の見出しが無い一覧を通さない**"
must "書式の外の行"
check o_badsection changes 1 "決めていない節に振った項目を通さない"
must "一覧の項目が触れていない新しい経路: GET /v1/admin/spend"
check p_substring changes 1 "**前方が同じ別の経路（/v1/admin/spend-report）を、その経路に触れたと読まない**"
must "註は画面に出ない"
check q_comment  changes 1 "**註は書式の外。画面に出ない項目を置かせない**"
must "書式の外の行"
check r_setext   changes 1 "下線の見出しは節を取り違えるので通さない"
must "一覧の項目が触れていない新しい経路: GET /v1/admin/spend"
check s_prefix   changes 1 "**後ろが同じ別の経路（/x/v1/admin/spend）を、その経路に触れたと読まない**"
must "註は画面に出ない"
check t_tailnote changes 1 "**項目の行末の註も書式の外。根拠を画面から隠させない**"
must "書式の外の行"
check u_rule     changes 1 "水平線も書式の外"
must "書式の外の行"
check v_tilde    changes 1 "~~~ の塊も書式の外"
check w_indent4  changes 1 "4 字下げのコードの塊も書式の外"
must "項目の中にリンク・画像・HTML は書かない"
check x_link     changes 1 "**リンクの行き先に sha を隠させない**"
check y_image    changes 1 "**画像の代替文に sha を隠させない**"
check z_html     changes 1 "**HTML の属性に sha を隠させない**"
must "題は最初の 1 行だけ"
check za_midtitle changes 1 "途中の # 題は、画面では別の節に見えるので通さない"
must ""
check zb_crlf    changes 0 "行末の空白と CRLF は外して判定する（正しい一覧を落とさない）"
must "何も判定していない"
check a_all_ok   no_commits 2 "**commit が 0 本の変化を緑と読まない**"
must "変化の一覧が無いか空"
check a_all_ok   empty 2 "変化の一覧が空なら判定しない"

echo
if [ "$fail" -eq 0 ]; then
  echo "  判定: 30 本すべて期待どおり"
  exit 0
fi
echo "  判定: **check-feature-list.sh が噛んでいない。** 上の ✗ を直すまで一覧の検査に使わないこと"
exit 1
