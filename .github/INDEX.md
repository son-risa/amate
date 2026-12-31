# .github: CI, release and native-app workflows

Covers: `.github/`

Thirteen GitHub Actions workflows in `.github/workflows/`; the directory holds nothing else. `cicd.yml` gates pull requests and pushes to `main`: it works out which test suites a change can reach and runs them, and on a push to `main` it skips the suites that already passed for that commit. `pages.yml` builds the public site. `release.yml` is a manual pipeline that builds and signs three container images, publishes the `@yc-software/qm` npm package pinned to those image digests, and creates a tag and a prerelease. `mutation.yml` breaks the code at the targets of the ledger: those a pull request concerns, or all of them when started by hand or when its daily check finds a whole run due. The others check the pull request description, warn about new package releases, check PgBouncer compatibility and the desktop and iOS native code, and upload iOS builds to TestFlight. Every third-party action is pinned to a commit SHA, and every `setup-node` step reads `.node-version`.

Example of a fast-forward push: every required check already passed on the pushed commit in its pull request. `scripts/ci-pr-verified.sh` reads the commit's check runs, the `pr-verified` job outputs `verified=true` (`.github/workflows/cicd.yml#bash scripts/ci-pr-verified.sh`), and the jobs below it are skipped. A merge commit is a new commit without check runs, so everything runs.

## Entry points

- `.github/workflows/cicd.yml` (`CI/CD`): push to `main`, `pull_request`, `workflow_dispatch`, and `workflow_call` with the boolean input `full` (`.github/workflows/cicd.yml#workflow_call`). Jobs, by id:
  - `pr-verified`: runs for a push that is not `full`, and for nothing else (`.github/workflows/cicd.yml#inputs.full`); asks whether each required check's newest run outside this one succeeded on the commit.
  - `changes`: says through `scripts/ci-changes-core.sh` whether anything outside `deploy/layers/amate/` and `.vicara/` changed, and through `deploy/layers/amate/ci-changes-myqm.sh` whether the layer's own checks need their self tests.
  - `select`: runs `scripts/select-ci.ts` (outputs: `scripts/INDEX.md` Entry points). Only `core-tests`, `cli` and `web-ui-checks` read them.
  - `core-typecheck`: `npm run typecheck`, then `npm test` of the `desktop` package (`.github/workflows/cicd.yml#Desktop sign-in tests`).
  - `core-tests`: one matrix job per shard, each with a `pgvector/pgvector:0.8.1-pg17` service, running `npm run test:root:shard` (`.github/workflows/cicd.yml#npm run test:root:shard`). When selected, the last shard reruns `test/render-deploy-runner.test.ts` under `sudo` (`.github/workflows/cicd.yml#Render runner tests as root`), because two of its tests skip unless uid is 0.
  - `core`: one result for `select`, `core-typecheck`, `core-tests` and `dependency-audit`; it fails unless the audit succeeded (`.github/workflows/cicd.yml#test "$AUDIT" = success`).
  - `cli`: in `cli/`, `npm run typecheck`, then the unit and the end-to-end test files with a concurrency of 3, with Terraform 1.15.8; then `npm run build` there, and at the root `npm run typecheck:contract` and `node --test "deploy/stacks/*/test/*.test.ts"`.
  - `lint`: `npm run lint:ci`. `dependency-audit`: `npm run audit:prod`, then `npm run audit:lockfiles`.
  - `core-postgres`: `db/schema.sql` must equal the output of `npm run db:schema`; then `test/model-overlay-postgres.test.ts` and `test/e2e/memorable-cli.e2e.test.ts`.
  - `web-ui-checks`: matrix of `tests 1/2` and `tests 2/2` (in `plugins/web-ui`, when `select` says `web-ui`) and `core image` (`bash scripts/smoke-core-image.sh`, when `select` says `core-image`); `web-ui-plugin` is its single result.
  - `auth-plugin`, `portal-plugin`: `npm ci`, `npm run typecheck`, `npm test` in `plugins/auth` and `plugins/portal`.
  - `coauthor-trailers`: pull requests only; rejects `Co-authored-by` trailers that name an AI tool or use a `@users.noreply.github.com` address (`.github/workflows/cicd.yml#Reject AI coauthors`).
  - `layer-gates`: the AMATE layer's typecheck, lint and tests, three root tests that read the whole tree, the counts of requirement rows and tests that nothing names, the caps on the upstream test files the index leaves unsorted and on the promises that have neither an entrance test nor a reason (`.github/workflows/cicd.yml#Fail when a new test file is left out of the index of upstream tests`; the first cap is 0, so an upstream test file that arrives needs its row in the same change, a change that ties promises to entrance tests or gives them a reason lowers the second cap by as many, a promise of AMATE's own that already has a test file tied whole takes a test in another file by its title only, a promise whose every target sits in a file on the `upstream` list of `.vicara/ledger/upstream-files.json` counts as having a reason, and two more caps of 0 fail an entrance test named in the index that the tool cannot confirm (the index gives its whole title, and `_entrances` in `.vicara/ledger/test-index.json` lists the calls that count as an entrance and the credential each must carry; a row without a credential names the files it holds for) and a reason whose upstream file no longer matches `.vicara/ledger/upstream-files.json`), and the checks that changed code, promises and requirements follow each other (`.github/workflows/cicd.yml#Fail when changed code left its promise as it was`). A change that brings in upstream commits also gets the lines of this repository it removed listed, and fails on a surface no gate covers (`.github/workflows/cicd.yml#Fail when upstream commits bring in a surface no gate covers`).
- `.github/workflows/full-suite.yml` (`Full suite`): push to `main` or manual; calls `cicd.yml` with `full: true`, so `pr-verified` is skipped and every suite runs.
- `.github/workflows/mutation.yml` (`Mutation tests`): pull requests that are not drafts, daily at 18:17 UTC, and manual. Its tools come from req-tools at the commit in `REQ_TOOLS` (`.github/workflows/mutation.yml#REQ_TOOLS:`). `pick` lists the targets of `.vicara/ledger/mutations.json` with `mutation-due.ts` (those the pull request concerns) or, on a manual run, all of them. On the daily run it hands the newest `mutation-results` artifact of a run on `main` to `mutation-due.ts` and takes all targets when the tool finds a whole run due (a tenth of the targets changed, or seven days passed with a change), otherwise none. It splits them into shards of about eighty. `shard` breaks the code at its share, one target at a time, and records whether the tests each target names turned red; on a pull request it is red when one did not. No branch protection asks for it. On a manual or daily run `merge` puts the shards together into the artifact `mutation-results` (`.github/workflows/mutation.yml#Put the shards together`) and is red when a target stayed green or could not be judged. It cannot write to the repository.
- `.github/workflows/release-age.yml` (`Release age`): pull requests that change a `package-lock.json`; runs `node scripts/release-age.ts HEAD^1`, which warns about package versions newer than the `.npmrc` minimum. No other job waits for it and its step cannot fail the job.
- `.github/workflows/wall-of-shame.yml` (`Wall of shame review`): pull request `opened`, `edited`, `synchronize`, `reopened`; pipes `git diff --numstat` of the merge commit, with the PR body and head SHA, into `scripts/wall-of-shame-check.ts#wallOfShameProblems`. A second step, which runs even when the first fails, runs the code index check against the base (`.github/workflows/wall-of-shame.yml#scripts/index-check.ts HEAD^1`).
- `.github/workflows/pgbouncer.yml` (`PgBouncer compatibility`): every pull request that is not a draft, and every push to `main`; `bash scripts/test-pgbouncer.sh`, which starts Postgres and PgBouncer in Docker.
- `.github/workflows/desk-native.yml` (`Desktop native checks`): pull requests that touch `desktop/desk/**`, `desktop/installer/**` or the workflow, and manual runs; on `macos-15`.
- `.github/workflows/ios-native.yml` (`iOS native checks`): pull requests that touch `ios/**`, `desktop/assets/becalmed-off-halfway-rock.webp` or the workflow, and manual runs; on `macos-26`.
- `.github/workflows/ios-testflight.yml` (`iOS TestFlight`): push to `main` that touches `ios/**` or that asset, and manual runs.
- `.github/workflows/pages.yml` (`Pages`): pull requests and pushes to `main` that touch `site/`, the layer, the ledgers, the routes or another source of a page, and manual runs. `build` runs `site/build.sh`; `deploy` publishes the result, from `main` only.
- `.github/workflows/release.yml` (`Release`): manual only. `preflight`, then `images` (calls `release-package.yml`), then `cli` (calls `publish-cli.yml` with the resolved version and `secrets: inherit`), then `release`.
- `.github/workflows/release-package.yml` (`Build signed QM images`) and `.github/workflows/publish-cli.yml` (`Publish the QM CLI`): each is `workflow_call` and `workflow_dispatch`, so each can also be run alone.

## Can and can't

- A draft pull request runs `select`, `core-typecheck`, `lint`, `layer-gates`, `dependency-audit` and `coauthor-trailers`; the other jobs of `cicd.yml` wait until it is ready (`.github/workflows/cicd.yml#github.event.pull_request.draft == false`).
- A change that touches only `deploy/layers/amate/` and `.vicara/` skips the core, CLI, Postgres and plugin jobs (`.github/workflows/cicd.yml#needs.changes.outputs.core != 'false'`). `lint` and `layer-gates` still run.
- Test selection needs a base commit. Pull requests use `HEAD^1` (`.github/workflows/cicd.yml#CI_BASE`). Push, manual and called runs have none, and then every suite is selected (`scripts/select-ci.ts#No base commit, so every suite runs.`).
- Changes that select every suite, including any change under `.github/`: see `scripts/INDEX.md` (Can and can't).
- `core-typecheck`, `core-postgres`, `auth-plugin` and `portal-plugin` run in full whenever `changes` reports a core change, and `dependency-audit` always.
- Core tests run in at most 8 shards (`scripts/select-ci.ts#Math.min(8`); shard runner rules: `scripts/INDEX.md` (Can and can't). With zero selected files there are zero shards, and `core` accepts a skipped `core-tests` (`.github/workflows/cicd.yml#test "$SHARDS" = 0`).
- The shards run only root test files (see `scripts/INDEX.md`). From the subdirectories of `test/`, CI runs one file, `test/e2e/memorable-cli.e2e.test.ts`. No workflow runs the rest of `test/e2e/` (`package.json#test:e2e`), `test/integration/`, the live Slack suite (`package.json#live-e2e`) or the desktop Electron tests (`desktop/package.json#test:electron`).
- The Wall of shame check runs for pull requests only, and not for a branch of this repository whose name starts with `ci/` (`.github/workflows/wall-of-shame.yml#github.event_name == 'pull_request'`). What the check enforces and the computed Over-testing lens: see `scripts/INDEX.md` (Can and can't).
- A release can't be cut without a completed successful `cicd.yml` run on the commit (`.github/workflows/release.yml#refusing to release`), from a ref other than `main` (`.github/workflows/release.yml#releases are cut from main`), onto a tag that already exists (`.github/workflows/release.yml#already exists; refusing to move it`), or while an open issue carries the `release-blocker` label (`.github/workflows/release.yml#release-blocker`).
- Images are built only on `refs/heads/main`; on another ref the job is skipped, not failed (`.github/workflows/release-package.yml#github.ref == 'refs/heads/main'`). They are built for `linux/amd64` only (`.github/workflows/release-package.yml#platforms: linux/amd64`), and each pushed digest is signed and verified with cosign (`.github/workflows/release-package.yml#cosign sign`).
- The npm package is published only from `yc-software/qm` on `main` (`.github/workflows/publish-cli.yml#github.repository == 'yc-software/qm'`), with provenance, to the dist-tag `next` (`.github/workflows/publish-cli.yml#--tag next`). Moving it to `latest` is a manual step; the release job only prints the commands (`.github/workflows/release.yml#npm dist-tag add`).
- Publishing a version that is already on npm is accepted only when the published `manifest.json` pins the same digests; otherwise the job fails (`.github/workflows/publish-cli.yml#bump the version`).
- `publish-cli.yml` needs an image of every service already pushed under the tag `images_ref`, and that tag must be a 40-character commit SHA (`.github/workflows/publish-cli.yml#[0-9a-f]{40}@sha256`). The default is the commit of the run. The digest lookup sends no credentials (`.github/workflows/publish-cli.yml#ghcr.io/token`).
- The TestFlight upload runs only when the repository variable `DEVELOPMENT_TEAM` is set (`.github/workflows/ios-testflight.yml#vars.DEVELOPMENT_TEAM != ''`), and its upload step fails when `TESTFLIGHT_GROUPS` is empty (`.github/workflows/ios-testflight.yml#TESTFLIGHT_GROUPS is not set`). It distributes to external testers (`.github/workflows/ios-testflight.yml#--distribute_external true`). A manual run is not limited to `main`.
- The desktop and iOS native checks do not run on pushes to `main` or on pull requests outside their path filters (`.github/workflows/desk-native.yml#workflow_dispatch`, `.github/workflows/ios-native.yml#workflow_dispatch`).

## State

- Container images `ghcr.io/yc-software/qm/core`, `…/egress-proxy` and `…/sandbox-base`, tagged with the commit SHA (`.github/workflows/release-package.yml#ghcr.io/yc-software/qm/`). Each build also uploads an artifact `qm-<name>-<sha>` holding the digest reference, kept 30 days; no workflow downloads it.
- `cli/manifest.json`: overwritten in the publish job's checkout with the digests of the images for `images_ref`. The service list is `cli/src/services.ts#SERVICE_NAMES` plus `sandbox-base` (`.github/workflows/publish-cli.yml#cli/manifest.json`). The checked-in file is a placeholder (see `cli/INDEX.md` Traps).
- Git tag `v<version>` and a GitHub prerelease with the asset `images.json` (`.github/workflows/release.yml#images.json`); npm package `@yc-software/qm` at dist-tag `next`.
- Secrets read: `NPM_TOKEN`, `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_PRIVATE_KEY`, `IOS_DIST_P12_BASE64`, `IOS_DIST_P12_PASSWORD`, `IOS_DIST_PROFILE_BASE64`. Repository variables read: `DEVELOPMENT_TEAM`, `QM_BUNDLE_ID`, `TESTFLIGHT_GROUPS`.
- Caches: the lint cache `node_modules/.cache/ci-lint`, keyed on the lockfile, `.node-version`, `.prettierrc.json`, `eslint.config.mjs` and the commit; the npm caches of `setup-node`; one build cache per image (`.github/workflows/release-package.yml#scope=qm-`).
- Concurrency groups: `cicd-<workflow>-<ref>` cancels older runs for pull requests only (`.github/workflows/cicd.yml#cancel-in-progress`); `release`, `ios-testflight` and a manual or daily `mutation` run never cancel; `mutation-<PR>` cancels the older run of the pull request; `wall-of-shame-<PR or ref>` always cancels.
- Each `core-tests` job and each `shard` of `mutation.yml` reconfigures its Postgres service with `max_connections = 1000` and `fsync`, `synchronous_commit` and `full_page_writes` off (`.github/workflows/cicd.yml#ALTER SYSTEM SET`).

## Already here, don't rebuild

- Test selection and sharding: see `scripts/INDEX.md` (Already here, don't rebuild).
- A full run on `main`, whatever the pull request already proved: `full-suite.yml` calls `cicd.yml` through `workflow_call`, so a job added to `cicd.yml` is covered by it.
- Finding the checks a commit already passed: `scripts/ci-pr-verified.sh`, called with the check names by `pr-verified`.
- Choosing the release version: `preflight` takes `cli/package.json` when it is higher than both the highest `vX.Y.Z` tag and the version `npm view @yc-software/qm version` returns, and otherwise bumps the patch of the higher of those two (`.github/workflows/release.yml#patch + 1`).

## Files

| File                                    | What it is                                                                                                                                     |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `.github/workflows/cicd.yml`            | The CI gate: checks already passed, changed paths, test selection, core, CLI, lint, audit, Postgres, web UI, auth, portal and layer jobs.      |
| `.github/workflows/desk-native.yml`     | macOS job: `cargo fmt`, `clippy`, `test` and release build of `desktop/desk`, plus compile checks of two Swift files and one Objective-C file. |
| `.github/workflows/full-suite.yml`      | Full-suite caller of `cicd.yml`.                                                                                                               |
| `.github/workflows/ios-native.yml`      | macOS job: `swift-format` lint, `xcodegen`, `xcodebuild test` on the first available iPhone simulator.                                         |
| `.github/workflows/ios-testflight.yml`  | Archives, signs and uploads the iOS app to TestFlight with `fastlane pilot`.                                                                   |
| `.github/workflows/mutation.yml`        | Mutation run over the targets a pull request concerns, or over the whole ledger, in shards of about eighty, 8 at a time.                       |
| `.github/workflows/pages.yml`           | Builds the public site and deploys it to GitHub Pages from `main`.                                                                             |
| `.github/workflows/pgbouncer.yml`       | PgBouncer compatibility check.                                                                                                                 |
| `.github/workflows/publish-cli.yml`     | Tests the packed CLI, pins image digests into `cli/manifest.json`, publishes `@yc-software/qm` to npm. Output: `manifest`.                     |
| `.github/workflows/release-age.yml`     | Release-age warning for changed lockfiles.                                                                                                     |
| `.github/workflows/release-package.yml` | Builds, pushes and cosign-signs the `core`, `egress-proxy` and `sandbox-base` images.                                                          |
| `.github/workflows/release.yml`         | Release pipeline.                                                                                                                              |
| `.github/workflows/wall-of-shame.yml`   | Wall of shame report check and the code index check.                                                                                           |

## Tests

- Three root test files read these workflows as text. CI runs them in the `core-tests` shards (root runner: see `INDEX.md` Tests).
- `test/release-workflows.test.ts` and `test/deploy-core-image.test.ts` use no database; `node --test <file>` from the repository root runs them.
- `test/ci-pr-verified.test.ts` runs `scripts/ci-pr-verified.sh` on lists of check runs. `test/ci-changes-core.test.ts` runs `scripts/ci-changes-core.sh` and reads the `layer-gates` job: a root test that lists the whole tree must run there. `test/audit-lockfiles.test.ts` and `deploy/layers/amate/test/ci-runs-layer-checks.test.ts` read `cicd.yml` too.
- `test/release-workflows.test.ts`: source-text assertions on `release.yml`, `release-package.yml` and `publish-cli.yml`; rewording the guarded steps fails it.
- `test/deploy-core-image.test.ts` requires `run: npm run audit:prod` in `cicd.yml`.
- One ordering assertion in `test/release-workflows.test.ts#already released` searches `release.yml` for text it does not contain, so it passes whatever the order of the tag check and `gh release create`.
- No test reads `full-suite.yml`, `pgbouncer.yml`, `release-age.yml`, `wall-of-shame.yml`, `desk-native.yml`, `ios-native.yml` or `ios-testflight.yml`.

## Traps

- `pr-verified` names the required checks again (`.github/workflows/cicd.yml#"Layer gates (amate)"`). Renaming a job without changing that list makes every push to `main` run in full.
- The required checks of the `main` and `production` branches are set by display name in GitHub, outside this repository. A renamed job leaves its old name required, and nothing can merge until the branch protection follows.
- No workflow file runs CodeQL.
- The `select` job installs only the `typescript` package (`.github/workflows/cicd.yml#Install the TypeScript parser alone`). `scripts/select-ci.ts` and what it imports (`scripts/select-ci.ts#../src/util/errors.ts`) can't load another npm package there, and a failed `select` fails `core`.
- Two root tests skip in the shards and run for real in one job each. `test/model-overlay-postgres.test.ts#skip: !databaseUrl` needs `MODEL_OVERLAY_TEST_DATABASE_URL`, which in CI only `core-postgres` sets. `test/pg-pool-routing.test.ts#requires direct Postgres and transaction PgBouncer URLs` needs `DATABASE_POOL_URL`, which in CI only `scripts/test-pgbouncer.sh#DATABASE_POOL_URL` exports, so only `pgbouncer.yml` runs it.
- `core-postgres` installs `memorable-cli@0.5.15` at job time with the release-age guard off (`.github/workflows/cicd.yml#memorable-cli@0.5.15`).
- The `cli` job sets `QM_TERRAFORM_BIN` (`.github/workflows/cicd.yml#QM_TERRAFORM_BIN`), which nothing in the repository reads. The tests read `cli/test/e2e/aws-terraform.e2e.test.ts#QM_TEST_TERRAFORM`.
- The tag `v<version>` is created at the released commit, whose `cli/package.json` can hold another version: `publish-cli.yml` applies the version with `npm version … --no-git-tag-version` in the job's checkout and commits nothing (`.github/workflows/publish-cli.yml#--no-git-tag-version`).
- `release.yml` reads only the first `cicd.yml` run the API returns for the commit (`.github/workflows/release.yml#workflow_runs[0]`). Nothing in it reads the result of `full-suite.yml`.
- `publish-cli.yml` runs `npm run test:pack` before it rewrites `cli/manifest.json` (`.github/workflows/publish-cli.yml#Pin published image digests`), so that test sees the checked-in placeholder (see `cli/INDEX.md` Traps).
- `publish-cli.yml` carries a one-off: when the version is `0.1.5` it deprecates `1.0.5` (`.github/workflows/publish-cli.yml#npm deprecate`).
- The iOS build number is the UTC timestamp of the archive step (`.github/workflows/ios-testflight.yml#CURRENT_PROJECT_VERSION`), and the TestFlight changelog is the subject of the last commit.
- `wall-of-shame.yml` re-runs when the PR description is edited, because `edited` is one of its trigger types. It diffs `HEAD^1..HEAD` of the merge commit with a fetch depth of 2.
- `cicd.yml` only checks the co-author trailers of commits that are not already on `main`: it fetches `main` and excludes it (`.github/workflows/cicd.yml#--not FETCH_HEAD`).
- The repository name is written out, not taken from `github.repository`, in the image tags, the digest lookup (`.github/workflows/publish-cli.yml#repo="yc-software/qm/$service"`) and the co-author fetch. A fork's runs still point at `yc-software/qm`.
