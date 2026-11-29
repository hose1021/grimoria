import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

import { applyCommand, previewCommand, validateCommand } from "../src/core/engine/commands.ts";
import { replay } from "../src/core/engine/replay.ts";
import { canonicalState } from "../src/core/engine/command-state.ts";
import { hashString } from "../src/core/engine/runtime.ts";
import { createExecutionContext } from "../src/core/model/ports.ts";
import { prepareCommand } from "../src/core/commands/prepare.ts";
import {
  RULESET_VERSION,
  SUPPORTED_RULESET_VERSIONS,
} from "../src/core/engine/command-versions.ts";
import type { GameState } from "../src/core/model/types.ts";

const ROOT = new URL("..", import.meta.url).pathname;
const args = process.argv.slice(2);
const moduleIndex = args.indexOf("--module");
const modulePath = moduleIndex >= 0 ? args[moduleIndex + 1] : null;
const injectDivergence = args.includes("--inject-divergence");
assert.ok(modulePath, "usage: node scripts/kernel-parity.ts --module <generated.js>");
const generated = resolve(modulePath);
writeFileSync(join(dirname(generated), "package.json"), '{"type":"commonjs"}\n');
const wasm = createRequire(import.meta.url)(generated) as {
  kernel_canonical_state: (state: string) => string;
  kernel_hash: (value: string) => string;
  kernel_seed: (id: string, fingerprint: string, state: string) => string;
  kernel_prng: (seed: number, count: number) => string;
  kernel_id_suffixes: (seed: number, length: number, count: number) => string;
  dispatch: (
    version: number,
    operation: string,
    state: string,
    command: string,
    inputs: string,
  ) => string;
};

const LEGACY = readFileSync(
  join(ROOT, "src/core/engine/fixtures/legacy-setup-zero-game.json"),
  "utf8",
);
const base = JSON.parse(LEGACY) as GameState;
base.effects = [];

// Mirrors the oracle's private Mulberry32 helper; the suffix factory and
// command execution below are the real TypeScript implementations.
function seededRandom(seed: number): () => number {
  let value = seed >>> 0;
  return () => {
    value |= 0;
    value = (value + 0x6d2b79f5) | 0;
    let t = Math.imul(value ^ (value >>> 15), 1 | value);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function ports(timestamp: string, id: string) {
  return {
    ids: { next: () => id },
    clock: { now: () => new Date(timestamp) },
    rulesetVersion: RULESET_VERSION,
    supportedRulesetVersions: SUPPORTED_RULESET_VERSIONS,
  };
}

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function compare(label: string, expected: unknown, actual: unknown) {
  assert.deepEqual(actual, expected, label);
}

let checks = 0;
const timestamp = "2026-11-28T00:00:00.000Z";
const command = {
  id: "kernel-parity-notes",
  type: "setNotes",
  payload: { notes: "new" },
  at: timestamp,
};
const prepared = prepareCommand(command as never, ports(timestamp, "kernel-parity-notes"));
assert.equal(prepared.ok, true);
const fingerprint = prepared.ok ? prepared.command.fingerprint : "";

for (const [name, state] of [
  ["legacy", base],
  ["lone-surrogate-note", { ...base, notes: "a\ud800" }],
] as const) {
  const canonical = JSON.stringify(canonicalState(state));
  compare(`${name}: canonical`, canonical, wasm.kernel_canonical_state(JSON.stringify(state)));
  checks += 1;
  const hash = hashString(canonical) >>> 0;
  compare(`${name}: legacy hash`, hash, Number(wasm.kernel_hash(JSON.stringify(canonical))));
  checks += 1;
  const id = name === "lone-surrogate-note" ? "\ud800" : command.id;
  const seedText = id + "|" + fingerprint + "|" + hash;
  const seed = hashString(seedText) >>> 0;
  compare(
    `${name}: execution seed`,
    seed,
    Number(
      wasm.kernel_seed(JSON.stringify(id), JSON.stringify(fingerprint), JSON.stringify(state)),
    ),
  );
  checks += 1;
  const expectedRandom = seededRandom(seed);
  const expectedValues = Array.from({ length: 8 }, expectedRandom);
  compare(`${name}: prng`, expectedValues, JSON.parse(wasm.kernel_prng(seed, 8)));
  checks += 1;
  const suffixPorts = createExecutionContext(() => timestamp, seededRandom(seed));
  const expectedSuffixes = Array.from({ length: 8 }, () => suffixPorts.idFactory.suffix(4));
  compare(
    `${name}: id suffixes`,
    expectedSuffixes,
    JSON.parse(wasm.kernel_id_suffixes(seed, 4, 8)),
  );
  checks += 1;
}

// A reproducible seeded command sequence compares complete states and replay.
{
  const random = seededRandom(0x519);
  const sequenceBase = copy(base);
  sequenceBase.journal = { base: null, entries: [] };
  sequenceBase.applied = {};
  let tsState = copy(sequenceBase);
  let rustState = copy(sequenceBase);
  for (let index = 0; index < 6; index += 1) {
    const id = `seq-${index}-${Math.floor(random() * 36 ** 6)
      .toString(36)
      .padStart(6, "0")}`;
    const notes = `note-${index}`;
    const tsNotes = injectDivergence && index === 5 ? "diverged" : notes;
    const next = { id, type: "setNotes", payload: { notes: tsNotes }, at: timestamp };
    const rustNext = { ...next, payload: { notes } };
    const inputs = { timestamp, seed: "seed-sequence", id };
    const tsResult = applyCommand(tsState, next as never);
    const rust = JSON.parse(
      wasm.dispatch(
        1,
        "apply_command",
        JSON.stringify(rustState),
        JSON.stringify(rustNext),
        JSON.stringify(inputs),
      ),
    ) as { result: unknown; state: GameState };
    let detected = false;
    try {
      compare(`sequence ${index}: result`, tsResult, rust.result);
      compare(`sequence ${index}: state`, tsState, rust.state);
    } catch (error) {
      if (!injectDivergence || index !== 5) throw error;
      detected = true;
    }
    if (injectDivergence && index === 5) {
      assert.equal(detected, true, "injected sequence divergence was not detected");
    }
    rustState = copy(rust.state);
    checks += 2;
  }
  const tsReplay = replay(tsState.journal as never);
  assert.equal(tsReplay.ok, true);
  const rustReplay = JSON.parse(wasm.dispatch(1, "replay", JSON.stringify(rustState), "", "")) as {
    ok: boolean;
    state?: GameState;
  };
  assert.equal(rustReplay.ok, true, JSON.stringify(rustReplay));
  if (!injectDivergence) {
    compare("sequence: replay", tsReplay, rustReplay);
  }
  checks += 1;
}

// Every kernel operation, including prepare and replay, uses one boundary.
{
  const validation = JSON.parse(
    wasm.dispatch(
      1,
      "validate_command",
      JSON.stringify(base),
      JSON.stringify(command),
      JSON.stringify({ timestamp, seed: "s", id: command.id }),
    ),
  );
  const expectedValidation = validateCommand(copy(base), command as never);
  compare("dispatch validate", expectedValidation, validation);
  const preview = JSON.parse(
    wasm.dispatch(
      1,
      "preview_command",
      JSON.stringify(base),
      JSON.stringify(command),
      JSON.stringify({ timestamp, seed: "s", id: command.id }),
    ),
  );
  compare("dispatch preview", previewCommand(copy(base), command as never), preview);
  const preparedDispatch = JSON.parse(
    wasm.dispatch(
      1,
      "prepare_command",
      "",
      JSON.stringify(command),
      JSON.stringify({ timestamp, seed: "s", id: command.id }),
    ),
  );
  compare(
    "dispatch prepare",
    prepareCommand(command as never, ports(timestamp, command.id)),
    preparedDispatch,
  );
  const wrongVersion = wasm.dispatch(
    2,
    "validate_command",
    JSON.stringify(base),
    JSON.stringify(command),
    JSON.stringify({ timestamp, seed: "s", id: command.id }),
  );
  assert.match(wrongVersion, /unsupported wireVersion 2/);
  checks += 4;
}

// A malformed ledger fails closed without mutation and is documented as an
// unsupported-state restriction.
{
  const malformed = { ...base, applied: [] };
  const before = JSON.stringify(malformed);
  const result = JSON.parse(
    wasm.dispatch(
      1,
      "apply_command",
      JSON.stringify(malformed),
      JSON.stringify(command),
      JSON.stringify({ timestamp, seed: "s", id: "malformed" }),
    ),
  ) as { result: { errorCode?: string; status?: string }; state: unknown };
  assert.equal(result.result.errorCode, "unsupported-state");
  assert.equal(JSON.stringify(result.state), before);
  checks += 2;
}

console.log(
  `kernel parity passed: ${checks} checks${injectDivergence ? " with injected divergence detection" : ""}.`,
);
if (injectDivergence) {
  assert.throws(() => {
    const left = JSON.parse(JSON.stringify(base));
    const right = { ...left, notes: "diverged" };
    compare("injected divergence", canonicalState(left), canonicalState(right));
  });
}
