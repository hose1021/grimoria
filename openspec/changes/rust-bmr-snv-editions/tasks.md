# Tasks

Issue: #535

## 0. Script architecture (ADR 0008)

- [ ] 0.1 Global character registry with stable ids, capability metadata and support levels.
- [ ] 0.2 Data-driven script definitions and canonical official-JSON import.
- [ ] 0.3 Typed capabilities with automatic, manual-only and unsupported classification.
- [ ] 0.4 Centralized versioned Jinx registry checked against `docs/official/jinxes.json`.
- [ ] 0.5 Computed script compatibility verdict and automatic-play gate.
- [ ] 0.6 Definition-only acceptance test for a new mixed script.
- [ ] 0.7 Record the script definition and ruleset revision in the saved game; replay from it.
- [ ] 0.8 Registry-driven localization and UI metadata.

## 1. Kernel gates

- [ ] 1.1 K0: add `kernel/roles.rs` with edition-neutral identity, team and registration; keep the TB table.
- [ ] 1.2 K0: add `kernel/setup.rs` composition and seat order over an edition table.
- [ ] 1.3 K0: accept `bmr` and `snv` in start, deal and import; reject unknown editions.
- [ ] 1.4 K1: extract the generic step engine from `tb/night.rs` into `kernel/steps.rs`; TB tests unchanged.
- [ ] 1.5 K2: add `survives-execution`, `pukka-death`, `madness`, `witch`, retention and permanent impairment effects.
- [ ] 1.6 K2: add the registered-dead player field and edition-neutral registration.
- [ ] 1.7 K2: remove the `deferred_effect_semantics` placeholders; lifecycle and invariants keep accepting the new records.
- [ ] 1.8 K3: edition-neutral death pipeline with protection order, bypass, multi-kill, resurrection and attack source.
- [ ] 1.9 K4: shape-driven information engine with the Vortox/impaired host gate.
- [ ] 1.10 K5: day and win pipeline: execution survival, Mastermind, Pacifist, Minstrel, Witch, madness review, Vortox, Evil Twin, Klutz.
- [ ] 1.11 K6: transformation module: replace/swap, alignment, borrowed ability, permanent poison, Demon count, current-night requeue.
- [ ] 1.12 K7: edition commands, events, conformance fixtures and differential scripts.
- [ ] 1.13 K7: mutation probes for the new death, effect, transformation and win paths.

## 2. Bad Moon Rising

- [ ] 2.1 Role table with the 25 characters, teams, setup effects and night positions (r2871).
- [ ] 2.2 Setup: Godfather ±1 Outsider, Lunatic mask and bluffs.
- [ ] 2.3 Night: Chambermaid, Courtier, Exorcist, Gambler, Innkeeper, Professor, Sailor, Tea Lady, Assassin, Devil's Advocate, Godfather, Po, Pukka, Shabaloth, Zombuul.
- [ ] 2.4 Death: Fool, Grandmother, Moonchild, Tinker, Zombuul registered-dead, Shabaloth resurrection.
- [ ] 2.5 Day: Gossip, Minstrel, Pacifist, Mastermind, Goon.
- [ ] 2.6 Information: Chambermaid wake counts, Grandmother character, Godfather Outsider list, Lunatic choice report.
- [ ] 2.7 Tests: per-role official-source tests and the BMR differential corpus.

## 3. Sects & Violets

- [ ] 3.1 Role table with the 25 characters, teams, setup effects and night positions (r3127).
- [ ] 3.2 Setup: Fang Gu +1 Outsider, Vigormortis -1 Outsider, Evil Twin pair.
- [ ] 3.3 Night: Artist, Dreamer, Flowergirl, Juggler, Oracle, Seamstress, Town Crier, Sage, Snake Charmer, Witch, Cerenovus, Pit-Hag, Fang Gu, No Dashii, Vigormortis, Vortox.
- [ ] 3.4 Death: Sweetheart, Klutz, Sage, Evil Twin win, Barber swap.
- [ ] 3.5 Day: Savant, Mutant madness, Cerenovus madness, Witch nomination, Vortox no-execution win.
- [ ] 3.6 Information: Clockmaker, Dreamer, Flowergirl, Juggler, Mathematician, Oracle, Sage, Seamstress, Town Crier.
- [ ] 3.7 Transformation: Pit-Hag, Barber, Snake Charmer, Philosopher, Fang Gu.
- [ ] 3.8 Tests: per-role official-source tests and the S&V differential corpus.

## 4. Verification

- [ ] 4.1 Fixtures for setup, night, death, transformation, win and replay.
- [ ] 4.2 Differential games (seeded) with structural, canonical and wire parity.
- [ ] 4.3 Handle replay, undo and journal compatibility for both editions.
- [ ] 4.4 Register rows for every shared gate and role group.
