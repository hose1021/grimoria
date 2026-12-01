## ADDED Requirements

### Requirement: The production adapter owns one session state handle

The WASM boundary SHALL expose an opaque session handle for the production
adapter. Opening SHALL parse and validate the state once. A command call SHALL
accept the handle and SHALL NOT return the full state. Export and close SHALL be
the only lifecycle operations that exchange or release the state.

**Source**: Issue #535, ADR 0006 Amendment 1
**Tests**: `crates/grimoria-wasm/tests/handle.rs`,
`scripts/engine-handle.test.ts`

#### Scenario: Command without a state body

- **WHEN** a command is applied to an open handle
- **THEN** the response carries the result, events and changes but no state
  field, and the handle still owns the committed state

#### Scenario: Export parity

- **WHEN** the same history runs through the handle and the stateless path
- **THEN** the exported state bytes are identical

### Requirement: Handle lifecycle and containment

The handle table SHALL be per instance and single-threaded. An unknown or
closed handle SHALL be a stable contract violation and SHALL NOT fall back to a
stateless call. A second open for the same store SHALL fail. Closing SHALL
release the parsed state and be idempotent for an unknown id.

**Source**: Issue #535, ADR 0006 Amendment 1
**Tests**: `crates/grimoria-wasm/tests/handle.rs`

#### Scenario: Failed command is atomic

- **WHEN** a command is rejected on an open handle
- **THEN** the stored state and digest are unchanged

#### Scenario: Unknown handle

- **WHEN** an operation names a handle that was closed or never opened
- **THEN** the response is a contract violation with no state and no effect

### Requirement: Budgets are measured on the production call shape

Apply, preview and idempotent-reuse budget rows SHALL be measured through the
handle path with the open and export calls outside the measured region. The
stateless rows SHALL remain reported as conformance evidence. No budget value
SHALL change.

**Source**: Issue #535, ADR 0006 Amendment 1
**Tests**: `benchmarks/engine-migration/measure.ts`,
`docs/audits/engine-hardening/register.md`

#### Scenario: Budget row basis

- **WHEN** the benchmark report lists apply, preview or idempotent reuse
- **THEN** the row names the handle path and the stateless row is shown
  separately
