# ADR 0009: Bounty Hunter mechanics and the carousel edition

- Status: Implemented for the Bounty Hunter in [#763](https://github.com/hose1021/grimoria/pull/763) and [#764](https://github.com/hose1021/grimoria/pull/764); the remaining carousel characters stay open in [#481](https://github.com/hose1021/grimoria/issues/481)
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
pair stays manual. Bounty Hunter + Kazali, Balloonist + Marionette and the other
pairs stay open in #481 until each has a behavior, a pinned source and a test.

## Consequences

- The carousel edition, the catalog record, the role module, the setup field,
  the first-night reveal, the death trigger, the bag control, the player answer,
  the i18n strings and the three rule rows are implemented.
- The 72-role standard catalog, the standard scripts, their queues and their
  saved journals are unchanged.
- Old saves load unchanged. The field is absent, and the journal chain needs no
  migration.
- A focused browser check of the carousel bag and table controls at 390 px is
  still missing.
- The engine's existing night queue, answer validation, effect graph and journal
  own the behavior; no parallel mechanism exists.

## Verification

- Rule rows `CAR-BOUNTYHUNTER-01`, `CAR-BOUNTYHUNTER-02` and
  `CAR-BOUNTYHUNTER-03` cite r3396 and an asserting test each.
- RED then GREEN for the chain, plus `npm run verify`, the released-save corpus
  and the carousel engine tests.
- An export and import round trip keeps the setup field and the journal chain.
- Not run: the 390 px browser check of the carousel controls.
