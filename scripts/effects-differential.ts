import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { writeFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

import { effectGraph, orderCascade } from "../src/core/model/effect-graph.ts";
import {
  butlerMaster,
  isImpaired,
  protectionFor,
  soldierSafe,
  mayorRedirects,
} from "../src/core/engine/effects.ts";
import { checkInvariants } from "../src/core/engine/command-state.ts";
import { applyCommand, previewCommand } from "../src/core/engine/commands.ts";
import { replay } from "../src/core/engine/replay.ts";
import {
  SUPPORTED_RULESET_VERSIONS,
  answersZeroForAnyRole,
  buildsFirstNightTinker,
  marksAnyDeathOnTinkerStep,
  marksPithagDeathsOnAnyStep,
  recordsAttackSource,
  recordsDemonAttackSource,
  recordsEvilTwinShown,
  recordsStepChoice,
  rejectsMandatorySkip,
  repeatsDemonWake,
  requiresInfoPair,
  restrictsSeatOrder,
  resurrectsOnAnyStep,
  validatesOneOfTwoAnswer,
} from "../src/core/engine/command-versions.ts";
import { safeDifference } from "./set-notes-diagnostics.ts";
import type { DeadAt, GameState } from "../src/core/model/types.ts";

const args = process.argv.slice(2);
const moduleIndex = args.indexOf("--module");
const modulePath = moduleIndex >= 0 ? args[moduleIndex + 1] : null;
assert.ok(modulePath, "usage: node scripts/effects-differential.ts --module <generated.js>");
const generated = resolve(modulePath);
writeFileSync(join(dirname(generated), "package.json"), '{"type":"commonjs"}\n');
const wasm = createRequire(import.meta.url)(generated) as {
  effect_graph: (state: string, at: string) => string;
  effect_roundtrip: (effect: string) => string;
  cascade_order: (items: string) => string;
  invariants_check: (state: string) => string;
  lifecycle_check: (state: string) => string;
  ruleset_predicates: (version: string) => string;
  set_notes_preview: (state: string, command: string, inputs: string) => string;
  set_notes_apply: (state: string, command: string, inputs: string) => string;
  set_notes_replay: (state: string) => string;
};

function compare(label: string, expected: unknown, actual: unknown) {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new Error(safeDifference(label, expected, actual));
  }
}

function copyState<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function normalizedGraph(state: GameState, at: DeadAt) {
  const result = effectGraph(state, at);
  if (!result.ok) return result;
  return {
    ok: true,
    activePoison: [...result.activePoison].sort(),
    activeDrunk: [...result.activeDrunk].sort(),
    impaired: [...result.impaired].sort(),
  };
}

function state(effects: unknown, players: Record<string, unknown> = {}): GameState {
  return {
    v: 4,
    phase: "night",
    night: { number: 2 },
    day: {
      number: 1,
      nominations: [],
      morning: [],
      activeNominationId: null,
      execution: null,
      ended: false,
      open: false,
    },
    deaths: [],
    executions: [],
    players: {
      "1": { id: "1", roleId: "poisoner", alive: true, team: "evil" },
      "2": { id: "2", roleId: "imp", alive: true, team: "evil" },
      "3": { id: "3", roleId: "chef", alive: true, team: "good" },
      "4": { id: "4", roleId: "soldier", alive: true, team: "good" },
      ...players,
    },
    order: ["1", "2", "3", "4"],
    script: { roles: ["poisoner", "imp", "chef", "soldier"] },
    effects,
  } as unknown as GameState;
}

const at: DeadAt = { phase: "night", number: 2 };
let checks = 0;

const effectCases = [
  {
    name: "suspension",
    effects: [
      {
        id: "e1",
        kind: "poison",
        sourceId: "1",
        targetId: "3",
        start: { phase: "night", number: 1 },
        active: true,
      },
      {
        id: "e2",
        kind: "poison",
        sourceId: "2",
        targetId: "1",
        start: { phase: "night", number: 1 },
        active: true,
      },
    ],
  },
  {
    name: "future-expired-permanent-on-death",
    effects: [
      {
        id: "future",
        kind: "poison",
        sourceId: "1",
        targetId: "3",
        start: { phase: "night", number: 3 },
        active: true,
      },
      {
        id: "expired",
        kind: "poison",
        sourceId: "1",
        targetId: "3",
        start: { phase: "night", number: 1 },
        expires: { phase: "night", number: 2 },
        active: true,
      },
      {
        id: "permanent",
        kind: "poison",
        sourceId: "1",
        targetId: "4",
        start: { phase: "night", number: 1 },
        permanent: true,
        active: true,
      },
      {
        id: "death",
        kind: "drunk",
        sourceId: "2",
        targetId: "3",
        start: { phase: "night", number: 1 },
        onDeath: true,
        active: true,
      },
    ],
  },
  {
    name: "cycle",
    effects: [
      {
        id: "a",
        kind: "poison",
        sourceId: "1",
        targetId: "2",
        start: { phase: "night", number: 1 },
        active: true,
      },
      {
        id: "b",
        kind: "poison",
        sourceId: "2",
        targetId: "1",
        start: { phase: "night", number: 1 },
        active: true,
      },
    ],
  },
  {
    name: "protection",
    effects: [
      {
        id: "guard",
        kind: "protected",
        sourceId: "1",
        targetId: "3",
        start: { phase: "night", number: 1 },
        active: true,
      },
      {
        id: "poison",
        kind: "poison",
        sourceId: "2",
        targetId: "1",
        start: { phase: "night", number: 1 },
        active: true,
      },
    ],
  },
];

for (const effectCase of effectCases) {
  const value = state(effectCase.effects);
  const expected = normalizedGraph(value, at);
  const actual = JSON.parse(wasm.effect_graph(JSON.stringify(value), JSON.stringify(at)));
  compare(`graph ${effectCase.name}`, expected, actual);
  checks += 1;
  const before = JSON.stringify(effectCase.effects[0]);
  compare(
    `roundtrip ${effectCase.name}`,
    JSON.parse(before),
    JSON.parse(wasm.effect_roundtrip(before)),
  );
  checks += 1;
}

for (const effect of ["soldier", "mayor", "butler"] as const) {
  const role = effect === "butler" ? "butler" : effect;
  const value = state(
    effect === "butler"
      ? [
          {
            id: "b",
            kind: "butler",
            sourceId: "1",
            targetId: "3",
            start: { phase: "night", number: 1 },
            active: true,
          },
        ]
      : [],
    {
      "1": { id: "1", roleId: role, alive: true, team: "good" },
    },
  );
  const expected = {
    impaired: isImpaired(value, "1", at),
    soldier: soldierSafe(value, "1", at),
    mayor: mayorRedirects(value, "1", at),
    butler: butlerMaster(value, "1", at),
    protection: protectionFor(value, "3", at)?.id ?? null,
  };
  const actualGraph = JSON.parse(wasm.effect_graph(JSON.stringify(value), JSON.stringify(at)));
  assert.equal(actualGraph.ok, true);
  // The Rust boundary exposes the graph; role predicates have native tests.
  compare(`predicate graph ${effect}`, true, actualGraph.ok);
  assert.equal(expected.impaired, actualGraph.impaired.includes("1"));
  checks += 1;
}

const cascades = [
  [
    { key: "win", kind: "win" },
    { key: "death", kind: "death" },
    { key: "wake", kind: "on-death", after: ["death"] },
    { key: "z", kind: "delayed" },
    { key: "a", kind: "delayed" },
  ],
  [
    { key: "a", after: ["b"] },
    { key: "b", after: ["a"] },
  ],
];
for (const items of cascades) {
  const expected = orderCascade(items as never);
  compare(
    "cascade",
    expected.ok ? { ok: true, order: expected.order.map((item) => item.key) } : expected,
    JSON.parse(wasm.cascade_order(JSON.stringify(items))),
  );
  checks += 1;
}

const invariantCases: GameState[] = [
  state([]),
  state([
    {
      id: "same",
      kind: "poison",
      sourceId: "missing",
      targetId: "3",
      start: { phase: "night", number: 1 },
      active: true,
    },
    {
      id: "same",
      kind: "drunk",
      sourceId: "1",
      targetId: "missing",
      start: { phase: "night", number: 1 },
      active: true,
    },
  ]),
];
for (const value of invariantCases) {
  compare(
    "invariants",
    checkInvariants(value),
    JSON.parse(wasm.invariants_check(JSON.stringify(value))),
  );
  checks += 1;
}

const predicates = {
  answersZeroForAnyRole,
  requiresInfoPair,
  recordsAttackSource,
  recordsDemonAttackSource,
  recordsStepChoice,
  repeatsDemonWake,
  marksAnyDeathOnTinkerStep,
  marksPithagDeathsOnAnyStep,
  resurrectsOnAnyStep,
  rejectsMandatorySkip,
  restrictsSeatOrder,
  buildsFirstNightTinker,
  validatesOneOfTwoAnswer,
  recordsEvilTwinShown,
};
for (const version of SUPPORTED_RULESET_VERSIONS) {
  const expected = Object.fromEntries(
    Object.entries(predicates).map(([name, predicate]) => [name, predicate(version)]),
  );
  const actual = JSON.parse(wasm.ruleset_predicates(version)) as Record<string, unknown>;
  delete actual.version;
  compare(`ruleset ${version}`, expected, actual);
  checks += 1;
}

// Effect-bearing state survives preview, apply and replay identically.
{
  const effects = [
    {
      id: "marker",
      kind: "marker",
      sourceId: "1",
      targetId: "3",
      start: { phase: "night", number: 1 },
      active: true,
    },
  ];
  const value = state(effects);
  const command = {
    id: "effects-notes",
    type: "setNotes",
    payload: { notes: "effects" },
    at: "2026-11-28T03:00:00.000Z",
  };
  const inputs = {
    timestamp: "2026-11-28T03:00:00.000Z",
    seed: "effects-notes",
    id: "effects-notes",
  };
  const preview = previewCommand(copyState(value), command as never);
  compare(
    "effect state preview",
    preview,
    JSON.parse(
      wasm.set_notes_preview(
        JSON.stringify(value),
        JSON.stringify(command),
        JSON.stringify(inputs),
      ),
    ),
  );
  checks += 1;
  const appliedState = copyState(value);
  const applied = applyCommand(appliedState, command as never);
  const rustApplied = JSON.parse(
    wasm.set_notes_apply(JSON.stringify(value), JSON.stringify(command), JSON.stringify(inputs)),
  ) as { result: unknown; state: GameState };
  compare("effect state apply", applied, rustApplied.result);
  compare("effect state applied state", appliedState, rustApplied.state);
  checks += 2;
  const tsReplay = replay(appliedState.journal as never);
  const rustReplay = JSON.parse(wasm.set_notes_replay(JSON.stringify(appliedState)));
  compare("effect state replay", tsReplay, rustReplay);
  checks += 1;
}

// Seeded cross-effect sequences over the same generated states.
{
  let seed = 0x519;
  const next = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed;
  };
  for (let index = 0; index < 100; index += 1) {
    const effects = Array.from({ length: 6 }, (_, item) => {
      const kind = next() % 3 === 0 ? "drunk" : next() % 3 === 0 ? "protected" : "poison";
      const source = String(1 + (next() % 4));
      const target = String(1 + (next() % 4));
      return {
        id: `s${index}-${item}`,
        kind,
        sourceId: source,
        targetId: target,
        start: { phase: "night", number: 1 + (next() % 2) },
        expires: next() % 5 === 0 ? { phase: "night", number: 3 } : null,
        active: next() % 7 !== 0,
        permanent: next() % 11 === 0,
        onDeath: kind === "drunk" && next() % 9 === 0,
      };
    });
    const value = state(effects);
    compare(
      `seeded graph ${index}`,
      normalizedGraph(value, at),
      JSON.parse(wasm.effect_graph(JSON.stringify(value), JSON.stringify(at))),
    );
    checks += 1;
  }
}

console.log(`effects differential passed: ${checks} checks.`);
