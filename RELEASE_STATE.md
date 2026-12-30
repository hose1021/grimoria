# Release state

Canonical handoff for the owner-controlled release. Updated 2026-12-30.

## Grimoria 1.5.1 release handoff

- Published: Grimoria 1.5.1 is the target version for dev-to-main release PR #1038 and its subsequent owner-approved merge and Pages workflow; the target is not yet deployed. This preparation entry is not publication evidence.
- Actual publication baseline: Pages last succeeded at main `4067111c62acc6316d5a348103659fa71b0ff4a2` (1.4.1, run `51890136640`); the verified live version remains 1.4.1. Current main is `796f9bd06e3d41b226f6f9578e9062d1ab6b05fd` (1.5.0), whose Pages run `52205233435` failed after the main-push git-conventions failure (default merge commit subject). The latest published GitHub Release/tag is v1.4.0. Release 1.5.1 includes the 1.5.0 Traveller/Fabled roster and side-selection additions that have not reached Pages.
- Scope: restore the blue palette (#1034); seven independently reviewed fixes integrated in #1052: compact localized Storyteller dock (#1041), large-table Traveller nomination persistence (#1040), one exile procedure per Traveller per day (#1042), player-known alignment and private role-card protections (#1039), complete bundled acceptance and release merge-title regression (#1043), immediate Vigormortis neighbour poison reconciliation after manual correction (#1044), and Vigormortis ability-instance termination across genuine character loss/reacquisition (#1050). Storyteller control, side buttons, original blue palette and all prior published journal behavior are preserved.
- Compatibility: cumulative ruleset `tb-bmr-snv-2026-12-30.2`, 78 accepted journal identities (including `.30` and `.30.1`) and existing `pg.game.v4` save format. RU/EN/AZ retained, no new dependencies. #972 is unresolved and explicitly excluded pending the owner decision; broader mixed-script #973 remains deferred.
- Verification: #1052 exact reviewed head `2a92f9fa8ff6b48a469d8977cadc31c9394f11a7` passed all ten required GitHub checks and independent final integration review; merged into dev `4fdb9eb0c284fe24a5dd095cb687ed96e7ca4538` with the same tree `1200e84de93da72a9d8c110757178b51ebf9d7c2`. The integrated implementation passed 778 targeted tests, registers 2,823 node tests and 134 browser cases, and includes exact-head successful Playwright, full-game scenarios, mutation and semantic gates. The compatibility archive preserves prior fixture bytes; both new draft fixture contents were independently verified before and after formatting. The mobile compact-dock checks covered 320px and 390px in all three UI languages. This evidence applies to the integrated implementation, not the later metadata or final release PR. No new real-game field trial, soak or cross-browser certification is claimed. Require exact-head CI and separate owner approval before promoting; record actual main merge SHA, live Pages publication, tag, GitHub Release and back-merge evidence after those actions succeed.

## Release checklist 1.5.1 (#1036)

- [x] Prepare version, changelog and scope from verified dev.
- [ ] Verify ten required checks on the metadata and final release pull requests.
- [ ] Obtain separate owner approval for main merge and verify successful Pages deployment from the main merge commit.
- [ ] Tag and publish the GitHub Release only as authorized; back-merge into dev and record final publication evidence.

## Prior release preparation 1.5.0 (historical)

- State: Grimoria 1.5.0 was prepared on `dev` at `06802e15ae9f904becdaa8d7d5069a29564c463e` and merged into `main` at `796f9bd06e3d41b226f6f9578e9062d1ab6b05fd` by PR #1033; no `v1.5.0` tag or GitHub Release was recorded at preparation of 1.5.1.
- Scope: manual-only Traveller and Fabled roster (late Travellers join as extra seats with a Storyteller-chosen alignment, day exile is a death outside execution and vote rules, and the publicly chosen Fabled list sits outside the seats) and Good side / Evil side buttons under the `/player` number list at 9 or more players for the first two players. Individual Traveller and Fabled abilities remain Storyteller-resolved.
- Compatibility: current cumulative ruleset `tb-bmr-snv-2026-12-26.7`, 75 accepted journal identities, existing `pg.game.v4` save format, Russian/English/Azerbaijani reference and UI retained. No new dependencies, general redesign or retrospective changes to older journals.
- Baseline: current main before release preparation is `4067111c62acc6316d5a348103659fa71b0ff4a2` (1.4.1); the latest published GitHub Release is 1.4.0.
- Verification: audited implementation evidence on the prepared dev tree: 2,529 app tests, gate/script tests and the updated test manifest passed locally. This describes the implementation tree, not the metadata or release pull request head. Require exact-head CI and independent review before promotion; actual deployment, tag, GitHub Release and back-merge evidence will be recorded after separate owner approval. No new field trial, soak or cross-browser certification is claimed.

## Release checklist 1.5.0 (#1031)

- [x] Prepare version, changelog and scope from verified dev.
- [ ] Verify ten required checks on the metadata and final release pull requests.
- [ ] Obtain separate owner approval for main merge and verify successful Pages deployment from the main merge commit.
- [ ] Tag and publish the GitHub Release only as authorized; back-merge into dev and record final publication evidence.

## Prior release preparation 1.4.1 (historical)

- State: Grimoria 1.4.1 was prepared on `dev` at `d222e8e6fce6a2b34247171a40e9ab31bb327c7f` and merged into `main` at `4067111c62acc6316d5a348103659fa71b0ff4a2` by PR #1030; no `v1.4.1` tag or GitHub Release was recorded at preparation of 1.5.0.
- Scope: 26 confirmed audit items completed across 14 fix pull requests on `dev` `bdae546df5d2e2d95f308db6268214c0a5268acc`: gameplay and Storyteller controls, acquired and lost ability lifecycles, ordinary BMR ordered attacks, bundled Catfishing/Chatastrophe behavior, privacy, save validation/recovery, compact table labels and CI/simulator verification. The dated changelog lists the resolved issues; generic custom Fabled and broad mixed-script limitations (#972, #973) remain outside scope.
- Compatibility: current cumulative ruleset `tb-bmr-snv-2026-12-26.7`, 75 accepted journal identities, existing `pg.game.v4` save format, Russian/English/Azerbaijani reference and UI retained. No new dependencies, general redesign or retrospective changes to older journals.
- Baseline: the previously published version remains 1.4.0 (see historical baseline below). Current main before release preparation is `10fc21078d8e64b6f068cae4f315856170d9c542`.
- Verification: audited implementation evidence at `dev` `bdae546df5d2e2d95f308db6268214c0a5268acc`: 2,519 app tests, 224 gate/script tests, 751 cited tests and 132 Chromium browser cases passed. This describes the implementation tree, not the metadata or release pull request head. Require exact-head CI and independent review before promotion; actual deployment, tag, GitHub Release and back-merge evidence will be recorded after separate owner approval. No new field trial, soak or cross-browser certification is claimed.

## Release checklist 1.4.1 (#1028)

- [x] Prepare version and changelog from verified dev.
- [ ] Verify ten required checks on the metadata and final release pull requests.
- [ ] Obtain separate owner approval for main merge and verify successful Pages deployment from the main merge commit.
- [ ] Tag and publish the GitHub Release only as authorized; back-merge into dev and record final publication evidence.

## Published baseline 1.4.0 (historical)

- Grimoria 1.4.0 was published on `main` at `59dada2d9c29a1887f9e20893604989c94c9c861`, annotated tag `v1.4.0` (tag object `06f6e4941d678143866b96c032e3be0584f9c82d`), the GitHub Release published 2026-12-25T23:47:28Z at https://github.com/hose1021/grimoria/releases/tag/v1.4.0, a successful Pages deployment from the same commit (run `51865784480`; deployed version `1.4.0` verified at https://hose1021.github.io/grimoria/ with the gothic palette CSS), back-merged into `dev` by PR #1016.
- Scope: gothic dark-ink palette across the app surfaces and brand assets: Woodcut Ink ground `#141112`, Parchment Bone type `#D4C2A3`, Rusted Iron edges and Affliction Red actions `#B62224`, with matching favicon, logo, app icons, manifest and theme metadata (#1007). No new dependencies, save schema or ruleset changes; layout, behavior and localization are unchanged.
- Baseline: Grimoria 1.3.0 was deployed to Pages from `main` at `e57ecc500bef899db71560a53eedc9a6d7192273` (run `51860303723`; deployed version `1.3.0` verified at https://hose1021.github.io/grimoria/) and back-merged into `dev` at `b7cde78806a787a6dace423d375f15b7326df7d5`; its tag and GitHub Release were not published (#978). The prior published release was Grimoria 1.2.0 on `main` at `c57046f1fa2a4ffa682726cb88c683320f47a664`, annotated tag `v1.2.0` (tag object `9207c3acad8d79b4bbb2187b3bf5f5b4bba51ff7`), the GitHub Release published 2026-12-25T20:24:31Z at https://github.com/hose1021/grimoria/releases/tag/v1.2.0, a successful Pages deployment from the same commit (run `51842458190`; deployed version `1.2.0` verified at https://hose1021.github.io/grimoria/), back-merged into `dev` by PR #951.
- Verification: release PR #1012 passed all ten required checks on `a7d017b4fac62e1b5150cf4b1b7c54b8fd5236c6`; the Pages workflow verified the built `1.4.0` artifact and the deployed bundle contains the gothic palette colors. No new field trial, soak or cross-browser certification is claimed.

## Historical release checklist 1.4.0

- [x] Prepare version and changelog from the current dev.
- [x] Verify all ten required checks on the exact release pull request head.
- [x] Verify the main merge commit and successful Pages deployment.
- [x] Tag, publish the GitHub Release and back-merge into dev.

## Published baseline 1.2.0 (historical)

- Grimoria 1.2.0 was published on `main` at `c57046f1fa2a4ffa682726cb88c683320f47a664`, annotated tag `v1.2.0` (tag object `9207c3acad8d79b4bbb2187b3bf5f5b4bba51ff7`), the GitHub Release published 2026-12-25T20:24:31Z at https://github.com/hose1021/grimoria/releases/tag/v1.2.0, a successful Pages deployment from the same commit (run `51842458190`; deployed version `1.2.0` verified at https://hose1021.github.io/grimoria/), back-merged into `dev` by PR #951.
- Scope: show each scenario's first-night and other-night order on the role sheet, and require the Lil' Monsta first-night holder choice under ruleset `tb-bmr-snv-2026-12-25`. No new dependencies or save schema changes.
- Baseline: Grimoria 1.1.0 was published on `main` at `010d7659560d3c3efa529c88599130f5ca80979b`, annotated tag `v1.1.0` (tag object `1327d593dbb4d8f8716cdb883acfb270e07d8781`), the GitHub Release published 2026-12-24T14:51:02Z at https://github.com/hose1021/grimoria/releases/tag/v1.1.0, a successful Pages deployment from the same commit (run `51607247113`; deployed version `1.1.0` verified at https://hose1021.github.io/grimoria/), back-merged into `dev` by PR #942.
- Verification: release PR #949 passed all ten required checks on `d3978432c52b68196d8bd7f8df0a45284169d8ee`; the Pages workflow verified the built `1.2.0` artifact. No new field trial, soak or cross-browser certification is claimed.

## Published baseline 1.1.0 (historical)

- Grimoria 1.1.0 was published on `main` at `010d7659560d3c3efa529c88599130f5ca80979b` (Pages run `51607247113`; deployed version `1.1.0` verified at https://hose1021.github.io/grimoria/), annotated tag `v1.1.0` (tag object `1327d593dbb4d8f8716cdb883acfb270e07d8781`), GitHub Release https://github.com/hose1021/grimoria/releases/tag/v1.1.0 published 2026-12-24T14:51:02Z, back-merged into `dev` by PR #942.
- Scope: Chatastrophe, Comrade Demon and Catfishing scenarios, 92 implemented characters, the Lil' Monsta Demon-token model, the Amnesiac reminder panel and the table seat-label readability fix.

## Published baseline 1.0.2 (historical)

- Grimoria 1.0.2 was deployed to Pages from `main` at `163d08053d83d4ff885fb51bbc513da6ccbb650c` (run 50273281006); no v1.0.2 tag or GitHub Release was created.

## Published baseline 1.0.0 (historical)

- Grimoria 1.0.0 was published on `main` at `1b569ec1be0281ae9b67f70a37f61a2bc69f6cbf`, annotated tag `v1.0.0` (tag object `55a2e8b50704d82fd877411ca853aefc6018f855`), the GitHub Release published 2026-12-16T22:56:29Z at https://github.com/hose1021/grimoria/releases/tag/v1.0.0, a successful Pages deployment from the same commit (run `49925925499`; deployed version `1.0.0` verified at https://hose1021.github.io/grimoria/), back-merged into `dev` at `3fc3cd84a849962d086cf319b971b79956d83c19`.
- 1.0.0 is the first stable release: 82 implemented characters across the four bundled scenarios and supported mixed scripts, with complete RU/EN/AZ localization, offline assets, persistence/replay and privacy protections, and the reviewed audit follow-up fixes (#870–#873).
- New games use ruleset `tb-bmr-snv-2026-12-16.2`; earlier journal identities keep their recorded behavior.
- Previous release, historical and not current: Grimoria 0.22.4 on `main` at `8fad996d`, annotated tag `v0.22.4` (tag object `35dbde2d`), the GitHub Release published 2026-12-15T18:14:35Z at https://github.com/hose1021/grimoria/releases/tag/v0.22.4, a successful Pages deployment from the same commit (run 49612296474), back-merged into `dev` at `d95ec8f8`.

## v1.0.0 release evidence (2026-12-17)

- Scope: 82 characters (72 standard and 10 carousel) across four bundled scenarios — Trouble Brewing, Bad Moon Rising, Sects & Violets and AL VS AL 2.3. AL VS AL 2.3 runs automatically as a host-choice scenario: 16 verified roles, 8 `requires-storyteller-choice` roles and 14 host-choice rows. The 18 registered jinx pairs are 9 `verified`, 4 `requires-storyteller-choice` and 5 `unsupported`.
- Localization: UI, reference, tips, demo and accessibility labels are complete in Russian, English and Azerbaijani (#818 closed COMPLETED).
- Current verification inventory: 535 official rules, 193 engine rules and 90 UI contracts; 401 `ENGINE_VERIFIED`, 29 `ENGINE_PARTIAL` and 105 `ROLE_LEVEL_ONLY`; 134 official rule exceptions and 109 UI exceptions (99 rule + 10 contract), with all 243 rows independently reviewed and owner-approved 2026-12-16 under #825 question 2 (comment 7778022131) and zero recorded mechanical gaps. #823 and #824 are closed COMPLETED; #826's independent acceptance matrix was closed COMPLETED for the pre-follow-up candidate and its updated evidence is recorded in #826/#825 comments.
- PR #868 audit follow-up fixes merged into `dev`: #870 / PR #874 `cea90031` preserves the Evil Twin pair through store import and reload; #872 / PR #875 `4bfaa114` keeps the Vigormortis permanent poison choice beside a Soldier and a Monk-protected Townsman; #871 / PR #877 `53eca994` suspends a standing Pukka poison during Monk protection and keeps cleared poisons inactive; #873 / PR #876 `352fcba8` blocks Pages deployment of changed files when a push keeps the previous VERSION. Final code SHA: `352fcba80197f642e0b68ebc0b74dbfa57d69a56`. Ruleset identities: `.16.1` adds the Vigormortis fix and `.16.2` is current and adds the Pukka lifecycle; `.16` and earlier keep recorded behavior.
- Evidence at final code SHA `352fcba8` (clean detached worktree; PR #876 exact head `a2ea507b` has identical tree `0f02530312b29e74a6d6a041cf7c423c4f30a336`): `VERIFICATION_BASE_REF=origin/dev npm_config_json=false npm run verify` passed with 2,218 unit tests / 0 failures and 209 gate tests / 0 failures (`check-acceptance`: 82 matrix roles, 75 test files, 649 cited tests; findings gate 0 known findings); `gates.ts --scope=all` passed (535 official / 193 engine / 90 UI contracts); Chromium browser suite passed 105/105 cases after one transient `offline-role-art` ERR_ABORTED, with a focused rerun and full rerun both passing; full-game scenarios passed 13/13; local mutation probes passed 10/10 with a Windows junction environment shim after the unmodified harness hit the known symlink EPERM, and exact-head PR #876 CI Critical mutation probes passed on the identical tree; the owner-directed 2,000 fixed-seed all-script run (seeds `100000..101999`, `seed=100000`) passed with 48,395 oracle checks, 49 rule IDs, 82 roles, 13 interactions, 0 failures and 0 discrepancies (13 classified draws), with no 100,000-seed run.
- Owner decisions recorded 2026-12-17: Chromium-only verification is accepted for v1.0.0; Firefox and WebKit certification are out of scope and no cross-browser compatibility is claimed. The 243 coverage exceptions are independently reviewed and owner-approved; AL VS AL automatic support level and P3 fixes are accepted; #808 cleanup is deferred post-release. The owner explicitly authorized v1.0.0 publication under #828 and skipped #827 field/soak evidence; no 20-game log or 14-day soak is claimed, and no 100,000-seed run was performed.
- Release status: released and deployed. Owner authorized v1.0.0 publication under #828 on 2026-12-17 and skipped #827 field/soak evidence; release PR #879 merged into `main` at `1b569ec1be0281ae9b67f70a37f61a2bc69f6cbf`, annotated tag `v1.0.0` object `55a2e8b50704d82fd877411ca853aefc6018f855`, GitHub Release published 2026-12-16T22:56:29Z, Pages run `49925925499` succeeded with deployed version `1.0.0`, and the release was back-merged into `dev` at `3fc3cd84a849962d086cf319b971b79956d83c19`; final acceptance records in #825/#828 carry the actual results.

## Release order (#223)

One ordered release step; this file is written inside it, not after it.

1. Prepare the release pull request: `VERSION`, `CHANGELOG.md` and the published wording here. The release gate rejects a file that still calls `VERSION` a candidate or says nothing was published.
2. Verify all required checks and independent review on the final head; obtain the owner's merge authorization. Merge into `main` using the exact conventional release PR title as the actual merge commit subject. GitHub's default “Merge pull request #…” subject fails the main-push conventions check even after green PR checks. In repository settings, prefer “Pull request title” as the default merge commit message; otherwise explicitly replace the subject before confirming. With the API, pass the PR title as the merge commit title, not only the commit body. Do not turn off the exact-head conventions check.
3. Verify the required checks and Pages workflow on the actual main merge SHA, and verify the displayed version on the live site. A green release PR, a merge, or a preparation entry here alone is not deployment evidence.
4. Only after successful publication and owner authorization, tag `vX.Y.Z` and publish the GitHub Release at the verified main merge SHA. Back-merge `main` into `dev` through its own verified PR, record the deployment, merge, tag, Release time and back-merge evidence here, and close the release issue when complete.

## Release checklist 1.0.0

- [x] Prepare release metadata from `dev` at `0c74c3fa`.
- [x] Verify exact-head GitHub CI and independent release checks before signing off.
- [x] Obtain the owner's explicit merge approval before updating `main` and triggering Pages (owner approval recorded 2026-12-17 in #828; #827 field/soak skipped by owner decision).
- [x] Verify the deployed Pages version.
- [x] Tag, publish the GitHub Release and back-merge only as authorized.
- [x] Record final acceptance evidence in #825 and close #828 after deploy; #223 remains closed NOT_PLANNED and is not the v1.0.0 acceptance record.

## Historical baselines (do not treat as current)

The sections below describe the 0.6.0 baseline and earlier evidence. They are historical where this section gives a newer SHA or count.

- 0.6.0 is merged on `main` at `f7aba4f0111f4300bb326a402e9514ad0bab05ab` (owner merge of #366). Do not modify `main` or create a tag without a new owner instruction.
- Current code evidence base: `dev` `47f9d38` (after #424–#444). A later docs-only commit may move the branch head; this SHA names the code tree the evidence was taken on.
- Previous baseline: `40f6830cbffb762bc154ac01764fb082e376a066`.
- 0.6.0 tree: the three defect fixes (#421), release-state #422 and the serve-dist harness fix (#423).
- Post-0.6.0 `dev` evidence: #424 adjudication persistence, #425 S&V/shared atomic mappings, #426 per-script acceptance, #427 Clockmaker/Oracle capability slice, #428 TB/BMR atomic mappings, #429 state handoff, #430 Tinker persistence, #431 Mathematician capability, #432 shared-rule tests, #433 cross-role replay/undo, #435 ownership CI, #436 verify pipeline, #437 Flowergirl/Town Crier capability, #439 #211 inventory, #440 Juggler wake, #441 Philosopher/Seamstress/Witch wakes, #443 death-step capability + Klutz, #444 Barber/Sage/Sweetheart death steps.

## Earlier `dev` evidence (`47f9d38`)

This section is historical evidence from an earlier dev tree. Refer to Current state above for the published version.

| Check | Result |
| --- | --- |
| `npm test` | 1435/1435 pass |
| `npm run verify` | pass (typecheck, lint, format, tests, build, fallback, offline, source policy, provenance 82, acceptance 72 roles / 52 files, version, ownership) |
| `npm run verification:mutation` | 10/10 critical mutations detected |
| `VERIFICATION_BASE_REF=origin/dev gates --scope=all` | pass, 0 findings; 172 engine rules |
| Atomic coverage | 392 `ENGINE_VERIFIED`, 24 `ENGINE_PARTIAL` (host-choice), 107 `ROLE_LEVEL_ONLY` of 523 official rules; 416 atomic entries (`traceability.json` summary for the level counts and `officialRules`; the `rules` array length in `atomic-map.json` for the entry count) |
| Browser suite | 51 cases, full pass on `1ed5568`, including `adjudication-persistence`, `pithag-deaths`, `tinker-first-night`, `journal-pairs` |
| Ownership ledger | 44 capability + engine reference, 22 engine branch, 5 capability-only, 1 shared |

Browser evidence uses the built production artifact and the real `/table` route. Focused checks are also registered in the full suite.

- PR #424 CI green: Mayor, Pacifist, madness and Slayer decisions applied through `/table`, replay, undo/redo, reload, replay again.
- PR #425 and #428 CI green: 35 reviewed atomic mappings, each with a named test assertion.
- PR #426 recorded the independent TB/BMR/S&V acceptance report; it is retained in git history.
- PR #427 CI green: Clockmaker and Oracle answers moved to information capabilities with byte-identical stored records.
- PR #430 CI green: the first-night Tinker death now has replay, undo, redo, reload and post-reload replay proof.
- PR #431 CI green: the Mathematician answer moved to an information capability; 1402 tests at that point.
- PR #432 CI green: six shared sentences now have behavioral tests and atomic mappings; 172 engine rules.
- PR #433 CI green: Pit-Hag, Barber, Snake Charmer, Slayer and Mastermind replay/undo paths all reproduce the canonical state.
- PR #435 CI green: the role-ownership test now matches the migrated ledger and runs in CI.
- PR #436: `npm run verify` now runs the ownership and serve-dist tests locally.
- PR #437 CI green: Flowergirl and Town Crier answers moved to information capabilities.
- PR #440 CI green: the Juggler wake moved to a `night-step` capability.
- PR #441 CI green: Philosopher, Seamstress and Witch wakes moved to `night-step` capabilities.
- PR #443 CI green: `death-step` capability and `deathStepOf`; Klutz migrated.
- PR #444 CI green: Barber, Sage and Sweetheart death steps migrated; 1435 tests.
- #423 fixed the scenario harness half-sent 404 when a fresh build lacks `404.html`.

## Confirmed defects closed on `dev` (`3a385b4` and later)

### Pit-Hag arbitrary deaths (SNV #219)

- Pinned source: Pit-Hag r2998, `docs/official/wiki/Pit-Hag.r2998.wikitext`.
- First divergent layer: UI condition. `canKill` becomes true only inside the completion, after the one-shot console payload is built.
- Fix: `canMarkStepDeaths` exposes the marking control when the draft names a not-in-play Demon; the engine keeps the official guard.
- Negative case: an in-play character hides the control, and a forced death preview is rejected with `error.51`.
- Browser proof: target and role chosen through real controls, death marked, command confirmed, state read back.
- Consequences: target becomes `nodashii`, the victim dies, the journal replays to the identical canonical state, undo restores both seats, redo reapplies.

### Tinker first-night death (BMR #218)

- Pinned source: Tinker r3282, `docs/official/wiki/Tinker.r3282.wikitext` — "You might die at any time."
- First divergent layers: the role's night-step arm declared `timing: "other"`, and the queue had no first-night host step.
- Fix: the arm is `timing: "any"`; `buildBmrNightQueue` appends the Tinker host step outside the printed order, so later step keys do not shift.
- Compatibility: `FIRST_NIGHT_TINKER_RULESET_VERSION` keeps older journals on their recorded queue; the Tinker replay fixtures still pass.
- Negative case: a good Tea Lady neighbour protects the Tinker; the marked death is prevented and no death is recorded.
- Browser proof: night 1 opens on the Tinker step, the death control is reachable, the death is recorded, the step advances, and the winner stays unset.

### Dreamer/Sage journal inspection (SNV #219)

- Pinned source: Dreamer r2904 and Sage r3009, `docs/official/wiki/Dreamer.r2904.wikitext`, `docs/official/wiki/Sage.r3009.wikitext`.
- First divergent layer: the side panel sliced `state.log` to the last eight lines before rendering, with no route to the older history.
- Fix: `EventLog` keeps the eight-line preview and offers the full journal; each entry exposes its host-choice case.
- Source of truth: `state.log`, written by the existing command flow; the pairs are not recomputed in the UI.
- Privacy: both pairs remain absent from `publicGameView`; the history stays in the Storyteller menu.
- Browser proof: two recorded pairs sit beyond the preview, remain hidden in the preview, appear after expansion, and survive reload; both journals replay with their pair entries.

## Consequential choice inventory (#216)

Every mechanical choice named in #216 now has a production `/table` path, a
shared engine writer, and a fail-closed browser proof where listed.

| Choice | Production browser check | Engine writer | Reload / undo / replay |
| --- | --- | --- | --- |
| Mayor redirect | `mayor-redirect`, `adjudication-persistence` | `resolveAttack` / `mayorRedirects` | apply, journal replay, undo/redo, reload, replay |
| Demon heir | `heir-question`, `heir-sheet`, `heir-reload` | `chooseDemonHeir` | explicit reload |
| Pacifist survival | `pacifist-survival`, `adjudication-persistence` | `executeByDecision` | apply, journal replay, undo/redo, reload, replay |
| Tinker death | `tinker-first-night`, `tinker-night` | `recordBmrOutcome` | apply, journal replay, undo/redo, reload, replay (#430) |
| Cerenovus/Mutant madness | `madness-execution`, `cerenovus-privacy`, `adjudication-persistence` | `applyMadnessPenalty` | apply, journal replay, undo/redo, reload, replay |
| Evil Twin pairing | `role-corrections` | `manualCorrection` | `evil-twin-choice.test.ts` replay and undo |
| Slayer x Recluse | `drunk-slayer`, `adjudication-persistence` | `useSlayer` | apply, registration persisted, journal replay, undo/redo, reload, replay |
| Pit-Hag arbitrary deaths | `pithag-deaths` | `recordSvOutcome` | journal replay, undo and redo in the browser |

Residual #216 work: none of the named mechanical consequences is unproven. The
legal-option matrix below records the accepted and refused choices.

### Legal-option matrix

| Choice | Legal options | Rejected or no-effect | UI gate |
| --- | --- | --- | --- |
| Mayor redirect | Only when a living, unimpaired Mayor would die from the Imp. Any other seat may be named, including a dead, protected or Soldier seat; naming the Mayor or an unknown seat cancels the redirect. "None" leaves the Mayor as the victim. | No redirect answer blocks the step; a redirect to a dead/protected seat records no death instead of a kill. | `select[data-redirect]` |
| Demon heir | A living Minion when the Imp died and the Scarlet Woman did not inherit. | Dead players, non-Minions and an absent pending inheritance. | HeirChoice dialog |
| Pacifist survival | A good player executed by the day decision while a living, unimpaired Pacifist is in play. | Evil targets and non-execution deaths. | `[data-exec-survives]` |
| Tinker death | The living Tinker whose true ability works. | Dead, Drunk/poisoned or protected Tinker; only the Tinker may be marked on its step. | `[data-tinker-decision]` |
| Madness penalty | `execute` or `none`, with a reason; the mad player is the target. | Unknown penalty, empty reason, closed day, a token assigned this night. | `[data-madness-action]`, `[data-madness-reason]` |
| Evil Twin pairing | The Evil Twin holder and a living partner of opposing real alignment; a mid-game holder keeps its stored ids. | Non-S&V script, non-holder, dead partner, same real alignment. | correction `kind: twin` |
| Slayer shot | A living Slayer with the ability and an unused shot; any target; Recluse may register as the Demon. | Missing/dead/not-Slayer, already used, unknown target. | `[data-slayer-target]`, `[data-recluse-slayer]` |
| Pit-Hag change | Any existing target and a supported in-script character not in play; a created Demon opens the arbitrary-death control. | Missing target, missing/out-of-script character, impaired no-op; in-play character is a legal no-op. | target + `[data-bmr-role]`, then `[data-bmr-decision="marking"]` |

All eight validate the option set, apply through the shared writer, journal a
secret reason where required and replay deterministically. No unmodelled
mechanical consequence is known.

## Historical evidence (not current-branch proof)

These results were collected on `dev` `40f6830`; their counts are historical and do not describe candidate HEAD (current counts are in the v1.0.0 candidate status above). They do not prove the defect fixes above.

- PR #420 CI: all jobs green, including Specifications, findings and traceability.
- `npm test` on `40f6830`: 1385/1385.
- `npm run verify` on `40f6830`: pass.
- `VERIFICATION_BASE_REF=origin/dev gates.ts --scope=all`: 523 official rules, 167 engine rules, 87 UI contracts, 0 recorded findings.
- `npm run verification:mutation`: 10/10 mutations detected.
- Atomic coverage: 230 verified, 1 partial, 292 `ROLE_LEVEL_ONLY` of 523 sentence-level rules.
- Independent TB/BMR/S&V audits: #217, #218, #219; the audits found defects in rows already marked verified.

## Historical epic status (not current issue states)

The rows below are historical #200-era dispositions; current issue states and
release gates are in the v1.0.0 candidate status above.

| Issue | Historical status |
| --- | --- |
| #211 capability migration | Closed NOT_PLANNED; historical capability slices landed (#427, #431, #437, #440, #441, #443, #444). The current generated ownership ledger covers 82 roles with 0 missing modules. |
| #216 Storyteller adjudication and privacy | Closed COMPLETED; the eight mechanical choices recorded above have production paths and replay/undo evidence. Final v1.0.0 acceptance belongs to #825/#826. |
| #217 TB acceptance | Closed COMPLETED; the independent report merged (#426). Current 82-character/4-scenario verification is #826. |
| #218 BMR acceptance | Closed COMPLETED; Tinker first-night and the independent report merged. `BMR-PUKKA-06` remains a disclosed host-choice extrapolation and #823 owns the 29 `ENGINE_PARTIAL` review. |
| #219 S&V acceptance | Closed COMPLETED; Pit-Hag reachability, journal pairs and the independent report merged. |
| #220 cross-role and model-based verification | Closed NOT_PLANNED and superseded by #740/#744/#822 (#822 closed COMPLETED with the owner-directed 2,000-seed coverage run; no 100,000-seed run is required). |
| #221/#332 atomic traceability | Closed COMPLETED. Historical counts above are superseded: current trace has 535 official rules, 193 engine rules and 90 UI contracts; 134 official rule exceptions and 109 UI exceptions were independently reviewed and owner-approved 2026-12-16 under #825 question 2. |
| #222 persistence, replay and rollback | Closed COMPLETED; later P0 store fixes #812–#815 are closed COMPLETED with `pg.game.v4` preserved. |
| #223 final integrated acceptance | Closed NOT_PLANNED; the historical 0.18.0 release on `main` `c675c5d9` is not v1.0.0 acceptance. Final acceptance is #825/#826. |

## Historical #211 inventory (closed)

| Slice | Roles | Why it is not a mechanical copy | Required decision |
| --- | --- | --- | --- |
| Information answer ownership | Dreamer, Evil Twin | The Dreamer must ask the host even when one pair is legal and carries `requiresInfoPair` replay semantics; `InformationDecision.answer` has no `hostAnswer` and the script-scoped character pool is not a fact yet. The Evil Twin answer is a prepared pair note, not a scalar answer. | Approve a decision-shape/context extension, or defer both. |
| Night-step wake contract | Juggler, Philosopher, Seamstress, Witch | Moved to `night-step` capabilities; behavior unchanged (#440, #441). | Done. |
| Death-step wake contract | Klutz, Barber, Sage, Sweetheart | `death-step` capability and `deathStepOf` added (#443); all four roles migrated (#443, #444). | Done. |
| Shared coordinator references | any role whose only references are `effects.ts`, `death.ts`, `setup.ts`, `information-facts.ts`, `model/state.ts`, `corrections.ts` or `host-choice.ts` | These are shared mechanics, not role-specific answer logic. The generated ledger keeps them visible. | Confirm they stay documented shared exceptions. |

The five migrated information roles have byte-identical stored records and pass the existing preview/apply/replay tests. The eight wake migrations (four night-step, four death-step) keep the same `NightStepSpec` and actor predicates. No role-specific answer or wake logic was dropped.

## Historical owner decisions (0.18.0 baseline; superseded)

These are historical records for the 0.18.0 epic; current owner questions are
the four pending items in #825.

1. 0.18.0 is released on `main`; tag `v0.18.0` and the Pages deploy from `c675c5d9` are done.
2. Historically, decide whether the remaining 107 `ROLE_LEVEL_ONLY` rules and 24 `ENGINE_PARTIAL` rows were acceptable for #223 acceptance; the current question was #825 question 2 for the 105 `ROLE_LEVEL_ONLY`, 29 `ENGINE_PARTIAL` and 109 UI exceptions, answered 2026-12-16 with owner approval of the 243 independently reviewed exceptions (comment 7778022131).
3. Preserve the Pukka self-target source ambiguity (#313/#218/#219); do not invent a ruling.
4. Dreamer/Evil Twin remain the historical #211 contract decision; approve or defer their decision-shape extension.
