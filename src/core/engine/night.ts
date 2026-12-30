import {
  usesNativeCatfishingAcquisition,
  nativeCatfishingQueue,
  nativeCatfishingHolderHas,
  isLegacyAcquiredCatfishingWake,
} from "./catfishing-acquired.ts";
import { revolutionaryRegistrationError, spendRevolutionaryRegistration } from "./revolutionary.ts";
import {
  enforcesSoberInformation,
  supportsRevolutionary,
  suppressesImpairedLunaticReport,
} from "./command-versions.ts";
import { alignmentOf } from "./information-facts.ts";
import type { DeadAt, GameState, NightStep, Player, RoleId } from "../model/types.ts";
import { isExternalRecord, isString } from "../model/external.ts";
import {
  caseForStep,
  describeGiven,
  describeRegistrations,
  deterministicGiven,
  givenIsLegal,
  recordHostChoice,
  registrationError,
} from "./host-choice.ts";
import { alHadikhiaChoiceError, recordAlHadikhiaOutcome } from "./carousel.ts";
import { borrowedWidowSteps, usesAcquiredWidowWake, widowResolverNight } from "./widow-wake.ts";

type NightOptions = {
  given?: ExternalRecord | null;
  redirectId?: string | null;
  registrations?: Record<string, string>;
  targetIds?: string[];
  resurrectId?: string | null;
  roleId?: RoleId | null;
  drunkId?: string | null;
  knowId?: string | null;
  deathIds?: string[];
  liveChoices?: Record<string, boolean>;
};

const givenRejected = (info: InfoResult) => ({
  ok: false as const,
  needsChoice: true,
  info,
  errorCode: "error.66",
  error: "Выберите один из предложенных вариантов.",
});

type PendingChoice = { caseId: Parameters<typeof recordHostChoice>[1]; detail: string };

interface StepRejection extends ExternalRecord {
  ok: false;
  errorCode?: string;
  error?: string;
  needsChoice?: boolean;
  info?: InfoResult;
}

// The host answer must be one of the offered options. Validation happens before
// any mutation; the journal line is written only after the step succeeds.
function validateGiven(
  state: GameState,
  step: NightStep,
  info: InfoResult,
  options: NightOptions,
  version?: string,
): { rejection: StepRejection } | { pending: PendingChoice | null } {
  const hasOptions = Array.isArray(info.options) && info.options.length > 0;

  if (
    enforcesSoberInformation(version) &&
    deterministicGiven(info) &&
    !givenIsLegal(info, options.given, state, version)
  ) {
    return {
      rejection: {
        ok: false as const,
        errorCode: "error.sober-information",
        error: "Ответ здоровой способности должен совпадать с вычисленным значением.",
      },
    };
  }

  if (
    supportsRevolutionary(version) &&
    Boolean(state.setup.revolutionary) &&
    !info.impaired &&
    !info.needsChoice &&
    (info.kind === "number" || info.kind === "yes-no") &&
    options.given &&
    (options.given.kind !== info.kind || options.given.value !== info.value)
  )
    return { rejection: givenRejected(info) };

  // An empty seat pool or free text must not bypass a mandatory false
  // player choice. The private card shows the selected seat, not a template.
  if (
    ((step.roleId === "bountyhunter" && filtersBountyHunterAnswers(version)) ||
      info.sameBalloonistType) &&
    options.given &&
    (info.kind === "none" ||
      (info.falsifiedSuffix &&
        (!hasOptions || options.given.kind !== "player" || options.given.answerText)))
  ) {
    return { rejection: givenRejected(info) };
  }

  const pairKind = info.kind === "role-pair" || info.kind === "player-pair";

  // A checked pair without a legal option must not fall through to the
  // free-text path: an empty list can never admit an answer.
  if (pairKind && info.needsChoice && !hasOptions) {
    return { rejection: givenRejected(info) };
  }

  if (info.needsChoice && !options.given) {
    return { rejection: { ok: false as const, needsChoice: true, info } };
  }

  if (
    options.given &&
    (hasOptions || info.kind === "one-of-two") &&
    !givenIsLegal(info, options.given, state, version)
  ) {
    return { rejection: givenRejected(info) };
  }

  step.given = options.given || info;

  if (hasOptions && options.given) {
    return {
      pending: {
        caseId: caseForStep(step, info, version),
        detail: describeGiven(options.given, state),
      },
    };
  }

  return { pending: null };
}

function recordPending(
  state: GameState,
  pending: PendingChoice | null,
  step: NightStep,
  ports: CommandExecutionContext,
): void {
  if (pending) recordHostChoice(state, pending.caseId, pending.detail, step.actorId || null, ports);
}

// Trouble Brewing domain: night. No DOM or persistence.
import {
  editionsIn,
  isBmrScript,
  isManualScript,
  isMixedEdition,
  isSnvScript,
  nightSequence,
  roleLabel,
  roleTeam,
} from "../model/rules.ts";
import { nightOrderRank } from "../model/night-order.ts";
import { scriptRunsAutomatically } from "../model/script-definition.ts";
import { isTravellerRole } from "../model/travellers.ts";
import {
  cannibalAbilityOf,
  effectiveRoleId,
  livingPlayers,
  nowIso,
  orderedPlayers,
  playerById,
  realTeamOf,
  registersAlive,
  seatName,
} from "../model/state.ts";

import { nightAt, addLog, insertStepInto, setStepNote, stepKey } from "./context.ts";
import { isChangeReveal, isRevealStep } from "../model/reveal.ts";
import { lifecycleGuard } from "./lifecycle.ts";
import {
  filtersBountyHunterAnswers,
  protectsFromDemonHarm,
  queuesChangeReveals,
  recordsStepChoice,
  refusesLilMonstaHolderSkip,
  requiresLilMonstaMarionetteNeighbor,
  suppressesWidowSelfPoisonNotice,
  rejectsMandatorySkip,
  requiresSweetheartDeathChoice,
  resolvesDaySweetheart,
  requiresWorkingLedgerClear,
  enforcesSvCommandContracts,
  resolvesSvMayorRedirect,
  requiresGamblerGuess,
  recordsAlHadikhiaTargetsOnly,
} from "./command-versions.ts";
import type { CommandExecutionContext } from "../model/ports.ts";
import { systemPorts } from "../model/ports.ts";
import { applyRoleAbility } from "./ability.ts";
import type { AttackResult } from "./ability.ts";
import {
  bmrCannotDie,
  effectActive,
  isImpaired,
  mayorRedirects,
  protectionFor,
  SAFE_EFFECT,
  soldierSafe,
} from "./effects.ts";

import { infoForStep, vortoxBalloonistType } from "./information.ts";
import type { InfoResult } from "./information.ts";
import { characterChoices } from "./information-facts.ts";
import { bountyHunterReveals } from "./information-facts.ts";
import { demonKillerId } from "../roles/sv-common.ts";
import { checkWin, evilTwinPartnerMissing, resolveAttack } from "./death.ts";
import {
  initialLilMonstaHolderAllowed,
  lilMonstaHolder,
  lilMonstaInPlay,
} from "../model/lilmonsta.ts";
import { secretsErrors, setupErrors } from "./setup.ts";
import {
  appendBmrConditionalSteps,
  applyBmrGoonTrigger,
  buildBmrNightQueue,
  completeBmrStep,
  lunaticDemonInfoRecipient,
  professorTargetLegal,
  usesOrdinaryShabalothRegurgitation,
  usesOrdinaryGrandmotherDeathEvent,
} from "./bmr.ts";
import { reconcilePukkaPoison } from "./pukka.ts";
import {
  appendSvConditionalSteps,
  buildSvNightQueue,
  completeSvStep,
  failedAtDeath,
  reconcileNoDashiiPoison,
  reconcileVigormortisPoison,
  recordJinxAbnormalities,
  resolveDaySweetheart,
  sageTruePairKeys,
  vortoxFalsifies,
} from "./sv.ts";
import { minionRetainsAbility } from "./retention.ts";
import { informationOf, nightResolverFor, nightStepFor } from "../roles/night-step.ts";
import { roleModule } from "../roles/registry.ts";

import { carouselKeyIndex, makeRoleStep } from "./shared-role-step.ts";

export { stepKey, makeRoleStep };

// Steps kept when their owner dies: the dead actor may still complete them.
const DEATH_TRIGGERED = {
  ravenkeeper: true,
  grandmother: true,
  moonchild: true,
  barber: true,
  sweetheart: true,
  sage: true,
  klutz: true,
  lilmonsta: true,
} satisfies Record<string, true>;

function isDeathTriggered(roleId: string | null | undefined): boolean {
  return Boolean(roleId && Object.hasOwn(DEATH_TRIGGERED, roleId));
}

/** The target count a step takes; mirrors the bounds the completion check enforces. */
export interface TargetBounds {
  min: number;
  max: number;
}

export function targetBounds(step: NightStep): TargetBounds {
  // Al-Hadikhia r3492: "you may choose 3 players"; choosing no one is a legal
  // quiet night, and one or two players are not a choice the ability allows.
  if (step.roleId === "alhadikhia") return { min: 0, max: 3 };

  if (step.targetMode === "any") return { min: 0, max: 15 };

  const min =
    step.bmr || step.sv
      ? step.minTargets || 0
      : step.targetMode === "none"
        ? 0
        : step.targetMode === "two"
          ? 2
          : step.targetMode === "po"
            ? 3
            : 1;

  return { min, max: step.bmr || step.sv ? step.maxTargets || 0 : min };
}

export function makeSystemStep(
  state: GameState,
  sequenceIndex: number,
  system: string,
  extra: ExternalRecord = {},
): NightStep {
  return {
    key: stepKey(state, sequenceIndex, system, null),
    kind: "system",
    system,
    roleId: null,
    actorId: null,
    actorIds: [],
    order: sequenceIndex,
    targetMode: "none",
    infoKind:
      system === "demonchange"
        ? "note"
        : system === "minioninfo"
          ? "minion-info"
          : system === "demoninfo"
            ? "demon-info"
            : "none",
    targetIds: [],
    given: null,
    result: null,
    note: null,
    pending: null,
    done: false,
    skipped: false,
    completedAt: null,
    ...extra,
  };
}

export function demonChangePending(state: GameState): NightStep | null {
  return (
    state.night.queue.find((step) => step.pending && step.pending.kind === "demon-inheritance") ||
    null
  );
}

export function buildNightQueue(
  state: GameState,
  ports: CommandExecutionContext = systemPorts,
): NightStep[] {
  // Manual-only games have no automatic night steps. The host resolves every
  // ability and records deaths and changes through corrections.
  if (isManualScript(state.script)) return [];

  // A certified mixed script composes every edition's declarations. The
  // script chooses data, not one edition's engine; an uncertified pool keeps
  // the explicit manual fallback and never reaches this builder.
  if (isMixedEdition(state.script.roles) && scriptRunsAutomatically(state.script)) {
    return buildMixedNightQueue(state, ports);
  }

  // Defense in depth: an uncertified mixed pool must never fall through to one
  // edition's builder. The setup path rejects it before play.
  if (isMixedEdition(state.script.roles)) return [];
  const editions = editionsIn(state.script.roles);

  if (editions.size === 1 && editions.has("carousel")) return buildCarouselNightQueue(state);

  if (isBmrScript(state.script)) return buildBmrNightQueue(state, ports);

  if (isSnvScript(state.script)) return buildSvNightQueue(state, ports);

  return buildTbNightQueue(state);
}

/** The Trouble Brewing queue, also the shared role steps of a mixed script. */
function buildTbNightQueue(state: GameState): NightStep[] {
  const night = nightAt(state).number;
  const sequence = nightSequence(night);
  const steps: NightStep[] = [];
  const size = orderedPlayers(state).length;
  const living = livingPlayers(state);

  sequence.forEach((roleId, index) => {
    if (roleId === "minioninfo") {
      if (night !== 1 || size < 7) return;

      const minions = living.filter(
        (p) => roleTeam(p.roleId || "") === "minion" && p.roleId !== "marionette",
      );

      const demon = living.find((p) => roleTeam(p.roleId || "") === "demon");

      if (!minions.length || !demon) return;
      steps.push(
        makeSystemStep(state, index, "minioninfo", {
          actorIds: minions.map((p) => p.id),
          demonId: demon.id,
        }),
      );

      return;
    }

    if (roleId === "demoninfo") {
      if (night !== 1 || size < 7) return;
      const demon = living.find((p) => roleTeam(p.roleId || "") === "demon");

      if (!demon) return;
      const marionette = living.find((p) => p.roleId === "marionette");

      const fields: ExternalRecord = {
        actorIds: [demon.id],
        demonId: demon.id,
        bluffs: (state.bluffs || []).slice(),
      };

      if (marionette) fields.marionetteId = marionette.id;

      steps.push(makeSystemStep(state, index, "demoninfo", fields));

      return;
    }

    const spec = nightStepFor(roleModule(roleId), night);

    if (!spec) return;

    const actor = spec.actor
      ? spec.actor(state, night)
      : (living.find((p) => effectiveRoleId(p) === roleId || cannibalAbilityOf(p) === roleId) ??
        null);

    if (!actor) return;
    steps.push(makeRoleStep(state, index, roleId, actor, spec.extra?.(state, night) ?? {}));
  });

  return steps;
}

/**
 * The carousel queue. Each character declares whether it wakes; the builder
 * skips a conditional step, which a death or another trigger queues.
 */
export function buildCarouselNightQueue(state: GameState): NightStep[] {
  const night = nightAt(state).number;
  const sequence = nightSequence(night, "carousel");
  const steps: NightStep[] = [];
  const living = livingPlayers(state);
  sequence.forEach((roleId, index) => {
    if (roleId === "lilmonsta") {
      if (!lilMonstaInPlay(state)) return;

      // Lil' Monsta r3704: all Minions wake together; the Marionette does not
      // wake to a Minion ability. Dead Minions still wake, so the step keeps
      // the first Minion in play as its representative actor.
      const minions = orderedPlayers(state).filter(
        (player) => roleTeam(player.roleId || "") === "minion" && player.roleId !== "marionette",
      );

      const actor = minions.find((player) => player.alive) ?? minions[0] ?? null;
      steps.push(
        makeRoleStep(state, carouselKeyIndex(roleId, night, index), roleId, actor, {
          order: index,
          targetMode: "one-any",
          noteKey: "note.carousel.lilmonstaFirst",
          lilmonstaStep: "holder",
        }),
      );

      if (night > 1) {
        steps.push(
          makeRoleStep(state, carouselKeyIndex(roleId, night, index) + 0.1, roleId, null, {
            order: index + 0.1,
            targetMode: "one-any",
            optional: true,
            noteKey: "note.carousel.lilmonsta",
            lilmonstaStep: "death",
          }),
        );
      }

      return;
    }

    const spec = nightStepFor(roleModule(roleId), night);

    if (!spec || spec.conditional) return;

    const actor = spec.actor
      ? spec.actor(state, night)
      : (living.find(
          (player) => effectiveRoleId(player) === roleId || cannibalAbilityOf(player) === roleId,
        ) ?? null);

    if (!actor) return;
    // Keep the printed order for the queue while old journals keep their
    // original local sequence index in the step key.
    steps.push(
      makeRoleStep(state, carouselKeyIndex(roleId, night, index), roleId, actor, {
        order: index,
        ...spec.extra?.(state, night),
      }),
    );
  });

  return steps;
}

/**
 * Composes the queues of every supported edition present in a certified mixed
 * script. Each builder keeps its own role declarations and step keys; only the
 * merged order comes from the official nightsheet. An exact single-edition
 * script still uses its own builder, so its keys and saved journals are
 * unchanged.
 */
export function buildMixedNightQueue(
  state: GameState,
  ports: CommandExecutionContext = systemPorts,
): NightStep[] {
  const night = nightAt(state).number;

  const steps = [
    ...buildTbNightQueue(state),
    ...buildBmrNightQueue(state, ports),
    ...buildSvNightQueue(state, ports),
    ...buildCarouselNightQueue(state),
    ...borrowedWidowSteps(state, ports.rulesetVersion),
  ].filter(
    // The introduction pair is rebuilt below at its official position. Every
    // other system step is a rule-driven reveal with its own pinned placement,
    // so dropping it would silently remove a card the rules require.
    (step) =>
      step.kind !== "system" || (step.system !== "minioninfo" && step.system !== "demoninfo"),
  );

  return normalizeMixedQueue(
    [
      ...buildMixedSystemSteps(state, night),
      ...nativeCatfishingQueue(state, steps, ports.rulesetVersion),
    ],
    night,
  );
}

/** The one system-introduction pair, at its official position. */
function buildMixedSystemSteps(state: GameState, night: number): NightStep[] {
  if (lilMonstaInPlay(state)) return [];

  if (night !== 1 || orderedPlayers(state).length < 7) return [];
  const living = livingPlayers(state);

  const minions = living.filter(
    (player) => roleTeam(player.roleId || "") === "minion" && player.roleId !== "marionette",
  );

  const demon = living.find((player) => roleTeam(player.roleId || "") === "demon");
  const marionette = living.find((player) => player.roleId === "marionette");

  if (!demon) return [];
  const lunatic = living.find((player) => player.roleId === "lunatic") ?? null;
  // The printed order moves when new characters are added, but saved journals
  // keep the introduction keys they were created with.
  const minionInfoKey = 1;
  const demonInfoKey = 3;

  const demonFields: ExternalRecord = {
    actorIds: [demon.id],
    demonId: demon.id,
    bluffs: (state.bluffs || []).slice(),
    lunaticId: lunatic ? lunatic.id : null,
  };

  if (marionette) demonFields.marionetteId = marionette.id;

  return [
    ...(minions.length
      ? [
          makeSystemStep(state, minionInfoKey, "minioninfo", {
            actorIds: minions.map((player) => player.id),
            demonId: demon.id,
          }),
        ]
      : []),
    makeSystemStep(state, demonInfoKey, "demoninfo", demonFields),
  ];
}

/** The official position of a step; an unprinted step follows the printed ones. */
function mixedStepRank(step: NightStep, night: number): number {
  if (step.system === "minioninfo" || step.system === "demoninfo") {
    return nightOrderRank(step.system, 1);
  }

  if (step.system === "demonchange") {
    // The shared succession already placed this step next to the Demon's
    // printed slot; keep that rank instead of naming the Demon here.
    return Number(step.order) || 1000;
  }

  if (step.acquiredWidowWake === true || step.acquiredRoleWake === true || isRevealStep(step)) {
    // The reveal placed itself right after the step that caused it; keep that
    // rank instead of naming the character here.
    return Number(step.order) || 1000;
  }

  const rank = step.roleId ? nightOrderRank(step.roleId, night) : -1;

  if (rank >= 0) return rank;
  const edition = step.bmr ? 1 : step.sv ? 2 : 0;
  // The key keeps the compressed edition index even after `order` is rewritten
  // to the mixed rank, so repeated normalizations do not drift.
  const local = Number(step.key.split("-")[1]) || 0;

  return 1000 + edition * 100 + local / 100;
}

/**
 * Sorts a mixed queue by the official nightsheet and records that rank on each
 * step. Step keys are untouched, so a later command still addresses the same
 * step; every conditional insert is followed by this call.
 */
export function normalizeMixedQueue(queue: NightStep[], night: number): NightStep[] {
  const ranks = new Map(queue.map((step) => [step, mixedStepRank(step, night)] as const));
  queue.sort(
    (left, right) =>
      (ranks.get(left) ?? 0) - (ranks.get(right) ?? 0) ||
      (Number(left.order) || 0) - (Number(right.order) || 0) ||
      left.key.localeCompare(right.key),
  );

  for (const step of queue) {
    const rank = ranks.get(step);

    if (rank != null) step.order = rank;
  }

  return queue;
}

export function insertStepByOrder(state: GameState, step: NightStep) {
  insertStepInto(state.night.queue, step);
}

export function pruneDeadSteps(state: GameState, ports: CommandExecutionContext) {
  const pruned = new Set<string>();

  for (const step of state.night.queue) {
    if (step.done || step.skipped) continue;

    if (!step.actorId) continue;

    // Barber r3341 and Pit-Hag r3326 wake the changed player without an alive
    // restriction, so death must not prune that legal handoff. A reveal is an
    // information handoff, so every reveal kind survives the death sweep.
    if (isRevealStep(step)) continue;

    if (isDeathTriggered(step.roleId)) continue;
    const actor = playerById(state, step.actorId);

    if (!actor || actor.alive) continue;

    if (minionRetainsAbility(state, actor.id)) continue;
    step.done = true;
    step.skipped = true;
    pruned.add(step.key);

    if (step.roleId === "mathematician" && !requiresWorkingLedgerClear(ports.rulesetVersion))
      state.abnormal = [];
    setStepNote(step, "note.actorDied", null, "Игрок погиб до своего шага.");
    addLog(
      state,
      {
        secret: true,
        kind: "night",
        title: "Шаг пропущен: " + (step.roleId ? roleLabel(step.roleId) : "система"),
        detail: (actor ? actor.name : "Игрок") + " погиб до пробуждения.",
      },
      ports,
    );
  }

  if (!pruned.size) return;

  // A Lunatic card names the wake it belongs to (Lunatic r3112), so a wake
  // removed by death cannot leave a card addressed to a seat that never wakes.
  for (let index = state.night.queue.length - 1; index >= 0; index -= 1) {
    const card = state.night.queue[index]!;

    if (card.demonKey && pruned.has(card.demonKey) && !card.done && !card.skipped) {
      state.night.queue.splice(index, 1);
    }
  }
}

/**
 * Plague Doctor r3455: when a sober and healthy Plague Doctor dies, the
 * Storyteller gains a Minion ability. An impaired death adds no trigger, even
 * when the Plague Doctor becomes healthy later. The engine cannot use that
 * ability; it records the trigger for the host, once per death.
 */
function logPlagueDoctorDeath(state: GameState, ports: CommandExecutionContext) {
  const death = state.deaths.find(
    (entry) => entry.roleId === "plaguedoctor" && entry.impaired !== true,
  );

  if (!death) return;
  const title = "Чумной доктор: смерть";

  if (state.log.some((entry) => entry.title === title)) return;
  addLog(
    state,
    {
      secret: true,
      kind: "ability",
      title,
      detail: "Ведущий получает способность Приспешника. Примените её вручную.",
      playerId: death.playerId,
    },
    ports,
  );
}

/**
 * Banshee r3395: "If the Demon kills you, all players learn this." The
 * announcement is public; a kill by anything but the Demon, or a Banshee
 * without the ability, stays silent. The day actions then allow the awakened
 * Banshee a second nomination and count a second hand on a vote (CAR-BANSHEE-01).
 */
function logBansheeDeath(state: GameState, ports: CommandExecutionContext) {
  const death = state.deaths.find(
    (entry) => entry.roleId === "banshee" && entry.demon === true && entry.impaired !== true,
  );

  if (!death) return;
  const title = "Банши: пробуждение";

  if (state.log.some((entry) => entry.title === title)) return;
  addLog(
    state,
    {
      secret: false,
      kind: "ability",
      title,
      detail:
        "Банши погибла от Демона. Все игроки узнают это. Она может номинировать дважды за день и голосовать дважды за номинацию.",
      playerId: death.playerId,
    },
    ports,
  );
}

/**
 * The carousel's conditional additions. The Bounty Hunter queues its repeat
 * once per death, at the printed other-night position, without repeating a
 * shown player. The Plague Doctor logs its death so the host gains the Minion
 * ability. The Banshee announces a Demon kill publicly.
 */
export function appendCarouselConditionalSteps(
  state: GameState,
  ports: CommandExecutionContext = systemPorts,
) {
  logPlagueDoctorDeath(state, ports);
  logBansheeDeath(state, ports);
  const night = nightAt(state).number;

  const holder = orderedPlayers(state).find(
    (player) => player.alive && player.roleId === "bountyhunter",
  );

  if (!holder) return;
  const reveals = bountyHunterReveals(state);
  const latest = reveals[reveals.length - 1];

  if (!latest || night <= latest.night) return;

  const died = state.deaths.some(
    (death) => death.playerId === latest.playerId && death.number >= latest.night,
  );

  if (!died) return;

  if (state.night.queue.some((step) => step.roleId === "bountyhunter")) return;
  const rank = nightOrderRank("bountyhunter", night);

  const step = makeRoleStep(state, rank >= 0 ? rank : 1000, "bountyhunter", holder, {
    infoKind: "player",
    noteKey: "note.carousel.bountyhunter",
  });

  insertStepInto(state.night.queue, step);
}

export function appendConditionalSteps(
  state: GameState,
  ports: CommandExecutionContext = systemPorts,
  demonChangeCause: "day" | "night" = "night",
) {
  // A mixed script runs every conditional contributor, then one official
  // order. The contributors stay role-driven; running them for a pool that
  // does not contain their roles adds nothing.
  if (isMixedEdition(state.script.roles) && scriptRunsAutomatically(state.script)) {
    appendBmrConditionalSteps(state, ports);
    appendSvConditionalSteps(state, ports);
    reconcileVigormortisPoison(state, ports.rulesetVersion);
    appendTbConditionalSteps(state, ports, demonChangeCause);
    appendCarouselConditionalSteps(state, ports);
    normalizeMixedQueue(state.night.queue, nightAt(state).number);

    return;
  }

  const editions = editionsIn(state.script.roles);

  if (editions.size === 1 && editions.has("carousel")) {
    appendCarouselConditionalSteps(state, ports);

    return;
  }

  if (isBmrScript(state.script)) {
    appendBmrConditionalSteps(state, ports);
    pruneDeadSteps(state, ports);

    return;
  }

  if (isSnvScript(state.script)) {
    appendSvConditionalSteps(state, ports);
    reconcileVigormortisPoison(state, ports.rulesetVersion);
    pruneDeadSteps(state, ports);

    return;
  }

  appendTbConditionalSteps(state, ports, demonChangeCause);
}

function appendTbConditionalSteps(
  state: GameState,
  ports: CommandExecutionContext,
  demonChangeCause: "day" | "night",
) {
  const night = nightAt(state).number;
  const queue = state.night.queue;

  const nativeCatfishing = usesNativeCatfishingAcquisition(state, ports.rulesetVersion);

  const ravenkeepers = orderedPlayers(state).filter(
    (p) =>
      (effectiveRoleId(p) === "ravenkeeper" ||
        (nativeCatfishing && cannibalAbilityOf(p) === "ravenkeeper")) &&
      !p.alive &&
      p.deadAt &&
      p.deadAt.phase === "night" &&
      p.deadAt.number === night,
  );

  for (const ravenkeeper of nativeCatfishing ? ravenkeepers : ravenkeepers.slice(0, 1)) {
    if (queue.some((step) => step.roleId === "ravenkeeper" && step.actorId === ravenkeeper.id))
      continue;
    const sequence = nightSequence(night);
    const order = sequence.indexOf("ravenkeeper");

    const extra: ExternalRecord = { actorAlive: false, deadTonight: true };

    if (nativeCatfishing && ravenkeeper.roleId === "cannibal") extra.hideBorrowedRole = true;

    const step = makeRoleStep(state, order, "ravenkeeper", ravenkeeper, extra);

    insertStepByOrder(state, step);
  }

  if (state.night.demonChanged && !queue.some((step) => step.system === "demonchange")) {
    const impIndex = queue.findIndex((step) => step.roleId === "imp");
    const impOrder = impIndex === -1 ? 100 : queue[impIndex]!.order || 0;
    // Scarlet Woman r3267: a daytime succession is woken on the following
    // night, before the Imp step the new Demon will act in (the official order
    // puts Scarlet Woman before Imp). A change at night has already spent the
    // Demon's action, so it is woken after the Imp step and does not act again.
    const dayWake = demonChangeCause === "day";
    const order = dayWake ? impOrder - 0.5 : impOrder + 0.5;

    const demon = queuesChangeReveals(ports.rulesetVersion)
      ? orderedPlayers(state).find(
          (player) => player.alive && roleTeam(player.roleId || "") === "demon",
        )
      : null;

    const demonName = demon && demon.roleId ? roleLabel(demon.roleId) : null;

    const fields: ExternalRecord = {
      note: demonName
        ? dayWake
          ? "Демон сменился. Разбудите нового Демона, покажите жетон «Ты — Демон», затем жетон " +
            demonName +
            ". Новый Демон действует этой ночью."
          : "Демон сменился. Разбудите нового Демона и покажите жетон " +
            demonName +
            ". Новый Демон не действует этой ночью повторно."
        : dayWake
          ? "Демон сменился. Разбудите нового Демона, покажите жетон «Ты — Демон», затем жетон Чёрта. Новый Демон действует этой ночью."
          : "Демон сменился. Разбудите нового Демона и покажите жетон Чёрта. Новый Демон не действует этой ночью повторно.",
      noteKey: dayWake ? "note.demonChangedDay" : "note.demonChanged",
    };

    if (demon && demon.roleId) {
      fields.actorId = demon.id;
      fields.actorName = demon.name;
      fields.actorAlive = demon.alive;
      fields.noteVars = { demon: demon.roleId };
    }

    insertStepByOrder(state, makeSystemStep(state, order, "demonchange", fields));
  }

  pruneDeadSteps(state, ports);
}

export function startNight(state: GameState, ports: CommandExecutionContext = systemPorts) {
  const guard = lifecycleGuard(state, "startNight");

  if (guard) return guard;

  if (state.phase === "night" && state.night.queue.length) {
    return { ok: true, queue: state.night.queue, resumed: true };
  }

  const errors = isManualScript(state.script)
    ? setupErrors(state, ports.rulesetVersion)
    : secretsErrors(state, ports.rulesetVersion);

  if (errors.length) return { ok: false, errors };

  if (!state.setup.roles.length)
    return { ok: false, errorCode: "error.34", error: "Сначала раздайте роли." };

  if (!orderedPlayers(state).every((player) => player.roleId)) {
    return { ok: false, errorCode: "error.35", error: "Раздайте роли всем игрокам." };
  }

  if (!state.night.number || state.night.number < 1) state.night.number = 1;
  state.phase = "night";
  state.day.number = state.night.number;
  state.night.demonChanged = false;
  state.night.queue = buildNightQueue(state, ports);
  appendCarouselConditionalSteps(state, ports);
  state.night.currentIndex = 0;
  state.setup.ready = true;
  addLog(
    state,
    {
      kind: "phase",
      title: "Ночь " + state.night.number,
      detail: "Разбудите роли по порядку. Не называйте роли вслух.",
    },
    ports,
  );

  return { ok: true, queue: state.night.queue };
}

export function completeStep(
  state: GameState,
  key: string,
  options: NightOptions = {},
  ports: CommandExecutionContext = systemPorts,
  /** Atomic ordinary BMR command resolves the pre-Goon attacks first. */
  deferGoon = false,
) {
  if (
    state.phase === "day" &&
    key.startsWith("day-sweetheart:") &&
    resolvesDaySweetheart(ports.rulesetVersion)
  ) {
    return resolveDaySweetheart(state, key, options.targetIds || [], ports);
  }

  const guard = lifecycleGuard(state, "completeStep");

  if (guard) return guard;
  const step = state.night.queue.find((candidate) => candidate.key === key);

  if (!step) return { ok: false, errorCode: "error.36", error: "Шаг не найден." };

  if (step.done) return { ok: false, errorCode: "error.37", error: "Этот шаг уже выполнен." };

  if (
    usesOrdinaryShabalothRegurgitation(state, ports.rulesetVersion) &&
    step.roleId === "shabaloth" &&
    state.night.queue.some((s) => s.restoredGrandmotherFor === step.key && !s.done && !s.skipped)
  )
    return {
      ok: false,
      errorCode: "error.shabaloth-grandmother",
      error: "Сначала покажите Бабушке нового внука.",
    };

  // A saved pre-fix game can already contain the Pending S&V-shaped Widow
  // wake. Only a fresh command converts that pending step in place; historical
  // completions continue to replay their original no-op.
  if (step.roleId === "widow" && step.sv && usesAcquiredWidowWake(state, ports.rulesetVersion)) {
    delete step.sv;
    step.acquiredWidowWake = true;
  }

  if (
    isLegacyAcquiredCatfishingWake(state, step, ports.rulesetVersion) &&
    step.roleId !== "fortuneteller"
  ) {
    delete step.sv;
    step.acquiredRoleWake = true;

    if (step.roleId === "grandmother") {
      step.bmr = true;
      step.targetMode = "one-any";
      step.minTargets = 1;
      step.maxTargets = 1;
      step.infoKind = "character";
    }

    if (step.actorId && state.players[step.actorId]?.roleId === "cannibal")
      step.hideBorrowedRole = true;
  }

  const badRegistration = registrationError(
    state,
    options.registrations,
    vortoxBalloonistType(state, step, ports.rulesetVersion),
  );

  if (badRegistration) {
    return { ok: false, errorCode: "error.67", error: badRegistration };
  }

  const at = nightAt(state);
  // SAFETY: this path runs only after the step actor was validated as a seated player.
  const actor = (step.actorId ? playerById(state, step.actorId) : null) as Player;

  if (
    step.acquiredRoleWake &&
    usesNativeCatfishingAcquisition(state, ports.rulesetVersion) &&
    (!actor?.alive || !step.roleId || !nativeCatfishingHolderHas(actor, step.roleId))
  )
    return {
      ok: false,
      errorCode: "error.38",
      error: "Игрок больше не обладает этой способностью.",
    };
  let targets = Array.isArray(options.targetIds) ? options.targetIds.map(String) : [];

  const revolutionaryError = revolutionaryRegistrationError(
    state,
    step,
    targets,
    options.registrations,
    ports.rulesetVersion,
  );

  if (revolutionaryError)
    return { ok: false, errorCode: "error.revolutionary-registration", error: revolutionaryError };

  if (step.roleId === "moonchild") {
    // The public choice made when the Moonchild died is the only legal target.
    // A missing target reuses the record; a different one is a rejection.
    const recorded = Array.isArray(step.targetIds) ? step.targetIds.map(String) : [];

    if (recorded.length) {
      if (!targets.length) {
        targets = recorded.slice();
        options = { ...options, targetIds: targets.slice() };
      } else if (
        targets.length !== recorded.length ||
        targets.some((id, index) => id !== recorded[index])
      ) {
        return {
          ok: false,
          errorCode: "error.51",
          error: "Цель не совпадает с публичным выбором Дитя Луны.",
        };
      }
    }
  }

  if (
    actor &&
    !actor.alive &&
    !isRevealStep(step) &&
    !isDeathTriggered(step.roleId) &&
    !minionRetainsAbility(state, actor.id)
  ) {
    step.done = true;
    step.skipped = true;
    setStepNote(step, "note.actorDied", null, "Игрок погиб до своего шага.");

    return { ok: false, errorCode: "error.38", error: "Игрок погиб до своего шага." };
  }

  if (step.bmr || step.sv) {
    if (targets.length < (step.minTargets || 0) || targets.length > (step.maxTargets || 0)) {
      return {
        ok: false,
        errorCode: "error.39",
        error:
          "Нужно выбрать от " +
          (step.minTargets || 0) +
          " до " +
          (step.maxTargets || 0) +
          " целей.",
      };
    }

    if (
      step.sv &&
      step.roleId != null &&
      ["dreamer", "seamstress"].includes(step.roleId) &&
      step.actorId != null &&
      targets.includes(step.actorId)
    ) {
      return { ok: false, errorCode: "error.40", error: "Нельзя выбрать себя." };
    }
  } else if (!step.sv && step.targetMode === "one-any" && targets.length !== 1) {
    return { ok: false, errorCode: "error.39", error: "Выберите одну цель." };
  }

  if (!step.bmr && step.targetMode === "one-other" && targets.length !== 1) {
    return { ok: false, errorCode: "error.39", error: "Выберите одну цель." };
  }

  if (!step.bmr && !step.sv && step.targetMode === "one-other" && targets[0]! === step.actorId) {
    return { ok: false, errorCode: "error.40", error: "Нельзя выбрать себя." };
  }

  for (const id of targets) {
    if (!playerById(state, id))
      return { ok: false, errorCode: "error.31", error: "Цель не найдена." };
  }

  if (
    step.roleId === "dreamer" &&
    targets.some((id) => isTravellerRole(state.script, playerById(state, id)?.roleId))
  ) {
    return { ok: false, errorCode: "error.traveller-dreamer", error: "Нельзя выбрать Странника." };
  }

  // Every step that takes more than one seat requires distinct players. The
  // printed text says "two/three players" (Innkeeper r3305, Shabaloth r3265,
  // Po r3266, Barber r3341), and one seat cannot be chosen twice.
  if (
    ((step.maxTargets || 0) > 1 || step.targetMode === "two" || step.targetMode === "any") &&
    new Set(targets).size !== targets.length
  ) {
    return { ok: false, errorCode: "error.42", error: "Выберите разных игроков." };
  }

  if (step.roleId === "noble" && step.kind === "role" && targets.length !== 3) {
    return { ok: false, errorCode: "error.39", error: "Выберите трёх игроков." };
  }

  if (
    step.roleId === "noble" &&
    supportsRevolutionary(ports.rulesetVersion) &&
    Boolean(state.setup.revolutionary) &&
    !isImpaired(state, step.actorId || "", at) &&
    targets.filter(
      (id) => alignmentOf(state, playerById(state, id), options.registrations) === "evil",
    ).length !== 1
  ) {
    return {
      ok: false,
      errorCode: "error.revolutionary-registration",
      error: "Среди выбранных должен регистрироваться злым ровно один игрок.",
    };
  }

  // Bad Moon Rising target text: Sailor r3311 and Devil's Advocate r3278 choose
  // an alive/living player, Chambermaid r3310 chooses 2 alive players (not
  // themself). A registered-dead Zombuul counts as dead for the ability.
  const registeredLiving = (id: string): boolean => registersAlive(playerById(state, id));

  if (
    step.bmr &&
    (step.roleId === "sailor" || step.roleId === "devilsadvocate") &&
    targets.some((id) => !registeredLiving(id))
  ) {
    return { ok: false, errorCode: "error.55", error: "Нельзя выбрать мёртвого игрока." };
  }

  if (step.bmr && step.roleId === "chambermaid") {
    if (step.actorId != null && targets.includes(step.actorId)) {
      return { ok: false, errorCode: "error.40", error: "Нельзя выбрать себя." };
    }

    if (targets.some((id) => !registeredLiving(id))) {
      return { ok: false, errorCode: "error.55", error: "Нельзя выбрать мёртвого игрока." };
    }
  }

  // A step whose printed ability names a character as well as a player cannot
  // complete on a target alone; the generic field comes from the role module.
  // A journal recorded before `GAMBLER_GUESS_RULESET_VERSION` kept its
  // target-only completion, so the gate leaves it replayable.
  if (
    step.bmr &&
    step.requiresRoleChoice &&
    !options.roleId &&
    requiresGamblerGuess(ports.rulesetVersion)
  ) {
    return {
      ok: false,
      errorCode: "error.gambler-guess",
      error: "Выберите персонажа, которого называет Игрок.",
    };
  }

  if (step.previousTarget && targets.includes(step.previousTarget)) {
    return {
      ok: false,
      errorCode: "error.50",
      error: "Нельзя выбрать ту же цель, что в прошлую ночь.",
    };
  }

  if (!step.bmr && !step.sv && step.targetMode === "two" && targets.length !== 2) {
    return { ok: false, errorCode: "error.41", error: "Выберите двух разных игроков." };
  }

  if (
    !step.bmr &&
    !step.sv &&
    step.targetMode === "po" &&
    targets.length !== 0 &&
    targets.length !== 3
  ) {
    return { ok: false, errorCode: "error.39", error: "Выберите трёх игроков." };
  }

  if (step.acquiredHerringChoice && usesNativeCatfishingAcquisition(state, ports.rulesetVersion)) {
    const chosen = targets[0] ? playerById(state, targets[0]) : null;

    if (
      !actor ||
      !chosen ||
      realTeamOf(chosen) !== "good" ||
      !nativeCatfishingHolderHas(actor, "fortuneteller")
    )
      return {
        ok: false,
        errorCode: "error.catfishing-herring",
        error: "Выберите доброго игрока для Красной Селёдки.",
      };
    actor.used.catHerringId = chosen.id;

    return finishStep(state, step, options, targets, at, ports);
  }

  if (
    step.roleId === "investigator" &&
    step.acquiredRoleWake &&
    usesNativeCatfishingAcquisition(state, ports.rulesetVersion)
  ) {
    const given = options.given,
      role = given?.roleId,
      pair = given?.pair;

    // SAFETY: role is a stored answer string; role/team lookups for unknown strings safely fail.
    if (
      !actor ||
      !nativeCatfishingHolderHas(actor, "investigator") ||
      given?.kind !== "one-of-two" ||
      !isString(role) ||
      roleTeam(role as RoleId) !== "minion" ||
      !state.script.roles.includes(role as RoleId) ||
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      pair[0] === pair[1] ||
      !pair.every((id) => isString(id) && state.players[id]) ||
      (!isImpaired(state, actor.id, at) &&
        !pair.some(
          (id) =>
            isString(id) &&
            characterChoices(state, id, false, options.registrations || {}).some(
              (candidate) => candidate === role,
            ),
        ))
    )
      return {
        ok: false,
        errorCode: "error.66",
        error: "Выберите персонажа и двух игроков, соответствующих информации.",
      };
  }

  if (step.roleId === "widow" && step.kind === "role") {
    if (
      step.acquiredWidowWake &&
      usesAcquiredWidowWake(state, ports.rulesetVersion) &&
      actor?.roleId !== "widow" &&
      cannibalAbilityOf(actor) !== "widow"
    )
      return {
        ok: false,
        errorCode: "error.38",
        error: "Игрок больше не обладает способностью Вдовы.",
      };
    const impaired = actor ? isImpaired(state, actor.id, at) : false;

    if (
      !impaired &&
      !(actor && targets[0] === actor.id && suppressesWidowSelfPoisonNotice(ports.rulesetVersion))
    ) {
      const knowId = options.knowId == null ? "" : String(options.knowId);
      const know = knowId ? playerById(state, knowId) : null;

      if (!know || realTeamOf(know) !== "good" || (actor && know.id === actor.id)) {
        return {
          ok: false,
          errorCode: "error.88",
          error: "Выберите доброго игрока, который узнает о Вдове.",
        };
      }
    }
  }

  if (step.roleId === "lilmonsta" && lilMonstaInPlay(state)) {
    return completeLilMonstaStep(state, step, options, targets, at, ports);
  }

  if (step.roleId === "alhadikhia" && step.kind === "role") {
    // v0.21.0 had no outcomes on this step. Preserve its exact shape and
    // secret step log, not an invented set of choices or an extra public log.
    if (recordsAlHadikhiaTargetsOnly(ports.rulesetVersion) && options.liveChoices === undefined)
      return finishStep(state, step, options, targets, at, ports);
    const choiceError = alHadikhiaChoiceError(targets, options.liveChoices);

    if (choiceError)
      return { ok: false, errorCode: "error.alhadikhia-choices", error: choiceError };
    const outcome = recordAlHadikhiaOutcome(state, step, targets, options.liveChoices ?? {}, ports);

    if (outcome.ok === false) return outcome;
    appendCarouselConditionalSteps(state, ports);

    return finishStep(state, step, options, targets, at, ports);
  }

  if (step.kind === "system") {
    return completeSystemStep(state, step, options, ports);
  }

  if (step.sv) {
    let pending: PendingChoice | null = null;

    if (step.infoKind !== "none") {
      const checked = validateGiven(
        state,
        step,
        infoForStep(state, step, options, ports),
        options,
        ports.rulesetVersion,
      );

      if ("rejection" in checked) return checked.rejection;
      pending = checked.pending;
    }

    const result = completeSvStep(state, step, options, ports);

    if (result && result.ok === false) return result;
    const finished = finishStep(state, step, options, targets, at, ports);
    recordPending(state, pending, step, ports);

    return finished;
  }

  if (step.bmr) {
    if (step.roleId === "professor" && targets[0]) {
      const target = playerById(state, targets[0]);

      // Professor r3298: "choose a dead player". A registered-dead Zombuul is
      // dead to every ability, so it is a legal choice that resurrects nobody.
      if (target && !professorTargetLegal(target)) {
        return {
          ok: false,
          errorCode: "error.professor-dead-only",
          error: "Профессор выбирает мёртвого игрока.",
        };
      }
    }

    if (step.roleId === "sailor" || step.roleId === "innkeeper") {
      const legalDrunk = step.roleId === "sailor" ? [step.actorId, ...targets] : targets;
      const holder = step.actorId ? playerById(state, step.actorId) : null;
      const functioning = holder ? !isImpaired(state, holder.id, at) : false;

      if (functioning && !options.drunkId) {
        return {
          ok: false,
          errorCode: "error.drunk-required",
          error: "Выберите, кто из выбранных игроков пьян.",
        };
      }

      if (options.drunkId != null && !legalDrunk.includes(options.drunkId)) {
        return {
          ok: false,
          errorCode: "error.drunk-recipient",
          error: "Пьяным становится только один из выбранных игроков.",
        };
      }
    }

    let pending: PendingChoice | null = null;
    // The Gambler's step owns no information, but a guess that a Spy or
    // Recluse may register as needs the Storyteller's answer. Older journals
    // recorded no answer, so their step must not grow one on replay.
    const info = infoForStep(state, step, options, ports);

    if (step.infoKind !== "none" || info.needsChoice) {
      // A note-only Bad Moon Rising answer is free-form narration; a step that
      // computes options is held to them like every other information step.
      const checked = validateGiven(state, step, info, options, ports.rulesetVersion);

      if ("rejection" in checked) return checked.rejection;
      pending = checked.pending;
    }

    const actor = step.actorId ? playerById(state, step.actorId) : null;

    // The Goon makes its first chooser drunk immediately, before the ability
    // resolves. Apply it after the information gate so a rejected completion
    // does not leave a half-applied effect.
    if (!deferGoon) applyBmrGoonTrigger(state, step, targets, ports);

    if (
      step.roleId === "grandmother" &&
      step.kind === "role" &&
      (nightAt(state).number === 1 ||
        (step.acquiredRoleWake && usesNativeCatfishingAcquisition(state, ports.rulesetVersion)) ||
        ((usesOrdinaryShabalothRegurgitation(state, ports.rulesetVersion) ||
          usesOrdinaryGrandmotherDeathEvent(state, ports.rulesetVersion)) &&
          step.restoredGrandmotherFor))
    ) {
      const grandchild = targets[0] ? playerById(state, targets[0]) : null;
      const team = grandchild ? roleTeam(grandchild.roleId || "") : "";

      if (
        !grandchild ||
        realTeamOf(grandchild) === "evil" ||
        (team !== "townsfolk" && team !== "outsider")
      ) {
        return {
          ok: false,
          errorCode: "error.grandchild",
          error: "Внук должен быть добрым Горожанином или Изгоем.",
        };
      }

      if (usesNativeCatfishingAcquisition(state, ports.rulesetVersion)) {
        if (!actor) return { ok: false, errorCode: "error.1" };
        actor.used.catGrandchildId = grandchild.id;
        actor.used.catGrandchildDeathsSeen = state.deaths.length;

        if (actor.roleId === "grandmother") state.setup.grandmotherId = grandchild.id;
      } else state.setup.grandmotherId = grandchild.id;
    }

    if (
      step.roleId === "lunatic" &&
      actor &&
      targets[0]! &&
      (nightAt(state).number > 1 || step.pretend === true) &&
      !(suppressesImpairedLunaticReport(ports.rulesetVersion) && isImpaired(state, actor.id, at))
    ) {
      actor.used = actor.used || {};
      actor.used.lunaticTarget = targets[0]!;
      actor.used.lunaticTargetNight = nightAt(state).number;
    }

    completeBmrStep(state, step, options, ports);
    const finished = finishStep(state, step, options, targets, at, ports);
    recordPending(state, pending, step, ports);

    return finished;
  }

  const role = step.roleId;

  const module = role ? roleModule(role) : null;

  if (
    module &&
    nightResolverFor(module, widowResolverNight(step, at.number, ports.rulesetVersion))
  ) {
    // A migrated role never falls through to the branches below, so a missing
    // resolution is a visible test failure instead of a silent fallback.
    const outcome = applyRoleAbility(
      state,
      module,
      step,
      targets,
      at,
      {
        redirectId: options.redirectId || null,
        knowId:
          role === "widow" &&
          actor &&
          targets[0] === actor.id &&
          suppressesWidowSelfPoisonNotice(ports.rulesetVersion)
            ? null
            : (options.knowId ?? null),
      },
      ports,
    );

    if (outcome.kind === "needs-redirect") {
      if (outcome.invalidRedirect)
        return {
          ok: false,
          errorCode: "error.mayor-redirect-target",
          error: "Выберите другого существующего игрока либо оставьте смерть Мэра.",
        };

      return {
        ok: false,
        needsRedirect: true,
        options: outcome.options,
        errorCode: "error.43",
        error: "Выберите, умирает Мэр, кто-то вместо него или никто.",
      };
    }

    if (outcome.kind === "attack") {
      return finishAttackStep(state, step, options, targets, outcome.attack, outcome.title, ports);
    }

    return finishStep(state, step, options, targets, at, ports);
  }

  // A role that owns its answer is an information step by its declaration.
  if (informationOf(module)) {
    const info = infoForStep(state, step, options, ports);

    if (info.missing) {
      return {
        ok: false,
        needsSetup: true,
        info,
        errorCode: "error.44",
        error: "Секретная информация ещё не настроена.",
      };
    }

    if (info.kind === "grimoire") {
      // The Grimoire is shown, not told. No answer can stand in its place, so
      // one sent with the step is not stored.
      step.given = info;

      return finishStep(state, step, options, targets, at, ports);
    }

    const checked = validateGiven(state, step, info, options, ports.rulesetVersion);

    if ("rejection" in checked) return checked.rejection;
    const finished = finishStep(state, step, options, targets, at, ports);
    recordPending(state, checked.pending, step, ports);

    return finished;
  }

  return finishStep(state, step, options, targets, at, ports);
}

/**
 * Completes a step whose ability was an attack. The attack keeps its own
 * record, which differs from the shared one: the outcome is the step result,
 * the note names the victim or the reason nobody died, and the secret log line
 * carries the title the role gave and a `prevented` mark when nobody died.
 */
function finishAttackStep(
  state: GameState,
  step: NightStep,
  options: NightOptions,
  targets: string[],
  attack: AttackResult,
  title: string,
  ports: CommandExecutionContext,
) {
  // The Lunatic jinx compares the Demon's decision, not the death (a Mayor
  // redirect or a protected target breaks that equality). Store the chosen
  // target only when that comparison can run, so a single-edition attack keeps
  // its existing step record and older saved games replay unchanged.
  const roles = state.script?.roles ?? [];

  if (roles.includes("lunatic") && roles.includes("mathematician")) {
    step.targetIds = targets.slice();
  }

  // SAFETY: AttackResult is a plain record whose fields are ExternalValue-compatible.
  step.result = attack as ExternalRecord;

  // The redirect is a Storyteller decision: it belongs in the secret journal
  // even though this path completes the step itself.
  if (options.redirectId) {
    const redirectId = String(options.redirectId);

    const mayorTarget =
      Array.isArray(step.targetIds) &&
      step.targetIds.some((id) => playerById(state, String(id))?.roleId === "mayor");

    const answer = attack.deathId
      ? "Погибает: " + seatName(state, attack.deathId)
      : redirectId === "none" && mayorTarget
        ? "Мэр погибает"
        : attack.reason || "Никто не погибает.";

    recordHostChoice(state, "mayor-redirect", answer, step.actorId || null, ports);
  }

  if (attack.noDeath) {
    step.note = attack.reason || "";
  } else {
    setStepNote(
      step,
      "note.impKilled",
      { name: seatName(state, attack.deathId || "") },
      "Погиб: " + seatName(state, attack.deathId || "") + ".",
    );
  }

  step.done = true;
  step.completedAt = nowIso(ports);
  step.given = null;

  const attackLog: Parameters<typeof addLog>[1] = {
    secret: true,
    kind: "night",
    title,
    detail: step.note || "",
    ...logChoiceFields(state, step, targets, ports.rulesetVersion),
  };

  if (attack.noDeath) attackLog.consequence = "prevented";

  addLog(state, attackLog, ports);
  appendConditionalSteps(state, ports);
  recordJinxAbnormalities(state, step, ports);

  if (attack.pendingInheritance) {
    step.pending = attack.pendingInheritance;
  }

  checkWin(state, {}, ports);

  return { ok: true, step, result: step.result };
}

/**
 * Lil' Monsta r3704: the Minions choose the holder every night, and on later
 * nights the Storyteller may choose one player to die. The holder keeps their
 * own character and ability; the token is the only Demon marker.
 */
function completeLilMonstaStep(
  state: GameState,
  step: NightStep,
  options: NightOptions,
  targets: string[],
  at: DeadAt,
  ports: CommandExecutionContext,
) {
  if (step.lilmonstaStep === "death") {
    const holder = lilMonstaHolder(state);

    if (!holder) {
      return { ok: false, errorCode: "error.1", error: "Хранитель Монстра не выбран." };
    }

    const attack = resolveAttack(
      state,
      {
        attackerId: holder.id,
        targetId: targets[0]!,
        at,
        redirectId: options.redirectId ?? null,
      },
      ports,
    );

    if (attack.needsRedirect) {
      if (attack.invalidRedirect)
        return {
          ok: false,
          errorCode: "error.mayor-redirect-target",
          error: "Выберите другого существующего игрока либо оставьте смерть Мэра.",
        };

      return {
        ok: false,
        needsRedirect: true,
        options: attack.options,
        errorCode: "error.43",
        error: "Выберите, умирает Мэр, кто-то вместо него или никто.",
      };
    }

    return finishAttackStep(
      state,
      step,
      options,
      targets,
      attack,
      "Малыш Монстр выбирает жертву",
      ports,
    );
  }

  const holder = playerById(state, targets[0]!);

  if (!holder) return { ok: false, errorCode: "error.31", error: "Цель не найдена." };

  if (
    requiresLilMonstaMarionetteNeighbor(ports.rulesetVersion) &&
    !initialLilMonstaHolderAllowed(state, holder.id)
  ) {
    return {
      ok: false,
      errorCode: "error.marionette-neighbor",
      error: "Марионетка должна сидеть рядом с Демоном.",
    };
  }

  for (const player of orderedPlayers(state)) {
    delete player.used.lilmonstaHolder;
    delete player.used.lilmonstaHolderNight;
  }

  holder.used.lilmonstaHolder = true;
  holder.used.lilmonstaHolderNight = at.number;
  step.result = { holderId: holder.id };
  const name = holder.name || "Игрок " + holder.seat;
  setStepNote(step, "note.carousel.lilmonstaHolder", { name }, "Хранитель Монстра: " + name + ".");

  return finishStep(state, step, options, targets, at, ports);
}

/**
 * Recluse r3229 + Sage r3346 jinx: choosing a pair that names the Recluse is
 * the Storyteller's choice to make it register as the Demon. The pair is
 * already a journaled host answer; record the implied registration as the
 * existing secret registration choice so the grimoire and replay show it.
 */
function recordSageRecluseRegistration(state: GameState, step: NightStep): void {
  if (step.roleId !== "sage" || !step.actorId) return;
  const given = isExternalRecord(step.given) ? step.given : null;

  if (!given || given.kind !== "player-pair" || !Array.isArray(given.pair)) return;
  const sage = playerById(state, step.actorId);

  if (!sage || isImpaired(state, sage.id, nightAt(state))) return;

  // A Drunk shown the Sage has no Sage ability, so its pair implies no
  // registration. A borrowed Sage ability still registers.
  if (sage.roleId !== "sage" && sage.used?.philosopherAbility !== "sage") return;

  if (vortoxFalsifies(state, "sage")) return;
  const pair = given.pair.map(String);
  const killerId = demonKillerId(state, sage.id);

  const demon =
    (killerId ? playerById(state, killerId) : null) ||
    orderedPlayers(state).find((player) => roleTeam(player.roleId || "") === "demon") ||
    null;

  // The Recluse registration is implied only when the pair needs it: no actual
  // Demon is in the pair. A pair that already names the Demon does not force a
  // registration, and an impaired/Vortox Sage may be shown any pair.
  if (demon && pair.includes(demon.id)) return;

  const recluse = orderedPlayers(state).find(
    (player) => player.roleId === "recluse" && pair.includes(player.id),
  );

  if (!recluse) return;

  if (step.registrations?.[recluse.id] === "demon") return;
  step.registrations = { ...step.registrations, [recluse.id]: "demon" };
}

function drunkAnswerIsFalse(
  state: GameState,
  step: NightStep,
  ports: CommandExecutionContext,
): boolean {
  const info = infoForStep(state, step, {}, ports);
  const given = isExternalRecord(step.given) ? step.given : null;

  if (info.kind === "number" || info.kind === "yes-no") {
    return !(given && "value" in given && given.value === info.value);
  }

  if (info.kind === "character") {
    return !(given && given.roleId === info.roleId);
  }

  if (info.kind === "one-of-two") {
    if (!given) return true;

    // The legacy fallback invents a pair and labels it false. It is not a
    // prepared record, so accepting it is false information.
    if (step.roleId != null && state.setup.info[step.roleId] == null) return true;

    if (given.zero === true) {
      return orderedPlayers(state).some((player) =>
        characterChoices(state, player.id).some((role) => roleTeam(role) === "outsider"),
      );
    }

    if (!isString(given.roleId) || !Array.isArray(given.pair)) return true;
    const role = given.roleId;

    return !given.pair
      .map(String)
      .some((id) => characterChoices(state, id).some((candidate) => candidate === role));
  }

  if (info.kind === "player-pair") {
    // Only the Sage produces a player pair. A pair that names the killing
    // Demon or an unimpaired Recluse is true information, so it is not marked.
    if (!given || !Array.isArray(given.pair) || step.roleId !== "sage") return true;

    return !sageTruePairKeys(state, step).includes(given.pair.map(String).join("|"));
  }

  // A note from a Drunk has no prepared true record to compare; it stays the
  // Storyteller's answer and is marked as the jinx says.
  return true;
}

/**
 * The structured choice for a step line. A note that already names every
 * chosen player needs no duplicate fields; a prompt or a consequence note does.
 */
interface ChoiceLogFields {
  actorId?: string | null;
  targetIds?: string[];
}

function logChoiceFields(
  state: GameState,
  step: NightStep,
  targets: string[],
  version: string | undefined,
): ChoiceLogFields {
  // A journal recorded before this version has no choice fields; replay must
  // not add them.
  if (!recordsStepChoice(version)) return {};

  // An information step records the answer as its own host-choice line; the
  // chosen players are part of that answer, not a separate choice.
  if (step.infoKind && step.infoKind !== "none" && step.infoKind !== "note") return {};

  const names = targets.flatMap((id) => {
    const name = seatName(state, id);

    return name ? [name] : [];
  });

  if (!names.length) return {};
  const note = step.note || "";

  if (names.every((name) => note.includes(name))) return {};

  return { actorId: step.actorId ?? null, targetIds: targets.slice() };
}

export function finishStep(
  state: GameState,
  step: NightStep,
  options: NightOptions,
  targets: string[],
  at: DeadAt,
  ports: CommandExecutionContext,
) {
  step.targetIds = targets.slice();
  step.registrations = options.registrations || {};
  spendRevolutionaryRegistration(state, step, step.registrations, ports.rulesetVersion);

  if (step.roleId === "sage" && step.sv) recordSageRecluseRegistration(state, step);

  if (Object.keys(step.registrations).length) {
    recordHostChoice(
      state,
      "registration",
      describeRegistrations(state, step.registrations),
      step.actorId || null,
      ports,
    );
  }

  if (options.redirectId && !(step.sv && resolvesSvMayorRedirect(ports.rulesetVersion))) {
    recordHostChoice(
      state,
      "mayor-redirect",
      seatName(state, String(options.redirectId)),
      step.actorId || null,
      ports,
    );
  }

  step.impaired = step.actorId ? isImpaired(state, step.actorId, at) : false;

  if (step.infoKind === "grimoire" && !step.given) step.given = { kind: "grimoire" };
  step.done = true;
  step.completedAt = nowIso(ports);

  if (!step.note) setStepNote(step, "note.finished", null, "Шаг выполнен.");

  const line = addLog(
    state,
    {
      secret: true,
      kind: "night",
      title: (step.roleId ? roleLabel(step.roleId) : step.system) || "Ночной шаг",
      detail: step.note ?? "",
      ...logChoiceFields(state, step, targets, ports.rulesetVersion),
    },
    ports,
  );

  // The console renders the localized note, role and phase instead of the
  // Russian detail, title and prefix.
  if (step.roleId) line.roleId = step.roleId;
  line.phaseCode = "night";
  line.phaseNumber = nightAt(state).number;

  if (step.noteKey) {
    line.noteKey = step.noteKey;
    line.noteVars = step.noteVars ?? null;
  }

  appendConditionalSteps(state, ports);

  // A step that just gave its actor's protection reconciles the standing Demon
  // poisons so the protected neighbour is healthy from this step on (Monk
  // r3257, Soldier r3260). Older journals keep their recorded behavior.
  if (
    protectsFromDemonHarm(ports.rulesetVersion) &&
    state.effects.some(
      (effect) =>
        effect.kind === "protected" &&
        effect.bmr !== SAFE_EFFECT.bmr &&
        effect.sourceId === step.actorId &&
        effectActive(state, effect, at),
    )
  ) {
    reconcileNoDashiiPoison(state, ports.rulesetVersion);
    reconcileVigormortisPoison(state, ports.rulesetVersion);
    reconcilePukkaPoison(state, ports.rulesetVersion);
  }

  const actor = step.actorId ? playerById(state, step.actorId) : null;
  const drunkFailed = actor?.roleId === "drunk" ? drunkAnswerIsFalse(state, step, ports) : true;
  recordJinxAbnormalities(state, step, ports, drunkFailed);
  checkWin(state, {}, ports);

  return { ok: true, step };
}

export function completeSystemStep(
  state: GameState,
  step: NightStep,
  _options: NightOptions,
  ports: CommandExecutionContext = systemPorts,
) {
  if (step.system === "demonchange") {
    step.done = true;
    step.completedAt = nowIso(ports);
    step.given = { kind: "note", text: step.note || "Демон сменился." };
    addLog(
      state,
      {
        secret: true,
        kind: "night",
        title: "Смена Демона",
        detail: step.note || "Демон сменился.",
      },
      ports,
    );

    return { ok: true, step };
  }

  if (isRevealStep(step)) {
    step.done = true;
    step.completedAt = nowIso(ports);
    step.given = { kind: "note", text: step.note || "Роль показана." };
    addLog(
      state,
      {
        secret: true,
        kind: "night",
        title: isChangeReveal(step) ? "Смена роли" : "Личная карточка",
        detail:
          step.note || (isChangeReveal(step) ? "Игрок увидел новую роль." : "Карточка показана."),
      },
      ports,
    );

    return { ok: true, step };
  }

  step.done = true;
  step.completedAt = nowIso(ports);

  if (step.system === "minioninfo") {
    step.given = { kind: "minion-info", demonId: step.demonId, actorIds: step.actorIds };
  } else if (step.system === "demoninfo") {
    const given: ExternalRecord = {
      kind: "demon-info",
      bluffs: step.bluffs,
      lunaticId: lunaticDemonInfoRecipient(state, step, ports),
      actorIds: step.actorIds,
    };

    if (isString(step.marionetteId)) given.marionetteId = step.marionetteId;

    step.given = given;
  } else {
    step.given = { kind: "note", text: step.note || "Шаг выполнен." };
  }

  addLog(
    state,
    {
      secret: true,
      kind: "night",
      title: step.system === "minioninfo" ? "Знакомство Приспешников" : "Знакомство Демона",
      detail: "Информация показана.",
    },
    ports,
  );

  return { ok: true, step };
}

// ---------------------------------------------------------------------------
// Information

// A done Sects & Violets Demon step must leave the chosen living, unprotected
// target dead unless the ability could not kill. The legacy completeStep
// command records no death, so its handler runs this check.
export function svDemonOutcomeMissing(state: GameState, version?: string): RoleId | null {
  if (!enforcesSvCommandContracts(version)) return null;
  const night = nightAt(state).number;

  for (const step of state.night.queue) {
    if (!step.sv || !step.done || step.skipped || step.arbitraryDeaths) continue;

    if (roleTeam(step.roleId || "") !== "demon") continue;

    if (resolvesSvMayorRedirect(version) && step.redirectId) continue;
    const actor = step.actorId ? playerById(state, step.actorId) : null;

    if (!actor || !actor.alive || isImpaired(state, actor.id)) continue;
    const targetId = Array.isArray(step.targetIds) ? step.targetIds[0] : null;
    const target = targetId ? playerById(state, String(targetId)) : null;

    if (!target || !target.alive) continue;

    if (protectionFor(state, target.id) || soldierSafe(state, target.id)) continue;

    const died = state.deaths.some(
      (death) =>
        !death.fake &&
        death.playerId === target.id &&
        death.phase === "night" &&
        death.number === night,
    );

    // A working Mayor may redirect the attack to another player.
    if (!died && mayorRedirects(state, target.id)) {
      if (resolvesSvMayorRedirect(version)) {
        if (bmrCannotDie(state, target.id, nightAt(state), { cause: "ability", demonAttack: true }))
          continue;

        return step.roleId || null;
      }

      const redirected = state.deaths.some(
        (death) => !death.fake && death.phase === "night" && death.number === night,
      );

      if (redirected) continue;
    }

    if (!died) return step.roleId || null;
  }

  return null;
}

export function endNight(state: GameState, ports: CommandExecutionContext = systemPorts) {
  const guard = lifecycleGuard(state, "endNight");

  if (guard) return guard;
  const pending = demonChangePending(state);

  if (pending)
    return { ok: false, errorCode: "error.45", error: "Сначала выберите наследника Демона." };

  if (evilTwinPartnerMissing(state)) {
    return {
      ok: false,
      errorCode: "error.77",
      error: "Выберите партнёра Злого Близнеца: без него ночь не завершится.",
    };
  }

  const unfinished = state.night.queue.filter((step) => !step.done && !step.skipped);

  if (unfinished.length) {
    return { ok: false, error: "Остались ночные шаги: " + unfinished.length + "." };
  }

  const night = nightAt(state).number;

  const morning = state.deaths
    .filter((death) => death.phase === "night" && death.number === night)
    .map((death) => ({ playerId: death.playerId }));

  state.phase = "day";
  state.day = {
    number: night,
    morning,
    nominations: [],
    activeNominationId: null,
    execution: null,
    ended: false,
    open: false,
  };

  // Mastermind r3253 retains the intervening night: the extra day starts only
  // at the following dawn, after the other characters had their night steps.
  if (
    state.mastermind?.active &&
    state.script.roles.includes("mastermind") &&
    !state.mastermind.extraDay &&
    night > Number(state.mastermind.triggerDay)
  ) {
    state.mastermind.extraDay = true;
  }

  // Monk protection ends at dawn: restore any standing Demon poison it
  // suspended during the night (Monk r3257, Soldier r3260).
  if (protectsFromDemonHarm(ports.rulesetVersion)) {
    reconcileNoDashiiPoison(state, ports.rulesetVersion);
    reconcileVigormortisPoison(state, ports.rulesetVersion);
    reconcilePukkaPoison(state, ports.rulesetVersion);
  }

  addLog(
    state,
    {
      kind: "phase",
      title: "Утро " + night,
      detail: morning.length
        ? "Погибли: " + morning.map((death) => seatName(state, death.playerId)).join(", ") + "."
        : "Ночью никто не погиб.",
    },
    ports,
  );

  if (!isManualScript(state.script)) checkWin(state, {}, ports);

  return { ok: true, day: state.day };
}

/**
 * Whether the host may leave a step unrecorded. A living actor's mandatory
 * wake must resolve or be refused by its own ability, so only optional steps,
 * steps without a living actor, the death-triggered wakes and a Sweetheart
 * whose ability failed at the death can be skipped.
 */
export function canSkipStep(state: GameState, step: NightStep, version?: string): boolean {
  if (step.done || step.skipped) return false;

  if (
    (usesOrdinaryShabalothRegurgitation(state, version) ||
      usesOrdinaryGrandmotherDeathEvent(state, version)) &&
    step.restoredGrandmotherFor
  )
    return !step.actorId || !playerById(state, step.actorId)?.alive;

  if (step.optional) return true;

  // A system handoff names an actor only to address the reveal; it never
  // becomes a mandatory wake the host cannot skip.
  if (step.system) return true;

  if (!step.actorId) return true;

  // Lil' Monsta r3704: the Minions choose the holder every night (dead Minions
  // still wake), so the holder step cannot be skipped. A journal recorded
  // before the fix keeps its recorded skip so replay stays exact.
  if (
    step.roleId === "lilmonsta" &&
    step.lilmonstaStep === "holder" &&
    refusesLilMonstaHolderSkip(version)
  )
    return false;

  if (isDeathTriggered(step.roleId)) {
    // Sweetheart r3338: the death choice is owed while the ability works, so
    // only an ability that failed at the death leaves nothing to record.
    if (step.roleId === "sweetheart" && !failedAtDeath(state, step.actorId)) return false;

    return true;
  }

  const actor = playerById(state, step.actorId);

  return !actor || !actor.alive;
}

export function skipStep(
  state: GameState,
  key: string,
  reason: string = "",
  ports: CommandExecutionContext = systemPorts,
) {
  const guard = lifecycleGuard(state, "skipStep");

  if (guard) return guard;
  const step = state.night.queue.find((candidate) => candidate.key === key);

  if (!step) return { ok: false, errorCode: "error.36", error: "Шаг не найден." };

  if (step.done) return { ok: false, errorCode: "error.46", error: "Шаг уже выполнен." };
  const mandatory = !canSkipStep(state, step, ports.rulesetVersion);

  const gated =
    step.roleId === "sweetheart"
      ? requiresSweetheartDeathChoice(ports.rulesetVersion)
      : rejectsMandatorySkip(ports.rulesetVersion);

  if (mandatory && gated) {
    return {
      ok: false,
      errorCode: "error.80",
      error: "Обязательный шаг живого игрока нельзя пропустить.",
    };
  }

  const note = String(reason || "").trim();
  step.skipped = true;
  step.done = true;

  if (step.roleId === "mathematician" && !requiresWorkingLedgerClear(ports.rulesetVersion))
    state.abnormal = [];

  if (note) {
    setStepNote(step, "note.skipped", { reason: note }, "Пропущено: " + note);
  } else {
    setStepNote(step, "note.skippedNone", null, "Пропущено");
  }

  addLog(
    state,
    {
      secret: true,
      kind: "night",
      title: "Шаг пропущен",
      detail: note
        ? (step.roleId || step.system || "") + ": " + note
        : step.roleId || step.system || "",
    },
    ports,
  );
  appendConditionalSteps(state, ports);
  checkWin(state, {}, ports);

  return { ok: true, step };
}

export function currentStep(state: GameState): NightStep | null {
  return state.night.queue.find((step) => !step.done && !step.skipped) || null;
}

export interface StepProgress {
  done: number;
  total: number;
}

export function stepProgress(state: GameState): StepProgress {
  const total = state.night.queue.length;
  const done = state.night.queue.filter((step) => step.done || step.skipped).length;

  return { done, total };
}
