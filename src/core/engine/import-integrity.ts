import type { GameState } from "../model/types.ts";
import { importGame } from "../model/state.ts";
import type { ClockPort } from "../model/ports.ts";
import { canonicalState } from "./command-state.ts";
import { oldMarionetteRecipient } from "./legacy-marionette.ts";
import { RULESET_VERSION, SV_COMMAND_CONTRACTS_RULESET_VERSION } from "./command-versions.ts";
import { legacyMarionetteQueue, replay } from "./replay.ts";

const NON_REPRODUCING = "The journal does not reproduce the saved state.";
const AMBIGUOUS_DRAFT =
  "Черновой журнал tb-bmr-snv-2026-12-06.11 имеет два несовместимых значения: " +
  "контракты команд #630 и объединённые правила #629. Этот журнал не воспроизводится " +
  "под выбранным значением .11. Исходный файл не изменён. Новые партии используют " +
  RULESET_VERSION +
  ".";

function hasOldPendingIntro(state: GameState): boolean {
  const demon = state.night.queue.find((step) => step.system === "demoninfo");
  return Boolean(demon && oldMarionetteRecipient(state, demon, false));
}

// v0.22.3 did not record a command for a prompt that was still pending.
// Rebuild its exact old queue from the replay, not from the supplied actors.
// Only an exact match may continue with the safe v0.22.4 wake order.
function matchesPendingIntro(state: GameState, modern: GameState): boolean {
  const legacy = legacyMarionetteQueue(modern);
  if (!legacy) return false;
  const old = { ...modern, night: { ...modern.night, queue: legacy } };
  return JSON.stringify(canonicalState(old)) === JSON.stringify(canonicalState(state));
}

export function importPlayableGame(
  value: unknown,
  ports?: ClockPort,
): ReturnType<typeof importGame> {
  const imported = importGame(value, ports);
  if (!imported.ok) return imported;
  const { state } = imported;
  if (state.journal?.base && hasOldPendingIntro(state)) {
    const modern = replay(state.journal);
    if (modern.ok && matchesPendingIntro(state, modern.state))
      state.night.queue = modern.state.night.queue;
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
  const replayed = replay(journal);
  if (!replayed.ok) return ambiguous ? AMBIGUOUS_DRAFT : replayed.error;
  if (JSON.stringify(canonicalState(replayed.state)) !== JSON.stringify(canonicalState(state))) {
    return hasOldPendingIntro(state) && matchesPendingIntro(state, replayed.state) ? null : failure;
  }
  return null;
}
