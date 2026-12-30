import { CATFISHING_ROLES } from "../model/scripts.ts";
import type { GameState, NightStep, Player, RoleId } from "../model/types.ts";
import { isString } from "../model/external.ts";
import { nativeCatfishingAcquisition } from "./command-versions.ts";

export function usesNativeCatfishingAcquisition(state: GameState, version?: string): boolean {
  return (
    nativeCatfishingAcquisition(version) &&
    state.script.id === "catfishing" &&
    state.script.roles.length === CATFISHING_ROLES.length &&
    CATFISHING_ROLES.every((role) => state.script.roles.includes(role))
  );
}

import {
  cannibalAbilityOf,
  executionDeathForDay,
  livingPlayers,
  effectiveRoleId,
} from "../model/state.ts";
import { nightOrderRank } from "../model/night-order.ts";
import { firstNightStepOf, nightStepFor } from "../roles/night-step.ts";
import { roleModule } from "../roles/registry.ts";
import { nightAt } from "./context.ts";
import { makeRoleStep } from "./shared-role-step.ts";

export const CAT_NATIVE_ROLES = ["chef", "investigator", "grandmother", "fortuneteller"] as const;

export function isCatNativeRole(
  role: string | null | undefined,
): role is (typeof CAT_NATIVE_ROLES)[number] {
  return CAT_NATIVE_ROLES.some((native) => native === role);
}

export function nativeCatfishingHolderHas(
  actor: Player | null | undefined,
  roleId: RoleId,
): boolean {
  return (
    !!actor &&
    (actor.roleId === roleId ||
      (actor.roleId === "philosopher" && actor.used.philosopherAbility === roleId) ||
      (actor.roleId === "cannibal" && cannibalAbilityOf(actor) === roleId))
  );
}

export function clearCatfishingHolderSetup(state: GameState, actor: Player, version?: string) {
  if (!usesNativeCatfishingAcquisition(state, version)) return;

  if (actor.roleId === "grandmother" || actor.changedFrom === "grandmother")
    state.setup.grandmotherId = null;
  delete actor.used.catGrandchildId;
  delete actor.used.catGrandchildDeathsSeen;
  delete actor.used.catHerringId;
  delete actor.used.catFortuneFresh;
}

export function nativeCatfishingWake(
  state: GameState,
  actor: Player,
  roleId: RoleId,
  order: number,
): NightStep {
  const spec =
    roleId === "fortuneteller"
      ? nightStepFor(roleModule(roleId), nightAt(state).number)
      : firstNightStepOf(roleModule(roleId));

  const extra: ExternalRecord = {
    acquiredRoleWake: true,
    targetMode: spec?.target ?? "none",
    infoKind: spec?.infoKind ?? "none",
  };

  if (actor.roleId === "cannibal") extra.hideBorrowedRole = true;

  if (roleId === "grandmother") {
    extra.bmr = true;
    extra.minTargets = 1;
    extra.maxTargets = 1;
  }

  return makeRoleStep(state, order, roleId, actor, extra);
}

function herringStep(state: GameState, actor: Player, order: number): NightStep {
  return makeRoleStep(state, order, "fortuneteller", actor, {
    acquiredRoleWake: true,
    acquiredHerringChoice: true,
    targetMode: "one-any",
    infoKind: "note",
    noteKey: "note.catfishing.herring",
    optional: false,
  });
}

export function catfishingFortuneSteps(
  state: GameState,
  actor: Player,
  order: number,
): NightStep[] {
  const wake = nativeCatfishingWake(state, actor, "fortuneteller", order);

  if (actor.roleId === "fortuneteller" && !actor.used.catFortuneFresh && actor.changedFrom == null)
    return [wake];

  return isString(actor.used.catHerringId)
    ? [wake]
    : [herringStep(state, actor, order - 0.05), wake];
}

export function gainedCatfishingSteps(
  state: GameState,
  actor: Player,
  roleId: RoleId,
  afterOrder: number,
): NightStep[] {
  if (!isCatNativeRole(roleId) || !actor.alive) return [];

  if (roleId === "fortuneteller") {
    actor.used.catFortuneFresh = true;

    return catfishingFortuneSteps(
      state,
      actor,
      Math.max(afterOrder + 0.2, nightOrderRank(roleId, nightAt(state).number)),
    );
  }

  return [nativeCatfishingWake(state, actor, roleId, afterOrder + 0.2)];
}

export function isLegacyAcquiredCatfishingWake(
  state: GameState,
  step: NightStep,
  version?: string,
): boolean {
  return (
    usesNativeCatfishingAcquisition(state, version) &&
    step.sv === true &&
    isCatNativeRole(step.roleId) &&
    !!step.actorId &&
    nativeCatfishingHolderHas(state.players[step.actorId], step.roleId)
  );
}

export function nativeCatfishingQueue(
  state: GameState,
  steps: NightStep[],
  version?: string,
): NightStep[] {
  if (!usesNativeCatfishingAcquisition(state, version)) return steps;
  const night = nightAt(state).number;

  // Both actual and borrowed Fortune Tellers need independent wakes. Preserve
  // native first-night keys; only replace borrowed/duplicate actions.
  const result = steps.filter(
    (step) =>
      !(
        step.roleId === "fortuneteller" &&
        step.actorId &&
        ["cannibal", "philosopher"].includes(state.players[step.actorId]?.roleId ?? "")
      ),
  );

  for (const actor of livingPlayers(state)) {
    if (actor.roleId === "drunk" && effectiveRoleId(actor) === "fortuneteller") {
      if (!result.some((step) => step.roleId === "fortuneteller" && step.actorId === actor.id))
        result.push(
          makeRoleStep(state, nightOrderRank("fortuneteller", night), "fortuneteller", actor),
        );
      continue;
    }

    const ability =
      cannibalAbilityOf(actor) ??
      (actor.roleId === "philosopher" ? actor.used.philosopherAbility : actor.roleId);

    if (!isString(ability) || !isCatNativeRole(ability)) continue;

    if (ability === "fortuneteller") {
      const existing = result.find((s) => s.roleId === ability && s.actorId === actor.id);

      if (
        !existing ||
        ((actor.used.catFortuneFresh || actor.changedFrom != null) &&
          !isString(actor.used.catHerringId))
      ) {
        if (existing) result.splice(result.indexOf(existing), 1);
        result.push(...catfishingFortuneSteps(state, actor, nightOrderRank(ability, night)));
      }

      continue;
    }

    if (
      actor.roleId !== "cannibal" ||
      night === 1 ||
      executionDeathForDay(state, night - 1)?.roleId !== ability
    )
      continue;

    if (!result.some((s) => s.roleId === ability && s.actorId === actor.id))
      result.push(nativeCatfishingWake(state, actor, ability, nightOrderRank(ability, 1)));
  }

  return result;
}
