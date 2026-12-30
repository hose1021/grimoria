import type { GameJournal, GameState, JournalEntry } from "../model/types.ts";
import { isString } from "../model/external.ts";
import { importGame } from "../model/state.ts";
import type { ClockPort } from "../model/ports.ts";
import { canonicalState, fingerprintOf, sameValue } from "./command-state.ts";
import {
  OLD_INTRO_KEY,
  legacySmallMarionetteQueue,
  oldMarionetteRecipient,
  smallMarionetteInFirstNight,
} from "./legacy-marionette.ts";
import {
  HARPY_MADNESS_RULESET_VERSION,
  RULESET_VERSION,
  SUPPORTED_RULESET_VERSIONS,
  SV_COMMAND_CONTRACTS_RULESET_VERSION,
} from "./command-versions.ts";
import { isHistoricalIntro, legacyMarionetteQueue, replay } from "./replay.ts";

const NON_REPRODUCING = "The journal does not reproduce the saved state.";

const AMBIGUOUS_DRAFT =
  "Черновой журнал tb-bmr-snv-2026-12-06.11 имеет два несовместимых значения: " +
  "контракты команд #630 и объединённые правила #629. Этот журнал не воспроизводится " +
  "под выбранным значением .11. Исходный файл не изменён. Новые партии используют " +
  RULESET_VERSION +
  ".";

function unplayedSmallMarionette(state: GameState): string | null {
  return state.night.queue.some((step) => step.done || step.skipped)
    ? null
    : smallMarionetteInFirstNight(state);
}

// On a small table no introduction was ever due. A still-unplayed v0.22.3
// queue omitted the masked role's wake, not a recorded player decision.
function matchesPendingSmallMarionette(
  state: GameState,
  modern: GameState,
  hidden: string,
): boolean {
  if (
    unplayedSmallMarionette(modern) !== hidden ||
    state.night.queue.some((step) => step.actorId === hidden)
  )
    return false;
  const { entries } = state.journal;
  let start = entries.length - 1;

  while (
    start >= 0 &&
    entries[start]?.type !== "startGame" &&
    entries[start]?.type !== "startNight"
  )
    start--;

  if (
    start < 0 ||
    entries[start]?.rulesetVersion !== HARPY_MADNESS_RULESET_VERSION ||
    entries
      .slice(start + 1)
      .some((entry) => entry.type !== "setNotes" && entry.type !== "setReviewOpen") ||
    !originalFingerprintsMatch(state.journal)
  )
    return false;
  const legacy = legacySmallMarionetteQueue(modern);

  return Boolean(
    legacy && sameCanonical({ ...modern, night: { ...modern.night, queue: legacy } }, state),
  );
}

function hasOldPendingMarionetteWake(state: GameState): boolean {
  const hidden = unplayedSmallMarionette(state);

  if (hidden) return !state.night.queue.some((step) => step.actorId === hidden);
  const demon = state.night.queue.find((step) => step.system === "demoninfo");

  return Boolean(demon && oldMarionetteRecipient(state, demon, false));
}

// Rebuild the v0.22.3 queue from replay, not from the supplied actors.
// A prompt that was still pending may use the corrected wake order only
// if the old queue exactly reproduces the supplied canonical state.
function matchesPendingMarionetteWake(state: GameState, modern: GameState): boolean {
  const hidden = unplayedSmallMarionette(state);

  if (hidden) return matchesPendingSmallMarionette(state, modern, hidden);
  const shared = modern.night.queue.some((step) => step.system === "minioninfo");
  const legacy = legacyMarionetteQueue(modern, shared);

  if (!legacy) return false;
  const old = { ...modern, night: { ...modern.night, queue: legacy } };

  return JSON.stringify(canonicalState(old)) === JSON.stringify(canonicalState(state));
}

// When there was another Minion, the completion key and even the entire
// journal are identical on both releases. Never infer recipients from them.
// Verify the full canonical snapshot before keeping a replay hint on that
// entry, so removing the completion on undo also removes the hint.
function verifiedSharedIntro(state: GameState): GameJournal | null {
  if (state.night.number !== 1 || !state.journal?.base) return null;
  const step = state.night.queue.find((item) => item.key === OLD_INTRO_KEY);

  if (
    !step?.done ||
    !Array.isArray(step.actorIds) ||
    step.actorIds.length < 2 ||
    !step.actorIds.some((id) => isString(id) && state.players[id]?.roleId === "marionette")
  )
    return null;
  const { entries } = state.journal;
  const completion = entries.find(isHistoricalIntro);

  if (!completion || completion.legacySharedMarionette !== undefined) return null;

  const trial: GameJournal = {
    ...state.journal,
    entries: entries.map((entry) =>
      entry === completion ? { ...entry, legacySharedMarionette: true } : entry,
    ),
  };

  const historical = replay(trial);

  return historical.ok &&
    JSON.stringify(canonicalState(historical.state)) === JSON.stringify(canonicalState(state))
    ? trial
    : null;
}

function originalFingerprintsMatch(journal: GameJournal): boolean {
  return journal.entries.every(
    (entry) =>
      entry.fingerprint ===
      fingerprintOf(
        { id: entry.id, type: entry.type, payload: entry.payload || {} },
        entry.rulesetVersion,
      ),
  );
}

function sameCanonical(left: GameState, right: GameState): boolean {
  return JSON.stringify(canonicalState(left)) === JSON.stringify(canonicalState(right));
}

function isNightCompletion(entry: JournalEntry): boolean {
  return (
    (entry.type === "completeNightStep" ||
      entry.type === "completeStep" ||
      entry.type === "skipStep") &&
    isString(entry.payload?.key) &&
    entry.payload.key.startsWith("n1-")
  );
}

function hasSmallMarker(journal: GameJournal | null): boolean {
  return (journal?.entries || []).some((entry) => entry.legacySmallMarionette !== undefined);
}

// Don't let an undo cut away the original action that proved the historical
// queue. Entries written by the current engine after that prefix still undo.
export function historicalSmallMarionetteUndoFloor(journal: GameJournal): number {
  const index = journal.entries.findIndex((entry) => entry.legacySmallMarionette === true);

  if (index < 0) return 0;
  let end = index + 1;

  while (journal.entries[end]?.rulesetVersion === HARPY_MADNESS_RULESET_VERSION) end++;

  return end;
}

/** Validate already persisted marks on both browser storage and explicit import. */
function markedSmallMarionetteIntegrity(state: GameState): string | null {
  const journal = state.journal;
  const starter = journal.entries.findIndex((entry) => entry.legacySmallMarionette === true);
  const end = historicalSmallMarionetteUndoFloor(journal);

  if (
    !journal.base ||
    starter < 0 ||
    journal.entries.filter((entry) => entry.legacySmallMarionette !== undefined).length !== 1 ||
    !journal.entries.slice(starter + 1, end).some(isNightCompletion) ||
    !originalFingerprintsMatch(journal)
  )
    return NON_REPRODUCING;
  const reconstructed = replay(journal);

  if (!reconstructed.ok) return reconstructed.error;

  return sameCanonical(reconstructed.state, state) &&
    sameValue(reconstructed.state.log, state.log) &&
    sameValue(reconstructed.state.corrections, state.corrections)
    ? null
    : NON_REPRODUCING;
}

// The tagged releases can have the exact same journal here. Only the saved
// first-night queue, plus replayed outcomes and audit, proves the older wake
// schedule. A later snapshot without that evidence never gets this hint.
function verifiedPlayedSmallMarionette(state: GameState): GameJournal | null {
  const hidden = smallMarionetteInFirstNight(state);
  const journal = state.journal;

  if (!hidden || !journal?.base || state.night.queue.some((step) => step.actorId === hidden))
    return null;
  const entries = journal.entries;

  const starterIndex = entries.findIndex(
    (entry) => entry.type === "startGame" || entry.type === "startNight",
  );

  const starter = entries[starterIndex];

  if (
    starter?.rulesetVersion !== HARPY_MADNESS_RULESET_VERSION ||
    entries.some(
      (entry) =>
        entry.legacySmallMarionette !== undefined || entry.legacySharedMarionette !== undefined,
    ) ||
    !originalFingerprintsMatch(journal)
  )
    return null;
  const afterStart = entries.slice(starterIndex + 1);
  const completed = state.night.queue.filter((step) => step.done || step.skipped);

  if (
    afterStart.some((entry) => entry.rulesetVersion !== HARPY_MADNESS_RULESET_VERSION) ||
    !afterStart.some(
      (entry) =>
        isNightCompletion(entry) && completed.some((step) => step.key === entry.payload?.key),
    )
  )
    return null;

  const trial: GameJournal = {
    ...journal,
    entries: entries.map((entry) =>
      entry === starter ? { ...entry, legacySmallMarionette: true } : entry,
    ),
  };

  const historical = replay(trial);

  return historical.ok &&
    sameCanonical(historical.state, state) &&
    sameValue(historical.state.log, state.log) &&
    sameValue(historical.state.corrections, state.corrections)
    ? trial
    : null;
}

/** New Revolutionary state has no pre-journal source. A canonical replay must
 * establish it through actual validated commands from a marker-free base. */
function revolutionaryJournalIntegrity(state: GameState): string | null {
  if (!state.setup.revolutionary && !state.setup.revolutionaryManual) return null;
  const journal = state.journal;

  if (
    !journal?.base ||
    !journal.entries.length ||
    journal.base.setup.revolutionary ||
    journal.base.setup.revolutionaryManual
  )
    return NON_REPRODUCING;
  const reconstructed = replay(journal);

  return reconstructed.ok
    ? sameCanonical(reconstructed.state, state)
      ? null
      : NON_REPRODUCING
    : reconstructed.error;
}

export function importPlayableGame(
  value: ExternalValue,
  ports?: ClockPort,
): ReturnType<typeof importGame> {
  const imported = importGame(value, ports);

  if (!imported.ok) return imported;
  const { state } = imported;
  const revolutionaryError = revolutionaryJournalIntegrity(state);

  if (revolutionaryError)
    return { ok: false, error: revolutionaryError, errorCode: "journal-invalid" };

  if (hasSmallMarker(state.journal)) {
    const error = markedSmallMarionetteIntegrity(state);

    return error ? { ok: false, error, errorCode: "journal-invalid" } : imported;
  }

  if (state.journal?.base && hasOldPendingMarionetteWake(state)) {
    const modern = replay(state.journal);

    if (modern.ok && matchesPendingMarionetteWake(state, modern.state))
      state.night.queue = modern.state.night.queue;
  } else {
    const verified = verifiedSharedIntro(state);

    if (verified) state.journal = verified;
    else if (smallMarionetteInFirstNight(state) && state.journal?.base) {
      const ordinary = replay(state.journal);

      if (!ordinary.ok || !sameCanonical(ordinary.state, state)) {
        const historical = verifiedPlayedSmallMarionette(state);

        if (historical) state.journal = historical;
      }
    }
  }

  return imported;
}

/**
 * Browser storage normally accepts a supported legacy snapshot with an
 * unreproducible journal as read-only history. A retired/unknown version and
 * the ambiguous .11 draft are different: accepting either would silently
 * continue play under a ruleset that cannot reconstruct the saved commands.
 * Apply the same strict replay decision used by the explicit import boundary.
 */
export function startupJournalIntegrity(state: GameState): string | null {
  const needsProof = (state.journal?.entries || []).some((entry) => {
    // Runtime JSON is not constrained by JournalEntry's declared string type.
    // Only the legacy implicit (null/absent) identity is exempt from proof.
    const version = entry.rulesetVersion;

    return (
      version !== null &&
      version !== undefined &&
      (!isString(version) ||
        version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
        !SUPPORTED_RULESET_VERSIONS.has(version))
    );
  });

  return needsProof ? journalIntegrity(state) : null;
}

/**
 * Proves that a state's journal rebuilds it. A journal with entries but no base
 * can never be proved, so an adopted state with one is rejected.
 */
export function journalIntegrity(state: GameState): string | null {
  if (state.setup.revolutionary || state.setup.revolutionaryManual)
    return revolutionaryJournalIntegrity(state);
  const journal = state.journal;

  if (!journal) return null;

  if (hasSmallMarker(journal)) return markedSmallMarionetteIntegrity(state);

  const ambiguous = (journal.entries || []).some(
    (entry) => entry.rulesetVersion === SV_COMMAND_CONTRACTS_RULESET_VERSION,
  );

  const failure = ambiguous ? AMBIGUOUS_DRAFT : NON_REPRODUCING;

  if (!journal.base) {
    return journal.entries.length > 0 ? failure : null;
  }

  if (verifiedSharedIntro(state)) return null;
  const replayed = replay(journal);

  if (!replayed.ok) {
    if (verifiedPlayedSmallMarionette(state)) return null;

    return ambiguous ? AMBIGUOUS_DRAFT : replayed.error;
  }

  if (sameCanonical(replayed.state, state)) return null;

  if (hasOldPendingMarionetteWake(state) && matchesPendingMarionetteWake(state, replayed.state))
    return null;

  return verifiedPlayedSmallMarionette(state) ? null : failure;
}
