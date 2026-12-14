# AL VS AL 2.3 readiness

Readiness evidence for the **AL VS AL 2.3 by Ekin** scenario and issue #481.
Reference script: the 24-role Ravenswood Archive roster, pinned in
`docs/rules-matrix.md`. The audit is dated 2026-12-14 and covers the released
scenario (0.21.0 onwards, `dev` at `b176a9be`).

## Verdict

The scenario is ready for automatic play. All 24 characters are supported; the
ten carousel characters have a rule registry entry and an engine module. The
four roles the engine cannot decide alone are `host-choice`: the console asks
the Storyteller and records the answer. Every official jinx pair is registered
in `src/core/model/interactions.ts`; each in-roster pair is either `verified` or
`requires-storyteller-choice` with an asserting test. The five pairs with a
supported partner outside the roster, and the fifteen pairs with an unsupported
partner, are explicit `unsupported` entries with a status reason; no pair is
silently claimed as automated.

## Carousel characters

| Character | Rule | Level | Wiki pin |
| --- | --- | --- | ---: |
| Bounty Hunter | `CAR-BOUNTYHUNTER-01/02/03` | host-choice | r3396 |
| General | `CAR-GENERAL-01` | host-choice | r3417 |
| Fisherman | `CAR-FISHERMAN-01` | host-choice | r3414 |
| Plague Doctor | `CAR-PLAGUEDOCTOR-01` | host-choice | r3455 |
| Alsaahir | `CAR-ALSAAHIR-01` | verified | r3386 |
| Banshee | `CAR-BANSHEE-01` | verified | r3395 |
| Harpy | `CAR-HARPY-01` | verified | r3471 |
| Al-Hadikhia | `CAR-ALHADIKHIA-01/02` | verified | r3492 |
| Marionette | `CAR-MARIONETTE-01` | verified | r3474 |
| Balloonist | `CAR-BALLOONIST-01` | verified | r3392 |

The other fourteen characters are pinned core roles. `rules:check` resolves all
193 registry rules; `rules:matrix` matches the 24-role roster.

## Setup

- The bundled script is `alVsAlScript()` in `src/core/model/scripts.ts`; the
  picker and the home screen read `OFFICIAL_SCRIPTS`, and the scenario has no
  alpha or beta label.
- Three recommended bags exist for every count from 5 to 15
  (`src/core/model/presets.ts`); the Marionette and the Bounty Hunter stay out
  of the preset cards because each needs a setup choice.
- The Bounty Hunter's evil Townsfolk, the Balloonist's +0/+1 Outsider and the
  Marionette's Demon neighbour are setup values (`setup.bountyHunterEvilId`,
  `setup.balloonistOutsider`, `setup.marionetteShownId`) with their own
  validation and privacy tests.
- `src/core/engine/setup.test.ts` asserts the script imports automatically with
  every role supported (`SYS-SCRIPTS-05`).

## Interactions

In-roster pairs, all decided by the Storyteller and recorded by the engine:

| Pair | Status | Test |
| --- | --- | --- |
| Balloonist + Marionette | requires-storyteller-choice | `a Marionette shown as the Balloonist may add the Outsider (CAR-BALLOONIST-01)` |
| Plague Doctor + Baron | requires-storyteller-choice | `the Plague Doctor's gained Baron ability is applied by the host (JINX-PLAGUEDOCTOR-01)` |
| Plague Doctor + Marionette | requires-storyteller-choice | `the Plague Doctor's gained Marionette ability is applied by the host (JINX-PLAGUEDOCTOR-03)` |
| Plague Doctor + Spy | requires-storyteller-choice | `the Plague Doctor's gained Spy ability keeps the grimoire private (JINX-PLAGUEDOCTOR-05)` |

Out-of-roster supported pairs, explicit `unsupported` entries (the partner is
not in the 24-role roster, so AL VS AL cannot trigger them):

| Pair | Missing behavior |
| --- | --- |
| Al-Hadikhia + Mastermind | the all-live evil win is not modeled |
| Bounty Hunter + Philosopher | a borrowed Bounty Hunter does not turn a Townsfolk evil |
| Evil Twin + Plague Doctor | no command pairs a gained Evil Twin |
| Mathematician + Marionette | the Marionette's false information writes no ABNORMAL mark |
| Plague Doctor + Scarlet Woman | no card transfer to a Minion |

The other fifteen official pairs involve at least one unsupported character and
stay `unsupported` in the registry. The import compatibility card lists every
non-verified pair with its status and reason (`/bag`, `/secrets`).

## Coverage

- Engine: `src/core/engine/carousel.test.ts` covers every carousel mechanic and
  the Bounty Hunter chain; `src/core/engine/jinxes.test.ts` covers the jinx
  behaviors; `src/core/engine/setup.test.ts` covers the setup choices.
- Full game: `scripts/scenarios/alvsal-7-mixed.ts` deals a seven-player game on
  the mixed script and plays two nights and two days: the Harpy chooses two,
  the Al-Hadikhia's three all-live choices kill three, and the Demon's day-two
  execution wins for good.
- Journal: `src/application/store/create-game-store.test.ts` "the Harpy's
  carousel step survives undo and redo (SYS-STATE-03)".
- Replay, reload and privacy: `the AL VS AL 2.3 scenario deals, replays and
  reloads with its secrets private (SYS-SCRIPTS-05, SYS-PRIVACY-01)`.
- UI: the focused browser cases `alvsal-setup`, `alhadikhia-choices`,
  `harpy-madness`, `alsaahir-guess` and `marionette-setup` run at 390 px; the
  reference page and the sheet tips cover the roster at all three languages.
- Verification: `npm run verify` and the scenario runner pass on the exact
  head; the CI runs the browser suite, the scenarios and the gates.

## Residual risk

The unsupported pairs are out of scope for this roster. A mixed script that adds
their partners falls back to the explicit manual-only compatibility path; the
engine does not silently run an unsupported interaction. No schema, storage or
privacy contract changed for this scenario.
