// Seeded random-play simulator for the Grimoria engine.
//
// A game is built from a legal bag, dealt, and then played only through the
// public command surface. Every choice comes from the engine's own legal
// options; a Storyteller decision picks one offered value, never an invented
// one. Each applied command is followed by the state, journal, revision and
// privacy invariants. A failure prints the seed and one replay line.
//
// Usage: node scripts/simulate.ts [--games 100] [--seed 1] [--script tb|bmr|snv|alvsal|mixed|chatastrophe|comradedemon|catfishing|all|legacy-all] [--generation random|presets]
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { cpus } from "node:os";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createGameStore } from "../src/application/store/create-game-store.ts";
import type { GameStore } from "../src/application/store/create-game-store.ts";
import type { StorePorts } from "../src/application/ports/index.ts";
import { playerSnapshot } from "../src/application/read-models/index.ts";
import {
  ALL_ROLES,
  CAROUSEL_ALL,
  bagErrors,
  COMPOSITION,
  isSupportedRole,
  randomBag,
  roleTeam,
  type RandomBag,
} from "../src/core/model/rules.ts";
import {
  orderedPlayers,
  publicGameView,
  realTeamOf,
  registersAlive,
  validateState,
} from "../src/core/model/state.ts";
import { initialLilMonstaHolderAllowed, lilMonstaInPlay } from "../src/core/model/lilmonsta.ts";
import { presetBag } from "../src/core/model/presets.ts";
import {
  alVsAlScript,
  badMoonRisingScript,
  catfishingScript,
  chatastropheScript,
  comradeDemonScript,
  sectsAndVioletsScript,
  troubleBrewingScript,
} from "../src/core/model/scripts.ts";
import { scriptSupport, SUPPORT_STORYTELLER, SUPPORT_VERIFIED } from "../src/core/model/support.ts";
import { INTERACTIONS } from "../src/core/model/interactions.ts";
import {
  canonicalState,
  characterChoices,
  currentStep,
  demonChangePending,
  evilTwinHolder,
  evilTwinPartnerMissing,
  infoForStep,
  isImpaired,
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
import {
  isBoolean,
  isExternalArray,
  isExternalRecord,
  isFunction,
  isNumber,
  isString,
} from "../src/core/model/external.ts";
import type { ExternalRecord, ExternalValue } from "../src/core/model/external.ts";
import type { InfoResult } from "../src/core/engine/index.ts";

type ScenarioId =
  | "tb"
  | "bmr"
  | "snv"
  | "alvsal"
  | "mixed"
  | "chatastrophe"
  | "comradedemon"
  | "catfishing";

type ScriptId = ScenarioId | "all" | "legacy-all";

type Generation = "random" | "presets";

const LEGACY_SCENARIOS: readonly ScenarioId[] = ["tb", "bmr", "snv", "alvsal", "mixed"];

const SCENARIOS: readonly ScenarioId[] = [
  ...LEGACY_SCENARIOS,
  "chatastrophe",
  "comradedemon",
  "catfishing",
];

function isScenarioId(value: string): value is ScenarioId {
  return SCENARIOS.some((scenario) => scenario === value);
}

function isScriptId(value: string): value is ScriptId {
  return value === "all" || value === "legacy-all" || isScenarioId(value);
}

function scenarioAt(options: Options, index: number): ScenarioId {
  if (options.script === "all") return SCENARIOS[(options.offset + index) % SCENARIOS.length]!;

  if (options.script === "legacy-all")
    return LEGACY_SCENARIOS[(options.offset + index) % LEGACY_SCENARIOS.length]!;

  return options.script;
}

interface Options {
  games: number;
  seed: number;
  script: ScriptId;
  generation: Generation;
  workers: number;
  collect: boolean;
  printJournal: boolean;
  wrongExpected: string | null;
  coverageOut: string | null;
  offset: number;
}

interface CoverageData {
  scripts: Record<string, number>;
  roles: Record<string, number>;
  initialRolesByScript: Record<string, Record<string, number>>;
  demonTokensByScript: Record<string, number>;
  choices: Record<string, number>;
  commands: Record<string, number>;
  interactions: Record<string, number>;
}

function emptyCoverage(): CoverageData {
  return {
    scripts: {},
    roles: {},
    initialRolesByScript: {},
    demonTokensByScript: {},
    choices: {},
    commands: {},
    interactions: {},
  };
}

function increment(map: Record<string, number>, key: string, by = 1): void {
  map[key] = (map[key] ?? 0) + by;
}

function absorbCoverage(target: CoverageData, source: CoverageData): void {
  for (const bucket of [
    "scripts",
    "roles",
    "demonTokensByScript",
    "choices",
    "commands",
    "interactions",
  ] as const)
    for (const [key, value] of Object.entries(source[bucket]))
      increment(target[bucket], key, value);

  for (const [script, roles] of Object.entries(source.initialRolesByScript)) {
    const counts = (target.initialRolesByScript[script] ??= {});

    for (const [role, count] of Object.entries(roles)) increment(counts, role, count);
  }
}

function sortedRecord(map: Record<string, number>): Record<string, number> {
  return Object.fromEntries(Object.entries(map).sort(([a], [b]) => a.localeCompare(b)));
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
  readonly coverage: CoverageData;

  constructor(reason: string, counts: InvariantCounts, oracle: OracleData, coverage: CoverageData) {
    super(reason);
    this.reason = reason;
    this.counts = counts;
    this.oracle = oracle;
    this.coverage = coverage;
  }
}

export function parseArgs(argv: string[], internalWorker = false): Options {
  const options: Options = {
    games: 100,
    seed: 1,
    script: "tb",
    generation: "random",
    workers: Math.max(1, Math.min(4, cpus().length)),
    collect: false,
    printJournal: false,
    wrongExpected: null,
    coverageOut: null,
    offset: 0,
  };

  const used = new Set<string>();
  let workerMode = false;

  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]!;

    if (used.has(flag)) throw new Error("duplicate option: " + flag);
    used.add(flag);

    const argument = (): string => {
      const value = argv[++index];

      if (value === undefined || value === "" || value.startsWith("--"))
        throw new Error("missing value for " + flag);

      return value;
    };

    const integer = (min: number, max: number): number => {
      const value = argument();
      const parsed = Number(value);

      if (!/^\d+$/.test(value) || !Number.isSafeInteger(parsed) || parsed < min || parsed > max)
        throw new Error(flag + " must be an integer from " + min + " to " + max);

      return parsed;
    };

    switch (flag) {
      case "--games":
        options.games = integer(1, 1_000_000);
        break;
      case "--seed":
        options.seed = integer(0, 0xffffffff);
        break;
      case "--workers":
        options.workers = integer(1, 64);
        break;
      case "--_offset":
        if (!internalWorker) throw new Error("--_offset is internal to spawned workers");
        options.offset = integer(0, 1_000_000);
        break;
      case "--_worker":
        if (!internalWorker) throw new Error("--_worker is internal to spawned workers");
        workerMode = true;
        break;
      case "--print-journal":
        options.printJournal = true;
        break;
      case "--collect-failures":
        options.collect = true;
        break;
      case "--fail-fast":
        options.collect = false;
        break;
      case "--wrong-expected": {
        const id = argument();

        if (!/^(TB|BMR|SNV|CAR|SYS)-[A-Z0-9]+-\d{2}$/.test(id))
          throw new Error("invalid rule id: " + id);
        options.wrongExpected = id;
        break;
      }

      case "--coverage-out":
        options.coverageOut = argument();
        break;
      case "--script": {
        const id = argument();

        if (!isScriptId(id)) throw new Error("unsupported scenario: " + id);
        options.script = id;
        break;
      }

      case "--generation": {
        const mode = argument();

        if (mode !== "random" && mode !== "presets")
          throw new Error("unsupported generation: " + mode);
        options.generation = mode;
        break;
      }

      default:
        throw new Error("unknown option: " + flag);
    }
  }

  if (used.has("--collect-failures") && used.has("--fail-fast"))
    throw new Error("conflicting failure modes");

  if (workerMode !== used.has("--_offset"))
    throw new Error("internal worker requires both worker and offset flags");

  if (workerMode && (options.workers !== 1 || options.printJournal || options.coverageOut !== null))
    throw new Error("invalid internal worker output or worker count");

  if (options.seed + options.games - 1 > 0xffffffff)
    throw new Error("seed range exceeds 32-bit seed space");

  if (options.printJournal && options.workers !== 1)
    throw new Error("--print-journal requires --workers 1");

  if (!workerMode && options.script === "all" && options.games < SCENARIOS.length)
    throw new Error("--script all requires at least " + SCENARIOS.length + " games");

  if (!workerMode && options.script === "legacy-all" && options.games < LEGACY_SCENARIOS.length)
    throw new Error("--script legacy-all requires at least " + LEGACY_SCENARIOS.length + " games");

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
    read: () => {
      const raw = values.get(KEY);

      return raw === undefined ? null : JSON.parse(raw);
    },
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

const INVARIANT_KEYS = [
  "validateState",
  "rejection",
  "revision",
  "privacy",
  "projection",
  "replay",
  "roundTrip",
  "undo",
] as const satisfies readonly (keyof InvariantCounts)[];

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
  options: ExternalValue[];
  context: Record<string, ExternalValue>;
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

const REPLAY_DIR = "simulation-failures";

function replayLine(seed: number, script: ScenarioId, generation: Generation): string {
  return `node scripts/simulate.ts --games 1 --seed ${seed} --script ${script} --workers 1 --generation ${generation}`;
}

function writeArtifact(failure: SimulationFailure): string {
  mkdirSync(REPLAY_DIR, { recursive: true });
  const path = REPLAY_DIR + "/" + failure.script + "-" + failure.seed + ".json";
  writeFileSync(
    path,
    JSON.stringify(
      {
        seed: failure.seed,
        script: failure.script,
        generation: failure.generation,
        replay: replayLine(failure.seed, failure.script, failure.generation),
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
  readonly script: ScenarioId;
  readonly generation: Generation;
  snapshot: { journal: unknown; state: unknown; command: string } | null = null;
  constructor(
    message: string,
    seed: number,
    gameIndex: number,
    script: ScenarioId,
    generation: Generation = "random",
  ) {
    super(message);
    this.seed = seed;
    this.gameIndex = gameIndex;
    this.script = script;
    this.generation = generation;
  }
}

export function signatureOf(failure: SimulationFailure): string {
  const code = /error\.[a-z0-9-]+/.exec(failure.message)?.[0];
  const role = /for ([a-z]+) step/.exec(failure.message)?.[1];
  const kind = code || role || failure.message.replace(/\d+/g, "#").slice(0, 80);

  return failure.script + ":" + kind;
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
  coverage: CoverageData;
  wrongExpected: string | null;
  seed: number;
  gameIndex: number;
  script: ScenarioId;
  generation: Generation;
}

function fail(host: Host, message: string): never {
  const failure = new SimulationFailure(
    `${message} (last command: ${host.lastCommand || "none"})`,
    host.seed,
    host.gameIndex,
    host.script,
    host.generation,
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

    if (!isExternalRecord(value) && !isExternalArray(value)) continue;

    for (const [key, entry] of Object.entries(value)) {
      if (forbidden.includes(key)) fail(host, "public view exposes " + key);

      if (isExternalRecord(entry) || isExternalArray(entry)) stack.push(entry);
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

const ORACLE_TYPES = {
  completeNightStep: true,
  completeStep: true,
  jugglerGuess: true,
  executeByDecision: true,
  startGame: true,
  nominate: true,
  recordVotes: true,
  execute: true,
  useSlayer: true,
  artistQuestion: true,
  savantVisit: true,
  fishermanAdvice: true,
  alsaahirGuess: true,
  endDay: true,
} satisfies Record<string, true>;

/** Independent rule checks: expected results come from the pinned texts. */
function oracleCheck(host: Host, ruleId: string, condition: boolean, detail: string): void {
  const expected = host.wrongExpected === ruleId ? !condition : condition;
  increment(host.oracle.checks, ruleId);

  if (expected) return;
  const replay = replayLine(host.seed, host.script, host.generation);
  host.oracle.discrepancies.push(
    `${ruleId} seed=${host.seed} game=${host.gameIndex + 1} script=${host.script} replay: ${replay} :: ${detail}`,
  );
  mkdirSync(REPLAY_DIR, { recursive: true });
  writeFileSync(
    `${REPLAY_DIR}/oracle-${ruleId}-${host.seed}.json`,
    JSON.stringify(
      {
        seed: host.seed,
        script: host.script,
        replay,
        ruleId,
        detail,
        commitSha: COMMIT_SHA,
        rulesetVersion: RULESET_VERSION,
        state: canonicalState(host.game.state),
      },
      null,
      2,
    ) + "\n",
  );
}

function atCycle(at: { phase: string; number: number }): number {
  return at.phase === "night" ? at.number * 2 - 1 : at.number * 2;
}

function oracleAt(state: GameState): { phase: "day" | "night"; number: number } {
  return state.phase === "day"
    ? { phase: "day", number: Math.max(1, state.day?.number ?? state.night.number ?? 1) }
    : { phase: "night", number: Math.max(1, state.night.number || 1) };
}

function effectInWindow(state: GameState, effect: GameState["effects"][number]): boolean {
  if (effect.active === false) return false;
  const now = atCycle(oracleAt(state));

  if (effect.start && now < atCycle(effect.start)) return false;

  if (effect.expires && now >= atCycle(effect.expires)) return false;

  return true;
}

/** Conservative independent impairment check: only poison/drunk effects in the current window count. */
function obviouslySober(state: GameState, playerId: string): boolean {
  return !state.effects.some(
    (effect) =>
      (effect.kind === "poison" || effect.kind === "drunk") &&
      effect.targetId === playerId &&
      effectInWindow(state, effect),
  );
}

function playerAlignment(player: GameState["players"][string]): "good" | "evil" | null {
  if (player.team === "good" || player.team === "evil") return player.team;
  const team = roleTeam(player.roleId ?? "");

  if (team === "minion" || team === "demon") return "evil";

  return team === "townsfolk" || team === "outsider" ? "good" : null;
}

function teamOf(state: GameState, id: string): string | null {
  const player = state.players[id];

  return player ? playerAlignment(player) : null;
}

/** Any living or dead Spy/Recluse may change a registration; skip registration-sensitive checks. */
function noRegistrationPlayers(state: GameState): boolean {
  return orderedPlayers(state).every(
    (player) => player.roleId !== "spy" && player.roleId !== "recluse",
  );
}

function livingUnimpairedVortox(state: GameState): boolean {
  return orderedPlayers(state).some(
    (player) => player.roleId === "vortox" && player.alive && obviouslySober(state, player.id),
  );
}

function chefExpected(state: GameState): number | null {
  if (!noRegistrationPlayers(state)) return null;
  const seats = orderedPlayers(state);
  let pairs = 0;
  seats.forEach((player, index) => {
    const next = seats[(index + 1) % seats.length]!;

    if (teamOf(state, player.id) === "evil" && teamOf(state, next.id) === "evil") pairs += 1;
  });

  return pairs;
}

function empathExpected(state: GameState, actorId: string | null | undefined): number | null {
  if (!actorId || !noRegistrationPlayers(state)) return null;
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

const FOREIGN_INFO_ROLES = {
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
} satisfies Record<string, true>;

/** Compare one completed foreign answer with the rule the pinned text states. */
function checkForeignAnswer(host: Host, before: GameState, stepKey: string | null): void {
  if (!stepKey) return;
  const state = host.game.state;
  const latest = state.night.queue.find((entry) => entry.key === stepKey);

  if (!latest?.roleId || !Object.hasOwn(FOREIGN_INFO_ROLES, latest.roleId)) return;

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

/** Death prevention an independent reading of the role list and effects allows. */
function gamblerDeathPrevented(state: GameState, playerId: string): boolean {
  if (
    state.effects.some(
      (effect) =>
        effect.kind === "protected" &&
        effect.targetId === playerId &&
        effectInWindow(state, effect),
    )
  )
    return true;
  const player = state.players[playerId];

  if (player && ["fool", "sailor", "zombuul"].includes(player.roleId ?? "")) return true;
  const seats = orderedPlayers(state);

  for (const tea of seats) {
    if (tea.roleId !== "tealady" || !tea.alive || tea.registeredDead) continue;
    const seat = seats.findIndex((candidate) => candidate.id === tea.id);

    const neighbour = (direction: number) => {
      for (let step = 1; step < seats.length; step += 1) {
        const candidate = seats[(seat + direction * step + seats.length * step) % seats.length]!;

        if (candidate.alive && !candidate.registeredDead && candidate.id !== tea.id)
          return candidate;
      }

      return null;
    };

    const left = neighbour(-1);
    const right = neighbour(1);

    if (
      left &&
      right &&
      left.id !== right.id &&
      playerAlignment(left) === "good" &&
      playerAlignment(right) === "good" &&
      (left.id === playerId || right.id === playerId)
    )
      return true;
  }

  return false;
}

const PROTECTION_ROLES = {
  soldier: true,
  sailor: true,
  mayor: true,
  fool: true,
  zombuul: true,
  tealady: true,
  goon: true,
} satisfies Record<string, true>;

function hasProtectionRoles(state: GameState, ids: readonly string[]): boolean {
  if (
    state.effects.some(
      (effect) =>
        effect.kind === "protected" &&
        effect.targetId != null &&
        ids.includes(effect.targetId) &&
        effectInWindow(state, effect),
    )
  )
    return true;

  if (
    orderedPlayers(state).some(
      (player) => player.alive && Object.hasOwn(PROTECTION_ROLES, player.roleId ?? ""),
    )
  )
    return true;

  return ids.some((id) => Object.hasOwn(PROTECTION_ROLES, state.players[id]?.roleId ?? ""));
}

function journalGivenValues(state: GameState, roleId: string): string[] {
  const entries = state.journal?.entries ?? [];
  const values: string[] = [];
  const seen = new Set<string>();

  for (const entry of entries) {
    if (entry.type !== "completeNightStep" || !entry.payload) continue;
    const payload = entry.payload;
    const key = isString(payload.key) ? payload.key : "";

    if (!key.includes("-" + roleId + "-") || seen.has(key)) continue;
    seen.add(key);
    const given = isExternalRecord(payload.given) ? payload.given : null;

    if (given && isString(given.value)) values.push(given.value);
  }

  return values;
}

function oracleAfter(
  host: Host,
  type: string,
  payload: ExternalRecord,
  before: GameState | null,
): void {
  if (!before) return;
  const state = host.game.state;

  if (type === "startGame") {
    const bluffs = Array.isArray(state.bluffs) ? state.bluffs : state.setup.bluffs;
    const expectedBluffs = before.setup.count >= 7 ? 3 : 0;
    oracleCheck(
      host,
      "SYS-SETUP-03",
      Array.isArray(bluffs) && bluffs.length === expectedBluffs,
      `bluffs ${Array.isArray(bluffs) ? bluffs.length : "missing"} at ${before.setup.count} players`,
    );

    const wrongTeams = orderedPlayers(state).filter((player) => {
      const role = player.roleId ?? "";
      const team = roleTeam(role);

      if (team !== "townsfolk" && team !== "outsider" && team !== "minion" && team !== "demon")
        return false;

      const expected =
        role === before.setup.bountyHunterEvilId
          ? "evil"
          : team === "minion" || team === "demon"
            ? "evil"
            : "good";

      return player.team !== expected;
    });

    oracleCheck(
      host,
      "SYS-SETUP-05",
      wrongTeams.length === 0,
      "starting alignment mismatch: " + wrongTeams.map((player) => player.id).join(","),
    );

    if (orderedPlayers(state).some((player) => player.roleId === "bountyhunter")) {
      const evil = before.setup.bountyHunterEvilId;
      const holder = evil ? orderedPlayers(state).find((player) => player.roleId === evil) : null;
      oracleCheck(
        host,
        "CAR-BOUNTYHUNTER-02",
        Boolean(evil && holder && holder.team === "evil"),
        "the chosen Townsfolk " + String(evil) + " starts evil",
      );
    }

    for (const player of orderedPlayers(state)) {
      if (player.roleId === "drunk") {
        const shown = player.shownRoleId;
        oracleCheck(
          host,
          "TB-DRUNK-01",
          Boolean(
            shown && shown !== "drunk" && roleTeam(shown) === "townsfolk" && player.team === "good",
          ),
          "drunk shown role " + String(shown),
        );
      }

      if (player.roleId === "marionette") {
        const shown = player.shownRoleId;
        const seats = state.order.map((id) => state.players[id]!);
        const marionetteSeat = seats.findIndex((candidate) => candidate.id === player.id);

        const demonSeat = seats.findIndex(
          (candidate) => roleTeam(candidate.roleId ?? "") === "demon",
        );

        const tokenSetup = state.script.roles.includes("lilmonsta") && demonSeat === -1;

        const adjacent =
          marionetteSeat >= 0 &&
          demonSeat >= 0 &&
          (Math.abs(marionetteSeat - demonSeat) === 1 ||
            Math.abs(marionetteSeat - demonSeat) === seats.length - 1);

        oracleCheck(
          host,
          "CAR-MARIONETTE-01",
          Boolean(
            shown &&
            (roleTeam(shown) === "townsfolk" || roleTeam(shown) === "outsider") &&
            shown !== "marionette" &&
            player.team === "evil" &&
            (tokenSetup || adjacent),
          ),
          "marionette shown " +
            String(shown) +
            " adjacent=" +
            (tokenSetup ? "deferred until token chosen" : adjacent),
        );
      }
    }

    const roles = orderedPlayers(state).map((player) => player.roleId ?? "");

    if (
      roles.includes("baron") &&
      !roles.some((role) =>
        ["godfather", "balloonist", "fanggu", "vigormortis", "marionette"].includes(role),
      )
    ) {
      const base = COMPOSITION[before.setup.count];
      const expectedOutsiders = base ? base[1] + 2 : null;
      const actualOutsiders = roles.filter((role) => roleTeam(role) === "outsider").length;

      if (expectedOutsiders !== null)
        oracleCheck(
          host,
          "TB-BARON-01",
          actualOutsiders === expectedOutsiders,
          `baron outsiders ${actualOutsiders}, expected ${expectedOutsiders}`,
        );
    }
  }

  const registrations = isExternalRecord(payload.registrations) ? payload.registrations : null;

  if (registrations) {
    for (const [playerId, value] of Object.entries(registrations)) {
      const player = before.players[playerId];

      if (!player || !isString(value)) continue;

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

  const stepKey = isString(payload.key) ? payload.key : null;
  const step = stepKey ? before.night.queue.find((entry) => entry.key === stepKey) : null;

  if (
    type === "completeNightStep" &&
    step?.lilmonstaStep === "holder" &&
    before.night.number === 1
  ) {
    const marionette = before.order.findIndex((id) => before.players[id]?.roleId === "marionette");

    if (marionette >= 0) {
      const holder = before.order.findIndex(
        (id) => state.players[id]?.used?.lilmonstaHolder === true,
      );

      const distance = Math.abs(holder - marionette);
      oracleCheck(
        host,
        "CAR-MARIONETTE-01",
        holder >= 0 && (distance === 1 || distance === before.order.length - 1),
        "initial Lil Monsta holder adjacency",
      );
    }
  }

  const doneStep = stepKey ? state.night.queue.find((entry) => entry.key === stepKey) : null;

  const stepGiven = doneStep?.given;

  const soberActor = step?.actorId != null && obviouslySober(before, step.actorId);

  const actorIsRole =
    soberActor &&
    step?.actorId != null &&
    step.roleId != null &&
    before.players[step.actorId]?.roleId === step.roleId;

  const vortox = livingUnimpairedVortox(before);

  if (type === "completeNightStep" && step?.roleId === "gambler" && isString(payload.roleId)) {
    const targetId = Array.isArray(payload.targetIds) ? String(payload.targetIds[0] ?? "") : "";
    const target = before.players[targetId];
    const actor = step.actorId ? before.players[step.actorId] : null;

    // A chosen Goon makes the Gambler drunk inside this command, so the guess is skipped.
    if (
      target &&
      actor &&
      actor.roleId === "gambler" &&
      !(target.roleId === "goon" && target.alive) &&
      obviouslySober(before, actor.id) &&
      before.effects.length === 0
    ) {
      const answer = isExternalRecord(payload.given) ? payload.given : null;

      const registration =
        answer?.kind === "yes-no" && isBoolean(answer.value) ? answer.value : null;

      const guess = payload.roleId;
      const guessTeam = roleTeam(guess);

      const mayRegister =
        target.roleId === "spy"
          ? guessTeam === "townsfolk" || guessTeam === "outsider"
          : target.roleId === "recluse"
            ? guessTeam === "minion" || guessTeam === "demon"
            : false;

      const wrong = target.roleId !== guess && !(mayRegister && registration === true);
      const expectedDead = wrong && !gamblerDeathPrevented(before, actor.id);
      const after = state.players[actor.id];
      oracleCheck(
        host,
        "BMR-GAMBLER-01",
        Boolean(after) && after.alive === !expectedDead,
        "gambler guess " + guess + " vs " + target.roleId + (wrong ? " (wrong)" : ""),
      );
    }
  }

  if (type === "completeNightStep" && step?.roleId === "professor") {
    const targetId = isString(payload.resurrectId)
      ? payload.resurrectId
      : Array.isArray(payload.targetIds)
        ? String(payload.targetIds[0] ?? "")
        : "";

    const target = targetId ? before.players[targetId] : null;
    const actor = step.actorId ? state.players[step.actorId] : null;

    if (
      target &&
      !target.alive &&
      actor &&
      actor.roleId === "professor" &&
      actor.used?.professor === true &&
      obviouslySober(before, actor.id)
    ) {
      const isTownsfolk = roleTeam(target.roleId ?? "") === "townsfolk";
      oracleCheck(
        host,
        "BMR-PROFESSOR-01",
        (state.players[target.id]?.alive === true) === isTownsfolk,
        "professor target " + target.id + " townsfolk=" + isTownsfolk,
      );
    }
  }

  if (type === "completeStep" && stepKey?.startsWith("day-sweetheart:")) {
    const options = isExternalRecord(payload.options) ? payload.options : null;

    const targetId =
      options && Array.isArray(options.targetIds) ? String(options.targetIds[0] ?? "") : "";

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
    const actorId = step.actorId;

    const record =
      actorId == null
        ? before.juggler
        : (before.jugglers?.[actorId] ??
          (Object.keys(before.jugglers ?? {}).length ? null : before.juggler));

    if (
      actorId != null &&
      actorIsRole &&
      !vortox &&
      obviouslySober(before, actorId) &&
      noRegistrationPlayers(before) &&
      stepGiven?.kind === "number" &&
      record
    ) {
      const guesses = Array.isArray(record.guesses)
        ? record.guesses
        : Object.entries(record.guesses ?? {}).map(([playerId, roleId]) => ({ playerId, roleId }));

      const expected = isNumber(record.correct)
        ? record.correct
        : guesses.filter((guess) => before.players[guess.playerId]?.roleId === guess.roleId).length;

      oracleCheck(
        host,
        "SNV-JUGGLER-01",
        stepGiven.value === expected,
        "juggler expected " + expected + ", recorded " + String(stepGiven.value),
      );
    }
  }

  if (type === "completeNightStep" && step) {
    if (
      step.roleId === "bountyhunter" &&
      (actorIsRole || vortox) &&
      noRegistrationPlayers(before)
    ) {
      const value = isString(stepGiven?.value) ? stepGiven.value : null;
      // Compare to the recorded team, never to the engine's proposed list.
      // Vortox r3316 still applies to a poisoned Bounty Hunter.
      const expected = vortox ? "good" : "evil";
      oracleCheck(
        host,
        vortox ? "SNV-VORTOX-02" : "CAR-BOUNTYHUNTER-01",
        value !== null && teamOf(before, value) === expected,
        "bounty hunter expected " + expected + ", chose " + String(value),
      );
      const prior = journalGivenValues(before, "bountyhunter");
      oracleCheck(
        host,
        "CAR-BOUNTYHUNTER-03",
        Boolean(value && !prior.includes(value)),
        "bounty hunter repeat " + String(value),
      );
    }

    if (step.roleId === "general" && actorIsRole) {
      const value = stepGiven?.value;
      oracleCheck(
        host,
        "CAR-GENERAL-01",
        isString(value) && ["good", "evil", "neither"].includes(value),
        "general answer " + String(value),
      );
    }

    if (
      step.roleId === "balloonist" &&
      (actorIsRole ||
        (vortox && step.actorId && before.players[step.actorId]?.roleId === "balloonist")) &&
      (!vortox || noRegistrationPlayers(before))
    ) {
      const value = isString(stepGiven?.value) ? stepGiven.value : null;
      const prior = journalGivenValues(before, "balloonist");
      const previousId = prior.at(-1) ?? null;

      if (!value || !before.players[value]) {
        oracleCheck(host, "CAR-BALLOONIST-01", false, "balloonist chose a missing seat");
      } else if (previousId && before.players[previousId]) {
        const previousRole = before.players[previousId]!.roleId;
        const currentRole = before.players[value]!.roleId;

        if (previousRole && currentRole)
          oracleCheck(
            host,
            "CAR-BALLOONIST-01",
            (roleTeam(previousRole) === roleTeam(currentRole)) === vortox,
            `balloonist ${previousId}:${previousRole} then ${value}:${currentRole}`,
          );
        else oracleCheck(host, "CAR-BALLOONIST-01", true, "balloonist seat without a character");
      } else {
        oracleCheck(host, "CAR-BALLOONIST-01", true, "balloonist first night offers any seat");
      }
    }

    if (step.roleId === "harpy" && actorIsRole) {
      const targets = Array.isArray(payload.targetIds) ? payload.targetIds.map(String) : [];

      const ok =
        targets.length === 2 &&
        state.effects.some(
          (effect) =>
            effect.kind === "madness" &&
            effect.madness === "harpy" &&
            effect.targetId === targets[0] &&
            effect.evilPlayerId === targets[1] &&
            effectInWindow(state, effect),
        );

      oracleCheck(host, "CAR-HARPY-01", ok, "harpy pair " + targets.join(","));
    }

    if (step.roleId === "alhadikhia") {
      const targets = Array.isArray(payload.targetIds) ? payload.targetIds.map(String) : [];
      const distinct = new Set(targets).size === targets.length;

      const legal =
        targets.every((id) => Boolean(before.players[id])) &&
        distinct &&
        (targets.length === 0 || targets.length === 3);

      oracleCheck(host, "CAR-ALHADIKHIA-01", legal, "alhadikhia targets " + targets.join(","));

      // Check straightforward impairment independently of the engine. A
      // suspended source is not enough evidence to predict either outcome.
      const impaired =
        !soberActor &&
        before.effects.some((effect) => {
          if (
            effect.targetId !== step.actorId ||
            !effectInWindow(before, effect) ||
            (effect.kind !== "poison" && effect.kind !== "drunk")
          )
            return false;

          if (effect.permanent || effect.onDeath) return true;
          const source = effect.sourceId ? before.players[effect.sourceId] : null;

          return source?.alive && obviouslySober(before, source.id);
        });

      if (targets.length === 3 && impaired) {
        oracleCheck(
          host,
          "CAR-ALHADIKHIA-02",
          targets.every((id) => state.players[id]?.alive === before.players[id]?.alive) &&
            state.deaths.length === before.deaths.length,
          "impaired Al-Hadikhia changed a life status: " + targets.join(","),
        );
      } else if (
        soberActor &&
        targets.length === 3 &&
        targets.every((id) => before.players[id]) &&
        !hasProtectionRoles(before, targets)
      ) {
        const liveChoices = isExternalRecord(payload.liveChoices) ? payload.liveChoices : {};

        if (targets.every((id) => isBoolean(liveChoices[id]))) {
          const expected = new Map<string, boolean>();

          for (const id of targets) expected.set(id, liveChoices[id] === true);

          if (targets.every((id) => expected.get(id) === true))
            for (const id of targets) expected.set(id, false);
          const ok = targets.every((id) => state.players[id]?.alive === expected.get(id));
          oracleCheck(
            host,
            "CAR-ALHADIKHIA-02",
            ok,
            "alhadikhia choices " +
              JSON.stringify(liveChoices) +
              " alive " +
              targets.map((id) => String(state.players[id]?.alive)).join(","),
          );
        }
      }
    }

    if (
      actorIsRole &&
      !vortox &&
      step.roleId != null &&
      ["washerwoman", "librarian", "investigator"].includes(step.roleId) &&
      noRegistrationPlayers(before) &&
      stepGiven
    ) {
      const role = step.roleId;

      const ruleId =
        role === "washerwoman"
          ? "TB-WASHERWOMAN-01"
          : role === "librarian"
            ? "TB-LIBRARIAN-01"
            : "TB-INVESTIGATOR-01";

      const expectedTeam =
        role === "washerwoman" ? "townsfolk" : role === "librarian" ? "outsider" : "minion";

      if (stepGiven.zero === true) {
        const anyOutsider = orderedPlayers(before).some(
          (player) => roleTeam(player.roleId ?? "") === "outsider",
        );

        oracleCheck(
          host,
          ruleId,
          role === "librarian" && !anyOutsider,
          "zero answer with an Outsider in play",
        );
      } else if (
        isString(stepGiven.roleId) &&
        Array.isArray(stepGiven.pair) &&
        stepGiven.pair.length === 2
      ) {
        const pair = stepGiven.pair.map(String);
        const holders = pair.filter((id) => before.players[id]?.roleId === stepGiven.roleId);
        const teamOk = roleTeam(stepGiven.roleId) === expectedTeam;
        oracleCheck(
          host,
          ruleId,
          holders.length > 0 && teamOk,
          role + " shows " + stepGiven.roleId + " pair " + pair.join(","),
        );
      }
    }

    if (step.roleId === "poisoner" && actorIsRole) {
      const targetId = Array.isArray(payload.targetIds) ? String(payload.targetIds[0] ?? "") : "";

      if (before.players[targetId])
        oracleCheck(
          host,
          "TB-POISONER-01",
          state.effects.some(
            (effect) =>
              effect.kind === "poison" &&
              effect.targetId === targetId &&
              effectInWindow(state, effect),
          ),
          "poisoner target " + targetId,
        );
    }

    if (step.roleId === "monk" && actorIsRole) {
      const targetId = Array.isArray(payload.targetIds) ? String(payload.targetIds[0] ?? "") : "";

      if (before.players[targetId])
        oracleCheck(
          host,
          "TB-MONK-01",
          state.effects.some(
            (effect) =>
              effect.kind === "protected" &&
              effect.targetId === targetId &&
              effectInWindow(state, effect),
          ),
          "monk target " + targetId,
        );
    }

    if (step.roleId === "imp" && actorIsRole) {
      const targetId = Array.isArray(payload.targetIds) ? String(payload.targetIds[0] ?? "") : "";
      const target = before.players[targetId];

      if (target && target.alive && target.id !== step.actorId) {
        if (target.roleId === "soldier" && obviouslySober(before, target.id))
          oracleCheck(
            host,
            "TB-SOLDIER-01",
            state.players[target.id]?.alive === true,
            "soldier survived the Imp",
          );

        if (!hasProtectionRoles(before, [target.id]))
          oracleCheck(
            host,
            "TB-IMP-01",
            state.players[target.id]?.alive === false,
            "imp kill " + target.id,
          );
      }
    }

    if (step.roleId === "chef" && actorIsRole && !vortox) {
      const expected = chefExpected(before);

      if (expected !== null && stepGiven?.kind === "number")
        oracleCheck(
          host,
          "TB-CHEF-01",
          stepGiven.value === expected,
          "chef expected " + expected + " pairs, recorded " + String(stepGiven.value),
        );
    }

    if (step.roleId === "empath" && actorIsRole && !vortox) {
      const expected = empathExpected(before, step.actorId);

      if (expected !== null && stepGiven?.kind === "number")
        oracleCheck(
          host,
          "TB-EMPATH-01",
          stepGiven.value === expected,
          "empath expected " + expected + ", recorded " + String(stepGiven.value),
        );
    }

    if (step.roleId === "undertaker" && actorIsRole && !vortox) {
      const executedId = isString(step.executedId) ? step.executedId : null;
      const executed = executedId ? before.players[executedId] : null;

      if (
        executed &&
        executed.roleId !== "spy" &&
        executed.roleId !== "recluse" &&
        stepGiven?.kind === "character"
      )
        oracleCheck(
          host,
          "TB-UNDERTAKER-01",
          stepGiven.roleId === executed.roleId,
          "undertaker showed " + String(stepGiven.roleId) + ", died " + String(executed.roleId),
        );
    }

    if (step.roleId === "ravenkeeper" && actorIsRole && !vortox) {
      const targetId = Array.isArray(payload.targetIds) ? String(payload.targetIds[0] ?? "") : "";
      const target = before.players[targetId];

      if (
        target &&
        target.roleId !== "spy" &&
        target.roleId !== "recluse" &&
        stepGiven?.kind === "character"
      )
        oracleCheck(
          host,
          "TB-RAVENKEEPER-01",
          stepGiven.roleId === target.roleId,
          "ravenkeeper showed " + String(stepGiven.roleId) + ", target " + String(target.roleId),
        );
    }

    if (step.roleId === "fortuneteller" && actorIsRole && !vortox) {
      const ids = Array.isArray(payload.targetIds) ? payload.targetIds.map(String) : [];
      const targets = ids.filter((id) => Boolean(before.players[id]));

      const registrationFree = targets.every((id) => {
        const role = before.players[id]?.roleId;

        return role !== "spy" && role !== "recluse";
      });

      if (targets.length === 2 && registrationFree && stepGiven?.kind === "yes-no") {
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

    if (
      step.roleId === "oracle" &&
      actorIsRole &&
      !vortox &&
      noRegistrationPlayers(before) &&
      stepGiven?.kind === "number"
    ) {
      const expected = orderedPlayers(before).filter(
        (player) =>
          (!player.alive || player.registeredDead) && teamOf(before, player.id) === "evil",
      ).length;

      oracleCheck(
        host,
        "SNV-ORACLE-01",
        stepGiven.value === expected,
        "oracle expected " + expected + ", recorded " + String(stepGiven.value),
      );
    }

    if (
      step.roleId === "seamstress" &&
      actorIsRole &&
      !vortox &&
      noRegistrationPlayers(before) &&
      stepGiven?.kind === "yes-no"
    ) {
      const ids = Array.isArray(payload.targetIds) ? payload.targetIds.map(String) : [];
      const [first, second] = ids;

      if (first && second && before.players[first] && before.players[second]) {
        const expected = teamOf(before, first) === teamOf(before, second);
        oracleCheck(
          host,
          "SNV-SEAMSTRESS-01",
          stepGiven.value === expected,
          "seamstress expected " + expected + ", recorded " + String(stepGiven.value),
        );
      }
    }

    if (
      step.roleId === "towncrier" &&
      actorIsRole &&
      !vortox &&
      noRegistrationPlayers(before) &&
      stepGiven?.kind === "yes-no"
    ) {
      const nominated = (before.lastDay?.nominations ?? []).some(
        (nomination) => nomination.minionNomination === true,
      );

      oracleCheck(
        host,
        "SNV-TOWNCRIER-01",
        stepGiven.value === nominated,
        "towncrier expected " + nominated + ", recorded " + String(stepGiven.value),
      );
    }
  }

  if (type === "completeNightStep") checkForeignAnswer(host, before, stepKey);

  if (type === "nominate") {
    const nomineeId = isString(payload.nomineeId) ? payload.nomineeId : "";
    const nominatorId = isString(payload.nominatorId) ? payload.nominatorId : "";
    const nominee = before.players[nomineeId];
    const nominator = before.players[nominatorId];

    if (
      nominee &&
      nominator &&
      nominee.roleId === "virgin" &&
      nominee.alive &&
      nominee.used?.virgin !== true &&
      obviouslySober(before, nominee.id) &&
      nominator.alive
    ) {
      const townsfolk = roleTeam(nominator.roleId ?? "") === "townsfolk";

      const virgined =
        state.day?.execution?.playerId === nominatorId && state.day?.execution?.cause === "virgin";

      oracleCheck(
        host,
        "TB-VIRGIN-01",
        virgined === townsfolk,
        "virgin nomination by " + nominatorId + " townsfolk=" + townsfolk,
      );
    }
  }

  if (type === "execute" || type === "executeByDecision") {
    const executedId =
      type === "execute"
        ? (state.day?.execution?.playerId ?? null)
        : isString(payload.playerId)
          ? payload.playerId
          : null;

    const player = executedId ? before.players[executedId] : null;
    const afterPlayer = executedId ? state.players[executedId] : null;

    if (
      player &&
      afterPlayer &&
      player.roleId === "saint" &&
      player.alive &&
      !afterPlayer.alive &&
      obviouslySober(before, player.id)
    ) {
      oracleCheck(
        host,
        "TB-SAINT-01",
        state.winner?.team === "evil",
        "saint executed, winner " + String(state.winner?.team),
      );
    }
  }

  if (type === "useSlayer") {
    const slayerId = isString(payload.slayerId) ? payload.slayerId : "";
    const targetId = isString(payload.targetId) ? payload.targetId : "";
    const slayerBefore = before.players[slayerId];
    const targetBefore = before.players[targetId];

    if (
      slayerBefore &&
      targetBefore &&
      slayerBefore.alive &&
      targetBefore.alive &&
      slayerBefore.roleId === "slayer" &&
      obviouslySober(before, slayerId)
    ) {
      const spent = state.players[slayerId]?.used?.slayer === true;

      if (targetBefore.roleId === "recluse" || hasProtectionRoles(before, [targetId])) {
        oracleCheck(host, "TB-SLAYER-01", spent, "slayer spent the shot");
      } else {
        const isDemon = roleTeam(targetBefore.roleId ?? "") === "demon";
        oracleCheck(
          host,
          "TB-SLAYER-01",
          spent && state.players[targetId]?.alive === !isDemon,
          "slayer shot " + String(targetBefore.roleId) + " demon=" + isDemon,
        );
      }
    }
  }

  if (type === "recordVotes") {
    const nominationId = isString(payload.nominationId) ? payload.nominationId : "";
    const nomination = state.day.nominations.find((entry) => entry.id === nominationId);

    if (nomination) {
      const aliveBefore = orderedPlayers(before).filter((player) => player.alive).length;
      const expectedThreshold = Math.ceil(aliveBefore / 2);
      oracleCheck(
        host,
        "SYS-VOTES-02",
        nomination.threshold === expectedThreshold,
        `threshold ${nomination.threshold}, expected ${expectedThreshold}`,
      );

      for (const voterId of nomination.votes) {
        const voterBefore = before.players[voterId];

        if (!voterBefore || voterBefore.alive) continue;

        const banshee = before.deaths.some(
          (death) =>
            death.playerId === voterId &&
            death.roleId === "banshee" &&
            death.demon === true &&
            death.impaired !== true,
        );

        if (banshee) continue;
        const tokenSpent = state.players[voterId]?.voteToken === false;
        const listed = (nomination.deadVoters ?? []).includes(voterId);
        oracleCheck(host, "SYS-VOTES-03", tokenSpent && listed, "dead voter " + voterId);
      }
    }
  }

  if (type === "artistQuestion") {
    const artistId = isString(payload.playerId)
      ? payload.playerId
      : (orderedPlayers(before).find((player) => player.roleId === "artist" && player.alive)?.id ??
        "");

    if (before.players[artistId]?.roleId === "artist") {
      const question = isString(payload.question) ? payload.question : "";
      const answer = isString(payload.answer) ? payload.answer : "";
      oracleCheck(
        host,
        "SNV-ARTIST-01",
        state.players[artistId]?.used?.artist === true &&
          state.artist?.question === question &&
          state.artist?.answer === answer &&
          question.trim().length > 0 &&
          ["yes", "no", "unknown"].includes(answer),
        "artist recorded question and answer",
      );
    }
  }

  if (type === "savantVisit") {
    const savantId = isString(payload.playerId)
      ? payload.playerId
      : (orderedPlayers(before).find((player) => player.roleId === "savant" && player.alive)?.id ??
        "");

    if (before.players[savantId]?.roleId === "savant") {
      const statements = payload.statements;
      const truth = payload.truth;

      const recorded =
        Array.isArray(statements) &&
        statements.length === 2 &&
        statements.every((statement) => isString(statement) && statement.trim().length > 0);

      oracleCheck(
        host,
        "SNV-SAVANT-01",
        recorded &&
          ["first", "second", "both", "neither"].includes(String(truth)) &&
          state.savant?.playerId === savantId &&
          Array.isArray(state.savant?.statements),
        "savant visit recorded",
      );
    }
  }

  if (type === "fishermanAdvice") {
    const playerId = isString(payload.playerId) ? payload.playerId : "";
    const advice = isString(payload.advice) ? payload.advice.trim() : "";

    if (before.players[playerId]?.roleId === "fisherman") {
      const secretLog = state.log.some(
        (entry) => entry.secret === true && entry.detail === advice && entry.playerId === playerId,
      );

      oracleCheck(
        host,
        "CAR-FISHERMAN-01",
        advice.length > 0 && state.players[playerId]?.used?.fisherman === true && secretLog,
        "fisherman advice recorded once",
      );
    }
  }

  if (type === "alsaahirGuess") {
    const playerId = isString(payload.playerId) ? payload.playerId : "";

    if (before.players[playerId]?.roleId === "alsaahir" && obviouslySober(before, playerId)) {
      const minions = orderedPlayers(before)
        .filter((player) => roleTeam(player.roleId ?? "") === "minion")
        .map((player) => player.id)
        .sort();

      const demons = orderedPlayers(before)
        .filter((player) => roleTeam(player.roleId ?? "") === "demon")
        .map((player) => player.id)
        .sort();

      const guessMinions = Array.isArray(payload.minionIds)
        ? payload.minionIds.map(String).sort()
        : [];

      const guessDemons = Array.isArray(payload.demonIds)
        ? payload.demonIds.map(String).sort()
        : [];

      const correct =
        JSON.stringify(minions) === JSON.stringify(guessMinions) &&
        JSON.stringify(demons) === JSON.stringify(guessDemons);

      const won = state.winner?.team === "good" && state.winner?.reason === "alsaahir";
      oracleCheck(
        host,
        "CAR-ALSAAHIR-01",
        won === correct && state.players[playerId]?.used?.alsaahirDay === before.day.number,
        "alsaahir guess correct=" + correct + " won=" + won,
      );
    }
  }

  if (type === "endDay") {
    if (!before.winner && !before.day.execution) {
      const vortoxPlayer = orderedPlayers(before).find(
        (player) => player.roleId === "vortox" && player.alive && obviouslySober(before, player.id),
      );

      if (vortoxPlayer)
        oracleCheck(
          host,
          "SNV-VORTOX-03",
          state.winner?.team === "evil" && state.winner?.reason === "vortox",
          "vortox no-execution winner " + String(state.winner?.reason),
        );
    }

    if (!state.winner) {
      const doctorDeaths = state.deaths.filter((death) => death.roleId === "plaguedoctor");

      if (doctorDeaths.length) {
        const soberDeaths = doctorDeaths.filter((death) => death.impaired !== true).length;

        const triggerLogs = state.log.filter(
          (entry) => entry.title === "Чумной доктор: смерть",
        ).length;

        oracleCheck(
          host,
          "CAR-PLAGUEDOCTOR-01",
          soberDeaths > 0 ? triggerLogs >= 1 : triggerLogs === 0,
          "plague doctor deaths=" + doctorDeaths.length + " sober=" + soberDeaths,
        );
      }

      const bansheeDeaths = state.deaths.filter((death) => death.roleId === "banshee");

      if (bansheeDeaths.length) {
        const announced = bansheeDeaths.some(
          (death) => death.demon === true && death.impaired !== true,
        );

        const logs = state.log.filter(
          (entry) => entry.title === "Банши: пробуждение" && entry.secret === false,
        ).length;

        oracleCheck(
          host,
          "CAR-BANSHEE-01",
          announced ? logs >= 1 : logs === 0,
          "banshee announced=" + announced + " logs=" + logs,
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
  payload: ExternalRecord = {},
): AttemptResult | null {
  const oracleBefore = Object.hasOwn(ORACLE_TYPES, type) ? structuredClone(host.game.state) : null;

  const before = host.game.getSnapshot();
  const writes = host.storage.writes;
  const result = host.game.dispatch(prepared);

  if (result.status === "requires-storyteller-choice") {
    const contextKind =
      result.choice.context && isString(result.choice.context.kind)
        ? ":" + result.choice.context.kind
        : "";

    increment(host.coverage.choices, "ask:" + result.choice.kind + contextKind);

    return {
      status: result.status,
      choice: {
        kind: result.choice.kind,
        options: result.choice.options,
        context: result.choice.context,
      },
    };
  }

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
  increment(host.coverage.commands, type);
  checkState(host);
  checkPrivacy(host);
  const after = host.game.getSnapshot();

  if (after.viewVersion <= before.viewVersion) fail(host, "viewVersion did not move");

  if (after.gameRevision !== before.gameRevision + 1)
    fail(host, `gameRevision moved ${before.gameRevision} -> ${after.gameRevision}`);

  if (host.storage.writes <= writes) fail(host, "an allowed command wrote no game");

  if (host.commands > MAX_COMMANDS) fail(host, "command limit reached");
  host.counts.revision += 1;

  if (type === "completeNightStep") {
    const given = isExternalRecord(payload.given) ? payload.given : null;

    if (given && isString(given.kind)) increment(host.coverage.choices, "given:" + given.kind);

    if (payload.liveChoices) increment(host.coverage.choices, "live-choices");

    if (isString(payload.redirectId)) increment(host.coverage.choices, "redirect");
  }

  if (type === "completeStep" && payload.options) increment(host.coverage.choices, "complete-step");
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

function prepare(host: Host, type: string, payload: ExternalRecord) {
  // SAFETY: the simulator only supplies command names and payloads validated by the domain store.
  return host.game.prepare({ type, payload } as Parameters<GameStore["prepare"]>[0]);
}

function run(host: Host, type: string, payload: ExternalRecord = {}): void {
  const command = prepare(host, type, payload);

  if (!command.ok) fail(host, `prepare ${type}: ${command.reason}`);
  dispatchPrepared(host, command.command, type, false, payload);
}

/** Try a candidate payload; a refused command changes nothing. */
function applyCandidate(host: Host, type: string, payload: ExternalRecord): AttemptResult | null {
  const command = prepare(host, type, payload);

  if (!command.ok) return null;

  return dispatchPrepared(host, command.command, type, true, payload);
}

/** Validate a candidate payload without applying it. */
function attempt(host: Host, type: string, payload: ExternalRecord = {}): CommandResult {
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

function officialScript(script: ScenarioId): Script {
  if (script === "bmr") return badMoonRisingScript();

  if (script === "snv") return sectsAndVioletsScript();

  if (script === "alvsal") return alVsAlScript();

  if (script === "chatastrophe") return chatastropheScript();

  if (script === "comradedemon") return comradeDemonScript();

  if (script === "catfishing") return catfishingScript();

  if (script === "tb") return troubleBrewingScript();
  throw new Error("no official script for " + script);
}

interface SimBag {
  roles: RoleId[];
  bluffs: RoleId[];
  drunkShownId: RoleId | null;
  lunaticShownId: RoleId | null;
  lunaticShownExplicit: boolean;
  lunaticBluffs: RoleId[];
  godfatherOutsider: 1 | -1;
  balloonistOutsider: 0 | 1;
  evilTwinGoodId: RoleId | null;
  marionetteShownId: RoleId | null;
  bountyHunterEvilId: RoleId | null;
}

interface PreparedGame {
  script: Script;
  count: number;
  bag: SimBag | null;
}

const SIM_ROLES: readonly RoleId[] = [
  ...new Set([...SUPPORT_VERIFIED, ...SUPPORT_STORYTELLER, ...CAROUSEL_ALL]),
];

function randomPoolBag(
  script: Script,
  pool: RoleId[],
  rng: () => number,
  minimumCount = 7,
): PreparedGame | null {
  const count = minimumCount + Math.floor(rng() * (16 - minimumCount));

  if (!COMPOSITION[count]) return null;

  if (scriptSupport(pool).level === "unsupported") return null;
  let drawn: RandomBag;

  try {
    drawn = randomBag(count, rng, pool, {
      godfatherOutsider: rng() < 0.5 ? -1 : 1,
    });
  } catch {
    return null;
  }

  const roles = drawn.roles.slice();
  let marionetteShownId: RoleId | null = null;

  if (roles.includes("marionette")) {
    const unusedGood = pool.filter(
      (id) => (roleTeam(id) === "townsfolk" || roleTeam(id) === "outsider") && !roles.includes(id),
    );

    if (!unusedGood.length) return null;
    marionetteShownId = pick(unusedGood, rng);
  }

  let bountyHunterEvilId: RoleId | null = null;

  if (roles.includes("bountyhunter")) {
    const townsfolk = roles.filter((id) => roleTeam(id) === "townsfolk" && id !== "bountyhunter");

    const choices = townsfolk.length
      ? townsfolk
      : roles.filter((id) => roleTeam(id) === "townsfolk");

    if (!choices.length) return null;
    bountyHunterEvilId = pick(choices, rng);
  }

  const goodInRoles = roles.filter(
    (id) => id !== "eviltwin" && (roleTeam(id) === "townsfolk" || roleTeam(id) === "outsider"),
  );

  const evilTwinGoodId =
    roles.includes("eviltwin") && goodInRoles.length ? pick(goodInRoles, rng) : null;

  const bag: SimBag = {
    roles,
    bluffs: drawn.bluffs.slice(),
    drunkShownId: drawn.drunkShownId,
    lunaticShownId: drawn.lunaticShownId,
    lunaticShownExplicit: drawn.lunaticShownExplicit,
    lunaticBluffs: drawn.lunaticBluffs.slice(),
    godfatherOutsider: drawn.godfatherOutsider,
    balloonistOutsider: drawn.balloonistOutsider,
    evilTwinGoodId,
    marionetteShownId,
    bountyHunterEvilId,
  };

  const errors = bagErrors({
    count,
    roles: bag.roles,
    bluffs: bag.bluffs,
    drunkShownId: bag.drunkShownId,
    marionetteShownId: bag.marionetteShownId,
    lunaticShownId: bag.lunaticShownId,
    pool,
    godfatherOutsider: bag.godfatherOutsider === -1 ? -1 : 1,
    balloonistOutsider: bag.balloonistOutsider === 1 ? 1 : 0,
  });

  if (errors.length) return null;

  return { script, count, bag };
}

function randomMixedBag(rng: () => number): PreparedGame | null {
  const pool = shuffled(SIM_ROLES, rng).slice(0, 14 + Math.floor(rng() * 10));

  if (!pool.some((id) => CAROUSEL_ALL.includes(id))) return null;

  if (!pool.some((id) => !CAROUSEL_ALL.includes(id))) return null;

  const script: Script = {
    id: "custom-sim-mixed",
    name: "Simulation certified mixed pool",
    edition: "custom",
    source: "file",
    roles: pool.slice(),
  };

  return randomPoolBag(script, pool, rng);
}

function setupPatch(prepared: PreparedGame, assignmentRoles: RoleId[] = prepared.bag!.roles) {
  const bag = prepared.bag!;

  const patch = {
    script: prepared.script,
    count: prepared.count,
    resetRoster: true,
    roles: bag.roles.slice(),
    bluffs: bag.bluffs.slice(),
    drunkShownId: bag.drunkShownId,
    lunaticShownId: bag.lunaticShownId,
    godfatherOutsider: bag.godfatherOutsider,
    balloonistOutsider: bag.balloonistOutsider,
    marionetteShownId: bag.marionetteShownId,
    bountyHunterEvilId: bag.bountyHunterEvilId,
    evilTwinGoodId: bag.evilTwinGoodId,
    lunaticBluffs: bag.lunaticBluffs.slice(),
    lunaticShownExplicit: bag.lunaticShownExplicit,
  };

  if (!prepared.script.fabled?.includes("revolutionary")) return patch;

  return {
    ...patch,
    revolutionary: {
      pair: consentingNeighbours(assignmentRoles),
      consentConfirmed: true as const,
    },
  };
}

function consentingNeighbours(roles: RoleId[]): [string, string] {
  const good = (id: RoleId) => roleTeam(id) === "townsfolk" || roleTeam(id) === "outsider";
  const index = roles.findIndex((role, i) => good(role) && good(roles[(i + 1) % roles.length]!));

  if (index < 0) throw new Error("no consenting adjacent good pair for simulator");

  return [String(index + 1), String(((index + 1) % roles.length) + 1)];
}

/** Marionette r3474: seat the Marionette next to the Demon before dealing. */
function adjacentMarionette(roles: RoleId[]): RoleId[] {
  const marionette = roles.indexOf("marionette");

  if (marionette < 0) return roles;
  const demon = roles.findIndex((id, index) => index !== marionette && roleTeam(id) === "demon");

  if (demon < 0) return roles;
  const target = (marionette + 1) % roles.length;

  if (demon !== target) {
    [roles[demon], roles[target]] = [roles[target]!, roles[demon]!];
  }

  return roles;
}

/** Dry-run the bag and deal on a scratch store: composition modifiers must pass. */
function legalGame(
  script: ScenarioId,
  rng: () => number,
  seed: number,
  generation: Generation,
): PreparedGame {
  let dryIds = 0;

  for (let attempt = 0; attempt < 80; attempt += 1) {
    const prepared = randomGame(script, rng, generation);

    if (!prepared.bag) continue;
    const storage = memoryStorage();

    const ports: StorePorts = {
      storage,
      clock: { now: () => new Date("2026-12-12T12:00:00.000Z") },
      ids: { next: (prefix = "cmd") => prefix + "-gdry-" + seed + "-" + ++dryIds },
      random: { seed: () => 1 },
    };

    const game = createGameStore(ports);
    const assignmentRoles = adjacentMarionette(prepared.bag.roles.slice());

    const bagOk = game.prepare({
      type: "bagUpdate",
      payload: { patch: setupPatch(prepared, assignmentRoles) },
    });

    if (!bagOk.ok) continue;

    if (game.dispatch(bagOk.command).status !== "allowed") continue;
    const assignment: Record<string, RoleId> = {};
    assignmentRoles.forEach((roleId, seat) => {
      assignment[game.state.order[seat]!] = roleId;
    });
    const deal = game.prepare({ type: "dealGame", payload: { options: { assignment } } });

    if (!deal.ok) continue;

    if (game.dispatch(deal.command).status !== "allowed") continue;

    return prepared;
  }

  throw new Error("could not build a legal bag for " + script);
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

  // SAFETY: setup always has at least two players other than the Drunk.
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

function randomGame(script: ScenarioId, rng: () => number, generation: Generation): PreparedGame {
  if (script === "mixed") {
    for (let tries = 0; tries < 500; tries += 1) {
      const mixed = randomMixedBag(rng);

      if (mixed) return mixed;
    }

    throw new Error("could not draw a legal mixed bag");
  }

  const definition = officialScript(script);

  if (script === "chatastrophe" || script === "comradedemon") return curatedGame(definition, rng);

  if (script === "alvsal" || script === "catfishing" || generation === "random") {
    for (let tries = 0; tries < 100; tries += 1) {
      const prepared = randomPoolBag(
        definition,
        definition.roles,
        rng,
        script === "alvsal" ? 7 : 5,
      );

      if (prepared) return prepared;
    }

    throw new Error("could not draw a legal random bag for " + script);
  }

  for (let tries = 0; tries < 50; tries += 1) {
    const count = 5 + Math.floor(rng() * 11);
    const variant = Math.floor(rng() * 3);
    const bag = presetBag(script, count, variant);

    if (bag?.valid) {
      const godfatherOutsider: 1 | -1 = bag.godfatherOutsider === -1 ? -1 : 1;
      const balloonistOutsider: 0 | 1 = bag.balloonistOutsider === 1 ? 1 : 0;

      return {
        script: definition,
        count,
        bag: {
          ...bag,
          godfatherOutsider,
          balloonistOutsider,
          evilTwinGoodId: bag.evilTwinGoodId,
          marionetteShownId: null,
          bountyHunterEvilId: null,
        },
      };
    }
  }

  throw new Error("could not draw a legal preset bag for " + script);
}

// The two small bundled pools use explicit legal Fabled recipes, not an accidental
// standard-script fallback. They are curated coverage, not an exhaustive pool claim.
function curatedGame(script: Script, rng: () => number): PreparedGame {
  const recipes: RoleId[][] =
    script.id === "chatastrophe"
      ? [
          ["highpriestess", "amnesiac", "fisherman", "goblin", "lleech"],
          ["savant", "juggler", "artist", "cerenovus", "yaggababble"],
          ["highpriestess", "juggler", "drunk", "goblin", "yaggababble"],
          ["fisherman", "artist", "highpriestess", "lunatic", "cerenovus", "yaggababble"],
        ]
      : [
          ["noble", "nightwatchman", "dreamer", "spy", "marionette"],
          ["investigator", "empath", "fisherman", "spy", "pukka"],
          ["noble", "dreamer", "moonchild", "spy", "marionette"],
          ["nightwatchman", "dreamer", "moonchild", "spy", "pukka"],
        ];

  const roles = pick(recipes, rng).slice();
  const unused = script.roles.filter((id) => !roles.includes(id));
  const mask = (team: "townsfolk" | "demon") => unused.find((id) => roleTeam(id) === team) ?? null;

  const bag: SimBag = {
    roles,
    bluffs: [],
    drunkShownId: roles.includes("drunk") ? mask("townsfolk") : null,
    lunaticShownId: roles.includes("lunatic") ? mask("demon") : null,
    lunaticShownExplicit: false,
    lunaticBluffs: [],
    godfatherOutsider: 1,
    balloonistOutsider: 0,
    evilTwinGoodId: null,
    marionetteShownId: roles.includes("marionette") ? mask("townsfolk") : null,
    bountyHunterEvilId: null,
  };

  return { script, count: roles.length, bag };
}

/** A seed-isolated sample of a bag validated and dealt through the real store. */
export function initialDealRoles(
  script: ScenarioId,
  seed: number,
  generation: Generation = "random",
): RoleId[] {
  return legalGame(script, mulberry32(seed), seed, generation).bag!.roles.slice();
}

function targetsFor(state: GameState, step: NightStep, rng: () => number): string[][] {
  const living = orderedPlayers(state).filter((player) => player.alive);

  const alive =
    step.roleId === "chambermaid" ? living.filter((player) => registersAlive(player)) : living;

  const all = orderedPlayers(state);
  const others = alive.filter((player) => player.id !== step.actorId);
  const bounds = targetBounds(step);

  if (step.roleId === "alhadikhia") {
    const ids = all.map((player) => player.id);
    const triples: string[][] = [];

    for (let first = 0; first < ids.length; first += 1)
      for (let second = first + 1; second < ids.length; second += 1)
        for (let third = second + 1; third < ids.length; third += 1)
          triples.push([ids[first]!, ids[second]!, ids[third]!]);

    return [[], ...shuffled(triples, rng)];
  }

  if (step.targetMode === "none") return [[]];

  if (step.targetMode === "any") {
    const pool = shuffled(alive, rng);
    const choices: string[][] = [];

    for (let n = Math.max(0, bounds.min); n <= Math.min(bounds.max, pool.length); n += 1)
      choices.push(pool.slice(0, n).map((player) => player.id));

    return shuffled(choices, rng);
  }

  if (step.lilmonstaStep === "holder") {
    return shuffled(
      alive.filter((player) => initialLilMonstaHolderAllowed(state, player.id)),
      rng,
    ).map((player) => [player.id]);
  }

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

function isExternalValue(value: unknown): value is ExternalValue {
  if (value === null || value === undefined) return true;

  if (isString(value) || isNumber(value) || isBoolean(value)) return true;

  if (isExternalArray(value)) return value.every(isExternalValue);

  if (isExternalRecord(value)) return Object.values(value).every(isExternalValue);

  return false;
}

function givenFrom(info: InfoResult, rng: () => number): ExternalRecord | undefined {
  if (!info.needsChoice) return undefined;
  const options = Array.isArray(info.options) && info.options.length ? info.options : [undefined];
  const option = pick(options, rng);
  const given: ExternalRecord = { kind: info.kind, needsChoice: false };

  for (const [key, entry] of Object.entries(info)) {
    if (key !== "needsChoice" && entry !== undefined && isExternalValue(entry)) given[key] = entry;
  }

  if (info.kind === "number") given.value = isNumber(option) ? option : 0;
  else if (info.kind === "yes-no") given.value = isBoolean(option) ? option : false;
  else if (info.kind === "player" || info.kind === "alignment") given.value = String(option);
  else if (info.kind === "character" || info.kind === "one-of-two" || info.kind === "role")
    given.roleId = isString(option) ? option : null;
  else if (info.kind === "role-pair" || info.kind === "player-pair")
    given.pair = String(option).split("|");

  return given;
}

function followChoice(
  host: Host,
  step: NightStep,
  payload: ExternalRecord,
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
    const answer: ExternalRecord = { ...context, needsChoice: false };

    if (kind === "number") answer.value = Number(option);
    else if (kind === "yes-no") answer.value = option === true || option === "true";
    else if (kind === "player" || kind === "alignment") answer.value = String(option);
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
      const contextWithoutZero = { ...context };
      delete contextWithoutZero.zero;
      const players = orderedPlayers(host.game.state);

      for (const candidate of shuffled(options, host.rng)) {
        if (String(candidate) === "zero") {
          const zero = { ...contextWithoutZero, needsChoice: false, zero: true, roleId: null };

          if (
            applyCandidate(host, "completeNightStep", { ...payload, given: zero })?.status ===
            "allowed"
          )
            return true;
          continue;
        }

        const roleId = String(candidate);

        const eligible = players.filter(
          (player) => !characterChoices(host.game.state, player.id).some((id) => id === roleId),
        );

        const pairs: [string, string][] = [];

        for (let first = 0; first < eligible.length; first += 1)
          for (let second = first + 1; second < eligible.length; second += 1)
            pairs.push([eligible[first]!.id, eligible[second]!.id]);

        for (const pair of shuffled(pairs, host.rng).slice(0, 12)) {
          const given = { ...contextWithoutZero, needsChoice: false, roleId, pair };

          if (
            applyCandidate(host, "completeNightStep", { ...payload, given })?.status === "allowed"
          )
            return true;
        }
      }

      return false;
    } else if (kind === "role-pair" || kind === "player-pair")
      answer.pair = String(option).split("|");
    else answer.roleId = isExternalValue(option) ? option : null;
    const probe = applyCandidate(host, "completeNightStep", { ...payload, given: answer });

    return probe?.status === "allowed";
  }

  if (choice.kind === "redirect") {
    const redirect = pick(options, host.rng);

    const redirectId = isString(redirect)
      ? redirect
      : isExternalRecord(redirect) && isString(redirect.id)
        ? redirect.id
        : "none";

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
    const variants: ExternalRecord[] = [];
    const base = { key: step.key, targetIds };

    if (step.roleId === "alhadikhia" && targetIds.length) {
      const allLive = Object.fromEntries(targetIds.map((id) => [id, true]));
      const allDie = Object.fromEntries(targetIds.map((id) => [id, false]));
      const mixed = Object.fromEntries(targetIds.map((id, index) => [id, index === 0]));
      variants.push(
        { ...base, liveChoices: allLive },
        { ...base, liveChoices: allDie },
        { ...base, liveChoices: mixed },
      );
    } else variants.push({ ...base });

    if (roles.length) variants.push({ ...base, roleId: pick(roles, host.rng) });

    if ((step.roleId === "sailor" || step.roleId === "innkeeper") && targetIds.length)
      variants.push({ ...base, drunkId: pick(targetIds, host.rng) });

    if (step.canResurrect) {
      const dead = orderedPlayers(state).filter((player) => !player.alive);

      if (dead.length) variants.push({ ...base, resurrectId: pick(dead, host.rng).id });
    }

    if (step.roleId === "widow") {
      const good = orderedPlayers(state).filter(
        (player) => player.id !== step.actorId && realTeamOf(player) === "good",
      );

      if (good.length) variants.unshift({ ...base, knowId: pick(good, host.rng).id });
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
        targetIds,
        registrations: {},
      });

      const given = givenFrom(info, host.rng);

      if (given) payload.given = given;
      const probe = applyCandidate(host, "completeNightStep", payload);
      host.lastProbe = JSON.stringify({ payload, probe }).slice(0, 400);

      const probeChoice =
        probe?.status === "requires-storyteller-choice" && probe.choice ? probe.choice : null;

      if (host.probes.length < 24)
        host.probes.push(
          JSON.stringify({
            targets: payload.targetIds,
            keys: Object.keys(payload).filter((key) => key !== "key" && key !== "targetIds"),
            given: isExternalRecord(payload.given) ? payload.given.kind : null,
            status: probe?.status ?? "prepare-refused",
            choice: probeChoice
              ? {
                  kind: probeChoice.kind,
                  optionCount: probeChoice.options.length,
                  contextKind:
                    probeChoice.context && isString(probeChoice.context.kind)
                      ? probeChoice.context.kind
                      : null,
                }
              : null,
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
    throw new SimulationDraw(
      "draw:no-legal-step:" + (step.roleId || step.system || "unknown"),
      host.counts,
      host.oracle,
      host.coverage,
    );

  return false;
}

function playNight(host: Host): void {
  const state = host.game.state;

  for (let guard = 0; guard < 300; guard += 1) {
    if (state.winner) return;
    const pending = demonChangePending(state);

    if (pending) {
      const rawOptions = pending.pending?.options;
      const options = Array.isArray(rawOptions) ? rawOptions : [];

      if (!options.length) fail(host, "a Demon change offers no heir");
      const heir = pick(options, host.rng);

      if (isExternalRecord(heir) && isString(heir.id))
        run(host, "chooseDemonHeir", { stepKey: pending.key, heirId: heir.id });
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

function tryDayAction(host: Host, type: string, payload: ExternalRecord): boolean {
  if (attempt(host, type, payload).status !== "allowed") return false;
  run(host, type, payload);

  return true;
}

function randomDayAction(host: Host): void {
  const state = host.game.state;
  const alive = orderedPlayers(state).filter((player) => player.alive);
  const all = orderedPlayers(state);
  tryDayAction(host, "gossipStatement", { truth: host.rng() < 0.5 });
  const guessRoles = (state.script?.roles ?? ALL_ROLES).filter(isSupportedRole);

  if (guessRoles.length)
    tryDayAction(host, "jugglerGuess", {
      guesses: shuffled(all, host.rng)
        .slice(0, 1 + Math.floor(host.rng() * 3))
        .map((player) => ({ playerId: player.id, roleId: pick(guessRoles, host.rng) })),
    });
  const artist = alive.find((player) => player.roleId === "artist");
  tryDayAction(host, "artistQuestion", {
    playerId: artist?.id ?? "",
    question: "A simulated question?",
    answer: pick(["yes", "no", "unknown"] as const, host.rng),
  });
  const savant = alive.find((player) => player.roleId === "savant");
  tryDayAction(host, "savantVisit", {
    playerId: savant?.id ?? "",
    statements: ["The first simulated statement.", "The second simulated statement."],
    truth: pick(["first", "second", "neither"] as const, host.rng),
  });
  const slayer = alive.find((player) => player.roleId === "slayer");

  if (slayer)
    tryDayAction(host, "useSlayer", {
      slayerId: slayer.id,
      targetId: pick(all, host.rng).id,
    });
  const fisherman = alive.find((player) => player.roleId === "fisherman");

  if (fisherman)
    tryDayAction(host, "fishermanAdvice", {
      playerId: fisherman.id,
      advice: "Follow the Demon's lead before the final vote.",
    });
  const alsaahir = alive.find((player) => player.roleId === "alsaahir");

  if (alsaahir) {
    const minions = all
      .filter((player) => roleTeam(player.roleId ?? "") === "minion")
      .map((player) => player.id);

    const demons = all
      .filter((player) => roleTeam(player.roleId ?? "") === "demon")
      .map((player) => player.id);

    const correct = host.rng() < 0.5;
    let minionIds = minions;
    let demonIds = demons;

    if (!correct) {
      const otherIds = all.map((player) => player.id);
      minionIds = shuffled(
        otherIds.filter((id) => !minions.includes(id)),
        host.rng,
      ).slice(0, Math.max(1, minions.length));
      demonIds = shuffled(
        otherIds.filter((id) => !demons.includes(id) && !minionIds.includes(id)),
        host.rng,
      ).slice(0, Math.max(1, demons.length));
    }

    tryDayAction(host, "alsaahirGuess", {
      playerId: alsaahir.id,
      minionIds,
      demonIds,
    });
  }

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

  if (state.winner) return;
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
        nominations.push(nomination.id);
      } else if (!nomination.recorded && !state.day.execution && !state.winner) {
        // A rejected tally has not completed the public nomination. Cancel it
        // explicitly rather than silently carrying an unfinished ballot into night.
        run(host, "cancelNomination", { nominationId: nomination.id });
      }

      nominated = true;
      break;
    }

    if (!nominated) break;
  }

  if (nominations.length && !state.day.execution && !state.winner) {
    // Keep the seeded first preference, but a failed random choice is not a
    // legal no-execution decision: only the unique qualified leader may execute.
    // Find the allowed recorded nomination through the public command validator.
    const choice = pick(passed.length ? passed : nominations, host.rng);

    for (const nominationId of [choice, ...nominations.filter((id) => id !== choice)]) {
      if (attempt(host, "execute", { nominationId }).status !== "allowed") continue;
      run(host, "execute", { nominationId });
      break;
    }
  }

  drainDeathSteps(host);

  if (state.winner) return;

  if (state.phase !== "over") {
    for (const effect of madnessReviewsDue(state)) {
      if (state.winner) break;

      if (effect.madness === "harpy") {
        const pair = [effect.targetId, effect.evilPlayerId].filter(
          (id): id is string => typeof id === "string" && Boolean(state.players[id]?.alive),
        );

        let handled = false;

        if (pair.length && host.rng() < 0.5) {
          const killIds = pair.length > 1 && host.rng() < 0.5 ? pair : [pair[0]!];

          const payload = {
            playerId: effect.targetId,
            effectId: effect.id,
            penalty: "kill",
            killIds,
            reason: "The first player did not call the second evil.",
          };

          if (tryDayAction(host, "madnessPenalty", payload)) {
            increment(host.coverage.choices, "madness:harpy-kill");
            handled = true;
          }
        }

        if (!handled) {
          const payload = {
            playerId: effect.targetId,
            effectId: effect.id,
            penalty: "none",
            reason: "The chosen player stayed mad.",
          };

          if (tryDayAction(host, "madnessPenalty", payload))
            increment(host.coverage.choices, "madness:harpy-none");
          else
            tryDayAction(host, "madnessPenalty", {
              ...payload,
              penalty: "kill",
              killIds: pair,
              reason: "The chosen player broke madness.",
            });
        }
      } else {
        const penalty = pick(MADNESS_PENALTIES, host.rng);

        const payload = {
          playerId: effect.targetId,
          effectId: effect.id,
          penalty,
          reason: "The simulated Storyteller reviewed this madness.",
        };

        if (tryDayAction(host, "madnessPenalty", payload))
          increment(host.coverage.choices, "madness:" + penalty);
        else if (tryDayAction(host, "madnessPenalty", { ...payload, penalty: "none" }))
          increment(host.coverage.choices, "madness:none");
      }

      drainDeathSteps(host);
    }

    drainDeathSteps(host);

    if (state.winner) return;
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

function playGame(options: Options, index: number) {
  const seed = options.seed + index;
  const rng = mulberry32(seed);
  const scriptId = scenarioAt(options, index);
  const prepared = legalGame(scriptId, rng, seed, options.generation);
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
    coverage: emptyCoverage(),
    wrongExpected: options.wrongExpected,
    seed,
    gameIndex: index,
    script: scriptId,
    generation: options.generation,
  };

  increment(host.coverage.scripts, scriptId);
  const state = game.state;
  const bag = prepared.bag;

  if (!bag) fail(host, "no bag");
  const roles = adjacentMarionette(shuffled(bag.roles, rng));
  run(host, "bagUpdate", { patch: setupPatch(prepared, roles) });
  checkRejection(host);
  const assignment: Record<string, RoleId> = {};
  state.order.forEach((id, seat) => {
    assignment[id] = roles[seat]!;
  });
  run(host, "dealGame", { options: { assignment } });

  const dealtRoles = orderedPlayers(state)
    .map((player) => player.roleId)
    .filter((role): role is RoleId => role != null);

  const byScript = (host.coverage.initialRolesByScript[scriptId] ??= {});

  for (const role of dealtRoles) {
    increment(host.coverage.roles, role);
    increment(byScript, role);
  }

  if (lilMonstaInPlay(state)) increment(host.coverage.demonTokensByScript, scriptId);

  for (const interaction of INTERACTIONS) {
    if (dealtRoles.includes(interaction.roles[0]) && dealtRoles.includes(interaction.roles[1]))
      increment(host.coverage.interactions, [...interaction.roles].sort().join("+"));
  }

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
      throw new SimulationDraw("draw:no-progress", host.counts, host.oracle, host.coverage);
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
  oracleCheck(host, "SYS-STATE-03", true, "journal replay reproduces the saved state");
  oracleCheck(host, "SYS-PRIVACY-01", true, "public and player projections stayed private");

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

  return { counts: host.counts, oracle: host.oracle, coverage: host.coverage };
}

interface DrawEntry {
  seed: number;
  reason: string;
}

interface ChunkResult {
  counts: InvariantCounts;
  oracle: OracleData;
  coverage: CoverageData;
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
  const coverage = emptyCoverage();
  const failures: FailureEntry[] = [];
  const draws: DrawEntry[] = [];
  const started = Date.now();

  for (let local = 0; local < count; local += 1) {
    const index = offset + local;
    const scenario = scenarioAt(options, index);

    try {
      const result = playGame(options, index);

      for (const key of INVARIANT_KEYS) counts[key] += result.counts[key];
      absorbOracle(oracle, result.oracle);
      absorbCoverage(coverage, result.coverage);

      if (!quiet)
        process.stdout.write(
          `game ${index + 1} seed=${options.seed + index} script=${scenario} ok\n`,
        );
    } catch (error) {
      if (error instanceof SimulationDraw) {
        for (const key of INVARIANT_KEYS) counts[key] += error.counts[key];
        absorbOracle(oracle, error.oracle);
        absorbCoverage(coverage, error.coverage);
        draws.push({ seed: options.seed + index, reason: error.reason });

        if (!quiet)
          process.stdout.write(
            `game ${index + 1} seed=${options.seed + index} script=${scenario} ${error.reason}\n`,
          );
        continue;
      }

      const failure =
        error instanceof SimulationFailure
          ? error
          : new SimulationFailure(
              String(error),
              options.seed + index,
              index,
              scenario,
              options.generation,
            );

      const artifact = writeArtifact(failure);
      process.stderr.write(
        `FAIL game=${index + 1} seed=${failure.seed} script=${failure.script}\n` +
          `  ${failure.message}\n` +
          `  artifact: ${artifact}\n` +
          `  replay: ${replayLine(failure.seed, failure.script, failure.generation)}\n`,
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

  return {
    counts,
    oracle,
    coverage,
    failures,
    draws,
    games: count,
    elapsedMs: Date.now() - started,
  };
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
        "--_offset",
        String(offset),
        "--script",
        options.script,
        "--workers",
        "1",
        "--generation",
        options.generation,
        options.collect ? "--collect-failures" : "--fail-fast",
        ...(options.wrongExpected ? ["--wrong-expected", options.wrongExpected] : []),
        "--_worker",
      ],
      // A real child has an IPC channel; direct public CLI invocations do not.
      { stdio: ["ignore", "pipe", "pipe", "ipc"] },
    );

    const stdout = child.stdout;
    const stderr = child.stderr;

    if (!stdout || !stderr) {
      child.kill();
      reject(new Error("worker pipes unavailable"));

      return;
    }

    let out = "";
    let err = "";
    stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString();
    });
    stderr.on("data", (chunk: Buffer) => {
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

      // SAFETY: each worker is this script and prints its JSON-serialized ChunkResult.
      resolve(JSON.parse(line.slice("SIM_JSON ".length)) as ChunkResult);
    });
  });
}

async function main(): Promise<void> {
  let options: Options;

  try {
    options = parseArgs(
      process.argv.slice(2),
      isFunction(process.send) && process.connected === true,
    );
  } catch (error) {
    process.stderr.write(
      "simulator arguments: " + (error instanceof Error ? error.message : String(error)) + "\n",
    );
    process.exitCode = 2;

    return;
  }

  const workerMode = process.argv.includes("--_worker");
  const started = Date.now();
  const counts = emptyCounts();
  const oracle: OracleData = { checks: {}, discrepancies: [] };
  const coverage = emptyCoverage();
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
        for (const key of INVARIANT_KEYS) counts[key] += job.counts[key];
        absorbOracle(oracle, job.oracle);
        absorbCoverage(coverage, job.coverage);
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

      for (const key of INVARIANT_KEYS) counts[key] += result.counts[key];
      absorbOracle(oracle, result.oracle);
      absorbCoverage(coverage, result.coverage);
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

  if (
    options.wrongExpected &&
    (!oracle.checks[options.wrongExpected] ||
      !oracle.discrepancies.some((entry) => entry.startsWith(options.wrongExpected + " ")))
  ) {
    process.stderr.write(
      "negative control was not exercised or did not produce a discrepancy: " +
        options.wrongExpected +
        "\n",
    );
    process.exitCode = 1;
  }

  process.stdout.write(
    `\ninvariants: validateState=${counts.validateState} rejection=${counts.rejection} ` +
      `revision=${counts.revision} privacy=${counts.privacy} projection=${counts.projection} ` +
      `replay=${counts.replay} roundTrip=${counts.roundTrip} undo=${counts.undo}\n`,
  );
  process.stdout.write(
    `games=${options.games} seed=${options.seed} script=${options.script} generation=${options.generation} workers=${options.workers} ` +
      `elapsedMs=${elapsed} perGameMs=${Math.round(elapsed / options.games)}\n`,
  );
  process.stdout.write(
    `replay: node scripts/simulate.ts --games ${options.games} --seed ${options.seed} --script ${options.script} --generation ${options.generation} --workers ${options.workers}\n`,
  );
  process.stdout.write(
    `coverage: scripts=${JSON.stringify(sortedRecord(coverage.scripts))} ` +
      `roles=${Object.keys(coverage.roles).length} ` +
      `choices=${JSON.stringify(sortedRecord(coverage.choices))} ` +
      `interactions=${Object.keys(coverage.interactions).length}\n`,
  );

  const initialRolesByScript = Object.fromEntries(
    Object.entries(coverage.initialRolesByScript)
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([id, roles]) => [id, sortedRecord(roles)]),
  );

  const missingRolesByScript = Object.fromEntries(
    Object.entries(initialRolesByScript)
      .filter(([id]) => id !== "mixed")
      .map(([id, roles]) => {
        if (!isScenarioId(id)) throw new Error("unknown scenario: " + id);

        return [
          id,
          officialScript(id)
            .roles.filter((role) => role !== "lilmonsta" && !roles[role])
            .sort(),
        ];
      }),
  );

  const generationByScript = Object.fromEntries(
    Object.keys(coverage.scripts)
      .sort()
      .map((id) => [
        id,
        id === "chatastrophe" || id === "comradedemon"
          ? "curated-fabled"
          : id === "mixed" ||
              id === "alvsal" ||
              id === "catfishing" ||
              options.generation === "random"
            ? "random-legal"
            : "legacy-presets",
      ]),
  );

  process.stdout.write(
    "generation: " +
      JSON.stringify(generationByScript) +
      " ruleset=" +
      RULESET_VERSION +
      " commit=" +
      COMMIT_SHA +
      "\n",
  );
  process.stdout.write(
    "initial coverage: " +
      JSON.stringify({
        initialRolesByScript,
        missingRolesByScript,
        demonTokensByScript: sortedRecord(coverage.demonTokensByScript),
      }) +
      "\n",
  );

  if (options.coverageOut) {
    const report = {
      tool: "scripts/simulate.ts",
      commitSha: COMMIT_SHA,
      rulesetVersion: RULESET_VERSION,
      environment: {
        node: process.version,
        platform: process.platform,
        arch: process.arch,
        cpus: cpus().length,
      },
      script: options.script,
      generation: options.generation,
      generationByScript,
      games: options.games,
      seed: options.seed,
      seedRange: [options.seed, options.seed + options.games - 1],
      elapsedMs: elapsed,
      perGameMs: Math.round(elapsed / options.games),
      invariants: counts,
      oracle: {
        checked: checked,
        byRule: Object.fromEntries(checks),
        discrepancies: oracle.discrepancies,
      },
      coverage: {
        scripts: sortedRecord(coverage.scripts),
        roles: sortedRecord(coverage.roles),
        initialRolesByScript,
        missingRolesByScript,
        demonTokensByScript: sortedRecord(coverage.demonTokensByScript),
        choices: sortedRecord(coverage.choices),
        commands: sortedRecord(coverage.commands),
        interactions: sortedRecord(coverage.interactions),
      },
      draws: {
        total: draws.length,
        byReason: Object.fromEntries(
          Object.entries(
            draws.reduce<Record<string, number>>((acc, entry) => {
              increment(acc, entry.reason);

              return acc;
            }, {}),
          ).sort(([a], [b]) => a.localeCompare(b)),
        ),
      },
      failures: failures.length,
    };

    mkdirSync(dirname(options.coverageOut), { recursive: true });
    writeFileSync(options.coverageOut, JSON.stringify(report, null, 2) + "\n");
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) void main();

export { mulberry32 };
