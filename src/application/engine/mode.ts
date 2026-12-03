// Resolves the stored `pg.engine` preference. The TypeScript engine stays the
// default; the owner approved the WASM selection on 2026-12-03 after the
// revised ADR 0006 release budgets passed. There is no fallback from a denied
// selection.

import { EngineError } from "./errors.ts";

/** Cutover approved by the owner on 2026-12-03 after the ADR 0006 rev. 3 gates. */
export const WASM_SELECTION_APPROVED = true;

export type EngineMode = "ts" | "wasm";

export const WASM_SELECTION_MESSAGE = "The WASM engine is not approved for production selection.";

export const UNKNOWN_SELECTION_MESSAGE = "Unknown engine selection.";

/** An absent preference means the TypeScript engine; any other value is checked exactly. */
export function resolveEngineMode(selection: string | null | undefined): EngineMode {
  if (selection === null || selection === undefined || selection === "ts") return "ts";
  if (selection === "wasm") {
    if (!WASM_SELECTION_APPROVED) {
      throw new EngineError("engine-unavailable", WASM_SELECTION_MESSAGE);
    }
    return "wasm";
  }
  throw new EngineError("engine-unavailable", UNKNOWN_SELECTION_MESSAGE);
}
