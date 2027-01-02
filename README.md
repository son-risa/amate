# AMATE

A multiplayer agent harness for teams, in Slack and on the web. It runs in your own cloud, with your own models and keys, and gives each person and each room its own scoped memory, files, keychain view, permissions, crons, web apps and durable sandbox.

Status: a modified version of [QM](https://github.com/yc-software/qm) (based on upstream commit `fb3086369`) · running in one production deployment · MIT · no warranty. This repository is a public export without history. It includes our fixes for the security issues we have reported upstream. AMATE is developed independently and is not affiliated with or endorsed by the upstream project.

チームで使う AI エージェントの土台です。Slack と Web から使い、自分たちのクラウドで、自分たちのモデルと鍵で動かします。上流の QM（MIT ライセンス）を元にした改変版で、無保証です。日本語の断りは末尾の「無保証 / No warranty」の節にあります。

## Try it

```sh
npm ci              # Node 24.22.1 or later, npm 11.10.0 or later
npm run typecheck
DATABASE_URL=<disposable Postgres> node scripts/run-pg-tests.mjs test/security-docs.test.ts   # one test file
```

Core runs TypeScript directly on Node, uses Fastify for HTTP and keeps all durable state in Postgres. Slack is an optional in-process plugin that core starts and supervises; it uses Bolt. The web UI builds with Vite and renders with Lit.

Starting the service takes more than a database: core refuses to start until the settings in [`.env.example`](.env.example) that it requires are set. The deployment guides listed below, in this tree and on the QM site, come from upstream and install the upstream package, not this tree.

## Documents

Engine documents (from upstream QM):

- [docs/SPEC.md](docs/SPEC.md): north stars, subsystems and past mistakes
- [INDEX.md](INDEX.md): what each directory of code holds; every directory has its own `INDEX.md`, kept with the code
- [cli/templates/deployment/deployment.md](cli/templates/deployment/deployment.md), [cli/README.md](cli/README.md): deploying for an organization and the `qm` CLI
- Upstream's guides, on the QM site and about QM itself: [getting started](https://labs.ycombinator.com/qm/guides/getting-started/), [deploy directory](https://labs.ycombinator.com/qm/guides/deploy-directory/), [model gateway](https://labs.ycombinator.com/qm/guides/model-gateway/)

AMATE documents:

- [SECURITY.md](SECURITY.md): where to report, the threat model and the known limitations
- [deploy/layers/amate/README.md](deploy/layers/amate/README.md): what the AMATE layer adds to the engine
- [deploy/layers/amate/local-sandbox.md](deploy/layers/amate/local-sandbox.md): running sandboxes on the local machine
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

## Start AMATE from a script

Create a personal token in Settings → General → Personal tokens. It works with your own sessions until it expires or you revoke it.

```sh
export QM_URL=https://qm.example.com QM_TOKEN=qm_pat_...
qm chat "Summarize yesterday's support tickets"
qm chat "Now draft a reply to the oldest one" --session <id>
```

Without the CLI:

```sh
auth="Authorization: Bearer $QM_TOKEN"
curl "$QM_URL/api/sessions" -H "$auth"
curl "$QM_URL/api/sessions/<id>?tailTurns=5" -H "$auth"
curl "$QM_URL/api/sessions" -H "$auth" --json '{}'
curl "$QM_URL/api/turn" -H "$auth" --json '{"text":"Hello","threadRef":"<threadRef>","scopeId":"<scopeId>"}'
curl -N "$QM_URL/api/runs/<runId>/events" -H "$auth"
```

These list your sessions, read one, start one, send it a message and stream the reply. `threadRef` and `scopeId` come from the session. A token reads the sessions you can see, but only sends to ones on the web: a Slack conversation stays read-only. Nothing else in the API accepts a token, and an admin's token only reads. The agent still works as you in a session a token starts, so keep the token as safe as a password.

## License

MIT ([`LICENSE`](LICENSE)). AMATE contains the source of QM, copyright QM contributors, with changes copyright RISA Inc.; the acknowledgement and the upstream copyright notice are in [`CREDITS.md`](CREDITS.md). AMATE is a registered trademark of RISA Inc. QM is the name of the upstream project and is used here only to say where the code comes from.

## 無保証 / No warranty

日本語: このソースは公開のための書き出しで、現状のまま提供します。MIT ライセンスの「AS IS」の条項に加えて、動作・安全性・特定の目的への適合を一切保証しません。私たちが運用している配備は、この書き出しと同じではありません。使う前に、ご自身の環境で確かめてください。安全の問題を見つけたときは、公開の issue でなく SECURITY.md の窓口へ知らせてください。

English: This source is a public export provided as is. In addition to the "AS IS" terms of the MIT License, we make no warranty of any kind as to its operation, security or fitness for a particular purpose. The deployment we operate is not identical to this export. Verify it in your own environment before use. Report security issues through the channel in SECURITY.md, not in a public issue.
