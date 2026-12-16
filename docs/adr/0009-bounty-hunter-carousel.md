# ADR 0009: Bounty Hunter mechanics and the carousel edition

- Status: Implemented for the Bounty Hunter in [#763](https://github.com/hose1021/grimoria/pull/763) and [#764](https://github.com/hose1021/grimoria/pull/764); the remaining carousel characters and their official pairs are implemented in [#481](https://github.com/hose1021/grimoria/issues/481). The Al-Hadikhia resolves its three choices and the Harpy resolves its pair and the Storyteller's deaths; both are `verified`. The AL VS AL 2.3 scenario stays an automatic host-choice scenario because its other printed choices remain the Storyteller's. Section 5's manual-only flag describes the earlier decision and is historical; see the Addendum.
- Date: 2026-12-13
- Extends: [ADR 0003](0003-script-agnostic-engine.md), [ADR 0007](0007-manual-sandbox-scripts.md)
- Sources: Bounty Hunter r3396, official nightsheet snapshot 2026-11-03

## Context

The owner approved AL VS AL 2.3 and its ten wiki pins, and asked for the Bounty
Hunter mechanics while the roster stays manual-only. The Bounty Hunter needs a
setup choice, a private first-night reveal, a repeat on the known player's
death, and a legal-target rule.

The engine supports three standard scripts. A carousel character had no
edition, no night position and no support level. The saved state is
`pg.game.v4`. The issue forbids a schema change without an ADR.

## Decision

### 1. The carousel is an engine-side edition

`CharacterEdition`, `Role.edition` and `ScriptEdition` gain `carousel`. Carousel
characters live in `CAROUSEL_CHARACTERS` and `CAROUSEL_ROLE_IDS` in
`src/core/model/role-ids.ts`, outside `SUPPORTED_ROLE_IDS` and the 72-character
standard catalog. `EngineRoleId` covers both sets, so the role module registry,
the night order and the support model read one shape.

The Bounty Hunter has a module in `src/core/roles/bountyhunter/` and a support
level from its carousel record. The official nightsheet places it at first
night 69 and other night 88 (1-based). The mixed queue composes its steps with
the same builder, rank and normalization as the standard editions. No second
engine, queue, state store or catalog UI exists.

### 2. The evil Townsfolk is a setup field

`setup.bountyHunterEvilId: RoleId | null` names the Townsfolk character chosen
in setup. The host picks one Townsfolk in the bag, including the Bounty Hunter.
The field is additive and optional; an older save loads without it and
`resetGameForSetup` deletes it, so legacy journals keep their exact state.

On deal, the holder's `team` becomes `evil`. The bag command rejects a role
outside the bag or outside the Townsfolk team. An automatic game requires the
field when the Bounty Hunter is in the bag; a manual game may leave the choice
to the table. The value survives export and import. No schema version bump.

### 3. The chain lives in the journal

No mutable Bounty Hunter field exists. Each completed Bounty Hunter step stores
the shown player as its `given` answer (`kind: "player"`, `value: playerId`).
`bountyHunterReveals` reads the `completeNightStep` journal entries, so the
current known player, the shown set, replay, undo and import all derive the same
values.

When the latest shown player has a death at or after the reveal night, the next
night gets one Bounty Hunter step at its other-night position. The step is added
when the next night starts, from `startNight` or the day-to-night transition.
The step is not repeated for the same death, and the offered seats exclude every
shown player.

### 4. The Storyteller shows a player

The step takes no target and returns a `player` answer. The legal set is every
unshown seat that is evil or may register as evil while the Bounty Hunter is
sober and healthy, and every unshown seat while it is impaired. A sober and
healthy Recluse is offered because it may register as evil. The Storyteller
picks one; the engine never picks. `givenIsLegal` rejects a player outside the
offered set. The step is private: only the Bounty Hunter's player learns the
pointed player.

### 5. Manual-only is a script flag, not a missing mechanic

The Al vs Al script keeps `manualOnly: true`, so the roster makes no automatic
claim. The Bounty Hunter mechanics are implemented and tested in the engine; an
automatic script of supported roles runs the reveal and the chain, and the
manual script leaves the ability to the host.

### 6. Unsupported pairs stay unsupported

Bounty Hunter + Philosopher is `unsupported`: the app does not turn a Townsfolk
evil when the Philosopher gains the Bounty Hunter ability. A script carrying the
pair stays manual. The official pairs whose partner this build does not
implement stay outside the registry. Al-Hadikhia + Mastermind, Evil Twin +
Plague Doctor, Marionette + Mathematician, and Plague Doctor + Scarlet Woman are
registered as `unsupported` until each has a behavior and a test.

### 7. Two host setup choices carry the carousel jinxes

`setup.balloonistOutsider` is the host's printed +0 or +1 Outsider choice for
the Balloonist, or for a Marionette shown as the Balloonist (the jinx). It is
additive and optional, like `bountyHunterOutsider`'s neighbour
`bountyHunterEvilId`; `normalizeBag` clears it when neither trigger is in play.
The Plague Doctor trigger records the gained Minion ability and the host applies
it with the existing role and shown-role corrections, so the four pairs inside
AL VS AL 2.3 are `requires-storyteller-choice`, not `unsupported`.

### 8. The Al-Hadikhia resolves its three choices

The Al-Hadikhia step takes zero or three public targets. The host records each
chosen player's secret live or die choice; the engine then returns a dead
player who chose life, kills a living player who chose death unless protection
stops it, and kills all three when all three are alive after those choices. A
protected player who chose death counts as alive for that last check. The
choices stay out of public and player projections; the three chosen players are
public. The role is `verified` because the only table input is each player's
own decision, not a rule the engine could compute.

### 9. The Harpy stores the claim and leaves the deaths to the Storyteller

The Harpy step keeps its two targets and writes one `madness` effect on the
first player. The effect names the second player in `evilPlayerId`; its
`roleId` is null because the claim is a player, not a character. The effect
expires at the next night and the next Harpy action also ends it, so the token
covers exactly the day after the telling. The first player gets the rule-driven
reveal `THIS CHARACTER SELECTED YOU`, the Harpy token and the second player's
seat, frozen on its step like the Cerenovus card.

On that day the madness review blocks the day end until the host records a
decision. The host may kill the first player, the second, both or neither; the
engine applies each death through the shared `kill` path with cause `harpy`,
which is not an execution and leaves the day's single execution free. A dead
player cannot be chosen again. The decision and the killed seats are stored on
the token, and the public projection carries none of them.

The behavior is new state, so it starts at
`HARPY_MADNESS_RULESET_VERSION = tb-bmr-snv-2026-12-15`. A journal recorded
under an earlier identity completed the same step as a host-choice and replays
with no effect and no reveal.

### 10. The Alsaahir and the Marionette are verified

The Alsaahir's public guess is player input: the host records the names, the
engine compares them with the real Minion and Demon seats and sets the good win
with reason `alsaahir`; a wrong guess spends the day. The Marionette's shown
character is the Storyteller's choice: the host picks a good character outside
the bag, and the deal validates the script membership, the good team, the
absence from play and the Demon neighbour before it writes `shownRoleId` and
the evil team. In both roles the engine owns the outcome; the host supplies
only the input the printed text gives them. `CAR-ALSAAHIR-01` and
`CAR-MARIONETTE-01` are `verified`, each with a browser case for its control.

The Balloonist's different-type sequence is engine state as well: the journal
records each shown player, and the next night offers only the seats whose
character type differs from the last shown player's type; a drunk or poisoned
Balloonist may still be shown any seat. `CAR-BALLOONIST-01` is `verified`, with
the filtered options asserted in the engine and the sheet context.

The Banshee's awakening is derived from the death record: only a Demon kill of
a sober and healthy Banshee stores `demon: true` without `impaired`. From that
record the engine offers the dead Banshee as a nominator twice per day, lets
her vote without spending a token, and adds her second hand to the nomination
count. `CAR-BANSHEE-01` is `verified`.

## Consequences

- The carousel edition, the catalog record, the role module, the setup field,
  the first-night reveal, the death trigger, the bag control, the player answer,
  the i18n strings and the three rule rows are implemented.
- The 72-role standard catalog, the standard scripts, their queues and their
  saved journals are unchanged.
- Old saves load unchanged. The field is absent, and the journal chain needs no
  migration.
- The `alvsal-setup` browser case covers the scenario picker, the recommended
  bags, the Balloonist control and a reload at 390 px.
- The Harpy token, its private card and its day review reuse the existing
  madness effect, reveal step and kill path; `harpy` records the cause.
- The engine's existing night queue, answer validation, effect graph and journal
  own the behavior; no parallel mechanism exists.

## Verification

- Rule rows `CAR-BOUNTYHUNTER-01`, `CAR-BOUNTYHUNTER-02` and
  `CAR-BOUNTYHUNTER-03` cite r3396 and an asserting test each.
- RED then GREEN for the chain, plus `npm run verify`, the released-save corpus
  and the carousel engine tests.
- An export and import round trip keeps the setup fields and the journal chain;
  the AL VS AL scenario now has its own replay, reload and privacy test.
- The `alvsal-setup` browser case runs in the CI browser suite.
- `CAR-HARPY-01` cites r3471 and the role, carousel, reveal and version tests;
  the `harpy-madness` browser case records a kill on the real day panel.
- `CAR-ALSAAHIR-01` and `CAR-MARIONETTE-01` are `verified`: the engine resolves
  the Alsaahir win and validates the Marionette setup, and the
  `alsaahir-guess` and `marionette-setup` browser cases cover their controls.

## Addendum (2026-12-16): AL VS AL 2.3 runs automatically

This addendum records current behavior without rewriting the historical
decision above. Section 5's `manualOnly: true` description is superseded:
`alVsAlScript()` returns the 24-role roster without a manual-only flag, and
`src/core/engine/setup.test.ts` "the AL VS AL 2.3 script imports with the
Bounty Hunter (SYS-SCRIPTS-05)" asserts `scriptCompatibility(script).automatic === true`.
The AL VS AL 2.3 roster is 16 `verified` roles and 8
`requires-storyteller-choice` roles (14 host-choice rows), and the 18
registered jinx pairs are 9 `verified`, 4 `requires-storyteller-choice` and 5
`unsupported`. The owner's accepted support level for AL VS AL remains question
1 in #825; this addendum states implementation truth, not owner acceptance.
