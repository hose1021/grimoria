// The engine validates and executes the command on an isolated draft. The
// store persists the result before handing that draft to its subscribers.
import type {
  CommandInput,
  PrepareResult,
  PreparedCommand,
} from "../../core/commands/contracts.ts";
import {
  RULESET_VERSION,
  SUPPORTED_RULESET_VERSIONS,
  applyCommand,
  checkInvariants,
  previewCommand,
  replay,
} from "../../core/engine/index.ts";
import {
  createGame,
  copyOwnProperties,
  exportGame,
  validateState,
} from "../../core/model/state.ts";
import { resetUndoHistory } from "../../core/engine/command-journal.ts";
import {
  importPlayableGame as importGame,
  historicalSmallMarionetteUndoFloor,
  journalIntegrity,
  startupJournalIntegrity,
} from "../../core/engine/import-integrity.ts";
import type { GameState, JournalEntry } from "../../core/model/types.ts";
import { prepareCommand } from "../../core/commands/prepare.ts";
import type { DispatchResult, DomainOutcome } from "../../core/commands/result.ts";
import { cloneValidated, validatedFromUnknown } from "../../core/model/validated.ts";
import { asDomainOutcome } from "../dispatch/adopt.ts";
import type { ValidatedState } from "../../core/model/validated.ts";
import { isExternalRecord } from "../../core/model/external.ts";
import {
  DUPLICATE_HOLDER,
  inspectDuplicate,
  type DuplicateRecovery,
} from "./duplicate-recovery.ts";
import type { StorePorts } from "../ports/index.ts";

export type SaveStatus =
  | { status: "saved" }
  | { status: "failed"; errorCode: "persist-failed"; error: string; at: string };

export interface GameSnapshot {
  readonly state: ValidatedState;
  readonly gameRevision: number;
  readonly duplicateSave?: boolean;
  /** Rejected draft/history: only a deliberate replacement may write. */
  readonly incompatibleJournalSave?: boolean;
  readonly viewVersion: number;
  readonly save: SaveStatus;
}

export interface SaveOutcome {
  ok: boolean;
  error: string | null;
}

export type StoreMutationResult =
  | { ok: true; snapshot: GameSnapshot }
  | {
      ok: false;
      errorCode: "persist-failed" | "nothing-to-undo" | "nothing-to-redo" | "journal-dependency";
      error: string;
      snapshot: GameSnapshot;
    };

export interface LoadStatus {
  ok: boolean;
  error: string | null;
  backupKey: string | null;
  migrated: boolean;
  /** A pre-v4 key that could not be read; the next one was tried. */
  failedFallbackKey: string | null;
}

export interface RunOutcome extends SaveOutcome {
  persisted?: boolean;
  result?: unknown;
}

export interface GameStore {
  readonly state: ValidatedState;
  readonly loadStatus: LoadStatus;
  prepare(input: CommandInput): PrepareResult;
  /** A fresh id from the injected source, for previews and host actions. */
  nextCommandId(): string;
  preview(command: PreparedCommand): DomainOutcome;
  dispatch(command: PreparedCommand): DispatchResult;
  persist(): SaveOutcome;
  undo(): StoreMutationResult;
  redo(): StoreMutationResult;
  reset(count: number): StoreMutationResult;
  replaceState(next: GameState): StoreMutationResult;
  run(mutator: (state: GameState) => ExternalValue | void): RunOutcome;
  previewDuplicateCopy(text?: string): DuplicateRecovery | null;
  importGame(text: string): { ok: true } | { ok: false; error: string };
  exportGame(notes?: string): string;
  getSnapshot(): GameSnapshot;
  subscribe(listener: () => void): () => void;
  canUndo(): boolean;
  /** Why undo is off although the save carries commands, for the button hint. */
  undoBlockedReason(): "journal-dependency" | null;
  canRedo(): boolean;
  hasLocalChanges(): boolean;
  clearSaveError(): void;
  dispose(): void;
}

function serialize(value: GameState): string {
  return JSON.stringify({ ...value, storageError: null });
}

function replaceContents(target: GameState, source: GameState): void {
  if (target === source) return;

  for (const key of Object.keys(target)) Reflect.deleteProperty(target, key);
  copyOwnProperties(target, source);
}

function clone(value: ValidatedState): ValidatedState {
  return cloneValidated(value);
}

function validateCandidate(
  value: ExternalValue,
): { ok: true; state: ValidatedState } | { ok: false; error: string } {
  const outcome = validatedFromUnknown(value, validateState);

  if (!outcome.ok) {
    return { ok: false, error: outcome.errors.map((problem) => problem.message).join(" ") };
  }

  let violations: string[];

  try {
    violations = checkInvariants(outcome.state);
  } catch (error) {
    violations = [error instanceof Error ? error.message : String(error)];
  }

  if (violations.length) return { ok: false, error: violations.join(" ") };

  return { ok: true, state: outcome.state };
}

export function createGameStore(ports: StorePorts): GameStore {
  const { storage, clock, ids } = ports;
  const lifecyclePorts = { clock: { now: () => clock.now().toISOString() } };
  const listeners = new Set<() => void>();
  // Undo and redo are journal replays; only the legacy run(mutator) path keeps
  // one pre-mutation snapshot because an arbitrary mutation cannot be replayed.
  const redoStack: { entry: JournalEntry; index: number }[] = [];
  let legacyUndo: { state: ValidatedState; floor: number } | null = null;

  const loadStatus: LoadStatus = {
    ok: true,
    error: null,
    backupKey: null,
    migrated: false,
    failedFallbackKey: null,
  };

  let save: SaveStatus = { status: "saved" };
  let viewVersion = 0;
  const pendingBackups = new Set<string>();
  // Tie recovery to the exact rejected primary, never to the last UI error.
  // A failed import can replace that error without replacing a single byte.
  let duplicatePrimary: string | null = null;
  // A retired/ambiguous draft or invalid recorded history may not be rebased
  // at its visible snapshot or automatically overwritten by a fresh game.
  let protectedJournalPrimary: string | null = null;

  const loaded = load();
  const state = loaded.state;
  let diskSnapshot = loaded.disk;
  let cleanSnapshot = serialize(state);
  let needsRepairSave = loadedStateNeedsSaving();
  let savedRevision = loaded.revision;
  // Commands that arrived with the load are undoable only when replaying them
  // rebuilds the saved state; otherwise they stay read-only history.
  let undoFloor = undoFloorFor(state);

  let snapshot = build();

  const stopWatching = storage.watch(() => {
    // Another window wrote; adopt only when this window has nothing pending.
    if (hasLocalEdits()) return;
    let raw: string | null;

    try {
      raw = storage.readRaw();
    } catch {
      return;
    }

    reload(raw);
  });

  function build(): GameSnapshot {
    const current: GameSnapshot = {
      state,
      duplicateSave: duplicatePrimary !== null,
      gameRevision: Number(state.revision) || 0,
      viewVersion,
      save,
    };

    return protectedJournalPrimary !== null
      ? { ...current, incompatibleJournalSave: true }
      : current;
  }

  function publish(): void {
    viewVersion += 1;
    snapshot = build();

    // Snapshot: a listener may unsubscribe while the others run.
    for (const listener of Array.from(listeners)) {
      try {
        listener();
      } catch {
        // One failing listener must not block the others or the transaction.
      }
    }
  }

  function clearLoadStatus(): void {
    Object.assign(loadStatus, {
      ok: true,
      error: null,
      backupKey: null,
      migrated: false,
      failedFallbackKey: null,
    });
    save = { status: "saved" };
  }

  function load() {
    clearLoadStatus();
    let raw: string | null = null;
    let readError = false;

    try {
      raw = storage.readRaw();
    } catch {
      readError = true;
    }

    if (!raw && !readError) {
      // A corrupt v3 key must not hide a valid v2 key: try each legacy key in
      // priority order and keep the unreadable originals for recovery.
      let lastFailure: { value: string; message: string } | null = null;

      for (const fallback of readFallbacks()) {
        // An empty primary still has an original value. Preserve it before
        // migrating the legacy game into its slot.
        if (raw === "") pendingBackups.add(raw);
        let fallbackValue: ExternalValue;

        try {
          fallbackValue = JSON.parse(fallback.value);
        } catch (error) {
          lastFailure = {
            value: fallback.value,
            message:
              "Could not parse the legacy save at " +
              fallback.key +
              ": " +
              (error instanceof Error ? error.message : String(error)),
          };
          loadStatus.failedFallbackKey = fallback.key;
          continue;
        }

        const outcome = parseSaved(fallbackValue);

        if (!outcome.ok) {
          lastFailure = {
            value: fallback.value,
            message: fallback.key + ": " + outcomeMessage(outcome),
          };
          loadStatus.failedFallbackKey = fallback.key;
          continue;
        }

        loadStatus.migrated = true;
        const text = serialize(outcome.state);

        try {
          if (!ensurePrimaryBackups()) throw new Error("Free space for the damaged game backup.");
          storage.write(text);
          raw = text;
        } catch (error) {
          recordSaveFailure(
            outcome.state,
            "Could not save the migrated game: " +
              (error instanceof Error ? error.message : String(error)),
          );
        }

        return {
          state: outcome.state,
          disk: raw,
          revision: Number(outcome.state.revision) || 0,
        };
      }

      if (lastFailure) return fresh(lastFailure.message, raw, lastFailure.value);
    }

    if (raw === null) return fresh(readError ? "Could not read the saved game." : null, raw);
    const loaded = readPrimary(raw);

    return loaded.ok ? loaded : fresh(loaded.error, raw, raw, loaded.journalRejected);
  }

  function readPrimary(raw: string) {
    let parsed: ExternalValue;

    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      return {
        ok: false,
        error:
          "Could not parse the saved game: " +
          (error instanceof Error ? error.message : String(error)),
        journalRejected: false,
      } as const;
    }

    const outcome = parseSaved(parsed);

    if (!outcome.ok)
      return {
        ok: false,
        error: outcomeMessage(outcome),
        journalRejected: outcome.errors.some((problem) => problem.code === "journal-invalid"),
      } as const;

    return {
      ok: true,
      state: outcome.state,
      disk: raw,
      revision: Number(outcome.state.revision) || 0,
    } as const;
  }

  // A saved value may be a v2/v3 legacy record; importGame migrates it and
  // validateState proves the result before it reaches the store.
  function parseSaved(value: ExternalValue): ReturnType<typeof validatedFromUnknown> {
    const imported = importGame(value, lifecyclePorts);

    if (!imported.ok) {
      return {
        ok: false,
        errors: [{ code: imported.errorCode ?? "import-failed", message: imported.error }],
      };
    }

    const validated = validatedFromUnknown(imported.state, validateState);

    if (!validated.ok) return validated;
    const integrity = startupJournalIntegrity(validated.state);

    return integrity
      ? { ok: false, errors: [{ code: "journal-invalid", message: integrity }] }
      : validated;
  }

  function readFallbacks(): { key: string; value: string }[] {
    try {
      if (storage.readFallbacks !== undefined) return storage.readFallbacks();
      const one = storage.readFallback ? storage.readFallback() : null;

      return one ? [{ key: "legacy", value: one.value }] : [];
    } catch {
      return [];
    }
  }

  function outcomeMessage(outcome: { errors: { message: string }[] }): string {
    return outcome.errors.map((error) => error.message).join(" ");
  }

  function fresh(
    error: string | null,
    disk: string | null,
    corruptRaw = disk,
    journalRejected = false,
  ) {
    const created = validatedFromUnknown(createGame(8, lifecyclePorts), validateState);

    if (!created.ok) throw new Error("A fresh game failed validation: " + outcomeMessage(created));

    if (corruptRaw !== null)
      reportDamage(created.state, error, corruptRaw, corruptRaw === disk, journalRejected);
    else if (error) {
      Object.assign(loadStatus, { ok: false, error });
      created.state.storageError = error;
    }

    return {
      state: created.state,
      disk,
      revision: Number(created.state.revision) || 0,
    };
  }

  function reportDamage(
    game: GameState,
    error: string | null,
    raw: string,
    primary: boolean,
    journalRejected = false,
  ) {
    if (primary) {
      duplicatePrimary = error?.startsWith(DUPLICATE_HOLDER) ? raw : null;
      protectedJournalPrimary = journalRejected ? raw : null;
    }

    const backupKey = storage.backup(raw);

    // A legacy key remains on disk. Distinct damaged primaries can arrive
    // while quota is full, so retain each until its copy has been written.
    if (backupKey) pendingBackups.delete(raw);
    else if (primary) pendingBackups.add(raw);

    const message =
      (error || "Saved game is corrupt.") +
      (backupKey
        ? " The original value is kept as " + backupKey + "."
        : " The browser did not allow a backup.");

    Object.assign(loadStatus, { ok: false, error: message, backupKey });
    game.storageError = message;
  }

  function ensurePrimaryBackups(): boolean {
    for (const raw of pendingBackups) {
      const key = storage.backup(raw);

      if (!key) return false;
      loadStatus.backupKey = key;
      pendingBackups.delete(raw);
    }

    return true;
  }

  // The caller finishes its undo/redo bookkeeping before publishing success.
  function writeGame(markFailing = true, next = state, explicitReplacement = false): SaveOutcome {
    let failure: string;

    try {
      const raw = storage.readRaw();

      if (raw !== diskSnapshot) {
        // A command drafted before the first disk write belongs to this
        // window's initial game. Adopt the winner without replaying the command.
        if (next !== state && diskSnapshot === null && !hasLocalChanges() && reload(raw, true)) {
          return {
            ok: false,
            error: "Another tab saved the game first. Review the loaded game and try again.",
          };
        }

        failure = "Another tab changed this game. Reload before continuing.";
      } else if (protectedJournalPrimary !== null && !explicitReplacement) {
        failure =
          "The saved journal cannot be replayed safely. Import a valid save or start a new game.";
      } else if (!ensurePrimaryBackups()) {
        failure = "Free space for the damaged game backup and try saving again.";
      } else {
        const savedGame = {
          ...next,
          updatedAt: clock.now().toISOString(),
          revision: savedRevision + 1,
          storageError: null,
        };

        const text = JSON.stringify(savedGame);
        storage.write(text);
        replaceContents(state, savedGame);
        diskSnapshot = text;
        duplicatePrimary = null;
        protectedJournalPrimary = null;
        cleanSnapshot = text;
        needsRepairSave = false;
        savedRevision = savedGame.revision;
        save = { status: "saved" };
        Object.assign(loadStatus, { ok: true, error: null });

        return { ok: true, error: null };
      }
    } catch (error) {
      failure =
        "Could not save the game: " +
        (error instanceof Error ? error.message : String(error)) +
        ". Export your game.";
    }

    if (markFailing) markFailed(failure);

    return { ok: false, error: failure };
  }

  function recordSaveFailure(target: GameState, message: string): void {
    target.storageError = message;
    Object.assign(loadStatus, { ok: false, error: message });
    save = {
      status: "failed",
      errorCode: "persist-failed",
      error: message,
      at: clock.now().toISOString(),
    };
  }

  function markFailed(message: string): void {
    const same = save.status === "failed" && save.error === message;
    recordSaveFailure(state, message);

    if (!same) publish();
  }

  // A loaded journal that rebuilds the saved state is real history. A journal
  // that does not (repaired, migrated or coalesced) stays outside undo.
  function undoFloorFor(target: GameState): number {
    const entries = target.journal?.entries?.length || 0;

    return entries > 0 && journalIntegrity(target) === null ? 0 : entries;
  }

  function effectiveUndoFloor(): number {
    // A verified historical prefix is a rewind boundary, not a divergent
    // journal that dispatch should rebase or mark read-only again on reload.
    return Math.max(undoFloor, historicalSmallMarionetteUndoFloor(state.journal));
  }

  function undoIndex(): number {
    const entries = state.journal?.entries || [];
    const floor = effectiveUndoFloor();

    for (let index = entries.length - 1; index >= floor; index -= 1) {
      const entry = entries[index];

      if (entry && entry.undoable !== false) return index;
    }

    return -1;
  }

  function failMutation(message: string): StoreMutationResult {
    return { ok: false, errorCode: "persist-failed", error: message, snapshot };
  }

  function runReplacement(next: GameState, source: "import" | "fresh"): StoreMutationResult {
    const validation = validateCandidate(next);

    if (!validation.ok) {
      return { ok: false, errorCode: "persist-failed", error: validation.error, snapshot };
    }

    const before = clone(state);
    const floorBefore = undoFloor;
    replaceContents(state, validation.state);
    resetUndoHistory(state, source);
    undoFloor = 0;
    const saved = writeGame(false, state, true);

    if (!saved.ok) {
      replaceContents(state, before);
      undoFloor = floorBefore;
      markFailed(saved.error || "Could not save.");

      return failMutation(saved.error || "Could not save.");
    }

    legacyUndo = null;
    redoStack.length = 0;
    publish();

    return { ok: true, snapshot };
  }

  function reload(raw: string | null, validPrimaryOnly = false): boolean {
    if (raw === diskSnapshot) return false;
    const primary = raw === null ? null : readPrimary(raw);
    let next;

    if (raw !== null && primary && !primary.ok) {
      if (validPrimaryOnly) return false;
      // Keep the playable state and its history available for export or
      // repair. A write must still match these bytes and preserve a copy.
      diskSnapshot = raw;
      reportDamage(state, primary.error, raw, true, primary.journalRejected);
      needsRepairSave = duplicatePrimary === null && protectedJournalPrimary === null;
      publish();

      return true;
    }

    if (ports.canAdoptExternal?.(primary?.ok ? primary.state : null) === false) return false;

    if (primary?.ok) {
      duplicatePrimary = null;
      protectedJournalPrimary = null;
      next = primary;

      if (ensurePrimaryBackups()) clearLoadStatus();
      else next.state.storageError = loadStatus.error;
    } else {
      if (validPrimaryOnly) return false;
      duplicatePrimary = null;
      protectedJournalPrimary = null;

      if (!ensurePrimaryBackups()) {
        diskSnapshot = null;
        needsRepairSave = true;
        publish();

        return true;
      }

      next = load();
    }

    replaceContents(state, next.state);
    diskSnapshot = next.disk;
    cleanSnapshot = serialize(state);
    needsRepairSave = loadedStateNeedsSaving();
    savedRevision = next.revision;
    // A save adopted from another window is that window's history: only the
    // initial load may undo a replayable journal.
    undoFloor = state.journal?.entries?.length || 0;
    legacyUndo = null;
    redoStack.length = 0;
    publish();

    return true;
  }

  function loadedStateNeedsSaving(): boolean {
    // Do not auto-save the placeholder over a recoverable primary (#893).
    if (duplicatePrimary !== null || protectedJournalPrimary !== null) return false;

    if (diskSnapshot === null) return !loadStatus.ok;

    try {
      // SAFETY: diskSnapshot is text this store serialized from a validated state or the
      // loaded primary save; serialize only reads top-level state fields for comparison.
      return serialize(JSON.parse(diskSnapshot) as GameState) !== cleanSnapshot;
    } catch {
      return true;
    }
  }

  function hasLocalEdits(): boolean {
    // Normalizing an older save does not make the window a competing editor.
    // A failed first write still owns its in-memory recovery session.
    return (
      (diskSnapshot === null && save.status === "failed") || serialize(state) !== cleanSnapshot
    );
  }

  function hasLocalChanges(): boolean {
    return needsRepairSave || pendingBackups.size > 0 || hasLocalEdits();
  }

  return {
    state,
    get loadStatus() {
      return loadStatus;
    },

    prepare(input) {
      return prepareCommand(input, {
        ids,
        clock,
        rulesetVersion: RULESET_VERSION,
        supportedRulesetVersions: SUPPORTED_RULESET_VERSIONS,
      });
    },

    nextCommandId() {
      return ids.next();
    },

    preview(command) {
      return asDomainOutcome(previewCommand(state, command));
    },

    dispatch(command): DispatchResult {
      // applyCommand checks identity, validates and edits its own deep draft.
      // Its destination receives new top-level fields only after those checks.
      // An imported game may also arrive via another tab. Adopt a verified
      // journal read-only rather than erasing the previous nights' reveals.
      // Only a divergent journal needs a new base at the visible state.
      const rebase = undoFloor > 0;
      const next = rebase ? clone(state) : { ...state };

      if (rebase) {
        next.applied = next.applied || {};
        resetUndoHistory(next, journalIntegrity(state) === null ? "import" : "fresh");
      }

      const outcome = asDomainOutcome(applyCommand(next, command));

      if (outcome.status !== "allowed")
        return outcome.status === "rejected" ? { ...outcome, persisted: false } : outcome;

      if (outcome.idempotent) return { ...outcome, persisted: true };

      const saved = writeGame(
        true,
        next,
        command.type === "newGame" || command.type === "importGame",
      );

      if (!saved.ok) {
        return {
          status: "rejected",
          id: command.id,
          type: command.type,
          reason: saved.error || "Could not save.",
          errorCode: "persist-failed",
          errors: null,
          persisted: false,
        };
      }

      if (outcome.resetHistory) {
        undoFloor = 0;
        legacyUndo = null;
        redoStack.length = 0;
      } else {
        if (rebase) undoFloor = 0;

        if (outcome.undoable !== false) {
          // A record-only command (notes, review, secret normalisation) changes
          // the state without adding a history step, so it must not destroy the
          // forward step.
          redoStack.length = 0;
        }
      }

      publish();

      return { ...outcome, persisted: true };
    },

    persist() {
      // A blocked backup can make saveIfNeeded retry. Only retry the backup:
      // the placeholder is not a replacement for this unchanged original.
      if ((duplicatePrimary !== null || protectedJournalPrimary !== null) && !hasLocalEdits()) {
        try {
          if (ensurePrimaryBackups()) return { ok: true, error: null };
        } catch {
          // Keep the existing diagnostic and private recovery action visible.
        }

        return {
          ok: false,
          error:
            loadStatus.error ??
            (protectedJournalPrimary !== null
              ? "The saved journal cannot be replayed safely."
              : DUPLICATE_HOLDER),
        };
      }

      const saved = writeGame();

      if (saved.ok) publish();

      return saved;
    },

    undo(): StoreMutationResult {
      const index = undoIndex();

      if (index === -1) {
        if (!legacyUndo) {
          return { ok: false, errorCode: "nothing-to-undo", error: "Nothing to undo.", snapshot };
        }

        const before = clone(state);
        replaceContents(state, legacyUndo.state);
        state.storageError = null;
        const saved = writeGame(false);

        if (!saved.ok) {
          replaceContents(state, before);
          markFailed(saved.error || "Could not save.");

          return failMutation(saved.error || "Could not save.");
        }

        undoFloor = legacyUndo.floor;
        legacyUndo = null;
        redoStack.length = 0;
        publish();

        return { ok: true, snapshot };
      }

      const journal = state.journal;
      const entries = journal.entries.slice();
      const entry = entries.splice(index, 1)[0];

      if (!entry) {
        return { ok: false, errorCode: "nothing-to-undo", error: "Nothing to undo.", snapshot };
      }

      const applied = { ...state.applied };
      delete applied[entry.id];
      const replayed = replay({ base: journal.base, entries });

      if (!replayed.ok) {
        return { ok: false, errorCode: "journal-dependency", error: replayed.error, snapshot };
      }

      replayed.state.applied = { ...applied, ...replayed.state.applied };
      const before = clone(state);
      replaceContents(state, replayed.state);
      state.storageError = null;
      const saved = writeGame(false);

      if (!saved.ok) {
        replaceContents(state, before);
        markFailed(saved.error || "Could not save.");

        return failMutation(saved.error || "Could not save.");
      }

      redoStack.push({ entry, index });
      publish();

      return { ok: true, snapshot };
    },

    redo(): StoreMutationResult {
      const item = redoStack.at(-1);

      if (!item) {
        return { ok: false, errorCode: "nothing-to-redo", error: "Nothing to redo.", snapshot };
      }

      const journal = state.journal;
      const entries = journal.entries.slice();
      entries.splice(item.index, 0, item.entry);
      const replayed = replay({ base: journal.base, entries });

      if (!replayed.ok) {
        return { ok: false, errorCode: "journal-dependency", error: replayed.error, snapshot };
      }

      replayed.state.applied = { ...state.applied, ...replayed.state.applied };
      const before = clone(state);
      replaceContents(state, replayed.state);
      state.storageError = null;
      const saved = writeGame(false);

      if (!saved.ok) {
        replaceContents(state, before);
        markFailed(saved.error || "Could not save.");

        return failMutation(saved.error || "Could not save.");
      }

      redoStack.pop();
      publish();

      return { ok: true, snapshot };
    },

    reset(count: number) {
      return runReplacement(createGame(count, lifecyclePorts), "fresh");
    },

    replaceState(next: GameState) {
      return runReplacement(next, "fresh");
    },

    run(mutator): RunOutcome {
      const before = clone(state);
      const floorBefore = undoFloor;
      const undoBefore = legacyUndo;
      const redoBefore = [...redoStack];

      try {
        const result = mutator(state);

        const rejected = isExternalRecord(result) && result.ok === false;

        if (rejected) {
          replaceContents(state, before);

          return { ok: false, error: "Rejected.", persisted: false, result };
        }

        const validation = validateCandidate(state);

        if (!validation.ok) {
          replaceContents(state, before);

          return { ok: false, error: validation.error, persisted: false, result };
        }

        // Legacy escape hatch: an arbitrary mutation cannot be replayed, so it
        // keeps one snapshot and starts a fresh journal at the mutated state.
        resetUndoHistory(state, "fresh");
        legacyUndo = { state: before, floor: floorBefore };
        redoStack.length = 0;
        undoFloor = 0;
        const saved = writeGame(false);

        if (!saved.ok) {
          replaceContents(state, before);
          undoFloor = floorBefore;
          legacyUndo = undoBefore;
          redoStack.splice(0, redoStack.length, ...redoBefore);
          markFailed(saved.error || "Could not save.");

          return { ok: false, error: saved.error, persisted: false, result };
        }

        publish();

        return { ok: true, error: saved.error, persisted: true, result };
      } catch (error) {
        replaceContents(state, before);
        undoFloor = floorBefore;
        legacyUndo = undoBefore;
        redoStack.splice(0, redoStack.length, ...redoBefore);

        return {
          ok: false,
          error: error instanceof Error ? error.message : String(error),
          persisted: false,
        };
      }
    },

    previewDuplicateCopy(text) {
      if (text !== undefined) return inspectDuplicate(text, lifecyclePorts, ids, () => true);
      const raw = duplicatePrimary;

      if (raw === null) return null;

      return inspectDuplicate(
        raw,
        lifecyclePorts,
        ids,
        () => duplicatePrimary === raw && diskSnapshot === raw && storage.readRaw() === raw,
      );
    },

    importGame(text: string) {
      const imported = importGame(text, lifecyclePorts);

      if (!imported.ok) return imported;
      const integrity = journalIntegrity(imported.state);

      if (integrity) return { ok: false, error: integrity };
      const result = runReplacement(imported.state, "import");

      return result.ok ? { ok: true } : { ok: false, error: result.error };
    },

    exportGame(notes = state.notes) {
      if (notes === state.notes) return exportGame(state, lifecyclePorts);
      // The pending editor text belongs in the backup's journal as well as
      // its state, so importing or replaying the exported game recovers it.
      const backup = { ...state, storageError: null };

      const result = applyCommand(backup, {
        id: ids.next(),
        at: clock.now().toISOString(),
        type: "setNotes",
        payload: { notes },
        rulesetVersion: RULESET_VERSION,
      });

      if (result.status !== "allowed") throw new Error(result.reason);

      return exportGame(backup, lifecyclePorts);
    },

    getSnapshot() {
      return snapshot;
    },

    subscribe(listener) {
      listeners.add(listener);

      return () => listeners.delete(listener);
    },

    canUndo() {
      return undoIndex() !== -1 || legacyUndo !== null;
    },

    undoBlockedReason() {
      if (undoIndex() !== -1 || legacyUndo !== null) return null;
      const floor = effectiveUndoFloor();
      const loaded = (state.journal?.entries || []).slice(0, floor);

      return floor > 0 && loaded.some((entry) => entry.undoable !== false)
        ? "journal-dependency"
        : null;
    },

    canRedo() {
      return redoStack.length > 0;
    },

    hasLocalChanges,

    clearSaveError() {
      if (pendingBackups.size || protectedJournalPrimary !== null) return;
      state.storageError = null;
      Object.assign(loadStatus, { ok: true, error: null });
      const wasFailed = save.status === "failed";
      save = { status: "saved" };

      if (wasFailed) publish();
    },

    dispose() {
      listeners.clear();
      stopWatching();
    },
  };
}
