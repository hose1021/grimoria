import assert from "node:assert/strict";
import test from "node:test";
import { createGame } from "../model/state.ts";
import { badMoonRisingScript } from "../model/scripts.ts";
import type { Command, RoleId } from "../model/types.ts";
import { stepProjection } from "../../application/read-models/table.ts";
import { applyCommand, canonicalState, createRuntime, replay } from "./index.ts";
import { ACQUIRED_WIDOW_RULESET_VERSION } from "./command-versions.ts";

function game(assignment: Record<string, RoleId>, version?: string) {
  const state = createGame(Object.keys(assignment).length);
  const runtime = createRuntime();
  let sequence = 0;
  const attempt = (type: Command["type"], payload: Record<string, unknown> = {}) =>
    applyCommand(
      state,
      {
        type,
        payload,
        id: "first-death-" + ++sequence,
        at: "2030-01-01T00:00:00.000Z",
        ...(version ? { rulesetVersion: version } : {}),
      } as Command,
      runtime,
    );
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const result = attempt(type, payload);
    assert.equal(result.status, "allowed", JSON.stringify({ type, payload, result }));
  };
  const step = (roleId: string) => {
    const found = state.night.queue.find((s) => s.roleId === roleId && !s.done && !s.skipped);
    assert.ok(found, roleId);
    return found;
  };
  const choose = (roleId: string, targetIds: string[], options: Record<string, unknown> = {}) => {
    const active = step(roleId);
    const projection = stepProjection(state, active, { targetIds });
    run("completeNightStep", {
      key: active.key,
      targetIds,
      deathIds: projection.defaultDeaths,
      ...options,
    });
    return projection;
  };
  const finish = () => {
    for (let i = 0; i < 30; i++) {
      const pending = state.night.queue.find((candidate) => !candidate.done && !candidate.skipped);
      if (!pending) break;
      // No mandatory role step is bypassed. Optional Professor and Courtier
      // may decline; first-night setup information is explicitly completed.
      run(pending.optional ? "skipStep" : "completeNightStep", { key: pending.key });
    }
    run("endNight");
    run("endDay");
  };
  const checkReplay = () => {
    const restored = replay(state.journal);
    assert.equal(restored.ok, true, JSON.stringify(restored));
    assert.deepEqual(canonicalState(restored.state), canonicalState(state));
  };
  run("bagUpdate", {
    patch: {
      script: badMoonRisingScript(),
      count: Object.keys(assignment).length,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: ["sailor", "courtier", "chambermaid", "grandmother", "gambler"]
        .filter((id) => !Object.values(assignment).includes(id))
        .slice(0, 3),
    },
  });
  run("startGame", { options: { assignment } });
  finish();
  return { state, run, attempt, step, choose, finish, checkReplay };
}

const base = {
  1: "po",
  2: "mastermind",
  3: "pacifist",
  4: "minstrel",
  5: "gossip",
  6: "professor",
  7: "fool",
} as const;

test("ordinary BMR default Po outcome spends the Fool once, then kills (BMR-FOOL-01)", () => {
  const { state, choose, finish, checkReplay } = game(base);
  const first = choose("po", ["7"]);
  assert.deepEqual(first.defaultDeaths, []);
  assert.deepEqual(first.firstDeathReplacements, [{ playerId: "7", kind: "fool" }]);
  assert.equal(state.players["7"].alive, true);
  assert.equal(state.players["7"].used.fool, true);
  assert.equal(state.deaths.length, 0);
  finish();
  const second = choose("po", ["7"]);
  assert.deepEqual(second.defaultDeaths, ["7"]);
  assert.deepEqual(second.firstDeathReplacements, []);
  assert.equal(state.players["7"].alive, false);
  assert.equal(state.deaths.filter((d) => d.playerId === "7").length, 1);
  checkReplay();

  const marked = game(base);
  marked.choose("po", ["7"], { deathIds: ["7"] });
  assert.equal(
    marked.state.players["7"].alive,
    true,
    "an explicit mark cannot spend the protection twice",
  );
  assert.equal(marked.state.players["7"].used.fool, true);
  marked.checkReplay();
});

test("ordinary BMR Zombuul self-attack registers its first apparent death without marking a death (BMR-ZOMBUUL-01)", () => {
  const { state, choose, finish, checkReplay } = game({ ...base, 1: "zombuul" });
  const projection = choose("zombuul", ["1"]);
  assert.deepEqual(projection.defaultDeaths, []);
  assert.deepEqual(projection.firstDeathReplacements, [{ playerId: "1", kind: "zombuul" }]);
  assert.equal(state.players["1"].alive, true);
  assert.equal(state.players["1"].registeredDead, true);
  assert.equal(state.players["1"].used.zombuul, true);
  assert.equal(state.deaths.length, 1);
  assert.equal(state.deaths[0]?.zombuul, true);
  assert.equal(state.winner, null);
  finish();
  const second = choose("zombuul", ["1"]);
  assert.deepEqual(second.defaultDeaths, ["1"]);
  assert.equal(state.players["1"].alive, false);
  assert.equal(state.deaths.length, 2);
  checkReplay();
});

test("ordinary BMR automatic replacement respects Innkeeper and Tea Lady, including attack order (BMR-FOOL-01)", () => {
  const inn = game({ ...base, 4: "innkeeper" });
  inn.choose("innkeeper", ["3", "7"], { drunkId: "3" });
  assert.deepEqual(inn.choose("po", ["7"]).firstDeathReplacements, []);
  assert.equal(inn.state.players["7"].used.fool, undefined);
  inn.finish();
  inn.choose("innkeeper", ["3", "5"], { drunkId: "3" });
  assert.deepEqual(inn.choose("po", ["7"]).firstDeathReplacements, [
    { playerId: "7", kind: "fool" },
  ]);
  assert.equal(inn.state.players["7"].used.fool, true);
  inn.checkReplay();

  for (const order of [
    ["3", "4"],
    ["4", "3"],
  ]) {
    const shab = game({ ...base, 1: "shabaloth", 3: "fool", 4: "tealady", 7: "pacifist" });
    const projection = shab.choose("shabaloth", order);
    const firstProtected = order[0] === "3";
    assert.deepEqual(projection.defaultDeaths, ["4"]);
    assert.deepEqual(
      projection.firstDeathReplacements,
      firstProtected ? [] : [{ playerId: "3", kind: "fool" }],
    );
    assert.equal(shab.state.players["3"].alive, true);
    assert.equal(shab.state.players["3"].used.fool, firstProtected ? undefined : true);
    assert.equal(shab.state.players["4"].alive, false);
    shab.checkReplay();
  }
});

test("ordinary BMR a protected or impaired Zombuul does not get a spurious first death (BMR-ZOMBUUL-01)", () => {
  const inn = game({ ...base, 1: "zombuul", 4: "innkeeper" });
  inn.choose("innkeeper", ["1", "3"], { drunkId: "3" });
  assert.deepEqual(inn.choose("zombuul", ["1"]).firstDeathReplacements, []);
  assert.equal(inn.state.players["1"].registeredDead, undefined);
  assert.equal(inn.state.deaths.length, 0);
  inn.checkReplay();

  const drunk = game({ ...base, 1: "zombuul", 4: "courtier" });
  drunk.choose("courtier", [], { roleId: "zombuul" });
  assert.deepEqual(drunk.choose("zombuul", ["1"]).firstDeathReplacements, []);
  assert.equal(drunk.state.players["1"].registeredDead, undefined);
  assert.equal(drunk.state.deaths.length, 0);
  drunk.checkReplay();
});

test("released .25.23 BMR journals retain their historical unspent first death (BMR-FOOL-01, BMR-ZOMBUUL-01)", () => {
  for (const demon of ["po", "zombuul"] as const) {
    const old = game({ ...base, 1: demon }, ACQUIRED_WIDOW_RULESET_VERSION);
    // A real old saved command omits the correctly unmarked actual death;
    // replay must preserve that historical mistake, not silently repair it.
    const target = demon === "po" ? "7" : "1";
    old.choose(demon, [target], { deathIds: [] });
    assert.equal(old.state.players[target].alive, true);
    assert.equal(old.state.players[target].used[demon === "po" ? "fool" : "zombuul"], undefined);
    assert.equal(old.state.deaths.length, 0);
    old.checkReplay();
  }
});
