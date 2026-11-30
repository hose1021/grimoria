## ADDED Requirements

### Requirement: One state-surface validator

Every command path and every direct engine query SHALL use one shared
state-surface validator before reading domain state, resolving effects or
attempting idempotency. The validator SHALL reject unsupported states with the
existing `unsupported-state` surface and SHALL return deterministic, ordered
errors.

**Source**: Issue #535; WASM Audit findings N-04 and N-05
**Tests**: `crates/grimoria-domain/src/command.rs`, `crates/grimoria-wasm/src/lib.rs`, `scripts/engine-hardening/validator.test.ts`

#### Scenario: Command and query agree

- **WHEN** a state carries a deferred Pukka, Vigormortis, Witch or madness effect
- **THEN** command validation, `lifecycle_check`, `invariants_check` and every effect query reject it consistently

#### Scenario: Non-string role

- **WHEN** a player `roleId` is a number
- **THEN** every surface rejects the state and none reports an empty invariant list

### Requirement: Envelope precedence is preserved

Command preparation SHALL use one envelope path and SHALL preserve the
historical error precedence: command/type, id, payload shape, timestamp,
ruleset identity, state surface, idempotency/conflict, payload validation,
draft execution, lifecycle, commit. The `setNotes` rejection messages and the
Phase 2 and Phase 3 differential suites SHALL remain unchanged.

**Source**: Issue #535; Phase 3 command kernel contract
**Tests**: `scripts/set-notes-differential.ts`, `scripts/kernel-parity.ts`, `crates/grimoria-domain/src/command.rs`

#### Scenario: Payload before id

- **WHEN** a command has a malformed payload and a missing id
- **THEN** the result uses the same error code and message the historical path returned

#### Scenario: State before payload

- **WHEN** the state is unsupported and the payload is malformed
- **THEN** the result reports the state rejection with the historical precedence

### Requirement: Rejections and choices are atomic

Validate, preview and apply SHALL execute on an isolated draft. A rejected or
`requires-storyteller-choice` result SHALL leave the input state, journal,
applied ledger, log and corrections byte-identical. Only an allowed result
SHALL commit.

**Source**: Issue #535; WASM Audit finding F-01
**Tests**: `crates/grimoria-domain/src/command.rs`, `scripts/engine-hardening/atomicity.test.ts`

#### Scenario: Rejected mutation

- **WHEN** a registered command mutates its draft and then rejects
- **THEN** every input collection is unchanged

#### Scenario: Choice

- **WHEN** a command returns a Storyteller choice after a draft mutation
- **THEN** nothing is written and no ledger or journal record appears

### Requirement: Journal and ledger records fail closed

A journal SHALL be an object whose `base` is an object or `null` and whose
`entries` is an array of objects. Every entry and applied record SHALL carry a
non-empty type and either a full legacy fingerprint or a 32-hex identity.
A malformed entry SHALL reject the whole journal before mutation. Type-only
matching SHALL NOT produce idempotency. The applied ledger SHALL NOT be pruned;
a growth limit SHALL reject a new mutation instead of deleting an existing
command identity.

**Source**: Issue #535; WASM Audit findings F-06, F-07, F-08; PGAME R1 and R2
**Tests**: `crates/grimoria-domain/src/command.rs`, `fixtures/persistence/journal-integrity.json`, `scripts/engine-hardening/journal-integrity.test.ts`

#### Scenario: Non-object base

- **WHEN** `journal.base` is a number
- **THEN** apply rejects before mutation and replay rejects the journal

#### Scenario: Missing fingerprint

- **WHEN** a journal or applied record has no fingerprint and no identity
- **THEN** the command is not idempotent and the state is unchanged

#### Scenario: Malformed first entry

- **WHEN** the first journal entry is malformed and a later entry is valid
- **THEN** the journal is rejected and the later command is not applied

#### Scenario: Ledger growth limit

- **WHEN** a new mutation would exceed the applied-ledger limit
- **THEN** the mutation is rejected and every existing identity remains

### Requirement: Resource limits precede commit

Aggregate input, state, command and input bytes, parser nodes, depth,
collection entries, journal entries, applied entries, effect count, cascade
items and replay operations SHALL be bounded. The post-mutation state SHALL be
checked before commit. A failure SHALL leave the input unchanged and SHALL not
introduce a new public error code.

**Source**: Issue #535; WASM Audit findings F-02, F-09 and N-01
**Tests**: `crates/grimoria-wire/src/json.rs`, `crates/grimoria-domain/src/command.rs`, `scripts/engine-hardening/limits.test.ts`

#### Scenario: Ledger boundary

- **WHEN** applying one command would take the applied ledger from 100,000 to 100,001 entries
- **THEN** the command is rejected and the immediate response is parseable under the same limits

#### Scenario: Aggregate budget

- **WHEN** state, command and inputs together exceed the request budget
- **THEN** the request fails before any domain execution

### Requirement: Historical compatibility is proven before rejection

A stricter rejection SHALL NOT be enabled until the released-save corpus passes.
The corpus SHALL include `v0.1.1`, `v0.5.0`, `v0.13.0`, `v0.14.0`, the seven
committed v4 fixtures and the 15-version fixture. All 15 ruleset identities and
`pg.game.v4` SHALL remain accepted for their historical shapes.

**Source**: Issue #535; PGAME R1, R2, R4, R5 and R6
**Tests**: `fixtures/persistence/released-saves.json`, `scripts/engine-hardening/released-saves.test.ts`, `src/entry/store.test.ts`

#### Scenario: Released ledger

- **WHEN** a save written by `v0.1.1` with a full fingerprint or by `v0.5.0` with a compact identity is loaded
- **THEN** it validates and replays with its original identity

#### Scenario: Historical ruleset

- **WHEN** a journal entry carries any of the 15 identities
- **THEN** replay preserves the identity and its predicate behavior

### Requirement: Prototype-sensitive keys and identities fail closed

`__proto__`, `constructor` and `prototype` SHALL be rejected in state object
keys, command ids, applied keys, journal ids and effect/player identities, or
encoded so they cannot change a prototype. Canonical identity SHALL include the
key or the boundary SHALL reject it; the two SHALL NOT disagree.

**Source**: Issue #535; WASM Audit findings F-04 and F-05; PGAME R4
**Tests**: `crates/grimoria-wire/src/json.rs`, `scripts/wire-differential.test.ts`, `scripts/engine-hardening/prototype-keys.test.ts`

#### Scenario: Prototype key in a save

- **WHEN** an imported state has an own `__proto__` key
- **THEN** the import rejects it and no object prototype changes

#### Scenario: Prototype command id

- **WHEN** a command id is `constructor` or `__proto__`
- **THEN** both engines reject the command instead of creating a ledger record

### Requirement: Identity remains WTF-16 and deterministic

Ids, fingerprints, ledger keys, effect keys, hashes and serialized text SHALL
preserve UTF-16 code units, including lone surrogates. Execution SHALL derive
from the command id, fingerprint and canonical state only; timestamps, PRNG and
id suffixes SHALL come from the supplied execution context.

**Source**: Issue #535; ADR 0006 serialization contract
**Tests**: `scripts/kernel-parity.ts`, `crates/grimoria-wire/src/wtf16.rs`, `crates/grimoria-domain/src/kernel/context.rs`

#### Scenario: Lone surrogate id

- **WHEN** a command id contains one unpaired surrogate
- **THEN** Rust, WASM and TypeScript produce the same fingerprint, identity and execution seed

#### Scenario: Repeated replay

- **WHEN** one journal replays twice
- **THEN** state, event order, ledger and journal are identical

### Requirement: Public contracts stay unchanged

The change SHALL NOT alter `pg.game.v4`, the 15 ruleset identities, the 47
command discriminants, the 108 legacy error codes, the engine-boundary contract
or the production engine selection. No production module SHALL load WASM.

**Source**: Issue #535; ADR 0006; PGAME compatibility matrix
**Tests**: `scripts/engine-boundary.test.ts`, `scripts/check-types-policy.ts`, `npm run verify`

#### Scenario: Save round-trip

- **WHEN** a v4 save is exported and imported after the hardening change
- **THEN** its bytes and validation result are unchanged

#### Scenario: Production import

- **WHEN** a production module imports the Rust domain or a WASM asset
- **THEN** the boundary check fails
