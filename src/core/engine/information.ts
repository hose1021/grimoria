import {
  usesNativeCatfishingAcquisition,
  isLegacyAcquiredCatfishingWake,
} from "./catfishing-acquired.ts";
import type { GameState, InfoPair, NightStep, Player, RoleId } from "../model/types.ts";
import {
  isBoolean,
  isExternalArray,
  isExternalRecord,
  isNumber,
  isString,
} from "../model/external.ts";

type Registrations = Record<string, string>;

type InfoOptions = {
  given?: ExternalRecord | null;
  targetIds?: string[];
  registrations?: Registrations;
  /** The Gambler's guess, when the step names a character as well as a player. */
  roleId?: RoleId | null;
};

/** What a night step hands the Storyteller: computed, chosen or missing. */
export type InfoResult = {
  kind: string;
  value?: ExternalValue;
  roleId?: RoleId | null;
  pair?: string[];
  matchIndex?: number;
  impaired?: boolean;
  needsChoice?: boolean;
  options?: ExternalValue[];
  text?: string;
  /** Catalog key for `text`; the stored Russian sentence stays the fallback. */
  textKey?: string;
  textVars?: Record<string, string | number | undefined>;
  /** The Storyteller's own wording of the answer the player hears. */
  answerText?: string;
  /** The players an introduction note names, each with the character shown. */
  shown?: { playerId: string; roleId: RoleId | null }[];
  /** Runs of false information end with the shared Storyteller suffix. */
  falsifiedSuffix?: boolean;
  /** The Vortox forces a same-type player choice, never a free-text answer. */
  sameBalloonistType?: boolean;
  /** An impaired actor may receive false or true information; not mandatory. */
  mayBeFalseSuffix?: boolean;
  missing?: boolean;
  /** The host answers because the data source is missing, not because the answer is false. */
  hostAnswer?: boolean;
  zero?: boolean;
  bluffs?: string[];
  demonId?: string | null;
  lunaticId?: string | null;
  marionetteId?: string | null;
  playerId?: string | null;
};

// Trouble Brewing domain: information. No DOM or persistence.
import { ALL_ROLES, roleTeam } from "../model/rules.ts";
import { orderedPlayers, playerById } from "../model/state.ts";
import { oldMarionetteRecipient } from "./legacy-marionette.ts";

import { nightAt } from "./context.ts";
import { isImpaired } from "./effects.ts";
import { registrationError } from "./host-choice.ts";
import {
  alignmentOf,
  characterChoices,
  informationFacts,
  previousBalloonistType,
} from "./information-facts.ts";

export {
  alignmentOf,
  registersAsDemon,
  registersAsTownsfolk,
  registersAsMinion,
  registersAsOutsider,
  characterChoices,
} from "./information-facts.ts";

import { informationOf, nightStepFor } from "../roles/night-step.ts";
import { roleModule } from "../roles/registry.ts";
import type { RoleModule } from "../roles/types.ts";
import type { InformationValue } from "../roles/ability.ts";
import { resolveInformationCapability } from "./ability.ts";
import { bmrInfoForStep, lunaticDemonInfoRecipient } from "./bmr.ts";
import type { CommandExecutionContext } from "../model/ports.ts";
import { systemPorts } from "../model/ports.ts";
import {
  answersZeroForAnyRole,
  falsifiesForeignVortoxInfo,
  filtersBountyHunterAnswers,
  filtersBalloonistAnswers,
  revalidatesLibrarianZero,
} from "./command-versions.ts";
import { svInfoForStep, vortoxFalsifies } from "./sv.ts";

/**
 * The number of evil pairs a Chef would be shown under these registrations.
 * The rule is the role module's; this query hands it the engine's facts
 * outside a night step.
 */
export function chefCount(state: GameState, registrations: Registrations = {}): number {
  const module = roleModule("chef");
  const information = informationOf(module);

  if (!module || !information) return 0;

  const decision = resolveInformationCapability(
    module,
    informationFacts(state, {
      actorId: "",
      infoKind: information.infoKind,
      targetIds: [],
      registrations,
      impaired: false,
      at: nightAt(state),
    }),
  );

  return decision?.kind === "answer" && isNumber(decision.value) ? decision.value : 0;
}

/**
 * Whether a Fortune Teller who chose these players hears yes. The rule is the
 * role module's; this query hands it the engine's facts outside a night step.
 */
export function fortuneTellerYes(
  state: GameState,
  targetIds: string[] | undefined,
  registrations: Registrations = {},
): boolean {
  const module = roleModule("fortuneteller");
  const information = informationOf(module);

  if (!module || !information) return false;

  const decision = resolveInformationCapability(
    module,
    informationFacts(state, {
      actorId: "",
      infoKind: information.infoKind,
      targetIds: targetIds || [],
      registrations,
      impaired: false,
      at: nightAt(state),
    }),
  );

  return decision?.kind === "answer" && decision.value === true;
}

// ---------------------------------------------------------------------------
// Night queue

/**
 * The record of an answer the Storyteller prepared in setup: one of two
 * players is a particular character. The role names the characters such an
 * answer can show, and says with `orZero` whether its ability has a zero
 * answer; `zeroAnswered` is that declaration, or the older behavior a recorded
 * command keeps. What was prepared, whether anything was, and the zero are
 * read here from the record kept under the role's id.
 */
function preparedInfo(
  state: GameState,
  roleId: string,
  actor: Player | null,
  impaired: boolean,
  possible: readonly InformationValue[],
  zeroAnswered: boolean,
  version: string | undefined,
  registrations: Registrations = {},
): InfoResult {
  const setup = state.setup.info[roleId];

  // The players a false answer points at until the host chooses: the first
  // two seats that are not the acting one.
  const firstOthers = () =>
    orderedPlayers(state)
      .filter((player) => !actor || player.id !== actor.id)
      .map((player) => player.id)
      .slice(0, 2);

  if (!setup) {
    // The night start refuses a Drunk without a prepared false answer, so only
    // a game saved before that check has none: the host is offered a default.
    // A Marionette shown this role has the same masked false answer.
    if (actor && (actor.roleId === "drunk" || actor.roleId === "marionette")) {
      const options = [...possible];

      if (zeroAnswered) options.push("zero");
      // SAFETY: possible is the role's character-option domain; its first entry is a RoleId when present.
      const firstRole = options[0] as RoleId | undefined;

      return {
        kind: "one-of-two",
        missing: false,
        roleId: firstRole || null,
        pair: firstOthers(),
        matchIndex: 0,
        impaired: true,
        needsChoice: true,
        options,
        text: "Пьяница: предложена ложная информация.",
      };
    }

    return { kind: "one-of-two", missing: true, needsChoice: true };
  }

  if ("zero" in setup && setup.zero) {
    // "Or that zero are in play" is the Librarian's answer alone (r1721): the
    // Washerwoman (r2630) and the Investigator (r2983) always learn a
    // character. A zero held for a role that does not declare it is no
    // prepared answer, as the setup check says, so the step asks for setup.
    if (!zeroAnswered) return { kind: "one-of-two", missing: true, needsChoice: true };

    // The record of the zero, with the Outsider options and sentences, is
    // still written here: the role declares the form, not the record.
    if (impaired) {
      const options = ALL_ROLES.filter((id) => roleTeam(id) === "outsider");

      return {
        kind: "one-of-two",
        zero: true,
        roleId: options[0] || null,
        pair: firstOthers(),
        matchIndex: 0,
        impaired,
        needsChoice: true,
        // The true zero answer stays legal: a drunk or poisoned player may
        // still receive true information (Drunk r3271 "may give false").
        options: [...options, "zero"],
        text: "Игрок отравлен или пьян: можно показать ложную пару или верный ответ «нет Изгоев».",
      };
    }

    // A setup zero may depend on a Recluse registering as a Minion (Librarian
    // r3256). If that option is gone at the wake, ask the host for a new answer.
    if (
      revalidatesLibrarianZero(version) &&
      orderedPlayers(state).some(
        (player) =>
          roleTeam(player.roleId ?? "") === "outsider" &&
          !characterChoices(state, player.id).some((role) => roleTeam(role) !== "outsider"),
      )
    ) {
      return { kind: "one-of-two", missing: true, needsChoice: true };
    }

    return { kind: "one-of-two", zero: true, text: "В игре нет Изгоев." };
  }

  // SAFETY: after the librarian zero branch returns, setup is a prepared pair (its zero flag is false or absent).
  const pairInfo = setup as InfoPair;

  if (!pairInfo.roleId || !Array.isArray(pairInfo.pair) || pairInfo.pair.length !== 2) {
    return { kind: "one-of-two", missing: true, needsChoice: true };
  }

  // A prepared pair may rely on a Spy or Recluse registering as the shown
  // character. A registrant that is drunk or poisoned at this moment has no
  // ability (States r1039), so a sober role can no longer truthfully give the
  // prepared answer. Ask the host to correct setup instead of forcing it.
  const pairHasPlayers = pairInfo.pair.every((id) => Boolean(playerById(state, id)));

  const shownRoleStillPossible =
    !impaired &&
    (!pairHasPlayers ||
      pairInfo.pair.some((id) =>
        characterChoices(state, id, false, registrations).includes(
          // SAFETY: pairInfo is a prepared pair validated with a non-empty roleId.
          pairInfo.roleId as RoleId,
        ),
      ));

  if (!impaired && !shownRoleStillPossible) {
    return { kind: "one-of-two", missing: true, needsChoice: true };
  }

  const options = [...possible];

  // The Librarian's zero is one of its own answer forms (r1721). An impaired
  // Librarian may be shown it as false information even when an Outsider is
  // in play (States r1039).
  if (impaired && zeroAnswered) options.push("zero");

  return {
    kind: "one-of-two",
    roleId: pairInfo.roleId,
    pair: pairInfo.pair.slice(),
    // The Storyteller's mark of the real player: a note of setup, not a part
    // of what the ability learns.
    matchIndex: pairInfo.matchIndex || 0,
    impaired,
    needsChoice: impaired,
    options: impaired ? options : [],
  };
}

/**
 * The answer of a role module that owns its information. Null means the module
 * declares none and the engine keeps its own path.
 *
 * The role says what its ability learns and which answers exist. Whether the
 * ability works is the engine's fact: an impaired owner gets the host's answer
 * from the values the role says are possible, and the true one stays among
 * them (Drunk r3271: the information may be false). An answer the Storyteller
 * prepared in setup is not the role's to compute: the role says so, and the
 * record is read from setup.
 */
export function moduleInfoForStep(
  state: GameState,
  module: RoleModule | null | undefined,
  step: NightStep,
  options: InfoOptions = {},
  ports: CommandExecutionContext = systemPorts,
  impairedOverride?: boolean,
): InfoResult | null {
  const information = informationOf(module);

  if (!module || !information) return null;
  const actor = step.actorId ? playerById(state, step.actorId) : null;
  const at = nightAt(state);
  const impaired = impairedOverride ?? (actor ? isImpaired(state, actor.id, at) : false);

  const decision = resolveInformationCapability(
    module,
    informationFacts(state, {
      actorId: actor ? actor.id : "",
      infoKind: information.infoKind,
      targetIds: options.targetIds || step.targetIds || [],
      registrations: options.registrations || step.registrations || {},
      impaired,
      at,
      version: ports.rulesetVersion,
      rulesetVersion: ports.rulesetVersion,
    }),
  );

  const infoKind =
    step.acquiredRoleWake && usesNativeCatfishingAcquisition(state, ports.rulesetVersion)
      ? (step.infoKind ?? "none")
      : (nightStepFor(module, at.number)?.infoKind ?? "none");

  if (decision?.kind === "note") return { kind: "none", text: decision.text };

  // The Grimoire is shown, not told: the record has no value, offers nothing
  // and is the same for an impaired owner.
  if (decision?.kind === "grimoire") return { kind: "grimoire" };

  if (decision?.kind === "prepared") {
    return preparedInfo(
      state,
      module.id,
      actor,
      impaired,
      decision.possible,
      // A command recorded before the zero became the Librarian's alone keeps
      // its answer, so its journal replays as written.
      decision.orZero === true || answersZeroForAnyRole(ports.rulesetVersion),
      ports.rulesetVersion,
      options.registrations || step.registrations || {},
    );
  }

  if (decision?.kind !== "answer") {
    // A step that learns a character and has no player to read yet keeps its
    // record: a question with every character. The table shows it only once a
    // player is chosen, and the completion refuses the step before that.
    return infoKind === "character"
      ? { kind: "character", roleId: null, needsChoice: true, options: ALL_ROLES.slice() }
      : { kind: "none" };
  }

  // A working ability whose answer depends on a registration is the host's
  // choice among the legal values; an impaired one among every possible value.
  const legal = decision.legal ?? [];

  if (infoKind === "character") {
    // The record of a character names the player and lists what the player
    // may be shown as, also when that is one character.
    const choices = impaired ? [...(decision.possible ?? [])] : [...legal];

    return {
      kind: "character",
      // SAFETY: the role's character answer domain yields RoleId strings.
      roleId: decision.value as RoleId,
      playerId: decision.subjectId ?? null,
      impaired,
      needsChoice: impaired || choices.length > 1,
      options: choices,
    };
  }

  const registrationChoice = !impaired && legal.length > 1;

  return {
    kind: infoKind,
    value: decision.value,
    impaired,
    needsChoice: impaired || registrationChoice,
    options: impaired ? [...(decision.possible ?? [])] : registrationChoice ? [...legal] : [],
  };
}

function isInfoOption(value: unknown): value is ExternalValue {
  return (
    value === null ||
    value === undefined ||
    isString(value) ||
    isNumber(value) ||
    isBoolean(value) ||
    isExternalArray(value) ||
    isExternalRecord(value)
  );
}

/**
 * The answer domain a foreign information step may show. Used only when the
 * role's own impaired branch names no possible values.
 */
function answerDomain(state: GameState, info: InfoResult): ExternalValue[] {
  if (info.kind === "yes-no") return [true, false];

  if (info.kind === "number")
    return Array.from({ length: orderedPlayers(state).length + 1 }, (_, index) => index);

  if (info.kind === "character") return ALL_ROLES.slice();

  if (info.kind === "player") return orderedPlayers(state).map((player) => player.id);

  if (info.kind === "alignment") return ["good", "evil", "neither"];

  if (info.kind === "one-of-two") {
    const team = info.roleId ? roleTeam(info.roleId) : null;

    return team ? ALL_ROLES.filter((id) => roleTeam(id) === team) : ALL_ROLES.slice();
  }

  return [];
}

/** Whether an offered option repeats the true answer the guard must hide. */
function isTrueAnswer(info: InfoResult, option: ExternalValue): boolean {
  if (info.kind === "number" || info.kind === "yes-no") return option === info.value;

  if (info.kind === "player") return String(option) === String(info.value);

  if (info.kind === "one-of-two" && option === "zero") return info.zero === true;

  return info.roleId != null && String(option) === String(info.roleId);
}

/** No previous reveal means there is no type to compare. Leave the first wake alone. */
export function vortoxBalloonistType(state: GameState, step: NightStep, version?: string) {
  return step.roleId === "balloonist" &&
    state.night.number > 1 &&
    filtersBalloonistAnswers(version) &&
    vortoxFalsifies(state, step.roleId)
    ? previousBalloonistType(state)
    : null;
}

/**
 * Vortox r3316: "Townsfolk abilities yield false info." The Sects & Violets
 * path falsifies its own answers. This guard covers a Trouble Brewing or Bad
 * Moon Rising information role in a mixed game. It reads the live table, so a
 * Vortox the Pit-Hag creates mid-game counts, and an impaired one does not,
 * as `vortoxFalsifies` already decides. The host chooses the false answer; the
 * app never invents one, and the computed answer is never stored.
 */
function crossEditionVortoxInfo(
  state: GameState,
  step: NightStep,
  options: InfoOptions,
  ports: CommandExecutionContext,
  info: InfoResult,
): InfoResult {
  const role = step.roleId;

  if (!role || step.sv) return info;

  if (!falsifiesForeignVortoxInfo(ports.rulesetVersion)) return info;
  // Balloonist r3392: every different type would be true. Vortox r3316
  // requires the same type even when the Balloonist is drunk or poisoned.
  const required = vortoxBalloonistType(state, step, ports.rulesetVersion);

  if (required) {
    const registrations = options.registrations ?? step.registrations ?? {};

    return {
      kind: "player",
      impaired: info.impaired ?? false,
      needsChoice: true,
      options: state.order.filter((id) => {
        const type = registrations[id];

        if (type && !registrationError(state, { [id]: type }, required)) return true;

        return roleTeam(state.players[id]?.roleId ?? "") === required;
      }),
      sameBalloonistType: true,
      falsifiedSuffix: true,
      mayBeFalseSuffix: false,
    };
  }

  if (!["number", "yes-no", "one-of-two", "character", "player"].includes(info.kind)) return info;

  if (!vortoxFalsifies(state, role)) return info;
  // Ask the role's own impaired branch for every value it may show, then drop
  // the true one. A role with no such branch falls back to its answer domain.
  const module = roleModule(role);
  const all = module ? moduleInfoForStep(state, module, step, options, ports, true) : null;

  const declared = all?.options;

  const offered: ExternalValue[] =
    declared && declared.length ? declared.filter(isInfoOption) : answerDomain(state, info);

  if (info.kind === "one-of-two") {
    // The answer is the pair plus the character. The host chooses both, so the
    // prepared pair is cleared: a prepared character held by either chosen
    // player would make the statement true. The completion rejects that pair.
    const possible = offered.flatMap((option) => {
      const value = String(option);

      if (value === "zero") return info.zero !== true ? [value] : [];

      return value !== String(info.roleId) ? [value] : [];
    });

    return {
      ...info,
      roleId: null,
      pair: [],
      needsChoice: true,
      options: possible.length ? possible : answerDomain(state, info),
      falsifiedSuffix: true,
      mayBeFalseSuffix: false,
    };
  }

  // Bounty Hunter r3396 asks about alignment, not a single true player.
  // The role's domain already excludes earlier reveals. Filter that domain
  // by this wake's registrations even for a poisoned Hunter (Vortox r3316).
  if (
    role === "bountyhunter" &&
    info.kind === "player" &&
    filtersBountyHunterAnswers(ports.rulesetVersion)
  ) {
    const registrations = options.registrations ?? step.registrations ?? {};

    return {
      ...info,
      value: undefined,
      needsChoice: true,
      options: offered.filter(
        (id) => isString(id) && alignmentOf(state, playerById(state, id), registrations) === "good",
      ),
      falsifiedSuffix: true,
      mayBeFalseSuffix: false,
    };
  }

  const falseOptions = offered.filter((option) => !isTrueAnswer(info, option));

  return {
    ...info,
    value: undefined,
    roleId: null,
    needsChoice: true,
    options: falseOptions.length
      ? falseOptions
      : answerDomain(state, info).filter((option) => !isTrueAnswer(info, option)),
    falsifiedSuffix: true,
    mayBeFalseSuffix: false,
  };
}

export function infoForStep(
  state: GameState,
  step: NightStep,
  options: InfoOptions = {},
  ports: CommandExecutionContext = systemPorts,
): InfoResult {
  return crossEditionVortoxInfo(
    state,
    step,
    options,
    ports,
    rawInfoForStep(state, step, options, ports),
  );
}

/** The role's own answer, before the mixed-game Vortox guard. */
function rawInfoForStep(
  state: GameState,
  step: NightStep,
  options: InfoOptions = {},
  ports: CommandExecutionContext = systemPorts,
): InfoResult {
  const acquired =
    usesNativeCatfishingAcquisition(state, ports.rulesetVersion) &&
    (step.acquiredRoleWake || isLegacyAcquiredCatfishingWake(state, step, ports.rulesetVersion));

  if (acquired && step.acquiredHerringChoice)
    return {
      kind: "note",
      textKey: "note.catfishing.herring",
      text: "Выберите доброго игрока для Красной Селёдки.",
    };

  if (acquired && step.roleId === "investigator") {
    const actor = step.actorId ? playerById(state, step.actorId) : null;
    const impaired = actor ? isImpaired(state, actor.id) : false;

    const roles = state.script.roles.filter(
      (role) =>
        roleTeam(role) === "minion" &&
        (impaired || state.order.some((id) => characterChoices(state, id).includes(role))),
    );

    const roleId = roles[0] ?? null;
    const match = state.order.find((id) => roleId && characterChoices(state, id).includes(roleId));

    return {
      kind: "one-of-two",
      roleId,
      pair: match
        ? [match, ...state.order.filter((id) => id !== match).slice(0, 1)]
        : state.order.slice(0, 2),
      needsChoice: true,
      options: roles,
      impaired,
    };
  }

  if (acquired && step.roleId === "grandmother") return bmrInfoForStep(state, step, options, ports);

  if (acquired && step.roleId === "chef")
    return (
      moduleInfoForStep(
        state,
        roleModule("chef"),
        { ...step, acquiredRoleWake: true, infoKind: "number" },
        options,
        ports,
      ) ?? { kind: "none" }
    );

  if (step.bmr) return bmrInfoForStep(state, step, options, ports);

  if (step.sv) return svInfoForStep(state, step, options, ports.rulesetVersion, ports.replaying);
  const role = step.roleId;

  if (step.kind === "system") {
    if (step.system === "demoninfo") {
      return {
        kind: "demon-info",
        bluffs: step.bluffs || [],
        lunaticId: lunaticDemonInfoRecipient(state, step, ports),
        // Old completed Minion info is historical; only supplement the
        // still-pending private Demon card without rewriting a recorded answer.
        marionetteId: isString(step.marionetteId)
          ? step.marionetteId
          : oldMarionetteRecipient(state, step, true),
      };
    }

    if (step.system === "minioninfo") {
      return { kind: "minion-info", demonId: step.demonId ?? null };
    }

    return { kind: "note", text: step.note || "" };
  }

  // A role answers from its module; a step of a role that owns no answer has
  // none.
  const owned = moduleInfoForStep(state, role ? roleModule(role) : null, step, options, ports);

  return owned ?? { kind: "none" };
}

// ---------------------------------------------------------------------------
// Death, inheritance and win
