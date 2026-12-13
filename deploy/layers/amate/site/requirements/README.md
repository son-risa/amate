# AMATE の要件一覧（読み手向けの頁）

AMATE の要件 7 覧（物×処理×権限・画面一覧・設定項目・外部システム・外部の物×処理・データモデル・手順）を、外の読み手に見せる 1 枚の頁にするための置き場です。7 覧のデータの正本は `../../six-lists/` の `base.json` と `steps.json` で、ここでは写しを持ちません。

## file

- `config.json`: 頁の文と凡例。権限の列（誰と関係）は書かず、`export.ts` が `../../six-lists-grid.ts` から足す
- `export.ts`: 正本から、頁に載せるデータ（`lists.json`・`steps.json`・`config.json`）を作る。行ごとの印（`PA`・`PV`・`XPV`）は外す。頁に出せない語が 1 つでも残れば、在りか（鍵を番号で書いた値の道、例 `.#0[3].#1`）と語の種類の名を並べて止まる（語の字面は鍵の名も含めて出さない）。`--page` は作った頁の file を同じ語で調べる。語の一覧はこの repo に置かず、`--words` で spec-qa の `targets/amate/private-words.json` を渡す（`../../private-words.ts` と同じ一覧と同じ照らし方）

## 作り直し

repo の根で次を順に流します。頁の台本 `kit/seven-lists/build.ts` は別の repo に在り、ここには置いていません。`<kit>` はその置き場、`<words>` は語の一覧、`<out>` は作業木の外か、終わったら消す dir です。

```sh
node deploy/layers/amate/site/requirements/export.ts --words <words> --out <out>
node <kit>/build.ts --config <out>/config.json --lists <out>/lists.json --steps <out>/steps.json --out <out>
node deploy/layers/amate/site/requirements/export.ts --words <words> --page <out>/index.html
```

頁には秘密・人の名前・メールアドレスを入れません。AMATE のコードの名（DB の列の名など）は、語が当たってもそのまま載せ、語の一覧の `literals` に名指します。
