# Tasks

## 0. Owner review gate

- [ ] 0.1 Owner reviews `docs/audits/engine-hardening/register.md`, this
  package, the prioritized plan and the baseline evidence.
- [ ] 0.2 Owner confirms the proposed decisions in `design.md`: cycle policy,
  projection ownership, gameplay-defect disposition, fixed ADR budgets and the
  H4/M13/M15 pinned-source decisions.
- [ ] 0.3 No hardening source edit starts before 0.1 and 0.2.

## 1. Baseline

- [ ] 1.1 Record `origin/dev` `e8b2209` and the hardening worktree HEAD.
- [ ] 1.2 Run `cargo test --workspace --locked`, `cargo clippy --workspace
  --all-targets -- -D warnings` and `cargo fmt --all --check`.
- [ ] 1.3 Run `npm run verify`; record every failure and whether it reproduces
  on the unmodified baseline.
- [ ] 1.4 Run `node scripts/openspec-check.ts` and `openspec validate --changes
  --strict`.
- [ ] 1.5 Run the full `benchmarks/engine-migration/run-all.ts` matrix and
  `adr.ts` on this host. Record every ADR row, unsupported rows and `UNVERIFIED`
  rows in the original units.
- [ ] 1.6 Reproduce the committed 18-entry journal failure and record the exact
  entry, command, payload, ruleset, error code and reason.
- [ ] 1.7 Write `docs/audits/engine-hardening/baseline.md` from the actual
  output. Do not copy another host's numbers.

## 2. Shared command kernel (Workstream 1)

- [ ] 2.1 Keep the operation-specific precedence matrix. Do not replace it with
  a universal order.
- [ ] 2.2 Keep `prepare` and `prepare_envelope` as explicit policies until one
  implementation reproduces both accepted orders.
- [ ] 2.3 Keep the `setNotes` apply payload-first path and the non-`setNotes`
  envelope-first path, including the stored-id-before-payload check.
- [ ] 2.4 Add matrix tests for every operation and the Phase 5 envelope
  regressions.
- [ ] 2.5 Separate structural validation, unsupported-domain-state validation,
  diagnostic inspection and execution preconditions. `lifecycle_check` and
  `invariants_check` report without executing or mutating.
- [ ] 2.6 Prove byte-identical rejection and choice for every registered command.
- [ ] 2.7 Prove deterministic per-command context, id suffix and event order
  across preview, apply and replay.
- [ ] 2.8 Prove WTF-16 identity and serialization equality for ids, hashes,
  fingerprints, ledger keys and effect keys.
- [ ] 2.9 Schedule and fix F-02, F-06, F-07, F-08, N-04, N-05, R1, R2 and R7.

## 3. Persistence and security (Workstream 2)

- [ ] 3.1 Reject `journal.base` that is neither an object nor `null`; reject
  malformed entries before mutation.
- [ ] 3.2 Require a valid fingerprint or 32-hex identity on every journal and
  applied record; remove type-only idempotency only after released-save proof.
- [ ] 3.3 Use own-property checks and safe maps. Preserve legitimate unknown
  fields. Enable prototype-key rejection only after released-save evidence.
- [ ] 3.4 Select parser, byte, node, entry, effect and replay limits from
  measured workloads, compatibility evidence and bounded adversarial tests.
- [ ] 3.5 Enforce unsupported-state parity across command and execution queries,
  including deferred/Pukka and `roleId: 42`.
- [ ] 3.6 Add the 15-version fixture and the released-save corpus gate. Keep
  historical fingerprint/identity acceptance until removal is proven safe.
- [ ] 3.7 Add the R7 replay checks: journal integrity, ledger identity,
  fingerprint presence, idempotency and canonical state, separately.
- [ ] 3.8 Replay the committed 18-entry journal. Fix the `claimSeat` name
  regression without rewriting the fixture.
- [ ] 3.9 Keep all 15 ruleset identities, `pg.game.v4`, command identities and
  public wire contracts unchanged.
- [ ] 3.10 Schedule and fix F-03: clamp or feature-gate the test-only kernel
  exports with `u32::MAX` boundary tests.
- [ ] 3.11 Schedule and verify F-12: bounded diagnostics, no notes, roles or
  player names on diagnostic surfaces.
- [ ] 3.12 Schedule and fix PGAME-M1: use `fileURLToPath` so the wire tests pass
  on Windows without a duplicated drive prefix.

## 4. Performance (Workstream 3)

- [ ] 4.1 Profile replay before the change; identify clone, hash and ledger
  costs.
- [ ] 4.2 Replay with one mutable draft and indexed ledger lookup. Each entry
  keeps its own seed from its own canonical pre-command state. Do not add a
  whole-replay canonical hash.
- [ ] 4.3 Prove any incremental hash, cache or copy-on-write equals the
  per-command derivation; compare ids, PRNG outputs, events, journal and ledger.
- [ ] 4.4 Profile the effect graph; replace repeated resolution with one cached
  adjacency/topological pass and a measured effect bound.
- [ ] 4.5 Replace cascade `sort_by`/`remove(0)` and per-comparison allocations
  with a heap/ordered set and precomputed collation keys.
- [ ] 4.6 Remove redundant UTF-16 conversions on identity and collation paths.
- [ ] 4.7 Rerun the same host matrix after each major optimization. Report
  deltas separately from the immutable baseline.
- [ ] 4.8 Meet ADR 0006 budgets without changing any budget value. Do not add
  parsed-state handles or delta transport.

## 5. Verification (Workstream 4)

- [ ] 5.1 Keep every Phase 0-5 regression test; prove no test was weakened or
  re-pinned.
- [ ] 5.2 Add one minimized fixture and one failing regression test per corrected
  finding.
- [ ] 5.3 Integrate the independent conformance corpus with its published
  12-file, 145-case, 217-step, 95-rule-id, 62/6/13/8/56 classification. Keep
  ambiguous cases separate from confirmed divergences.
- [ ] 5.4 Run native Rust and compiled WASM on the same vectors.
- [ ] 5.5 Verify rejection atomicity, historical replay, idempotency and
  deterministic output.
- [ ] 5.6 Expand the targeted mutation gate to the validator, limits, replay and
  effect graph; keep the honest kill classification.
- [ ] 5.7 Record the final matrix and state actual, unsupported and unverified
  results separately.
- [ ] 5.8 Schedule and verify CONF-CLASS and PGAME-M2.
- [ ] 5.9 Prove every `fix-5h` and `verify-5h` finding appears in the plan and
  this task list.

### Schedule trace

- 2.9: F-02, F-06, F-07, F-08, N-04, N-05, R1, R2, R7
- 3.2: F-04, F-05, R4
- 3.4: F-09
- 3.6: R3, R5, R6, R9
- 3.8: R8, BENCH-05
- 3.10: F-03
- 3.11: F-12
- 3.12: PGAME-M1
- 4.2-4.8: F-01, N-01, N-02, BENCH-01, BENCH-02, BENCH-03, BENCH-04, BENCH-06, BENCH-07
- 5.3, 5.8: CONF-CLASS, PGAME-M2
- 6.3: PGAME-M3


## 6. Evidence and review

- [ ] 6.1 Run `cargo test --workspace`, wasm32 tests, clippy, fmt and
  `npm run verify`.
- [ ] 6.2 Run strict OpenSpec validation and `node scripts/openspec-check.ts`.
- [ ] 6.3 Run release wasm32 parity (PGAME-M3).
- [ ] 6.4 Record Phase 5H correctness acceptance separately from production
  cutover acceptance.
- [ ] 6.5 Record RED and GREEN commands for every behavioural fix.
- [ ] 6.6 Open the PR body with `Risk: R3`, the issue, evidence lines and the
  finding-to-test trace.
- [ ] 6.7 Independent review until every acceptance criterion is met. Do not
  merge.

## Evidence

- RED: baseline `e8b2209` reproduces the register findings; the committed
  18-entry journal fails at entry `zero-3` (`claimSeat`, payload
  `{ "playerId": "1" }`, ruleset `tb-bmr-snv-2026-11-16`) with
  `Unknown or wrong field 'name' in claimSeat: expected string.`; the ADR 0006
  apply, preview, idempotent, 1,000-entry replay and WASM memory rows fail;
  `npm run verify` stops on the pre-existing Windows path and symlink failures
  recorded in `baseline.md`.
- GREEN: pending owner review. This package is the plan; no hardening source
  edit or behaviour fix is applied.
