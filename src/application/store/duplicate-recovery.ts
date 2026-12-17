// #893: an isolated copy, never a relaxation of the live import validator.
import { applyCommand, canonicalState, replay, RULESET_VERSION } from "../../core/engine/index.ts";
import { resetUndoHistory } from "../../core/engine/command-journal.ts";
import { importPlayableGame, journalIntegrity } from "../../core/engine/import-integrity.ts";
import { isSupportedRole } from "../../core/model/rules.ts";
import { clone, exportGame, validateState } from "../../core/model/state.ts";
import { validatedFromUnknown } from "../../core/model/validated.ts";
import type { ClockPort } from "../../core/model/ports.ts";
import type { IdSource } from "../../core/ports/index.ts";

export const DUPLICATE_HOLDER = "Duplicate living character.";

const unsupported = { status: "unavailable" } as const;
export type DuplicateRecovery =
  | typeof unsupported
  | {
      status: "ready";
      existingSeat: number;
      correctedSeat: number;
      duplicate: string;
      previous: string;
      download(reason: string): string | null;
    };

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// A normal import, including any unrelated failure, must keep its own path.
// No raw state crosses the boundary. The only proposed state comes from replay.
export function inspectDuplicate(
  text: string,
  ports: ClockPort,
  ids: IdSource,
  stillCurrent: () => boolean,
): DuplicateRecovery | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  const game =
    record(value) && value.format === "pocket-grimoire" && value.version === 4 ? value.game : value;
  if (!record(game) || game.v !== 4) return null;
  const checked = validatedFromUnknown(game, validateState);
  if (checked.ok || !checked.errors.some((problem) => problem.message === DUPLICATE_HOLDER))
    return null;
  if (checked.errors.length !== 1) return unsupported;
  try {
    const journal = game.journal;
    if (!record(journal) || !record(journal.base)) return unsupported;
    // Validate the independent clean base and the journal's structure first.
    const source = validatedFromUnknown({ ...journal.base, journal }, validateState);
    if (!source.ok) return unsupported;
    const history = source.state.journal;
    const last = history.entries.at(-1);
    const change = last?.payload?.change;
    if (
      last?.type !== "manualCorrection" ||
      !record(change) ||
      change.kind !== "role" ||
      typeof change.playerId !== "string" ||
      typeof change.reason !== "string" ||
      !change.reason.trim() ||
      Object.keys(change).some((key) => !["kind", "playerId", "value", "reason"].includes(key))
    )
      return unsupported;
    const id = change.playerId;
    const full = replay(history);
    if (!full.ok) return unsupported;
    // The store stamps revision/time at write. Compare everything else, even
    // notes, secret log, ledger, journal fingerprints and correction records.
    if (
      game.revision !== undefined &&
      (typeof game.revision !== "number" ||
        !Number.isSafeInteger(game.revision) ||
        game.revision < 0)
    )
      return unsupported;
    if (typeof game.updatedAt !== "string" || !Number.isFinite(Date.parse(game.updatedAt)))
      return unsupported;
    const expected = { ...full.state, updatedAt: game.updatedAt, revision: game.revision };
    if (JSON.stringify(expected) !== JSON.stringify(game)) return unsupported;
    const before = replay({ ...history, entries: history.entries.slice(0, -1) });
    if (!before.ok || !validatedFromUnknown(before.state, validateState).ok) return unsupported;
    const corrected = full.state.players[id];
    const previous = before.state.players[id]?.roleId;
    const duplicate = corrected?.roleId;
    const existing = Object.values(full.state.players).find(
      (other) => other.id !== id && other.alive && other.roleId === duplicate,
    );
    if (
      !corrected?.alive ||
      !existing ||
      !previous ||
      !duplicate ||
      change.value !== duplicate ||
      full.state.corrections.at(-1)?.at !== last.at ||
      previous === duplicate ||
      // A compensating correction records a new changedFrom. That can reopen
      // the Juggler's first day (day.ts) or change the Fang Gu's private
      // introduction order (reveal.ts). Do not even offer such a copy.
      previous === "juggler" ||
      previous === "fanggu" ||
      before.state.players[id]?.shownRoleId !== previous ||
      corrected.changedFrom !== previous ||
      !isSupportedRole(previous) ||
      !isSupportedRole(duplicate) ||
      Object.values(full.state.players).some((p) => p.alive && p.roleId === previous)
    )
      return unsupported;

    return {
      status: "ready",
      existingSeat: existing.seat,
      correctedSeat: corrected.seat,
      duplicate,
      previous,
      download(reason) {
        try {
          if (!stillCurrent() || !reason.trim()) return null;
          const copy = clone(full.state);
          const result = applyCommand(copy, {
            type: "manualCorrection",
            id: ids.next("recovery"),
            at: ports.clock.now(),
            rulesetVersion: RULESET_VERSION,
            payload: { change: { kind: "role", playerId: id, value: previous, reason } },
          });
          if (result.status !== "allowed" || result.idempotent) return null;
          // Refuse a guess if restoring a role would also change e.g. a secret
          // shown token, alignment, effect, or another player's ability.
          const check = clone(copy);
          check.players[id]!.changedFrom = before.state.players[id]!.changedFrom;
          if (
            JSON.stringify(canonicalState(check)) !== JSON.stringify(canonicalState(before.state))
          )
            return null;
          // The user must never be able to undo the repair back into an
          // unreadable intermediate state. Preserve all original commands.
          resetUndoHistory(copy, "import");
          const file = exportGame(copy, ports);
          const parsed = importPlayableGame(file, ports);
          return parsed.ok && journalIntegrity(parsed.state) === null ? file : null;
        } catch {
          return null;
        }
      },
    };
  } catch {
    return unsupported;
  }
}
