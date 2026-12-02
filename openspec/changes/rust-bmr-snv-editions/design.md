# Design

Issue: #535

Pinned sources: Bad Moon Rising roster r2871, Sects & Violets roster r3127,
Setup r1361, Rules Explanation r1310, Glossary r3168, States r1039. Per-character
oldids are recorded in `docs/rules-sources.md` and the role catalog tests. The
TypeScript engine is the compatibility oracle, not proof of official rules.

## Kernel gates

| Gate | Change | Why it gates |
| --- | --- | --- |
| K0 edition registry | Edition-neutral role catalog, teams, composition, first/other night order and setup; `bmr`/`snv` accepted by start/deal/import | Nothing can be dealt or woken before this |
| K1 step engine | Move the generic step completion, target modes, rejection, notes and logs out of `tb/night.rs` into `kernel/steps.rs`; keep thin TB/BMR/S&V adapters | Stops every new role landing in `tb/` |
| K2 effect model | Add `survives-execution`, `pukka-death`, `madness`, `witch`, retention, permanent poison/drunk, on-death semantics; remove the `deferred_effect_semantics` placeholders; edition-neutral registration | BMR protection/Zombuul/Goon; S&V Sweetheart/Witch/Mutant/Cerenovus/Vigormortis |
| K3 death pipeline | First-death replacement, protection order/bypass, multi-kill, resurrection, attack source, death-time impairment, triggers | All BMR death roles; S&V Fang Gu/Barber/Klutz/Sage |
| K4 information | Shape-driven answers and legal options; Vortox/impaired host gate; per-edition information modules | All information roles |
| K5 day and win | Execution survival, Minstrel, Pacifist, Witch, madness review; win order Mastermind, Vortox, Evil Twin, Klutz, existing Saint/Mayor | Day and win roles |
| K6 transformation | Replace/swap, alignment rules, borrowed ability, permanent poison, Demon count, current-night requeue | Pit-Hag, Barber, Snake Charmer, Philosopher, Fang Gu |
| K7 surface | Command, event, fixture and differential surface | Host parity, replay, undo, mutation probes |

Build order: K0, K1, K2 first. Then BMR follows K3 and K5; S&V information
follows K4 and transformation follows K6. Groups 2 and 3 of the role plan run in
parallel after their gates; Fang Gu and Evil Twin need both K3 and K6.

## Script architecture

ADR 0008 fixes the extensibility model. A global character registry holds stable
ids and capability metadata; a script is a definition (id, name, role ids,
source, author, manual-only flag, certified ruleset revision). Setup, night
order, effects, events and win are edition-neutral; the selected script and the
per-character data decide behavior. Capabilities are typed and classified as
automatic, manual-only or unsupported. Official jinxes live in a versioned
registry checked against `docs/official/jinxes.json`; a pair without a
registered behavior keeps the script manual-only. Compatibility is computed from
the weakest role and interaction. Saved games record the script definition and
ruleset revision, so replay is stable.

Acceptance: a new script of supported characters needs only its definition. A
new character needs its module, metadata, localization, pinned evidence and
tests. The Al vs Al script (issue #481, 24 characters plus ten follow-up
characters and official jinxes) is the stress test; it needs no
edition-specific engine or second coordinator.

## Module layout

```
crates/grimoria-domain/src/
  kernel/steps.rs        generic step engine and target modes
  kernel/roles.rs        edition-neutral role identity, team and registration
  kernel/setup.rs        composition and seat order over an edition table
  bmr/{mod,roles,setup,night,information,day}.rs
  snv/{mod,roles,setup,night,information,transformation,day}.rs
```

`tb/` keeps its role table and handlers and calls the kernel. No second pipeline
or state model is introduced; every command goes through `store.dispatch`.

## Decisions

1. **Registered-dead is a state field, not an effect.** Zombuul needs an alive
   game count with dead registration for Tea Lady, Chambermaid and Scarlet
   Woman. A `registeredDead` flag on the player composes with the existing
   registration choices and keeps death checks explicit.
2. **Pukka death is delayed by a `pukka-death` effect with a source.** The
   Exorcist suspension removes pending death; the next night resolves it unless
   protection clears it. No impromptu state outside effects.
3. **Madness is an effect with source, target, character or Outsider condition
   and expiry.** `endDay` is blocked until each review has a reasoned decision;
   the penalty applies at execution and recovery. The Storyteller decides; the
   engine never auto-fills the decision.
4. **Transformation edits the player record and requeues the current night by
   official position.** Alignment stays unless the character's rule changes it
   (Snake Charmer, Fang Gu). Borrowed abilities keep the original role record and
   mark the owner drunk.
5. **Vortox falsifies information through the host-answer gate.** True values
   are not offered; the response carries the legal options plus the reason.
6. **The step engine is shape-driven, not role-branched.** A role supplies the
   step shapes and legal options; the kernel validates, records and rejects.

## Testing

- Per-role tests assert the official source's timing, exceptions and
  Storyteller choices.
- Differential tests run seeded games through the TypeScript oracle and the Rust
  engine and compare structural, canonical and wire bytes.
- Replay, undo and journal tests reuse the Phase 5 handle fixtures; the 18-entry
  legacy journal stays readable.
- Mutation probes cover the new death, effect, transformation and win paths.
- The register gains one row per shared gate and per role group.

## Risks

- The TB extraction (K1) is the largest structural change; it must keep every
  TB test unchanged and its bytes stable.
- Mixed-edition registration and Zombuul compose with the TB Spy/Recluse
  choices; the kernel must not assume TB role ids.
- Transformation can reorder the current night; requeueing must be
  deterministic and replayable.
