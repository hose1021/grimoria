import type { GameState } from "./types.ts";
import { hasAbility, orderedPlayers } from "./state.ts";

/** A recorded nomination is authoritative. The physical-table flow instead
 * explicitly attests that the claim happened in a nomination before voting. */
export function goblinClaimCandidates(state: GameState, external = false) {
  if (state.phase !== "day" || state.day.ended || state.day.execution) return [];
  const nomination = state.day.nominations.find((item) => item.id === state.day.activeNominationId);

  return orderedPlayers(state).filter((player) => {
    if (
      !player.alive ||
      !hasAbility(player, "goblin") ||
      player.used.goblinClaimDay === state.day.number ||
      player.used.nominationVotingDay === state.day.number ||
      state.day.voteCounts?.[player.id] !== undefined ||
      state.day.nominations.some((item) => item.nomineeId === player.id && item.recorded) ||
      // Earlier journals do not contain the new voting-day marker. The engine
      // wrote the known nominee, kind and day into vote logs even before this
      // gate; retain that evidence after a legacy recount/cancellation.
      state.log.some(
        (entry) =>
          entry.kind === "vote" &&
          entry.playerId === player.id &&
          entry.phase === "День " + state.day.number &&
          (entry.case === "vote-count" || entry.title.startsWith("Голосование: ")),
      )
    )
      return false;

    if (state.day.activeNominationId)
      return nomination?.nomineeId === player.id && !nomination.recorded;

    return external && !state.day.nominations.some((item) => item.nomineeId === player.id);
  });
}
