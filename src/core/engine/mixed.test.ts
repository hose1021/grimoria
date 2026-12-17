import assert from "node:assert/strict";
import test from "node:test";

import {
  BORROWED_MINSTREL_RULESET_VERSION,
  BOUNTY_HUNTER_VORTOX_RULESET_VERSION,
  DEMON_PROTECTION_RULESET_VERSION,
  HARPY_MADNESS_RULESET_VERSION,
  JUGGLER_HOLDER_DAY_RULESET_VERSION,
  MIXED_AND_DAY_ACTION_RULESET_VERSION,
  MIXED_REPLACEMENT_WAKE_RULESET_VERSION,
  LATE_TWIN_WIN_RULESET_VERSION,
  MINSTREL_EXECUTION_CYCLE_RULESET_VERSION,
  RULESET_VERSION,
  PUKKA_PROTECTED_POISON_RULESET_VERSION,
  SV_MAYOR_REDIRECT_RULESET_VERSION,
  VIGORMORTIS_MONK_CHOICE_RULESET_VERSION,
} from "./command-versions.ts";
import { journalIntegrity } from "./import-integrity.ts";
import { systemPorts } from "../model/ports.ts";
import { bmrCannotDie, isImpaired } from "./effects.ts";
import { effectGraph } from "../model/effect-graph.ts";
import { minionRetainsAbility } from "./retention.ts";
import { reconcileNoDashiiPoison, reconcileVigormortisPoison } from "./sv.ts";
import {
  appendConditionalSteps,
  applyCommand,
  buildNightQueue,
  canonicalState,
  checkWin,
  completeStep,
  createRuntime,
  currentStep,
  dayAt,
  endNight,
  infoForStep,
  kill,
  recordSvOutcome,
  replay,
  resolveDemonDeath,
  setupErrors,
  startNight,
} from "./index.ts";
import { buildMixedNightQueue } from "./night.ts";
import { moduleInfoForStep } from "./information.ts";
import { buildSvNightQueue, svInfoForStep } from "./sv.ts";
import { roleModule } from "../roles/registry.ts";
import { createGame, exportGame, importGame } from "../model/state.ts";
import { nightOrderRank } from "../model/night-order.ts";
import { roleTeam } from "../model/rules.ts";
import { defineScript, scriptCompatibility } from "../model/script-definition.ts";
import type { Command, GameState, NightStep, RoleId } from "../model/types.ts";
import type { Effect, Script } from "../model/types.ts";

// One pool, three editions, no official jinx. Every character is `verified`
// and every interaction is the shared mechanic, not a pair-specific rule.
const MIXED_SCRIPT: Script = {
  id: "custom-mixed-proof",
  name: "Mixed proof",
  edition: "custom",
  source: "file",
  roles: [
    "soldier",
    "monk",
    "sailor",
    "courtier",
    "clockmaker",
    "poisoner",
    "imp",
    "ravenkeeper",
    "oracle",
    "tealady",
  ],
};

const ASSIGNMENT = {
  "1": "soldier",
  "2": "monk",
  "3": "sailor",
  "4": "courtier",
  "5": "clockmaker",
  "6": "poisoner",
  "7": "imp",
};

const AT = "2030-01-01T00:00:00.000Z";

function startMixedGame(
  script: Script = MIXED_SCRIPT,
  assignment: Record<string, RoleId> = ASSIGNMENT,
  bluffs: RoleId[] = ["ravenkeeper", "oracle", "tealady"],
  rulesetVersion = RULESET_VERSION,
) {
  const count = Object.keys(assignment).length;
  const state = createGame(count);
  const runtime = createRuntime();
  let sent = 0;
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const result = applyCommand(
      state,
      { id: "mixed-" + ++sent, type, payload, at: AT, rulesetVersion } as Command,
      runtime,
    );
    assert.equal(result.status, "allowed", type + ": " + JSON.stringify(result));
    return result;
  };
  run("bagUpdate", {
    patch: {
      script,
      count,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs,
    },
  });
  run("startGame", { options: { assignment } });
  return { state, runtime, run };
}

// #894: seven seats, no optional wakes before the transformation. Keep the
// command path (including both private introductions and the handoff) real.
function mixedPitHagNight(roleId: RoleId, version = RULESET_VERSION) {
  const assignment: Record<string, RoleId> = {
    1: "artist",
    2: "savant",
    3: "soldier",
    4: "fisherman",
    5: "banshee",
    6: "pithag",
    7: "imp",
  };
  const bluffs = ["ravenkeeper", "washerwoman", "chef"];
  const { state, run } = startMixedGame(
    { ...MIXED_SCRIPT, roles: [...Object.values(assignment), ...bluffs, roleId] },
    assignment,
    bluffs,
    version,
  );
  assert.equal(state.script.manualOnly, false);
  for (const step of state.night.queue.slice()) run("completeNightStep", { key: step.key });
  run("endNight");
  run("endDay");
  const pit = currentStep(state);
  assert.equal(pit?.roleId, "pithag");
  run("completeNightStep", { key: pit!.key, targetIds: ["3"], roleId, deathIds: [] });
  assert.equal(state.players["3"].roleId, roleId);
  const card = currentStep(state);
  assert.equal(card?.system, "rolechange");
  assert.equal(card?.actorId, "3");
  run("completeNightStep", { key: card!.key });
  const imp = currentStep(state);
  assert.equal(imp?.roleId, "imp");
  run("completeNightStep", { key: imp!.key, targetIds: ["1"] });
  assert.equal(journalIntegrity(state), null);
  return { state, run };
}

function remainingWakes(state: GameState) {
  return state.night.queue.filter((step) => !step.done && !step.skipped);
}

test("a mixed Pit-Hag replacement takes its native future wake just once (SNV-PITHAG-01, MIXED-QUEUE-01)", () => {
  for (const roleId of ["empath", "balloonist", "chambermaid", "dreamer", "oracle"]) {
    const { state, run } = mixedPitHagNight(roleId);
    const wakes = remainingWakes(state);
    assert.deepEqual(
      wakes.map((step) => [step.roleId, step.actorId, step.order]),
      [[roleId, "3", nightOrderRank(roleId, 2)]],
      roleId,
    );
    // Compare the native shape, not just the name. A stray sv flag sends
    // a foreign role's answers through the wrong validation and resolver.
    const native = buildMixedNightQueue(structuredClone(state)).find(
      (step) => step.roleId === roleId && step.actorId === "3",
    );
    assert.ok(native);
    assert.deepEqual(wakes[0], native);
    if (roleId === "dreamer" || roleId === "oracle") continue;
    const targetIds = roleId === "chambermaid" ? ["6", "7"] : [];
    const info = infoForStep(state, wakes[0]!, { targetIds });
    const given =
      roleId === "balloonist"
        ? { kind: "player", value: "2" }
        : { kind: "number", value: roleId === "chambermaid" ? 2 : 0 };
    assert.equal(info.kind, given.kind);
    if (given.kind === "number") assert.equal(info.value, given.value);
    run("completeNightStep", { key: wakes[0]!.key, targetIds, given });
    assert.deepEqual(remainingWakes(state), []);
    run("endNight");
    assert.equal(journalIntegrity(state), null);
  }
});

test("mixed Pit-Hag keeps existing S&V Demon wake behavior until the outcome is supported (SNV-PITHAG-01)", () => {
  for (const roleId of ["nodashii", "vortox", "fanggu", "vigormortis"]) {
    const before = mixedPitHagNight(roleId, BOUNTY_HUNTER_VORTOX_RULESET_VERSION);
    const updated = mixedPitHagNight(roleId, MIXED_REPLACEMENT_WAKE_RULESET_VERSION);
    assert.deepEqual(
      updated.state.night.queue.map((step) => [step.key, step.order, step.arbitraryDeaths]),
      before.state.night.queue.map((step) => [step.key, step.order, step.arbitraryDeaths]),
      roleId,
    );
    assert.deepEqual(remainingWakes(updated.state), []);
    updated.run("endNight");
    assert.equal(journalIntegrity(updated.state), null);
  }
});

test("a mixed Pit-Hag leaves non-S&V Demon deaths to the host on the creation night (SNV-PITHAG-01)", async (t) => {
  for (const roleId of ["imp", "po", "shabaloth", "zombuul", "pukka", "alhadikhia"]) {
    await t.test(roleId, () => {
      for (const deathIds of [[], ["4"]]) {
        const assignment: Record<string, RoleId> = {
          1: "artist",
          2: "savant",
          3: "soldier",
          4: "fisherman",
          5: "banshee",
          6: "pithag",
          7: roleId === "imp" ? "nodashii" : "imp",
        };
        const bluffs = ["ravenkeeper", "washerwoman", "chef"];
        const { state, run } = startMixedGame(
          { ...MIXED_SCRIPT, roles: [...Object.values(assignment), ...bluffs, roleId] },
          assignment,
          bluffs,
        );
        assert.equal(state.script.manualOnly, false);
        for (const step of state.night.queue.slice()) run("completeNightStep", { key: step.key });
        run("endNight");
        run("endDay");

        const pit = currentStep(state);
        assert.equal(pit?.roleId, "pithag");
        run("completeNightStep", { key: pit!.key, targetIds: ["7"], roleId, deathIds });
        assert.equal(state.players["7"].roleId, roleId);
        const card = currentStep(state);
        assert.equal(card?.system, "rolechange");
        assert.equal(card?.actorId, "7");
        run("completeNightStep", { key: card!.key });
        assert.deepEqual(remainingWakes(state), [], "no extra Demon outcome on its creation night");
        assert.deepEqual(
          state.deaths.map(({ playerId, ability, demon }) => [playerId, ability, demon]),
          deathIds.map((id) => [id, "pithag", false]),
          "the host may mark no death or a separate Pit-Hag death",
        );
        run("endNight");
        run("endDay");

        const next = remainingWakes(state).find(
          (step) => step.actorId === "7" && step.roleId === roleId,
        );
        assert.ok(next, "the new Demon acts normally the following night");
        assert.equal(next.arbitraryDeaths, undefined);
        const imported = importGame(exportGame(state));
        assert.ok(imported.ok);
        assert.equal(journalIntegrity(imported.state), null);
        assert.deepEqual(canonicalState(imported.state), canonicalState(state));
      }
    });
  }
});

test("a mixed Pit-Hag does not repeat passed slots or invent conditional wakes (SNV-PITHAG-01)", () => {
  for (const roleId of ["monk", "poisoner", "undertaker"]) {
    const { state, run } = mixedPitHagNight(roleId);
    assert.deepEqual(remainingWakes(state), [], roleId);
    run("endNight");
    assert.equal(journalIntegrity(state), null);
  }
});

test("a v1.0.0 mixed Pit-Hag journal keeps the original omitted wake (SNV-PITHAG-01)", () => {
  for (const version of [
    PUKKA_PROTECTED_POISON_RULESET_VERSION,
    BOUNTY_HUNTER_VORTOX_RULESET_VERSION,
  ]) {
    for (const roleId of [
      "empath",
      "nodashii",
      "po",
      "shabaloth",
      "zombuul",
      "pukka",
      "alhadikhia",
    ]) {
      const { state, run } = mixedPitHagNight(roleId, version);
      assert.deepEqual(
        state.night.queue.map((step) => step.key),
        ["n2-4-pithag-6", "n2-11.05-rolechange-3", "n2-3-imp-7"],
      );
      run("endNight");
      const imported = importGame(exportGame(state));
      assert.ok(imported.ok);
      assert.equal(journalIntegrity(imported.state), null);
      assert.deepEqual(canonicalState(imported.state), canonicalState(state));
    }
  }
});

test("a mixed Snake Charmer exchange transfers the upcoming Imp wake, not a second charm (SNV-SNAKECHARMER-01)", () => {
  const assignment = {
    1: "artist",
    2: "savant",
    3: "snakecharmer",
    4: "fisherman",
    5: "banshee",
    6: "pithag",
    7: "imp",
  };
  const bluffs = ["ravenkeeper", "washerwoman", "chef"];
  const { state, run } = startMixedGame(
    { ...MIXED_SCRIPT, roles: [...Object.values(assignment), ...bluffs] },
    assignment,
    bluffs,
  );
  for (const step of state.night.queue.slice()) {
    run("completeNightStep", {
      key: step.key,
      targetIds: step.roleId === "snakecharmer" ? ["1"] : [],
    });
  }
  run("endNight");
  run("endDay");
  const charmer = currentStep(state);
  assert.equal(charmer?.roleId, "snakecharmer");
  run("completeNightStep", { key: charmer!.key, targetIds: ["7"] });
  assert.deepEqual(
    remainingWakes(state)
      .filter((step) => !step.system)
      .map((step) => [step.roleId, step.actorId]),
    [
      ["pithag", "6"],
      ["imp", "3"],
    ],
  );
  assert.equal(journalIntegrity(state), null);
});

test("a mixed Barber exchange moves the remaining Empath wake to its new holder (SNV-BARBER-01)", () => {
  const assignment = {
    1: "barber",
    2: "soldier",
    3: "empath",
    4: "fisherman",
    5: "banshee",
    6: "pithag",
    7: "imp",
    8: "artist",
  };
  const bluffs = ["ravenkeeper", "washerwoman", "chef"];
  const { state, run } = startMixedGame(
    { ...MIXED_SCRIPT, roles: [...Object.values(assignment), ...bluffs] },
    assignment,
    bluffs,
  );
  for (const step of state.night.queue.slice()) {
    if (step.roleId === "empath")
      run("completeNightStep", { key: step.key, given: { kind: "number", value: 0 } });
    else run("completeNightStep", { key: step.key });
  }
  run("endNight");
  run("endDay");
  run("completeNightStep", { key: currentStep(state)!.key, targetIds: ["2"], roleId: "soldier" });
  run("completeNightStep", { key: currentStep(state)!.key, targetIds: ["1"] });
  const barber = currentStep(state);
  assert.equal(barber?.roleId, "barber");
  run("completeNightStep", { key: barber!.key, targetIds: ["2", "3"] });
  assert.deepEqual(
    remainingWakes(state).map((step) => [step.roleId || step.system, step.actorId]),
    [
      ["rolechange", "2"],
      ["rolechange", "3"],
      ["empath", "2"],
    ],
  );
  assert.equal(journalIntegrity(state), null);
});

test("a certified mixed script composes one official queue across TB, BMR and S&V (MIXED-QUEUE-01)", () => {
  const { state } = startMixedGame();
  assert.equal(state.phase, "night");
  assert.equal(state.script.manualOnly, false, "a certified mixed script is automatic");
  const roles = state.night.queue.map((step) => step.roleId || step.system);
  assert.deepEqual(roles, [
    "minioninfo",
    "demoninfo",
    "sailor",
    "poisoner",
    "courtier",
    "clockmaker",
  ]);
  const byRole = (id: string) => state.night.queue.find((step) => step.roleId === id);
  assert.equal(byRole("sailor")?.bmr, true);
  assert.equal(byRole("courtier")?.sv, undefined);
  assert.equal(byRole("clockmaker")?.sv, true);
  assert.equal(byRole("poisoner")?.bmr, undefined, "a TB role keeps the shared shape");
  const orders = state.night.queue.map((step) => step.order);
  assert.deepEqual(
    orders,
    [...orders].sort((a, b) => Number(a) - Number(b)),
    "the queue is in official order",
  );
});

test("cross-edition abilities apply through the same effect graph and replay (MIXED-EFFECT-01)", () => {
  const { state, runtime, run } = startMixedGame();
  const step = (id: string) => {
    const found = state.night.queue.find(
      (candidate) => candidate.roleId === id || candidate.system === id,
    );
    assert.ok(found, id + " has no step");
    return found;
  };
  run("completeNightStep", { key: step("minioninfo").key });
  run("completeNightStep", { key: step("demoninfo").key });
  // Sailor (BMR) makes the Clockmaker (S&V) drunk.
  run("completeNightStep", { key: step("sailor").key, targetIds: ["5"], drunkId: "5" });
  assert.equal(isImpaired(state, "5"), true, "the Sailor's drunk lands across editions");
  // Poisoner (TB) poisons the Sailor (BMR).
  run("completeNightStep", { key: step("poisoner").key, targetIds: ["3"] });
  assert.equal(isImpaired(state, "3"), true, "the Poisoner's poison lands across editions");
  // Courtier (BMR) makes every Monk (TB) drunk for three nights.
  run("completeNightStep", { key: step("courtier").key, roleId: "monk" });
  assert.equal(isImpaired(state, "2"), true, "the Courtier's drunk names a TB character");
  // Clockmaker (S&V) learns the distance from the Demon to the nearest Minion.
  run("completeNightStep", {
    key: step("clockmaker").key,
    given: { kind: "number", value: 1 },
  });
  assert.deepEqual(step("clockmaker").given, { kind: "number", value: 1 });

  run("endNight");
  assert.equal(state.phase, "day");
  run("endDay");
  assert.equal(state.phase, "night");
  assert.equal(state.night.number, 2);
  assert.deepEqual(
    state.night.queue.map((entry) => entry.roleId || entry.system),
    ["sailor", "poisoner", "monk", "imp"],
    "night two composes the same editions and keeps the official order",
  );

  const replayed = replay(state.journal, runtime);
  assert.equal(replayed.ok, true, JSON.stringify(replayed));
  if (replayed.ok) {
    assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
  }
});

test("a Philosopher with the Minstrel ability makes the other seats drunk until dusk tomorrow (BMR-MINSTREL-01, SNV-PHILOSOPHER-02)", () => {
  for (const [native, version, triggers] of [
    [false, RULESET_VERSION, true],
    [true, RULESET_VERSION, true],
    [false, SV_MAYOR_REDIRECT_RULESET_VERSION, false],
    [false, BORROWED_MINSTREL_RULESET_VERSION, true],
    [false, JUGGLER_HOLDER_DAY_RULESET_VERSION, false],
  ] as const) {
    const assignment = {
      "1": "philosopher",
      "2": "soldier",
      "3": "mayor",
      "4": native ? "minstrel" : "ravenkeeper",
      "5": "monk",
      "6": "scarletwoman",
      "7": "imp",
    };
    const bluffs = [native ? "ravenkeeper" : "minstrel", "artist", "slayer"];
    const script: Script = {
      id: "custom-mixed-minstrel",
      name: "Borrowed Minstrel",
      edition: "custom",
      source: "file",
      roles: [...Object.values(assignment), ...bluffs],
    };
    const { state, runtime, run } = startMixedGame(script, assignment, bluffs, version);
    assert.equal(state.script.manualOnly, false);
    for (let step = currentStep(state); step; step = currentStep(state)) {
      run("completeNightStep", {
        key: step.key,
        ...(step.roleId === "philosopher" ? { roleId: "minstrel" } : {}),
      });
    }
    run("endNight");
    assert.equal(state.players["1"].used.philosopherAbility, "minstrel");
    assert.equal(isImpaired(state, "1"), false);
    if (native) assert.ok(isImpaired(state, "4"), "borrowing makes the native Minstrel drunk");

    run("executeByDecision", { playerId: "6" });
    assert.equal(state.players["6"].alive, false);
    const drinks = state.effects.filter(
      (effect) => effect.kind === "drunk" && effect.start.phase === "day",
    );
    const others = state.order.filter((id) => id !== "1");
    assert.deepEqual(
      drinks.map((effect) => effect.targetId),
      triggers ? others : [],
    );
    if (triggers) {
      for (const drink of drinks) {
        assert.equal(drink.sourceId, "1");
        assert.equal(isImpaired(state, drink.targetId!), true);
      }
      assert.equal(isImpaired(state, "1"), false);
      run("endDay");
      assert.equal(isImpaired(state, "7"), true, "the Demon is drunk on night two");
      for (let step = currentStep(state); step; step = currentStep(state)) {
        run("completeNightStep", {
          key: step.key,
          targetIds: step.roleId === "imp" ? ["5"] : ["2"],
        });
      }
      run("endNight");
      assert.ok(state.players["5"].alive, "the drunk Imp did not kill their target");
      assert.equal(isImpaired(state, "7"), true, "the effect lasts through day two");
      run("endDay");
      assert.equal(isImpaired(state, "7"), false, "the Demon is sober at the start of night three");
    }
    const rebuilt = replay(state.journal, runtime);
    assert.ok(rebuilt.ok, JSON.stringify(rebuilt));
    assert.deepEqual(canonicalState(rebuilt.state), canonicalState(state));
  }
});

test("the native Minstrel resolves when an execution suspends poison on a borrowed Minstrel (BMR-MINSTREL-01, SNV-PHILOSOPHER-02, SYS-EFFECTS-04)", () => {
  const assignment = {
    "1": "philosopher",
    "2": "soldier",
    "3": "mayor",
    "4": "minstrel",
    "5": "monk",
    "6": "scarletwoman",
    "7": "imp",
    "8": "poisoner",
    "9": "ravenkeeper",
    "10": "slayer",
  };
  const bluffs = ["artist", "chef", "tealady"];
  const script: Script = {
    id: "custom-mixed-minstrel-cycle",
    name: "Minstrel and Poisoner",
    edition: "custom",
    source: "file",
    roles: [...Object.values(assignment), ...bluffs],
  };
  for (const version of [RULESET_VERSION, MIXED_AND_DAY_ACTION_RULESET_VERSION]) {
    const { state, runtime, run } = startMixedGame(script, assignment, bluffs, version);
    assert.equal(state.script.manualOnly, false);
    for (const night of [1, 2]) {
      for (let step = currentStep(state); step; step = currentStep(state)) {
        const targets =
          step.roleId === "poisoner"
            ? [night === 1 ? "2" : "1"]
            : step.roleId === "imp"
              ? ["10"]
              : step.roleId === "monk"
                ? ["3"]
                : undefined;
        run("completeNightStep", {
          key: step.key,
          ...(step.roleId === "philosopher" ? { roleId: "minstrel" } : {}),
          ...(targets ? { targetIds: targets } : {}),
        });
      }
      run("endNight");
      if (night === 1) run("endDay");
    }

    assert.equal(state.players["1"].used.philosopherAbility, "minstrel");
    assert.ok(isImpaired(state, "1"), "the Philosopher is poisoned before the execution");
    assert.equal(isImpaired(state, "4"), false, "the native Minstrel is sober");
    if (version === MIXED_AND_DAY_ACTION_RULESET_VERSION) {
      const before = canonicalState(state);
      const execution = applyCommand(
        state,
        {
          id: "legacy-minstrel-execution",
          type: "executeByDecision",
          payload: { playerId: "6" },
          at: AT,
          rulesetVersion: version,
        },
        runtime,
      );
      assert.equal(execution.status, "rejected");
      assert.equal(execution.errorCode, "CYCLIC_EFFECT_DEPENDENCY");
      assert.deepEqual(canonicalState(state), before);
      continue;
    }

    run("executeByDecision", { playerId: "6" });
    assert.equal(state.players["6"].alive, false);
    assert.equal(isImpaired(state, "4"), false, "the native Minstrel remains sober");
    assert.ok(isImpaired(state, "1"), "the Philosopher is now drunk");
    assert.ok(isImpaired(state, "8"), "the Minstrel makes the Poisoner drunk");
    const graph = effectGraph(state);
    if (!graph.ok) assert.fail(JSON.stringify(graph));
    assert.equal(graph.activePoison.size, 0, "the Poisoner's effect is suspended");
    const afterExpiry = effectGraph(state, { phase: "night", number: 4 });
    if (!afterExpiry.ok) assert.fail(JSON.stringify(afterExpiry));
    assert.equal(afterExpiry.impaired.has("1"), false);
    assert.equal(afterExpiry.impaired.has("8"), false);
    assert.ok(afterExpiry.impaired.has("4"), "the copied ability resumes after dusk");
    const rebuilt = replay(state.journal, runtime);
    assert.ok(rebuilt.ok, JSON.stringify(rebuilt));
    assert.deepEqual(canonicalState(rebuilt.state), canonicalState(state));
  }
});

test("an unknown character stays explicitly unsupported (MIXED-SAFETY-01)", () => {
  const state = createGame(7);
  const runtime = createRuntime();
  const bag = ["chef", "empath", "soldier", "ravenkeeper", "klutz", "scarletwoman", "fanggu"];
  const script: Script = {
    id: "custom-mixed-unknown",
    name: "Mixed with an unknown character",
    edition: "custom",
    source: "file",
    roles: [...bag, "notarole"],
  };
  const update = applyCommand(
    state,
    {
      id: "unknown-bag",
      type: "bagUpdate",
      payload: {
        patch: {
          script,
          count: 7,
          resetRoster: true,
          roles: bag,
          bluffs: ["oracle", "tealady", "monk"],
        },
      },
    },
    runtime,
  );
  assert.equal(update.status, "rejected");
  assert.match(JSON.stringify(update), /notarole/);
});

test("the Scarlet Woman inherits the dead Demon's character, not the Imp (MIXED-SUCCESSION-01)", () => {
  const state = createGame(7);
  state.script = {
    id: "custom-mixed-succession",
    name: "Mixed succession",
    edition: "custom",
    roles: ["po", "scarletwoman", "soldier", "monk", "chef", "empath", "clockmaker"],
  };
  state.scriptId = state.script.id;
  state.setup.count = 7;
  state.setup.roles = state.script.roles.slice();
  state.players["1"].roleId = "po";
  state.players["2"].roleId = "scarletwoman";
  state.players["3"].roleId = "soldier";
  state.players["4"].roleId = "monk";
  state.players["5"].roleId = "chef";
  state.players["6"].roleId = "empath";
  state.players["7"].roleId = "clockmaker";
  state.players["1"].alive = false;
  const outcome = resolveDemonDeath(state, {
    playerId: "1",
    roleId: "po",
    cause: "execution",
    livingBefore: 7,
  });
  assert.equal(outcome.inherited, true);
  assert.equal(state.players["2"].roleId, "po", "the heir keeps the dead Demon's character");
  assert.equal(state.players["2"].shownRoleId, "po");
  assert.equal(state.night.demonChanged, true);
});

test("the No Dashii poison respects Soldier and Monk protection (MIXED-PROTECTION-01)", () => {
  const state = createGame(5);
  state.script = {
    id: "custom-mixed-protection",
    name: "Mixed protection",
    edition: "custom",
    roles: ["soldier", "nodashii", "chef", "monk", "empath"],
  };
  state.scriptId = state.script.id;
  state.setup.count = 5;
  state.setup.roles = state.script.roles.slice();
  state.phase = "night";
  state.night.number = 1;
  state.players["1"].roleId = "soldier";
  state.players["2"].roleId = "nodashii";
  state.players["3"].roleId = "chef";
  state.players["4"].roleId = "monk";
  state.players["5"].roleId = "empath";
  const at = { phase: "night" as const, number: 1 };
  state.effects.push({
    id: "eff-monk-chef",
    kind: "protected",
    sourceId: "4",
    targetId: "3",
    start: at,
    expires: { phase: "night", number: 2 },
    active: true,
  } as Effect);
  reconcileNoDashiiPoison(state);
  assert.equal(isImpaired(state, "1", at), false, "the Soldier is safe from the Demon's poison");
  assert.equal(isImpaired(state, "3", at), false, "the Monk's protection stops the poison");
  assert.equal(
    state.effects.some((effect) => effect.nodashii === true && effect.targetId === "1"),
    false,
  );
});

test("a Drunk shown an S&V townsfolk wakes on that role's step (MIXED-DRUNK-01)", () => {
  const state = createGame(6);
  const runtime = createRuntime();
  const script: Script = {
    id: "custom-mixed-drunk",
    name: "Mixed Drunk",
    edition: "custom",
    source: "file",
    roles: ["sailor", "soldier", "monk", "drunk", "poisoner", "imp", "clockmaker"],
  };
  const bag = ["sailor", "soldier", "monk", "drunk", "poisoner", "imp"];
  const update = applyCommand(
    state,
    {
      id: "drunk-bag",
      type: "bagUpdate",
      payload: {
        patch: {
          script,
          count: 6,
          resetRoster: true,
          roles: bag,
          drunkShownId: "clockmaker",
        },
      },
    },
    runtime,
  );
  assert.equal(update.status, "allowed", JSON.stringify(update));
  const started = applyCommand(
    state,
    {
      id: "drunk-start",
      type: "startGame",
      payload: {
        options: {
          assignment: {
            "1": "sailor",
            "2": "soldier",
            "3": "monk",
            "4": "drunk",
            "5": "poisoner",
            "6": "imp",
          },
        },
      },
    },
    runtime,
  );
  assert.equal(started.status, "allowed", JSON.stringify(started));
  const clockmaker = state.night.queue.find((step) => step.roleId === "clockmaker");
  assert.ok(clockmaker, "the Drunk's shown role contributes its step");
  assert.equal(clockmaker.actorId, "4");
});

function mixedDemonState(firstRole: RoleId = "monk", demon: RoleId = "vortox"): GameState {
  const assignment: Record<string, RoleId> = {
    "1": firstRole,
    "2": "soldier",
    "3": "chef",
    "4": "empath",
    "5": "clockmaker",
    "6": demon,
    "7": "poisoner",
  };
  const roles = Object.values(assignment);
  const state = createGame(7);
  state.script = {
    id: "custom-mixed-protection",
    name: "Mixed protection",
    edition: "custom",
    source: "file",
    roles,
  };
  state.scriptId = state.script.id;
  state.setup.count = 7;
  state.setup.roles = roles.slice();
  state.phase = "night";
  state.night.number = 2;
  for (const [id, roleId] of Object.entries(assignment)) {
    const player = state.players[id];
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.team = roleTeam(roleId) === "minion" || roleTeam(roleId) === "demon" ? "evil" : "good";
  }
  state.night.queue = buildMixedNightQueue(state);
  return state;
}

test("a Minion killed by a redirected Vigormortis attack retains its ability and poisons the chosen neighbour (TB-MAYOR-01, SNV-VIGORMORTIS-01)", () => {
  const state = mixedDemonState("mayor", "vigormortis");
  const step = state.night.queue.find((entry) => entry.roleId === "vigormortis");
  assert.ok(step);
  const outcome = applyCommand(state, {
    id: "redirect-vigormortis",
    type: "completeNightStep",
    payload: { key: step.key, targetIds: ["1"], deathIds: ["1"], redirectId: "7", poisonId: "5" },
  });
  assert.equal(outcome.status, "allowed", JSON.stringify(outcome));
  assert.equal(state.players["1"].alive, true, "the Mayor survives");
  assert.equal(state.players["7"].alive, false, "the Poisoner dies instead");
  assert.equal(minionRetainsAbility(state, "7"), true);
  assert.equal(isImpaired(state, "5"), true, "the chosen Clockmaker neighbour is poisoned");
  assert.equal(isImpaired(state, "1"), false, "the other eligible neighbour remains healthy");
});

test("the No Dashii can kill its poisoned Mayor neighbour without a redirect (TB-MAYOR-01, SNV-NODASHII-01)", () => {
  const state = mixedDemonState("mayor", "nodashii");
  reconcileNoDashiiPoison(state);
  assert.equal(isImpaired(state, "1"), true);
  const step = state.night.queue.find((entry) => entry.roleId === "nodashii");
  assert.ok(step);
  const outcome = applyCommand(state, {
    id: "poisoned-mayor",
    type: "completeNightStep",
    payload: { key: step.key, targetIds: ["1"], deathIds: ["1"] },
  });
  assert.equal(outcome.status, "allowed", JSON.stringify(outcome));
  assert.equal(state.players["1"].alive, false);
});

test("a mixed S&V Demon respects the Monk and the Soldier (MIXED-PROTECTION-02)", () => {
  const at = { phase: "night" as const, number: 2 };
  const monkState = mixedDemonState();
  monkState.effects.push({
    id: "eff-monk-chef",
    kind: "protected",
    sourceId: "1",
    targetId: "3",
    start: at,
    expires: { phase: "night", number: 3 },
    active: true,
  } as Effect);
  const monkVortox = monkState.night.queue.find((step) => step.roleId === "vortox");
  assert.ok(monkVortox);
  assert.equal(completeStep(monkState, monkVortox.key, { targetIds: ["3"] }).ok, true);
  const monkOutcome = recordSvOutcome(monkState, monkVortox.key, { deathIds: ["3"] });
  assert.equal(monkOutcome.ok, true, JSON.stringify(monkOutcome));
  assert.equal(monkState.players["3"].alive, true, "the Monk's protection stops the Demon");
  assert.ok(
    monkState.log.some((entry) => entry.playerId === "3" && entry.consequence === "prevented"),
    "the prevention is journaled",
  );

  const soldierState = mixedDemonState();
  const soldierVortox = soldierState.night.queue.find((step) => step.roleId === "vortox");
  assert.ok(soldierVortox);
  assert.equal(completeStep(soldierState, soldierVortox.key, { targetIds: ["2"] }).ok, true);
  const soldierOutcome = recordSvOutcome(soldierState, soldierVortox.key, { deathIds: ["2"] });
  assert.equal(soldierOutcome.ok, true, JSON.stringify(soldierOutcome));
  assert.equal(soldierState.players["2"].alive, true, "the Soldier is safe from the Demon");
  assert.ok(
    kill(soldierState, "2", "ability", at, {}),
    "a mixed non-Demon ability is not the Demon and kills the Soldier",
  );
});

test("a mixed S&V Demon respects the BMR Fool's first death (MIXED-PROTECTION-03)", () => {
  const state = mixedDemonState("fool");
  const vortox = state.night.queue.find((step) => step.roleId === "vortox");
  assert.ok(vortox);
  assert.equal(completeStep(state, vortox.key, { targetIds: ["1"] }).ok, true);
  const outcome = recordSvOutcome(state, vortox.key, { deathIds: ["1"] });
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  assert.equal(state.players["1"].alive, true, "the Fool's first death is prevented");
  assert.equal(state.players["1"].used?.fool, true, "the Fool's ability is spent");
});

test("a mixed non-Demon ability respects the Innkeeper's protection (MIXED-PROTECTION-04)", () => {
  const state = mixedDemonState();
  const at = { phase: "night" as const, number: 2 };
  state.effects.push({
    id: "eff-innkeeper-soldier",
    kind: "protected",
    bmr: "innkeeper",
    sourceId: "1",
    targetId: "2",
    start: at,
    expires: { phase: "night", number: 3 },
    active: true,
  } as Effect);
  assert.equal(
    kill(state, "2", "ability", at, {}),
    null,
    "the Innkeeper stops any ability tonight",
  );
  assert.equal(state.players["2"].alive, true);
});

test("a mixed execution respects the Devil's Advocate's protection (MIXED-PROTECTION-05)", () => {
  const state = mixedDemonState();
  state.phase = "day";
  state.day.number = 2;
  const at = { phase: "day" as const, number: 2 };
  state.effects.push({
    id: "eff-advocate-soldier",
    kind: "devilsadvocate",
    sourceId: "1",
    targetId: "2",
    start: at,
    expires: null,
    active: true,
    day: 2,
  } as Effect);
  assert.equal(kill(state, "2", "execution", at, {}), null, "the Advocate stops the death");
  assert.equal(state.players["2"].alive, true);
});

function mixedFangGuState(): GameState {
  const roles: RoleId[] = [
    "recluse",
    "monk",
    "mayor",
    "empath",
    "clockmaker",
    "fanggu",
    "poisoner",
  ];
  const assignment: Record<string, RoleId> = {
    "1": "recluse",
    "2": "monk",
    "3": "mayor",
    "4": "empath",
    "5": "clockmaker",
    "6": "fanggu",
    "7": "poisoner",
  };
  const state = createGame(7);
  state.script = {
    id: "custom-mixed-fanggu",
    name: "Mixed Fang Gu",
    edition: "custom",
    source: "file",
    roles,
  };
  state.scriptId = state.script.id;
  state.setup.count = 7;
  state.setup.roles = roles.slice();
  state.phase = "night";
  state.night.number = 2;
  for (const [id, roleId] of Object.entries(assignment)) {
    const player = state.players[id];
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.team = roleTeam(roleId) === "minion" || roleTeam(roleId) === "demon" ? "evil" : "good";
  }
  state.night.queue = buildMixedNightQueue(state);
  return state;
}

test("a Monk-protected Outsider blocks the Fang Gu jump (MIXED-PROTECTION-06)", () => {
  const state = mixedFangGuState();
  const at = { phase: "night" as const, number: 2 };
  state.effects.push({
    id: "eff-monk-recluse",
    kind: "protected",
    sourceId: "2",
    targetId: "1",
    start: at,
    expires: { phase: "night", number: 3 },
    active: true,
  } as Effect);
  const fanggu = state.night.queue.find((step) => step.roleId === "fanggu" && step.actorId === "6");
  assert.ok(fanggu);
  assert.equal(completeStep(state, fanggu.key, { targetIds: ["1"] }).ok, true);
  const outcome = recordSvOutcome(state, fanggu.key, { deathIds: ["1"] });
  assert.equal(outcome.ok, true, JSON.stringify(outcome));
  assert.equal(state.players["1"].alive, true, "the Monk stops the jump");
  assert.equal(state.players["1"].roleId, "recluse");
  assert.equal(state.players["6"].alive, true, "the old Demon survives");
  assert.equal(state.players["6"].roleId, "fanggu");
  assert.equal(state.fangguJumped ?? false, false);
});

test("a Fang Gu redirected from the Mayor onto a Monk-protected Outsider neither kills nor jumps (TB-MAYOR-01, SNV-FANGGU-01)", () => {
  const state = mixedFangGuState();
  const monk = state.night.queue.find((entry) => entry.roleId === "monk");
  const fangGu = state.night.queue.find((entry) => entry.roleId === "fanggu");
  assert.ok(monk && fangGu);
  assert.equal(completeStep(state, monk.key, { targetIds: ["1"] }).ok, true);
  const outcome = applyCommand(state, {
    id: "redirect-fang-gu",
    type: "completeNightStep",
    payload: { key: fangGu.key, targetIds: ["3"], deathIds: ["3"], redirectId: "1" },
  });
  assert.equal(outcome.status, "allowed", JSON.stringify(outcome));
  assert.equal(state.deaths.length, 0);
  assert.equal(state.players["1"].roleId, "recluse");
  assert.equal(state.fangguJumped ?? false, false);
});

test("the Monk's protection and the Soldier stop the Pukka's poison (TB-MONK-01, TB-SOLDIER-01)", () => {
  const soldierState = mixedDemonState("monk", "pukka");
  const soldierStep = soldierState.night.queue.find((step) => step.roleId === "pukka");
  assert.ok(soldierStep);
  assert.equal(completeStep(soldierState, soldierStep.key, { targetIds: ["2"] }).ok, true);
  assert.equal(isImpaired(soldierState, "2"), false, "the Soldier is safe from the Demon's poison");
  assert.equal(
    soldierState.effects.some(
      (effect) =>
        (effect.kind === "poison" && effect.pukka === true) || effect.kind === "pukka-death",
    ),
    false,
    "the Soldier receives neither the Pukka poison nor a delayed death",
  );

  const monkState = mixedDemonState("monk", "pukka");
  const at = { phase: "night" as const, number: 2 };
  monkState.effects.push({
    id: "eff-monk-chef",
    kind: "protected",
    sourceId: "1",
    targetId: "3",
    start: at,
    expires: { phase: "night", number: 3 },
    active: true,
  } as Effect);
  const monkStep = monkState.night.queue.find((step) => step.roleId === "pukka");
  assert.ok(monkStep);
  assert.equal(completeStep(monkState, monkStep.key, { targetIds: ["3"] }).ok, true);
  assert.equal(isImpaired(monkState, "3"), false, "the Monk's protection stops the poison");
  assert.equal(
    monkState.effects.some(
      (effect) =>
        (effect.kind === "poison" && effect.pukka === true && effect.targetId === "3") ||
        (effect.kind === "pukka-death" && effect.targetId === "3"),
    ),
    false,
    "the protected target gets no poison and no delayed death",
  );
});

test("the Monk's protection prevents the Pukka's delayed death and clears the poison (TB-MONK-01)", () => {
  const state = mixedDemonState("monk", "pukka");
  const first = state.night.queue.find((step) => step.roleId === "pukka");
  assert.ok(first);
  assert.equal(completeStep(state, first.key, { targetIds: ["3"] }).ok, true);
  assert.equal(isImpaired(state, "3"), true, "the first target is poisoned");

  state.night.number = 3;
  state.night.queue = buildMixedNightQueue(state);
  const at = { phase: "night" as const, number: 3 };
  state.effects.push({
    id: "eff-monk-chef",
    kind: "protected",
    sourceId: "1",
    targetId: "3",
    start: at,
    expires: { phase: "night", number: 4 },
    active: true,
  } as Effect);
  const second = state.night.queue.find((step) => step.roleId === "pukka");
  assert.ok(second);
  assert.equal(completeStep(state, second.key, { targetIds: ["5"] }).ok, true);
  assert.equal(state.players["3"].alive, true, "the Monk protects the poisoned target tonight");
  assert.equal(isImpaired(state, "3", at), false, "the protected victim becomes healthy");
  assert.ok(
    state.log.some((entry) => entry.playerId === "3" && entry.consequence === "prevented"),
    "the prevention is journaled",
  );
  assert.equal(isImpaired(state, "5", at), true, "the new target is poisoned");
});

function mixedVigormortisState(thirdRole: RoleId): GameState {
  const assignment: Record<string, RoleId> = {
    "1": "chef",
    "2": "artist",
    "3": thirdRole,
    "4": "witch",
    "5": "vigormortis",
    "6": "clockmaker",
    "7": "sage",
  };
  const roles = Object.values(assignment);
  const state = createGame(7);
  state.script = {
    id: "custom-mixed-vigormortis",
    name: "Mixed Vigormortis",
    edition: "custom",
    source: "file",
    roles,
  };
  state.scriptId = state.script.id;
  state.setup.count = 7;
  state.setup.roles = roles.slice();
  state.phase = "night";
  state.night.number = 2;
  for (const [id, roleId] of Object.entries(assignment)) {
    const player = state.players[id];
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.team = roleTeam(roleId) === "minion" || roleTeam(roleId) === "demon" ? "evil" : "good";
  }
  state.night.queue = buildMixedNightQueue(state);
  return state;
}

test("a Vigormortis poison respects the Soldier and the Monk's protection (TB-SOLDIER-01, TB-MONK-01)", () => {
  const soldierState = mixedVigormortisState("soldier");
  const soldierStep = soldierState.night.queue.find((step) => step.roleId === "vigormortis");
  assert.ok(soldierStep);
  assert.equal(completeStep(soldierState, soldierStep.key, { targetIds: ["4"] }).ok, true);
  const soldierOutcome = recordSvOutcome(soldierState, soldierStep.key, { deathIds: ["4"] });
  assert.equal(soldierOutcome.ok, true, JSON.stringify(soldierOutcome));
  assert.equal(isImpaired(soldierState, "3"), false, "the Soldier neighbor is not poisoned");
  assert.equal(isImpaired(soldierState, "6"), true, "the other Townsfolk neighbor is poisoned");
  assert.equal(
    soldierState.effects.some(
      (effect) =>
        effect.kind === "poison" && effect.vigormortis === true && effect.targetId === "3",
    ),
    false,
  );

  const monkState = mixedVigormortisState("empath");
  const at = { phase: "night" as const, number: 2 };
  monkState.effects.push({
    id: "eff-monk-clockmaker",
    kind: "protected",
    sourceId: "1",
    targetId: "6",
    start: at,
    expires: { phase: "night", number: 3 },
    active: true,
  } as Effect);
  const monkStep = monkState.night.queue.find((step) => step.roleId === "vigormortis");
  assert.ok(monkStep);
  assert.equal(completeStep(monkState, monkStep.key, { targetIds: ["4"] }).ok, true);
  const monkOutcome = recordSvOutcome(monkState, monkStep.key, { deathIds: ["4"] });
  assert.equal(monkOutcome.ok, true, JSON.stringify(monkOutcome));
  assert.equal(isImpaired(monkState, "6"), false, "the Monk-protected neighbor is not poisoned");
  assert.equal(isImpaired(monkState, "3"), true, "the other Townsfolk neighbor is poisoned");

  const ongoing = {
    id: "eff-monk-empath",
    kind: "protected",
    sourceId: "1",
    targetId: "3",
    start: at,
    expires: { phase: "night", number: 3 },
    active: true,
  } as Effect;
  monkState.effects.push(ongoing);
  reconcileVigormortisPoison(monkState);
  assert.equal(isImpaired(monkState, "3", at), false, "protection suspends the standing poison");
  ongoing.active = false;
  reconcileVigormortisPoison(monkState);
  assert.equal(isImpaired(monkState, "3", at), true, "the poison resumes after protection ends");
});

test("a Vigormortis Minion beside a Soldier and a Monk-protected Townsfolk still sets the permanent poison", () => {
  const state = mixedVigormortisState("soldier");
  state.players["2"].roleId = "monk";
  state.players["2"].shownRoleId = "monk";
  state.script = {
    ...state.script,
    roles: state.script.roles.map((role) => (role === "artist" ? "monk" : role)),
  };
  state.night.queue = buildMixedNightQueue(state);
  const monkStep = state.night.queue.find((step) => step.roleId === "monk");
  assert.ok(monkStep);
  const protectedTonight = applyCommand(state, {
    id: "vigormortis-monk-protects-clockmaker",
    type: "completeNightStep",
    payload: { key: monkStep.key, targetIds: ["6"] },
    rulesetVersion: RULESET_VERSION,
  });
  assert.equal(protectedTonight.status, "allowed", JSON.stringify(protectedTonight));

  const vigormortisStep = state.night.queue.find((step) => step.roleId === "vigormortis");
  assert.ok(vigormortisStep);
  const outcome = applyCommand(state, {
    id: "vigormortis-kills-protected-neighbour",
    type: "completeNightStep",
    payload: { key: vigormortisStep.key, targetIds: ["4"], deathIds: ["4"] },
    rulesetVersion: RULESET_VERSION,
  });
  assert.equal(outcome.status, "allowed", JSON.stringify(outcome));

  const at = { phase: "night" as const, number: 2 };
  const poison = state.effects.find(
    (effect) => effect.vigormortis === true && effect.targetId === "6",
  );
  assert.ok(poison, "the Monk-protected Townsfolk is the permanent poison target");
  assert.equal(poison.permanent, true);
  assert.equal(poison.active, false, "the Monk's protection suppresses the poison tonight");
  assert.equal(isImpaired(state, "6", at), false, "the protected neighbour is healthy tonight");
  assert.equal(
    state.effects.some((effect) => effect.vigormortis === true && effect.targetId === "3"),
    false,
    "the healthy Soldier has no poison effect",
  );
  assert.equal(isImpaired(state, "3", at), false, "the Soldier stays healthy");

  finishQueueAsFixture(state);
  const ended = applyCommand(state, {
    id: "vigormortis-protected-neighbour-dawn",
    type: "endNight",
    payload: {},
    rulesetVersion: RULESET_VERSION,
  });
  assert.equal(ended.status, "allowed", JSON.stringify(ended));
  assert.equal(state.phase, "day");
  const dawnPoison = state.effects.find(
    (effect) => effect.vigormortis === true && effect.targetId === "6",
  );
  assert.ok(dawnPoison);
  assert.equal(dawnPoison.active, true, "dawn reconciliation restores the permanent poison");
  assert.equal(isImpaired(state, "6"), true, "the neighbour is poisoned after protection ends");
});

test("an explicit Vigormortis choice of a Monk-protected neighbour is legal and resumes after dawn", () => {
  const state = mixedVigormortisState("empath");
  const at = { phase: "night" as const, number: 2 };
  state.effects.push({
    id: "eff-monk-clockmaker",
    kind: "protected",
    sourceId: "1",
    targetId: "6",
    start: at,
    expires: { phase: "day", number: 2 },
    active: true,
  } as Effect);
  const step = state.night.queue.find((candidate) => candidate.roleId === "vigormortis");
  assert.ok(step);
  const outcome = applyCommand(state, {
    id: "vigormortis-explicit-protected-neighbour",
    type: "completeNightStep",
    payload: { key: step.key, targetIds: ["4"], deathIds: ["4"], poisonId: "6" },
    rulesetVersion: RULESET_VERSION,
  });
  assert.equal(outcome.status, "allowed", JSON.stringify(outcome));
  const poison = state.effects.find(
    (effect) => effect.vigormortis === true && effect.targetId === "6",
  );
  assert.ok(poison, "the explicit protected neighbour choice creates the permanent effect");
  assert.equal(poison.active, false, "the protection suppresses it tonight");
  assert.equal(isImpaired(state, "6", at), false);
  assert.equal(isImpaired(state, "3", at), false, "the unprotected neighbour is not poisoned");
  finishQueueAsFixture(state);
  const ended = applyCommand(state, {
    id: "vigormortis-explicit-protected-neighbour-dawn",
    type: "endNight",
    payload: {},
    rulesetVersion: RULESET_VERSION,
  });
  assert.equal(ended.status, "allowed", JSON.stringify(ended));
  const dawnPoison = state.effects.find(
    (effect) => effect.vigormortis === true && effect.targetId === "6",
  );
  assert.ok(dawnPoison);
  assert.equal(dawnPoison.active, true);
  assert.equal(isImpaired(state, "6"), true);
});

test("the demon-protection identity keeps its recorded Vigormortis choice behavior", () => {
  const state = mixedVigormortisState("soldier");
  const at = { phase: "night" as const, number: 2 };
  state.effects.push({
    id: "eff-monk-clockmaker",
    kind: "protected",
    sourceId: "1",
    targetId: "6",
    start: at,
    expires: { phase: "day", number: 2 },
    active: true,
  } as Effect);
  const step = state.night.queue.find((candidate) => candidate.roleId === "vigormortis");
  assert.ok(step);
  const outcome = applyCommand(state, {
    id: "legacy-vigormortis-soldier-monk",
    type: "completeNightStep",
    payload: { key: step.key, targetIds: ["4"], deathIds: ["4"] },
    rulesetVersion: DEMON_PROTECTION_RULESET_VERSION,
  });
  assert.equal(outcome.status, "allowed", JSON.stringify(outcome));
  assert.equal(
    state.effects.some((effect) => effect.vigormortis === true && effect.targetId === "6"),
    false,
    "the old identity created no effect when every neighbour was safe",
  );
});

function finishQueueAsFixture(state: GameState): void {
  for (const step of state.night.queue) {
    if (step.done || step.skipped) continue;
    step.done = true;
    step.skipped = true;
  }
}

test("the real Monk step reconciles the No Dashii poison, which resumes at dawn (MIXED-PROTECTION-03)", () => {
  const assignment: Record<string, RoleId> = {
    "1": "chef",
    "2": "nodashii",
    "3": "empath",
    "4": "monk",
    "5": "soldier",
  };
  const roles = Object.values(assignment);
  const state = createGame(5);
  state.script = {
    id: "custom-mixed-nodashii-monk",
    name: "No Dashii Monk",
    edition: "custom",
    source: "file",
    roles,
  };
  state.scriptId = state.script.id;
  state.setup.count = 5;
  state.setup.roles = roles.slice();
  state.phase = "night";
  state.night.number = 2;
  for (const [id, roleId] of Object.entries(assignment)) {
    const player = state.players[id];
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.team = roleTeam(roleId) === "demon" ? "evil" : "good";
  }
  state.night.queue = buildMixedNightQueue(state);
  const monk = state.night.queue.find((step) => step.roleId === "monk");
  assert.ok(monk);
  const at = { phase: "night" as const, number: 2 };
  // No Dashii seat 2 poisons its two neighbours: chef seat 1 and Empath seat 3.
  assert.equal(isImpaired(state, "1", at), true, "the unprotected chef is poisoned at nightfall");
  assert.equal(isImpaired(state, "3", at), true, "the other neighbour is poisoned at nightfall");
  const completed = completeStep(state, monk.key, { targetIds: ["1"] });
  assert.equal(completed.ok, true, JSON.stringify(completed));
  assert.equal(
    isImpaired(state, "1", at),
    false,
    "the Monk-protected neighbour is healthy tonight",
  );
  assert.equal(isImpaired(state, "3", at), true, "the other neighbour stays poisoned");
  finishQueueAsFixture(state);
  const ended = endNight(state);
  assert.equal(ended.ok, true, JSON.stringify(ended));
  assert.equal(state.phase, "day");
  assert.equal(
    isImpaired(state, "1"),
    true,
    "the standing No Dashii poison resumes once protection expires at dawn",
  );
});

test("the real Monk step suspends the Vigormortis standing poison and dawn restores it (MIXED-PROTECTION-04)", () => {
  const assignment: Record<string, RoleId> = {
    "1": "chef",
    "2": "artist",
    "3": "witch",
    "4": "monk",
    "5": "vigormortis",
    "6": "clockmaker",
    "7": "sage",
  };
  const roles = Object.values(assignment);
  const state = createGame(7);
  state.script = {
    id: "custom-mixed-vigormortis-monk",
    name: "Vigormortis Monk",
    edition: "custom",
    source: "file",
    roles,
  };
  state.scriptId = state.script.id;
  state.setup.count = 7;
  state.setup.roles = roles.slice();
  state.phase = "night";
  state.night.number = 3;
  for (const [id, roleId] of Object.entries(assignment)) {
    const player = state.players[id];
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.team = roleTeam(roleId) === "minion" || roleTeam(roleId) === "demon" ? "evil" : "good";
  }
  const death = kill(
    state,
    "3",
    "ability",
    { phase: "night", number: 2 },
    { demon: true, ability: "vigormortis", attackerId: "5" },
    systemPorts,
  );
  assert.ok(death, "the dead Minion is recorded");
  state.effects.push({
    id: "eff-vigormortis-3-2",
    kind: "poison",
    vigormortis: true,
    permanent: true,
    sourceId: "3",
    targetId: "2",
    start: { phase: "night" as const, number: 2 },
    expires: null,
    active: true,
  } as Effect);
  state.night.queue = buildMixedNightQueue(state);
  const at = { phase: "night" as const, number: 3 };
  const poison = state.effects.find((effect) => effect.vigormortis === true)!;
  assert.equal(isImpaired(state, "2", at), true, "the standing poison impairs its neighbour");
  const monk = state.night.queue.find((step) => step.roleId === "monk");
  assert.ok(monk);
  const completed = completeStep(state, monk.key, { targetIds: ["2"] });
  assert.equal(completed.ok, true, JSON.stringify(completed));
  assert.equal(poison.active, false, "the protection suspends the standing poison");
  assert.equal(isImpaired(state, "2", at), false, "the protected neighbour is healthy tonight");
  finishQueueAsFixture(state);
  const ended = endNight(state);
  assert.equal(ended.ok, true, JSON.stringify(ended));
  assert.equal(state.phase, "day");
  assert.equal(poison.active, true, "dawn reconciliation restores the standing poison");
  assert.equal(isImpaired(state, "2"), true, "the neighbour is poisoned through the day");
});

test("the real Monk step suspends the standing Pukka poison and the Pukka step clears it (TB-MONK-01, BMR-PUKKA-01)", () => {
  const state = mixedDemonState("monk", "pukka");
  const atTwo = { phase: "night" as const, number: 2 };
  const firstPukka = state.night.queue.find((step) => step.roleId === "pukka");
  assert.ok(firstPukka);
  assert.equal(completeStep(state, firstPukka.key, { targetIds: ["3"] }).ok, true);
  assert.equal(isImpaired(state, "3", atTwo), true, "the Pukka poisons its target on night 2");

  state.night.number = 3;
  state.night.queue = buildMixedNightQueue(state);
  const at = { phase: "night" as const, number: 3 };
  const monk = state.night.queue.find((step) => step.roleId === "monk");
  const pukka = state.night.queue.find((step) => step.roleId === "pukka");
  assert.ok(monk && pukka);
  const completed = completeStep(state, monk.key, { targetIds: ["3"] });
  assert.equal(completed.ok, true, JSON.stringify(completed));
  assert.equal(
    isImpaired(state, "3", at),
    false,
    "the standing Pukka poison is suspended after the Monk step",
  );

  const resolved = completeStep(state, pukka.key, { targetIds: ["5"] });
  assert.equal(resolved.ok, true, JSON.stringify(resolved));
  assert.equal(state.players["3"].alive, true, "the Monk protection prevents the delayed death");
  assert.ok(
    state.log.some((entry) => entry.playerId === "3" && entry.consequence === "prevented"),
    "the prevention is journaled",
  );
  assert.equal(isImpaired(state, "3", at), false, "the victim stays healthy after Pukka resolves");
  assert.equal(
    state.effects.some(
      (effect) =>
        effect.targetId === "3" &&
        effect.active !== false &&
        (effect.kind === "pukka-death" || (effect.kind === "poison" && effect.pukka === true)),
    ),
    false,
    "the Pukka poison and delayed death are cleared",
  );
  assert.equal(isImpaired(state, "5", at), true, "the new target is poisoned");
});

test("an unresolved standing Pukka poison resumes at dawn after protection ends (TB-MONK-01, BMR-PUKKA-01)", () => {
  const state = mixedDemonState("monk", "pukka");
  const firstPukka = state.night.queue.find((step) => step.roleId === "pukka");
  assert.ok(firstPukka);
  assert.equal(completeStep(state, firstPukka.key, { targetIds: ["3"] }).ok, true);
  state.night.number = 3;
  state.night.queue = buildMixedNightQueue(state);
  const at = { phase: "night" as const, number: 3 };
  const monk = state.night.queue.find((step) => step.roleId === "monk");
  assert.ok(monk);
  assert.equal(completeStep(state, monk.key, { targetIds: ["3"] }).ok, true);
  assert.equal(isImpaired(state, "3", at), false, "protection suspends the standing poison");
  // Leave the Pukka step unresolved, for example an Exorcist block, and close
  // the night: the protection ends and the poison is active again.
  finishQueueAsFixture(state);
  const ended = endNight(state);
  assert.equal(ended.ok, true, JSON.stringify(ended));
  assert.equal(isImpaired(state, "3"), true, "the standing poison resumes at dawn");
});

test("a protection-suspended Pukka poison stays cleared after its source changes role (TB-MONK-01, BMR-PUKKA-01)", () => {
  const state = mixedDemonState("monk", "pukka");
  const firstPukka = state.night.queue.find((step) => step.roleId === "pukka");
  assert.ok(firstPukka);
  assert.equal(completeStep(state, firstPukka.key, { targetIds: ["3"] }).ok, true);
  state.night.number = 3;
  state.night.queue = buildMixedNightQueue(state);
  const at = { phase: "night" as const, number: 3 };
  const monk = state.night.queue.find((step) => step.roleId === "monk");
  assert.ok(monk);
  assert.equal(completeStep(state, monk.key, { targetIds: ["3"] }).ok, true);
  assert.equal(isImpaired(state, "3", at), false, "protection suspends the standing poison");
  // The Pit-Hag makes the Pukka a No Dashii; No Dashii reconciliation clears
  // the old Pukka poison while the protection marker is still on the effect.
  state.players["6"].roleId = "nodashii";
  reconcileNoDashiiPoison(state);
  finishQueueAsFixture(state);
  const ended = endNight(state);
  assert.equal(ended.ok, true, JSON.stringify(ended));
  assert.equal(
    isImpaired(state, "3"),
    false,
    "dawn does not reactivate a poison cleared by another source reconciliation",
  );
});

test("a Pukka poison cleared by the Pukka step stays cleared at dawn (TB-MONK-01, BMR-PUKKA-01)", () => {
  const state = mixedDemonState("monk", "pukka");
  const firstPukka = state.night.queue.find((step) => step.roleId === "pukka");
  assert.ok(firstPukka);
  assert.equal(completeStep(state, firstPukka.key, { targetIds: ["3"] }).ok, true);
  state.night.number = 3;
  state.night.queue = buildMixedNightQueue(state);
  const at = { phase: "night" as const, number: 3 };
  const monk = state.night.queue.find((step) => step.roleId === "monk");
  const pukka = state.night.queue.find((step) => step.roleId === "pukka");
  assert.ok(monk && pukka);
  assert.equal(completeStep(state, monk.key, { targetIds: ["3"] }).ok, true);
  assert.equal(isImpaired(state, "3", at), false, "protection suspends the standing poison");
  assert.equal(completeStep(state, pukka.key, { targetIds: ["5"] }).ok, true);
  assert.equal(isImpaired(state, "3", at), false, "the Pukka step clears the protected poison");
  finishQueueAsFixture(state);
  const ended = endNight(state);
  assert.equal(ended.ok, true, JSON.stringify(ended));
  assert.equal(isImpaired(state, "3"), false, "dawn does not revive the cleared Pukka poison");
  assert.equal(
    state.effects.some(
      (effect) =>
        effect.targetId === "3" &&
        effect.active !== false &&
        (effect.kind === "pukka-death" || (effect.kind === "poison" && effect.pukka === true)),
    ),
    false,
    "the cleared Pukka effects stay inactive after dawn",
  );
  assert.equal(
    isImpaired(state, "5"),
    true,
    "the new target keeps its Pukka poison through the day",
  );
});

test("a journal recorded before the Pukka protection lifecycle identity keeps its standing poison (TB-MONK-01, BMR-PUKKA-01)", () => {
  for (const version of [
    DEMON_PROTECTION_RULESET_VERSION,
    VIGORMORTIS_MONK_CHOICE_RULESET_VERSION,
  ]) {
    const state = mixedDemonState("monk", "pukka");
    const firstPukka = state.night.queue.find((step) => step.roleId === "pukka");
    assert.ok(firstPukka);
    assert.equal(completeStep(state, firstPukka.key, { targetIds: ["3"] }).ok, true);
    state.night.number = 3;
    state.night.queue = buildMixedNightQueue(state);
    const at = { phase: "night" as const, number: 3 };
    const monk = state.night.queue.find((step) => step.roleId === "monk");
    assert.ok(monk);
    const completed = applyCommand(state, {
      id: "legacy-pukka-monk-" + version,
      type: "completeNightStep",
      payload: { key: monk.key, targetIds: ["3"] },
      rulesetVersion: version,
    });
    assert.equal(completed.status, "allowed", JSON.stringify(completed));
    assert.equal(
      isImpaired(state, "3", at),
      true,
      version + " kept the standing Pukka poison active after the Monk step",
    );
  }
});

test("journals recorded before the demon-protection identity keep their old guardian and poison behavior", () => {
  // Pukka r3249 at tb-bmr-snv-2026-12-15: the poison and delayed death landed
  // even on a Monk-protected target.
  const pukkaState = mixedDemonState("monk", "pukka");
  const at = { phase: "night" as const, number: 2 };
  pukkaState.effects.push({
    id: "eff-monk-chef",
    kind: "protected",
    sourceId: "1",
    targetId: "3",
    start: at,
    expires: { phase: "night", number: 3 },
    active: true,
  } as Effect);
  const pukkaStep = pukkaState.night.queue.find((step) => step.roleId === "pukka");
  assert.ok(pukkaStep);
  const legacyPukka = applyCommand(pukkaState, {
    id: "legacy-pukka-protected",
    type: "completeNightStep",
    payload: { key: pukkaStep.key, targetIds: ["3"] },
    rulesetVersion: HARPY_MADNESS_RULESET_VERSION,
  });
  assert.equal(legacyPukka.status, "allowed", JSON.stringify(legacyPukka));
  assert.equal(isImpaired(pukkaState, "3", at), true, "the old journal's poison still lands");

  // No Dashii at the old identity still treated an Innkeeper-protected
  // neighbour as protected; the current identity ignores the death-only safety.
  const nodashiiState = mixedDemonState("monk", "nodashii");
  nodashiiState.effects.push({
    id: "eff-innkeeper-chef",
    kind: "protected",
    bmr: "innkeeper",
    sourceId: "3",
    targetId: "1",
    start: at,
    expires: { phase: "night", number: 3 },
    active: true,
  } as Effect);
  reconcileNoDashiiPoison(nodashiiState, HARPY_MADNESS_RULESET_VERSION);
  assert.equal(isImpaired(nodashiiState, "1", at), false, "the old safety kept the seat healthy");
  reconcileNoDashiiPoison(nodashiiState);
  assert.equal(isImpaired(nodashiiState, "1", at), true, "the current rule ignores that safety");

  // Vigormortis at the old identity ignored protection for its poison choices
  // and its standing poison.
  const vigormortisState = mixedVigormortisState("empath");
  const vigormortisStep = vigormortisState.night.queue.find(
    (step) => step.roleId === "vigormortis",
  );
  assert.ok(vigormortisStep);
  vigormortisState.effects.push({
    id: "eff-monk-clockmaker",
    kind: "protected",
    sourceId: "1",
    targetId: "6",
    start: at,
    expires: { phase: "night", number: 3 },
    active: true,
  } as Effect);
  const legacyOutcome = applyCommand(vigormortisState, {
    id: "legacy-vigormortis-protected",
    type: "completeNightStep",
    payload: { key: vigormortisStep.key, targetIds: ["4"], deathIds: ["4"], poisonId: "6" },
    rulesetVersion: HARPY_MADNESS_RULESET_VERSION,
  });
  assert.equal(legacyOutcome.status, "allowed", JSON.stringify(legacyOutcome));
  const legacyPoison = vigormortisState.effects.find(
    (effect) => effect.vigormortis === true && effect.targetId === "6",
  );
  assert.ok(legacyPoison, "the old Vigormortis choice ignored protection");
  reconcileVigormortisPoison(vigormortisState, HARPY_MADNESS_RULESET_VERSION);
  assert.equal(legacyPoison.active, true, "the old standing poison ignored protection");
  reconcileVigormortisPoison(vigormortisState, RULESET_VERSION);
  assert.equal(legacyPoison.active, false, "the current standing poison respects protection");

  // The shared death check only gained Monk protection for the new identity.
  assert.equal(
    bmrCannotDie(
      pukkaState,
      "3",
      at,
      { cause: "ability", demonAttack: true },
      { ...systemPorts, rulesetVersion: HARPY_MADNESS_RULESET_VERSION },
    ),
    null,
    "the old death check did not know the Monk protection",
  );
  assert.equal(
    bmrCannotDie(
      pukkaState,
      "3",
      at,
      { cause: "ability", demonAttack: true },
      { ...systemPorts, rulesetVersion: RULESET_VERSION },
    ),
    "monk-protection",
  );
});

test("the No Dashii poison ignores the Innkeeper's death-only safety", () => {
  const state = mixedDemonState("monk", "nodashii");
  const at = { phase: "night" as const, number: 2 };
  state.effects.push({
    id: "eff-innkeeper-chef",
    kind: "protected",
    bmr: "innkeeper",
    sourceId: "3",
    targetId: "1",
    start: at,
    expires: { phase: "night", number: 3 },
    active: true,
  } as Effect);
  reconcileNoDashiiPoison(state);
  assert.equal(isImpaired(state, "1", at), true, "the Innkeeper cannot prevent the poison");
  assert.equal(isImpaired(state, "5", at), true, "the other Townsfolk neighbor is poisoned too");
});

test("a living Vortox wins a mixed day with no execution (MIXED-VICTORY-01)", () => {
  const state = mixedDemonState();
  state.phase = "day";
  state.day.number = 2;
  assert.equal(state.day.execution, null);
  const winner = checkWin(state, { endOfDay: true });
  assert.equal(winner?.team, "evil");
  assert.equal(winner?.reason, "vortox");
});

test("a mixed Mastermind execution arms the extra day (MIXED-VICTORY-02)", () => {
  const roles: RoleId[] = ["mastermind", "imp", "chef", "empath", "soldier", "monk", "clockmaker"];
  const assignment: Record<string, RoleId> = {
    "1": "mastermind",
    "2": "imp",
    "3": "chef",
    "4": "empath",
    "5": "soldier",
    "6": "monk",
    "7": "clockmaker",
  };
  const state = createGame(7);
  state.script = {
    id: "custom-mixed-mastermind",
    name: "Mixed Mastermind",
    edition: "custom",
    source: "file",
    roles,
  };
  state.scriptId = state.script.id;
  state.setup.count = 7;
  state.setup.roles = roles.slice();
  state.phase = "day";
  state.day.number = 2;
  for (const [id, roleId] of Object.entries(assignment)) {
    const player = state.players[id];
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.team = roleTeam(roleId) === "minion" || roleTeam(roleId) === "demon" ? "evil" : "good";
  }
  const death = kill(state, "2", "execution", dayAt(state), {});
  state.day.execution = {
    playerId: "2",
    cause: "vote",
    at: "2030-01-01T00:00:00.000Z",
    nominationId: null,
    deathId: death?.id ?? null,
  };
  const winner = checkWin(state, {});
  assert.equal(winner, null, "the extra day suspends the win");
  assert.equal(state.mastermind?.active, true);
  assert.equal(state.mastermind?.playerId, "1");
});

test("a TB-only custom script keeps the Trouble Brewing win rules (MIXED-VICTORY-03)", () => {
  const state = createGame(7);
  state.script = {
    id: "custom-tb-only",
    name: "TB only",
    edition: "custom",
    source: "file",
    roles: ["chef", "empath", "soldier", "monk", "poisoner", "imp", "butler"],
  };
  state.scriptId = state.script.id;
  state.setup.count = 7;
  state.setup.roles = state.script.roles.slice();
  state.phase = "day";
  state.day.number = 1;
  state.script.roles.forEach((roleId, index) => {
    state.players[String(index + 1)].roleId = roleId;
  });
  assert.equal(checkWin(state, { endOfDay: true }), null, "a living Demon keeps the game going");
  const death = kill(state, "6", "execution", dayAt(state), {});
  assert.ok(death);
  state.day.execution = {
    playerId: "6",
    cause: "vote",
    at: AT,
    nominationId: null,
    deathId: death.id,
  };
  const winner = checkWin(state, { endOfDay: true });
  assert.equal(winner?.team, "good");
  assert.equal(winner?.reason, "demon-dead", "no removed gate opens a Vortox or Evil Twin win");
});

test("a mixed pool applies the shared Demon-dead and two-alive win checks (MIXED-VICTORY-04)", () => {
  const deadDemon = startMixedGame().state;
  assert.ok(
    kill(deadDemon, "7", "ability", { phase: "night", number: 1 }, {}),
    "the mixed pool records the Demon's death",
  );
  const good = checkWin(deadDemon);
  assert.equal(good?.team, "good");
  assert.equal(good?.reason, "demon-dead");

  const twoAlive = startMixedGame().state;
  for (const id of ["1", "2", "3", "4", "5"]) twoAlive.players[id].alive = false;
  const evil = checkWin(twoAlive);
  assert.equal(evil?.team, "evil");
  assert.equal(evil?.reason, "two-alive");
});

test("a mixed Barber swaps a TB and an S&V character (MIXED-TRANSFORM-01)", () => {
  const roles: RoleId[] = ["chef", "barber", "clockmaker", "monk", "soldier", "imp", "poisoner"];
  const assignment: Record<string, RoleId> = {
    "1": "chef",
    "2": "barber",
    "3": "clockmaker",
    "4": "monk",
    "5": "soldier",
    "6": "imp",
    "7": "poisoner",
  };
  const state = createGame(7);
  state.script = {
    id: "custom-mixed-barber",
    name: "Mixed Barber",
    edition: "custom",
    source: "file",
    roles,
  };
  state.scriptId = state.script.id;
  state.setup.count = 7;
  state.setup.roles = roles.slice();
  state.phase = "night";
  state.night.number = 2;
  for (const [id, roleId] of Object.entries(assignment)) {
    const player = state.players[id];
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.team = roleTeam(roleId) === "minion" || roleTeam(roleId) === "demon" ? "evil" : "good";
  }
  state.night.queue = buildMixedNightQueue(state);
  assert.ok(
    kill(
      state,
      "2",
      "ability",
      { phase: "night", number: 2 },
      { demon: true, ability: "imp", attackerId: "6" },
    ),
  );
  appendConditionalSteps(state);
  const barber = state.night.queue.find((step) => step.roleId === "barber");
  assert.ok(barber, "the Barber death appends its swap step");
  const result = completeStep(state, barber.key, { targetIds: ["1", "3"] });
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(state.players["1"].roleId, "clockmaker");
  assert.equal(state.players["3"].roleId, "chef");
});

test("a definition-only mixed script sets up, wakes, saves and replays (MIXED-DEFINITION-01)", () => {
  const script: Script = {
    id: "custom-definition-proof",
    name: "Definition proof",
    edition: "custom",
    source: "file",
    roles: [
      "monk",
      "clockmaker",
      "sage",
      "recluse",
      "saint",
      "butler",
      "baron",
      "imp",
      "soldier",
      "virgin",
      "undertaker",
    ],
  };
  const state = createGame(8);
  const runtime = createRuntime();
  let sent = 0;
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const result = applyCommand(
      state,
      { id: "definition-" + ++sent, type, payload, at: AT } as Command,
      runtime,
    );
    assert.equal(result.status, "allowed", type + ": " + JSON.stringify(result));
    return result;
  };
  run("bagUpdate", {
    patch: {
      script,
      count: 8,
      resetRoster: true,
      roles: ["monk", "clockmaker", "sage", "recluse", "saint", "butler", "baron", "imp"],
      bluffs: ["soldier", "virgin", "undertaker"],
    },
  });
  assert.deepEqual(setupErrors(state), []);
  assert.equal(
    state.setup.roles.filter((id) => roleTeam(id) === "outsider").length,
    3,
    "the Baron's two extra outsiders land in the bag",
  );
  run("startGame", {
    options: {
      assignment: {
        "1": "monk",
        "2": "clockmaker",
        "3": "sage",
        "4": "recluse",
        "5": "saint",
        "6": "butler",
        "7": "baron",
        "8": "imp",
      },
    },
  });
  assert.equal(startNight(state).ok, true);
  assert.deepEqual(
    state.night.queue.map((step) => step.roleId || step.system),
    ["minioninfo", "demoninfo", "butler", "clockmaker"],
    "the queue follows the script's own composition and official order",
  );
  assert.deepEqual(
    defineScript(script).nightOrder.first,
    ["butler", "clockmaker"],
    "the definition agrees with the queue",
  );
  const butler = state.night.queue.find((step) => step.roleId === "butler");
  assert.ok(butler);
  run("completeNightStep", { key: butler.key, targetIds: ["7"] });

  const exported = exportGame(state);
  assert.equal(importGame(exported).ok, true);
  const replayed = replay(state.journal, runtime);
  assert.equal(replayed.ok, true, JSON.stringify(replayed));
  if (replayed.ok) {
    assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
  }
  assert.ok(
    scriptCompatibility(script).interactions.some(
      (entry) => entry.id === "jinx:recluse+sage" && entry.status === "verified",
    ),
    "the Recluse and Sage keep their registered verified jinx",
  );
});

test("the script composition selects the night path, not the edition label (MIXED-LABEL-01)", () => {
  const state = createGame(7);
  state.script = {
    id: "custom-label",
    name: "Label",
    edition: "snv",
    source: "file",
    roles: ["chef", "empath", "soldier", "monk", "poisoner", "imp", "butler"],
  };
  state.scriptId = state.script.id;
  state.setup.count = 7;
  state.setup.roles = state.script.roles.slice();
  state.script.roles.forEach((roleId, index) => {
    state.players[String(index + 1)].roleId = roleId;
  });
  state.phase = "night";
  state.night.number = 1;
  const roleOrder = buildNightQueue(state)
    .flatMap((step) => (step.roleId ? [step.roleId] : []))
    .filter((id) => id === "poisoner" || id === "empath" || id === "butler");
  assert.deepEqual(
    roleOrder,
    ["poisoner", "empath", "butler"],
    "the Trouble Brewing roles choose the Trouble Brewing night path",
  );
});

// A certified mixed pool must keep every rule-driven reveal. The Godfather's
// first-night card is a system step, so a queue builder that drops system steps
// silently loses a card the pinned rules require (Godfather r3279).
function mixedGodfatherState() {
  const roles: RoleId[] = ["godfather", "clockmaker", "oracle", "sweetheart", "imp"];
  const assignment: Record<string, RoleId> = {
    "1": "godfather",
    "2": "clockmaker",
    "3": "oracle",
    "4": "sweetheart",
    "5": "imp",
  };
  const state = createGame(5);
  state.script = {
    id: "custom-mixed-godfather",
    name: "Mixed Godfather",
    edition: "custom",
    source: "file",
    roles,
  };
  state.scriptId = state.script.id;
  state.setup.count = 5;
  state.setup.roles = roles.slice();
  state.setup.bluffs = [];
  state.phase = "night";
  state.night.number = 1;
  for (const [id, roleId] of Object.entries(assignment)) {
    const player = state.players[id];
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.team = roleTeam(roleId) === "minion" || roleTeam(roleId) === "demon" ? "evil" : "good";
  }
  state.night.queue = buildMixedNightQueue(state);
  return state;
}

test("a certified mixed pool keeps the Godfather card and places it after its step (MIXED-REVEAL-01)", () => {
  const state = mixedGodfatherState();
  const step = state.night.queue.find((candidate) => candidate.roleId === "godfather");
  assert.ok(step, "the Godfather wakes on the first night");
  assert.equal(completeStep(state, step.key).ok, true);
  const card = state.night.queue.find((candidate) => candidate.system === "godfather");
  assert.ok(card, "the mixed queue keeps the rule-driven reveal instead of dropping it");
  assert.ok(
    state.night.queue.indexOf(card) > state.night.queue.indexOf(step),
    "the card sits after the step it came from in the actual queue",
  );
  assert.deepEqual(
    state.night.queue
      .filter((candidate) => !candidate.done && !candidate.skipped)
      .slice(0, 1)
      .map((candidate) => candidate.roleId || candidate.system),
    ["godfather"],
    "the card is reachable as the next unresolved step",
  );
});

test("a mixed pool normalizes the reveal rank against the official night order (MIXED-REVEAL-02)", () => {
  const state = mixedGodfatherState();
  const step = state.night.queue.find((candidate) => candidate.roleId === "godfather")!;
  assert.equal(completeStep(state, step.key).ok, true);
  const card = state.night.queue.find((candidate) => candidate.system === "godfather")!;
  const ranks = state.night.queue.map((candidate) => Number(candidate.order) || 0);
  assert.deepEqual(
    ranks,
    [...ranks].sort((a, b) => a - b),
    "the queue stays in rank order",
  );
  assert.ok(
    Number(card.order) > Number(step.order),
    "the normalized reveal rank follows the step rank",
  );
});

// Seamstress r3354 compares alignment; Recluse r3229 and Spy r3269 let
// the host choose the alignment that an information ability detects.
// Seamstress r3354 and the Spy r3269 / Recluse r3229 registrations: a
// registration is the host's statement about what an ability detects. An
// impaired registrant has no ability, so its registration cannot decide the
// answer, and the Seamstress is told the printed alignment.
test("a mixed-script Seamstress ignores the registration of an impaired registrant (SNV-SEAMSTRESS-01, TB-RECLUSE-02)", () => {
  const assignment = {
    1: "seamstress",
    2: "artist",
    3: "monk",
    4: "sailor",
    5: "soldier",
    6: "recluse",
    7: "spy",
    8: "imp",
  } as const;
  const roles = Object.values(assignment);
  const bluffs = ["savant", "sage", "oracle"] as const;
  const script: Script = {
    id: "custom-seamstress-impaired-proof",
    name: "Seamstress impaired registration proof",
    edition: "custom",
    source: "file",
    roles: [...roles, ...bluffs],
  };
  const build = (poisonRecluse: boolean): GameState => {
    const state = createGame(8);
    let sent = 0;
    const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
      const apply = applyCommand(state, {
        id: "impaired-" + ++sent,
        type,
        payload,
        at: AT,
      } as Command);
      assert.equal(apply.status, "allowed", JSON.stringify(apply));
    };
    run("bagUpdate", {
      patch: { script, count: 8, resetRoster: true, roles, bluffs: [...bluffs] },
    });
    run("startGame", { options: { assignment } });
    if (poisonRecluse) {
      state.effects.push({
        id: "recluse-poison",
        kind: "poison",
        sourceId: "8",
        targetId: "6",
        start: { phase: "night", number: 1 },
        expires: null,
        active: true,
      });
    }
    return state;
  };
  const stepOf = (state: GameState) => {
    const step = state.night.queue.find((entry) => entry.roleId === "seamstress");
    assert.ok(step);
    return step;
  };

  const healthy = build(false);
  const healthyInfo = infoForStep(healthy, stepOf(healthy), {
    targetIds: ["6", "2"],
    registrations: { 6: "evil" },
  });
  assert.equal(healthyInfo.value, false, "a healthy Recluse registers as evil");

  const impaired = build(true);
  const impairedStep = stepOf(impaired);
  assert.equal(isImpaired(impaired, "6"), true);
  const impairedInfo = infoForStep(impaired, impairedStep, {
    targetIds: ["6", "2"],
    registrations: { 6: "evil" },
  });
  assert.equal(impairedInfo.value, true, "the impaired Recluse keeps its printed good alignment");
  const rejected = applyCommand(impaired, {
    id: "impaired-registration",
    type: "completeNightStep",
    payload: { key: impairedStep.key, targetIds: ["6", "2"], registrations: { 6: "evil" } },
  } as Command);
  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.status === "rejected" ? rejected.errorCode : null, "error.67");
  const accepted = applyCommand(impaired, {
    id: "impaired-no-registration",
    type: "completeNightStep",
    payload: { key: impairedStep.key, targetIds: ["6", "2"] },
  } as Command);
  assert.equal(accepted.status, "allowed", JSON.stringify(accepted));
  assert.equal(
    impaired.night.queue.find((entry) => entry.key === impairedStep.key)?.given?.value,
    true,
  );
});

test("a mixed-script Seamstress compares registered alignments for this answer (SNV-SEAMSTRESS-01)", () => {
  for (const { target, registration, same, version } of [
    { target: "6", registration: undefined, same: true },
    { target: "6", registration: "evil", same: false },
    { target: "7", registration: "good", same: true },
    { target: "6", registration: "evil", same: true, version: LATE_TWIN_WIN_RULESET_VERSION },
  ]) {
    const assignment = {
      1: "seamstress",
      2: "artist",
      3: "monk",
      4: "sailor",
      5: "soldier",
      6: "recluse",
      7: "spy",
      8: "imp",
    } as const;
    const roles = Object.values(assignment);
    const bluffs = ["savant", "sage", "oracle"] as const;
    const script: Script = {
      id: "custom-seamstress-proof",
      name: "Seamstress registration proof",
      edition: "custom",
      source: "file",
      roles: [...roles, ...bluffs],
    };
    const state = createGame(8);
    const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
      const apply = applyCommand(state, {
        id: "registrant-" + type,
        type,
        payload,
        at: AT,
        ...(type === "completeNightStep" && version ? { rulesetVersion: version } : {}),
      } as Command);
      assert.equal(apply.status, "allowed", JSON.stringify(apply));
      return apply;
    };
    run("bagUpdate", {
      patch: { script, count: 8, resetRoster: true, roles, bluffs: [...bluffs] },
    });
    run("startGame", { options: { assignment } });
    assert.equal(state.script.manualOnly, false, "the mixed script uses an automatic queue");
    const step = state.night.queue.find((entry) => entry.roleId === "seamstress");
    assert.ok(step);
    const targetIds = [target, "2"];
    const registrations = registration ? { [target]: registration } : {};
    const info = infoForStep(
      state,
      step,
      { targetIds, registrations },
      { ...systemPorts, rulesetVersion: version },
    );
    assert.equal(info.kind, "yes-no");
    assert.equal(info.value, same);
    run("completeNightStep", { key: step.key, targetIds, registrations });
    assert.equal(state.night.queue.find((entry) => entry.key === step.key)?.given?.value, same);
    const restored = importGame(exportGame(state));
    if (!restored.ok) assert.fail(restored.error);
    assert.deepEqual(canonicalState(restored.state), canonicalState(state));
  }
});

test("a dealt Vortox hides a foreign information answer and asks the host (SNV-VORTOX-02)", () => {
  const assignment: Record<string, RoleId> = {
    "1": "chambermaid",
    "2": "chef",
    "3": "soldier",
    "4": "monk",
    "5": "poisoner",
    "6": "fortuneteller",
    "7": "vortox",
  };
  const bluffs: RoleId[] = ["ravenkeeper", "oracle", "sage"];
  const { state } = startMixedGame(
    {
      id: "custom-mixed-vortox-info",
      name: "Mixed Vortox information",
      edition: "custom",
      source: "file",
      roles: [...Object.values(assignment), ...bluffs],
    },
    assignment,
    bluffs,
  );
  const step = state.night.queue.find((entry) => entry.roleId === "chambermaid");
  assert.ok(step);
  const truth = moduleInfoForStep(state, roleModule("chambermaid"), step, {
    targetIds: ["2", "3"],
  });
  assert.equal(typeof truth?.value, "number", "the role still computes its own answer");
  const info = infoForStep(state, step, { targetIds: ["2", "3"] });
  assert.equal(info.needsChoice, true);
  assert.equal(info.value, undefined, "the true count is not stored as the answer");
  assert.equal(info.falsifiedSuffix, true, "the Vortox makes the false answer mandatory");
  assert.equal(info.options!.length, 2, "every count except the true one is offered");
  assert.equal(info.options!.includes(truth!.value), false, "the true count is not an option");
});

test("a Vortox the Pit-Hag creates during play hides the next information answer (SNV-VORTOX-02)", () => {
  const assignment: Record<string, RoleId> = {
    "1": "chambermaid",
    "2": "soldier",
    "3": "monk",
    "4": "pithag",
    "5": "poisoner",
    "6": "imp",
    "7": "recluse",
  };
  const state = createGame(7);
  state.script = {
    id: "custom-mixed-pithag-vortox",
    name: "Pit-Hag Vortox",
    edition: "custom",
    source: "file",
    roles: [...Object.values(assignment), "vortox"],
  };
  state.scriptId = state.script.id;
  state.setup.count = 7;
  state.setup.roles = Object.values(assignment);
  state.phase = "night";
  state.night.number = 2;
  for (const [id, roleId] of Object.entries(assignment)) {
    const player = state.players[id];
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.team = roleTeam(roleId) === "minion" || roleTeam(roleId) === "demon" ? "evil" : "good";
  }
  state.night.queue = buildMixedNightQueue(state);
  const chambermaid = state.night.queue.find((entry) => entry.roleId === "chambermaid");
  assert.ok(chambermaid);
  const before = infoForStep(state, chambermaid, { targetIds: ["2", "3"] });
  assert.equal(before.needsChoice, false, "no Vortox in play yet");
  assert.equal(typeof before.value, "number");

  const pithag = state.night.queue.find((entry) => entry.roleId === "pithag");
  assert.ok(pithag);
  const created = completeStep(state, pithag.key, { targetIds: ["7"], roleId: "vortox" });
  assert.equal(created.ok, true, JSON.stringify(created));
  assert.equal(state.players["7"].roleId, "vortox");

  const after = infoForStep(state, chambermaid, { targetIds: ["2", "3"] });
  assert.equal(after.needsChoice, true);
  assert.equal(after.value, undefined);
  assert.equal(after.falsifiedSuffix, true);
  assert.ok(after.options!.length > 0);
});

test("a Sects & Violets information role keeps its own Vortox answer (SNV-VORTOX-02)", () => {
  const assignment: Record<string, RoleId> = {
    "1": "clockmaker",
    "2": "soldier",
    "3": "monk",
    "4": "poisoner",
    "5": "vortox",
    "6": "recluse",
    "7": "savant",
  };
  const state = createGame(7);
  state.script = {
    id: "custom-snv-vortox",
    name: "SV Vortox",
    edition: "snv",
    source: "file",
    roles: Object.values(assignment),
  };
  state.scriptId = state.script.id;
  state.setup.count = 7;
  state.setup.roles = Object.values(assignment);
  state.phase = "night";
  state.night.number = 1;
  for (const [id, roleId] of Object.entries(assignment)) {
    const player = state.players[id];
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.team = roleTeam(roleId) === "minion" || roleTeam(roleId) === "demon" ? "evil" : "good";
  }
  state.night.queue = buildSvNightQueue(state);
  const clockmaker = state.night.queue.find((entry) => entry.roleId === "clockmaker");
  assert.ok(clockmaker);
  const info = infoForStep(state, clockmaker);
  assert.equal(info.needsChoice, true);
  assert.equal(typeof info.value, "number", "the SV path keeps the computed distance");
  assert.equal(info.falsifiedSuffix, true);
  assert.equal(info.options!.includes(info.value), false, "the true distance is not offered");
});

function mixedInfoState(
  assignment: Record<string, RoleId>,
  night: number,
  extraRoles: RoleId[] = [],
): GameState {
  const state = createGame(Object.keys(assignment).length);
  state.script = {
    id: "custom-mixed-info",
    name: "Mixed information",
    edition: "custom",
    source: "file",
    roles: [...Object.values(assignment), ...extraRoles],
  };
  state.scriptId = state.script.id;
  state.setup.count = Object.keys(assignment).length;
  state.setup.roles = Object.values(assignment);
  state.phase = "night";
  state.night.number = night;
  for (const [id, roleId] of Object.entries(assignment)) {
    const player = state.players[id];
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.team = roleTeam(roleId) === "minion" || roleTeam(roleId) === "demon" ? "evil" : "good";
  }
  state.night.queue = buildMixedNightQueue(state);
  return state;
}

test("every numeric information path names values when it asks the host", () => {
  const assignment: Record<string, RoleId> = {
    "1": "chambermaid",
    "2": "chef",
    "3": "clockmaker",
    "4": "empath",
    "5": "mathematician",
    "6": "oracle",
    "7": "soldier",
    "8": "poisoner",
  };
  for (const id of [
    "chambermaid",
    "chef",
    "clockmaker",
    "empath",
    "mathematician",
    "oracle",
  ] as const) {
    const state = mixedInfoState(assignment, id === "oracle" ? 2 : 1);
    const step: NightStep = {
      key: "n1-1-" + id,
      kind: "night",
      roleId: id,
      actorId: "1",
      targetIds: ["2", "3"],
    };
    const info = moduleInfoForStep(
      state,
      roleModule(id),
      step,
      { targetIds: ["2", "3"] },
      systemPorts,
      true,
    );
    assert.equal(info?.kind, "number", id + " answers with a number");
    assert.equal(info?.needsChoice, true, id + " asks the host");
    assert.ok((info?.options?.length ?? 0) > 0, id + " names at least one possible value");
  }

  const jugglerState = mixedInfoState(assignment, 1);
  jugglerState.effects.push({
    id: "test-poison-juggler",
    kind: "poison",
    sourceId: "8",
    targetId: "1",
    start: { phase: "night", number: 1 },
    expires: null,
    active: true,
  });
  const juggler = svInfoForStep(
    jugglerState,
    { key: "n1-1-juggler", kind: "night", roleId: "juggler", actorId: "1", sv: true },
    {},
    RULESET_VERSION,
  );
  assert.equal(juggler.kind, "number");
  assert.equal(juggler.needsChoice, true);
  assert.ok(juggler.options!.length > 0, "the Juggler names at least one possible value");

  for (const id of ["clockmaker", "oracle", "mathematician"] as const) {
    const state = mixedInfoState(
      {
        "1": id,
        "2": "soldier",
        "3": "monk",
        "4": "poisoner",
        "5": "chef",
        "6": "empath",
        "7": "seamstress",
        "8": "artist",
      },
      1,
    );
    state.effects.push({
      id: "test-poison-" + id,
      kind: "poison",
      sourceId: "4",
      targetId: "1",
      start: { phase: "night", number: 1 },
      expires: null,
      active: true,
    });
    const info = svInfoForStep(
      state,
      { key: "n1-1-" + id, kind: "night", roleId: id, actorId: "1", sv: true },
      {},
      RULESET_VERSION,
    );
    assert.equal(info.needsChoice, true, id + " asks the host when impaired");
    assert.ok(info.options!.length > 0, id + " names at least one possible value");
  }
});

test("a Vortox false pair never names a character a chosen player has (SNV-VORTOX-02)", () => {
  const assignment: Record<string, RoleId> = {
    "1": "washerwoman",
    "2": "chef",
    "3": "soldier",
    "4": "monk",
    "5": "fortuneteller",
    "6": "poisoner",
    "7": "vortox",
  };
  const state = mixedInfoState(assignment, 1);
  state.setup.info.washerwoman = { roleId: "chef", pair: ["2", "3"], matchIndex: 0 };
  const step = state.night.queue.find((entry) => entry.roleId === "washerwoman");
  assert.ok(step);
  const info = infoForStep(state, step, {});
  assert.equal(info.kind, "one-of-two");
  assert.equal(info.needsChoice, true);
  assert.equal(info.roleId, null);
  assert.deepEqual(info.pair, [], "the host picks the false pair");
  assert.ok(info.options!.includes("soldier"), "a false character is offered");
  assert.equal(info.options!.includes("chef"), false, "the prepared character is not offered");
  const truthful = completeStep(state, step.key, {
    given: { kind: "one-of-two", roleId: "soldier", pair: ["2", "3"], needsChoice: false },
  });
  assert.equal(truthful.ok, false, "the second player holds the soldier");
  assert.equal("errorCode" in truthful ? truthful.errorCode : null, "error.66");
  const falsified = completeStep(state, step.key, {
    given: { kind: "one-of-two", roleId: "soldier", pair: ["2", "4"], needsChoice: false },
  });
  assert.equal(falsified.ok, true, JSON.stringify(falsified));
});

test("a Vortox character answer never names the real character (SNV-VORTOX-02)", () => {
  const assignment: Record<string, RoleId> = {
    "1": "undertaker",
    "2": "chef",
    "3": "soldier",
    "4": "monk",
    "5": "fortuneteller",
    "6": "poisoner",
    "7": "vortox",
  };
  const state = mixedInfoState(assignment, 2);
  state.deaths.push({
    id: "execution-1",
    playerId: "2",
    roleId: "chef",
    cause: "execution",
    phase: "day",
    number: 1,
    at: "2030-01-01T00:00:00.000Z",
  });
  state.night.queue = buildMixedNightQueue(state);
  const step = state.night.queue.find((entry) => entry.roleId === "undertaker");
  assert.ok(step);
  const info = infoForStep(state, step, {});
  assert.equal(info.kind, "character");
  assert.equal(info.needsChoice, true);
  assert.equal(info.roleId, null);
  assert.equal(info.value, undefined);
  assert.equal(info.options!.includes("chef"), false, "the real character is not offered");
  assert.ok(info.options!.includes("soldier"));
  const honest = completeStep(state, step.key, { given: { kind: "character", roleId: "chef" } });
  assert.equal(honest.ok, false, "the real character is not a legal answer");
  const falsified = completeStep(state, step.key, {
    given: { kind: "character", roleId: "soldier" },
  });
  assert.equal(falsified.ok, true, JSON.stringify(falsified));
});

test("a dead Vortox gives true information again (SNV-VORTOX-02)", () => {
  const assignment: Record<string, RoleId> = {
    "1": "chambermaid",
    "2": "chef",
    "3": "soldier",
    "4": "monk",
    "5": "poisoner",
    "6": "fortuneteller",
    "7": "vortox",
  };
  const state = mixedInfoState(assignment, 1);
  const step = state.night.queue.find((entry) => entry.roleId === "chambermaid");
  assert.ok(step);
  const live = infoForStep(state, step, { targetIds: ["2", "3"] });
  assert.equal(live.needsChoice, true, "a living Vortox forces the host's false answer");
  assert.equal(live.value, undefined);
  state.players["7"].alive = false;
  const dead = infoForStep(state, step, { targetIds: ["2", "3"] });
  assert.equal(dead.needsChoice, false);
  assert.equal(typeof dead.value, "number");
});

test("a poisoned Vortox gives true information again (SNV-VORTOX-02)", () => {
  const assignment: Record<string, RoleId> = {
    "1": "chambermaid",
    "2": "chef",
    "3": "soldier",
    "4": "monk",
    "5": "poisoner",
    "6": "fortuneteller",
    "7": "vortox",
  };
  const state = mixedInfoState(assignment, 1);
  const step = state.night.queue.find((entry) => entry.roleId === "chambermaid");
  assert.ok(step);
  const live = infoForStep(state, step, { targetIds: ["2", "3"] });
  assert.equal(live.needsChoice, true, "a living Vortox forces the host's false answer");
  assert.equal(live.value, undefined);
  state.effects.push({
    id: "poison-vortox",
    kind: "poison",
    sourceId: "5",
    targetId: "7",
    start: { phase: "night", number: 1 },
    expires: { phase: "night", number: 2 },
    active: true,
  } as Effect);
  const poisoned = infoForStep(state, step, { targetIds: ["2", "3"] });
  assert.equal(poisoned.needsChoice, false, "an impaired Vortox does not falsify");
  assert.equal(typeof poisoned.value, "number");
});

test("an old mixed Vortox journal still replays and keeps its undo (SNV-VORTOX-02)", () => {
  const assignment: Record<string, RoleId> = {
    "1": "washerwoman",
    "2": "chef",
    "3": "soldier",
    "4": "monk",
    "5": "fortuneteller",
    "6": "poisoner",
    "7": "vortox",
  };
  const state = mixedInfoState(assignment, 1);
  state.setup.info.washerwoman = { roleId: "chef", pair: ["2", "3"], matchIndex: 0 };
  const step = state.night.queue.find((entry) => entry.roleId === "washerwoman");
  assert.ok(step);
  const runtime = createRuntime();
  const applied = applyCommand(
    state,
    {
      id: "old-washerwoman-answer",
      type: "completeNightStep",
      payload: {
        key: step.key,
        given: { kind: "one-of-two", roleId: "chef", pair: ["2", "3"], needsChoice: false },
      },
      at: "2030-01-01T00:00:00.000Z",
      rulesetVersion: MINSTREL_EXECUTION_CYCLE_RULESET_VERSION,
    },
    runtime,
  );
  assert.equal(applied.status, "allowed", JSON.stringify(applied));
  assert.equal(
    state.journal?.entries.at(-1)?.rulesetVersion,
    MINSTREL_EXECUTION_CYCLE_RULESET_VERSION,
  );
  const replayed = replay(state.journal, runtime);
  assert.equal(replayed.ok, true, replayed.ok ? "" : replayed.error);
  if (!replayed.ok) return;
  assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
  assert.equal(journalIntegrity(state), null, "the old journal reproduces its saved state");
});

test("the current version refuses the truthful answer of an old Vortox journal (SNV-VORTOX-02)", () => {
  const assignment: Record<string, RoleId> = {
    "1": "washerwoman",
    "2": "chef",
    "3": "soldier",
    "4": "monk",
    "5": "fortuneteller",
    "6": "poisoner",
    "7": "vortox",
  };
  const state = mixedInfoState(assignment, 1);
  state.setup.info.washerwoman = { roleId: "chef", pair: ["2", "3"], matchIndex: 0 };
  const step = state.night.queue.find((entry) => entry.roleId === "washerwoman");
  assert.ok(step);
  const runtime = createRuntime();
  const withoutGiven = applyCommand(
    state,
    {
      id: "current-washerwoman-empty",
      type: "completeNightStep",
      payload: { key: step.key },
      at: "2030-01-01T00:00:00.000Z",
      rulesetVersion: RULESET_VERSION,
    },
    runtime,
  );
  assert.notEqual(withoutGiven.status, "allowed", "the host must answer first");
  const truthful = applyCommand(
    state,
    {
      id: "current-washerwoman-truth",
      type: "completeNightStep",
      payload: {
        key: step.key,
        given: { kind: "one-of-two", roleId: "chef", pair: ["2", "3"], needsChoice: false },
      },
      at: "2030-01-01T00:00:00.000Z",
      rulesetVersion: RULESET_VERSION,
    },
    runtime,
  );
  assert.notEqual(truthful.status, "allowed", "the prepared answer is not a legal Vortox answer");
});
