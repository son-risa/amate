---
name: myqm-ops
description: >-
  myqm (qm の private fork の実体) を自分で更新する仕組み。
  上流を取り込み、個別要件を約束単位の commit で載せ、門を通し、
  カナリアリリースで myqm 自身を新しい版に入れ替える。
  定期実行から呼ばれることを前提にしている。
  上流取り込みをしたいとき、個別要件を載せたいとき、入れ替えてよいかを判定したいとき、
  入れ替えたいとき、入れ替えを巻き戻したいときに使う。
allowed-tools: Read, Grep, Glob, Bash
egress:
  - github.com
  - 127.0.0.1
  - registry.npmjs.org
purpose: myqm の更新を、人が見ていなくても、安全に止まる形で回す
constraints:
  - what: 実行系の名前で分岐しない。**走っている場所**で分岐する
    source: skill-ops docs/00。qm と Claude Code で違う振る舞いを書くと、実行系が増えるたびに全スキルを直すことになる
  - what: 上流へは何も送らない。直しは fork の中に留める
    source: 利用者の方針
  - what: rebase しない。merge する
    source: 本線は他の clone と deploy が追っている published history である
  - what: カナリアは「myqm 自身を新しい版に置き換える」形か、置き場 2 つで新旧を並べて入口を向け替える形に限る
    source: 決定（アクセスを半々・特定利用者に先行は将来の拡張であって、いまは作らない）。新旧を並べる形も使う
goals:
  - clause: 安全に止まる形で
    detect: skipped_is_not_passed
    basis: check-all.sh の SKIPPED は fail を立てず rc=0 のまま。本線との merge-base から変わった file が .md と .patch だけなら 12 本が SKIPPED になる。**② だけを積んだ枝がその形**（本線の直近 120 commit（merge を除く）のうち層だけを触るもの 85 本中 22 本。① 上流取り込みの枝では起きない — 実例では 574 本中 337 本が .md/.patch 以外）
    counted_by: bash tests/test_gate.sh
    denom: 門の行
    records_pass: true
  - clause: 安全に止まる形で
    detect: format_drift
    basis: 判定を行の数え上げで作ったので、printf の書式が変われば全部 0 件になり、緑に見える
    counted_by: bash tests/test_gate.sh
    denom: 門の行
    records_pass: true
  - clause: 人が見ていなくても
    detect: place
    basis: local-sandbox.ts:281 に母艦を bind する行は 0 件。器から作業木は見えず launchctl も届かない。判定せずに ④ を打つと意味の分からない失敗になる
    counted_by: bash scripts/preflight.sh
    denom: 段
    records_pass: true
  - clause: 人が見ていなくても
    detect: feature_list_unsupported_or_missing
    basis: 取り込み(8) の機能一覧を手で書いたら、範囲に無い commit を 2 つ根拠にし 1 本を振り忘れた。利用者は妥当性を自分で判断すべきでないと言った
    counted_by: bash tests/test_feature_list.sh
    denom: commit
    records_pass: true
  - clause: 約束単位で
    detect: fork_line_lost_in_merge
    basis: 取り込みの merge は、fork が足した監査の行・設定・試験を、衝突も試験の赤も出さずに落とすことがある。fork が足した行を git の履歴（前の上流と本線の差）で数え、木に無いものを挙げる
    counted_by: node --test deploy/layers/amate/test/fork-lines-lost.test.ts
    denom: fork が足した行
    records_pass: true
  - clause: 安全に止まる形で
    detect: parallel_swap_order
    basis: 新旧を並べる入れ替えは、新しい側の約束 → 入口 → 古い側の待ち → 古い側の停止の順でしか安全でない。どこで落ちても、入口を古い側へ戻してから新しい側を止める
    counted_by: bash tests/test_bluegreen.sh
    denom: 入れ替え
    records_pass: true
  - clause: 回す
    detect: rollback_verified
    basis: 「戻す命令が成功した」と「戻った先が生きている」は別である。確かめずに戻したと報告すると、落ちたまま気づかない
    counted_by: bash tests/test_canary.sh
    denom: 入れ替え
    records_pass: true
---

# myqm-ops

## 何をするスキルか

qm の private fork (myqm) を、上流の変化に追従させ続ける。
5 つの段に分かれていて、**段ごとに走る場所が違う**。

```
① 上流を取り込む        sync.sh      器の中で走る
   直後の点検             sync.sh --check（衝突なしなら自動）   器の中で走る
② 約束単位で commit する  (人の判断)   器の中で走る   点検表 docs/02
   上流の機能一覧         delta-bundle.sh（upstream-changes.sh ＋ req-delta.sh）→ check-feature-list.sh   器の中で走る
   上流の issue の差分      upstream-issues.sh（前に読んだ時点からの差分）  gh の認証が在る所
   消えた fork の行と試験  fork-lines-lost.ts（sync.sh --check の「消えた、fork が足していた行」の段）  器の中で走る
③ 門を通す              gate.sh      器の中で走る
④ 入れ替える            canary.sh    **母艦でしか走らない**
   ランタイムの直った版     runtime-vulns.sh（brew から動いている過程・core の Node）   **母艦でしか走らない**
   入れ替えた後の観測       observe.sh（画面はログインしたブラウザで数える）   母艦
⑤ ①〜④ を定期実行に載せる  (設置の話)
```

**④ だけが器の外である理由は `docs/00_where_each_step_runs.md` に実測で書いてある。**
各 script がなぜその形なのかは `docs/01_why_each_script_is_shaped_this_way.md` にある。
読まずに「器から入れ替えられるはず」と設計しないこと。

## 実行系によらない

**このスキルは qm でも Claude Code でも同じものが動く。**
実行系の名前では分岐しない。**走っている場所**で分岐する。

```
qm            スキルは器 (サンドボックス) の中で走る   → ①〜③
              ④ は器から届かないので、母艦側の引き金を叩く
Claude Code   スキルは母艦でそのまま走る               → ①〜④ すべて
```

判定は `preflight.sh` がする。`/.dockerenv` と `/proc/1/cgroup` を見て、
無ければ母艦とみなす。`MYQM_PLACE` で上書きできるが、
**上書きは判定を省くためのものではない。**

`canary.sh` は器の中で呼ばれたら**自分から拒む**。
実行系がどちらであっても、器の中に居るなら ④ は成立しないからである。

## 前提

`scripts/preflight.sh` が全部検査する。**手順の 1 番で必ず通す。**

要求は `runtime.json` にある。要点だけ:

```
器の中 (①〜③)   node >=22 ／ git ／ 上流と fork に届く網
母艦   (④)      上の全部 ＋ launchctl の届く領域 ＋ MYQM_DIR ＋ MYQM_LABEL
```

**`MYQM_DIR` に既定値は置いていない。** 立て忘れたら止まる。
別の作業木を黙って触るより、止まるほうがよい。

preflight は**いま自分がどちらに居るかを判定して、そこで出来ない段を名指しする。**
「動かない」で終わらせない。

## 手順

1. **`bash scripts/preflight.sh` を実行する。** 不合格なら、実装を書き直す前に環境を直す。
   不合格の出力に、次にやることと実装の場所が出る。
   取り込み (19) で踏んだ 2 つを、preflight が先に止める。
   - 取り込みの枝（`MYQM_SYNC_BRANCH`、無ければ `sync-upstream-<日付>`）が既に在るか、git の枝の名前にならない。取り込む commit が在れば、sync.sh は枝を切れずに止まる。その枝に居るときは取り込みの途中と名指し、止めない
   - `mv -T` が使えない。core の試験は `src/sandbox/connector-sdk.ts` の `mv -Tf` を打つので、mac の BSD の mv では 231 本が偽の赤になった。GNU coreutils を PATH の先頭に置く。mac では `test/connector-sdk.test.ts` が `gmv` と `gsha256sum` を差し替えて使うので、その 2 つが在ることも確かめる（`brew install coreutils` で入る）
     取り込み (20) で踏んだ 2 つも、preflight が先に止める（作業木に `package.json` が在るときだけ見る）。
   - 依存が作業木に入っていない。HEAD で `package-lock.json` の在る dir（根・plugin・cli など。connector SDK の dir は除く）のそれぞれで `npm ci` を打つ。`node_modules` を別の木へ symlink すると、plugin の依存と上流が足した依存が無く、型検査が偽の赤になる
   - connector SDK が組まれていない（`.generated/connector-sdk/sdk.cjs` が無い）。作業木で `npm run build:connector-sdk` を打つ。組まないと core の試験が 30 本ほど偽の赤になる

2. **本番機のランタイムの直った版を見る。** 母艦でしか走らない。取り込みのたびに `bash scripts/runtime-vulns.sh` を打つ。
   取り込みは週 1 なので、週 1 の腐敗チェックでも打つ。
   **✗ が出たら、当てるかを利用者に伺う。** 当てた formula の過程を起こし直すことになるので、道具は当てない。

3. `bash scripts/sync.sh` — 上流を取り込む。枝は `refs/remotes/origin/main` から切る（変えるときは `MYQM_SYNC_BASE`。canary の `MYQM_MAINLINE` とは分けてある）。
   衝突したら**止まる**。衝突した file を並べて終わる。押さない。
   衝突なしで入ったら、**その場で点検を走らせる**。
   衝突したら、上流の新しい形を土台にし、fork の約束を載せて作業木の中で解き、`git add` する。解いた形はそのまま merge の commit に入れる。fork の差は、次の取り込みでも git の履歴から読める。
   衝突を解いたら、**commit の前に** `bash scripts/sync.sh --check` で同じ点検を走らせる。
   点検は次のものを 1 本ずつ回し、赤があっても残りを止めずに、赤い試験の名前を出す。
   - 層の試験の全部（`deploy/layers/amate/test/*.test.ts`）
   - admin の訳の門
   - web-ui の訳の門
   - auth の訳の門
   - plugin の試験 file の数の門（`test/plugin-env-readers.test.ts`）
   - lint:ox（辞書の重複鍵を捕まえる）
   - lint（eslint）と format:check
   - 型検査（根と、plugin 4 つ。web-ui は 3 構成）
   - 上流がこの取り込みで足したか変えた試験 file の全部（core の `test/`・`cli/test`・plugin 4 つ）。点検が自分で拾い、本数を出す
   - fork が足したか変えた試験 file（今回の上流の木と HEAD で違うもの。core の `test/`・`cli/test`・plugin 4 つ）。上流の試験 file に fork が足した試験も入る（上流が変えていない `cli/test/docker-secrets.test.ts` のような file）。
     拾った試験のうち、名前に glob の字（`[`・`]`・`*`・`?`・`{`・`}`）を含む file は名指して赤にする。`node --test` が名前を glob として読み、黙って走らないため
   - 約束の台帳（`.vicara/ledger/tests.json`）が名指す core と plugin 4 つの試験 file。上流が変えていなくても回す（web-ui は全部を回さないので、名指さないと漏れる）。
     どの試験を回すかの規則は `new-surface.ts --promise-tests <置き場>` の 1 箇所にあり、新しい面の段の「約束に写るか」と同じ規則を使う。引けなければ赤。台帳が名指す試験 file が木に無ければ（上流が消したか移した）、名指して赤
   - 上流がこの取り込みで触れた plugin が auth・portal なら、その plugin の試験の全部（`npm test`）。fork だけが持つ試験（上流の古い字面を決め打ちしたものなど）は上の拾い方では走らないため。取り込み (14) で portal の 1 本が緑の点検をすり抜けた。web-ui は本数が多く本番機に重いので、全部は CI に任せる
   - 上流が足した面と消した面、それを見る門（`deploy/layers/amate/new-surface.ts <前の上流> <今回の上流>`）

   `bash scripts/sync.sh --plan` は、回す点検を並べるだけで走らせない（本数が多いときに、何が回るかを先に見る）。

   訳の門が赤いときは、係に辞書を直させず、赤の出力をそのまま渡して足りない訳を `鍵<TAB>訳` の表で返させ、`bash scripts/apply-table.sh <辞書> <表>` で当てる（表の `\n` は改行と読み、訳の前後の空白はそのまま書く）。赤が strong などの inline の子を挟む文の一部なら、足りない鍵は断片でなく、子を `{0}`・`{1}` に置いた文全体（`plugins/web-ui/src/admin/i18n.ts` の `sentence` が辞書を引く形）。その訳は `{0}`・`{1}` を元の順に 1 回ずつ使い、元で文字の無い隙間には文字を置かない。

   **When the check is red, hand out cards, not the tree.** The check prints a `cut-card.ts <logs>` command that lists the red `node --test` rows by number.
   For a row that needs a judgment, `node deploy/layers/amate/cut-card.ts <logs> <number> <old upstream>..<new upstream> <file>...` prints everything the judgment reads: the failure, the promises the test keeps, and for each file you name the upstream commits, the upstream diff, the mutation targets that lost their text and how our tree now differs from the new upstream.
   Give one card to one fresh agent that reads only the card. Rows of the same kind go out as one table and come back as one table. Translations and sorting go to a cheap model; a change to permissions stays with the main model and the owner. A row a command can regenerate needs no card: run the command.
   Core tests through `run-pg-tests.mjs`, `npm test`, lint and types are not in the list; read their log.

   **List the requirement holes as soon as the merge is committed, before step 4.** Run `bash scripts/req-delta.sh <tree before> <merged tree>` once here, so that the requirements and promises of step 6 are written before the code around them is changed. The bundle at the end of step 4 runs it again.

   **core の試験は `scripts/run-pg-tests.mjs` を通し、試験用の Postgres を `MYQM_TEST_DATABASE_URL` で明示して渡す**（点検は環境を空にして打つので、DATABASE_URL はそのままでは届かない。本番の値を渡さないよう、試験用の名だけを通す）。本番機では使い捨ての Postgres を scratchpad に立てて、その socket を指す。
   **本番機では `MYQM_LIGHT_WEBUI=1` を立てる。** web-ui の重い試験（esbuild で画面を組む `i18n`・`rendered-ja` と、上流・fork・台帳から拾った web-ui の試験）を外して CI に任せ、外した本数を出す。
   代わりに `web-ui-light-tests.txt` の軽い門（file を読むだけの走査型、esbuild を起こさない）を 1 本ずつ `--test-concurrency=1` で回す。web-ui の型検査は残す。
   一覧の file は、1 本ずつ `/usr/bin/time -l` で時間と最大 resident を測って選んだ。
   取り込み (21) の直す前の木では、`bare-copy` が英語の文 15 件を、`i18n-source` が `t()` の床（chat.ts）と `aria-label="Cancel goal"` を捕まえる。
   Astra の古い行と、ほかの 5 file の床は、同じ試験の前の assert が落ちて隠れる。**軽い門が赤なら、直して回し直す。** 1 本が数秒なので、隠れた次の赤を手元で出し切れる。
   一覧に足すなら、同じ測り方で測り、esbuild を起こさないものだけを足す（層の試験 `test_sync.sh` が、一覧の file が在り esbuild を名指さないことを見る）。

   **新しい面の段**は、前の上流と今回の上流を比べ、上流が足したものと消したものを種類ごとに並べ、
   見る門を横に書く。門の無い種類の項目が 1 件でもあれば赤。
   **約束に写るか**: 門の無い項目でも、約束の変異のうち、その file でその名前を的にし、置き換えた後に名前が残らないもの（名前を消すか変える変異。`src` の file だけは、その file のどこを壊す変異でもよい）があり、
   その変異で赤になる試験を点検が回すなら、その試験を門と読む。写らない項目だけが人に回る（害が無い・約束を足す・上流に合わせる）。
   **試験がその名前を綴るだけでは写さない。** 試験が名前を本当に使っていれば試験そのものが落ちて点検が鳴り、通ったまま綴るなら守りではない（上流が `GET /v1/sessions` を消すと、Sentry の試験の見本の文字列で写った）。
   名前は、識別子なら語として、path や文なら前後が引用符・空白・行端のときだけ当てる（`/v1/sessions` は `/v1/sessions/:id` に当たらない）。
   写るかは、いまの木の台帳で決まる。取り込み (15) の範囲を、いまの台帳で当て直すと、`sanitizeErrorEvent`・`sanitizeBrowserError` は PRM-67 の変異で写り、
   `sanitizeTransactionEvent`（名前を消す変異が無い）とサンドボックスの旗と口は写らない。
   **数えなかった片**: 段の出口で、差分の file のうち片を探した file の数と、数えない種類（試験・人が読む文書・依存の宣言・門の設定）ごとの数を出し、
   どの宣言にも当たらない file を名指す（赤にはしない）。片を探した file の中の書き換え（足しも消しもしない変更）は片に数えない。取り込み (15) では 251 file のうち 106 を探し、宣言に当たらない file が 8（Dockerfile・CSS・scripts・vendor）。
   **約束の候補**: 続けて、上流が足した試験 file（`*.test.ts`、改名は数えない）のうち約束の台帳（`tests.json`）が名指さないものを並べる（赤にはしない）。
   約束を足すかは人が決める。取り込み (18) の範囲では 2 本のうち 2 本、その次の上流 `daeb2deb` までは 11 本のうち 11 本が名指されていない。
   消した向きも見る（族「差分の片側だけを写す」）。取り込み (15) で、上流が Sentry の伏せ字の関数と
   サンドボックスの旗を消したのに、足した向きしか見ない段は何も言わず、査読と読み手が後から見つけた。
   「fork が頼っていた」の印は、fork が足した行（前の上流と本線の差の `+`）か、約束の台帳が名指す試験（層の門の試験は除く）が、その名前を綴っているときだけ付く。
   **印が無いことは「頼っていない」ではない。** fork が名前を綴らずに、上の階の振る舞い（「Sentry に本文が出ない」）で頼っていることがある。
   取り込み (15) の時点で印が付いたのは `sanitizeErrorEvent` だけで、同じ守りの `sanitizeTransactionEvent`・`sanitizeBrowserError` には付かなかった。
   消えた export は `export function|const|class 名` だけを数え、名前で突き合わせる。`export {`・`export default` への書き換えは「消えた」と出うる（雑音の側）。
   同じ名前がほかの file に残っていれば消えない扱いになり、`plugins/*/public`・`scripts/` は歩かない（見落としの側）。
   点検は core の試験を回すので、DB の宛先の環境変数（名前に `DATABASE` か `DB_URL` を含むもの、`PG` で始まるもの）を外し、`nice -n 19` で回す。
   core の試験に `DROP TABLE … CASCADE` するものがあり、点検は本番の機械で走るため。

   | 種類                               | 拾い方                                                                                                                                   | 門                                                                                                                                                           |
   | ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
   | API の口                           | `src/api/routes` の表の行（`route-tables.ts` の歩きを両方の木に当てる）                                                                  | `route-auth.test.ts`・`audit-call-path.test.ts`                                                                                                              |
   | DB の migration                    | `src` に綴られた id（`migration-drift.ts` と同じ式）                                                                                     | `migration-drift.test.ts`・`migration-checksum-ancestry.test.ts`                                                                                             |
   | 環境変数                           | `src/` と `plugins/*/src`・`server` の `env.X`・`env["X"]`                                                                               | 無し                                                                                                                                                         |
   | 画面の英語の文                     | plugin 4 つの画面の file の、2 語以上で大文字で始まる文。plugin ごとに比べる                                                             | web-ui の `src` 直下は `bare-copy.test.ts`・`i18n-source.test.ts`。admin の `ui`・`public` のうち前から在る file は `operator-data-i18n.test.ts`。ほかは無し |
   | plugin の file                     | 上流が足した `src`・`ui`・`server`・`public` の file（中身も変えて移した file も数える）と、新しい plugin                                | web-ui の `src` 直下だけ。ほかは無し                                                                                                                         |
   | `src` の file                      | 上流が足した `src` と `cli/src` の file。種類は問わない（試験と、README・CHANGELOG・INDEX の頁は除く）。中身も変えて移した file も数える | 約束の壊し方がその file を壊して赤になる、根か画面の plugin の試験（`cli/test` と層の試験は数えない）。無ければ人に回す                                      |
   | 消えた口・環境変数・plugin の file | 前の上流に在って今回の上流に無いもの（同じ歩きを逆に読む）                                                                               | 無し（人に回す）                                                                                                                                             |
   | 消えた export                      | `src`・`cli/src`・plugin の `src`・`server`・`ui` の export のうち、木のどこにも残らない名前（別の file へ移ったものは数えない）         | 無し（人に回す）。fork が足した行か約束の試験（`.vicara/ledger/tests.json`）がその名前を綴っていれば「fork が頼っていた」と名指す                            |

   門が在るとした種類は、手で壊して赤を見た（口に auth を書かない・監査しない、`src` に新しい id、
   web-ui の画面の文を `t()` から外す、admin の訳を消す）。無しとした所も手で当てた。
   auth の画面に英語の文を足しても auth の門は緑、web-ui の `src` の下の階層に足しても `bare-copy` は緑
   （直下しか歩かない）、admin の画面の門は歩く画面を手で並べているので、新しい画面は見ない。
   環境変数を歩く門は `NODE_ENV` の 2 本しか無い。
   上流は `t()` を 1 度も呼ばない（`t()` は fork が載せる）ので、画面の文は `t()` の鍵でなく英語の文で拾う。
   門の無い新しい file の文は、その file の 1 行にまとめる（「英語の文 N 件を含む」）。

   門の無い項目を通すには、`deploy/layers/amate/unwatched-surface-incoming.txt` に
   `種類<TAB>鍵<TAB>理由` で 1 行ずつ書き、先頭に `# base <今回の上流の sha>` を置く。
   **次の取り込みで期限が切れる**（`unaudited-routes-incoming.txt` と同じ扉）。
   base が今回の上流でない一覧は効かず、今回足されていないものを指す行・門が見ている項目を書いた行も赤。
   取り込みの間は層の試験（`new-surface.test.ts`）が、行がある限り base が木の上流の base と同じかを見る。
   過去の取り込みに当てたとき（`src` の file を数える前の記録）、(15) は消えた環境変数 `SANDBOX_RESOURCES_ENABLED`・消えた口 2・木から消えた export 14 が赤で、
   そのうち Sentry の伏せ字の 3 つは「fork が頼っていた」と名指す。(12) は環境変数 `SANDBOX_CAPABILITY_TTL_HOURS` の 1 件だけが赤、
   (11) は赤 0（足されたのは web-ui の画面 3 file と文 16 件で、どれも門が見る）。
   (9) は auth のパスワードのサインイン（環境変数 3・文 7・file 2）が赤になる。

   上流が足したか変えた試験も回す。取り込み (12) では、上流が変えた web-ui の試験 4 本が
   fork の載せ直した文（`t()` を通す形、「Thought process」）と合わず、CI で初めて赤になった。
   拾い方を取り込み (12) の木に当てると、その 4 本を含む 26 本になる（web-ui 23、admin 2、portal 1）。
   拾うのは上流が足したか変えた試験 file の全部で、core と CLI も入る。取り込み (15) では、
   fork が触れた file を字面で読む試験だけを拾う形が、道を変数で組む試験（`open-to-new-chat`）と上流そのものの
   赤（`inbox-selection`）を落とし、core の赤 5 本は査読と CI で初めて出た。新しい拾い方は (15) で 107 本で、その 7 本を全部含む。

   型検査も回す。層が core の関数の形を変えると、上流が次に足した呼び出しが
   古い形で呼ぶ（取り込み (7) の 3 件）。plugin の型検査はこれを捕まえるが、この点検に
   入っていなかったので、commit の後の CI で初めて出ていた。
   lint と format:check は取り込み (13) で足した。載せ直しで書いた入れ子の三項演算子と辞書の書式が、
   CI の Lint の job で初めて赤になった。
   lint:ox と試験 file の数は取り込み (11) で足した。上流が plugin の試験 file を足すと免除の数がずれ、
   訳を足すと辞書の鍵が重なる。どちらも CI の ready の段で初めて赤になった。

   層の試験は名前を並べずに全部回す。
   取り込み (9) では名前の一覧が auth の門と免除の表の試験を落とし、どちらも別に回して見つけた。
   層の試験は、空いた mac で約 5 分。
   取り込み (8) では、これらの赤が commit の後や着地の後に出て、2 日の手戻りになった。

4. 衝突と、新しく要る個別要件を、**約束単位**で commit する。
   1 つの約束 = 1 つの commit。commit が守る 1 文を、書く前に決める。
   **`docs/02_promise_patch_checklist.md` の点検表を 1 項目ずつ通す。**
   ② はスクリプトが無い段で、点検表は取り込み (6)〜(8) で実際に踏んだ所だけを並べている。

   `deploy/layers/amate/patches/` がある repo では、衝突を解いた後に `docs/03_patches_in_the_private_repository.md` の手順も通す。

   **取り込みで消えた、fork が足していた行を読む。** 点検の「消えた、fork が足していた行」の段が `deploy/layers/amate/fork-lines-lost.ts <前の上流> <取り込む前の本線> <今回の上流>` を走らせ、`fork-lines-lost.tsv` に出す。
   前の上流と取り込む前の本線の差の `+` 行（8 字以上、記号だけの行は除く）のうち、いまの木のその file から減ったものを、上流も同じ行を持つときは上流の分を除いて数えて `lost`、今回ほかの file に現れたものを `moved` として並べる。**判定はしない。**
   `lost` の行は、解いた本人でない読み手が「書き換えて残した／機能ごと消えた／落とした」の 3 つに分け、落とした行は戻す。取り込み (V3) の 110 commit では、層と台帳を除いて `lost` が 383 行、`moved` が 21 行だった。
   上流も同じ行を足した file では、1 つ残っていても `lost` に出る。上流が足した分だけが残ったのかを数では見分けられないので、fork が置いた場所に残っているかを確かめる。
   同じ表の `test` の行は、取り込む前の本線と今回の上流の**どちらにもあったのに**、いまの木から消えた試験の名前。どちらも消していないので、解くときに落とした物と読み、戻す。わざと消したか名前を変えた物だけは残し、理由を commit に書く。
   台帳が名指していない試験は、消えても全試験が緑のままで、`lost` の行にも出ない。取り込み (V3) の 110 commit を手元で解き直したときは、そういう試験が 2 本落ちていた。
   上流がこの取り込みで初めて足した試験、`test.skip` に変わった試験、表を回して作る試験の 1 行は、この行に出ない。

   **約束を載せたら、段 5・6 の機械の出力を先に 1 枚の束にする。** 段 6 の前提（`npm ci` と `req-tools.sh`）を打った後に、
   `bash scripts/delta-bundle.sh <前の木> <取り込んだ木> <取り込む上流の sha> > bundle.tsv` を打つ。前の木（取り込む前の本線）は別の作業木で用意する。

5. 上流の機能の一覧を作り、**妥当性を利用者に預けない。**
   commit・新しい面・新しい経路は、段 4 の終わりの束 `bundle.tsv` が `upstream-changes.sh` で機械で拾ってある。
   一覧は項目ごとに根拠の commit を `` `sha` `` で書き、次の 4 つの節のどれかに振る。
   **利用者** は Web・Slack・デスクトップで AI と話す人と、admin 画面を操作する管理者。配備する人は含めない。

   ```
   利用者に見える  画面に描かれるものが変わるか、利用者の操作の手順が変わる
   AI の動き      画面も手順も変わらず、AI の返答や振る舞いが変わる
   運用・基盤      速さ・安定・配備の設定。利用者には体感でしか届かないか、届かない
   内部だけ        開発と試験のためだけの変更
   ```

   **一覧の書式は狭く決めてある。** 書けるのは「`# 題`」「`## 4 つの節の見出し`」「行頭の `- 項目`」と空行だけで、
   それ以外の行（コードの塊・註・字下げ・別の箇条・下線の見出し・水平線）が 1 行でも在れば赤にする。
   Markdown の書き方の端を 1 つずつ解釈して塞ぐと、査読のたびに新しい端が出て終わらなかった。
   `bash scripts/check-feature-list.sh <一覧.md> bundle.tsv` が確かめるのは次のことだけである:
   項目はどれも 4 つの節の見出しの下に在り、
   根拠の commit を 1 つ以上持ち、範囲の全 commit がちょうど 1 つの項目に振られ（sha は書いた長さで前方一致）、
   新しい面と経路のどれにも項目が触れ、それを足した commit を、その場所に触れた項目が根拠に挙げている。
   足した commit が決まらない場所（移動など）は `?` で出すので、それは読み手の問いに入れる。
   **項目の文が commit の中身と合っているか、節の振り分けが正しいかは機械は見ない。** それが下の読み手の仕事である。
   `upstream-changes.sh` が拾う経路は `method:`/`path:` の表の形（行が分かれていてもよい）と `pathname === "…"` の形で、
   範囲は `src/api/routes` と plugins の `src`・`server`。それ以外の書き方の経路は拾わない。
   **機械が通ったら、意味を照合する。問いは 2 つに分け、問い 1 は書いた本人がし、問い 2 だけを読み手に出す。**
   - 問い 1（項目の文は、根拠の commit の題名に支えられているか）は、**書いた本人が項目ごとに題名と並べて直す。**
     題名に無い名詞や効果の語は、題名に寄せて言い換えるか、出所を括弧で書く（「名前の変更はコードから」「訳語は fork が付けたもの」）。
     取り込み (15) では読み手に出そうとして門番に 3 回止められた。止めた理由は、5 択に向きの違う 3 つの命題
     （文が題名からはみ出す／題名が文からはみ出す／同じ機能か）が混ざること、
     23 項目 × 3 欄を埋める作業は 2 体の査読の形でなく本人の照合であること、
     本人がコードや訳から書いた句を申告しきれていなかったこと。
   - 問い 2（「利用者に見える」以外の節に、見える変化が埋もれていないか）は、
     `MYQM_DIR=<作業木> bash scripts/reader-task.sh <一覧.md> <出力 dir> <前の上流>..<今回の上流>` で課題文を作る。
     台本は、その節の commit ごとの差分を 1 本 1 file に書き出し、判定の線 5 本（対象は上流の差分・プロダクトが描くものだけ・
     プロダクトが作る文は数える・描かれる中身の変化も数える・手順の省略も数える）と、読み手が git を打てないことを最初から書く。
     取り込み (15) では、この 5 本の線と差分の file が無いまま出して、門番に 4 回止められた。
     **依頼者の根拠の欄を埋める**（衝突を解いた file は `git log <範囲> -- <file>` で触れた commit を割り当てる）。
     起こす前に、自分の予想を別の file に書き残す（査読の結果が予想どおりか、覆したかを後で分けるため）。
     **根拠の欄だけで commit ごとの答えが決まるなら、読み手は起こさない。** 決まった commit は根拠ごと一覧に書き、
     決まらない commit だけを単独の命題にして出す。割れどころが事実でなく線の定め方なら、依頼者が線を決めて一覧に書く。
     取り込み (16) では 4 本中 3 本が根拠で決まり、残る 1 本（web-ui の依存の版上げ）の割れどころは線だったので、門番が 1 回目で起動しないと返した。
     門番には同じ塊を 2 回通し、2 回とも起動してよいときだけ、存在の型の 2 体（見える道を組み立てる体と、届かない保証を探す体）を起こす。
     返った判定は出所を伏せて混ぜ、`vicara:clusterer` にまとめさせる。自分で突き合わせない。
     取り込み (15) では、この手順で 5 本の埋もれた見える変化が見つかり、依頼者の予想を 2 本覆した。
   - 「専門外の読み手を誤らせる書き方か」は真偽の付かない問いなので、査読に混ぜない。
     取り込み(8) で 3 つを 1 本の課題文にまとめ、門番が段 1 で止めた。
   - **上流の issue も、取り込みのたびに前回からの差分で読む。** `bash scripts/upstream-issues.sh` が、前に読んだ時点
     （`~/.local/state/myqm-ops/issues-mark`、変えるときは `MYQM_ISSUES_MARK`）より後に変わった issue を、閉じたものも含めて
     1 行ずつ出す（新しい・閉じた・新しいコメントの数）。ラベルが安全にかかわる語を含む行の頭には「安全」が付く（題の語では付けない。題は読み手が全行を読んで判じる）。
     「安全」の行と、読んで安全にかかわると判じた行は、取り込みの報告を待たずに利用者へ知らせる。一度に引ける上限（500 件）に届いたら印を動かさずに止まるので、案内のとおり区間を区切って読む。issue の大きな不具合が要件の候補に 1 件も入っていなかったことから足した段で、
     読んだ issue は要件の入り口として、要件の木の候補に振る。読み終えたら `--mark` を付けて打ち直し、印を進める。読む前に進めない。
     印が無ければ止まる（どこから読むかを黙って決めない）。issue の番号は、private の repo の PR・commit・コメントに書かない。

6. **要件・約束・文書を取り込みに合わせる。** 上流の新しい機能は、要件と約束に載るまで取り込みは終わらない。
   取り込みで増えた穴は、段 4 の終わりの束 `bundle.tsv` の `req-hole` の行に出ている。束が呼ぶ `bash scripts/req-delta.sh <取り込む前の木> <取り込んだ木>` は、取り込んだ木の経路と約束の結び（`six-lists/links/routes.txt`・`prm-from.json`）を `six-lists/links/build.ts` で作り直してから、要件の 7 覧と約束の結びを、公開の req-tools の `links.ts` で両方の木で数え、取り込みで増えた穴だけを 1 行ずつ出す（7 覧の行・経路・非機能）。前からある穴は出さない。作り直しは取り込んだ木の依存を使い、数えるのは取り込んだ木の `.generated/req-tools` なので、`npm ci` と `bash deploy/layers/amate/six-lists/links/req-tools.sh` の後に打つ。
   `req-hole` の行は 1 つずつ閉じ、`req-delta.sh` が rc=0 になるまで打ち直す。行の穴は約束を足すか、`six-lists/links/settled.json` に付けない理由を書いて閉じる。経路の穴は settled.json では閉じず、その経路の行に約束を足して閉じる。作り直した 2 file は取り込みの commit に入れる。
   7 覧に無い面（新しい経路・画面・設定・表）は、先に `six-lists/base.json` に行を足す。
   **Check each promise clause by clause before review.** For every requirement or promise added or reworded, write its clauses in `six-lists/clauses.json`; `node deploy/layers/amate/six-lists/clauses.ts <the commit the change starts from>` is red until they add up to the text, here, in `check-all.sh` and in CI. For a promise, `held` names its mutations; for a requirement, the promises that keep it, also those under another requirement. A clause that nothing holds gets a test or is cut from the promise; one that can be neither gives its reason in `unheld`, and one that says "only" without a list gives it in `uncounted`. A row stays while its text is in force. A merge of upstream is not let off: when it brings a file that a list lacks, read the sentence again. A clause that says "all", "only", "だけ" or the like gives a `census`: a string that every way of doing the thing holds, and every file under `src`, `plugins` and `cli/src`, tests aside, that holds it. Read each of those files before you write "only": the entrance the sentence forgets is one of them. When a later change makes another file hold the string, the row turns red and the sentence is read again. The program does not know whether a mutation checks what its clause means, or whether the string finds every way; the reviewer reads both. A clause that another promise contradicts is settled before the PR. Words such as "all", "only", "always", "at once" and "each" are clauses of their own, and so is a condition the code checks that the sentence leaves out. Put the clauses that no assertion holds, and why, in the PR's Limits.
   The PR text says in one line how red was seen before the code changed, or that no code changed.
   **Commit before step 7.** `gate.sh` there runs `check-all.sh`, which rewrites the generated lists, checks the cap on AMATE's tests without a promise, that changed code took its promise along, that a reworded text has its clauses and that each public page was read again after a file it is based on changed, and runs all of the layer's and the web app's tests. When `generated` is red, commit what it rewrote and run step 7 again.
   公開サイトのホーム（`site/ja/index.md` と `site/en/index.md`）を段 5 の機能の一覧と突き合わせ、利用者に見える新しい機能を載せる。
   公開の文書を出し直すかは、公開なので利用者に聞く。

7. `bash scripts/gate.sh <test file...>` — 門を通す。
   **rc=0 は「通った」ではない。** 下の「落とし穴」を読むこと。
   For a merge of upstream, run it as `MYQM_GATE_ALLOW='brings in upstream commits' bash scripts/gate.sh <test file...>`: the `follow` row then says `ok, but`, because CI only lists its findings for such a change.
   Run it before the first push, and name in the PR text the commit it passed on. Its parts run one by one do not replace it: a part left out turns red only in CI.
   push したら、次を押す前に、前の push の CI の結果を読む。失敗した job の log から `✖` の行を引き（`gh run view <run> --repo <この repo> --log-failed | grep '✖'`）、その赤を全部直してから押す。

8. `bash scripts/canary.sh <新しい sha>` — 入れ替える。**母艦でのみ。**
   立ち上がりを確かめ、期待どおりでなければ**自分で巻き戻す**。
   同じ版を試し直すなら `MYQM_RETRY=1 bash scripts/canary.sh <sha>`。門の中の層の試験は親の `MYQM_*` を子に渡さないので、試し直しでも `test_canary.sh` は初回と同じに走る。
   `MYQM_SLOT_DIRS="<木 a> <木 b>"` を渡すと、試験以外の `src/` の変わらない版は新旧を並べて入れ替える（下の「新旧を並べる入れ替え」）。`MYQM_DIR` と `MYQM_LABEL` は入口の向け先から決まる。

9. 入れ替えたら、本番の画面を**ログインしたブラウザで**数える（amate の Chrome）。
   `browser/visible-english.txt` の中身をそのまま、開いた画面で評価する（ブラウザで評価する JS なので、lint と実行の門の外に .txt で置く）。
   見えている要素（`checkVisibility`）の文と `aria-label`・`title`・`placeholder` を歩き、
   名前（AMATE・Slack・モデル名・メールアドレス・URL など）を除いた英語を数を添えて返す。
   AI の返答の欄（`.assistant-body`）は数えないが、その中の道具の行の見出し（`.tool-row .tool-label`）は、最初の「 · 」の前だけを `@tool-row` として数える。
   訳された動作名の行は日本語が混ざるので数えず、訳されていない動作名（取り込み (15) の後の `Show directory listing`）だけが英語として残る。
   ただし、訳の無い道具の行は道具の識別子と引数を空白でつないで出すので、最初の語が識別子の形（`mcp__slack__post_message`・`web_fetch` のように `_`・`.`・`-` でつないだ小文字）の行は数えない。識別子は訳すものではない。
   道具の行を飛ばすと、手順が「道具の行を含む会話」を見ろと言うのに数えられない。
   **見る画面**: 会話（道具の行を含むもの）・管理画面のガバナンス・利用者・モデル。
   数える前に、画面が描かれている（見出しと本文が在る）ことを 1 つ確かめる。
   数が画面によらず 0 なら、英語を 1 行差し込んで拾えるかを確かめる（器を疑う）。
   CI の門は偽データでしか描かないので、本番のデータから作られる文
   （道具の名前から作る見出し・定期実行の名前・core の決まった文）はここでしか見えない。
   取り込み (11) の後に「Finish Silently」をこの手で見つけた。
   canary からは届かない（ログインが passkey）ので、人か Claude がブラウザで回す。

   **回し忘れは鳴る。** 数えること自体は自動にしていない。忘れたことが分かるようにしてある。
   canary は入れ替えるたびに（手で巻き戻したときも）、失敗の記録と同じ置き場（`MYQM_STATE_DIR`）の
   `observations.log` に「この sha の観測の借り」を 1 行残す。借りは次の 2 か所で ✗ になる。
   - 次の canary の走行（見張りの空回りを含む）。前の本番の sha を名指しする。**入れ替えは止めない**
   - `sync.sh`。取り込みは**始めずに rc=2 で止まる**（枝も切らない）。観測していない本番の上で取り込むと、
     取り込みで出た赤が前の入れ替えのせいか分からなくなる。`--check` は ✗ を出すだけで点検の判定は変えない
     （その時点で取り込みは途中で、止めても点検の赤が見えなくなるだけ）

   借りを消すのは観測の記録だけである。visible-english.txt は 1 画面ぶんの結果を JSON の 1 行
   （`{"path":…,"english":[[文, 数], …]}`）で返すので、見た画面の行をそのまま並べて渡す。

   ```
   bash scripts/observe.sh <sha> <誰> < 画面ごとの行
   ```

   誰が・いつ・どの画面を・英語が何件・残った文を記録する。sha は借りのある本番のものしか受けない（前方一致で 7 字以上）。
   英語が残っていても記録はする。残った文には訳を足す。
   入れ替えの記録が見えない所（器の中・canary を走らせていない機械）では、借りを「無い」とは言わず
   「確かめていない」と言い、止めない。**本番機の外で取り込むときは、本番機の借りは見えていない。**
   本番機で `bash scripts/observe.sh --owed` を見るか、`MYQM_STATE_DIR` で置き場を指す。
   **数えないもの**: 日本語が 1 字でも混ざった文（訳しかけで英語が残る文）は数えない。
   それを拾うには辞書の鍵と突き合わせる別の器が要る。

### 人が判断すること: 取り込み一般

機械で確かめられないものを 1 行に 1 つ置く。この節はどの fork・どのモデルでも同じ形で使える。

- 査読は、守る範囲（file と入力の範囲）を先に課題文に書いて起こす。1 巡目は細工や失われ方を 1 つずつ挙げさせず、種類の一覧から探させる。2 巡目は前の巡からの差分だけを見せる。指摘が前の巡で足した分だけなら直しを縮め、範囲の外だけなら止める。2 巡で閉じなければ 3 巡目を起こさず利用者に聞く。並べて起こす体には scratchpad も道具の置き場も別々に渡す（なぜ: 範囲を決めない査読は 7 巡しても閉じなかった。置き場を分けるのは、2 体が同じ道具の file を上書きし合ったため）。
- 上流の査読の決まりを fork の査読の輪に置き換えるときは、上流の CI が読む欄の形で PR の本文に書き、上流の検査を手元で通してから本文を出す（なぜ: 取り込み (19) で上流が本文を読む CI の検査を足し、置き換えた結果も同じ検査を通らないと赤になる）。

### 人が判断すること: AMATE に固有

秘密を守る門に止められたら、別の道具や script で回り道をしない。その file を読む・直すことが要るなら、オーナーから直接許しを受けた主のセッションだけが行う。係は、伝え聞いた許しでは動かない。

- 上流の Wall of shame（`AGENTS.md` と `docs/SPEC.md`、CI の `Wall of shame review`）は、この fork のほかの査読と同じ、門番を通す査読の輪で行い、結果は上の決まりのとおり上流の形で PR の本文に書く（なぜ: 取り込み (19) で上流が足した）。

## 新旧を並べる入れ替え（置き場 2 つ）

止める入れ替えは全部の口が約 30 秒止まる。
置き場を 2 つ持ち、新しい版を動いていない側で起こして確かめてから入口を向け替え、古い側を止める。
`MYQM_SLOT_DIRS` を渡したときだけこの形になり、渡さなければいまの止める入れ替えのまま。

```
入口   127.0.0.1:8082   front.ts（cloudflared の宛先は変えない。版を入れ替えない）
置き場 a  core 8080  公開の口 8083   BACKGROUND_DEPLOYMENT_ID core:slot-a:<起動の秒>
置き場 b  core 8180  公開の口 8183   BACKGROUND_DEPLOYMENT_ID core:slot-b:<起動の秒>
```

- core は 1 つの process で API（`PORT`）と公開の入口（`PUBLIC_PORT`。portal と web-ui を中に持つ）を出す。web-ui・portal・admin の別 process と 8081・8090 の口は無い。
- 口の組は `start-all.sh port <面>`（面は core か public）の 1 箇所で決まる（`port_of`）。canary も同じ命令で訊く。古い側を待つ上限（300 秒）も `start-all.sh budget drain` の 1 箇所で決まり、canary はそれを訊く。並べる手順は `scripts/parallel-swap.sh` にあり、canary が読み込む。core には `PORT`・`PUBLIC_PORT` を、置き場では加えて `BACKGROUND_DEPLOYMENT_ID`・`DATA_DIR` を env で渡す（node は `--env-file` より env を先に取る）。
- 裏の仕事（Slack の受け口・run の受け取り・cron・手入れ）は上流の deploy の drain が決める。`instance_heartbeats` で `BACKGROUND_DEPLOYMENT_ID` ごとに最初の起動時刻を比べ、**後に起きた側が取り、古い側は自分で手放す**。新しい側が止まると古い側が取り戻す。同じ id は最初の起動時刻を 1 時間持ち越すので、`start-all.sh` は id に起動の秒を付けて起動ごとに新しくする。`BACKGROUND_DEPLOYMENT_ID` には、`CORE_SIGNING_SECRET` と別の 32 文字以上の `DEPLOYMENT_CONTROL_SECRET` が root の .env に要る（無いと core が起動で止まる）。
- 置き場は木ごとに `.generated/slot`（1 行目が a か b、2 行目が共有の data の道）に記録する。**core の `DATA_DIR` の既定は木の中の `./data` なので、置き場は同じ data を指さないと作業場・文書・アプリが片側にしか無い**。絶対の道で既にある dir でなければ install も起動も止まる。
- 入口は `front.ts`。要求ごとに `~/.local/state/myqm-front/target` の口を読み、そこへ流す。走っている要求（SSE を含む）は始まった側で終わる。Host・Set-Cookie・本文はそのまま通し、本文の枠（`Content-Length`・chunked）は付け直す。上流が本文を読まずに答えたら、残りは入口が読み捨てる。upgrade は扱わない（公開の口に使う所が無い）。upgrade を求める要求も普通の要求として流すので、つながりが片側に固定されない。入口は上流へのつながりを keep-alive で使い回す（使い回さないと、大きな応答の途中で上流が閉じて残りが捨てられる）。待機中のつながりは、入口が 4 秒で閉じるか、上流の node が既定の 5 秒で閉じる（`test/front.test.ts` は、向け替えの後 10 秒以内に古い側へのつながりが 0 になることを見ている）。そのため、古い側の公開の口へのつながりの数は、向け替えから数秒で、まだ終わっていない要求の数に戻る。待機中のつながりを上流が閉じたのと同時に要求を送ると、そのつながりは使えない。本文の無い GET・HEAD はそのとき 1 度だけ送り直し（利用者が先に切っていれば送り直さない）、ほかは 502 で返す。install-front を打った木の `front.ts` を launchd が走らせる。走っている入口は読み込んだ code のまま動くので、その木を入れ替えても入口は変わらない。新しい code を読むのは入口が起き直すとき（ログイン・落ちたとき）だけ。
- 番は入口と一緒に 1 つだけ置く（`co.amate.myqm-canary.front`）。置き場の木を install すると、その木の番は外す。
- gbrain（口 3131）は置き場の外に、入口と同じく機械に 1 つの job（`co.amate.qm-gbrain`）として install-front が置く（`GBRAIN_ROOT` に `src/cli.ts` が在り `bun` があるときだけ）。置き場の木は gbrain を起こさない。
- 置き場を止めると launchd の job を disable する。次のログインで、空いている側が起きない。

canary の手順（`MYQM_SLOT_DIRS` のとき）:

1. 入口の向け先から、動いている側と空いている側を決める。入口がどちらの公開の口も指していなければ、どちらの木も触らずに止まる。空いているはずの側の job が動いているとき（前の入れ替えが SIGKILL などで途中で止まった跡）も、「人が要る」と言ってどちらの木も触らずに止まる。
2. いまの約束・門・DB の噛み合いは止める入れ替えと同じ。約束は動いている側の口に読み替えて当てる。
3. **DB の変更の見分け**（`git diff --quiet <動いている sha> <新しい sha> -- src ':(exclude)src/*.test.ts'`）。試験以外の `src/` の file が 1 つでも違えば、ここで止める入れ替えに落とす。
4. 空いている側を新しい版に切り替え、依存は門の木で入れたものを引き取る（空いている側は全部の依存を入れ替える）。
5. 空いている側を起こし、その側の口で約束を当てる。後に起きたので、この側が裏の仕事を取り、古い側は drain で手放す。満ちなければ空いている側を止めて終わる（入口は動いていない。裏の仕事は古い側へ戻る）。
6. 入口を向け替え、入口を通して約束を当てる。満ちなければ入口を古い側へ戻し、新しい側を止める。
7. 入口から古い側へのつながりが 0 になるのを待つ（上限 300 秒）。
8. 古い側を止める。core は SIGTERM を受けると受け取った仕事を最大 30 秒（`SHUTDOWN_DRAIN_MS`）片づけ、残った run を手放す（flush まで含めて最長約 48 秒）。`start-all.sh` はそれを殺さないよう 60 秒待ち、launchd の `ExitTimeOut` もそれより長くした。

戻す道:

- 8 の前に落ちたら、canary が入口を古い側へ戻し、新しい側を止める。新しい側が止まると、古い側が drain で裏の仕事を取り戻す。動いている側は再起動しない。
- 8 の前に SIGTERM か SIGINT を受けたとき（番の job を止めたときも）も同じに戻す。8 に入った後は何も戻さない。戻している間に届く 2 度目以降の SIGTERM・SIGINT（Ctrl-C を 2 度押したときなど）は、canary も、戻しのために起こす子も受け流すので、戻しは途中で切れない。番の plist の `ExitTimeOut` は、launchd が止めるときに戻しが途中で切れないための長さで、走っている置き場の停止と戻しの停止の 2 回分（`JOB_EXIT_SECONDS` の 2 倍。`JOB_EXIT_SECONDS` は supervise の 5 秒の眠り＋core の片づけを待つ 60 秒＋kill の 3 秒＋5 秒）。置き場の job の `ExitTimeOut` と、`down` が job の消えるのを待つ長さは `JOB_EXIT_SECONDS` に揃えた。
- canary の二重起動は防いでいない。launchd は同じ job を重ねて起こさないので、重なるのは番と手の走行だけ。**手で canary を打つ前に番の job（`co.amate.myqm-canary.front`）を止める。**
- 入口を戻せなかったら「人が要る」と言って止まる（入口は `start-all.sh front-target` で見る）。どちらが裏の仕事を持つかは、上流に読む口が無いので DB で見る: `psql "$DATABASE_URL" -c 'SELECT build_sha, started_at, beat_at, running FROM instance_heartbeats ORDER BY started_at'`（`build_sha` の列に `BACKGROUND_DEPLOYMENT_ID` が入る）。
- 8 の後は、古い側はもう止まっている。`canary.sh --rollback-to <前の sha>` は、いま入口が向く側を止める入れ替えで戻す。

### DB の変更の見分け

**試験以外の `src/` の file が 1 つでも違えば止める入れ替えにし、1 つも違わないときだけ新旧を並べる**。DB の変更を文の字面や file 名の語で見分ける形は、査読のたびに見分けの外の書き方が見つかったのでやめた。並べられるのは、層・文書・試験だけを変える版になる。

canary は `git diff --quiet <動いている sha> <新しい sha> -- src ':(exclude)src/*.test.ts'` の 1 行で見る（除く形の `*` は `/` も越えるので、下の階層の試験も除く）。

止めるのは、古い版が動いている間に新しい版の migration が 1 度だけ走るためである。消す・変える migration は古い版を壊し、データを書き換える migration は、その後に古い版が古い形で書いた行を取り残す。

この 1 行を merge に当てた結果:

```
取り込み (21)        止める
取り込み (19)        止める
取り込み (8)         止める
取り込み (18)        止める
取り込み (20)        止める
取り込み (7)         止める
小さい直し 1       止める   src の 2 file
小さい直し 2       止める   src の 4 file
層だけの変更         並べる
```

### 初めて入れる回（置き場の形を入れる版）

置き場をまだ使っていない配備は `BACKGROUND_DEPLOYMENT_ID` を渡さないので、drain は働かず、1 つの core が裏の仕事をする。
置き場の core は起動の秒の付いた `BACKGROUND_DEPLOYMENT_ID` を持ち、唯一の deployment として起きれば裏の仕事を取る。担当を書く段は無い。
取り込み(24) の版が止める入れ替えで本番に入っていることが前提（置き場を持たない木では、いまの振る舞いのまま動く）。

オーナーの手が要る所（値を画面に出さない）:

```bash
cd ~/projects/amate
grep -c '^CORE_SIGNING_SECRET=' .env
grep -q '^DEPLOYMENT_CONTROL_SECRET=' .env || printf 'DEPLOYMENT_CONTROL_SECRET=%s\n' "$(openssl rand -hex 32)" >> .env
grep -c '^DATA_DIR=' .env
```

1 行目が 1 でなければ止める（`BACKGROUND_DEPLOYMENT_ID` は source の署名と、それとは別の 32 文字以上の秘密の両方を要る）。3 行目が 0 なら共有の data は `~/projects/amate/data`、1 なら .env が名指す道を使う。

2 つ目の置き場は clone で作る（canary は worktree の置き場を拒む）。.env は写さずに a の file を指す（portal・web-ui は core の中で動き、root の .env だけを読む。plugins の .env の鍵を root へ移した）:

```bash
git clone <この repo の URL> ~/projects/amate-b
ln -s ~/projects/amate/.env ~/projects/amate-b/.env
```

止める時間の中で打つ順（a の起動は web-ui の組み立てを含む。いまの起動の上限は組み立て 90 秒・core 120 秒）:

```bash
D=~/projects/amate/data          # DATA_DIR が .env に在るならその道
cd ~/projects/amate-b && MYQM_SLOT=b MYQM_DATA_DIR=$D bash deploy/layers/amate/start-all.sh install
bash deploy/layers/amate/start-all.sh down                         # b は起こさず、ログインでも起きないようにする
cd ~/projects/amate && bash deploy/layers/amate/start-all.sh down  # ここから止まる
MYQM_SLOT=a MYQM_DATA_DIR=$D bash deploy/layers/amate/start-all.sh install
bash deploy/layers/amate/start-all.sh front-point 8083
bash deploy/layers/amate/start-all.sh up
MYQM_SLOT_DIRS="$HOME/projects/amate $HOME/projects/amate-b" bash deploy/layers/amate/start-all.sh install-front   # ここで戻る
curl -s -o /dev/null -w '%{http_code}\n' http://127.0.0.1:8082/auth/login    # 302
```

確かめること: 入口が 302 を返す。Slack の DM に AI が答える（Slack の受け口は裏の仕事を持つ側でしか開かない）。`instance_heartbeats` に `core:slot-a:<秒>` の行が `running = t` で在る（上の psql の行）。

置き場の形をやめるときの戻し方。`BACKGROUND_DEPLOYMENT_ID` の無い起動は drain を使わないので、`instance_heartbeats` に何が残っていても前と同じに裏の仕事をする:

```bash
bash ~/projects/amate-b/deploy/layers/amate/start-all.sh status   # 先に b が止まっていること（core・public とも 000）を確かめる
for l in co.amate.myqm-canary.front co.amate.qm-front co.amate.qm-gbrain; do   # install-front が置く 3 つの job。番を最初に止める
  launchctl bootout gui/$(id -u)/$l 2>/dev/null; rm -f ~/Library/LaunchAgents/$l.plist
done
cd ~/projects/amate && bash deploy/layers/amate/start-all.sh down
MYQM_SLOT=none bash deploy/layers/amate/start-all.sh install       # 置き場の記録を消し、木の番を戻す
bash deploy/layers/amate/start-all.sh up                           # 8080/8082 に戻る
```

入口を入れた後は、cloudflared の宛先 8082 は front.ts が持つ。`expose.sh --check` は入口を通して前と同じに当てられる。

### AI の作業場の箱

箱の名前は scope だけから作る（`src/sandbox/local-sandbox.ts` の `localContainerName`）ので、重なる間は新旧が同じ箱を使いうる。code を読んで確かめた（動かしてはいない）。

process をまたいで効く守りは DB の 2 つだけ。park（teardown）と retire は共有の lock の中で走り、ターンの終わりの park は `sandbox_resources` の holders に他の live な run があれば箱を止めない（`src/core/orchestrator/sandboxes.ts` の `releaseHold`、`src/sandbox/sandbox-resources.ts` の `release`）。手入れ（reaper・process reaper・monitor の見回り）は `startBackground` の中でしか起きず、裏の仕事を持つ側でしか動かない。SIGTERM で箱を一括で止める処理は無い。abort されたターンは自分の箱を、上と同じ規則で park する。

裏の仕事を手放した側でも止まらない口と、その扱い:

- 背景の出力の読み（`src/api/app-sessions.ts`）・reach（`src/api/routes/reach.ts`）・admin の retire（`src/api/routes/admin/sandbox.ts`）: **手順で足りる。** どれも利用者の要求から始まり、要求は入口が一方にしか流さない。古い側に届くのは、向け替えの前に受け取った要求の残りだけ。retire は共有の lock の中で走り、既定の箱は拒む
- dev supervisor の後始末（`scripts/dev/lib/sandbox.ts`、止まった箱を置き場の区別なく `rm -f`）: **手順で避ける。** 本番機では `dev-instance` も dev supervisor も使わない
- hold を書く前の隙間（新しい側は provision の後に holders へ書く。その前に古い側のターンが終わると、古い側の park が `docker stop -t 2` を当てる）: **手順では塞げない。残したまま使う**（入れ替えは利用の少ない時間に行う。上流が直すかを見てから core の直しを考える）。 次の exec は箱を起こし直すが、箱の中の背景 process は消える。起きうるのは、古い側が受け取り済みのターンを終える待ちの間に、同じ scope の新しいターンが新しい側で始まったときだけ。塞ぐには core の変更（hold を provision の前に、共有の lock の中で書く）が要る
- port の控えのずれ（core が箱の外にあると、箱の口は起動のたびに変わり、控えは process の中の Map）: **上の隙間と同じ根。** 相手が止めて起こし直した箱にだけ起きるので、隙間が起きなければ起きない。塞ぐなら core の変更（つながらなければ口を引き直す）

DB の排他は session 単位だけ（`src/runs/postgres-run-store.ts`）なので、同じ scope の別 session の run は新旧で同時に走りうる。同じ箱へ同時に exec すること自体は 1 つの process の中でも起きることで、新しい穴ではない。

### 置き場の無い形を外す手順

置き場の無い形（`MYQM_SLOT_DIRS` を渡さない canary、`.generated/slot` の無い木の start-all.sh）は、並べる入れ替えが本番で 2 回続けて通るまで、戻し道として残す。2 回続けて通ったら、次の 1 つの PR で外す。

1. start-all.sh: `SLOT` が空の枝（`port_of` の置き場の無い口、`core_env` の早い戻り、`down` と `up` の `[ -z "$SLOT" ]` の分かれ、`install_agent` の木ごとの番、`record_slot` の消す側）を消し、`MYQM_SLOT` を必須にする。gbrain の木ごとの起動（`NAMES` の gbrain）も消す。入口の口 8082 はいま `port_of public` の置き場の無い口から引いている（`front-port`・`install-front`）ので、`port_of` から切り離して定数にする。
2. canary.sh: `MYQM_DIR`・`MYQM_LABEL` だけで動く道を消し、`MYQM_SLOT_DIRS` を必須にする。止める入れ替え（`swap_to`）は、src の変わる版のために残す。
3. 試験: `test/boot-readiness.test.ts` の `port_of public` が 8082 を出す対照と、`test/slots.test.ts` の置き場の無い口の対照を、置き場の口に書き換える。`tests/test_canary.sh` は `MYQM_SLOT_DIRS` を渡す形にする。
4. 文書: 置き場の無い木の口を書いた所と、`.env` の表の `BACKGROUND_DEPLOYMENT_ID` の行の「置き場の無い木では渡さない」を置き場の口と置き場の形に書き換える。この SKILL.md の「初めて入れる回」の戻し方（`MYQM_SLOT=none` で置き場をやめる手順）と、この節を消す。

外さずに両方を恒久に持つと決めたときは、この節をその決めと日付に書き換える。

### 人が判断すること: 並べる入れ替え

- 古い側を待つ上限の 300 秒（`start-all.sh` の `SWAP_DRAIN_SECONDS`）は、web の会話の応答が数分続くことを見込んだ値で、測った値ではない。入口の上流は開いている SSE も数えるので、開きっぱなしの流れがあれば毎回上限まで待つ。
- 重なる間は 2 組が同時に動くので、メモリも 2 組分要る。

## 点検の陰性対照の木

点検（`sync.sh --check` と新しい面の段）を変えたら、直す前の木に当て直し、次のものが鳴ることを確かめる。鳴らない形の変更は、点検の視野を狭めている。

層の門の試験が本線（merge-base）に比べて判定するなら、**本線が木そのもの（merge の後の main）**の対照を足す。取り込みの枝では本線が古いので緑でも、merge の後は「増えたもの」が空になって判定が変わる。例: `grids` の未確かめの扉の門の、増えたものが空でも扉の行が古くならない対照。

- **新しい面の段の範囲**: `8ff4a4e7..7a0b6d98` は `deploy/layers/amate/test/new-surface.test.ts` が層の試験のたびに当て直す。範囲は固定だが、写るかはいまの台帳で決まるので、台帳が変わると期待も動く。

## 取り込みの物差し

取り込みのたびに、同じ物差しで測って記録に残す。値には出どころ（どの記録の何時から何時か）を添える。

測る欄:

- 所要時間（`sync.sh` を走らせてから本番の観測の記録まで）
- 本番の前に止めた件数と、それぞれを誰が見つけたか（点検・変異・照合・査読・CI）
- 点検が黙っていたもの（止めなかったが、点検が拾うべきだった片）
- 査読の 1 巡目の前に、点検が出した赤の本数と、査読と CI が後から見つけた赤の本数
- 照合の課題文を門番が審査した回数
- 新しい面の段が人に回した片の数と、その行き先（約束を足した・害が無い・上流に合わせた）
- 変異の前後比べ（土台が緑の本数／狙った赤の本数、前と後）

目標は、査読の 1 巡目の前に赤が 0 本（点検が先に出す）、門番の審査が 2 回以内、所要時間が 2 時間台。

## 成果物

このスキルの成果物は **上流の機能一覧（`check-feature-list.sh` を通したもの）と、`gate.sh` の判定行と `canary.sh` の入れ替え記録と `observe.sh` の観測の記録**である。
本文に書き下すのではなく、ファイルとして受け渡すこと。
要約は構わないが、成果物の代わりにはならない。

判定行には「どう測ったか」を同梱する。通った数だけを報告しない
— 走らなかった門の数を落とすと、`ok` と `SKIPPED` が同じ顔になる。

## 落とし穴

### 緑は 3 つの顔を持つ。rc=0 はその 3 つを見分けない

`check-all.sh` を読んで実測した (`deploy/layers/amate/check-all.sh`)。

```
ok                          走った。通った
ok, but … skipped — …       走った。**中で一部を飛ばした**
SKIPPED                     **走っていない**。return 0 で fail に触らない
NOT RUN                     fail=1 になる (これだけは rc に出る)
```

**`SKIPPED` は fail を立てない。** つまり `rc=0` には
「全部走って通った」と「走らせなかった」が両方入る。
script 自身が `green here does not mean they passed` と書いている。

**いつ起きるか。** 本線との merge-base から変わった file が全部 `.md` か `.patch`
なら、typecheck 系 8 本 ＋ lint 系 3 本 ＋ knip が SKIPPED になる。

```
② だけを積んだ枝    起きる    本線の直近 120 commit（merge を除く）のうち層だけを触るもの 85 本中 22 本
① 上流取り込みの枝  起きない  実例では 574 本中 337 本が .md/.patch 以外
```

**「毎回起きる」ではない。** ② の増分だけを門に掛けた日に起きる。

```
❌ 門は check-all.sh が rc=0 なら通す
✅ rc=0 かつ SKIPPED 0 行 かつ NOT RUN 0 行 かつ ok,but 0 行（上流の取り込みの follow の 1 行は別。段 7）
```

`gate.sh` は 4 つを**別々に数えて別々に出す**。1 つの値に畳まない。

### 衝突を解くときに踏んだこと（取り込み (17)）

1. **試験 file の「両方を残す」は、塊の境目で閉じ括弧が欠ける。** 衝突の塊は試験の途中で切れていることがあり、fork の側と上流の側をつなぐと `});` が 1 つ足りない。
   つないだら、すぐに `npx prettier --check <file>` で構文を見る（rc=2 が構文の壊れ）。
2. **上流の定数の表に `t()` を載せるときは、`t(表[鍵])` にしない。** 計算した鍵になり、訳の門が `t() called with a computed key` で止める。
   module の定数のままだと人が読む定数の門にも当たる。`t()` に文字そのものを渡す形に書き換える。

### 器は母艦の file を見ない

`docs/00` に実測がある。器から母艦の作業木は見えず、`launchctl` も打てない。
**器から母艦へは網越しにしか届かない。**

### 巻き戻しは「戻した」で終わらない

`canary.sh` は巻き戻したあとに**もう一度確かめる**。
戻す命令が成功したことと、戻った先が生きていることは別である。

### 定期実行では利用者ごとの設定が引かれない

qm の cron は `origin.kind === "automation"` で走り、
利用者ごとのハーネス資格は `humanTurn` のときにしか読まれない
(`src/core/orchestrator.ts`)。組織の設定に落ちる。
**手で動かして通ったから定期実行でも通る、とは言えない。**

## 関連スキル

- **skill-ops** — スキルの作法と配布前の検査（検査器と実行系の性質表）
- **ratchet** — 約束と門の語彙

**道は書いていない。** この 2 つは別の repo に在り、その中でも移動の予定が在る。
道を書くと移動の日に腐る。名前で言えば、移っても直す必要がない。

関連スキルは言及にとどめる。実行時にパスで呼び出さない。
そのスキルが同時に配布される保証はない。
