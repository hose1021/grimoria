import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { createGameStore } from "../../application/store/create-game-store.ts";
import type { StorePorts } from "../../application/ports/index.ts";
import { canonicalState } from "./command-state.ts";
import { applyCommand } from "./commands.ts";
import { replay } from "./replay.ts";
import { createGame, importGame as parseImport } from "../model/state.ts";

// The v0.14.0 engine repaired the Evil Twin pair after reading a save and wrote
// the repaired pair on top of a journal base that still names the old pair.
// This is the exact shape it produced: top pair (1, 6), base pair (1, 2).
const FIXTURE = fileURLToPath(
  new URL("./fixtures/v0.14.0-evil-twin-repair-save.json", import.meta.url),
);
const TEXT = readFileSync(FIXTURE, "utf8");
// The committed fixture is a recorded v0.14.0 save, not arbitrary input.
type FixtureGame = {
  setup: { evilTwinGoodPlayerId: string | null; evilTwinPlayerId: string | null };
  journal: {
    base: {
      setup: { evilTwinGoodPlayerId: string | null; evilTwinPlayerId: string | null };
    };
  };
};
const { game: GAME } = JSON.parse(TEXT) as { game: FixtureGame };

test("the v0.14.0 repaired-pair save stores the repaired pair over the old journal base", () => {
  assert.deepEqual(
    [GAME.setup.evilTwinGoodPlayerId, GAME.setup.evilTwinPlayerId],
    ["1", "6"],
  );
  assert.deepEqual(
    [
      GAME.journal.base.setup.evilTwinGoodPlayerId,
      GAME.journal.base.setup.evilTwinPlayerId,
    ],
    ["1", "2"],
  );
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
  const state = createGame(8);
  const outcome = applyCommand(state, {
    id: "v014-repair-import",
    type: "importGame",
    payload: { text: TEXT },
  });
  assert.equal(outcome.status, "allowed", JSON.stringify(outcome));
});

test("the core parser accepts the v0.14.0 repaired-pair save", () => {
  const imported = parseImport(TEXT);
  assert.equal(imported.ok, true, imported.ok ? "" : imported.error);
});

test("the store imports the v0.14.0 repaired-pair save", () => {
  const values = new Map<string, string>();
  const storage = {
    read: () => (values.has("pg.game.v4") ? JSON.parse(values.get("pg.game.v4")!) : null),
    readRaw: () => values.get("pg.game.v4") ?? null,
    write: (value: string) => void values.set("pg.game.v4", value),
    remove: () => void values.delete("pg.game.v4"),
    backup: () => "pg.game.broken.1",
    readFallback: () => null,
    readFallbacks: () => [],
    watch: () => () => {},
  };
  let sequence = 0;
  const ports: StorePorts = {
    storage,
    clock: { now: () => new Date("2026-12-04T12:00:00.000Z") },
    ids: { next: (prefix = "cmd") => `${prefix}-${++sequence}` },
    random: { seed: () => 12345 },
  };
  const game = createGameStore(ports);
  const result = game.importGame(TEXT);
  assert.equal(result.ok, true, result.ok ? "" : result.error);
});
