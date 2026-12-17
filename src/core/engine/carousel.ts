import type { CommandExecutionContext } from "../model/ports.ts";
import { roleTeam } from "../model/rules.ts";
import { livingPlayers, playerById, seatName } from "../model/state.ts";
import type { Death, GameState, NightStep } from "../model/types.ts";
import { suppressesImpairedAlHadikhia } from "./command-versions.ts";
import { isImpaired } from "./effects.ts";
import { resurrectPlayer } from "./bmr.ts";
import { addLog, currentAt } from "./context.ts";
import { checkWin, kill, resolveDemonDeath } from "./death.ts";

// Al-Hadikhia r3492: "Each night*, you may choose 3 players (all players
// learn who): each silently chooses to live or die, but if all live, all die."
// The players' choices are the table's, so the host records them. The engine
// owns the outcome: a dead player who chose life returns, a living player who
// chose death dies unless protected, and when all three are alive after those
// choices, all three die. A player who chose to die but survived counts as
// alive for that last check.

/**
 * Banshee r3395: "If the Demon kills you, all players learn this. From now on,
 * you may nominate twice per day and vote twice per nomination." Only a Demon
 * kill of a sober and healthy Banshee awakens the ability; the death record
 * keeps both facts. Returns the awakened seat, or null.
 */
export function bansheeAwake(state: GameState): string | null {
  const death = state.deaths.find(
    (entry) => entry.roleId === "banshee" && entry.demon === true && entry.impaired !== true,
  );
  return death ? death.playerId : null;
}

export type AlHadikhiaOutcome =
  | { ok: true; deaths: Death[]; resurrected: string[] }
  | { ok: false; errorCode: string; error: string };

/** A missing, extra or non-boolean choice is rejected before any state changes. */
export function alHadikhiaChoiceError(
  targets: readonly string[],
  liveChoices: unknown,
): string | null {
  if (!targets.length) {
    if (liveChoices == null) return null;
    return Object.keys(liveChoices as Record<string, unknown>).length
      ? "Аль-Хадикха никого не выбрала: выбор жить или умереть не нужен."
      : null;
  }
  if (liveChoices == null || typeof liveChoices !== "object" || Array.isArray(liveChoices)) {
    return "Укажите выбор каждого из трёх игроков.";
  }
  const choices = liveChoices as Record<string, unknown>;
  const keys = Object.keys(choices);
  if (keys.length !== targets.length || keys.some((id) => !targets.includes(id))) {
    return "Укажите выбор каждого из трёх игроков.";
  }
  if (keys.some((id) => typeof choices[id] !== "boolean")) {
    return "Выбор игрока — жить или умереть.";
  }
  return null;
}

function demonDeath(state: GameState, death: Death, ports: CommandExecutionContext) {
  if (roleTeam(death.roleId || "") !== "demon") return;
  resolveDemonDeath(
    state,
    {
      playerId: death.playerId,
      roleId: death.roleId,
      cause: death.cause,
      livingBefore: death.livingBefore ?? livingPlayers(state).length,
      at: currentAt(state),
    },
    ports,
  );
}

export function recordAlHadikhiaOutcome(
  state: GameState,
  step: NightStep,
  targets: readonly string[],
  liveChoices: Record<string, boolean>,
  ports: CommandExecutionContext,
): AlHadikhiaOutcome {
  const chosen = targets.map(String);
  if (!chosen.length) {
    step.liveChoices = {};
    return { ok: true, deaths: [], resurrected: [] };
  }
  const at = currentAt(state);
  const deaths: Death[] = [];
  const resurrected: string[] = [];
  step.liveChoices = { ...liveChoices };

  // States r1039, Poisoner r3234: play through the choices, but an impaired
  // Demon cannot change life status. Sample once before any target can die.
  const impaired =
    suppressesImpairedAlHadikhia(ports.rulesetVersion) &&
    step.actorId != null &&
    isImpaired(state, step.actorId, at);
  const affected = impaired ? [] : chosen;
  for (const id of affected) {
    const player = playerById(state, id);
    if (!player) continue;
    if (liveChoices[id]) {
      if (player.alive) continue;
      if (resurrectPlayer(state, id, { afterOrder: step.order || 0 }, ports)) resurrected.push(id);
      continue;
    }
    if (!player.alive) continue;
    const death = kill(
      state,
      id,
      "ability",
      at,
      { demon: true, ability: "alhadikhia", ...(step.actorId ? { attackerId: step.actorId } : {}) },
      ports,
    );
    if (!death) continue;
    deaths.push(death);
    demonDeath(state, death, ports);
  }

  // "If all live, all die": read the table after the choices, so a protected
  // player who chose death still counts as alive here.
  if (affected.length && affected.every((id) => playerById(state, id)?.alive)) {
    for (const id of affected) {
      const death = kill(
        state,
        id,
        "ability",
        at,
        {
          demon: true,
          ability: "alhadikhia",
          ...(step.actorId ? { attackerId: step.actorId } : {}),
        },
        ports,
      );
      if (!death) continue;
      deaths.push(death);
      demonDeath(state, death, ports);
    }
  }

  if (!impaired) checkWin(state, {}, ports);
  addLog(
    state,
    {
      kind: "night",
      title: "Аль-Хадикха: выбор",
      detail: chosen.map((id) => seatName(state, id)).join(", ") + ".",
      targetIds: chosen,
    },
    ports,
  );
  addLog(
    state,
    {
      secret: true,
      kind: "night",
      title: "Аль-Хадикха: итог",
      detail:
        chosen
          .map((id) => seatName(state, id) + (liveChoices[id] ? " — жить" : " — умереть"))
          .join("; ") +
        (resurrected.length
          ? ". Вернулись: " + resurrected.map((id) => seatName(state, id)).join(", ") + "."
          : "") +
        (deaths.length
          ? " Погибли: " + deaths.map((death) => seatName(state, death.playerId)).join(", ") + "."
          : " Смертей нет."),
      targetIds: chosen,
    },
    ports,
  );
  return { ok: true, deaths, resurrected };
}
