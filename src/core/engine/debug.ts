// The one explicit host-only debug command: replace the domain snapshot after
// the same validation as an imported save, while preserving journal bookkeeping
// so the command stays undoable, redoable and replayable.
import type { CommandPayloads } from "../commands/contracts.ts";
import { validateState, setOwnProperty } from "../model/state.ts";
import type { GameState } from "../model/types.ts";
import { validatedFromUnknown } from "../model/validated.ts";

const PRESERVED = {
  journal: true,
  applied: true,
  storageError: true,
  revision: true,
  migratedFrom: true,
} satisfies Record<string, true>;

export function debugState(state: GameState, payload: CommandPayloads["debugState"]) {
  const outcome = validatedFromUnknown(payload.state, validateState);

  if (!outcome.ok) {
    const errors = outcome.errors.map((problem) => problem.message);

    return {
      ok: false,
      errorCode: "debug-state-invalid",
      error: "Invalid debug snapshot: " + errors.join(" "),
      errors,
    };
  }

  const snapshot = outcome.state;

  for (const key of Object.keys(state)) {
    if (!Object.hasOwn(PRESERVED, key)) Reflect.deleteProperty(state, key);
  }

  for (const key of Object.keys(snapshot)) {
    if (Object.hasOwn(PRESERVED, key)) continue;
    setOwnProperty(state, key, snapshot[key]);
  }

  return { ok: true };
}
