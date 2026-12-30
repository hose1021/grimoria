import type { GameState, NightStep } from "../model/types.ts";
import { HARPY_MADNESS_RULESET_VERSION } from "./command-versions.ts";

// v0.22.3 and v0.22.4 both wrote the Harpy identity, but only v0.22.3
// addressed a Minion introduction to the Marionette (Marionette r3474).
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

  if (!Array.isArray(ids)) return null;

  const id = ids.find(
    (actor): actor is string =>
      typeof actor === "string" && state.players[actor]?.roleId === "marionette",
  );

  if (!id) return null;

  return Object.values(state.applied ?? {}).some(
    (entry) =>
      (entry?.type === "startGame" || entry?.type === "startNight") &&
      entry.rulesetVersion === HARPY_MADNESS_RULESET_VERSION,
  )
    ? id
    : null;
}

// At five or six seats neither team introduction takes place. The only
// compatible historical difference here is one missing shown-role wake.
export function smallMarionetteInFirstNight(state: GameState): string | null {
  if (
    state.phase !== "night" ||
    state.night.number !== 1 ||
    (state.order.length !== 5 && state.order.length !== 6) ||
    state.night.queue.some((step) => step.system === "minioninfo" || step.system === "demoninfo")
  )
    return null;
  const hidden = state.order.find((id) => state.players[id]?.roleId === "marionette");

  return hidden && state.players[hidden]?.shownRoleId ? hidden : null;
}

export function legacySmallMarionetteQueue(state: GameState): NightStep[] | null {
  const hidden = smallMarionetteInFirstNight(state);

  if (!hidden || state.night.queue.some((step) => step.done || step.skipped)) return null;

  const wakes = state.night.queue.filter(
    (step) =>
      step.kind === "role" &&
      step.actorId === hidden &&
      step.roleId === state.players[hidden]?.shownRoleId,
  );

  return wakes.length === 1 ? state.night.queue.filter((step) => step !== wakes[0]) : null;
}
