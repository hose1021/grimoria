import type { GameState } from "../model/types.ts";
import { clearsPersistentAbilityOnLoss } from "./command-versions.ts";
import { clearPukkaEffect } from "./pukka.ts";

/** Only a genuine ability replacement calls this. Ordinary death does not. */
export function clearPersistentAbilityEffects(
  state: GameState,
  sourceId: string,
  version?: string,
): void {
  if (!clearsPersistentAbilityOnLoss(version)) return;

  for (const effect of state.effects) {
    if (effect.sourceId !== sourceId) continue;

    if (effect.kind === "pukka-death" || (effect.kind === "poison" && effect.pukka === true))
      clearPukkaEffect(effect);

    if (effect.kind === "drunk" && effect.onDeath === true) effect.active = false;
  }
}
