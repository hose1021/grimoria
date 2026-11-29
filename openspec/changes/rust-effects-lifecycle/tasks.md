# Tasks

## 1. Inventory and contracts

- [x] 1.1 Inventory the TypeScript effect, cascade, lifecycle, invariant and version code.
- [x] 1.2 Map every mechanism to an oracle path and canonical rule id.
- [x] 1.3 Correct stale `command-invariants` documentation.
- [x] 1.4 Define scope boundaries and acceptance criteria.

## 2. Effects

- [x] 2.1 Add lossless typed effect records.
- [x] 2.2 Add start, expiry, permanent, on-death and suspension semantics.
- [x] 2.3 Add poison/drunk dependency resolution.
- [x] 2.4 Add deterministic topological order and cycle rejection.
- [x] 2.5 Add source/target validity.
- [x] 2.6 Add shared protection and impairment predicates.

## 3. Cascade and lifecycle

- [x] 3.1 Add deterministic cascade ordering with cycle rejection.
- [x] 3.2 Add the shared post-command lifecycle hook over an isolated draft.
- [x] 3.3 Add invariant validation with atomic rejection.

## 4. Historical rulesets

- [x] 4.1 Add all 15 runtime rule-set identities.
- [x] 4.2 Add every version predicate and differential vectors.

## 5. Verification

- [x] 5.1 Native Rust tests for every effect state and cycle.
- [x] 5.2 TypeScript/Rust/WASM effect and cascade differential.
- [x] 5.3 Seeded cross-effect sequences and preview/apply/replay equivalence.
- [x] 5.4 Targeted Rust mutation probes.
- [x] 5.5 `npm run verify`, strict OpenSpec and baseline parity.

## Evidence

- RED: no shared effect, cascade, lifecycle, invariant or ruleset dispatcher existed in Rust.
- GREEN: `cargo test --workspace` 68/68; effect differential 134 checks; Rust mutation gate 9/9 killed.
- Rule r1039 (persistent effects stop while the source is impaired):
  `effects::tests::a_later_poison_suspends_an_earlier_effect`,
  `effects::tests::protection_is_shared_and_suspended_with_its_source`.
- Rule r2977 (permanent effects ignore source impairment):
  `effects::tests::a_permanent_effect_ignores_source_impairment`.
- Rule r3168 (dead sources end ordinary persistent effects):
  `effects::tests::future_expired_permanent_and_on_death_effects_are_distinct`.
- SYS-LIFECYCLE-02 (seat order fixed from its version):
  `rulesets::tests::legacy_thresholds_match_the_oracle`,
  `scripts/effects-differential.ts` over all 15 versions.
- `npm run verify` and strict OpenSpec pass.
- No production command beyond `setNotes`; no character or scenario migration.
