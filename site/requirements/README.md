# 要件の頁

`site/build.sh` は、この dir の `build.ts` で次を作ります。

- `docs <dir>`: `deploy/layers/amate/docs/build.ts` の生成（構成の図・要件・要件詳細）と、層の `docs/README.md`・`docs/glossary.md` を日本語版の `amate/` に置く
- `page <dir>`: `index.html` を写し、`data/` に 7 覧のデータ（`lists.json`・`steps.json`・`config.json`。`deploy/layers/amate/site/requirements/export.ts` と同じ形で、行ごとの印は外す）と非機能（`nonfunctional.json`）を書く

`index.html` は 7 覧を 1 枚にした頁です。頁の台本（kit の `seven-lists/build.ts`）はこの repo に置いていないので、7 覧を直したら台本のある所で作り直してここへ置きます。作り方は `deploy/layers/amate/site/requirements/README.md` にあります。
