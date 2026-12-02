# ADR 0008: Edition-neutral script and character architecture

- Status: Proposed
- Date: 2026-12-02
- Issue: [#535](https://github.com/hose1021/grimoria/issues/535),
  [#481](https://github.com/hose1021/grimoria/issues/481)
- Extends: [ADR 0006](0006-rust-wasm-engine.md)

## Context

The TypeScript engine already models scripts as data: a `Script` names role ids,
a catalog supplies teams and capabilities, official jinxes live in a versioned
snapshot, and `scriptCompatibility` classifies a pool as verified, manual-only or
unsupported. The Rust engine is Trouble Brewing only: `tb/roles.rs` holds a
static table, `tb/setup.rs` validates against the TB pool, `tb/night.rs` builds the
TB queue, and `tb/commands.rs` registers TB commands. Adding an edition currently
means editing those shared modules.

Epic #535 must migrate Bad Moon Rising and Sects & Violets, and issue #481 adds a
24-character mixed script plus ten carousel characters and official jinxes. The
engine must accept an arbitrary roster of supported characters from any edition,
and a new script must not require engine, adapter or UI changes.

## Decision

1. **One global character registry with stable ids.** Every character is a module
   that declares a `CharacterDefinition`: stable id, team, edition, ability text
   key, first/other-night positions, setup capability, capability list, pinned
   source oldid and support level. The registry is built from the modules at
   compile time. There is no dynamic plugin loading and no second catalog.
2. **Scripts are data.** A `ScriptDefinition` holds id, name, role ids, source,
   author, manual-only flag and the ruleset revision it was certified against.
   Official script JSON is imported through a canonical parser that dedupes,
   preserves order and rejects unknown editions only when they cannot map. The
   engine stores role ids, never an edition switch.
3. **Setup, night order, effects and win are edition-neutral.** Composition
   comes from the standard player-count table; per-character setup capabilities
   apply modifiers. The night order is the sorted union of the characters'
   declared positions. Effects, events and win conditions are shared; a
   character supplies data or a capability handler, not an edition branch.
4. **Capabilities are typed and classified.** A capability is one of the shared
   kinds (setup, night-step, information, death-trigger, day-action, execution,
   nomination, vote, win, transformation, effect). Every character capability
   carries a classification: `automatic`, `manual-only` or `unsupported`, with a
   reason and pinned evidence. The kernel dispatches by capability kind.
5. **Jinxes are a centralized, versioned registry.** `docs/official/jinxes.json`
   is the snapshot; its committed date is the evidence revision. A static table
   names each pair, its behavior status and its asserting test. A pair without a
   registered behavior is `unsupported`; an imported script that contains it is
   manual-only until the behavior is implemented. The table is checked against
   the snapshot; drift fails the gate.
6. **Compatibility is computed, not assumed.** `script_compatibility(roles)`
   returns the weakest level across roles and pairs, the automatic flag, counts,
   unknown ids and the applicable jinxes. Automatic play is refused for a script
   with any unsupported role or interaction; manual-only is explicit.
7. **History is versioned and replayable.** The saved game records the script
   definition and ruleset revision it was played under. Role ids are stable;
   data tables are append-only and pinned by oldid and snapshot date. Replay
   reads the recorded definition, so a later table update cannot rewrite an old
   game. `pg.game.v4` and the journal shape stay unchanged.
8. **Localization and UI derive from the registry.** The engine returns stable
   codes and capability metadata; human text stays in the locale files keyed by
   character and capability id. The UI renders roles, night order, setup options
   and jinx notes from the registry and the script definition.

## Why not a rules interpreter

A data-driven script layer is necessary; a general-purpose rules language or
dynamic executable plugins are not. The ten Al vs Al characters and every
existing character map to the shared capability kinds plus a small set of new
shared mechanics (transformation, madness, host judgment). Encoding abilities as
a scripting language would add a second execution model, an eval surface and a
compatibility burden without evidence that the capability kinds are
insufficient. New mechanics get a dedicated capability kind and an ADR; they do
not get an interpreter.

## Al vs Al stress test (issue #481)

The reference script (AL VS AL 2.3, 24 characters) mixes TB, BMR and S&V
characters: librarian, investigator, chef, empath, dreamer, savant, seamstress,
sweetheart, barber, recluse, drunk, poisoner, spy, baron. It exercises the target
architecture:

- Setup: Bounty Hunter (1 Townsfolk is evil), Balloonist (+0/+1 Outsider),
  Marionette (neighbours the Demon and believes it is good) are setup
  capabilities with placement and hidden identity.
- Night: Al-Hadikhia's three public live/die choices are a step capability plus
  the shared death pipeline; Banshee is a death trigger plus nomination/vote
  limits; Harpy is madness plus a conditional death.
- Day and win: Alsaahir is a day-action win; Fisherman and General are host
  judgment/information; Plague Doctor grants a Minion ability, which is a
  manual-only capability assigned by the Storyteller.
- Jinxes: every official pair is checked by the versioned registry; a pair
  without behavior keeps the script manual-only.

None of these requires an edition-specific engine or a second coordinator. The
ten characters stay out of Epic #535 and land in a follow-up epic; the
architecture accepts them as modules and definitions, with `manual-only` until
each capability is verified.

## Acceptance criterion

Adding a script composed only of supported characters and supported interactions
requires only a script definition (no Rust, WASM adapter or React change).
Adding a character requires its module, metadata, localization, pinned evidence
and tests; shared engine changes are limited to genuinely new mechanics. This is
proven by a gate that imports a new mixed script definition and runs it
automatically through the existing engine.

## Consequences

- `tb/` becomes a thin edition table over the registry; the kernel extracts
  generic step, death, day, effect and information paths.
- The registry, scripts, jinxes and compatibility verdicts become versioned,
  testable data with pinned sources.
- Phases 6-9 follow this structure; the ten Al vs Al characters are a separate
  follow-up epic after the Rust/WASM migration.
