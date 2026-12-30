// The validated state is a nominal marker, not an access control: it stops an
// ordinary assignment of raw data, and it is produced only through a runtime
// validator. A cast still compiles, which is why the validator stays mandatory
// and the policy scan confines assertions to this module.
import { isObjectLike } from "./external.ts";

import type { GameState } from "./types.ts";

declare const validated: unique symbol;

export type ValidatedState = GameState & { readonly [validated]: true };

export interface ValidationProblem {
  code: string;
  message: string;
}

export type ValidationOutcome =
  | { ok: true; state: ValidatedState }
  | { ok: false; errors: ValidationProblem[] };

/** A runtime validator: it receives external data and returns messages, not a state. */
export type StateValidator = (value: ExternalValue) => string[];

export function validatedFromUnknown(
  value: ExternalValue,
  validate: StateValidator,
): ValidationOutcome {
  if (!isObjectLike(value)) {
    return { ok: false, errors: [{ code: "state-missing", message: "Saved game is missing." }] };
  }

  let problems: string[];

  try {
    problems = validate(value);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);

    return { ok: false, errors: [{ code: "state-validator-failed", message }] };
  }

  if (problems.length) {
    return {
      ok: false,
      errors: problems.map((message) => ({ code: "state-invalid", message })),
    };
  }

  // SAFETY: validate confirmed every required state invariant and reported no problems.
  return { ok: true, state: value as ValidatedState };
}

/** A structural copy that keeps the brand: the caller already holds a validated value. */
export function cloneValidated(state: ValidatedState): ValidatedState {
  // SAFETY: JSON round-trip preserves the validated data tree and its brand.
  return JSON.parse(JSON.stringify(state)) as ValidatedState;
}

/** A legacy record already proven to be an object; the migration normalizes every field. */
export function legacyRecord(value: ExternalRecord): GameState {
  // SAFETY: the legacy migration normalizes every field before validation.
  return value as GameState;
}

/** A legacy list whose entries the migration copies without re-typing. */
export function legacyArray<T>(value: ExternalValue[]): T[] {
  // SAFETY: callers filter and validate each legacy entry before use.
  return value as T[];
}
