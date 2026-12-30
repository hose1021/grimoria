import test from "node:test";
import assert from "node:assert/strict";
import { applyCommand, canonicalState, createRuntime, infoForStep, replay } from "./index.ts";
import { createGame, realTeamOf } from "../model/state.ts";
import { comradeDemonScript } from "../model/scripts.ts";
import type { Command, RoleId, Script } from "../model/types.ts";
import { LILMONSTA_HOLDER_SKIP_RULESET_VERSION } from "./command-versions.ts";
import { encodeRevolutionaryRegistration } from "../model/revolutionary.ts";

const roles = {
  1: "noble",
  2: "empath",
  3: "dreamer",
  4: "spy",
  5: "pukka",
} satisfies Record<string, RoleId>;

const AT = "2030-01-01T00:00:00.000Z";

function fixture(
  script: Script = comradeDemonScript(),
  assignment: Record<string, RoleId> = roles,
) {
  const state = createGame(Object.keys(assignment).length);
  const runtime = createRuntime();
  let count = 0;

  const attempt = (type: Command["type"], payload: ExternalRecord) =>
    applyCommand(state, { type, payload, id: "rev-" + ++count, at: AT }, runtime);

  const run = (type: Command["type"], payload: ExternalRecord) => {
    const result = attempt(type, payload);
    assert.equal(result.status, "allowed", JSON.stringify(result));
  };

  run("bagUpdate", {
    patch: {
      script,
      count: Object.keys(assignment).length,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: [],
    },
  });

  return { state, attempt, run };
}

test("Revolutionary requires consent and circular adjacency, and forbids cross-alignment assignments", () => {
  const { state, attempt, run } = fixture();
  assert.equal(
    attempt("bagUpdate", {
      patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: false } },
    }).status,
    "rejected",
  );
  assert.equal(
    attempt("bagUpdate", { patch: { revolutionary: { pair: ["1", "3"], consentConfirmed: true } } })
      .status,
    "rejected",
  );
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "5"], consentConfirmed: true } } });
  assert.equal(attempt("startGame", { options: { assignment: roles } }).status, "rejected");
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment: roles } });
  assert.deepEqual(state.setup.revolutionary?.pair, ["1", "2"]);
  const restored = replay(state.journal);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(canonicalState(restored.state), canonicalState(state));
});

test("Comrade Demon permits only an explicitly chosen good+Spy pairing", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["3", "4"], consentConfirmed: true } } });
  assert.equal(attempt("startGame", { options: { assignment: roles } }).status, "rejected");
  run("bagUpdate", {
    patch: { revolutionary: { pair: ["3", "4"], consentConfirmed: true, spyAsGood: true } },
  });
  run("startGame", { options: { assignment: roles } });
  assert.equal(realTeamOf(state.players["3"]), "good");
  assert.equal(realTeamOf(state.players["4"]), "evil");
  assert.equal(Boolean(state.setup.revolutionary?.spent), false);
  const wrong = fixture();
  wrong.run("bagUpdate", {
    patch: { revolutionary: { pair: ["1", "5"], consentConfirmed: true, spyAsGood: true } },
  });
  assert.equal(wrong.attempt("startGame", { options: { assignment: roles } }).status, "rejected");
});

test("Revolutionary deal constrains random role assignments and preserves pair adjacency", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "5"], consentConfirmed: true } } });
  run("dealGame", {});
  assert.equal(realTeamOf(state.players["1"]), realTeamOf(state.players["5"]));
  const badOrder = ["1", "2", "5", "3", "4"];
  assert.equal(attempt("setOrder", { order: badOrder }).status, "rejected");
});

test("Dreamer uses one explicitly chosen Revolutionary registration without weakening correct answers", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment: roles } });
  const dreamer = state.night.queue.find((s) => s.roleId === "dreamer")!;
  assert.ok(dreamer);
  const good = { kind: "role-pair", pair: ["noble", "pukka"] };
  const falseAnswer = { kind: "role-pair", pair: ["fisherman", "pukka"] };
  const ordinary = infoForStep(state, dreamer, { targetIds: ["1"] });
  assert.ok(ordinary.options?.includes("noble|pukka"));
  assert.ok(!ordinary.options?.includes("fisherman|pukka"));

  const rejected = attempt("completeNightStep", {
    key: dreamer.key,
    targetIds: ["1"],
    given: falseAnswer,
  });

  assert.notEqual(rejected.status, "allowed");
  assert.equal(Boolean(state.setup.revolutionary?.spent), false);
  const registrations = { "1": encodeRevolutionaryRegistration("fisherman", null) };
  const options = infoForStep(state, dreamer, { targetIds: ["1"], registrations });
  assert.ok(options.options?.includes("fisherman|pukka"));
  assert.ok(!options.options?.includes("noble|pukka"));
  assert.notEqual(
    attempt("completeNightStep", { key: dreamer.key, targetIds: ["1"], registrations, given: good })
      .status,
    "allowed",
  );
  assert.equal(Boolean(state.setup.revolutionary?.spent), false);
  run("completeNightStep", {
    key: dreamer.key,
    targetIds: ["1"],
    registrations,
    given: falseAnswer,
  });
  assert.equal(state.setup.revolutionary?.spent?.playerId, "1");
  const restored = replay(state.journal);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(canonicalState(restored.state), canonicalState(state));
  const empath = state.night.queue.find((s) => s.roleId === "empath")!;
  assert.notEqual(
    attempt("completeNightStep", {
      key: empath.key,
      registrations: { "1": encodeRevolutionaryRegistration(null, "evil") },
    }).status,
    "allowed",
  );
});

test("Empath registration changes only the chosen observation and is consumed atomically", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment: roles } });
  const empath = state.night.queue.find((s) => s.roleId === "empath")!;
  const before = infoForStep(state, empath, {}).value;
  assert.equal(before, 0);
  const registrations = { "1": encodeRevolutionaryRegistration(null, "evil") };
  assert.equal(infoForStep(state, empath, { registrations }).value, 1);
  assert.notEqual(
    attempt("completeNightStep", {
      key: empath.key,
      registrations: { "2": encodeRevolutionaryRegistration(null, "evil") },
    }).status,
    "allowed",
  );
  assert.equal(Boolean(state.setup.revolutionary?.spent), false);
  run("completeNightStep", { key: empath.key, registrations });
  assert.equal(state.setup.revolutionary?.spent?.value, "rev::evil");
  const dreamer = state.night.queue.find((s) => s.roleId === "dreamer")!;
  assert.notEqual(
    attempt("completeNightStep", {
      key: dreamer.key,
      targetIds: ["2"],
      registrations: { "2": encodeRevolutionaryRegistration("fisherman", null) },
      given: { kind: "role-pair", pair: ["fisherman", "pukka"] },
    }).status,
    "allowed",
  );
});

test("Noble may spend Revolutionary registration only on a valid one-evil trio", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment: roles } });
  const noble = state.night.queue.find((s) => s.roleId === "noble")!;
  const registrations = { "2": encodeRevolutionaryRegistration(null, "evil") };
  assert.notEqual(
    attempt("completeNightStep", { key: noble.key, targetIds: ["2", "4", "5"], registrations })
      .status,
    "allowed",
  );
  assert.equal(Boolean(state.setup.revolutionary?.spent), false);
  run("completeNightStep", { key: noble.key, targetIds: ["1", "2", "3"], registrations });
  assert.equal(state.setup.revolutionary?.spent?.playerId, "2");
});

test("custom Revolutionary scripts preserve metadata but require explicit manual handling", () => {
  const { state, attempt, run } = fixture({ ...comradeDemonScript(), id: "custom-rev" });
  assert.deepEqual(state.script.fabled, ["sentinel", "revolutionary"]);
  assert.equal(
    attempt("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } })
      .status,
    "rejected",
  );
  assert.equal(attempt("startGame", { options: { assignment: roles } }).status, "rejected");
  run("bagUpdate", { patch: { revolutionaryManual: true } });
  run("startGame", { options: { assignment: roles } });
  assert.equal(state.setup.revolutionaryManual, true);
});

test("prepared Investigator needs an explicit registration at the wake and spends it only after delivery", () => {
  const script = comradeDemonScript();
  const { state, attempt, run } = fixture(script);
  const assignment = { ...roles, 3: "investigator" };
  run("bagUpdate", {
    patch: {
      roles: Object.values(assignment),
      revolutionary: { pair: ["1", "2"], consentConfirmed: true },
    },
  });
  run("dealGame", { options: { assignment } });
  run("setSetupInfo", { roleId: "investigator", info: { roleId: "marionette", pair: ["1", "2"] } });
  run("startNight", {});
  const investigator = state.night.queue.find((s) => s.roleId === "investigator")!;
  assert.ok(investigator);
  assert.equal(infoForStep(state, investigator, {}).missing, true);
  assert.notEqual(attempt("completeNightStep", { key: investigator.key }).status, "allowed");
  assert.equal(Boolean(state.setup.revolutionary?.spent), false);
  const registrations = { "1": encodeRevolutionaryRegistration("marionette", null) };
  assert.equal(infoForStep(state, investigator, { registrations }).missing, undefined);
  run("completeNightStep", { key: investigator.key, registrations });
  assert.equal(state.setup.revolutionary?.spent?.value, "rev:marionette:");
  const restored = replay(state.journal);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(canonicalState(restored.state), canonicalState(state));
});

test("Moonchild chooses the pair's explicit registered alignment at announcement, and replays the spent mark", () => {
  const assignment = { ...roles, 6: "moonchild" };
  const { state, attempt, run } = fixture(comradeDemonScript(), assignment);
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment } });

  for (const step of state.night.queue.slice()) {
    if (!step.done && !step.skipped) {
      if (step.roleId === "pukka") {
        run("completeNightStep", { key: step.key, targetIds: ["3"] });
        continue;
      }

      if (step.roleId === "noble") {
        run("completeNightStep", { key: step.key, targetIds: ["2", "3", "4"] });
        continue;
      }

      if (step.roleId === "dreamer") {
        run("completeNightStep", {
          key: step.key,
          targetIds: ["1"],
          given: { kind: "role-pair", pair: ["noble", "pukka"] },
        });
        continue;
      }

      if (step.roleId === "empath" || step.roleId === "spy") {
        run("completeNightStep", { key: step.key });
        continue;
      }

      const result = attempt("skipStep", { key: step.key, reason: "fixture" });
      assert.equal(result.status, "allowed", JSON.stringify(result));
    }
  }

  run("endNight", {});
  run("executeByDecision", { playerId: "6" });
  assert.notEqual(
    attempt("moonchildChoice", { targetId: "3", revolutionaryRegistration: "rev::evil" }).status,
    "allowed",
  );
  assert.equal(Boolean(state.setup.revolutionary?.spent), false);
  run("moonchildChoice", { targetId: "1", revolutionaryRegistration: "rev::evil" });
  assert.equal(state.players["6"].used?.moonchildTargetEvil, true);
  assert.equal(state.setup.revolutionary?.spent?.playerId, "1");
  const restored = replay(state.journal);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(canonicalState(restored.state), canonicalState(state));
});

test("new games must record pair or manual mode, while old journal keeps implicit manual setup", () => {
  const current = fixture();
  assert.equal(current.attempt("startGame", { options: { assignment: roles } }).status, "rejected");
  current.run("bagUpdate", { patch: { revolutionaryManual: true } });
  current.run("startGame", { options: { assignment: roles } });
  assert.equal(current.state.setup.revolutionaryManual, true);
  const old = createGame(5);
  const runtime = createRuntime();

  for (const [i, command] of [
    {
      type: "bagUpdate",
      payload: {
        patch: {
          script: comradeDemonScript(),
          count: 5,
          resetRoster: true,
          roles: Object.values(roles),
          bluffs: [],
        },
      },
    },
    { type: "startGame", payload: { options: { assignment: roles } } },
  ].entries()) {
    const result = applyCommand(
      old,
      {
        ...command,
        id: "legacy-rev-" + i,
        at: AT,
        rulesetVersion: LILMONSTA_HOLDER_SKIP_RULESET_VERSION,
      },
      runtime,
    );

    assert.equal(result.status, "allowed", JSON.stringify(result));
  }

  assert.equal(old.setup.revolutionary, undefined);
  assert.equal(old.setup.revolutionaryManual, undefined);
  const restored = replay(old.journal);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(canonicalState(restored.state), canonicalState(old));
});

test("Comrade Demon Barber swaps characters without moving the consenting pair, side or spent registration", () => {
  const assignment = { ...roles, 6: "barber" };
  const { state, attempt, run } = fixture(comradeDemonScript(), assignment);
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment } });

  for (const step of state.night.queue.slice()) {
    if (step.done || step.skipped) continue;

    if (step.roleId === "pukka") run("completeNightStep", { key: step.key, targetIds: ["4"] });
    else if (step.roleId === "noble")
      run("completeNightStep", { key: step.key, targetIds: ["1", "2", "5"] });
    else if (step.roleId === "dreamer")
      run("completeNightStep", {
        key: step.key,
        targetIds: ["1"],
        registrations: { "1": "rev:fisherman:" },
        given: { kind: "role-pair", pair: ["fisherman", "pukka"] },
      });
    else if (["empath", "spy"].includes(step.roleId || ""))
      run("completeNightStep", { key: step.key });
    else run("skipStep", { key: step.key, reason: "fixture" });
  }

  const spent = structuredClone(state.setup.revolutionary?.spent);
  run("endNight", {});
  run("executeByDecision", { playerId: "6" });
  run("endDay", {});
  const barber = state.night.queue.find((s) => s.roleId === "barber")!;
  assert.ok(barber);
  run("completeNightStep", { key: barber.key, targetIds: ["2", "3"] });
  assert.equal(state.players["2"].roleId, "dreamer");
  assert.equal(state.players["3"].roleId, "empath");
  assert.deepEqual(state.setup.revolutionary?.pair, ["1", "2"]);
  assert.deepEqual(state.setup.revolutionary?.spent, spent);
  assert.equal(realTeamOf(state.players["2"]), "good");

  const dreamer = state.night.queue.find(
    (s) => s.roleId === "dreamer" && s.actorId === "2" && !s.done,
  )!;

  if (dreamer)
    assert.notEqual(
      attempt("completeNightStep", {
        key: dreamer.key,
        targetIds: ["1"],
        registrations: { "1": "rev:fisherman:" },
        given: { kind: "role-pair", pair: ["fisherman", "pukka"] },
      }).status,
      "allowed",
    );
  const restored = replay(state.journal);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(canonicalState(restored.state), canonicalState(state));
});

test("random Comrade Pukka/Marionette deals satisfy both Revolutionary pair and Demon neighbour constraints", () => {
  const assignment = { ...roles, 4: "marionette" };

  for (const pair of [
    ["1", "2"],
    ["1", "5"],
    ["2", "3"],
    ["4", "5"],
  ] as const) {
    const { state, run } = fixture(comradeDemonScript(), assignment);
    run("bagUpdate", {
      patch: {
        revolutionary: { pair: [...pair], consentConfirmed: true },
        marionetteShownId: "fisherman",
      },
    });
    run("dealGame", {});
    assert.equal(realTeamOf(state.players[pair[0]]), realTeamOf(state.players[pair[1]]));
    const m = state.order.findIndex((id) => state.players[id]?.roleId === "marionette");
    const d = state.order.findIndex((id) => state.players[id]?.roleId === "pukka");
    assert.ok(Math.abs(m - d) === 1 || Math.abs(m - d) === state.order.length - 1);
  }
});

test("healthy Noble cannot select zero or two evil registrants, but ordinary Spy registration is still independent", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment: roles } });
  const noble = state.night.queue.find((s) => s.roleId === "noble")!;
  assert.notEqual(
    attempt("completeNightStep", { key: noble.key, targetIds: ["1", "2", "3"] }).status,
    "allowed",
  );
  assert.notEqual(
    attempt("completeNightStep", { key: noble.key, targetIds: ["1", "4", "5"] }).status,
    "allowed",
  );
  run("completeNightStep", {
    key: noble.key,
    targetIds: ["1", "4", "5"],
    registrations: { "4": "good" },
  });
  assert.equal(
    state.setup.revolutionary?.spent,
    undefined,
    "Spy uses own registration, not Fabled",
  );
});

test("confirmed Revolutionary pair and manual mode cannot be changed or deleted after deal", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("dealGame", { options: { assignment: roles } });
  const before = canonicalState(state);

  for (const patch of [
    { revolutionary: { pair: ["1", "5"], consentConfirmed: true } },
    { revolutionary: null },
    { revolutionaryManual: true },
  ]) {
    assert.equal(attempt("bagUpdate", { patch }).status, "rejected");
    assert.deepEqual(canonicalState(state), before);
  }

  run("startGame", {});
  assert.deepEqual(state.setup.revolutionary?.pair, ["1", "2"]);
});

test("healthy automatic Comrade Empath cannot bypass a registration by entering an arbitrary answer", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment: roles } });
  const step = state.night.queue.find((s) => s.roleId === "empath")!;
  const before = canonicalState(state);
  assert.equal(infoForStep(state, step, {}).value, 0);
  assert.notEqual(
    attempt("completeNightStep", { key: step.key, given: { kind: "number", value: 2 } }).status,
    "allowed",
  );
  assert.deepEqual(canonicalState(state), before);
  run("completeNightStep", { key: step.key, given: { kind: "number", value: 0 } });
  assert.equal(state.setup.revolutionary?.spent, undefined);
});

test("Moonchild may use healthy Spy's ordinary good registration even after the Fabled use, but not poisoned Spy", () => {
  const assignment = { ...roles, 6: "moonchild" };

  for (const poisoned of [false, true]) {
    const { state, attempt, run } = fixture(comradeDemonScript(), assignment);
    run("bagUpdate", {
      patch: { revolutionary: { pair: ["3", "4"], consentConfirmed: true, spyAsGood: true } },
    });
    run("startGame", { options: { assignment } });

    for (const step of state.night.queue.slice()) {
      if (step.done || step.skipped) continue;

      if (step.roleId === "pukka")
        run("completeNightStep", { key: step.key, targetIds: [poisoned ? "4" : "2"] });
      else if (step.roleId === "noble")
        run("completeNightStep", {
          key: step.key,
          targetIds: ["1", "2", "3"],
          registrations: { "3": "rev::evil" },
        });
      else if (step.roleId === "dreamer")
        run("completeNightStep", {
          key: step.key,
          targetIds: ["2"],
          given: { kind: "role-pair", pair: ["empath", "pukka"] },
        });
      else if (step.roleId === "empath")
        run("completeNightStep", { key: step.key, given: { kind: "number", value: 0 } });
      else if (step.roleId === "spy") run("completeNightStep", { key: step.key });
      else run("skipStep", { key: step.key, reason: "fixture" });
    }

    const spent = structuredClone(state.setup.revolutionary?.spent);
    assert.ok(spent);
    run("endNight", {});
    run("executeByDecision", { playerId: "6" });

    if (poisoned) {
      assert.notEqual(
        attempt("moonchildChoice", { targetId: "4", spyRegistersGood: true }).status,
        "allowed",
      );
      run("moonchildChoice", { targetId: "4" });
      assert.equal(state.players["6"].used?.moonchildTargetEvil, true);
    } else {
      run("moonchildChoice", { targetId: "4", spyRegistersGood: true });
      assert.equal(state.players["6"].used?.moonchildTargetEvil, false);
    }

    assert.deepEqual(state.setup.revolutionary?.spent, spent);
    run("endDay", {});
    const moon = state.night.queue.find((s) => s.roleId === "moonchild");

    if (!poisoned) {
      assert.ok(moon);
      run("completeNightStep", { key: moon.key, targetIds: ["4"], deathIds: ["4"] });
      assert.equal(state.players["4"].alive, false);
    }

    const restored = replay(state.journal);
    assert.equal(restored.ok, true, JSON.stringify(restored));
    assert.deepEqual(canonicalState(restored.state), canonicalState(state));
  }
});

test("healthy Empath's ordinary Spy registration is checked without spending Revolutionary", () => {
  const assignment = { "1": "noble", "2": "dreamer", "3": "empath", "4": "spy", "5": "pukka" };
  const { state, attempt, run } = fixture(comradeDemonScript(), assignment);
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment } });
  const empath = state.night.queue.find((s) => s.roleId === "empath")!;
  assert.equal(infoForStep(state, empath, {}).value, 1);
  assert.equal(infoForStep(state, empath, { registrations: { "4": "good" } }).value, 0);
  assert.notEqual(
    attempt("completeNightStep", {
      key: empath.key,
      registrations: { "4": "good" },
      given: { kind: "number", value: 1 },
    }).status,
    "allowed",
  );
  run("completeNightStep", {
    key: empath.key,
    registrations: { "4": "good" },
    given: { kind: "number", value: 0 },
  });
  assert.equal(state.setup.revolutionary?.spent, undefined);
});

test("Fisherman oral advice optionally spends the one shared registration exactly once", () => {
  const assignment = { ...roles, 3: "fisherman" };
  const { state, attempt, run } = fixture(comradeDemonScript(), assignment);
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment } });

  for (const step of state.night.queue.slice()) {
    if (step.done || step.skipped) continue;

    if (step.roleId === "pukka") run("completeNightStep", { key: step.key, targetIds: ["4"] });
    else if (step.roleId === "noble")
      run("completeNightStep", { key: step.key, targetIds: ["1", "2", "5"] });
    else if (["empath", "spy"].includes(step.roleId || ""))
      run("completeNightStep", { key: step.key });
    else run("skipStep", { key: step.key, reason: "fixture" });
  }

  run("endNight", {});
  const before = canonicalState(state);
  assert.notEqual(
    attempt("fishermanAdvice", {
      playerId: "3",
      advice: "",
      revolutionaryRegistration: { playerId: "4", value: "rev::good" },
    }).status,
    "allowed",
  );
  assert.deepEqual(canonicalState(state), before);
  run("fishermanAdvice", {
    playerId: "3",
    advice: "",
    revolutionaryRegistration: { playerId: "1", value: "rev::evil" },
  });
  assert.equal(state.players["3"].used.fisherman, true);
  assert.equal(state.setup.revolutionary?.spent?.playerId, "1");
  const after = canonicalState(state);
  assert.notEqual(
    attempt("fishermanAdvice", {
      playerId: "3",
      advice: "",
      revolutionaryRegistration: { playerId: "2", value: "rev::evil" },
    }).status,
    "allowed",
  );
  assert.deepEqual(canonicalState(state), after);
  const restored = replay(state.journal);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(canonicalState(restored.state), after);
});
