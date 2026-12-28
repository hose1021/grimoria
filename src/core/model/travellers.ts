import type { RoleId } from "./types.ts";

// The official Traveller and Fabled ids from docs/official/roles.json.
// They stay outside the 92 implemented roles: this roster records them for the
// Storyteller and never claims an automated ability.
export const OFFICIAL_TRAVELLER_IDS: readonly RoleId[] = [
  "thief",
  "bureaucrat",
  "barista",
  "harlot",
  "butcher",
  "cacklejack",
  "gunslinger",
  "matron",
  "gangster",
  "bonecollector",
  "judge",
  "apprentice",
  "beggar",
  "deviant",
  "scapegoat",
  "gnome",
  "bishop",
  "voudon",
];

export const OFFICIAL_FABLED_IDS: readonly RoleId[] = [
  "angel",
  "buddhist",
  "deusexfiasco",
  "djinn",
  "doomsayer",
  "duchess",
  "ferryman",
  "fibbin",
  "fiddler",
  "hellslibrarian",
  "revolutionary",
  "sentinel",
  "spiritofivory",
  "toymaker",
];

const TRAVELLERS = new Set(OFFICIAL_TRAVELLER_IDS);
const FABLED = new Set(OFFICIAL_FABLED_IDS);

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/** Whether a character id belongs to the Traveller type. */
export function isTravellerRole(script: unknown, roleId: RoleId | null | undefined): boolean {
  if (!roleId) return false;
  if (TRAVELLERS.has(roleId)) return true;
  const source = record(script);
  return Boolean(source && Array.isArray(source.travellers) && source.travellers.includes(roleId));
}

/** Whether a character id belongs to the Fabled type. */
export function isFabledRole(script: unknown, roleId: RoleId | null | undefined): boolean {
  if (!roleId) return false;
  if (FABLED.has(roleId)) return true;
  const source = record(script);
  if (!source) return false;
  if (Array.isArray(source.fabled) && source.fabled.includes(roleId)) return true;
  const characters = record(source.characters);
  const character = characters ? record(characters[roleId]) : null;
  return character?.team === "fabled";
}
