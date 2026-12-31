import test from "node:test";
import assert from "node:assert/strict";
import { createGameStore } from "./create-game-store.ts";
import type { GameStore } from "./create-game-store.ts";
import type { StorePorts } from "../ports/index.ts";
import type { GameStorage } from "../ports/index.ts";
import { canonicalState, replay } from "../../core/engine/index.ts";
import { payloadRejection } from "../../core/commands/prepare.ts";
import { debugSnapshot } from "../../ui/partitura/debug/debug-model.ts";
import type { GameState } from "../../core/model/types.ts";
import type { CommandInput } from "../../core/commands/contracts.ts";

function memoryStorage(): GameStorage & { raw: () => string | null; writes: number } {
  let raw: string | null = null;

  return {
    get writes() {
      return writeCount;
    },
    raw: () => raw,
    read: () => (raw === null ? null : JSON.parse(raw)),
    readRaw: () => raw,
    write(text: string) {
      writeCount += 1;
      raw = text;
    },
    remove() {
      raw = null;
    },
    backup: () => null,
    watch: () => () => {},
  };
}

let writeCount = 0;
let sequence = 0;

function makeStore() {
  writeCount = 0;
  const storage = memoryStorage();

  const ports: StorePorts = {
    storage,
    clock: { now: () => new Date("2026-12-31T12:00:00.000Z") },
    ids: { next: (prefix = "cmd") => `${prefix}-${++sequence}` },
    random: { seed: () => 7 },
  };

  return { game: createGameStore(ports), storage };
}

function dispatchPrepared(game: GameStore, input: CommandInput) {
  const prepared = game.prepare(input);

  if (!prepared.ok) throw new Error(prepared.reason);

  return game.dispatch(prepared.command);
}

function candidate(state: GameState, mutate: (next: GameState) => void): GameState {
  const next = debugSnapshot(state);

  mutate(next);

  return next;
}

test("debugState requires a snapshot object and rejects unknown payload fields", () => {
  const { game } = makeStore();
  const missing = payloadRejection("debugState", {});

  const extra = payloadRejection("debugState", {
    state: debugSnapshot(game.state),
    extra: true,
  });

  assert.equal(missing?.code, "command-payload");
  assert.equal(extra?.code, "command-payload-unknown-field");
});

test("debugState persists through dispatch, replays from the journal and undoes or redoes", () => {
  const { game, storage } = makeStore();
  const before = canonicalState(game.state);

  const next = candidate(game.state, (snapshot) => {
    snapshot.phase = "day";
    snapshot.day.number = 2;
    snapshot.day.open = true;
    snapshot.day.ended = false;
    snapshot.players["1"].name = "Debug Chair";
    snapshot.players["1"].claimed = true;
  });

  const result = dispatchPrepared(game, { type: "debugState", payload: { state: next } });

  assert.equal(result.status, "allowed");
  assert.equal(result.status === "allowed" ? result.persisted : false, true);
  assert.equal(game.state.phase, "day");
  assert.equal(game.state.day.number, 2);
  assert.equal(game.state.players["1"].name, "Debug Chair");
  assert.equal(game.state.players["1"].claimed, true);
  assert.equal(game.state.journal.entries.at(-1)?.type, "debugState");
  assert.notEqual(storage.raw(), null);
  assert.equal(JSON.parse(storage.raw() ?? "{}").phase, "day");

  const replayed = replay(game.state.journal);

  assert.equal(replayed.ok, true, replayed.ok ? "" : replayed.error);
  assert.deepEqual(
    replayed.ok ? canonicalState(replayed.state) : null,
    canonicalState(game.state),
    "the debug command's snapshot replays deterministically",
  );

  const undone = game.undo();

  assert.equal(undone.ok, true);
  assert.deepEqual(canonicalState(game.state), before, "undo restores the pre-debug state");

  const redone = game.redo();

  assert.equal(redone.ok, true);
  assert.equal(game.state.phase, "day");
  assert.equal(game.state.players["1"].name, "Debug Chair");
});

test("debugState rejects an invalid snapshot without saving, journaling or changing state", () => {
  const { game, storage } = makeStore();
  const before = canonicalState(game.state);
  const rawBefore = storage.raw();
  const writesBefore = storage.writes;
  const entriesBefore = game.state.journal.entries.length;

  const invalid = candidate(game.state, (snapshot) => {
    snapshot.v = 3;
    snapshot.players["1"].roleId = "not-a-role";
  });

  const result = dispatchPrepared(game, { type: "debugState", payload: { state: invalid } });

  assert.equal(result.status, "rejected");
  assert.equal(result.status === "rejected" ? result.errorCode : "", "debug-state-invalid");
  assert.deepEqual(canonicalState(game.state), before, "invalid snapshots never reach the state");
  assert.equal(storage.raw(), rawBefore, "invalid snapshots never write storage");
  assert.equal(storage.writes, writesBefore);
  assert.equal(game.state.journal.entries.length, entriesBefore);
});

test("debugState rejects duplicate living roles and keeps the prior state", () => {
  const { game } = makeStore();

  const prepared = game.prepare({
    type: "debugState",
    payload: {
      state: candidate(game.state, (snapshot) => {
        snapshot.players["1"].roleId = "chef";
        snapshot.players["2"].roleId = "chef";
      }),
    },
  });

  assert.equal(prepared.ok, true);

  if (!prepared.ok) return;
  const result = game.dispatch(prepared.command);

  assert.equal(result.status, "rejected");
  assert.equal(result.status === "rejected" ? result.errorCode : "", "debug-state-invalid");
  assert.equal(game.state.players["1"].roleId, null);
  assert.equal(game.state.players["2"].roleId, null);
});

test("debugState is idempotent by command id and content, and keeps normal lifecycle rules", () => {
  const { game } = makeStore();

  const snapshot = candidate(game.state, (next) => {
    next.phase = "over";
    next.winner = { team: "evil", reason: "debug victory" };
  });

  const prepared = game.prepare({
    type: "debugState",
    payload: { state: snapshot },
    id: "debug-repeat",
  });

  assert.equal(prepared.ok, true);

  if (!prepared.ok) return;
  const first = game.dispatch(prepared.command);
  const writesAfterFirst = game.getSnapshot().gameRevision;
  const second = game.dispatch(prepared.command);

  assert.equal(first.status, "allowed");
  assert.equal(second.status, "allowed");
  assert.equal(second.status === "allowed" ? second.idempotent : false, true);
  assert.equal(game.getSnapshot().gameRevision, writesAfterFirst, "a repeat writes nothing");

  const conflict = game.prepare({
    type: "debugState",
    payload: {
      state: candidate(game.state, (next) => {
        next.winner = { team: "good", reason: "changed" };
      }),
    },
    id: "debug-repeat",
  });

  assert.equal(conflict.ok, true);

  if (!conflict.ok) return;
  const rejected = game.dispatch(conflict.command);

  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.status === "rejected" ? rejected.errorCode : "", "command-id-conflict");
  assert.equal(game.state.winner?.team, "evil");

  const overSnapshot = candidate(game.state, (next) => {
    next.phase = "over";
    next.winner = { team: "good", reason: "debug override" };
  });

  const debug = dispatchPrepared(game, { type: "debugState", payload: { state: overSnapshot } });

  assert.equal(debug.status, "allowed", "debugState stays available after game over");
  assert.equal(game.state.winner?.reason, "debug override");
  assert.equal(game.state.journal.entries.at(-1)?.type, "debugState");
});
