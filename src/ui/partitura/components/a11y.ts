// Accessible attribute helpers for the Partitura primitives. Keeping the
// relationships pure lets tests verify IDs and live semantics without a DOM.
export interface FieldA11yInput {
  id: string;
  hint?: string | undefined;
  error?: string | undefined;
}

export interface FieldA11y {
  hintId: string | null;
  errorId: string | null;
  describedBy: string | undefined;
  invalid: boolean;
}

export function fieldA11y({ id, hint, error }: FieldA11yInput): FieldA11y {
  const hintId = hint ? `${id}-hint` : null;
  const errorId = error ? `${id}-error` : null;
  const ids = [hintId, errorId].filter((value): value is string => value !== null);

  return {
    hintId,
    errorId,
    describedBy: ids.length ? ids.join(" ") : undefined,
    invalid: Boolean(error),
  };
}

export type LivePoliteness = "polite" | "assertive";

export function liveRegionAttributes(politeness: LivePoliteness = "polite") {
  return {
    role: politeness === "assertive" ? "alert" : "status",
    "aria-live": politeness,
    "aria-atomic": true,
  } as const;
}
