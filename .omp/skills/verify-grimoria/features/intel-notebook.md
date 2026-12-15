# Intel notebook

A private Trouble Brewing notebook at `/intel` for tracking claims, night and
day information, guesses and notes. It computes per-seat verdicts, explains
contradictions and ranks poison candidates without touching the game save.

## Sub-features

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

## How to get to it (user POV)

- Open `/intel` from the app-bar nav ("Блокнот" / intelNav).
- On first use, enter the clockwise seat names, choose your seat and your token,
  then create the notebook.
- Tap a seat to inspect it or add evidence; use `#intel-round` to move the
  analysis through rounds.

## Driving it with the browser harness

Preconditions:

- A seeded game (`seed(7)`) supplies the normal game save in the focused case;
  the notebook itself uses its own storage key (`pg.intel.tb.v1`).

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

## Gotchas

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
