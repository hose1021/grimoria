import {
  isCatNativeRole,
  usesNativeCatfishingAcquisition,
} from "../../core/engine/catfishing-acquired.ts";
import { givenIsLegal } from "../../core/engine/host-choice.ts";
import { isExternalRecord, isString } from "../../core/model/external.ts";
import {
  encodeRevolutionaryRegistration,
  automaticRevolutionary,
} from "../../core/model/revolutionary.ts";
import { revolutionaryRegistrationError } from "../../core/engine/revolutionary.ts";
// Screen projections for the storyteller console. The screens render these
// derived values; they never call the engine to compute a rule themselves.
import {
  activeEffects,
  attackNeedsRedirect,
  bansheeAwake,
  bmrDrunkEffect,
  bmrKillableTargets,
  bmrGoonDeathChoices,
  projectShabalothRegurgitation,
  shabalothRegurgitationChoices,
  requiresShabalothGrandmotherReturn,
  usesOrdinaryShabalothRegurgitation,
  bmrFirstDeathReplacements,
  type BmrFirstDeathReplacement,
  butlerMaster,
  bmrCannotDie,
  canSkipStep,
  characterChoices,
  currentAt,
  currentStep,
  demonChangePending,
  DEMON_ROLES,
  executionThreshold,
  evilTwinHolder,
  infoForStep,
  vortoxBalloonistType,
  isImpaired,
  jugglerCanGuess,
  jugglerRecordFor,
  klutzEntryContext,
  madnessEffects,
  madnessReviewsDue,
  pendingDaySweetheart,
  protectionFor,
  professorTargetLegal,
  registrationError,
  savantTruthChoices,
  savantVisitedToday,
  secretsErrors,
  setupErrors,
  soldierSafe,
  stepProgress,
  survivesExecutionAllowed,
  vigormortisPoisonChoices,
  redirectedVigormortisPoisonChoices,
  svMayorRedirectNeeded,
  pendingMoonchild,
} from "../../core/engine/index.ts";
import { initialLilMonstaHolderAllowed, isDemonPlayer } from "../../core/model/lilmonsta.ts";
import { isTravellerRole } from "../../core/model/travellers.ts";
import {
  hasAbility,
  livingPlayers,
  orderedPlayers,
  playerById,
  registersAlive,
  realTeamOf,
} from "../../core/model/state.ts";
import { isManualScript } from "../../core/model/rules.ts";
import type {
  Effect,
  GameState,
  Juggler,
  NightStep,
  Player,
  RoleId,
  SavantTruth,
} from "../../core/model/types.ts";
import type { InfoResult } from "../../core/engine/index.ts";
import { vortoxFalsifies } from "../../core/engine/sv.ts";

export interface SetupProblem {
  code: string;
  message: string;
}

/** How many night steps are done and how many the queue holds. */
export function progressProjection(state: GameState): { done: number; total: number } {
  return stepProgress(state);
}

/** The phase-level facts the night, day and deal cards render. */
/** Living players a nomination may start from; a registered-dead Zombuul cannot nominate. */
export function nominatorChoices(state: GameState): Player[] {
  const awake = bansheeAwake(state);

  return orderedPlayers(state).filter((player) => registersAlive(player) || player.id === awake);
}

/**
 * The Professor's seat rule (r3298): a seat is disabled while its player
 * registers alive. A living Zombuul that registered its first death is a legal
 * choice the engine spends without resurrecting anyone.
 */
export function professorSeatDisabled(player: Player): boolean {
  return !professorTargetLegal(player);
}

export type SeatBlockReason =
  | "self"
  | "traveller"
  | "alive-only"
  | "holder"
  | "previous-target"
  | "registers-alive";

/** Why a seat cannot be chosen for the current night step, or null when legal. */
export function targetSeatBlockReason(
  state: GameState,
  step: NightStep,
  player: Player,
): SeatBlockReason | null {
  if (
    (step.targetMode === "one-other" && player.id === step.actorId) ||
    (step.sv &&
      ["dreamer", "seamstress"].includes(String(step.roleId)) &&
      player.id === step.actorId)
  )
    return "self";

  if (step.roleId === "dreamer" && isTravellerRole(state.script, player.roleId)) return "traveller";

  if (step.sv && step.roleId === "snakecharmer" && !player.alive) return "alive-only";

  if (step.lilmonstaStep === "holder" && !initialLilMonstaHolderAllowed(state, player.id))
    return "holder";

  if (step.previousTarget === player.id) return "previous-target";

  if (step.bmr && step.roleId === "professor" && professorSeatDisabled(player))
    return "registers-alive";

  if (
    step.bmr &&
    step.targetMode === "one-any" &&
    step.canResurrect &&
    !player.alive &&
    step.roleId !== "moonchild" &&
    String(step.roleId) !== "professor"
  )
    return "alive-only";

  return null;
}

/** Whether a seat cannot be chosen as a target for the current night step. */
export function targetSeatDisabled(state: GameState, step: NightStep, player: Player): boolean {
  return targetSeatBlockReason(state, step, player) !== null;
}

export type RegistrationChoice = {
  player: Player;
  value: string;
};

export { createdDemonDeathTarget as deathSourceTarget } from "../../core/engine/sv.ts";

export interface KlutzEntryProjection {
  player: Player;
  death: GameState["deaths"][number] | undefined;
  historical: boolean;
}

export function klutzEntryProjection(state: GameState): KlutzEntryProjection | null {
  return klutzEntryContext(state);
}

/** Options the table supports and the engine will accept at this moment. */
export function registrationChoicesProjection(
  state: GameState,
  step: NightStep,
  targets: readonly string[] = [],
): RegistrationChoice[] {
  const type = vortoxBalloonistType(state, step);

  if (type) {
    return orderedPlayers(state).flatMap((player) =>
      registrationError(state, { [player.id]: type }, type) ? [] : [{ player, value: type }],
    );
  }

  const alignment =
    step.roleId === "chef" ||
    (step.roleId === "noble" && !!state.setup.revolutionary) ||
    step.roleId === "empath" ||
    step.roleId === "seamstress" ||
    (step.roleId === "bountyhunter" && vortoxFalsifies(state, step.roleId));

  const demon = step.roleId === "fortuneteller";

  const ordinary =
    alignment || demon
      ? orderedPlayers(state).flatMap((player) => {
          const value =
            player.roleId === "recluse"
              ? demon
                ? "demon"
                : "evil"
              : alignment && player.roleId === "spy"
                ? "good"
                : null;

          return value && !registrationError(state, { [player.id]: value })
            ? [{ player, value }]
            : [];
        })
      : [];

  const choices: RegistrationChoice[] = [...ordinary];

  if (!state.setup.revolutionary || state.setup.revolutionary.spent) return choices;

  for (const id of state.setup.revolutionary.pair) {
    const player = playerById(state, id);

    if (!player) continue;
    const opposite = realTeamOf(player) === "good" ? "evil" : "good";
    const values = [encodeRevolutionaryRegistration(null, opposite)];

    for (const roleId of state.script.roles) {
      if (roleId === player.roleId) continue;
      values.push(
        encodeRevolutionaryRegistration(roleId, null),
        encodeRevolutionaryRegistration(roleId, opposite),
      );
    }

    for (const value of values) {
      if (!revolutionaryRegistrationError(state, step, targets, { [id]: value }))
        choices.push({ player, value });
    }
  }

  return choices;
}

// Only an actual Mathematician wake reads the abnormal ledger
// (Mathematician r3365). A script declaring the Mathematician, the Pit-Hag,
// the Philosopher or the Professor does not consume anything by itself; a
// queued Mathematician step covers a holder created mid-night before that
// step resolves. An inert mark is busywork, so no consumer means no panel.
export function abnormalLedgerConsumer(state: GameState): boolean {
  const queued = state.night.queue.some(
    (step) => !step.done && !step.skipped && step.roleId === "mathematician",
  );

  if (queued) return true;

  return orderedPlayers(state).some(
    (player) => player.alive && hasAbility(player, "mathematician"),
  );
}

export interface TableProjection {
  step: NightStep | null;
  skippable: boolean;
  progress: { done: number; total: number };
  pendingDemonChange: NightStep | null;
  living: number;
  threshold: number;
  twinHolderId: string | null;
}

export function tableProjection(state: GameState): TableProjection {
  const living = livingPlayers(state).length;
  const step = currentStep(state);

  return {
    step,
    skippable: step ? canSkipStep(state, step) : false,
    progress: progressProjection(state),
    pendingDemonChange: demonChangePending(state),
    living,
    threshold: executionThreshold(living),
    twinHolderId: evilTwinHolder(state)?.id ?? null,
  };
}

export interface ArtistProjection {
  playerId: string;
  used: boolean;
  /** A living, unimpaired Vortox in play forces a false answer (Vortox r3316). */
  falseAnswer: boolean;
}

/** The living Artist, a Drunk shown the Artist, or a Philosopher who borrowed it. */
/**
 * Whether the engine would accept the Pacifist's survival for this execution
 * target now: a good target and a living, unimpaired Pacifist in play. The
 * console derives the control from this projection, never from a role list.
 */
export function survivalProjection(state: GameState, targetId: string | null | undefined): boolean {
  return Boolean(targetId) && survivesExecutionAllowed(state, String(targetId));
}

export function artistProjection(state: GameState): ArtistProjection | null {
  const player = orderedPlayers(state).find(
    (candidate) => candidate.alive && hasAbility(candidate, "artist"),
  );

  if (!player) return null;

  return {
    playerId: player.id,
    used: Boolean(player.used.artist),
    falseAnswer: vortoxFalsifies(state, "artist"),
  };
}

export function fishermanRevolutionaryChoices(
  state: GameState,
  actorId: string,
): RegistrationChoice[] {
  if (
    !automaticRevolutionary(state.script) ||
    !state.setup.revolutionary ||
    state.setup.revolutionary.spent ||
    isImpaired(state, actorId)
  )
    return [];
  const choices: RegistrationChoice[] = [];

  for (const id of state.setup.revolutionary.pair) {
    const player = playerById(state, id);

    if (!player) continue;
    const opposite = realTeamOf(player) === "good" ? "evil" : "good";
    choices.push({ player, value: encodeRevolutionaryRegistration(null, opposite) });

    for (const roleId of state.script.roles)
      if (roleId !== player.roleId) {
        choices.push(
          { player, value: encodeRevolutionaryRegistration(roleId, null) },
          { player, value: encodeRevolutionaryRegistration(roleId, opposite) },
        );
      }
  }

  return choices;
}

export function fishermanOralAdvice(state: GameState): boolean {
  return automaticRevolutionary(state.script);
}

export function fishermanProjection(state: GameState): { playerId: string } | null {
  const player = orderedPlayers(state).find(
    (candidate) => candidate.alive && hasAbility(candidate, "fisherman"),
  );

  return player && !player.used.fisherman ? { playerId: player.id } : null;
}

export function alsaahirProjection(state: GameState): { playerId: string } | null {
  const player = orderedPlayers(state).find(
    (candidate) => candidate.alive && hasAbility(candidate, "alsaahir"),
  );

  return player && player.used.alsaahirDay !== state.day.number ? { playerId: player.id } : null;
}

export interface AmnesiacProjection {
  playerId: string;
  guessedToday: boolean;
}

/** Each living Amnesiac holder, including a Philosopher or Cannibal who has it. */
export function amnesiacProjections(state: GameState): AmnesiacProjection[] {
  if (isManualScript(state.script)) return [];

  return orderedPlayers(state)
    .filter((player) => player.alive && hasAbility(player, "amnesiac"))
    .map((player) => ({
      playerId: player.id,
      guessedToday: player.used.amnesiacDay === state.day.number,
    }));
}

export interface JugglerProjection {
  holder: Player;
  guesses: Juggler["guesses"] | null;
}

/** Public guesses as recorded by the Storyteller on each holder's first day. */
export function jugglerProjections(state: GameState): JugglerProjection[] {
  if (isManualScript(state.script) || state.day.execution || state.day.ended) return [];

  return orderedPlayers(state)
    .filter((holder) => !holder.used.juggler && jugglerCanGuess(state, holder.id))
    .map((holder) => ({ holder, guesses: jugglerRecordFor(state, holder.id)?.guesses ?? null }));
}

export interface SavantProjection {
  playerId: string;
  visitedToday: boolean;
  choices: SavantTruth[];
}

/** Each living holder has a private visit and their own legal truth patterns. */
export function savantProjections(state: GameState): SavantProjection[] {
  return orderedPlayers(state)
    .filter((player) => player.alive && hasAbility(player, "savant"))
    .map((player) => ({
      playerId: player.id,
      visitedToday: savantVisitedToday(state, player.id),
      choices: savantTruthChoices(state, player.id),
    }));
}

export function savantProjection(state: GameState): SavantProjection | null {
  return savantProjections(state)[0] ?? null;
}

export interface MadnessReviewProjection {
  effect: Effect;
  playerId: string;
  pending: boolean;
}

/** Active host-only madness and whether it still needs today's review. */
export function madnessReviewProjection(state: GameState): MadnessReviewProjection[] {
  const due = new Set(madnessReviewsDue(state).map((effect) => effect.id));
  const seatOrder = new Map(orderedPlayers(state).map((player, index) => [player.id, index]));

  return (
    madnessEffects(state)
      // A token told on this night is for tomorrow: it must not offer the
      // Storyteller a night execution before the player had that day.
      .filter(
        (effect) =>
          !(
            state.phase === "night" &&
            (effect.madness === "cerenovus" || effect.madness === "harpy") &&
            effect.start &&
            effect.start.phase === "night" &&
            effect.start.number === state.night.number
          ),
      )
      .map((effect) => ({
        effect,
        playerId: String(effect.targetId || ""),
        pending: due.has(effect.id),
      }))
      .sort(
        (left, right) =>
          (seatOrder.get(left.playerId) ?? Infinity) - (seatOrder.get(right.playerId) ?? Infinity),
      )
  );
}

export interface StepProjectionInput {
  targetIds?: string[];
  registrations?: Record<string, string>;
  /** The character a Courtier or Gambler step names. */
  roleId?: string | null;
  resurrectId?: string | null;
}

/** Everything the step card derives for one draft, computed once. */
export interface StepProjection {
  info: InfoResult;
  effects: Effect[];
  needsRedirect: boolean;
  actorImpaired: boolean;
  /** The deaths the outcome control starts with. */
  defaultDeaths: string[];
  /** First-death replacements resolve automatically, outside actual-death markers. */
  firstDeathReplacements: BmrFirstDeathReplacement[];
  /** The seats a Sects & Violets Demon may mark; null keeps the other controls. */
  deathChoices: string[] | null;
  /** The legal death count for a Sects & Violets Demon outcome. */
  minDeaths: number;
  maxDeaths: number;
}

export function stepProjection(
  state: GameState,
  step: NightStep,
  input: StepProjectionInput = {},
): StepProjection {
  const targetIds = input.targetIds || [];
  const ids = [step.actorId || "", ...targetIds];

  const options = input.registrations
    ? { targetIds, registrations: input.registrations, roleId: input.roleId ?? null }
    : { targetIds, roleId: input.roleId ?? null };

  const actorImpaired = step.actorId ? isImpaired(state, step.actorId) : false;
  // A Sects & Violets Demon kills the player it chose (Fang Gu r3320). Only
  // the chosen targets are legal, a living unprotected target must die, and an
  // impaired or dead-target night may record no death.
  // On the creation night the Pit-Hag lets the host decide who dies,
  // including nobody, on both Demon turns (Pit-Hag r3326).
  const svDemon = Boolean(step.sv && !step.arbitraryDeaths && DEMON_ROLES.has(step.roleId || ""));
  const chosen = svDemon ? [...new Set(targetIds.map(String))] : [];
  const target = chosen[0] ? playerById(state, chosen[0]) : null;
  const at = currentAt(state);
  const attackState = projectShabalothRegurgitation(state, step, input.resurrectId);
  const regurgitating = attackState !== state;

  const defaultDeaths = step.bmr
    ? bmrKillableTargets(attackState, step, at, targetIds)
    : target && target.alive && !actorImpaired
      ? [target.id]
      : [];

  const needsRedirect = mayorRedirectNeeded(state, step, targetIds[0] || "");
  const resolvingSvMayor = svDemon && needsRedirect;

  const mandatory =
    svDemon &&
    defaultDeaths.length === 1 &&
    Boolean(step.actorId) &&
    !protectionFor(state, target!.id, at) &&
    !bmrCannotDie(state, target!.id, at, { cause: "ability", demonAttack: true });

  return {
    info: infoForStep(state, step, options),
    effects: activeEffects(state, null).filter(
      (effect) =>
        (effect.sourceId != null && ids.includes(String(effect.sourceId))) ||
        (effect.targetId != null && ids.includes(String(effect.targetId))),
    ),
    needsRedirect,
    actorImpaired,
    defaultDeaths,
    firstDeathReplacements: bmrFirstDeathReplacements(attackState, step, at, targetIds),
    deathChoices: resolvingSvMayor
      ? []
      : svDemon
        ? chosen.filter((id) => playerById(state, id)?.alive && !actorImpaired)
        : step.bmr
          ? (bmrGoonDeathChoices(attackState, step, targetIds, at) ??
            (regurgitating ? targetIds.filter((id) => playerById(attackState, id)?.alive) : null))
          : null,
    minDeaths: mandatory && !resolvingSvMayor ? 1 : 0,
    maxDeaths: svDemon
      ? Number(step.maxTargets || 0) || Math.max(1, chosen.length)
      : Number.MAX_SAFE_INTEGER,
  };
}

/** The host must redirect only a demon attack that would kill a Mayor. */
export function mayorRedirectNeeded(state: GameState, step: NightStep, targetId: string): boolean {
  if (step.sv) return svMayorRedirectNeeded(state, step, targetId);

  if (step.roleId !== "imp") return false;

  return attackNeedsRedirect(state, { attackerId: step.actorId || "", targetId });
}

/** One active madness on a seat: the character claimed, or the Mutant's outsider claim. */
export interface SeatMadness {
  roleId: RoleId | null;
  outsider: boolean;
}

/** The effect, poison, protection and butler facts of one seat. */
export interface SeatProjection {
  impaired: boolean;
  drunk: boolean;
  poisoned: boolean;
  protected: boolean;
  safeFromAttack: boolean;
  butlerMasterId: string | null;
  registeredDead: boolean;
  scheduledDeath: boolean;
  drunkSourceRoleId: RoleId | null;
  poisonSourceRoleId: RoleId | null;
  protectionSourceRoleId: RoleId | null;
  /** Every active madness on the seat: a Cerenovus retarget can stack tokens. */
  madness: SeatMadness[];
}

function sourceRoleOf(state: GameState, sourceId: string | null | undefined): RoleId | null {
  if (!sourceId) return null;
  const player = playerById(state, String(sourceId));

  return player && player.roleId ? player.roleId : null;
}

export function seatProjection(state: GameState, playerId: string): SeatProjection {
  const protection = protectionFor(state, playerId);
  const drunkEffect = bmrDrunkEffect(state, playerId);

  const effects = activeEffects(state, null).filter(
    (effect) => effect.targetId != null && String(effect.targetId) === playerId,
  );

  const poisonEffect = effects.find((effect) => effect.kind === "poison");

  const madnessOfSeat = madnessEffects(state).filter(
    (effect) => effect.targetId != null && String(effect.targetId) === playerId,
  );

  const player = playerById(state, playerId);

  return {
    impaired: isImpaired(state, playerId),
    drunk:
      Boolean(drunkEffect) ||
      Boolean(player && (player.roleId === "drunk" || player.roleId === "marionette")),
    poisoned: Boolean(poisonEffect),
    protected: Boolean(protection),
    safeFromAttack: Boolean(protection) || soldierSafe(state, playerId),
    butlerMasterId: butlerMaster(state, playerId),
    registeredDead: Boolean(player && player.registeredDead),
    scheduledDeath: effects.some((effect) => effect.kind === "pukka-death"),
    drunkSourceRoleId: sourceRoleOf(state, drunkEffect && drunkEffect.sourceId),
    poisonSourceRoleId: sourceRoleOf(state, poisonEffect && poisonEffect.sourceId),
    protectionSourceRoleId: sourceRoleOf(state, protection && protection.sourceId),
    madness: madnessOfSeat.map((effect) => ({
      roleId: isString(effect.roleId) ? effect.roleId : null,
      outsider: effect.madness === "mutant",
    })),
  };
}

/** The legal Vigormortis poison neighbours for the first chosen death. */
export function poisonChoicesProjection(
  state: GameState,
  deathIds: string[],
  redirectId?: string | null,
): string[] {
  if (redirectId && redirectId !== "none")
    return redirectedVigormortisPoisonChoices(state, redirectId);

  return vigormortisPoisonChoices(state, deathIds[0]);
}

/**
 * The dead players the engine accepts for the resurrect select. The Professor
 * may only raise the target the step chose; the Shabaloth only a player it
 * chose last night. A role without that restriction offers every dead player.
 */
export function resurrectChoices(state: GameState, step: NightStep, targetIds: string[]): string[] {
  const dead = orderedPlayers(state)
    .filter((player) => !player.alive)
    .map((player) => player.id);

  if (step.roleId === "professor") {
    return dead.filter((id) => targetIds.includes(id));
  }

  if (step.roleId === "shabaloth") {
    if (usesOrdinaryShabalothRegurgitation(state))
      return shabalothRegurgitationChoices(state, step);
    const used = (step.actorId ? playerById(state, step.actorId) : null)?.used;

    if (!used || Number(used.shabalothTargetsNight) !== state.night.number - 1) return [];
    const previous = Array.isArray(used.shabalothTargets) ? used.shabalothTargets.map(String) : [];

    return dead.filter((id) => previous.includes(id));
  }

  return dead;
}

/** The role options the host may hand out as false information. */
export function shownRoleChoices(state: GameState, playerId: string): RoleId[] {
  return characterChoices(state, playerId, true);
}

export type { InfoResult } from "../../core/engine/index.ts";

export { targetBounds } from "../../core/engine/index.ts";

export type { TargetBounds } from "../../core/engine/index.ts";

export function setupProjection(state: GameState) {
  return { errors: setupErrors(state) };
}

export function secretsProjection(state: GameState) {
  return { errors: secretsErrors(state) };
}

export interface DaySweetheartProjection {
  key: string;
  actor: Player;
  choices: Player[];
}

/** Private Storyteller choice triggered by a working daytime death. */
export function daySweetheartProjection(state: GameState): DaySweetheartProjection | null {
  const pending = pendingDaySweetheart(state);

  return pending
    ? { key: pending.key, actor: pending.actor, choices: orderedPlayers(state) }
    : null;
}

export function moonchildProjection(state: GameState): Player | null {
  return pendingMoonchild(state);
}

/**
 * The host-only invitation owed to the acting Demon while the Barber's swap is
 * pending. The step exists only after the Barber's own sober death, so a drunk
 * Barber, or one who became the Barber after dying, has no prompt. The pair
 * may hold the acting Demon and any other player, never a second Demon
 * (Barber r3341).
 */
export interface BarberPromptProjection {
  stepKey: string;
  /** Living candidates, in seat order; never shown on the recipient surface. */
  demons: Player[];
  demonId: string;
  /** The players a legal pair may name. */
  seats: Player[];
}

export function barberPromptProjection(
  state: GameState,
  actingDemonId?: string,
): BarberPromptProjection | null {
  if (state.phase !== "night" || state.winner) return null;
  const step = currentStep(state);

  if (!step || step.roleId !== "barber" || step.done || step.skipped) return null;
  const demons = livingPlayers(state).filter((player) => isDemonPlayer(state, player));
  const demon = actingDemonId ? demons.find((player) => player.id === actingDemonId) : demons[0];

  if (!demon) return null;
  const players = orderedPlayers(state);

  return {
    stepKey: step.key,
    demons,
    demonId: demon.id,
    seats: players.filter((player) => player.id === demon.id || !isDemonPlayer(state, player)),
  };
}

export function moonchildSpyRegistrationAllowed(state: GameState, targetId: string): boolean {
  const target = playerById(state, targetId);

  return (
    automaticRevolutionary(state.script) &&
    target?.roleId === "spy" &&
    realTeamOf(target) === "evil" &&
    !registrationError(state, { [targetId]: "good" })
  );
}

/** Only a still-required, still-legal host answer may reach the card or payload.
 * Keep current projected metadata, not obsolete impairment/target information.
 * A partial pair may remain in the editor, but is not a completed answer.
 */
export function informationDraftProjection(
  state: GameState,
  info: InfoResult,
  stored: InfoResult | undefined,
): InfoResult | undefined {
  if (
    !stored ||
    !info.needsChoice ||
    stored.kind !== info.kind ||
    (!info.impaired && stored.answerText) ||
    (info.kind === "player" && info.falsifiedSuffix && stored.answerText) ||
    !isExternalRecord(stored) ||
    !givenIsLegal(info, stored, state)
  )
    return undefined;
  const answer: InfoResult = { ...info, needsChoice: false };

  if (
    stored.kind === "number" ||
    stored.kind === "yes-no" ||
    stored.kind === "player" ||
    stored.kind === "alignment"
  )
    answer.value = stored.value;

  if (stored.kind === "character" || stored.kind === "one-of-two" || stored.kind === "role") {
    if (stored.roleId !== undefined) answer.roleId = stored.roleId;

    if (stored.kind === "one-of-two") {
      if (stored.zero !== undefined) answer.zero = stored.zero;
      else delete answer.zero;

      if (stored.pair !== undefined) answer.pair = stored.pair;
      else delete answer.pair;
    }
  }

  if ((stored.kind === "role-pair" || stored.kind === "player-pair") && stored.pair)
    answer.pair = stored.pair;

  if (stored.kind === "note" && stored.text !== undefined) answer.text = stored.text;

  if (info.impaired && stored.answerText) answer.answerText = stored.answerText;

  return answer;
}

export { requiresShabalothGrandmotherReturn };

/** Mask the borrowed role in old pending native Catfishing cards without altering their journal. */
export function masksLegacyCatfishingBorrowedRole(
  state: GameState | undefined,
  player: Player,
  step: NightStep,
): boolean {
  return (
    !!state &&
    usesNativeCatfishingAcquisition(state) &&
    isCatNativeRole(step.roleId) &&
    player.used.cannibalAbility === step.roleId
  );
}
