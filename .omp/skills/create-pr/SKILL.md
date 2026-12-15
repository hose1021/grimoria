---
name: create-pr
description: >
  EXPLICIT TRIGGER: read this skill before creating or editing a Grimoria branch,
  commit, changelog entry, PR title or PR body, including local-only PR
  preparation with no push. It lists the repository's checked PR contracts and
  validation commands.
metadata:
  internal: true
---

# Grimoria PR contracts

PStack owns workflow, orchestration, worktrees, subagents, push, PR, review,
shipping and merge. This skill adds only Grimoria-specific contracts that the
repository checks:

- Branch and PR title: run `node scripts/check-git-conventions.ts`; its error
  lists the allowed branch prefixes and commit types. Use
  `<type>(<scope>): lowercase imperative subject (#N)` with no trailing period.
- PR body: copy `.github/pull_request_template.md` and keep `## Summary` and
  `## Verification`. Put `Issue: #N`, `Risk: R0-R3`, `Evidence:` and the single
  `Rules check:` line at column zero. Validate with
  `node scripts/check-risk-tier.ts <body> <changed-files>`.
- Risk is decided by the diff; never declare a lower tier than the script
  reports. R2/R3 need rule ids, pinned oldid source, asserting test and
  RED/GREEN evidence as required by the script; R0/R1 need executed evidence.
- Feature/fix change: add a `## [Unreleased]` entry to `CHANGELOG.md` and do not
  change `VERSION` in the feature/fix PR. `DECISIONS.md` is append-only.
- During iterative edits run targeted tests or `npm run check:fast`; after final
  edits run `npm run completion` once and the relevant tests. Report only executed
  checks, and report an unrun check as not run.
- Stop before merge unless the user or PStack explicitly asks to merge; never
  enable auto-merge, self-approve or bypass a required check.
