// Composition for the public handoff port. The factory receives the store and
// command adapters, but the returned port exposes only safe projections.
import { scriptCharacterRole } from "../core/model/scripts.ts";
import type { Role } from "../core/model/types.ts";
import type { DispatchResult } from "../core/commands/result.ts";
import {
  handoffSession,
  hasSideSeat,
  projectHandoff,
  projectSeats,
  revealedSeat,
  sideSeat as pickSideSeat,
  type PlayerHandoffSnapshot,
} from "../application/read-models/player-handoff.ts";
import type { PlayerHandoffCard, PlayerHandoffPort } from "../ui/player-handoff-port.ts";
import type { GameState } from "../core/model/types.ts";

export interface PlayerHandoffSource {
  readonly game: {
    subscribe(listener: () => void): () => void;
    getSnapshot(): { readonly state: GameState };
  };
  readonly claimSeat: (playerId: string, name: string) => DispatchResult;
  readonly roles: {
    byId(id: string): Role | null;
    image(role: Role | null | undefined): string;
  };
  readonly strings: {
    t(key: string, vars?: Record<string, string | number>): string;
    teamText(team: string): string;
  };
  readonly router: {
    path(name?: string): string;
    go(name?: string): void;
  };
  readonly random?: () => number;
}

export function createPlayerHandoffPort(source: PlayerHandoffSource): PlayerHandoffPort {
  type SourceSnapshot = ReturnType<PlayerHandoffSource["game"]["getSnapshot"]>;

  let cachedSource: SourceSnapshot | null = null;
  let cachedSnapshot: PlayerHandoffSnapshot | null = null;

  const snapshot = (): PlayerHandoffSnapshot => {
    const current = source.game.getSnapshot();

    if (current !== cachedSource || !cachedSnapshot) {
      cachedSource = current;
      cachedSnapshot = projectHandoff(current.state);
    }

    return cachedSnapshot;
  };

  return {
    subscribe: (listener) => source.game.subscribe(listener),
    getSnapshot: snapshot,
    cardFor: (shownRoleId) => {
      if (!shownRoleId) return null;

      const state = source.game.getSnapshot().state;
      const role = source.roles.byId(shownRoleId) ?? scriptCharacterRole(state.script, shownRoleId);

      if (!role) return null;

      const card: PlayerHandoffCard = {
        id: role.id,
        name: role.name,
        team: role.team,
        ability: role.ability ?? "",
        image: source.roles.image(role),
      };

      return card;
    },
    sideSeat: (side) =>
      pickSideSeat(source.game.getSnapshot().state, side, source.random ?? Math.random),
    hasSideSeat: (side) => hasSideSeat(source.game.getSnapshot().state, side),
    recheck: (selection) => {
      const state = source.game.getSnapshot().state;

      return revealedSeat(projectSeats(state), handoffSession(state), selection);
    },
    claim: (playerId, name) => source.claimSeat(playerId, name),
    translate: (key, vars) => source.strings.t(key, vars),
    teamText: (team) => source.strings.teamText(team),
    setupPath: () => source.router.path("bag"),
    returnToTable: () => source.router.go("/table"),
    goToSeats: () => source.router.go("/seat"),
  };
}
