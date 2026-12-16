import test from "node:test";
import assert from "node:assert/strict";
import { createGame, publicGameView } from "../../core/model/state.ts";
import { playerSnapshot } from "./index.ts";

test("the public snapshot has the documented public shape", () => {
  const state = createGame(7);
  state.players["1"].name = "Alice";
  state.players["1"].alive = false;
  state.players["2"].registeredDead = true;
  state.day.morning = [{ playerId: "1" }];
  assert.deepEqual(publicGameView(state), {
    phase: "setup",
    day: 0,
    night: 0,
    living: 5,
    total: 7,
    deaths: ["Alice"],
    winner: null,
  });
});

test("the public living count excludes a seat that registers as dead", () => {
  const state = createGame(7);
  state.players["2"].registeredDead = true;
  const view = publicGameView(state);
  assert.equal(view.living, 6);
  assert.equal(view.total, 7);
});

test("the public snapshot carries no secret field", () => {
  const state = createGame(7);
  state.players["1"].roleId = "imp";
  state.players["1"].notes = "secret";
  state.bluffs = ["soldier"];
  const snapshot = publicGameView(state);
  assert.deepEqual(Object.keys(snapshot).sort(), [
    "day",
    "deaths",
    "living",
    "night",
    "phase",
    "total",
    "winner",
  ]);
  assert.equal("players" in snapshot, false);
  assert.equal(JSON.stringify(snapshot).includes("imp"), false);
  assert.equal(JSON.stringify(snapshot).includes("secret"), false);
});

test("the player snapshot exposes only the shown role of one seat", () => {
  const state = createGame(7);
  state.players["1"].name = "Alice";
  state.players["1"].claimed = true;
  state.players["1"].shownRoleId = "chef";
  state.players["1"].roleId = "imp";
  assert.deepEqual(playerSnapshot(state, 0), {
    id: "1",
    seat: 1,
    name: "Alice",
    claimed: true,
    hasRole: true,
    shownRoleId: "chef",
  });
  assert.equal(JSON.stringify(playerSnapshot(state, 0)).includes("imp"), false);
  assert.equal(playerSnapshot(state, 99), null);
});

test("the public projection names an executed player once the death is real", () => {
  const state = createGame(7);
  state.players["1"].name = "Anna";
  state.players["1"].alive = false;
  state.day.execution = {
    playerId: "1",
    cause: "vote",
    at: "2026-11-14T00:00:00.000Z",
    nominationId: null,
    deathId: "death-1",
  };
  assert.deepEqual(publicGameView(state), {
    phase: "setup",
    day: 0,
    night: 0,
    living: 6,
    total: 7,
    deaths: ["Anna"],
    winner: null,
  });
  assert.deepEqual(publicGameView(state).deaths, ["Anna"]);

  state.day.execution.deathId = null;
  assert.deepEqual(publicGameView(state).deaths, [], "a prevented execution kills nobody");
});
