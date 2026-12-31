// Partitura's dictionary reads the production catalog and support model. The
// roster and filters never copy role data or support verdicts.
import { isSupportedRole } from "../../../../core/model/rules.ts";
import {
  FABLED_CHARACTERS,
  CAROUSEL_ROLE_IDS,
  SUPPORTED_ROLE_IDS,
} from "../../../../core/model/role-ids.ts";
import { roleSupport } from "../../../../core/model/support.ts";
import type { Role } from "../../../../core/model/types.ts";
import { AL_VS_AL_ROSTER } from "../../../screens/reference/presentation.ts";

export type ReferenceSupport =
  | "verified"
  | "requires-storyteller-choice"
  | "unsupported"
  | "manual";

export const REFERENCE_TEAM_FILTERS = [
  "all",
  "townsfolk",
  "outsider",
  "minion",
  "demon",
  "traveller",
  "fabled",
] as const;

export const REFERENCE_SUPPORT_FILTERS = [
  "all",
  "verified",
  "requires-storyteller-choice",
  "manual",
] as const;

export interface ReferenceCardFilters {
  query: string;
  team: string;
  support: string;
  edition: string;
  lang: string;
  englishNames?: ReadonlyMap<string, string>;
}

export function isReferenceCatalogRole(role: Role): boolean {
  return isSupportedRole(role.id) || role.team === "traveller" || role.team === "fabled";
}

export function referenceSupport(role: Role): ReferenceSupport {
  if (role.team === "traveller") return "manual";

  if (role.team === "fabled" && !Object.hasOwn(FABLED_CHARACTERS, role.id)) return "manual";

  return roleSupport(role.id).level;
}

export function supportLabelKey(support: ReferenceSupport): string {
  switch (support) {
    case "verified":
      return "partitura.supportVerified";
    case "requires-storyteller-choice":
      return "partitura.supportStoryteller";
    case "unsupported":
      return "partitura.supportUnsupported";
    case "manual":
      return "partitura.supportManual";
  }
}

export function referenceRoster(roles: readonly Role[]): Role[] {
  const byId = new Map<string, Role>();

  for (const role of roles)
    if (isReferenceCatalogRole(role) && !byId.has(role.id)) byId.set(role.id, role);

  const ordered: Role[] = [];

  for (const id of [...SUPPORTED_ROLE_IDS, ...CAROUSEL_ROLE_IDS]) {
    const role = byId.get(id);

    if (role) {
      ordered.push(role);
      byId.delete(id);
    }
  }

  for (const role of byId.values()) ordered.push(role);

  return ordered;
}

function normalize(value: string | undefined, lang: string): string {
  return (value ?? "").toLocaleLowerCase(lang).replace(/ё/g, "е");
}

export function matchesReferenceCard(
  role: Role,
  query: string,
  lang: string,
  englishName?: string,
): boolean {
  const needle = normalize(query.trim(), lang);

  if (!needle) return true;

  return [role.name, role.id, role.ability, englishName].some((value) =>
    normalize(value, lang).includes(needle),
  );
}

export function filterReferenceCards(
  roles: readonly Role[],
  filters: ReferenceCardFilters,
): Role[] {
  return referenceRoster(roles).filter((role) => {
    if (filters.edition === "alvsal") {
      if (!AL_VS_AL_ROSTER.has(role.id)) return false;
    } else if (filters.edition !== "all" && role.edition !== filters.edition) {
      return false;
    }

    if (filters.team !== "all" && role.team !== filters.team) return false;

    if (filters.support !== "all" && referenceSupport(role) !== filters.support) return false;

    return matchesReferenceCard(
      role,
      filters.query,
      filters.lang,
      filters.englishNames?.get(role.id),
    );
  });
}
