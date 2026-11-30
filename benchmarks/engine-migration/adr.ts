// ADR 0006 metrics that the main matrix does not cover.
import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { fingerprintOf } from "../../src/core/engine/command-state.ts";
import { applyCommand } from "../../src/core/engine/commands.ts";
import {
  RULESET_VERSION,
  SUPPORTED_RULESET_VERSIONS,
} from "../../src/core/engine/command-versions.ts";
import { replay } from "../../src/core/engine/replay.ts";
import { createGame, exportGame, importGame } from "../../src/core/model/state.ts";
import type { Command, GameState, JournalEntry } from "../../src/core/model/types.ts";
import {
  BENCH_ROOT,
  collectGarbage,
  loadWasmModule,
  sample,
  writeJson,
  type Sample,
} from "./lib.ts";

const TIMESTAMP = "2026-11-28T00:00:00.000Z";
const WASM = optionalPath("--wasm");
const NATIVE = optionalPath("--native");
const OUT = optionalPath("--out") ?? join(BENCH_ROOT, "results/adr.json");

function optionalPath(name: string): string | null {
  const index = process.argv.indexOf(name);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value ? value : null;
}

function command(prefix: string, index: number): Command {
  return {
    id: `${prefix}${index}`,
    type: "setNotes",
    payload: { notes: `note-${index}` },
    at: TIMESTAMP,
  };
}

function ports(id: string) {
  return {
    ids: { next: () => id },
    clock: { now: () => new Date(TIMESTAMP) },
    rulesetVersion: RULESET_VERSION,
    supportedRulesetVersions: SUPPORTED_RULESET_VERSIONS,
  };
}

function inputs(id: string): string {
  return JSON.stringify({ timestamp: TIMESTAMP, seed: "bench", id });
}

function allowed(result: { status?: string; idempotent?: boolean }, idempotent = false): void {
  if (result.status !== "allowed")
    throw new Error(`ADR benchmark command was not allowed: ${JSON.stringify(result)}`);
  if ((result.idempotent === true) !== idempotent) throw new Error("ADR idempotency mismatch");
}

function journal(size: number) {
  const base = createGame(7);
  delete (base as Partial<GameState>).journal;
  const entries: JournalEntry[] = Array.from({ length: size }, (_, index) => {
    const value = command("adr-journal-", index);
    return {
      ...value,
      rulesetVersion: RULESET_VERSION,
      fingerprint: fingerprintOf(value, RULESET_VERSION),
      undoable: false,
    };
  });
  return {
    journal: { base, entries },
    stateText: JSON.stringify({ ...base, journal: { base, entries } }),
  };
}

function main(): Record<string, unknown> {
  const wasmLoaded = WASM ? loadWasmModule(WASM) : null;
  const wasmKernel = wasmLoaded?.kernel ?? null;
  const measured = createGame(7);
  for (let index = 0; index < 500; index += 1) {
    allowed(applyCommand(measured, command("adr-apply-", index)));
  }

  const stringify = sample(() => JSON.stringify(measured), 300, 20);
  const exported = exportGame(measured);
  const exportLatency = sample(() => exportGame(measured), 300, 20);
  const importLatency = sample(() => importGame(exported), 300, 20);

  const reusable = createGame(7);
  const repeat = command("adr-idempotent-", 0);
  allowed(applyCommand(reusable, repeat));
  const idempotent = sample(() => allowed(applyCommand(reusable, repeat), true), 300, 10);

  let idempotentWasm: Sample | null = null;
  if (wasmKernel) {
    const kernel = wasmKernel;
    const commandJson = JSON.stringify(repeat);
    const inputsJson = inputs(repeat.id);
    const first = JSON.parse(
      kernel.set_notes_apply(JSON.stringify(createGame(7)), commandJson, inputsJson),
    ) as { result: { status: string }; state: GameState };
    allowed(first.result);
    const stateAfter = JSON.stringify(first.state);
    idempotentWasm = sample(() => {
      const output = JSON.parse(kernel.set_notes_apply(stateAfter, commandJson, inputsJson)) as {
        result: { status: string; idempotent?: boolean };
      };
      allowed(output.result, true);
    }, 300, 10);
  }

  let retainedMemory: Record<string, number> | null = null;
  if ((globalThis as { gc?: () => void }).gc) {
    collectGarbage();
    const before = process.memoryUsage().heapUsed;
    const retained = Array.from({ length: 100 }, () => importGame(exported));
    collectGarbage();
    retainedMemory = { heapDelta100StatesBytes: process.memoryUsage().heapUsed - before };
    retained.length = 0;
    collectGarbage();
  }

  const entry18 = journal(18);
  const replay18 = sample(() => {
    const output = replay(entry18.journal);
    if (!output.ok) throw new Error("ADR 18-entry TypeScript replay failed");
  }, 50, 10);

  let wasm18: Sample | null = null;
  let wasmAllocated: number | null = null;
  if (wasmKernel) {
    const first = JSON.parse(wasmKernel.set_notes_replay(entry18.stateText)) as { ok: boolean };
    if (!first.ok) throw new Error("ADR 18-entry WASM replay failed");
    wasm18 = sample(() => {
      const output = JSON.parse(wasmKernel.set_notes_replay(entry18.stateText)) as { ok: boolean };
      if (!output.ok) throw new Error("ADR 18-entry WASM replay failed");
    }, 50, 10);
    wasmAllocated = wasmLoaded?.memory?.buffer.byteLength ?? null;
  }

  let native18: Record<string, unknown> | null = null;
  if (NATIVE) {
    mkdirSync(join(BENCH_ROOT, ".work"), { recursive: true });
    const statePath = join(BENCH_ROOT, ".work/adr-18.json");
    writeFileSync(statePath, entry18.stateText);
    native18 = JSON.parse(
      execFileSync(NATIVE, ["--op", "replay", "--state", statePath, "--iterations", "50", "--warmup", "10"], {
        encoding: "utf8",
      }),
    ) as Record<string, unknown>;
  }

  const result = {
    measuredAt: new Date().toISOString(),
    stateBytes: Buffer.byteLength(JSON.stringify(measured)),
    metrics: {
      jsonStringifyState: stringify,
      exportGame: exportLatency,
      importGame: importLatency,
      idempotentReuse: idempotent,
      idempotentReuseWasm: idempotentWasm,
      replay18,
      replay18Wasm: wasm18,
      replay18Native: native18,
    },
    retainedMemory,
    wasmAllocatedBytes: wasmAllocated,
  };
  writeJson(OUT, result);
  return result;
}

console.log(JSON.stringify(main(), null, 2));
