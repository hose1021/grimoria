import type {
  Role,
  RoleId,
  Script,
  ScriptCharacter,
  ScriptCharacterTeam,
  ScriptEdition,
  Team,
} from "./types.js";
import { ALL_ROLES, BMR_ALL, SNV_ALL, isSupportedRole, roleLabel, roleTeam } from "./rules.ts";
import { KNOWN_CHARACTER_IDS } from "./known-characters.ts";
import { roleSupport } from "./support.ts";
import { isExternalRecord, isNumber, isObjectLike, isString } from "./external.ts";

const KNOWN_CHARACTER_SET = new Set(KNOWN_CHARACTER_IDS);

const record = (value: ExternalValue): ExternalRecord => (isExternalRecord(value) ? value : {});

export type ParseFailureCode = "unknown" | "unsupported" | "traveller" | "script";

export interface ParseFailure {
  ok: false;
  code: ParseFailureCode;
  error: string;
  /** Catalog key for the refusal; the screen resolves it in the active language. */
  errorKey?: string;
  /** Values for the key's placeholders. */
  errorVars?: Record<string, string>;
  unknown: RoleId[];
  knownUnsupported: RoleId[];
  travellers: RoleId[];
}

type ParseResult = { ok: true; script: Script; travellers: RoleId[] } | ParseFailure;

// Scenario (script) definitions and Blood on the Clocktower script import.
// Pure data and parsing: no DOM, no storage, no window access.

// Official scripts known to the picker. All three core scenarios have a rules
// implementation; Sects and Violets is host-adjudicated like Bad Moon Rising.
export interface BundledScript {
  readonly id: string;
  readonly name: string;
  readonly edition: ScriptEdition;
  readonly supported: boolean;
  readonly roleCount: number;
  readonly author?: string;
  /** Product maturity label shown in the picker; absent for a released scenario. */
  readonly status?: "alpha" | "beta";
}

export const OFFICIAL_SCRIPTS: readonly BundledScript[] = [
  {
    id: "tb",
    name: "Trouble Brewing",
    edition: "tb",
    supported: true,
    roleCount: ALL_ROLES.length,
  },
  {
    id: "bmr",
    name: "Bad Moon Rising",
    edition: "bmr",
    supported: true,
    roleCount: BMR_ALL.length,
  },
  {
    id: "snv",
    name: "Sects and Violets",
    edition: "snv",
    supported: true,
    roleCount: SNV_ALL.length,
  },
  {
    id: "alvsal",
    name: "AL VS AL 2.3",
    edition: "custom",
    supported: true,
    roleCount: 24,
    author: "Ekin",
  },
  {
    id: "chatastrophe",
    name: "Chatastrophe",
    edition: "custom",
    supported: true,
    roleCount: 12,
    author: "TieGuyTravis",
  },
  {
    id: "comradedemon",
    name: "Comrade Demon",
    edition: "custom",
    supported: true,
    roleCount: 13,
    author: "Zets",
  },
  {
    id: "catfishing",
    name: "Catfishing",
    edition: "custom",
    supported: true,
    roleCount: 25,
    author: "Emily",
  },
];

/** AL VS AL 2.3 by Ekin: the 24-role mixed script from the Ravenswood archive. */
export const AL_VS_AL_ROLES: readonly RoleId[] = [
  "librarian",
  "investigator",
  "chef",
  "empath",
  "dreamer",
  "savant",
  "seamstress",
  "sweetheart",
  "barber",
  "recluse",
  "drunk",
  "poisoner",
  "spy",
  "baron",
  "bountyhunter",
  "general",
  "balloonist",
  "alsaahir",
  "fisherman",
  "banshee",
  "plaguedoctor",
  "harpy",
  "marionette",
  "alhadikhia",
];

export function alVsAlScript(): Script {
  return {
    id: "alvsal",
    name: "AL VS AL 2.3",
    edition: "custom",
    source: "official",
    author: "Ekin",
    roles: AL_VS_AL_ROLES.slice(),
  };
}

/**
 * Chatastrophe by TieGuyTravis: a Teensyville community scenario. Every role
 * has an engine module; Fabled Sentinel stays outside the seat pool.
 */
export const CHATASTROPHE_ROLES: readonly RoleId[] = [
  "highpriestess",
  "savant",
  "artist",
  "fisherman",
  "juggler",
  "amnesiac",
  "lunatic",
  "drunk",
  "cerenovus",
  "goblin",
  "yaggababble",
  "lleech",
];

/** Comrade Demon by Zets: a Teensyville community scenario with Fabled data. */
export const CHATASTROPHE_FABLED: readonly RoleId[] = ["sentinel"];

export const COMRADE_DEMON_FABLED: readonly RoleId[] = ["sentinel", "revolutionary"];

export const COMRADE_DEMON_ROLES: readonly RoleId[] = [
  "noble",
  "investigator",
  "empath",
  "dreamer",
  "nightwatchman",
  "fisherman",
  "moonchild",
  "barber",
  "lunatic",
  "spy",
  "marionette",
  "pukka",
  "lilmonsta",
];

export function chatastropheScript(): Script {
  return {
    id: "chatastrophe",
    name: "Chatastrophe",
    edition: "custom",
    source: "official",
    author: "TieGuyTravis",
    roles: CHATASTROPHE_ROLES.slice(),
    fabled: CHATASTROPHE_FABLED.slice(),
  };
}

export function comradeDemonScript(): Script {
  return {
    id: "comradedemon",
    name: "Comrade Demon",
    edition: "custom",
    source: "official",
    author: "Zets",
    roles: COMRADE_DEMON_ROLES.slice(),
    fabled: COMRADE_DEMON_FABLED.slice(),
  };
}

/**
 * Catfishing v11.1.1 by Emily: the 25-role mixed script with its five
 * recommended Travellers from the botcscripts archive. Travellers never enter
 * the bag; the script keeps them as metadata.
 */
export const CATFISHING_ROLES: readonly RoleId[] = [
  "investigator",
  "chef",
  "grandmother",
  "balloonist",
  "dreamer",
  "fortuneteller",
  "snakecharmer",
  "gambler",
  "savant",
  "philosopher",
  "ravenkeeper",
  "amnesiac",
  "cannibal",
  "drunk",
  "recluse",
  "sweetheart",
  "mutant",
  "lunatic",
  "godfather",
  "cerenovus",
  "pithag",
  "widow",
  "imp",
  "vigormortis",
  "fanggu",
];

export const CATFISHING_TRAVELLERS: readonly RoleId[] = [
  "apprentice",
  "barista",
  "beggar",
  "bonecollector",
  "harlot",
];

export function catfishingScript(): Script {
  return {
    id: "catfishing",
    name: "Catfishing",
    edition: "custom",
    source: "official",
    author: "Emily",
    roles: CATFISHING_ROLES.slice(),
    travellers: CATFISHING_TRAVELLERS.slice(),
  };
}

export const SCRIPT_SOURCES = ["official", "file", "url", "clipboard", "text"];

export function troubleBrewingScript(): Script {
  return {
    id: "tb",
    name: "Trouble Brewing",
    edition: "tb",
    source: "official",
    roles: ALL_ROLES.slice(),
  };
}

export function badMoonRisingScript(): Script {
  return {
    id: "bmr",
    name: "Bad Moon Rising",
    edition: "bmr",
    source: "official",
    roles: BMR_ALL.slice(),
  };
}

export function sectsAndVioletsScript(): Script {
  return {
    id: "snv",
    name: "Sects and Violets",
    edition: "snv",
    source: "official",
    roles: SNV_ALL.slice(),
  };
}

function scriptIdFor(
  name: string,
  roles: RoleId[],
  characters: Record<RoleId, ScriptCharacter>,
): string {
  const definitions = Object.values(characters)
    .map((character) => character.id + ":" + character.name)
    .sort()
    .join(",");

  const text = name + "|" + roles.join(",") + "|" + definitions;
  let hash = 5381;

  for (let i = 0; i < text.length; i += 1) {
    hash = ((hash << 5) + hash + text.charCodeAt(i)) >>> 0;
  }

  return "custom-" + hash.toString(36);
}

function metaOf(value: ExternalValue): ExternalRecord {
  if (Array.isArray(value)) {
    const entry = value.find((item) => record(item).id === "_meta");

    return record(entry);
  }

  const holder = record(value);

  return record(holder._meta || holder.meta);
}

type ScriptEntry = { id: RoleId; definition: ExternalRecord | null };

function collectEntries(value: ExternalValue): ScriptEntry[] | null {
  if (Array.isArray(value)) {
    const entries: ScriptEntry[] = [];

    for (const item of value) {
      if (isString(item)) {
        if (item !== "_meta") entries.push({ id: item, definition: null });
      } else {
        const holder = record(item);
        const id = holder.id;

        if (isString(id) && id !== "_meta") {
          entries.push({ id, definition: holder });
        }
      }
    }

    return entries;
  }

  const holder = record(value);

  if (Array.isArray(holder.roles)) return collectEntries(holder.roles);

  if (Array.isArray(holder.script)) return collectEntries(holder.script);

  if (isString(holder.id) && holder.id !== "_meta") {
    return [{ id: holder.id, definition: holder }];
  }

  return null;
}

function scriptName(value: ExternalValue, meta: ExternalRecord, fallback: string): string {
  const holder = record(value);
  const candidates = [meta.name, holder.name, holder.title, fallback];

  const found = candidates.find((name): name is string => isString(name) && Boolean(name.trim()));

  return found ? found.trim().slice(0, 80) : "Свой сценарий";
}

function scriptAuthor(value: ExternalValue, meta: ExternalRecord): string {
  const holder = record(value);
  const candidates = [meta.author, holder.author];

  const found = candidates.find((name): name is string => isString(name) && Boolean(name.trim()));

  return found ? found.trim().slice(0, 80) : "";
}

const CHARACTER_TEAMS: readonly ScriptCharacterTeam[] = [
  "townsfolk",
  "outsider",
  "minion",
  "demon",
  "fabled",
];

const CHARACTER_TEAM_SET = new Set<string>(CHARACTER_TEAMS);

const isCharacterTeam = (value: ExternalValue): value is ScriptCharacterTeam =>
  isString(value) && CHARACTER_TEAM_SET.has(value);

function optionalNight(value: ExternalValue): number | null | undefined {
  return isNumber(value) && Number.isFinite(value) ? value : undefined;
}

function characterFromRole(role: Role): ScriptCharacter {
  const firstNight = optionalNight(role.firstNight);
  const otherNight = optionalNight(role.otherNight);

  // SAFETY: callers only pass catalog roles whose team is one of CHARACTER_TEAMS.
  const character: ScriptCharacter = {
    id: role.id,
    name: role.name,
    team: role.team as ScriptCharacterTeam,
    ability: isString(role.ability) ? role.ability : "",
  };

  if (firstNight !== undefined) character.firstNight = firstNight;

  if (otherNight !== undefined) character.otherNight = otherNight;

  return character;
}

function characterFromDefinition(
  id: RoleId,
  value: ExternalRecord,
): { ok: true; character: ScriptCharacter } | { ok: false } {
  const name = isString(value.name) ? value.name.trim() : "";
  const ability = isString(value.ability) ? value.ability.trim() : "";

  const team = isCharacterTeam(value.team) ? value.team : null;

  if (!name || !ability || !team) return { ok: false };

  const reminders = Array.isArray(value.reminders)
    ? value.reminders.filter((item): item is string => isString(item) && Boolean(item))
    : [];

  const firstNight = optionalNight(value.firstNight);
  const otherNight = optionalNight(value.otherNight);

  const character: ScriptCharacter = {
    id,
    name: name.slice(0, 80),
    team,
    ability: ability.slice(0, 400),
  };

  if (firstNight !== undefined) character.firstNight = firstNight;

  if (otherNight !== undefined) character.otherNight = otherNight;

  if (reminders.length) character.reminders = reminders;

  return { ok: true, character };
}

// Accepts the formats produced by the official script tool and common
// community archives: an array of role objects with an optional _meta entry,
// an array of role ids, or an object with `roles` and `_meta`. A role the
// catalog does not implement becomes a script character definition; an id the
// catalog does not know must carry its own name, team and ability.
export function parseScript(
  text: ExternalValue,
  catalog: Role[] = [],
  source: string = "file",
  fallbackName: string = "Свой сценарий",
): ParseResult {
  const unknown: RoleId[] = [];
  const knownUnsupported: RoleId[] = [];
  const travellers: RoleId[] = [];

  const fail = (
    code: ParseFailureCode,
    error: string,
    message?: { key: string; vars: Record<string, string> },
  ): ParseFailure => {
    const failure: ParseFailure = {
      ok: false,
      code,
      error,
      unknown,
      knownUnsupported,
      travellers,
    };

    if (message) {
      failure.errorKey = message.key;
      failure.errorVars = message.vars;
    }

    return failure;
  };

  let value: ExternalValue;

  if (isString(text)) {
    try {
      value = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch (error) {
      return fail(
        "script",
        "Не удалось прочитать JSON: " + (error instanceof Error ? error.message : String(error)),
      );
    }
  } else {
    value = text;
  }

  if (!isObjectLike(value)) {
    return fail("script", "Сценарий должен быть JSON-массивом ролей или объектом с полем roles.");
  }

  const entries = collectEntries(value);

  if (!entries || !entries.length) {
    return fail("script", "В сценарии не найдено ни одной роли.");
  }

  const meta = metaOf(value);
  const byId = new Map(catalog.map((role) => [role.id, role]));
  const characters: Record<RoleId, ScriptCharacter> = {};
  const roles: RoleId[] = [];
  const seen = new Set<RoleId>();

  for (const entry of entries) {
    if (seen.has(entry.id)) return fail("script", "Повторяющаяся роль: " + entry.id + ".");
    seen.add(entry.id);

    const catalogRole = byId.get(entry.id);

    if (catalogRole) {
      if (catalogRole.team === "traveller") {
        travellers.push(entry.id);
        continue;
      }

      if (catalogRole.team === "fabled") {
        characters[entry.id] = characterFromRole(catalogRole);
        continue;
      }

      if (isSupportedRole(entry.id)) {
        roles.push(entry.id);
        continue;
      }

      // An official character outside the implemented 72 stays data for the
      // host: the catalog supplies its name, team and ability.
      if (isCharacterTeam(catalogRole.team)) {
        characters[entry.id] = characterFromRole(catalogRole);
        roles.push(entry.id);
        continue;
      }

      knownUnsupported.push(entry.id);
      continue;
    }

    // The implemented 72 are known even when the locale catalog is absent.
    if (isSupportedRole(entry.id)) {
      roles.push(entry.id);
      continue;
    }

    const definition = entry.definition;

    if (!definition) {
      if (roleSupport(entry.id).status === "known-unsupported") knownUnsupported.push(entry.id);
      else unknown.push(entry.id);
      continue;
    }

    if (definition.team === "traveller") {
      travellers.push(entry.id);
      continue;
    }

    const parsed = characterFromDefinition(entry.id, definition);

    if (!parsed.ok) {
      unknown.push(entry.id);
      continue;
    }

    if (parsed.character.team === "fabled") {
      characters[entry.id] = parsed.character;
      continue;
    }

    characters[entry.id] = parsed.character;
    roles.push(entry.id);
  }

  const name = scriptName(value, meta, fallbackName);

  if (unknown.length) {
    return fail(
      "unknown",
      "Неизвестные или неполные роли: " +
        unknown.join(", ") +
        ". Для персонажа вне каталога нужны id, name, team и ability.",
    );
  }

  if (knownUnsupported.length) {
    const labels = knownUnsupported.map((id) => {
      const role = byId.get(id);

      return role && role.name ? role.name : id;
    });

    const names = labels.join(", ");

    return fail("unsupported", "Роли вне игровых команд не входят в сценарий: " + names + ".", {
      key: "scriptUnsupportedRoles",
      vars: { roles: names },
    });
  }

  if (roles.length < 5) {
    return fail("script", "В сценарии должно быть не меньше пяти ролей.");
  }

  const teamOf = (id: RoleId) => characters[id]?.team ?? roleTeam(id);

  for (const team of ["townsfolk", "minion", "demon"]) {
    if (!roles.some((id) => teamOf(id) === team)) {
      return fail("script", "В сценарии нет ни одной роли команды «" + teamLabel(team) + "».");
    }
  }

  const script: Script = {
    id: scriptIdFor(name, roles, characters),
    name,
    edition: "custom",
    source: SCRIPT_SOURCES.includes(source) ? source : "file",
    author: scriptAuthor(value, meta),
    roles,
  };

  if (Object.keys(characters).length) {
    script.characters = characters;
    script.manualOnly = true;
  }

  if (travellers.length) script.travellers = travellers;

  return { ok: true, script, travellers };
}

function teamLabel(team: string): string {
  return (
    {
      townsfolk: "Горожане",
      outsider: "Изгои",
      minion: "Приспешники",
      demon: "Демоны",
    }[team] || team
  );
}

/** Whether the script carries sandbox character definitions. */
export function scriptHasCharacters(script: Script | null | undefined): boolean {
  return Boolean(script && script.characters && Object.keys(script.characters).length);
}

export function scriptCharacter(
  script: Script | null | undefined,
  id: RoleId | null | undefined,
): ScriptCharacter | undefined {
  if (!script || !id) return undefined;

  return script.characters?.[id];
}

/** The team of a script role: its own definition first, then the catalog. */
export function scriptRoleTeam(script: Script | null | undefined, id: RoleId): Team | null {
  const character = scriptCharacter(script, id);

  if (character) return character.team;

  return roleTeam(id);
}

/** The display name of a script role: its own definition first, then the catalog. */
export function scriptRoleLabel(script: Script | null | undefined, id: RoleId): string {
  return scriptCharacter(script, id)?.name || roleLabel(id);
}

/** A script character as a catalog-shaped role for shared screens. */
export function scriptCharacterRole(
  script: Script | null | undefined,
  id: RoleId | null | undefined,
): Role | null {
  const character = scriptCharacter(script, id);

  if (!character) return null;
  const evil = character.team === "minion" || character.team === "demon";
  const suffix = character.team === "fabled" ? "" : evil ? "_e" : "_g";
  const official = KNOWN_CHARACTER_SET.has(character.id);

  const role: Role = {
    id: character.id,
    name: character.name,
    ability: character.ability,
    team: character.team,
    edition: "custom",
    firstNight: character.firstNight ?? null,
    otherNight: character.otherNight ?? null,
  };

  // A published character keeps its shipped token by the conventional name;
  // a homebrew character has no asset, so it must not request one.
  if (official) role.image = "assets/img/roles/" + character.id + suffix + ".webp";

  return role;
}
