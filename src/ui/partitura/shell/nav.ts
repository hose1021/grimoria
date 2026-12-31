// Partitura's three top-level sections. Routes stay in production and remain
// usable before their Partitura slice is allowlisted.
export type PartituraSectionId = "home" | "stage" | "dictionary";

export interface PartituraNavItem {
  id: PartituraSectionId;
  route: "" | "table" | "reference";
  labelKey: string;
}

export const PARTITURA_NAV: readonly PartituraNavItem[] = [
  { id: "home", route: "", labelKey: "partitura.navHome" },
  { id: "stage", route: "table", labelKey: "partitura.navStage" },
  { id: "dictionary", route: "reference", labelKey: "partitura.navDictionary" },
];

export function partituraSectionForPath(path: string): PartituraSectionId | null {
  const clean = path.split(/[?#]/, 1)[0] || "/";
  const normalized = clean.length > 1 ? clean.replace(/\/+$/, "") : "/";

  if (
    normalized === "/" ||
    normalized === "/bag" ||
    normalized === "/seat" ||
    normalized === "/secrets"
  )
    return "home";

  if (
    normalized === "/table" ||
    normalized === "/player" ||
    normalized === "/intel" ||
    normalized === "/notes"
  )
    return "stage";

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
