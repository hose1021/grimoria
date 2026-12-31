// UI-only preference contract. The game state, journal and export never carry
// this flag.
import { parseReferenceRoute } from "./reference-route.ts";
import { parseSheetRoute } from "./sheet-route.ts";

export const PARTITURA_PREFERENCE = "pg.ui.partitura";

// Each route is added only when its Partitura slice passes its acceptance gate.
export const PARTITURA_ROUTES: ReadonlySet<string> = new Set<string>([
  "/",
  "/bag",
  "/seat",
  "/secrets",
  "/notes",
  "/table",
  "/reference",
  "/sheet",
  "/help",
  "/player",
]);

export type UiVariant = "classic" | "partitura";

function normalizedPath(route: string): string {
  const path = route.split(/[?#]/, 1)[0] || "/";

  return path.length > 1 ? path.replace(/\/+$/, "") : "/";
}

export function isPartituraRoute(
  route: string,
  routes: ReadonlySet<string> = PARTITURA_ROUTES,
): boolean {
  const path = normalizedPath(route);

  if (routes.has(path)) return true;

  // A detail route rides on its section's gate; malformed paths stay classic.
  if ((path.startsWith("/reference/") || path.startsWith("/role/")) && routes.has("/reference"))
    return parseReferenceRoute(path) !== null;

  if (path.startsWith("/sheet/") && routes.has("/sheet")) return parseSheetRoute(path) !== null;

  return false;
}

export function resolveUiVariant(
  preference: string | null | undefined,
  route: string,
  routes: ReadonlySet<string> = PARTITURA_ROUTES,
): UiVariant {
  if (preference !== "1") return "classic";

  return isPartituraRoute(route, routes) ? "partitura" : "classic";
}
