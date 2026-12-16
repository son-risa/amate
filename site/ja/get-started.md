# 試し方

```sh
npm ci              # Node 24.22.1 以降、npm 11.10.0 以降
npm run typecheck
DATABASE_URL=<使い捨ての Postgres> node scripts/run-pg-tests.mjs test/security-docs.test.ts   # 試験の file を 1 つ
```

core は TypeScript を Node でそのまま動かし、HTTP に Fastify を使い、残すものはすべて Postgres に置きます。Slack は任意のプラグインで、core が同じ process の中で起こして見張ります（Bolt を使う）。Web の画面は Vite で組み立て、Lit で描きます。

サービスを起こすには DB だけでは足りません。[`.env.example`](https://github.com/son-risa/amate/blob/main/.env.example) のうち core が要る設定を置くまで、core は起動を断ります。[エンジンの文書](engine-docs.md) の配備の手引きは上流から来たもので、この木でなく上流のパッケージを入れます。

## 確かめ

```sh
npm run typecheck
npm run format:check
npm run lint
npm run lint:ox
npm run lint:knip   # plugins/web-ui と desktop でも npm ci が要る
DATABASE_URL=<使い捨ての Postgres> node scripts/run-pg-tests.mjs test/<name>.test.ts   # 試験の file を 1 つ以上
```

`npm test` は根の試験の全部を同じやり方で、試験の file ごとに使い捨ての DB で回します。1 台では長くかかるので、CI では複数の runner に分けます。

使う前に [ライセンスと無保証](license.md) を読んでください。
