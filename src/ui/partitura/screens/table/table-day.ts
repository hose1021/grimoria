// Pure adapters for Partitura's table day and over room. Every command maps to
// the shipped production day path or a production helper; corrections and
// reveals reuse the production builders; no winner or rule is computed here.
import type { CorrectionChange } from "../../../../core/commands/contracts.ts";
import type { Alignment, GameState, Player } from "../../../../core/model/types.ts";
import type { PlacardId, PrivateReveal, RevealPart } from "../../../../core/model/reveal.ts";
import { orderedPlayers, realTeamOf } from "../../../../core/model/state.ts";
import type { PreviewOutcome } from "../../../ports.ts";
import { defaultCorrectionValue } from "../../../screens/table/helpers.ts";
import type { CorrectionDraft } from "../../../screens/table/helpers.ts";
import { correctionContext } from "../../../screens/table/handoff.ts";
import type { TableCommandIntent, TableController, TableRunResult } from "./controller.ts";

type ExecuteByDecisionIntent = Extract<TableCommandIntent, { type: "executeByDecision" }>;

export interface ExecutionDraftAccess {
  setExecuteTarget(value: string): void;
  setExecuteSurvives(value: boolean): void;
}

/** The host's vote note for one seat: an integer in 0..order.length or nothing. */
export function parseVoteCount(raw: string, seats: number): number | null {
  const trimmed = raw.trim();

  if (!trimmed) return null;
  const value = Number(trimmed);

  if (!Number.isInteger(value) || value < 0 || value > seats) return null;

  return value;
}

/** The count to write, or null when the note is invalid or already saved. */
export function voteCountToSave(
  raw: string,
  saved: number | undefined,
  seats: number,
): number | null {
  const value = parseVoteCount(raw, seats);

  if (value === null || value === (saved ?? 0)) return null;

  return value;
}

export function executeByDecisionIntent(
  playerId: string,
  survives: boolean,
): ExecuteByDecisionIntent {
  return { type: "executeByDecision", payload: { playerId, options: { survives } } };
}

export function runExecuteByDecision(
  controller: TableController,
  drafts: ExecutionDraftAccess,
  playerId: string,
  survives: boolean,
  preview: PreviewOutcome | null = null,
): TableRunResult {
  const intent = executeByDecisionIntent(playerId, survives);
  const pinned = preview ?? controller.preview(intent);
  const result = controller.run(intent, { preview: pinned });

  if (result.status === "allowed") {
    drafts.setExecuteTarget("");
    drafts.setExecuteSurvives(false);
  }

  return result;
}

export function runEndDay(
  controller: TableController,
  preview: PreviewOutcome | null = null,
): TableRunResult {
  const intent = { type: "endDay" as const, payload: {} };
  const pinned = preview ?? controller.preview(intent);

  return controller.run(intent, { preview: pinned });
}

export function runSetVoteCount(
  controller: TableController,
  playerId: string,
  count: number,
): TableRunResult {
  return controller.run({ type: "setVoteCount", payload: { playerId, count } });
}

export function runSetDeadVoteUsed(
  controller: TableController,
  playerId: string,
  used: boolean,
): TableRunResult {
  return controller.run({ type: "setDeadVoteUsed", payload: { playerId, used } });
}

/** The existing day Sweetheart path: the controller intent delegates to the
 * shared `completeStep` helper in `screens/table/helpers`. */
export function runDaySweetheart(
  controller: TableController,
  key: string,
  targetId: string,
): TableRunResult {
  return controller.run({ type: "daySweetheartChoice", key, targetId });
}

export function correctionChangeFromDraft(draft: CorrectionDraft): CorrectionChange | null {
  const reason = draft.reason.trim();

  if (!reason) return null;
  const base = { playerId: draft.playerId, reason };

  if (draft.kind === "alive") return { ...base, kind: "alive", value: draft.value === "alive" };

  if (draft.kind === "role") return { ...base, kind: "role", value: draft.value };

  if (draft.kind === "twin") return { ...base, kind: "twin", value: draft.value };

  if (draft.kind === "reminder") return { ...base, kind: "reminder", value: draft.value };

  if (draft.kind === "shown") return { ...base, kind: "shown", value: draft.value || null };

  if (draft.kind === "effect")
    return { kind: "effect", effectId: draft.value, value: false, reason };

  if (draft.kind === "clear-winner") return { kind: "clear-winner", reason };

  return null;
}

/** The correction kinds the form offers for the selected player. */
export function correctionKinds(player: Player | null | undefined): string[] {
  const kinds = ["alive", "role"];

  if (player?.roleId === "eviltwin") kinds.push("twin");
  kinds.push("reminder", "shown", "effect", "clear-winner");

  return kinds;
}

/** The Evil Twin's partner must be on the opposite real team. */
export function twinCandidates(state: GameState, playerId: string): Player[] {
  const selected = state.players[playerId];

  if (!selected) return [];
  const team = realTeamOf(selected);

  return orderedPlayers(state).filter(
    (player) => player.id !== playerId && realTeamOf(player) !== team,
  );
}

export function initialCorrectionDraft(state: GameState, playerId?: string): CorrectionDraft {
  const players = orderedPlayers(state);
  const selected = (playerId ? state.players[playerId] : undefined) ?? players[0] ?? null;
  const id = selected?.id ?? "";

  return {
    context: correctionContext(state),
    playerId: id,
    kind: "alive",
    value: defaultCorrectionValue("alive", selected),
    reason: "",
  };
}

export interface RevealPickerInput {
  placard: PlacardId | "";
  alignment: Alignment | "";
  roleIds: readonly string[];
  playerIds: readonly string[];
  recipientId: string;
}

/** The manual reveal built from the host's picker choices, or null when empty. */
export function revealFromPicker(input: RevealPickerInput): PrivateReveal | null {
  const parts: RevealPart[] = [];

  if (input.placard) parts.push({ kind: "placard", placard: input.placard });

  if (input.alignment) parts.push({ kind: "alignment", alignment: input.alignment });

  for (const roleId of input.roleIds) parts.push({ kind: "role", roleId });

  for (const playerId of input.playerIds) parts.push({ kind: "player", playerId });

  if (!parts.length) return null;

  return {
    recipientId: input.recipientId || null,
    source: { kind: "manual" },
    parts,
  };
}
