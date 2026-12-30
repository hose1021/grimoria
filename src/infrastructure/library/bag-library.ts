// Named script pools and exact bag selections. This is a side library, not
// game state: one key, no game rules, no undo history. The bag screen validates
// everything before it applies a stored entry.
import {
  isBoolean,
  isExternalArray,
  isExternalRecord,
  isString,
} from "../../core/model/external.ts";
import { isGoodRole, isSupportedRole } from "../../core/model/rules.ts";
import type { RoleId } from "../../core/model/types.ts";

export type Pool = { id: string; name: string; roles: RoleId[]; updatedAt: string };

export type Bag = {
  id: string;
  name: string;
  scriptId: string;
  pool: RoleId[];
  roles: RoleId[];
  bluffs: RoleId[];
  drunkShownId: RoleId | null;
  lunaticShownId: RoleId | null;
  lunaticShownExplicit?: boolean;
  lunaticBluffs?: RoleId[];
  godfatherOutsider: 1 | -1;
  balloonistOutsider?: 0 | 1;
  evilTwinGoodId: RoleId | null;
  updatedAt: string;
};

export type Library = { pools: Pool[]; bags: Bag[] };

export type LibraryRead =
  | { ok: true; library: Library }
  | { ok: false; library: Library; error: string };

export type LibraryWrite = { ok: true } | { ok: false; error: string };

export type PoolSave = { ok: true; library: Library; pool: Pool } | { ok: false; error: string };

export type BagSave = { ok: true; library: Library; bag: Bag } | { ok: false; error: string };

export type LibraryUpdate = { ok: true; library: Library };

export type LibraryParse = { ok: true; library: Library } | { ok: false; error: string };

// Untrusted input: localStorage payloads and imported files. Every field is
// checked one by one below, so the record stays loose on purpose.
export type PoolEntry = { id?: ExternalValue; name?: ExternalValue; roles?: ExternalValue };

export type BagEntry = {
  id?: ExternalValue;
  name?: ExternalValue;
  scriptId?: ExternalValue;
  pool?: ExternalValue;
  roles?: ExternalValue;
  bluffs?: ExternalValue;
  drunkShownId?: ExternalValue;
  lunaticShownId?: ExternalValue;
  lunaticShownExplicit?: ExternalValue;
  lunaticBluffs?: ExternalValue;
  godfatherOutsider?: ExternalValue;
  balloonistOutsider?: ExternalValue;
  evilTwinGoodId?: ExternalValue;
};

export const LIBRARY_KEY = "pg.library.v1";
export const LIBRARY_FORMAT = "pocket-grimoire-library";
export const LIBRARY_VERSION = 1;

const MAX_NAME = 80;
const MAX_ENTRIES = 200;

function text(value: ExternalValue): string {
  return isString(value) ? value.trim().slice(0, MAX_NAME) : "";
}

function isRoleId(value: ExternalValue): value is RoleId {
  return isString(value) && isSupportedRole(value);
}

function ids(value: ExternalValue): RoleId[] {
  if (!isExternalArray(value)) return [];

  return [...new Set(value.filter(isRoleId))];
}

function stamp(): string {
  return new Date().toISOString();
}

export function newId(prefix = "item"): string {
  const uuid = globalThis.crypto?.randomUUID;

  if (uuid !== undefined) return prefix + "-" + uuid.call(globalThis.crypto);

  return (
    prefix + "-" + Date.now().toString(36) + "-" + Math.floor(Math.random() * 1e6).toString(36)
  );
}

export function emptyLibrary(): Library {
  return { pools: [], bags: [] };
}

function isNamedRecord(value: ExternalValue): value is ExternalRecord {
  return isExternalRecord(value) && text(value.name) !== "";
}

function externalRecordOf(value: ExternalValue | Library): ExternalRecord | null {
  return isExternalRecord(value) ? value : null;
}

export function normalizeLibrary(value: ExternalValue | Library): Library {
  const input = externalRecordOf(value);

  if (!input) return emptyLibrary();
  const pools = isExternalArray(input.pools) ? input.pools : [];
  const bags = isExternalArray(input.bags) ? input.bags : [];

  return {
    pools: pools
      .filter(isNamedRecord)
      .map((entry): Pool => ({
        id: isString(entry.id) && entry.id ? entry.id : newId("pool"),
        name: text(entry.name),
        roles: ids(entry.roles),
        updatedAt: isString(entry.updatedAt) ? entry.updatedAt : stamp(),
      }))
      .filter((entry) => entry.roles.length >= 5),
    bags: bags
      .filter(isNamedRecord)
      .map((entry): Bag => {
        const bag: Bag = {
          id: isString(entry.id) && entry.id ? entry.id : newId("bag"),
          name: text(entry.name),
          scriptId: isString(entry.scriptId) ? entry.scriptId : "custom",
          pool: ids(entry.pool),
          roles: ids(entry.roles),
          bluffs: ids(entry.bluffs),
          drunkShownId: isRoleId(entry.drunkShownId) ? entry.drunkShownId : null,
          lunaticShownId: isRoleId(entry.lunaticShownId) ? entry.lunaticShownId : null,
          lunaticShownExplicit: isBoolean(entry.lunaticShownExplicit)
            ? entry.lunaticShownExplicit
            : isRoleId(entry.lunaticShownId),
          godfatherOutsider: entry.godfatherOutsider === -1 ? -1 : 1,
          evilTwinGoodId: isRoleId(entry.evilTwinGoodId) ? entry.evilTwinGoodId : null,
          updatedAt: isString(entry.updatedAt) ? entry.updatedAt : stamp(),
        };

        if (entry.lunaticBluffs !== undefined)
          bag.lunaticBluffs = ids(entry.lunaticBluffs).filter(isGoodRole).slice(0, 3);

        if (entry.balloonistOutsider === 1) bag.balloonistOutsider = 1;

        return bag;
      })
      .filter((entry) => entry.roles.length >= 5 && entry.roles.length <= 15),
  };
}

function exceedsCapacity(library: Library): boolean {
  return library.bags.length > MAX_ENTRIES || library.pools.length > MAX_ENTRIES;
}

// Retain generated identifiers for a legacy library while its bytes are unchanged.
const readBytes = new WeakMap<Library, string>();
const damagedReads = new WeakMap<Library, { raw: string; backupKey?: string }>();

export function readLibrary(base?: Library): LibraryRead {
  let raw: string | null = null;

  try {
    raw = localStorage.getItem(LIBRARY_KEY);

    if (raw === null) return { ok: true, library: emptyLibrary() };

    if (base && damagedReads.get(base)?.raw === raw)
      return { ok: false, library: base, error: "damaged" };

    if (base && readBytes.get(base) === raw) return { ok: true, library: base };
    const library = normalizeLibrary(JSON.parse(raw));
    readBytes.set(library, raw);

    return { ok: true, library };
  } catch (error) {
    if (raw !== null) {
      const library = emptyLibrary();
      damagedReads.set(library, { raw });

      return { ok: false, library, error: "damaged" };
    }

    return {
      ok: false,
      library: emptyLibrary(),
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

export function writeLibrary(library: ExternalValue | Library): LibraryWrite {
  try {
    const next = normalizeLibrary(library);

    if (exceedsCapacity(next)) return { ok: false, error: "capacity" };
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(next));

    return { ok: true };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

export type LibraryEdit =
  | { type: "saveBag"; entry: BagEntry; expected?: Bag }
  | { type: "savePool"; entry: PoolEntry; expected?: Pool }
  | { type: "removeBag" | "removePool"; id: string }
  | { type: "replace"; library: Library; signal?: AbortSignal };

type EditResult = LibraryRead & { id?: string };

function commitEdit(base: Library, edit: LibraryEdit): EditResult {
  if (edit.type === "replace" && edit.signal?.aborted)
    return { ok: false, library: base, error: "cancelled" };
  const disk = readLibrary(base);
  const current = disk.library;
  const conflict = { ok: false, library: current, error: "conflict" } as const;
  const damage = damagedReads.get(base);

  if (damage && current !== base) return disk.ok || damagedReads.has(current) ? conflict : disk;

  if (!disk.ok) {
    // Only an explicit restore may replace the same damaged bytes the host saw.
    // Keep the recovery copy if writing the replacement has to be retried.
    if (edit.type !== "replace" || !damage) return disk;

    try {
      if (!damage.backupKey || localStorage.getItem(damage.backupKey) !== damage.raw) {
        const key = LIBRARY_KEY + ".broken." + newId();
        localStorage.setItem(key, damage.raw);
        damage.backupKey = key;
      }
    } catch {
      return { ok: false, library: current, error: "backup-failed" };
    }
  }

  let next: Library;
  let savedId: string | undefined;

  if (edit.type === "replace") {
    if (JSON.stringify(base) !== JSON.stringify(current)) return conflict;
    next = edit.library;
  } else {
    const kind = edit.type === "saveBag" || edit.type === "removeBag" ? "bags" : "pools";
    const id = "entry" in edit ? edit.entry.id : edit.id;

    const previous =
      ("expected" in edit ? edit.expected : undefined) ?? base[kind].find((item) => item.id === id);

    const stored = current[kind].find((item) => item.id === id);

    if (JSON.stringify(previous) !== JSON.stringify(stored)) return conflict;

    if (
      "entry" in edit &&
      current[kind].some(
        (item) =>
          item.id !== id &&
          item.name === text(edit.entry.name) &&
          !base[kind].some((old) => old.id === item.id && old.name === item.name),
      )
    )
      return conflict;

    switch (edit.type) {
      case "saveBag": {
        const result = upsertBag(current, edit.entry);

        if (!result.ok) return { ...result, library: current };
        next = result.library;
        savedId = result.bag.id;
        break;
      }

      case "savePool": {
        const result = upsertPool(current, edit.entry);

        if (!result.ok) return { ...result, library: current };
        next = result.library;
        savedId = result.pool.id;
        break;
      }

      case "removeBag":
        next = removeBag(current, edit.id).library;
        break;
      case "removePool":
        next = removePool(current, edit.id).library;
        break;
    }
  }

  const saved = writeLibrary(next);

  if (!saved.ok) return { ...saved, library: current };

  if (savedId) return { ok: true, library: next, id: savedId };

  return { ok: true, library: next };
}

// Older and insecure contexts can lack Web Locks. Each writer advertises its
// own short-lived intent. A contender reports a retryable conflict before it
// writes the shared document. A crashed tab cannot block later visits forever.
async function withStorageIntent(base: Library, commit: () => EditResult): Promise<EditResult> {
  const prefix = LIBRARY_KEY + ".writer.";
  const mine = prefix + newId();

  try {
    const expires = Date.now() + 15_000;
    localStorage.setItem(mine, String(expires));
    // Publish this writer in a separate task before checking competing windows.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const now = Date.now();
    const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index));

    const busy = keys.some(
      (key) =>
        key !== null &&
        key.startsWith(prefix) &&
        key !== mine &&
        Number(localStorage.getItem(key)) > now,
    );

    if (busy || now >= expires || localStorage.getItem(mine) !== String(expires)) {
      return { ok: false, library: base, error: "busy" };
    }

    for (const key of keys) {
      if (key && key.startsWith(prefix) && key !== mine && Number(localStorage.getItem(key)) <= now)
        localStorage.removeItem(key);
    }

    return commit();
  } catch (error) {
    return {
      ok: false,
      library: base,
      error: error instanceof Error ? error.message : String(error),
    };
  } finally {
    try {
      localStorage.removeItem(mine);
    } catch {
      /* A denied store cannot remove an intent. */
    }
  }
}

export async function editLibrary(base: Library, edit: LibraryEdit): Promise<EditResult> {
  const commit = () => commitEdit(base, edit);

  try {
    if (globalThis.navigator?.locks) {
      return await navigator.locks.request(LIBRARY_KEY, () => withStorageIntent(base, commit));
    }
  } catch {
    /* A denied lock manager uses the same fallback as an unavailable one. */
  }

  return withStorageIntent(base, commit);
}

export function upsertPool(library: ExternalValue | Library, entry: PoolEntry): PoolSave {
  const next = normalizeLibrary(library);
  const name = text(entry.name);

  if (!name) return { ok: false, error: "name" };
  const roles = ids(entry.roles);

  if (roles.length < 5) return { ok: false, error: "roles" };
  const id = isString(entry.id) && entry.id ? entry.id : newId("pool");
  const index = next.pools.findIndex((pool) => pool.id === id);

  if (index === -1 && next.pools.length >= MAX_ENTRIES) return { ok: false, error: "capacity" };
  const record: Pool = { id, name, roles, updatedAt: stamp() };

  if (index === -1) next.pools.unshift(record);
  else next.pools[index] = record;

  return { ok: true, library: next, pool: record };
}

export function removePool(library: ExternalValue | Library, id: RoleId): LibraryUpdate {
  const next = normalizeLibrary(library);
  next.pools = next.pools.filter((pool) => pool.id !== id);

  return { ok: true, library: next };
}

export function upsertBag(library: ExternalValue | Library, entry: BagEntry): BagSave {
  const next = normalizeLibrary(library);
  const name = text(entry.name);

  if (!name) return { ok: false, error: "name" };
  const roles = ids(entry.roles);

  if (roles.length < 5 || roles.length > 15) return { ok: false, error: "roles" };
  const id = isString(entry.id) && entry.id ? entry.id : newId("bag");
  const index = next.bags.findIndex((bag) => bag.id === id);

  if (index === -1 && next.bags.length >= MAX_ENTRIES) return { ok: false, error: "capacity" };

  const record: Bag = {
    id,
    name,
    scriptId: isString(entry.scriptId) ? entry.scriptId : "custom",
    pool: ids(entry.pool),
    roles,
    bluffs: ids(entry.bluffs).slice(0, 3),
    drunkShownId: isRoleId(entry.drunkShownId) ? entry.drunkShownId : null,
    lunaticShownId: isRoleId(entry.lunaticShownId) ? entry.lunaticShownId : null,
    lunaticShownExplicit: isBoolean(entry.lunaticShownExplicit)
      ? entry.lunaticShownExplicit
      : isRoleId(entry.lunaticShownId),
    godfatherOutsider: entry.godfatherOutsider === -1 ? -1 : 1,
    evilTwinGoodId: isRoleId(entry.evilTwinGoodId) ? entry.evilTwinGoodId : null,
    updatedAt: stamp(),
  };

  if (entry.lunaticBluffs !== undefined)
    record.lunaticBluffs = ids(entry.lunaticBluffs).filter(isGoodRole).slice(0, 3);

  if (entry.balloonistOutsider === 1) record.balloonistOutsider = 1;

  if (index === -1) next.bags.unshift(record);
  else next.bags[index] = record;

  return { ok: true, library: next, bag: record };
}

export function removeBag(library: ExternalValue | Library, id: RoleId): LibraryUpdate {
  const next = normalizeLibrary(library);
  next.bags = next.bags.filter((bag) => bag.id !== id);

  return { ok: true, library: next };
}

export function exportLibrary(library: ExternalValue | Library): string {
  const clean = normalizeLibrary(library);

  return JSON.stringify(
    {
      format: LIBRARY_FORMAT,
      version: LIBRARY_VERSION,
      pools: clean.pools,
      bags: clean.bags,
    },
    null,
    2,
  );
}

export function parseLibrary(input: ExternalValue): LibraryParse {
  let value: ExternalValue = input;

  if (isString(input)) {
    try {
      value = JSON.parse(input);
    } catch {
      return { ok: false, error: "json" };
    }
  }

  if (!isExternalRecord(value) || value.format !== LIBRARY_FORMAT) {
    return { ok: false, error: "format" };
  }

  const library = normalizeLibrary(value);

  if (exceedsCapacity(library)) return { ok: false, error: "capacity" };

  if (!library.pools.length && !library.bags.length) {
    return { ok: false, error: "empty" };
  }

  return { ok: true, library };
}
