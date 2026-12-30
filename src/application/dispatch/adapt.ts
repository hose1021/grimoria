// The legacy command shape is the outer boundary of the migration: screens and
// the existing test suite still produce it, so it is mapped into the typed
// input without losing the identity a caller already supplied.
import { isNumber } from "../../core/model/external.ts";
import type { CommandInput } from "../../core/commands/contracts.ts";
import type { Command as LegacyCommand } from "../../core/model/types.ts";

export function toCommandInput(command: Omit<LegacyCommand, "id"> & { id?: string }): CommandInput {
  const payload = command.payload === undefined ? {} : command.payload;
  const input: ExternalRecord = { type: command.type, payload };

  if (command.id !== undefined) input.id = command.id;

  if (command.at !== undefined) {
    input.at = isNumber(command.at) ? new Date(command.at).toISOString() : command.at;
  }

  if (command.rulesetVersion !== undefined) input.rulesetVersion = String(command.rulesetVersion);

  // SAFETY: the legacy Command and CommandInput share the type/payload contract; the
  // optional boundary fields were converted to their serialized string forms above.
  return input as CommandInput;
}
