# ADR 0007: Sandbox scripts are data for manual play

- Status: Accepted
- Date: 2026-12-12
- Extends: [ADR 0003](0003-script-agnostic-engine.md)

## Context

ADR 0003 treats a script as a character set and gives every character one of
three statuses: implemented, known-unsupported or unknown. It rejects unknown
ids and keeps Travellers, Fabled and Loric out of scope. A Storyteller who wants
to run a community script such as Lunar Eclipse cannot import it, because most
of its characters are outside the implemented 72.

The official catalog already ships all 181 published characters with name, team
and ability. A community script also uses characters that no catalog contains.
Neither case can become an engine role: the engine has no behavior module, no
pinned rule id and no asserting test for them.

## Decision

### 1. Custom characters are data, not roles

`Script.characters` is an optional map of character definitions inside the
save. Each definition carries `id`, `name`, `team` (`townsfolk`, `outsider`,
`minion`, `demon` or `fabled`) and `ability`, with optional night positions and
reminders. Official scripts omit the field. No storage key or schema version
changes.

The definitions are resolved by pure helpers that take the script:
`scriptRoleLabel`, `scriptRoleTeam`, `scriptCharacterRole` and
`scriptHasCharacters`. The global `roleTeam` and `roleLabel` remain the engine's
catalog for implemented roles.

### 2. Import rules

`parseScript` keeps its behavior for the implemented 72. In addition:

- an official character outside the 72 is accepted; its name, team and ability
  are copied from the locale catalog into `Script.characters`;
- an id the catalog does not know is accepted only with a full definition
  (`name`, `ability` and a valid team); an incomplete definition keeps the
  existing `unknown` failure and names the id;
- a Traveller stays in `Script.travellers` and never enters the bag;
- a Fabled is accepted in `Script.characters`, never enters the bag and never
  enters the roster;
- a definition cannot shadow an implemented character, and an official edition
  (`tb`, `bmr`, `snv`) never carries definitions: the bag write, the state
  loader and the import refuse both;
- a duplicate id, an unknown team (including Loric) or a roster under five
  playable characters is refused with a reason.

### 3. A script with definitions is manual-only

Any script with a non-empty `characters` map sets `manualOnly: true` and
`edition: "custom"`. It gets no support level, no entry in `role-ids.ts` or
`docs/rules-matrix.md`, and no automatic queue, ability or win check. The
Storyteller resolves deaths, corrections, votes, notes and the winner. The
`/bag` screen keeps the host's picks when the player count changes and builds
the bag by hand; team counters read the script definitions.

### 4. Validation and persistence

`validateState`, the command invariants and the manual corrections accept a
player role that the script declares, and a shown role that the script's roster
contains. Export writes the whole state, so the definitions travel with the
game and import restores them. A character definition cannot enter an official
script: an official edition has no `characters` field, and its roster check
stays the official roster.

## Invariants

1. A character definition is never an engine role and never claims a support
   level.
2. A script with definitions is manual-only; the engine builds no queue and
   checks no win.
3. Official scripts, their rosters and their support levels are unchanged.
4. A player's real role and shown role stay inside `script.roles`.
5. No storage key or schema version changes; older saves load without the
   optional field.

## Non-goals

- Shipping the homebrew character texts as product content.
- Automating any custom ability.
- Supporting Loric characters.
- A second night engine, journal or state store.

## Verification

- `node --test src/core/model/sandbox.test.ts` — SYS-SANDBOX-01 to -10: the
  Lunar Eclipse names-only import, the accept/reject table, duplicates,
  Travellers and Fabled, a deal to 7 and 10 players, export/import round-trip,
  the shown-role membership, an official script that carries definitions, the
  forced manual-only switch, an empty night queue and the official regression.
- `node --test src/core/model/scripts.test.ts src/core/engine/setup.test.ts` —
  the existing parser and setup contracts.
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run verify`.
