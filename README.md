# Grimoria

A standalone Storyteller aid for **Blood on the Clocktower**. The rules engine
implements **92 characters**: the 72 standard roles of **Trouble Brewing**,
**Bad Moon Rising** and **Sects & Violets**, plus twenty carousel roles in
the bundled **AL VS AL 2.3**, **Chatastrophe**, **Comrade Demon** and
**Catfishing** scenarios. Chatastrophe and Comrade Demon are automatic
host-choice scenarios: every role has an engine module, while Storyteller
decisions stay recorded choices. Catfishing adds Amnesiac, Cannibal and Widow
and five recommended Travellers. Each character has one audit level: the engine automates
the roles the rules matrix marks `verified` and leaves the rest to the
Storyteller, who still gets the official night order, setup choices, targets
and death bookkeeping. The support table below is derived from
[`docs/rules-matrix.md`](docs/rules-matrix.md) and checked by
`scripts/check-acceptance.ts`; the `/bag` and `/secrets` screens show the same
counts.

| Scenario        | Verified | Storyteller choice | Unsupported |
| --------------- | -------: | -----------------: | ----------: |
| Trouble Brewing |       20 |                  2 |           0 |
| Bad Moon Rising |       21 |                  4 |           0 |
| Sects & Violets |       17 |                  8 |           0 |
| AL VS AL 2.3   |       16 |                  8 |           0 |
| Chatastrophe    |        3 |                  9 |           0 |
| Comrade Demon   |        6 |                  7 |           0 |
| Catfishing      |       17 |                  8 |           0 |

The community scenario role-sheet tabs also list the Fabled Sentinel and Revolutionary. They are host-choice characters and never enter the seat bag.

A game can also track Travellers and Fabled manually. A Traveller joins as an extra seat outside the bag: the player chooses an official Traveller character, the Storyteller chooses the alignment, and the group can exile a living Traveller during the day. Exile is a separate day procedure, not an execution or a nomination vote: different Travellers may be considered each day, but each Traveller only once, even if support is insufficient or an ability prevents death. The Storyteller records the outcome manually (insufficient support, survival or death). The base win conditions still exclude Travellers while the Mayor victory counts them. The `/bag` screen stores the publicly chosen Fabled list outside the seats. Individual Traveller and Fabled abilities remain Storyteller-resolved and are not claimed as automated engine support.

Built with Vite into a static `dist/` artifact. There is no backend or database.
Game state stays in `localStorage`.

## Run

```sh
npm ci
npm run dev
```

Open the URL Vite prints. Routes use real paths (`/table`, `/seat`). `npm run
build` emits `dist/`; `node scripts/serve-dist.ts --root dist` serves it with a
real 404 fallback, like GitHub Pages. A `file://` page does not load the modules
and language catalogs reliably.

## Navigation

The header has two levels. Four primary sections stay reachable on every host
screen: Home (session overview), Play (the table and player tools), Preparation
(roles, names, seats and secrets) and Library (role sheet, reference and help).
The second row shows only the tabs of the active section; the player handoff
`/player` belongs to Preparation while roles are being dealt and to Play after
the first night starts. On desktop and tablet the primary sections and the one
language dropdown (RU/AZ/EN) sit against the right edge; on phones the section
menu uses a burger icon. The header shows no phase status: the current phase
stays in the table dock and on the home screen. The last open tab of each
section is stored under `pg.nav.play`, `pg.nav.setup` and `pg.nav.library`; a
tab that no longer fits the current phase falls back to the section default.
The application version lives in the footers instead of the header. The public
handoff `/player` and the private notebook `/intel` keep minimal headers without
the host navigation.

## Partitura opt-in preview

Partitura is the light Storyteller console layered over the same production
store, commands, journal and `pg.game.v4` save. It remains **off by default**
for this rollout: the classic interface is the default and is not removed.
The UI-only preference `pg.ui.partitura` (`"1"` on, `"0"` or absent off) is
separate from the game, journal and export.

A localized interface switch is available in classic `/help`, in the Partitura
Help room and in the Partitura Game menu. It writes the preference through the
preference store, reads it back, and reports a failure instead of claiming
success when storage refuses the write. A successful switch reloads the page;
rollback is the same switch back to Classic. Switching interfaces never writes
`pg.game.v4` or creates `partitura.*` storage.

The Partitura host includes an opt-in Storyteller debug menu for testing the
game process: open it with `?debug=1` or `Ctrl+Shift+D`; it stays hidden by
default and never renders on the public `/player` handoff. Every debug edit
dispatches through the production store command path and journal. The host uses
blue primary buttons and a System/Light/Dark theme stored separately in the
preference store (`pg.partitura.theme`), not in game state.

Classic `/demo` (the isolated teaching flow) and `/intel` (the minimal private
notebook without the host shell or game subscription) stay preserved classic
routes while the flag is on. `/changelog` renders in the Partitura frame.
Unknown or malformed paths keep the existing `/table` fallback inside whichever
interface is active. The production-build smoke (`npm run smoke:production`)
covers the flag-off classic routes, flag-on Partitura parity routes, preserved
routes, EN/AZ catalogs and the switch/rollback path.

## Routes

- `/` — the welcome page: the store shelf with the first night as rental tapes,
  the current game as one action, the seven bundled scenarios as staff picks.
- `/table` — Storyteller console: one host table with the seat ring, the centre
  hub and the fixed action dock. The hub carries the dawn report, the
  nomination, the votes and the `ceil(living / 2)` threshold; the dock records
  the votes, the execution and the day. A full-screen player card shows a role
  card, the night information or a host template. Win and review stay in the
  table window.
- `/bag` — player count, scenario picker (Trouble Brewing, Bad Moon Rising,
  Sects & Violets, AL VS AL 2.3, Chatastrophe, Comrade Demon, Catfishing and
  custom scripts), three suggested bags per count, a searchable 92-character
  picker, a random legal bag, Drunk mask and
  Demon bluffs. Named pools and bags can be saved, exported and imported.
  Same-edition custom pools play with their supported engine; a certified mixed
  pool composes its editions automatically, while an uncertified pool requires
  explicit manual-only Storyteller play. Scripts can be imported from a JSON
  file, a URL or the clipboard. Every script shows the three support levels —
  fully verified, requires Storyteller choice, unsupported — and any official
  jinx pair in the pool with its status and source; a pool with an unsupported
  pair falls back to the explicit manual-only path. Chatastrophe and Comrade
  Demon run automatically with host-choice outcomes for their Storyteller
  decisions. Legal does not mean balanced.
- `/seat` — seat order, swap, shuffle.
- `/secrets` — red herring, host-chosen one-of-two pairs, reminders.
- `/player` — safe device handoff: number, cover, shown role, name. At 9 or
  more players, the first two players may press Good side or Evil side under
  the number list; the game opens a matching free number and role as if the
  player picked it, with Good able to be an Outsider.
- `/intel` — private player notebook: observations, deductions and poison
  candidates, independent of the Storyteller save.
- `/help` — compact rules and role reference.
- `/reference`, `/reference/{roleId}` — Storyteller reference.
- `/changelog` — version history and release notes.
- `/demo` — scripted 10-player teaching game.
- `/sheet` — role sheet in the current language.
- `/sheet/ru`, `/sheet/en`, `/sheet/az` — the same role sheet in Russian,
  English and Azerbaijani.

The role sheet filters between Trouble Brewing (22 roles), Bad Moon Rising
(25 roles), Sects & Violets (25 roles), AL VS AL 2.3 (24 roles), Chatastrophe
(12 roles), Comrade Demon (13 roles), Catfishing (25 roles) and all three
standard scenarios (72 roles). Travellers are a separate toggle for the
selected scenario: each standard scenario brings its own five, Catfishing
brings its five recommended Travellers, all scenarios shows all fifteen, and AL
VS AL, Chatastrophe and Comrade Demon have none, so they are never counted with
the selected scenario. The filter and Travellers toggle are reading
preferences: they never change the saved game.

## Data

`assets/data/` contains the locale catalogs, `assets/img/roles/` the role art
and `assets/fonts/inter/` the font. These files are part of the deployment.

Game state uses `pg.game.v4`. The store migrates `pg.game.v3` and `pg.game.v2`, keeps a backup
when a save is corrupt, and supports JSON export/import. Exports contain secret
roles and notes; treat them as Storyteller material.

## Test

```sh
npm test
```

The tests cover composition, the Drunk, bluffs, night order, all 72 standard
roles and the twenty carousel roles, effects, execution versus death,
the at-least-half vote threshold, win priorities, the Mastermind extra
day, migration and import/export, script parsing, certified mixed automation
and manual fallback, the three character support levels and the versioned
27-pair jinx table.

## Rules

The implemented rules and sources are in
[`docs/rules-sources.md`](docs/rules-sources.md). Official data snapshots are in
`docs/official/` (roles, night order and jinxes).

## Deploy

The repository is `grimoria` and the live site is
<https://hose1021.github.io/grimoria/>. `dist/` is the GitHub Pages artifact.
Set Pages to **GitHub Actions**. The workflow builds, generates the fallback
and the worker, and uploads `dist/`. Keep `.nojekyll`.

## Live play and recovery

On phones the table window is one column: the app bar, the scrollable table
stage and the fixed dock. Detailed Storyteller guidance starts collapsed and
remembers your preference. Use a player's correction dialog to reopen a
mistaken role claim; provide a reason. Returning from a player-facing route
opens the console directly.

Public tabs update from saved changes. A failed save shows a persistent warning:
export before closing the tab.

## Offline

`npm run offline` generates `dist/sw.js` from the built artifact; it is not
committed. The worker precaches the app, reachable language catalogs, fonts and
all 82 role portraits, and the page registers it automatically. Offline reloads
work, including GitHub Pages project subpaths. When a newer release has
installed a waiting worker, the app offers **Update** or **Later**. **Update**
first saves the current game and asks every other open window to save; only
then does it activate the new worker and reload each window once. **Later**
keeps playing on the version already loaded. An update is never forced during a
game, and a failed save in any window cancels activation; a window that still
cannot save at reload time keeps its code and shows a recovery message.

The first upgrade from a release older than this update flow cannot show the
prompt: that version's code does not know about it. It keeps working while the
new worker waits. Close every open Grimoria window (on a phone, close
the installed app from the app switcher); the next launch runs the new version
and later releases use the prompt.

After changing application assets, build and regenerate the worker:

```sh
npm run build
npm run offline
```

Actions regenerates the worker before uploading the Pages artifact. Building
needs `npm ci` once; the deployed artifact ships no runtime dependency.

## Browser verification

`scripts/browser-check.ts` is a Playwright check that runs in pull-request CI
and can also be run locally on demand. With Playwright and its Chromium browser
installed outside the repo, set `PLAYWRIGHT_MODULE` to its `index.mjs`, then run
`node scripts/browser-check.ts`. It starts its own local
server under a project subpath, checks phone/tablet/desktop routes, completes
7- and 12-player scenarios, and exercises privacy, dialogs, cross-tab updates,
locales, offline reloads, and the stale-to-new service-worker update flow,
including a pre-update client's first upgrade. Screenshots are written to the
system temp folder.

Each case prints its name and duration. To run one case, set
`PG_BROWSER_CHECK` to its name (for example `PG_BROWSER_CHECK=mayor-redirect`);
the focused run builds only the project-base artifact. `PG_SKIP_BUILD=1` reuses
the existing build instead of rebuilding.

The full-game suite builds its own `/pocket/` artifact per run, then runs from
the repository root:

```sh
node scripts/run-scenarios.ts
```

Set `PG_SCENARIO_DIST` to a prepared `/pocket/` build directory to skip the
build and reuse it.

Scenarios run three at a time by default; set `PG_SCENARIO_WORKERS` to 1–8 to
change that. A filename argument runs only the matching scenarios
(`node scripts/run-scenarios.ts tb`). Failure screenshots go to a temporary
run directory that the runner prints and keeps when a scenario fails. PR CI
runs the checks and the suite as two parallel jobs.

