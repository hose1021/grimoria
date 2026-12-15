# Setup and bag

A Storyteller picks a script, sets the seat count, fills the bag with characters
and deals. The bag editor refuses an illegal composition and explains why; the
deal commits the setup and moves to the private player handoff.

## Sub-features

- `bag-open` reaches `/bag` and shows the composition before the deal.
- `bag-script` selects an official script (Trouble Brewing, Bad Moon Rising,
  Sects & Violets, Alts & Salts) or a custom script via `[data-scenario]`.
- `bag-count` sets the seat count (5-15), which fixes the composition rule.
- `bag-edit` adds and removes role tokens; the status line reports legality.
- `bag-bluffs` picks the Demon and Lunatic bluffs on `/bag`.
- `bag-deal` commits the bag and moves to `/player`.
- `bag-race` keeps two tabs from seeding two different bags.

## How to get to it (user POV)

- Open `/bag` from the home screen or from the app bar.
- Choose a script; the app generates a legal random bag for it. The Recommended
  tab offers presets that apply only when you click `[data-apply]`.
- Switch to the Manual tab to add and remove role tokens.
- Click deal; the app opens the private player handoff at `/player`.

## Driving it with the browser harness

Preconditions:

- `verify.ts doctor` reports no `FAIL`.
- A fresh page at `/pocket/`.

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

## Gotchas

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
