# ADR 0011: Manual-only Travellers and Fabled roster

- Status: Accepted
- Date: 2026-12-25
- Extends: [ADR 0007](0007-manual-sandbox-scripts.md)

## Context

The pinned ruleset defines the Traveller and Fabled types and the exile rule
(Glossary r3403, Setup r1361), but the 18 Traveller and 14 Fabled character
pages are not pinned. Their printed abilities therefore cannot be claimed as
automated engine support. A game still needs to track late-arriving
Travellers, exiles and publicly chosen Fabled.

## Decision

- A Traveller is a normal `Player` in `state.players` and `state.order`, added
  during the night or day with an official Traveller role, a Storyteller-chosen
  alignment and an optional name. The bag (`setup.count`, `setup.roles`) keeps
  only the base composition.
- `exileTraveller` kills a living Traveller during the day with cause
  `exile`. It never records an execution or a vote, allows multiple different Travellers to be exiled per day; each may be called only once (Travellers r3691),
  bypasses protections and checks the win conditions after death. Failed attempts and survived exiles are recorded separately.
- The base two-alive and Scarlet Woman counts exclude Travellers; the Mayor
  count and execution threshold include them. The Minstrel excludes Travellers
  and the Dreamer cannot choose one.
- Selected Fabled live in `setup.fabled`. `bagUpdate` validates them against
  the official Fabled ids and the script's own definitions; they never enter
  `order` or the bag. Selecting Sentinel enables the host composition choice.
- No storage key or schema version changes. The optional `setup.fabled` field
  and Traveller players stay inside `pg.game.v4` and older saves load as
  before.
- Individual Traveller and Fabled abilities stay Storyteller-resolved and are
  not added to the 92-role support table.

## Invariants

1. A Traveller role is never a bag role and never changes `setup.roles`.
2. An exile is never an execution, a nomination or a vote.
3. A Fabled character is never a seat or a player.
4. The manual roster claims no automated ability support.

## Verification

- `node --test src/core/engine/travellers.test.ts`.
- `node --test src/core/engine/lifecycle.test.ts src/core/engine/setup.test.ts`.
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run completion`.
