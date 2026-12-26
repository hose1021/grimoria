import test from "node:test";
import assert from "node:assert/strict";
import { applyCommand, canonicalState, createRuntime, currentStep, replay } from "./index.ts";
import { createGame } from "../model/state.ts";
import { troubleBrewingScript } from "../model/scripts.ts";
import type { Command, RoleId } from "../model/types.ts";
import { ACQUIRED_WIDOW_RULESET_VERSION } from "./command-versions.ts";

function game(version?: string, monk = false) {
  const state = createGame(5),
    runtime = createRuntime();
  const assignment: Record<string, RoleId> = monk
    ? { "1": "mayor", "2": "chef", "3": "monk", "4": "poisoner", "5": "imp" }
    : { "1": "mayor", "2": "soldier", "3": "monk", "4": "poisoner", "5": "imp" };
  let n = 0;
  const attempt = (type: Command["type"], payload: Record<string, unknown> = {}) =>
    applyCommand(
      state,
      {
        type,
        payload,
        id: "mayor-" + ++n,
        at: "2030-01-01T00:00:00Z",
        ...(version ? { rulesetVersion: version } : {}),
      } as Command,
      runtime,
    );
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const x = attempt(type, payload);
    assert.equal(x.status, "allowed", JSON.stringify(x));
    return x;
  };
  const refuse = (payload: Record<string, unknown>) => {
    const before = canonicalState(state),
      journal = JSON.stringify(state.journal);
    const x = attempt("completeNightStep", payload);
    assert.notEqual(x.status, "allowed", JSON.stringify(x));
    assert.deepEqual(canonicalState(state), before);
    assert.equal(JSON.stringify(state.journal), journal);
    return x;
  };
  const replays = () => {
    const x = replay(state.journal);
    assert.equal(x.ok, true, JSON.stringify(x));
    if (x.ok) assert.deepEqual(canonicalState(x.state), canonicalState(state));
  };
  run("bagUpdate", {
    patch: {
      script: troubleBrewingScript(),
      phase: "setup",
      count: 5,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: [],
    },
  });
  run("startGame", { options: { assignment } });
  run("completeNightStep", { key: currentStep(state)!.key, targetIds: ["4"] });
  if (monk) run("completeNightStep", { key: currentStep(state)!.key });
  run("endNight");
  run("executeByDecision", { playerId: monk ? "2" : "3" });
  run("endDay");
  run("completeNightStep", { key: currentStep(state)!.key, targetIds: ["4"] });
  if (monk) run("completeNightStep", { key: currentStep(state)!.key, targetIds: ["4"] });
  assert.equal(currentStep(state)?.roleId, "imp");
  const attack = (redirectId: string) => ({
    key: currentStep(state)!.key,
    targetIds: ["1"],
    redirectId,
  });
  return { state, run, refuse, replays, attack };
}
test("a lethal Mayor attack rejects its own or an unknown redirect seat without mutation (TB-MAYOR-01)", () => {
  for (const id of ["1", "nonexistent"]) {
    const g = game();
    assert.equal(g.refuse(g.attack(id)).status, "rejected");
    assert.equal(g.state.players["1"]!.alive, true);
    assert.equal(currentStep(g.state)?.roleId, "imp");
    g.run("completeNightStep", g.attack("none"));
    assert.equal(g.state.players["1"]!.alive, false);
    g.replays();
  }
});

test("choosing a real alternate Mayor victim retains all official protection options (TB-MAYOR-01)", () => {
  for (const target of ["2", "3", "4"]) {
    const g = game();
    g.run("completeNightStep", g.attack(target));
    assert.equal(g.state.players["1"]!.alive, true);
    if (target === "2") assert.equal(g.state.players["2"]!.alive, true, "healthy Soldier survives");
    else if (target === "3")
      assert.equal(
        g.state.deaths.filter((d) => d.playerId === "3").length,
        1,
        "dead target does not die again",
      );
    else assert.equal(g.state.players["4"]!.alive, false, "real unprotected target dies");
    g.replays();
  }
  const monk = game(undefined, true);
  monk.run("completeNightStep", monk.attack("4"));
  assert.equal(monk.state.players["1"]!.alive, true);
  assert.equal(monk.state.players["4"]!.alive, true, "Monk-protected target survives");
  monk.replays();
});

test("published old Mayor journals retain an invalid redirect as their recorded no-death outcome", () => {
  const g = game(ACQUIRED_WIDOW_RULESET_VERSION);
  g.run("completeNightStep", g.attack("nonexistent"));
  const step = g.state.night.queue.find((s) => s.roleId === "imp");
  assert.equal(step?.result?.noDeath, true);
  assert.equal(g.state.players["1"]!.alive, true);
  g.replays();
});
