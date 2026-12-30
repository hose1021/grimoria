// Deterministic replay of the command journal (issue #30).
//
// A journal is one base state plus the accepted commands in order. Replaying
// clones the base and applies each command through the same command path the
// live game used, with the entry's resolved `at` pinning the clock and the
// existing seeded PRNG derived from id, fingerprint and canonical state. The
// result is the saved state again, not a copy that merely resembles it.
import type {
  Command,
  DomainEvent,
  GameJournal,
  GameState,
  JournalEntry,
  NightStep,
} from "../model/types.ts";
import { isString } from "../model/external.ts";
import { clone, livingPlayers, placeJournal } from "../model/state.ts";
import { applyCommand } from "./commands.ts";
import { fingerprintOf } from "./command-state.ts";
import { HARPY_MADNESS_RULESET_VERSION } from "./command-versions.ts";
import { OLD_INTRO_KEY, legacySmallMarionetteQueue } from "./legacy-marionette.ts";
import { makeSystemStep, normalizeMixedQueue } from "./night.ts";
import { defaultRuntime } from "./runtime.ts";
import type { Runtime } from "./runtime.ts";

export type ReplayResult =
  | { ok: true; state: GameState; events: DomainEvent[] }
  | {
      ok: false;
      errorCode: "journal-invalid" | "journal-dependency";
      error: string;
      entryId: string | null;
      errors: string[] | null;
    };

function commandOf(entry: JournalEntry): Command {
  return {
    id: entry.id,
    type: entry.type,
    payload: entry.payload || {},
    at: entry.at,
    rulesetVersion: entry.rulesetVersion,
  };
}

export function isHistoricalIntro(entry: JournalEntry): boolean {
  return (
    (entry.type === "completeNightStep" || entry.type === "completeStep") &&
    entry.rulesetVersion === HARPY_MADNESS_RULESET_VERSION &&
    entry.payload?.key === OLD_INTRO_KEY &&
    entry.fingerprint === fingerprintOf(commandOf(entry), entry.rulesetVersion)
  );
}

// Reconstruct the obsolete first-night queue on a replay copy. That build
// omitted both the Demon's pointer and the Marionette's shown-role wake.
export function legacyMarionetteQueue(state: GameState, shared: boolean): NightStep[] | null {
  if (
    state.phase !== "night" ||
    state.night.number !== 1 ||
    !state.journal?.entries.some(
      (entry) =>
        (entry.type === "startGame" || entry.type === "startNight") &&
        entry.rulesetVersion === HARPY_MADNESS_RULESET_VERSION,
    )
  )
    return null;
  const queue = state.night.queue;
  const demon = queue.find((step) => step.system === "demoninfo");
  const id = demon?.marionetteId;
  const currentIntro = queue.find((step) => step.system === "minioninfo");

  if (
    !demon?.demonId ||
    demon.done ||
    !isString(id) ||
    state.players[id]?.roleId !== "marionette" ||
    Boolean(currentIntro) !== shared ||
    currentIntro?.done
  )
    return null;
  // The other Minions come from the trusted modern replay, never the backup.
  const others = currentIntro?.actorIds;

  if (shared && (!Array.isArray(others) || !others.length)) return null;
  const recipients = new Set([id, ...(Array.isArray(others) ? others : [])]);

  const actorIds = livingPlayers(state)
    .map((player) => player.id)
    .filter((player) => recipients.has(player));

  const intro = makeSystemStep(state, 1, "minioninfo", { actorIds, demonId: demon.demonId });

  const steps = queue
    .filter((step) => step !== currentIntro)
    .filter(
      (step) =>
        !(
          step.kind === "role" &&
          step.actorId === id &&
          step.roleId === state.players[id]?.shownRoleId &&
          !step.done
        ),
    )
    .map((step) => ({ ...step }));

  for (const step of steps) if (step.system === "demoninfo") delete step.marionetteId;

  return normalizeMixedQueue([intro, ...steps], 1);
}

/**
 * Rebuild the state from its journal. A journal entry that no longer applies is
 * a dependency failure: the recorded history cannot be reproduced as written.
 *
 * `state.applied` is rebuilt from the replayed entries. Journal coalescing can
 * remove a record-only id from the journal, so replay alone cannot recover that
 * id; the store carries its persisted ledger across undo/redo and reload.
 */
export function replay(journal: GameJournal, runtime: Runtime = defaultRuntime): ReplayResult {
  if (!journal || !Array.isArray(journal.entries)) {
    return {
      ok: false,
      errorCode: "journal-invalid",
      error: "Журнал команд отсутствует: воспроизведение невозможно.",
      entryId: null,
      errors: null,
    };
  }

  const base = journal.base || null;

  if (!base) {
    // An empty journal without a base has nothing to replay from. This is only
    // reachable from a hand-edited save, so report it, do not guess.
    return {
      ok: false,
      errorCode: "journal-invalid",
      error: "Журнал не содержит базового состояния: воспроизведение невозможно.",
      entryId: null,
      errors: null,
    };
  }

  const state = clone(base);
  // SAFETY: clone(base) returns a mutable GameState copy; journal is optional on GameState.
  delete (state as Partial<GameState>).journal;
  state.journal = { base: clone(base), entries: [] };
  state.applied = state.applied || {};

  // With a second Minion the versions wrote identical commands. Only use
  // shared recipients for the exact completion witnessed by the saved state.
  const intro = journal.entries.find(isHistoricalIntro);

  const firstStarter = journal.entries.find(
    (entry) => entry.type === "startGame" || entry.type === "startNight",
  );

  let restoredSharedIntro = false;
  const events: DomainEvent[] = [];

  for (const entry of journal.entries) {
    const wasNight = state.phase === "night";
    const result = applyCommand(state, commandOf(entry), runtime, "replay");

    if (result.status !== "allowed") {
      return {
        ok: false,
        errorCode: "journal-dependency",
        error:
          "Запись журнала «" +
          entry.id +
          "» не воспроизводится: " +
          ("reason" in result && result.reason ? result.reason : result.status),
        entryId: entry.id,
        errors: null,
      };
    }

    if (result.idempotent) {
      return {
        ok: false,
        errorCode: "journal-dependency",
        error: "Запись журнала «" + entry.id + "» уже была применена в базовом состоянии.",
        entryId: entry.id,
        errors: null,
      };
    }

    if (entry.legacySmallMarionette !== undefined) {
      const legacy = legacySmallMarionetteQueue(state);
      const recorded = state.journal.entries.at(-1);

      if (
        entry.legacySmallMarionette !== true ||
        entry !== firstStarter ||
        intro ||
        wasNight ||
        entry.rulesetVersion !== HARPY_MADNESS_RULESET_VERSION ||
        entry.fingerprint !== fingerprintOf(commandOf(entry), entry.rulesetVersion) ||
        recorded?.id !== entry.id ||
        !legacy
      ) {
        return {
          ok: false,
          errorCode: "journal-invalid",
          error: "Некорректная запись первой ночи Марионетки.",
          entryId: entry.id,
          errors: null,
        };
      }

      // Apply the historical queue before the first recorded move: it is
      // part of the seed, so dropping the wake after replay is not equivalent.
      state.night.queue = legacy;
      recorded.legacySmallMarionette = true;
    }

    if (entry.legacySharedMarionette !== undefined) {
      const recorded = state.journal.entries.at(-1);

      if (!restoredSharedIntro || entry !== intro || recorded?.id !== entry.id) {
        return {
          ok: false,
          errorCode: "journal-invalid",
          error: "Некорректное знакомство Приспешников.",
          entryId: entry.id,
          errors: null,
        };
      }

      recorded.legacySharedMarionette = true;
    }

    // Only a recorded completion proves the lone Minion woke in v0.22.3.
    // Undoing that command restores the safe modern start. Never expose
    // this queue to live command preparation or bypass a failed command.
    if (
      (entry.type === "startGame" || entry.type === "startNight") &&
      entry.rulesetVersion === HARPY_MADNESS_RULESET_VERSION &&
      intro
    ) {
      const legacy = legacyMarionetteQueue(state, intro.legacySharedMarionette === true);

      if (legacy) {
        state.night.queue = legacy;
        restoredSharedIntro = intro.legacySharedMarionette === true;
      }
    }

    // applyCommand derives undoability from the command type. Carry the
    // import boundary forward when undo/redo rebuilds a read-only prefix.
    const recorded = state.journal.entries.at(-1);

    if (entry.undoable === false && recorded && recorded.id === entry.id) recorded.undoable = false;
    events.push(...(result.events || []));
  }

  placeJournal(state, state.journal);

  return { ok: true, state, events };
}
