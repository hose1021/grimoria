# Design: session state handle

## Context

The Rust/WASM kernel is a pure function of a state string, a command string
and an inputs string. The benchmark harness and the production adapter both
call it statelessly. That shape makes atomicity trivial but pays a full JSON
parse and serialization on every call.

The owner accepted Amendment 1 of ADR 0006: the production adapter keeps an
opaque handle per store, and command calls do not exchange the full state.

## Handle model

The boundary owns a table of open handles:

```text
HandleId = u64, monotonically increasing per instance, never reused in a session
Slot     = { state: State, digest: [u8; 32] }
```

- `open_state(stateJson)` parses and validates once, stores the state, and
  returns `{ handle, digest }`. The digest is the canonical state digest named
  by the wire contract; it is not a secret.
- `export_state(handle)` serializes the current state. It is the only call that
  returns a full state body.
- `close_state(handle)` drops the parsed state and its ledger. A second close
  is a no-op; an unknown handle is a contract violation on any other
  operation.
- `apply(stateHandle, commandJson, inputsJson)`, `preview(...)` and
  `validate(...)` resolve the handle, run the existing kernel entry point on
  the stored state and return the response without a state field.

The stateless operations keep their current signature and semantics.

## Atomicity

`command::apply` already applies to a draft and commits on success. The handle
calls the same function, so a failed command leaves the stored state unchanged.
No new rollback path is needed.

## Lifecycle and ownership

- One open handle per store. The adapter opens on load and after import; it
  exports on every save point, undo snapshot and redo boundary, and closes on
  unload.
- Persistence never stores a handle id. Saves contain the exported state; the
  export is byte-identical to the stateless result for the same history.
- Handle ids are not secrets and do not appear in diagnostics: an error names
  the operation, command id, type and code only.
- The table is per instance and single-threaded, matching the WASM module.
  A closed handle frees its state immediately; no global cache survives close.

## Limits and containment

- Opening applies the same state limits and structural validation as the
  stateless path, and fails with the same codes.
- Command calls keep the request, draft, final-state and response limits; the
  difference is that the final state is already in memory and is not copied
  into the response.
- A malformed command or inputs string fails before the state is touched.

## Measurement

The harness gains a handle path: open once per workload, measure apply,
preview and idempotent reuse against the handle, and export once outside the
measured region. The stateless rows stay in the report as the conformance
reference. Budget rows name the handle path for production.

## Compatibility and rollback

The handle is an adapter optimization. Rollback to the TypeScript engine or to
the stateless Rust path uses exported state and the existing `pg.game.v4`
saves; no journal or save format changes. A divergence between the handle and
stateless results fails the differential, which compares the exported state
and the response bytes.
