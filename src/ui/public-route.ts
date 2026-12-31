// Public handoff routes expose only the player projection; host chrome and
// body-level banners are suppressed on these paths.
export function isPublicRoute(path: string): boolean {
  const clean = path.split(/[?#]/, 1)[0] || "/";
  const normalized = clean.length > 1 ? clean.replace(/\/+$/, "") : "/";

  return normalized === "/player";
}
