// Partitura theme preference: UI-only, stored in the production preference
// keyspace and applied to the document root before the shell paints.
export const PARTITURA_THEME_KEY = "pg.partitura.theme";

export type PartituraThemePreference = "system" | "light" | "dark";

export type ResolvedPartituraTheme = "light" | "dark";

export type ThemePreferenceStore = {
  read(key: string): string | null;
  write(key: string, value: string | null): void;
};

export const PARTITURA_THEME_OPTIONS: readonly PartituraThemePreference[] = [
  "system",
  "light",
  "dark",
];

export function parsePartituraTheme(value: string | null | undefined): PartituraThemePreference {
  return value === "light" || value === "dark" || value === "system" ? value : "system";
}

export function resolvePartituraTheme(
  preference: PartituraThemePreference,
  systemDark: boolean,
): ResolvedPartituraTheme {
  return preference === "dark" || (preference === "system" && systemDark) ? "dark" : "light";
}

export function readPartituraTheme(prefs: Pick<ThemePreferenceStore, "read">) {
  return parsePartituraTheme(prefs.read(PARTITURA_THEME_KEY));
}

export function writePartituraTheme(
  prefs: ThemePreferenceStore,
  preference: PartituraThemePreference,
): void {
  prefs.write(PARTITURA_THEME_KEY, preference);
}

export function applyPartituraTheme(
  root: { dataset: Record<string, string | undefined> },
  theme: ResolvedPartituraTheme,
): void {
  root.dataset.ptTheme = theme;
}

/** The same value the head bootstrap reads; one key, no game-state coupling. */
export function bootstrapThemeAttribute(raw: string | null | undefined, systemDark: boolean) {
  return resolvePartituraTheme(parsePartituraTheme(raw), systemDark);
}
