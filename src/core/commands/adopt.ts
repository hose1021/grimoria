// Validates a prepared command that arrives as data (JSON, storage, a test).
// The type alone is never trusted: the envelope and its fingerprint are checked.
import type { CommandType, PrepareResult, PreparedCommand } from "./contracts.ts";
import { COMMAND_TYPES } from "./contracts.ts";
import { fingerprintOf, isCommandType, payloadRejection } from "./prepare.ts";
import { isPlainObject } from "./contracts.ts";
import { isString } from "../model/external.ts";

export interface AdoptPorts {
  supportedRulesetVersions: ReadonlySet<string>;
}

function reject(
  errorCode: Extract<PrepareResult, { ok: false }>["errorCode"],
  reason: string,
): PrepareResult {
  return { ok: false, errorCode, reason };
}

export function adoptPrepared(value: ExternalValue, ports: AdoptPorts): PrepareResult {
  if (!isPlainObject(value)) return reject("command-unknown", "Command is missing.");

  const type = value.type;

  if (!isCommandType(type)) return reject("command-unknown", `Unknown command: ${String(type)}`);

  const id = value.id;

  if (!isString(id) || !id.trim()) {
    return reject("command-missing-id", "The command id is missing or empty.");
  }

  const at = value.at;

  if (!isString(at) || !at || Number.isNaN(Date.parse(at))) {
    return reject("command-at", "The command timestamp is invalid.");
  }

  const version = value.rulesetVersion;

  if (!isString(version) || !ports.supportedRulesetVersions.has(version)) {
    return reject("ruleset-version-unsupported", `Unsupported ruleset version: ${String(version)}`);
  }

  const payload = value.payload;

  if (!isPlainObject(payload))
    return reject("command-payload", "Command payload is not an object.");
  const payloadProblem = payloadRejection(type, payload);

  if (payloadProblem) return reject(payloadProblem.code, payloadProblem.reason);

  const fingerprint = fingerprintOf(type, payload, version);

  if (value.fingerprint !== fingerprint) {
    return reject("command-fingerprint", "The command fingerprint does not match its content.");
  }

  // SAFETY: validatePayload confirmed the payload matches this command type.
  const command = {
    id,
    type,
    payload,
    at,
    rulesetVersion: version,
    fingerprint,
  } as PreparedCommand;

  return { ok: true, command };
}

export const SUPPORTED_COMMAND_TYPES: readonly CommandType[] = COMMAND_TYPES;
