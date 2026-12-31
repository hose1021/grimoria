// The one place the current night step is turned into a draft payload and the
// unanswered decisions that block it. The step sheet and the fixed dock both
// read this shape, so the two surfaces cannot disagree about a target list.
import {
  deathSourceTarget,
  informationDraftProjection,
  poisonChoicesProjection,
  registrationChoicesProjection,
  resurrectChoices,
  requiresShabalothGrandmotherReturn,
  stepProjection,
  targetBounds,
} from "../../../application/read-models/table.ts";
import type {
  InfoResult,
  RegistrationChoice,
  StepProjection,
} from "../../../application/read-models/table.ts";
import type { CommandPayloads, TargetDeath } from "../../../core/commands/contracts.ts";
import { isBoolean } from "../../../core/model/external.ts";
import { orderedPlayers, playerById, realTeamOf } from "../../../core/model/state.ts";
import type { GameState, NightStep, Player } from "../../../core/model/types.ts";
import type { StepInfo } from "./helpers.ts";
import { infoPayload, nextSelection, stepBlockers } from "./helpers.ts";
import type { StepBlocker } from "./helpers.ts";

export interface SeatTargetDrafts {
  targets: Map<string, string[]>;
  putTargets(key: string, value: string[]): void;
  dropGiven(key: string): void;
  dropRegistrations(key: string): void;
  dropTargetDeath(key: string): void;
  dropRedirect(key: string): void;
  putBmrPoison(key: string, value: string | null): void;
}

/** Applies one seat tap to the current step's target draft. */
export function applySeatTarget(
  drafts: SeatTargetDrafts,
  state: GameState,
  step: NightStep,
  playerId: string,
): void {
  const key = `${state.createdAt}:${state.night.number}:${step.key}`;
  const list = drafts.targets.get(key) || [];
  const before = list[0];
  const next = nextSelection(list, playerId, targetBounds(step).max);
  drafts.putTargets(key, next);
  // A new set of targets answers a new question: every answer tuned to the
  // old choice, including its wording, goes with it.
  drafts.dropGiven(key);
  drafts.dropRegistrations(key);

  // A new victim drops the stored redirect. The Mayor's fate is the
  // Storyteller's choice, so a seat tap never answers it.
  if (before !== next[0]) {
    drafts.dropTargetDeath(key);
    drafts.dropRedirect(key);
    drafts.putBmrPoison(key, null);
  }
}

export interface StepDraftSource {
  registrations: Map<string, Record<string, string>>;
  targets: Map<string, string[]>;
  redirects: Map<string, string | null>;
  givens: Map<string, StepInfo>;
  targetDeaths: Map<string, TargetDeath>;
  bmrDeaths: Map<string, string[]>;
  bmrResurrect: Map<string, string | null>;
  bmrRoles: Map<string, string | null>;
  bmrDrunk: Map<string, string | null>;
  widowKnow: Map<string, string | null>;
  bmrPoison: Map<string, string | null>;
  alhadikhiaChoices: Map<string, Record<string, boolean>>;
}

export interface StepContext {
  draftKey: string;
  registrations: Record<string, string>;
  registrationChoices: RegistrationChoice[];
  selected: string[];
  given: StepInfo | undefined;
  redirect: string | null | undefined;
  derived: StepProjection;
  info: InfoResult;
  minTargets: number;
  maxTargets: number;
  targetsIncomplete: boolean;
  selectedPlayer: Player | null;
  deadImpTarget: boolean;
  targetsMayor: boolean;
  blockers: StepBlocker[];
  sourceTarget: string | null;
  poisonChoices: string[];
  knowChoices: string[];
  knowId: string | null;
  liveChoices: Record<string, boolean>;
  /** The projected death list is shown because the host has not edited one. */
  deathsAreDefault: boolean;
  /** The command payload; preview and apply both read it. */
  payload: CommandPayloads["completeNightStep"];
}

export function stepContext(
  state: GameState,
  drafts: StepDraftSource,
  step: NightStep,
): StepContext {
  const draftKey = `${state.createdAt}:${state.night.number}:${step.key}`;
  const selected = drafts.targets.get(draftKey) || [];
  const registrationChoices = registrationChoicesProjection(state, step, selected);
  const storedRegistrations = drafts.registrations.get(draftKey);

  // A correction may invalidate a choice made before the current snapshot.
  const registrations = Object.fromEntries(
    registrationChoices.flatMap(({ player, value }) =>
      storedRegistrations?.[player.id] === value ? [[player.id, value]] : [],
    ),
  );

  const storedResurrection = drafts.bmrResurrect.get(draftKey) || null;

  const resurrectId =
    step.roleId === "shabaloth" &&
    storedResurrection &&
    !resurrectChoices(state, step, selected).includes(storedResurrection)
      ? null
      : storedResurrection;

  const derived = stepProjection(state, step, {
    targetIds: selected,
    registrations,
    roleId: drafts.bmrRoles.get(draftKey) || null,
    resurrectId,
  });

  // A stored death list is stale after the target changes, so it must match
  // the outcome's legal choices and counts or the projection wins. This reads
  // the draft's shape, not engine acceptance: a length-valid cleared list drops
  // the default label even when completion then rejects it.
  const storedDeaths = drafts.bmrDeaths.get(draftKey);

  const validStoredDeaths =
    !derived.needsRedirect &&
    storedDeaths !== undefined &&
    storedDeaths.length >= derived.minDeaths &&
    storedDeaths.length <= derived.maxDeaths &&
    new Set(storedDeaths).size === storedDeaths.length &&
    (derived.deathChoices === null ||
      storedDeaths.every((id) => derived.deathChoices!.includes(id)));

  const deaths = validStoredDeaths ? storedDeaths : derived.defaultDeaths;
  const deathsAreDefault = !validStoredDeaths && derived.defaultDeaths.length > 0;
  const info = derived.info;
  // A correction or changed target can invalidate a draft. The card and
  // outgoing command both read the same currently legal answer.
  const given = informationDraftProjection(state, info, drafts.givens.get(draftKey));
  const { min: minTargets, max: maxTargets } = targetBounds(step);
  const targetsIncomplete = selected.length < minTargets || selected.length > maxTargets;
  const selectedPlayer = selected[0] ? playerById(state, selected[0]) : null;
  const targetsMayor = derived.needsRedirect;
  const storedRedirect = drafts.redirects.get(draftKey);

  const redirect =
    targetsMayor &&
    storedRedirect &&
    (storedRedirect === "none" ||
      (storedRedirect !== selected[0] && state.order.includes(storedRedirect)))
      ? storedRedirect
      : null;

  const needsRedirect = targetsMayor && !redirect;

  // A Courtier, Gambler, Cerenovus, Philosopher or Pit-Hag names a character;
  // completing empty would spend the ability or create no token.
  const needsRole =
    Array.isArray(step.roleChoices) &&
    step.roleChoices.length > 0 &&
    !drafts.bmrRoles.get(draftKey);

  // The Sailor and the Innkeeper always make one player drunk; an empty pick
  // must not silently become the first target.
  const needsDrunk =
    (step.roleId === "sailor" || step.roleId === "innkeeper") &&
    !targetsIncomplete &&
    !drafts.bmrDrunk.get(draftKey);

  const storedChoices = drafts.alhadikhiaChoices.get(draftKey) ?? {};
  const liveChoices: Record<string, boolean> = {};

  for (const id of selected) {
    const value = storedChoices[id];

    if (isBoolean(value)) liveChoices[id] = value;
  }

  const needsChoices =
    step.roleId === "alhadikhia" && selected.some((id) => !isBoolean(liveChoices[id]));

  const sourceTarget = deathSourceTarget(state, step, selected, deaths);
  const candidate = drafts.targetDeaths.get(draftKey);
  const targetDeath = candidate?.playerId === sourceTarget ? candidate : undefined;
  // Only a confirmed Demon attack can give the Vigormortis poison.
  // Outside this decision keep the existing target filter unchanged.
  const attacks = step.arbitraryDeaths ? deaths.filter((id) => selected.includes(id)) : deaths;

  const poisonChoices =
    step.roleId === "vigormortis"
      ? poisonChoicesProjection(
          state,
          sourceTarget && targetDeath?.source !== "attack" ? [] : attacks,
          redirect,
        )
      : [];

  const selfPoison = step.roleId === "widow" && selected.includes(step.actorId ?? "");

  const knowChoices =
    step.roleId === "widow" && !selfPoison
      ? orderedPlayers(state)
          .filter((player) => realTeamOf(player) === "good" && player.id !== step.actorId)
          .map((player) => player.id)
      : [];

  const storedKnow = drafts.widowKnow.get(draftKey) || null;
  const knowId = storedKnow && knowChoices.includes(storedKnow) ? storedKnow : null;

  const needsKnow =
    step.roleId === "widow" &&
    !selfPoison &&
    !derived.actorImpaired &&
    !targetsIncomplete &&
    !knowId;

  const storedPoison = drafts.bmrPoison.get(draftKey);
  const needsPoisonChoice = (targetsMayor || !!sourceTarget) && poisonChoices.length > 1;

  const poisonId =
    storedPoison && poisonChoices.includes(storedPoison)
      ? storedPoison
      : needsPoisonChoice
        ? null
        : poisonChoices[0] || null;

  const payload: CommandPayloads["completeNightStep"] = {
    key: step.key,
    targetIds: selected,
    redirectId: redirect,
    registrations,
    given: infoPayload(given),
    resurrectId,
    roleId: drafts.bmrRoles.get(draftKey) || null,
    drunkId: drafts.bmrDrunk.get(draftKey) || null,
    knowId,
    poisonId,
    deathIds: deaths,
  };

  if (targetDeath) payload.targetDeath = targetDeath;

  if (step.roleId === "alhadikhia" && selected.length) payload.liveChoices = liveChoices;

  return {
    draftKey,
    registrationChoices,
    registrations,
    selected,
    given,
    redirect,
    derived,
    info,
    minTargets,
    maxTargets,
    targetsIncomplete,
    selectedPlayer,
    deadImpTarget: step.roleId === "imp" && selectedPlayer !== null && !selectedPlayer.alive,
    targetsMayor,
    blockers: stepBlockers({
      needsSetup: Boolean(info.missing),
      needsGrandmotherReturn: requiresShabalothGrandmotherReturn(state, step, resurrectId),
      targetsIncomplete,
      needsRole,
      needsDrunk,
      needsKnow,
      needsChoices,
      needsGiven: Boolean(info.needsChoice && !given && !targetsIncomplete),
      needsRedirect,
      needsSource: !!sourceTarget && !targetDeath,
      needsPoison: needsPoisonChoice && !poisonId,
    }),
    sourceTarget,
    poisonChoices,
    knowChoices,
    knowId,
    liveChoices,
    deathsAreDefault,
    payload,
  };
}
