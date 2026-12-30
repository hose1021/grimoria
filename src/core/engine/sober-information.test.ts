import test from "node:test";
import assert from "node:assert/strict";
import {
  applyCommand,
  canonicalState,
  createRuntime,
  currentStep,
  infoForStep,
  replay,
} from "./index.ts";
import { createGame } from "../model/state.ts";
import {
  badMoonRisingScript,
  sectsAndVioletsScript,
  troubleBrewingScript,
} from "../model/scripts.ts";
import type { Command, RoleId } from "../model/types.ts";
import { ACQUIRED_WIDOW_RULESET_VERSION } from "./command-versions.ts";

function game(
  assignment: Record<string, RoleId>,
  script = troubleBrewingScript(),
  version?: string,
) {
  const state = createGame(Object.keys(assignment).length);
  const runtime = createRuntime();
  let index = 0;

  const attempt = (type: Command["type"], payload: ExternalRecord) => {
    const command: Command = {
      type,
      payload,
      id: "sober-" + ++index,
      at: "2030-01-01T00:00:00Z",
    };

    if (version) command.rulesetVersion = version;

    return applyCommand(state, command, runtime);
  };

  const run = (type: Command["type"], payload: ExternalRecord = {}) => {
    const result = attempt(type, payload);
    assert.equal(result.status, "allowed", JSON.stringify(result));
  };

  const refuse = (payload: ExternalRecord) => {
    const before = canonicalState(state),
      journal = JSON.stringify(state.journal);

    const result = attempt("completeNightStep", payload);
    assert.notEqual(result.status, "allowed", JSON.stringify(result));
    assert.deepEqual(canonicalState(state), before);
    assert.equal(JSON.stringify(state.journal), journal);
  };

  const step = (role: RoleId) => {
    const step = currentStep(state);
    assert.equal(step?.roleId, role);

    return step!;
  };

  const complete = (role: RoleId, payload: ExternalRecord = {}) =>
    run("completeNightStep", { key: step(role).key, ...payload });

  const replays = () => {
    const result = replay(state.journal);
    assert.equal(result.ok, true, JSON.stringify(result));

    if (result.ok) assert.deepEqual(canonicalState(result.state), canonicalState(state));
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
  run("startGame", { options: { assignment } });

  return { state, run, refuse, step, complete, replays };
}

const infoRoles = {
  "1": "chef",
  "2": "empath",
  "3": "fortuneteller",
  "4": "poisoner",
  "5": "imp",
} satisfies Record<string, RoleId>;

test("healthy Trouble Brewing numbers and yes/no information reject wrong explicit answers atomically", () => {
  const g = game(infoRoles);
  g.complete("poisoner", { targetIds: ["5"] });
  const chef = g.step("chef");
  assert.equal(infoForStep(g.state, chef).value, 1);
  g.refuse({ key: chef.key, given: { kind: "number", value: 0 } });
  g.refuse({ key: chef.key, given: { kind: "yes-no", value: true } });
  g.refuse({ key: chef.key, given: { kind: "number", value: 1, answerText: "0" } });
  g.complete("chef", { given: { kind: "number", value: 1 } });
  const empath = g.step("empath");
  assert.equal(infoForStep(g.state, empath).value, 0);
  g.refuse({ key: empath.key, given: { kind: "number", value: 2 } });
  g.complete("empath");
  const ft = g.step("fortuneteller");
  const targetIds = ["4", "5"];
  assert.equal(infoForStep(g.state, ft, { targetIds }).value, true);
  g.refuse({ key: ft.key, targetIds, given: { kind: "yes-no", value: false } });
  g.complete("fortuneteller", { targetIds, given: { kind: "yes-no", value: true } });
  g.replays();
});

test("healthy Undertaker and Ravenkeeper cannot replace their singleton character answer", () => {
  const g = game({
    "1": "undertaker",
    "2": "ravenkeeper",
    "3": "soldier",
    "4": "poisoner",
    "5": "imp",
  });

  g.complete("poisoner", { targetIds: ["5"] });
  g.run("endNight");
  g.run("executeByDecision", { playerId: "3" });
  g.run("endDay");
  g.complete("poisoner", { targetIds: ["4"] });
  g.complete("imp", { targetIds: ["2"] });

  const raven = g.step("ravenkeeper"),
    targetIds = ["5"];

  const info = infoForStep(g.state, raven, { targetIds });
  assert.equal(info.roleId, "imp");
  assert.equal(info.needsChoice, false);
  g.refuse({ key: raven.key, targetIds, given: { kind: "character", roleId: "mayor" } });
  g.refuse({
    key: raven.key,
    targetIds,
    given: { kind: "character", roleId: "imp", playerId: "4" },
  });
  g.complete("ravenkeeper", { targetIds, given: { kind: "character", roleId: "imp" } });
  const u = g.step("undertaker");
  assert.equal(infoForStep(g.state, u).roleId, "soldier");
  g.refuse({ key: u.key, given: { kind: "character", roleId: "mayor" } });
  g.complete("undertaker");
  g.replays();
});

test("a poisoned Empath and a healthy Chef with Spy registration retain legal host answers", () => {
  const g = game(infoRoles);
  g.complete("poisoner", { targetIds: ["2"] });
  g.complete("chef");
  const info = infoForStep(g.state, g.step("empath"));
  assert.equal(info.impaired, true);
  assert.ok(info.options?.includes(2));
  g.complete("empath", { given: { kind: "number", value: 2 } });
  g.replays();
  const r = game({ "1": "chef", "2": "empath", "3": "soldier", "4": "spy", "5": "imp" });
  const options = infoForStep(r.state, r.step("chef"));
  assert.equal(options.impaired, false);
  assert.ok(options.options?.includes(0));
  assert.ok(options.options?.includes(1));
  r.complete("chef", { given: { kind: "number", value: 0 } });
  r.replays();
});

test("healthy Clockmaker is deterministic while Vortox false choices remain legal", () => {
  const a = {
    "1": "savant",
    "2": "clockmaker",
    "3": "oracle",
    "4": "witch",
    "5": "nodashii",
  } satisfies Record<string, RoleId>;

  for (const demon of ["nodashii", "vortox"] as const) {
    const g = game({ ...a, "5": demon }, sectsAndVioletsScript());

    for (let guard = 0; guard < 10 && currentStep(g.state)?.roleId !== "clockmaker"; guard++) {
      const step = currentStep(g.state)!;
      assert.ok(step);
      const payload: ExternalRecord = { key: step.key };

      if (step.minTargets) payload.targetIds = ["2"];
      g.run("completeNightStep", payload);
    }

    const step = g.step("clockmaker"),
      info = infoForStep(g.state, step);

    assert.equal(info.impaired, false);

    if (demon === "vortox") {
      assert.equal(info.falsifiedSuffix, true);
      assert.ok(info.options?.length);
      g.refuse({ key: step.key, given: { kind: "number", value: info.value } });
      g.complete("clockmaker", { given: { kind: "number", value: info.options![0] } });
    } else {
      assert.equal(info.needsChoice, false);
      g.refuse({ key: step.key, given: { kind: "number", value: Number(info.value) + 1 } });
      g.complete("clockmaker", { given: { kind: "number", value: info.value } });
    }

    g.replays();
  }
});

test("published 1.3.0 journals retain erroneous recorded sober answers exactly", () => {
  const g = game(infoRoles, troubleBrewingScript(), ACQUIRED_WIDOW_RULESET_VERSION);
  g.complete("poisoner", { targetIds: ["5"] });
  g.complete("chef", { given: { kind: "number", value: 0 } });
  assert.deepEqual(g.state.night.queue.find((s) => s.roleId === "chef")?.given, {
    kind: "number",
    value: 0,
  });
  g.replays();
});

test("a healthy Chambermaid cannot name a wrong wake count (BMR-CHAMBERMAID-01)", () => {
  const g = game(
    { "1": "chambermaid", "2": "gossip", "3": "professor", "4": "assassin", "5": "zombuul" },
    badMoonRisingScript(),
  );

  const targetIds = ["2", "3"],
    step = g.step("chambermaid"),
    info = infoForStep(g.state, step, { targetIds });

  assert.equal(info.needsChoice, false);
  assert.equal(info.value, 0);
  g.refuse({ key: step.key, targetIds, given: { kind: "number", value: 2 } });
  g.complete("chambermaid", { targetIds, given: { kind: "number", value: 0 } });
  g.replays();
});
