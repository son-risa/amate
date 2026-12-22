# amate layer

This directory is the deploy layer of AMATE, an organization's build of qm. Everything
outside it is upstream qm plus the core changes listed in the history of this export.

This is a public export. The layer's own test suite, its CI job and its operating notes
(machines, secrets, tunnels, sign-in clients, patches) are not part of it, so nothing here
is run by CI. See the no-warranty notice at the end of the top-level `README.md`.

## What is here

- `requirements.ts`, `grid-views.ts`, `six-lists*.ts`, `six-lists/`, `docs/`,
  `site/requirements/`: tools that read the requirement ledger in `.vicara/ledger/` and
  write the generated pages (`node deploy/layers/amate/requirements.ts` checks
  `.vicara/ledger/generated/requirements.md`; `--write` rewrites it).
- `surfaces.ts`, `new-surface.ts`, `plugin-routes.ts`, `route-callers.ts`,
  `route-tenancy.ts`, `tenancy.ts`, `setting-names.ts`, `scan-text.ts`, `program.ts`:
  readers that list the routes, surfaces and settings of the code for the ledger.
- `red-rows.ts`: a `node --test` reporter that writes one JSON row per failed test.
- `cut-card.ts`: cuts the code, the failure and the ledger rows one judgment needs into one text.
- `*.txt`: lists those readers compare against (routes without an audit row, surfaces
  without a requirement, and so on).
- `app-role.ts`: creates and checks the database role the app connects as.
- `front.ts`: the entry point that forwards to the running core and shows a wait page while it switches.
- `migration-drift.ts`, `check-migration-drift.sh`, `migration-checksums.txt`,
  `check-upstream-sync.sh`, `base.sh`, `sync-triage.ts`: checks used when merging upstream.
- `review-guard.ts`, `review-key.ts`, `review-runner.ts`, `review-prompt.md`: the
  independent review loop.
- `runner-slices.ts`: narrows the test runners in `.vicara/ledger/runners.json`.
- `private-words.ts`: matches a word list against text; the list itself is not in this repo.
- `glossary.md`: words whose meaning in qm collided with another project.

## Machine requirements a runner names

A runner in `.vicara/ledger/runners.json` names what it needs of the machine in
`requires`: `gnu-coreutils` (GNU `mv` and `sha256sum` ahead of the BSD ones on `PATH`),
`upstream-remote` (a remote `upstream` that resolves upstream qm), `python3`,
`python3-http-server` (`python3 -m http.server 0` prints the port it bound), `postgres`
(`DATABASE_URL` names a Postgres server the run may create and drop databases on; such a
runner goes through `scripts/run-pg-tests.mjs`) and `curl`.
