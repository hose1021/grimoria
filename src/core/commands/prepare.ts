// One identity per logical action: prepareCommand allocates (or preserves) the
// id, the timestamp and the ruleset version, and computes the fingerprint that
// binds the id to its content.
import type { Clock, IdSource } from "../ports/index.ts";
import type {
  CommandInput,
  CommandType,
  PrepareRejectionCode,
  PrepareResult,
  PreparedCommand,
} from "./contracts.ts";
import {
  COMMAND_TYPES,
  describePayloadProblem,
  isPlainObject,
  validatePayload,
} from "./contracts.ts";
import { isString } from "../model/external.ts";

const COMMAND_TYPE_SET = new Set<string>(COMMAND_TYPES);

export interface PreparePorts {
  ids: IdSource;
  clock: Clock;
  /** Stamped on a command that does not declare a version. */
  rulesetVersion: string;
  /** Versions this build accepts; anything else is rejected before state. */
  supportedRulesetVersions: ReadonlySet<string>;
}

function reject(errorCode: PrepareRejectionCode, reason: string): PrepareResult {
  return { ok: false, errorCode, reason };
}

function canonicalize(value: ExternalValue): ExternalValue {
  if (Array.isArray(value)) return value.map(canonicalize);

  if (isPlainObject(value)) {
    const out: ExternalRecord = {};

    for (const key of Object.keys(value).sort()) out[key] = canonicalize(value[key]);

    return out;
  }

  return value;
}

/** Canonical content hash input. The field order is fixed, not incidental. */
export function fingerprintOf(
  type: CommandType,
  payload: ExternalRecord,
  rulesetVersion: string,
): string {
  return JSON.stringify(canonicalize({ type, payload, rulesetVersion }));
}

export function isCommandType(value: unknown): value is CommandType {
  return isString(value) && COMMAND_TYPE_SET.has(value);
}

/** Validates a payload and returns the first problem mapped to a rejection code. */
export function payloadRejection(
  type: CommandType,
  payload: ExternalRecord,
): { code: PrepareRejectionCode; reason: string } | null {
  const problems = validatePayload(type, payload);

  if (!problems.length) return null;
  const first = problems[0];

  if (!first) return null;

  const code: PrepareRejectionCode =
    first.reason === "unknown"
      ? "command-payload-unknown-field"
      : first.reason === "missing"
        ? "command-payload"
        : "command-payload-type";

  return { code, reason: describePayloadProblem(type, first) };
}

export function prepareCommand(input: CommandInput, ports: PreparePorts): PrepareResult {
  if (!isPlainObject(input)) return reject("command-unknown", "Command is missing.");

  const type = input.type;

  if (!isCommandType(type)) return reject("command-unknown", `Unknown command: ${String(type)}`);

  const rawPayload = input.payload;

  if (rawPayload !== undefined && !isPlainObject(rawPayload)) {
    return reject("command-payload", "Command payload is not an object.");
  }

  const payload = isPlainObject(rawPayload) ? rawPayload : {};
  const payloadProblem = payloadRejection(type, payload);

  if (payloadProblem) return reject(payloadProblem.code, payloadProblem.reason);

  let id: string;

  if (input.id === undefined) {
    const generated = ports.ids.next();

    if (!isString(generated) || !generated.trim()) {
      return reject("command-missing-id", "The id source returned an empty id.");
    }

    id = generated;
  } else if (isString(input.id) && input.id.trim()) {
    id = input.id;
  } else {
    return reject("command-missing-id", "The command id is empty.");
  }

  let at: string;

  if (input.at === undefined) {
    const now = ports.clock.now();

    if (Number.isNaN(now.getTime()))
      return reject("command-at", "The clock returned an invalid date.");
    at = now.toISOString();
  } else if (isString(input.at) && input.at && !Number.isNaN(Date.parse(input.at))) {
    at = input.at;
  } else {
    return reject("command-at", "The command timestamp is invalid.");
  }

  const declaredVersion = input.rulesetVersion;
  const rulesetVersion = declaredVersion === undefined ? ports.rulesetVersion : declaredVersion;

  if (!isString(rulesetVersion) || !ports.supportedRulesetVersions.has(rulesetVersion)) {
    return reject(
      "ruleset-version-unsupported",
      `Unsupported ruleset version: ${String(rulesetVersion)}`,
    );
  }

  const fingerprint = fingerprintOf(type, payload, rulesetVersion);

  // SAFETY: validatePayload confirmed the payload matches this command type.
  const command = {
    id,
    type,
    payload,
    at,
    rulesetVersion,
    fingerprint,
  } as PreparedCommand;

  return { ok: true, command };
}
