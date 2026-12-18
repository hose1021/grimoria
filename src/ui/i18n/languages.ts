export const LANGUAGES = [
  { code: "ru", label: "RU" },
  { code: "az", label: "AZ" },
  { code: "en", label: "EN" },
] as const;

export type LanguageCode = (typeof LANGUAGES)[number]["code"];

export const LANGUAGE_SWITCH_CLASS =
  "lang-switch min-h-11 min-w-11 cursor-pointer rounded-sm border border-edge-2 bg-crypt-2 " +
  "px-2 text-[10px] uppercase tracking-[.12em] text-muted";
