// Asset URLs use the base Vite injects, so one build serves at the root, under
// a project subpath and on a custom domain.

export function basePath(): string {
  // SAFETY: Vite provides import.meta.env at build time; the intersection adds only the
  // optional typed env field for environments where Vite's ambient types are absent.
  const env = (import.meta as ImportMeta & { env?: { BASE_URL?: string } }).env;

  return env?.BASE_URL ? env.BASE_URL : "/";
}

export function assetUrl(name?: string): string {
  return basePath() + String(name || "").replace(/^\/+/, "");
}
