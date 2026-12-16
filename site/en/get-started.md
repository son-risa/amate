# Try it

```sh
npm ci              # Node 24.22.1 or later, npm 11.10.0 or later
npm run typecheck
DATABASE_URL=<disposable Postgres> node scripts/run-pg-tests.mjs test/security-docs.test.ts   # one test file
```

Core runs TypeScript directly on Node, uses Fastify for HTTP and keeps all durable state in Postgres. Slack is an optional in-process plugin that core starts and supervises; it uses Bolt. The web UI builds with Vite and renders with Lit.

Starting the service takes more than a database: core refuses to start until the settings in [`.env.example`](https://github.com/son-risa/amate/blob/main/.env.example) that it requires are set. The deployment guides in the [engine documents](engine-docs.md) come from upstream and install the upstream package, not this tree.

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

Before you use it, read [License and no warranty](license.md).
