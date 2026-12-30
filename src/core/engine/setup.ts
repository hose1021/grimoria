import type { GameState, InfoPair, Player, RoleId } from "../model/types.ts";

// Trouble Brewing domain: setup. No DOM or persistence.
import {
  bagErrors,
  isManualScript,
  isMixedEdition,
  isSupportedRole,
  roleTeam,
  type TeamOf,
} from "../model/rules.ts";
import { scriptRunsAutomatically } from "../model/script-definition.ts";
import { scriptRoleTeam, scriptHasCharacters } from "../model/scripts.ts";
import type { SetupProblem } from "../model/rules.ts";
import { orderedPlayers, playerById, realTeamOf } from "../model/state.ts";
import { supportsRevolutionary } from "./command-versions.ts";
import {
  arrangeRevolutionaryDeal,
  revolutionaryAssignmentLegal,
  eligibleRevolutionaryRoles,
  validRevolutionaryPair,
  hasRevolutionary,
} from "../model/revolutionary.ts";
import { lilMonstaInPlay } from "../model/lilmonsta.ts";

import { addLog } from "./context.ts";
import { preservesFabled } from "./command-versions.ts";
import { lifecycleGuard } from "./lifecycle.ts";
import type { PhaseRejection } from "./lifecycle.ts";
import { systemPorts } from "../model/ports.ts";
import type { CommandExecutionContext } from "../model/ports.ts";

export function setupErrors(state: GameState, version?: string): SetupProblem[] {
  const sentinel = Boolean(state.script.fabled?.includes("sentinel")) && preservesFabled(version);

  const teamOf: TeamOf = (id) => {
    const team = scriptRoleTeam(state.script, id);

    return team === "townsfolk" || team === "outsider" || team === "minion" || team === "demon"
      ? team
      : null;
  };

  const pair = state.setup.revolutionary;

  const errors = bagErrors({
    count: state.setup.count,
    roles: state.setup.roles,
    bluffs: state.setup.bluffs,
    drunkShownId: state.setup.drunkShownId,
    marionetteShownId: state.setup.marionetteShownId ?? null,
    lunaticShownId: state.setup.lunaticShownId,
    pool: state.script.roles,
    godfatherOutsider: state.setup.godfatherOutsider || 1,
    balloonistOutsider: state.setup.balloonistOutsider === 1 ? 1 : 0,
    sentinel,
    hostComposition:
      scriptHasCharacters(state.script) ||
      (!sentinel &&
        (Boolean(state.script.fabled?.includes("sentinel")) ||
          Boolean(state.setup.fabled?.includes("sentinel")) ||
          state.script.roles.includes("lilmonsta"))),
    teamOf,
  });

  if (
    supportsRevolutionary(version) &&
    (state.phase === "setup" ||
      ((state.phase === "deal" || state.phase === "seat") &&
        Object.values(state.applied ?? {}).some(
          (entry) => entry.type === "dealGame" && supportsRevolutionary(entry.rulesetVersion),
        ))) &&
    hasRevolutionary(state.script) &&
    !pair &&
    !state.setup.revolutionaryManual
  ) {
    errors.push({
      code: "revolutionary-pair",
      message: "Подтвердите согласие пары Революционеров или выберите ручное управление.",
    });
  }

  if (
    pair &&
    (!validRevolutionaryPair(pair, state.order, state.script) ||
      !state.setup.roles.some((a) =>
        state.setup.roles.some((b) => eligibleRevolutionaryRoles(state, a, b)),
      ))
  ) {
    errors.push({
      code: "revolutionary-deal",
      message: "Выберите допустимый состав для пары Революционеров.",
    });
  }

  if (
    supportsRevolutionary(version) &&
    (state.phase === "deal" || state.phase === "seat") &&
    pair
  ) {
    const a = playerById(state, pair.pair[0]),
      b = playerById(state, pair.pair[1]);

    const ta = realTeamOf(a),
      tb = realTeamOf(b);

    const legal =
      pair.spyAsGood === true
        ? (a?.roleId === "spy" && ta === "evil" && tb === "good") ||
          (b?.roleId === "spy" && tb === "evil" && ta === "good")
        : ta !== null && ta === tb;

    if (!legal)
      errors.push({
        code: "revolutionary-deal",
        message: "Стороны розданных Революционеров не совпадают с подтверждённой парой.",
      });
  }

  if (
    isMixedEdition(state.script.roles) &&
    !isManualScript(state.script) &&
    !scriptHasCharacters(state.script)
  ) {
    if (!scriptRunsAutomatically(state.script)) {
      errors.push({
        code: "script-unsupported",
        message:
          "Этот смешанный сценарий не сертифицирован для автоматической игры: включите ручной режим ведущего.",
      });
    }
  }

  if (state.setup.roles.includes("eviltwin")) {
    const twin = state.setup.evilTwinGoodId;
    const twinTeam = twin ? scriptRoleTeam(state.script, twin) : null;

    if (
      !twin ||
      !state.setup.roles.includes(twin) ||
      twin === "eviltwin" ||
      (twinTeam !== "townsfolk" && twinTeam !== "outsider")
    ) {
      errors.push({
        code: "evil-twin-good",
        message: "Выберите доброго игрока — второго Близнеца.",
      });
    }
  }

  if (state.setup.roles.includes("bountyhunter")) {
    // A manual game resolves the choice at the table; the automatic engine
    // needs the field to apply the team.
    if (!isManualScript(state.script)) {
      const evil = state.setup.bountyHunterEvilId;
      const evilTeam = evil ? scriptRoleTeam(state.script, evil) : null;

      if (!evil || !state.setup.roles.includes(evil) || evilTeam !== "townsfolk") {
        errors.push({
          code: "bounty-hunter-evil",
          message: "Выберите Горожанина, который станет злым.",
        });
      }
    }
  } else if (state.setup.bountyHunterEvilId != null) {
    errors.push({
      code: "bounty-hunter-evil",
      message: "В мешке нет Охотника за головами.",
    });
  }

  // Marionette r3474: "You neighbour the Demon." The check needs dealt seats,
  // so it runs only after the assignment.
  const marionette = orderedPlayers(state).find((player) => player.roleId === "marionette");

  const demon = orderedPlayers(state).find(
    (player) => player.roleId && scriptRoleTeam(state.script, player.roleId) === "demon",
  );

  if (marionette && demon) {
    const seats = state.order.filter((id) => playerById(state, id));
    const left = seats.indexOf(marionette.id);
    const right = seats.indexOf(demon.id);

    const adjacent =
      left >= 0 &&
      right >= 0 &&
      (Math.abs(left - right) === 1 || Math.abs(left - right) === seats.length - 1);

    if (!adjacent) {
      errors.push({
        code: "marionette-neighbor",
        message: "Марионетка должна сидеть рядом с Демоном.",
      });
    }
  }

  return errors;
}

export function secretsErrors(state: GameState, version?: string): SetupProblem[] {
  const errors = setupErrors(state, version);

  if (errors.length) return errors;

  if (state.phase === "setup") {
    errors.push({ code: "not-dealt", message: "Сначала раздайте роли." });

    return errors;
  }

  // Manual-only games need no automatic setup secrets: the host resolves every
  // ability at the table. Every check below is gated by a character actually in
  // play, so a BMR/S&V or mixed pool simply has no Trouble Brewing secret due.
  if (isManualScript(state.script)) return errors;

  const players = orderedPlayers(state);
  // Setup secrets are needed only for the real role. A Drunk who was shown
  // this role wakes and receives false information; no real red herring is due.
  const has = (roleId: string) => players.some((player): boolean => player.roleId === roleId);

  if (has("fortuneteller")) {
    const herring = state.setup.herringId ? playerById(state, state.setup.herringId) : null;

    if (!herring) {
      errors.push({ code: "herring", message: "Выберите красную селёдку Гадалки." });
    } else if (realTeamOf(herring) !== "good") {
      errors.push({ code: "herring-team", message: "Красная селёдка должна быть добрым игроком." });
    }
  }

  const infoChecks: [string, string, string][] = [
    ["washerwoman", "townsfolk", "Прачка"],
    ["librarian", "outsider", "Библиотекарь"],
    ["investigator", "minion", "Сыщик"],
  ];

  for (const [roleId, team, label] of infoChecks) {
    if (!has(roleId)) continue;
    const info = state.setup.info[roleId];

    if (roleId === "librarian" && info && "zero" in info && info.zero) {
      // The zero is true while every Outsider in play can register as
      // something else: the Recluse may register as a Minion or a Demon.
      const fixedOutsider = players.some(
        (player) => roleTeam(player.roleId || "") === "outsider" && player.roleId !== "recluse",
      );

      if (fixedOutsider) {
        errors.push({
          code: "librarian-zero",
          message: "Библиотекарь не может узнать «ноль», если в игре есть Изгой, кроме Отшельника.",
        });
      }

      continue;
    }

    const pairInfo = info && !("zero" in info) ? info : null;

    if (
      !pairInfo ||
      !pairInfo.roleId ||
      !Array.isArray(pairInfo.pair) ||
      pairInfo.pair.length !== 2
    ) {
      errors.push({ code: "info-" + roleId, message: label + ": выберите роль и двух игроков." });
      continue;
    }

    if (pairInfo.pair[0] === pairInfo.pair[1]) {
      errors.push({ code: "info-pair-" + roleId, message: label + ": нужны два разных игрока." });
    }

    if (
      !players.some((player) => player.id === pairInfo.pair[0]) ||
      !players.some((player) => player.id === pairInfo.pair[1])
    ) {
      errors.push({
        code: "info-missing-" + roleId,
        message: label + ": один из игроков не найден.",
      });
    }

    if (roleTeam(pairInfo.roleId) !== team) {
      errors.push({
        code: "info-team-" + roleId,
        message: label + ": выбранная роль не того типа.",
      });
    }

    const infoTeam = roleTeam(pairInfo.roleId);
    const pairPlayers = pairInfo.pair.map((id) => playerById(state, id));

    // A shown character that is not in play is legal when a Spy registers as
    // it (Townsfolk or Outsider) or a Recluse registers as a Minion.
    const revolutionaryChoice = Boolean(
      state.setup.revolutionary &&
      !state.setup.revolutionary.spent &&
      state.script.roles.includes(pairInfo.roleId) &&
      pairInfo.pair.some((id) => state.setup.revolutionary?.pair.includes(id)),
    );

    const registering =
      revolutionaryChoice ||
      pairPlayers.some(
        (player) =>
          player &&
          (infoTeam === "townsfolk" || infoTeam === "outsider"
            ? player.roleId === "spy"
            : infoTeam === "minion"
              ? player.roleId === "recluse"
              : false),
      );

    if (!state.setup.roles.includes(pairInfo.roleId) && !registering) {
      errors.push({
        code: "info-inplay-" + roleId,
        message: label + ": выбранная роль должна быть в игре.",
      });
    }

    const includesTrue =
      revolutionaryChoice ||
      pairPlayers.some(
        (player) =>
          player &&
          (player.roleId === pairInfo.roleId ||
            ((infoTeam === "townsfolk" || infoTeam === "outsider") && player.roleId === "spy") ||
            (infoTeam === "minion" && player.roleId === "recluse")),
      );

    if (!includesTrue) {
      errors.push({
        code: "info-true-" + roleId,
        message:
          label + ": хотя бы один из двух должен быть этой ролью или подходящей регистрацией.",
      });
    }
  }

  const drunk = players.find((player) => player.roleId === "drunk");
  const mask = drunk && drunk.shownRoleId;
  const maskCheck = mask && infoChecks.find(([id]) => id === mask);

  if (maskCheck) {
    const info = state.setup.info[mask];
    const pairInfo = info && !("zero" in info) ? info : null;
    // False information may be anything, including the Librarian's zero.
    const zeroInfo = mask === "librarian" && info !== null && info !== undefined && "zero" in info;
    const expectedTeam = maskCheck[1];

    const validPair =
      pairInfo &&
      Array.isArray(pairInfo.pair) &&
      pairInfo.pair.length === 2 &&
      pairInfo.pair[0] &&
      pairInfo.pair[1] &&
      pairInfo.pair[0] !== pairInfo.pair[1] &&
      players.some((player) => player.id === pairInfo.pair[0]) &&
      players.some((player) => player.id === pairInfo.pair[1]);

    if (!zeroInfo) {
      if (!pairInfo || !pairInfo.forDrunk || !pairInfo.roleId || !validPair) {
        errors.push({
          code: "drunk-info",
          message: "Пьяница: выберите ложную роль и двух игроков.",
        });
      } else if (roleTeam(pairInfo.roleId) !== expectedTeam) {
        errors.push({
          code: "drunk-info-team",
          message: "Пьяница: ложная роль должна быть того же типа, что показанная роль.",
        });
      }
    }
  }

  return errors;
}

export function autoSecrets(
  state: GameState,
  options: { onlyMissing?: boolean } = {},
): GameState | PhaseRejection {
  const guard = lifecycleGuard(state, "autoSecrets");

  if (guard) return guard;
  const onlyMissing = options.onlyMissing === true;
  const players = orderedPlayers(state);

  const byTeam = (team: string) =>
    players.filter((player) => roleTeam(player.roleId || "") === team);

  if (state.setup.roles.includes("fortuneteller") && (!onlyMissing || !state.setup.herringId)) {
    const good = players.filter(
      (player) => realTeamOf(player) === "good" && player.roleId !== "fortuneteller",
    );

    if (good.length) state.setup.herringId = good[0]!.id;
  }

  const pickPair = (truePlayer: Player): InfoPair | null => {
    const decoy = players.find((player) => player.id !== truePlayer.id);

    if (!decoy) return null;
    const pair: [string, string] = [truePlayer.id, decoy.id];
    // SAFETY: pickPair is called only for seated roster players, which are assigned a role.
    const roleId = truePlayer.roleId as RoleId;

    return { roleId, pair, matchIndex: 0 };
  };

  if (
    state.setup.roles.includes("washerwoman") &&
    (!onlyMissing || !state.setup.info.washerwoman)
  ) {
    const actor = players.find((player) => player.roleId === "washerwoman");

    const truePlayer =
      byTeam("townsfolk").find((player) => !actor || player.id !== actor.id) ||
      byTeam("townsfolk")[0];

    if (truePlayer) state.setup.info.washerwoman = pickPair(truePlayer);
  }

  if (state.setup.roles.includes("librarian") && (!onlyMissing || !state.setup.info.librarian)) {
    const outsiders = byTeam("outsider");

    if (!outsiders.length) {
      state.setup.info.librarian = { zero: true, pair: [] };
    } else {
      state.setup.info.librarian = pickPair(outsiders[0]!);
    }
  }

  if (
    state.setup.roles.includes("investigator") &&
    (!onlyMissing || !state.setup.info.investigator)
  ) {
    const minions = byTeam("minion");

    if (minions.length) state.setup.info.investigator = pickPair(minions[0]!);
  }

  return state;
}

export function dealGame(
  state: GameState,
  options: { assignment?: Record<string, string>; random?: () => number } = {},
  ports: CommandExecutionContext = systemPorts,
) {
  const guard = lifecycleGuard(state, "dealGame");

  if (guard) return guard;
  const errors = setupErrors(state, ports.rulesetVersion);

  if (errors.length) return { ok: false, errors };
  const roles = state.setup.roles.slice();
  const assignment = options.assignment || null;

  if (assignment) {
    for (const [id, roleId] of Object.entries(assignment)) {
      if (!state.players[id]) return { ok: false, error: "Место " + id + " не найдено." };
      const defined = Boolean(state.script.characters?.[roleId]);

      if ((!isSupportedRole(roleId) && !defined) || !state.script.roles.includes(roleId)) {
        return { ok: false, error: "Роль не входит в сценарий: " + roleId };
      }
    }

    // The assignment must place every bag role once over the seat order. A
    // duplicate, a role outside the bag or a seat without a role would deal a
    // character the table does not have.
    const placed: string[] = [];

    for (const player of orderedPlayers(state)) {
      const roleId = assignment[player.id];

      if (!roleId) {
        return {
          ok: false,
          error: "Раздача не совпадает с составом: у места " + player.seat + " нет роли.",
        };
      }

      placed.push(roleId);
    }

    const bag: string[] = roles.slice().sort();
    const dealt: string[] = placed.sort();

    if (bag.length !== dealt.length || bag.some((id, at) => id !== dealt[at])) {
      return { ok: false, error: "Раздача не совпадает с составом мешка." };
    }
  }

  const shuffled = roles.slice();

  if (!assignment) {
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor((options.random || (() => ports.rng.next()))() * (i + 1));
      const tmp = shuffled[i]!;
      shuffled[i] = shuffled[j]!;
      shuffled[j] = tmp;
    }
  }

  const pair = supportsRevolutionary(ports.rulesetVersion) ? state.setup.revolutionary : undefined;

  if (
    pair &&
    (!validRevolutionaryPair(pair, state.order, state.script) ||
      (assignment
        ? !revolutionaryAssignmentLegal(
            state,
            state.order.map((id) => assignment[id]!),
          )
        : !arrangeRevolutionaryDeal(state, shuffled)))
  ) {
    return {
      ok: false,
      errorCode: "error.revolutionary-deal",
      error: "Невозможно раздать Революционерам согласованные стороны.",
    };
  }

  if (pair) delete pair.spent;
  orderedPlayers(state).forEach((player, index) => {
    const roleId = assignment ? assignment[player.id] : shuffled[index];

    const shown =
      roleId === "drunk"
        ? state.setup.drunkShownId
        : roleId === "marionette"
          ? state.setup.marionetteShownId
          : roleId === "lunatic"
            ? state.setup.lunaticShownId
            : roleId;

    player.roleId = roleId || null;
    player.shownRoleId = shown || null;
    const roleTeamValue = roleId ? scriptRoleTeam(state.script, roleId) : null;
    player.team = roleId
      ? roleTeamValue === "minion" || roleTeamValue === "demon"
        ? "evil"
        : "good"
      : null;
    player.alive = true;
    player.claimed = false;
    player.reminders = [];
    player.used = {};
    player.voteToken = true;
    player.butlerMasterId = null;
    player.changedFrom = null;
    player.deadAt = null;
    player.notes = "";
  });

  state.bluffs = (state.setup.count >= 7 ? state.setup.bluffs : []).slice();

  if (lilMonstaInPlay(state)) state.bluffs = [];
  // Bounty Hunter r3396: the chosen Townsfolk is evil from the start.
  const evilTownsfolk = state.setup.bountyHunterEvilId;

  if (evilTownsfolk) {
    const holder = orderedPlayers(state).find((player) => player.roleId === evilTownsfolk);

    if (holder) holder.team = "evil";
  }

  // The Evil Twin pair is a pair of players, not a pair of roles: a later
  // character change must not move the win to whoever inherits the character.
  const evilTwin = orderedPlayers(state).find((player) => player.roleId === "eviltwin");

  const goodTwin = state.setup.evilTwinGoodId
    ? orderedPlayers(state).find((player) => player.roleId === state.setup.evilTwinGoodId)
    : null;

  state.setup.evilTwinPlayerId = evilTwin ? evilTwin.id : null;
  state.setup.evilTwinGoodPlayerId =
    evilTwin && goodTwin && goodTwin.id !== evilTwin.id ? goodTwin.id : null;
  state.herringId = null;
  state.setup.herringId = null;
  state.setup.info = { washerwoman: null, librarian: null, investigator: null };
  state.phase = "deal";
  state.night = { number: 1, queue: [], currentIndex: 0, demonChanged: false };
  state.day = {
    number: 1,
    morning: [],
    nominations: [],
    activeNominationId: null,
    execution: null,
    ended: false,
    open: false,
  };
  state.deaths = [];
  state.executions = [];
  state.effects = [];
  state.juggler = null;
  state.lastDay = null;
  state.fangguJumped = false;
  // A new deal starts from a clean slate: the old gossip, grandchild choice,
  // manual corrections and host notes belong to the previous game.
  state.gossip = null;
  state.setup.grandmotherId = null;
  state.corrections = [];
  state.notes = "";
  state.winner = null;
  state.reviewOpen = false;
  state.publicRevealed = false;
  state.setup.ready = false;
  state.log = [];
  addLog(
    state,
    {
      kind: "setup",
      title: "Роли разданы",
      detail: "Передайте устройство по кругу. Не обсуждайте роли до конца первой ночи.",
    },
    ports,
  );

  return { ok: true };
}

export function claimSeat(
  state: GameState,
  playerId: string,
  name: string,
  ports: CommandExecutionContext = systemPorts,
) {
  const guard = lifecycleGuard(state, "claimSeat");

  if (guard) return guard;
  const player = playerById(state, playerId);

  if (!player) return { ok: false, errorCode: "error.1", error: "Игрок не найден." };

  if (!player.roleId) return { ok: false, errorCode: "error.48", error: "Роль ещё не раздана." };

  if (player.claimed) return { ok: false, errorCode: "error.49", error: "Этот номер уже занят." };
  player.name =
    String(name || "")
      .trim()
      .slice(0, 24) || player.name;
  player.claimed = true;
  addLog(
    state,
    {
      secret: true,
      kind: "deal",
      title: "Место " + player.seat + " занято",
      detail: player.name,
      playerId: player.id,
    },
    ports,
  );

  return { ok: true, player };
}

// ---------------------------------------------------------------------------
// Manual correction
