# Design

## Baseline and sources

- Baseline: `origin/dev` at `e8b2209bd2b75304cd6d04c814b92a0a1e157f3e`
  (`feat(engine): add the Trouble Brewing setup and night foundation`).
- Handoffs consolidated: BENCH, AUDIT, PGAME (R1-R10), ROLE, CONF, WASM Audit
  (F-01-F-12, N-01-N-05) and WASM Design.
- Register: `docs/audits/engine-hardening/register.md`.
- Baseline evidence: `docs/audits/engine-hardening/baseline.md`.
- Evidence classes stay separate: A = pinned official-rule expectation, B =
  TypeScript parity, C = Rust internal invariant, mutation and benchmark
  evidence. A passing B with a failing A means both engines are wrong. A passing
  A with a failing B is a deliberate divergence and needs an oracle-version
  record.

## Workstream 1: shared command kernel

One `validate_state_surface(state)` owns every structural and unsupported-state
check. It is called once, before idempotency lookup, before payload execution,
before replay and at the top of every direct WASM query. It returns ordered
errors; the first error keeps the historical precedence.

Envelope precedence is fixed and tested in this order:

1. command object and type lookup;
2. command id presence and shape;
3. payload object shape;
4. timestamp presence and normalization;
5. ruleset identity support;
6. state surface;
7. stored-id match, conflict or idempotent reuse;
8. payload/domain validation;
9. draft execution;
10. lifecycle and invariants;
11. commit, ledger and journal.

The current split between `prepare` and `prepare_envelope` is removed. The
historical `setNotes` rejection messages and precedence remain exact; the
existing differential suite is unchanged.

Rejection and `requires-storyteller-choice` execute on an isolated draft and
must leave the input state byte-identical. Only an `allowed` result commits.
The execution context remains the only source of time, PRNG and id suffix.

WTF-16 code units remain the identity unit for ids, hashes, fingerprints,
ledger keys and effect keys. No UTF-8 normalization, surrogate repair or
`String` conversion is added.

## Workstream 2: persistence and security

### Shared validator

`validate_state_surface` validates `journal`, `applied`, `players`, `effects`,
notes, winners and typed fields. Direct exports (`effect_graph`,
`effect_active`, `active_effects`, `is_impaired`, `soldier_safe`,
`mayor_redirects`, `butler_master`, `protection_for`, `lifecycle_check`,
`invariants_check`) call it before resolving effects. Deferred Vigormortis,
Pukka, Witch and madness states keep failing closed until their owning phase.

### Journal and ledger

- `journal` must be an object; `base` must be an object or `null`; `entries`
  must be an array of objects.
- A journal entry must carry `id`, `type`, `payload`, `at`, `rulesetVersion` and
  either a full legacy `fingerprint` or a 32-hex `identity` consistent with its
  originating build.
- A malformed entry rejects the whole journal. The replay scan never skips an
  entry and then applies a later command.
- Applied records use the same rule. Type-only matching never produces
  idempotency.
- Replay verifies journal integrity, ledger identity, fingerprint presence,
  idempotency and canonical state separately. Canonical state equality alone is
  not acceptance.
- Historical command identities are never pruned. Ledger growth is bounded by
  a separate limit, not by deleting entries.

### Resource limits

Limits are checked before commit and after the draft mutation:

- aggregate request bytes, state bytes, command bytes and inputs bytes;
- journal entries and applied entries;
- effect count and cascade items;
- parser nodes, depth and collection entries;
- replay operations and total replay bytes.

A limit failure leaves the input state unchanged and returns the existing
structured failure surface. No new public error code is introduced without a
separate wire-contract change. The immediate `apply` response must parse under
the same `Limits` as its input.

### Prototype and identifier safety

`__proto__`, `constructor` and `prototype` are rejected in state object keys,
command ids, applied keys, journal ids and effect/player identities. The
canonical identity either includes the key or the boundary rejects it; the two
forms never disagree. TypeScript uses `Object.hasOwn` or null-prototype maps at
the adapter boundary.

### Compatibility policy

Before stricter rejection is enabled, prove the released-save corpus:
`v0.1.1` (fingerprint ledger), `v0.5.0` (identity ledger), `v0.13.0`,
`v0.14.0`, the seven committed v4 fixtures, the 15-version fixture and a
normalized released-game corpus. A genuinely released shape that fails the new
validator is a blocker, not a migration opportunity. All 15 ruleset identities
and `pg.game.v4` stay unchanged.

## Workstream 3: performance

Budgets are ADR 0006 exactly; this change does not modify them.

- Replay: one mutable draft, one rollback point, no per-entry full-state clone,
  no repeated journal clone, one canonical state hash per replay, an indexed
  ledger lookup and one pass over the journal. Observable state, event order,
  command identities and journal bytes stay equal.
- Effect graph: build one adjacency structure per resolution, reuse it for
  creation checks and probes, and replace repeated `resolve_at`/`topological`
  work with one topological pass plus a priority queue. Cap accepted effects.
- Cascade order: `BinaryHeap` or `BTreeSet` ready queue with precomputed
  `(priority, collation key)`; no `sort_by` inside the loop, no `remove(0)` and
  no four `Vec` allocations per comparison.
- UTF-16: avoid intermediate `String`/`Vec<u16>` conversions on identity paths;
  precompute collation keys once per item.
- Profile before and after each major optimization on the same host. Record
  median and p95 in the benchmark matrix. Unsupported workloads stay
  `UNVERIFIED`; they are not counted as passes.
- No parsed-state handles, delta transport or a new engine API without a
  separate owner-approved ADR.

## Workstream 4: verification

- Every Phase 0-5 regression test stays. No test is weakened, skipped or
  re-pinned to a defect.
- Every corrected finding gets a minimized fixture and a regression test that
  fails on the defect and passes on the fix.
- Native Rust and compiled WASM run the same vectors.
- Rejection atomicity, historical replay, idempotency and deterministic output
  are asserted separately.
- The independent conformance corpus is integrated with its pinned expected
  outcomes unchanged. Confirmed divergences stay failing until the owning phase
  corrects them; they are not classified as passes.
- Targeted mutation probes expand to cover the new validator, limits, replay and
  effect-graph fixes.
- The full benchmark matrix runs before and after each major optimization on the
  same host and toolchain. `docs/audits/engine-hardening/baseline.md` records
  actual measurements, unsupported rows and unverified rows separately.

## Non-goals and constraints

- No BMR or S&V migration.
- No silent historical gameplay change.
- No ambiguous official-rule decision.
- No save-format change.
- No public wire-contract change.
- No production engine selection or WASM cutover.
- No ADR budget change.
- No verification-gate weakening.
- No ledger pruning of historical command identities.
- No merge or release.

## Risks

| Risk | Handling |
| --- | --- |
| Stricter validation rejects a released save | Released-save corpus gate before activation; keep the shape accepted or defer the rule. |
| Performance work changes observable behavior | Byte-equal state, journal, applied, log, corrections and event-order checks. |
| Shared validator changes historical error precedence | Precedence table tests plus the unchanged Phase 2/3 differential suites. |
| Cycle policy departs from the oracle | Owner decision recorded; default is fail closed only after approval. |
| Conformance expectations are rewritten to match defects | Expected outcomes cite pinned sources; divergence status is explicit. |
| Local checkout is stale | Work from the hardening worktree at `origin/dev` `e8b2209` or a verified descendant. |

## Owner decisions required before implementation

1. Cycle policy for public predicates: return an explicit cyclic error, or
   require a validated precondition and keep the legacy successful value.
2. Whether the Rust public/player projections land in this change or remain a
   Phase 7/8 cutover gate.
3. Whether the confirmed gameplay defects remain in Phase 5/6, or one is
   promoted into this hardening change with a pinned-source decision.
4. Acceptance of the benchmark budgets as fixed for this change: ADR 0006
   values, no host-specific relaxation.
