import assert from "node:assert/strict";
import test from "node:test";
import { createGame } from "../model/state.ts";
import { badMoonRisingScript } from "../model/scripts.ts";
import type { Command } from "../model/types.ts";
import { stepReveal } from "../model/reveal.ts";
import { systemPorts } from "../model/ports.ts";
import {
  applyCommand,
  canonicalState,
  createRuntime,
  infoForStep,
  isImpaired,
  replay,
} from "./index.ts";
import { BMR_FIRST_DEATH_RULESET_VERSION } from "./command-versions.ts";

function game(demon = "po", version?: string, firstNightImpairmentFixture = false) {
  const assignment = {
    1: demon,
    2: "lunatic",
    3: "mastermind",
    4: "pacifist",
    5: "courtier",
    6: "gossip",
    7: "professor",
    8: "fool",
  };
  const state = createGame(8);
  const runtime = createRuntime();
  let id = 0;
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const result = applyCommand(
      state,
      {
        type,
        payload,
        id: "lunatic-report-" + ++id,
        at: "2030-01-01T00:00:00.000Z",
        ...(version ? { rulesetVersion: version } : {}),
      } as Command,
      runtime,
    );
    assert.equal(result.status, "allowed", JSON.stringify({ type, payload, result }));
  };
  const step = (roleId: string) => {
    const found = state.night.queue.find((s) => s.roleId === roleId && !s.done && !s.skipped);
    assert.ok(found, roleId);
    return found;
  };
  const close = (execute?: string) => {
    for (let guard = 0; guard < 30; guard++) {
      const active = state.night.queue.find((s) => !s.done && !s.skipped);
      if (!active) break;
      run(active.optional ? "skipStep" : "completeNightStep", { key: active.key });
    }
    run("endNight");
    if (execute) run("executeByDecision", { playerId: execute });
    run("endDay");
  };
  const startTurn = (targetIds: string[], courtier = false) => {
    const court = state.night.queue.find((s) => s.roleId === "courtier" && !s.done);
    if (court) {
      if (courtier) run("completeNightStep", { key: court.key, roleId: "lunatic" });
      else run("skipStep", { key: court.key });
    }
    run("completeNightStep", { key: step("lunatic").key, targetIds });
  };
  const finishTurn = () => {
    while (true) {
      const card = state.night.queue.find((s) => s.system === "lunatic" && !s.done && !s.skipped);
      if (!card) break;
      run("completeNightStep", { key: card.key });
    }
    run("completeNightStep", { key: step(demon).key, targetIds: ["4"], deathIds: [] });
    close();
  };
  const checkReplay = () => {
    const restored = replay(state.journal);
    assert.equal(restored.ok, true, JSON.stringify(restored));
    assert.deepEqual(canonicalState(restored.state), canonicalState(state));
  };
  run("bagUpdate", {
    patch: {
      script: badMoonRisingScript(),
      count: 8,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: ["sailor", "minstrel", "chambermaid"],
      lunaticShownId: demon,
      lunaticShownExplicit: true,
    },
  });
  run("startGame", { options: { assignment } });
  let intro:
    | { impaired: boolean; projected: string | null | undefined; recorded: unknown }
    | undefined;
  for (let guard = 0; guard < 30; guard++) {
    const active = state.night.queue.find((s) => !s.done && !s.skipped);
    if (!active) break;
    if (active.roleId === "lunatic") {
      // Ordinary BMR has no natural impairment before first-night Lunatic.
      // Synthetic correction state tests the defensive identity guard.
      if (firstNightImpairmentFixture)
        state.effects.push({
          id: "first-wake-impairment-control",
          kind: "drunk",
          sourceId: "5",
          targetId: "2",
          active: true,
          start: { phase: "night", number: 1 },
          expires: { phase: "night", number: 2 },
        });
      run("completeNightStep", { key: active.key, targetIds: [demon === "pukka" ? "4" : "3"] });
    } else if (active.system === "demoninfo") {
      const impaired = isImpaired(state, "2");
      const projected = infoForStep(
        state,
        active,
        {},
        { ...systemPorts, rulesetVersion: version },
      ).lunaticId;
      run("completeNightStep", { key: active.key });
      intro = {
        impaired,
        projected,
        recorded: state.night.queue.find((s) => s.key === active.key)?.given?.lunaticId,
      };
    } else if (active.roleId === "pukka")
      run("completeNightStep", { key: active.key, targetIds: ["2"] });
    else run(active.optional ? "skipStep" : "completeNightStep", { key: active.key });
  }
  close("4");
  return { state, run, step, startTurn, finishTurn, checkReplay, intro };
}

test("a drunk Lunatic keeps the pretend Po turn and charge, without revealing stale or new choices to the Demon (BMR-LUNATIC-01)", () => {
  const g = game();
  g.startTurn(["5"]);
  let card = g.state.night.queue.find((s) => s.system === "lunatic")!;
  assert.deepEqual(stepReveal(g.state, card)?.parts, [
    { kind: "player", playerId: "2" },
    { kind: "role", roleId: "lunatic" },
    { kind: "player", playerId: "5" },
  ]);
  assert.equal(g.state.players["2"].used.lunaticTargetNight, 2);
  g.finishTurn();
  for (const [night, targets] of [
    [3, ["6"]],
    [4, []],
    [5, ["4", "5", "6"]],
  ] as const) {
    g.startTurn([...targets], night === 3);
    assert.equal(isImpaired(g.state, "2"), true, "Courtier is still active");
    assert.equal(
      g.state.night.queue.some((s) => s.system === "lunatic"),
      false,
    );
    const info = infoForStep(g.state, g.step("po"));
    assert.equal(info.textKey, "note.bmr.lunaticReportSuppressed");
    assert.equal(info.textVars, undefined, "no recipient identity or target is in this report");
    assert.equal(
      g.state.players["2"].used.lunaticTarget,
      "5",
      "previous healthy choice stays historical",
    );
    assert.equal(g.state.players["2"].used.lunaticTargetNight, 2);
    assert.equal(g.state.players["2"].used.lunaticReportSuppressedNight, night);
    assert.deepEqual(g.state.night.queue.find((s) => s.roleId === "lunatic")?.targetIds, targets);
    assert.equal(g.state.players["2"].used.poNoOne, targets.length === 0);
    g.finishTurn();
  }
  assert.equal(isImpaired(g.state, "2"), false);
  g.startTurn(["6"]);
  card = g.state.night.queue.find((s) => s.system === "lunatic")!;
  assert.deepEqual(stepReveal(g.state, card)?.parts.at(-1), { kind: "player", playerId: "6" });
  assert.equal(g.state.players["2"].used.lunaticTargetNight, 6);
  assert.equal(infoForStep(g.state, g.step("po")).textKey, "note.bmr.lunaticReport");
  g.finishTurn();
  g.checkReplay();
});

test("a Pukka-poisoned Lunatic still chooses but sends no report (BMR-LUNATIC-01)", () => {
  const g = game("pukka");
  assert.equal(isImpaired(g.state, "2"), true);
  g.startTurn(["6"]);
  assert.equal(
    g.state.night.queue.some((s) => s.system === "lunatic"),
    false,
  );
  assert.equal(infoForStep(g.state, g.step("pukka")).textKey, "note.bmr.lunaticReportSuppressed");
  assert.equal(g.state.players["2"].used.lunaticTargetNight, 1);
  g.finishTurn();
  assert.equal(g.state.players["2"].alive, false, "normal Pukka death remains effective");
  g.checkReplay();
});

test("earlier Lunatic journals replay their original report despite impairment (BMR-LUNATIC-01)", () => {
  const old = game("po", BMR_FIRST_DEATH_RULESET_VERSION);
  old.startTurn(["6"], true);
  assert.equal(isImpaired(old.state, "2"), true);
  const card = old.state.night.queue.find((s) => s.system === "lunatic")!;
  assert.deepEqual(stepReveal(old.state, card)?.parts.at(-1), { kind: "player", playerId: "6" });
  assert.equal(old.state.players["2"].used.lunaticReportSuppressedNight, undefined);
  old.finishTurn();
  old.checkReplay();
});

test("first-night introduction omits an impaired Lunatic in a synthetic correction control, preserves old behavior and healthy replay (BMR-LUNATIC-01)", () => {
  for (const version of [undefined, BMR_FIRST_DEATH_RULESET_VERSION]) {
    const g = game("po", version, true),
      expected = version ? "2" : null;
    assert.deepEqual(g.intro, { impaired: true, projected: expected, recorded: expected });
  }
  const healthy = game();
  assert.deepEqual(healthy.intro, { impaired: false, projected: "2", recorded: "2" });
  healthy.checkReplay();
});

test("impaired Lunatic report remains host-only across a returned Grandmother's prewake and the resumed Shabaloth attack (BMR-LUNATIC-01, BMR-SHABALOTH-01)", () => {
  const assignment = {
    1: "shabaloth",
    2: "lunatic",
    3: "mastermind",
    4: "grandmother",
    5: "courtier",
    6: "pacifist",
    7: "gossip",
    8: "professor",
  };
  const state = createGame(8),
    runtime = createRuntime();
  let id = 0;
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const r = applyCommand(
      state,
      { id: "combined-lunatic-" + ++id, type, payload, at: "2030-01-01T00:00:00Z" } as Command,
      runtime,
    );
    assert.equal(r.status, "allowed", JSON.stringify(r));
  };
  const step = (roleId: string) => {
    const found = state.night.queue.find((s) => s.roleId === roleId && !s.done && !s.skipped);
    assert.ok(found, roleId);
    return found;
  };
  const finish = () => {
    while (true) {
      const s = state.night.queue.find((s) => !s.done && !s.skipped);
      if (!s) break;
      if (s.roleId === "grandmother" && state.night.number === 1)
        run("completeNightStep", { key: s.key, targetIds: ["6"] });
      else if (s.roleId === "lunatic" && state.night.number === 1)
        run("completeNightStep", { key: s.key, targetIds: ["3"] });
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
      bluffs: ["sailor", "minstrel", "chambermaid"],
      lunaticShownId: "shabaloth",
      lunaticShownExplicit: true,
    },
  });
  run("startGame", { options: { assignment } });
  finish();
  run("skipStep", { key: step("courtier").key });
  run("completeNightStep", { key: step("lunatic").key, targetIds: ["5", "7"] });
  const card = state.night.queue.find((s) => s.system === "lunatic")!;
  run("completeNightStep", { key: card.key });
  run("completeNightStep", {
    key: step("shabaloth").key,
    targetIds: ["4", "8"],
    deathIds: ["4", "8"],
  });
  finish();
  run("completeNightStep", { key: step("courtier").key, roleId: "lunatic" });
  run("completeNightStep", { key: step("lunatic").key, targetIds: ["6", "7"] });
  assert.equal(isImpaired(state, "2"), true);
  assert.equal(
    state.night.queue.some((s) => s.system === "lunatic"),
    false,
  );
  const shab = step("shabaloth");
  assert.equal(infoForStep(state, shab).textKey, "note.bmr.lunaticReportSuppressed");
  run("recordBmrOutcome", { stepKey: shab.key, options: { resurrectId: "4" } });
  const grandma = step("grandmother");
  assert.equal(infoForStep(state, grandma, { targetIds: ["5"] }).roleId, "courtier");
  run("completeNightStep", { key: grandma.key, targetIds: ["5"] });
  assert.equal(state.setup.grandmotherId, "5");
  assert.equal(infoForStep(state, step("shabaloth")).textKey, "note.bmr.lunaticReportSuppressed");
  assert.equal(infoForStep(state, step("shabaloth")).textVars, undefined);
  run("completeNightStep", {
    key: step("shabaloth").key,
    targetIds: ["6", "7"],
    deathIds: ["6", "7"],
  });
  assert.equal(state.players["4"].alive, true);
  assert.equal(state.players["2"].used.lunaticTargetNight, 2);
  const result = replay(state.journal);
  assert.ok(result.ok);
  assert.deepEqual(canonicalState(result.state), canonicalState(state));
});
