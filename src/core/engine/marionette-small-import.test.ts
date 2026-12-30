import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createGameStore } from "../../application/store/create-game-store.ts";
import { playerSnapshot } from "../../application/read-models/index.ts";
import type { GameStorage, StorePorts } from "../../application/ports/index.ts";
import { createGame, publicGameView } from "../model/state.ts";
import { isExternalArray, isExternalRecord, isString } from "../model/external.ts";
import type { GameState } from "../model/types.ts";
import { applyCommand, canonicalState, currentStep, replay } from "./index.ts";
import { journalIntegrity } from "./import-integrity.ts";
import { hashString } from "./runtime.ts";

const AT = "2030-01-01T00:00:00.000Z";

// Captured from the published v0.22.3 (d93923a) and v0.22.4 (8fad996)
// engines with the same AL VS AL assignment, clock and command IDs. The
// Marionette believes it is the Librarian. Neither table owes introductions.
interface Backup {
  text: string;
  game: GameState;
}

function backup(
  seats: 5 | 6,
  release: "0223" | "0224",
  checkpoint: "start" | "chef" | "empath" | "librarian",
): Backup {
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
    random: { seed: hashString },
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
    assert.ok(isString(key));
    assert.ok(
      isExternalRecord(given) &&
        "kind" in given &&
        given.kind === "one-of-two" &&
        "roleId" in given &&
        isString(given.roleId) &&
        "pair" in given &&
        isExternalArray(given.pair),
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

test("played small Marionette saves retain their exact first-night queue and audit across a new move (CAR-MARIONETTE-01, SYS-PRIVACY-01)", () => {
  for (const seats of [5, 6] as const) {
    for (const checkpoint of ["chef", "empath"] as const) {
      const source = backup(seats, "0223", checkpoint);
      const { game, storage, reload } = memoryStore();
      assert.equal(journalIntegrity(source.game), null);
      assert.deepEqual(game.importGame(source.text), { ok: true });
      const expectedStep = checkpoint === "chef" ? "empath" : "dreamer";

      const prefix = source.game.journal.entries.map((entry) =>
        entry.type === "startGame"
          ? { ...entry, undoable: false, legacySmallMarionette: true }
          : { ...entry, undoable: false },
      );

      const state = game.state;
      assert.deepEqual(canonicalState(state), canonicalState(source.game));
      assert.deepEqual(state.log, source.game.log);
      assert.deepEqual(state.corrections, source.game.corrections);
      assert.deepEqual(state.applied, source.game.applied);
      assert.deepEqual(state.journal.entries, prefix);
      assert.equal(currentStep(state)?.roleId, expectedStep);
      assert.equal(
        state.night.queue.some(
          (step) =>
            step.roleId === "librarian" ||
            step.system === "minioninfo" ||
            step.system === "demoninfo",
        ),
        false,
      );
      assert.deepEqual(publicGameView(state), publicGameView(source.game));

      for (let seat = 0; seat < seats; seat++) {
        assert.deepEqual(playerSnapshot(state, seat), playerSnapshot(source.game, seat));
        assert.doesNotMatch(JSON.stringify(playerSnapshot(state, seat)), /marionette/);
      }

      assert.equal(playerSnapshot(state, 0)?.shownRoleId, "librarian");

      const direct = createGame(seats);
      assert.equal(
        applyCommand(direct, {
          type: "importGame",
          id: "small-marionette-late",
          payload: { text: source.text },
          at: AT,
        }).status,
        "allowed",
      );
      assert.deepEqual(canonicalState(direct), canonicalState(state));
      const fromDisk = reload();
      assert.equal(currentStep(fromDisk.state)?.roleId, expectedStep);
      assert.equal(fromDisk.canUndo(), false, "the proof remains a read-only prefix");
      assert.equal(journalIntegrity(fromDisk.state), null);
      const next = currentStep(fromDisk.state);
      assert.ok(next);

      const payload =
        checkpoint === "chef"
          ? { key: next.key }
          : {
              key: next.key,
              targetIds: ["3"],
              given: { kind: "role-pair", pair: ["chef", "alhadikhia"] },
            };

      const prepared = fromDisk.prepare({ type: "completeNightStep", payload });
      assert.ok(prepared.ok);
      assert.equal(fromDisk.dispatch(prepared.command).status, "allowed");
      assert.equal(
        currentStep(fromDisk.state)?.roleId ?? null,
        checkpoint === "chef" ? "dreamer" : null,
      );
      assert.ok(fromDisk.undo().ok);
      assert.equal(currentStep(fromDisk.state)?.roleId, expectedStep);
      assert.deepEqual(fromDisk.state.log, source.game.log);
      assert.deepEqual(fromDisk.state.journal.entries, prefix);
      assert.ok(fromDisk.redo().ok);
      const played = reload();
      assert.equal(journalIntegrity(played.state), null);
      assert.deepEqual(played.state.journal.entries.slice(0, prefix.length), prefix);
      assert.equal(
        played.state.night.queue.some((step) => step.roleId === "librarian"),
        false,
      );
      assert.deepEqual(memoryStore().game.importGame(played.exportGame()), { ok: true });

      if (checkpoint === "chef") {
        const dreamer = currentStep(played.state);
        assert.equal(dreamer?.roleId, "dreamer");

        const prepared = played.prepare({
          type: "completeNightStep",
          payload: {
            key: dreamer!.key,
            targetIds: ["3"],
            given: { kind: "role-pair", pair: ["chef", "alhadikhia"] },
          },
        });

        assert.ok(prepared.ok);
        assert.equal(played.dispatch(prepared.command).status, "allowed");
      }

      for (const type of ["endNight", "endDay"] as const) {
        const prepared = played.prepare({ type, payload: {} });
        assert.ok(prepared.ok);
        assert.equal(played.dispatch(prepared.command).status, "allowed");
      }

      const nextNight = reload();
      assert.equal(nextNight.state.night.number, 2);
      assert.equal(journalIntegrity(nextNight.state), null);
      assert.deepEqual(nextNight.state.journal.entries.slice(0, prefix.length), prefix);

      for (let step = 0; step < (checkpoint === "chef" ? 4 : 3); step++) {
        assert.ok(nextNight.undo().ok, "undo can cross new actions before and after reload");
      }

      assert.equal(nextNight.canUndo(), false, "not across the original proof");
      assert.equal(currentStep(nextNight.state)?.roleId, expectedStep);
      assert.deepEqual(nextNight.state.log, source.game.log);

      // A browser still storing the untouched 0.22.3 export discovers the same
      // proof without rewriting its bytes, and cannot undo the proving action.
      storage.write(JSON.stringify(source.game));
      const raw = storage.readRaw();
      const locallyRecovered = reload();
      assert.equal(currentStep(locallyRecovered.state)?.roleId, expectedStep);
      assert.equal(locallyRecovered.canUndo(), false);
      assert.equal(storage.readRaw(), raw);
    }
  }
});

test("the actual v0.22.4 backups with byte-identical journals keep the modern Librarian wake", () => {
  for (const seats of [5, 6] as const) {
    for (const checkpoint of ["chef", "empath"] as const) {
      const old = backup(seats, "0223", checkpoint);
      const modern = backup(seats, "0224", checkpoint);
      assert.equal(JSON.stringify(old.game.journal), JSON.stringify(modern.game.journal));
      assert.notDeepEqual(canonicalState(old.game), canonicalState(modern.game));
      const { game, reload } = memoryStore();
      assert.deepEqual(game.importGame(modern.text), { ok: true });
      assert.deepEqual(canonicalState(reload().state), canonicalState(modern.game));
      assert.equal(currentStep(game.state)?.roleId, "librarian");
      assert.equal(
        game.state.journal.entries.some((entry) => entry.legacySmallMarionette),
        false,
      );
      assert.deepEqual(game.state.log, modern.game.log);
    }
  }
});

test("a supplied small Marionette marker cannot bypass the historical proof on import or reload", () => {
  const original = backup(5, "0223", "chef");
  const { game } = memoryStore();
  assert.deepEqual(game.importGame(original.text), { ok: true });
  const marked: GameState = JSON.parse(game.exportGame()).game;

  for (const variant of [
    "unplayed",
    "modern",
    "wrong-starter",
    "fingerprint",
    "log",
    "corrections",
    "queue",
  ] as const) {
    const damaged =
      variant === "unplayed"
        ? backup(5, "0223", "start").game
        : variant === "modern"
          ? backup(5, "0224", "chef").game
          : structuredClone(marked);

    const start = damaged.journal.entries.find((entry) => entry.type === "startGame")!;
    start.legacySmallMarionette = true;

    if (variant === "wrong-starter") {
      delete start.legacySmallMarionette;
      damaged.journal.entries.at(-1)!.legacySmallMarionette = true;
    }

    if (variant === "fingerprint") damaged.journal.entries.at(-1)!.fingerprint = "not-the-original";

    if (variant === "log") damaged.log.at(-1)!.detail = "changed historical answer";

    if (variant === "corrections")
      damaged.corrections.push({ at: AT, reason: "unrecorded change" });

    if (variant === "queue") damaged.night.queue.pop();
    assert.notEqual(journalIntegrity(damaged), null, variant);
    const checks = memoryStore();
    const before = checks.game.getSnapshot();
    assert.equal(checks.game.importGame(JSON.stringify(damaged)).ok, false, variant);
    assert.equal(checks.game.getSnapshot(), before);
    assert.equal(checks.storage.readRaw(), null);
    checks.storage.write(JSON.stringify(damaged));
    const raw = checks.storage.readRaw();
    const loaded = checks.reload();
    assert.equal(loaded.loadStatus.ok, false, variant);
    assert.equal(loaded.state.phase, "setup");
    assert.equal(checks.storage.readRaw(), raw);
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
