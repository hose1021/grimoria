# Seats and roles

The seat screen arranges players around the table and shows their characters.
Before the deal is committed the host edits a local order draft; "Use this
order" commits it. Once the game starts the order is locked, because
neighbour-dependent abilities depend on it.

## Sub-features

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

## How to get to it (user POV)

- Open `/seat` from the setup flow or the app bar.
- Tap a seat to select it, tap a second seat to swap; drag works too.
- Click "Use this order" to commit; the app then opens `/secrets` (when roles
  are dealt and the phase is `seat`) or `/table`.

## Driving it with the browser harness

Preconditions:

- A dealt or seeded game; `seed(7, "deal")` in `scripts/browser-check.ts` is the
  setup-phase fixture.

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

## Gotchas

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
