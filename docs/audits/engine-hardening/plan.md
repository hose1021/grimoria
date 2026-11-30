# Phase 5H prioritized implementation plan

Baseline: `origin/dev` `e8b2209`. Register:
`docs/audits/engine-hardening/register.md`. OpenSpec:
`openspec/changes/rust-engine-hardening/`.

## Gate 0 — owner review

Stop. The owner reviews the register, the OpenSpec package, the four open
decisions in `design.md` and the baseline. No hardening source edit starts
before this gate.

## Slice 1 — one kernel path (P1)

Goal: one state-surface validator, one envelope path, atomic rejection.

1. Add `validate_state_surface` and route validate, preview, apply, replay and
   every direct export through it.
2. Remove the `prepare` / `prepare_envelope` split. Keep the exact `setNotes`
   messages and the historical precedence.
3. Add the precedence table test and the atomicity test.
4. Prove WTF-16 identity and deterministic context across preview, apply and
   replay.

Exit: F-06, F-07, F-08, N-04, N-05, R1, R2 and the kernel half of R6 are fixed;
all Phase 0-5 differential tests pass unchanged.

## Slice 2 — persistence and security (P1)

Goal: no malformed journal, ledger or prototype key is accepted or committed.

1. Validate `journal`, `base`, `entries`, fingerprints and identities.
2. Reject prototype-named keys and command ids at every boundary.
3. Apply the aggregate byte, entry, node and replay limits before commit.
4. Add the R7 replay checks: journal integrity, ledger identity, fingerprint
   presence, idempotency and canonical state.
5. Add the 15-version fixture and the released-save corpus gate.
6. Prove all 15 ruleset identities and `pg.game.v4` round-trips.

Exit: F-02, F-04, F-05, F-09, R1-R8 and PGAME-M1 are fixed; no released shape
is rejected; no historical identity is pruned.

## Slice 3 — performance (P1)

Goal: remove super-linear work and repeated state copies without changing
observable output.

1. Profile replay and the effect graph on the baseline fixture.
2. Replay with one draft, one canonical hash, indexed ledger lookup and one
   journal pass.
3. Effect graph with one cached adjacency/topological pass and a bounded effect
   count.
4. Cascade with a heap or ordered set and precomputed collation keys.
5. Remove redundant UTF-16 conversions and allocations.
6. Rerun the same-host matrix after each major step.

Exit: F-01, N-01, N-02 and BENCH-01-BENCH-07 move within ADR 0006 budgets, or
the remaining failures are recorded with a profile and a next action. No budget
is relaxed.

## Slice 4 — verification (P1)

Goal: every fixed finding has a minimized failing-then-passing regression test.

1. Add the fixtures and tests named in the register.
2. Run native Rust and compiled WASM on the same vectors.
3. Integrate the independent conformance corpus with pinned expectations
   unchanged.
4. Expand the targeted mutation gate to the validator, limits, replay and
   effect graph.
5. Record actual, unsupported and unverified results separately.

Exit: all corrected findings have a regression test; the conformance corpus
still reports its confirmed divergences; mutation survivors are zero for the
new probes.

## Slice 5 — evidence and cutover gates (P2)

Goal: a reviewable R3 package without a production cutover.

1. Run `cargo test --workspace`, wasm32 tests, clippy, fmt and `npm run verify`.
2. Run strict OpenSpec and `openspec-check`.
3. Record release wasm32 parity (PGAME-M3).
4. Keep `pg.engine=wasm` denied; record the compatibility and budget gates as
   failing until they pass.
5. Independent review; no merge.

## Dependency order

```text
Gate 0
  -> Slice 1 (validator, precedence, atomicity)
  -> Slice 2 (journal, ledger, limits, compatibility)
  -> Slice 3 (replay, effect graph, cascade)
  -> Slice 4 (fixtures, conformance, mutation)
  -> Slice 5 (release evidence, review)
```

Slices 1 and 2 share the validator and the envelope path; one owner edits those
files. Slice 3 may start on a scratch branch after Slice 1 but must rebase on
Slice 2 before the benchmark comparison. Slice 4 is the join.

## Deferred work

- Gameplay AUDIT and CONF findings: Phase 5/6 with pinned sources.
- ROLE risks: Phase 6.
- WASM projection, selection, precache and late-install gates: Phase 7/8.
- Parsed-state handles, delta transport, save-format changes and wire changes:
  separate owner-approved ADR.

## Stop points

1. After Gate 0: owner decision on cycle policy, projection ownership,
   gameplay disposition and fixed budgets.
2. After Slice 2: compatibility corpus review before any stricter rejection.
3. After Slice 3: same-host benchmark review before claiming a budget.
4. Before merge: independent review and the owner's merge command.
