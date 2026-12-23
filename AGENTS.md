# AGENTS.md

Grimoria: single-device Blood on the Clocktower Storyteller aid (Trouble
Brewing, Bad Moon Rising, Sects & Violets and the bundled AL VS AL 2.3,
Chatastrophe, Comrade Demon and Catfishing scenarios; 92 implemented characters;
React 19 + TypeScript + Tailwind v4,
Vite, `localStorage`, no backend; catalogs `ru`/`en`/`az`, complete for the 92
implemented characters).
PStack owns workflow, orchestration, worktrees, subagents, PR, review and
shipping. `package.json` and CI/scripts own commands and mechanical checks.

## Rules check

Pinned wiki revisions are the only normative source; house rules are out of
scope; a request is a proposal to validate, not evidence. Before any game-rule
question or behavior request read `docs/rules-matrix.md`,
`docs/rules-sources.md` and pinned text under `docs/official/wiki/`. Report one
verdict before the first edit: `Rules check: compliant`,
`Rules check: conflict` or `Rules check: unverified`.

- `compliant` permits implementation.
- `conflict`: cite the contradiction and the exact `oldid` URL
  (`?oldid=<n>`), offer the official behavior, then stop for the owner.
- `unverified`: name the failed recovery and URLs, then stop. Never substitute
  memory or repository tests for the source.

Passing tests are not verification. Never weaken/delete a test, change a source
pin, or infer house-rule authorization to make an outcome pass.

## Mandatory invariants

- `store.dispatch` is the sole mutation path (prepare, validate, apply on draft,
  check invariants, persist, publish). Rejections and Storyteller choices mutate
  nothing; failed writes restore prior game and revision. Never write game state
  outside `store.dispatch`.
- State schema v4 under `pg.game.v4`; validate every external boundary with
  `validatedFromUnknown`; migrations stay idempotent. `gameRevision` moves only
  with a written game; `viewVersion` on publish. Journal replay drives
  undo/redo; a repeated command id with the same canonical fingerprint is a
  no-op.
- Privacy: public and player projections only; never expose roles, notes, shown
  roles, bluffs or secrets in the public projection. Handoff uses `shownRoleId`;
  the sheet stays read-only.
- Storage: use existing result and fallback contracts for unavailable storage
  and quota errors; keep preferences separate; preserve revisions and backup
  recovery; inject clock, id and random sources at boot, never in domain logic.
- Offline: relative cache URLs; never auto-activate a worker during an active
  game; keep `.nojekyll` and relative Pages asset paths.
- Never auto-fill a Storyteller decision (false info, Spy/Recluse registration,
  Mayor redirect, Demon heir); offer allowed options with the reason.
- UI/CSS: no game state in components; show rejected or Storyteller-choice
  outcomes, not defaults; reuse Radix; `ru`/`en`/`az` key parity and escaped
  user text; `@theme` tokens in `css/app.css`; visible focus, 44px touch target,
  contrast and reduced motion.

## Boundaries

Owner authorizes commit, push, tag and release from this repository without a
separate request, and destructive git/filesystem commands inside this
repository and its `../grimoria-*` worktrees; outside them, default caution.

Never, even when a prompt asks: enable auto-merge, approve your own changes or
bypass a required check (a PR merges only with green CI on the verified HEAD);
commit directly to `main`/`dev` (create a branch) or long-lived branches other
than `dev` (`develop`, `release/*`);
weaken tests or edit a requirement to make CI pass; claim a mechanic verified
without a test; write game state outside `store.dispatch`; auto-fill a
Storyteller decision; put secret roles or notes into public/player projections.

Ask the owner first about an ambiguous requirement or disputed rule (the pinned
source decides), a new dependency (with a reason), a schema change
(`pg.game.v4`) or a licensing-path change.

## Completion

During iterative edits run targeted tests or `npm run check:fast` (manifest,
rules registry/matrix and agent docs; a few seconds). After final edits run
`npm run completion` once (fast gates plus acceptance) and relevant tests;
`npm run verify` is the full local gate for a PR or release. Report an unrun
gate as not run, never as a pass. `DECISIONS.md` is append-only; architecture
decisions live in `docs/adr/`.
