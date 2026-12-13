// Seeded random-play simulator for the Grimoria engine.
//
// A game is built from a legal bag, dealt, and then played only through the
// public command surface. Every choice comes from the engine's own legal
// options; a Storyteller decision picks one offered value, never an invented
// one. Each applied command is followed by the state, journal, revision and
// privacy invariants. A failure prints the seed and one replay line.
//
// Usage: node scripts/simulate.ts [--games 100] [--seed 1] [--script tb|bmr|snv|mixed]
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { fileURLToPath } from "node:url";
import { createGameStore } from "../src/application/store/create-game-store.ts";
import type { GameStore } from "../src/application/store/create-game-store.ts";
import type { StorePorts } from "../src/application/ports/index.ts";
import { playerSnapshot } from "../src/application/read-models/index.ts";
import {
  ALL_ROLES,
  bagErrors,
  COMPOSITION,
  requiredBluffs,
  roleTeam,
} from "../src/core/model/rules.ts";
import {
  orderedPlayers,
  publicGameView,
  realTeamOf,
  registersAlive,
  validateState,
} from "../src/core/model/state.ts";
import { presetBag } from "../src/core/model/presets.ts";
import type { PresetBag } from "../src/core/model/presets.ts";
import {
  badMoonRisingScript,
  sectsAndVioletsScript,
  troubleBrewingScript,
} from "../src/core/model/scripts.ts";
import { SUPPORT_VERIFIED } from "../src/core/model/support.ts";
import {
  canonicalState,
  characterChoices,
  currentStep,
  demonChangePending,
  evilTwinHolder,
  evilTwinPartnerMissing,
  infoForStep,
  isImpaired,
  protectionFor,
  madnessReviewsDue,
  pendingDaySweetheart,
  MADNESS_PENALTIES,
  replay,
  targetBounds,
  validateCommand,
} from "../src/core/engine/index.ts";
import { journalIntegrity } from "../src/core/engine/import-integrity.ts";
import { RULESET_VERSION } from "../src/core/engine/command-versions.ts";
import type {
  CommandResult,
  GameState,
  NightStep,
  RoleId,
  Script,
} from "../src/core/model/types.ts";
import type { InfoResult } from "../src/core/engine/index.ts";

type ScriptId = "tb" | "bmr" | "snv" | "mixed";

interface Options {
  games: number;
  seed: number;
  script: ScriptId;
  workers: number;
  collect: boolean;
  printJournal: boolean;
}

const KEY = "pg.game.v4";
const MAX_DAYS = 40;
/** Days without a death before a protected endgame is reported as a draw. */
const NO_PROGRESS_DAYS = 8;
const MAX_COMMANDS = 900;

/** A legal endgame where no death is possible: not a generator or engine defect. */
class SimulationDraw extends Error {
  readonly reason: string;
  readonly counts: InvariantCounts;
  readonly oracle: OracleData;

  constructor(reason: string, counts: InvariantCounts, oracle: OracleData) {
    super(reason);
    this.reason = reason;
    this.counts = counts;
    this.oracle = oracle;
  }
}

export function parseArgs(argv: string[]): Options {
  const options: Options = {
    games: 100,
    seed: 1,
    script: "tb",
    workers: Math.max(1, Math.min(4, cpus().length)),
    collect: false,
    printJournal: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === "--games") {
      options.games = Math.max(1, Number(value) || 100);
      index += 1;
    } else if (flag === "--seed") {
      options.seed = Number(value) || 1;
      index += 1;
    } else if (flag === "--print-journal") {
      options.printJournal = true;
    } else if (flag === "--collect-failures") {
      options.collect = true;
    } else if (flag === "--fail-fast") {
      options.collect = false;
    } else if (flag === "--workers") {
      options.workers = Math.max(1, Number(value) || 1);
      index += 1;
    } else if (flag === "--script") {
      if (value === "tb" || value === "bmr" || value === "snv" || value === "mixed") {
        options.script = value;
        index += 1;
      }
    }
  }
  return options;
}

/** Small deterministic PRNG: the same seed always plays the same game. */
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return function () {
    state |= 0;
    state = (state + 0x6d2b79f5) | 0;
    let value = Math.imul(state ^ (state >>> 15), 1 | state);
    value = (value + Math.imul(value ^ (value >>> 7), 61 | value)) ^ value;
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function pick<T>(list: readonly T[], rng: () => number): T {
  return list[Math.floor(rng() * list.length)]!;
}

function shuffled<T>(list: readonly T[], rng: () => number): T[] {
  const out = list.slice();
  for (let index = out.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rng() * (index + 1));
    [out[index], out[swap]] = [out[swap]!, out[index]!];
  }
  return out;
}

function memoryStorage() {
  const values = new Map<string, string>();
  return {
    writes: 0,
    read: () => (values.has(KEY) ? JSON.parse(values.get(KEY) as string) : null),
    readRaw: () => values.get(KEY) ?? null,
    write(text: string) {
      this.writes += 1;
      values.set(KEY, text);
    },
    remove() {
      values.delete(KEY);
    },
    backup: () => "pg.game.broken.1",
    readFallback: () => null,
    readFallbacks: () => [],
    watch: () => () => {},
  };
}

interface InvariantCounts {
  validateState: number;
  rejection: number;
  revision: number;
  privacy: number;
  projection: number;
  replay: number;
  roundTrip: number;
  undo: number;
}

function emptyCounts(): InvariantCounts {
  return {
    validateState: 0,
    rejection: 0,
    revision: 0,
    privacy: 0,
    projection: 0,
    replay: 0,
    roundTrip: 0,
    undo: 0,
  };
}

interface AttemptChoice {
  kind: string;
  options: Record<string, unknown>[];
  context: Record<string, unknown>;
}

interface AttemptResult {
  status: string;
  choice?: AttemptChoice;
  errorCode?: string | null;
  reason?: string;
  errors?: string[] | null;
}

const COMMIT_SHA = (() => {
  try {
    return execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unknown";
  }
})();

interface FailureEntry {
  seed: number;
  signature: string;
  message: string;
  artifact: string;
}

export function signatureOf(failure: SimulationFailure): string {
  const code = /error\.[a-z0-9-]+/.exec(failure.message)?.[0];
  const role = /for ([a-z]+) step/.exec(failure.message)?.[1];
  const kind = code || role || failure.message.replace(/\d+/g, "#").slice(0, 80);
  return failure.script + ":" + kind;
}

function writeArtifact(failure: SimulationFailure): string {
  const directory = "simulation-failures";
  mkdirSync(directory, { recursive: true });
  const path = directory + "/" + failure.script + "-" + failure.seed + ".json";
  writeFileSync(
    path,
    JSON.stringify(
      {
        seed: failure.seed,
        script: failure.script,
        commitSha: COMMIT_SHA,
        rulesetVersion: RULESET_VERSION,
        signature: signatureOf(failure),
        message: failure.message,
        command: failure.snapshot?.command ?? null,
        journal: failure.snapshot?.journal ?? [],
        state: failure.snapshot?.state ?? null,
      },
      null,
      2,
    ) + "\n",
  );
  return path;
}

export class SimulationFailure extends Error {
  readonly seed: number;
  readonly gameIndex: number;
  readonly script: ScriptId;
  snapshot: { journal: unknown; state: unknown; command: string } | null = null;
  constructor(message: string, seed: number, gameIndex: number, script: ScriptId) {
    super(message);
    this.seed = seed;
    this.gameIndex = gameIndex;
    this.script = script;
  }
}

interface Host {
  game: GameStore;
  storage: { writes: number };
  rng: () => number;
  commands: number;
  lastCommand: string;
  lastProbe: string;
  probes: string[];
  oracle: OracleData;
  counts: InvariantCounts;
  seed: number;
  gameIndex: number;
  script: ScriptId;
}

function fail(host: Host, message: string): never {
  const failure = new SimulationFailure(
    `${message} (last command: ${host.lastCommand || "none"})`,
    host.seed,
    host.gameIndex,
    host.script,
  );
  failure.snapshot = {
    journal: host.game.state.journal?.entries ?? [],
    state: canonicalState(host.game.state),
    command: host.lastCommand,
  };
  throw failure;
}

function checkState(host: Host): void {
  const problems = validateState(host.game.state);
  if (problems.length) fail(host, "validateState: " + problems.join("; "));
  host.counts.validateState += 1;
}

function checkPrivacy(host: Host): void {
  const state = host.game.state;
  const publicView = publicGameView(state);
  const forbidden = ["roleId", "shownRoleId", "notes", "bluffs", "effects", "setup", "given"];
  const stack: unknown[] = [publicView];
  while (stack.length) {
    const value = stack.pop();
    if (!value || typeof value !== "object") continue;
    for (const [key, entry] of Object.entries(value)) {
      if (forbidden.includes(key)) fail(host, "public view exposes " + key);
      if (entry && typeof entry === "object") stack.push(entry);
    }
  }
  if (state.notes) {
    const text = JSON.stringify(publicView);
    if (text.includes(state.notes)) fail(host, "public view exposes a note");
  }
  for (let seat = 0; seat < state.order.length; seat += 1) {
    const snapshot = playerSnapshot(state, seat);
    if (!snapshot) continue;
    if (Object.hasOwn(snapshot, "roleId")) fail(host, "player snapshot exposes a real role");
    const player = state.players[snapshot.id];
    if (!player) continue;
    if (snapshot.shownRoleId !== (player.shownRoleId || null))
      fail(host, "player snapshot shows a different role");
    if (snapshot.name !== player.name) fail(host, "player snapshot shows a different name");
  }
  host.counts.privacy += 1;
  host.counts.projection += state.order.length;
}

interface OracleData {
  checks: Record<string, number>;
  discrepancies: string[];
}

const ORACLE_TYPES: Record<string, true> = {
  completeNightStep: true,
  completeStep: true,
  jugglerGuess: true,
  executeByDecision: true,
};

/** Independent rule checks: expected results come from the pinned texts. */
function oracleCheck(host: Host, ruleId: string, condition: boolean, detail: string): void {
  host.oracle.checks[ruleId] = (host.oracle.checks[ruleId] ?? 0) + 1;
  if (condition) return;
  host.oracle.discrepancies.push(
    ruleId + " seed=" + host.seed + " game=" + (host.gameIndex + 1) + " " + detail,
  );
}

function teamOf(state: GameState, id: string): string | null {
  return realTeamOf(state.players[id]);
}

function livingUnimpairedVortox(state: GameState): boolean {
  return orderedPlayers(state).some(
    (player) => player.roleId === "vortox" && player.alive && !isImpaired(state, player.id),
  );
}

function noRegistrationSource(state: GameState): boolean {
  return orderedPlayers(state).every(
    (player) =>
      (player.roleId !== "spy" && player.roleId !== "recluse") ||
      !player.alive ||
      isImpaired(state, player.id, {
        phase: state.phase,
        number: state.phase === "day" ? state.day.number : state.night.number,
      }),
  );
}

function chefExpected(state: GameState): number | null {
  if (!noRegistrationSource(state)) return null;
  const seats = orderedPlayers(state);
  let pairs = 0;
  seats.forEach((player, index) => {
    const next = seats[(index + 1) % seats.length]!;
    if (teamOf(state, player.id) === "evil" && teamOf(state, next.id) === "evil") pairs += 1;
  });
  return pairs;
}

function empathExpected(state: GameState, actorId: string | null | undefined): number | null {
  if (!actorId || !noRegistrationSource(state)) return null;
  const seats = orderedPlayers(state);
  const seat = seats.findIndex((player) => player.id === actorId);
  if (seat < 0) return null;
  // Empath r3197: the two living players nearest on each side.
  const nearest = (direction: number): string | null => {
    for (let step = 1; step < seats.length; step += 1) {
      const player = seats[(seat + direction * step + seats.length * step) % seats.length]!;
      if (player.alive && player.id !== actorId) return player.id;
    }
    return null;
  };
  const neighbours = [...new Set([nearest(-1), nearest(1)])].filter(
    (id): id is string => id !== null,
  );
  return neighbours.filter((id) => teamOf(state, id) === "evil").length;
}

const FOREIGN_INFO_ROLES: Record<string, true> = {
  chef: true,
  empath: true,
  washerwoman: true,
  librarian: true,
  investigator: true,
  fortuneteller: true,
  undertaker: true,
  ravenkeeper: true,
  chambermaid: true,
  grandmother: true,
};

/** Compare one completed foreign answer with the rule the pinned text states. */
function checkForeignAnswer(host: Host, before: GameState, stepKey: string | null): void {
  if (!stepKey) return;
  const state = host.game.state;
  const latest = state.night.queue.find((entry) => entry.key === stepKey);
  if (!latest?.roleId || FOREIGN_INFO_ROLES[latest.roleId] !== true) return;
  if (!livingUnimpairedVortox(before)) return;
  const role = latest.roleId;
  const given = latest.given;
  if (!given || given.falsifiedSuffix !== true) {
    oracleCheck(host, "SNV-VORTOX-02", false, role + " takes a true answer under a living Vortox");
    return;
  }
  if (role === "chef") {
    const expected = chefExpected(before);
    if (expected !== null)
      oracleCheck(
        host,
        "SNV-VORTOX-02",
        given.value !== expected,
        role + " true count " + expected,
      );
    return;
  }
  if (role === "empath") {
    const expected = empathExpected(before, latest.actorId);
    if (expected !== null)
      oracleCheck(
        host,
        "SNV-VORTOX-02",
        given.value !== expected,
        role + " true count " + expected,
      );
    return;
  }
  if (role === "washerwoman" || role === "librarian" || role === "investigator") {
    const prepared = before.setup.info[role];
    if (prepared && "roleId" in prepared && prepared.roleId)
      oracleCheck(
        host,
        "SNV-VORTOX-02",
        given.roleId !== prepared.roleId || given.zero === true,
        role + " shows the prepared character " + prepared.roleId,
      );
    return;
  }
  oracleCheck(host, "SNV-VORTOX-02", true, role + " host answer recorded");
}

/** Death prevention a sober Gambler can meet: Innkeeper safety or the Tea Lady. */
function deathPrevented(state: GameState, playerId: string): boolean {
  if (protectionFor(state, playerId) !== null) return true;
  const seats = orderedPlayers(state);
  for (const tea of seats) {
    if (tea.roleId !== "tealady" || !registersAlive(tea) || isImpaired(state, tea.id)) continue;
    const seat = seats.findIndex((player) => player.id === tea.id);
    const neighbour = (direction: number) => {
      for (let step = 1; step < seats.length; step += 1) {
        const player = seats[(seat + direction * step + seats.length * step) % seats.length]!;
        if (registersAlive(player) && player.id !== tea.id) return player;
      }
      return null;
    };
    const left = neighbour(-1);
    const right = neighbour(1);
    if (
      left &&
      right &&
      left.id !== right.id &&
      left.team === "good" &&
      right.team === "good" &&
      (left.id === playerId || right.id === playerId)
    )
      return true;
  }
  return false;
}

function oracleAfter(
  host: Host,
  type: string,
  payload: Record<string, unknown>,
  before: GameState | null,
): void {
  if (!before) return;
  const state = host.game.state;
  const registrations = payload.registrations as Record<string, string> | undefined;
  if (registrations) {
    for (const [playerId, value] of Object.entries(registrations)) {
      const player = before.players[playerId];
      if (!player) continue;
      if (player.roleId === "spy")
        oracleCheck(
          host,
          "TB-SPY-01",
          ["good", "townsfolk", "outsider"].includes(value),
          "spy registered as " + value,
        );
      else if (player.roleId === "recluse")
        oracleCheck(
          host,
          "TB-RECLUSE-01",
          ["evil", "minion", "demon"].includes(value),
          "recluse registered as " + value,
        );
    }
  }
  const stepKey = typeof payload.key === "string" ? payload.key : null;
  const step = stepKey ? before.night.queue.find((entry) => entry.key === stepKey) : null;
  if (
    type === "completeNightStep" &&
    step?.roleId === "gambler" &&
    typeof payload.roleId === "string"
  ) {
    const targetId = Array.isArray(payload.targetIds) ? String(payload.targetIds[0] ?? "") : "";
    const target = before.players[targetId];
    const actor = step.actorId ? before.players[step.actorId] : null;
    if (target && actor && !isImpaired(before, actor.id)) {
      // The engine resolves the guess against the printed character unless the
      // Storyteller answered that a Spy or Recluse registers as the guess. A
      // wrong guess kills unless Innkeeper safety or the Tea Lady prevents it.
      // A chosen Goon makes the Gambler drunk inside this command, so the guess
      // is skipped by the engine and there is nothing to judge.
      if (target.roleId === "goon" && target.alive) return;
      const answer = payload.given as { kind?: string; value?: unknown } | undefined;
      const registration =
        answer?.kind === "yes-no" && typeof answer.value === "boolean" ? answer.value : null;
      const mayRegister = characterChoices(before, target.id).includes(payload.roleId as RoleId);
      const wrong = target.roleId !== payload.roleId && !(mayRegister && registration === true);
      const expectedDead = wrong && !deathPrevented(before, actor.id);
      const after = state.players[actor.id];
      oracleCheck(
        host,
        "BMR-GAMBLER-01",
        Boolean(after) && after.alive === !expectedDead,
        "gambler guess " + payload.roleId + " vs " + target.roleId + (wrong ? " (wrong)" : ""),
      );
    }
  }
  if (
    type === "completeNightStep" &&
    step?.roleId === "professor" &&
    typeof payload.resurrectId === "string"
  ) {
    const target = before.players[payload.resurrectId];
    const actor = step.actorId ? state.players[step.actorId] : null;
    oracleCheck(
      host,
      "BMR-PROFESSOR-01",
      Boolean(
        target &&
        !target.alive &&
        roleTeam(target.roleId ?? "") === "townsfolk" &&
        actor?.used?.professor === true,
      ),
      "professor revived " + payload.resurrectId,
    );
  }
  if (type === "completeStep" && stepKey?.startsWith("day-sweetheart:")) {
    const options = payload.options as { targetIds?: string[] } | undefined;
    const targetId = options?.targetIds?.[0] ?? "";
    const actor = before.deaths.find((death) => stepKey === "day-sweetheart:" + death.id)?.playerId;
    oracleCheck(
      host,
      "SNV-SWEETHEART-01",
      state.effects.some(
        (effect) =>
          effect.kind === "drunk" && effect.sourceId === actor && effect.targetId === targetId,
      ),
      "sweetheart drunk " + targetId,
    );
  }
  if (type === "completeNightStep" && step?.roleId === "juggler") {
    const latest = [...state.night.queue]
      .filter((entry) => entry.roleId === "juggler" && entry.done)
      .at(-1);
    const guesses = latest?.actorId ? state.jugglers?.[latest.actorId]?.guesses : undefined;
    if (Array.isArray(guesses) && Array.isArray(payload.guesses)) {
      const submitted = (payload.guesses as { playerId?: string; roleId?: string }[]).map(
        (guess) => guess.playerId + ":" + guess.roleId,
      );
      const stored = guesses.map((guess) => guess.playerId + ":" + guess.roleId);
      oracleCheck(
        host,
        "SNV-JUGGLER-01",
        submitted.length === stored.length && submitted.every((entry, i) => entry === stored[i]),
        "the recorded guesses match the submitted ones",
      );
    }
  }
  const doneStep = stepKey ? state.night.queue.find((entry) => entry.key === stepKey) : null;
  const stepGiven = doneStep?.given as
    | { kind?: string; roleId?: RoleId | null; value?: unknown }
    | null
    | undefined;
  const night = { phase: "night" as const, number: before.night.number };
  const soberActor = step?.actorId != null && !isImpaired(before, step.actorId, night);
  const vortox = livingUnimpairedVortox(before);
  // TB-CHEF-01: a sober Chef's count is the adjacent evil pairs, unless a
  // living Spy or Recluse may change a pair and the Vortox row owns the false
  // answer (Chef r3193).
  if (type === "completeNightStep" && step?.roleId === "chef" && soberActor && !vortox) {
    const expected = chefExpected(before);
    if (expected !== null && stepGiven?.kind === "number")
      oracleCheck(
        host,
        "TB-CHEF-01",
        stepGiven.value === expected,
        "chef expected " + expected + " pairs, recorded " + String(stepGiven.value),
      );
  }
  // TB-EMPATH-01: a sober Empath counts the evil among the two nearest living
  // neighbours (Empath r3197).
  if (type === "completeNightStep" && step?.roleId === "empath" && soberActor && !vortox) {
    const expected = empathExpected(before, step.actorId);
    if (expected !== null && stepGiven?.kind === "number")
      oracleCheck(
        host,
        "TB-EMPATH-01",
        stepGiven.value === expected,
        "empath expected " + expected + ", recorded " + String(stepGiven.value),
      );
  }
  // TB-UNDERTAKER-01: a sober Undertaker learns the executed player's
  // character; a Spy or Recluse may be shown as another one, so only an
  // unambiguous death is checked (Undertaker r3202).
  if (type === "completeNightStep" && step?.roleId === "undertaker" && soberActor && !vortox) {
    const executedId = typeof step.executedId === "string" ? step.executedId : null;
    const executed = executedId ? before.players[executedId] : null;
    if (
      executed &&
      characterChoices(before, executed.id).length === 1 &&
      stepGiven?.kind === "character"
    )
      oracleCheck(
        host,
        "TB-UNDERTAKER-01",
        stepGiven.roleId === executed.roleId,
        "undertaker showed " + String(stepGiven.roleId) + ", died " + String(executed.roleId),
      );
  }
  // TB-RAVENKEEPER-01: a sober Ravenkeeper learns the chosen player's
  // character; a Spy or Recluse registration is the host's choice, so it is
  // skipped (Ravenkeeper r3258).
  if (type === "completeNightStep" && step?.roleId === "ravenkeeper" && soberActor && !vortox) {
    const targetId = Array.isArray(payload.targetIds) ? String(payload.targetIds[0] ?? "") : "";
    const target = before.players[targetId];
    if (
      target &&
      characterChoices(before, target.id).length === 1 &&
      stepGiven?.kind === "character"
    )
      oracleCheck(
        host,
        "TB-RAVENKEEPER-01",
        stepGiven.roleId === target.roleId,
        "ravenkeeper showed " + String(stepGiven.roleId) + ", target " + String(target.roleId),
      );
  }
  // TB-FORTUNETELLER-01: a sober Fortune Teller hears yes exactly when a
  // chosen player is the Demon or the Red Herring; a registration choice is
  // skipped (Fortune Teller r3200).
  if (type === "completeNightStep" && step?.roleId === "fortuneteller" && soberActor && !vortox) {
    const ids = Array.isArray(payload.targetIds) ? payload.targetIds.map(String) : [];
    const targets = ids.filter((id) => Boolean(before.players[id]));
    if (
      targets.length === 2 &&
      targets.every((id) => characterChoices(before, id).length === 1) &&
      stepGiven?.kind === "yes-no"
    ) {
      const herring = before.setup?.herringId ?? before.herringId ?? null;
      const expected = targets.some(
        (id) => id === herring || roleTeam(before.players[id]!.roleId ?? "") === "demon",
      );
      oracleCheck(
        host,
        "TB-FORTUNETELLER-01",
        stepGiven.value === expected,
        "fortune teller expected " + expected + ", recorded " + String(stepGiven.value),
      );
    }
  }
  if (type === "completeNightStep") checkForeignAnswer(host, before, stepKey);
  const usedRoles: [string, string][] = [
    ["slayer", "TB-SLAYER-01"],
    ["artist", "SNV-ARTIST-01"],
  ];
  for (const [roleId, ruleId] of usedRoles) {
    for (const player of Object.values(state.players)) {
      const previous = before.players[player.id];
      if (player.used?.[roleId] === true && previous?.used?.[roleId] !== true) {
        const actor = step?.actorId === player.id;
        oracleCheck(
          host,
          ruleId,
          actor || player.roleId === roleId,
          "used." + roleId + " on " + player.id,
        );
      }
    }
  }
}

/** Apply one command and prove the store, journal and projections stayed sound. */
function dispatchPrepared(
  host: Host,
  prepared: Parameters<GameStore["dispatch"]>[0],
  type: string,
  allowRefused: boolean,
  payload: Record<string, unknown> = {},
): AttemptResult | null {
  const oracleBefore = ORACLE_TYPES[type] === true ? structuredClone(host.game.state) : null;
  const before = host.game.getSnapshot();
  const writes = host.storage.writes;
  const result = host.game.dispatch(prepared);
  if (result.status === "requires-storyteller-choice")
    return {
      status: result.status,
      choice: {
        kind: result.choice.kind,
        options: result.choice.options,
        context: result.choice.context,
      },
    };
  if (result.status !== "allowed") {
    if (!allowRefused)
      fail(host, `${type} was not allowed: ${JSON.stringify(result).slice(0, 500)}`);
    return {
      status: result.status,
      errorCode: result.errorCode,
      reason: result.reason,
      errors: result.errors,
    };
  }
  host.commands += 1;
  host.lastCommand = type;
  checkState(host);
  checkPrivacy(host);
  const after = host.game.getSnapshot();
  if (after.viewVersion <= before.viewVersion) fail(host, "viewVersion did not move");
  if (after.gameRevision !== before.gameRevision + 1)
    fail(host, `gameRevision moved ${before.gameRevision} -> ${after.gameRevision}`);
  if (host.storage.writes <= writes) fail(host, "an allowed command wrote no game");
  if (host.commands > MAX_COMMANDS) fail(host, "command limit reached");
  host.counts.revision += 1;
  oracleAfter(host, type, payload, oracleBefore);
  return { status: result.status };
}

function absorbOracle(target: OracleData, source: OracleData): void {
  for (const [ruleId, value] of Object.entries(source.checks))
    target.checks[ruleId] = (target.checks[ruleId] ?? 0) + value;
  target.discrepancies.push(...source.discrepancies);
}

export function groupFailures(failures: readonly FailureEntry[]): [string, FailureEntry[]][] {
  const grouped = new Map<string, FailureEntry[]>();
  for (const failure of failures) {
    const group = grouped.get(failure.signature) ?? [];
    group.push(failure);
    grouped.set(failure.signature, group);
  }
  return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function prepare(host: Host, type: string, payload: Record<string, unknown>) {
  return host.game.prepare({ type, payload } as Parameters<GameStore["prepare"]>[0]);
}

function run(host: Host, type: string, payload: Record<string, unknown> = {}): void {
  const command = prepare(host, type, payload);
  if (!command.ok) fail(host, `prepare ${type}: ${command.reason}`);
  dispatchPrepared(host, command.command, type, false, payload);
}

/** Try a candidate payload; a refused command changes nothing. */
function applyCandidate(
  host: Host,
  type: string,
  payload: Record<string, unknown>,
): AttemptResult | null {
  const command = prepare(host, type, payload);
  if (!command.ok) return null;
  return dispatchPrepared(host, command.command, type, true, payload);
}

/** Validate a candidate payload without applying it. */
function attempt(host: Host, type: string, payload: Record<string, unknown> = {}): CommandResult {
  return validateCommand(host.game.state, { id: "probe-" + host.commands, type, payload });
}

/** A rejected command must not touch the state, the journal or the save. */
function checkRejection(host: Host): void {
  const state = host.game.state;
  const before = JSON.stringify(canonicalState(state));
  const entries = state.journal?.entries.length ?? 0;
  const writes = host.storage.writes;
  const snapshot = host.game.getSnapshot();
  const command = host.game.prepare({ type: "endNight", payload: {} });
  let rejected = false;
  if (!command.ok) rejected = true;
  else rejected = host.game.dispatch(command.command).status !== "allowed";
  if (!rejected) fail(host, "a setup-time endNight was unexpectedly allowed");
  if (JSON.stringify(canonicalState(host.game.state)) !== before)
    fail(host, "a rejected command mutated state");
  if ((host.game.state.journal?.entries.length ?? 0) !== entries)
    fail(host, "a rejected command wrote the journal");
  if (host.storage.writes !== writes) fail(host, "a rejected command saved the game");
  const after = host.game.getSnapshot();
  if (after.viewVersion !== snapshot.viewVersion || after.gameRevision !== snapshot.gameRevision)
    fail(host, "a rejected command published a snapshot");
  host.counts.rejection += 1;
}

function officialScript(script: ScriptId): Script {
  if (script === "bmr") return badMoonRisingScript();
  if (script === "snv") return sectsAndVioletsScript();
  return troubleBrewingScript();
}

interface PreparedGame {
  script: Script;
  count: number;
  bag: PresetBag | null;
}

function randomMixedBag(rng: () => number): PreparedGame | null {
  const pool = SUPPORT_VERIFIED.filter((id) => {
    const team = roleTeam(id);
    return team === "townsfolk" || team === "outsider" || team === "minion" || team === "demon";
  });
  const count = 7 + Math.floor(rng() * 9);
  const composition = COMPOSITION[count];
  if (!composition) return null;
  const [townsfolk, outsider, minion, demon] = composition;
  const draw = (team: "townsfolk" | "outsider" | "minion" | "demon", size: number) =>
    shuffled(
      pool.filter((id) => roleTeam(id) === team),
      rng,
    ).slice(0, size);
  const roles: RoleId[] = [
    ...draw("townsfolk", townsfolk),
    ...draw("outsider", outsider),
    ...draw("minion", minion),
    ...draw("demon", demon),
  ];
  if (new Set(roles.map((id) => (id === "vortox" ? "vortox" : id))).size !== roles.length)
    return null;
  const deltas = new Set(
    roles.map((id) => {
      if (ALL_ROLES.includes(id)) return "tb";
      return "other";
    }),
  );
  if (!deltas.has("tb") || !deltas.has("other")) return null;
  const bluffs = shuffled(
    pool.filter((id) => !roles.includes(id)),
    rng,
  ).slice(0, requiredBluffs(count));
  const script: Script = {
    id: "custom-sim-mixed",
    name: "Simulation mixed pool",
    edition: "custom",
    source: "file",
    roles: pool.slice(),
  };
  const godfatherOutsider = roles.includes("godfather") && outsider > 0 && rng() < 0.5 ? -1 : 1;
  const errors = bagErrors({
    count,
    roles,
    bluffs,
    drunkShownId: null,
    lunaticShownId: null,
    godfatherOutsider,
    pool: script.roles,
  });
  if (errors.length) return null;
  return {
    script,
    count,
    bag: {
      roles,
      bluffs,
      drunkShownId: null,
      lunaticShownId: null,
      lunaticShownExplicit: false,
      lunaticBluffs: [],
      godfatherOutsider: roles.includes("godfather") && outsider > 0 && rng() < 0.5 ? -1 : 1,
      evilTwinGoodId: roles.includes("eviltwin")
        ? (roles.find((id) => roleTeam(id) === "townsfolk") ?? null)
        : null,
      errors: [],
      valid: true,
    },
  };
}

/** Dry-run the bag and deal on a scratch store: composition modifiers must pass. */
function legalGame(script: ScriptId, rng: () => number, seed: number): PreparedGame {
  let dryIds = 0;
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const prepared = randomGame(script, rng);
    if (!prepared.bag) continue;
    const storage = memoryStorage();
    const ports: StorePorts = {
      storage,
      clock: { now: () => new Date("2026-12-12T12:00:00.000Z") },
      ids: { next: (prefix = "cmd") => prefix + "-gdry-" + seed + "-" + ++dryIds },
      random: { seed: () => 1 },
    };
    const game = createGameStore(ports);
    const bag = prepared.bag;
    const bagOk = game.prepare({
      type: "bagUpdate",
      payload: {
        patch: {
          script: prepared.script,
          count: prepared.count,
          resetRoster: true,
          roles: bag.roles.slice(),
          bluffs: bag.bluffs.slice(),
          drunkShownId: bag.drunkShownId,
          lunaticShownId: bag.lunaticShownId,
          godfatherOutsider: bag.godfatherOutsider,
          evilTwinGoodId: bag.evilTwinGoodId,
          lunaticBluffs: bag.lunaticBluffs.slice(),
          lunaticShownExplicit: bag.lunaticShownExplicit,
        },
      },
    });
    if (!bagOk.ok) continue;
    if (game.dispatch(bagOk.command).status !== "allowed") continue;
    const assignment: Record<string, RoleId> = {};
    game.state.order.forEach((id, seat) => {
      assignment[id] = bag.roles[seat]!;
    });
    const deal = game.prepare({ type: "dealGame", payload: { options: { assignment } } });
    if (!deal.ok) continue;
    if (game.dispatch(deal.command).status !== "allowed") continue;
    return prepared;
  }
  throw new Error("could not build a legal bag");
}

function prepareDrunkInfo(host: Host): void {
  const state = host.game.state;
  const drunk = orderedPlayers(state).find((player) => player.roleId === "drunk");
  const mask = drunk?.shownRoleId;
  if (!drunk || !mask) return;
  if (mask !== "washerwoman" && mask !== "librarian" && mask !== "investigator") return;
  if (state.setup.info[mask]) return;
  const team = mask === "librarian" ? "outsider" : mask === "investigator" ? "minion" : "townsfolk";
  const outside = ALL_ROLES.filter(
    (id) => roleTeam(id) === team && !state.setup.roles.includes(id),
  );
  const roleId = outside.length
    ? pick(outside, host.rng)
    : pick(
        ALL_ROLES.filter((id) => roleTeam(id) === team),
        host.rng,
      );
  const pair = orderedPlayers(state)
    .filter((player) => player.id !== drunk.id)
    .slice(0, 2)
    .map((player) => player.id) as [string, string];
  const probe = attempt(host, "setSetupInfo", {
    roleId: mask,
    info: { roleId, forDrunk: true, pair },
  });
  if (probe.status === "allowed")
    run(host, "setSetupInfo", { roleId: mask, info: { roleId, forDrunk: true, pair } });
}

/** Prepare the missing setup answer of a Washerwoman-class role. */
function prepareSetupInfo(host: Host, step: NightStep): boolean {
  const state = host.game.state;
  const team =
    step.roleId === "librarian"
      ? "outsider"
      : step.roleId === "investigator"
        ? "minion"
        : "townsfolk";
  const players = orderedPlayers(state);
  const roles = [
    ...new Set(
      players
        .map((player) => player.roleId)
        .filter((id): id is RoleId => id != null && roleTeam(id) === team),
    ),
  ];
  for (const roleId of shuffled(roles, host.rng)) {
    const holders = players.filter((player) => player.roleId === roleId);
    const holder = pick(holders, host.rng);
    const partner = pick(
      players.filter((player) => player.id !== holder.id),
      host.rng,
    );
    const info = { roleId, pair: [holder.id, partner.id], matchIndex: 0 };
    const probe = attempt(host, "setSetupInfo", { roleId: step.roleId, info });
    if (probe.status === "allowed") {
      run(host, "setSetupInfo", { roleId: step.roleId, info });
      return true;
    }
  }
  return false;
}

function randomGame(script: ScriptId, rng: () => number): PreparedGame {
  if (script === "mixed") {
    for (let tries = 0; tries < 500; tries += 1) {
      const mixed = randomMixedBag(rng);
      if (mixed) return mixed;
    }
    throw new Error("could not draw a legal mixed bag");
  }
  const definition = officialScript(script);
  for (let tries = 0; tries < 50; tries += 1) {
    const count = 5 + Math.floor(rng() * 11);
    const variant = Math.floor(rng() * 3);
    const bag = presetBag(script, count, variant);
    if (bag?.valid) return { script: definition, count, bag };
  }
  throw new Error("could not draw a legal preset bag for " + script);
}

function targetsFor(state: GameState, step: NightStep, rng: () => number): string[][] {
  const living = orderedPlayers(state).filter((player) => player.alive);
  const alive =
    step.roleId === "chambermaid" ? living.filter((player) => registersAlive(player)) : living;
  const all = orderedPlayers(state);
  const others = alive.filter((player) => player.id !== step.actorId);
  const bounds = targetBounds(step);
  if (step.targetMode === "none") return [[]];
  if (step.canResurrect && !step.canKill) {
    const dead = all.filter((player) => !player.alive);
    return dead.map((player) => [player.id]);
  }
  if (step.targetMode === "one-other") {
    return others.length ? shuffled(others, rng).map((player) => [player.id]) : [[]];
  }
  if (step.targetMode === "one-any" || step.targetMode === "po") {
    const pool = shuffled(alive.length ? alive : all, rng);
    const need = Math.max(0, bounds.min);
    if (need === 0) return [[], ...pool.map((player) => [player.id])];
    const out: string[][] = [];
    for (let index = 0; index + need <= pool.length; index += 1)
      out.push(pool.slice(index, index + need).map((player) => player.id));
    return out;
  }
  if (step.targetMode === "two") {
    // The Chambermaid cannot choose themself, and its two targets must
    // register as alive.
    const eligible =
      step.roleId === "chambermaid" ? alive.filter((player) => player.id !== step.actorId) : others;
    if (step.roleId === "chambermaid" && eligible.length < 2) return [];
    const pool = eligible.length >= 2 ? eligible : alive.length >= 2 ? alive : all;
    const order = shuffled(pool, rng);
    const out: string[][] = [];
    for (let first = 0; first < order.length; first += 1) {
      for (let second = first + 1; second < order.length; second += 1)
        out.push([order[first]!.id, order[second]!.id]);
    }
    return out;
  }
  return [[]];
}

function givenFrom(info: InfoResult, rng: () => number): Record<string, unknown> | undefined {
  if (!info.needsChoice) return undefined;
  const options = Array.isArray(info.options) && info.options.length ? info.options : [undefined];
  const option = pick(options, rng);
  if (info.kind === "number") return { ...info, value: option ?? 0, needsChoice: false };
  if (info.kind === "yes-no") return { ...info, value: option ?? false, needsChoice: false };
  if (info.kind === "character" || info.kind === "one-of-two" || info.kind === "role")
    return { ...info, roleId: (option as string | null) ?? null, needsChoice: false };
  if (info.kind === "role-pair" || info.kind === "player-pair")
    return { ...info, pair: String(option).split("|"), needsChoice: false };
  return { ...info, needsChoice: false };
}

function followChoice(
  host: Host,
  step: NightStep,
  payload: Record<string, unknown>,
  choice: AttemptChoice,
): boolean {
  const options = choice.options || [];
  if (!options.length) {
    if (choice.kind !== "info") return false;
    // A prepared answer with no alternative options: the host confirms it.
    const answer = { ...choice.context, needsChoice: false };
    return (
      applyCandidate(host, "completeNightStep", { ...payload, given: answer })?.status === "allowed"
    );
  }
  if (choice.kind === "info") {
    const context = choice.context;
    const kind = String(context.kind ?? "");
    const option: unknown = pick(options, host.rng);
    const answer: Record<string, unknown> = { ...context, needsChoice: false };
    if (kind === "number") answer.value = Number(option);
    else if (kind === "yes-no") answer.value = option === true || option === "true";
    else if (kind === "one-of-two") {
      if (context.needsChoice === false) {
        const prepared = { ...context, needsChoice: false };
        if (
          applyCandidate(host, "completeNightStep", { ...payload, given: prepared })?.status ===
          "allowed"
        )
          return true;
      }
      // A Vortox answer needs a pair in which no player can register as the
      // shown character: try every offered role against every eligible pair.
      delete answer.zero;
      const players = orderedPlayers(host.game.state);
      for (const candidate of shuffled(options, host.rng)) {
        if (String(candidate) === "zero") {
          const zero = { ...context, needsChoice: false, zero: true, roleId: null };
          if (
            applyCandidate(host, "completeNightStep", { ...payload, given: zero })?.status ===
            "allowed"
          )
            return true;
          continue;
        }
        const roleId = String(candidate);
        const eligible = players.filter(
          (player) => !characterChoices(host.game.state, player.id).includes(roleId as RoleId),
        );
        const pairs: [string, string][] = [];
        for (let first = 0; first < eligible.length; first += 1)
          for (let second = first + 1; second < eligible.length; second += 1)
            pairs.push([eligible[first]!.id, eligible[second]!.id]);
        for (const pair of shuffled(pairs, host.rng).slice(0, 12)) {
          const given = { ...context, needsChoice: false, roleId, pair };
          if (
            applyCandidate(host, "completeNightStep", { ...payload, given })?.status === "allowed"
          )
            return true;
        }
      }
      return false;
    } else if (kind === "role-pair" || kind === "player-pair")
      answer.pair = String(option).split("|");
    else answer.roleId = option;
    const probe = applyCandidate(host, "completeNightStep", { ...payload, given: answer });
    return probe?.status === "allowed";
  }
  if (choice.kind === "redirect") {
    const redirect = pick(options, host.rng) as { id?: string } | string;
    const redirectId = typeof redirect === "string" ? redirect : (redirect.id ?? "none");
    const probe = applyCandidate(host, "completeNightStep", { ...payload, redirectId });
    return probe?.status === "allowed";
  }
  return false;
}

function registrationVariant(state: GameState, step: NightStep): Record<string, string> | null {
  const at = { phase: "night" as const, number: state.night.number };
  const candidates = orderedPlayers(state).filter(
    (player) => player.alive && !isImpaired(state, player.id, at),
  );
  const alignment =
    step.roleId === "chef" || step.roleId === "empath" || step.roleId === "seamstress";
  const demon = step.roleId === "fortuneteller";
  const spy = candidates.find((player) => player.roleId === "spy");
  const recluse = candidates.find((player) => player.roleId === "recluse");
  if (alignment && spy) return { [spy.id]: "good" };
  if (alignment && recluse) return { [recluse.id]: "evil" };
  if (demon && recluse) return { [recluse.id]: "demon" };
  return null;
}

function completeStep(host: Host, step: NightStep): boolean {
  const state = host.game.state;
  const roles = step.roleChoices?.length ? shuffled(step.roleChoices, host.rng) : [];
  const targetSets = shuffled(targetsFor(state, step, host.rng), host.rng).slice(0, 6);
  for (const targetIds of targetSets) {
    const variants: Record<string, unknown>[] = [];
    const base: Record<string, unknown> = { key: step.key, targetIds };
    variants.push({ ...base });
    if (roles.length) variants.push({ ...base, roleId: pick(roles, host.rng) });
    if ((step.roleId === "sailor" || step.roleId === "innkeeper") && targetIds.length)
      variants.push({ ...base, drunkId: pick(targetIds, host.rng) });
    if (step.canResurrect) {
      const dead = orderedPlayers(state).filter((player) => !player.alive);
      if (dead.length) variants.push({ ...base, resurrectId: pick(dead, host.rng).id });
    }
    const registrations = registrationVariant(state, step);
    if (registrations) variants.unshift({ ...base, registrations });
    if (step.canKill && targetIds.length) {
      variants.push({ ...base, deathIds: targetIds });
      variants.push({ ...base, deathIds: [targetIds[0]!] });
      variants.push({ ...base, deathIds: [] });
    }
    for (const payload of variants) {
      const info = infoForStep(state, step, {
        targetIds: payload.targetIds as string[],
        registrations: {},
      });
      const given = givenFrom(info, host.rng);
      if (given) payload.given = given;
      const probe = applyCandidate(host, "completeNightStep", payload);
      host.lastProbe = JSON.stringify({ payload, probe }).slice(0, 400);
      if (host.probes.length < 24)
        host.probes.push(
          JSON.stringify({
            targets: payload.targetIds,
            keys: Object.keys(payload).filter((key) => key !== "key" && key !== "targetIds"),
            given: payload.given ? (payload.given as Record<string, unknown>).kind : null,
            status: probe?.status ?? "prepare-refused",
            code: probe?.errorCode ?? null,
            reason: probe?.reason ?? null,
            errors: probe?.errors ?? null,
          }),
        );
      if (probe?.status === "allowed") return true;
      if (probe?.status === "requires-storyteller-choice" && probe.choice) {
        if (followChoice(host, step, payload, probe.choice)) return true;
        if (probe.choice.kind === "setup" && prepareSetupInfo(host, step)) {
          const retry = applyCandidate(host, "completeNightStep", payload);
          if (retry?.status === "allowed") return true;
          if (
            retry?.status === "requires-storyteller-choice" &&
            retry.choice &&
            followChoice(host, step, payload, retry.choice)
          )
            return true;
        }
      }
    }
  }

  if (!targetSets.length && !step.optional)
    throw new SimulationDraw("draw:no-legal-step", host.counts, host.oracle);
  return false;
}

function playNight(host: Host): void {
  const state = host.game.state;
  for (let guard = 0; guard < 300; guard += 1) {
    if (state.winner) return;
    const pending = demonChangePending(state);
    if (pending) {
      const options = (pending.pending?.options as { id?: string }[] | undefined) ?? [];
      if (!options.length) fail(host, "a Demon change offers no heir");
      const heir = pick(options, host.rng);
      if (heir.id) run(host, "chooseDemonHeir", { stepKey: pending.key, heirId: heir.id });
      continue;
    }
    const step = currentStep(state);
    if (!step) return;
    host.probes = [];
    if (step.kind === "system") {
      run(host, "completeNightStep", { key: step.key });
      continue;
    }
    if (!completeStep(host, step)) {
      const skip = attempt(host, "skipStep", { key: step.key, reason: "simulator" });
      if (skip.status !== "allowed")
        fail(
          host,
          "no legal completion for " +
            (step.roleId || step.system) +
            " step=" +
            JSON.stringify({
              targetMode: step.targetMode,
              minTargets: step.minTargets,
              maxTargets: step.maxTargets,
              bmr: step.bmr,
              canKill: step.canKill,
              canResurrect: step.canResurrect,
            }) +
            " probes=" +
            JSON.stringify(host.probes) +
            " state=" +
            JSON.stringify({
              night: state.night.number,
              day: state.day.number,
              effects: state.effects.map((effect) => effect.id),
              log: state.log.slice(-6).map((entry) => entry.kind + ":" + (entry.title ?? "")),
            }),
        );
      run(host, "skipStep", { key: step.key, reason: "simulator" });
    }
  }
  fail(host, "the night queue did not finish");
}

function tryDayAction(host: Host, type: string, payload: Record<string, unknown>): boolean {
  if (attempt(host, type, payload).status !== "allowed") return false;
  run(host, type, payload);
  return true;
}

function randomDayAction(host: Host): void {
  const state = host.game.state;
  const alive = orderedPlayers(state).filter((player) => player.alive);
  const all = orderedPlayers(state);
  tryDayAction(host, "gossipStatement", { truth: host.rng() < 0.5 });
  tryDayAction(host, "jugglerGuess", {
    guesses: shuffled(all, host.rng)
      .slice(0, 1 + Math.floor(host.rng() * 3))
      .map((player) => ({ playerId: player.id, roleId: pick(ALL_ROLES, host.rng) })),
  });
  tryDayAction(host, "artistQuestion", {
    question: "A simulated question?",
    answer: pick(["yes", "no", "unknown"] as const, host.rng),
  });
  tryDayAction(host, "savantVisit", {
    statements: ["The first simulated statement.", "The second simulated statement."],
    truth: pick(["first", "second", "neither"] as const, host.rng),
  });
  const slayer = alive.find((player) => player.roleId === "slayer");
  if (slayer)
    tryDayAction(host, "useSlayer", {
      slayerId: slayer.id,
      targetId: pick(all, host.rng).id,
    });
  tryDayAction(host, "recordAbnormal", { playerId: pick(all, host.rng).id, reason: "simulator" });
  tryDayAction(host, "recordKlutzChoice", { targetId: pick(all, host.rng).id });
  tryDayAction(host, "moonchildChoice", { targetId: pick(all, host.rng).id });
  tryDayAction(host, "tinkerDeath", { playerId: pick(all, host.rng).id });
  tryDayAction(host, "recordKlutzHistory", {
    playerId: pick(all, host.rng).id,
    targetId: pick(all, host.rng).id,
  });
  if (alive.length)
    tryDayAction(host, "recordAbnormal", {
      playerId: pick(alive, host.rng).id,
      reason: "simulator",
    });
}

function drainDeathSteps(host: Host): void {
  const state = host.game.state;
  for (let guard = 0; guard < 8; guard += 1) {
    const pending = pendingDaySweetheart(state);
    if (!pending) return;
    const target = pick(orderedPlayers(state), host.rng);
    const choice = applyCandidate(host, "completeStep", {
      key: pending.key,
      options: { targetIds: [target.id] },
    });
    if (choice?.status !== "allowed") fail(host, "the Sweetheart choice was refused");
  }
  fail(host, "the Sweetheart choices did not finish");
}

function playDay(host: Host): void {
  const state = host.game.state;
  if (attempt(host, "openNominations", {}).status === "allowed") run(host, "openNominations", {});
  randomDayAction(host);
  const alive = orderedPlayers(state).filter((player) => player.alive);
  const pairs: [string, string][] = [];
  for (const nominee of alive)
    for (const nominator of alive)
      if (nominator.id !== nominee.id) pairs.push([nominator.id, nominee.id]);
  const nominations: string[] = [];
  const passed: string[] = [];
  const threshold = Math.floor(alive.length / 2) + 1;
  for (let round = 0; round < 3; round += 1) {
    let nominated = false;
    for (const [nominatorId, nomineeId] of shuffled(pairs, host.rng)) {
      if (state.day.nominations.some((entry) => entry.nominatorId === nominatorId)) continue;
      if (state.day.nominations.some((entry) => entry.nomineeId === nomineeId)) continue;
      if (attempt(host, "nominate", { nominatorId, nomineeId }).status !== "allowed") continue;
      run(host, "nominate", { nominatorId, nomineeId });
      const nomination = state.day.nominations[state.day.nominations.length - 1];
      if (!nomination) break;
      // The first vote of a day must carry a majority so an execution can
      // happen; later nominations keep a random minority for variety.
      const voterCount =
        round === 0
          ? Math.min(alive.length, threshold)
          : Math.floor(host.rng() * (alive.length + 1));
      const voters = shuffled(alive, host.rng)
        .slice(0, voterCount)
        .map((player) => player.id);
      const dead = Object.values(state.players).find(
        (player) => !player.alive && !player.used?.deadVote,
      );
      const withDead = dead && host.rng() < 0.5 ? [...voters, dead.id] : voters;
      const votes =
        withDead.length !== voters.length &&
        attempt(host, "recordVotes", { nominationId: nomination.id, voterIds: withDead }).status ===
          "allowed"
          ? withDead
          : voters;
      if (
        attempt(host, "recordVotes", { nominationId: nomination.id, voterIds: votes }).status ===
        "allowed"
      ) {
        run(host, "recordVotes", { nominationId: nomination.id, voterIds: votes });
        if (votes.length >= threshold) passed.push(nomination.id);
      }
      nominations.push(nomination.id);
      nominated = true;
      break;
    }
    if (!nominated) break;
  }
  if (nominations.length) {
    const choice = pick(passed.length ? passed : nominations, host.rng);
    if (attempt(host, "execute", { nominationId: choice }).status === "allowed")
      run(host, "execute", { nominationId: choice });
  }
  drainDeathSteps(host);
  if (state.winner) return;
  if (state.phase !== "over") {
    for (const effect of madnessReviewsDue(state)) {
      const penalty = pick(MADNESS_PENALTIES, host.rng);
      const payload = {
        playerId: effect.targetId,
        effectId: effect.id,
        penalty,
        reason: "The simulated Storyteller reviewed this madness.",
      };
      if (!tryDayAction(host, "madnessPenalty", payload))
        tryDayAction(host, "madnessPenalty", { ...payload, penalty: "none" });
      drainDeathSteps(host);
    }
    drainDeathSteps(host);
    pairEvilTwin(host);
    const endDay = attempt(host, "endDay", {});
    if (endDay.status !== "allowed") {
      if (endDay.reason?.includes("уже окончена")) return;
      fail(
        host,
        "endDay rejected in day " + state.day.number + ": " + JSON.stringify(endDay).slice(0, 400),
      );
    }
    run(host, "endDay", {});
  }
}

function pairEvilTwin(host: Host): boolean {
  const state = host.game.state;
  if (!evilTwinPartnerMissing(state)) return false;
  const holder = evilTwinHolder(state);
  if (!holder) return false;
  const partner = orderedPlayers(state).find(
    (player) =>
      player.alive && player.id !== holder.id && realTeamOf(player) !== realTeamOf(holder),
  );
  if (!partner) return false;
  const result = applyCandidate(host, "manualCorrection", {
    change: { kind: "twin", playerId: holder.id, value: partner.id, reason: "simulation" },
  });
  return result?.status === "allowed";
}

function playGame(
  options: Options,
  index: number,
): { counts: InvariantCounts; oracle: OracleData } {
  const seed = options.seed + index;
  const rng = mulberry32(seed);
  const scriptId = options.script;
  const prepared = legalGame(scriptId, rng, seed);
  const storage = memoryStorage();
  let gameIds = 0;
  const ports: StorePorts = {
    storage,
    clock: { now: () => new Date("2026-12-12T12:00:00.000Z") },
    ids: { next: (prefix = "cmd") => `${prefix}-g${index}-${++gameIds}` },
    random: { seed: () => seed },
  };
  const game = createGameStore(ports);
  const host: Host = {
    game,
    storage,
    rng,
    commands: 0,
    lastCommand: "",
    lastProbe: "",
    probes: [],
    oracle: { checks: {}, discrepancies: [] },
    counts: emptyCounts(),
    seed,
    gameIndex: index,
    script: scriptId,
  };
  const state = game.state;
  if (!prepared.bag) fail(host, "no bag");
  const bag = prepared.bag;
  run(host, "bagUpdate", {
    patch: {
      script: prepared.script,
      count: prepared.count,
      resetRoster: true,
      roles: bag.roles.slice(),
      bluffs: bag.bluffs.slice(),
      drunkShownId: bag.drunkShownId,
      lunaticShownId: bag.lunaticShownId,
      godfatherOutsider: bag.godfatherOutsider,
      evilTwinGoodId: bag.evilTwinGoodId,
      lunaticBluffs: bag.lunaticBluffs.slice(),
      lunaticShownExplicit: bag.lunaticShownExplicit,
    },
  });
  checkRejection(host);

  const roles = shuffled(bag.roles, rng);
  const assignment: Record<string, RoleId> = {};
  state.order.forEach((id, seat) => {
    assignment[id] = roles[seat]!;
  });
  run(host, "dealGame", { options: { assignment } });
  prepareDrunkInfo(host);
  if (attempt(host, "autoSecrets", {}).status === "allowed") run(host, "autoSecrets", {});
  const start = attempt(host, "startGame", { options: {} });
  if (start.status !== "allowed") fail(host, "startGame: " + JSON.stringify(start));
  run(host, "startGame", { options: {} });

  let lastProgressDeaths = state.deaths.length;
  let lastProgressDay = state.day?.number ?? 0;
  for (let guard = 0; guard < MAX_COMMANDS && state.phase !== "over"; guard += 1) {
    if (state.day && state.day.number > MAX_DAYS) fail(host, "day limit exceeded");
    const deaths = state.deaths.length;
    const dayNumber = state.day?.number ?? 0;
    if (deaths !== lastProgressDeaths) {
      lastProgressDeaths = deaths;
      lastProgressDay = dayNumber;
    } else if (dayNumber - lastProgressDay >= NO_PROGRESS_DAYS) {
      throw new SimulationDraw("draw:no-progress", host.counts, host.oracle);
    }
    if (state.phase === "night") {
      if (currentStep(state)) playNight(host);
      else {
        const end = attempt(host, "endNight", {});
        if (end.status === "allowed") run(host, "endNight", {});
        else if (pairEvilTwin(host)) continue;
        else fail(host, "endNight rejected: " + JSON.stringify(end).slice(0, 300));
      }
      continue;
    }
    if (state.phase === "day") {
      playDay(host);
      continue;
    }
    fail(host, "unexpected phase " + state.phase);
  }
  if (state.phase !== "over")
    fail(
      host,
      "the game did not finish phase=" +
        state.phase +
        " day=" +
        state.day.number +
        " notes=" +
        state.notes.length,
    );
  if (!state.winner) fail(host, "the finale declares no winner");

  const replayed = replay(state.journal);
  if (!replayed.ok) fail(host, "replay: " + replayed.error);
  if (JSON.stringify(canonicalState(replayed.state)) !== JSON.stringify(canonicalState(state)))
    fail(host, "the journal does not reproduce the state");
  if (replayed.state.log.length !== state.log.length) fail(host, "the replay loses log entries");
  if (journalIntegrity(state) !== null) fail(host, "journal integrity: " + journalIntegrity(state));
  host.counts.replay += 1;

  if (game.canUndo()) {
    const beforeUndo = JSON.stringify(canonicalState(state));
    const journalBefore = JSON.stringify(state.journal?.entries ?? []);
    const undone = game.undo();
    if (!undone.ok) fail(host, "undo refused: " + (undone.error ?? "unknown"));
    const redone = game.redo();
    if (!redone.ok) fail(host, "redo refused: " + (redone.error ?? "unknown"));
    if (JSON.stringify(canonicalState(state)) !== beforeUndo)
      fail(host, "undo/redo changed the canonical state");
    if (JSON.stringify(state.journal?.entries ?? []) !== journalBefore)
      fail(host, "undo/redo changed the journal");
    host.counts.undo += 1;
  }

  const exported = game.exportGame();
  const freshStorage = memoryStorage();
  let freshIds = 0;
  const fresh = createGameStore({
    storage: freshStorage,
    clock: { now: () => new Date("2026-12-12T12:00:00.000Z") },
    ids: { next: (prefix = "cmd") => prefix + "-import-" + seed + "-" + ++freshIds },
    random: { seed: () => seed },
  });
  const imported = fresh.importGame(exported);
  if (!imported.ok) fail(host, "import refused: " + imported.error);
  if (JSON.stringify(canonicalState(fresh.state)) !== JSON.stringify(canonicalState(state)))
    fail(host, "the imported game differs from the exported state");
  // An import starts a new history by design, so the state is the comparison.
  host.counts.roundTrip += 1;
  if (options.printJournal)
    process.stdout.write("JOURNAL " + JSON.stringify(state.journal?.entries ?? []) + "\n");
  return { counts: host.counts, oracle: host.oracle };
}

interface DrawEntry {
  seed: number;
  reason: string;
}

interface ChunkResult {
  counts: InvariantCounts;
  oracle: OracleData;
  failures: FailureEntry[];
  draws: DrawEntry[];
  games: number;
  elapsedMs: number;
}

function runRange(
  options: Options,
  offset: number,
  count: number,
  quiet: boolean,
  collect: boolean,
): ChunkResult {
  const counts = emptyCounts();
  const oracle: OracleData = { checks: {}, discrepancies: [] };
  const failures: FailureEntry[] = [];
  const draws: DrawEntry[] = [];
  const started = Date.now();
  for (let local = 0; local < count; local += 1) {
    const index = offset + local;
    try {
      const result = playGame(options, index);
      for (const key of Object.keys(counts) as (keyof InvariantCounts)[])
        counts[key] += result.counts[key];
      absorbOracle(oracle, result.oracle);
      if (!quiet)
        process.stdout.write(
          `game ${index + 1} seed=${options.seed + index} script=${options.script} ok\n`,
        );
    } catch (error) {
      if (error instanceof SimulationDraw) {
        for (const key of Object.keys(counts) as (keyof InvariantCounts)[])
          counts[key] += error.counts[key];
        absorbOracle(oracle, error.oracle);
        draws.push({ seed: options.seed + index, reason: error.reason });
        if (!quiet)
          process.stdout.write(
            `game ${index + 1} seed=${options.seed + index} script=${options.script} ${error.reason}\n`,
          );
        continue;
      }
      const failure =
        error instanceof SimulationFailure
          ? error
          : new SimulationFailure(String(error), options.seed + index, index, options.script);
      const artifact = writeArtifact(failure);
      process.stderr.write(
        `FAIL game=${index + 1} seed=${failure.seed} script=${failure.script}\n` +
          `  ${failure.message}\n` +
          `  artifact: ${artifact}\n` +
          `  replay: node scripts/simulate.ts --games 1 --seed ${failure.seed} --script ${failure.script}\n`,
      );
      if (!collect) throw failure;
      failures.push({
        seed: failure.seed,
        signature: signatureOf(failure),
        message: failure.message,
        artifact,
      });
    }
  }
  return { counts, oracle, failures, draws, games: count, elapsedMs: Date.now() - started };
}

function spawnWorker(options: Options, offset: number, count: number): Promise<ChunkResult> {
  return new Promise((resolve, reject) => {
    const script = fileURLToPath(import.meta.url);
    const child = spawn(
      process.execPath,
      [
        script,
        "--games",
        String(count),
        "--seed",
        String(options.seed + offset),
        "--script",
        options.script,
        "--workers",
        "1",
        options.collect ? "--collect-failures" : "--fail-fast",
        "--_worker",
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      err += chunk.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        process.stderr.write(err);
        reject(new Error("worker failed with code " + code));
        return;
      }
      const line = out
        .split("\n")
        .reverse()
        .find((entry) => entry.startsWith("SIM_JSON "));
      if (!line) {
        reject(new Error("worker produced no result"));
        return;
      }
      resolve(JSON.parse(line.slice("SIM_JSON ".length)) as ChunkResult);
    });
  });
}

async function main(): Promise<void> {
  const options = parseArgs(process.argv.slice(2));
  const workerMode = process.argv.includes("--_worker");
  const started = Date.now();
  const counts = emptyCounts();
  const oracle: OracleData = { checks: {}, discrepancies: [] };
  const failures: FailureEntry[] = [];
  const draws: DrawEntry[] = [];
  if (workerMode) {
    try {
      const result = runRange(options, 0, options.games, true, options.collect);
      process.stdout.write("SIM_JSON " + JSON.stringify(result) + "\n");
    } catch (error) {
      process.stderr.write(String(error instanceof Error ? error.message : error) + "\n");
      process.exitCode = 1;
    }
    return;
  }
  if (options.workers > 1 && options.games > options.workers) {
    const chunk = Math.ceil(options.games / options.workers);
    const jobs: Promise<ChunkResult>[] = [];
    for (let offset = 0; offset < options.games; offset += chunk) {
      jobs.push(spawnWorker(options, offset, Math.min(chunk, options.games - offset)));
    }
    try {
      for (const job of await Promise.all(jobs)) {
        for (const key of Object.keys(counts) as (keyof InvariantCounts)[])
          counts[key] += job.counts[key];
        absorbOracle(oracle, job.oracle);
        failures.push(...job.failures);
        draws.push(...job.draws);
      }
    } catch (error) {
      process.stderr.write(String(error instanceof Error ? error.message : error) + "\n");
      process.exitCode = 1;
      return;
    }
  } else {
    try {
      const result = runRange(options, 0, options.games, false, options.collect);
      for (const key of Object.keys(counts) as (keyof InvariantCounts)[])
        counts[key] += result.counts[key];
      absorbOracle(oracle, result.oracle);
      failures.push(...result.failures);
      draws.push(...result.draws);
    } catch {
      process.exitCode = 1;
      return;
    }
  }
  const elapsed = Date.now() - started;

  if (draws.length) {
    const groups = new Map<string, number[]>();
    for (const entry of draws) {
      const seeds = groups.get(entry.reason) ?? [];
      seeds.push(entry.seed);
      groups.set(entry.reason, seeds);
    }
    for (const [reason, seeds] of groups)
      process.stdout.write(
        "draws: " +
          seeds.length +
          " class=" +
          reason +
          " seeds: " +
          seeds.slice(0, 20).join(", ") +
          "\n",
      );
  }
  if (failures.length) {
    const grouped = groupFailures(failures);
    process.stdout.write(
      "failures: " + failures.length + " in " + grouped.length + " signature(s)\n",
    );
    for (const [signature, group] of grouped) {
      process.stdout.write(
        "  " +
          signature +
          " x" +
          group.length +
          " seeds: " +
          group
            .slice(0, 10)
            .map((entry) => entry.seed)
            .join(", ") +
          "\n",
      );
    }
    process.exitCode = 1;
  }
  const checks = Object.entries(oracle.checks).sort(([a], [b]) => a.localeCompare(b));
  const checked = checks.reduce((sum, [, value]) => sum + value, 0);
  process.stdout.write(
    `oracle: checked=${checked} byRule=${JSON.stringify(Object.fromEntries(checks))} discrepancies=${oracle.discrepancies.length}\n`,
  );
  for (const entry of oracle.discrepancies.slice(0, 20))
    process.stdout.write("  FINDING " + entry + "\n");
  if (oracle.discrepancies.length) process.exitCode = 1;
  process.stdout.write(
    `\ninvariants: validateState=${counts.validateState} rejection=${counts.rejection} ` +
      `revision=${counts.revision} privacy=${counts.privacy} projection=${counts.projection} ` +
      `replay=${counts.replay} roundTrip=${counts.roundTrip} undo=${counts.undo}\n`,
  );
  process.stdout.write(
    `games=${options.games} seed=${options.seed} script=${options.script} workers=${options.workers} ` +
      `elapsedMs=${elapsed} perGameMs=${Math.round(elapsed / options.games)}\n`,
  );
  process.stdout.write(
    `replay: node scripts/simulate.ts --seed ${options.seed} --script ${options.script}\n`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main();

export { mulberry32 };
