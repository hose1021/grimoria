# Tasks

## 0. Owner review gate

- [ ] 0.1 Owner reviews `docs/audits/engine-hardening/register.md`, this
  package, the prioritized plan and the baseline evidence.
- [ ] 0.2 Owner decides the four open decisions in `design.md`: cycle policy,
  projection ownership, gameplay-defect disposition and fixed ADR budgets.
- [ ] 0.3 No hardening source edit starts before 0.1 and 0.2.

## 1. Baseline

- [ ] 1.1 Record `origin/dev` `e8b2209` and the hardening worktree HEAD.
- [ ] 1.2 Run `cargo test --workspace --locked`, `cargo clippy --workspace
  --all-targets -- -D warnings` and `cargo fmt --all --check`.
- [ ] 1.3 Run `npm run verify`; record every failure and whether it reproduces
  on the unmodified baseline.
- [ ] 1.4 Run `node scripts/openspec-check.ts` and `openspec validate --changes
  --strict`.
- [ ] 1.5 Run the full `benchmarks/engine-migration/run-all.ts` matrix on this
  host and record median/p95, unsupported rows and `UNVERIFIED` rows.
- [ ] 1.6 Write `docs/audits/engine-hardening/baseline.md` from the actual
  output. Do not copy another host's numbers.

## 2. Shared command kernel (Workstream 1)

- [ ] 2.1 Add one `validate_state_surface` and route validate, preview, apply,
  replay and every direct export through it.
- [ ] 2.2 Remove the duplicate `prepare`/`prepare_envelope` split; keep one
  envelope path and the exact historical rejection strings.
- [ ] 2.3 Add a precedence table test for envelope, state, idempotency, payload,
  execution and lifecycle failures.
- [ ] 2.4 Prove byte-identical rejection and choice for every registered command.
- [ ] 2.5 Prove deterministic context, id suffix and event order across preview,
  apply and replay.
- [ ] 2.6 Prove WTF-16 identity and serialization equality for ids, hashes,
  fingerprints, ledger keys and effect keys.

## 3. Persistence and security (Workstream 2)

- [ ] 3.1 Reject `journal.base` that is neither an object nor `null`; reject
  malformed entries before mutation.
- [ ] 3.2 Require a valid fingerprint or 32-hex identity on every journal and
  applied record; remove type-only idempotency.
- [ ] 3.3 Reject `__proto__`, `constructor` and `prototype` at the state, command,
  ledger, journal and effect boundaries; align canonical identity.
- [ ] 3.4 Apply parser, byte, node, entry, effect and replay limits before commit;
  prove the immediate response parses under the same limits.
- [ ] 3.5 Enforce unsupported-state parity across command and direct query
  surfaces, including deferred/Pukka and `roleId: 42`.
- [ ] 3.6 Add the 15-version fixture with valid fingerprints and the released-save
  corpus gate. Do not enable a rejection that breaks a released shape.
- [ ] 3.7 Add the R7 replay checks: journal integrity, ledger identity,
  fingerprint presence, idempotency and canonical state, separately.
- [ ] 3.8 Keep all 15 ruleset identities, `pg.game.v4`, command identities and
  public wire contracts unchanged.

## 4. Performance (Workstream 3)

- [ ] 4.1 Profile replay before the change; identify clone, hash and ledger
  costs.
- [ ] 4.2 Replay with one draft, one hash and indexed ledger lookup; compare
  state, journal, applied, log, corrections, events and bytes.
- [ ] 4.3 Profile the effect graph; replace repeated resolution with one cached
  adjacency/topological pass and a bounded effect count.
- [ ] 4.4 Replace cascade `sort_by`/`remove(0)` and per-comparison allocations
  with a heap/ordered set and precomputed collation keys.
- [ ] 4.5 Remove redundant UTF-16 conversions on identity and collation paths.
- [ ] 4.6 Rerun the same benchmark matrix on the same host after each major
  optimization; record median and p95.
- [ ] 4.7 Meet ADR 0006 budgets without changing any budget value. Do not add
  parsed-state handles or delta transport.

## 5. Verification (Workstream 4)

- [ ] 5.1 Keep every Phase 0-5 regression test; prove no test was weakened or
  re-pinned.
- [ ] 5.2 Add one minimized fixture and one failing regression test per corrected
  finding.
- [ ] 5.3 Integrate the independent conformance corpus with its pinned expected
  outcomes unchanged; keep confirmed divergences failing.
- [ ] 5.4 Run native Rust and compiled WASM on the same vectors.
- [ ] 5.5 Verify rejection atomicity, historical replay, idempotency and
  deterministic output.
- [ ] 5.6 Expand the targeted mutation gate to the validator, limits, replay and
  effect graph; keep the honest kill classification.
- [ ] 5.7 Record the final matrix and state actual, unsupported and unverified
  results separately.

## 6. Evidence and review

- [ ] 6.1 Run `cargo test --workspace`, wasm32 tests, clippy, fmt and
  `npm run verify`.
- [ ] 6.2 Run strict OpenSpec validation and `node scripts/openspec-check.ts`.
- [ ] 6.3 Record RED and GREEN commands for every behavioural fix.
- [ ] 6.4 Open the PR body with `Risk: R3`, the issue, evidence lines and the
  finding-to-test trace.
- [ ] 6.5 Independent review until every acceptance criterion is met. Do not
  merge.

## Evidence

- RED: baseline `e8b2209` reproduces the register findings; the merged
  benchmark fails apply, preview, idempotent reuse, 1,000-entry replay and WASM
  memory budgets; `npm run verify` stops on the pre-existing Windows path and
  symlink failures recorded in `baseline.md`.
- GREEN: pending owner review. This package is the plan; no hardening source
  edit or behaviour fix is applied.
