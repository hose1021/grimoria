# ADR 0007: Engine hardening before further migration

- Status: Proposed (owner review pending)
- Date: 2026-11-30
- Issue: [#535](https://github.com/hose1021/grimoria/issues/535)
- Baseline: `origin/dev` `e8b2209bd2b75304cd6d04c814b92a0a1e157f3e`
- Extends: [ADR 0006](0006-rust-wasm-engine.md)

## Context

The Phase 4 and Phase 5 kernels pass their differential suites but carry
duplicated validation, missing boundary checks and super-linear effect work.
The completed BENCH, AUDIT, PGAME, ROLE, CONF, WASM Audit and WASM Design
handoffs identify one shared problem: a public entry point can read, resolve or
commit a state that another entry point rejects.

The merged benchmark fails five ADR 0006 budgets (apply, preview, idempotent
reuse, 1,000-entry replay and WASM memory). The TypeScript engine remains the
production engine.

## Decision

1. One shared state-surface validator runs before command validation,
   idempotency, replay and every direct engine query. Unsupported states fail
   closed with the existing error surface.
2. One envelope path preserves the historical error precedence and the exact
   `setNotes` contract. Rejections and Storyteller choices are atomic.
3. Journal and ledger records require a valid fingerprint or 32-hex identity.
   Malformed records reject the whole journal. Type-only idempotency is never
   accepted.
4. Prototype-sensitive keys and command identities are rejected at the state,
   command and persistence boundary. Canonical identity and wire identity do not
   disagree.
5. Resource limits are checked before commit, including the post-mutation
   serialized form. The immediate response must parse under the same limits.
6. A stricter rejection is enabled only after the released-save corpus passes.
   `pg.game.v4`, the 15 ruleset identities and historical command identities are
   preserved.
7. Replay uses one mutable draft, one canonical hash and an indexed ledger.
   Effect resolution uses one cached adjacency/topological pass. Cascade order
   uses a heap or ordered set with precomputed collation keys.
8. Performance work changes no observable state, command identity, journal order
   or persisted representation. ADR 0006 budgets remain authoritative.
9. No parsed-state handle, delta transport, save-format change, public
   wire-contract change or production WASM selection is part of this decision.
10. Ambiguous official-rule interactions remain owner decisions. This change
    does not silently correct historical gameplay.

## Consequences

The kernel gains a shared validation surface and explicit limit failures before
commit. Some previously accepted malformed states become rejections; that is a
security fix, not a save-format migration, and it is gated by the released-save
corpus.

Replay and effect resolution become simpler to reason about and cheaper on
large inputs. The implementations must keep byte-equal outputs; the differential
and conformance suites remain the proof.

Performance may still miss a budget after the first pass. A missed budget blocks
cutover and is recorded as a failure, never waived.

## Alternatives considered

- Keep per-entry full-state clones and rely on a journal cap only: rejected
  because a normal large state still pays repeated clone and hash cost.
- Accept type-only ledger matching as legacy: rejected because no released
  build wrote such a record and it suppresses a changed payload.
- Enable stricter validation without the released-save corpus: rejected because
  it can lock out a genuine historical save.
- Change the ADR budgets for this host: rejected because budgets are the
  cutover contract, not a benchmark preference.
- Implement parsed-state handles now: rejected because it is an architectural
  change that needs separate owner approval.
