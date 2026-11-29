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

`ExecutionContext` carries the supplied id, canonical timestamp, seed and a
Mulberry32 generator. `execution_seed` mixes the id, fingerprint and canonical
state hash. The PRNG matches the TypeScript sequence byte for byte. Legacy
FNV-1a hashing operates on UTF-16 code units, not UTF-8 bytes.

## Canonical state

`canonical_state_json` removes only documented volatile fields
(`storageError`, `revision`, `updatedAt`, `createdAt`, `applied`, `journal`,
`migratedFrom`, `log`, `corrections`) and applies the legacy key order. Domain
semantic comparisons use it; storage still keeps every field.

## Versioned dispatch

`dispatch(version, operation, ...)` rejects a version other than
`grimoria_wire::WIRE_VERSION` with the contract-violation failure. Native tests
and WASM exports pass the pinned version explicitly, so a future protocol bump
cannot silently reuse the old operation semantics.

## Mutation probes

`scripts/rust-kernel-mutation.ts` copies the workspace into a temporary
directory and applies six source mutations: a wrong fingerprint, mutation on
rejection, bypassed idempotency, a corrupted journal type, a timestamp injected
during replay and a wrong event type. Each targeted native test must fail. The
script fails when a mutation stays green.

## Boundaries

`setNotes` is the only registered spec. Unsupported commands, unsupported
states and unsupported effects fail closed. The TypeScript engine, `pg.game.v4`,
the 15 rulesets, 172 rules, 72 roles, 47 command discriminants, 108 legacy error
codes and the engine-boundary contract are untouched. Production never loads
WASM.
