# Tasks

## 1. Kernel

- [x] 1.1 Register typed command specs and one dispatch lookup.
- [x] 1.2 Share preparation, gating, draft execution and rejection contracts.
- [x] 1.3 Add deterministic context, legacy hashing and PRNG parity.
- [x] 1.4 Add canonical state with explicit volatile exclusions.
- [x] 1.5 Drive applied, journal, coalescing and replay from the spec.
- [x] 1.6 Add an explicit wire version to native and WASM dispatch.

## 2. `setNotes`

- [x] 2.1 Move payload, mutation, events and lifecycle into the registered spec.
- [x] 2.2 Keep the Phase 2 differential suite and its 52 checks unchanged.
- [x] 2.3 Keep unsupported state and unsupported commands fail-closed.

## 3. Probes

- [x] 3.1 Add native tests for fingerprint, rejection state, idempotency, journal, replay and events.
- [x] 3.2 Add six targeted Rust kernel mutation probes.
- [x] 3.3 Run the probes in the Rust native CI job.

## 4. Verification

- [x] 4.1 `cargo test --workspace`, clippy and fmt.
- [x] 4.2 WASM tests and the differential with injected divergence.
- [x] 4.3 `npm run verify` and strict OpenSpec validation.
- [x] 4.4 Baseline parity and boundary checks.

## Evidence

- RED: the Phase 2 writers hardcoded `setNotes` in preparation, applied, journal
  and event code, so a second command would duplicate the pipeline.
- GREEN: `cargo test --workspace` 44/44; `cargo test -p grimoria-wasm
  --target wasm32-unknown-unknown` 4/4; differential 52 checks.
- `node scripts/rust-kernel-mutation.ts` detects 6/6 mutations.
- `npm run verify` pass; `openspec validate --changes --strict` 11/11.
- `cargo clippy --workspace --all-targets -- -D warnings` clean;
  `cargo fmt --all --check` pass.
- No file under `src/` changed; `pg.game.v4` and the TypeScript production
  engine are unchanged.
