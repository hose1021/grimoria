import type { Death, GameState } from "../model/types.ts";
import { roleTeam } from "../model/rules.ts";
import { clearsWidowPoisonOnAbilityLoss } from "./command-versions.ts";

// Widow r3616: the ongoing poison belongs to the Widow ability. Pit-Hag
// r3326 and Glossary r3403: gaining a different character replaces its ability.
// A new Widow's choice must not reactivate an earlier holder's poison.
export function clearWidowPoison(state: GameState, sourceId: string, version?: string): void {
  if (!clearsWidowPoisonOnAbilityLoss(version)) return;

  for (const effect of state.effects) {
    if (effect.widow === true && effect.sourceId === sourceId) effect.active = false;
  }
}

/** Vigormortis r3318: a Minion killed by that Demon retains the ability.
 * The record of how the Minion died is authoritative even if the Demon is
 * temporarily impaired later; that is not a fresh Widow ability.
 */
export function widowAbilityRetainedAtDeath(death: Death | undefined): boolean {
  return Boolean(
    death &&
    death.demon === true &&
    death.ability === "vigormortis" &&
    roleTeam(death.roleId || "") === "minion",
  );
}

/** Current revival must not reactivate poison left dormant by a legacy death.
 * A manual correction uses the same rule. Only a real retained Minion death
 * can preserve the effect; a later manual death supersedes that old record. */
export function clearWidowPoisonOnRevival(
  state: GameState,
  playerId: string,
  version?: string,
): void {
  const manualDeath = state.players[playerId]?.deadAt?.cause === "manual";

  const death = [...state.deaths]
    .reverse()
    .find((entry) => !entry.fake && entry.playerId === playerId);

  if (manualDeath || !widowAbilityRetainedAtDeath(death))
    clearWidowPoison(state, playerId, version);
}
