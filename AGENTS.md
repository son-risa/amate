# qm

**Read [`docs/SPEC.md`](./docs/SPEC.md) first.** It is the short source of truth for QM's north stars, subsystems and past mistakes. Where another doc disagrees, the spec wins.

To run and test, see [`README.md`](./README.md).

## Code indexes

Every directory of code has an `INDEX.md` written from the code, starting at the root [`INDEX.md`](./INDEX.md). Before planning a change, read the index of each directory you will touch. Claims cite `path#anchor`. When an index and the code disagree, the code is right and the index is fixed in the same PR.

The indexes are the only docs: do not add READMEs, guides or design notes. `deploy/layers/`, `site/` and `.vicara/` are outside this rule and outside the check below: they hold the documents, public pages and ledgers AMATE keeps with its own checks.

`scripts/index-check.ts` holds each index to its code in `npm run lint:ci` and on every PR; its failures say what to fix. A PR that changes covered code must change the index that covers it: correct what the change made untrue and record what the next reader needs. An index describes the code as it is, not its history.

## Working on the code

Habits that keep task-focused changes from scarring the rest of the repo:

- **Know which deployments your change reaches.** QM has no single production: package,
  platform-hosted, source-built and multi-tenant deployments all take their code from
  `main`, each with different integrations switched on (see
  [Deployment shapes](./docs/SPEC.md#deployment-shapes)). Before relying on Slack, app
  connections (Composio), a model gateway, S3, one sandbox or deploy provider, or one
  organization per database, check [Core and optional](./docs/SPEC.md#core-and-optional):
  each is optional or differs between deployments, and the code must work without it.
- **Do not add AI authorship attribution to commits or pull requests.** Omit
  `Co-authored-by` trailers for Codex, Claude, or other AI tools, and omit
  tool-generated attribution footers such as `Generated with Codex`. Preserve
  legitimate human coauthors. CI rejects AI coauthor trailers on new PR commits;
  do not rewrite existing repository history to remove attribution.
- **Fix every instance, not just the reported one.** When you find a bug or a pattern
  worth changing, grep the whole repo (`src/`, `plugins/`, `test/`, `scripts/`) for the
  same pattern and fix all of it in the same change. One autocorrected call site with
  five untouched siblings is a regression waiting to be rediscovered.
- **Fixes should make the system simpler, not more complex.** Prefer removing or
  consolidating code over adding a new layer, flag, or special case. If a fix grows the
  system's surface area, look for the version that shrinks it.
- **Never leave comments in the repo.** The standard is zero comments: no explanatory
  comments or docblocks, TODO/FIXME notes, lint/type suppression directives, or commented-out
  code. Express intent through names, structure, and tests; put rationale in commit messages or
  PR descriptions. Interpreter shebangs are executable directives, not comments.
- **Solve at the layer all paths flow through.** Before patching a call site, ask
  whether the fix belongs in the shared helper, the store interface, or the base
  module instead. Check for an existing helper before writing a new one-liner.
  The helper homes: `src/util/errors.ts` (errMessage/swallow), `src/util/async.ts`
  (sleep, createKeyedQueue), `src/util/sweeper.ts` (periodic loops),
  `src/sandbox/process-poll.ts` (process polling/liveness), `src/memory/facts.ts`
  (memory line grammar). Plugins are separate packages and keep their own local
  copies rather than importing core code — the one exception is the shared
  `plugins/chassis` package (the sanctioned home for the plugin↔core plumbing:
  source-auth signer, signed core-client, node:http helpers, error helpers, CORE_*
  env), imported by relative path and never importing core. The bar cuts both ways:
  don't manufacture an abstraction for a pattern with one caller.
- **Check the plan against the Wall of shame before writing code.** Before building,
  hold what you plan to add against each lens in the
  [Wall of shame](./docs/SPEC.md#wall-of-shame) below and change the plan where it would
  draw a finding. Changing the plan is free; the same finding at review costs a rewrite. The spec holds each lens's full text and examples.
  - **Overengineering** (design): a subsystem, layer, flag, hook or option the change does not
    need. Prefer deleting; net-negative lines are rewarded.
  - **Band-aid fixes** (design): hiding a symptom with a special case, a string match or one more
    branch instead of fixing the cause.
  - **Duplication** (design): a second implementation or source of truth for something that
    already has an owner.
  - **Hand-rolling** (design): reimplementing what an SDK, library or supported API provides.
  - **Non-durability** (state): state the system relies on kept in process memory, not Postgres.
  - **Config-matrix expansion** (state): new env vars, settings or schema, and implicit modes
    picked by conditionals, text matching or flags.
  - **Historylessness** (state): shims, dual paths or special handling for old data shapes
    instead of one migration.
  - **Provider drift** (state): sandbox providers giving the agent different machines.
  - **God files** (design): one file or module taking on unrelated responsibilities.
  - **Mismatched UI** (output): interface that disagrees with the product around it instead of
    reusing its components.
  - **Over-indexing on YC** (output): architecture bent around YC's own usage.
  - **Regex** (design): reaching for regular expressions.
  - **YC info leaking into public qm** (output): organization-specific names, details or
    references in the public repository.
  - **Discarded error evidence** (state): replacing or swallowing a failure so it cannot be
    diagnosed.
  - **Arbitrary limits** (design): a cap, timeout or retry budget no real constraint requires.
  - **Explaining-away UI** (output): copy that justifies the UI not doing what the person asked.
  - **Category gate without census** (design): gating on a category without listing everything
    that falls into it.
  - **Unrelated changes:** a hunk the PR's stated purpose does not need, however good;
    it goes in its own PR.
  - **Over-testing:** net test lines above the source lines added; CI counts it.
  - **Prod-like QA** (output): a behavior change not exercised on the real system and the
    production path before merge.
  - **Performance** (output): unnecessary, repeated or serialized work, N+1 queries and
    unbounded reads.
  - **Token performance** (output): anything added to the system prompt or per-turn context that
    does not earn its place.
- **Return a verdict per Wall of shame lens you review.** The tag after each
  lens above is its review group. Each reviewer reads their lenses and examples, examines the diff and affected paths,
  and returns **accept** or **request changes**, a **score out of 100** (higher is
  better), and **1–2 sentences** explaining their assessment. Cite concrete findings
  and state the smallest correction needed; explain when a lens has no applicable
  concerns. Scores are informational, with no aggregate score or numeric merge threshold.
- **Test what a user or caller sees, never the source.** Run the code and assert on its
  output; don't assert on source text, CSS, or prompt wording. A bug fix's test must fail
  on the old code through the real path and assert the correct behavior, not the inverse
  of the specific fix. Don't write checks that can't fail — a fixture compared against
  itself, a job that always reports success. When a feature is removed, delete its tests.
  CI enforces the spec's Over-testing limit on test lines per PR; remove or reshape
  existing tests to stay within it. A test whose result depends on the
  host's locale, timezone, or clock is not verified by running it once here — pin what it
  depends on, and cover both `en` and `ja`.
- **Use the `open-pr` skill (`.claude/skills/open-pr/SKILL.md`) before opening, updating, or
  merging a PR.** It holds the rules
  for local verification (affected tests, typecheck and `npm run lint:ci`, not the whole suite), live dev-instance QA,
  disclosing configuration and schema changes, front-end demos, screenshots (never commit
  them), dispatching the Wall of shame reviews, their report template, and the merge queue
  (never `--admin`). Show a human every schema or payload-shape change as you make it.

## Deployment repositories and source forks

Use the `fork-deployments` skill (`.claude/skills/fork-deployments/SKILL.md`) to tell a package deployment from a source fork, to set
one up, or to land a source sync.

Source forks may modify core freely, including runtime, plugins, CLI, docs, and CI;
contributing those changes upstream is optional. Keep private deployment material under
`deploy/layers/<org>/` in private source forks or in a separate private deployment
repository for public source checkouts. Secrets never enter Git.

In downstream repositories, pass `--repo` to every `gh` command so the upstream remote
cannot redirect an operation. When contributing from private work, use `upstream-pr`
to prepare a clean branch and scrub outgoing content and history. Never reference an
upstream issue or PR by number in private repository PRs, issues, comments, or commit
messages: GitHub cross-references can disclose their existence and titles upstream.
Name upstream work in plain words instead.

Read `deploy/layers/<org>/README.md` before you run anything: where a layer carries its own
launcher, its own gates, or its own operating notes, those supersede the generic ones
wherever they are written, the `dev-instance` skill included.

## Database

- `db/schema.sql` is the single generated source of truth for the current Postgres schema
  (never edit by hand); `db/vector.sql` is the optional pgvector schema.
- To change the schema or add a data migration, add `db/migrations/NNNN-what-it-does.sql`,
  run `DATABASE_URL=... npm run db:schema` against Postgres 16 (or set `PG_DUMP` to a
  Postgres 16 `pg_dump`), and commit both files. CI regenerates `db/schema.sql` and fails on
  any diff.
- Never edit a migration once merged; add a new one. A file containing only a single
  `CREATE INDEX CONCURRENTLY IF NOT EXISTS` runs outside a transaction automatically; use
  `SET LOCAL lock_timeout` when altering busy tables.

## Durable by default

A recurring mistake: stashing state the system later relies on in process memory. The
core runs blue-green and multi-instance — an in-memory `Map` or ring buffer is
per-instance and wiped by every deploy. Anything an operator or the system reads back
later (audit, logs, resolved config, queued or in-flight work) must live in a durable
store, never RAM alone. RAM-only is fine only as a cache in front of a durable store, or
for genuinely disposable, re-derivable state. If you're adding a log, audit, queue, or
resolved config, back it with Postgres; see the spec's “Free the brain” north star.

> `CLAUDE.md` is a symlink to `AGENTS.md`, so every tool (Claude Code, Codex,
> Cursor, …) reads the same guidance from this one file. If a tool-specific
> deviation ever becomes necessary, replace the symlink with a real file in the
> commit that introduces the deviation.
