# AMATE

A multiplayer agent harness for teams, in Slack and on the web. It runs in your own cloud, with your own models and keys, and gives each person and each room its own scoped memory, files, keychain view, permissions, crons, web apps and durable sandbox.

Status: a modified version of [QM](https://github.com/yc-software/qm) (based on upstream commit `af37af4d9`) · running in one production deployment · MIT · no warranty. This repository is a public export without history. Fixes for security issues that we have reported upstream, and that are not yet fixed there, are left out of this export; they will be added on or after 2027-01-04. AMATE is developed independently and is not affiliated with or endorsed by the upstream project.

チームで使う AI エージェントの土台です。Slack と Web から使い、自分たちのクラウドで、自分たちのモデルと鍵で動かします。上流の QM（MIT ライセンス）を元にした改変版で、無保証です。日本語の断りは末尾の「無保証 / No warranty」の節にあります。

## Try it

```sh
npm ci              # Node 24.22.1 or later, npm 11.10.0 or later
npm run typecheck
DATABASE_URL=<disposable Postgres> node scripts/run-pg-tests.mjs test/security-docs.test.ts   # one test file
```

Core runs TypeScript directly on Node, uses Fastify for HTTP and keeps all durable state in Postgres. Slack is an optional in-process plugin that core starts and supervises; it uses Bolt. The web UI builds with Vite and renders with Lit.

Starting the service takes more than a database: core refuses to start until the settings in [`.env.example`](.env.example) that it requires are set. The deployment guides listed below come from upstream and install the upstream package, not this tree.

## Documents

Engine documents (from upstream QM, kept as they came):

- [docs/SPEC.md](docs/SPEC.md): north stars, subsystems and past mistakes
- [docs/getting-started.md](docs/getting-started.md), [deployment.md](deployment.md): deploying for an organization
- [docs/deploy-directory.md](docs/deploy-directory.md), [cli/README.md](cli/README.md): the deployment directory and the `qm` CLI
- [docs/local-sandbox.md](docs/local-sandbox.md), [docs/model-gateway.md](docs/model-gateway.md), [docs/memory-providers.md](docs/memory-providers.md)

AMATE documents:

- [SECURITY.md](SECURITY.md): where to report, the threat model and the known limitations
- [deploy/layers/amate/README.md](deploy/layers/amate/README.md): what the AMATE layer adds to the engine
- [CONTRIBUTING.md](CONTRIBUTING.md), [CREDITS.md](CREDITS.md)

## Checks

```sh
npm run typecheck
npm run format:check
npm run lint
npm run lint:ox
npm run lint:knip   # needs npm ci in plugins/web-ui and desktop as well
DATABASE_URL=<disposable Postgres> node scripts/run-pg-tests.mjs test/<name>.test.ts   # one or more test files
```

`npm test` runs the whole root suite the same way, with a throwaway database per test file. It takes long on one machine; CI splits it across runners.

## License

MIT ([`LICENSE`](LICENSE)). AMATE contains the source of QM, copyright QM contributors, with changes copyright RISA Inc.; the acknowledgement and the upstream copyright notice are in [`CREDITS.md`](CREDITS.md). AMATE is a registered trademark of RISA Inc. QM is the name of the upstream project and is used here only to say where the code comes from.

## 無保証 / No warranty

日本語: このソースは公開のための書き出しで、現状のまま提供します。MIT ライセンスの「AS IS」の条項に加えて、動作・安全性・特定の目的への適合を一切保証しません。私たちが運用している配備は、この書き出しと同じではありません。使う前に、ご自身の環境で確かめてください。安全の問題を見つけたときは、公開の issue でなく SECURITY.md の窓口へ知らせてください。

English: This source is a public export provided as is. In addition to the "AS IS" terms of the MIT License, we make no warranty of any kind as to its operation, security or fitness for a particular purpose. The deployment we operate is not identical to this export. Verify it in your own environment before use. Report security issues through the channel in SECURITY.md, not in a public issue.
