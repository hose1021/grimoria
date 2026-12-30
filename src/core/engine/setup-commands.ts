import type { CommandPayloads } from "../commands/contracts.ts";
import { isBoolean, isExternalRecord, isNumber, isString } from "../model/external.ts";
import type {
  GameState,
  InfoPair,
  RoleId,
  Script,
  ScriptCharacter,
  ScriptEdition,
} from "../model/types.ts";
import { scriptRunsAutomatically } from "../model/script-definition.ts";
import { createGame, playerById, realTeamOf, setRoster } from "../model/state.ts";
import {
  bluffCandidates,
  isMixedEdition,
  isSupportedRole,
  randomBluffs,
  requiredBluffs,
  roleTeam,
} from "../model/rules.ts";
import { FABLED_ROLE_IDS } from "../model/role-ids.ts";
import { preservesFabled } from "./command-versions.ts";
import { supportsRevolutionary } from "./command-versions.ts";
import { hasRevolutionary, validRevolutionaryPair, adjacentPair } from "../model/revolutionary.ts";
import { scriptRoleTeam } from "../model/scripts.ts";
import { isFabledRole } from "../model/travellers.ts";
import { autoSecrets, dealGame } from "./setup.ts";
import { startNight } from "./night.ts";
import { importPlayableGame as importState, journalIntegrity } from "./import-integrity.ts";
import { lifecycleGuard } from "./lifecycle.ts";
import { replaceContents } from "./command-state.ts";
import { systemPorts } from "../model/ports.ts";
import type { CommandExecutionContext } from "../model/ports.ts";

const INFO_ROLES = {
  washerwoman: true,
  librarian: true,
  investigator: true,
} satisfies Record<string, true>;

export function startGame(
  state: GameState,
  options: { assignment?: Record<string, string>; secrets?: boolean } = {},
  ports: CommandExecutionContext = systemPorts,
) {
  const guard = lifecycleGuard(state, "startGame");

  if (guard) return guard;

  if (!state.setup.roles.length) {
    return { ok: false, errorCode: "error.34", error: "Сначала соберите мешок." };
  }

  if (state.phase === "setup") {
    const dealt = dealGame(
      state,
      options.assignment ? { assignment: options.assignment } : {},
      ports,
    );

    if (!dealt.ok) return dealt;
  }

  state.order.forEach((id, index) => {
    const player = state.players[id];

    if (player) player.seat = index + 1;
  });

  if (state.phase === "deal") state.phase = "seat";

  if (options.secrets !== false) autoSecrets(state, { onlyMissing: true });

  return startNight(state, ports);
}

const SCRIPT_EDITIONS: readonly ScriptEdition[] = ["tb", "bmr", "snv", "custom"];

function scriptTeamOf(state: GameState) {
  return (id: string) => {
    const team = scriptRoleTeam(state.script, id);

    return team === "townsfolk" || team === "outsider" || team === "minion" || team === "demon"
      ? team
      : null;
  };
}

const isCharacterTeam = (value: ExternalValue): value is ScriptCharacter["team"] =>
  value === "townsfolk" ||
  value === "outsider" ||
  value === "minion" ||
  value === "demon" ||
  value === "fabled";

function normalizeScript(script: ExternalValue, version?: string) {
  if (!isExternalRecord(script))
    return { ok: false, errorCode: "error.script", error: "Некорректный сценарий." };
  const value = script;

  if (!isString(value.id) || !value.id)
    return { ok: false, errorCode: "error.script", error: "У сценария нет id." };

  if (!isString(value.name) || !value.name)
    return { ok: false, errorCode: "error.script", error: "У сценария нет названия." };

  if (!Array.isArray(value.roles)) {
    return { ok: false, errorCode: "error.roles", error: "В сценарии нет списка ролей." };
  }

  if (!value.roles.length && value.edition !== "custom") {
    return { ok: false, errorCode: "error.roles", error: "В сценарии нет ролей." };
  }

  const characters: Record<string, ScriptCharacter> = {};

  if (value.characters !== undefined) {
    if (!isExternalRecord(value.characters)) {
      return {
        ok: false,
        errorCode: "error.script",
        error: "Некорректные определения персонажей.",
      };
    }

    for (const [id, raw] of Object.entries(value.characters)) {
      const entry = isExternalRecord(raw) ? raw : null;
      const name = entry && isString(entry.name) ? entry.name.trim() : "";
      const ability = entry && isString(entry.ability) ? entry.ability.trim() : "";

      const team = entry && isCharacterTeam(entry.team) ? entry.team : null;

      if (!entry || !id || !name || !ability || !team) {
        return {
          ok: false,
          errorCode: "error.unknown",
          error: "Неполное определение персонажа: " + id,
        };
      }

      const reminders = Array.isArray(entry.reminders)
        ? entry.reminders.filter(
            (item): item is string => typeof item === "string" && Boolean(item),
          )
        : [];

      const character: ScriptCharacter = {
        id,
        name: name.slice(0, 80),
        team,
        ability: ability.slice(0, 400),
      };

      if (isNumber(entry.firstNight)) character.firstNight = entry.firstNight;

      if (isNumber(entry.otherNight)) character.otherNight = entry.otherNight;

      if (reminders.length) character.reminders = reminders;

      characters[id] = character;
    }
  }

  const hasCharacters = Object.keys(characters).length > 0;

  const requestedEdition = SCRIPT_EDITIONS.find((edition) => edition === value.edition) ?? "custom";

  if (hasCharacters && requestedEdition !== "custom") {
    return {
      ok: false,
      errorCode: "error.script",
      error: "Определения персонажей допустимы только в своём сценарии.",
    };
  }

  const unique: string[] = [];

  for (const id of value.roles) {
    if (!isString(id)) {
      return {
        ok: false,
        errorCode: "error.unknown",
        error: "Неподдерживаемая роль в сценарии: " + id,
      };
    }

    // SAFETY: isSupportedRole only checks membership in known role sets, so any string is safe to test.
    const supported = isSupportedRole(id as RoleId);

    if (!supported && !characters[id]) {
      return {
        ok: false,
        errorCode: "error.unknown",
        error: "Неподдерживаемая роль в сценарии: " + id,
      };
    }

    if (!supported && characters[id]?.team === "fabled") {
      return {
        ok: false,
        errorCode: "error.unknown",
        error: "Сказочник не может занимать место: " + id,
      };
    }

    if (!unique.includes(id)) unique.push(id);
  }

  const travellers = Array.isArray(value.travellers)
    ? value.travellers.filter((id): id is string => typeof id === "string")
    : [];

  const fabled =
    preservesFabled(version) && Array.isArray(value.fabled)
      ? [
          ...new Set(
            value.fabled.filter(
              (id): id is string =>
                typeof id === "string" && FABLED_ROLE_IDS.some((role) => role === id),
            ),
          ),
        ]
      : [];

  const mixed = isMixedEdition(unique);

  if (value.manualOnly === true && !mixed && !hasCharacters) {
    return {
      ok: false,
      errorCode: "error.79",
      error: "Ручной режим доступен только смешанному сценарию.",
    };
  }

  const candidate: Script = {
    id: value.id.slice(0, 80),
    name: value.name.slice(0, 80),
    edition: hasCharacters ? "custom" : requestedEdition,
    source: isString(value.source) ? value.source : "manual",
    author: String(value.author || "").slice(0, 80),
    roles: unique,
  };

  if (hasCharacters) candidate.characters = characters;

  if (travellers.length) candidate.travellers = travellers;

  if (fabled.length) candidate.fabled = fabled;

  if (isString(value.rulesetRevision)) candidate.rulesetRevision = value.rulesetRevision;

  return {
    ok: true,
    script: {
      ...candidate,
      // Sandbox characters are data for the host: such a script never runs
      // automatically. A mixed pool falls back to manual only when this build
      // cannot certify its interactions.
      manualOnly: hasCharacters
        ? true
        : isBoolean(value.manualOnly)
          ? value.manualOnly
          : mixed && !scriptRunsAutomatically(candidate),
    },
  };
}

function normalizeBag(state: GameState) {
  const roles = state.setup.roles || [];
  const scriptRoles = (state.script && state.script.roles) || [];

  if (!roles.includes("godfather")) state.setup.godfatherOutsider = 1;
  else if (
    state.setup.godfatherOutsider == null ||
    ![1, -1].includes(state.setup.godfatherOutsider)
  )
    state.setup.godfatherOutsider = 1;

  if (!roles.includes("eviltwin")) {
    state.setup.evilTwinGoodId = null;
  } else {
    // The opposing twin is the Storyteller's choice (r3101), not a derived
    // default: the bag keeps an existing legal choice and stays without one
    // otherwise, so setup validation asks the host for it.
    const teamOf = scriptTeamOf(state);

    const good = roles.filter(
      (id) => id !== "eviltwin" && (teamOf(id) === "townsfolk" || teamOf(id) === "outsider"),
    );

    if (state.setup.evilTwinGoodId && !good.includes(state.setup.evilTwinGoodId))
      state.setup.evilTwinGoodId = null;
  }

  if (!roles.includes("lunatic")) {
    state.setup.lunaticShownId = null;

    if (state.setup.lunaticShownExplicit !== undefined) state.setup.lunaticShownExplicit = false;

    if (state.setup.lunaticBluffs !== undefined) state.setup.lunaticBluffs = [];
  } else {
    const teamOf = scriptTeamOf(state);
    const demons = scriptRoles.filter((id) => teamOf(id) === "demon");
    const inPlay = roles.find((id) => teamOf(id) === "demon");

    // Older histories use a sticky mask and must keep metadata omitted: the
    // canonical state also seeds future random commands during replay.
    if (
      state.setup.lunaticShownExplicit === false ||
      !state.setup.lunaticShownId ||
      !demons.includes(state.setup.lunaticShownId)
    ) {
      state.setup.lunaticShownId = inPlay || demons[0] || null;

      if (state.setup.lunaticShownExplicit !== undefined) state.setup.lunaticShownExplicit = false;
    }

    if (state.setup.lunaticBluffs !== undefined) {
      const eligible = bluffCandidates({
        pool: scriptRoles,
        roles,
        recipient: "lunatic",
        teamOf: scriptTeamOf(state),
      });

      state.setup.lunaticBluffs = [...new Set(state.setup.lunaticBluffs)]
        .filter((id) => eligible.includes(id))
        .slice(0, 3);
    }
  }

  if (!roles.includes("drunk")) {
    state.setup.drunkShownId = null;
  } else {
    const current = state.setup.drunkShownId;
    const teamOf = scriptTeamOf(state);

    const valid =
      current &&
      scriptRoles.includes(current) &&
      teamOf(current) === "townsfolk" &&
      !roles.includes(current);

    if (!valid) {
      const unused = scriptRoles.filter((id) => teamOf(id) === "townsfolk" && !roles.includes(id));
      state.setup.drunkShownId = unused[0] || null;
    }
  }

  if (!roles.includes("marionette")) {
    delete state.setup.marionetteShownId;
  } else {
    const current = state.setup.marionetteShownId;
    const teamOf = scriptTeamOf(state);
    const good = (id: string) => teamOf(id) === "townsfolk" || teamOf(id) === "outsider";

    const valid =
      current && scriptRoles.includes(current) && good(current) && !roles.includes(current);

    if (!valid) {
      const unused = scriptRoles.filter((id) => good(id) && !roles.includes(id));
      state.setup.marionetteShownId = unused[0] || null;
    }
  }

  // Balloonist r3392: the printed +0 or +1 Outsider is the host's choice. The
  // shift applies to the real character or to a Marionette shown as it (jinx).
  if (!roles.includes("balloonist") && state.setup.marionetteShownId !== "balloonist") {
    delete state.setup.balloonistOutsider;
  } else if (state.setup.balloonistOutsider !== 1) {
    state.setup.balloonistOutsider = 0;
  }

  const needed = requiredBluffs(state.setup.count);

  if (!needed) {
    state.setup.bluffs = [];
  } else {
    const seen = new Set();

    const eligible = bluffCandidates({
      pool: scriptRoles,
      roles,
      drunkShownId: state.setup.drunkShownId,
      recipient: "demon",
      teamOf: scriptTeamOf(state),
    });

    state.setup.bluffs = (Array.isArray(state.setup.bluffs) ? state.setup.bluffs : [])
      .filter((id) => {
        if (!eligible.includes(id) || seen.has(id)) return false;
        seen.add(id);

        return true;
      })
      .slice(0, 3);
  }
}

function resetGameForSetup(state: GameState) {
  state.night = { number: 0, queue: [], currentIndex: 0, demonChanged: false };
  state.day = {
    number: 0,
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
  state.corrections = [];
  state.gossip = null;
  state.mastermind = null;
  state.fangguJumped = false;
  state.winner = null;
  state.reviewOpen = false;
  state.publicRevealed = false;
  state.bluffs = [];
  state.herringId = null;
  state.setup.ready = false;
  state.log = [];
}

export function bagUpdate(
  state: GameState,
  payload: CommandPayloads["bagUpdate"],
  ports: CommandExecutionContext = systemPorts,
) {
  const patch = payload.patch || {};
  // A roster reset is the supported route back to setup. Every other bag edit
  // belongs to the setup family and must not reach a running game.
  const resets = patch.resetRoster === true || patch.count != null;

  if (
    supportsRevolutionary(ports.rulesetVersion) &&
    state.phase !== "setup" &&
    !resets &&
    (patch.revolutionary !== undefined ||
      patch.revolutionaryManual !== undefined ||
      (patch.script && (state.setup.revolutionary || state.setup.revolutionaryManual)))
  )
    return {
      ok: false,
      errorCode: "error.revolutionary-locked",
      error: "Пара уже подтверждена и роли розданы. Для изменения начните новую раздачу.",
    };

  if (!resets) {
    const guard = lifecycleGuard(state, "bagUpdate");

    if (guard) return guard;
  }

  if (patch.phase != null && (patch.phase !== "setup" || patch.resetRoster !== true)) {
    return { ok: false, errorCode: "error.47", error: "Игра уже началась." };
  }

  const count = patch.count != null ? Number(patch.count) : state.setup.count;

  if (!Number.isInteger(count) || count < 5 || count > 15) {
    return { ok: false, errorCode: "error.bag-count", error: "Игроков должно быть от 5 до 15." };
  }

  if (patch.script) {
    const normalized = normalizeScript(patch.script, ports.rulesetVersion);

    if (!normalized.ok) return normalized;

    if (!normalized.script)
      return { ok: false, errorCode: "error.script", error: "Некорректный сценарий." };
    state.script = normalized.script;
    state.scriptId = normalized.script.id;

    if (state.setup.fabled) {
      const kept = state.setup.fabled.filter((id) => isFabledRole(state.script, id));

      if (kept.length) state.setup.fabled = kept;
      else delete state.setup.fabled;
    }
  }

  if (patch.resetRoster) {
    setRoster(state, count);
    resetGameForSetup(state);
    state.phase = "setup";
  } else if (patch.count != null) {
    setRoster(state, count);
    resetGameForSetup(state);
  }

  const scriptRoles = (state.script && state.script.roles) || [];

  if (patch.roles != null) {
    if (!Array.isArray(patch.roles))
      return { ok: false, errorCode: "error.roles", error: "Некорректный список ролей." };

    for (const id of patch.roles) {
      if (!isSupportedRole(id) && !state.script.characters?.[id]) {
        return { ok: false, errorCode: "error.unknown", error: "Неизвестная роль: " + id };
      }

      if (!scriptRoles.includes(id)) {
        return {
          ok: false,
          errorCode: "error.outside-script",
          error: "Роль не входит в сценарий: " + id,
        };
      }
    }

    state.setup.roles = patch.roles.slice();
  }

  if (patch.bluffs != null) {
    if (!Array.isArray(patch.bluffs))
      return { ok: false, errorCode: "error.roles", error: "Некорректный список блефов." };

    for (const id of patch.bluffs) {
      if (!isSupportedRole(id) && !state.script.characters?.[id]) {
        return { ok: false, errorCode: "error.unknown", error: "Неизвестная роль: " + id };
      }

      if (!scriptRoles.includes(id)) {
        return {
          ok: false,
          errorCode: "error.bluffs-outside-script",
          error: "Блеф не входит в сценарий: " + id,
        };
      }
    }

    state.setup.bluffs = patch.bluffs.slice();
  }

  if (patch.fabled !== undefined) {
    if (
      !Array.isArray(patch.fabled) ||
      patch.fabled.some((id) => !isString(id) || !isFabledRole(state.script, id)) ||
      new Set(patch.fabled).size !== patch.fabled.length
    ) {
      return {
        ok: false,
        errorCode: "error.fabled",
        error: "Выберите разных известных Сказочников.",
      };
    }

    if (patch.fabled.length) state.setup.fabled = patch.fabled.slice();
    else delete state.setup.fabled;
  }

  if (patch.drunkShownId !== undefined) state.setup.drunkShownId = patch.drunkShownId;

  if (patch.marionetteShownId !== undefined)
    state.setup.marionetteShownId = patch.marionetteShownId;

  if (patch.lunaticShownId !== undefined) {
    state.setup.lunaticShownId = patch.lunaticShownId;

    if (patch.lunaticShownExplicit === undefined && state.setup.lunaticShownExplicit !== undefined)
      state.setup.lunaticShownExplicit = patch.lunaticShownId != null;
  }

  if (patch.lunaticShownExplicit !== undefined) {
    if (!isBoolean(patch.lunaticShownExplicit))
      return {
        ok: false,
        errorCode: "error.lunatic-mode",
        error: "Некорректный режим роли Безумца.",
      };
    state.setup.lunaticShownExplicit = patch.lunaticShownExplicit;
  }

  if (patch.lunaticBluffs !== undefined) {
    const eligible = bluffCandidates({
      pool: scriptRoles,
      roles: state.setup.roles,
      recipient: "lunatic",
      teamOf: scriptTeamOf(state),
    });

    if (
      !Array.isArray(patch.lunaticBluffs) ||
      patch.lunaticBluffs.length > 3 ||
      new Set(patch.lunaticBluffs).size !== patch.lunaticBluffs.length ||
      patch.lunaticBluffs.some((id) => !eligible.includes(id))
    )
      return {
        ok: false,
        errorCode: "error.lunatic-bluffs",
        error: "Выберите до трёх разных добрых ролей из сценария для Безумца.",
      };
    state.setup.lunaticBluffs = patch.lunaticBluffs.slice();
  }

  if (patch.godfatherOutsider !== undefined)
    state.setup.godfatherOutsider = patch.godfatherOutsider;

  if (patch.balloonistOutsider !== undefined) {
    if (patch.balloonistOutsider !== 0 && patch.balloonistOutsider !== 1)
      return {
        ok: false,
        errorCode: "error.balloonist-outsider",
        error: "Некорректный сдвиг Изгоев Воздухоплавателя.",
      };
    state.setup.balloonistOutsider = patch.balloonistOutsider;
  }

  if (patch.bountyHunterEvilId !== undefined) {
    if (patch.bountyHunterEvilId !== null) {
      const team = scriptRoleTeam(state.script, patch.bountyHunterEvilId);

      if (team !== "townsfolk" || !state.setup.roles.includes(patch.bountyHunterEvilId))
        return {
          ok: false,
          errorCode: "error.bounty-hunter-evil",
          error: "Выберите Горожанина из мешка.",
        };
    }

    state.setup.bountyHunterEvilId = patch.bountyHunterEvilId;
  }

  if (patch.evilTwinGoodId !== undefined) state.setup.evilTwinGoodId = patch.evilTwinGoodId;

  if (supportsRevolutionary(ports.rulesetVersion)) {
    if (!hasRevolutionary(state.script)) {
      delete state.setup.revolutionary;
      delete state.setup.revolutionaryManual;
    }

    if (patch.revolutionaryManual !== undefined) {
      if (
        !isBoolean(patch.revolutionaryManual) ||
        !hasRevolutionary(state.script) ||
        (patch.revolutionaryManual && patch.revolutionary)
      )
        return {
          ok: false,
          errorCode: "error.revolutionary-pair",
          error: "Выберите ручное или автоматическое управление Революционерами.",
        };

      if (patch.revolutionaryManual) {
        delete state.setup.revolutionary;
        state.setup.revolutionaryManual = true;
      } else delete state.setup.revolutionaryManual;
    }

    if (patch.revolutionary !== undefined) {
      if (patch.revolutionary === null) delete state.setup.revolutionary;
      else if (
        !validRevolutionaryPair(patch.revolutionary, state.order, state.script) ||
        "spent" in patch.revolutionary
      ) {
        return {
          ok: false,
          errorCode: "error.revolutionary-pair",
          error: "Выберите двух соседей, подтвердивших согласие.",
        };
      } else {
        delete state.setup.revolutionaryManual;

        const revolutionary: NonNullable<GameState["setup"]["revolutionary"]> = {
          pair: [...patch.revolutionary.pair],
          consentConfirmed: true,
        };

        if (patch.revolutionary.spyAsGood) revolutionary.spyAsGood = true;

        state.setup.revolutionary = revolutionary;
      }
    }
  }

  normalizeBag(state);

  if (patch.shuffleBluffs !== undefined) {
    const recipient = patch.shuffleBluffs;

    if (recipient !== "demon" && recipient !== "lunatic")
      return {
        ok: false,
        errorCode: "error.bluffs-recipient",
        error: "Неизвестный получатель блефов.",
      };

    if (recipient === "demon" && !requiredBluffs(state.setup.count))
      return {
        ok: false,
        errorCode: "error.bluffs-small-game",
        error: "Демон получает блефы только при семи и более игроках.",
      };

    if (recipient === "lunatic" && !state.setup.roles.includes("lunatic"))
      return { ok: false, errorCode: "error.lunatic-missing", error: "В мешке нет Безумца." };

    const selected = randomBluffs(
      {
        pool: scriptRoles,
        roles: state.setup.roles,
        drunkShownId: state.setup.drunkShownId,
        recipient,
        teamOf: scriptTeamOf(state),
      },
      () => ports.rng.next(),
    );

    if (!selected)
      return {
        ok: false,
        errorCode: "error.bluffs-pool",
        error: "В сценарии недостаточно подходящих добрых ролей для трёх блефов.",
      };

    if (recipient === "lunatic") state.setup.lunaticBluffs = selected;
    else state.setup.bluffs = selected;
  }

  return { ok: true };
}

export function setOrder(
  state: GameState,
  payload: CommandPayloads["setOrder"],
  ports: CommandExecutionContext = systemPorts,
) {
  const guard = lifecycleGuard(state, "setOrder", ports.rulesetVersion);

  if (guard) return guard;
  const order = Array.isArray(payload.order) ? payload.order.map(String) : null;

  if (!order) return { ok: false, errorCode: "error.order", error: "Некорректный порядок мест." };
  const ids = Object.keys(state.players);

  if (
    order.length !== ids.length ||
    new Set(order).size !== order.length ||
    order.some((id) => !state.players[id])
  ) {
    return {
      ok: false,
      errorCode: "error.order",
      error: "Порядок мест должен содержать каждого игрока один раз.",
    };
  }

  if (
    supportsRevolutionary(ports.rulesetVersion) &&
    state.setup.revolutionary &&
    !adjacentPair(order, state.setup.revolutionary.pair)
  )
    return {
      ok: false,
      errorCode: "error.revolutionary-pair",
      error: "Революционеры должны сидеть рядом.",
    };
  state.order = order;
  // `seat` mirrors the order: validateState and importGame require it, so an
  // unsynced reorder would save a game that cannot be loaded back.
  order.forEach((id, index) => {
    const player = state.players[id];

    if (player) player.seat = index + 1;
  });

  if (state.phase === "deal") state.phase = "seat";

  return { ok: true };
}

export function setHerring(state: GameState, payload: CommandPayloads["setHerring"]) {
  const guard = lifecycleGuard(state, "setHerring");

  if (guard) return guard;

  if (payload.playerId == null || payload.playerId === "") {
    state.setup.herringId = null;

    return { ok: true };
  }

  const player = playerById(state, payload.playerId);

  if (!player) return { ok: false, errorCode: "error.1", error: "Игрок не найден." };

  if (realTeamOf(player) !== "good")
    return {
      ok: false,
      errorCode: "error.herring-team",
      error: "Красная селёдка должна быть добрым игроком.",
    };
  state.setup.herringId = player.id;

  return { ok: true };
}

export function setupInfo(
  state: GameState,
  payload: {
    roleId: CommandPayloads["setSetupInfo"]["roleId"];
    info?: ExternalValue;
  },
) {
  const guard = lifecycleGuard(state, "setSetupInfo");

  if (guard) return guard;
  const roleId = payload.roleId;

  if (!Object.hasOwn(INFO_ROLES, roleId))
    return { ok: false, error: "Неизвестная информационная роль." };

  const patch = isExternalRecord(payload.info) ? payload.info : null;

  if (!patch) return { ok: false, error: "Некорректная информация." };

  if (patch.zero === true) {
    state.setup.info[roleId] = { zero: true, pair: [] };

    return { ok: true };
  }

  const current = state.setup.info[roleId];
  const stored = current && "roleId" in current && !("zero" in current) ? current : null;
  let pair: [string, string] = stored ? [stored.pair[0], stored.pair[1]] : ["", ""];

  if (
    Array.isArray(patch.pair) &&
    patch.pair.length === 2 &&
    isString(patch.pair[0]) &&
    isString(patch.pair[1])
  )
    pair = [patch.pair[0], patch.pair[1]];

  // An explicit string is the host's choice: a supported role, or "" to clear
  // it. Anything else keeps the stored role, so a pair edit cannot drop it.
  // SAFETY: the empty string is the setup sentinel for a cleared role; supported roles are RoleId strings.
  const chosenRole =
    isString(patch.roleId) && (patch.roleId === "" || isSupportedRole(patch.roleId as RoleId))
      ? (patch.roleId as InfoPair["roleId"])
      : stored
        ? stored.roleId
        : ("" as InfoPair["roleId"]);

  const next: InfoPair = { roleId: chosenRole, pair };

  if (isNumber(patch.matchIndex)) next.matchIndex = patch.matchIndex;

  if (isBoolean(patch.forDrunk)) next.forDrunk = patch.forDrunk;

  state.setup.info[roleId] = next;

  return { ok: true };
}

export function normalizeSecrets(state: GameState) {
  const guard = lifecycleGuard(state, "normalizeSecrets");

  if (guard) return guard;
  const players = Object.values(state.players || {});
  const has = (roleId: string) => players.some((player): boolean => player.roleId === roleId);

  if (has("librarian") && !players.some((player) => roleTeam(player.roleId || "") === "outsider")) {
    state.setup.info.librarian = { zero: true, pair: [] };
  }

  return { ok: true };
}

export function setNotes(state: GameState, payload: CommandPayloads["setNotes"]) {
  state.notes = String(payload.notes || "");

  return { ok: true };
}

export function setReviewOpen(state: GameState, payload: CommandPayloads["setReviewOpen"]) {
  state.reviewOpen = Boolean(payload.open);

  return { ok: true };
}

export function newGame(
  state: GameState,
  payload: CommandPayloads["newGame"],
  ports: CommandExecutionContext = systemPorts,
) {
  const count = payload.count == null ? 8 : Number(payload.count);

  if (!Number.isInteger(count) || count < 5 || count > 15) {
    return { ok: false, error: "Игроков должно быть от 5 до 15." };
  }

  replaceContents(state, createGame(count, ports));

  return { ok: true };
}

export function importGame(state: GameState, payload: CommandPayloads["importGame"]) {
  const imported = importState(String(payload.text == null ? "" : payload.text));

  if (!imported.ok) return { ok: false, error: imported.error };
  const integrity = journalIntegrity(imported.state);

  if (integrity) return { ok: false, error: integrity };
  replaceContents(state, imported.state);

  return { ok: true };
}
