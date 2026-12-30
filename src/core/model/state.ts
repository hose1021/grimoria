import type {
  Alignment,
  Death,
  GameJournal,
  GameState,
  LogEntry,
  Player,
  RoleId,
  Script,
} from "./types.js";

// Game state schema v4. Pure functions: no DOM, no localStorage.
import {
  ALL_ROLES,
  BMR_ALL,
  SNV_ALL,
  SUPPORTED_ROLES,
  isMixedEdition,
  isSupportedRole,
  isTbRole,
  roleTeam,
} from "./rules.ts";
import {
  AL_VS_AL_ROLES,
  CATFISHING_ROLES,
  CHATASTROPHE_ROLES,
  COMRADE_DEMON_ROLES,
  troubleBrewingScript,
} from "./scripts.ts";
import { scriptRunsAutomatically } from "./script-definition.ts";
import {
  decodeRevolutionaryRegistration,
  validRevolutionaryPair,
  hasRevolutionary,
} from "./revolutionary.ts";
import { isFabledRole, isTravellerRole } from "./travellers.ts";
import { effectGraph } from "./effect-graph.ts";
import type { ClockPort } from "./ports.ts";
import { systemPorts } from "./ports.ts";
import { cloneValidated, legacyArray, legacyRecord, validatedFromUnknown } from "./validated.ts";

// Saved data is an untyped external boundary; every read is validated here.
const object = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === "object" && !Array.isArray(v);
const isString = (v: unknown): v is string => typeof v === "string";
const isInt = (v: unknown): v is number => Number.isInteger(v);
const PHASES: readonly string[] = ["setup", "deal", "seat", "night", "day", "over"];
// A `DeadAt` cycle marker: an effect interval needs a phase and a number.
const isCycle = (v: unknown): boolean =>
  object(v) && isString(v.phase) && PHASES.includes(v.phase) && isInt(v.number);

/** A persisted tally must be representable on its roster, not recalculated
 * from today's living count. Banshee may contribute a second vote. Keep this
 * guard usable by the console as defence against malformed data at rendering. */
export function savedNominationTally(
  value: unknown,
  rosterSize: number,
): { count: number; threshold: number } | null {
  // The bag is capped at fifteen, but the table may contain additional
  // Traveller seats. Bound an external length by the maximum JS array length,
  // not the number of initial non-Traveller players.
  if (!object(value) || !isInt(rosterSize) || rosterSize < 0 || rosterSize > 0xffffffff)
    return null;
  const { count, threshold } = value;
  return isInt(threshold) &&
    threshold >= 0 &&
    threshold <= Math.ceil(rosterSize / 2) &&
    isInt(count) &&
    count >= 0 &&
    count <= rosterSize + 1
    ? { count, threshold }
    : null;
}

export const SCHEMA_VERSION = 4;
export const STORAGE_KEY = "pg.game.v4";
export const LEGACY_KEY = "pg.game.v3";
export const LEGACY_V2_KEY = "pg.game.v2";

export function nowIso(ports: ClockPort = systemPorts) {
  return ports.clock.now();
}

export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value));
}

export function emptyPlayer(id: string | number, index: number): Player {
  return {
    id: String(id),
    seat: Number(index) + 1,
    name: "",
    roleId: null,
    shownRoleId: null,
    team: null,
    alive: true,
    claimed: false,
    reminders: [],
    used: {},
    voteToken: true,
    butlerMasterId: null,
    changedFrom: null,
    deadAt: null,
    notes: "",
  };
}

export function emptyLog(): LogEntry[] {
  return [];
}

export function emptyJournal(): GameJournal {
  return { base: null, entries: [] };
}

/**
 * Defines an own data property. A plain assignment to `__proto__` would change
 * the object's prototype instead of storing the key, so every copied state key
 * uses this path.
 */
export function setOwnProperty(target: object, key: string, value: unknown): void {
  Object.defineProperty(target, key, {
    value,
    writable: true,
    enumerable: true,
    configurable: true,
  });
}

/** Copies every own enumerable key as own data, including `__proto__`. */
export function copyOwnProperties(target: object, source: object): void {
  for (const key of Object.keys(source)) {
    setOwnProperty(target, key, Reflect.get(source, key));
  }
}

/**
 * Puts `journal` right after `applied`, the position `createGame` declares, so
 * a state built by a migration or an import serialises with the same key order
 * as a fresh game.
 */
export function placeJournal(state: GameState, journal: GameJournal): void {
  const values = Object.entries(state).filter(([key]) => key !== "journal");
  for (const key of Object.keys(state)) Reflect.deleteProperty(state, key);
  let placed = false;
  for (const [key, value] of values) {
    setOwnProperty(state, key, value);
    if (key === "applied") {
      setOwnProperty(state, "journal", journal);
      placed = true;
    }
  }
  if (!placed) setOwnProperty(state, "journal", journal);
}

export function createGame(count: number = 8, ports: ClockPort = systemPorts): GameState {
  const size = Math.max(5, Math.min(15, Number(count) || 8));
  const players: Record<string, Player> = {};
  const order = [];
  for (let i = 0; i < size; i += 1) {
    const id = String(i + 1);
    order.push(id);
    players[id] = emptyPlayer(id, i);
  }
  return {
    v: SCHEMA_VERSION,
    scriptId: "tb",
    script: troubleBrewingScript(),
    createdAt: nowIso(ports),
    updatedAt: nowIso(ports),
    phase: "setup",
    setup: {
      count: size,
      roles: [],
      bluffs: [],
      drunkShownId: null,
      lunaticShownId: null,
      lunaticShownExplicit: false,
      lunaticBluffs: [],
      godfatherOutsider: 1,
      grandmotherId: null,
      evilTwinGoodId: null,
      evilTwinGoodPlayerId: null,
      evilTwinPlayerId: null,
      herringId: null,
      info: {
        washerwoman: null,
        librarian: null,
        investigator: null,
      },
      ready: false,
    },
    order,
    players,
    bluffs: [],
    herringId: null,
    gossip: null,
    juggler: null,
    jugglers: {},
    artist: null,
    savant: null,
    abnormal: [],
    lastDay: null,
    mastermind: null,
    fangguJumped: false,
    night: {
      number: 0,
      queue: [],
      currentIndex: 0,
      demonChanged: false,
    },
    day: {
      number: 0,
      morning: [],
      nominations: [],
      activeNominationId: null,
      execution: null,
      ended: false,
      open: false,
    },
    deaths: [],
    executions: [],
    effects: [],
    corrections: [],
    log: emptyLog(),
    notes: "",
    winner: null,
    reviewOpen: false,
    publicRevealed: false,
    applied: {},
    journal: emptyJournal(),
    storageError: null,
    migratedFrom: null,
  };
}

export function setRoster(state: GameState, count: number): GameState {
  const size = Math.max(5, Math.min(15, Number(count) || 8));
  const kept: Record<string, Player> = {};
  const order = [];
  for (let i = 0; i < size; i += 1) {
    const id = String(i + 1);
    order.push(id);
    kept[id] = emptyPlayer(id, i);
  }
  state.players = kept;
  state.order = order;
  state.setup.count = size;
  state.setup.roles = [];
  state.setup.bluffs = [];
  state.setup.drunkShownId = null;
  state.setup.lunaticShownId = null;
  // Omitted metadata identifies a legacy journal: adding keys during replay
  // would change both its sticky mask and the seed of later random deals.
  if (state.setup.lunaticShownExplicit !== undefined) state.setup.lunaticShownExplicit = false;
  if (state.setup.lunaticBluffs !== undefined) state.setup.lunaticBluffs = [];
  state.setup.godfatherOutsider = 1;
  delete state.setup.balloonistOutsider;
  delete state.setup.revolutionary;
  delete state.setup.revolutionaryManual;
  state.setup.grandmotherId = null;
  delete state.setup.bountyHunterEvilId;
  delete state.setup.marionetteShownId;
  state.setup.evilTwinGoodId = null;
  state.setup.evilTwinGoodPlayerId = null;
  state.setup.evilTwinPlayerId = null;
  state.setup.herringId = null;
  state.setup.info = { washerwoman: null, librarian: null, investigator: null };
  state.bluffs = [];
  state.herringId = null;
  for (const player of Object.values(state.players)) {
    player.roleId = null;
    player.shownRoleId = null;
    player.team = null;
    player.alive = true;
    player.claimed = false;
    player.reminders = [];
    player.used = {};
    player.voteToken = true;
    player.butlerMasterId = null;
    player.changedFrom = null;
    player.deadAt = null;
  }
  state.phase = "setup";
  state.winner = null;
  state.reviewOpen = false;
  state.deaths = [];
  state.executions = [];
  state.effects = [];
  state.corrections = [];
  state.log = [];
  state.notes = "";
  state.applied = {};
  state.gossip = null;
  state.juggler = null;
  state.artist = null;
  state.savant = null;
  state.abnormal = [];
  state.lastDay = null;
  state.mastermind = null;
  state.fangguJumped = false;
  state.day = {
    number: 0,
    morning: [],
    nominations: [],
    activeNominationId: null,
    execution: null,
    ended: false,
    open: false,
  };
  state.night = { number: 0, queue: [], currentIndex: 0, demonChanged: false };
  return state;
}

export function playerById(state: GameState, id: string): Player | null {
  return (state.players && state.players[id]) || null;
}

export function orderedPlayers(state: GameState): Player[] {
  return (state.order || []).map((id) => playerById(state, id)).filter((p) => p !== null);
}

export function livingPlayers(state: GameState): Player[] {
  return orderedPlayers(state).filter((p) => p.alive);
}

/** Whether this seat holds a Traveller character; alignments and teams differ. */
export function isTravellerPlayer(
  state: GameState,
  player: Pick<Player, "roleId"> | null | undefined,
): boolean {
  return Boolean(player && isTravellerRole(state.script, player.roleId));
}

/** A player another ability sees as alive; a registered-dead Zombuul is not. */
export function registersAlive(player: Player | null | undefined): boolean {
  return Boolean(player && player.alive && !player.registeredDead);
}

/**
 * The character tokens a team holds in play, in seat order and without
 * repeats. The Godfather's note and its reveal card read this one function, so
 * the two cannot list different characters (Godfather r3279).
 */
export function characterTokensOf(state: GameState, team: string, includeDead: boolean): RoleId[] {
  const out: RoleId[] = [];
  for (const player of includeDead ? orderedPlayers(state) : livingPlayers(state)) {
    const roleId = player.roleId;
    if (!roleId || roleTeam(roleId) !== team || out.includes(roleId)) continue;
    out.push(roleId);
  }
  return out;
}

/** The last execution death of one day, or null when nobody was executed. */
export function executionDeathForDay(state: GameState, dayNumber: number): Death | null {
  const deaths = state.deaths.filter(
    (death) => death.cause === "execution" && death.phase === "day" && death.number === dayNumber,
  );
  return deaths.length ? deaths[deaths.length - 1]! : null;
}

export function livingIds(state: GameState): string[] {
  return livingPlayers(state).map((p) => p.id);
}

export function seatOf(state: GameState, id: string): number {
  const at = (state.order || []).indexOf(String(id));
  return at === -1 ? 0 : at + 1;
}

export function seatName(state: GameState, id: string): string {
  const p = playerById(state, id);
  return p ? p.name : "—";
}

export function realTeamOf(player: Player | null | undefined): Alignment | null {
  if (!player) return null;
  if (player.team) return player.team;
  const team = roleTeam(player.roleId || "");
  return team === "minion" || team === "demon" ? "evil" : team ? "good" : null;
}

export function effectiveRoleId(player: Player | null | undefined): RoleId | null {
  if (!player) return null;
  if (player.roleId === "drunk" || player.roleId === "marionette") return player.shownRoleId;
  return player.roleId;
}

/**
 * True when the player may use this ability: their effective character, or a
 * good character the Philosopher borrowed (Philosopher r3351). The caller
 * still owns the alive check and any impairment decision.
 */
export function cannibalAbilityOf(player: Player | null | undefined): RoleId | null {
  if (!player || player.roleId !== "cannibal") return null;
  const ability = player.used?.cannibalAbility;
  return typeof ability === "string" ? ability : null;
}

export function hasAbility(player: Player | null | undefined, roleId: RoleId): boolean {
  if (!player) return false;
  if (effectiveRoleId(player) === roleId) return true;
  if (player.used?.philosopherAbility === roleId) return true;
  return cannibalAbilityOf(player) === roleId;
}

/**
 * True when the ability really works for this player: their printed character
 * or a good character the Philosopher borrowed. A drunk's shown character does
 * not qualify, because the Drunk's ability does nothing (Drunk r3271). Use this
 * for a hidden consequence the Storyteller records, not for a public attempt.
 */
export function hasTrueAbility(player: Player | null | undefined, roleId: RoleId): boolean {
  if (!player) return false;
  return (
    player.roleId === roleId ||
    player.used?.philosopherAbility === roleId ||
    cannibalAbilityOf(player) === roleId
  );
}

export function publicGameView(state: GameState) {
  const living = livingPlayers(state).filter((player) => !player.registeredDead).length;
  const announced = (state.day && state.day.morning ? state.day.morning : []).map(
    (death) => death.playerId,
  );
  const registered = orderedPlayers(state)
    .filter((player) => player.registeredDead)
    .map((player) => player.id);
  // An execution is public: the town saw it, so the public page names the
  // player once the death is real (a prevented execution kills nobody).
  const execution =
    state.day && state.day.execution && state.day.execution.deathId
      ? [state.day.execution.playerId]
      : [];
  const deathNames = [...new Set([...announced, ...execution, ...registered])]
    .map((id) => seatName(state, id))
    .filter(Boolean);
  return {
    phase: state.phase,
    day: state.day ? state.day.number : 0,
    night: state.night ? state.night.number : 0,
    living,
    total: (state.order || []).length,
    deaths: deathNames,
    winner: state.winner ? { team: state.winner.team, reason: state.winner.reason } : null,
  };
}

// ---------------------------------------------------------------------------
// Migration and validation

// Legacy saves are an untyped external boundary; the migration normalizes them.
export function migrateV2(old: Record<string, unknown>, ports: ClockPort = systemPorts): GameState {
  const oldPlayers = object(old.players) ? old.players : {};
  const count =
    Array.isArray(old.order) && old.order.length
      ? old.order.length
      : Object.keys(oldPlayers).length || 8;
  const state = createGame(count, ports);
  state.migratedFrom = "v2";
  state.createdAt = typeof old.updatedAt === "string" ? old.updatedAt : state.createdAt;
  state.notes = typeof old.notes === "string" ? old.notes : "";
  state.order = Array.isArray(old.order) && old.order.length ? old.order.map(String) : state.order;
  if (state.order.length !== count) {
    state.order = state.order.slice(0, count);
    while (state.order.length < count) state.order.push(String(state.order.length + 1));
  }

  for (const id of state.order) {
    const raw = object(oldPlayers[id]) ? oldPlayers[id] : {};
    const base = state.players[id] || emptyPlayer(id, Number(id) - 1);
    const roleId = typeof raw.roleId === "string" && isTbRole(raw.roleId) ? raw.roleId : null;
    const shownRoleId =
      typeof raw.shownRoleId === "string" && isTbRole(raw.shownRoleId) ? raw.shownRoleId : roleId;
    const alive = raw.alive !== false;
    state.players[id] = {
      ...base,
      id,
      seat: Number(id),
      name: String(raw.name || "").trim(),
      roleId,
      shownRoleId,
      team: roleId
        ? roleTeam(roleId) === "minion" || roleTeam(roleId) === "demon"
          ? "evil"
          : "good"
        : null,
      alive,
      claimed: Boolean(raw.claimed),
      reminders: Array.isArray(raw.reminders) ? raw.reminders.filter(isString) : [],
      used: {},
      voteToken: true,
      deadAt: alive ? null : { phase: "night", number: Number(old.night) || 1, cause: "legacy" },
    };
    if (!alive) {
      state.deaths.push({
        id: "legacy-" + id,
        playerId: id,
        roleId,
        cause: "legacy",
        phase: "night",
        number: Number(old.night) || 1,
        at: state.createdAt,
        impaired: false,
        livingBefore: count,
      });
    }
  }

  const roles: RoleId[] = [];
  for (const p of orderedPlayers(state)) {
    if (p.roleId && !roles.includes(p.roleId)) roles.push(p.roleId);
  }
  state.setup.count = count;
  state.setup.roles = roles;
  state.setup.bluffs = (Array.isArray(old.bluffs) ? old.bluffs.filter(Boolean) : []) as RoleId[];
  state.setup.drunkShownId =
    (orderedPlayers(state).find((p) => p.roleId === "drunk") || { shownRoleId: null })
      .shownRoleId || null;
  state.bluffs = state.setup.bluffs.slice();
  state.night.number = Number(old.night) || 1;
  state.day.number = Math.max(1, state.night.number);
  state.phase = roles.length ? "night" : "setup";
  state.log = Array.isArray(old.log) ? legacyArray<LogEntry>(old.log.filter(object)) : [];
  state.night.queue = (Array.isArray(old.nightOrder) ? old.nightOrder : []).map((value, i) => {
    // A v2 save with a null step is malformed; reject it instead of inventing a step.
    if (!object(value)) throw new Error("Invalid legacy night step.");
    const row = value;
    return {
      key: "legacy-" + i,
      kind: "legacy",
      roleId: typeof row.roleId === "string" ? (row.roleId as RoleId) : null,
      actorId: null,
      title: String(row.role || row.roleId || "Шаг"),
      instruction: typeof row.step === "string" ? row.step : "",
      done: Boolean(row.done),
      legacy: true,
    };
  });
  state.setup.ready = roles.length === count;
  // The saved order is authoritative; validateState requires `seat` to mirror it.
  state.order.forEach((id, index) => {
    const player = state.players[id];
    if (player) player.seat = index + 1;
  });
  return state;
}

// Legacy saves are an untyped external boundary; the migration normalizes them.
export function migrateV3(old: Record<string, unknown>): GameState {
  const state = clone(legacyRecord(old));
  state.v = SCHEMA_VERSION;
  state.scriptId = "tb";
  state.script = troubleBrewingScript();
  state.migratedFrom = "v3";
  if (!state.journal) state.journal = emptyJournal();
  placeJournal(state, state.journal);
  // The v3 seat screen saved a reordered `order`; validateState requires each
  // `seat` to match its position, so renumber before the caller validates.
  const players = object(state.players) ? state.players : null;
  if (players) {
    (Array.isArray(state.order) ? state.order : []).forEach((id, index) => {
      const player = players[String(id)];
      if (object(player)) player.seat = index + 1;
    });
  }
  return state;
}

// Recover drafts and mixed pools produced before the manual-only flag and the
// custom- ID prefix existed. The caller validates the normalized state.
function scriptOf(value: Record<string, unknown>, roles: RoleId[]): Script | null {
  const edition = value.edition;
  if (
    typeof value.id !== "string" ||
    typeof value.name !== "string" ||
    (edition !== "tb" && edition !== "bmr" && edition !== "snv" && edition !== "custom")
  ) {
    return null;
  }
  return {
    id: value.id,
    name: value.name,
    edition,
    roles,
    ...(typeof value.source === "string" ? { source: value.source } : {}),
    ...(typeof value.author === "string" ? { author: value.author } : {}),
  };
}

function normalizeOwnScriptState(value: unknown): unknown {
  if (!object(value)) return value;
  const script = value.script;
  if (!object(script)) return value;
  const roles = Array.isArray(script.roles) ? (script.roles.filter(isString) as RoleId[]) : [];
  const hasCharacters = object(script.characters) && Object.keys(script.characters).length > 0;
  if (script.manualOnly === true && !isMixedEdition(roles) && !hasCharacters)
    script.manualOnly = false;
  if (script.edition !== "custom") return value;
  if (script.id === "custom") {
    script.id = "custom-draft";
    value.scriptId = "custom-draft";
  }
  if (hasCharacters) script.manualOnly = true;
  if (script.manualOnly === undefined && isMixedEdition(roles)) {
    // A certified mixed script runs automatically; an uncertified one keeps the
    // explicit manual fallback.
    const candidate = scriptOf(script, roles);
    if (!candidate || !scriptRunsAutomatically(candidate)) script.manualOnly = true;
  }
  return value;
}

export function normalizeScriptState(value: unknown): unknown {
  const normalized = normalizeOwnScriptState(value);
  if (object(normalized) && object(normalized.journal) && object(normalized.journal.base))
    normalizeOwnScriptState(normalized.journal.base);
  return normalized;
}

// Check the external shape before running algorithms that require a game state.
function validateStateStructure(value: unknown): string[] {
  const errors: string[] = [];
  const check = (ok: boolean, message: string) => {
    if (!ok) errors.push(message);
  };
  if (!object(value)) return ["Invalid game object."];
  check(value.v === SCHEMA_VERSION, "Unsupported schema version.");
  check(isString(value.phase) && PHASES.includes(value.phase), "Invalid phase.");
  const script = object(value.script) ? value.script : null;
  const scriptRoles = script && Array.isArray(script.roles) ? (script.roles as RoleId[]) : [];
  const characters =
    script && object(script.characters) ? (script.characters as Record<string, unknown>) : {};
  const hasCharacter = (id: unknown): boolean => typeof id === "string" && object(characters[id]);
  check(script !== null, "Missing script.");
  if (script) {
    check(typeof script.id === "string" && script.id.length > 0, "Invalid script ID.");
    check(value.scriptId === script.id, "Script mismatch.");
    check(typeof script.name === "string" && script.name.trim().length > 0, "Invalid script name.");
    check(
      isString(script.edition) && ["tb", "bmr", "snv", "custom"].includes(script.edition),
      "Invalid script edition.",
    );
    check(
      script.source === undefined || typeof script.source === "string",
      "Invalid script source.",
    );
    check(
      script.author === undefined || typeof script.author === "string",
      "Invalid script author.",
    );
    check(
      script.manualOnly === undefined || typeof script.manualOnly === "boolean",
      "Invalid manual-only flag.",
    );
    check(
      script.travellers === undefined ||
        (Array.isArray(script.travellers) &&
          script.travellers.every((id: unknown) => typeof id === "string")),
      "Invalid script travellers.",
    );
    check(
      script.fabled === undefined ||
        (Array.isArray(script.fabled) &&
          script.fabled.every((id: unknown) => typeof id === "string" && id.length > 0)),
      "Invalid script fabled characters.",
    );
    for (const [id, entry] of Object.entries(characters)) {
      const character = object(entry) ? entry : null;
      check(character !== null, "Invalid script character: " + id);
      if (!character) continue;
      check(
        character.id === undefined || character.id === id,
        "Invalid script character ID: " + id,
      );
      check(
        typeof character.name === "string" && character.name.trim().length > 0,
        "Invalid script character name: " + id,
      );
      check(
        typeof character.ability === "string" && character.ability.trim().length > 0,
        "Invalid script character ability: " + id,
      );
      check(
        isString(character.team) &&
          ["townsfolk", "outsider", "minion", "demon", "fabled"].includes(character.team),
        "Invalid script character team: " + id,
      );
      check(
        character.firstNight === undefined ||
          character.firstNight === null ||
          typeof character.firstNight === "number",
        "Invalid script character night order: " + id,
      );
      check(
        character.otherNight === undefined ||
          character.otherNight === null ||
          typeof character.otherNight === "number",
        "Invalid script character night order: " + id,
      );
      check(
        character.reminders === undefined ||
          (Array.isArray(character.reminders) &&
            character.reminders.every((item: unknown) => typeof item === "string")),
        "Invalid script character reminders: " + id,
      );
    }
    check(scriptRoles.length >= 5 || value.phase === "setup", "Invalid script roster.");
    check(scriptRoles.length <= SUPPORTED_ROLES.length, "Invalid script roster.");
    check(new Set(scriptRoles).size === scriptRoles.length, "Duplicate script roles.");
    for (const roleId of scriptRoles) {
      const entry = characters[roleId];
      const character =
        hasCharacter(roleId) && object(entry) ? (entry as Record<string, unknown>) : null;
      check(
        isSupportedRole(roleId) || (character !== null && character.team !== "fabled"),
        "Unsupported script role: " + roleId,
      );
    }
    for (const id of Object.keys(characters))
      check(!isSupportedRole(id), "Script character overrides an implemented role: " + id);
    check(
      !(
        script.id === "tb" ||
        script.id === "bmr" ||
        script.id === "snv" ||
        script.id === "alvsal" ||
        script.id === "chatastrophe" ||
        script.id === "comradedemon" ||
        script.id === "catfishing"
      ) || Object.keys(characters).length === 0,
      "Official scripts cannot carry character definitions.",
    );
    if (script.id === "tb") {
      check(script.edition === "tb", "Invalid Trouble Brewing edition.");
      check(
        scriptRoles.length === ALL_ROLES.length &&
          ALL_ROLES.every((id) => scriptRoles.includes(id)),
        "Invalid Trouble Brewing roster.",
      );
    } else if (script.id === "bmr") {
      check(script.edition === "bmr", "Invalid Bad Moon Rising edition.");
      check(
        scriptRoles.length === BMR_ALL.length && BMR_ALL.every((id) => scriptRoles.includes(id)),
        "Invalid Bad Moon Rising roster.",
      );
    } else if (script.id === "snv") {
      check(script.edition === "snv", "Invalid Sects and Violets edition.");
      check(
        scriptRoles.length === SNV_ALL.length && SNV_ALL.every((id) => scriptRoles.includes(id)),
        "Invalid Sects and Violets roster.",
      );
    } else if (script.id === "alvsal") {
      check(script.edition === "custom", "Invalid Al vs Al edition.");
      check(
        scriptRoles.length === AL_VS_AL_ROLES.length &&
          AL_VS_AL_ROLES.every((id) => scriptRoles.includes(id)),
        "Invalid Al vs Al roster.",
      );
    } else if (script.id === "chatastrophe") {
      check(script.edition === "custom", "Invalid Chatastrophe edition.");
      check(
        scriptRoles.length === CHATASTROPHE_ROLES.length &&
          CHATASTROPHE_ROLES.every((id) => scriptRoles.includes(id)),
        "Invalid Chatastrophe roster.",
      );
    } else if (script.id === "comradedemon") {
      check(script.edition === "custom", "Invalid Comrade Demon edition.");
      check(
        scriptRoles.length === COMRADE_DEMON_ROLES.length &&
          COMRADE_DEMON_ROLES.every((id) => scriptRoles.includes(id)),
        "Invalid Comrade Demon roster.",
      );
    } else if (script.id === "catfishing") {
      check(script.edition === "custom", "Invalid Catfishing edition.");
      check(
        scriptRoles.length === CATFISHING_ROLES.length &&
          CATFISHING_ROLES.every((id) => scriptRoles.includes(id)),
        "Invalid Catfishing roster.",
      );
    } else {
      check(
        isString(script.id) && (script.id === "custom" || script.id.startsWith("custom-")),
        "Invalid custom script ID.",
      );
      check(script.edition === "custom", "Invalid custom script edition.");
      const fromTb = scriptRoles.every((id) => ALL_ROLES.includes(id));
      const fromBmr = scriptRoles.every((id) => BMR_ALL.includes(id));
      const fromSnv = scriptRoles.every((id) => SNV_ALL.includes(id));
      const mixed = !(fromTb || fromBmr || fromSnv);
      const candidate = scriptOf(script, scriptRoles);
      check(
        !mixed ||
          script.manualOnly === true ||
          Object.keys(characters).length > 0 ||
          (candidate !== null && scriptRunsAutomatically(candidate)),
        "Mixed-edition scripts need a certified automatic compatibility or manual-only mode.",
      );
    }
    check(
      !script.manualOnly || isMixedEdition(scriptRoles) || Object.keys(characters).length > 0,
      "Manual-only mode requires a mixed-edition script or character definitions.",
    );
    check(
      Object.keys(characters).length === 0 || script.manualOnly === true,
      "Sandbox character definitions require manual-only mode.",
    );
  }
  const inScript = (id: unknown): boolean => typeof id === "string" && scriptRoles.includes(id);
  const players = object(value.players) ? value.players : {};
  const order = Array.isArray(value.order) ? value.order : [];
  const ref = (id: unknown): boolean => typeof id === "string" && Object.hasOwn(players, id);
  const validVoters = (ids: unknown): boolean =>
    Array.isArray(ids) && ids.every(ref) && new Set(ids).size === ids.length;
  function checkNominationRecords(nominations: unknown[]) {
    const ids = new Set<string>();
    for (const nomination of nominations) {
      if (
        !object(nomination) ||
        !ref(nomination.nominatorId) ||
        !ref(nomination.nomineeId) ||
        !isString(nomination.id) ||
        !nomination.id.trim() ||
        ids.has(nomination.id) ||
        !isString(nomination.at) ||
        typeof nomination.recorded !== "boolean" ||
        savedNominationTally(nomination, order.length) === null ||
        !validVoters(nomination.votes) ||
        (nomination.deadVoters !== undefined && !validVoters(nomination.deadVoters)) ||
        (nomination.demonVoters !== undefined && !validVoters(nomination.demonVoters))
      ) {
        errors.push("Invalid nomination record.");
        return;
      }
      ids.add(nomination.id);
    }
  }
  const validVoteCounts = (counts: unknown): boolean =>
    counts === undefined ||
    (object(counts) &&
      Object.entries(counts).every(
        ([id, count]) =>
          ref(id) &&
          typeof count === "number" &&
          Number.isInteger(count) &&
          count >= 0 &&
          count <= order.length,
      ));
  check(object(value.players), "Missing players.");
  const baseOrderCount = order.filter((id) => {
    const player = object(players[id]) ? (players[id] as Record<string, unknown>) : null;
    const roleId = player && typeof player.roleId === "string" ? player.roleId : null;
    return !isTravellerRole(script, roleId);
  }).length;
  check(order.length >= 5 && new Set(order).size === order.length, "Invalid seat order.");
  check(baseOrderCount >= 5 && baseOrderCount <= 15, "Invalid base player count.");
  check(Object.keys(players).length === order.length, "Roster does not match seats.");
  for (const id of order) check(ref(id), "Unknown seat: " + id);
  for (const [id, player] of Object.entries(players)) {
    if (!object(player)) {
      errors.push("Invalid player: " + id);
      continue;
    }
    check(player.id === id && order.includes(id), "Invalid player ID: " + id);
    check(
      Number.isInteger(player.seat) && player.seat === order.indexOf(id) + 1,
      "Invalid seat: " + id,
    );
    check(
      typeof player.name === "string" && typeof player.notes === "string",
      "Invalid player text: " + id,
    );
    for (const key of ["alive", "claimed", "voteToken"])
      check(typeof player[key] === "boolean", "Invalid " + key + ": " + id);
    check(
      player.registeredDead === undefined || typeof player.registeredDead === "boolean",
      "Invalid registered death: " + id,
    );
    check(
      Array.isArray(player.reminders) &&
        player.reminders.every((r: unknown) => typeof r === "string"),
      "Invalid reminders: " + id,
    );
    check(object(player.used), "Invalid used abilities: " + id);
    if (object(player.used) && player.used.jugglerAcquiredDay !== undefined)
      check(
        Number.isInteger(player.used.jugglerAcquiredDay) &&
          Number(player.used.jugglerAcquiredDay) >= 1 &&
          Number(player.used.jugglerAcquiredDay) <=
            Math.max(
              object(value.day) ? Number(value.day.number) || 0 : 0,
              object(value.night) ? Number(value.night.number) || 0 : 0,
            ),
        "Invalid Juggler acquisition day: " + id,
      );
    if (object(player.used)) {
      for (const key of ["catGrandchildId", "catHerringId"])
        if (player.used[key] !== undefined)
          check(ref(player.used[key]), "Invalid acquired setup seat: " + id);
      if (player.used.catGrandchildDeathsSeen !== undefined)
        check(
          Number.isInteger(player.used.catGrandchildDeathsSeen) &&
            Number(player.used.catGrandchildDeathsSeen) >= 0 &&
            Number(player.used.catGrandchildDeathsSeen) <=
              (Array.isArray(value.deaths) ? value.deaths.length : 0),
          "Invalid acquired Grandmother cursor: " + id,
        );
      if (player.used.catFortuneFresh !== undefined)
        check(
          typeof player.used.catFortuneFresh === "boolean",
          "Invalid acquired Fortune Teller marker: " + id,
        );
    }
    check(
      player.roleId === null ||
        inScript(player.roleId) ||
        isTravellerRole(script, typeof player.roleId === "string" ? player.roleId : null),
      "Invalid role: " + id,
    );
    check(player.shownRoleId === null || inScript(player.shownRoleId), "Invalid role: " + id);
    check(player.butlerMasterId == null || ref(player.butlerMasterId), "Invalid Butler master.");
  }
  // A Fang Gu jump leaves the dead old Demon holding the Demon character
  // beside the living new one, so only living holders must be unique.
  const livingRoles: string[] = [];
  for (const player of Object.values(players)) {
    if (!object(player) || player.alive === false) continue;
    if (typeof player.roleId === "string") livingRoles.push(player.roleId);
  }
  check(new Set(livingRoles).size === livingRoles.length, "Duplicate living character.");
  for (const key of ["log", "deaths", "executions", "effects", "corrections"]) {
    check(Array.isArray(value[key]) && value[key].every(object), "Invalid " + key + ".");
  }
  check(
    typeof value.notes === "string" && object(value.applied),
    "Invalid notes or action ledger.",
  );
  if (value.journal !== undefined) {
    check(object(value.journal), "Invalid command journal.");
    if (object(value.journal)) {
      check(
        Array.isArray(value.journal.entries) && (value.journal.entries as unknown[]).every(object),
        "Invalid command journal entries.",
      );
      const base = value.journal.base;
      // Journal writers remove the base's journal. Reject nested journals
      // before validating the base, so external data cannot recurse forever.
      check(
        base === null ||
          (object(base) &&
            base.journal === undefined &&
            validatedFromUnknown(base, validateState).ok),
        "Invalid command journal base.",
      );
    }
  }
  check(value.gossip == null || object(value.gossip), "Invalid gossip.");
  check(value.abnormal == null || Array.isArray(value.abnormal), "Invalid abnormal marks.");
  if (Array.isArray(value.abnormal)) {
    for (const mark of value.abnormal) {
      check(
        object(mark) && typeof mark.playerId === "string" && ref(mark.playerId),
        "Invalid abnormal mark player.",
      );
      check(object(mark) && typeof mark.reason === "string", "Invalid abnormal mark reason.");
      check(object(mark.at) && typeof mark.at.number === "number", "Invalid abnormal mark time.");
    }
  }
  function checkJugglerRecord(record: unknown) {
    if (!object(record)) {
      errors.push("Invalid Juggler state.");
      return;
    }
    check(typeof record.day === "number", "Invalid Juggler day.");
    const guesses = record.guesses;
    const valid = Array.isArray(guesses)
      ? guesses.every(
          (entry) =>
            object(entry) && typeof entry.playerId === "string" && typeof entry.roleId === "string",
        )
      : object(guesses) && Object.values(guesses).every(isString);
    check(valid, "Invalid Juggler guesses.");
  }
  if (value.juggler != null) checkJugglerRecord(value.juggler);
  if (value.jugglers != null) {
    if (object(value.jugglers)) {
      for (const record of Object.values(value.jugglers)) checkJugglerRecord(record);
    } else {
      errors.push("Invalid Juggler ledgers.");
    }
  }
  const artist = object(value.artist) ? value.artist : null;
  check(value.artist == null || artist !== null, "Invalid Artist state.");
  if (artist) {
    check(typeof artist.day === "number", "Invalid Artist day.");
    check(typeof artist.question === "string", "Invalid Artist question.");
    check(
      artist.answer === "yes" || artist.answer === "no" || artist.answer === "unknown",
      "Invalid Artist answer.",
    );
    check(artist.playerId == null || ref(artist.playerId), "Invalid Artist player.");
  }
  function checkSavantVisit(savant: unknown, validHolder: (id: unknown) => boolean) {
    if (!object(savant)) {
      errors.push("Invalid Savant state.");
      return;
    }
    check(typeof savant.day === "number", "Invalid Savant day.");
    if ("spoken" in savant) {
      check(
        savant.spoken === true && !("statements" in savant) && !("truth" in savant),
        "Invalid spoken Savant visit.",
      );
      check(validHolder(savant.playerId), "Invalid Savant player.");
      return;
    }
    check(
      Array.isArray(savant.statements) &&
        savant.statements.length === 2 &&
        savant.statements.every((statement) => typeof statement === "string"),
      "Invalid Savant statements.",
    );
    check(
      savant.truth === "first" ||
        savant.truth === "second" ||
        savant.truth === "both" ||
        savant.truth === "neither",
      "Invalid Savant truth.",
    );
    check(savant.playerId == null || validHolder(savant.playerId), "Invalid Savant player.");
  }
  if (value.savant != null) checkSavantVisit(value.savant, ref);
  if (value.savantVisits != null) {
    if (Array.isArray(value.savantVisits)) {
      // A historical holder can precede a change to the roster.
      for (const visit of value.savantVisits) checkSavantVisit(visit, isString);
    } else {
      errors.push("Invalid Savant visit history.");
    }
  }
  const lastDay = object(value.lastDay) ? value.lastDay : null;
  check(value.lastDay == null || lastDay !== null, "Invalid last-day state.");
  if (lastDay) {
    check(validVoteCounts(lastDay.voteCounts), "Invalid last-day vote counts.");
    check(typeof lastDay.number === "number", "Invalid last-day number.");
    check(Array.isArray(lastDay.nominations), "Invalid last-day nominations.");
    check(
      lastDay.execution == null || (object(lastDay.execution) && ref(lastDay.execution.playerId)),
      "Invalid last-day execution.",
    );
    if (Array.isArray(lastDay.nominations)) checkNominationRecords(lastDay.nominations);
  }
  check(value.mastermind == null || object(value.mastermind), "Invalid Mastermind state.");
  if (object(value.mastermind))
    check(
      value.mastermind.playerId == null || ref(value.mastermind.playerId),
      "Invalid Mastermind player.",
    );
  check(
    value.fangguJumped === undefined || typeof value.fangguJumped === "boolean",
    "Invalid Fang Gu once flag.",
  );
  check(Array.isArray(value.bluffs) && value.bluffs.every(inScript), "Invalid bluffs.");
  const setup = value.setup;
  if (!object(setup)) errors.push("Missing setup.");
  else {
    const setupCount = typeof setup.count === "number" ? setup.count : Number.NaN;
    check(
      Number.isInteger(setupCount) && setupCount >= 5 && setupCount <= 15,
      "Invalid player count.",
    );
    check(baseOrderCount >= setupCount && baseOrderCount <= 15, "Invalid base player count.");
    check(
      setup.revolutionaryManual === undefined ||
        (setup.revolutionaryManual === true &&
          setup.revolutionary === undefined &&
          hasRevolutionary(script)),
      "Invalid manual Revolutionary choice.",
    );
    if (setup.revolutionary !== undefined) {
      const pair = setup.revolutionary;
      check(validRevolutionaryPair(pair, order, script), "Invalid Revolutionary pair.");
      if (object(pair)) {
        const spent = pair.spent;
        const registration =
          object(spent) && typeof spent.value === "string"
            ? decodeRevolutionaryRegistration(spent.value)
            : null;
        check(
          spent === undefined ||
            (object(spent) &&
              Array.isArray(pair.pair) &&
              pair.pair.includes(spent.playerId) &&
              typeof spent.observation === "string" &&
              spent.observation.length > 0 &&
              typeof spent.value === "string" &&
              registration !== null &&
              (registration.roleId === null || inScript(registration.roleId))),
          "Invalid Revolutionary spent observation.",
        );
      }
    }
    for (const key of ["roles", "bluffs"])
      check(Array.isArray(setup[key]) && setup[key].every(inScript), "Invalid setup " + key + ".");
    if (Array.isArray(setup.roles))
      check(new Set(setup.roles).size === setup.roles.length, "Duplicate setup roles.");
    check(
      setup.fabled === undefined ||
        (Array.isArray(setup.fabled) &&
          setup.fabled.every((id: unknown) => typeof id === "string" && isFabledRole(script, id)) &&
          new Set(setup.fabled as string[]).size === (setup.fabled as string[]).length),
      "Invalid setup fabled characters.",
    );
    check(object(setup.info), "Invalid setup information.");
    if (object(setup.info))
      for (const info of Object.values(setup.info)) {
        check(
          info === null || (object(info) && Array.isArray(info.pair) && info.pair.every(ref)),
          "Invalid information pair.",
        );
      }
    check(setup.herringId == null || ref(setup.herringId), "Invalid red herring.");
    check(setup.drunkShownId == null || inScript(setup.drunkShownId), "Invalid Drunk mask.");
    check(
      setup.marionetteShownId == null ||
        (typeof setup.marionetteShownId === "string" &&
          inScript(setup.marionetteShownId) &&
          ["townsfolk", "outsider"].includes(roleTeam(setup.marionetteShownId) || "")),
      "Invalid Marionette mask.",
    );
    check(
      !(Array.isArray(setup.roles) && setup.roles.includes("lunatic")) ||
        (setup.lunaticShownId != null && inScript(setup.lunaticShownId)),
      "Invalid Lunatic mask.",
    );
    check(
      setup.lunaticShownExplicit === undefined || typeof setup.lunaticShownExplicit === "boolean",
      "Invalid Lunatic mask mode.",
    );
    check(
      setup.lunaticBluffs === undefined ||
        (Array.isArray(setup.lunaticBluffs) &&
          setup.lunaticBluffs.length <= 3 &&
          new Set(setup.lunaticBluffs).size === setup.lunaticBluffs.length &&
          setup.lunaticBluffs.every(
            (id) => inScript(id) && ["townsfolk", "outsider"].includes(roleTeam(id) || ""),
          )),
      "Invalid Lunatic bluffs.",
    );
    check(
      setup.godfatherOutsider == null ||
        (isInt(setup.godfatherOutsider) && [1, -1].includes(setup.godfatherOutsider)),
      "Invalid Godfather setup.",
    );
    check(
      setup.balloonistOutsider == null ||
        (isInt(setup.balloonistOutsider) && [0, 1].includes(setup.balloonistOutsider)),
      "Invalid Balloonist setup.",
    );
    check(
      setup.balloonistOutsider !== 1 ||
        (Array.isArray(setup.roles) && setup.roles.includes("balloonist")) ||
        setup.marionetteShownId === "balloonist",
      "The Balloonist shift needs the Balloonist or its Marionette mask.",
    );
    check(setup.grandmotherId == null || ref(setup.grandmotherId), "Invalid grandchild.");
    if (setup.bountyHunterEvilId != null) {
      const evilId = setup.bountyHunterEvilId;
      const characters =
        object(value.script) && object(value.script.characters) ? value.script.characters : null;
      const characterTeam =
        characters && typeof evilId === "string" && object(characters[evilId])
          ? (characters[evilId] as Record<string, unknown>).team
          : null;
      check(
        typeof evilId === "string" &&
          inScript(evilId) &&
          Array.isArray(setup.roles) &&
          setup.roles.includes(evilId) &&
          (roleTeam(evilId) === "townsfolk" || characterTeam === "townsfolk"),
        "Invalid Bounty Hunter evil Townsfolk.",
      );
    }
    check(
      setup.evilTwinGoodId == null || inScript(setup.evilTwinGoodId),
      "Invalid Evil Twin twin.",
    );
    check(
      setup.evilTwinGoodPlayerId == null || ref(setup.evilTwinGoodPlayerId),
      "Invalid Evil Twin good player.",
    );
    check(
      setup.evilTwinPlayerId == null || ref(setup.evilTwinPlayerId),
      "Invalid Evil Twin player.",
    );
  }
  const night = value.night;
  if (!object(night)) errors.push("Missing night.");
  else {
    check(isInt(night.number) && night.number >= 0, "Invalid night number.");
    check(Array.isArray(night.queue), "Invalid night queue.");
    if (Array.isArray(night.queue)) {
      check(
        isInt(night.currentIndex) &&
          night.currentIndex >= 0 &&
          night.currentIndex <= night.queue.length,
        "Invalid night position.",
      );
      const keys = new Set();
      for (const step of night.queue) {
        if (!object(step)) {
          errors.push("Invalid night step.");
          continue;
        }
        check(typeof step.key === "string" && !keys.has(step.key), "Invalid step key.");
        keys.add(step.key);
        check(step.actorId == null || ref(step.actorId), "Unknown night actor.");
        check(step.roleId == null || inScript(step.roleId), "Unknown night role.");
      }
    }
  }
  const day = value.day;
  if (!object(day)) errors.push("Missing day.");
  else {
    check(isInt(day.number) && day.number >= 0, "Invalid day number.");
    check(validVoteCounts(day.voteCounts), "Invalid day vote counts.");
    for (const key of ["morning", "nominations"])
      check(Array.isArray(day[key]) && day[key].every(object), "Invalid day " + key + ".");
    check(typeof day.open === "boolean" && typeof day.ended === "boolean", "Invalid day status.");
    check(
      day.execution === null || (object(day.execution) && ref(day.execution.playerId)),
      "Invalid execution.",
    );
    if (Array.isArray(day.morning))
      for (const death of day.morning)
        check(object(death) && ref(death.playerId), "Invalid morning death.");
    if (Array.isArray(day.nominations)) {
      checkNominationRecords(day.nominations);
      check(
        day.activeNominationId == null ||
          (isString(day.activeNominationId) &&
            day.nominations.some(
              (nomination) => object(nomination) && nomination.id === day.activeNominationId,
            )),
        "Invalid nomination record.",
      );
    }
  }
  for (const key of ["deaths", "executions"])
    if (Array.isArray(value[key])) {
      for (const event of value[key]) {
        check(object(event) && ref(event.playerId), "Unknown " + key + " player.");
        if (object(event) && event.vigormortisRetentionEnded !== undefined) {
          check(
            key === "deaths" &&
              event.vigormortisRetentionEnded === true &&
              event.fake !== true &&
              event.demon === true &&
              event.ability === "vigormortis" &&
              typeof event.roleId === "string" &&
              roleTeam(event.roleId) === "minion" &&
              event.killerBinding === true &&
              ref(event.attackerId) &&
              event.attackerId !== event.playerId,
            "Invalid Vigormortis retention termination.",
          );
        }
      }
    }
  if (Array.isArray(value.effects))
    for (const effect of value.effects) {
      if (!object(effect)) {
        errors.push("Invalid effect.");
        continue;
      }
      check(ref(effect.sourceId), "Invalid effect source.");
      check(ref(effect.targetId), "Invalid effect target.");
      check(typeof effect.active === "boolean", "Invalid effect status.");
      check(isCycle(effect.start), "Invalid effect interval.");
      check(effect.expires == null || isCycle(effect.expires), "Invalid effect interval.");
    }
  check(
    value.winner === null ||
      (object(value.winner) &&
        isString(value.winner.team) &&
        ["good", "evil"].includes(value.winner.team)),
    "Invalid winner.",
  );
  return errors;
}

// Save files are an untyped boundary; validate their shape and effect graph.
export function validateState(value: unknown): string[] {
  const errors = validateStateStructure(value);
  if (!errors.length && object(value)) {
    const graph = effectGraph(legacyRecord(value));
    if (!graph.ok) errors.push("Cyclic effect dependency: " + graph.effectIds.join(", "));
  }
  return errors;
}

// Saves written before the twin player ids existed store only the good twin
// role. Resolve the ids once at import, before any character change can move
// the roles, so the pair stays with these players.
function resolveEvilTwinPlayers(state: GameState, recorded: boolean) {
  const players = Object.values(state.players || {}) as Player[];
  const storedGood =
    typeof state.setup.evilTwinGoodPlayerId === "string"
      ? players.find((player) => player.id === state.setup.evilTwinGoodPlayerId) || null
      : null;
  const storedEvil =
    typeof state.setup.evilTwinPlayerId === "string"
      ? players.find((player) => player.id === state.setup.evilTwinPlayerId) || null
      : null;
  // A save written before the alignment-aware pairing and without a recorded
  // journal can hold two good players. Rebuild that legacy shape once. A
  // journal records the play that changed alignments, so a current save keeps
  // its explicit pair even when both stored players are now good.
  if (
    storedGood &&
    storedEvil &&
    storedGood.id !== storedEvil.id &&
    !(!recorded && realTeamOf(storedGood) === "good" && realTeamOf(storedEvil) === "good")
  )
    return;
  if (storedGood || storedEvil) {
    const good =
      [storedGood, storedEvil].find((player) => player && realTeamOf(player) === "good") ||
      players.find((player) => realTeamOf(player) === "good") ||
      null;
    const evil =
      [storedGood, storedEvil].find((player) => player && realTeamOf(player) === "evil") ||
      players.find((player) => realTeamOf(player) === "evil") ||
      null;
    state.setup.evilTwinGoodPlayerId = good ? good.id : null;
    state.setup.evilTwinPlayerId = evil ? evil.id : null;
    return;
  }
  // A save that carries both player-id fields has an explicit pair, chosen by
  // the Storyteller or still unset; never infer it again. A half pair is not a
  // valid choice: clear it and repair from the legacy roles below.
  if (
    Object.hasOwn(state.setup, "evilTwinGoodPlayerId") &&
    Object.hasOwn(state.setup, "evilTwinPlayerId")
  )
    return;
  state.setup.evilTwinGoodPlayerId = null;
  state.setup.evilTwinPlayerId = null;
  const goodRole = state.setup.evilTwinGoodId;
  if (!goodRole) return;
  const evil = players.find((player) => player && player.roleId === "eviltwin");
  const good = players.find((player) => player && player.roleId === goodRole);
  if (!evil || !good || evil.id === good.id) return;
  state.setup.evilTwinPlayerId = evil.id;
  state.setup.evilTwinGoodPlayerId = good.id;
}

// The twin repair is a legacy normalization, so it must reach the journal base
// as well as the top-level state. A repaired pair stored over an unrepaired
// base cannot replay; repairing both keeps the recorded history and the saved
// state equal. A base with an explicit valid pair is left untouched.
function repairEvilTwinPair(state: GameState) {
  const journal = state.journal;
  const base = journal?.base;
  const baseMatches =
    Boolean(base) &&
    base!.setup.evilTwinGoodPlayerId === state.setup.evilTwinGoodPlayerId &&
    base!.setup.evilTwinPlayerId === state.setup.evilTwinPlayerId;
  // A reset journal (new game or import) clones the state into its base, so a
  // matching base pair is the explicit current pair rather than an unrepaired
  // legacy twin shape. A stale base from an older repair still keeps its pair
  // repaired by the legacy rule below.
  const recorded = Boolean(
    journal && ((Array.isArray(journal.entries) && journal.entries.length > 0) || baseMatches),
  );
  resolveEvilTwinPlayers(state, recorded);
  if (base) resolveEvilTwinPlayers(base, baseMatches);
}

// Imported files are an untyped external boundary; every field is validated.
export function importGame(
  value: unknown,
  ports: ClockPort = systemPorts,
):
  | { ok: true; state: GameState }
  | { ok: false; error: string; errorCode?: string; errors?: string[] } {
  let candidate: unknown = value;
  if (typeof candidate === "string") {
    try {
      candidate = JSON.parse(candidate);
    } catch (error) {
      return {
        ok: false,
        error: "Файл не является JSON: " + (error instanceof Error ? error.message : String(error)),
      };
    }
  }
  if (object(candidate) && candidate.format === "pocket-grimoire" && object(candidate.game)) {
    candidate = candidate.game;
  }
  if (!object(candidate)) {
    return { ok: false, error: "Файл не содержит состояния игры." };
  }
  if (candidate.v === 2 || candidate.v === 3) {
    try {
      const migrated = candidate.v === 2 ? migrateV2(candidate, ports) : migrateV3(candidate);
      const errors = validateStateStructure(migrated);
      if (errors.length) return { ok: false, error: errors.join(" ") };
      const graph = effectGraph(migrated);
      if (!graph.ok) {
        return {
          ok: false,
          error: "Циклическая зависимость эффектов.",
          errorCode: graph.errorCode,
          errors: graph.effectIds,
        };
      }
      repairEvilTwinPair(migrated);
      return { ok: true, state: migrated };
    } catch (error) {
      return {
        ok: false,
        error: "Invalid legacy save: " + (error instanceof Error ? error.message : String(error)),
      };
    }
  }
  normalizeScriptState(candidate);
  const outcome = validatedFromUnknown(candidate, validateStateStructure);
  if (!outcome.ok) {
    return { ok: false, error: outcome.errors.map((problem) => problem.message).join(" ") };
  }
  const graph = effectGraph(outcome.state);
  if (!graph.ok) {
    return {
      ok: false,
      error: "Циклическая зависимость эффектов.",
      errorCode: graph.errorCode,
      errors: graph.effectIds,
    };
  }
  const state = cloneValidated(outcome.state);
  if (!state.journal) state.journal = emptyJournal();
  if (
    (state.setup.revolutionary || state.setup.revolutionaryManual) &&
    (!state.journal.base ||
      !state.journal.entries.length ||
      state.journal.base.setup.revolutionary ||
      state.journal.base.setup.revolutionaryManual)
  )
    return {
      ok: false,
      error: "The journal does not reproduce the saved state.",
      errorCode: "journal-invalid",
    };
  placeJournal(state, state.journal);
  state.storageError = null;
  state.migratedFrom = typeof candidate.migratedFrom === "string" ? candidate.migratedFrom : null;
  repairEvilTwinPair(state);
  return { ok: true, state };
}

/**
 * The host's complete private backup: real roles, effects, notes, the log and
 * the journal payloads. This is not a shareable redacted file, and the compact
 * `state.applied` identities sanitize nothing. The envelope and the console
 * warn that the file holds secrets.
 */
export function exportGame(state: GameState, ports: ClockPort = systemPorts): string {
  return JSON.stringify(
    {
      format: "pocket-grimoire",
      version: SCHEMA_VERSION,
      exportedAt: nowIso(ports),
      warning: "Файл содержит секретные роли, эффекты и заметки Рассказчика.",
      game: state,
    },
    null,
    2,
  );
}
