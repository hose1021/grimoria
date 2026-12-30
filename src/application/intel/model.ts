import { isTbRole, roleTeam, SUPPORTED_ROLES } from "../../core/model/rules.ts";
import {
  isExternalArray,
  isExternalRecord,
  isNumber,
  isString,
} from "../../core/model/external.ts";
import { roleModule } from "../../core/roles/registry.ts";
import type { RoleIntel } from "../../core/roles/types.ts";

export interface IntelEntry {
  id: string;
  kind: "claim" | "guess" | "note" | "night" | "day";
  actor: number;
  round: number;
  /** When the owner learned this account. Earlier saves use the ability round. */
  recordedRound?: number;
  role: string;
  targets: number[];
  result: string;
  note: string;
  source: "observed" | "reported";
}

export interface Notebook {
  seats: string[];
  self: number;
  token: string;
  entries: IntelEntry[];
}

export type NotebookRead =
  | { ok: true; notebook: Notebook | null; revision: number }
  | { ok: false; error: "invalid" | "unavailable" };

export type NotebookWrite =
  | { ok: true; revision: number }
  | { ok: false; error: "invalid" | "unavailable" | "stale" };

export interface NotebookStorage {
  read(): NotebookRead;
  recover(): Promise<NotebookRead>;
  write(expectedRevision: number, notebook: Notebook): Promise<NotebookWrite>;
}

export const INTEL_NOTE_LIMIT = 2000;

/** The notebook shapes come from the role modules, not a second table. */
export const NIGHT_INTEL: Record<string, RoleIntel> = Object.fromEntries(
  SUPPORTED_ROLES.flatMap((id) => {
    const intel = roleModule(id)?.intel;

    return intel ? [[id, intel] as const] : [];
  }),
);

interface DayIntel {
  [role: string]: readonly string[];
}

export const DAY_INTEL: DayIntel = {
  virgin: ["executed", "nothing"],
  slayer: ["died", "nothing"],
  execution: ["died", "survived", "goodWin"],
  dawn: ["died"],
  mayor: ["goodWin", "continued"],
  saint: ["evilWin", "continued"],
  butler: ["voted", "abstained"],
};

const ENTRY_KINDS = ["claim", "guess", "note", "night", "day"] as const;

function isEntryKind(value: ExternalValue): value is IntelEntry["kind"] {
  return ENTRY_KINDS.some((kind) => kind === value);
}

function record(value: unknown): value is ExternalRecord {
  return isExternalRecord(value);
}

function seat(value: ExternalValue, count: number): value is number {
  return isNumber(value) && Number.isInteger(value) && value >= 0 && value < count;
}

function text(value: ExternalValue, limit: number): value is string {
  return isString(value) && value.trim().length > 0 && value.length <= limit;
}

function validNight(entry: IntelEntry, count: number): boolean {
  if (!Object.hasOwn(NIGHT_INTEL, entry.role)) return false;
  const spec = NIGHT_INTEL[entry.role]!;

  if (spec.timing === "first" && entry.round !== 1) return false;

  if (spec.timing === "later" && entry.round === 1) return false;

  if (spec.excludeActor && entry.targets.includes(entry.actor)) return false;

  if (entry.role === "librarian" && entry.result === "zero") return entry.targets.length === 0;
  const expected = { none: [0], one: [1], pair: [2], neighbours: [0, 2] };

  if (!expected[spec.targets].includes(entry.targets.length)) return false;

  switch (spec.answer) {
    case "number":
      return (
        /^(0|[1-9]\d*)$/.test(entry.result) && Number(entry.result) <= (spec.maxAnswer ?? count)
      );
    case "none":
      return entry.result === "";
    case "yesNo":
      return entry.result === "yes" || entry.result === "no";
    case "role":
      return isTbRole(entry.result);
    default:
      return isTbRole(entry.result) && roleTeam(entry.result) === spec.answer;
  }
}

function validContent(entry: IntelEntry, count: number): boolean {
  switch (entry.kind) {
    case "claim":
    case "guess":
      return isTbRole(entry.role) && !entry.targets.length && !entry.result;
    case "note":
      return !entry.role && !entry.targets.length && !entry.result && entry.note.trim().length > 0;
    case "night":
      return validNight(entry, count);
    case "day": {
      if (!Object.hasOwn(DAY_INTEL, entry.role) || !DAY_INTEL[entry.role]!.includes(entry.result))
        return false;
      const needsTarget = ["virgin", "slayer", "butler"].includes(entry.role);

      return (
        entry.targets.length === (needsTarget ? 1 : 0) &&
        (entry.role !== "butler" || !entry.targets.includes(entry.actor))
      );
    }
  }
}

const entryKeys = new Set([
  "id",
  "kind",
  "actor",
  "round",
  "recordedRound",
  "role",
  "targets",
  "result",
  "note",
  "source",
]);

const notebookKeys = new Set(["seats", "self", "token", "entries"]);

export function validEntry(value: unknown, count: number): value is IntelEntry {
  if (!record(value) || !Object.keys(value).every((key) => entryKeys.has(key))) return false;

  if (!text(value.id, 160) || !seat(value.actor, count)) return false;

  if (!isNumber(value.round) || !Number.isSafeInteger(value.round) || value.round < 1) return false;

  if (
    "recordedRound" in value &&
    (!isNumber(value.recordedRound) ||
      !Number.isSafeInteger(value.recordedRound) ||
      value.recordedRound < value.round)
  )
    return false;

  if (value.source !== "observed" && value.source !== "reported") return false;

  if (!isEntryKind(value.kind)) return false;

  if (
    !isString(value.role) ||
    !isString(value.result) ||
    !isString(value.note) ||
    value.note.length > INTEL_NOTE_LIMIT
  )
    return false;

  if (!isExternalArray(value.targets)) return false;
  const targets: number[] = [];

  for (const target of value.targets) {
    if (!seat(target, count)) return false;
    targets.push(target);
  }

  if (new Set(targets).size !== targets.length) return false;

  const entry: IntelEntry = {
    id: value.id,
    actor: value.actor,
    round: value.round,
    role: value.role,
    result: value.result,
    note: value.note,
    source: value.source,
    targets,
    kind: value.kind,
  };

  return validContent(entry, count);
}

// A Minion (or a Recluse registering as one) can become the Imp after setup.
function ownResultMatches(entry: IntelEntry, self: number, token: string): boolean {
  if (entry.kind !== "night" || entry.source !== "observed") return true;

  if (entry.actor !== self) return false;

  return (
    !token ||
    entry.role === token ||
    (entry.role === "imp" &&
      entry.round > 1 &&
      (roleTeam(token) === "minion" || token === "recluse"))
  );
}

export function correctNotebookSetup(
  previous: Notebook,
  seats: string[],
  self: number,
  token: string,
) {
  const reclassified: IntelEntry[] = [];

  const entries = previous.entries.map((entry): IntelEntry => {
    if (ownResultMatches(entry, self, token)) return entry;
    reclassified.push(entry);

    return { ...entry, source: "reported" };
  });

  return { notebook: { seats, self, token, entries }, reclassified };
}

export function validatedNotebook(value: ExternalValue | Notebook): Notebook | null {
  if (!isExternalRecord(value) || !Object.keys(value).every((key) => notebookKeys.has(key)))
    return null;
  const { seats, self, token, entries } = value;

  if (!isExternalArray(seats) || seats.length < 5 || seats.length > 15) return null;
  const names: string[] = [];

  for (const name of seats) {
    if (!text(name, 80)) return null;
    names.push(name);
  }

  if (
    !seat(self, names.length) ||
    !isString(token) ||
    (token !== "" && (!isTbRole(token) || token === "drunk"))
  )
    return null;

  if (!isExternalArray(entries)) return null;
  const clean: IntelEntry[] = [];
  const ids = new Set<string>();

  for (const entry of entries) {
    if (
      !validEntry(entry, names.length) ||
      ids.has(entry.id) ||
      !ownResultMatches(entry, self, token)
    )
      return null;
    ids.add(entry.id);

    const copy: IntelEntry = {
      id: entry.id,
      kind: entry.kind,
      actor: entry.actor,
      round: entry.round,
      role: entry.role,
      targets: [...entry.targets],
      result: entry.result,
      note: entry.note,
      source: entry.source,
    };

    if (entry.recordedRound !== undefined) copy.recordedRound = entry.recordedRound;

    clean.push(copy);
  }

  return { seats: [...names], self, token, entries: clean };
}
