#!/usr/bin/env node
// Trouble Brewing differential harness: TypeScript oracle vs native/WASM kernel.
//
// Usage:
//   node scripts/tb-differential.ts --cli target/debug/grimoria-cli[.exe]
//   node scripts/tb-differential.ts --module target/wire-node/grimoria_wasm.js
//
// The initial state is produced by the TypeScript engine and fed to both sides.
// Every command compares status, error code, result, follow-up, events, changes,
// ledger, journal and the complete state value.

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { applyCommand } from "../src/core/engine/commands.ts";
import { createGame } from "../src/core/model/state.ts";
import type { Command, GameState } from "../src/core/model/types.ts";

const args = process.argv.slice(2);
const cliIndex = args.indexOf("--cli");
const moduleIndex = args.indexOf("--module");
const cli = cliIndex >= 0 ? args[cliIndex + 1] : null;
const modulePath = moduleIndex >= 0 ? args[moduleIndex + 1] : null;
if (!cli && !modulePath) {
  throw new Error("usage: tb-differential.ts --cli <path> | --module <generated.js>");
}

const wasm = modulePath
  ? (createRequire(import.meta.url)(resolve(modulePath)) as {
      dispatch: (
        version: number,
        operation: string,
        state: string,
        command: string,
        inputs: string,
      ) => string;
    })
  : null;

const AT = "2026-11-30T00:00:00.000Z";
let serial = 0;

function inputs(id: string) {
  return { timestamp: AT, seed: "tb-differential", id };
}

function rustDispatch(
  operation: string,
  state: unknown,
  command: unknown,
): { result?: unknown; state?: unknown } {
  const request = {
    operation,
    state: JSON.stringify(state),
    command: JSON.stringify(command),
    inputs: JSON.stringify(inputs((command as Command).id)),
  };
  if (wasm) {
    return JSON.parse(
      wasm.dispatch(1, operation, request.state, request.command, request.inputs),
    ) as { result?: unknown; state?: unknown };
  }
  const run = spawnSync(cli!, [], {
    input: JSON.stringify(request),
    encoding: "utf8",
  });
  if (run.status !== 0) {
    throw new Error(`native dispatch failed: ${run.stderr}`);
  }
  return JSON.parse(run.stdout) as { result?: unknown; state?: unknown };
}

function diff(path: string, left: unknown, right: unknown, out: string[]): void {
  if (isDeepStrictEqual(left, right)) return;
  if (
    left &&
    right &&
    typeof left === "object" &&
    typeof right === "object" &&
    !Array.isArray(left) &&
    !Array.isArray(right)
  ) {
    const keys = new Set([
      ...Object.keys(left as Record<string, unknown>),
      ...Object.keys(right as Record<string, unknown>),
    ]);
    for (const key of keys) {
      diff(
        `${path}.${key}`,
        (left as Record<string, unknown>)[key],
        (right as Record<string, unknown>)[key],
        out,
      );
    }
    return;
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) {
      out.push(`${path}.length: ts=${left.length} rust=${right.length}`);
    }
    for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
      diff(`${path}[${index}]`, left[index], right[index], out);
    }
    return;
  }
  out.push(
    `${path}: ts=${JSON.stringify(left)?.slice(0, 180)} rust=${JSON.stringify(right)?.slice(0, 180)}`,
  );
}

function command(type: string, payload: Record<string, unknown> = {}): Command {
  serial += 1;
  return { id: `tb-${serial}`, type, payload, at: AT };
}

function play(
  state: GameState,
  type: string,
  payload: Record<string, unknown> = {},
): Record<string, unknown> {
  const envelope = command(type, payload);
  const before = JSON.parse(JSON.stringify(state)) as GameState;
  const tsResult = applyCommand(state, envelope) as unknown as Record<string, unknown>;
  const rust = rustDispatch("apply_command", before, envelope);
  const rustResult = rust.result as Record<string, unknown> | undefined;
  const divergent: string[] = [];
  diff("result", tsResult, rustResult, divergent);
  diff("state", state, rust.state, divergent);
  if (divergent.length) {
    console.error(
      `\nDIVERGENCE after ${type} (${envelope.id}) ${JSON.stringify(envelope.payload)}`,
    );
    for (const line of divergent.slice(0, 40)) console.error(`  ${line}`);
    const rustState = rust.state as GameState | undefined;
    if (rustState && Array.isArray(state.log) && Array.isArray(rustState.log)) {
      console.error(`  ts extra log: ${JSON.stringify(state.log.slice(rustState.log.length))}`);
    }
    throw new Error(`${divergent.length} divergence(s) after ${type}`);
  }
  if (tsResult.status === "requires-storyteller-choice") {
    const choice = tsResult.choice as Record<string, unknown> | undefined;
    const options = (choice?.options as unknown[] | undefined) ?? [];
    const retry: Record<string, unknown> = { ...payload };
    if (choice?.kind === "info") {
      const context = (choice.context ?? {}) as Record<string, unknown>;
      retry.given = {
        ...context,
        roleId: options[0] ?? context.roleId ?? null,
        needsChoice: false,
      };
    } else if (choice?.kind === "mayor-redirect") {
      const first = options[0] as { id?: string } | string | undefined;
      retry.redirectId = typeof first === "string" ? first : (first?.id ?? "none");
    } else {
      return tsResult;
    }
    return play(state, type, retry);
  }
  return tsResult;
}

function setupState(): GameState {
  const state = createGame(8);
  const bag = play(state, "bagUpdate", {
    patch: {
      roles: [
        "washerwoman",
        "librarian",
        "investigator",
        "chef",
        "empath",
        "butler",
        "poisoner",
        "imp",
      ],
      bluffs: ["soldier", "saint", "recluse"],
    },
  });
  assert.equal((bag as { status?: string }).status, "allowed", "setup bag");
  return state;
}

function firstStep(state: GameState): { key: string; roleId: string | null } | null {
  const queue = state.night.queue.filter((step) => !step.done && !step.skipped);
  const step = queue[0];
  return step ? { key: step.key, roleId: step.roleId ?? null } : null;
}

function optionsFor(state: GameState, roleId: string | null): Record<string, unknown> {
  if (!roleId) return {};
  const order = state.order;
  const actor = state.players[order[0]!];
  const other = order.find((id) => id !== actor?.id);
  if (roleId === "fortuneteller") {
    return { targetIds: [order[0], other].filter(Boolean) };
  }
  if (roleId === "monk" || roleId === "butler") {
    return { targetIds: [other] };
  }
  if (["poisoner", "imp"].includes(roleId)) {
    return { targetIds: [order[0]] };
  }
  return {};
}

function run(): void {
  const state = setupState();
  play(state, "startGame", { options: {} });
  if (state.phase !== "night") throw new Error(`expected night, got ${state.phase}`);

  for (let guard = 0; guard < 30; guard += 1) {
    const step = firstStep(state);
    if (!step) break;
    play(state, "completeNightStep", {
      key: step.key,
      ...optionsFor(state, step.roleId),
    });
  }
  play(state, "endNight");
  play(state, "openNominations");
  const nominator = state.order[0]!;
  const nominee = state.order.find((id) => id !== nominator)!;
  play(state, "nominate", { nominatorId: nominator, nomineeId: nominee });
  const nomination = state.day.nominations.at(-1);
  assert.ok(nomination, "nomination");
  const voters = state.order.filter((id) => state.players[id]?.alive);
  play(state, "recordVotes", { nominationId: nomination.id, voterIds: voters });
  play(state, "execute", { nominationId: nomination.id });
  play(state, "endDay");

  console.log(`Trouble Brewing differential: ${serial} commands compared, no divergence`);
}

run();
