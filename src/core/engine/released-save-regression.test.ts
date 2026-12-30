import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createGameStore } from "../../application/store/create-game-store.ts";
import type { GameStorage, StorePorts } from "../../application/ports/index.ts";
import { canonicalState } from "./command-state.ts";
import { applyCommand, RULESET_VERSION } from "./commands.ts";
import { replay } from "./replay.ts";
import {
  createGame,
  exportGame as exportSavedGame,
  importGame as parseImport,
} from "../model/state.ts";
import { ALL_ROLES } from "../model/rules.ts";
import type { GameState } from "../model/types.ts";

const KEY = "pg.game.v4";

// The v0.14.0 engine repaired the Evil Twin pair after reading a save and wrote
// the repaired pair on top of a journal base that still names the old pair.
// This is the exact shape it produced: top pair (1, 6), base pair (1, 2).
const FIXTURE = fileURLToPath(
  new URL("../../../fixtures/regression/v0.14.0-evil-twin-repair-save.json", import.meta.url),
);

const TEXT = readFileSync(FIXTURE, "utf8");

// The committed fixture is a recorded v0.14.0 save, not arbitrary input.
// SAFETY: FIXTURE is the committed v0.14.0 save; its JSON carries the recorded GameState under `game`.
const { game: GAME } = JSON.parse(TEXT) as { game: GameState };

type TwinPairState = {
  setup: { evilTwinGoodPlayerId: string | null; evilTwinPlayerId: string | null };
};

function pairOf(state: TwinPairState): [string | null, string | null] {
  return [state.setup.evilTwinGoodPlayerId, state.setup.evilTwinPlayerId];
}

interface MemoryStorage extends GameStorage {
  values: Map<string, string>;
  writes: number;
  backupText: string | null;
}

function memoryStorage(initial: string | null = null): MemoryStorage {
  const values = new Map<string, string>();

  if (initial !== null) values.set(KEY, initial);

  const storage: MemoryStorage = {
    values,
    writes: 0,
    backupText: null,
    read: () => (values.has(KEY) ? JSON.parse(values.get(KEY)!) : null),
    readRaw: () => values.get(KEY) ?? null,
    write(value: string) {
      storage.writes += 1;
      values.set(KEY, value);
    },
    remove: () => void values.delete(KEY),
    backup(text: string) {
      storage.backupText = text;

      return "pg.game.broken.1";
    },
    readFallback: () => null,
    readFallbacks: () => [],
    watch: () => () => {},
  };

  return storage;
}

let sequence = 0;

function storePorts(storage: GameStorage): StorePorts {
  return {
    storage,
    clock: { now: () => new Date("2026-12-04T12:00:00.000Z") },
    ids: { next: (prefix = "cmd") => `${prefix}-${++sequence}` },
    random: { seed: () => 12345 },
  };
}

function importCommand(text: string, id: string) {
  return applyCommand(createGame(8), { id, type: "importGame", payload: { text } });
}

type LegacyScriptCase = "manual-only" | "custom-id";

// A valid v4 save whose script was written by the older engine: the legacy
// marker sits in both the top-level state and the non-empty journal base.
function legacyJournalSave(kind: LegacyScriptCase): string {
  const state = createGame(7);
  state.script =
    kind === "manual-only"
      ? {
          id: "custom-tb-legacy",
          name: "Custom TB legacy",
          edition: "custom",
          source: "manual",
          author: "",
          roles: ALL_ROLES.slice(),
          manualOnly: false,
        }
      : {
          id: "custom-draft",
          name: "Old draft",
          edition: "custom",
          source: "manual",
          author: "",
          roles: [],
        };
  state.scriptId = state.script.id;

  const applied = applyCommand(state, {
    id: "legacy-order",
    type: "setOrder",
    payload: { order: state.order.slice().reverse() },
  });

  assert.equal(applied.status, "allowed", JSON.stringify(applied));

  for (const target of [state, state.journal.base!]) {
    if (kind === "manual-only") target.script.manualOnly = true;
    else {
      target.script.id = "custom";
      target.scriptId = "custom";
    }
  }

  return JSON.stringify(state);
}

test("legacy script state in the journal base survives import, replay, undo and export", () => {
  for (const kind of ["manual-only", "custom-id"] as const) {
    const text = legacyJournalSave(kind);
    const imported = parseImport(text);
    assert.equal(imported.ok, true, imported.ok ? "" : imported.error);

    if (!imported.ok) continue;
    const state = imported.state;
    const base = state.journal.base!;

    if (kind === "manual-only") {
      assert.equal(state.script.manualOnly, false);
      assert.equal(base.script.manualOnly, false);
    } else {
      assert.equal(state.script.id, "custom-draft");
      assert.equal(state.scriptId, "custom-draft");
      assert.equal(base.script.id, "custom-draft");
      assert.equal(base.scriptId, "custom-draft");
    }

    assert.equal(state.journal.entries.length, 1, "journal entry survives");

    const replayed = replay(state.journal);
    assert.equal(replayed.ok, true, replayed.ok ? "" : replayed.error);

    if (replayed.ok) assert.deepEqual(canonicalState(replayed.state), canonicalState(state));

    const undone = replay({ base: state.journal.base, entries: [] });
    assert.equal(undone.ok, true, undone.ok ? "" : undone.error);

    if (undone.ok) assert.deepEqual(undone.state.order, createGame(7).order);

    const reimported = parseImport(exportSavedGame(state));
    assert.equal(reimported.ok, true, reimported.ok ? "" : reimported.error);

    if (reimported.ok)
      assert.deepEqual(canonicalState(reimported.state), canonicalState(state), "idempotent");
    assert.equal(importCommand(text, `legacy-base-${kind}`).status, "allowed");
  }
});

test("legacy script journal-base saves load into the store without replacement", () => {
  for (const kind of ["manual-only", "custom-id"] as const) {
    const text = legacyJournalSave(kind);
    const storage = memoryStorage(text);
    const game = createGameStore(storePorts(storage));
    assert.equal(game.loadStatus.ok, true, game.loadStatus.error ?? "");
    assert.equal(game.loadStatus.backupKey, null);
    assert.equal(game.loadStatus.migrated, false);
    assert.equal(game.state.journal.entries.length, 1, "history entries survive");
    assert.equal(game.canUndo(), true, game.undoBlockedReason() ?? "");

    assert.equal(game.undo().ok, true);
    assert.deepEqual(game.state.order, createGame(7).order);
    assert.equal(game.redo().ok, true);
    assert.deepEqual(game.state.order, createGame(7).order.slice().reverse());

    const exported = game.exportGame();
    const imported = createGameStore(storePorts(memoryStorage()));
    const result = imported.importGame(exported);
    assert.equal(result.ok, true, result.ok ? "" : result.error);

    // SAFETY: the store just wrote its exported v4 save to this storage entry.
    const disk = JSON.parse(storage.readRaw()!) as GameState;
    assert.equal(parseImport(JSON.stringify(disk)).ok, true, "written save reimports");
  }
});

test("a legacy script journal save with a corrupt base still backs up and recovers", () => {
  for (const kind of ["manual-only", "custom-id"] as const) {
    // SAFETY: legacyJournalSave serializes a v4 GameState built in this test.
    const corrupted = JSON.parse(legacyJournalSave(kind)) as GameState;
    // SAFETY: the test deliberately writes an invalid journal base (players: null) for corrupt-save recovery.
    corrupted.journal.base = { ...corrupted.journal.base!, players: null } as never;
    const raw = JSON.stringify(corrupted);
    const storage = memoryStorage(raw);
    const game = createGameStore(storePorts(storage));
    assert.equal(game.loadStatus.ok, false);
    assert.equal(storage.backupText, raw);
    assert.match(game.loadStatus.error ?? "", /pg\.game\.broken\.1/);
    assert.equal(game.state.order.length, 8, "a fresh 8-player setup replaces the corrupt save");
  }
});

test("the v0.14.0 repaired-pair save stores the repaired pair over the old journal base", () => {
  assert.deepEqual(pairOf(GAME), ["1", "6"]);
  assert.deepEqual(pairOf(GAME.journal.base!), ["1", "2"]);
  const replayed = replay(GAME.journal);
  assert.equal(replayed.ok, true, replayed.ok ? "" : replayed.error);

  if (replayed.ok) {
    assert.notDeepEqual(
      canonicalState(replayed.state),
      canonicalState(GAME),
      "the stored journal does not reproduce the repaired state",
    );
  }
});

test("the engine command imports the v0.14.0 repaired-pair save", () => {
  const outcome = importCommand(TEXT, "v014-repair-import");
  assert.equal(outcome.status, "allowed", JSON.stringify(outcome));
});

test("the core parser accepts the v0.14.0 repaired-pair save", () => {
  const imported = parseImport(TEXT);
  assert.equal(imported.ok, true, imported.ok ? "" : imported.error);
});

test("the store imports the v0.14.0 repaired-pair save", () => {
  const storage = memoryStorage();
  const game = createGameStore(storePorts(storage));
  const result = game.importGame(TEXT);
  assert.equal(result.ok, true, result.ok ? "" : result.error);
});

test("the imported journal replays to the repaired state", () => {
  const imported = parseImport(TEXT);

  if (!imported.ok) assert.fail(imported.error);
  assert.deepEqual(pairOf(imported.state), ["1", "6"]);
  assert.deepEqual(pairOf(imported.state.journal.base!), ["1", "6"]);
  const replayed = replay(imported.state.journal);
  assert.equal(replayed.ok, true, replayed.ok ? "" : replayed.error);

  if (replayed.ok) assert.deepEqual(canonicalState(replayed.state), canonicalState(imported.state));
});

test("a save written after the repair imports again", () => {
  const imported = parseImport(TEXT);

  if (!imported.ok) assert.fail(imported.error);
  const outcome = importCommand(exportSavedGame(imported.state), "v014-repair-reimport");
  assert.equal(outcome.status, "allowed", JSON.stringify(outcome));
});

test("loading the released save repairs the base before the next write", () => {
  const storage = memoryStorage(TEXT);
  const game = createGameStore(storePorts(storage));
  assert.deepEqual(pairOf(game.getSnapshot().state), ["1", "6"]);
  assert.deepEqual(pairOf(game.getSnapshot().state.journal.base!), ["1", "6"]);

  const prepared = game.prepare({ type: "setNotes", payload: { notes: "after load" } });

  if (!prepared.ok) assert.fail(prepared.reason);
  assert.equal(game.dispatch(prepared.command).status, "allowed");

  // SAFETY: the store just persisted the repaired v4 game to this storage entry.
  const disk = JSON.parse(storage.readRaw()!) as GameState;
  assert.deepEqual(pairOf(disk), ["1", "6"]);
  assert.deepEqual(pairOf(disk.journal.base!), ["1", "6"]);
  assert.equal(importCommand(JSON.stringify(disk), "v014-repair-disk").status, "allowed");
});

test("an imported repair keeps journal entries and the undo baseline", () => {
  // SAFETY: TEXT is the committed v0.14.0 save fixture with its GameState under `game`.
  const raw = JSON.parse(TEXT) as { game: GameState };

  const applied = applyCommand(raw.game, {
    id: "after-repair",
    type: "setNotes",
    payload: { notes: "kept" },
  });

  assert.equal(applied.status, "allowed", JSON.stringify(applied));
  assert.equal(raw.game.journal.entries.length, 1);

  const outcome = importCommand(JSON.stringify(raw), "v014-repair-with-entry");
  assert.equal(outcome.status, "allowed", JSON.stringify(outcome));

  const imported = parseImport(JSON.stringify(raw));

  if (!imported.ok) assert.fail(imported.error);
  assert.equal(imported.state.journal.entries.length, 1, "history entries survive");
  assert.equal(imported.state.notes, "kept");
  assert.deepEqual(pairOf(imported.state.journal.base!), ["1", "6"]);

  const undo = replay({ base: imported.state.journal.base, entries: [] });
  assert.equal(undo.ok, true, undo.ok ? "" : undo.error);

  if (undo.ok) assert.deepEqual(pairOf(undo.state), ["1", "6"]);

  const redo = replay(imported.state.journal);
  assert.equal(redo.ok, true, redo.ok ? "" : redo.error);

  if (redo.ok) assert.deepEqual(canonicalState(redo.state), canonicalState(imported.state));
});

test("a tampered save stays rejected at both explicit entry points", () => {
  // SAFETY: TEXT is the committed v0.14.0 save fixture; the test only edits game.notes.
  const tampered = JSON.parse(TEXT) as { game: { notes: string } };
  tampered.game.notes = "tampered";
  const text = JSON.stringify(tampered);

  const outcome = importCommand(text, "v014-tampered");
  assert.equal(outcome.status, "rejected", JSON.stringify(outcome));

  const storage = memoryStorage();
  const game = createGameStore(storePorts(storage));
  const result = game.importGame(text);
  assert.equal(result.ok, false);
  assert.equal(storage.writes, 0);
});

test("a journal with entries and no base stays rejected at both explicit entry points", () => {
  // SAFETY: TEXT is the committed v0.14.0 save fixture with its GameState under `game`.
  const raw = JSON.parse(TEXT) as { game: GameState };

  const applied = applyCommand(raw.game, {
    id: "no-base-entry",
    type: "setNotes",
    payload: { notes: "kept" },
  });

  assert.equal(applied.status, "allowed", JSON.stringify(applied));
  raw.game.journal.base = null;
  const text = JSON.stringify(raw);

  const outcome = importCommand(text, "v014-no-base");
  assert.equal(outcome.status, "rejected", JSON.stringify(outcome));

  const storage = memoryStorage();
  const game = createGameStore(storePorts(storage));
  const result = game.importGame(text);
  assert.equal(result.ok, false);
  assert.equal(storage.writes, 0);
});

// Captured from the release tags using a synthetic five-seat table. v0.21.0
// (64a45432) stored targets only; v1.0.0 (1b569ec1) resolved all three choices
// even when the Demon was poisoned. Neither snapshot is rewritten on import.
function replayAlHadikhiaSave(file: string, entries: number) {
  const text = readFileSync(
    new URL("../../../fixtures/regression/" + file, import.meta.url),
    "utf8",
  );

  // SAFETY: the captured release fixture stores its GameState under `game`.
  const parsed = JSON.parse(text) as { game: GameState };
  const saved = parsed.game;
  const storage = memoryStorage();
  const game = createGameStore(storePorts(storage));
  const result = game.importGame(text);

  if (!result.ok) assert.fail(result.error);
  // A file import deliberately starts a new undo baseline. Loading the
  // original stored game separately must preserve the complete history.
  const restored = createGameStore(storePorts(storage));
  assert.deepEqual(canonicalState(restored.state), canonicalState(saved));
  const reloaded = createGameStore(storePorts(memoryStorage(JSON.stringify(saved))));
  assert.equal(reloaded.loadStatus.ok, true);
  assert.equal(reloaded.state.journal.entries.length, entries);
  assert.deepEqual(canonicalState(reloaded.state), canonicalState(saved));
  assert.equal(reloaded.undo().ok, true);
  assert.equal(reloaded.state.journal.entries.length, entries - 1);
  assert.equal(reloaded.redo().ok, true);
  assert.deepEqual(canonicalState(reloaded.state), canonicalState(saved));
  assert.deepEqual(reloaded.state.journal.entries, saved.journal.entries);

  return reloaded;
}

function chooseAlHadikhia(
  game: ReturnType<typeof createGameStore>,
  payload: { key: string; targetIds: string[]; liveChoices?: Record<string, boolean> },
) {
  const prepared = game.prepare({ type: "completeNightStep", payload });

  if (!prepared.ok) assert.fail(prepared.reason);

  return game.dispatch(prepared.command).status;
}

test("v0.21.0 Al-Hadikhia: target-only step imports, reloads and replays without invented choices", () => {
  const game = replayAlHadikhiaSave("v0.21.0-alhadikhia-targets.json", 8);
  const step = game.state.night.queue.find((candidate) => candidate.roleId === "alhadikhia");
  assert.ok(step?.done);
  assert.deepEqual(step.targetIds, ["2", "3", "4"]);
  assert.equal(step.liveChoices, undefined);
  assert.deepEqual(game.state.deaths, []);
  assert.equal(game.undo().ok, true);
  const targetIds = ["2", "3", "4"];
  const payload = { key: step.key, targetIds };
  const previous = canonicalState(game.state);
  assert.equal(chooseAlHadikhia(game, payload), "rejected", "new steps still require choices");
  assert.deepEqual(canonicalState(game.state), previous);
  assert.equal(
    chooseAlHadikhia(game, {
      ...payload,
      liveChoices: { "2": false, "3": true, "4": true },
    }),
    "allowed",
  );
  assert.equal(game.state.players["2"]!.alive, false);
  const continued = createGameStore(storePorts(memoryStorage()));
  assert.equal(continued.importGame(game.exportGame()).ok, true);
  assert.deepEqual(canonicalState(continued.state), canonicalState(game.state));
});

test("v1.0.0 Al-Hadikhia: recorded poisoned deaths stay in the old journal", () => {
  const game = replayAlHadikhiaSave("v1.0.0-alhadikhia-poisoned.json", 9);
  assert.deepEqual(
    game.state.deaths.map((d) => d.playerId),
    ["2", "3", "5"],
  );
  assert.equal(game.undo().ok, true);
  const step = game.state.night.queue.find((candidate) => candidate.roleId === "alhadikhia");
  assert.ok(step);

  const result = chooseAlHadikhia(game, {
    key: step.key,
    targetIds: ["2", "3", "5"],
    liveChoices: { "2": true, "3": true, "5": true },
  });

  assert.equal(result, "allowed");
  assert.deepEqual(game.state.deaths, [], "a fresh command does not repeat the old bug");
});

// Exported by v0.22.2 (ca6b62f), before #800 restricted the offered tokens to
// the script. Clockmaker is the target's real character; Imp is off-script.
const DREAMER_TEXT = readFileSync(
  new URL("../../../fixtures/regression/v0.22.2-dreamer-imp.json", import.meta.url),
  "utf8",
);

function dreamerGame(): GameState {
  const parsed = parseImport(DREAMER_TEXT);

  if (!parsed.ok) assert.fail(parsed.error);

  return parsed.state;
}

test("a v0.22.2 Dreamer answer imports, reloads and replays without losing the recorded pair", () => {
  const original = dreamerGame();
  const played = original.journal.entries.at(-1)!;
  assert.equal(played.rulesetVersion, "tb-bmr-snv-2026-12-15");
  assert.equal(original.script.roles.includes("imp"), false);
  const replayed = replay(original.journal);

  if (!replayed.ok) assert.fail(replayed.error);
  assert.deepEqual(canonicalState(replayed.state), canonicalState(original));
  assert.deepEqual(replayed.state.journal.entries, original.journal.entries);
  assert.deepEqual(replayed.state.night.queue.find((step) => step.roleId === "dreamer")?.given, {
    kind: "role-pair",
    pair: ["clockmaker", "imp"],
  });

  const storage = memoryStorage();
  const game = createGameStore(storePorts(storage));
  const result = game.importGame(DREAMER_TEXT);

  if (!result.ok) assert.fail(result.error);
  // Explicit import keeps the verified old commands as a read-only prefix.
  const prefix = original.journal.entries.map((entry) => ({ ...entry, undoable: false }));
  assert.deepEqual(game.state.journal.entries, prefix);
  assert.equal(game.canUndo(), false);
  assert.deepEqual(canonicalState(game.state), canonicalState(original));

  const endNight = game.prepare({ type: "endNight", payload: {} });

  if (!endNight.ok) assert.fail(endNight.reason);
  assert.equal(game.dispatch(endNight.command).status, "allowed");
  assert.equal(game.state.phase, "day");
  assert.equal(game.undo().ok, true);
  assert.equal(game.canUndo(), false);
  assert.deepEqual(game.state.journal.entries, prefix);
  assert.deepEqual(canonicalState(game.state), canonicalState(original));
  assert.equal(game.redo().ok, true);

  const reloaded = createGameStore(storePorts(storage));
  assert.deepEqual(canonicalState(reloaded.state), canonicalState(game.state));
  assert.deepEqual(reloaded.state.journal.entries.slice(0, prefix.length), prefix);
  assert.equal(reloaded.undo().ok, true);
  assert.equal(reloaded.canUndo(), false);
  assert.deepEqual(canonicalState(reloaded.state), canonicalState(original));
  assert.equal(importCommand(reloaded.exportGame(), "reimport-dreamer").status, "allowed");
});

test("undoing the v0.22.2 Dreamer answer keeps redo but never offers a fresh off-script answer", () => {
  const original = dreamerGame();
  const storage = memoryStorage(JSON.stringify(original));
  const game = createGameStore(storePorts(storage));
  assert.equal(game.loadStatus.ok, true, game.loadStatus.error ?? "");
  assert.equal(game.canUndo(), true, game.undoBlockedReason() ?? "");
  assert.equal(game.undo().ok, true);
  assert.equal(game.state.journal.entries.length, 3);
  const before = canonicalState(game.state);
  const played = original.journal.entries.at(-1)!;

  for (const version of [{}, { rulesetVersion: played.rulesetVersion }]) {
    const attempt = applyCommand(game.state, {
      id: "fresh-dreamer",
      type: "completeNightStep",
      payload: {
        key: "n1-7-dreamer-2",
        targetIds: ["3"],
        given: { kind: "role-pair", pair: ["clockmaker", "imp"] },
      },
      ...version,
    });

    assert.equal(attempt.status, "requires-storyteller-choice");
    assert.deepEqual(canonicalState(game.state), before);
  }

  assert.equal(game.redo().ok, true);
  assert.deepEqual(canonicalState(game.state), canonicalState(original));
  assert.deepEqual(game.state.journal.entries, original.journal.entries);
});

test("the Dreamer replay exception rejects current, untrue and inconsistent answers", () => {
  const modern = dreamerGame();
  modern.journal.entries.at(-1)!.rulesetVersion = RULESET_VERSION;
  const replayed = replay(modern.journal);
  assert.equal(replayed.ok, false);

  if (!replayed.ok) assert.equal(replayed.entryId, "carousel-4");

  const wrong = dreamerGame();
  wrong.journal.entries.at(-1)!.payload!.given = { kind: "role-pair", pair: ["artist", "imp"] };
  const untrue = replay(wrong.journal);
  assert.equal(untrue.ok, false);

  if (!untrue.ok) assert.equal(untrue.entryId, "carousel-4");

  const malformed = dreamerGame();
  malformed.journal.entries.at(-1)!.payload!.given = {
    kind: "role-pair",
    pair: [["clockmaker"], ["imp"]],
  };
  assert.equal(replay(malformed.journal).ok, false, "nested arrays are not recorded role ids");

  const tampered = dreamerGame();
  tampered.notes = "not in the original journal";
  const storage = memoryStorage();
  const game = createGameStore(storePorts(storage));
  assert.equal(game.importGame(JSON.stringify(tampered)).ok, false);
  assert.equal(storage.writes, 0);
});

test("old Dreamer entries keep the two Spy registration pools that shared a ruleset id", () => {
  const { journal } = dreamerGame();
  const answer = journal.entries.pop()!;
  const prefix = replay(journal);

  if (!prefix.ok) assert.fail(prefix.error);
  const base = prefix.state;
  base.script.roles.push("spy");
  base.players["4"].roleId = "spy";
  base.players["4"].team = "evil";

  const played = (pair: string[]) =>
    replay({
      base,
      entries: [
        {
          ...answer,
          payload: { ...answer.payload, targetIds: ["4"], given: { kind: "role-pair", pair } },
        },
      ],
    });

  // Before #800 the Spy could register as a Trouble Brewing character.
  assert.equal(played(["chef", "imp"]).ok, true);
  // Later that same ruleset allowed on-script registrations outside Trouble Brewing.
  assert.equal(played(["clockmaker", "nodashii"]).ok, true);
  // Neither version let the host combine a newer registration with an old off-script token.
  assert.equal(played(["clockmaker", "imp"]).ok, false);
});
