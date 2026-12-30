import type { DeadAt, Effect, GameState } from "../model/types.ts";
import { hasAbility, playerById } from "../model/state.ts";

import { currentAt, cycleOf } from "./context.ts";
import { kill, checkWin } from "./death.ts";
import { effectActive, safeFromDemon } from "./effects.ts";
import { protectsFromDemonHarm, reconcilesProtectedPukkaPoison } from "./command-versions.ts";
import { systemPorts } from "../model/ports.ts";
import type { CommandExecutionContext } from "../model/ports.ts";

// The Pukka's poison and its delayed death are two effects from one ability:
// the poison impairs the target from the moment it is chosen, and the pending
// death resolves at the next Pukka step (or an Exorcist skip). A dead or
// impaired Pukka keeps the pending death on hold until the source is healthy
// again (wiki r3074). The role resolver decides; these helpers are the shared
// effect mechanics it and the engine coordinator use.
function pendingOrder(effect: Effect): number {
  return effect.resolve ? cycleOf(effect.resolve) : -Infinity;
}

function sortPendings(left: Effect, right: Effect): number {
  return (
    pendingOrder(left) - pendingOrder(right) || String(left.id).localeCompare(String(right.id))
  );
}

export function pukkaPendings(state: GameState, sourceId: string): Effect[] {
  return state.effects
    .filter(
      (effect) =>
        effect.kind === "pukka-death" && effect.sourceId === sourceId && effect.active !== false,
    )
    .sort(sortPendings);
}

export function resolvePukkaDeath(
  state: GameState,
  pending: Effect | null,
  at: DeadAt,
  { allowResume = false }: { allowResume?: boolean } = {},
  ports: CommandExecutionContext = systemPorts,
) {
  if (!pending) return null;

  if (pending.resumeOnHealthy && !allowResume) return null;

  if (!effectActive(state, pending, at)) return null;

  if (pending.resolve && cycleOf(at) < cycleOf(pending.resolve)) return null;
  const target = pending.targetId == null ? null : playerById(state, pending.targetId);
  const wasAlive = Boolean(target && target.alive);

  // Kill while the poison is still active so the death record keeps the
  // impaired state; then the victim becomes healthy.
  const death =
    wasAlive && target
      ? kill(state, target.id, "ability", at, { demon: true, ability: "pukka" }, ports)
      : null;

  // Choosing the same player twice leaves two Pukka poisons on the victim.
  // Clearing every Pukka effect for this source and target restores health
  // without touching poison from another source.
  for (const effect of state.effects) {
    if (effect.sourceId !== pending.sourceId || effect.targetId !== pending.targetId) continue;

    if (effect.kind === "pukka-death" || (effect.kind === "poison" && effect.pukka === true)) {
      clearPukkaEffect(effect);
    }
  }

  return { targetId: pending.targetId, death, skipped: !wasAlive, prevented: wasAlive && !death };
}

// The standing Pukka poison is a harmful effect of the Demon's ability, so a
// protected target is healthy while the Monk or the Soldier protection works.
// The marker separates a suspended poison from one already cleared by the
// delayed death or a self-target release.
const PROTECTION_SUSPENDED = "protection";

export function clearPukkaEffect(effect: Effect) {
  effect.active = false;

  if (effect.suspended === PROTECTION_SUSPENDED) delete effect.suspended;
}

// Recompute the standing Pukka poison under protection: suspend it while the
// target is safe from the Demon and resume it once protection ends, following
// the source's health through the effect graph (Monk r3257, Soldier r3260).
export function reconcilePukkaPoison(state: GameState, version?: string) {
  if (!protectsFromDemonHarm(version) || !reconcilesProtectedPukkaPoison(version)) return;
  const at = currentAt(state);

  for (const effect of state.effects) {
    if (effect.kind !== "poison" || effect.pukka !== true || effect.targetId == null) continue;
    const source = effect.sourceId == null ? null : playerById(state, effect.sourceId);

    if (effect.suspended === PROTECTION_SUSPENDED && !hasAbility(source, "pukka")) {
      // Another role owns the source now; its reconciliation cleared this
      // Pukka poison and the old protection marker must not revive it.
      delete effect.suspended;
      continue;
    }

    if (safeFromDemon(state, String(effect.targetId), at)) {
      if (effect.active !== false) {
        effect.active = false;
        effect.suspended = PROTECTION_SUSPENDED;
      }

      continue;
    }

    if (effect.suspended === PROTECTION_SUSPENDED) {
      effect.active = true;
      delete effect.suspended;
    }
  }
}

// A self-target suspension waits for the Pukka to become healthy; resolve it
// inside the command that removes the impairment, not on a later Pukka step.
export function resolveSuspendedPukkaDeaths(
  state: GameState,
  at: DeadAt = currentAt(state),
  ports: CommandExecutionContext = systemPorts,
) {
  const pendings = state.effects
    .filter(
      (effect) =>
        effect.kind === "pukka-death" && effect.active !== false && effect.resumeOnHealthy === true,
    )
    .sort(sortPendings);

  const resolved = [];

  for (const pending of pendings) {
    const result = resolvePukkaDeath(state, pending, at, { allowResume: true }, ports);

    if (result) resolved.push(result);
  }

  if (resolved.some((result) => result.death)) checkWin(state, {}, ports);

  return resolved;
}

/** The poison half of the Pukka ability; the delayed death is a separate effect. */
export function poisonPukkaPlayer(
  state: GameState,
  sourceId: string,
  targetId: string,
  at: DeadAt,
  version?: string,
) {
  if (
    !playerById(state, targetId) ||
    (protectsFromDemonHarm(version) && safeFromDemon(state, targetId, at))
  )
    return null;

  const poison = {
    id: "eff-pukka-poison-" + sourceId + "-" + at.number,
    kind: "poison",
    pukka: true,
    sourceId,
    targetId,
    start: at,
    expires: null,
    active: true,
  };

  state.effects.push(poison);

  return poison;
}

/** The delayed death half of the Pukka ability. */
export function delayPukkaDeath(
  state: GameState,
  sourceId: string,
  targetId: string,
  at: DeadAt,
  resolveAtNight: number,
  version?: string,
): Effect | null {
  if (
    !playerById(state, targetId) ||
    (protectsFromDemonHarm(version) && safeFromDemon(state, targetId, at))
  )
    return null;

  const pending = {
    id: "eff-pukka-death-" + sourceId + "-" + at.number,
    kind: "pukka-death",
    sourceId,
    targetId,
    start: at,
    // SAFETY: the literal supplies the DeadAt phase/number pair; resolveAtNight is a night number.
    resolve: { phase: "night", number: resolveAtNight } as DeadAt,
    expires: null,
    active: true,
  };

  state.effects.push(pending);

  return pending;
}
