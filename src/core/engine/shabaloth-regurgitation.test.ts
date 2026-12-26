import assert from "node:assert/strict";
import test from "node:test";
import { createGame } from "../model/state.ts";
import { badMoonRisingScript } from "../model/scripts.ts";
import type { Command, RoleId } from "../model/types.ts";
import { stepProjection, resurrectChoices } from "../../application/read-models/table.ts";
import { applyCommand, canonicalState, createRuntime, isImpaired, replay } from "./index.ts";
import {
  BMR_AUDIT_COMBINED_RULESET_VERSION,
  BMR_FIRST_DEATH_RULESET_VERSION,
} from "./command-versions.ts";

const base = {
  1: "shabaloth",
  2: "mastermind",
  3: "pacifist",
  4: "minstrel",
  5: "gossip",
  6: "professor",
  7: "fool",
} as const;
function game(assignment: Record<string, RoleId>, version = BMR_AUDIT_COMBINED_RULESET_VERSION) {
  const state = createGame(Object.keys(assignment).length),
    runtime = createRuntime();
  let seq = 0;
  const attempt = (type: Command["type"], payload: Record<string, unknown> = {}) =>
    applyCommand(
      state,
      {
        type,
        payload,
        id: "regurgitation-" + ++seq,
        at: "2030-01-01T00:00:00.000Z",
        rulesetVersion: version,
      } as Command,
      runtime,
    );
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const result = attempt(type, payload);
    assert.equal(result.status, "allowed", JSON.stringify({ type, payload, result }));
  };
  const step = (roleId: string) => {
    const s = state.night.queue.find((s) => s.roleId === roleId && !s.done && !s.skipped);
    assert.ok(s, roleId);
    return s;
  };
  const finish = () => {
    while (true) {
      const s = state.night.queue.find((s) => !s.done && !s.skipped);
      if (!s) break;
      if (s.roleId === "grandmother" && s.infoKind === "character")
        run("completeNightStep", { key: s.key, targetIds: ["5"] });
      else run(s.optional ? "skipStep" : "completeNightStep", { key: s.key });
    }
    run("endNight");
    run("endDay");
  };
  const outcome = (targetIds: string[], deathIds: string[], resurrectId?: string) =>
    attempt("completeNightStep", { key: step("shabaloth").key, targetIds, deathIds, resurrectId });
  const projection = (targetIds: string[], resurrectId?: string) =>
    stepProjection(state, step("shabaloth"), { targetIds, resurrectId });
  const checkReplay = () => {
    const r = replay(state.journal);
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.deepEqual(canonicalState(r.state), canonicalState(state));
  };
  run("bagUpdate", {
    patch: {
      script: badMoonRisingScript(),
      count: Object.keys(assignment).length,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: ["sailor", "courtier", "chambermaid", "grandmother", "gambler"]
        .filter((x) => !Object.values(assignment).includes(x))
        .slice(0, 3),
    },
  });
  run("startGame", { options: { assignment } });
  finish();
  return { state, attempt, run, step, finish, outcome, projection, checkReplay };
}

test("Shabaloth regurgitates before attacking a revived target again and requires its death (BMR-SHABALOTH-01)", () => {
  const g = game(base);
  assert.equal(g.outcome(["3", "4"], ["3", "4"]).status, "allowed");
  g.finish();
  assert.deepEqual(resurrectChoices(g.state, g.step("shabaloth"), []), ["3", "4"]);
  const before = canonicalState(g.state);
  const p = g.projection(["3", "5"], "3");
  assert.deepEqual(p.defaultDeaths, ["3", "5"]);
  assert.deepEqual(p.deathChoices, ["3", "5"]);
  assert.deepEqual(canonicalState(g.state), before, "the resurrection preview is pure");
  assert.equal(g.outcome(["3", "5"], ["5"], "3").status, "rejected");
  assert.deepEqual(
    canonicalState(g.state),
    before,
    "no resurrection or logs survive rejected attack",
  );
  assert.equal(g.outcome(["3", "5"], ["3", "5"], "3").status, "allowed");
  assert.equal(g.state.players["3"].alive, false);
  assert.equal(g.state.deaths.filter((d) => d.playerId === "3").length, 2);
  assert.equal(g.state.players["5"].alive, false);
  g.checkReplay();
});

test("regurgitated Tea Lady protects both neighbors before the Shabaloth attacks (BMR-SHABALOTH-01, BMR-TEALADY-01)", () => {
  const g = game({ ...base, 4: "tealady" });
  assert.equal(g.outcome(["4", "7"], ["4"]).status, "allowed");
  g.finish();
  const p = g.projection(["3", "5"], "4");
  assert.deepEqual(p.defaultDeaths, []);
  assert.equal(g.outcome(["3", "5"], [], "4").status, "allowed");
  for (const id of ["3", "4", "5"]) assert.equal(g.state.players[id].alive, true);
  g.checkReplay();
});

test("regurgitated Goon triggers before Shabaloth's first attack and prevents both deaths (BMR-SHABALOTH-01, BMR-GOON-01)", () => {
  const g = game({
    1: "shabaloth",
    2: "mastermind",
    3: "pacifist",
    4: "goon",
    5: "gossip",
    6: "courtier",
    7: "fool",
    8: "minstrel",
  });
  g.run("completeNightStep", { key: g.step("courtier").key, roleId: "goon" });
  assert.equal(g.outcome(["4", "5"], ["4", "5"]).status, "allowed");
  g.finish();
  const p = g.projection(["4", "3"], "4");
  assert.deepEqual(p.defaultDeaths, []);
  assert.deepEqual(p.deathChoices, []);
  const before = canonicalState(g.state);
  assert.equal(g.outcome(["4", "3"], ["4", "3"], "4").status, "rejected");
  assert.deepEqual(canonicalState(g.state), before);
  assert.equal(g.outcome(["4", "3"], [], "4").status, "allowed");
  assert.equal(g.state.players["4"].alive, true);
  assert.equal(g.state.players["4"].team, "evil");
  assert.equal(g.state.players["3"].alive, true);
  assert.equal(isImpaired(g.state, "1"), true);
  g.checkReplay();
});

test("Exorcist blocks the Shabaloth's attack but not the legal pre-wake regurgitation (BMR-SHABALOTH-01, BMR-EXORCIST-01)", () => {
  const g = game({ ...base, 4: "exorcist" });
  g.run("completeNightStep", { key: g.step("exorcist").key, targetIds: ["2"] });
  assert.equal(g.outcome(["3", "5"], ["3", "5"]).status, "allowed");
  g.finish();
  g.run("completeNightStep", { key: g.step("exorcist").key, targetIds: ["1"] });
  const s = g.step("shabaloth");
  assert.equal(s.blocked, true);
  assert.deepEqual(resurrectChoices(g.state, s, []), ["3", "5"]);
  assert.equal(g.outcome([], [], "3").status, "allowed");
  assert.equal(g.state.players["3"].alive, true);
  assert.equal(g.state.players["5"].alive, false);
  g.checkReplay();
});

test("impaired Shabaloth and late standalone outcomes cannot regurgitate; earlier journals retain their order (BMR-SHABALOTH-01)", () => {
  const g = game({ ...base, 6: "courtier" });
  g.run("skipStep", { key: g.step("courtier").key });
  assert.equal(g.outcome(["3", "4"], ["3", "4"]).status, "allowed");
  g.finish();
  g.run("completeNightStep", { key: g.step("courtier").key, roleId: "shabaloth" });
  assert.deepEqual(resurrectChoices(g.state, g.step("shabaloth"), []), []);
  const before = canonicalState(g.state);
  assert.equal(g.outcome(["5", "7"], [], "3").status, "rejected");
  assert.equal(
    g.attempt("recordBmrOutcome", {
      stepKey: g.step("shabaloth").key,
      options: { resurrectId: "3" },
    }).status,
    "rejected",
  );
  assert.deepEqual(canonicalState(g.state), before);

  const old = game(base, BMR_FIRST_DEATH_RULESET_VERSION);
  assert.equal(old.outcome(["3", "4"], ["3", "4"]).status, "allowed");
  old.finish();
  assert.equal(old.outcome(["3", "5"], ["5"], "3").status, "allowed");
  assert.equal(
    old.state.players["3"].alive,
    true,
    "old journal still reproduces the late resurrection",
  );
  old.checkReplay();
});

test("returned Grandmother gets a fresh child before Shabaloth targets, old link cleared (BMR-SHABALOTH-01, BMR-GRANDMOTHER-01)", () => {
  const g = game({
    1: "shabaloth",
    2: "mastermind",
    3: "grandmother",
    4: "innkeeper",
    5: "pacifist",
    6: "gossip",
    7: "professor",
  });
  assert.equal(g.state.setup.grandmotherId, "5");
  g.run("completeNightStep", { key: g.step("innkeeper").key, targetIds: ["5", "6"], drunkId: "5" });
  assert.equal(g.outcome(["3", "4"], ["3", "4"]).status, "allowed");
  g.finish();
  const shab = g.step("shabaloth"),
    before = canonicalState(g.state);
  assert.equal(g.outcome(["5", "6"], ["5", "6"], "3").status, "rejected");
  assert.deepEqual(canonicalState(g.state), before);
  assert.equal(
    g.attempt("recordBmrOutcome", {
      stepKey: shab.key,
      options: { resurrectId: "3", deathIds: ["5"] },
    }).status,
    "rejected",
  );
  assert.deepEqual(canonicalState(g.state), before);
  g.run("recordBmrOutcome", { stepKey: shab.key, options: { resurrectId: "3" } });
  assert.equal(g.state.setup.grandmotherId, null);
  assert.equal(g.state.players["3"].alive, true);
  const wake = g.state.night.queue.find((s) => !s.done && !s.skipped)!;
  assert.equal(wake.roleId, "grandmother");
  assert.equal(wake.restoredGrandmotherFor, shab.key);
  assert.equal(g.outcome(["5", "6"], ["5", "6"]).status, "rejected");
  assert.equal(g.attempt("skipStep", { key: wake.key }).status, "rejected");
  assert.equal(
    g.attempt("recordBmrOutcome", { stepKey: shab.key, options: { deathIds: ["5"] } }).status,
    "rejected",
  );
  g.run("completeNightStep", { key: wake.key, targetIds: ["7"] });
  assert.equal(g.state.setup.grandmotherId, "7");
  assert.equal(g.state.night.queue.find((s) => !s.done && !s.skipped)?.key, shab.key);
  assert.deepEqual(resurrectChoices(g.state, g.step("shabaloth"), []), []);
  assert.deepEqual(g.projection(["5", "6"]).defaultDeaths, ["5", "6"]);
  assert.equal(g.outcome(["5", "6"], ["5", "6"]).status, "allowed");
  assert.equal(g.state.players["3"].alive, true);
  g.checkReplay();
});

test("standalone outcomes cannot retroactively kill protected victims after either regurgitation path (BMR-SHABALOTH-01, BMR-TEALADY-01)", () => {
  for (const grandma of [true, false]) {
    const a: Record<string, RoleId> = grandma
      ? {
          1: "shabaloth",
          2: "assassin",
          3: "grandmother",
          4: "pacifist",
          5: "tealady",
          6: "gossip",
          7: "professor",
        }
      : {
          1: "shabaloth",
          2: "assassin",
          3: "pacifist",
          4: "tealady",
          5: "gossip",
          6: "minstrel",
          7: "professor",
        };
    const g = game(a),
      returned = grandma ? "3" : "4",
      tea = grandma ? "5" : "4",
      targets = grandma ? ["4", "6"] : ["3", "5"];
    assert.equal(g.outcome([returned, "7"], [returned, "7"]).status, "allowed");
    g.finish();
    const shab = g.step("shabaloth");
    if (grandma) {
      g.run("recordBmrOutcome", { stepKey: shab.key, options: { resurrectId: returned } });
      g.run("completeNightStep", { key: g.step("grandmother").key, targetIds: [targets[0]] });
      assert.equal(g.outcome(targets, []).status, "allowed");
    } else assert.equal(g.outcome(targets, [], returned).status, "allowed");
    for (const id of targets) assert.equal(g.state.players[id].alive, true);
    g.run("completeNightStep", { key: g.step("assassin").key, targetIds: [tea] });
    assert.equal(g.state.players[tea].alive, false);
    const before = canonicalState(g.state),
      journal = JSON.stringify(g.state.journal);
    assert.equal(
      g.attempt("recordBmrOutcome", { stepKey: shab.key, options: { deathIds: [targets[0]] } })
        .status,
      "rejected",
    );
    assert.deepEqual(canonicalState(g.state), before);
    assert.equal(JSON.stringify(g.state.journal), journal);
    g.checkReplay();
  }
  const old = game(
    {
      1: "shabaloth",
      2: "assassin",
      3: "pacifist",
      4: "tealady",
      5: "gossip",
      6: "minstrel",
      7: "professor",
    },
    BMR_FIRST_DEATH_RULESET_VERSION,
  );
  assert.equal(old.outcome(["4", "7"], ["4", "7"]).status, "allowed");
  old.finish();
  const shab = old.step("shabaloth");
  assert.equal(old.outcome(["3", "5"], ["3", "5"], "4").status, "allowed");
  old.run("completeNightStep", { key: old.step("assassin").key, targetIds: ["4"] });
  assert.equal(
    old.attempt("recordBmrOutcome", { stepKey: shab.key, options: { deathIds: ["3"] } }).status,
    "allowed",
  );
  assert.equal(old.state.players["3"].alive, false);
  old.checkReplay();
});
