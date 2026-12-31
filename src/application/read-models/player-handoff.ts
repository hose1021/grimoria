// The player handoff projection: only public seat data, the shown role and the
// explicitly revealed alignment. No real role, reminder, effect, bluff or note may
// reach the handoff, so the screen renders this projection instead of the saved
// game. Goon r3286 §How to Run: when the Goon's alignment changes, wake them and
// give a thumbs-up or thumbs-down indicating the new alignment. The Lunatic and every other masked role keep their mask.
import { scriptRoleTeam } from "../../core/model/scripts.ts";
import { publicGameView } from "../../core/model/state.ts";
import type { Alignment, GameState, Script } from "../../core/model/types.ts";

export type ShownAlignment = "good" | "evil";

export type SeatSide = "good" | "evil";

export interface Seat {
  id: string;
  seat: number;
  name: string;
  claimed: boolean;
  shownRoleId: string | null;
  shownAlignment: ShownAlignment | null;
}

export interface SeatSource {
  order: string[];
  script?: Script | null;
  phase?: string;
  setup?: object;
  players: Record<
    string,
    | {
        name?: string;
        claimed?: boolean;
        roleId?: string | null;
        shownRoleId?: string | null;
        team?: string | null;
      }
    | undefined
  >;
}

export interface PublicGameSummary {
  phase: GameState["phase"];
  day: number;
  night: number;
  living: number;
  total: number;
  deaths: string[];
  winner: { team: Alignment } | null;
}

export interface PlayerHandoffSnapshot {
  readonly session: string;
  readonly seats: readonly Seat[];
  readonly summary: PublicGameSummary;
  readonly hasRoles: boolean;
  readonly canChooseSide: boolean;
}

function shownAlignmentOf(
  state: SeatSource,
  player: SeatSource["players"][string],
): ShownAlignment | null {
  if (!player?.roleId) return null;

  // The Marionette may draw an Outsider token (Marionette r3474). A Goon
  // cover starts good just like a real Goon; even the card label must match.
  if (player.shownRoleId === "goon" && player.roleId !== "goon") return "good";

  if (player.roleId !== player.shownRoleId) return null;

  // States r1039: alignment changes are communicated privately at the earliest
  // opportunity. The setup-created evil Townsfolk learns their alignment on
  // their own initial private card, never on somebody else's card.
  const bountyEvil =
    (state.phase === "deal" || state.phase === "seat") &&
    !player.claimed &&
    state.setup &&
    "bountyHunterEvilId" in state.setup &&
    state.setup.bountyHunterEvilId === player.roleId &&
    player.team === "evil";

  if (player.roleId !== "goon" && !bountyEvil) return null;

  return player.team === "good" || player.team === "evil" ? player.team : null;
}

export function projectSeats(state: SeatSource): Seat[] {
  return state.order.map((id, index) => {
    const player = state.players[id];

    return {
      id,
      seat: index + 1,
      name: player?.name ?? "",
      claimed: Boolean(player?.claimed),
      shownRoleId: player?.shownRoleId ?? null,
      shownAlignment: shownAlignmentOf(state, player),
    };
  });
}

export function publicGameSummary(state: GameState): PublicGameSummary {
  const view = publicGameView(state);

  return {
    phase: view.phase,
    day: view.day,
    night: view.night,
    living: view.living,
    total: view.total,
    deaths: [...view.deaths],
    winner: view.winner ? { team: view.winner.team } : null,
  };
}

export function projectHandoff(state: GameState): PlayerHandoffSnapshot {
  const seats = projectSeats(state);
  const claimedCount = seats.filter((entry) => entry.claimed).length;

  return {
    session: handoffSession(state),
    seats,
    summary: publicGameSummary(state),
    hasRoles: seats.some((entry) => entry.shownRoleId),
    canChooseSide: state.phase === "deal" && state.setup.count > 8 && claimedCount < 2,
  };
}

function sideCandidates(state: SeatSource, side: SeatSide): Seat[] {
  return projectSeats(state).filter((entry) => {
    if (entry.claimed || !entry.shownRoleId) return false;
    const roleTeam = scriptRoleTeam(state.script, entry.shownRoleId);

    const tokenSide =
      roleTeam === "townsfolk" || roleTeam === "outsider"
        ? "good"
        : roleTeam === "minion" || roleTeam === "demon"
          ? "evil"
          : null;

    return (entry.shownAlignment ?? tokenSide) === side;
  });
}

export function hasSideSeat(state: SeatSource, side: SeatSide): boolean {
  return sideCandidates(state, side).length > 0;
}

export function sideSeat(
  state: SeatSource,
  side: SeatSide,
  random: () => number = Math.random,
): Seat | null {
  const candidates = sideCandidates(state, side);

  if (!candidates.length) return null;
  const index = Math.min(candidates.length - 1, Math.floor(random() * candidates.length));

  return candidates[index] ?? null;
}

export interface HandoffSelection {
  session: string;
  seat: Seat;
}

export function handoffSession(game: {
  createdAt: string;
  journal: { entries: readonly { type: string; id: string }[] };
}): string {
  const deal = game.journal.entries.findLast((entry) => entry.type === "dealGame");

  return JSON.stringify([game.createdAt, deal?.id]);
}

/** Recheck the private card before both rendering and claiming it. */
export function revealedSeat(
  seats: Seat[],
  session: string,
  selection: HandoffSelection | null,
): Seat | null {
  if (!selection || selection.session !== session) return null;
  const original = selection.seat;
  const current = seats.find((candidate) => candidate.id === original.id);

  if (
    !current ||
    current.claimed ||
    current.seat !== original.seat ||
    current.shownRoleId !== original.shownRoleId ||
    current.shownAlignment !== original.shownAlignment
  )
    return null;

  return current;
}
