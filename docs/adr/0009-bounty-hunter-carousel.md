# ADR 0009: Bounty Hunter mechanics and the carousel edition

- Status: Proposed for implementation in [#481](https://github.com/hose1021/grimoria/issues/481)
- Date: 2026-12-13
- Extends: [ADR 0003](0003-script-agnostic-engine.md), [ADR 0007](0007-manual-sandbox-scripts.md)
- Sources: Bounty Hunter r3396, official nightsheet snapshot 2026-11-03

## Context

The owner approved AL VS AL 2.3 and its ten wiki pins, and asked for the Bounty
Hunter mechanics while the roster stays manual-only. The Bounty Hunter needs a
setup choice, a private first-night reveal, a repeat on the known player's
death, and a legal-target rule.

The engine supports three editions. A carousel character has no edition in the
registry, no night position, and no support level. The saved state is
`pg.game.v4`. The issue forbids a schema change without an ADR.

## Decision

### 1. A carousel edition is a normal edition

`CharacterEdition` and `Role.edition` gain `carousel`. A carousel character is a
registry record like any other, with a support level derived from its rule rows.
The official nightsheet places the Bounty Hunter at first night 69 and other
night 88 (1-based). No second engine, queue or state store.

### 2. The evil Townsfolk is a setup field

`setup.bountyHunterEvilId: RoleId | null` names the Townsfolk character chosen
in setup. The host picks one Townsfolk in the bag, including the Bounty Hunter.
The field is additive and optional; an older save loads with `null`. On deal,
the holder's `team` becomes `evil`. Validation requires the field when the
Bounty Hunter is in the bag, rejects a role outside the bag or outside the
Townsfolk team, and keeps the value across export and import. No schema version
bump.

### 3. The chain lives in the journal

No mutable Bounty Hunter field exists. Each completed Bounty Hunter step records
the shown player as its step target. The current known player is the target of
the latest completed Bounty Hunter step. The shown set is every completed step
target. Replay, undo and import derive the same values.

When the known player is dead and no Bounty Hunter step completed after that
death, the next night gets one Bounty Hunter step at its other-night position.
A death during the night inserts the step after the death, as the Grandmother
death card does.

### 4. The Storyteller shows a player

The step takes no target and returns a `player` answer. The legal set is every
unshown evil player while the Bounty Hunter is sober and healthy, and every
unshown player while it is impaired. The Storyteller picks one; the engine
never picks. A target outside the legal set is rejected with a typed error. The
step is private: only the Bounty Hunter's player learns the pointed player.

### 5. Manual-only is a script flag, not a missing mechanic

The Al vs Al script keeps `manualOnly: true`, so the roster makes no automatic
claim. The Bounty Hunter mechanics are implemented and tested in the engine.
The support level follows the rule matrix; each behavior is a rule row with a
pinned source and an asserting test.

### 6. Unsupported pairs stay unsupported

Bounty Hunter + Kazali and Bounty Hunter + Philosopher remain `unsupported`
until each has a behavior and a test. A script carrying one stays manual.

## Consequences

- The first implementation adds the carousel edition, the catalog record, the
  role module and the first-night rule with tests.
- Later units add the setup field, the death trigger, the UI controls, the
  i18n strings and the 390 px browser check.
- Old saves load unchanged. The field defaults to `null`, and the journal chain
  needs no migration.
- The engine's existing night queue, target validation, effect graph and
  journal own the behavior; no parallel mechanism exists.

## Verification

- Rule rows `BMR-BOUNTYHUNTER-01` to `BMR-BOUNTYHUNTER-05` cite r3396 and an
  asserting test each.
- RED then GREEN per rule, plus `npm run verify`, the released-save corpus and a
  browser check of the setup and night controls at 390 px.
- An export and import round trip keeps the setup field and the journal chain.
