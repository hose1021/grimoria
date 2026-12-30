import {
  usesNativeCatfishingAcquisition,
  clearCatfishingHolderSetup,
} from "./catfishing-acquired.ts";
import type { GameState, RoleId } from "../model/types.ts";
import { isExternalRecord, isString } from "../model/external.ts";

// Trouble Brewing domain: corrections. No DOM or persistence.
import { bagCompositionFor, isSnvScript, isSupportedRole, roleTeam } from "../model/rules.ts";
import { scriptRoleLabel, scriptRoleTeam } from "../model/scripts.ts";
import { nowIso, playerById, realTeamOf } from "../model/state.ts";

import { currentAt, addLog, insertRevealStep } from "./context.ts";
import { setupErrors, secretsErrors } from "./setup.ts";
import { systemPorts } from "../model/ports.ts";
import type { CommandExecutionContext } from "../model/ports.ts";

import { isRevealStep, type RevealStepKind } from "../model/reveal.ts";
import { clearPersistentAbilityEffects } from "./persistent-ability-loss.ts";
import { clearWidowPoison, clearWidowPoisonOnRevival } from "./widow-poison.ts";
import { cancelAcquiredWidowWake } from "./widow-wake.ts";
import {
  queuesMidgameTwinReveals,
  reconcilesVigormortisAfterCorrection,
} from "./command-versions.ts";
import { evilTwinPair } from "./death.ts";

import {
  reconcileNoDashiiPoison,
  reconcilePhilosopherDrunk,
  reconcileVigormortisPoison,
} from "./sv.ts";

// Evil Twin r3323: a new pair learns both characters. Preserve first-night
// presentation when its regular wake is still pending; otherwise put the
// introduction before the next ordinary action, after any already queued
// private handoffs (such as the Pit-Hag's change-of-character card).
function queueCorrectedTwinIntroductions(
  state: GameState,
  role: RevealStepKind,
  version: string | undefined,
): void {
  const open = (step: GameState["night"]["queue"][number]) => !step.done && !step.skipped;
  state.night.queue = state.night.queue.filter((step) => step.system !== role || !open(step));
  const pair = evilTwinPair(state);

  if (!pair || state.night.queue.some((step) => step.roleId === role && open(step))) return;

  const next = state.night.queue.findIndex((step) => open(step) && !isRevealStep(step));
  const after = next < 0 ? state.night.queue.length : next;
  const following = state.night.queue[after]?.order;
  const previous = state.night.queue[after - 1]?.order ?? (following ?? 0) - 1;
  const gap = following === undefined ? 0.3 : following - previous;
  const first = previous + gap / 3;
  const second = previous + (2 * gap) / 3;
  insertRevealStep(state, role, pair.good, first, [pair.evil.id], version);
  insertRevealStep(state, role, pair.evil, second, [pair.good.id], version);
}

interface CorrectionResult extends ExternalRecord {
  ok: boolean;
  errorCode?: string;
  error?: string;
}

function applyManualCorrection(
  state: GameState,
  change: ExternalValue,
  ports: CommandExecutionContext,
): CorrectionResult {
  const view = isExternalRecord(change) ? change : {};

  const reason = String(view.reason || "").trim();

  if (!reason) return { ok: false, errorCode: "error.0", error: "Укажите причину ручной правки." };
  const at = nowIso(ports);
  const player = isString(view.playerId) ? playerById(state, view.playerId) : null;
  const record = { at, reason, ...view };

  const commit = () => {
    state.corrections.push(record);

    return { ok: true };
  };

  // Match the save boundary before committing a live correction (#909).
  // Historical journals may pass through a duplicate and correct it later.
  // Do not count shown characters or dead holders (e.g. Fang Gu r3320).
  if (!ports.replaying && player) {
    const role =
      view.kind === "role" && player.alive
        ? view.value
        : view.kind === "alive" && view.value === true && !player.alive
          ? player.roleId
          : null;

    if (
      role &&
      Object.values(state.players).some(
        (other) => other.id !== player.id && other.alive && other.roleId === role,
      )
    ) {
      return {
        ok: false,
        errorCode: "duplicateLivingRole",
        error:
          "Эта роль уже есть у другого живого игрока. Сначала измените роль одного из игроков.",
      };
    }
  }

  if (view.kind === "alive") {
    if (!player) return { ok: false, errorCode: "error.1", error: "Игрок не найден." };
    const alive = Boolean(view.value);

    if (alive && !player.alive) {
      clearWidowPoisonOnRevival(state, player.id, ports.rulesetVersion);
      player.alive = true;
      player.deadAt = null;
      player.voteToken = true;
    } else if (!alive && player.alive) {
      clearWidowPoison(state, player.id, ports.rulesetVersion);
      player.alive = false;
      player.deadAt = {
        phase: state.phase === "day" ? "day" : "night",
        number: currentAt(state).number,
        cause: "manual",
      };
      player.voteToken = true;
    }

    addLog(
      state,
      {
        secret: true,
        kind: "correction",
        title: "Ручная правка: " + (alive ? "возвращён" : "отмечен мёртвым"),
        detail: player.name + ". Причина: " + reason,
        playerId: player.id,
      },
      ports,
    );

    return commit();
  }

  if (view.kind === "role") {
    if (!player) return { ok: false, errorCode: "error.1", error: "Игрок не найден." };
    // SAFETY: the role value is validated against the script below before use.
    const roleId = (isString(view.value) ? view.value : "") as RoleId;
    const defined = Boolean(state.script?.characters?.[roleId]);

    if (
      !roleId ||
      (!isSupportedRole(roleId) && !defined) ||
      !(state.script && state.script.roles.includes(roleId))
    ) {
      return { ok: false, errorCode: "error.2", error: "Неизвестная роль." };
    }

    const team = scriptRoleTeam(state.script, roleId);

    if (player.roleId !== roleId) {
      clearPersistentAbilityEffects(state, player.id, ports.rulesetVersion);

      if (usesNativeCatfishingAcquisition(state, ports.rulesetVersion)) {
        clearCatfishingHolderSetup(state, player, ports.rulesetVersion);

        for (const step of state.night.queue) {
          if (step.actorId === player.id && step.acquiredRoleWake && !step.done && !step.skipped) {
            step.done = true;
            step.skipped = true;
          }
        }
      }

      clearWidowPoison(state, player.id, ports.rulesetVersion);
      cancelAcquiredWidowWake(state, player.id, ports.rulesetVersion);
    }

    player.changedFrom = player.roleId;
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.team = team === "minion" || team === "demon" ? "evil" : "good";
    // A corrected character puts its holder in play, so a Philosopher who had
    // chosen it makes that holder drunk (Philosopher r3351 Summary).
    reconcilePhilosopherDrunk(state);
    addLog(
      state,
      {
        secret: true,
        kind: "correction",
        title: "Ручная правка роли",
        detail: player.name + ": " + scriptRoleLabel(state.script, roleId) + ". Причина: " + reason,
        playerId: player.id,
      },
      ports,
    );

    return commit();
  }

  if (view.kind === "twin") {
    if (!player) return { ok: false, errorCode: "error.1", error: "Игрок не найден." };

    if (!isSnvScript(state.script)) {
      return { ok: false, errorCode: "error.74", error: "Правка Близнецов доступна только в S&V." };
    }

    if (player.roleId !== "eviltwin") {
      return { ok: false, errorCode: "error.75", error: "У игрока нет роли Злого Близнеца." };
    }

    const partner = isString(view.value) ? playerById(state, view.value) : null;

    if (!partner || partner.id === player.id) {
      return { ok: false, errorCode: "error.31", error: "Партнёр не найден." };
    }

    if (realTeamOf(partner) === realTeamOf(player)) {
      return {
        ok: false,
        errorCode: "error.76",
        error: "Партнёр должен быть другого мировоззрения.",
      };
    }

    const good = realTeamOf(player) === "good" ? player : partner;
    const evil = good.id === player.id ? partner : player;

    const changed =
      state.setup.evilTwinGoodPlayerId !== good.id || state.setup.evilTwinPlayerId !== evil.id;

    state.setup.evilTwinGoodPlayerId = good.id;
    state.setup.evilTwinPlayerId = evil.id;
    // A mid-game good holder already has the `eviltwin` character, which is not
    // a legal setup good role; the stored player ids are authoritative then.
    const goodRole = good.roleId;

    if (goodRole && (roleTeam(goodRole) === "townsfolk" || roleTeam(goodRole) === "outsider")) {
      state.setup.evilTwinGoodId = goodRole;
    }

    if (changed && state.phase === "night" && queuesMidgameTwinReveals(ports.rulesetVersion)) {
      queueCorrectedTwinIntroductions(state, player.roleId, ports.rulesetVersion);
    }

    addLog(
      state,
      {
        secret: true,
        kind: "correction",
        title: "Ручная правка Близнецов",
        detail: player.name + " и " + partner.name + ". Причина: " + reason,
        playerId: player.id,
      },
      ports,
    );

    return commit();
  }

  if (view.kind === "shown") {
    if (!player) return { ok: false, errorCode: "error.1", error: "Игрок не найден." };
    // SAFETY: the shown character is validated against the script below before use.
    const shown = isString(view.value) ? (view.value as RoleId) : null;

    if (shown !== null && !(state.script && state.script.roles.includes(shown))) {
      return { ok: false, errorCode: "error.2", error: "Неизвестная роль." };
    }

    player.shownRoleId = shown;
    addLog(
      state,
      {
        secret: true,
        kind: "correction",
        title: "Ручная правка показанной роли",
        detail: player.name + ". Причина: " + reason,
        playerId: player.id,
      },
      ports,
    );

    return commit();
  }

  if (view.kind === "reminder") {
    if (!player) return { ok: false, errorCode: "error.1", error: "Игрок не найден." };
    const text = String(view.value || "").trim();

    if (!text) return { ok: false, errorCode: "error.3", error: "Пустое напоминание." };
    player.reminders = Array.isArray(player.reminders) ? player.reminders : [];

    if (view.remove) {
      player.reminders = player.reminders.filter((item) => item !== text);
    } else if (!player.reminders.includes(text)) {
      player.reminders.push(text);
    }

    addLog(
      state,
      {
        secret: true,
        kind: "correction",
        title: "Ручная правка напоминаний",
        detail: player.name + ": " + text + ". Причина: " + reason,
        playerId: player.id,
      },
      ports,
    );

    return commit();
  }

  if (view.kind === "effect") {
    const effectId = isString(view.effectId) ? view.effectId : "";
    const effect = state.effects.find((item) => item.id === effectId);

    if (!effect) return { ok: false, errorCode: "error.4", error: "Эффект не найден." };
    effect.active = Boolean(view.value);
    addLog(
      state,
      {
        secret: true,
        kind: "correction",
        title: "Ручная правка эффекта",
        detail: effect.kind + ". Причина: " + reason,
      },
      ports,
    );

    return commit();
  }

  if (view.kind === "clear-winner") {
    state.winner = null;
    state.reviewOpen = false;
    state.publicRevealed = false;
    state.phase = state.day && state.day.number ? "day" : "night";
    addLog(
      state,
      {
        secret: true,
        kind: "correction",
        title: "Результат партии сброшен",
        detail: "Причина: " + reason,
      },
      ports,
    );

    return commit();
  }

  return { ok: false, errorCode: "error.5", error: "Неизвестный тип правки." };
}

export function manualCorrection(
  state: GameState,
  change: ExternalValue,
  ports: CommandExecutionContext = systemPorts,
): CorrectionResult {
  const result = applyManualCorrection(state, change, ports);

  if (result && result.ok) {
    reconcileNoDashiiPoison(state, ports.rulesetVersion);

    if (reconcilesVigormortisAfterCorrection(ports.rulesetVersion))
      reconcileVigormortisPoison(state, ports.rulesetVersion);
  }

  return result;
}

export function bagSummary(state: GameState) {
  return {
    count: state.setup.count,
    required: bagCompositionFor({
      count: state.setup.count,
      roles: state.setup.roles,
      pool: state.script.roles,
      godfatherOutsider: state.setup.godfatherOutsider || 1,
      balloonistOutsider: state.setup.balloonistOutsider === 1 ? 1 : 0,
      sentinel: Boolean(state.script.fabled?.includes("sentinel")),
    }),
    errors: setupErrors(state),
    secrets: secretsErrors(state),
  };
}
