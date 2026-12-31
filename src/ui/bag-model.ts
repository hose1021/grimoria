// Shared headless setup logic for the classic bag screen and the Partitura
// setup room. Every mutation is a BagPatch for the production `bagUpdate`
// command; nothing here writes game state or validates a bag locally.
import type { BagPatch } from "../core/commands/contracts.ts";
import {
  bluffCandidates,
  isMixedEdition,
  randomBag,
  swapBagRole,
  swapCandidates,
  type RandomBag,
  type TeamOf,
} from "../core/model/rules.ts";
import { scriptRunsAutomatically } from "../core/model/script-definition.ts";
import {
  alVsAlScript,
  badMoonRisingScript,
  catfishingScript,
  chatastropheScript,
  comradeDemonScript,
  sectsAndVioletsScript,
  troubleBrewingScript,
  scriptHasCharacters,
  scriptRoleTeam,
} from "../core/model/scripts.ts";
import type { GameState, RoleId, Script } from "../core/model/types.ts";
import type {
  BagEntryInput,
  BagOptions,
  LibraryBag,
  LibraryPool,
  PoolEntryInput,
} from "./ports.ts";

export const MIN = 5;
export const MAX = 15;

export const SCRIPT_FACTORIES = {
  tb: troubleBrewingScript,
  bmr: badMoonRisingScript,
  snv: sectsAndVioletsScript,
  alvsal: alVsAlScript,
  chatastrophe: chatastropheScript,
  comradedemon: comradeDemonScript,
  catfishing: catfishingScript,
} satisfies Record<string, () => Script>;

export type ScriptKey = keyof typeof SCRIPT_FACTORIES;

export const isScriptKey = (key: string): key is ScriptKey => key in SCRIPT_FACTORIES;

export const SCRIPT_IDS = Object.keys(SCRIPT_FACTORIES);
export const SCENARIO_TABS = [...SCRIPT_IDS, "custom"];

export const LIBRARY_ERROR_KEYS = {
  "backup-failed": "bag.libraryBackupFailed",
  damaged: "bag.libraryDamaged",
  capacity: "bag.libraryCapacity",
  busy: "bag.libraryBusy",
  conflict: "bag.libraryConflict",
} satisfies Record<string, string>;

export function libraryErrorKey(error: string): string | undefined {
  return Object.entries(LIBRARY_ERROR_KEYS).find(([code]) => code === error)?.[1];
}

export interface RoleToggleResult {
  patch: BagPatch;
  outside: boolean;
}

export interface AnyBag {
  roles: string[];
  bluffs?: string[];
  drunkShownId?: string | null;
  lunaticShownId?: string | null;
  lunaticShownExplicit?: boolean;
  lunaticBluffs?: string[];
  godfatherOutsider?: 1 | -1;
  balloonistOutsider?: 0 | 1;
  evilTwinGoodId?: string | null;
  valid?: boolean;
}

export function mixedManualOnly(script: Script): boolean {
  return (
    scriptHasCharacters(script) ||
    (isMixedEdition(script.roles) && !scriptRunsAutomatically({ ...script, manualOnly: false }))
  );
}

export function shiftOf(state: { setup: { godfatherOutsider?: 1 | -1 | null } }): 1 | -1 {
  return state.setup.godfatherOutsider === -1 ? -1 : 1;
}

export function balloonistShiftOf(state: { setup: { balloonistOutsider?: 0 | 1 | null } }): 0 | 1 {
  return state.setup.balloonistOutsider === 1 ? 1 : 0;
}

// Resetting a roster clears its setup as well. Carry the host's selection
// into that same command so a single edit never writes an empty bag first.
export function restoreBag(state: GameState, changes: BagPatch = {}): BagPatch {
  const { setup, script } = state;
  const pool = changes.script?.roles ?? script?.roles ?? [];

  const lunaticChoices = bluffCandidates({
    pool,
    roles: changes.roles ?? setup.roles,
    recipient: "lunatic",
  });

  const patch: BagPatch = {
    resetRoster: true,
    phase: "setup",
    count: setup.count,
    roles: setup.roles.slice(),
    bluffs: setup.bluffs.filter((id) => pool.includes(id)),
    drunkShownId: setup.drunkShownId,
    lunaticShownId: setup.lunaticShownId,
    lunaticShownExplicit: setup.lunaticShownExplicit ?? Boolean(setup.lunaticShownId),
    lunaticBluffs: (setup.lunaticBluffs ?? []).filter((id) => lunaticChoices.includes(id)),
    godfatherOutsider: shiftOf(state),
    balloonistOutsider: balloonistShiftOf(state),
    evilTwinGoodId: setup.evilTwinGoodId,
  };

  if (setup.marionetteShownId) patch.marionetteShownId = setup.marionetteShownId;

  if (setup.bountyHunterEvilId) patch.bountyHunterEvilId = setup.bountyHunterEvilId;

  if (script) patch.script = { ...script, roles: script.roles.slice() };

  return { ...patch, ...changes };
}

export function bagCommandPatch(state: GameState, patch: BagPatch): BagPatch {
  // Adopt the mode only on a live host edit. A pre-existing legacy mask stays
  // explicit; an empty legacy setup follows the selected Demon.
  const payload: BagPatch = {};

  if (state.setup.lunaticShownExplicit === undefined)
    payload.lunaticShownExplicit = Boolean(state.setup.lunaticShownId);

  const base =
    state.phase !== "setup" && patch.resetRoster !== true && patch.count === undefined
      ? restoreBag(state, patch)
      : patch;

  return { ...payload, ...base };
}

export function applyBagPatch(bag: AnyBag): BagPatch {
  return {
    count: bag.roles.length,
    resetRoster: true,
    phase: "setup",
    roles: bag.roles.slice(),
    bluffs: (bag.bluffs || []).slice(),
    drunkShownId: bag.drunkShownId || null,
    lunaticShownId: bag.lunaticShownId || null,
    lunaticShownExplicit: false,
    lunaticBluffs: bag.lunaticBluffs ?? [],
    godfatherOutsider: bag.godfatherOutsider ?? 1,
    balloonistOutsider: bag.balloonistOutsider ?? 0,
    evilTwinGoodId: bag.evilTwinGoodId || null,
  };
}

export function seatTeamOf(script: Script | null | undefined): TeamOf {
  return (id) => {
    const team = scriptRoleTeam(script, id);

    return team === "townsfolk" || team === "outsider" || team === "minion" || team === "demon"
      ? team
      : null;
  };
}

export function rollBagForScript(
  script: Script,
  state: GameState,
  count: number,
  random: () => number = Math.random,
): RandomBag {
  return randomBag(count, random, script.roles.slice(), {
    godfatherOutsider: shiftOf(state),
    balloonistOutsider: balloonistShiftOf(state),
    teamOf: seatTeamOf(script),
  });
}

export function rollBagForState(
  state: GameState,
  count: number,
  random: () => number = Math.random,
): RandomBag {
  return rollBagForScript(state.script, state, count, random);
}

export function buildScriptPatch(state: GameState, script: Script, bag: AnyBag | null): BagPatch {
  return {
    script,
    count: state.setup.count,
    resetRoster: true,
    phase: "setup",
    roles: bag ? bag.roles : [],
    bluffs: bag ? (bag.bluffs ?? []) : [],
    drunkShownId: bag ? bag.drunkShownId || null : null,
    lunaticShownId: null,
    lunaticShownExplicit: false,
    lunaticBluffs: [],
    godfatherOutsider: bag ? (bag.godfatherOutsider ?? 1) : 1,
    balloonistOutsider: bag?.balloonistOutsider ?? 0,
    evilTwinGoodId: null,
  };
}

export function toggleBagRole(state: GameState, id: RoleId, isCustom: boolean): RoleToggleResult {
  const scriptRoles = state.script?.roles ?? [];
  let script: Script | null = null;

  if (!scriptRoles.includes(id)) {
    if (!isCustom) return { patch: {}, outside: true };

    const pool = scriptRoles.slice();
    pool.push(id);
    const candidate = { ...state.script, roles: pool };
    script = { ...candidate, manualOnly: mixedManualOnly(candidate) };
  }

  const roles = state.setup.roles.slice();
  const at = roles.indexOf(id);

  if (at === -1) roles.push(id);
  else roles.splice(at, 1);

  const patch: BagPatch = { roles };

  if (script) patch.script = script;

  return { patch, outside: false };
}

export function togglePoolRole(state: GameState, id: RoleId): BagPatch {
  const pool = (state.script?.roles ?? []).slice();
  const roles = state.setup.roles.slice();
  const at = pool.indexOf(id);

  if (at === -1) pool.push(id);
  else {
    pool.splice(at, 1);
    const bagAt = roles.indexOf(id);

    if (bagAt !== -1) roles.splice(bagAt, 1);
  }

  const candidate = { ...state.script, roles: pool };

  return {
    script: { ...candidate, manualOnly: mixedManualOnly(candidate) },
    roles,
  };
}

export function resizedRoles(
  state: GameState,
  next: number,
  resize: (options: BagOptions) => string[],
): string[] {
  const scriptRoles = state.script?.roles ?? [];

  return scriptHasCharacters(state.script)
    ? state.setup.roles.slice(0, next)
    : resize({
        count: next,
        roles: state.setup.roles,
        pool: scriptRoles,
        godfatherOutsider: shiftOf(state),
        balloonistOutsider: balloonistShiftOf(state),
      });
}

export function repairPatch(bag: {
  roles: string[];
  bluffs: string[];
  drunkShownId: string | null;
  lunaticShownId: string | null;
  lunaticBluffs?: string[];
  balloonistOutsider?: 0 | 1;
  evilTwinGoodId: string | null;
}): BagPatch {
  return {
    roles: bag.roles.slice(),
    bluffs: bag.bluffs.slice(),
    drunkShownId: bag.drunkShownId,
    lunaticShownId: bag.lunaticShownId,
    lunaticShownExplicit: false,
    lunaticBluffs: bag.lunaticBluffs ?? [],
    balloonistOutsider: bag.balloonistOutsider ?? 0,
    evilTwinGoodId: bag.evilTwinGoodId,
  };
}

export function swapOptionsFor(state: GameState, from: RoleId): RoleId[] {
  return swapCandidates({
    count: state.setup.count,
    roles: state.setup.roles,
    pool: state.script?.roles ?? [],
    from,
    godfatherOutsider: shiftOf(state),
    balloonistOutsider: balloonistShiftOf(state),
    sentinel: Boolean(state.script?.fabled?.includes("sentinel")),
    teamOf: seatTeamOf(state.script),
  });
}

export function buildSwapPatch(
  state: GameState,
  from: RoleId,
  to: RoleId,
  random: () => number = Math.random,
): BagPatch | null {
  return swapBagRole(
    {
      count: state.setup.count,
      roles: state.setup.roles,
      bluffs: state.setup.bluffs,
      drunkShownId: state.setup.drunkShownId,
      lunaticShownId: state.setup.lunaticShownId,
      lunaticShownExplicit: state.setup.lunaticShownExplicit,
      lunaticBluffs: state.setup.lunaticBluffs ?? [],
      evilTwinGoodId: state.setup.evilTwinGoodId ?? null,
      godfatherOutsider: shiftOf(state),
      balloonistOutsider: balloonistShiftOf(state),
      sentinel: Boolean(state.script?.fabled?.includes("sentinel")),
    },
    from,
    to,
    state.script?.roles ?? [],
    random,
    seatTeamOf(state.script),
  );
}

export function customDraftPatch(state: GameState, customName: string): BagPatch {
  return {
    script: {
      id: "custom-draft",
      name: customName,
      edition: "custom",
      source: "manual",
      author: "",
      roles: [],
      manualOnly: false,
    },
    count: state.setup.count,
    resetRoster: true,
    phase: "setup",
    roles: [],
    bluffs: [],
    drunkShownId: null,
    lunaticShownId: null,
    lunaticShownExplicit: false,
    lunaticBluffs: [],
    evilTwinGoodId: null,
  };
}

export function setManualOnlyPatch(state: GameState, manualOnly: boolean): BagPatch {
  return { script: { ...state.script, manualOnly } };
}

export function bagEntryFromState(
  state: GameState,
  options: { name: string; existing?: LibraryBag | undefined; isCustom: boolean },
): BagEntryInput {
  const scriptRoles = state.script?.roles ?? [];

  const entry: BagEntryInput = {
    name: options.name,
    scriptId: state.script?.id ?? "",
    pool: options.isCustom ? scriptRoles.slice() : [],
    roles: state.setup.roles.slice(),
    bluffs: state.setup.bluffs.slice(),
    drunkShownId: state.setup.drunkShownId,
    lunaticShownId: state.setup.lunaticShownId,
    lunaticShownExplicit: state.setup.lunaticShownExplicit ?? Boolean(state.setup.lunaticShownId),
    godfatherOutsider: shiftOf(state),
    balloonistOutsider: balloonistShiftOf(state),
    evilTwinGoodId: state.setup.evilTwinGoodId,
  };

  if (options.existing) entry.id = options.existing.id;

  if (state.setup.lunaticBluffs) entry.lunaticBluffs = state.setup.lunaticBluffs.slice();

  return entry;
}

export function poolEntryFromState(
  name: string,
  roles: readonly string[],
  existing?: LibraryPool | undefined,
): PoolEntryInput {
  const entry: PoolEntryInput = { name, roles: roles.slice() };

  if (existing) entry.id = existing.id;

  return entry;
}

export function loadBagPatch(state: GameState, bag: LibraryBag, customName: string): BagPatch {
  let script: Script | null = null;

  if (bag.scriptId === state.script?.id && !SCRIPT_IDS.includes(bag.scriptId) && bag.pool.length) {
    // Editing a custom pool keeps its script ID. The saved bag still owns its
    // original pool, even when it belongs to that same script.
    const candidate = { ...state.script, roles: bag.pool.slice() };
    script = { ...candidate, manualOnly: mixedManualOnly(candidate) };
  } else if (bag.scriptId !== state.script?.id) {
    const factory = {
      tb: troubleBrewingScript,
      bmr: badMoonRisingScript,
      snv: sectsAndVioletsScript,
    }[bag.scriptId];

    if (factory) script = factory();
    else if (Array.isArray(bag.pool) && bag.pool.length) {
      const candidate: Script = {
        id: bag.scriptId,
        name: customName,
        edition: "custom",
        source: "manual",
        author: "",
        roles: bag.pool.slice(),
      };

      script = { ...candidate, manualOnly: mixedManualOnly(candidate) };
    }
  }

  const patch: BagPatch = {
    count: bag.roles.length,
    resetRoster: true,
    phase: "setup",
    roles: bag.roles.slice(),
    bluffs: bag.bluffs.slice(),
    drunkShownId: bag.drunkShownId,
    lunaticShownId: bag.lunaticShownId,
    lunaticShownExplicit: bag.lunaticShownExplicit ?? Boolean(bag.lunaticShownId),
    lunaticBluffs: bag.lunaticBluffs ?? [],
    godfatherOutsider: bag.godfatherOutsider,
    balloonistOutsider: bag.balloonistOutsider ?? 0,
    evilTwinGoodId: bag.evilTwinGoodId,
  };

  if (script) patch.script = script;

  return patch;
}

export function loadPoolPatch(state: GameState, pool: LibraryPool): BagPatch {
  const candidate: Script = {
    id: "custom-" + pool.id,
    name: pool.name,
    edition: "custom",
    source: "manual",
    author: "",
    roles: pool.roles.slice(),
  };

  return {
    script: { ...candidate, manualOnly: mixedManualOnly(candidate) },
    count: state.setup.count,
    resetRoster: true,
    phase: "setup",
    roles: [],
    bluffs: [],
    drunkShownId: null,
    lunaticShownId: null,
    lunaticShownExplicit: false,
    lunaticBluffs: [],
    evilTwinGoodId: null,
  };
}
