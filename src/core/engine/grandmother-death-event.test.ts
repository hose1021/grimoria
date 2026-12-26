import assert from "node:assert/strict";
import test from "node:test";
import { createGame } from "../model/state.ts";
import { badMoonRisingScript } from "../model/scripts.ts";
import type { Command, RoleId } from "../model/types.ts";
import { stepProjection } from "../../application/read-models/table.ts";
import { applyCommand, canonicalState, createRuntime, isImpaired, replay } from "./index.ts";
import {
  BMR_AUDIT_COMBINED_RULESET_VERSION,
  BMR_FIRST_DEATH_RULESET_VERSION,
} from "./command-versions.ts";

const base = {
  1: "shabaloth",
  2: "mastermind",
  3: "grandmother",
  4: "innkeeper",
  5: "pacifist",
  6: "gossip",
  7: "professor",
} as const;

function game(
  assignment: Record<string, RoleId>,
  grandchild: string,
  version = BMR_AUDIT_COMBINED_RULESET_VERSION,
) {
  const state = createGame(Object.keys(assignment).length),
    runtime = createRuntime();
  let seq = 0;
  const attempt = (type: Command["type"], payload: Record<string, unknown> = {}) =>
    applyCommand(
      state,
      {
        type,
        payload,
        id: "grandmother-event-" + ++seq,
        at: "2030-01-01T00:00:00.000Z",
        rulesetVersion: version,
      } as Command,
      runtime,
    );
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const r = attempt(type, payload);
    assert.equal(r.status, "allowed", JSON.stringify({ type, payload, r }));
  };
  const step = (roleId: string) => {
    const s = state.night.queue.find((s) => s.roleId === roleId && !s.done && !s.skipped);
    assert.ok(s, roleId);
    return s;
  };
  const choose = (roleId: string, targetIds: string[], options: Record<string, unknown> = {}) => {
    const s = step(roleId),
      p = stepProjection(state, s, { targetIds });
    run("completeNightStep", { key: s.key, targetIds, deathIds: p.defaultDeaths, ...options });
    return p;
  };
  const finish = () => {
    while (true) {
      const s = state.night.queue.find((s) => !s.done && !s.skipped);
      if (!s) break;
      if (s.roleId === "grandmother" && state.night.number === 1)
        run("completeNightStep", { key: s.key, targetIds: [grandchild] });
      else if (s.roleId === "pukka" && state.night.number === 1)
        run("completeNightStep", { key: s.key, targetIds: [grandchild] });
      else run(s.optional ? "skipStep" : "completeNightStep", { key: s.key });
    }
    run("endNight");
    run("endDay");
  };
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
      bluffs: ["sailor", "courtier", "chambermaid"],
    },
  });
  run("startGame", { options: { assignment } });
  finish();
  return { state, step, run, choose, finish, checkReplay };
}

test("the Grandmother's health is captured at the grandchild's actual death, not after all Shabaloth attacks (BMR-GRANDMOTHER-01)", () => {
  for (const order of [
    ["5", "4"],
    ["4", "5"],
  ]) {
    const g = game(base, "5");
    g.choose("innkeeper", ["3", "6"], { drunkId: "3" });
    assert.equal(isImpaired(g.state, "3"), true);
    g.choose("shabaloth", order);
    const grandchildFirst = order[0] === "5";
    assert.equal(
      g.state.players["3"].alive,
      grandchildFirst,
      "only a Grandmother healthy at the grandchild death dies",
    );
    assert.deepEqual(
      g.state.deaths.map((d) => [d.playerId, d.ability]),
      grandchildFirst
        ? [
            ["5", "shabaloth"],
            ["4", "shabaloth"],
          ]
        : [
            ["4", "shabaloth"],
            ["5", "shabaloth"],
            ["3", "grandmother"],
          ],
    );
    g.finish();
    g.checkReplay();
  }
});

test("the Grandmother protected at the trigger survives even if the protector falls afterwards (BMR-GRANDMOTHER-01, BMR-INNKEEPER-01)", () => {
  const g = game(base, "5");
  g.choose("innkeeper", ["3", "6"], { drunkId: "6" });
  assert.equal(isImpaired(g.state, "3"), false);
  g.choose("shabaloth", ["5", "4"]);
  assert.equal(g.state.players["3"].alive, true);
  assert.deepEqual(
    g.state.deaths.map((d) => d.playerId),
    ["5", "4"],
  );
  g.finish();
  g.checkReplay();
});

test("a Grandmother collateral death is already present before a second Shabaloth target (BMR-GRANDMOTHER-01, BMR-SHABALOTH-01)", () => {
  const g = game({ ...base, 4: "minstrel" }, "5");
  const s = g.step("shabaloth"),
    before = canonicalState(g.state);
  const p = stepProjection(g.state, s, { targetIds: ["5", "3"] });
  assert.deepEqual(
    p.defaultDeaths,
    ["5"],
    "the same Grandmother does not need a second actual death mark",
  );
  assert.deepEqual(canonicalState(g.state), before);
  g.run("completeNightStep", { key: s.key, targetIds: ["5", "3"], deathIds: ["5"] });
  assert.deepEqual(
    g.state.deaths.map((d) => [d.playerId, d.ability]),
    [
      ["5", "shabaloth"],
      ["3", "grandmother"],
    ],
  );
  g.finish();
  g.checkReplay();
});

test("the Pukka's new poison can suppress the Grandmother before the previous victim dies (BMR-GRANDMOTHER-01, BMR-PUKKA-01)", () => {
  const g = game({ ...base, 1: "pukka", 4: "minstrel" }, "5");
  assert.equal(isImpaired(g.state, "5"), true);
  g.choose("pukka", ["3"]);
  assert.equal(g.state.players["5"].alive, false);
  assert.equal(g.state.players["3"].alive, true);
  assert.equal(isImpaired(g.state, "3"), true);
  g.finish();
  g.checkReplay();
});

test("earlier Grandmother journals retain their recorded late-scan consequence (BMR-GRANDMOTHER-01)", () => {
  const g = game(base, "5", BMR_FIRST_DEATH_RULESET_VERSION);
  g.choose("innkeeper", ["3", "6"], { drunkId: "3" });
  g.choose("shabaloth", ["5", "4"]);
  assert.equal(g.state.players["3"].alive, false, "historic late scan still reproduces");
  g.finish();
  g.checkReplay();
});

test("returned Grandmother dies only with her freshly selected child during the same Shabaloth night (BMR-GRANDMOTHER-01, BMR-SHABALOTH-01)", () => {
  for (const freshChild of ["7", "5"]) {
    const g = game(base, "5");
    g.choose("innkeeper", ["5", "6"], { drunkId: "5" });
    g.choose("shabaloth", ["3", "4"]);
    g.finish();
    const shab = g.step("shabaloth");
    g.run("recordBmrOutcome", { stepKey: shab.key, options: { resurrectId: "3" } });
    assert.equal(g.state.setup.grandmotherId, null);
    g.run("completeNightStep", { key: g.step("grandmother").key, targetIds: [freshChild] });
    assert.equal(g.state.setup.grandmotherId, freshChild);
    g.choose("shabaloth", ["5", "6"]);
    assert.deepEqual(
      g.state.deaths.filter((d) => d.number === 3).map((d) => [d.playerId, d.ability]),
      freshChild === "5"
        ? [
            ["5", "shabaloth"],
            ["3", "grandmother"],
            ["6", "shabaloth"],
          ]
        : [
            ["5", "shabaloth"],
            ["6", "shabaloth"],
          ],
    );
    assert.equal(g.state.players["3"].alive, freshChild === "7");
    g.checkReplay();
  }
});

test("charged Po resolves grandchild and Grandmother collateral before the Goon selection without marking Grandma twice (BMR-PO-01, BMR-GRANDMOTHER-01, BMR-GOON-01)", () => {
  const assignment = {
    1: "po",
    2: "goon",
    3: "tealady",
    4: "grandmother",
    5: "pacifist",
    6: "devilsadvocate",
    7: "gossip",
    8: "professor",
  };
  const state = createGame(8),
    runtime = createRuntime();
  let id = 0;
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const r = applyCommand(
      state,
      { id: "combined-grandmother-" + ++id, type, payload, at: "2030-01-01T00:00:00Z" } as Command,
      runtime,
    );
    assert.equal(r.status, "allowed", JSON.stringify(r));
  };
  const step = (roleId: string) =>
    state.night.queue.find((s) => s.roleId === roleId && !s.done && !s.skipped)!;
  const finish = () => {
    while (true) {
      const s = state.night.queue.find((s) => !s.done && !s.skipped);
      if (!s) break;
      if (s.roleId === "grandmother" && state.night.number === 1)
        run("completeNightStep", { key: s.key, targetIds: ["5"] });
      else if (s.roleId === "devilsadvocate" && state.night.number === 1)
        run("completeNightStep", { key: s.key, targetIds: ["2"] });
      else run(s.optional ? "skipStep" : "completeNightStep", { key: s.key });
    }
    run("endNight");
    run("endDay");
  };
  run("bagUpdate", {
    patch: {
      script: badMoonRisingScript(),
      count: 8,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: ["sailor", "courtier", "chambermaid"],
    },
  });
  run("startGame", { options: { assignment } });
  finish();
  assert.equal(state.players["2"].team, "evil");
  run("completeNightStep", { key: step("devilsadvocate").key, targetIds: ["7"] });
  run("completeNightStep", { key: step("po").key, targetIds: [] });
  finish();
  run("completeNightStep", { key: step("devilsadvocate").key, targetIds: ["8"] });
  const po = step("po"),
    targetIds = ["5", "4", "2"];
  assert.deepEqual(stepProjection(state, po, { targetIds }).defaultDeaths, ["5"]);
  run("completeNightStep", { key: po.key, targetIds, deathIds: ["5"] });
  assert.deepEqual(
    state.deaths.filter((d) => d.number === 3).map((d) => [d.playerId, d.ability]),
    [
      ["5", "po"],
      ["4", "grandmother"],
    ],
  );
  assert.equal(state.players["2"].alive, true);
  assert.equal(isImpaired(state, "1"), true);
  const result = replay(state.journal);
  assert.ok(result.ok);
  assert.deepEqual(canonicalState(result.state), canonicalState(state));
});

test("self-grandchild Grandmother is not killed again by a late death scan after Professor resurrection (BMR-PROFESSOR-01, BMR-GRANDMOTHER-01)", () => {
  for (const old of [false, true]) {
    const assignment = {
      1: "professor",
      2: "devilsadvocate",
      3: "po",
      4: "grandmother",
      5: "tealady",
      6: "innkeeper",
      7: "pacifist",
    };
    const state = createGame(7),
      runtime = createRuntime();
    let id = 0;
    const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
      const r = applyCommand(
        state,
        {
          id: "self-grandchild-" + ++id,
          type,
          payload,
          at: "2030-01-01T00:00:00Z",
          ...(old ? { rulesetVersion: BMR_FIRST_DEATH_RULESET_VERSION } : {}),
        } as Command,
        runtime,
      );
      assert.equal(r.status, "allowed", JSON.stringify(r));
    };
    const step = (roleId: string) =>
      state.night.queue.find((s) => s.roleId === roleId && !s.done && !s.skipped)!;
    run("bagUpdate", {
      patch: {
        script: badMoonRisingScript(),
        count: 7,
        resetRoster: true,
        roles: Object.values(assignment),
        bluffs: ["sailor", "courtier", "chambermaid"],
      },
    });
    run("startGame", { options: { assignment } });
    while (true) {
      const s = state.night.queue.find((s) => !s.done && !s.skipped);
      if (!s) break;
      if (s.roleId === "grandmother") run("completeNightStep", { key: s.key, targetIds: ["4"] });
      else if (s.roleId === "devilsadvocate")
        run("completeNightStep", { key: s.key, targetIds: ["3"] });
      else run(s.optional ? "skipStep" : "completeNightStep", { key: s.key });
    }
    assert.equal(state.setup.grandmotherId, "4");
    run("endNight");
    run("endDay");
    run("completeNightStep", { key: step("innkeeper").key, targetIds: ["5", "3"], drunkId: "5" });
    run("completeNightStep", { key: step("devilsadvocate").key, targetIds: ["7"] });
    const po = step("po");
    assert.deepEqual(stepProjection(state, po, { targetIds: ["4"] }).defaultDeaths, ["4"]);
    run("completeNightStep", { key: po.key, targetIds: ["4"], deathIds: ["4"] });
    run("completeNightStep", { key: step("professor").key, targetIds: ["4"] });
    assert.equal(state.players["1"].used.professor, true);
    assert.equal(state.players["4"].alive, !old);
    assert.deepEqual(
      state.deaths.filter((d) => d.number === 2).map((d) => [d.playerId, d.ability]),
      old
        ? [
            ["4", "po"],
            ["4", "grandmother"],
          ]
        : [["4", "po"]],
    );
    if (!old) {
      assert.equal(state.setup.grandmotherId, null);
      const wake = step("grandmother");
      assert.ok(wake);
      assert.equal(
        wake.restoredGrandmotherFor,
        state.night.queue.find((s) => s.roleId === "professor")?.key,
      );
      run("completeNightStep", { key: wake.key, targetIds: ["7"] });
      assert.equal(state.setup.grandmotherId, "7", "revived Grandmother chooses fresh child");
      run("endNight");
      run("endDay");
      run("completeNightStep", { key: step("innkeeper").key, targetIds: ["5", "3"], drunkId: "5" });
      run("completeNightStep", { key: step("devilsadvocate").key, targetIds: ["3"] });
      run("completeNightStep", { key: step("po").key, targetIds: ["7"], deathIds: ["7"] });
      assert.deepEqual(
        state.deaths.filter((d) => d.number === 3).map((d) => [d.playerId, d.ability]),
        [
          ["7", "po"],
          ["4", "grandmother"],
        ],
      );
      assert.equal(
        state.players["4"].alive,
        false,
        "fresh child death activates the restored ability",
      );
    }
    const result = replay(state.journal);
    assert.ok(result.ok);
    assert.deepEqual(canonicalState(result.state), canonicalState(state));
  }
});
