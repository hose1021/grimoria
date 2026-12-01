# Proposal

Issue: #535

## Why

ADR 0006 sets p95 budgets for apply (1.50 ms), preview (0.15 ms) and
idempotent reuse (0.02 ms). The hardening evidence measures them through a
stateless boundary that sends and returns the full state on every call. On the
ADR workload (112,695 bytes, 501 applied records) the measured WASM p95 is
5.668 ms, 0.347 ms and 0.597 ms; the JSON round-trip, parse and repeated
validation dominate the result and no budget can be met on that call shape.

The owner accepted ADR 0006 Amendment 1 on 2026-12-02: the production adapter
owns an opaque session state handle, opens and exports the full state only at
save/load boundaries, and command calls return the result without the state.

## What Changes

- Add version-2 wire operations to open, export and close a session state
  handle, and to apply, preview and validate against a handle.
- Add an opaque handle table to the WASM/native boundary crate. A handle owns
  one parsed state; no full state crosses the boundary on a command call.
- Keep the stateless string operations unchanged for the conformance
  differential, the legacy journal harness and rollback comparison.
- Extend the boundary inventory and the contract tests with the handle
  operations and their lifecycle.
- Measure the production budget rows through the handle path and keep the
  stateless rows as conformance evidence.

No game rule, save schema, journal format, projection or privacy rule changes.

## Impact

- Affected specs: `workflow/verification-gates`
- Affected code: `crates/grimoria-wire`, `crates/grimoria-wasm`,
  `crates/grimoria-domain` (handle dispatch), `benchmarks/engine-migration`,
  `contracts/engine-boundary.json`
- Migration: the stateless API stays; the production adapter moves to the
  handle in Phase 8. Phase 5H records the decision, the contract and the
  measurement basis.
