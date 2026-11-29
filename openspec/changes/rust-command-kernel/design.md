# Design

## Registry

`CommandSpec` owns only what differs per command: payload validation, draft
mutation, domain events, lifecycle checks and undoability. `command_spec(name)`
is the typed registry. Preparation, idempotency, conflict, unsupported state,
journaling and replay stay in the pipeline. An unregistered name still fails as
`command-unknown`; the TypeScript command inventory is unchanged.

## Shared pipeline

`run_draft` clones the state, builds one `ExecutionContext`, applies the spec to
the clone, runs the lifecycle hook and derives events and changes. Validate,
preview and apply use that one function. Apply commits the clone only after the
spec and lifecycle succeed; every rejection leaves the input unchanged. `apply`
records the applied entry and journal entry from the prepared spec, so type and
undoability no longer appear as literals in the writers.

## Deterministic context

`ExecutionContext` carries the supplied id, canonical timestamp, historical
ruleset version, the authoritative execution seed and a Mulberry32 generator.
The seed is the historical derivation, not the host `seed` string:
`hashString(id + "|" + fingerprint + "|" + hashString(canonicalState(state)))`.
The text is built from WTF-16 code units, so a lone-surrogate id hashes exactly
as in TypeScript. The host `seed` input is accepted for envelope compatibility
and does not influence command execution. `next_random` and `next_id_suffix`
draw from the same mutable sequence; the suffix reproduces ECMAScript
`value.toString(36).slice(2, 2 + length)` for the first digits.

## Canonical state

`canonical_state_json` removes only documented volatile fields
(`storageError`, `revision`, `updatedAt`, `createdAt`, `applied`, `journal`,
`migratedFrom`, `log`, `corrections`) and applies the legacy key order. Domain
semantic comparisons use it; storage still keeps every field.

## Outcomes and metadata

`CommandOutcome` distinguishes allowed, rejected and
`requires-storyteller-choice` results. Allowed results keep `result` and
`followUp` through validate, preview, applied records and idempotent reuse.
Rejections keep the legacy `{ok:false,errorCode,error,errors}` shape, with a
nullable error code. Choice results keep the legacy
`{status,choice,errorCode,reason}` shape and never commit the draft, applied
ledger or journal. `CommandSpec.reset_history` supplies the `resetHistory`
result metadata; `setNotes` sets it false.

Lifecycle and event hooks run only on an isolated draft. A lifecycle failure
uses `command-invariants` and discards the draft. Test-only specs exercise
allowed, choice, rejection and lifecycle paths without registering another
production command.

## Versioned dispatch

`dispatch(version, operation, ...)` rejects a version other than
`grimoria_wire::WIRE_VERSION` with the contract-violation failure. Prepare,
validate, preview, apply and replay all route through it. WASM exposes a
generic `dispatch(version, operation, state, command, inputs)` whose operation
name is parsed by `Operation::parse`; the Phase 2 wrappers call that boundary
and keep their existing signatures.

## Kernel parity

`scripts/kernel-parity.ts` compares the real TypeScript canonical state, hash,
execution seed, suffix factory and command execution with WASM output. It
includes a lone-surrogate id, a reproducible seeded six-command sequence, replay
and injected divergence. `scripts/set-notes-differential.ts` keeps all 52 Phase
2 checks.

## Mutation gate

`scripts/rust-kernel-mutation.ts` runs each targeted baseline test first, then
classifies mutants as killed, survived, non-compiling or infrastructure-failed.
Only a compiled mutant whose targeted test reports a failure counts as killed.
Anchors must be present and unambiguous; Cargo runs with `--locked`. Replay
nondeterminism uses a deterministic call counter, never the wall clock. Negative
tests prove compilation and infrastructure failures cannot count as kills.

## Remaining supported-state restrictions

The kernel still accepts `setNotes` only. Notes must be absent, null or a
string; `applied` absent, null or an object; journal base/entries must match the
Phase 2 contract; player `roleId` must be absent, null or a string; and effects
must not carry poison, drunk or Pukka death. Any other shape rejects with
`unsupported-state` before mutation. Character abilities, the effect engine,
production WASM loading and the cutover remain out of scope.

## Boundaries

`setNotes` is the only registered spec. Unsupported commands, unsupported
states and unsupported effects fail closed. The TypeScript engine, `pg.game.v4`,
the 15 rulesets, 172 rules, 72 roles, 47 command discriminants, 108 legacy error
codes and the engine-boundary contract are untouched. Production never loads
WASM.
