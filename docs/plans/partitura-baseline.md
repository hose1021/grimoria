# Partitura integration — production baseline

Captured before any integration code change. Production source is clean at the
baseline commit; only untracked plan/design artifacts existed in the working
tree.

## Repository baseline

- Repository: `hose1021/grimoria` (`git@github.com:hose1021/grimoria.git`)
- Branch at capture: `dev`
- HEAD: `d5f9f04ad5f8e743af963627b276f9ef2ca652c0`
- HEAD summary: `Merge pull request #1055 from hose1021/chore/anti-slop-lint-cleanup`
- Working tree: untracked `.agents/`, `design/arena/`, `docs/plans/`, `skills-lock.json`; tracked production files unchanged.
- Date: 2026-12-31 (workspace date).

## Baseline checks

| Check | Command | Result |
|---|---|---|
| Fast invariants + acceptance | `npm run completion` | PASS: 2823 node tests / 134 browser cases manifest, 207 rules, 92 matrix roles, 88 test files, 752 cited tests |
| Typecheck | `npm run typecheck` | PASS (all five tsconfig projects) |
| Unit tests | `npm test` | PASS: 2540 tests, 0 fail, 20.9s |
| Production build | `npm run build` | PASS: Vite build, 340 modules, 3.01s; existing large-chunk and Radix `"use client"` warnings only |
| Lint | `./node_modules/.bin/oxlint src scripts vite.config.ts .omp/skills/verify-grimoria/verify.ts` | PASS (exit 0, version 1.93.0); the `npm run lint` wrapper output failed JSON parsing in this host shell, direct binary is the recorded baseline |
| Git status | `git status --short` | Only expected untracked artifacts; no tracked production diff |

## Baseline limitations recorded before integration

- `npm run verify` does not run browser/scenario suites or mutation probes by design.
- Browser checks and scenarios build with `vite build --mode test`; production
  build has no browser smoke harness yet. PR-1 adds the minimal non-test-entry
  harness.
- No Partitura preference flag, `src/ui/partitura` tree, or production smoke
  harness exists at baseline.

## Integration branch rule

Do not commit directly to `main`, `dev`, or `v2`. Work on feature
branches/worktrees created from the baseline commit; all Partitura integration
PRs target the long-lived `v2` branch, not `dev` or `main`. Keep untracked
design/arena artifacts out of integration commits.
