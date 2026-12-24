---
name: fork-deployments
description: Tell a package deployment from a source fork, and set up or maintain a private source fork. Use when creating or customizing a deployment or fork, or landing a source sync.
---

# fork-deployments

Before acting, run `git remote -v` and inspect the checkout. `origin` pointing at
`yc-software/qm` identifies upstream. Another origin alone does not identify a source
fork: a package deployment has its own `qm.config.jsonc` and pinned `@yc-software/qm`
dependency, while a source fork carries the QM source tree and upstream ancestry.

Package deployments customize config, tools, skills, and services without copying core.
`AGENTS.md` says what a source fork may change and where private deployment material
goes. The README section "Customize your instance" documents both paths and explicit
source builds.

Create private source forks as standalone repositories outside GitHub's fork network.
Seed only `main` and set the default branch explicitly; never use `git push --mirror`.
Use `update-qm` to merge source updates without rebasing published history or discarding
intentional local changes. Land source-sync PRs without squashing or rebasing away their
upstream ancestry. Package deployments update their dependency instead.
