import ru from "./locales/ru.ts";
import en from "./locales/en.ts";
import az from "./locales/az.ts";
import { isExternalRecord, isString } from "../../core/model/external.ts";

type Dict = Record<string, string>;

type LocaleCode = "ru" | "en" | "az";

const STRINGS: Record<LocaleCode, Dict> = { ru, en, az };

export function missingTranslations(): Record<string, string[]> {
  const keys = Object.keys(STRINGS.en);

  const entries: Array<[string, string[]]> = (["en", "ru", "az"] as const).map((code) => [
    code,
    keys.filter((key) => !STRINGS[code][key]),
  ]);

  return Object.fromEntries(entries);
}

export function translationProblems(): string[] {
  const parameters = (text: string) =>
    [...text.matchAll(/\{(\w+)\}/g)]
      .map((m) => m[1])
      .sort()
      .join(",");

  return Object.entries(STRINGS).flatMap(([code, dict]) =>
    Object.entries(en)
      .filter(([key, text]) => {
        const value = dict[key];

        return !value || parameters(value) !== parameters(text);
      })
      .map(([key]) => code + ":" + key),
  );
}

let uiLang = "ru";

export function setUiLang(code: string): void {
  uiLang = code === "ru" || code === "en" || code === "az" ? code : "ru";
}

export function getUiLang(): string {
  return uiLang;
}

export function t(key: string, vars?: ExternalRecord): string {
  const dict = uiLang === "en" ? STRINGS.en : uiLang === "az" ? STRINGS.az : STRINGS.ru;
  const template = dict[key] || STRINGS.en[key] || key;

  if (!vars) return template;

  return template.replace(/\{(\w+)\}/g, (token, name: string) =>
    Object.hasOwn(vars, name) ? String(vars[name]) : token,
  );
}

const TEAM_KEYS = {
  good: "good",
  evil: "evil",
  townsfolk: "townsfolk",
  outsider: "outsider",
  minion: "minion",
  demon: "demon",
  traveller: "traveller",
  fabled: "fabled",
} satisfies Record<string, string>;

type TeamKey = keyof typeof TEAM_KEYS;

const isTeamKey = (team: string): team is TeamKey => team in TEAM_KEYS;

export function teamText(team: string): string {
  return t(isTeamKey(team) ? TEAM_KEYS[team] : "team");
}

export function errorMessage(result: ExternalValue): string {
  if (isExternalRecord(result)) {
    const { errorCode, error } = result;

    if (isString(errorCode) && errorCode) return t(errorCode);

    if (isString(error) && error) return error;
  }

  return t("notAvailable");
}

// The import boundary returns plain diagnostic text, even for a failed replay.
// Keep the journal entry and specific cause, including unknown diagnostics.
export function importReason(
  message: string,
  translate: (key: string, vars?: Record<string, string>) => string,
): string {
  const replay = /^Запись журнала «(.+)» не воспроизводится: (.+)$/s.exec(message);

  if (replay) {
    const reason = replay[2]!;

    const key = Object.entries(ru).find(
      ([name, value]) => name.startsWith("error.") && value === reason,
    )?.[0];

    return translate("importReplay", { id: replay[1]!, reason: key ? translate(key) : reason });
  }

  const json = /^Файл не является JSON: (.+)$/s.exec(message);

  if (json) return translate("importJson", { detail: json[1]! });

  if (message === ru.importEmpty) return translate("importEmpty");

  if (message === en.importMismatch) return translate("importMismatch");

  if (message === en.importVersion) return translate("importVersion");

  if (message === en.importNomination) return translate("importNomination");

  return message;
}

export function roleCount(count?: number | string): string {
  const value = Math.max(0, Number(count) || 0);

  if (uiLang === "ru") {
    const mod10 = value % 10;
    const mod100 = value % 100;

    if (mod10 === 1 && mod100 !== 11) return "роль";

    if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "роли";

    return "ролей";
  }

  if (uiLang === "az") return "rol";

  return value === 1 ? "role" : "roles";
}
