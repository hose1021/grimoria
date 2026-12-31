// Pure adapters for Partitura's table night room. Seat targets, stored draft
// snapshots and Storyteller choice answers reuse production read models and
// helpers; this module computes no game rule.
import type { TargetDeath } from "../../../../core/commands/contracts.ts";
import type { ExternalValue } from "../../../../core/model/external.ts";
import {
  isBoolean,
  isExternalRecord,
  isNumber,
  isString,
} from "../../../../core/model/external.ts";
import { ALL_ROLES } from "../../../../core/model/rules.ts";
import type { GameState, NightStep } from "../../../../core/model/types.ts";
import { shownRoleChoices } from "../../../../application/read-models/table.ts";
import type { PreviewOutcome } from "../../../ports.ts";
import {
  alignmentLabelKey,
  applyGiven,
  displayName,
  roleNameOf,
  type RoleLookup,
  type StepInfo,
  type Translate,
} from "../../../screens/table/helpers.ts";
import type { StepContext, StepDraftSource } from "../../../screens/table/step-context.ts";
import type { StepDraft } from "../../../screens/table/step-draft.ts";
import type {
  ChoiceField,
  TableCommandIntent,
  TableController,
  TableRunResult,
} from "./controller.ts";

type CompleteNightStepIntent = Extract<TableCommandIntent, { type: "completeNightStep" }>;

export interface NightDraftAccess extends StepDraftSource {
  putTargets(key: string, value: string[]): void;
  putRedirect(key: string, value: string | null): void;
  putGiven(key: string, value: StepInfo): void;
  putTargetDeath(key: string, value: TargetDeath): void;
  putBmrPoison(key: string, value: string | null): void;
  dropGiven(key: string): void;
  dropRegistrations(key: string): void;
  dropRedirect(key: string): void;
  dropTargetDeath(key: string): void;
  clearStep(key: string): void;
}

export function draftKeyForStep(state: GameState, step: NightStep): string {
  return `${state.createdAt}:${state.night.number}:${step.key}`;
}

export function storedDraftForStep(context: StepContext, drafts: NightDraftAccess): StepDraft {
  return {
    key: context.draftKey,
    targets: context.selected,
    redirect: context.redirect ?? null,
    registrations: context.registrations,
    given: context.given ?? null,
    bmrDeaths: context.payload.deathIds ?? [],
    bmrResurrect: drafts.bmrResurrect.get(context.draftKey) || null,
    bmrRoles: drafts.bmrRoles.get(context.draftKey) || null,
    bmrDrunk: drafts.bmrDrunk.get(context.draftKey) || null,
    widowKnow: context.payload.knowId ?? null,
    bmrPoison: context.payload.poisonId ?? null,
    alhadikhiaChoices: drafts.alhadikhiaChoices.get(context.draftKey) || null,
  };
}

export function completeNightStepIntent(context: StepContext): CompleteNightStepIntent {
  return { type: "completeNightStep", payload: context.payload };
}

export function runCompleteNightStep(
  controller: TableController,
  drafts: NightDraftAccess,
  context: StepContext,
  preview: PreviewOutcome | null = null,
): TableRunResult {
  const intent = completeNightStepIntent(context);
  const pinned = preview ?? controller.preview(intent);
  const result = controller.run(intent, { preview: pinned });

  if (result.status === "allowed") drafts.clearStep(context.draftKey);

  return result;
}

export function runSkipStep(
  controller: TableController,
  drafts: NightDraftAccess,
  state: GameState,
  step: NightStep,
): TableRunResult {
  const result = controller.run({ type: "skipStep", payload: { key: step.key } });

  if (result.status === "allowed") drafts.clearStep(draftKeyForStep(state, step));

  return result;
}

export function runPoNoOne(
  controller: TableController,
  drafts: NightDraftAccess,
  context: StepContext,
  preview: PreviewOutcome | null = null,
): TableRunResult {
  const payload = { key: context.payload.key, targetIds: [] };
  const intent = { type: "completeNightStep" as const, payload };
  const pinned = preview ?? controller.preview(intent);
  const result = controller.run(intent, { preview: pinned });

  if (result.status === "allowed") drafts.clearStep(context.draftKey);

  return result;
}

export function runEndNight(
  controller: TableController,
  preview: PreviewOutcome | null = null,
): TableRunResult {
  const intent = { type: "endNight" as const, payload: {} };
  const pinned = preview ?? controller.preview(intent);

  return controller.run(intent, { preview: pinned });
}

export function runChooseDemonHeir(
  controller: TableController,
  stepKey: string,
  heirId: string,
): TableRunResult {
  return controller.run({ type: "chooseDemonHeir", payload: { stepKey, heirId } });
}

export function runShabalothGrandmotherReturn(
  controller: TableController,
  drafts: NightDraftAccess,
  draftKey: string,
  stepKey: string,
  resurrectId: string,
): TableRunResult {
  const result = controller.run({
    type: "shabalothGrandmotherReturn",
    stepKey,
    resurrectId,
  });

  if (result.status === "allowed") drafts.clearStep(draftKey);

  return result;
}

const INFO_KINDS = {
  number: "number",
  "yes-no": "bool",
  character: "role",
  player: "player",
  alignment: "alignment",
  "one-of-two": "role",
  "role-pair": "pair",
  "player-pair": "pair",
} as const;

type InfoKindKey = keyof typeof INFO_KINDS;

function isInfoKindKey(kind: string): kind is InfoKindKey {
  return Object.hasOwn(INFO_KINDS, kind);
}

/** The answer kind a projected information result expects. */
export function givenKindFor(info: StepContext["info"]): string {
  return isInfoKindKey(info.kind) ? INFO_KINDS[info.kind] : "number";
}

function isScalarChoice(value: ExternalValue): value is string | number | boolean {
  return isString(value) || isNumber(value) || isBoolean(value);
}

export function choiceOptionRaw(option: ExternalValue): string {
  return isScalarChoice(option) ? String(option) : "";
}

/** The answer values the host may give; never a computed default answer. */
export function infoAnswerOptions(state: GameState, info: StepContext["info"]): ExternalValue[] {
  const provided = info.options && info.options.every(isScalarChoice) ? info.options.slice() : null;

  if (info.kind === "number") return provided ?? [];

  if (info.kind === "yes-no") return provided?.length ? provided : [true, false];

  if (info.kind === "character") {
    if (provided?.length) return provided;

    return info.playerId ? shownRoleChoices(state, info.playerId) : ALL_ROLES.slice();
  }

  if (info.kind === "player") return provided ?? [];

  if (info.kind === "alignment") {
    return provided?.length ? provided : ["good", "evil", "neither"];
  }

  if (info.kind === "one-of-two") return provided?.length ? provided : ALL_ROLES.slice();

  if (info.kind === "role-pair" || info.kind === "player-pair") return provided ?? [];

  return [];
}

export function givenOptionLabel(
  state: GameState,
  kind: string,
  option: ExternalValue,
  roles: RoleLookup,
  t: Translate,
): string {
  const raw = choiceOptionRaw(option);

  if (kind === "role") return raw === "zero" ? t("none") : roleNameOf(raw, roles);

  if (kind === "player") {
    const player = state.players[raw];

    return player ? `${displayName(player, t)} (${player.seat})` : raw;
  }

  if (kind === "alignment") return t(alignmentLabelKey(raw));

  if (kind === "bool") return raw === "true" ? t("yes") : t("no");

  return raw;
}

export function pairOptionText(
  state: GameState,
  kind: "role-pair" | "player-pair",
  raw: string,
  roles: RoleLookup,
  t: Translate,
): string {
  return raw
    .split("|")
    .map((id) => {
      if (kind === "player-pair") {
        const player = state.players[id];

        return player ? `${displayName(player, t)} (${player.seat})` : id;
      }

      return roleNameOf(id, roles);
    })
    .join(" / ");
}

function redirectOptionId(option: ExternalValue): string | null {
  if (isString(option)) return option;

  if (isExternalRecord(option) && isString(option.id)) return option.id;

  return null;
}

/**
 * Writes the host's picked engine option into the matching step draft. The
 * caller answers a `requires-storyteller-choice` response; nothing is written
 * until the host picks one.
 */
export function applyChoiceOption(
  drafts: NightDraftAccess,
  context: StepContext,
  field: ChoiceField,
  option: ExternalValue,
): boolean {
  if (field === "given") {
    if (!isScalarChoice(option)) return false;

    const next = applyGiven(context.info, choiceOptionRaw(option), givenKindFor(context.info));

    if (!next) return false;
    drafts.putGiven(context.draftKey, next);

    return true;
  }

  if (field === "redirectId") {
    const id = redirectOptionId(option);

    if (!id) return false;
    drafts.putRedirect(context.draftKey, id);
    drafts.putBmrPoison(context.draftKey, null);

    return true;
  }

  if (field === "targetDeath") {
    if (!isString(option) || !context.sourceTarget) return false;

    if (option !== "attack" && option !== "discretion") return false;
    drafts.putTargetDeath(context.draftKey, {
      playerId: context.sourceTarget,
      source: option,
    });
    drafts.putBmrPoison(context.draftKey, null);

    return true;
  }

  return false;
}

export interface HeirOption {
  id: string;
  name: string;
  roleId: string;
}

export interface NightRunState {
  outcome: TableRunResult;
  stepKey: string | null;
}

export function heirOptionsFrom(options: ExternalValue[] | undefined): HeirOption[] {
  if (!Array.isArray(options)) return [];

  return options.flatMap((option) => {
    if (!isExternalRecord(option)) return [];
    const { id, name, roleId } = option;

    return isString(id) && isString(name) && isString(roleId) ? [{ id, name, roleId }] : [];
  });
}

export function pendingHeirOptions(step: NightStep | null): HeirOption[] {
  return heirOptionsFrom(step?.pending?.options);
}

export interface TableHandoffDocument {
  hidden: boolean;
  addEventListener(type: "visibilitychange", listener: () => void): void;
  removeEventListener(type: "visibilitychange", listener: () => void): void;
}

export interface TableHandoffWindow {
  addEventListener(type: "pagehide", listener: () => void): void;
  removeEventListener(type: "pagehide", listener: () => void): void;
}

export interface TableHandoffRouter {
  tableHandoffActive(): boolean;
  onTableHandoffInterrupt(listener: () => void): () => void;
}

/** Covers the private card when the tab hides, leaves or history moves. */
export function watchTableHandoff(
  environment: {
    document: TableHandoffDocument;
    window: TableHandoffWindow;
    router: TableHandoffRouter;
  },
  cover: () => void,
): () => void {
  const onVisibility = () => {
    if (environment.document.hidden && environment.router.tableHandoffActive()) cover();
  };

  const onPageHide = () => {
    if (environment.router.tableHandoffActive()) cover();
  };

  const unsubscribe = environment.router.onTableHandoffInterrupt(cover);
  environment.document.addEventListener("visibilitychange", onVisibility);
  environment.window.addEventListener("pagehide", onPageHide);

  return () => {
    unsubscribe();
    environment.document.removeEventListener("visibilitychange", onVisibility);
    environment.window.removeEventListener("pagehide", onPageHide);
  };
}

export type HandoffFocusTarget = "private" | "covered" | "restore";

export const TABLE_HANDOFF_FOCUS: Record<HandoffFocusTarget, string> = {
  private: "[data-table-handoff-close]",
  covered: "[data-table-handoff-return]",
  restore: "[data-table-seat]:not(:disabled)",
};

export interface FocusableDocument {
  querySelector(selector: string): { focus(): void } | null;
}

/** Moves focus onto the private card's safe control or back to the trigger. */
export function focusTableHandoff(
  documentLike: FocusableDocument,
  target: HandoffFocusTarget,
): boolean {
  const element = documentLike.querySelector(TABLE_HANDOFF_FOCUS[target]);

  if (!element) return false;
  element.focus();

  return true;
}
