# Simulator and independent oracle expansion (#822)

## Goal

Expand the seeded simulator and independent rule oracle across TB, BMR, S&V, AL VS AL, certified mixed scripts, carousel characters, Storyteller-choice paths and high-risk interactions; prove wrong expected values fail with a seed and replay line; record measured coverage and performance for the simulator/oracle release gate. Per the owner directive, the 2,000 fixed-seed all-script run is the documented coverage evidence and no 100,000-seed run is planned or pending.

## What changed

- `scripts/simulate.ts`
  - `--script tb|bmr|snv|alvsal|mixed|all`; `all` cycles the five scenarios over one fixed seed range.
  - AL VS AL draws legal bags from the full 24-role pool; mixed draws certified pools (`scriptSupport != unsupported`) that include carousel and Storyteller-choice roles.
  - Setup choices cover Bounty Hunter's evil Townsfolk, Marionette mask and Demon adjacency, and Balloonist shift. Carousel night/day paths include Al-Hadikhia live/die choices, Harpy madness kill/none, Alsaahir guesses, Fisherman advice, General alignment and Balloonist shown seats.
  - Storyteller-choice handling covers `player`, `alignment` and Vortox-falsified `zero` one-of-two pairs. Day actions pass their actor ids.
  - Failure artifacts include `seed`, `script`, `replay`, `state` and `journal`; oracle discrepancies write the same replay/state artifact and print the seed and replay line.
  - `--wrong-expected <RULE_ID>` is the committed negative-control switch: it inverts one rule's expectation so the oracle path proves it fails with a seed and replay line.
  - `--coverage-out <path>` writes the machine-readable coverage report: scenarios, rules, roles, interactions, choices, commands, invariants, draws, environment and seed range.
- `scripts/simulate.test.ts`
  - Negative-control tests for single-worker and parallel workers (`TB-CHEF-01`, seed 3007), the Town Crier nomination-time regression (seed 100065 with a `SNV-TOWNCRIER-01` wrong-expected control), AL VS AL/mixed carousel and Storyteller-choice coverage, source-independence over the oracle section, and coverage-artifact reporting. The registry test asserts the complete 49-rule oracle ID set (including `CAR-*` and dynamic Washerwoman/Librarian/Investigator IDs), checks each rule is registered with a pinned revision or app contract and asserting test, and checks that the committed coverage artifact exercises every listed rule.

## Scenario and generation corrections (#1000)

The historical #822 run below remains the original five-scenario artifact; its reproduction now uses `--script legacy-all --generation presets`. The default generation now draws actual legal bags from the complete standard TB/BMR/S&V pools across 5–15 players. Catfishing uses its bundled pool; Chatastrophe and Comrade Demon use explicitly identified curated legal Fabled recipes, including Sentinel and a consenting adjacent Revolutionary pair. The latter exercises Lil' Monsta tokens separately from initial player roles. AL VS AL and certified mixed retain their previous legal-pool generation.

`--script all` now cycles all eight actual modes (the seven bundled scenarios and certified mixed), and requires at least eight games. `--generation presets` preserves the earlier standard seeded generator; `--script legacy-all` retains the original five-mode sequence. Output names generation and exact ruleset/commit, including per-script initial character counts and missing roles. Curated recipes and a finite run do not claim exhaustive gameplay coverage. Unknown or malformed CLI arguments and parallel journal printing are rejected; internal worker flags require a genuine IPC-connected child, so a public invocation cannot bypass aggregation. An unvisited or ineffective negative control exits nonzero instead of giving a false pass.

## Independent oracle

The oracle lives between `/** Independent rule checks` and `/** Apply one command`. It does not call `isImpaired`, `characterChoices`, `infoForStep` or `protectionFor`; the static test enforces that boundary. Expected outcomes come from pinned rule text plus recorded state facts. Registrations, Vortox and possible Spy/Recluse changes are skipped where the pinned text cannot decide a single answer. Host-choice rules check only legal option domains or recorded facts.

Rule IDs checked by the oracle (49 exercised in the committed sample, each registered in `rules/roles/*.json` or `rules/shared.json` with its pinned revision or app contract and asserting test). Pinned sources include Chef r3193, Empath r3197, Fortune Teller r3200, Undertaker r3202, Ravenkeeper r3258, Spy r3269, Recluse r3229, Soldier r3260, Saint r3270, Slayer r3259, Virgin r3211, Baron r3268, Gambler r3304, Professor r3298, Al-Hadikhia r3492, Alsaahir r3386, Balloonist r3392, Banshee r3395, Bounty Hunter r3396, Fisherman r3414, General r3417, Harpy r3471, Marionette r3474, Plague Doctor r3455, Artist r3348, Juggler r3347, Oracle r3358, Savant r3356, Seamstress r3354, Sweetheart r3338, Town Crier r3360, Vortox r3316, with system rules pinned as `app contract`; the registry test verifies each row's revision and asserting tests:

- BMR: `BMR-GAMBLER-01`, `BMR-PROFESSOR-01`
- Carousel: `CAR-ALHADIKHIA-01`, `CAR-ALHADIKHIA-02`, `CAR-ALSAAHIR-01`, `CAR-BALLOONIST-01`, `CAR-BANSHEE-01`, `CAR-BOUNTYHUNTER-01`, `CAR-BOUNTYHUNTER-02`, `CAR-BOUNTYHUNTER-03`, `CAR-FISHERMAN-01`, `CAR-GENERAL-01`, `CAR-HARPY-01`, `CAR-MARIONETTE-01`, `CAR-PLAGUEDOCTOR-01`
- S&V: `SNV-ARTIST-01`, `SNV-JUGGLER-01`, `SNV-ORACLE-01`, `SNV-SAVANT-01`, `SNV-SEAMSTRESS-01`, `SNV-SWEETHEART-01`, `SNV-TOWNCRIER-01`, `SNV-VORTOX-02`, `SNV-VORTOX-03`
- System: `SYS-PRIVACY-01`, `SYS-SETUP-03`, `SYS-SETUP-05`, `SYS-STATE-03`, `SYS-VOTES-02`, `SYS-VOTES-03`
- TB: `TB-BARON-01`, `TB-CHEF-01`, `TB-DRUNK-01`, `TB-EMPATH-01`, `TB-FORTUNETELLER-01`, `TB-IMP-01`, `TB-INVESTIGATOR-01`, `TB-LIBRARIAN-01`, `TB-MONK-01`, `TB-POISONER-01`, `TB-RAVENKEEPER-01`, `TB-RECLUSE-01`, `TB-SAINT-01`, `TB-SLAYER-01`, `TB-SOLDIER-01`, `TB-SPY-01`, `TB-UNDERTAKER-01`, `TB-VIRGIN-01`, `TB-WASHERWOMAN-01`

## RED evidence

Pre-fix baseline (`d95ec8f8`) recorded before the RED commit:

```text
$ node scripts/simulate.ts --games 1 --seed 1 --script alvsal --workers 1
...
games=1 seed=1 script=tb workers=1 ...
```

The AL VS AL selector was ignored and fell back to TB.

```text
$ node scripts/simulate.ts --games 20 --seed 1 --script mixed --workers 1
oracle: checked=30 byRule={"BMR-GAMBLER-01":3,"TB-FORTUNETELLER-01":21,"TB-RECLUSE-01":2,"TB-SPY-01":2,"TB-UNDERTAKER-01":2} discrepancies=0
```

Mixed play had no carousel or Storyteller-choice coverage.

RED commit `f0a19f443d` added the negative-control, carousel/Storyteller-choice, independence, CLI and coverage-artifact tests before the implementation. `node --test scripts/simulate.test.ts` failed with six failures: oracle table below 25 IDs, missing CLI fields/selectors, wrong-expected run exited 0, AL VS AL checked zero `CAR-*` rules, the oracle section called `isImpaired(`, and `--coverage-out` produced no file.

## GREEN evidence

```text
$ node scripts/simulate.ts --games 1 --seed 3007 --script tb --workers 1 --wrong-expected TB-CHEF-01
...
oracle: checked=39 byRule={...} discrepancies=1
  FINDING TB-CHEF-01 seed=3007 game=1 script=tb replay: node scripts/simulate.ts --games 1 --seed 3007 --script tb --workers 1 :: chef expected 0 pairs, recorded 0
...
EXIT:1
```

The deliberately wrong expectation fails with seed `3007` and its replay line. The same seed without `--wrong-expected` reports `discrepancies=0`. The negative control is forwarded to worker children, so `--games 4 --seed 3007 --script tb --workers 2 --wrong-expected TB-CHEF-01` also exits non-zero and reports `FINDING TB-CHEF-01 seed=3007`.

The Juggler oracle now checks the night answer against the recorded correct count at the `completeNightStep` juggler step (skipping Vortox, impaired, and Spy/Recluse registration cases), and day guesses draw roles from the current script roles. Protection-effect skips are narrowed to active `protected` effects on the relevant targets, with Sailor included among protection roles. The Town Crier oracle reads each nomination's recorded `minionNomination` fact instead of the nominator's current role, so a Minion swapped by the Barber after nominating keeps the true answer; seed 100065 replays with 0 discrepancies and `--wrong-expected SNV-TOWNCRIER-01` still fails with `FINDING SNV-TOWNCRIER-01 seed=100065`.

```text
$ node --test scripts/simulate.test.ts
ℹ tests 13
ℹ pass 13
ℹ fail 0
```

## Coverage run and performance

Recorded environment: Windows `win32 x64`, Node `v26.13.0`, 20 logical CPUs, 16 workers.

```text
$ node scripts/simulate.ts --games 2000 --seed 100000 --script all --workers 16 --collect-failures --coverage-out docs/audits/simulator-oracle-822-coverage.json
...
oracle: checked=48375 ... discrepancies=0
invariants: validateState=137566 rejection=2000 revision=137566 privacy=137566 projection=1526307 replay=1987 roundTrip=1987 undo=1987
games=2000 seed=100000 script=all workers=16 elapsedMs=154068 perGameMs=77
coverage: scripts={"alvsal":400,"bmr":400,"mixed":400,"snv":400,"tb":400} roles=82 ...
```

- Fixed seed range: `100000..101999`.
- Scenarios: 400 games each for TB, BMR, S&V, AL VS AL and certified mixed.
- Implementation HEAD: `6a9e48b9661a770dbcf2e95fa01481d87b9cdf94`; the artifact `commitSha` records that clean implementation HEAD. Behavioral coverage in the artifact: 49 rule IDs and 48,375 oracle checks; 82 roles (including 50 `SNV-JUGGLER-01` checks); 13 interaction pairs encountered (`alhadikhia+scarletwoman`, `balloonist+marionette`, `banshee+vortox`, `baron+plaguedoctor`, `chambermaid+mathematician`, `drunk+mathematician`, `fanggu+scarletwoman`, `goon+pithag`, `lunatic+mathematician`, `marionette+plaguedoctor`, `mastermind+vigormortis`, `plaguedoctor+spy`, `recluse+sage`); choice coverage includes alignment 526, character 99, number 1069, one-of-two 183, player 797, player-pair 27, role-pair 1287, yes-no 447, Al-Hadikhia live-choices 685, Harpy kill 122, Harpy none 118, redirect 66 and execution 225.
- Failures: `0`. Oracle discrepancies: `0`. Draws: `13` (`draw:no-progress` 12 seeds; `draw:no-legal-step:chambermaid` seed 101576, where no legal pair of other living players exists). These are classified draws, not unreported failures.
- Artifact: `docs/audits/simulator-oracle-822-coverage.json`.

Measured throughput is `77 ms` wall-clock per game at 16 workers (`154068 ms / 2000`).

Owner directive: do not run 100,000 simulations. The 2,000 fixed-seed all-script coverage run above is the documented evidence for #822; no 100,000-seed run is required, planned or pending.

## Checks

- `node --test scripts/simulate.test.ts` - pass (13/13)
- `npm test` - pass (2181 tests)
- `npm run typecheck` - pass
- `npm run lint` - pass (in `npm run verify`)
- `npm run format:check` - pass
- `npm run verify` - pass (includes full unit tests, gate tests, simulator tests, verification gates and findings gate)
- Owner-directed coverage run: 2,000 fixed-seed games committed in `docs/audits/simulator-oracle-822-coverage.json` (no 100,000-seed run planned or pending)
