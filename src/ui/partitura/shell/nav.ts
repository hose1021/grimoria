// Partitura's three top-level sections. Routes stay in production and remain
// usable before their Partitura slice is allowlisted.
import type { Phase } from "../../../core/model/types.ts";

export type PartituraSectionId = "stage" | "notes" | "dictionary";

export interface PartituraNavItem {
  id: PartituraSectionId;
  route: "bag" | "table" | "notes" | "reference";
  labelKey: string;
}

export function isSetupPhase(phase: Phase): boolean {
  return phase === "setup" || phase === "deal" || phase === "seat";
}

/** The first section is Афиша during setup and Сцена once the game is live. */
export function partituraNavFor(phase: Phase): readonly PartituraNavItem[] {
  const setup = isSetupPhase(phase);

  return [
    {
      id: "stage",
      route: setup ? "bag" : "table",
      labelKey: setup ? "partitura.navHome" : "partitura.navStage",
    },
    { id: "notes", route: "notes", labelKey: "partitura.notesTitle" },
    { id: "dictionary", route: "reference", labelKey: "partitura.navDictionary" },
  ];
}

export const PARTITURA_NAV: readonly PartituraNavItem[] = partituraNavFor("setup");

export function partituraSectionForPath(path: string): PartituraSectionId | null {
  const clean = path.split(/[?#]/, 1)[0] || "/";
  const normalized = clean.length > 1 ? clean.replace(/\/+$/, "") : "/";

  if (
    normalized === "/" ||
    normalized === "/bag" ||
    normalized === "/seat" ||
    normalized === "/secrets" ||
    normalized === "/table" ||
    normalized === "/player" ||
    normalized === "/intel"
  )
    return "stage";

  if (normalized === "/notes") return "notes";

  if (
    normalized === "/reference" ||
    normalized.startsWith("/reference/") ||
    normalized === "/sheet" ||
    normalized.startsWith("/sheet/") ||
    normalized === "/help"
  )
    return "dictionary";

  return null;
}
