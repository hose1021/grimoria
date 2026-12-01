# Design: session state handle

## Context

The kernel is a pure function of a state string, a command string and an
inputs string. Every call pays a full parse; apply also serializes the full
state back. Native apply on the ADR workload is 4.856 ms, so the handle is
necessary but not sufficient: the domain apply path must also stop doing
per-call full-state work.

## Surface and versioning

The handle is a separate surface with `HANDLE_VERSION = 1`. The existing
`WIRE_VERSION = 1` dispatch envelope, its JSON schema, fixtures and pinned
version tests are untouched. The handle exports are independent functions, so
a v1 stateless caller sees no change and no negative v2 test moves.

`contracts/engine-boundary.json` gains a `handles` section listing the
exports; its `schemaVersion` stays 2. `scripts/engine-boundary.test.ts` asserts
the new section.

## Handle table

```text
HandleId = u64, monotonically increasing per table, never reused
Slot     = State
Table    = { next: u64, slots: BTreeMap<u64, State> }
```

`HandleTable` is a plain value in `grimoria-domain::handles`. It holds no
global state and uses no `unsafe`; the caller instantiates it:

- `grimoria-wasm` owns one per instance in a `thread_local! RefCell`, because
  WASM is single-threaded and the module outlives a call.
- The native conformance twin owns one per process.
- Tests use the value directly.

No handle id is persisted. No store identity is passed or enforced at the
boundary: two stores can have identical state, so the boundary cannot detect a
second open. The adapter keeps one handle per store and closes before reopening
after import; that is an adapter invariant tested on the adapter side.

## Operations

- `open_state(stateJson)` parses once, applies the same state limits and
  structural validation as the stateless path, stores the state and returns
  `{ ok: true, handle }`. A failure carries the same code and field as the
  stateless path and stores nothing.
- `export_state(handle)` returns `{ ok: true, state }`. It is the only call
  that returns a full state.
- `close_state(handle)` drops the state and returns `{ ok: true, closed }`:
  `closed: true` for an open handle, `closed: false` for an unknown id. Close
  is the only idempotent lifecycle operation.
- `apply_on_handle(handle, commandJson, inputsJson)` resolves the handle, runs
  the existing kernel `apply` on the stored state and returns
  `{ result }` with no state field.
- `preview_on_handle` and `validate_on_handle` return their stateless result
  unchanged.
- Any other operation on an unknown or closed handle returns a stable
  `handle-unknown` contract violation and touches nothing.

## Atomicity

`command::apply` applies to a draft and commits on success. The handle calls
the same function, so a failed command leaves the stored state unchanged. The
existing atomicity tests are the proof; the handle adds no rollback path.

## Domain fast path (the budget work)

The handle removes the boundary round-trip but cannot reach 1.50 ms while the
domain does these per call on a 501-record ledger:

1. `run_draft` clones the whole state. Replace it with an in-place draft plus
   rollback, or copy-on-write for the touched subtrees. The atomicity tests
   must pass unchanged.
2. `draft_fits`, `final_state_json_error` and the idempotent `state.to_json()`
   serialize the whole state. Replace them with incremental length/node/leaf
   accounting, as `ReplayLedger` already does for replay.
3. `ExecutionContext` canonicalizes the whole state and FNV-hashes it for the
   seed on every command. Keep the canonical pre-command hash in the slot and
   invalidate it on commit; the hardening hash-equivalence test must pass.
4. Idempotent lookup linearly scans `applied`. Reuse the replay index: keep
   the applied-id set in the slot.
5. Profile parse, validate, clone, handler, effects, limits and serialize per
   phase, and record the breakdown in the register.

The fast path changes no result, error, journal or ledger bytes; the
differential and the hardening corpus prove it.

## Measurement basis

- The apply, preview and idempotent rows measure one handle operation on an
  open state, with open and export outside the measured region, matching the
  ADR operation budgets. The store's persistence cost (`export_state`, JS
  parse, storage write) is reported as a separate end-to-end row with no
  budget; the ADR's export/JSON rows already cover serialization.
- Only the handle rows gate cutover. The stateless rows stay in the report as
  conformance diagnostics; their values and their failing status are recorded,
  not relaxed.
- The handle is not claimed to meet a budget until the fast-path tasks are
  green and the rows are measured on the same host.

## Differential

The handle path and the stateless path are compared per command:

- the handle response `result` subtree bytes equal the stateless response
  `result` subtree bytes;
- the handle response has no `state` key;
- `export_state` bytes equal the stateless response `state` sub-object bytes;
- a rejected command leaves the exported state and the ledger unchanged.

## Lifecycle and privacy

- The adapter exports on save points and on unload; a save never stores a
  handle id.
- A save point is a store decision; the engine does not require an export per
  command. The end-to-end row makes the store cost visible.
- Handle ids never appear in diagnostics, logs, projections or save data.

## Rollback

Rollback to the TypeScript engine or the stateless Rust path uses exported
state and the existing `pg.game.v4` saves. No journal or save format changes.
