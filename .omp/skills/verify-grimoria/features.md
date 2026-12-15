# Grimoria verification features

Maintained recipes for proving Grimoria's user-facing behavior. Read the
baseline and driving conventions, then use the matching feature section. Every
recipe drives the built artifact at `http://127.0.0.1:<dynamic>/pocket/`
through the repository's own harness; nothing here re-implements a check.

## Baseline preconditions

- Run `node .omp/skills/verify-grimoria/verify.ts doctor` and require no `FAIL`.
- Build the artifact with `BASE_PATH=/pocket/`; every level does this itself.
- Set `PG_SCENARIO_WORKERS` (default 3) to bound scenario concurrency.
- State lives in `localStorage` under `pg.game.v4`; a fresh browser context is a
  fresh game, so each case starts clean without a data directory.
- Never drive an instance another run started; each level owns its port.

## Driving conventions

- Prefer the repository's own cases: `PG_BROWSER_CHECK=<name>` runs one entry of
  the `browserCases` registry in `scripts/browser-check.ts`.
- Selectors in the map are the stable handles the app publishes: `data-act`,
  `data-route` (on `document.body`), `data-seat-open`, `data-target`,
  `data-bmr-death`, `data-reveal-*`.
- Navigation inside a running page is a `history.pushState` plus a `popstate`
  event under `/pocket/`; `scripts/scenario-kit.ts` `gotoRoute` shows the shape.
- Treat every command as literal.
- Restore state after a mutation by starting a new context or reloading; never
  hand-edit a save to make a case pass.

## Proof and skip reporting

- Capture the user action and the resulting state, not only the final screen.
- A UI pass is the check's own assertions plus the screenshot the case writes.
- Report an unreachable path with the attempted command and the unmet
  precondition; do not prove it through a different path.
- A skipped case is reported as not run, never as a pass.

## Setup and bag

A Storyteller picks a script, sets the seat count, fills the bag with characters
and deals. The bag editor refuses an illegal composition and explains why; the
deal commits the setup and moves to the private player handoff.

### Sub-features

- `bag-open` reaches `/bag` and shows the composition before the deal.
- `bag-script` selects an official script (Trouble Brewing, Bad Moon Rising,
  Sects & Violets, Alts & Salts) or a custom script via `[data-scenario]`.
- `bag-count` sets the seat count (5-15), which fixes the composition rule.
- `bag-edit` adds and removes role tokens; the status line reports legality.
- `bag-bluffs` picks the Demon and Lunatic bluffs on `/bag`.
- `bag-deal` commits the bag and moves to `/player`.
- `bag-race` keeps two tabs from seeding two different bags.

### How to get to it (user POV)

- Open `/bag` from the home screen or from the app bar.
- Choose a script; the app generates a legal random bag for it. The Recommended
  tab offers presets that apply only when you click `[data-apply]`.
- Switch to the Manual tab to add and remove role tokens.
- Click deal; the app opens the private player handoff at `/player`.

### Driving it with the browser harness

Preconditions: `verify.ts doctor` reports no `FAIL`; a fresh page at `/pocket/`.

- **Open the bag.** Navigate to `/pocket/bag`. The `#bag-composition` element and
  `.bag-status.is-ok` appear once the bag is legal.
- **Manual pool.** Click `[data-tab="manual"]`. Click `[data-act="clear"]` to
  empty the bag composition (roles and bluffs); `.bag-status.is-ok` is replaced
  by `.bag-status.is-bad`. For a custom script, `[data-act="edit-pool"]`
  toggles pool editing instead.
- **Pick a role.** Click `.bag-role[data-role="mayor"]`. The token leaves the
  pool list and appears in `.bag-selected`.
- **Undo.** Click `[data-act="undo"]`. `.bag-selected .bag-token` returns to the
  previous count and `.bag-status.is-ok` returns.
- **Legal deal.** Click `[data-act="deal"]`. The app moves to `/player` and
  `document.body.dataset.route` reads `player`. `[data-act="use"]` belongs to
  the seat screen, not the bag.
- **Two-tab race.** Open two pages at once and let both reach `/bag`. Only one
  bag is seeded; the second tab adopts it instead of overwriting. Covered by
  `PG_BROWSER_CHECK=first-bag-race`.
- **Failed save.** A refused `localStorage.setItem` leaves the previous bag in
  place and `[data-act="undo"]` stays enabled for a retry. Covered by
  `PG_BROWSER_CHECK=bag-edit-races`.
- **Proof.** `node .omp/skills/verify-grimoria/verify.ts focused first-bag-race`
  passes, and the run's `evidence.json` records exit code 0.

### Gotchas

- The status line is `role="status"` on `.bag-status.is-ok` and
  `.bag-status.is-bad`; wait for the class, not a timeout.
- An empty bag is auto-seeded with a random legal bag on mount; switching script
  also generates a random bag, and the Recommended presets apply only when you
  click `[data-apply]`.
- Mixed-edition support is a `.setup-banner` warning with
  `data-mixed-mode="automatic|manual"` and a `[data-manual-only]` checkbox; the
  `mixed-script` case covers it.
- Bluffs live in `#bag-bluffs` on `/bag` (`[data-act="edit-bluffs"]`), not on
  `/secrets`.
- Undo in `/bag` is setup history, separate from the in-game journal; a second
  tab's edit invalidates it.
- Seeding writes `pg.game.v4`; a case that wants a clean game must use a new
  browser context rather than clearing storage mid-run.

## Seats and roles

The seat screen arranges players around the table and shows their characters.
Before the deal is committed the host edits a local order draft; "Use this
order" commits it. Once the game starts the order is locked, because
neighbour-dependent abilities depend on it.

### Sub-features

- `seat-ring` renders the player ring at `/seat` before and after the deal, with
  roles shown by default (`[data-seat-role]`).
- `seat-reorder` swaps seats by tapping two seats or dragging one seat onto
  another.
- `seat-shuffle` randomizes the draft order with `[data-act="shuffle"]`.
- `seat-undo` reverts the local draft one step at a time.
- `seat-commit` commits the draft with `[data-act="use"]` and advances the
  setup phase.
- `seat-lock` hides the ring and commit control after the start and refuses a
  reorder.

### How to get to it (user POV)

- Open `/seat` from the setup flow or the app bar.
- Tap a seat to select it, tap a second seat to swap; drag works too.
- Click "Use this order" to commit; the app then opens `/secrets` (when roles
  are dealt and the phase is `seat`) or `/table`.

### Driving it with the browser harness

Preconditions: a dealt or seeded game; `seed(7, "deal")` in
`scripts/browser-check.ts` is the setup-phase fixture.

- **Setup ring.** Navigate to `/pocket/seat` with a game in phase `deal`.
  `.seat-ring` appears, `[data-seat-locked]` is absent, and `[data-act="use"]`
  is present.
- **Select a seat.** Click `.seat-item` at index 0. `.seat-status` reads
  `Выбрано место 1` and the seat's `aria-label` names `Место 1`.
- **Swap (draft only).** Click `.seat-item` at index 1. `.seat-status` names the
  swap; `store.state.order` is unchanged until commit.
- **Undo.** Click `[data-act="undo"]`. The status reports the undo and the draft
  order returns.
- **Commit.** Click `[data-act="use"]`. `setOrder` updates `store.state.order`
  and each player's seat; phase `deal` advances to `seat`, and the app routes to
  `/secrets` when roles are dealt.
- **Locked order.** Start the night, then open `/seat`. `[data-seat-locked]` is
  present and `[data-act="use"]` is absent. Dispatching `setOrder` is rejected
  and `store.state.order` is unchanged.
- **Proof.** `node .omp/skills/verify-grimoria/verify.ts focused seat-lock`
  passes and `evidence.json` records `browser-seat-lock` with exit code 0. A
  passing check prints only its name; the assertion text appears in the log only
  when it fails.

### Gotchas

- Roles are assigned by the deal on `/bag`, not on `/seat`; `/seat` only displays
  them read-only. `[data-act="seat-roles"]` toggles that display and defaults to
  on.
- Swap, shuffle and undo edit a local draft. `store.state.order` changes only
  after `[data-act="use"]`; a recipe that asserts store order before the commit
  tests the wrong state.
- After the game starts the lock is the point: a case that reorders a started
  game is testing a refused path, not a working one. The lock applies in
  `night`, `day` and `over`.
- A seat tap on `/table` opens the player sheet; only `/seat` edits the order.
- A registered-dead player stays alive on the ring but is excluded from the
  nomination picker; do not treat that exclusion as a seat bug.
- The ring is width-sensitive; assert at the viewport the case sets, not by
  default.
- An external publish while the draft is dirty sets a conflict and blocks
  `[data-act="use"]` until the host accepts the new order from the conflict
  prompt.

## Secrets and obligations

Before the first night the Storyteller records the secret setup: the Fortune
Teller's red herring and the information some characters must be given. Each
obligation shows a checkmark once its answer is legal for the script in play.
The Demon bluffs live on `/bag`, not here.

### Sub-features

- `secrets-open` reaches `/secrets` from the setup flow.
- `secrets-herring` names the Fortune Teller's red herring; only good players
  are offered.
- `secrets-obligation` records a character's given answer, including the Drunk's
  false answer.
- `secrets-checkmark` marks an obligation done only when the pinned rule allows
  the answer, including Spy and Recluse registration.
- `secrets-zero` supports the Librarian's "no Outsiders in play" answer.
- `secrets-start` starts the first night only when no setup error remains.

### How to get to it (user POV)

- From setup, choose "Секреты" (or open `/secrets` directly).
- Fill each listed obligation; the checkmark updates as the answer becomes
  legal.
- Choose bluffs back on `/bag` (`#bag-bluffs`, `[data-act="edit-bluffs"]`).

### Driving it with the browser harness

Preconditions: a dealt game whose script contains the obligations under test.
The `secrets-checks` case deals `washerwoman, chef, soldier, saint, spy, imp`.

- **Open.** Navigate to `/pocket/secrets`. The obligation list renders.
- **Unanswered.** Read `[data-obligation="washerwoman"]`. It contains `○`, so the
  obligation is not done.
- **Not-in-play without the Spy in the pair.** Record `setSetupInfo` for the
  Washerwoman with an absent role and a pair that holds no Spy. The checkmark
  stays `○`.
- **Real role with a fitting pair.** Record the Chef with a pair that includes
  the Chef. The checkmark becomes `✓`.
- **Spy registration.** Record the absent role with a pair that includes the
  Spy. The checkmark becomes `✓`, because the Spy may register as that role.
- **Proof.** `node .omp/skills/verify-grimoria/verify.ts focused secrets-checks`
  passes and `evidence.json` records `browser-secrets-checks` with exit code 0.
  The check's own assertions are the proof; a pass prints only its name.

### Gotchas

- Bluffs are chosen on `/bag` (`#bag-bluffs`), not on `/secrets`; `/secrets` only
  links back to setup.
- The checkmark is the app's legality check, not a rule verdict; a legal answer
  can still be a false one for a drunk or poisoned character.
- The reply is dispatched as `setSetupInfo`; the screen reads the published
  snapshot, so wait for the label to change rather than for the click.
- The Spy unlocks the not-in-play answer only when the Spy is one of the chosen
  pair players, and the Recluse unlocks a Minion registration the same way; a
  script that merely includes the Spy does not make the answer legal.
- Navigation away from `/secrets` is not blocked. Only "Start first night"
  (`[data-act="start"]`) is disabled while setup errors remain.
- BMR and S&V show a different secrets layout (Godfather/Lunatic/Twin info plus
  reminders); an empty TB obligation list there is expected, not a broken
  screen.

## Night console

The night is a queue of steps played from the table. The dock names the waking
character and its ability, the step sheet collects targets and given answers,
and a private handoff shows a player their card without exposing it to the
table.

### Sub-features

- `night-step` shows the current step with its actor and target mode.
- `night-target` selects targets on the ring; the dock action enables when ready.
- `night-confirm` opens the step sheet and records the decision.
- `night-skip` is offered only where the rules permit it; a mandatory wake has
  none.
- `night-queue` lists the remaining order from the table menu.
- `night-handoff` shows a private card (YOU ARE, bluffs, info) to one player.
- `night-reveal` shows a queued reveal placard through
  `[data-act="show-step-reveal"]`; covered by `step-reveal` and `token-reveal`.

### How to get to it (user POV)

- `/table` during the night is the console. The dock sits at the bottom.
- The table menu holds the night order, the private cards and the log.

### Driving it with the browser harness

Preconditions: a game in the night phase. `seedMayorNight2()` and
`seedImpAttackNight2()` in `scripts/browser-check.ts` are the fixtures.

- **Ready step.** Click `[data-target][data-id="1"]`. `[data-act="complete"]`
  becomes enabled; click it and `[data-act="step-confirm"]` appears.
- **Mandatory wake.** On the Imp's attack, `[data-table-dock] [data-act="skip"]`
  is absent, and so is `[data-act="step-skip"]` in the sheet. Dispatching a skip
  is rejected.
- **Queue.** Open `[data-act="menu"]`, then the queue panel `[data-panel="queue"]`.
  Click `[data-act="show-order"]`; its `aria-expanded` becomes `true` and
  `[data-panel="queue"] ol li` lists steps.
- **Private handoff.** Open the demon info card with `[data-act="show-info"]`;
  `[data-info-bluffs]` holds exactly the bluffs. Close with
  `[data-act="hide-card"]`.
- **Reveal.** On a queued reveal step, click `[data-act="show-step-reveal"]` in
  the step sheet. The private card renders `[data-reveal-part]` entries
  (`placard`, `alignment`, `role`, `player`) with `[data-reveal-placard]` and
  `[data-reveal-alignment]` values; close with `[data-act="hide-card"]`.
- **Proof.** `node .omp/skills/verify-grimoria/verify.ts focused mandatory-skip
  queue-panel step-reveal token-reveal` passes, and `evidence.json` records each
  step with exit code 0.

### Gotchas

- The private card is read-only and frozen; editing the game while it is open
  replaces the covered surface instead of redrawing it.
- Reveal steps render only when a step carries a reveal
  (`[data-act="show-step-reveal"]`); `step-reveal` and `token-reveal` cover the
  character-swap and token paths. Reveal steps exist only at ruleset versions
  that queue them; an older journal replays with none, which is correct.
- The dock count includes host actions from the day-help sheet, so a count is
  not a role-form count.
- The private card root is `[data-player-card]` and a reveal root is
  `[data-reveal-card]`; both close through `[data-act="hide-card"]`.

## Day, vote and result

After the night, the Storyteller runs dawn, nominations, votes and the execution
through the table. The vote count and the ghost-vote state persist, and the game
ends with a chronicle that names what happened phase by phase.

### Sub-features

- `day-dawn` shows the night's deaths and dismisses the report.
- `day-nominations` offers the Virgin first-nomination form
  (`[data-virgin-form]`) in the day-help sheet; registered-dead players are
  excluded as nominators.
- `day-vote` records a vote count and refuses an out-of-range one.
- `day-ghost` spends or restores a dead player's ghost vote.
- `day-execute` executes a chosen player and records the death.
- `day-over` shows the game-over review with the full chronicle.
- `day-persist` keeps votes, tokens and the phase across a reload.

### How to get to it (user POV)

- `/table` during the day is the day console; the dock holds the execution.
- Tap a seat to open its player sheet and set a vote count or ghost vote.
- At the end, the game-over card offers "Открыть разбор" (review).

### Driving it with the browser harness

Preconditions: a game that reached the day; the `player-voting` case seeds a
7-seat game and ends the first night.

- **Dawn.** After the night ends, dismiss the dawn report with
  `[data-act="dawn-dismiss"]`. The dock shows the day actions.
- **Vote count.** Open `[data-seat-open="2"]`, fill `[data-vote-count]` and press
  Enter. A count of `8` on a 7-seat table is not recorded; `4` is, and
  `[data-seat-open="2"] [data-seat-vote-count]` reads `4`.
- **Ghost vote.** Open `[data-seat-open="3"]` and click
  `[data-act="toggle-dead-vote"]`. The seat shows
  `[data-seat-badge="no-ghost-vote"]`.
- **Persistence.** Reload, wait for `[data-game-table]`, and read the store:
  `day.voteCounts["2"]` is `4`, `players["3"].voteToken` is `false`, the phase is
  `day`, and `execution` is `null`.
- **Registered-dead nominator.** Open `[data-act="day-help"]`; in the Virgin
  form a Zombuul held in a registered-dead state is omitted from the nominator
  options and a living player is offered. Covered by
  `PG_BROWSER_CHECK=player-voting`.
- **Chronicle.** With a finished game, `[data-step="over"]` appears; click
  `[data-act="review"]`. `[data-step="over"] [data-log]` holds the narrative
  lines, the `P1 → P2` form, and the winner line; `[data-log-group]` labels
  include `Ночь 1`.
- **Proof.** `node .omp/skills/verify-grimoria/verify.ts focused player-voting
  game-end-chronicle` passes, and the run's `screenshots/` holds
  `over-chronicle-390.png`.

### Gotchas

- The vote-count cap is the total seat count (`state.order.length`), not living
  players; dead seats still count toward the cap.
- There is no general nomination picker or `nominate` form; the only nominator
  control is the Virgin first-nomination form in the day-help sheet.
- A rejected vote count leaves the stored value untouched, so assert the absence
  of a change rather than a zero.
- A ghost vote is the dead player's token, not a living-player permission.
- The chronicle is rebuilt from the saved log; a case that only inspects the
  side-panel preview proves less than the review.
- Undo and redo walk the journal; a day action undone must restore the prior
  state exactly, including the death list.

## Intel notebook

A private Trouble Brewing notebook at `/intel` for tracking claims, night and
day information, guesses and notes. It computes per-seat verdicts, explains
contradictions and ranks poison candidates without touching the game save.

### Sub-features

- `intel-setup` creates a notebook from a clockwise roster, your seat and your
  token (`[data-intel-roster]`, `[data-intel-token]`, `[data-intel-create]`).
- `intel-square` shows one seat per player with a `data-verdict` (`good`, `evil`,
  `conflict`, `open`) and a round selector `#intel-round`.
- `intel-dossier` shows a seat's claims, entries, explanations and poison
  comparison (`[data-intel-dossier]`).
- `intel-entry` adds or edits an entry with `[data-intel-add]`: kind (`claim`,
  `night`, `day`, `guess`, `note`), round, role, targets, result and source.
- `intel-poison` ranks poison candidates per round
  (`[data-intel-poison][data-poison-actor][data-poison-leaders][data-poison-candidates]`)
  and lets the host pick a leader (`[data-intel-night-leaders]
  button[data-leader-seat]`).
- `intel-phone` splits square and dossier into two phone panes
  (`[data-intel-pane="square"]`, `[data-intel-pane="player"]`) with a 44 px
  bottom action bar.

### How to get to it (user POV)

- Open `/intel` from the app-bar nav ("Блокнот" / intelNav).
- On first use, enter the clockwise seat names, choose your seat and your token,
  then create the notebook.
- Tap a seat to inspect it or add evidence; use `#intel-round` to move the
  analysis through rounds.

### Driving it with the browser harness

Preconditions: a seeded game (`seed(7)`) supplies the normal game save in the
focused case; the notebook itself uses its own storage key (`pg.intel.tb.v1`).

- **Create.** Navigate to `/pocket/intel`; fill `[data-intel-roster]` with seven
  lines and select a token with `[data-intel-token]`; click `[data-intel-create]`.
  Seven `[data-intel-seat]` controls render and `[data-intel-dossier]` is absent
  on the phone square.
- **Phone panes.** At 390 px, click `[data-intel-pane="player"]` to show only
  the dossier; `[data-intel-pane="square"]` returns to the square. All three
  bottom actions (`square`, `player`, `add`) are at least 44 px and usable.
- **Add an entry.** Click `[data-intel-add]`, pick `[name="kind"]`,
  `[name="role"]`, `[name="result"]`, `[name="source"]`, fill `[name="round"]`
  where needed, and submit with `main form button[type="submit"]`.
- **Verdicts and clues.** The Chef claim with a Fortune Teller token produces
  `intelClue_privateAbilityBluff` and no poison panel; a second Chef claim
  produces `intelClue_doubleClaim`; a Slayer hit on a good seat sets
  `[data-intel-seat="2"][data-verdict="good"]`; conflicting Ravenkeeper and
  Undertaker results set `[data-intel-seat="4"][data-verdict="conflict"]` and
  tie `[data-intel-poison="5"][data-poison-leaders="3,4"]`.
- **Leader choice.** Click
  `[data-intel-night-leaders="5"] button[data-leader-seat="4"]`; the round's
  verdict becomes `open` and the leader strip disappears.
- **Persistence.** Reload the page; `[data-intel-seat="2"][data-verdict="good"]`
  and the entries survive.
- **Proof.** `node .omp/skills/verify-grimoria/verify.ts focused intel-notebook`
  passes and `evidence.json` records `browser-intel-notebook` with exit code 0.

### Gotchas

- The notebook is private and stored separately from the game save
  (`pg.intel.tb.v1`); it does not read or write `pg.game.v4`.
- At phone width the square and the dossier are separate panes; a recipe that
  expects both at once fails by design.
- Verdicts are suggestions with reasons in the dossier, not a rules verdict; a
  conflict is a clue to investigate.
- The round selector commits on blur; fill `#intel-round` and blur it before
  asserting the analysis.
- The `intel-notebook` case is long and drives every clue type; use it as the
  proof instead of a partial manual walk.
