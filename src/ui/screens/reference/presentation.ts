// Pure reference presentation data shared by the classic and Partitura views,
// so both read the same roster rules, scenario labels and dataset contract.
import type { ReferenceTarget } from "../../../application/reference/role-facts.ts";
import { alVsAlScript } from "../../../core/model/scripts.ts";
import type { Role } from "../../../core/model/types.ts";
import { matchesReference } from "./filter.ts";

export const REFERENCE_EDITIONS = ["tb", "bmr", "snv", "alvsal"] as const;

export const REFERENCE_FILTERS = ["all", ...REFERENCE_EDITIONS] as const;

export type ReferenceEdition = (typeof REFERENCE_EDITIONS)[number];

export interface ReferenceGroup {
  key: ReferenceEdition;
  roles: Role[];
}

export const REFERENCE_SCENARIO_KEYS = {
  tb: "sheetScenarioTb",
  bmr: "sheetScenarioBmr",
  snv: "sheetScenarioSnv",
} as const;

export type ReferenceScenarioKey = keyof typeof REFERENCE_SCENARIO_KEYS;

// AL VS AL is a script, not an edition: its roster, title and author come
// from the bundled script data and its characters are labelled with its title.
export const AL_VS_AL = alVsAlScript();
export const AL_VS_AL_ROSTER: ReadonlySet<string> = new Set(AL_VS_AL.roles);

export function isReferenceScenarioKey(id: string): id is ReferenceScenarioKey {
  return id in REFERENCE_SCENARIO_KEYS;
}

const TARGET_KEYS: Record<Exclude<ReferenceTarget, "any">, string> = {
  none: "referenceNoTarget",
  "one-any": "referenceAnyPlayer",
  "one-other": "referenceOneOther",
  two: "referenceTwoPlayers",
  po: "referenceOneOrNobody",
};

export function targetKey(target: ReferenceTarget | null | undefined): string {
  if (target === "any") return "referenceAnyPlayers";

  return TARGET_KEYS[target ?? "none"];
}

export function usesKey(ability: string): string {
  if (/once per game/i.test(ability)) return "referenceOncePerGame";

  if (/you start knowing/i.test(ability)) return "referenceAtStart";

  if (/each day/i.test(ability)) return "referenceEachDay";

  if (/each night/i.test(ability)) return "referenceEachNight";

  if (/the first time/i.test(ability)) return "referenceFirstTime";

  return "referencePassive";
}

export function tokenText(tokens: readonly string[]): string {
  if (tokens.length === 0) return "—";
  const counts = new Map<string, number>();

  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);

  return [...counts].map(([token, count]) => (count > 1 ? `${token} ×${count}` : token)).join(", ");
}

// The reference index covers the three printed editions plus the bundled
// carousel roster; Travellers stay on the role sheet.
export function referenceRoleList(roles: readonly Role[]): Role[] {
  return roles.filter(
    (role) =>
      role.team !== "traveller" &&
      (role.edition === "tb" ||
        role.edition === "bmr" ||
        role.edition === "snv" ||
        AL_VS_AL_ROSTER.has(role.id)),
  );
}

export function filterReferenceRoles(
  roles: readonly Role[],
  query: string,
  edition: string,
  lang: string,
): Role[] {
  return referenceRoleList(roles).filter(
    (role) =>
      (edition !== "alvsal" || AL_VS_AL_ROSTER.has(role.id)) &&
      matchesReference(role, query, edition === "alvsal" ? "all" : edition, lang),
  );
}

// "All" shows each character once, so its script group holds the carousel
// characters only; the script tab shows the whole roster alone.
export function groupReferenceRoles(
  roles: readonly Role[],
  edition: string,
  lang: string,
): ReferenceGroup[] {
  return REFERENCE_EDITIONS.map((key) => {
    const inGroup = (role: Role): boolean => {
      if (edition === "alvsal") return key === "alvsal" && AL_VS_AL_ROSTER.has(role.id);

      return key === "alvsal" ? role.edition === "carousel" : role.edition === key;
    };

    return {
      key,
      roles: roles.filter(inGroup).sort((left, right) => left.name.localeCompare(right.name, lang)),
    };
  });
}

export function referenceEditionLabel(key: ReferenceEdition, t: (key: string) => string): string {
  return key === "alvsal"
    ? AL_VS_AL.name
    : t(isReferenceScenarioKey(key) ? REFERENCE_SCENARIO_KEYS[key] : "sheetScenarioAll");
}

export function referenceRoleEditionLabel(
  role: Pick<Role, "edition" | "id">,
  t: (key: string) => string,
): string {
  if (role.edition === "carousel" && AL_VS_AL_ROSTER.has(role.id)) return AL_VS_AL.name;

  return t(
    isReferenceScenarioKey(role.edition)
      ? REFERENCE_SCENARIO_KEYS[role.edition]
      : "sheetScenarioAll",
  );
}
