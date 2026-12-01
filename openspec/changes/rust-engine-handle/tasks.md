# Tasks

## 0. Owner decision

- [x] 0.1 Owner accepts ADR 0006 Amendment 1: the production adapter owns a
  session state handle and command calls do not return the full state.
- [ ] 0.2 Independent review of this package before the first behavior edit.

## 1. Contract and inventory

- [ ] 1.1 Add `open_state`, `export_state`, `close_state`, `apply_on_handle`,
  `preview_on_handle` and `validate_on_handle` to the wire operation enum with
  the version-2 schema and status.
- [ ] 1.2 Extend `contracts/engine-boundary.json` and the contract tests. The
  stateless operations keep their current identity.
- [ ] 1.3 Reject an unknown handle, a closed handle and a second open for the
  same store with stable codes; never fall back to a stateless call.

## 2. Handle table

- [ ] 2.1 Add the per-instance handle table to the boundary crate. A handle
  owns one parsed `State` plus its canonical digest.
- [ ] 2.2 Route handle apply, preview and validate through the existing kernel
  entry points. A failed command must leave the stored state unchanged.
- [ ] 2.3 `export_state` must equal the stateless result for the same history;
  `close_state` must release the state and be idempotent for unknown ids.
- [ ] 2.4 Enforce the open-time state limits and structural validation with the
  same codes as the stateless path.

## 3. WASM and native parity

- [ ] 3.1 Export the handle operations from `grimoria-wasm` and the native
  conformance twin with the same envelopes.
- [ ] 3.2 Add WASM and native handle tests: open, apply, export, close, unknown
  handle, failed-command atomicity, digest equality.
- [ ] 3.3 Differential the handle path against the stateless path: identical
  response bytes for every command and identical exported state at the end.

## 4. Measurement

- [ ] 4.1 Add a handle workload to `benchmarks/engine-migration/measure.ts`:
  open once outside the measured region, measure apply, preview and idempotent
  reuse, export once after.
- [ ] 4.2 Report the handle rows next to the stateless rows. The budget rows
  name the handle path; the stateless rows remain conformance evidence.
- [ ] 4.3 Re-run the ADR matrix on this host and record apply, preview,
  idempotent, replay, legacy journal and allocated WASM memory in the register.

## 5. Evidence and gates

- [ ] 5.1 `cargo test --workspace --locked`, the wasm32 tests, clippy, fmt,
  `npm run verify`, `node scripts/openspec-check.ts` and
  `openspec validate --changes --strict`.
- [ ] 5.2 Record the budget verdict and the independent review in the register
  and plan. No budget value changes.

## Evidence

- RED: the stateless boundary exceeds the ADR 0006 budgets on the same host:
  apply 5.668 ms p95 (budget 1.50), preview 0.347 ms (0.15) and idempotent
  reuse 0.597 ms (0.02); every call parses and serializes the 112,695-byte ADR
  workload state. Recorded in `docs/audits/engine-hardening/register.md`.
- GREEN: ADR 0006 Amendment 1 is accepted and this package passes
  `openspec validate --changes --strict` and `node scripts/openspec-check.ts`;
  implementation evidence is added per task, starting with the handle tests and
  the handle budget re-run.

