## ADDED Requirements

### Requirement: The role catalog and setup are edition-neutral

The kernel SHALL resolve role identity, team, setup effect and night position
from the selected edition table. Starting, dealing and importing a `bmr` or
`snv` game SHALL use that table, and an unknown edition SHALL be rejected.

**Source**: Bad Moon Rising r2871, Sects & Violets r3127, Setup r1361
**Tests**: `crates/grimoria-domain/src/bmr/roles.rs`,
`crates/grimoria-domain/src/snv/roles.rs`, differential setup fixtures

#### Scenario: Bad Moon Rising deal

- **WHEN** a Bad Moon Rising game is created
- **THEN** the composition follows the pinned setup rule and every assigned role
  resolves through the BMR edition table

#### Scenario: Unknown edition

- **WHEN** a start or deal names an edition without a registered table
- **THEN** the command is rejected and the state does not change

### Requirement: The step engine is shape-driven

A role SHALL declare its step shapes, legal options and rejection reasons. The
kernel SHALL validate, record, reject and complete the step without branching on
the role id. The Trouble Brewing tests and bytes SHALL stay unchanged.

**Source**: Rules Explanation r1310, Glossary r3168
**Tests**: `crates/grimoria-domain/tests/`, existing TB suites unchanged

#### Scenario: Invalid target

- **WHEN** a step names a seat its role does not allow
- **THEN** the response carries the role's rejection reason and the state does
  not change

### Requirement: Effects express the BMR and S&V state

The effect model SHALL support `survives-execution`, `pukka-death`, `madness`,
`witch`, retention, permanent poison/drunk and on-death semantics. Lifecycle and
invariants SHALL accept these records and SHALL NOT treat them as unsupported.

**Source**: States r1039, Glossary r3168
**Tests**: `crates/grimoria-domain/src/effects.rs`

#### Scenario: Permanent drunk

- **WHEN** the Sweetheart dies
- **THEN** a permanent drunk effect starts at the death instant and survives
  later phases

### Requirement: The death pipeline is shared

The death pipeline SHALL apply first-death replacement, protection order and
bypass, multiple kills, resurrection, attack source and death-time impairment
for every edition. The Assassin SHALL bypass protection; the Sailor SHALL NOT
die from the Demon attack; the Tea Lady and Innkeeper protect before the Fool.

**Source**: Bad Moon Rising r2871, Setup r1361
**Tests**: `crates/grimoria-domain/src/tb/death.rs`, BMR/S&V death fixtures

#### Scenario: Assassin bypass

- **WHEN** the Assassin kills a protected player
- **THEN** the death is recorded as an Assassin attack and the protection does
  not save the player

### Requirement: Zombuul registers dead while alive

A living Zombuul with a death already recorded SHALL register dead for the Tea
Lady, Chambermaid and Scarlet Woman, SHALL NOT nominate, SHALL spend the first
vote, and SHALL wake only when nobody died that day.

**Source**: Zombuul r3022
**Tests**: `crates/grimoria-domain/src/bmr/night.rs`, Zombuul fixtures

#### Scenario: Registered dead

- **WHEN** the Zombuul is alive and a death occurred earlier
- **THEN** registration answers treat it as dead, its vote is spent after its
  first vote, and it does not wake on a day with a death

### Requirement: Pukka poison is delayed and suspended

The Pukka SHALL poison a target and schedule its death for the next night. The
Exorcist SHALL suspend the pending death and the wake; protection SHALL clear
the poison and the pending death.

**Source**: Pukka r3074
**Tests**: `crates/grimoria-domain/src/bmr/night.rs`

#### Scenario: Protected target

- **WHEN** the Pukka's poisoned target is protected before the death resolves
- **THEN** the poison and the pending death are cleared

### Requirement: Character transformation is deterministic

Pit-Hag, Barber, Snake Charmer, Philosopher and Fang Gu SHALL edit the player
record, apply the character's alignment rule, keep or mark abilities according
to the pinned text and requeue the current night by official position. The
result SHALL replay identically.

**Source**: Sects & Violets r3127
**Tests**: `crates/grimoria-domain/src/snv/transformation.rs`

#### Scenario: Snake Charmer swap

- **WHEN** the Snake Charmer chooses the Demon
- **THEN** the characters and alignments swap, the new Demon is permanently
  poisoned, and the current night is requeued by position

### Requirement: Madness keeps the Storyteller decision

Madness SHALL be an effect with source, target, condition and expiry. The engine
SHALL offer the legal review outcomes and SHALL NOT choose whether to break
madness or apply the penalty.

**Source**: Cerenovus r3048, Mutant r1755
**Tests**: `crates/grimoria-domain/src/snv/night.rs`

#### Scenario: End of day with a review

- **WHEN** a madness review is due and the Storyteller has not recorded a
  decision
- **THEN** the day does not end and the response lists the legal outcomes

### Requirement: Vortox falsifies information

Under a living unimpaired Vortox, every Townsfolk information answer SHALL be a
host answer with legal options that exclude the true value, and a day with no
execution SHALL give evil the win.

**Source**: Vortox r3017
**Tests**: `crates/grimoria-domain/src/snv/information.rs`

#### Scenario: Vortox answer

- **WHEN** a Townsfolk ability resolves with a living Vortox
- **THEN** the response offers only false answers and names the Vortox reason

### Requirement: The character registry is global and stable

Every character SHALL be a module that declares a stable id, team, edition,
ability key, night positions, setup capability, capability list, pinned source
and support level. The registry SHALL be built from the modules and SHALL be the
only catalog.

**Source**: Issue #481, ADR 0008
**Tests**: registry tests, `scripts/script-architecture.test.ts`

#### Scenario: Stable ids

- **WHEN** a saved game or journal names a role id
- **THEN** the registry resolves it after unrelated characters are added

### Requirement: Scripts are data and import is canonical

A script SHALL be a definition (id, name, role ids, source, author, manual-only
flag, certified ruleset revision). Official script JSON SHALL import through a
canonical parser that dedupes, preserves order and reports unknown roles. Adding
a supported script SHALL NOT require an engine, adapter or UI change.

**Source**: Issue #481, ADR 0008
**Tests**: script import fixtures, a definition-only acceptance test

#### Scenario: New script, no code

- **WHEN** a new script of supported characters is imported
- **THEN** setup, night, effects and win run through the existing engine

### Requirement: Capabilities are classified

Each capability SHALL be one shared kind with a classification of automatic,
manual-only or unsupported, a reason and pinned evidence. The kernel SHALL
dispatch by capability kind and SHALL NOT branch on the edition.

**Source**: Issue #481, ADR 0008
**Tests**: capability metadata tests

#### Scenario: Manual-only character

- **WHEN** a script contains a character whose capability is manual-only
- **THEN** the compatibility verdict is manual-only and automatic play is
  refused with the reason

### Requirement: The Jinx registry is centralized and versioned

Official jinxes SHALL live in one table pinned to the committed date of
`docs/official/jinxes.json`. Every pair SHALL name its behavior status, source
and asserting test; an unregistered pair SHALL be unsupported and keep the
script manual-only. Drift from the snapshot SHALL fail the gate.

**Source**: `docs/official/jinxes.json`, ADR 0008
**Tests**: `src/core/model/interactions.ts`, Rust registry parity test

#### Scenario: Unclassified pair

- **WHEN** a script contains an official pair with no registered behavior
- **THEN** the compatibility verdict is unsupported and the reason names the
  pair

### Requirement: Compatibility and history are explicit

The engine SHALL compute a script compatibility verdict from the weakest role
and interaction and SHALL record the script definition and ruleset revision in
the saved game. Replay SHALL use the recorded definition.

**Source**: Issue #481, ADR 0008
**Tests**: compatibility tests, replay fixtures

#### Scenario: Old game after a table change

- **WHEN** a saved game is replayed after a later registry update
- **THEN** replay uses the recorded definition and produces the same result

### Requirement: Adding a character does not touch shared coordinators

A character SHALL be added by its own module, metadata, localization, pinned
evidence and tests. Shared engine changes SHALL be limited to genuinely new
mechanics with their own capability kind and ADR. No second coordinator, effect
graph or ledger SHALL be introduced.

**Source**: Issue #481, ADR 0008
**Tests**: architectural review, capability kind registry

#### Scenario: Al vs Al stress test

- **WHEN** the 24-character Al vs Al script and the ten follow-up characters are
  expressed over the registry
- **THEN** every mechanic maps to a shared capability kind or a recorded new
  mechanic, with no edition-specific engine

### Requirement: Both editions register all 25 characters

Each edition SHALL register its 25 characters with the pinned oldid, team,
setup effect and night position, and each role SHALL have a test asserting its
timing, exceptions and Storyteller choices. The Alchemist SHALL NOT be included.

**Source**: Bad Moon Rising r2871, Sects & Violets r3127
**Tests**: `crates/grimoria-domain/src/bmr/roles.rs`,
`crates/grimoria-domain/src/snv/roles.rs`, per-role tests

#### Scenario: Role catalog completeness

- **WHEN** the edition table is validated
- **THEN** it contains exactly the 25 pinned characters and no Traveller
