# Partitura functional parity matrix

Status: research baseline for the integration plan. No production code has
changed. `Production` is the current Grimoria UI and engine; `Prototype` is
`design/arena/candidate-3`. Status: **P** present, **~** partial or different,
**M** missing. The final column names the plan slice that closes the gap.

## Shell, navigation, home, global preferences

| Capability / control | Production evidence | Prototype | Integration requirement / slice |
|---|---|---|---|
| Four primary sections, contextual tabs, real routes, back/deep links | `src/ui/navigation.ts:41-88`, `src/ui/shell.tsx:1-170`, `src/ui/components/arcane/app-bar.tsx:61-138`, `src/ui/partitura/shell` | ~ three persisted rooms, no routes (`app.js:1719-1762,3779-3788`) | Keep routes as source of truth; PR-4 adds Partitura shell with three sections and route-aware lazy seam; classic shell stays default |
| Home: continue game, phase/status, script shelf, first-night preview, version | `src/ui/screens/home.tsx:118-535`, `src/ui/partitura/screens/home/HomeScreen.tsx` | M no home | Partitura Home in PR-4 over production read models/catalogs; preserves all existing home links/capabilities |
| Language switch RU/AZ/EN and localized role catalog/UI | `src/ui/components/language-switch.tsx:19-44`, `src/ui/partitura/shell/PartituraShell.tsx`, `src/ui/i18n/strings.ts:1-60`, `src/ui/i18n/translate.ts:290-435` | M Russian-only; hardcoded `app.js` and `catalog.js` | Every Partitura string/aria/title via catalogs; PR-4 adds `partitura.*` keys and shell switch; per-screen slices; final gate PR-14 |
| Changelog and version history | `src/ui/screens/changelog.tsx:1-123`, `src/ui/partitura/screens/changelog/ChangelogScreen.tsx` | M | Preserve route; PR-14 renders the repository changelog inside the Partitura frame; classic `/changelog` remains available flag-off |
| Teaching demo `/demo` | `src/entry/main.ts:41-44`, `src/entry/screens/demo.ts:323` | M | Preserve route/capability; PR-14 keeps `/demo` as an explicit classic route with its isolated flow and shared app bar, reachable flag-on and flag-off |
| Contextual preferences: last tabs, sheet filters, guided mode, step draft | `src/ui/navigation.ts:41-88`, `src/ui/screens/sheet.tsx:132-187`, `src/ui/screens/table/step-draft.ts:1-42` | M; prototype uses `game.room` and `partitura.*` | Use `PreferenceStore` (`pg.*`), no `partitura.*`; guided/timer in PR-13; nav in PR-4 |
| Help/rules walkthrough and legend | `src/entry/screens/help.ts:1-94` | ~ 8 bullets only | Merge into Dictionary/Help using production help keys; PR-5 |
| Offline PWA and service-worker update flow | `src/entry/offline.ts:1-163`, `index.html:18` | M static prototype | Preserve existing production update/storage banners in Partitura shell; PR-4/14 |
| Feature flag / rollback | `src/ui/ui-variant.ts`, `src/ui/ui-preference.ts`, `src/application/ports/index.ts:23-27` | none | `pg.ui.partitura` preference + lazy shell + route allowlist; PR-14 adds the localized switch in classic `/help` and Partitura Help/menu, validated write/read-back with visible failure, and flag-off/flag-on rollback rehearsal without touching `pg.game.v4`; default remains off; PR-15/16 own flip and opt-out |

## Setup: script, bag, seats, secrets

| Capability / control | Production evidence | Prototype | Integration requirement / slice |
|---|---|---|---|
| Seven bundled scenarios and custom script selection | `src/ui/screens/bag.tsx:2820-3038`, `src/core/model/scripts.ts` | ~ seven scripts; stale `SCENARIO` after reload (`app.js:1867-1873,3356-3389,155,562`) | Use production script model and `bagUpdate`; fix stale script by deriving from state; PR-6 |
| Custom script import: file, URL, clipboard/text; parser, manual-only, mixed, jinx reporting | `src/ui/screens/bag.tsx:2820-3038`, `src/core/model/script-definition.ts`, `docs/official/jinxes.json` | ~ file/paste only; no URL/jinx/status (`app.js:3041-3119`) | Port production parser and compatibility/jinx status; PR-6 |
| Count 5–15, legal composition, modifiers, presets/suggestions, random bag | `src/ui/screens/bag.tsx:2320-2700`, `1580-1980`, `src/core/model/rules.ts` | ~ first preset only; Godfather/Balloonist not modeled (`app.js:412-430`) | Bind to production `bagUpdate`/presets/rules; PR-6 |
| Full 92-character picker, search, replace role, duplicate guard | `src/ui/screens/bag.tsx:2320-2700`, `src/ui/ports.ts:225-228` | P for TB slice; inline table overrides canonical names (`app.js:22-45,90-111`) | Use `ports.roles` and production catalog only; remove inline `ROLES`; PR-6 |
| Reroll/swap role, pool editing, repair, clear bag, bag undo | `src/ui/screens/bag.tsx:2320-2700,2380-2395` | ~ replace only; no reroll/swap/pool/repair/clear | Port production bag tools; PR-6 |
| Saved named bags/pools, library export/import | `src/ui/screens/bag.tsx:3050-3184`, `src/infrastructure/library/bag-library.ts` | M | Add library UI over existing `ports.library`; PR-6 |
| Player names, seat order, drag/shuffle, role visibility, load saved order | `src/ui/screens/seat.tsx:350-560`, `src/ui/screens/bag.tsx`; names only via `claimSeat` after deal (`src/core/engine/setup.ts:627-650`) | ~ up/down; pre-deal name editing with no production command (`app.js:1854,1938-1945`) | Preserve production bag/order/claim flow; no setup name mutation command unless separately approved; PR-6/7 |
| Bluffs, red herring, Drunk mask, special setup tokens (Lunatic, Bounty Hunter, Marionette, Evil Twin, etc.) | `src/ui/screens/secrets.tsx:280-760`, `src/ui/screens/bag.tsx:1580-1980` | ~ WW/Chef/Empath/red herring/Drunk only; always 3 bluffs (`app.js:1952-2045`) | Bind to production `setupErrors`/`secretsErrors`; bluffs 0 at 5–6 players; special tokens; PR-7 |
| First-night info: Washerwoman, Librarian, Investigator, zero, `forDrunk` | `src/core/engine/setup.ts:343-374`, `src/core/commands/contracts.ts:111-165` | ~ WW only; Chef/Empath computed locally (`app.js:360-410`) | Use product `setSetupInfo` path (zero/forDrunk semantics); internal `setSetupInfoZero` is not a UI action; Chef/Empath computed at wake; PR-7 |
| Secrets obligations/checklist/reminders, setup validation, start gating | `src/ui/screens/secrets.tsx:280-760`, `src/core/engine/setup.ts:33-379`; engine-internal `autoSecrets` is not a UI action | ~ no checklist/reminders; local setup validation (`app.js:432-494`) | Port checklist/reminders and surface engine `setupErrors`/`secretsErrors`; use product setup commands; PR-7 |
| Fabled selection | `src/ui/screens/bag.tsx:457-480`, `src/core/engine/setup-commands.ts:538-553` | P basic add; all 14 shown alike (`app.js:1825-1848`) | Bind to `bagUpdate.fabled`; expose real support of sentinel/revolutionary vs manual markers; PR-7 |
| Travellers: add (night/day), alignment, exile (day only), once-per-day/survive/fail | `src/ui/screens/table/dialogs.tsx:668-843`, commands `addTraveller`/`exileTraveller` | ~ core present, but allows add in setup and local mutation (`app.js:3121-3189`) | Use commands; add only night/day, exile day-only; never setup; preserve win/threshold semantics; PR-13 |
| Deal/start flow: `deal` and `seat` phases, `dealGame`, `claimSeat`, `startNight` | `src/core/engine/setup.ts:448-625`, `src/core/engine/setup-commands.ts:41-75` | ~ jumps directly to night; local validation (`app.js:1232-1250`) | Handle all production phases; `dealGame`→`claimSeat` (Names `/player`)→`startNight`; no direct `startGame`; PR-7/9 |
| Reset/new-game semantics | `newGame` command (`src/core/engine/setup-commands.ts:885-899`) | ~ preserves script/names/Fabled (`app.js:724-770`) | Use `newGame`/`bagUpdate resetRoster`; confirm destructive change; PR-7 |
| Setup validation and destructive-edit confirmation | `src/core/engine/setup.ts:33-379`, `src/ui/screens/bag.tsx:455,578,702,990,2373` | ~ subset validation (`app.js:432-494`) | Engine validation only; show localized reasons; PR-6/7 |

## Table, night, day, Storyteller controls

| Capability / control | Production evidence | Prototype | Integration requirement / slice |
|---|---|---|---|
| Seat ring, role/team/status badges, dead/seated state, dawn report, nomination/vote/threshold hub | `src/ui/screens/table/ring.tsx:50-506` | ~ ring/cue, no dawn report or production hub | Use `tableProjection`/`seatProjection`; PR-11/12 |
| Dock: phase, timer, undo/redo, roster, menu, next wake, effects, blockers, consequences, warnings, manual-script warning | `src/ui/screens/table/dock.tsx:42-646` | ~ topbar undo/redo/menu, no dock/effects/blockers/timer | Rebuild dock from production projections; single action surface; PR-11-13 |
| Night queue: current step, skip, reset step, complete, no invented manual “mark done” | `src/core/engine/night.ts:912-954,2175-2274`, `src/ui/screens/table/cards.tsx:239-720` | ~ demo queue; generic manual fallback; `advanceStep` local (`app.js:513-580,1271-1308`) | Render production queue; use `completeNightStep`/`skipStep`; no generic manual completion; PR-10/11 |
| Target/pair selection, legal dead targets, self restrictions, target bounds, Po/no-one | `src/ui/screens/table/cards.tsx:239-720`, `dialogs.tsx:395-562` | ~ TB subset; dead targets allowed; no no-one/reset/bounds | Bind to `stepContext`/preview/`completeNightStep`; PR-11 |
| False information (WW/Chef/Empath/FT/UT/RK/Drunk/Vortox, etc.) | `src/core/engine/information.ts`, `host-choice.ts`, `src/ui/screens/table/cards.tsx:648-740` | ~ subset; Drunk only automated info masks; Ravenkeeper skipped (`app.js:517-559,902-925,1252-1268`) | Prompt on `requires-storyteller-choice`; show only engine options; never prefill; PR-11 |
| Spy/Recluse registration | `src/core/engine/host-choice.ts:340-402`, `information-facts.ts:31-108` | ~ poisoned registrations conflict with engine; broad values (`app.js:818-875`) | Use `registrations` and day flags; no registration for impaired registrant; PR-11/12 |
| Mayor redirect and attack-source decisions | `src/core/engine/death.ts:394-470`, `cards.tsx:960-1260` | ~ only Imp; wrong `none` semantics (`app.js:1011-1032,2307-2312`) | Use `redirectId: "none"` = Mayor dies; all attack sources; PR-11 |
| Demon succession, Scarlet Woman, automatic single-Minion heir, explicit heir follow-up | `src/core/engine/death.ts:306-352,652-675`, `src/ui/screens/table/cards.tsx:159-230` | ~ partial local logic (`app.js:960-1045,1433-1490`) | Use engine `followUp` + `chooseDemonHeir`; PR-11/12 |
| BMR/SnV outcomes: Tinker, Sailor/Innkeeper, Shabaloth, Po, Pukka, Godfather, Evil Twin, Vortox, etc. | `src/core/engine/commands.ts`, `src/ui/screens/table/cards.tsx:960-1260` | M as automation; manual steps only | Port production outcome forms; normal outcomes via `completeNightStep`/production flow; reuse existing Shabaloth grandmother-return helper (`recordBmrOutcome`) unchanged; no new direct internal calls; PR-11/12/13 |
| Day loop: execute recorded result, no-execution option, end day | `src/core/engine/day.ts`, `cards.tsx:1300-1370`, `dialogs.tsx:845-940`, `docs/audits/verification-gates/command-scope.json` | ~ binary nomination/vote ledger; local stage machine (`app.js:1367-1507`) | Follow shipped product decision: nominations/votes stay in person; app records `setVoteCount`/`setDeadVoteUsed` notes and result via `executeByDecision`, then `endDay`; no general ledger without separate ADR/command-scope update; PR-12 |
| Vote notes: per-player count, dead-vote token restore, day-help forms, Butler/Virgin | `src/ui/screens/table/dialogs.tsx:845-940`, `helpers.ts:536-670`, `cards.tsx:1591-1678` | ~ yes/no toggle only; no manual count/dead-vote restore (`app.js:1408-1432`) | Use `setVoteCount`/`setDeadVoteUsed` and production day-help commands; no per-vote toggle command; PR-12 |
| Virgin nomination trigger and day role forms: Slayer, Artist, Fisherman, Alsaahir, Amnesiac hint, Savant, Gossip, Goblin, Juggler, Moonchild, Klutz, Sweetheart, Mastermind | `src/ui/screens/table/helpers.ts:536-670`, `cards.tsx:1591-1678,1970-2660` | M; role text only | Port production day-help forms/commands; Amnesiac is a hint panel with no dispatch; day Sweetheart reuses existing `completeStep` action path; Mastermind is engine-owned; PR-12 |
| Host actions: madness review, abnormal ability mark, Tinker day death, manual winner | `cards.tsx:1591-1678`, `helpers.ts:616-670`, command `setWinner` | ~ manual winner only (`app.js:3238-3253`) | Port host actions; `setWinner` only for host declaration; PR-12 |
| Win conditions and review: engine-owned Demon dead, two alive, Saint, Mayor, Mastermind, Evil Twin, Vortox, Klutz, etc. | `src/core/engine/death.ts:588-760`, `cards.tsx:2850-2947` | ~ local subset (`app.js:1433-1490,3238-3253`) | Remove local win logic; render `state.winner`/review; PR-12 |
| Corrections: alive, role, twin, shown, reminder, effect, clear-winner, recover claim | `src/ui/screens/table/dialogs.tsx:1355-1643`, command `manualCorrection` | ~ role/alive only (`app.js:3201-3235`) | Separate `manualCorrection` commands with reason; PR-12/13 |
| Full game log with filters/grouping/timestamps | `src/ui/screens/table/log.tsx:1-171`, `event-log.tsx` | ~ basic modal/preview, 220 cap | Use production log/event projection; PR-13 |
| Generic Storyteller reveal tool: placard, alignment, role, recipient | `src/ui/screens/table/reveal.tsx:321-547` | M | Port reveal picker/cards using `PrivateReveal`; PR-12/13 |
| In-table rules/role sheet | `src/ui/screens/table/cards.tsx:342,562,574`, `rule-sheet.tsx` | M | Add role/rule sheet entry; PR-13 |
| Per-step drafts and recovery (`pg.stepDraft`) | `src/ui/screens/table/step-draft.ts:1-172` | ~ transient `ui.sel`, no recovery | Reuse production drafts; PR-10/11 |
| Timer and guided mode | `src/ui/screens/table/frame.tsx:227-239`, `table/index.tsx:54-55,477-482` | M; unused `TIMER_KEY` | Add timer and `pg.guided` preference; PR-13 |

## Handoff and privacy

| Capability / control | Production evidence | Prototype | Integration requirement / slice |
|---|---|---|---|
| `/player` public seat picker, name claim, side choice, role card | `src/ui/screens/player.tsx:1-361`, `src/ui/player-handoff-port.ts`, `src/application/read-models/player-handoff.ts:1-190` | M; host-driven handoff only | Partitura public screen over canonical projection/claim; PR-2 migrated `/player` to port; PR-9 |
| Host-triggered table handoff: cover→reveal→conceal→return, frozen context, auto-hide | `table/index.tsx:112-175,265-283,330-370`, `parts.tsx:35-70`, `infrastructure/routing/history-router.ts:15-160` | ~ prototype persists `{playerId,reveal,stage}`; no visibility/back guards (`app.js:209-232,1550-1697`) | Rebuild on production guards/projections; no card/reveal in storage; PR-9/11 |
| Shown-role masks: Drunk, Lunatic, Marionette, Goon, Bounty Hunter, borrowed roles | `cardRoleId`/`stepCardRoleId` (`helpers.ts:400-465`), `src/application/read-models/player-handoff.ts:39-115`, `reveal.ts` | ~ Drunk mask only (`app.js:3593-3598`) | Use `cardRoleId`/`shownAlignment`/`PrivateReveal`; never raw role; PR-9/11 |
| Public projections and isolation | `publicGameView` (`core/model/state.ts:457-493`), `publicGameSummary`/`projectHandoff` (`src/application/read-models/player-handoff.ts`), `publicSeats` (`seat-projection.ts:15-30`), `PlayerScreen({ port })`; global banners `index.html:13-24` | ~ replaces `#app` only; `body.is-public` CSS; raw game reads (`app.js:1645-1685`) | Use `PlayerHandoffPort`/`projectSeats` mounted outside host provider; whitelisted public summary without `winner.reason`; unmount host and suppress body-level global banners; PR-2 promoted projection/port and removed `winner.reason`; PR-9/11 |
| Setup handoff from player card | not supported; `beginTableHandoff` accepts only `/table` (`history-router.ts:34`) | P prototype-only | Defer; requires explicit guard/privacy decision; not in initial parity |
| Reload/back/bfcache/visibility guards and failed storage | `history-router.ts:15-160`, `entry/page-restore.ts`, `player.tsx:60-129`, browser privacy cases | ~ missing guards; failed stage write only warns (`app.js:209-227,3476-3482`) | Test two guards separately: `/player` `pg.handoff.active`/`hold` buffering and in-place `pg.table-handoff.active`/`beginTableHandoff` fail-closed only `/table`; PR-9/11 |
| Private player notebook `/intel` | `src/ui/screens/intel/index.tsx:1-491`, `intel/setup.tsx:1-145`, `editor.tsx:1-180`, `dossier.tsx:1-188`; `pg.intel.tb.v1`; roster setup, self seat/token, rounds/entries/claims/guesses, dossier, poison candidates, recovery | M; prototype notes are not intel | Preserve `/intel` as a separate minimal classic privacy surface with all notebook capabilities and no host shell or game subscription while the flag is on; PR-8/14 |

## Notes, reference, help

| Capability / control | Production evidence | Prototype | Integration requirement / slice |
|---|---|---|---|
| Storyteller game notes (`state.notes`, `setNotes`, export, reset clears) | `src/core/engine/setup-commands.ts:873-877`, `src/ui/notes-draft.ts`, `table/frame.tsx:20-121` | ~ separate `partitura.notes.v1` per-note CRUD survives reset (`app.js:654-662,2674-2793`) | Map Суфлёр to production `state.notes` + `NotesDraft` at `/notes`; add `/notes` to `screenFromPath`/resolver/`needsRestoredHandoff`; PR-8; no `partitura.notes.v1` |
| Per-note observations/suspicion/player links (candidate-only UX) | no equivalent; production intel is separate | P candidate-only | Do not invent storage; optional later product feature/ADR; PR-8 note |
| Dictionary role sheet: scenario tabs, traveller toggle, composition, night order, tips | `src/ui/screens/sheet.tsx:200-500`, `sheet-scenarios.ts`, `sheet-tips/` | ~ Dictionary partial; no composition/tips/travellers toggle | Port production sheet data into Dictionary; PR-5 |
| Reference search/filter/detail: rules, facts, reminders, registrations, support counts, jinx links | `src/ui/screens/reference/index.tsx:360-781`, `reference/data.ts:31-37`, `reference/filter.ts` | ~ catalog ability/rank/art; inline RU names override canonical; EN search broken for merged roles (`app.js:22-45,2796-2918`) | Use production catalog + reference datasets and localized search; PR-5 |
| Help/legend | `src/entry/screens/help.ts` | ~ 8 bullets | Production help content in Dictionary/Help; PR-5 |

## Persistence, export, recovery, history

| Capability / control | Production evidence | Prototype | Integration requirement / slice |
|---|---|---|---|
| Canonical save `pg.game.v4`, revisions, journal, fingerprints, replay | `src/core/model/state.ts:81-84`, `src/application/store/create-game-store.ts:47-104,697-887` | ~ `partitura.game.v1`, snapshot history, no journal (`app.js:265-300,582-722`) | Discard prototype storage; render/drive production store only; PR-1 onward |
| Existing save compatibility: v2/v3 migration, corrupt backup, pending backup protection, quota rollback | `create-game-store.ts:242-520`, `local-game-storage.ts:6-70` | ~ simpler backup/corrupt (`app.js:631-678`) | No schema change; surface existing status; PR-1/4 tests |
| Export `pocket-grimoire` v4 with secret warning/download/copy | `table/dialogs.tsx:1645-1715`, `core/model/state.ts:1658-1675` | ~ `grimoria-partitura` v1 download only (`app.js:3273-3311`) | Use `store.exportGame`; add copy/warning; PR-13 |
| Import with validation, journal integrity, duplicate recovery | `table/dialogs.tsx:1716-1845`, `duplicate-recovery.ts:16-38` | ~ weak local validation (`app.js:3312-3330`) | Use `store.importGame` and duplicate recovery; PR-13 |
| Step-draft recovery and cross-tab adoption | `table/step-draft.ts`, `create-game-store.ts:186-205,647-672` | M | Reuse production drafts/store watch; PR-10/11 |
| Undo/redo from journal, blocked reason, persistence | `entry/store.ts:76-101`, `create-game-store.ts:783-878` | ~ 40 snapshots in `partitura.history.v1` (`app.js:647-723`) | Use `ports.history`; no snapshot stack; PR-10 onward |
| Toolbar/topbar undo/redo controls and state | `table/dock.tsx:231-266`, `bag.tsx:2373-2377`, `seat.tsx:515-520` | P functional but wrong source | Production history adapter; PR-4/10 |

## Infrastructure and quality gates

| Capability / control | Production evidence | Prototype | Integration requirement / slice |
|---|---|---|---|
| Feature flag/default-off rollback + opt-out | no flag; preferences separate | none | `pg.ui.partitura` + lazy shell + route allowlist; PR-1; PR-14 adds the localized switch with validated write/read-back and rollback rehearsal in classic `/help` and Partitura Help/menu; default-on flip with explicit classic opt-out in PR-15; opt-out retained through PR-16; removal only after PR-17 owner gate |
| Production-build runtime smoke | `scripts/production-smoke.ts` + `npm run smoke:production` | none | PR-1 adds minimal non-test-entry harness; PR-14 extends it to flag-off classic routes, flag-on Partitura parity routes, preserved `/demo` `/changelog` `/intel`, unknown fallback, EN/AZ catalog audit without raw keys/Cyrillic and the switch read-back/rollback path; PR-15/16 verify default and opt-out paths |
| Accessibility: one main, skip link, headings, live regions, focus, reduced motion, contrast, 44px | `index.html:25`, `css/app.css:322-354`, `src/ui/partitura/components` (`[data-ui="partitura"]` tokens/primitives), `table/dock.tsx:212`, gaps noted in A11y research | ~ good candidate but clipped/secondary; hardcoded RU; `role=status` duplication; no roving ring | Fix shell semantic model in PR-4; PR-3 adds scoped focus/contrast/44px/reduced-motion primitives; per-screen a11y gates; global contrast/focus audit PR-14 |
| Responsive: 320/390/768/960/1120/1280, safe areas, single action surface | production ad-hoc breakpoints; `TableDock` always visible | ~ clean 560/960/1120/1280; fixed actions assume dock; two action surfaces if combined | Partitura shell owns layout; remove `TableDock` duplication; PR-4/11/14 |
| Localization parity RU/EN/AZ for all strings/aria/titles/search/dates | `strings.test.ts`, `role-catalog.test.ts`, `reference-data.test.ts`, `tips-data.test.ts`, scenarios | M; 827 Cyrillic literals; inline data | Add `partitura.*` keys in all three; per-screen tests; PR-14 adds a catalog audit test and production smoke for no raw keys/Cyrillic in EN/AZ |
| Regression gates: unit/store/engine, browser, scenarios, acceptance, mutation | `package.json:11-32`, `scripts/verify...`, CI workflows | external arena audit only, not in repo pipeline | Add focused Partitura browser cases; classic suites with flag off + Partitura parity cases with flag on; PR-1 production smoke + PR-14 extended smoke; PR-15/16/17 separate owner gates |

## Prototype defects and overclaims to discard, not port

These are measured against the current `app.js` and are superseded by production
engine/UI behavior:

- Ravenkeeper step is queued on Imp kill but a dead actor is skipped by
  `normalizeNightSkips` (`app.js:1037-1042,1252-1268,1298-1306`).
- `SCENARIO` stays Trouble Brewing after reloading a non-TB/custom save
  (`app.js:155,562,3779-3788`).
- BMR composition ignores Godfather/Balloonist choices
  (`app.js:412-430`).
- Catalog-merged roles use role id as English name, breaking EN search
  (`app.js:90-111,2812`).
- Drunk mask only drives automated info masks; manual/no-night masks get no
  false-information step (`app.js:517-559,920-926`).
- Handoff persists card payload/stage in `localStorage`, uses raw role except
  Drunk, and lacks visibility/back/session guards (`app.js:209-232,1550-1697,3593-3598`).
- Notes are a separate local CRUD store that survives reset and does not
  follow production `state.notes`/export semantics (`app.js:654-662,2674-2793`).
- Day votes, winners, Mastermind, Scarlet Woman, Mayor, registration and
  setup validation are computed locally (`app.js:432-580,884-1507,3238-3273`).

## Owner-approved decisions and remaining gates

Approved by the owner:

1. **Notes destination.** Partitura Суфлёр uses production `state.notes` +
   `NotesDraft`; `/intel` remains an independent private notebook. Do not
   port the prototype per-note localStorage model.
2. **Navigation and `/notes`.** The new navigation ADR is approved; preserve
   existing routes/deep links. `/notes` is added to shell/Partitura resolver,
   `screenFromPath` and `needsRestoredHandoff`; `/player` Names stays
   available during `deal`/`seat`.
3. **Day path.** Production day path is preserved: nominations/votes stay in
   person; app records `setVoteCount`/`setDeadVoteUsed` notes and
   `executeByDecision` result plus day-help commands. No new vote ledger.
4. **Setup naming/handoff.** Production `deal`/`seat`/`claimSeat` naming via
   `/player` Names is preserved; PR-7 depends on PR-9; setup handoff deferred.
5. **Features and routes.** Every existing function and control remains
   available in the new interface; `/demo`, `/changelog`, `/intel` remain
   reachable during opt-in and receive Partitura frames before default flip.
6. **Privacy.** Hidden information must never reach public screens under the
   plan's threat model; at-rest DevTools secrecy is explicitly out of scope
   unless a separate storage ADR approves it.
7. **Smoke harness.** PR-1 includes the minimal non-test-entry production-build
   smoke harness; PR-14 extends it.
8. **Rollout gates.** Default flip (PR-15), observation period (PR-16) and
   legacy removal (PR-17) are separate owner gates. Classic UI is not deleted
   before observation completes; explicit user opt-out stays after default flip.

Remaining gates: owner acceptance of PR-15 default flip, PR-16 observation
completion and PR-17 legacy removal; if at-rest secrecy is required, a separate
storage/threat-model ADR precedes privacy-sensitive slices.

## Implementation evidence

### PR-1 (#1057): feature flag contract and production-build smoke harness

- `src/ui/ui-variant.ts`: UI-only `pg.ui.partitura` preference, empty allowlist,
  pure `resolveUiVariant`; invalid/absent preference resolves `classic`.
- `src/ui/ui-variant.test.ts`: 3 tests pass for allowlisted/denied routes,
  invalid preferences and empty production allowlist.
- `scripts/production-smoke.ts` + `npm run smoke:production`: normal Vite build
  without `--mode test`, no `test-entry.js`, real Chromium boot at `/pocket/`
  with flag off; PASS with no page/console/network errors and no `partitura.*`
  storage.
- `npm run completion` PASS (2826 node tests / 134 browser cases manifest, 207
  rules, 92 matrix roles); `npm test` PASS (2543 tests); `npm run typecheck`
  PASS; targeted `oxlint` PASS; baseline captured in
  `docs/plans/partitura-baseline.md` at `d5f9f04ad5f8e743af963627b276f9ef2ca652c0`.
- No engine/state/rules/persistence changes; lazy shell seam remains PR-4 as
  planned.

### PR-2 (#1058): canonical public handoff boundary

- Promoted the canonical player projection to
  `src/application/read-models/player-handoff.ts`: `projectSeats`,
  `revealedSeat`, `handoffSession`, `hasSideSeat`, `sideSeat`, plus
  whitelisted `publicGameSummary` (winner team only, never `winner.reason` or
  `title`) and `projectHandoff` snapshot (`session`, safe seats, summary,
  `hasRoles`, `canChooseSide`).
- Added `PlayerHandoffPort` (`src/ui/player-handoff-port.ts`) wired in
  `src/entry/player-handoff-port.ts` and `src/entry/main.ts`. `PlayerScreen`
  receives only this port, uses `useSyncExternalStore`, and has no
  `ShellPorts`, `useGame`, `GameState`, `GameSnapshot` or engine imports.
  Migrated `seat.tsx` and `table/handoff.ts`; removed the old
  `src/ui/screens/player-projection.ts`.
- Tests: `src/entry/player-handoff-port.test.ts` verifies the snapshot/card
  whitelist, absence of real roles, bluffs, notes, `winner.reason`/`title`,
  stable snapshot caching across the store's in-place publication, and claim
  forwarding; existing `src/ui/screens/player-projection.test.ts` masks,
  session, side-choice and red-herring tests remain green;
  `src/verification/architecture.test.ts` verifies the screen imports no host
  ports, raw state or engine. Targeted run: 12 tests pass.
- Full gates: `npm run completion` PASS (2828 node tests / 134 browser cases
  manifest, 207 rules, 92 matrix roles, 88 cited test files, 752 cited tests);
  `npm run typecheck` PASS; direct `oxlint` and `oxfmt --check` on the full
  tree PASS. Focused browser privacy cases PASS: `player-card`,
  `cerenovus-privacy`, `player-back-guard`, `bfcache-private-handoff`.

### PR-3 (#1059): scoped Partitura tokens and primitives

- `css/app.css`: appended a `[data-ui="partitura"]` block with `--pt-*` light
  palette, radii, shadows and existing font references; `color-scheme: light`
  stays scoped. No `:root`, no `@theme` changes and no classic token names are
  overwritten; every Partitura rule is scoped to `[data-ui="partitura"]`.
- `src/ui/partitura/components`: `Button`, `Field`, `Panel`, `Dialog`
  (Radix primitive, portal wrapped in `[data-ui="partitura"]`), `LiveRegion`,
  pure class/a11y helpers and barrel exports. Targets are at least 44px,
  focus-visible uses a 3px `--pt-focus` ring, and reduced motion disables the
  scoped transition. `Field` clones the native `required` state and
  `aria-describedby`/`aria-invalid`; `Panel` always renders its description,
  even without a title or header actions. The `--pt-line` control border token
  reaches at least 3:1 against the surface and page background.
- `src/ui/partitura/components/primitives.test.ts`: 4 tests cover token
  scoping/collision, text/control/focus contrast (text >=4.5:1, control and
  focus >=3:1), actual React server-rendered Field/Panel/Button/LiveRegion
  markup and 44px/focus/reduced-motion CSS.
- Gates: `npm run completion` PASS (2832 node tests / 134 browser cases
  manifest, 207 rules, 92 matrix roles, 88 cited test files, 752 cited tests);
  `npm run typecheck` PASS; direct `oxlint` and configured `oxfmt --check`
  scope PASS (raw `.` includes 149 pre-existing unformatted files; all
  changed/new files pass); `node scripts/check-types-policy.ts` PASS;
  `npm run build` PASS; `npm run smoke:production` PASS. No route is mounted
  and classic rules are untouched (CSS diff is only the appended scoped
  section).

### PR-4 (#1060): Partitura shell, i18n foundation, Home and lazy flag seam

- `src/ui/ui-variant.ts` allows only `/` in `PARTITURA_ROUTES`; the
  composition root reads `pg.ui.partitura` once before mounting and passes it
  to `Shell`.
- `src/ui/shell.tsx` keeps the classic route dispatcher as the default, lazy
  loads `PartituraApp` only for allowlisted routes, and catches lazy/render
  failure in a fallback boundary that renders the classic route without
  touching storage.
- `src/ui/partitura/App.tsx` + `shell/PartituraShell.tsx` provide the scoped
  `[data-ui="partitura"]` shell, skip link, topbar brand, three-section nav
  (`/`, `/table`, `/reference`), RU/EN/AZ language select and one polite live
  region. `index.html` changes `#screen` from `<main>` to `<div>` so each
  rendered screen owns the single main landmark; classic `player`,
  `reference`, empty `secrets` and the unavailable fallback gain their own
  `<main>` wrappers.
- `src/ui/partitura/screens/home/HomeScreen.tsx` keeps Home capabilities over
  production read models/catalogs: continue/status, script shelf and bundled
  scenarios, first-night order, support/offline material, demo and version
  links, and all existing localized labels.
- RU/EN/AZ catalogs add the `partitura.*` foundation keys with parity tests;
  `nav.test.ts` covers the three-section mapping.
- Browser case `partitura-home` PASS: flag-on Home at 320/390/768/1280 across
  RU/EN/AZ, one main/h1/live, skip link first, script/scenario/night/version
  capabilities, and flag-off classic Home unchanged; classic focused cases
  `storefront-welcome` and `navigation-architecture` PASS.
- Gates: `npm run completion` PASS (2833 node tests / 135 browser cases
  manifest); `npm run typecheck` PASS; direct `oxlint` and configured `oxfmt`
  PASS; type policy PASS; `npm run build` PASS; production smoke PASS.

### PR-5 (#1061): Dictionary room (reference, role sheet, help)

- Shared production presentation modules keep classic and Partitura on one
  source: `src/ui/screens/reference/presentation.ts` (roster, filters,
  grouping, edition labels, rule helpers), `src/ui/screens/sheet-presentation.ts`
  (scenario order/labels, composition rows, sheet IDs, preference keys) and
  `src/ui/screens/help-content.ts` (stage list, night-order filtering, role
  list and system labels). Classic `reference/index.tsx`, `sheet.tsx` and
  `entry/screens/help.ts` import the same modules.
- `src/ui/partitura/screens/dictionary/`: `DictionaryScreen` tabs between
  `/reference`, `/sheet` and `/help`; `ReferenceView` reuses
  `filterReferenceRoles`, `loadReference`, `roleFacts` and `inline` for search,
  edition filters, character detail and error/retry/empty states;
  `SheetView` reuses `SCENARIO_ROLES`/`SCENARIO_TRAVELLERS`/`scenarioNightOrder`,
  `COMPOSITION` and `loadTips` for scenario tabs, Travellers toggle, composition
  table, both night orders and the Partitura tips dialog; `HelpView` renders the
  production stage walkthrough, script night orders, voting notes and the
  92-role list from the loaded catalog. No store dispatch, engine import,
  prototype data or `partitura.*` storage key exists in the room.
- `src/ui/ui-variant.ts` adds `/reference`, `/sheet` and `/help` to
  `PARTITURA_ROUTES`; detail paths ride the section gate only when
  `parseReferenceRoute`/`parseSheetRoute` accept them, so malformed paths stay
  on the classic fallback. RU/EN/AZ catalogs add `partitura.dictionaryNav`;
  all other copy reuses existing catalog keys.
- `css/app.css` appends scoped `[data-ui="partitura"]` dictionary styles:
  single-column mobile layout, horizontally contained composition table,
  wrapping role/help cards, 44px controls, scoped focus ring and no classic
  token changes.
- Tests: `src/ui/screens/reference/presentation.test.ts` (4),
  `src/ui/screens/help-content.test.ts` (3) and the updated
  `src/ui/ui-variant.test.ts` allowlist PASS (10 targeted node tests).
- Focused browser case `partitura-dictionary` PASS: flag-on deep link
  `/reference`, search/filter/empty-reset/detail/back state, AL VS AL summary,
  `/sheet` scenario/composition/night-order/tips/Travellers, `/help` with 92
  roles, RU/EN/AZ labels, 320/390/768/1280 without overflow, one main/h1/live,
  skip link first, and byte-identical `pg.game.v4`; flag and sheet preferences
  restored after the case. Focused classic cases `partitura-home`,
  `reference-reading` and `sheet-tips-target` PASS.
- Gates: `npm run completion` PASS (2840 node tests / 136 browser cases
  manifest); `npm run typecheck` PASS; targeted `oxlint` on changed files PASS;
  `node scripts/check-types-policy.ts` PASS; `npm run build` PASS.

### PR-8 (#1063): Notes room (/notes) and Intel preservation

- `src/ui/partitura/screens/notes/NotesScreen.tsx` maps the Суфлёр room to
  production `state.notes` + `ports.notes` (`NotesDraft`): debounced
  `setNotes`, flush on blur/unmount (page visibility and pagehide reuse the
  production `watchNotesLifecycle` wiring), backup export through
  `ports.game.exportGame(ports.notes.read())` with the production `copyBackup`
  helper, and no `partitura.notes.v1` or other notes storage.
- `/intel` stays the separate private player notebook (`pg.intel.tb.v1`); the
  notes room neither imports nor writes it.
- Routing: `src/ui/ui-variant.ts` allowlists `["/", "/notes"]`;
  `src/ui/navigation.ts` maps `/notes` in `screenFromPath`; `src/ui/shell.tsx`
  resolves `/notes` and keeps the classic table (which hosts the notes field)
  as the flag-off fallback; `src/ui/partitura/App.tsx` renders the room and
  `shell/nav.ts` maps `/notes` to the stage section;
  `src/entry/page-restore.ts` preserves `/notes`, so reload and persisted
  bfcache `pageshow` never hand off to `/player`.
- RU/EN/AZ catalogs add `partitura.notesTitle` (`Суфлёр` / `Prompt book` /
  `Suflör`), `notesKicker`, `notesLead`, `notesField`, `notesHint`.
- Tests: `src/ui/partitura/screens/notes/notes-room.test.ts` covers pending
  flush through `setNotes`, failed-save retry, pending text in the backup
  export, `newGame` reset clearing `state.notes` and superseding a pending
  draft, and storage isolation (`pg.game.v4` only, no `partitura.*`);
  `ui-variant.test.ts`, `navigation.test.ts`, `nav.test.ts` and
  `page-restore.test.ts` cover the new route/preserve lists.
- Browser case `partitura-notes-room` PASS: deep link, one main/h1/live,
  debounced journal commit, export with pending note, pagehide flush, reload
  and persisted `pageshow` staying on `/notes`, `/intel` isolation, `newGame`
  reset, RU/EN/AZ labels, 320/390/768/1280 overflow and flag-off classic
  `/notes` fallback. `partitura-home` retest PASS; the registry now keeps
  `load and identity` first as the browser-registry test requires.
- Gates: `npm run typecheck` PASS; targeted tests PASS (43);
  `node scripts/check-types-policy.ts` PASS; `npm run completion` PASS (2835
  node tests / 136 browser cases manifest, 207 rules, 92 matrix roles, 88
  cited test files, 752 cited tests); `npm run build` PASS; focused browser
  cases `partitura-notes-room` and `partitura-home` PASS.
### PR-6 (#1062): Partitura setup core at `/bag`

- `src/ui/bag-model.ts` holds the shared headless setup logic now imported by
  both the classic bag screen and Partitura: script factories, restore/undo
  patches, preset and script-reset payloads, role/pool toggles, count resize,
  swap/repair patches, and saved bag/pool entry and load payloads. Every
  mutation is a `BagPatch` for the production `bagUpdate` command; roster order
  uses `setOrder`; saved bags and pools use `ports.library`.
- `src/ui/partitura/screens/setup/` implements the setup room:
  `PartituraSetupScreen.tsx` (count 5–15, composition target, modifiers,
  presets/suggestions, manual role search/toggle/pool, clear/undo/repair,
  random bag and per-role swap/reroll, revolutionary pair, engine problem
  list), `ScriptDialog.tsx` + `ScriptSupport.tsx` (bundled scenario selection,
  file/URL/clipboard/text import through `parseScript`, support, mixed-mode and
  official jinx status), `PreviewDialog.tsx`, `LibraryDialog.tsx` (save/load/
  delete bags and pools, export/import, library errors) and
  `SeatOrderPanel.tsx` (roster/seat swap, shuffle, undo, load saved order and
  `setOrder`). No component mutates `state.players`; pre-deal names stay empty
  and roles/names remain owned by `bagUpdate`/`setOrder`/`claimSeat`.
- No local setup validation: validity and error text come from
  `setupProjection`/`setupProblemText`; script status comes from
  `scriptSupport`/`scriptCompatibility`; bag presets, resize, repair, swap and
  random generation come from the production model/ports.
- `src/ui/partitura/App.tsx` renders the setup room for `/bag` and
  `PARTITURA_ROUTES` allowlists `/`, `/bag`; `ui-variant.test.ts` covers the
  allowlist and trailing/query normalization.
- RU/EN/AZ add seven `partitura.setup*` keys; the rest reuses existing setup
  catalog keys. `setup.test.ts` checks catalog parity and no Russian literals
  in EN/AZ.
- Tests: `src/ui/partitura/screens/setup/setup.test.ts` (10 tests) covers
  production `bagUpdate` preset/script/swap/repair/library payloads, 5- and
  7-player legal presets, custom script jinx/support status, search and
  duplicate guard, `setOrder` acceptance/rejection, localized engine problems
  and catalog copy. Targeted run with `ui-variant.test.ts`, `nav.test.ts`,
  `strings.test.ts` and `setup-messages.test.ts`: 48 tests pass.
- Browser case `partitura-setup` PASS at 320/390/768/1280 and RU/EN/AZ: one
  main/h1/live region, scenario and preset `bagUpdate`, manual search and
  duplicate guard, clear/undo, random swap, custom script import with jinx and
  support status, saved bag through `ports.library`, seat swap through
  `setOrder`, no horizontal overflow, and flag-off classic `/bag` unchanged.
- Gates: `npm run typecheck` PASS; `node scripts/check-types-policy.ts` PASS;
  `npm run completion` PASS (2843 node tests / 136 browser cases manifest, 207
  rules, 92 matrix roles, 88 test files, 752 cited tests); direct `oxlint` and
  configured `oxfmt --check` PASS; `npm run build` PASS.
### PR-9 (#1065): Partitura public handoff and setup Names `/player`

- Extracted the classic player screen into shared
  `src/ui/partitura/handoff/HandoffSurface.tsx` over `PlayerHandoffPort` /
  `projectSeats` / `revealedSeat` / `handoffSession`: seat picker, Names/claim
  during `deal`/`seat`, side choice and role card, with the selected card held
  only in React state and no card/reveal persistence. `PartituraHandoff.tsx`
  renders the same surface inside `[data-ui="partitura"]` without the host
  shell; `src/ui/main.tsx` mounts `/player` outside `ShellProvider` for both
  variants, and `src/ui/screens/player.tsx` keeps only the port wrapper.
- `src/ui/ui-variant.ts` allows `/player`; `src/ui/public-route.ts` identifies
  the public route. `src/entry/main.ts` toggles `body.is-public` and suppresses
  `#storage-status`, `#language-status` and `#update-banner` on `/player`
  (including quota, corrupt-save and update-banner states), clearing/restoring
  host status on route changes; `css/app.css` adds the route rule and scoped
  Partitura public-handoff styling, leaving classic tokens untouched.
- `src/infrastructure/routing/history-router.ts` keeps `pg.handoff.active` +
  `hold("/player")` buffering while making the guard fail closed: the handoff
  does not open without a verified tab marker and restores the last host route.
- Tests: `history-router.test.ts` adds fail-closed `/player` guard coverage;
  `public-route.test.ts` covers route matching; `architecture.test.ts` checks
  the shared surface/wrapper receive only the handoff port (no host ports, raw
  state or engine); existing projection, port, primitive, nav and route tests
  stay green. New focused browser cases `partitura-player-handoff` and
  `partitura-public-privacy` cover RU/EN/AZ Names/claim, side choice, Drunk
  mask behavior, Escape/visibility/pagehide/reload, no host DOM, normal/quota/
  corrupt/update banner suppression, `/player` guard Back/reload/host-URL
  restore and storage-only boolean persistence. Focused privacy cases
  `partitura-home`, `player-card`, `bfcache-private-handoff`,
  `player-back-guard`, `cerenovus-privacy`, `table-private-back-guard` and
  `navigation-architecture` PASS; classic privacy/mask behavior is preserved.
- Gates: `npm run completion` PASS (2835 node tests / 137 browser cases
  manifest, 207 rules, 92 matrix roles, 88 test files, 752 cited tests);
  `npm run typecheck` PASS; `node scripts/check-types-policy.ts` PASS; direct
  `oxlint` and configured `oxfmt --check` PASS; `npm run build` PASS.

### PR-7: Partitura setup secrets and deal/seat flow

- `src/ui/partitura/screens/setup/PartituraSecretsScreen.tsx` renders the
  pre-deal setup secrets (demon and Lunatic bluffs, Drunk/Marionette/Lunatic/
  Evil Twin/Bounty Hunter setup tokens, Godfather/Balloonist modifiers and
  Fabled selection with the shared `roleSupportEntries` status separating
  supported sentinel/revolutionary setup from manual markers) and the post-deal
  checklist (red herring, Washerwoman/Librarian/Investigator obligations with
  the Drunk `forDrunk` path, Librarian zero rules, reminders, roster and the
  shared script support entries). Every mutation uses production commands:
  `bagUpdate` for bluffs/tokens/modifiers/Fabled, `setHerring`,
  `setSetupInfo`, `normalizeSecrets`, `newGame` and the `bagUpdate` roster reset
  (`restoreBag`). Validation is engine-only: `setupProjection` in setup and
  `secretsProjection` after the deal drive the problem list, obligation done
  marks, start gating and reset visibility. Five- and six-player setup screens
  render zero bluff slots and `0/0`; the engine also refuses a small-game bluff
  shuffle.
- `src/ui/partitura/screens/setup/PartituraSeatScreen.tsx` owns the deal, Names
  and start flow: seat order reuses `SeatOrderPanel` (`setOrder`), the deal
  button is gated by `setupProjection` and calls `dealGame` then routes to the
  flag-on `/player` Names surface (`claimSeat` through PR-9), `useOrder` moves
  the deal to the seat phase, and `startNight` is gated by `secretsProjection`
  plus claimed names and routes to `/table`. The existing `SeatOrderPanel`
  remains the order editor; `night`/`day`/`over` render the locked view with no
  commit or start controls. Reset actions use `newGame` or the `bagUpdate`
  roster reset. No component calls `startGame` or validates setup locally.
- `src/ui/partitura/App.tsx` renders `/secrets` and `/seat` inside the Partitura
  shell; `src/ui/ui-variant.ts` allowlists both routes only after the focused
  browser cases passed; `ui-variant.test.ts` covers the allowlist and normalized
  query/trailing paths. The Partitura screens import production screens' shared
  headless helpers (`secrets-options`, `bluff-selection`, `setup-messages`,
  `setup-model`, `bag-model`) and read models instead of duplicating engine
  rules.
- Detection and copy: RU/EN/AZ add 22 `partitura.*` secrets/seat keys with
  parameter parity; `css/app.css` appends scoped `[data-ui="partitura"]` styles
  for the secrets/seat layouts, 44px controls and 320-1280 overflow. The test
  manifest is regenerated (2876 node tests / 142 browser cases).
- Tests: `src/ui/partitura/screens/setup/secrets.test.ts` (9 tests) covers
  zero-bluff 5-6 player bags, Drunk `forDrunk` info through `setSetupInfo`,
  red-herring refusals, `normalizeSecrets`, `dealGame`-`claimSeat`-`setOrder`-
  `startNight`, start gating on missing secrets, `newGame`/roster-reset
  semantics, Fabled support statuses and catalog parity. Targeted run with
  setup, `ui-variant`, `strings`, secrets options/contract and architecture
  tests: 63 tests pass.
- Focused browser cases `partitura-secrets` and `partitura-seat` PASS with
  `PLAYWRIGHT_MODULE`: flag-on `/secrets` pre-deal setup (5-6 zero bluffs,
  Fabled support, modifiers, Drunk mask), post-deal obligations and `forDrunk`
  info, engine problem/start gating, `bagUpdate` roster reset, `/seat` illegal-
  bag gating, `dealGame` to flag-on `/player` Names claim, `setOrder`,
  `startNight`, locked phase, `newGame` reset, RU/EN/AZ labels, 320/390/768/
  1280 overflow, no classic shell inside Partitura and flag-off classic
  `/secrets`/`/seat` fallback. Related focused cases `partitura-home`,
  `partitura-setup`, `partitura-player-handoff`, `partitura-public-privacy`,
  `partitura-notes-room`, `seat-lock` and `secrets-checks` PASS.
- Gates: `npm run typecheck` PASS; `node scripts/check-types-policy.ts` PASS;
  direct `oxlint` and configured `oxfmt --check` on changed files PASS;
  `npm run completion` PASS (2876 node tests / 142 browser cases manifest, 207
  rules, 92 matrix roles, 88 test files, 752 cited tests); `npm run build`
  PASS.

### PR-11 (#1067): Table night room, private cards and table handoff

- Goal: build the Partitura table night room over the PR-10 controller and
  production read models: circle, night cue, podium, legal targets, private
  cards and in-place table handoff, without allowlisting `/table`.
- `src/ui/partitura/screens/table/`: `TableNightScreen.tsx` (shell-compatible
  night room, rejection banner, queue, private handoff lifecycle and stored
  step draft), `TableNightCircle.tsx` (stadium seat circle over production
  `tableLayout`, `seatProjection`, `seatBadges`, `targetSeatDisabled`),
  `TableNightPodium.tsx` (queue/step controls, target/pair bounds, redirect,
  registration, false-information answers, Storyteller choice prompt, heir
  and follow-up options, outcome preview, reverts/complete/skip/Po no-one/
  end-night), `TablePrivateCards.tsx` (player, info, grimoire, bluffs and
  reveal cards plus the covered return card), and `table-night.ts` (pure
  draft/choice adapters, handoff watchers and focus selectors).
- Shared production helpers extracted without behavior change:
  `targetSeatDisabled` in `src/application/read-models/table.ts` now feeds
  both classic `ring.tsx` and the Partitura circle; `applySeatTarget` in
  `src/ui/screens/table/step-context.ts` now feeds both classic `index.tsx`
  and the Partitura seat tap.
- The PR-10 controller is used for every command action: `completeNightStep`,
  `skipStep`, `endNight`, `chooseDemonHeir`, `completeNightStep` with empty
  targets for Po's no-one, and the documented Shabaloth grandmother-return
  helper (`recordBmrOutcome`) unchanged. Private cards arm the production
  `beginTableHandoff` guard before mounting, fail closed when storage cannot
  be written/read back, cover on visibility/pagehide/interrupt/Escape, and
  clear only on the explicit return action; only `/table` can open a table
  handoff.
- No `/table` allowlist change: `PARTITURA_ROUTES` stays unchanged and
  `PartituraApp` is untouched; the room is exercised through component/
  controller tests and the test-only SSR loader seam. Public locale keys
  `partitura.tableKicker`, `tableLead`, `tableCircle`, `tableCue`, and
  `tablePodium` exist in RU/EN/AZ; all styling is scoped under
  `[data-ui="partitura"]`.
- Tests: `table-night.test.ts` (7) covers target bounds/draft clearing,
  shared seat legality, preview-identity pinning, rejected draft retention,
  skip/Po/end-night/heir/Shabaloth routing, Storyteller option application and
  stored-draft snapshots; `table-handoff.test.ts` (4) covers the `/table`
  guard latch, fail-closed sessionStorage, visibility/pagehide/interrupt
  covering and private/covered/restore focus targets separately from the
  `/player` hold guard; `table-night-room.test.ts` (16) covers the single
  main/h1/live/skip-link shell, queue and circle, skip visibility, target
  bounds and disabled seats, outcome consequences, Mayor redirect semantics,
  registration options, false-information options, engine-only choice prompts,
  pending heir options, shown-role masks (player/info), host-only suppression,
  7-player `minioninfo` bluff privacy versus `demoninfo` bluffs, reveal cards
  and covered reload privacy. The Lunatic report-suppressed note has no second
  live region; the Partitura shell owns the single polite status.
- Integrated the latest `origin/v2` merge (PR-7 setup secrets/deal-seat and
  preceding setup slices) with both locale key sets, the additive CSS blocks
  and parity evidence preserved. Existing routes `/bag`, `/seat`, `/secrets`,
  `/notes`, `/reference`, `/sheet`, `/help` and `/player` remain allowlisted;
  `/table` remains classic until PR-13.
- Gates after merge: `npm run typecheck` PASS; targeted table/handoff/setup/
  locale/primitive/architecture/action tests PASS (124); `node
  scripts/check-types-policy.ts` PASS; `npm run completion` PASS (2903 node
  tests / 142 browser cases manifest, 207 rules, 92 matrix roles, 88 cited
  test files, 752 cited tests); `npm run build` PASS; direct `oxlint` and
  configured `npm run format:check` PASS. No browser cases changed; `/table`
  remains classic until PR-13.

### PR-12 (#1068): Table day, day-help and engine win/review

- Goal: build the Partitura table day and over room over the shipped
  production day path and the PR-10 controller, without allowlisting `/table`.
- `src/ui/partitura/screens/table/`: `TableDayScreen.tsx` (day/over room over
  the production seat circle, private player/reveal handoff and stored
  rejection banner), `TableDayPodium.tsx` (execution decision over
  `executeByDecision` with pinned preview and `survivalProjection`,
  `setVoteCount`/`setDeadVoteUsed` vote notes, `endDay`, seat panel, engine
  winner/review over `state.winner`/`winReasonKey`/`setReviewOpen`, correction
  form over `manualCorrection`/`recoverClaim`, and generic reveal picker over
  `PrivateReveal`), `TableDayHelp.tsx` (production `dayHelpForms` role forms,
  `dayHostActions` madness/abnormal/Tinker/manual winner actions, the Sweetheart
  choice through the shared `completeStep` helper, an Amnesiac hint panel with
  no dispatch and the engine-owned Mastermind note), and `table-day.ts` (pure
  vote/correction/reveal adapters and pinned command helpers).
- Named read-model contracts without behavior change:
  `DaySweetheartProjection` and `KlutzEntryProjection` in
  `src/application/read-models/table.ts`; `klutzEntryProjection` now wraps the
  engine context with that named return type for classic and Partitura rooms.
- No general nomination/vote ledger and no local winner math:
  `setVoteCount`/`setDeadVoteUsed` record host notes and `executeByDecision`
  records the result; `TABLE_COMMAND_TYPES` still excludes every product
  nomination/vote command. Mastermind, Vortox, Evil Twin and Mayor facts come
  from the engine projections and `state.winner`; the room renders no local
  win check.
- No `/table` allowlist change: `PARTITURA_ROUTES` stays unchanged and
  `PartituraApp` is untouched; the room is exercised through component and
  controller tests and the test-only SSR loader seam. Public locale keys
  `partitura.tableDayKicker`, `tableDayLead`, `tableDayVotes`,
  `tableOverKicker`, and `tableOverLead` exist in RU/EN/AZ; all styling is
  scoped under `[data-ui="partitura"]`.
- Integrated the latest `origin/v2` merge (PR-7 setup secrets/deal-seat, PR-6/
  PR-5/PR-8/PR-9/PR-10 slices and the PR-11 `minioninfo` bluff privacy plus
  single-live-region fix): PR-12 day/over and the fixed PR-11 night room
  coexist; `/table` remains classic until PR-13. The manifest and gates below
  were regenerated on the merged tree.
- Tests: `table-day.test.ts` (7) covers vote-note bounds, pinned
  `executeByDecision` identity and rejection retention, the day command set
  (`setVoteCount`, `setDeadVoteUsed`, `endDay`, day-help commands and the
  Sweetheart `completeStep` helper), the absence of product ledger commands,
  correction changes, Evil Twin candidates and the manual reveal builder;
  `table-day-room.test.ts` (13) covers the single main/h1/live/skip-link room,
  production day path controls, Pacifist survival preview, every day-help form
  and host action, the Amnesiac no-dispatch hint, Cerenovus verdict options,
  engine winner/review reasons, no local winner math, corrections, the generic
  reveal picker, seat panel wiring, covered reload privacy and the over-panel
  Correction control opening and closing the correction form over the engine
  winner.
- Gates after merge: `npm run typecheck` PASS; targeted Partitura table, night,
  handoff, controller, setup, helper, locale, variant and architecture tests
  PASS (171); `node scripts/check-types-policy.ts` PASS; `npm run
  completion` PASS (2923 node tests / 142 browser cases manifest, 207 rules,
  92 matrix roles, 88 cited test files, 752 cited tests); `npm run build`
  PASS; direct `oxlint` and configured `npm run format:check` PASS. No browser
  cases changed; `/table` remains classic until PR-13.

### PR-13 (#1069): Table utilities and `/table` allowlist

- Goal: complete the Partitura table utility surface over the shipped
  production commands, store methods and read models, then mount `/table` and
  allowlist it after focused browser cases pass.
- `src/ui/partitura/screens/table/PartituraTableScreen.tsx` dispatches the
  existing night/day-over rooms and a setup board for `/table`;
  `TableSetupBoard.tsx` keeps setup steps, roster, engine secrets errors and
  `startNight` reachable while setup is unfinished. `src/ui/partitura/App.tsx`
  mounts the route and `src/ui/ui-variant.ts` allowlists `/table`.
- Utilities (`TableUtilities.tsx`, `TableMenu.tsx`, `TableDialogs.tsx`,
  `TableRoleDialog.tsx`, `TableRuleSheet.tsx`, `TableGameLog.tsx`,
  `table-utilities.ts`): tools bar with menu, roster, undo/redo over
  `ports.history` and duplicate-save recovery banner; release-note/timer/
  guided menu; scoped game log from the shared `gameLogEntries` projection
  (also used by the classic `GameLog` after extraction); queue progression;
  host notes via `NotesDraft`/`setNotes`; add Traveller in night/day only
  (`addTraveller`, never setup), day-only living-traveller exile with
  death/survive/fail outcomes (`exileTraveller`), export (`store.exportGame` +
  download/copy warning), import (`importGame` with validation and duplicate
  recovery preview/download/repair), roster with role cards, in-table rule
  sheet using shared `ruleSheetFacts`, timer (5-minute countdown, reset) and
  the persisted `pg.guided` toggle. The menu reuses production copy and adds
  no local rule validation.
- BMR/SnV outcomes in `TableNightPodium.tsx`: first-death replacement notes,
  Tinker die/live decision, engine-bounded death marking (`data-bmr-death`,
  `minDeaths`/`maxDeaths`/`deathChoices`), existing role choice, resurrect,
  poison, drunk, redirect/registration and Shabaloth grandmother-return
  (`recordBmrOutcome` helper) controls; normal completion stays on
  `completeNightStep`. `TableDayPodium.tsx` keeps end-day available after an
  execution, adds role/rule cards and day-only exile to the seat panel, and
  adds new-game/export and grouped chronicle log to the over panel. The shared
  `gameLogEntries` and `ruleSheetFacts` extractions leave classic behavior
  unchanged.
- RU/EN/AZ keys: all visible copy reuses existing tri-locale catalog keys
  (verified by `strings.test.ts`); the new scoped CSS under
  `[data-ui="partitura"]` covers the tools bar, menu, dialogs, log, roster,
  rule sheet and setup board without touching classic tokens.
- Tests: `table-utilities.test.ts` (3) covers traveller/exile payload adapters
  and backup filenames; night room tests cover tools, duplicate recovery, rule
  sheet, BMR marking/Tinker/role choices, queue, timer and log; day room tests
  cover seat-panel rule/role controls, day-only traveller exile, over panel
  new-game/export/chronicle and tools bar. Targeted run PASS (106 tests in the
  table/controller/variant/primitive/locale/reachability slice).
- Focused browser cases with `PLAYWRIGHT_MODULE` PASS: new
  `partitura-table-night`, `partitura-table-day`, `partitura-table-over`,
  `partitura-table-utilities`, `partitura-table-handoff`,
  `partitura-table-privacy`, `partitura-table-export-import`,
  `partitura-table-timer-guided`, `partitura-table-bmr` (9/9; evidence
  `grimoria-verify/2026-12-31T03-13-34-917Z-6ic`), and classic table cases
  `traveller-exile-once SYS-EXILE-01`, `queue-panel`, `player-voting`,
  `bmr-first-death-playthrough`, `shabaloth-grandmother-prewake`,
  `spy-grimoire`, `duplicate-save-recovery`, `sweetheart-day`, `bluffs-card`
  (9/9; evidence `grimoria-verify/2026-12-31T03-10-36-187Z-m6c`). The Partitura
  suite covers night/day/over, utilities, handoff masks and covered reload,
  privacy, cross-UI export/import, duplicate recovery, timer/guided, Shabaloth
  grandmother return, BMR/SnV completion and flag-off classic fallback.
- Gates: `npm run typecheck` PASS; `node scripts/check-types-policy.ts` PASS;
  `npm run completion` PASS (2933 node tests / 151 browser cases manifest, 207
  rules, 92 matrix roles, 88 cited test files, 752 cited tests); `npm run
  build` PASS; direct `oxlint` and configured `npm run format:check` PASS.

### Афиша parity: Partitura shell and `/bag` aligned to candidate-3

- Goal: fix the owner-reported mismatch between
  `design/arena/candidate-3/index.html` (Афиша and shell chrome) and the
  Partitura `/bag`. The change is presentation and navigation only: no engine,
  rules, storage, schema, command or allowlist change.
- `src/ui/partitura/shell/PartituraShell.tsx` now renders the candidate-3
  frame inside `[data-ui="partitura"]`: desktop `aside.pt-rail` (brand mark,
  `Партитура`, `пульт ведущего`, 01/02/03 nav, rail foot), mobile fixed
  `nav.pt-dock`, and a topbar with status chip (phase-derived text and dot),
  language select, undo/redo wired to `ports.history` (store journal, title
  and disabled state from `canUndo`/`canRedo`/`undoBlockedReason`) and a
  `Партия` dialog over production `ports.game.exportGame`, `importGame`,
  `newGame` and `/help`. The single polite `LiveRegion` stays the only live
  region.
- `src/ui/partitura/shell/nav.ts` exposes the three candidate-3 sections:
  `01` is dynamic (`Афиша` → `/bag` during setup/deal/seat, `Сцена` → `/table`
  during night/day/over), `02` is `Суфлёр` → `/notes` (fixes `/notes` being
  highlighted as Сцена), `03` is `Словарь` → `/reference`. `/notes` maps to
  its own section; `/`, `/bag`, `/seat`, `/secrets`, `/table` resolve to the
  first section. `/` stays a Partitura route through the brand link and the
  existing allowlist; `/table`, `/intel`, `/demo`, `/changelog` keep their
  production routing unchanged.
- `src/ui/partitura/screens/setup/PartituraSetupScreen.tsx` is rebuilt as the
  Афиша page: hero panel (kicker, script title, source/count subtitle, four
  team composition chips plus the Storyteller-screen chip, primary deal CTA
  gated by `setupProjection` with engine reasons and one `…и ещё N` overflow
  line, next-step links to `/secrets` and `/seat`), then a two-column
  `.pt-setup-grid` with `Сценарий` (production scenario buttons, script
  dialog/import, `ScriptSupport`), `Состав` (5–15 stepper, current/target
  composition lines, got/need cells, Godfather/Balloonist modifiers, engine
  status) and `Мешок` (recommended/manual/random tabs, presets, role search,
  clear/undo/repair, pool editing, random swap/reroll, saved bags library).
  Every existing `data-setup-*` hook and the production `bagUpdate` /
  `setOrder` / library paths are preserved; the deal CTA calls `dealGame` and
  routes to `/player` (Names) as before.
- Owner correction applied: the `/bag` does not embed secrets, seats, player
  name/role rows or Travellers. The prototype's `Тайны ведущего`,
  `Игроки и мешок` seat rows and `Странники` panels were deliberately dropped
  from Афиша; `/secrets` and `/seat` remain the separate step pages (linked
  from the hero) and keep their production editors, including
  `SeatOrderPanel` on `/seat`, all Fabled/Drunk/bluff/modifier commands and
  the red-herring/first-night obligations. No pre-deal name or role mutation
  was added (`claimSeat` stays only on `/player` after the deal).
- `css/app.css` extends only the scoped `[data-ui="partitura"]` section:
  rail/dock/topbar/status/party dialog rules, the hero/grid/tag/team-pill/
  step-button/next-step setup layout, 960px rail breakpoint and 560px menu
  label, and 1/2-column bag grids in the right column. Tokens, fonts,
  focus ring, reduced motion and classic styles are untouched.
- RU/EN/AZ add the `partitura.*` shell, status, party, hero, composition and
  bag keys with matching parameters; no component literal is left
  untranslated. `nav.test.ts` covers setup/active routes and section mapping;
  `PartituraShell` SSR room tests continue to assert one main/h1/live region.
- Documented deviations from the prototype: (1) no secrets/seat/player/
  traveller editor on `/bag` per owner correction; (2) hero CTA says
  `Раздать роли` (existing `deal` key) because production deals to Names then
  Seats/Secrets before Night 1 rather than jumping straight to night;
  (3) composition chips use localized team labels plus counts instead of
  Russian-only pluralized words; (4) `Сценарий` keeps production scenario
  buttons and the script import dialog instead of a native select; (5) the
  bag panel is titled `Мешок` and contains only bag assembly; (6) while
  `/table` remains outside `PARTITURA_ROUTES` until PR-13, the active-game
  `Сцена` link targets the production `/table` route (classic fallback on
  this branch); no allowlist entry was added here.
- Browser cases updated and extended: `partitura-home`, `partitura-setup`,
  `partitura-secrets`, `partitura-seat`, `partitura-notes-room` and
  `partitura-dictionary` assert the rail/dock split at 320/390/768/960/1120/
  1280, topbar status/undo/redo/party/language, dynamic 01/02/03 nav, rail
  foot/brand, hero panels/chips/CTA gating and engine reasons, next-step
  links, no `/bag` secrets/seat editors, production undo/redo via
  `ports.history`, the Партия export dialog, separate `/secrets` and `/seat`
  pages, `/notes` highlighting `Суфлёр`, and the active-game `Сцена` switch.
  The cases write `partitura-home-1280.png`, `partitura-home-390.png`,
  `partitura-setup-1280.png` and `partitura-setup-390.png` to the verify
  screenshots directory. Focused runs PASS: `partitura-home`,
  `partitura-setup`, `partitura-secrets`, `partitura-seat`,
  `partitura-notes-room`, `partitura-dictionary`, `partitura-player-handoff`
  and `partitura-public-privacy`.
- Gates: `npm run typecheck` PASS; targeted Partitura/setup/secrets/locale/
  primitives/nav/room tests PASS; `node scripts/check-types-policy.ts` PASS;
  `npm run completion` PASS (2923 node tests / 142 browser cases manifest);
  `npm run build` PASS; direct `oxlint` on changed files and `npm run lint`
  PASS; configured `oxfmt --check` on changed files PASS.

### PR-14 (#1070): parity, accessibility, localization and rollout readiness gate

- Goal: finish Partitura readiness without flipping the default or deleting
  classic: preserved-route correctness, a validated localized classic/Partitura
  switch with rollback rehearsal, full parity production-build smoke and the
  RU/EN/AZ, contrast, focus, reduced-motion and responsive audit.
- Routing: `src/ui/ui-variant.ts` keeps `pg.ui.partitura` default-off and adds
  `/changelog` to the Partitura allowlist. `/demo` (isolated teaching flow) and
  `/intel` (minimal private notebook) are explicit preserved classic routes
  in `PRESERVED_CLASSIC_ROUTES`; both stay reachable flag-on without mounting
  the host Partitura shell or game subscription. Unknown and malformed paths
  keep the production `/table` fallback inside the active shell instead of
  dropping to classic or blanking. `PartituraApp` renders the `/changelog`
  frame (`src/ui/partitura/screens/changelog/ChangelogScreen.tsx`) and falls
  back to its table room for unknown paths. `/help`, `/reference`, `/sheet`
  and public `/player` behavior is unchanged.
- Interface switch: `src/ui/ui-preference.ts` writes `pg.ui.partitura` (`"1"`
  Partitura, `"0"` classic) through the preference path, reads it back and
  resolves the variant before claiming success; storage errors, mismatched
  values and unresolved routes return a visible failure instead of reloading
  or claiming success. `UiVariantSwitch.tsx` renders the localized switch in
  Partitura Help and the Partitura Game menu; `src/entry/screens/help.ts`
  renders the matching switch in classic `/help` using the production
  `PreferenceStore` adapter. `src/entry/main.ts` now routes preference reads
  and writes through `createLocalPreferences()`. A successful switch reloads;
  rollback is the same switch back to classic. Nothing writes `pg.game.v4` or
  `partitura.*`.
- Localization: RU/EN/AZ add the `partitura.switchUiLabel`,
  `switchUiHint`, `switchClassic`, `switchPartitura` and `switchFailed` keys.
  `strings.test.ts` audits every `partitura.*` key for presence, raw-key values
  and Cyrillic outside Russian.
- Accessibility and responsive: the new switch uses scoped `pt` tokens, 44px
  targets, visible focus and reduced-motion-safe transitions; the Partitura
  changelog frame uses the existing room/card/footer classes with scoped
  wrapping styles. `partitura-rollout-readiness` checks scoped token contrast
  ratios, keyboard focus visibility, reduced motion and all six widths
  (320/390/768/960/1120/1280) across Home, Help, Changelog, Reference and Table.
- Production-build smoke: `scripts/production-smoke.ts` still boots the normal
  non-test-entry `/pocket/` build flag-off, then covers flag-off classic routes
  including preserved routes and unknown fallback, flag-on Partitura parity
  routes on the same build, public `/player` isolation, `/demo`/`/intel`
  preservation, unknown fallback, EN/AZ surfaces with no raw keys or Cyrillic,
  and the switch read-back/rollback path leaving `pg.game.v4` unchanged.
- Browser cases: new focused `partitura-rollout-readiness` covers routing,
  switch write/read-back failures in both shells, rollback byte-identical
  `pg.game.v4`, contrast, focus, reduced motion and the six widths. The full
  Partitura set and `navigation-architecture` passed focused; flag-off classic
  checks `reference-reading`, `player-back-guard`,
  `table-private-back-guard`, `compact-storyteller-dock`, `seat-lock`,
  `storefront-welcome` and `demo-languages` passed focused.
- Gates: `npm run typecheck` PASS; targeted unit/policy tests PASS (47 tests);
  `node scripts/check-types-policy.ts` PASS; `npm run completion` PASS (2944
  node tests / 152 browser cases manifest, 207 rules, 92 matrix roles, 88 test
  files, 752 cited tests); `npm run build` PASS; `npm run format:check` PASS;
  direct `oxlint` and `npm run --silent lint` PASS; `npm run smoke:production`
  PASS. `npm run lint` without `--silent` fails in this environment with a
  wrapper JSON parse error while the same oxlint invocation exits 0; no lint
  finding remains in changed files.
- Scope preserved: no engine, rules, schema, persistence, migration or export
  changes; default stays classic; classic UI retained; no debug-menu or theme
  files touched.
