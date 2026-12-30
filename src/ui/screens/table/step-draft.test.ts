import test from "node:test";
import assert from "node:assert/strict";
import { createGame } from "../../../core/model/state.ts";
import { createGameStore } from "../../../application/store/create-game-store.ts";
import type { StorePorts } from "../../../application/ports/index.ts";
import type { GameState } from "../../../core/model/types.ts";
import {
  STEP_DRAFT_KEY,
  readStepDraft,
  restoredMap,
  stepDraftKeyFor,
  writeStepDraft,
} from "./step-draft.ts";
import type { StepDraft } from "./step-draft.ts";

const KEY = "pg.game.v4";

interface MemoryStorage {
  writes: number;
  read(): ExternalValue | null;
  readRaw(): string | null;
  write(text: string): void;
  remove(): void;
  backup(text: string): string | null;
  watch(listener: () => void): () => void;
}

interface MemoryPreferences {
  values: Map<string, string>;
  read(key: string): string | null;
  write(key: string, value: string | null): void;
  get(key: string): string | null;
  set(key: string, value: string): void;
}

function memoryStorage(initial: string | null): MemoryStorage {
  const values = new Map<string, string>();

  if (initial !== null) values.set(KEY, initial);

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
    backup: () => null,
    watch: () => () => {},
  };
}

function memoryPreferences(): MemoryPreferences {
  const values = new Map<string, string>();

  return {
    values,
    read: (key) => values.get(key) ?? null,
    write: (key, value) => {
      if (value === null) values.delete(key);
      else values.set(key, value);
    },
    get: (key) => values.get(key) ?? null,
    set: (key, value) => values.set(key, value),
  };
}

function ports(storage: MemoryStorage, preferences: MemoryPreferences): StorePorts {
  return {
    storage,
    preferences,
    clock: { now: () => new Date("2026-11-11T12:00:00.000Z") },
    ids: { next: (prefix = "cmd") => `${prefix}-${Math.random()}` },
    random: { seed: () => 12345 },
  };
}

function midNightGame(): GameState {
  const game = createGame(7);
  game.phase = "night";
  game.night = {
    number: 1,
    queue: [
      {
        key: "poison-step",
        kind: "role",
        roleId: "poisoner",
        actorId: "1",
        targetMode: "one-other",
        targetIds: [],
        done: false,
      },
    ],
    currentIndex: 0,
    demonChanged: false,
  };

  return game;
}

function draft(key: string, targets: string[]): StepDraft {
  return {
    key,
    targets,
    redirect: null,
    registrations: { "2": "butler" },
    given: null,
    bmrDeaths: [],
    bmrResurrect: null,
    bmrRoles: null,
    bmrDrunk: null,
    widowKnow: null,
    bmrPoison: null,
    alhadikhiaChoices: null,
  };
}

test("a reload in the middle of a night step restores the step and its chosen targets (SYS-STATE-04)", () => {
  const game = midNightGame();
  const storage = memoryStorage(JSON.stringify(game));
  const preferences = memoryPreferences();
  const first = createGameStore(ports(storage, preferences));
  const step = first.getSnapshot().state.night.queue[0];
  assert.ok(step);
  const key = `${game.createdAt}:1:${step.key}`;

  const chosen: StepDraft = {
    ...draft(key, ["3"]),
    redirect: "4",
    given: { kind: "number", value: 2, needsChoice: false },
    bmrDeaths: ["5"],
    bmrResurrect: "5",
    bmrRoles: "professor",
    bmrDrunk: "6",
  };

  writeStepDraft(preferences.write, chosen);

  const second = createGameStore(ports(storage, preferences));
  const reloaded = second.getSnapshot().state;
  assert.equal(reloaded.night.currentIndex, 0);
  assert.equal(reloaded.night.queue[0]?.key, step.key);

  assert.deepEqual(readStepDraft(preferences.read, key), chosen);
});

test("only a live night step owns a stored draft key", () => {
  const game = midNightGame();
  assert.equal(stepDraftKeyFor(game), `${game.createdAt}:1:poison-step`);

  const over = structuredClone(game);
  over.phase = "over";
  over.winner = { team: "good", reason: "demon-dead" };
  assert.equal(over.night.queue[0]?.done, false, "the queue step is still unfinished");
  assert.equal(stepDraftKeyFor(over), null, "game over ignores an unfinished queue step");

  const winnerInNight = structuredClone(game);
  winnerInNight.winner = { team: "evil", reason: "two-alive" };
  assert.equal(stepDraftKeyFor(winnerInNight), null, "a winner ends the draft even in night");

  for (const phase of ["setup", "deal", "seat", "day"] as const) {
    const other = structuredClone(game);
    other.phase = phase;
    assert.equal(stepDraftKeyFor(other), null, `a ${phase} table has no live draft`);
  }

  const done = structuredClone(game);
  done.night.queue[0]!.done = true;
  assert.equal(stepDraftKeyFor(done), null, "a finished step has no live draft");

  const skipped = structuredClone(game);
  skipped.night.queue[0]!.skipped = true;
  assert.equal(stepDraftKeyFor(skipped), null, "a skipped step has no live draft");
});

test("a wrong-typed given answer makes the draft inert", () => {
  const preferences = memoryPreferences();
  const key = "game-1:1:poison-step";

  for (const given of [
    { kind: "demon-info", bluffs: "x" },
    { kind: "one-of-two", pair: "abc" },
    { kind: "number", value: { nested: true } },
    { kind: "number", needsChoice: "yes" },
  ]) {
    preferences.write(STEP_DRAFT_KEY, JSON.stringify({ ...draft(key, ["3"]), given }));
    assert.equal(readStepDraft(preferences.read, key), null);
  }
});

test("only the values a restored draft carries seed the console maps", () => {
  const restored: StepDraft = {
    ...draft("game-1:1:poison-step", ["3"]),
    redirect: "4",
    bmrDeaths: ["5"],
  };

  assert.deepEqual([...restoredMap(restored, restored.targets)], [[restored.key, ["3"]]]);
  assert.equal(restoredMap(restored, restored.redirect).get(restored.key), "4");
  assert.deepEqual(restoredMap(restored, restored.bmrDeaths).get(restored.key), ["5"]);
  assert.equal(restoredMap(restored, null).size, 0);
  assert.equal(restoredMap(restored, draft("x", []).targets).size, 0);
  assert.equal(restoredMap(null, ["3"]).size, 0);
});

test("a draft for another step or a corrupt value is ignored", () => {
  const preferences = memoryPreferences();
  writeStepDraft(preferences.write, draft("other-game:1:poison-step", ["3"]));
  assert.equal(readStepDraft(preferences.read, "game-1:1:poison-step"), null);

  preferences.write("pg.stepDraft", "{not json");
  assert.equal(readStepDraft(preferences.read, "game-1:1:poison-step"), null);
});

test("clearing the draft leaves no record behind", () => {
  const preferences = memoryPreferences();
  writeStepDraft(preferences.write, draft("game-1:1:poison-step", ["3"]));
  assert.equal(preferences.values.has(STEP_DRAFT_KEY), true);
  writeStepDraft(preferences.write, null);
  assert.equal(
    preferences.values.has(STEP_DRAFT_KEY),
    false,
    "clearing removes the key instead of writing an empty value",
  );
  assert.equal(readStepDraft(preferences.read), null);

  const empty = memoryPreferences();
  writeStepDraft(empty.write, null);
  assert.equal(empty.values.has(STEP_DRAFT_KEY), false, "clearing an absent draft creates no key");
});
