## ADDED Requirements

### Requirement: The session handle is a separate versioned surface

The WASM boundary SHALL expose a handle surface with its own
`HANDLE_VERSION = 1`. The version-1 stateless envelope, its schema, fixtures
and pinned assertions SHALL stay unchanged. The handle SHALL own one parsed
state; a command call SHALL NOT return the full state. Open and export SHALL be
the only operations that exchange the full state, and close SHALL be the only
one that releases it.

**Source**: Issue #535, ADR 0006 Amendment 1
**Tests**: `crates/grimoria-wasm/tests/handle.rs`,
`contracts/engine-boundary.json`, `scripts/engine-boundary.test.ts`

#### Scenario: Command without a state body

- **WHEN** a command is applied to an open handle
- **THEN** the response carries the result, events and changes but no state
  field, and the handle owns the committed state

#### Scenario: Version-1 caller is unchanged

- **WHEN** a version-1 stateless request is dispatched after the handle surface
  exists
- **THEN** it succeeds with the same bytes and the handle operations require
  their own version

### Requirement: Handle lifecycle and containment

The handle table SHALL be a caller-owned value with no global or `unsafe`
state. An unknown or closed handle SHALL return a stable `handle-unknown`
contract violation for every operation except close. Close SHALL return
`closed: true|false` and SHALL NOT fail for an unknown id. The boundary SHALL
NOT enforce store identity; the adapter SHALL keep one handle per store and
close before reopening.

**Source**: Issue #535, ADR 0006 Amendment 1
**Tests**: `crates/grimoria-wasm/tests/handle.rs`,
`scripts/engine-handle.test.ts`

#### Scenario: Failed command is atomic

- **WHEN** a command is rejected on an open handle
- **THEN** the exported state and the ledger are unchanged

#### Scenario: Unknown handle

- **WHEN** an apply, preview, validate or export names a handle that was
  closed or never opened
- **THEN** the response is `handle-unknown` with no state and no effect

#### Scenario: Close is idempotent

- **WHEN** close names an unknown handle
- **THEN** it returns `closed: false` and does not fail

### Requirement: The handle differential is byte-defined

The handle path SHALL equal the stateless path per command: the handle response
`result` subtree bytes SHALL equal the stateless `result` subtree bytes, the
handle response SHALL have no `state` key, and `export_state` bytes SHALL equal
the stateless response `state` sub-object bytes.

**Source**: Issue #535, ADR 0006 Amendment 1
**Tests**: `crates/grimoria-wasm/tests/handle.rs`,
`scripts/engine-handle.test.ts`

#### Scenario: Export parity

- **WHEN** the same history runs through the handle and the stateless path
- **THEN** the exported state bytes are identical

### Requirement: Budget rows are measured through the handle

The apply, preview and idempotent-reuse rows SHALL be measured through the
handle with open and export outside the measured region. Stateless rows SHALL be
reported separately as conformance diagnostics. The store's persistence cost
SHALL be a separate end-to-end row with no budget.

**Source**: Issue #535, ADR 0006 Amendment 1
**Tests**: `benchmarks/engine-migration/measure.ts`,
`docs/audits/engine-hardening/register.md`

#### Scenario: Budget row basis

- **WHEN** the report lists apply, preview or idempotent reuse
- **THEN** the row names the handle path and the stateless row is shown
  separately as a diagnostic

#### Scenario: End-to-end visibility

- **WHEN** a command is persisted through the adapter
- **THEN** the report shows the apply-plus-export-plus-parse cost without a
  budget and does not use it to gate an operation budget

### Requirement: Only handle rows gate cutover

No budget value SHALL change. A handle row SHALL NOT be claimed to pass before
the domain fast-path tasks are green, and the stateless rows SHALL NOT gate
cutover.

**Source**: Issue #535, ADR 0006 Amendment 1
**Tests**: `docs/audits/engine-hardening/register.md`,
`benchmarks/engine-migration/measure.ts`

#### Scenario: Stateless diagnostics do not gate

- **WHEN** a stateless row still fails while the handle row passes
- **THEN** the report shows both, cutover is gated by the handle row and the
  stateless value is not relaxed or counted as a pass

### Requirement: The handle does not replace the domain fast path

The change SHALL remove the per-command whole-state clone, the limit-check
serializations, the per-command canonical hash and the linear applied-ledger
scan, and SHALL prove the results unchanged with the existing atomicity, limit,
identity and hash-equivalence tests. A handle-only implementation SHALL NOT be
accepted as meeting the budgets.

**Source**: Issue #535, ADR 0006 Amendment 1
**Tests**: `crates/grimoria-domain/src/command.rs` tests,
`crates/grimoria-domain/tests/persistence.rs`,
`docs/audits/engine-hardening/register.md`

#### Scenario: Native floor

- **WHEN** the domain apply on the 501-record workload still exceeds 1.50 ms
  before the boundary is added
- **THEN** the handle rows are not claimed as passing and the fast-path tasks
  stay open
