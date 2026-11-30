# Proposal

Issue: #535

## Why

Phase 4 and Phase 5 added the effect graph, lifecycle checks, invariant checker,
ruleset registry and the Trouble Brewing command surface. The completed BENCH,
AUDIT, PGAME, ROLE, CONF, WASM Audit and WASM Design handoffs now expose one
consolidated set of kernel, persistence, security, performance and verification
gaps. Several findings share one root cause: validation, limits and identity
checks are duplicated or absent at a public entry point.

The merged benchmark also shows that the Rust/WASM kernel misses five ADR 0006
budgets: apply p95, preview p95, idempotent reuse, 1,000-entry replay and WASM
linear memory. The TypeScript engine remains the production engine.

## What Changes

- One shared state-surface validator used by validate, preview, apply, replay
  and every direct Rust/WASM query.
- One command preparation path that preserves the historical error precedence
  and the exact setNotes envelope contract.
- Atomic rejection, deterministic execution and WTF-16 identity guarantees
  across the kernel.
- Journal, ledger, fingerprint and replay integrity checks that fail closed.
- Prototype-key and command-identity rejection at the save and command boundary.
- Resource limits applied before a mutation is committed, including post-state
  size and collection limits.
- Effect-graph and cascade-ordering complexity work with no observable change.
- Replay optimization that removes per-entry full-state clones and repeated
  ledger scans without changing command identities, journal order or persisted
  bytes.
- A minimized regression fixture for every corrected finding, native Rust and
  compiled WASM coverage, and an expanded mutation gate.
- A same-host benchmark matrix recorded before and after each major
  optimization, with ADR 0006 budgets unchanged.

Out of scope: BMR and S&V migration, historical gameplay changes, ambiguous
official-rule decisions, save-format changes, public wire-contract changes,
production WASM selection, ADR budget changes and merges.

## Impact

Risk: R3. The change touches the shared command kernel, persistence validation,
security boundaries, performance-sensitive code and verification policy. It does
not change the production engine selection, `pg.game.v4`, the 15 historical
rulesets, the 47 command discriminants or the public wire contract.

## Rollback

Revert the hardening commits. The TypeScript engine remains the production
engine throughout, and no save format, ruleset identity or command identity is
migrated.
