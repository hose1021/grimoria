// The public handoff surface talks to the game through this port only. It
// exposes field-whitelisted projections and commands, never host ports or raw
// game state.
import type { DispatchResult } from "../core/commands/result.ts";
import type {
  HandoffSelection,
  PlayerHandoffSnapshot,
  Seat,
  SeatSide,
} from "../application/read-models/player-handoff.ts";

export interface PlayerHandoffCard {
  readonly id: string;
  readonly name: string;
  readonly team: string;
  readonly ability: string;
  readonly image: string;
}

export interface PlayerHandoffPort {
  subscribe(listener: () => void): () => void;
  getSnapshot(): PlayerHandoffSnapshot;
  cardFor(shownRoleId: string | null): PlayerHandoffCard | null;
  sideSeat(side: SeatSide): Seat | null;
  hasSideSeat(side: SeatSide): boolean;
  /** Recheck a selected seat against the latest projection and session. */
  recheck(selection: HandoffSelection | null): Seat | null;
  claim(playerId: string, name: string): DispatchResult;
  translate(key: string, vars?: Record<string, string | number>): string;
  teamText(team: string): string;
  setupPath(): string;
  returnToTable(): void;
  goToSeats(): void;
}
