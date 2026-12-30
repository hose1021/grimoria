import type { Command, GameState, JournalEntry } from "../model/types.ts";
import { clone } from "../model/state.ts";
import { RULESET_VERSION } from "./command-versions.ts";

export interface CommandMeta {
  undoable?: boolean;
  resetHistory?: boolean;
}

export function commandVersion(command: Command): string {
  return command.rulesetVersion == null ? RULESET_VERSION : String(command.rulesetVersion);
}

/**
 * Imported commands are needed to reconstruct night information, but the
 * Storyteller must not be able to undo past the replacement. Keep the verified
 * journal as a read-only prefix. Never record the import's JSON as a command.
 */
export function resetUndoHistory(state: GameState, source: "import" | "fresh"): void {
  if (source === "import" && state.journal?.entries.length) {
    for (const entry of state.journal.entries) entry.undoable = false;

    return;
  }

  const base = clone(state);
  // SAFETY: clone(state) returns a mutable GameState copy; journal is optional on GameState.
  delete (base as Partial<GameState>).journal;
  state.journal = { base, entries: [] };
}

export function recordJournalEntry(
  state: GameState,
  command: Command,
  meta: CommandMeta,
  version: string,
  fingerprint: string,
  at: string,
  undoable: boolean,
  base: GameState | null,
): void {
  if (meta.resetHistory) {
    resetUndoHistory(state, command.type === "importGame" ? "import" : "fresh");

    return;
  }

  const journal =
    state.journal && Array.isArray(state.journal.entries)
      ? state.journal
      : { base: null, entries: [] };

  if (!journal.base) journal.base = base;

  const entry: JournalEntry = {
    id: command.id,
    type: command.type,
    payload: clone(command.payload || {}),
    at,
    rulesetVersion: version,
    fingerprint,
    undoable,
  };

  // A record-only command (notes, review, secret normalization) changes the
  // state but does not need its own history step. Coalesce a trailing entry of
  // the same type so 300 keystrokes stay one replayable command.
  const last = journal.entries[journal.entries.length - 1];

  if (!undoable && last && last.undoable === false && last.type === command.type) {
    journal.entries[journal.entries.length - 1] = entry;
  } else {
    journal.entries.push(entry);
  }

  state.journal = journal;
}
