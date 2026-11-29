## ADDED Requirements

### Requirement: Commands share one execution pipeline

Every registered command SHALL use one preparation, gating, draft execution,
result, event, ledger, journal and replay pipeline. A command spec SHALL contain
only payload validation, draft mutation, event derivation, lifecycle checks and
undoability. Unregistered command names SHALL fail as `command-unknown`.

**Source**: Issue #535
**Tests**: `crates/grimoria-domain/src/command.rs`

#### Scenario: Registered dispatch

- **WHEN** `setNotes` validates, previews or applies
- **THEN** all three paths execute the same registered spec and draft function

#### Scenario: Unknown command

- **WHEN** the type has no registered spec
- **THEN** the result is `command-unknown` and the state is unchanged

### Requirement: Draft execution is isolated

Validate, preview and apply SHALL execute on an isolated state clone. A spec
rejection or lifecycle failure SHALL leave the input state byte-identical. Only
a successful apply SHALL commit the clone.

**Source**: Issue #535
**Tests**: `crates/grimoria-domain/src/command.rs`

#### Scenario: Rejected mutation

- **WHEN** a spec mutates the draft and then rejects
- **THEN** the input state is unchanged

#### Scenario: Unsupported state

- **WHEN** the state has an unsupported notes or role shape
- **THEN** apply rejects with `unsupported-state` before mutation

### Requirement: Context is deterministic

The execution context SHALL carry the command id, canonical timestamp and seed,
and SHALL expose a seeded generator equal to the TypeScript Mulberry32 sequence.
Legacy hashing SHALL consume UTF-16 code units. Canonical state SHALL exclude
only documented volatile fields.

**Source**: Issue #535
**Tests**: `crates/grimoria-domain/src/kernel/context.rs`, `crates/grimoria-domain/src/kernel/canonical.rs`

#### Scenario: PRNG parity

- **WHEN** the generator is seeded with 12345
- **THEN** the first three values equal the TypeScript sequence

#### Scenario: Volatile fields

- **WHEN** canonical state serializes a saved journal and ledger
- **THEN** neither field contributes to the hash

### Requirement: Applied and journal records are spec-driven

The applied ledger and journal SHALL take their type and undoability from the
registered spec. Journal coalescing SHALL apply only to a non-undoable trailing
entry of the same command type. Replay SHALL accept only registered specs and
SHALL rebuild deterministically.

**Source**: Issue #535
**Tests**: `crates/grimoria-domain/src/command.rs`

#### Scenario: Idempotent reuse

- **WHEN** the same command id and identity apply twice
- **THEN** the second result is idempotent and the journal keeps one entry

#### Scenario: Repeated replay

- **WHEN** one journal replays twice
- **THEN** both states and event lists are equal

### Requirement: Dispatch is versioned

Native and WASM dispatch SHALL take an explicit wire version and SHALL reject a
version other than the pinned contract version with a contract-violation failure.

**Source**: Issue #535
**Tests**: `crates/grimoria-domain/src/command.rs`, `crates/grimoria-wasm/src/lib.rs`

#### Scenario: Wrong version

- **WHEN** dispatch receives a version other than 1
- **THEN** it returns the contract failure without executing the operation

### Requirement: Rust kernel mutations are detected

Targeted Rust mutations SHALL prove detection of a wrong fingerprint, mutation
on rejection, broken idempotency, journal corruption, non-deterministic replay
and wrong event derivation. TypeScript mutation probes SHALL NOT count as proof.

**Source**: Issue #535
**Tests**: `scripts/rust-kernel-mutation.ts`

#### Scenario: Mutation stays green

- **WHEN** a targeted test passes with an injected kernel mutation
- **THEN** the mutation script fails

### Requirement: Phase 3 keeps the production boundary

Phase 3 SHALL NOT migrate character abilities, load WASM in production, change
TypeScript gameplay, change `pg.game.v4`, or cut over the engine. The pinned
rulesets, rules, roles, command discriminants, legacy error codes and engine
boundary contract SHALL remain unchanged.

**Source**: Issue #535
**Tests**: `npm run verify`, `scripts/engine-boundary.test.ts`

#### Scenario: Production import

- **WHEN** a production module imports the domain or a WASM asset
- **THEN** the boundary check fails
