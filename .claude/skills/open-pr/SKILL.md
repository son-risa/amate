---
name: open-pr
description: Verify a finished change, open its pull request, run the Wall of shame reviews, and land it. Use before opening, updating, or merging a PR in this repo, when dispatching its reviewers, or when a change touches the UI, configuration, or schema.
---

# open-pr

The coding rules and the Wall of shame lens list are in `AGENTS.md`. These are the steps
the session that owns the PR follows.

## Before opening

- **Verify locally with the affected tests, not the whole suite.** Run the tests covering
  what you changed plus typecheck and `npm run lint:ci` (exactly CI's Lint job, cached),
  then push and let CI be the full gate — CI
  shards the suite across parallel runners, and reproducing that serially costs several
  times the wall clock for the same signal. Judge "affected" by callers rather than by diff
  size — a one-line edit to a helper with fifty importers reaches all fifty; run everything
  locally when you can't tell what a change reaches.
- **Verify non-trivial behavior changes in a live dev instance before opening a PR.**
  When a change is substantial enough that unit tests alone won't prove it works
  end-to-end — new or changed agent behavior, or anything touching the Slack/web
  surfaces, orchestrator, directory, or cron flows — boot this worktree with the
  `/dev-instance` skill and exercise it through a browser against the configured Slack
  development workspace, or a simulated Slack environment such as the Arga twin, before
  opening a PR.
  Do this Slack QA in **Firefox**, never the
  Slack Mac app, and don't ask permission first — do it on your own; don't wait to be
  asked. Skip it for trivial refactors, docs, config, or pure-logic changes already
  covered by tests.
  Leave review instances running until the PR merges, unless the user asks to stop
  earlier. After merge, tear down that worktree's instance and verify its processes
  and lease are gone before removing the worktree. Preserve shared Postgres and
  persistent data. If the user asks to keep an instance beyond merge, keep its
  worktree too.

## The description

- **Disclose configuration changes in the PR description.** Name added, removed,
  or changed settings, flags, modes, and providers, including defaults, precedence,
  and supported combinations. Explain why; keep this proportional to the change.
- **Keep humans in the loop on schema and data types.** Humans must see and review
  changes to tables and persisted/API payload shapes. Surface them in chat and the
  PR description as you make them: complete affected old and new shapes, including
  keys, indexes, constraints, enum variants, and JSON fields, with representative
  before/after rows. Label invented examples. Account for every field kept, moved,
  transformed, or dropped; explain migration, backfill, rollout, and compatibility
  effects. Distinguish approved design, implemented code, and live schema. A migration
  diff alone is not enough. If configuration or schema is unchanged, say so explicitly.
  Schema changes are new files in `db/migrations/` plus a regenerated `db/schema.sql`; see `db/README.md`.
- **Keep screenshots out of Git and app assets.** Never commit screenshots or create
  a tracked screenshots directory, including under docs or QA. Capture review images
  in a temporary directory outside the checkout or an ignored local output directory,
  and attach them to the PR or host them externally. Do not bundle review screenshots
  into the app. Only actual product assets, such as icons and instructional media,
  belong in the app bundle. `.gitignore` ignores image files and CI fails when a tracked
  file is ignored; a product asset needs its own `!path` line there.
- **Demo every front-end change in the PR.** Anything an operator or user sees
  rendered — admin/web/portal UI, Slack surfaces, emails — ships with a way for a
  reviewer to see the result without booting it. Prefer a link to a live demo app
  (e.g. the built UI served against a small mock API, published internally) so the
  reviewer can click around the real thing; note in the PR what's mocked. Fall back
  to screenshots only when a live demo isn't practical (e.g. Slack surfaces, emails),
  and then show the after state (before/after for changes to something that existed),
  rendered against realistic data. Attach or externally host these screenshots; never
  commit them to satisfy this requirement.

## Reviews and landing

- **Run independent Wall of shame reviews in parallel for every PR.** First triage with
  one fast, cheap model, the latest Haiku: give it the diff and every lens in the current
  [Wall of shame](../../../docs/SPEC.md#wall-of-shame), and have it mark each lens relevant or
  not, keeping any lens it is unsure about. Lenses marked _always reviewed_ in the spec
  skip triage and always get a reviewer. Every PR also gets one fresh-context correctness
  reviewer that hunts for the bug, the missed edge case and the regression. Then dispatch
  one fresh-context reviewer per lens group that holds a relevant lens; the list in
  AGENTS.md tags each lens with its group (design, state or output). A lens in the spec that
  list does not tag, other than one marked _checked by CI_, joins the design group. A source-sync PR
  is reviewed as the `update-qm` skill's "Review the sync PR" section describes. Every
  correctness, group and sync-bundle reviewer uses the author's model, including for lenses
  the spec marks _reviewed on Sonnet_. The report still gives each lens its own row; when several
  reviewers judged one lens, the row is Accept only if all of them accepted, carries the
  lowest score and names every reviewer. Launch
  reviews asynchronously and in parallel within available capacity, queuing any overflow. Do not wait for
  reviews before opening or updating the PR, running checks, or continuing other work.
  Give each reviewer the raw evidence (diff, commands, logs, provider config), never the
  author's summary of it. AGENTS.md says what each reviewer returns.
  Put each reviewer's actual verdict, score, and concise assessment in the **PR
  description**, labeled by lens and reviewer and tied to the reviewed commit. Update
  the description as reviews arrive; mark pending reviews honestly and never invent
  results or substitute the author's self-review. Use the [report template](#wall-of-shame-report-template).
  After edits, have independent reviewers reassess affected lenses and explicitly carry forward unaffected results.
  These reviews run alongside PR work; before merging, every relevant lens must have accepted
  and all requested changes must be resolved. Only a human maintainer can waive a lens, for
  one PR: keep the reviewer's actual score, set the verdict to `Waived`, and write the
  assessment as `Waived by <name>:` followed by the objection that was waived. Never
  write a waiver the maintainer did not give, and never record one as Accept. The
  `Wall of shame review` CI check fails until the description's report covers every lens
  for the PR head: relevant lenses with an Accept or Waived verdict, and the rest as
  `Not relevant` with the triage model as reviewer and its one-line reason as the
  assessment. Lenses marked _checked by CI_ are computed by that check from the diff: skip
  them in triage and review, and give them a row only to record a waiver, or a reviewer's
  Accept for Over-testing in the two cases the spec's lens allows: a `security` patch
  testing untested code, or a PR changing no source file that repairs existing tests.
- **Land PRs through the merge queue.** When a PR's checks and reviews pass,
  `gh pr merge <number>` queues it rather than merging it. The queue runs the tests the
  PR's changes can reach (`scripts/select-ci.ts`) on the exact commit that will land,
  reusing the PR's run when `main` has not moved. `main`'s CI/CD reuses the queue's run, and
  the Full suite workflow runs everything on each `main` push.
  Never bypass the queue with `--admin`.

## Wall of shame report template

Replace the example rows. Use `✅ Accept` and `❌ Request changes` in the Verdict column.
Leave `Waived`, `Not relevant`, and `Pending` unmarked.

```md
## Wall of shame review report

Reviewed commit: `<full PR head SHA>`.

| Lens   | Reviewer   | Verdict            | Score   | Assessment   |
| ------ | ---------- | ------------------ | ------- | ------------ |
| <lens> | <reviewer> | ✅ Accept          | <N>/100 | <assessment> |
| <lens> | <reviewer> | ❌ Request changes | <N>/100 | <finding>    |
```
