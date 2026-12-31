# 0010: Contextual two-level navigation

- Status: Accepted
- Date: 2026-12-15
- Issue: UX navigation audit

## Context

The single header row mixed live game actions, preparation steps, reference
pages, Help and the application version with equal weight. At widths below
1200 px the whole list moved into one burger panel. The setup pipeline repeated
Seats and Secrets under its own row, the current phase disappeared on smaller
screens, language was a row of three buttons in some places and a native select
in legacy screens, and the version lived in the header. Reference and the
player notebook did not use the shared header.

The target stated by the owner repeated Seats and Secrets under both Play and
Preparation. That would keep the duplicate navigation problem, so the model
below adjusts it: Seats and Secrets are preparation screens only, and the shared
`/player` route is classified by the current game phase.

## Decision

1. **Primary sections.** The four primary sections are Home (`/`, session
   overview), Play, Preparation and Library. On desktop and tablet widths
   (720 px and above) they are inline links aligned with the language dropdown
   against the right edge. Below 720 px they live in a burger icon button; the
   existing `initAppBarMenu` controller keeps Escape, outside press and focus
   return behavior.
2. **Contextual tabs.** Only the active section renders its second row:
   - Play: Table, Player notebook and, in night/day/over phases, Player handoff.
   - Preparation: Roles, Names (only in setup/deal/seat phases), Seats, Secrets.
   - Library: Role sheet, Reference, Help.
   - Home, Changelog and Demo have no secondary tabs.
   Seats and Secrets therefore appear once, under Preparation. `/player` is
   classified as Preparation while roles are being dealt and as Play once the
   game is running, so the same route never appears as two tabs at once.
3. **Last tab memory.** Visiting a route writes its tab route under
   `pg.nav.play`, `pg.nav.setup` or `pg.nav.library` through the existing
   preferences boundary. A primary section link points at the remembered tab
   only when that tab is valid for the current phase; otherwise it falls back to
   the section default (`table`, `bag`, `sheet`). This keeps direct links intact
   while making the section entry predictable.
4. **Language and header layout.** Language is one native dropdown with options
   RU, AZ and EN in every host and legacy header. A failed catalog load restores
   the previously active selection. Following the owner review, the header shows
   no phase status (Setup, Deal, Game over and similar); the current phase stays
   in the table dock and on the home screen. The version link is removed from
   the header and stays in the footers (Home, Reference, Help) and the changelog
   page.
5. **Privacy surfaces.** `/player` (device handoff) and `/intel` (private player
   notebook) keep minimal headers without the host primary or contextual
   navigation. `/intel` still does not subscribe to the host game, per ADR 0006.
   The handoff keeps its guarded back-to-table action.
6. **Shared header implementation.** `src/ui/navigation.ts` owns the section,
   tab, phase and last-tab rules as pure functions. `app-bar-parts.ts`,
   `app-bar.tsx` and `app-bar-html.ts` render the same structure for React and
   legacy screens; `SetupNavigation` is removed and setup screens use the shared
   contextual row. `translate.ts` injects the same language select into legacy
   screens. The design keeps the existing Arcane Instrument tokens, 44 px touch
   targets, visible focus and reduced motion.
7. **Routes preserved.** Existing routes, deep links and the unknown-path
   fallback remain unchanged. No game command, projection or persistence key
   changes.

## Partitura coexistence (PR-14)

While `pg.ui.partitura` is on, Partitura's three-section navigation replaces
this model, but existing routes and deep links stay valid. `/demo` and `/intel`
remain on their minimal classic surfaces, `/changelog` renders in the Partitura
frame, and unknown or malformed paths keep the `/table` fallback inside the
active shell. The flag stays off by default; with the flag off this ADR's
behavior is unchanged.

## Consequences

- The header carries hierarchy instead of one flat list; the active section and
  its contextual tabs are readable on every host screen and phone, while the
  game phase stays in the table dock and on the home screen.
- `/player` has a phase-dependent home section. The remembered tab for a section
  is validated against the phase when restored, so a stale Names tab cannot
  reopen the handoff from Preparation after the game starts.
- Reference gains the shared header and loses its duplicated internal language
  buttons. The player notebook keeps a minimal header but uses the shared
  dropdown. Player handoff remains free of host navigation.
- The visual reference in `design/prototypes/03-arcane-instrument-full.html`
  follows the same header composition.

## Verification

- `src/ui/navigation.test.ts` covers the section/tab model, phase filtering,
  last-tab fallback, route recording and phase labels.
- `scripts/browser-check.ts` case `navigation-architecture` covers the desktop,
  tablet and phone header, phase indicator, language dropdown, contextual tabs,
  last-tab restoration, privacy surfaces and legacy screens.
- `npm run typecheck`, `npm run lint`, unit tests and the browser checks cover
  the existing routes and game flows.
