# Partitura integration architecture plan

Status: **owner-approved plan with corrections; integration not started**.
Production code is unchanged. This plan follows the approved Partitura concept
as the visual and interaction basis, while the production Grimoria engine,
store, commands, journal and persistence remain the sole source of truth.

Owner-approved corrections incorporated here:

1. Суфлёр uses production `state.notes` + `NotesDraft`; no prototype notes store.
2. Intel remains an independent private interface; it is not merged into Суфлёр.
3. The new navigation ADR is approved.
4. Existing routes and deep links are preserved.
5. The production day path is preserved; no new vote ledger.
6. Production `deal`/`seat`/`claimSeat` flow is preserved.
7. Every existing function and control must remain available in the new interface.
8. Hidden information must never reach public screens.
9. The minimal production-build smoke harness is part of PR-1.
10. Default flip, observation period and legacy removal are separate owner gates;
    classic UI is not deleted before the observation period completes, and an
    explicit user opt-out remains after default flip.

Companion matrix: [`partitura-parity-matrix.md`](./partitura-parity-matrix.md).

## 1. Goal and done predicate

Replace the current production presentation with Partitura without porting the
prototype engine or its storage layer:

- every game mutation goes through `store.dispatch` and an existing
  `COMMAND_TYPES` command;
- `pg.game.v4`, `journal`, `applied` fingerprints, replay, persistence and
  v2/v3 migrations stay unchanged;
- every existing production capability, Storyteller decision and control is
  preserved, including the full 92-character / 7-script / Travellers / Fabled /
  Intel / timer / guided / export / import surface;
- Partitura is fully localized in `ru`, `en` and `az`;
- public handoff uses production projections and guards and never exposes
  hidden information;
- Partitura and the current UI coexist behind a preference flag with trivial
  rollback;
- work lands as small, independently verified PRs, with the flag off by default
  until the complete parity gate passes.

**Not done until:** classic suites pass with the flag off and Partitura
parity/browser cases pass at 320/390/768/960/1120/1280 in all three locales,
the PR-1 minimal production-build smoke harness passes and PR-14 extends it to
the full parity surfaces, privacy and persistence failure paths pass, and the
owner separately accepts default flip, observation completion and legacy
removal. Mutation is a source-test gate; the current test-mode browser/scenario
suites do not prove production-build runtime behavior by themselves.

## 2. Research result by area

Nine read-only workers inspected the production tree and candidate 3. All
returned evidence-backed reports; no worker edited files or ran the full test
suite. Swarm results: `ArchState` PASS; `CommandsRules` ISSUES;
`FunctionalParity` ISSUES; `PrivacyResearch` ISSUES; `PersistenceMigrations`
PASS; `ComponentArch` ISSUES; `Localization` ISSUES; `A11yResponsive` ISSUES;
`RegressionTests` ISSUES. The proposed plan was then checked by an independent
`PlanReview` pass before implementation sign-off.

| Area | Result | Integration impact |
|---|---|---|
| Architecture and state | PASS: single state owner exists (`createGameStore`, `useGame`, `ShellPorts`); no architecture blocker. Candidate state is parallel and must be discarded. | Mount Partitura as a native React consumer of `useShellPorts`/`useGame`; never import `design/arena` or `src/entry/store` from UI. |
| Commands and rules | ISSUES: command surface covers most intents, but prototype invents commands (manual completion, next step, local executions) and wheels several rule semantics differently. | Build a typed action adapter over `ports.commands`; no local rule computation; follow `requires-storyteller-choice` and `followUp`. |
| Functional completeness | ISSUES: candidate is a TB slice with many missing production controls (bag tools, secrets obligations, day-help forms, Intel, timer, full reference, corrections, masked roles). | Treat candidate as visual/IA reference; full parity matrix drives the PR slices below. |
| Privacy | ISSUES: production has canonical `projectSeats`/`revealedSeat`/`handoffSession`/`privateContext` and guards; candidate persists card payload, lacks visibility/back guards, and masks only Drunk. | Rewrite handoff around production projections and guards; persist only session booleans; never render `winner.reason` publicly. |
| Persistence and migrations | PASS: UI-only flag needs no schema change; one `pg.game.v4` and v2/v3 chain can remain untouched. | Do not port `partitura.*`; keep store adapters; flag is a preference; rollback is flag-off. |
| Component architecture | ISSUES: no global shell; old screens own chrome; tokens are dark and colliding; notes have three homes; handoff latch is `/table` only. | Add scoped Partitura shell/components under `src/ui/partitura`, reuse headless table modules, scope CSS tokens, and resolve notes/handoff decisions first. |
| Localization | ISSUES: production has 1,727 keys in RU/EN/AZ with parity tests and canonical 181-role catalogs; prototype has 827 Cyrillic literals and inline role names. | Add `partitura.*` keys in all three locales; consume `ports.roles`/reference/tips; no Russian string literals. |
| Accessibility and responsiveness | ISSUES: both sides have gaps; prototype's fixed actions, dock, shell and native dialog conflict with production layout; production lacks skip link/headings in places. | Establish one shell, one landmark model, one action surface, one Radix dialog pattern; add Partitura browser cases. |
| Regression testing | ISSUES: strong engine/store tests exist, but no flag or Partitura UI tests; `npm run verify` does not run browser/scenarios; browser runs use test-mode build. | Add flag/dual-UI/browser/parity/privacy gates; run full gates on shared code and production-build smoke before default flip. |

## 3. Target architecture

### 3.1 Layers and ownership

```mermaid
flowchart TB
  entry["src/entry/main.ts<br/>composition root + flag"] --> shell["src/ui/shell.tsx<br/>route dispatcher"]
  shell -->|"flag off / route not allowlisted"| classic["classic screens"]
  shell -->|"flag on + allowlisted + ready"| pt["src/ui/partitura<br/>PartituraApp (lazy)"]
  pt --> ports["ShellPorts<br/>commands / history / roles / i18n / prefs / router"]
  pt --> headless["production headless UI modules<br/>useTableDrafts / stepContext / helpers / handoff"]
  pt --> rm["application read models<br/>tableProjection / stepProjection / setupProjection"]
  ports --> store["application store<br/>createGameStore"]
  store --> core["src/core<br/>commands, rules, state, replay, journal"]
  store --> storage["pg.game.v4<br/>backups + legacy fallbacks"]
  pt --> infoscope["Partitura scoped CSS<br/>[data-ui=partitura] tokens"]
  pt --> handoff["public handoff surface<br/>safe projections + sessionStorage guards"]
```

Ownership boundaries:

| Layer | Owns | Must not own |
|---|---|---|
| `src/core` | rules, schema, commands, validation, replay, fingerprints, win logic | Partitura-only state or UI rules |
| `src/application` | store transaction, persistence, snapshots, read models | DOM, React, component state |
| `src/ui/partitura` | Partitura React views, ephemeral selection/dialog state, focus, scoped styles | game rules, mutable game state, direct localStorage |
| `src/entry` | route + shell choice, `ShellPorts` wiring, prefs, asset/flag boot | Partitura component logic |
| `src/infrastructure` | storage adapters, preferences, router guards, catalogs | game validation or UI rendering |

### 3.2 Data shapes and boundaries

Keep existing production contracts and add only UI/application boundaries:

```ts
type UiVariant = "classic" | "partitura";

// A pure resolver in src/ui/ui-variant.ts, tested in isolation.
// pref is pg.ui.partitura; route is the production route (e.g. "/table").
function resolveUiVariant(pref: string | null, route: string): UiVariant;

// Partitura reads the canonical snapshot; no second game object exists.
const snapshot = useGame(ports.game); // GameSnapshot { state, revision, viewVersion, save }
```

- `PartituraApp` receives `ShellPorts` and `RouteStore`; it never imports
  `src/entry/store.ts`, `src/core/engine`, or prototype files.
- Table controllers receive `GameSnapshot` plus the existing pure read models:
  `tableProjection`, `stepProjection`, `seatProjection`, `setupProjection`,
  `secretsProjection`, `guidance`, and existing `stepContext`/`helpers`
  functions. New selectors belong in `src/application/read-models/`.
- Ephemeral UI state stays local to React or the existing `useTableDrafts` /
  `pg.stepDraft`; it never enters `GameState` or `canonicalState`.
- Public handoff renders through a dedicated `PlayerHandoffPort` /
  `PartituraPublicSurface` mounted outside the full host `ShellProvider`. It
  exposes only safe projected seats, session, phase/claim eligibility, a
  frozen selected card and `claimSeat`; it must not receive `ShellPorts`,
  `useGame`, `GameSnapshot` or raw `GameState`. The legacy `/player` route
  migrates to this same boundary in PR-2.
- Canonical player projection `projectSeats`/`revealedSeat`/`handoffSession`
  is promoted to `src/application/read-models` in PR-2; existing
  `privateContext` remains the in-memory invalidation token for table cards.
- The public winner adapter exposes only `winner.team`; it never exposes
  `winner.reason` (`publicGameView` currently carries `reason`). PR-2 adds a
  whitelisted public summary/port and a test that fails if `reason` or host
  fields reach the public DOM.
- Storyteller notes use production `state.notes` + `setNotes`/`NotesDraft`.
  `/intel` remains a separate `pg.intel.tb.v1` player notebook; no third notes
  model is added.

### 3.3 Command boundary

Every visible Partitura action maps to an existing command or store method.
No new command type is introduced by this plan.

| UI intent | Production call |
|---|---|
| Setup script/count/bag/bluffs/fabled/Drunk mask/roles | `bagUpdate { patch }`; `setOrder { order }`; `setHerring`; `setSetupInfo`; `normalizeSecrets` (project product commands) |
| Deal and start | `dealGame` → `claimSeat` (deal/seat phases; Names `/player` route) → `startNight` (existing production flow; no direct `startGame`) |
| Night step completion | `completeNightStep { key, targetIds, given, registrations, redirectId, ... }` |
| Skip optional step | `skipStep { key, reason }` only when `canSkipStep` allows |
| Demon heir | `chooseDemonHeir { stepKey, heirId }` after `followUp` |
| End night / start day | `endNight {}` |
| Day execution and vote notes | `executeByDecision { playerId, options }`; `setVoteCount { playerId, count }`; `setDeadVoteUsed { playerId, used }` (production product decision: nominations/votes stay at the in-person table; app records the result) |
| Day role/host actions | `recordVirginNomination`, `useSlayer`, `gossipStatement`, `goblinClaim`, `jugglerGuess`, `artistQuestion`, `fishermanAdvice`, `alsaahirGuess`, `savantVisit`, `recordAbnormal`, `tinkerDeath`, `moonchildChoice`, `recordKlutzChoice`, `recordKlutzHistory`, `madnessPenalty`; `executeByDecision` only for decision executions; Amnesiac is a hint panel (no direct command) |
| Travellers/Fabled | `addTraveller` (night/day), `exileTraveller` (day only), `bagUpdate.fabled` (setup only) |
| Meta | `setNotes`, `setReviewOpen`, `setWinner`, `manualCorrection`, `newGame`, `store.importGame`/`exportGame`, `store.undo`/`redo` |

`openNominations`, `nominate`, `recordVotes`, `cancelNomination`, `resetVotes`
and `execute` are product commands in the engine, but the shipped product
decision keeps nominations and votes at the physical table and records the
execution result (`docs/audits/verification-gates/command-scope.json`). They
are not part of this parity integration. If the owner wants a general
nomination/vote ledger in Partitura, that is a separate product decision that
updates the command-scope contract, defines classic/Partitura mid-day
coexistence, and gets its own PR/ADR.

Internal aliases (`startGame`, `autoSecrets`, `setSetupInfoZero`,
`recordBmrOutcome`, `recordSvOutcome`, `resurrectPlayer`, `completeStep`,
`amnesiacGuess`) are not new UI actions. The production UI already has two
legacy action paths that dispatch internal commands: Shabaloth's grandmother
return dispatches `recordBmrOutcome` (`cards.tsx:1243-1248`), and the day
Sweetheart choice dispatches `completeStep` (`cards.tsx:2543-2547`). Partitura
must reuse those existing production action helpers unchanged, or promote them
through `command-scope.json`/ADR; it must not add new direct calls or change
their rules. Amnesiac is a hint panel with no dispatch (`cards.tsx:2195-2213`).
Normal night outcomes still complete through `completeNightStep`.

Rule-safe interaction rules:

1. Handle `DispatchResult` explicitly: `allowed` only changes state;
   `rejected` shows the engine reason; `requires-storyteller-choice` presents
   only engine `choice.options` and the matching payload field
   (`given`/`redirectId`/setup) with no preselected answer.
2. Reuse preview identity (`previewIdentity`) when previewing then applying a
   command; never preview with one id and apply with another.
3. `redirectId: "none"` means the Mayor dies. Another seated player id is a
   redirect target even when dead/protected/attacker; do not recreate the
   prototype's reversed mapping.
4. Registration is step-specific and forbidden for impaired registrants;
   healthy deterministic answers cannot be altered.
5. `endNight`/`endDay`/win logic are engine-owned. The UI never computes
   Mastermind, Scarlet Woman, Mayor, Saint, Vortox, Evil Twin or other winners.
6. Do not port prototype local helpers (`buildNightSteps`, `validateSetup`,
   `normalizeNightSkips`, `checkAutomaticWinner`, `registrationOf`,
   `computeChef`, etc.) or prototype-invented commands (`advanceStep`,
   `startDay`, `startNextNight`, generic manual completion, `set-choice`,
   per-vote toggle, `winner-save`, snapshot undo).
7. Day parity follows the shipped product decision: nominations and votes stay
   at the in-person table; the app records `setVoteCount`/`setDeadVoteUsed`
   notes and the result with `executeByDecision`, plus day-help role commands.
   Do not expose `openNominations`/`nominate`/`recordVotes`/`cancelNomination`/
   `resetVotes`/`execute` as a new workflow without a separate product ADR,
   command-scope update and classic/Partitura mid-day coexistence plan.
8. Internal aliases and commands (`startGame`, `autoSecrets`,
   `setSetupInfoZero`, `recordBmrOutcome`, `recordSvOutcome`,
   `resurrectPlayer`, `completeStep`, `amnesiacGuess`) are not new UI actions.
   Reuse the existing production action paths for Shabaloth grandmother return
   (`recordBmrOutcome`) and day Sweetheart (`completeStep`) unchanged; do not
   add new direct internal calls or invent substitutes. Amnesiac remains a hint
   panel. `exileTraveller` is day-only; `addTraveller` is night/day-only.
   Normal night outcomes complete through `completeNightStep`/production role
   flow.
9. Action reachability tests must find Partitura dispatch sites; classic UI
   cannot be the only proof that a command is reachable.

## 4. Feature flag and coexistence

### 4.1 Contract

- Key: `pg.ui.partitura` in the existing `PreferenceStore` (strings `"1"` =
  on; absent, `"0"`, or invalid = off). It is not part of `GameState`,
  journal, export or `canonicalState`.
- Read once in `src/entry/main.ts` before mounting; resolve a pure
  `resolveUiVariant(pref, route)` in `src/ui/ui-variant.ts`. No URL parameter
  is needed; browser tests set the preference before load.
- `Shell` keeps the classic route dispatcher when the variant is `classic`.
  When `partitura`, it lazy-loads `PartituraApp`; a load/mount failure falls
  back to the classic shell without modifying storage or game state.
- `PARTITURA_ROUTES` is an explicit allowlist. A route is added only when its
  screen slice passes its exit gate. Until then that route continues to use the
  classic screen. This prevents a half-built Partitura surface from being
  reachable.
- Enabling/disabling the flag takes effect on reload; the flag itself never
  writes `pg.game.v4` or any `partitura.*` key.
- Rollback must be user-operable before any opt-in release or default flip.
  PR-14 adds a visible localized classic/Partitura switch in both shells
  (classic `/help` screen and Partitura Help/menu), verifies writes with a
  read-back because `PreferenceStore.set` swallows storage errors, reports
  failure instead of claiming success, and PR-15 rehearses flag-off rollback
  before enabling the default. PR-15 default flip keeps the explicit classic
  opt-out; PR-16 observation keeps the classic UI and opt-out intact; PR-17
  legacy removal requires separate owner acceptance after observation.
  During earlier PRs the preference is test-only and no user rollout is
  enabled.
- Rollback: set the preference off and reload. Both shells read the same
  validated v4 state; no migration is reversed; backups/legacy keys are
  untouched.

### 4.2 Route map

Preserve production routes and deep links; add one host route for Суфлёр:

| Route | Partitura room | Notes |
|---|---|---|
| `/` | Partitura Home | script shelf, continue/status, version; preserves production Home capability |
| `/table` | Сцена | night/day/over, handoff overlay; allowlisted only after PR-13 |
| `/bag`, `/seat`, `/secrets` | Афиша / Setup | production setup sub-routes; Partitura may render contextual panels, but deep links stay valid |
| `/notes` | Суфлёр | new host Storyteller-notes room mapped to `state.notes`; PR-8 must add it to shell/Partitura resolver, `screenFromPath`, and `needsRestoredHandoff` preserve list; `/intel` remains separate |
| `/reference`, `/sheet`, `/help` | Словарь | production reference, role sheet and help data |
| `/player` | Player handoff + setup Names | standalone public minimal surface outside the host PartituraApp shell; production projection/claim/guards; serves setup Names/claim during `deal`/`seat` and public handoff when the flag is on; allowlisted after PR-9 |
| `/intel` | Player notebook | separate minimal privacy route; keep reachable, do not merge into host Суфлёр |
| `/changelog`, `/demo` | informational | preserve before default flip; Partitura styling in PR-14 |
| unknown path | `/table` | keep existing fallback behavior |

The Partitura navigation must preserve setup contextual routes:
`/bag`, `/seat`, `/secrets`, and the setup Names tab `/player` during
`deal`/`seat` phases, as required by production ADR 0010. `/player` must not
be hidden until the game starts.

A new accepted ADR must record this navigation model and supersede ADR 0010
when Partitura becomes the default; while the flag is off, ADR 0010 behavior is
unchanged.

### 4.3 Privacy and handoff threat model

**Protected assets.** Real roles and alignment, `shownRoleId` masks, shown
alignment, Grimoire contents, bluffs, red herring, setup info, reminders,
effects, notes and intel entries, journal/log payloads, step drafts, vote
counts, other players' hidden information, and any private Storyteller screen.

**Trust boundary and in-scope adversary.** The device is handed to a seated
player. In scope: the player can inspect the rendered page, accessibility tree,
DOM attributes, title, live region, portals, global banners, browser
back/forward history, deep links, reload, bfcache restore, tab switch,
visibility/pagehide, and can trigger failed storage writes. The public surface
must show only the selected player's number, name, cover, and their shown
role/information for the current authorized context; other seats may appear
only as safe projected names/seats where the production picker permits. No raw
`GameState`, `ShellPorts`, `GameSnapshot`, host shell, host notes,
`winner.reason`, or other seats' `shownRoleId` may reach public DOM,
attributes, accessible names, live regions or storage payloads.

**Fail-closed controls.** `/player` and in-place table handoff use their own
production guards (`pg.handoff.active` + `hold("/player")`;
`pg.table-handoff.active` + `beginTableHandoff`). If a guard cannot be written,
the handoff does not open. The public route mounts a dedicated
`PlayerHandoffPort` outside `ShellProvider`, uses field-whitelisted
projections, freezes the selected card/context, conceals on Escape, back,
visibilitychange, pagehide, bfcache restore or context mismatch, and restores
host only through explicit return. Body-level storage/language/update banners
are suppressed on public routes. No card/reveal payload or `revealed` stage is
persisted; reload restores cover/picker, never a revealed card.

**Out of scope and residual risk.** A player with browser DevTools, direct
storage inspection, filesystem access, a malicious extension, or physical
observation of the Storyteller screen can read or capture host data. Full
`pg.game.v4`, notes, `pg.stepDraft`, `pg.intel.tb.v1` and backups remain in
local storage during handoff in current production. This plan guarantees DOM
and UI isolation, not at-rest secrecy against a device owner with tools. If
at-rest secrecy is required, a separate storage-encryption/clear-on-handoff
ADR is a prerequisite and blocks privacy-sensitive handoff slices; the public
UI must not claim stronger secrecy.

**Tests.** Projection whitelist tests (including `winner.reason` absence), mask
tests (Drunk, Lunatic, Marionette, Goon, Bounty Hunter, borrowed roles),
DOM/accessibility/portal leakage checks, both guards separately, failed guard
storage, history/back/bfcache/reload, visibility/pagehide, global banners under
quota/corrupt/update states, and `/player` Names/claim flow in all three
locales.

## 5. Design-system and component architecture

- New tree: `src/ui/partitura/` with `App.tsx`, `shell/`, `screens/setup/`,
  `screens/table/`, `screens/notes/`, `screens/reference/`, `handoff/`,
  `components/`, `styles.css` (or CSS module imported by Vite).
- Scope light tokens under a Partitura root selector (`[data-ui="partitura"]`
  or equivalent) using `--pt-*` semantic names and `color-scheme: light`.
  Do not import `design/arena/candidate-3/styles.css`; do not overwrite
  production `--radius`, `--font-*`, `--color-*` or `html` scheme.
- Reuse production assets (`ports.roles.image`, `ports.assets.url`) and fonts
  already declared in `css/app.css`; no `../../../public/assets` prototype
  paths.
- Reuse production Radix `Dialog`/`DialogClose`; no native `<dialog>` string
  renderer or global `data-fk` innerHTML focus loop.
- Build one Partitura shell that owns topbar, three-section nav, skip link,
  main landmark, live region and dialog portal. Do not mount `ArcaneAppBar`,
  `SetupShell` or production `TableDock` inside it. Resolve the existing
  production `#screen`/nested-`main` landmark problem in PR-4: exactly one
  `main` per page, one screen `h1`, skip link first in tab order.
- Public handoff mounts outside the host shell using the dedicated
  `PlayerHandoffPort`; PR-9 also adds route-aware suppression for body-level
  `#storage-status`, `#language-status` and `#update-banner` so a storage,
  corrupt-save or service-worker status cannot show host chrome on `/player`.
  Tests cover those failure states while a public handoff is open.
- The two handoff guards stay separate and must be tested separately:
  the in-place table handoff uses `pg.table-handoff.active` /
  `beginTableHandoff` (accepts only `/table`, fails closed when
  `sessionStorage` cannot be written); `/player` uses `pg.handoff.active` /
  `hold("/player")` route buffering. Do not claim one failed-storage test
  covers both.
- Mobile action surface: one authoritative action footer (Partitura fixed
  above dock) selected by the shell; production `TableDock` must not coexist.
  Breakpoints: 390 primary, 320 edge, 768 tablet, 960 rail, 1120 two-column
  table, 1280 desktop.
- Reuse production headless modules and extract only what is shared:
  `useTableDrafts`, `step-context`, `step-draft`, table helpers, handoff
  helpers, `guidance`, projections, reference filter/data, diagnostics.
- **Subtract before adding:** do not port prototype engine/state/storage,
  prototype notes model, prototype reveal payload, local role data, or
  duplicated bag validation. Retire old presentation components per migrated
  screen only after the replacement passes its exit gate; delete the final
  legacy presentation after the default flip and observation period.

## 6. Dependency graph

```mermaid
flowchart LR
  P0["PR-0 plan + matrix"] --> P1["PR-1 flag + lazy mount seam"]
  P0 --> P2["PR-2 canonical handoff projection"]
  P1 --> P3["PR-3 Partitura tokens + primitives"]
  P3 --> P4["PR-4 shell + i18n + Home"]
  P4 --> P5["PR-5 Dictionary: reference/sheet/help"]
  P4 --> P6["PR-6 Setup: bag/script/library"]
  P2 --> P9["PR-9 Public handoff + Names /player"]
  P4 --> P9
  P6 --> P7["PR-7 Setup: secrets/start + Names claim"]
  P9 --> P7
  P4 --> P8["PR-8 Notes room + Intel preserve"]
  P4 --> P10["PR-10 Table controller + action adapter"]
  P9 --> P11["PR-11 Table night + private cards"]
  P10 --> P11
  P11 --> P12["PR-12 Table day/day-help/win"]
  P7 --> P13["PR-13 Table utilities + /table allowlist"]
  P8 --> P13
  P9 --> P13
  P12 --> P13
  P5 --> P14["PR-14 parity, a11y, i18n, rollout gate"]
  P6 --> P14
  P7 --> P14
  P8 --> P14
  P9 --> P14
  P13 --> P14
  P14 --> P15["PR-15 default flip (owner gate)"]
  P15 --> P16["PR-16 observation period + opt-out"]
  P16 --> P17["PR-17 legacy removal (owner gate)"]
```

## 7. Small verifiable PR sequence

Every PR keeps the flag off by default, preserves classic behavior, and adds
focused tests. `PARTITURA_ROUTES` advances only when the exit gate is green.
All Partitura integration PRs target the approved `v2` branch; `dev` and
`main` are not PR bases for this stack.

| PR | Scope | Depends | Exit gate (must be green) |
|---|---|---|---|
| **PR-1** | Add the UI-only `pg.ui.partitura` preference contract, pure `resolveUiVariant`/route allowlist module (allowlist empty), flag docs, and the minimal non-test-entry production-build smoke harness (builds normal `index.html` without test-entry, boots root with flag off, checks no console/page errors and classic fallback). The lazy shell seam is wired in PR-4 when the first Partitura screen exists. | PR-0 | Unit tests for default/invalid/on/off; flag off does not load Partitura or write `pg.game.v4`/`partitura.*`; classic focused cases remain green; minimal production-build smoke harness passes against `npm run build` output. |
| **PR-2** | Establish canonical public handoff boundary: promote/extend `projectSeats`/`revealedSeat`/`handoffSession` into application read models, add `PlayerHandoffPort` and safe public summary (never `winner.reason`), migrate legacy `/player` to the port, and add a whitelist+isolation test. This is a behavior-preserving public-boundary refactor, not “no behavior change” for internals. | PR-0 | Existing projection/privacy tests + session/mask/side tests; new port test proves the public component receives no `ShellPorts`/raw state and no `winner.reason`; privacy browser cases green. |
| **PR-3** | Scoped Partitura design tokens + primitives (`Button`, `Field`, `Panel`, `Dialog`, `LiveRegion`, focus/contrast/reduced-motion rules) under `[data-ui="partitura"]`; no route mount. | PR-1 | Component/a11y tests; token collision audit; no classic style diff; contrast checks on primitives. |
| **PR-4** | Partitura host shell, route map, topbar, 3-section nav, single-main/skip-link semantics, live region, wire flag resolver + lazy shell seam, i18n foundation (`partitura.*` in RU/EN/AZ), **Partitura Home** (`/` allowlisted). | PR-1, PR-3 | Flag-off/classic unchanged; flag-on `/` in RU/EN/AZ at 320/390/768/1280; one main/h1/live; fallback classic if lazy fails; Home capabilities preserved. |
| **PR-5** | Dictionary room: reference search/filter/detail, role sheet/composition/tips, night order, help/legend from production data (`/reference`, `/sheet`, `/help`). | PR-4 | No store mutation; all locales/no hardcoded strings; production reference/tips parity tests; 320-1280 overflow/a11y checks; routes allowlisted. |
| **PR-6** | Setup core: script selection/import, count/composition/modifiers/presets, bag/search/replace/reroll/swap/repair, saved bag/pool library, roster/order (`/bag`) via `bagUpdate`/`setOrder`/`ports.library`. | PR-4 | Setup command tests; no per-player pre-deal role/name mutation; engine validation; custom script/jinx status; RU/EN/AZ; `/bag` allowlisted. |
| **PR-7** | Setup secrets/start: bluffs/red herring/Drunk mask/forDrunk info/obligations/reminders/Fabled/modifiers, deal/seat/claim/startNight flow using existing product commands; relies on PR-9 `/player` Names/claim route (no mixed-shell fallback); routes `/secrets`, `/seat`. | PR-6, PR-9 | Engine `setupErrors`/`secretsErrors` drive UI; 5-6 player zero bluffs; no local validation; `dealGame`→`claimSeat`→`startNight`; Names `/player` works flag-on; reset uses `newGame`/`bagUpdate`; `/secrets` and `/seat` allowlisted. |
| **PR-8** | Notes/Суфлёр room mapped to production `state.notes` + `NotesDraft` at `/notes`; preserve `/intel` private notebook separately; no per-note localStorage model. Add `/notes` to `screenFromPath`, shell/Partitura resolver and `needsRestoredHandoff` preserve list. | PR-4 | `setNotes`/flush/export/reset semantics tests; `/intel` still isolated; deep-link/reload/bfcache on `/notes` stays notes, never redirected to `/player`; RU/EN/AZ; `/notes` allowlisted; no `partitura.notes.v1`. |
| **PR-9** | Partitura public handoff + setup Names route `/player` over `PlayerHandoffPort` (projection/claim/side), shared public `HandoffSurface`, production `/player` route guard (`pg.handoff.active` + `hold("/player")` buffering); no card persistence; route-aware suppression of body-level global banners (`#storage-status`, `#language-status`, `#update-banner`) on public mode. | PR-2, PR-4 | Privacy cases: masks (Drunk/Lunatic/Marionette/Goon/Bounty/borrowed), no host DOM/global banners in normal/quota/corrupt/update states; `/player` guard/reload/back/bfcache separately tested; focus/headings, RU/EN/AZ; Names/claim during deal/seat works; `/player` allowlisted. |
| **PR-10** | Partitura table controller/action adapter: production command mapping for setup/table/day/meta, preview identity, drafts, follow-up/choice handling; pure tests, no route mount. No vote-ledger buffer. | PR-4 | Unit tests assert every table intent maps to a product command/store method or an existing production action helper (including the documented Shabaloth/Sweetheart internal paths); no new direct internal calls; rejected/choice/followUp/no-prefill; action-reachability updated; no local rule helpers. |
| **PR-11** | Table night room: circle/cue/podium/night step controls, target/pair/legal bounds, private cards and in-place table handoff over production `privateContext`/`beginTableHandoff` guard (only `/table`, fail-closed sessionStorage); no `/table` allowlist yet. | PR-9, PR-10 | Component/controller tests for step queues, choices, registration, redirect, heir, reveal masks, outcome cards via `completeNightStep`; table-handoff guard/visibility/focus tests separate from `/player` `hold` guard; no local night calculations. |
| **PR-12** | Table day/over: shipped production day path (`setVoteCount`/`setDeadVoteUsed`/`executeByDecision`), day-help role forms including the existing day Sweetheart `completeStep` action path, host actions, corrections, generic reveal picker, engine win/review. No general nomination/vote ledger. | PR-11 | Day command tests for production path, Virgin/Slayer/Artist/... forms and day Sweetheart via existing helper; Amnesiac hint panel; Mastermind/Vortox/Evil Twin/Mayor; no local winner math; command-scope remains green; component tests. |
| **PR-13** | Table utilities and allowlist: traveller add (night/day)/exile (day only), grimoire/log/player sheet/queue, export/import/duplicate recovery, timer/guided/rule sheet, BMR/SnV outcome forms via existing production action paths including Shabaloth grandmother return (`recordBmrOutcome` helper) and `completeNightStep`; add `/table`. | PR-7, PR-8, PR-9, PR-12 | Full Partitura table browser cases flag-on; flag-off classic unaffected; timers/guided; export/import cross-UI round trip; privacy; `/table` allowlisted. |
| **PR-14** | Completeness and release-readiness gate: `/changelog`, `/demo`, `/intel` frames (or explicit preserved classic routes), full RU/EN/AZ audit, 320/390/768/960/1120/1280, contrast/focus/reduced-motion, add mandatory localized classic/Partitura switch with read-back validation and rollback rehearsal, extend PR-1 production-build smoke harness to full parity surfaces, update ADR/README/CHANGELOG. | PR-5..PR-13 | Classic suites with flag off + Partitura parity/browser cases; scenarios; `npm run verify`; extended production-build smoke harness; no raw keys/Cyrillic in EN/AZ; switch read-back and flag-off rollback; all privacy/accessibility gates; owner review. |
| **PR-15** | Default flip owner gate: only after PR-14 green and separate owner acceptance, default preference becomes Partitura; keep explicit visible classic opt-out; do not remove classic UI. | PR-14 + separate owner acceptance | Production-build smoke in default-on and opt-out paths; default flip and opt-out rollback rehearsal; no classic deletion; all parity/privacy/a11y gates green. |
| **PR-16** | Observation period: default-on Partitura with explicit classic opt-out, classic UI retained, collect parity/privacy/operations evidence; no legacy deletion. | PR-15 | Observation duration/owner exit criteria; regression and privacy evidence; opt-out path remains green; no deletion before separate legacy-removal acceptance. |
| **PR-17** | Legacy removal owner gate: only after PR-16 observation is accepted, remove classic presentation and flag plumbing; legacy removal ends the classic opt-out path. | PR-16 + separate owner acceptance | Owner acceptance record; production-build smoke; full release verification; no classic code deletion before this gate. |

Large PRs may be decomposed into additional stacked slices when each slice has
its own issue, acceptance gate, parity-matrix evidence and dependency-graph
update. Decomposition must preserve the same test strength and scope; it does
not require re-approval of this plan.

## 8. Verification gates

Per PR while the flag is off:

- `npm run check:fast`.
- Targeted `node --test` files for changed pure/store/read-model modules.
- Focused browser cases for the migrated Partitura surface and the classic
  case of any shared module (`verify.ts focused <case>`).
- A filtered scenario when a rule flow changes; never weaken a test or edit a
  rule to pass.

Before a route is allowlisted or the default flips:

- Flag-off classic paths and flag-on Partitura paths for the route, in
  RU/EN/AZ; existing classic selector suites run with the flag off, while
  Partitura parity/browser cases own the flag-on surface.
- `npm run completion`; `npm run verify`; full classic browser and scenario
  suites with flag off; Partitura browser cases; `verification:all` as a
  source-test/mutation gate. The current browser/scenario runners build with
  `vite build --mode test`; PR-14 adds the explicit non-test-entry
  production-build smoke harness, and only that harness plus source gates may
  be claimed as production-build coverage.
- Flag contract tests: default off, invalid off, lazy fallback, flag toggle
  byte-identical `pg.game.v4`, no `partitura.*` keys; localized switch write
  read-back and a user-visible flag-off rollback rehearsal before default flip.
- Cross-UI continuity: Partitura → classic reload and classic → Partitura
  reload; export/import round-trip between both; undo/redo journal parity;
  one writer with store revision/cross-tab behavior.
- Privacy: production projection shapes, masks, the `/player` `pg.handoff.active`
  guard and in-place `pg.table-handoff.active` guard tested separately,
  visibility/bfcache/reload, failed guard fail-closed paths, global host
  banners suppressed in public mode, and no `winner.reason` on public surfaces.
- Persistence: v2/v3 migration once/idempotent, corrupt backup protection,
  quota rollback, cross-tab adoption, step-draft recovery, duplicate recovery.
- Localization/accessibility: all keys present in three locales, no raw keys
  or Russian literals in EN/AZ, long labels/reflow at 320–1280, one main/h1,
  skip link, focus restoration, contrast, reduced motion, 44px targets.
- Command parity: every Partitura action reachable via product commands/store
  methods; internal aliases are never UI actions; no prototype command or
  local rule calculation remains in the Partitura tree.

## 9. Owner approvals, remaining gates and risks

Approved by the owner:

1. Суфлёр uses production `state.notes` and `NotesDraft`; Intel remains an
   independent private interface and is not merged into Суфлёр.
2. The new navigation ADR is approved; existing routes and deep links are
   preserved, including `/player` Names during `deal`/`seat`, `/intel`,
   `/bag`, `/seat`, `/secrets`, `/reference`, `/sheet`, `/help`, `/changelog`,
   `/demo`, and the new host `/notes`.
3. Production day path is preserved: nominations/votes remain in person; app
   records vote notes and execution result via `setVoteCount`/`setDeadVoteUsed`/
   `executeByDecision` plus day-help commands; no general vote ledger.
4. Production `deal`/`seat`/`claimSeat` naming flow is preserved; setup
   handoff is deferred; no setup name mutation command is added by UI work.
5. Every existing function and control must be available in the new interface;
   informational routes stay reachable during opt-in and receive Partitura
   frames before default flip where required.
6. Hidden information must never reach public screens under the threat model
   in section 4.3. At-rest secrecy against DevTools is explicitly out of scope
   until a separate storage ADR says otherwise.
7. The minimal production-build smoke harness is delivered in PR-1; PR-14
   extends it to the full parity surfaces.
8. Default flip, observation period and legacy removal are separate owner
   gates. Classic UI is not removed before the observation period completes;
   an explicit user opt-out remains after default flip.

Remaining owner gates:

- **Default flip (PR-15):** separate owner acceptance after PR-14 is green;
  default becomes Partitura with the visible classic opt-out retained.
- **Observation completion (PR-16):** owner reviews parity/privacy/operations
  evidence and accepts ending the observation period; no legacy code is
  deleted during this gate.
- **Legacy removal (PR-17):** separate owner acceptance after observation;
  only then remove classic presentation and flag plumbing.
- **At-rest privacy:** if the owner requires protection from DevTools/storage
  inspection during handoff, approve a separate storage/threat-model ADR
  before privacy-sensitive slices; it is not satisfied by UI work.

Non-blocking risks tracked by the plan:

- New commands/ruleset versions would break seamless flag-off rollback; this
  plan uses only existing commands and schema. Any exception needs an ADR and
  replay compatibility tests.
- Existing production accessibility defects (nested `main`, missing skip link,
  missing night/day/seat-editor `h1`, low-contrast secondary states, desktop
  small targets) must be fixed in the shell/screen slices, not inherited.
- Browser/scenario suites use test-mode builds; PR-1 adds the minimal
  production-build smoke harness and PR-14 extends it before default flip.
- Large PRs may be decomposed into additional stacked slices when each slice
  has its own issue, acceptance gate, matrix update and dependency-graph
  update; this does not relax tests or require owner re-approval of the plan.
