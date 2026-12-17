import type { GameJournal, GameState } from "../model/types.ts";
import { importGame } from "../model/state.ts";
import type { ClockPort } from "../model/ports.ts";
import { canonicalState, fingerprintOf } from "./command-state.ts";
import { OLD_INTRO_KEY, oldMarionetteRecipient } from "./legacy-marionette.ts";
import {
  HARPY_MADNESS_RULESET_VERSION,
  RULESET_VERSION,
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
  if (
    state.phase !== "night" ||
    state.night.number !== 1 ||
    (state.order.length !== 5 && state.order.length !== 6) ||
    state.night.queue.some(
      (step) =>
        step.done || step.skipped || step.system === "minioninfo" || step.system === "demoninfo",
    )
  )
    return null;
  const hidden = state.order.find((id) => state.players[id]?.roleId === "marionette");
  return hidden && state.players[hidden]?.shownRoleId ? hidden : null;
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
    entries.some(
      (entry) =>
        entry.fingerprint !==
        fingerprintOf(
          {
            id: entry.id,
            type: entry.type,
            payload: entry.payload || {},
          },
          entry.rulesetVersion,
        ),
    )
  )
    return false;
  const wakes = modern.night.queue.filter(
    (step) =>
      step.kind === "role" &&
      step.actorId === hidden &&
      step.roleId === modern.players[hidden]?.shownRoleId,
  );
  if (wakes.length !== 1) return false;
  const old = {
    ...modern,
    night: { ...modern.night, queue: modern.night.queue.filter((step) => step !== wakes[0]) },
  };
  return JSON.stringify(canonicalState(old)) === JSON.stringify(canonicalState(state));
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
    !step.actorIds.some(
      (id) => typeof id === "string" && state.players[id]?.roleId === "marionette",
    )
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

export function importPlayableGame(
  value: unknown,
  ports?: ClockPort,
): ReturnType<typeof importGame> {
  const imported = importGame(value, ports);
  if (!imported.ok) return imported;
  const { state } = imported;
  if (state.journal?.base && hasOldPendingMarionetteWake(state)) {
    const modern = replay(state.journal);
    if (modern.ok && matchesPendingMarionetteWake(state, modern.state))
      state.night.queue = modern.state.night.queue;
  } else {
    const verified = verifiedSharedIntro(state);
    if (verified) state.journal = verified;
  }
  return imported;
}

/**
 * Proves that a state's journal rebuilds it. A journal with entries but no base
 * can never be proved, so an adopted state with one is rejected.
 */
export function journalIntegrity(state: GameState): string | null {
  const journal = state.journal;
  if (!journal) return null;
  const ambiguous = (journal.entries || []).some(
    (entry) => entry.rulesetVersion === SV_COMMAND_CONTRACTS_RULESET_VERSION,
  );
  const failure = ambiguous ? AMBIGUOUS_DRAFT : NON_REPRODUCING;
  if (!journal.base) {
    return journal.entries.length > 0 ? failure : null;
  }
  if (verifiedSharedIntro(state)) return null;
  const replayed = replay(journal);
  if (!replayed.ok) return ambiguous ? AMBIGUOUS_DRAFT : replayed.error;
  if (JSON.stringify(canonicalState(replayed.state)) !== JSON.stringify(canonicalState(state))) {
    return hasOldPendingMarionetteWake(state) && matchesPendingMarionetteWake(state, replayed.state)
      ? null
      : failure;
  }
  return null;
}
