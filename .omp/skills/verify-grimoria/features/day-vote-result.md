# Day, vote and result

After the night, the Storyteller runs dawn, nominations, votes and the execution
through the table. The vote count and the ghost-vote state persist, and the game
ends with a chronicle that names what happened phase by phase.

## Sub-features

- `day-dawn` shows the night's deaths and dismisses the report.
- `day-nominations` offers the Virgin first-nomination form
  (`[data-virgin-form]`) in the day-help sheet; registered-dead players are
  excluded as nominators.
- `day-vote` records a vote count and refuses an out-of-range one.
- `day-ghost` spends or restores a dead player's ghost vote.
- `day-execute` executes a chosen player and records the death.
- `day-over` shows the game-over review with the full chronicle.
- `day-persist` keeps votes, tokens and the phase across a reload.

## How to get to it (user POV)

- `/table` during the day is the day console; the dock holds the execution.
- Tap a seat to open its player sheet and set a vote count or ghost vote.
- At the end, the game-over card offers "Открыть разбор" (review).

## Driving it with the browser harness

Preconditions:

- A game that reached the day; the `player-voting` case seeds a 7-seat game and
  ends the first night.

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

## Gotchas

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
