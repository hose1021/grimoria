#!/usr/bin/env node
// Trouble Brewing differential harness: TypeScript oracle vs native/WASM kernel.
//
// Each engine keeps its own state and consumes its own output. Every command
// compares validate, preview and apply, then idempotency; journals replay at
// day boundaries. A step-local run from the shared TypeScript pre-state stays
// available as an extra check.
//
// Usage:
//   node scripts/tb-differential.ts --cli target/debug/grimoria-cli[.exe]
//   node scripts/tb-differential.ts --module target/wire-node/grimoria_wasm.js
//   node scripts/tb-differential.ts … --inject-divergence

import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

import { applyCommand, previewCommand, validateCommand } from "../src/core/engine/commands.ts";
import { replay } from "../src/core/engine/replay.ts";
import { createGame } from "../src/core/model/state.ts";
import type { Command, CommandResult, GameState } from "../src/core/model/types.ts";
import { safeDifference } from "./set-notes-diagnostics.ts";

const args = process.argv.slice(2);
const cliIndex = args.indexOf("--cli");
const moduleIndex = args.indexOf("--module");
const cli = cliIndex >= 0 ? args[cliIndex + 1] : null;
const modulePath = moduleIndex >= 0 ? args[moduleIndex + 1] : null;
const injectDivergence = args.includes("--inject-divergence");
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
const wire = (value: unknown) => JSON.stringify(value);

let serial = 0;
let compared = 0;
const observed = new Map<string, number>();

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function inputs(id: string) {
  return { timestamp: AT, seed: "tb-differential", id };
}

function rust(
  operation: string,
  state: unknown,
  command: unknown,
): { result?: unknown; state?: unknown; ok?: unknown } {
  const request = {
    operation,
    state: wire(state),
    command: command === null ? "" : wire(command),
    inputs: wire(inputs((command as Command | null)?.id ?? "")),
  };
  if (wasm) {
    return JSON.parse(
      wasm.dispatch(1, operation, request.state, request.command, request.inputs),
    ) as { result?: unknown; state?: unknown; ok?: unknown };
  }
  const run = spawnSync(cli!, [], { input: wire(request), encoding: "utf8" });
  if (run.status !== 0) throw new Error(`native dispatch failed: ${run.stderr}`);
  return JSON.parse(run.stdout) as { result?: unknown; state?: unknown; ok?: unknown };
}

/** Exact serialized comparison with a privacy-safe mismatch report. */
function exact(label: string, expected: unknown, actual: unknown): void {
  compared += 1;
  if (wire(expected) !== wire(actual)) {
    const leftLog = (expected as { log?: unknown[] }).log;
    const rightLog = (actual as { log?: unknown[] }).log;
    if (Array.isArray(leftLog) && Array.isArray(rightLog)) {
      for (let i = 0; i < Math.min(leftLog.length, rightLog.length); i += 1) {
        if (wire(leftLog[i]) !== wire(rightLog[i])) {
          const l = leftLog[i] as Record<string, unknown>;
          const r = rightLog[i] as Record<string, unknown>;
          console.error(
            "LOG DIFF",
            i,
            l.kind,
            l.case,
            JSON.stringify(l.detail),
            JSON.stringify(r.detail),
          );
          break;
        }
      }
    }
    throw new Error(
      `${safeDifference(label, expected, actual)}; byte lengths ${wire(expected).length}/${wire(actual).length}`,
    );
  }
}

function orderDifference(left: unknown, right: unknown, path = ""): string | null {
  if (Array.isArray(left) && Array.isArray(right)) {
    for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
      const found = orderDifference(left[index], right[index], `${path}[${index}]`);
      if (found) return found;
    }
    return null;
  }
  if (left && right && typeof left === "object" && typeof right === "object") {
    const leftKeys = Object.keys(left as Record<string, unknown>);
    const rightKeys = Object.keys(right as Record<string, unknown>);
    if (wire(leftKeys) !== wire(rightKeys)) return `${path || "root"}.key-order`;
    for (const key of leftKeys) {
      const found = orderDifference(
        (left as Record<string, unknown>)[key],
        (right as Record<string, unknown>)[key],
        `${path}.${key}`,
      );
      if (found) return found;
    }
  }
  return null;
}

function reject(label: string, result: CommandResult | Record<string, unknown>): never {
  throw new Error(`${label}: unexpected ${JSON.stringify(result).slice(0, 240)}`);
}

function observe(feature: string): void {
  observed.set(feature, (observed.get(feature) ?? 0) + 1);
}

function nextCommand(
  type: string,
  payload: Record<string, unknown> = {},
  version?: string,
): Command {
  serial += 1;
  return {
    id: `tb-${serial}`,
    type,
    payload,
    at: AT,
    ...(version ? { rulesetVersion: version } : {}),
  };
}

function retryPayload(
  payload: Record<string, unknown>,
  choice: { kind: string; options: unknown[]; context: unknown },
  index: number,
): Record<string, unknown> {
  assert.ok(choice.options.length > 0, "choice without options");
  const option = choice.options[index % choice.options.length];
  const retry = { ...payload };
  if (choice.kind === "info") {
    const context = (choice.context ?? {}) as Record<string, unknown>;
    retry.given = {
      ...context,
      needsChoice: false,
      ...(context.kind === "number" || context.kind === "yes-no"
        ? { value: option }
        : { roleId: option }),
    };
  } else if (choice.kind === "mayor-redirect" || choice.kind === "redirect") {
    const first = option as { id?: string } | string;
    retry.redirectId = typeof first === "string" ? first : (first.id ?? "none");
  } else {
    throw new Error(`unsupported choice kind: ${choice.kind}`);
  }
  return retry;
}

class Game {
  readonly name: string;
  ts: GameState;
  rustState: unknown;
  readonly divergences: string[] = [];
  ruleVersions = new Set<string>();

  constructor(name: string, count: number) {
    this.name = name;
    this.ts = createGame(count);
    this.rustState = clone(this.ts);
    exact(`${name}: initial state`, this.ts, this.rustState);
  }

  private syncRust(state: unknown): void {
    this.rustState = state;
  }

  command(
    type: string,
    payload: Record<string, unknown> = {},
    options: { version?: string; idempotent?: boolean } = {},
  ): Record<string, unknown> {
    const envelope = nextCommand(type, payload, options.version);
    if (options.version) this.ruleVersions.add(options.version);
    const beforeRust = clone(this.rustState);

    const tsValidate = validateCommand(this.ts, envelope);
    const rustValidate = rust("validate_command", beforeRust, envelope);
    exact(`${this.name}/${type}: validate`, tsValidate, rustValidate);

    const tsPreview = previewCommand(this.ts, envelope);
    const rustPreview = rust("preview_command", beforeRust, envelope);
    exact(`${this.name}/${type}: preview`, tsPreview, rustPreview);

    let applied = envelope;
    let result = this.applyPair(applied);
    for (let guard = 0; guard < 4 && result.status === "requires-storyteller-choice"; guard += 1) {
      const choice = (result as { choice: { kind: string; options: unknown[]; context: unknown } })
        .choice;
      const index = serial % choice.options.length;
      applied = { ...applied, payload: retryPayload(applied.payload ?? {}, choice, index) };
      result = this.applyPair(applied);
    }
    if (result.status !== "allowed") reject(`${type}:${JSON.stringify(payload)}`, result);

    if (options.idempotent !== false) {
      const tsAgain = applyCommand(this.ts, applied);
      const rustAgain = rust("apply_command", clone(this.rustState), applied).result;
      exact(`${type}: idempotent result`, tsAgain, rustAgain);
      exact(`${type}: idempotent state`, this.ts, this.rustState);
    }

    if (injectDivergence && type === "startGame") {
      const corrupted = clone(this.rustState) as GameState;
      corrupted.notes = `${corrupted.notes ?? ""} `;
      assert.throws(
        () => exact(`${type}: injected`, this.ts, corrupted),
        /expected|actual|fields/,
        "injected divergence was not detected",
      );
      observe("injected-divergence");
    }
    return result as unknown as Record<string, unknown>;
  }

  private applyPair(envelope: Command): CommandResult {
    const stepLocalRust = rust("apply_command", clone(this.ts), envelope);
    const tsResult = applyCommand(this.ts, envelope);
    const independent = rust("apply_command", clone(this.rustState), envelope);
    if (independent.state !== undefined) this.syncRust(independent.state);
    const expected = stepLocalRust.result as CommandResult;
    if (wire(expected) !== wire(independent.result)) {
      throw new Error(
        safeDifference(
          `${envelope.type}#${envelope.id}: local/independent result`,
          expected,
          independent.result,
        ),
      );
    }
    if (wire(tsResult) !== wire(expected)) {
      const tsStep = (tsResult as { result?: { step?: unknown } }).result?.step;
      const rustStep = (expected as { result?: { step?: unknown } }).result?.step;
      if (tsStep || rustStep) {
        console.error(
          "STEP KEYS",
          JSON.stringify(tsStep ? Object.keys(tsStep as object) : null),
          JSON.stringify(rustStep ? Object.keys(rustStep as object) : null),
        );
      }
      throw new Error(
        `${safeDifference(`${envelope.type}#${envelope.id}: result`, tsResult, expected)}; order ${orderDifference(tsResult, expected) ?? "same"}`,
      );
    }
    exact(`${this.name}/${envelope.type}: state`, this.ts, this.rustState);
    return tsResult;
  }

  queueRoles(): string[] {
    return this.ts.night.queue.map((step) => (step.roleId ?? step.system ?? "?") + ":" + step.key);
  }

  tsPlayerUsed(id: string, flag: string): boolean {
    return this.ts.players[id]?.used?.[flag] === true;
  }

  rustRoleOf(id: string): string | null {
    const players = (this.rustState as { players?: Record<string, { roleId?: string }> })
      .players as Record<string, { roleId?: string }>;
    return players[id]?.roleId ?? null;
  }

  replayCheck(): void {
    const tsReplay = replay(this.ts.journal);
    const rustReplay = rust("replay", this.rustState, null);
    exact(`${this.name}: replay`, tsReplay, rustReplay);
    if (tsReplay.ok && rustReplay.ok !== true)
      reject("replay", rustReplay as Record<string, unknown>);
    observe("replay");
  }

  startGame(assignment: Record<string, string>, bluffs: string[], drunkShownId?: string): void {
    const roles = Object.values(assignment);
    this.command("bagUpdate", {
      patch: {
        roles,
        bluffs,
        ...(drunkShownId ? { drunkShownId } : {}),
      },
    });
    this.command("startGame", { options: { assignment } });
    assert.equal(this.ts.phase, "night", `${this.name}: startGame phase`);
    this.replayCheck();
  }

  finish(expect: { winner?: string; reason?: string; alive?: Record<string, boolean> } = {}): void {
    if (expect.winner) {
      assert.ok(this.ts.winner, `${this.name}: expected winner ${expect.winner}`);
      assert.equal(this.ts.winner.team, expect.winner, `${this.name}: winner team`);
      if (expect.reason) {
        assert.equal(this.ts.winner.reason, expect.reason, `${this.name}: winner reason`);
      }
    }
    for (const [id, alive] of Object.entries(expect.alive ?? {})) {
      assert.equal(this.ts.players[id]?.alive, alive, `${this.name}: player ${id} alive`);
    }
    this.replayCheck();
  }

  private firstStep() {
    return this.ts.night.queue.find((step) => !step.done && !step.skipped) ?? null;
  }

  private targetFor(roleId: string, mode: string, actorId: string | null): string[] {
    const order = this.ts.order;
    const offset = serial % order.length;
    const rotated = order.slice(offset).concat(order.slice(0, offset));
    if (mode === "two") {
      const other = rotated.find((id) => id !== actorId) ?? rotated[0]!;
      return [rotated[0]!, other === rotated[0] ? rotated[1]! : other];
    }
    if (mode === "one-other") {
      return [rotated.find((id) => id !== actorId) ?? rotated[1] ?? rotated[0]!];
    }
    if (mode === "one-any") return [rotated[0]!];
    void roleId;
    return [];
  }

  night(overrides: Record<string, Record<string, unknown>> = {}): void {
    let guard = 0;
    while (this.ts.phase === "night" && !this.ts.winner) {
      guard += 1;
      if (guard > 80) throw new Error(`${this.name}: night loop exhausted`);
      const step = this.firstStep();
      if (!step) {
        const waiting = this.ts.night.queue.find(
          (candidate) => candidate.pending?.kind === "demon-inheritance",
        );
        if (waiting) {
          const options = (waiting.pending?.options as { id: string }[]) ?? [];
          assert.ok(options.length > 0);
          const heir = options[serial % options.length]!;
          this.command("chooseDemonHeir", { stepKey: waiting.key, heirId: heir.id });
          observe("demon-heir");
          continue;
        }
        if (this.ts.night.queue.length === 0) break;
        this.command("endNight");
        break;
      }
      if (step.pending?.kind === "demon-inheritance") {
        const options = (step.pending.options as { id: string }[]) ?? [];
        assert.ok(options.length > 0, `${this.name}: heir options`);
        const heir = options[serial % options.length]!;
        this.command("chooseDemonHeir", { stepKey: step.key, heirId: heir.id });
        observe("demon-heir");
        continue;
      }
      const roleId = step.roleId ?? step.system ?? "system";
      const override = overrides[roleId] ?? {};
      const mode = step.targetMode ?? "none";
      const targets =
        (override.targets as string[] | undefined) ??
        this.targetFor(roleId, mode, step.actorId ?? null);
      const payload: Record<string, unknown> = { key: step.key };
      if (mode !== "none") payload.targetIds = targets;
      if (override.registrations) payload.registrations = override.registrations;
      if (override.redirectId) payload.redirectId = override.redirectId;
      if (override.given) payload.given = override.given;
      const beforeDone = this.ts.night.queue.filter((s) => s.done).length;
      this.command("completeNightStep", payload);
      const afterDone = this.ts.night.queue.filter((s) => s.done).length;
      assert.ok(afterDone > beforeDone, `${this.name}: step ${step.key} did not complete`);
      if (roleId === "imp") observe("imp-attack");
      if (roleId === "monk") observe("monk");
      if (roleId === "ravenkeeper") observe("ravenkeeper");
      if (roleId === "undertaker") observe("undertaker");
      if (roleId === "poisoner") observe("poisoner");
      if (roleId === "butler") observe("butler");
      if (roleId === "spy") observe("spy");
    }
    if (this.ts.phase === "night" && !this.ts.winner) {
      this.command("endNight");
    }
    assert.ok(
      this.ts.phase === "day" || this.ts.winner,
      `${this.name}: night did not reach day or a winner`,
    );
    if (this.ts.phase === "day") this.replayCheck();
  }

  day(
    options: {
      nominator?: string;
      nominee?: string;
      voters?: string[];
      slayer?: { slayer: string; target: string; registrations?: Record<string, boolean> };
      noExecution?: boolean;
    } = {},
  ): void {
    if (this.ts.winner) return;
    if (this.ts.phase !== "day") throw new Error(`${this.name}: day from ${this.ts.phase}`);
    this.command("openNominations");
    if (options.slayer) {
      this.command("useSlayer", {
        slayerId: options.slayer.slayer,
        targetId: options.slayer.target,
        ...(options.slayer.registrations ? { options: { recluseRegistersDemon: true } } : {}),
      });
      observe("slayer");
      if (this.ts.winner) return;
    }
    const alive = this.ts.order.filter((id) => this.ts.players[id]?.alive);
    const nominator = options.nominator ?? alive[serial % alive.length]!;
    const nominee = options.nominee ?? alive.find((id) => id !== nominator) ?? alive[0]!;
    this.command("nominate", { nominatorId: nominator, nomineeId: nominee });
    if (this.ts.day.ended) {
      observe("virgin");
      this.replayCheck();
      return;
    }
    const nomination = this.ts.day.nominations.at(-1);
    assert.ok(nomination, `${this.name}: nomination`);
    const voters = options.voters ?? this.ts.order.filter((id) => this.ts.players[id]?.alive);
    this.command("recordVotes", { nominationId: nomination.id, voterIds: voters });
    if (!options.noExecution) {
      this.command("execute", { nominationId: nomination.id });
      observe("execution");
    }
    if (!this.ts.winner) this.command("endDay");
    assert.ok(
      String(this.ts.phase) === "night" || this.ts.winner,
      `${this.name}: day did not reach night or a winner`,
    );
    if (String(this.ts.phase) === "night") this.replayCheck();
  }
}

function scenarioBaseline8(): void {
  const game = new Game("baseline-8", 8);
  game.startGame(
    {
      "1": "washerwoman",
      "2": "librarian",
      "3": "investigator",
      "4": "chef",
      "5": "empath",
      "6": "butler",
      "7": "poisoner",
      "8": "imp",
    },
    ["soldier", "saint", "recluse"],
  );
  game.night({ poisoner: { targets: ["1"] } });
  game.day({ nominator: "1", nominee: "7" });
  game.night({ imp: { targets: ["5"] } });
  game.day({ nominator: "2", nominee: "8" });
  game.night({ imp: { targets: ["5"] } });
  game.day({ nominator: "3", nominee: "1" });
  game.finish();
}

function scenarioVirgin(): void {
  const game = new Game("virgin", 7);
  game.startGame(
    {
      "1": "virgin",
      "2": "slayer",
      "3": "soldier",
      "4": "chef",
      "5": "mayor",
      "6": "spy",
      "7": "imp",
    },
    ["saint", "recluse", "butler"],
  );
  game.night({ imp: { targets: ["4"] } });
  game.day({ nominator: "2", nominee: "1" });
  game.finish();
}

function scenarioSlayer(): void {
  const game = new Game("slayer", 7);
  game.startGame(
    {
      "1": "virgin",
      "2": "slayer",
      "3": "soldier",
      "4": "chef",
      "5": "mayor",
      "6": "spy",
      "7": "imp",
    },
    ["saint", "recluse", "butler"],
  );
  game.night({ imp: { targets: ["4"] } });
  game.day({ slayer: { slayer: "2", target: "7" } });
  game.finish({ winner: "good", reason: "demon-dead" });
}

function scenarioSaint(): void {
  const game = new Game("saint", 8);
  game.startGame(
    {
      "1": "saint",
      "2": "slayer",
      "3": "soldier",
      "4": "chef",
      "5": "mayor",
      "6": "empath",
      "7": "spy",
      "8": "imp",
    },
    ["virgin", "recluse", "butler"],
  );
  game.night({ imp: { targets: ["4"] } });
  game.day({ nominator: "2", nominee: "1" });
  game.finish({ winner: "evil", reason: "saint" });
}

function scenarioMayor(): void {
  const game = new Game("mayor", 7);
  game.startGame(
    {
      "1": "mayor",
      "2": "soldier",
      "3": "chef",
      "4": "empath",
      "5": "undertaker",
      "6": "spy",
      "7": "imp",
    },
    ["saint", "virgin", "slayer"],
  );
  game.night();
  game.day({ noExecution: true });
  game.night({ imp: { targets: ["3"] } });
  game.day({ noExecution: true });
  game.night({ imp: { targets: ["4"] } });
  game.day({ noExecution: true });
  game.night({ imp: { targets: ["5"] } });
  game.day({ noExecution: true });
  game.night({ imp: { targets: ["6"] } });
  game.day({ noExecution: true });
  game.finish({ winner: "good", reason: "mayor" });
}

function scenarioScarletWoman(): void {
  const game = new Game("scarlet-woman", 7);
  game.startGame(
    {
      "1": "scarletwoman",
      "2": "soldier",
      "3": "chef",
      "4": "empath",
      "5": "undertaker",
      "6": "mayor",
      "7": "imp",
    },
    ["saint", "virgin", "slayer"],
  );
  game.night({ imp: { targets: ["3"] } });
  game.day({ nominator: "2", nominee: "7" });
  game.finish();
  assert.equal(game.rustRoleOf("1"), "imp", "the Scarlet Woman inherits");
}

function scenarioRavenkeeper(): void {
  const game = new Game("ravenkeeper", 8);
  game.startGame(
    {
      "1": "ravenkeeper",
      "2": "soldier",
      "3": "chef",
      "4": "empath",
      "5": "undertaker",
      "6": "saint",
      "7": "spy",
      "8": "imp",
    },
    ["virgin", "slayer", "butler"],
  );
  game.night();
  game.day({ nominator: "2", nominee: "7" });
  game.night({ imp: { targets: ["1"] } });
  assert.equal(
    game.tsPlayerUsed("1", "ravenkeeper") ||
      game.ts.night.queue.some((step) => step.roleId === "ravenkeeper" && step.done),
    true,
    "the Ravenkeeper died at night and used the ability",
  );
  game.finish();
}

function scenarioMonk(): void {
  const game = new Game("monk", 7);
  game.startGame(
    {
      "1": "monk",
      "2": "soldier",
      "3": "chef",
      "4": "empath",
      "5": "undertaker",
      "6": "spy",
      "7": "imp",
    },
    ["saint", "virgin", "slayer"],
  );
  game.night();
  game.day({ noExecution: true });
  game.night({ monk: { targets: ["3"] }, imp: { targets: ["3"] } });
  assert.equal(game.ts.players["3"]?.alive, true, "the Monk protects the Chef");
  game.day({ nominator: "2", nominee: "7" });
  game.finish({ winner: "good", reason: "demon-dead" });
}

function scenarioMayorRedirect(): void {
  const game = new Game("mayor-redirect", 7);
  game.startGame(
    {
      "1": "mayor",
      "2": "soldier",
      "3": "chef",
      "4": "empath",
      "5": "undertaker",
      "6": "spy",
      "7": "imp",
    },
    ["saint", "virgin", "slayer"],
  );
  game.night();
  game.day({ noExecution: true });
  game.night({ imp: { targets: ["1"] } });
  game.finish();
}

function scenarioSelfKill(): void {
  const game = new Game("imp-self-kill", 10);
  game.startGame(
    {
      "1": "imp",
      "2": "baron",
      "3": "spy",
      "4": "chef",
      "5": "empath",
      "6": "undertaker",
      "7": "mayor",
      "8": "soldier",
      "9": "butler",
      "10": "saint",
    },
    ["virgin", "slayer", "recluse"],
  );
  game.night();
  game.day({ noExecution: true });
  game.night({ imp: { targets: ["1"] } });
  game.day({ noExecution: true });
  game.finish();
  assert.ok(
    game.rustRoleOf("2") === "imp" || game.rustRoleOf("3") === "imp",
    "a living Minion inherits the Imp role",
  );
}

function scenarioSpyRecluse(): void {
  const game = new Game("spy-recluse", 8);
  game.startGame(
    {
      "1": "slayer",
      "2": "chef",
      "3": "empath",
      "4": "undertaker",
      "5": "soldier",
      "6": "recluse",
      "7": "spy",
      "8": "imp",
    },
    ["virgin", "saint", "butler"],
  );
  game.night();
  game.day({
    slayer: { slayer: "1", target: "6", registrations: { recluseRegistersDemon: true } },
  });
  game.finish();
  assert.equal(game.rustRoleOf("6"), "recluse", "the Recluse keeps the real role");
  assert.ok(game.tsPlayerUsed("1", "slayer"), "the Slayer spends the shot");
}

function scenarioDrunk(): void {
  const game = new Game("drunk", 6);
  game.startGame(
    {
      "1": "drunk",
      "2": "chef",
      "3": "soldier",
      "4": "mayor",
      "5": "spy",
      "6": "imp",
    },
    [],
    "empath",
  );
  game.night();
  game.finish();
  assert.equal(game.rustRoleOf("1"), "drunk", "the Drunk keeps the real role");
}

function run(): void {
  scenarioBaseline8();
  scenarioVirgin();
  scenarioSlayer();
  scenarioSaint();
  scenarioMayor();
  scenarioScarletWoman();
  scenarioRavenkeeper();
  scenarioMonk();
  scenarioMayorRedirect();
  scenarioSelfKill();
  scenarioSpyRecluse();
  scenarioDrunk();
  console.log(
    `Trouble Brewing differential: ${compared} comparisons, ${serial} commands, ${observed.size} mechanics, no divergence`,
  );
  console.log([...observed].map(([key, count]) => `${key}=${count}`).join(" "));
}

run();
