// Shared validated UI-variant preference switch. The production adapter
// swallows storage errors, so success is claimed only after a read-back and
// route resolution agree with the requested variant.
import type { PreferenceStore } from "../application/ports/index.ts";
import { PARTITURA_PREFERENCE, resolveUiVariant, type UiVariant } from "./ui-variant.ts";

export type UiVariantSwitchOutcome =
  | { ok: true; variant: UiVariant; value: "1" | "0" }
  | { ok: false; variant: UiVariant; reason: "invalid" | "readback" | "route" };

const VALUES: Record<UiVariant, "1" | "0"> = { classic: "0", partitura: "1" };

export function uiVariantValue(variant: UiVariant): "1" | "0" {
  return VALUES[variant];
}

export function switchUiVariant(
  preferences: Pick<PreferenceStore, "get" | "set">,
  variant: UiVariant,
  route: string,
): UiVariantSwitchOutcome {
  if (variant !== "classic" && variant !== "partitura") {
    return { ok: false, variant, reason: "invalid" };
  }

  const value = uiVariantValue(variant);

  try {
    preferences.set(PARTITURA_PREFERENCE, value);
  } catch {
    return { ok: false, variant, reason: "readback" };
  }

  let stored: string | null;

  try {
    stored = preferences.get(PARTITURA_PREFERENCE);
  } catch {
    return { ok: false, variant, reason: "readback" };
  }

  if (stored !== value) return { ok: false, variant, reason: "readback" };

  if (resolveUiVariant(stored, route) !== variant) {
    return { ok: false, variant, reason: "route" };
  }

  return { ok: true, variant, value };
}
