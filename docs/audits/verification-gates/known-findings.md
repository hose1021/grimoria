# Known findings register

The findings gate is the defect register: it fails while any recorded finding is
open, and it passes when the register is empty. On the integrated `dev` tree the
register has no open finding, so `node scripts/verification/gates.ts
--scope=findings` passes with `VERIFICATION_BASE_REF` set to the PR base.

Run it locally against the PR base:

```sh
VERIFICATION_BASE_REF=origin/dev node scripts/verification/gates.ts --scope=all
```

## How a finding is recorded

A finding is one of:

- a UI contract in `ui-contracts.json` whose `status` is not `COMPLIANT`, or
  whose evidence is `STATIC_VERIFIED`, `UNREACHABLE` or `OUT_OF_SCOPE`;
- an engine rule in the traceability data whose level is
  `implemented-unverified` or `unsupported`;
- a legal command with no UI caller (`command-scope.json` `missing`);
- a failing regression test in `scripts/verification/findings.test.ts`;
- a removed test without an entry in `removed-tests.json`, or a removed atomic
  mapping without an entry in `removed-verification.json`.

A regression test starts as a failing source or behaviour assertion, names its
issue, and becomes behavioural before it can stand as evidence. While it is red
it keeps the findings gate red. That gate is a separate mechanism from
`scripts/check-acceptance.ts`: the acceptance check proves each `verified` rule
by the TAP entry for its cited **test name**, not by the cited file's exit
status. A cited test name that fails or did not run still fails; an uncited red
case in `scripts/verification/findings.test.ts` does not break another rule's
citation. A fixed row is moved to the fixed state and the test becomes a
contract; the finding is then deleted from the register rather than skipped.

## History

The 2026-11-0x audit recorded eighteen regression tests and twenty-two
uncovered UI contracts. The fixes, by issue, are:

| Issue | Change | Evidence |
|---|---|---|
| #313 | A registered-dead Zombuul cannot nominate and its first vote spends the token | `snv.test.ts`, `engine.test.ts` |
| #314 | A character created mid-game starts knowing at that point | `snv.test.ts` |
| #315 | The Drunk may attempt the believed Slayer shot | `engine.test.ts` |
| #316 | A repeated seat is refused in every multi-target step | `bmr.test.ts`, `snv.test.ts` |
| #317 | The Pacifist survival control comes from `survivalProjection` | `table.test.ts`, browser `pacifist-survival` |
| #318 | A mandatory living step cannot be skipped; the Po no-one is a decision | `engine.test.ts`, browser `mandatory-skip` |
| #319 | The Klutz death choice has a day control | browser `klutz-day` |
| #320 | A borrowed day ability acts; a Drunk's shown one does not | `snv.test.ts`, `helpers.test.ts` |
| #321 | An impaired card opens for a chosen given answer | `helpers.test.ts` |
| #322 | A day or phase change clears the execution drafts | `helpers.test.ts`, browser `day-reset` |
| #324 | `/secrets` ticks and options agree with `secretsErrors` | `secrets-contract.test.ts`, browser `secrets-checks` |
| #325 | The correction dialog changes the shown role and deactivates an effect | browser `corrections` |
| #326 | The role catalogs keep their mechanical terms | `role-catalog.test.ts` |
| #327 | The dead-execution requirement matches States r1039 | `engine.test.ts` executes a dead player without a second death |
| #328 | A mid-game seat reorder is refused and the seat screen locks | `lifecycle.test.ts`, browser `seat-lock` |
| #330 | The notes field commits after a pause, not per keystroke | browser `notes-debounce` |
| #331 | A drunk and poisoned seat shows both states; duplicate projections are deleted | `table.test.ts`, `read-models.test.ts` |

## Counting

The traceability artifacts (`traceability.json`, `uncovered.json`,
`ui-contract-test-matrix.md`) are generated from `ui-contracts.json`,
`official-rules.json`, the rule dossiers and the test manifest. Regenerate and
check them with:

```sh
node scripts/verification/test-index.ts
node scripts/verification/build-trace.ts
node scripts/verification/build-uncovered.ts
node scripts/verification/render-matrix.ts
```

The verified scope is an integrity gate: it checks the trace and the cited
tests, not the absence of defects. The findings scope adds the register and the
regression suite, and it is the release gate.

## Carried items and historical dispositions

The OpenSpec retirement moved the remaining work here; the linked GitHub issues
and this disposition record are the source of truth. Closed historical issues
below are not open requirements.
- **#573 (historical, resolved)** — the picker and its browser case shipped:
  `nominatorChoices` excludes a registered-dead player, `table.test.ts` "a
  registered-dead Zombuul is not offered as a nominator" and browser
  `zombuul-vote` cover it. DECISIONS.md 2026-12-06 records the owner decision on
  the Zombuul death threshold: keep the physically living count for the
  execution threshold while the Zombuul registers dead for nomination and votes.
  `BMR-ZOMBUUL-02` is verified with Zombuul r3263; no open item remains.
- **#574 (historical, closed 2026-12-14)** — script-agnostic composition
  shipped: a certified mixed supported pool composes its editions into one
  official night order and runs automatically, while an uncertified pool keeps
  the explicit manual-only fallback. The 82 implemented characters include the
  ten carousel roles, and the bundled AL VS AL 2.3 scenario runs automatically
  as a host-choice scenario (16 verified / 8 requires-storyteller-choice roles,
  14 host-choice rows); the 18 registered jinx pairs are 9 verified / 4
  requires-storyteller-choice / 5 unsupported. Travellers, Fabled and Loric
  remain outside the engine. Evidence: `src/core/engine/mixed.test.ts` "a
  certified mixed script composes one official queue across TB, BMR and S&V
  (MIXED-QUEUE-01)", `scripts/scenarios/alvsal-7-mixed.ts` and
  `docs/audits/al-vs-al-readiness.md`. The accepted v1.0.0 support level for AL
  VS AL remains owner question 1 in #825; this record does not claim owner
  acceptance.
- **#574 (historical, resolved)** — Artist and Savant now use the `day-action`
  capability input/rejection shape (`docs/role-ownership.md` lists both as
  `capability:day-action`); the madness review remains with the Cerenovus.
- **#665 / #574 (historical, resolved)** — Courtier r3299 How to Run: "In
  other editions, there can be multiple copies of the same character in play.
  The Courtier only makes one of them drunk." The earlier divergence is closed:
  `validateState` now refuses a living duplicate character and a duplicate
  setup role, and `importGame` rejects both (`src/core/model/state.test.ts` "an
  imported save cannot hold two copies of one character"). The Courtier
  completion therefore never sees two legal live copies, and the findings gate
  passes. `SYS-EFFECTS-03` now cites the effect-lifetime tests in
  `src/core/engine/commands.test.ts` rather than the F-010 display finding.
- **#665 / #574 (historical scope boundary)** — Minstrel r3295 Summary: "all
  other players (except Travellers) are drunk". The exclusion has no reachable
  state: no Traveller is supported (`isSupportedRole("scapegoat")` is false,
  `roleTeam("scapegoat")` is null), no script lists one, and
  `setup-commands.ts` rejects the traveller team, so a Traveller can never hold
  a seat for the Minstrel to spare. The Minstrel's asserting test "a Minion
  execution makes everyone except the Minstrel drunk" covers only the
  Minstrel's own exemption. Travellers remain outside the v1.0.0 scope (#806),
  so no test is added here because a test would assert a state the engine cannot
  reach.

### Observed flake

- The `saved-custom-bag` browser case timed out once in a full run: the run
  stopped at the bag restore step and the case passed on every focused rerun.
  Treat it as a flake of the check, not of the product. No environmental root
  cause is claimed: the failure was not reproduced, and neither the log nor the
  reruns show the origin. Do not change product code for it until a run shows a
  reproducible failure.

The Russian and Azerbaijani reference datasets are complete alongside English
(#818); the page keys on rule ids, status, timing, pinned source and
interactions, and `scripts/build-reference.test.ts` pins the translation-source
hashes.

### Sects & Violets deferred edges (#663)

Verification only. Each of the five deferred edges from #663 is accounted for
below: one gained new coverage, two are structural scope boundaries with no
reachable composition in this build, one is already covered by a shipped test,
and one needs an owner decision on the record shape. No game behavior changed.

- **#663, Seamstress, mixed-script registration** — Seamstress r3354 compares
  "the same alignment"; the Spy r3269 and Recluse r3229 registrations change what
  an information ability detects. New coverage:
  `src/core/engine/mixed.test.ts` "a mixed-script Seamstress ignores the
  registration of an impaired registrant (SNV-SEAMSTRESS-01, TB-RECLUSE-02)".
  A healthy Recluse registered as evil gives "different"; a poisoned Recluse has
  no ability, so its registration is refused with `error.67` and the answer stays
  "same". The test is new coverage of existing behavior, not a defect fix.
- **#663, Clockmaker + Summoner** — the pinned jinx snapshot records
  `summoner/clockmaker`: "The Summoner registers as the Demon to the Clockmaker."
  The Summoner is a carousel Minion (`docs/official/roles.json`, edition
  `carousel`), outside Trouble Brewing, Bad Moon Rising and Sects & Violets.
  `roleSupport("summoner")` is `known-unsupported`, no role module exists, the
  pool has no seat for it, and `JINX_PAIRS` carries no pair, which is correct.
  No composition in this build reaches the jinx, so there is no behavior to
  assert; the pair becomes testable only when the Summoner exists (#481 closed
  without implementing the Summoner). The
  snapshot reason stays committed and pinned by `src/core/model/support.test.ts`
  "the jinx table is versioned and every applicable pair has a source and a
  reason (SYS-SCRIPTS-08)". Edition-scope boundary, not a defect.
- **#663, Dreamer + Travellers** — Dreamer r3368 says "not yourself or
  Travellers". Grimoria models no Traveller (#806 scope), and the script parser
  collects a Traveller while keeping it out of the pool
  (`src/core/model/scripts.test.ts` "rejects unknown, unsupported and
  traveller-only additions and accepts a mixed pool (SYS-SCRIPTS-02,
  SYS-SCRIPTS-03)"). The printed Traveller exclusion has no target to refuse;
  the self-exclusion is asserted by `src/core/engine/snv.test.ts` "the Dreamer
  cannot choose themself (SNV-DREAMER-01)". No test seats a Traveller; out of
  scope until a future issue seats Travellers.
- **#663, Evil Twin pair before game end** — shipped by #670 and already
  covered: `src/core/engine/evil-twin-choice.test.ts` "the last Demon becoming
  the Evil Twin waits for the host to choose the partner (SNV-EVILTWIN-02)"
  asserts the night stays open, no winner is declared mid-step, the Dawn is
  refused until the pair exists, a living partner blocks the good win, and a dead
  partner lets good win. The same-night introduction is covered by "a newly
  paired Evil Twin queues reciprocal private introductions that night
  (SNV-EVILTWIN-03)". Cited, not duplicated.
- **#663, Klutz late public choice** — the issue's fifth item is Растяпа (the
  Klutz); the Lunatic has no public choice, so there is nothing to record for it.
  Shipped by #672 and covered: "a late Klutz history note records the past choice
  without resolving the ability (SNV-KLUTZ-01)" asserts the note is journaled,
  writes no outcome, leaves `used.klutz` unspent, refuses a duplicate and
  survives replay and export. The open part is the product surface for that
  record beyond `recordKlutzHistory`: a different command shape is an owner
  decision, not an engine gap.


### Capability exceptions carried from #211

- Ten roles keep shared mechanics rather than a role-owned capability: Drunk,
  Fool, Goon, Mastermind, Mayor, Minstrel, Scarlet Woman, Soldier, Tea Lady and
  Virgin.
- Artist and Savant now use the `day-action` capability input and rejection
  shape (`docs/role-ownership.md` lists both as `capability:day-action`).
- The Mutant madness review moves with the Cerenovus, not alone.
- Tracked by closed #574; the ten shared mechanics remain the documented #211
  exceptions.
