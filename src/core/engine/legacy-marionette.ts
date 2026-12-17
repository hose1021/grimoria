import type { GameState, NightStep } from "../model/types.ts";
import { HARPY_MADNESS_RULESET_VERSION } from "./command-versions.ts";

// v0.22.3 and v0.22.4 both wrote the Harpy identity, but only v0.22.3
// addressed a Minion introduction to a lone Marionette (Marionette r3474).
export const OLD_INTRO_KEY = "n1-1-minioninfo-all";

// An untouched prompt may be replaced on import. A recorded one can only
// supply the still-pending private Demon card, never another Minion wake.
export function oldMarionetteRecipient(
  state: GameState,
  demon: NightStep,
  recorded: boolean,
): string | null {
  if (
    state.night.number !== 1 ||
    demon.system !== "demoninfo" ||
    demon.done ||
    demon.marionetteId != null
  )
    return null;
  const intro = state.night.queue.find((step) => step.key === OLD_INTRO_KEY);
  if (
    intro?.done !== recorded ||
    intro.system !== "minioninfo" ||
    !intro.demonId ||
    intro.demonId !== demon.demonId
  )
    return null;
  const ids = intro.actorIds;
  if (!Array.isArray(ids) || ids.length !== 1 || typeof ids[0] !== "string") return null;
  if (state.players[ids[0]]?.roleId !== "marionette") return null;
  return Object.values(state.applied ?? {}).some(
    (entry) =>
      (entry?.type === "startGame" || entry?.type === "startNight") &&
      entry.rulesetVersion === HARPY_MADNESS_RULESET_VERSION,
  )
    ? ids[0]
    : null;
}
