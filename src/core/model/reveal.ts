// One private reveal is an ordered sequence shown to one recipient. A manual
// placard is a conversation aid that writes no state; a rule-driven reveal
// names the night step that produces it, and that step is its only record.
import type { Alignment, GameState, NightStep, RoleId } from "./types.ts";
import { playerById, realTeamOf } from "./state.ts";

export type PlacardId =
  | "this-demon"
  | "your-minions"
  | "not-in-play"
  | "selected-you"
  | "player-is"
  | "you-are"
  | "use-ability"
  | "make-choice"
  | "voted-today";

export const PLACARDS: readonly PlacardId[] = [
  "this-demon",
  "your-minions",
  "not-in-play",
  "selected-you",
  "player-is",
  "you-are",
  "use-ability",
  "make-choice",
  "voted-today",
];

export type RevealPart =
  | { readonly kind: "placard"; readonly placard: PlacardId }
  | { readonly kind: "role"; readonly roleId: RoleId }
  | { readonly kind: "player"; readonly playerId: string }
  | { readonly kind: "alignment"; readonly alignment: Alignment };

export type RevealSource =
  | { readonly kind: "manual" }
  | { readonly kind: "step"; readonly stepKey: string };

export interface PrivateReveal {
  readonly recipientId: string | null;
  readonly source: RevealSource;
  readonly parts: readonly RevealPart[];
}

export type RevealStepKind = "youare" | "rolechange";

/**
 * The reveal a rule-driven step shows its actor: the YOU ARE placard with the
 * real alignment and current character, or the character alone after a change.
 */
export function stepReveal(state: GameState, step: NightStep): PrivateReveal | null {
  if (!step.actorId) return null;
  const player = playerById(state, step.actorId);
  if (!player || !player.roleId) return null;
  const roleId = player.roleId;
  const source: RevealSource = { kind: "step", stepKey: step.key };
  const youAre: RevealPart = { kind: "placard", placard: "you-are" };
  if (step.system === "rolechange") {
    return {
      recipientId: player.id,
      source,
      parts: [youAre, { kind: "role", roleId }],
    };
  }
  if (step.system === "youare" || step.system === "demonchange") {
    const alignment = step.system === "demonchange" ? "evil" : realTeamOf(player);
    if (!alignment) return null;
    return {
      recipientId: player.id,
      source,
      parts: [youAre, { kind: "alignment", alignment }, { kind: "role", roleId }],
    };
  }
  return null;
}
