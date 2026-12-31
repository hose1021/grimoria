// Pure payload adapters for the Partitura table utilities. Every value is a
// production command payload; the engine validates roles, phases and outcomes.
import type { CommandPayloads } from "../../../../core/commands/contracts.ts";

export type TravellerAlignment = "good" | "evil";

export type ExileOutcome = "death" | "survives" | "failed";

export type TableUtilityOverlay = "menu" | "traveller" | "export" | "import" | "roster";

export type TableMenuSection = "queue" | "log" | "timer";

export const TABLE_EXPORT_NAME = "grimoria-tb.json";
export const TABLE_RECOVERY_NAME = "grimoria-recovered.json";

/** The `addTraveller` payload, or null until the host picked role and side. */
export function travellerAddPayload(
  roleId: string,
  alignment: "" | TravellerAlignment,
  name: string,
): CommandPayloads["addTraveller"] | null {
  if (!roleId || !alignment) return null;
  const trimmed = name.trim();

  return trimmed ? { roleId, alignment, name: trimmed } : { roleId, alignment };
}

export function exileOutcomeOf(value: string): ExileOutcome {
  return value === "survives" || value === "failed" ? value : "death";
}

/** The `exileTraveller` payload for the chosen outcome; the engine decides legality. */
export function exileTravellerPayload(
  playerId: string,
  outcome: ExileOutcome,
): CommandPayloads["exileTraveller"] {
  if (outcome === "survives") return { playerId, survives: true };

  if (outcome === "failed") return { playerId, failed: true };

  return { playerId };
}
