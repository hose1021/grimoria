import type { GameState, NightStep, Player } from "../model/types.ts";
import { CATFISHING_ROLES } from "../model/scripts.ts";
import { cannibalAbilityOf, executionDeathForDay, livingPlayers } from "../model/state.ts";
import { nightOrderRank } from "../model/night-order.ts";
import { wakesAcquiredWidow } from "./command-versions.ts";
import { makeRoleStep } from "./shared-role-step.ts";
import { nightAt, setStepNote } from "./context.ts";

/** Certify only the bundled roster, not unreviewed mixed scripts. */
export function usesAcquiredWidowWake(state: GameState, version?: string): boolean {
  return (
    wakesAcquiredWidow(version) &&
    state.script.id === "catfishing" &&
    state.script.roles.length === CATFISHING_ROLES.length &&
    CATFISHING_ROLES.every((role) => state.script.roles.includes(role))
  );
}

export function acquiredWidowStep(state: GameState, actor: Player, order: number): NightStep {
  return makeRoleStep(state, order, "widow", actor, {
    acquiredWidowWake: true,
    targetMode: "one-any",
    infoKind: "grimoire",
    noteKey: "note.carousel.widow",
  });
}

/** One fresh first-night use after a good executee grants the Cannibal Widow.
 * An old meal still supplies the ability but not another first-night wake. */
export function borrowedWidowSteps(state: GameState, version?: string): NightStep[] {
  if (!usesAcquiredWidowWake(state, version)) return [];
  const night = nightAt(state).number;

  if (night <= 1 || executionDeathForDay(state, night - 1)?.roleId !== "widow") return [];

  return livingPlayers(state)
    .filter((player) => cannibalAbilityOf(player) === "widow")
    .map((player) => acquiredWidowStep(state, player, nightOrderRank("widow", 1)));
}

export function widowResolverNight(step: NightStep, actualNight: number, version?: string): number {
  return step.roleId === "widow" && step.acquiredWidowWake === true && wakesAcquiredWidow(version)
    ? 1
    : actualNight;
}

/** A manual character correction can remove this acquired action before it
 * happens. The actual character-change requeue already cancels it. */
export function cancelAcquiredWidowWake(state: GameState, actorId: string, version?: string): void {
  if (!usesAcquiredWidowWake(state, version)) return;

  for (const step of state.night.queue) {
    if (
      step.actorId !== actorId ||
      step.roleId !== "widow" ||
      step.done ||
      step.skipped ||
      (!step.acquiredWidowWake && !step.sv)
    )
      continue;
    step.done = true;
    step.skipped = true;
    setStepNote(step, "note.characterChanged", null, "Персонаж сменился до пробуждения.");
  }
}
