import assert from "node:assert/strict";
import test from "node:test";
import { createGame } from "../model/state.ts";
import { badMoonRisingScript } from "../model/scripts.ts";
import type { Command, RoleId } from "../model/types.ts";
import { stepProjection } from "../../application/read-models/table.ts";
import { applyCommand, canonicalState, createRuntime, isImpaired, replay } from "./index.ts";
import {
  BMR_FIRST_DEATH_RULESET_VERSION,
  BMR_AUDIT_COMBINED_RULESET_VERSION,
} from "./command-versions.ts";

function game(
  demon: "po" | "shabaloth" = "po",
  preImpair = false,
  version = BMR_AUDIT_COMBINED_RULESET_VERSION,
  tea = false,
) {
  const assignment: Record<string, RoleId> = {
    1: demon,
    2: "goon",
    3: tea ? "tealady" : "mastermind",
    4: "pacifist",
    5: tea ? "mastermind" : "minstrel",
    6: "gossip",
    7: preImpair ? "courtier" : "professor",
    8: "fool",
  };
  const state = createGame(8),
    runtime = createRuntime();
  let sequence = 0;
  const attempt = (type: Command["type"], payload: Record<string, unknown> = {}) =>
    applyCommand(
      state,
      {
        type,
        payload,
        id: "goon-prefix-" + ++sequence,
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
    const found = state.night.queue.find((s) => s.roleId === roleId && !s.done && !s.skipped);
    assert.ok(found, roleId);
    return found;
  };
  const finish = () => {
    while (true) {
      const open = state.night.queue.find((s) => !s.done && !s.skipped);
      if (!open) break;
      run(open.optional ? "skipStep" : "completeNightStep", { key: open.key });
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
      bluffs: ["sailor", "chambermaid", "grandmother"],
    },
  });
  run("startGame", { options: { assignment } });
  finish();
  if (demon === "po") {
    if (preImpair) run("skipStep", { key: step("courtier").key });
    run("completeNightStep", { key: step("po").key, targetIds: [] });
    finish();
  }
  if (preImpair) run("completeNightStep", { key: step("courtier").key, roleId: demon });
  const targets = demon === "po" ? ["4", "2", "5"] : ["4", "2"];
  const choose = (deathIds: string[]) =>
    attempt("completeNightStep", { key: step(demon).key, targetIds: targets, deathIds });
  const projection = () => stepProjection(state, step(demon), { targetIds: targets });
  const checkReplay = () => {
    const restored = replay(state.journal);
    assert.equal(restored.ok, true, JSON.stringify(restored));
    assert.deepEqual(canonicalState(restored.state), canonicalState(state));
  };
  return { state, choose, projection, checkReplay, attempt, step, finish };
}

test("healthy Po and Shabaloth require the death before the Goon, never the Goon or later targets (BMR-PO-01, BMR-SHABALOTH-01, BMR-GOON-01)", () => {
  for (const demon of ["po", "shabaloth"] as const) {
    const g = game(demon);
    assert.deepEqual(g.projection().defaultDeaths, ["4"]);
    assert.deepEqual(g.projection().deathChoices, ["4"]);
    const before = canonicalState(g.state);
    assert.equal(g.choose([]).status, "rejected");
    assert.deepEqual(canonicalState(g.state), before, "no partial Goon effect on rejection");
    assert.equal(g.choose(["4", "2"]).status, "rejected");
    assert.deepEqual(canonicalState(g.state), before);
    if (demon === "po") {
      assert.equal(g.choose(["4", "5"]).status, "rejected");
      assert.deepEqual(canonicalState(g.state), before);
    }
    assert.equal(g.choose(["4"]).status, "allowed");
    assert.equal(g.state.players["4"].alive, false);
    assert.equal(g.state.players["2"].alive, true);
    assert.equal(g.state.players["5"].alive, true);
    assert.equal(g.state.players["2"].team, "evil");
    assert.equal(isImpaired(g.state, "1"), true);
    g.checkReplay();
  }
});

test("a chooser already drunk before the Goon cannot kill even an earlier target (BMR-PO-01, BMR-SHABALOTH-01, BMR-GOON-01)", () => {
  for (const demon of ["po", "shabaloth"] as const) {
    const g = game(demon, true);
    assert.equal(isImpaired(g.state, "1"), true);
    assert.deepEqual(g.projection().defaultDeaths, []);
    assert.deepEqual(g.projection().deathChoices, []);
    const before = canonicalState(g.state);
    assert.equal(g.choose(["4"]).status, "rejected");
    assert.deepEqual(canonicalState(g.state), before);
    assert.equal(g.choose([]).status, "allowed");
    assert.equal(g.state.players["4"].alive, true);
    assert.equal(g.state.players["2"].team, "evil", "Goon still changes alignment");
    g.checkReplay();
  }
});

test("earlier journals preserve omitted Goon-prefix deaths and deaths by previously drunk selectors (BMR-GOON-01)", () => {
  const omitted = game("po", false, BMR_FIRST_DEATH_RULESET_VERSION);
  assert.equal(omitted.choose([]).status, "allowed");
  assert.equal(omitted.state.players["4"].alive, true);
  omitted.checkReplay();
  const preImpaired = game("po", true, BMR_FIRST_DEATH_RULESET_VERSION);
  assert.equal(preImpaired.choose(["4"]).status, "allowed");
  assert.equal(preImpaired.state.players["4"].alive, false);
  preImpaired.checkReplay();
});

test("a good Goon changes alignment only after the earlier player received Tea Lady protection (BMR-GOON-01, BMR-TEALADY-01)", () => {
  const g = game("shabaloth", false, BMR_AUDIT_COMBINED_RULESET_VERSION, true);
  assert.equal(g.state.players["2"].team, "good");
  assert.deepEqual(g.projection().defaultDeaths, []);
  assert.equal(g.choose([]).status, "allowed");
  assert.equal(g.state.players["4"].alive, true);
  assert.equal(g.state.players["2"].team, "evil");
  assert.equal(isImpaired(g.state, "1"), true);
  g.checkReplay();
  const prior = g.state.night.queue.find((s) => s.roleId === "shabaloth")!;
  const before = canonicalState(g.state);
  assert.equal(
    g.attempt("recordBmrOutcome", { stepKey: prior.key, options: { deathIds: ["4"] } }).status,
    "rejected",
  );
  assert.deepEqual(canonicalState(g.state), before);
  g.finish();
  assert.deepEqual(g.projection().defaultDeaths, ["4"]);
  assert.equal(g.choose(["4"]).status, "allowed");
  assert.equal(g.state.players["4"].alive, false);
  g.checkReplay();
});

function dynamicGoonCase(suspend: boolean) {
  const assignment: Record<string, RoleId> = suspend
    ? {
        "1": "shabaloth",
        "2": "goon",
        "3": "mastermind",
        "4": "courtier",
        "5": "sailor",
        "6": "innkeeper",
        "7": "gossip",
        "8": "professor",
      }
    : {
        "1": "shabaloth",
        "2": "goon",
        "3": "mastermind",
        "4": "courtier",
        "5": "sailor",
        "6": "gossip",
        "7": "professor",
        "8": "fool",
      };
  const state = createGame(8),
    runtime = createRuntime();
  let seq = 0;
  const attempt = (type: Command["type"], payload: Record<string, unknown> = {}) =>
    applyCommand(
      state,
      {
        id: "goon-dynamic-" + ++seq,
        type,
        payload,
        at: "2030-01-01T00:00:00Z",
        rulesetVersion: BMR_AUDIT_COMBINED_RULESET_VERSION,
      } as Command,
      runtime,
    );
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const r = attempt(type, payload);
    assert.equal(r.status, "allowed", JSON.stringify(r));
  };
  const step = (roleId: string) =>
    state.night.queue.find((s) => s.roleId === roleId && !s.done && !s.skipped)!;
  run("bagUpdate", {
    patch: {
      script: badMoonRisingScript(),
      count: 8,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: ["pacifist", "chambermaid", "grandmother"],
    },
  });
  run("startGame", { options: { assignment } });
  run("completeNightStep", { key: step("sailor").key, targetIds: ["2"], drunkId: "5" });
  run("completeNightStep", { key: step("courtier").key, roleId: "goon" });
  assert.equal(isImpaired(state, "2"), true);
  while (true) {
    const s = state.night.queue.find((s) => !s.done && !s.skipped);
    if (!s) break;
    run(s.optional ? "skipStep" : "completeNightStep", { key: s.key });
  }
  run("endNight");
  run("endDay");
  run("completeNightStep", {
    key: step("sailor").key,
    targetIds: [suspend ? "7" : "6"],
    drunkId: suspend ? "7" : "6",
  });
  if (suspend)
    run("completeNightStep", { key: step("innkeeper").key, targetIds: ["4", "7"], drunkId: "4" });
  assert.equal(isImpaired(state, "2"), !suspend);
  const demon = step("shabaloth"),
    targets = [suspend ? "6" : "4", "2"],
    expected = suspend ? targets : ["4"];
  assert.deepEqual(stepProjection(state, demon, { targetIds: targets }).defaultDeaths, expected);
  const before = canonicalState(state);
  assert.equal(
    attempt("completeNightStep", {
      key: demon.key,
      targetIds: targets,
      deathIds: suspend ? ["6"] : targets,
    }).status,
    "rejected",
  );
  assert.deepEqual(canonicalState(state), before);
  run("completeNightStep", { key: demon.key, targetIds: targets, deathIds: expected });
  assert.equal(state.players["2"].alive, !suspend);
  assert.equal(isImpaired(state, "1"), !suspend);
  if (!suspend) assert.equal(state.players["2"].team, "evil");
  const restored = replay(state.journal);
  assert.ok(restored.ok);
  assert.deepEqual(canonicalState(restored.state), canonicalState(state));
}
test("earlier Courtier death restores the Goon before its selection (BMR-GOON-01)", () =>
  dynamicGoonCase(false));
test("earlier Innkeeper death restores the Courtier's impairment of the Goon (BMR-GOON-01)", () =>
  dynamicGoonCase(true));

test("Goon does not retroactively trigger after its impaired protected pick and subsequent source death (BMR-GOON-01)", () => {
  for (const mode of ["forward", "reverse", "legacy-reverse"] as const) {
    const assignment: Record<string, RoleId> = {
      "1": "po",
      "2": "goon",
      "3": "mastermind",
      "4": "courtier",
      "5": "sailor",
      "6": "innkeeper",
      "7": "gossip",
      "8": "professor",
    };
    const state = createGame(8),
      runtime = createRuntime();
    let seq = 0;
    const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
      const r = applyCommand(
        state,
        {
          id: "goon-earlier-" + ++seq,
          type,
          payload,
          at: "2030-01-01T00:00:00Z",
          rulesetVersion:
            mode === "legacy-reverse"
              ? BMR_FIRST_DEATH_RULESET_VERSION
              : BMR_AUDIT_COMBINED_RULESET_VERSION,
        } as Command,
        runtime,
      );
      assert.equal(r.status, "allowed", JSON.stringify(r));
    };
    const step = (roleId: string) =>
      state.night.queue.find((s) => s.roleId === roleId && !s.done && !s.skipped)!;
    const close = () => {
      while (true) {
        const s = state.night.queue.find((s) => !s.done && !s.skipped);
        if (!s) break;
        run(s.optional ? "skipStep" : "completeNightStep", { key: s.key });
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
        bluffs: ["pacifist", "chambermaid", "grandmother"],
      },
    });
    run("startGame", { options: { assignment } });
    run("completeNightStep", { key: step("sailor").key, targetIds: ["2"], drunkId: "5" });
    run("completeNightStep", { key: step("courtier").key, roleId: "goon" });
    close();
    run("completeNightStep", { key: step("sailor").key, targetIds: ["7"], drunkId: "7" });
    run("completeNightStep", { key: step("innkeeper").key, targetIds: ["5", "8"], drunkId: "8" });
    run("completeNightStep", { key: step("po").key, targetIds: [] });
    close();
    run("completeNightStep", { key: step("sailor").key, targetIds: ["7"], drunkId: "7" });
    run("completeNightStep", { key: step("innkeeper").key, targetIds: ["2", "7"], drunkId: "7" });
    assert.equal(isImpaired(state, "2"), true);
    const po = step("po"),
      targets = mode === "forward" ? ["2", "4", "8"] : ["4", "2", "8"];
    // Current UI projection uses the current gate even when the historical
    // journal below deliberately records the previous behavior.
    const expected = mode === "reverse" ? ["4"] : ["4", "8"];
    if (mode !== "legacy-reverse")
      assert.deepEqual(stepProjection(state, po, { targetIds: targets }).defaultDeaths, expected);
    run("completeNightStep", { key: po.key, targetIds: targets, deathIds: expected });
    assert.equal(state.players["2"].alive, true);
    assert.equal(isImpaired(state, "2"), false, "Courtier is now dead");
    assert.equal(state.players["2"].team, mode === "reverse" ? "evil" : "good");
    assert.equal(isImpaired(state, "1"), mode === "reverse");
    assert.equal(state.players["8"].alive, mode === "reverse");
    const result = replay(state.journal);
    assert.ok(result.ok);
    assert.deepEqual(canonicalState(result.state), canonicalState(state));
  }
});
