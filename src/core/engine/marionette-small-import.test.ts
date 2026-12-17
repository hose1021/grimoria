import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createGameStore } from "../../application/store/create-game-store.ts";
import { playerSnapshot } from "../../application/read-models/index.ts";
import type { GameStorage, StorePorts } from "../../application/ports/index.ts";
import { createGame, publicGameView } from "../model/state.ts";
import type { GameState } from "../model/types.ts";
import { applyCommand, canonicalState, currentStep, replay } from "./index.ts";
import { journalIntegrity } from "./import-integrity.ts";

const AT = "2030-01-01T00:00:00.000Z";

// Captured from the published v0.22.3 (d93923a) and v0.22.4 (8fad996)
// engines with the same AL VS AL assignment, clock and command IDs. The
// Marionette believes it is the Librarian. Neither table owes introductions.
function backup(
  seats: 5 | 6,
  release: "0223" | "0224",
  checkpoint: "start" | "chef" | "empath" | "librarian",
): { text: string; game: GameState } {
  const text = readFileSync(
    new URL(
      `./fixtures/legacy-small-marionette-${seats}-${release}-${checkpoint}-game.json`,
      import.meta.url,
    ),
    "utf8",
  );
  return { text, game: JSON.parse(text).game };
}

function memoryStore() {
  let text: string | null = null;
  let next = 0;
  const storage: GameStorage = {
    read: () => (text !== null ? JSON.parse(text) : null),
    readRaw: () => text,
    write: (value) => {
      text = value;
    },
    remove: () => {
      text = null;
    },
    backup: () => null,
    watch: () => () => {},
  };
  const ports: StorePorts = {
    storage,
    clock: { now: () => new Date(AT) },
    ids: { next: (prefix = "cmd") => `${prefix}-small-${++next}` },
    random: { seed: () => 12345 },
  };
  return { game: createGameStore(ports), storage, reload: () => createGameStore(ports) };
}

test("an unplayed small Marionette save restores only the Librarian wake and can continue to the Chef (CAR-MARIONETTE-01, SYS-PRIVACY-01)", () => {
  for (const seats of [5, 6] as const) {
    const old = backup(seats, "0223", "start");
    const modern = backup(seats, "0224", "start");
    assert.deepEqual(old.game.journal, modern.game.journal);
    assert.notDeepEqual(canonicalState(old.game), canonicalState(modern.game));
    assert.equal(currentStep(old.game)?.roleId, "chef");
    assert.equal(currentStep(modern.game)?.roleId, "librarian");
    const example = backup(seats, "0224", "librarian").game.journal.entries.at(-1);
    assert.equal(example?.type, "completeNightStep");
    const key = example?.payload?.key;
    const given = example?.payload?.given;
    assert.ok(typeof key === "string");
    assert.ok(
      given &&
        typeof given === "object" &&
        "kind" in given &&
        given.kind === "one-of-two" &&
        "roleId" in given &&
        typeof given.roleId === "string" &&
        "pair" in given &&
        Array.isArray(given.pair),
    );
    const librarian = { key, given: { kind: given.kind, roleId: given.roleId, pair: given.pair } };

    for (const source of [old, modern]) {
      const { game, reload } = memoryStore();
      assert.equal(journalIntegrity(source.game), null);
      assert.deepEqual(game.importGame(source.text), { ok: true }, `import at ${seats} seats`);
      const active = reload();
      assert.deepEqual(canonicalState(active.state), canonicalState(modern.game));
      const viaCommand = createGame(seats);
      assert.equal(
        applyCommand(viaCommand, {
          type: "importGame",
          id: "small-marionette-import",
          payload: { text: source.text },
          at: AT,
        }).status,
        "allowed",
      );
      assert.deepEqual(canonicalState(viaCommand), canonicalState(modern.game));

      const nightQueue = active.state.night.queue;
      assert.equal(
        nightQueue.some((step) => step.system === "minioninfo" || step.system === "demoninfo"),
        false,
      );
      assert.equal(currentStep(active.state)?.roleId, "librarian");
      assert.equal(currentStep(active.state)?.given, null, "do not choose what to tell the player");
      assert.deepEqual(active.state.log, source.game.log, "no past displays are added or changed");
      assert.deepEqual(publicGameView(active.state), publicGameView(source.game));
      for (let seat = 0; seat < seats; seat++) {
        assert.deepEqual(playerSnapshot(active.state, seat), playerSnapshot(source.game, seat));
        assert.doesNotMatch(JSON.stringify(playerSnapshot(active.state, seat)), /marionette/);
      }
      assert.equal(playerSnapshot(active.state, 0)?.shownRoleId, "librarian");

      const prefix = source.game.journal.entries.map((entry) => ({ ...entry, undoable: false }));
      assert.deepEqual(active.state.journal.entries, prefix);
      assert.equal(active.canUndo(), false);
      const prepared = active.prepare({
        type: "completeNightStep",
        payload: librarian,
      });
      assert.ok(prepared.ok);
      assert.equal(active.dispatch(prepared.command).status, "allowed");
      assert.equal(currentStep(active.state)?.roleId, "chef");
      assert.ok(active.undo().ok);
      assert.equal(currentStep(active.state)?.roleId, "librarian");
      assert.ok(active.redo().ok);
      assert.equal(currentStep(active.state)?.roleId, "chef");
      const continued = reload();
      assert.deepEqual(continued.state.journal.entries.slice(0, prefix.length), prefix);
      const reproduced = replay(continued.state.journal);
      assert.ok(reproduced.ok);
      assert.deepEqual(canonicalState(reproduced.state), canonicalState(continued.state));
      const again = memoryStore().game;
      const exported = active.exportGame();
      assert.equal(JSON.parse(exported).version, 4);
      assert.deepEqual(again.importGame(exported), { ok: true });
      assert.deepEqual(canonicalState(again.state), canonicalState(continued.state));
    }
  }
});

test("small Marionette saves after the Chef or Empath are not rewritten as an unplayed night", () => {
  for (const seats of [5, 6] as const) {
    for (const checkpoint of ["chef", "empath"] as const) {
      const source = backup(seats, "0223", checkpoint);
      const { game, storage } = memoryStore();
      assert.ok(game.reset(seats).ok);
      const before = game.getSnapshot();
      const disk = storage.readRaw();
      assert.ok(disk);
      assert.equal(game.importGame(source.text).ok, false, `${seats}: after the ${checkpoint}`);
      assert.equal(game.getSnapshot(), before);
      assert.equal(storage.readRaw(), disk);
      const direct = createGame(seats);
      const untouched = JSON.stringify(direct);
      const result = applyCommand(direct, {
        type: "importGame",
        id: "small-marionette-late",
        payload: { text: source.text },
        at: AT,
      });
      assert.equal(result.status, "rejected");
      assert.equal(JSON.stringify(direct), untouched);
    }
  }
});

test("a damaged small Marionette backup cannot use the pending-wake exception", () => {
  for (const seats of [5, 6] as const) {
    for (const damage of ["queue", "fingerprint"] as const) {
      const source = backup(seats, "0223", "start").game;
      if (damage === "queue") source.night.queue.pop();
      if (damage === "fingerprint") source.journal.entries[0]!.fingerprint = "not-the-original";
      const { game, storage } = memoryStore();
      const before = game.getSnapshot();
      assert.equal(game.importGame(JSON.stringify(source)).ok, false);
      assert.equal(game.getSnapshot(), before);
      assert.equal(storage.readRaw(), null);
    }
  }
});
