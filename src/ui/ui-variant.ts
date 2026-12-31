// UI-only preference contract. The game state, journal and export never carry
// this flag.
export const PARTITURA_PREFERENCE = "pg.ui.partitura";

// Each route is added only when its Partitura slice passes its acceptance gate.
export const PARTITURA_ROUTES: ReadonlySet<string> = new Set<string>(["/", "/player"]);

export type UiVariant = "classic" | "partitura";

export function resolveUiVariant(
  preference: string | null | undefined,
  route: string,
  routes: ReadonlySet<string> = PARTITURA_ROUTES,
): UiVariant {
  if (preference !== "1") return "classic";

  const path = route.split(/[?#]/, 1)[0] || "/";
  const normalized = path.length > 1 ? path.replace(/\/+$/, "") : "/";

  return routes.has(normalized) ? "partitura" : "classic";
}
