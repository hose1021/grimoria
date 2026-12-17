import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";

import {
  applyCommand,
  canonicalState,
  createRuntime,
  currentStep,
  infoForStep,
  isImpaired,
  kill,
  replay,
} from "./index.ts";
import { fingerprintOf } from "./command-state.ts";
import { importPlayableGame, journalIntegrity } from "./import-integrity.ts";
import { HARPY_MADNESS_RULESET_VERSION, RULESET_VERSION } from "./command-versions.ts";
import { ALL_ROLES, CAROUSEL_ALL, bagErrors, compositionFor } from "../model/rules.ts";
import type { SetupProblem } from "../model/rules.ts";
import { dealGame, setupErrors } from "./setup.ts";
import { nightOrderRank } from "../model/night-order.ts";
import { appendCarouselConditionalSteps } from "./night.ts";
import { bountyHunterReveals } from "./information-facts.ts";
import type { Command, Effect, GameState, NightStep, RoleId, Script } from "../model/types.ts";
import type { Runtime } from "./runtime.ts";
import {
  createGame,
  effectiveRoleId,
  exportGame,
  hasAbility,
  hasTrueAbility,
  importGame,
  publicGameView,
} from "../model/state.ts";
import { alVsAlScript } from "../model/scripts.ts";
import { createGameStore } from "../../application/store/create-game-store.ts";
import type { GameStore } from "../../application/store/create-game-store.ts";
import type { GameStorage, StorePorts } from "../../application/ports/index.ts";
import { playerSnapshot } from "../../application/read-models/index.ts";

const SCRIPT: Script = {
  id: "carousel-proof",
  name: "Carousel proof",
  edition: "carousel",
  source: "file",
  roles: ["bountyhunter", "chef", "empath", "poisoner", "imp"],
};

const ASSIGNMENT: Record<string, RoleId> = {
  "1": "bountyhunter",
  "2": "chef",
  "3": "empath",
  "4": "poisoner",
  "5": "imp",
};

const AT = "2030-01-01T00:00:00.000Z";

const GENERAL_SCRIPT: Script = {
  id: "carousel-general",
  name: "Carousel General",
  edition: "carousel",
  source: "file",
  roles: ["general", "chef", "empath", "poisoner", "imp"],
};

const GENERAL_ASSIGNMENT: Record<string, RoleId> = {
  "1": "general",
  "2": "chef",
  "3": "empath",
  "4": "poisoner",
  "5": "imp",
};

const BALLOONIST_SCRIPT: Script = {
  id: "carousel-balloonist",
  name: "Carousel Balloonist",
  edition: "carousel",
  source: "file",
  roles: ["balloonist", "chef", "empath", "poisoner", "imp"],
};

const BALLOONIST_ASSIGNMENT: Record<string, RoleId> = {
  "1": "balloonist",
  "2": "chef",
  "3": "empath",
  "4": "poisoner",
  "5": "imp",
};

const BANSHEE_SCRIPT: Script = {
  id: "carousel-banshee",
  name: "Carousel Banshee",
  edition: "carousel",
  source: "file",
  roles: ["banshee", "chef", "empath", "poisoner", "imp"],
};

const BANSHEE_ASSIGNMENT: Record<string, RoleId> = {
  "1": "banshee",
  "2": "chef",
  "3": "empath",
  "4": "poisoner",
  "5": "imp",
};

const HARPY_SCRIPT: Script = {
  id: "carousel-harpy",
  name: "Carousel Harpy",
  edition: "carousel",
  source: "file",
  roles: ["harpy", "chef", "empath", "soldier", "imp"],
};

const HARPY_ASSIGNMENT: Record<string, RoleId> = {
  "1": "harpy",
  "2": "chef",
  "3": "empath",
  "4": "soldier",
  "5": "imp",
};

const ALHADIKHIA_SCRIPT: Script = {
  id: "carousel-alhadikhia",
  name: "Carousel Al-Hadikhia",
  edition: "carousel",
  source: "file",
  roles: ["alhadikhia", "chef", "empath", "soldier", "poisoner"],
};

const ALHADIKHIA_ASSIGNMENT: Record<string, RoleId> = {
  "1": "alhadikhia",
  "2": "chef",
  "3": "empath",
  "4": "soldier",
  "5": "poisoner",
};

const FISHERMAN_SCRIPT: Script = {
  id: "carousel-fisherman",
  name: "Carousel Fisherman",
  edition: "carousel",
  source: "file",
  roles: ["fisherman", "chef", "empath", "poisoner", "imp"],
};

const FISHERMAN_ASSIGNMENT: Record<string, RoleId> = {
  "1": "fisherman",
  "2": "chef",
  "3": "empath",
  "4": "poisoner",
  "5": "imp",
};

const PLAGUE_SCRIPT: Script = {
  id: "carousel-plague-doctor",
  name: "Carousel Plague Doctor",
  edition: "carousel",
  source: "file",
  roles: ["plaguedoctor", "chef", "empath", "soldier", "poisoner", "imp"],
};

const PLAGUE_ASSIGNMENT: Record<string, RoleId> = {
  "1": "plaguedoctor",
  "2": "chef",
  "3": "empath",
  "4": "soldier",
  "5": "poisoner",
  "6": "imp",
};

const ALSA_SCRIPT: Script = {
  id: "carousel-alsaahir",
  name: "Carousel Alsaahir",
  edition: "carousel",
  source: "file",
  roles: ["alsaahir", "chef", "empath", "poisoner", "imp"],
};

const ALSA_ASSIGNMENT: Record<string, RoleId> = {
  "1": "alsaahir",
  "2": "chef",
  "3": "empath",
  "4": "poisoner",
  "5": "imp",
};

const MARIONETTE_SCRIPT: Script = {
  id: "carousel-marionette",
  name: "Carousel Marionette",
  edition: "carousel",
  source: "file",
  roles: ["marionette", "chef", "empath", "soldier", "imp", "mayor"],
};

const MARIONETTE_ASSIGNMENT: Record<string, RoleId> = {
  "1": "chef",
  "2": "marionette",
  "3": "imp",
  "4": "empath",
  "5": "soldier",
};

function poison(state: GameState, playerId: string, sourceId = "4") {
  state.effects.push({
    id: "test-poison-" + playerId,
    kind: "poison",
    sourceId,
    targetId: playerId,
    start: { phase: "night", number: 1 },
    expires: null,
    active: true,
  });
}

function startCarouselGame(): {
  state: GameState;
  run: (type: Command["type"], payload?: Record<string, unknown>) => void;
  runtime: Runtime;
} {
  return startGameWith(SCRIPT, ASSIGNMENT, { bountyHunterEvilId: "chef" });
}

function startGameWith(
  script: Script,
  assignment: Record<string, RoleId>,
  patch: Record<string, unknown>,
  rulesetVersion?: string,
): {
  state: GameState;
  run: (type: Command["type"], payload?: Record<string, unknown>) => void;
  runtime: Runtime;
} {
  const state = createGame(Object.keys(assignment).length);
  const runtime = createRuntime();
  let sent = 0;
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const result = applyCommand(
      state,
      { id: "carousel-" + ++sent, type, payload, at: AT, rulesetVersion } as Command,
      runtime,
    );
    assert.equal(result.status, "allowed", type + ": " + JSON.stringify(result));
  };
  run("bagUpdate", {
    patch: {
      script,
      count: Object.keys(assignment).length,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: [],
      ...patch,
    },
  });
  run("startGame", { options: { assignment } });
  return { state, run, runtime };
}

function stepFor(state: GameState, roleId: string): NightStep {
  const step = state.night.queue.find((candidate) => candidate.roleId === roleId);
  assert.ok(step, roleId + " has no step");
  return step;
}

function finishNight(state: GameState) {
  for (const step of state.night.queue) if (!step.done) step.skipped = true;
}

function completeNightThroughJournal(
  state: GameState,
  run: (type: Command["type"], payload?: Record<string, unknown>) => void,
  options: { poisonTarget?: string; demonTarget?: string } = {},
) {
  for (const step of Array.from(state.night.queue)) {
    if (step.done || step.skipped) continue;
    if (step.roleId === "poisoner")
      run("completeNightStep", { key: step.key, targetIds: [options.poisonTarget ?? "2"] });
    else if (step.roleId === "imp" && options.demonTarget)
      run("completeNightStep", { key: step.key, targetIds: [options.demonTarget] });
    else if (step.roleId === "chef" || step.roleId === "empath")
      run("completeNightStep", { key: step.key, given: { kind: "number", value: 0 } });
    else if (step.infoKind === "number")
      run("completeNightStep", { key: step.key, given: { kind: "number", value: 0 } });
    else run("completeNightStep", { key: step.key });
  }
}

test("the Bounty Hunter starts knowing one evil player and offers only evil seats (CAR-BOUNTYHUNTER-01)", () => {
  const { state } = startCarouselGame();
  assert.equal(state.phase, "night");
  const step = stepFor(state, "bountyhunter");
  assert.equal(step.infoKind, "player");
  assert.equal(step.order, nightOrderRank("bountyhunter", 1));
  const info = infoForStep(state, step);
  assert.equal(info.kind, "player");
  assert.equal(info.needsChoice, true, "the Storyteller chooses the evil player");
  // The chosen Townsfolk starts evil, so the Chef joins the Minion and Demon.
  assert.deepEqual((info.options as string[]).slice().sort(), ["2", "4", "5"]);
});

test("the Bounty Hunter reveals one seat and never repeats it (CAR-BOUNTYHUNTER-01, CAR-BOUNTYHUNTER-03)", () => {
  const { state, run } = startCarouselGame();
  const first = stepFor(state, "bountyhunter");
  run("completeNightStep", { key: first.key, given: { kind: "player", value: "2" } });
  assert.equal(stepFor(state, "bountyhunter").given?.value, "2");

  // The shown evil Townsfolk dies on night 1; the next night names a different evil.
  kill(state, "2", "ability", { phase: "night", number: 1 }, { ability: "imp" });
  finishNight(state);
  run("endNight", {});
  run("endDay", {});
  assert.deepEqual(bountyHunterReveals(state), [{ night: 1, playerId: "2" }]);
  assert.equal(
    state.deaths.some((death) => death.playerId === "2"),
    true,
  );
  assert.equal(state.night.number, 2);
  const second = stepFor(state, "bountyhunter");
  assert.equal(second.order, nightOrderRank("bountyhunter", 2));
  const info = infoForStep(state, second);
  assert.deepEqual((info.options as string[]).slice().sort(), ["4", "5"]);
  assert.equal((info.options as string[]).includes("2"), false, "a shown player stays out");
  run("completeNightStep", { key: second.key, given: { kind: "player", value: "4" } });

  // The second shown player dies; only the Demon remains.
  kill(state, "4", "ability", { phase: "night", number: 2 }, { ability: "imp" });
  finishNight(state);
  run("endNight", {});
  run("endDay", {});
  const third = stepFor(state, "bountyhunter");
  const thirdInfo = infoForStep(state, third);
  assert.equal(thirdInfo.kind, "player");
  assert.equal(thirdInfo.needsChoice, false, "one legal evil seat leaves no choice");
  assert.equal(thirdInfo.value, "5");
});

test("an impaired Bounty Hunter may be shown any unseen seat (CAR-BOUNTYHUNTER-01)", () => {
  const { state } = startCarouselGame();
  // The Poisoner's step is earlier than the Bounty Hunter's own? The mixed
  // order puts the Poisoner before the first-night information. Poison the
  // Bounty Hunter through the engine's effect, not the Poisoner's step.
  poison(state, "1");
  const info = infoForStep(state, stepFor(state, "bountyhunter"));
  assert.equal(info.impaired, true);
  assert.equal(info.needsChoice, true);
  assert.deepEqual((info.options as string[]).slice().sort(), ["1", "2", "3", "4", "5"]);
});

function startVortoxBounty(registrants = false, rulesetVersion?: string) {
  const assignment: Record<string, RoleId> = { ...ASSIGNMENT, "5": "vortox" };
  if (registrants) {
    assignment["4"] = "spy";
    assignment["6"] = "recluse";
  }
  return startGameWith(
    {
      id: "custom-bounty",
      name: "Bounty",
      edition: "custom",
      source: "file",
      roles: Object.values(assignment),
    },
    assignment,
    { bountyHunterEvilId: "chef" },
    rulesetVersion,
  );
}

test("a working Vortox rules out all true Bounty Hunter answers, even when poisoned (CAR-BOUNTYHUNTER-01, SNV-VORTOX-02)", () => {
  for (const impaired of [false, true]) {
    const { state, run, runtime } = startVortoxBounty();
    if (impaired)
      run("completeNightStep", { key: stepFor(state, "poisoner").key, targetIds: ["1"] });
    const step = stepFor(state, "bountyhunter");
    const info = infoForStep(state, step);
    assert.equal(info.impaired, impaired);
    assert.equal(info.falsifiedSuffix, true);
    assert.equal(info.needsChoice, true);
    assert.equal(info.value, undefined);
    assert.deepEqual(info.options, ["1", "3"]);
    const before = structuredClone(state);
    for (const given of [
      { kind: "player", value: "2" },
      { kind: "player", value: "4" },
      { kind: "player", value: "5" },
      { kind: "player", value: "3", answerText: "Player 4" },
    ]) {
      const result = applyCommand(
        state,
        {
          id: "bounty-" + given.value,
          type: "completeNightStep",
          payload: { key: step.key, given },
          at: AT,
        },
        runtime,
      );
      assert.equal(result.status, "requires-storyteller-choice", given.value);
      assert.deepEqual(state, before);
    }
    run("completeNightStep", { key: step.key, given: { kind: "player", value: "3" } });
    assert.equal(stepFor(state, "bountyhunter").given?.value, "3");
    assert.equal(journalIntegrity(state), null);
  }
});

test("the Vortox Bounty Hunter answer follows the chosen Spy and Recluse registrations (CAR-BOUNTYHUNTER-01, SNV-VORTOX-02)", () => {
  const { state, run } = startVortoxBounty(true);
  const step = stepFor(state, "bountyhunter");
  assert.deepEqual(infoForStep(state, step).options, ["1", "3", "6"]);
  const registrations = { "4": "good", "6": "evil" };
  assert.deepEqual(infoForStep(state, step, { registrations }).options, ["1", "3", "4"]);
  run("completeNightStep", { key: step.key, registrations, given: { kind: "player", value: "4" } });
  assert.equal(journalIntegrity(state), null);
});

test("a Vortox Bounty Hunter repeat cannot recycle an earlier false answer (CAR-BOUNTYHUNTER-03, SNV-VORTOX-02)", () => {
  const { state, run } = startVortoxBounty();
  run("completeNightStep", {
    key: stepFor(state, "bountyhunter").key,
    given: { kind: "player", value: "3" },
  });
  completeNightThroughJournal(state, run, { poisonTarget: "3" });
  run("endNight");
  run("executeByDecision", { playerId: "3" });
  run("endDay");
  assert.equal(journalIntegrity(state), null);
  const info = infoForStep(state, stepFor(state, "bountyhunter"));
  assert.deepEqual(info.options, ["1"]);
  assert.equal(info.needsChoice, true);
});

test("a poisoned Vortox leaves the Bounty Hunter's evil seats intact (CAR-BOUNTYHUNTER-01, SNV-VORTOX-02)", () => {
  const { state, run } = startVortoxBounty();
  run("completeNightStep", { key: stepFor(state, "poisoner").key, targetIds: ["5"] });
  const info = infoForStep(state, stepFor(state, "bountyhunter"));
  assert.deepEqual(info.options, ["2", "4", "5"]);
  assert.notEqual(info.falsifiedSuffix, true);
});

test("a pre-fix Bounty Hunter journal naming the Vortox still imports and replays (CAR-BOUNTYHUNTER-01, SNV-VORTOX-02)", () => {
  const { state, run } = startVortoxBounty(false, "tb-bmr-snv-2026-12-16.2");
  run("completeNightStep", {
    key: stepFor(state, "bountyhunter").key,
    given: { kind: "player", value: "5" },
  });
  const saved = marionetteStorage();
  const store = createGameStore(saved.ports());
  assert.deepEqual(store.importGame(exportGame(state)), { ok: true });
  const imported = createGameStore(saved.ports());
  assert.equal(stepFor(imported.state, "bountyhunter").given?.value, "5");
  const replayed = replay(imported.state.journal);
  assert.ok(replayed.ok);
  assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
});

test("the General learns the Storyteller's judgment every night (CAR-GENERAL-01)", () => {
  const { state, run, runtime } = startGameWith(GENERAL_SCRIPT, GENERAL_ASSIGNMENT, {});
  const first = stepFor(state, "general");
  assert.equal(first.infoKind, "alignment");
  assert.equal(first.order, nightOrderRank("general", 1));
  const info = infoForStep(state, first);
  assert.equal(info.kind, "alignment");
  assert.equal(info.needsChoice, true);
  assert.deepEqual(info.options, ["good", "evil", "neither"]);

  // The Storyteller may name only the three printed alignments.
  const rejected = applyCommand(
    state,
    {
      id: "general-bad",
      type: "completeNightStep",
      payload: { key: first.key, given: { kind: "alignment", value: "maybe" } },
      at: AT,
    } as Command,
    runtime,
  );
  assert.notEqual(rejected.status, "allowed");
  assert.equal(stepFor(state, "general").given, null);

  run("completeNightStep", { key: first.key, given: { kind: "alignment", value: "evil" } });
  assert.equal(stepFor(state, "general").given?.value, "evil");

  // The General wakes again on the next night.
  finishNight(state);
  run("endNight", {});
  run("endDay", {});
  const second = stepFor(state, "general");
  assert.equal(second.order, nightOrderRank("general", 2));
  const secondInfo = infoForStep(state, second);
  assert.equal(secondInfo.kind, "alignment");
  assert.deepEqual(secondInfo.options, ["good", "evil", "neither"]);
});

test("the Balloonist learns one player each night (CAR-BALLOONIST-01)", () => {
  const { state, run } = startGameWith(BALLOONIST_SCRIPT, BALLOONIST_ASSIGNMENT, {});
  const first = stepFor(state, "balloonist");
  assert.equal(first.infoKind, "player");
  assert.equal(first.order, nightOrderRank("balloonist", 1));
  const info = infoForStep(state, first);
  assert.equal(info.kind, "player");
  assert.equal(typeof info.value, "string");
  assert.deepEqual(info.options?.slice().sort(), ["1", "2", "3", "4", "5"]);

  run("completeNightStep", { key: first.key, given: { kind: "player", value: "2" } });
  assert.equal(stepFor(state, "balloonist").given?.value, "2");

  // The Balloonist wakes again on the next night.
  finishNight(state);
  run("endNight", {});
  run("endDay", {});
  const second = stepFor(state, "balloonist");
  assert.equal(second.order, nightOrderRank("balloonist", 2));
  assert.equal(second.infoKind, "player");
  const secondInfo = infoForStep(state, second);
  assert.equal(secondInfo.kind, "player");
  assert.deepEqual(
    secondInfo.options?.slice().sort(),
    ["4", "5"],
    "the second night offers only the seats of a different character type",
  );
});

test("an impaired Balloonist may be shown any seat (CAR-BALLOONIST-01)", () => {
  const { state, run } = startGameWith(BALLOONIST_SCRIPT, BALLOONIST_ASSIGNMENT, {});
  poison(state, "1", "4");
  const first = stepFor(state, "balloonist");
  run("completeNightStep", { key: first.key, given: { kind: "player", value: "2" } });
  finishNight(state);
  run("endNight", {});
  run("endDay", {});
  const second = stepFor(state, "balloonist");
  const info = infoForStep(state, second);
  assert.equal(info.kind, "player");
  assert.deepEqual(
    info.options?.slice().sort(),
    ["1", "2", "3", "4", "5"],
    "a drunk or poisoned Balloonist may be shown the same type again",
  );
});

function secondBalloonistNight({
  poisoned = "3",
  previous = "2",
  registrants = false,
  version,
}: { poisoned?: string; previous?: string; registrants?: boolean; version?: string } = {}) {
  const assignment: Record<string, RoleId> = { ...BALLOONIST_ASSIGNMENT, "5": "vortox" };
  if (registrants) {
    assignment["4"] = "spy";
    assignment["6"] = "recluse";
  }
  const game = startGameWith(
    { ...BALLOONIST_SCRIPT, id: "custom-vox", edition: "custom", roles: Object.values(assignment) },
    assignment,
    {},
    version,
  );
  const { state, run } = game;
  const answer = (step: NightStep) => {
    const value = infoForStep(state, step).options?.[0];
    run("completeNightStep", { key: step.key, given: { kind: "number", value } });
  };
  for (const step of state.night.queue.slice()) {
    if (step.roleId === "poisoner") run("completeNightStep", { key: step.key, targetIds: ["3"] });
    else if (step.roleId === "balloonist") {
      assert.deepEqual(
        infoForStep(state, step).options,
        state.order.slice(1),
        "first-night options stay unchanged",
      );
      run("completeNightStep", { key: step.key, given: { kind: "player", value: previous } });
    } else if (step.roleId === "spy") run("completeNightStep", { key: step.key });
    else answer(step);
  }
  run("endNight");
  run("executeByDecision", { playerId: "2" });
  run("endDay");
  if (!registrants)
    run("completeNightStep", { key: stepFor(state, "poisoner").key, targetIds: [poisoned] });
  run("completeNightStep", { key: stepFor(state, "vortox").key, targetIds: ["2"], deathIds: [] });
  const empath = stepFor(state, "empath");
  if (infoForStep(state, empath).needsChoice) answer(empath);
  else run("completeNightStep", { key: empath.key });
  return { ...game, step: stepFor(state, "balloonist") };
}

test("the Vortox Balloonist must show the previous type even if poisoned (CAR-BALLOONIST-01, SNV-VORTOX-02)", () => {
  for (const poisoned of ["3", "1"]) {
    const { state, run, runtime, step } = secondBalloonistNight({ poisoned });
    const info = infoForStep(state, step);
    assert.equal(info.impaired, poisoned === "1");
    assert.equal(info.falsifiedSuffix, true);
    assert.equal(info.needsChoice, true);
    assert.equal(info.value, undefined);
    assert.deepEqual(
      info.options,
      ["1", "2", "3"],
      "the executed Chef is still a possible false answer",
    );
    const before = structuredClone(state);
    for (const given of [
      { kind: "player", value: "4" },
      { kind: "player", value: "5" },
      { kind: "number", value: "3" },
      { kind: "player", value: "3", answerText: "Player 5" },
    ]) {
      const result = applyCommand(
        state,
        {
          id: "bad-balloonist-" + given.value,
          type: "completeNightStep",
          payload: { key: step.key, given },
          at: AT,
        },
        runtime,
      );
      assert.equal(result.status, "requires-storyteller-choice");
      assert.deepEqual(state, before);
    }
    run("completeNightStep", { key: step.key, given: { kind: "player", value: "3" } });
    assert.equal(stepFor(state, "balloonist").given?.value, "3");
    assert.equal(journalIntegrity(state), null);
  }
});

test("a poisoned Vortox does not reverse the Balloonist restriction (CAR-BALLOONIST-01, SNV-VORTOX-02)", () => {
  const { state, step } = secondBalloonistNight({ poisoned: "5" });
  assert.deepEqual(infoForStep(state, step).options, ["4", "5"]);
  assert.notEqual(infoForStep(state, step).falsifiedSuffix, true);
});

test("a Vortox Balloonist answer respects explicit Spy and Recluse types (CAR-BALLOONIST-01, SNV-VORTOX-02)", () => {
  for (const [previous, id, type] of [
    ["2", "4", "townsfolk"],
    ["6", "4", "outsider"],
    ["4", "6", "minion"],
    ["5", "6", "demon"],
  ] as const) {
    const { state, run, step, runtime } = secondBalloonistNight({ registrants: true, previous });
    const base = infoForStep(state, step);
    assert.equal(base.needsChoice, true);
    assert.ok(!base.options?.includes(id));
    const given = { kind: "player", value: id };
    const denied = applyCommand(
      state,
      { id: "unregistered", type: "completeNightStep", payload: { key: step.key, given }, at: AT },
      runtime,
    );
    assert.equal(denied.status, "requires-storyteller-choice");
    const registrations = { [id]: type };
    assert.ok(infoForStep(state, step, { registrations }).options?.includes(id));
    const impaired = structuredClone(state);
    poison(impaired, id, "5");
    assert.ok(!infoForStep(impaired, step, { registrations }).options?.includes(id));
    const before = structuredClone(impaired);
    const rejected = applyCommand(
      impaired,
      {
        id: "impaired-registration",
        type: "completeNightStep",
        payload: { key: step.key, registrations, given },
        at: AT,
      },
      createRuntime(),
    );
    assert.equal(rejected.status, "rejected");
    assert.deepEqual(impaired, before);
    run("completeNightStep", { key: step.key, registrations, given });
    assert.equal(journalIntegrity(state), null);
    assert.doesNotMatch(JSON.stringify(publicGameView(state)), /registrations|balloonist|vortox/);
  }
});

test("the Balloonist compares the registered type again on the third night (CAR-BALLOONIST-01, SNV-VORTOX-02)", () => {
  const { state, step, run } = secondBalloonistNight({ registrants: true });
  run("completeNightStep", {
    key: step.key,
    registrations: { "4": "townsfolk" },
    given: { kind: "player", value: "4" },
  });
  run("completeNightStep", { key: stepFor(state, "spy").key });
  run("endNight");
  run("executeByDecision", { playerId: "3" });
  run("endDay");
  run("completeNightStep", { key: stepFor(state, "vortox").key, targetIds: ["2"], deathIds: [] });
  const next = stepFor(state, "balloonist");
  assert.deepEqual(
    infoForStep(state, next).options,
    ["1", "2", "3"],
    "last night's registration is not preselected tonight",
  );
  run("completeNightStep", { key: next.key, given: { kind: "player", value: "3" } });
  assert.equal(journalIntegrity(state), null);
});

test("a pre-fix Balloonist journal naming the Vortox still imports and replays (CAR-BALLOONIST-01, SNV-VORTOX-02)", () => {
  for (const version of [
    "tb-bmr-snv-2026-12-16.2",
    "tb-bmr-snv-2026-12-17",
    "tb-bmr-snv-2026-12-17.1",
  ]) {
    const { state, run, step } = secondBalloonistNight({ version });
    run("completeNightStep", { key: step.key, given: { kind: "player", value: "5" } });
    const saved = marionetteStorage();
    const store = createGameStore(saved.ports());
    assert.deepEqual(store.importGame(exportGame(state)), { ok: true });
    const imported = createGameStore(saved.ports());
    assert.equal(stepFor(imported.state, "balloonist").given?.value, "5");
    const replayed = replay(imported.state.journal);
    assert.ok(replayed.ok);
    assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
  }
});

test("the Demon's kill awakens the Banshee for two nominations (CAR-BANSHEE-01)", () => {
  const { state, run, runtime } = startGameWith(BANSHEE_SCRIPT, BANSHEE_ASSIGNMENT, {});
  kill(state, "1", "ability", { phase: "night", number: 1 }, { demon: true, ability: "imp" });
  finishNight(state);
  run("endNight", {});
  run("openNominations", {});
  assert.equal(state.phase, "day");
  assert.equal(state.players["1"].alive, false);

  run("nominate", { nominatorId: "1", nomineeId: "2" });
  const first = state.day.nominations.at(-1)!;
  run("recordVotes", { nominationId: first.id, voterIds: ["2"] });
  run("nominate", { nominatorId: "1", nomineeId: "3" });
  const second = state.day.nominations.at(-1)!;
  run("recordVotes", { nominationId: second.id, voterIds: ["2"] });
  assert.equal(state.day.nominations.length, 2, "the Banshee nominates twice");

  const third = applyCommand(
    state,
    {
      id: "banshee-third",
      type: "nominate",
      payload: { nominatorId: "1", nomineeId: "4" },
      at: AT,
    } as Command,
    runtime,
  );
  assert.notEqual(third.status, "allowed", "a third nomination is refused");
});

test("a non-Demon kill or a poisoned Banshee never awakens (CAR-BANSHEE-01)", () => {
  const nonDemon = startGameWith(BANSHEE_SCRIPT, BANSHEE_ASSIGNMENT, {});
  kill(nonDemon.state, "1", "ability", { phase: "night", number: 1 }, { ability: "imp" });
  finishNight(nonDemon.state);
  nonDemon.run("endNight", {});
  nonDemon.run("openNominations", {});
  const rejected = applyCommand(
    nonDemon.state,
    {
      id: "banshee-non-demon",
      type: "nominate",
      payload: { nominatorId: "1", nomineeId: "2" },
      at: AT,
    } as Command,
    nonDemon.runtime,
  );
  assert.notEqual(rejected.status, "allowed", "a non-Demon kill does not awaken");

  const poisoned = startGameWith(BANSHEE_SCRIPT, BANSHEE_ASSIGNMENT, {});
  poison(poisoned.state, "1", "4");
  kill(
    poisoned.state,
    "1",
    "ability",
    { phase: "night", number: 1 },
    { demon: true, ability: "imp" },
  );
  finishNight(poisoned.state);
  poisoned.run("endNight", {});
  poisoned.run("openNominations", {});
  const impaired = applyCommand(
    poisoned.state,
    {
      id: "banshee-poisoned",
      type: "nominate",
      payload: { nominatorId: "1", nomineeId: "2" },
      at: AT,
    } as Command,
    poisoned.runtime,
  );
  assert.notEqual(impaired.status, "allowed", "a poisoned Banshee does not awaken");
});

test("the awakened Banshee votes without a token and counts twice (CAR-BANSHEE-01)", () => {
  const { state, run } = startGameWith(BANSHEE_SCRIPT, BANSHEE_ASSIGNMENT, {});
  kill(state, "1", "ability", { phase: "night", number: 1 }, { demon: true, ability: "imp" });
  finishNight(state);
  run("endNight", {});
  run("openNominations", {});
  run("nominate", { nominatorId: "2", nomineeId: "3" });
  const nomination = state.day.nominations.at(-1)!;
  state.players["1"].voteToken = false;
  run("recordVotes", { nominationId: nomination.id, voterIds: ["1", "2"] });
  const stored = state.day.nominations.find((entry) => entry.id === nomination.id)!;
  assert.equal(stored.count, 3, "two voters and the Banshee's second hand");
  assert.deepEqual(stored.votes, ["1", "2"]);
  assert.equal(state.players["1"].voteToken, false, "the Banshee spends no token");
  assert.deepEqual(stored.deadVoters, ["1"]);
  assert.deepEqual(stored.butlerWarning, []);
});

test("the Banshee's second hand decides the nomination result at the threshold (CAR-BANSHEE-01)", () => {
  // Banshee r3395: "When counting the votes, count each hand as a vote."
  // Four living players need two votes (ceil(4 / 2)) to qualify.
  const runCase = (voterIds: string[]) => {
    const { state, run, runtime } = startGameWith(BANSHEE_SCRIPT, BANSHEE_ASSIGNMENT, {});
    completeNightThroughJournal(state, run);
    run("endNight", {});
    run("endDay", {});
    assert.equal(state.night.number, 2);
    completeNightThroughJournal(state, run, { demonTarget: "1" });
    run("endNight", {});
    assert.equal(state.players["1"]!.alive, false);
    run("openNominations", {});
    run("nominate", { nominatorId: "2", nomineeId: "3" });
    const nomination = state.day.nominations.at(-1)!;
    assert.equal(nomination.threshold, 2);
    run("recordVotes", { nominationId: nomination.id, voterIds });
    const stored = state.day.nominations.find((entry) => entry.id === nomination.id)!;
    const replayed = replay(state.journal, runtime);
    assert.equal(replayed.ok, true, replayed.ok ? "" : replayed.error);
    if (replayed.ok) assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
    return stored;
  };

  const below = runCase(["2"]);
  assert.equal(below.count, 1, "one ordinary voter is below the threshold");
  assert.equal(below.result, "failed", "a vote below the threshold fails");

  const exact = runCase(["1"]);
  assert.equal(exact.count, 2, "the Banshee's two hands reach the threshold");
  assert.equal(exact.result, "qualified", "the Banshee's second hand qualifies the nomination");

  const above = runCase(["1", "2"]);
  assert.equal(above.count, 3, "the Banshee and an ordinary voter are above the threshold");
  assert.equal(above.result, "qualified", "a vote above the threshold qualifies");
});

test("the Fisherman records one private advice per game (CAR-FISHERMAN-01)", () => {
  const { state, run, runtime } = startGameWith(FISHERMAN_SCRIPT, FISHERMAN_ASSIGNMENT, {});
  finishNight(state);
  run("endNight", {});
  assert.equal(state.phase, "day");

  const advice = "Push the Mayor.";
  run("fishermanAdvice", { playerId: "1", advice });
  assert.equal(state.players["1"]!.used.fisherman, true);
  assert.ok(
    state.log.some((entry) => entry.secret === true && entry.detail === advice),
    "the advice is in the private log",
  );

  // Once per game: a second advice is rejected, and empty advice is rejected.
  for (const [id, text] of [
    ["fisherman-again", "Again."],
    ["fisherman-empty", "   "],
  ] as const) {
    const rejected = applyCommand(
      state,
      {
        id,
        type: "fishermanAdvice",
        payload: { playerId: "1", advice: text },
        at: AT,
      } as Command,
      runtime,
    );
    assert.notEqual(rejected.status, "allowed");
  }

  const publicView = JSON.stringify(publicGameView(state));
  assert.equal(publicView.includes(advice), false, "the advice stays private");
});

test("the Vortox kill of the Banshee is announced publicly (JINX-BANSHEE-01)", () => {
  const script: Script = {
    id: "carousel-banshee-vortox",
    name: "Carousel Banshee Vortox",
    edition: "custom",
    source: "file",
    roles: ["banshee", "chef", "empath", "poisoner", "vortox"],
  };
  const { state } = startGameWith(
    script,
    { "1": "banshee", "2": "chef", "3": "empath", "4": "poisoner", "5": "vortox" },
    {},
  );
  kill(state, "1", "ability", { phase: "night", number: 1 }, { demon: true, ability: "vortox" });
  appendCarouselConditionalSteps(state);
  const entries = state.log.filter((entry) => entry.title === "Банши: пробуждение");
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.secret, false, "the announcement is public");
});

test("the Demon's kill of the Banshee is announced publicly (CAR-BANSHEE-01)", () => {
  const { state } = startGameWith(BANSHEE_SCRIPT, BANSHEE_ASSIGNMENT, {});
  kill(state, "1", "ability", { phase: "night", number: 1 }, { demon: true, ability: "imp" });
  appendCarouselConditionalSteps(state);
  const entries = state.log.filter((entry) => entry.title === "Банши: пробуждение");
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.secret, false);
  assert.match(String(entries[0]!.detail), /номинировать дважды/);
  appendCarouselConditionalSteps(state);
  assert.equal(state.log.filter((entry) => entry.title === "Банши: пробуждение").length, 1);
});

test("a non-Demon or impaired Banshee death stays silent (CAR-BANSHEE-01)", () => {
  const first = startGameWith(BANSHEE_SCRIPT, BANSHEE_ASSIGNMENT, {});
  kill(first.state, "1", "ability", { phase: "night", number: 1 }, { ability: "imp" });
  appendCarouselConditionalSteps(first.state);
  assert.equal(
    first.state.log.some((entry) => entry.title === "Банши: пробуждение"),
    false,
  );

  const second = startGameWith(BANSHEE_SCRIPT, BANSHEE_ASSIGNMENT, {});
  poison(second.state, "1");
  kill(
    second.state,
    "1",
    "ability",
    { phase: "night", number: 1 },
    { demon: true, ability: "imp" },
  );
  appendCarouselConditionalSteps(second.state);
  assert.equal(
    second.state.log.some((entry) => entry.title === "Банши: пробуждение"),
    false,
  );
});

test("the Harpy chooses two players every night (CAR-HARPY-01)", () => {
  const { state, run, runtime } = startGameWith(HARPY_SCRIPT, HARPY_ASSIGNMENT, {});
  const first = stepFor(state, "harpy");
  assert.equal(first.targetMode, "two");
  assert.equal(first.order, nightOrderRank("harpy", 1));
  assert.equal(first.noteKey, "note.carousel.harpy");

  const rejected = applyCommand(
    state,
    {
      id: "harpy-one",
      type: "completeNightStep",
      payload: { key: first.key, targetIds: ["2"] },
      at: AT,
    } as Command,
    runtime,
  );
  assert.notEqual(rejected.status, "allowed");
  assert.deepEqual(stepFor(state, "harpy").targetIds, []);

  run("completeNightStep", { key: first.key, targetIds: ["2", "3"] });
  assert.deepEqual(stepFor(state, "harpy").targetIds, ["2", "3"]);

  finishNight(state);
  run("endNight", {});
  const effect = state.effects.find(
    (candidate) => candidate.kind === "madness" && candidate.madness === "harpy",
  );
  assert.ok(effect, "the pair writes the madness");
  run("madnessPenalty", {
    playerId: "2",
    effectId: effect.id,
    penalty: "none",
    reason: "The chosen player stayed mad.",
  });
  run("endDay", {});
  const second = stepFor(state, "harpy");
  assert.equal(second.order, nightOrderRank("harpy", 2));
  assert.equal(second.targetMode, "two");
});

test("the Harpy madness names the pair, reveals the claim to the first player, and waits for the day (CAR-HARPY-01)", () => {
  const { state, run, runtime } = startGameWith(HARPY_SCRIPT, HARPY_ASSIGNMENT, {});
  const step = stepFor(state, "harpy");
  run("completeNightStep", { key: step.key, targetIds: ["2", "3"] });

  const effect = state.effects.find(
    (candidate) => candidate.kind === "madness" && candidate.madness === "harpy",
  );
  assert.ok(effect, "the step writes the madness");
  assert.equal(effect.targetId, "2", "the first player is the mad player");
  assert.equal(effect.evilPlayerId, "3", "the second player is the claim");
  assert.equal(effect.roleId, null, "the claim is a player, not a character");
  assert.deepEqual(effect.expires, { phase: "night", number: 2 });
  assert.equal(effect.sourceId, "1", "the Harpy owns the token");

  const reveal = state.night.queue.find((candidate) => candidate.system === "harpy");
  assert.ok(reveal, "the first player is woken");
  assert.equal(reveal.actorId, "2");
  assert.deepEqual(reveal.revealParts, [
    { kind: "placard", placard: "selected-you" },
    { kind: "role", roleId: "harpy" },
    { kind: "player", playerId: "3" },
  ]);

  assert.equal(
    state.night.queue.filter((candidate) => candidate.system === "harpy").length,
    1,
    "only the first player gets a card",
  );

  finishNight(state);
  run("endNight", {});
  assert.equal(state.phase, "day");
  const blocked = applyCommand(
    state,
    { id: "harpy-end-before-review", type: "endDay", payload: {}, at: AT } as Command,
    runtime,
  );
  assert.equal(blocked.status, "rejected", "the unreviewed madness blocks the day end");
});

test("the Storyteller may kill one Harpy player, and that death is not the day's execution (CAR-HARPY-01)", () => {
  const { state, run, runtime } = startGameWith(HARPY_SCRIPT, HARPY_ASSIGNMENT, {});
  const step = stepFor(state, "harpy");
  run("completeNightStep", { key: step.key, targetIds: ["2", "3"] });
  finishNight(state);
  run("endNight", {});
  const effect = state.effects.find(
    (candidate) => candidate.kind === "madness" && candidate.madness === "harpy",
  );
  assert.ok(effect);

  const result = applyCommand(
    state,
    {
      id: "harpy-kill-second",
      type: "madnessPenalty",
      payload: {
        playerId: "2",
        effectId: effect.id,
        penalty: "kill",
        killIds: ["3"],
        reason: "The first player did not call the second evil.",
      },
      at: AT,
    } as Command,
    runtime,
  );
  assert.equal(result.status, "allowed", JSON.stringify(result));
  assert.equal(state.players["3"].alive, false);
  assert.equal(state.players["2"].alive, true);
  assert.equal(state.day.execution, null, "the Harpy kill uses no execution");
  const stored = state.effects.find((candidate) => candidate.id === effect.id);
  assert.ok(stored);
  assert.equal(stored.decidedPenalty, "kill");
  assert.deepEqual(stored.decidedKillIds, ["3"]);
  assert.equal(state.phase, "day", "the game continues");

  run("endDay", {});
});

test("the Harpy may kill both chosen players or neither, and rejects any other death (CAR-HARPY-01)", () => {
  const both = startGameWith(HARPY_SCRIPT, HARPY_ASSIGNMENT, {});
  const step = stepFor(both.state, "harpy");
  both.run("completeNightStep", { key: step.key, targetIds: ["2", "3"] });
  finishNight(both.state);
  both.run("endNight", {});
  const bothEffect = both.state.effects.find(
    (candidate) => candidate.kind === "madness" && candidate.madness === "harpy",
  );
  assert.ok(bothEffect);
  const rejected = applyCommand(
    both.state,
    {
      id: "harpy-outside-pair",
      type: "madnessPenalty",
      payload: {
        playerId: "2",
        effectId: bothEffect.id,
        penalty: "kill",
        killIds: ["4"],
        reason: "Wrong pair.",
      },
      at: AT,
    } as Command,
    both.runtime,
  );
  assert.equal(rejected.status, "rejected");
  const execute = applyCommand(
    both.state,
    {
      id: "harpy-execute",
      type: "madnessPenalty",
      payload: {
        playerId: "2",
        effectId: bothEffect.id,
        penalty: "execute",
        reason: "The Harpy never executes.",
      },
      at: AT,
    } as Command,
    both.runtime,
  );
  assert.equal(
    execute.status,
    "requires-storyteller-choice",
    "an execution is not a Harpy option; the command offers kill or none",
  );
  if (execute.status === "requires-storyteller-choice")
    assert.deepEqual(execute.choice.options, ["kill", "none"]);
  both.run("madnessPenalty", {
    playerId: "2",
    effectId: bothEffect.id,
    penalty: "kill",
    killIds: ["2", "3"],
    reason: "The first player broke madness.",
  });
  assert.equal(both.state.players["2"].alive, false);
  assert.equal(both.state.players["3"].alive, false);

  const neither = startGameWith(HARPY_SCRIPT, HARPY_ASSIGNMENT, {});
  const other = stepFor(neither.state, "harpy");
  neither.run("completeNightStep", { key: other.key, targetIds: ["2", "3"] });
  finishNight(neither.state);
  neither.run("endNight", {});
  const noneEffect = neither.state.effects.find(
    (candidate) => candidate.kind === "madness" && candidate.madness === "harpy",
  );
  assert.ok(noneEffect);
  neither.run("madnessPenalty", {
    playerId: "2",
    effectId: noneEffect.id,
    penalty: "none",
    reason: "The first player was mad.",
  });
  assert.equal(neither.state.players["2"].alive, true);
  assert.equal(neither.state.players["3"].alive, true);
  const storedNone = neither.state.effects.find((candidate) => candidate.id === noneEffect.id);
  assert.ok(storedNone);
  assert.deepEqual(storedNone.decidedKillIds, []);
});

test("a dead player cannot be killed again by the Harpy (CAR-HARPY-01)", () => {
  const { state, run, runtime } = startGameWith(HARPY_SCRIPT, HARPY_ASSIGNMENT, {});
  const step = stepFor(state, "harpy");
  run("completeNightStep", { key: step.key, targetIds: ["2", "3"] });
  finishNight(state);
  run("endNight", {});
  const effect = state.effects.find(
    (candidate) => candidate.kind === "madness" && candidate.madness === "harpy",
  );
  assert.ok(effect);
  kill(state, "3", "test", { phase: "day", number: 1 });
  const result = applyCommand(
    state,
    {
      id: "harpy-dead-second",
      type: "madnessPenalty",
      payload: {
        playerId: "2",
        effectId: effect.id,
        penalty: "kill",
        killIds: ["3"],
        reason: "The second player is already dead.",
      },
      at: AT,
    } as Command,
    runtime,
  );
  assert.equal(result.status, "rejected");
  assert.equal(state.players["3"].alive, false);
});

test("an old Harpy journal replays its step without writing a madness (CAR-HARPY-01)", () => {
  const { state, runtime } = startGameWith(HARPY_SCRIPT, HARPY_ASSIGNMENT, {});
  const step = stepFor(state, "harpy");
  const result = applyCommand(
    state,
    {
      id: "harpy-old-journal",
      type: "completeNightStep",
      payload: { key: step.key, targetIds: ["2", "3"] },
      at: AT,
      rulesetVersion: "tb-bmr-snv-2026-12-14",
    } as Command,
    runtime,
  );
  assert.equal(result.status, "allowed", JSON.stringify(result));
  assert.equal(
    state.effects.some((candidate) => candidate.madness === "harpy"),
    false,
    "the recorded ruleset wrote no effect",
  );
  assert.equal(
    state.night.queue.some((candidate) => candidate.system === "harpy"),
    false,
    "the recorded ruleset queued no reveal",
  );
});

test("the next Harpy night ends the previous madness and writes only the new one (CAR-HARPY-01)", () => {
  const { state, run } = startGameWith(HARPY_SCRIPT, HARPY_ASSIGNMENT, {});
  const first = stepFor(state, "harpy");
  run("completeNightStep", { key: first.key, targetIds: ["2", "3"] });
  finishNight(state);
  run("endNight", {});
  const firstEffect = state.effects.find(
    (candidate) => candidate.kind === "madness" && candidate.madness === "harpy",
  );
  assert.ok(firstEffect);
  run("madnessPenalty", {
    playerId: "2",
    effectId: firstEffect.id,
    penalty: "none",
    reason: "The chosen player stayed mad.",
  });
  run("endDay", {});
  const second = stepFor(state, "harpy");
  run("completeNightStep", { key: second.key, targetIds: ["3", "4"] });
  const harpy = state.effects.filter(
    (candidate) => candidate.kind === "madness" && candidate.madness === "harpy",
  );
  assert.equal(harpy.length, 2, "the record of both tellings stays");
  const storedFirst = state.effects.find((candidate) => candidate.id === firstEffect.id);
  assert.ok(storedFirst);
  assert.equal(storedFirst.active, false, "the previous token ends when the Harpy acts again");
  assert.equal(harpy.at(-1)?.targetId, "3");
  assert.equal(harpy.at(-1)?.evilPlayerId, "4");
});

test("the Al-Hadikhia chooses three players on later nights (CAR-ALHADIKHIA-01)", () => {
  const { state, run, runtime } = startGameWith(ALHADIKHIA_SCRIPT, ALHADIKHIA_ASSIGNMENT, {});
  finishNight(state);
  run("endNight", {});
  run("endDay", {});
  const step = stepFor(state, "alhadikhia");
  assert.equal(step.targetMode, "po");
  assert.equal(step.order, nightOrderRank("alhadikhia", 2));
  assert.equal(step.noteKey, "note.carousel.alhadikhia");

  const rejected = applyCommand(
    state,
    {
      id: "alhadikhia-two",
      type: "completeNightStep",
      payload: { key: step.key, targetIds: ["2", "3"] },
      at: AT,
    } as Command,
    runtime,
  );
  assert.notEqual(rejected.status, "allowed");

  run("completeNightStep", {
    key: step.key,
    targetIds: ["2", "3", "4"],
    liveChoices: { "2": true, "3": true, "4": true },
  });
  assert.deepEqual(stepFor(state, "alhadikhia").targetIds, ["2", "3", "4"]);
});

test("the Al-Hadikhia resolves each player's live or die choice (CAR-ALHADIKHIA-02)", () => {
  const { state, run, runtime } = startGameWith(ALHADIKHIA_SCRIPT, ALHADIKHIA_ASSIGNMENT, {});
  // Complete the first night through the journal so the replay has every step
  // resolved before the night-two Al-Hadikhia step.
  const firstNight = Array.from(state.night.queue);
  for (const step of firstNight) {
    if (step.done || step.skipped) continue;
    if (step.roleId === "poisoner") run("completeNightStep", { key: step.key, targetIds: ["2"] });
    else if (step.roleId === "chef" || step.roleId === "empath")
      run("completeNightStep", { key: step.key, given: { kind: "number", value: 0 } });
    else run("completeNightStep", { key: step.key });
  }
  run("endNight", {});
  run("endDay", {});
  const step = stepFor(state, "alhadikhia");
  run("completeNightStep", {
    key: step.key,
    targetIds: ["2", "3", "5"],
    liveChoices: { "2": false, "3": true, "5": true },
  });
  assert.equal(state.players["2"]!.alive, false, "the player who chose death dies");
  assert.equal(state.players["3"]!.alive, true, "the player who chose life lives");
  assert.equal(state.players["5"]!.alive, true);
  assert.deepEqual(stepFor(state, "alhadikhia").liveChoices, { "2": false, "3": true, "5": true });

  const replayed = replay(state.journal, runtime);
  assert.equal(replayed.ok, true, replayed.ok ? "" : replayed.error);
  if (replayed.ok) assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
});

test("a poisoned Al-Hadikhia kills nobody for individual or unanimous choices (CAR-ALHADIKHIA-02)", () => {
  for (const life of [false, true]) {
    const { state, run, runtime } = startGameWith(ALHADIKHIA_SCRIPT, ALHADIKHIA_ASSIGNMENT, {});
    completeNightThroughJournal(state, run);
    run("endNight");
    run("endDay");
    run("completeNightStep", { key: stepFor(state, "poisoner").key, targetIds: ["1"] });
    assert.equal(isImpaired(state, "1"), true);
    const liveChoices = { "2": life, "3": true, "5": true };
    run("completeNightStep", {
      key: stepFor(state, "alhadikhia").key,
      targetIds: ["2", "3", "5"],
      liveChoices,
    });
    assert.deepEqual(
      state.deaths,
      [],
      "poison prevents both paths, including killing the Poisoner",
    );
    assert.ok(state.order.every((id) => state.players[id]!.alive));
    const step = stepFor(state, "alhadikhia");
    assert.equal(step.done, true);
    assert.equal(step.impaired, true);
    assert.deepEqual(step.liveChoices, liveChoices);
    assert.equal(JSON.stringify(publicGameView(state)).includes("liveChoices"), false);
    const replayed = replay(state.journal, runtime);
    if (!replayed.ok) assert.fail(replayed.error);
    assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
  }
});

test("a drunk Al-Hadikhia cannot resurrect a dead player (CAR-ALHADIKHIA-02)", () => {
  const { state, run } = startGameWith(ALHADIKHIA_SCRIPT, ALHADIKHIA_ASSIGNMENT, {});
  finishNight(state);
  run("endNight");
  run("endDay");
  kill(state, "2", "ability", { phase: "night", number: 2 });
  state.effects.push({
    id: "drunk-demon",
    kind: "drunk",
    sourceId: "5",
    targetId: "1",
    start: { phase: "night", number: 2 },
    expires: null,
    active: true,
  });
  assert.equal(isImpaired(state, "1"), true);
  run("completeNightStep", {
    key: stepFor(state, "alhadikhia").key,
    targetIds: ["2", "3", "5"],
    liveChoices: { "2": true, "3": false, "5": true },
  });
  assert.equal(state.players["2"]!.alive, false);
  assert.equal(state.players["3"]!.alive, true);
  assert.equal(state.deaths.length, 1);
});

test("an all-live Al-Hadikhia choice kills all three (CAR-ALHADIKHIA-02)", () => {
  const { state, run } = startGameWith(ALHADIKHIA_SCRIPT, ALHADIKHIA_ASSIGNMENT, {});
  finishNight(state);
  run("endNight", {});
  run("endDay", {});
  const step = stepFor(state, "alhadikhia");
  run("completeNightStep", {
    key: step.key,
    targetIds: ["2", "3", "5"],
    liveChoices: { "2": true, "3": true, "5": true },
  });
  for (const id of ["2", "3", "5"]) {
    assert.equal(state.players[id]!.alive, false, id + " dies when all chose life");
  }
});

test("an Al-Hadikhia life choice resurrects a dead player (CAR-ALHADIKHIA-02)", () => {
  const { state, run } = startGameWith(ALHADIKHIA_SCRIPT, ALHADIKHIA_ASSIGNMENT, {});
  finishNight(state);
  run("endNight", {});
  run("endDay", {});
  kill(state, "2", "ability", { phase: "night", number: 2 });
  const step = stepFor(state, "alhadikhia");
  run("completeNightStep", {
    key: step.key,
    targetIds: ["2", "3", "5"],
    liveChoices: { "2": true, "3": false, "5": true },
  });
  assert.equal(state.players["2"]!.alive, true, "the dead player who chose life returns");
  assert.equal(state.players["3"]!.alive, false);
  assert.equal(state.players["5"]!.alive, true);
});

test("a protected Al-Hadikhia target counts as alive for the all-live rule (CAR-ALHADIKHIA-02)", () => {
  const { state, run } = startGameWith(ALHADIKHIA_SCRIPT, ALHADIKHIA_ASSIGNMENT, {});
  finishNight(state);
  run("endNight", {});
  run("endDay", {});
  const step = stepFor(state, "alhadikhia");
  run("completeNightStep", {
    key: step.key,
    targetIds: ["2", "3", "4"],
    liveChoices: { "2": true, "3": true, "4": false },
  });
  assert.equal(state.players["4"]!.alive, true, "the Soldier is safe from the Demon");
  assert.equal(state.players["2"]!.alive, false, "the other live choices still all die");
  assert.equal(state.players["3"]!.alive, false);
});

test("the Monk's protection stops an Al-Hadikhia kill and the protected seat still counts as alive (TB-MONK-01, CAR-ALHADIKHIA-02)", () => {
  const script: Script = {
    id: "carousel-monk-alhadikhia",
    name: "Monk and Al-Hadikhia",
    edition: "carousel",
    source: "file",
    roles: ["alhadikhia", "monk", "chef", "empath", "poisoner"],
  };
  const assignment: Record<string, RoleId> = {
    "1": "alhadikhia",
    "2": "monk",
    "3": "chef",
    "4": "empath",
    "5": "poisoner",
  };
  const { state, run } = startGameWith(script, assignment, {});
  finishNight(state);
  run("endNight", {});
  run("endDay", {});
  const at = { phase: "night" as const, number: 2 };
  state.effects.push({
    id: "eff-monk-chef",
    kind: "protected",
    sourceId: "2",
    targetId: "3",
    start: at,
    expires: { phase: "night", number: 3 },
    active: true,
  } as Effect);
  const step = stepFor(state, "alhadikhia");
  run("completeNightStep", {
    key: step.key,
    targetIds: ["3", "4", "5"],
    liveChoices: { "3": false, "4": false, "5": true },
  });
  assert.equal(state.players["3"]!.alive, true, "the Monk protects the chosen seat from death");
  assert.equal(state.players["4"]!.alive, false, "the unprotected death choice still dies");
  assert.equal(state.players["5"]!.alive, true);
});

test("the Al-Hadikhia refuses a missing choice and accepts choosing no one (CAR-ALHADIKHIA-02)", () => {
  const { state, run, runtime } = startGameWith(ALHADIKHIA_SCRIPT, ALHADIKHIA_ASSIGNMENT, {});
  finishNight(state);
  run("endNight", {});
  run("endDay", {});
  const step = stepFor(state, "alhadikhia");
  const rejected = applyCommand(
    state,
    {
      id: "alhadikhia-missing-choice",
      type: "completeNightStep",
      payload: { key: step.key, targetIds: ["2", "3", "5"], liveChoices: { "2": true } },
      at: AT,
    } as Command,
    runtime,
  );
  assert.notEqual(rejected.status, "allowed");
  assert.equal(stepFor(state, "alhadikhia").done, false);
  assert.equal(state.players["2"]!.alive, true);

  run("completeNightStep", { key: step.key, targetIds: [] });
  assert.equal(stepFor(state, "alhadikhia").done, true);
  assert.equal(state.players["2"]!.alive, true);
  assert.equal(state.players["3"]!.alive, true);
  assert.equal(state.players["5"]!.alive, true);
});

test("the dead Plague Doctor records the gained Minion ability once (CAR-PLAGUEDOCTOR-01)", () => {
  const { state } = startGameWith(PLAGUE_SCRIPT, PLAGUE_ASSIGNMENT, {});
  kill(state, "1", "ability", { phase: "night", number: 1 }, { ability: "imp" });
  appendCarouselConditionalSteps(state);
  const entries = state.log.filter((entry) => entry.title === "Чумной доктор: смерть");
  assert.equal(entries.length, 1);
  assert.equal(entries[0]!.secret, true);
  assert.match(String(entries[0]!.detail), /способность Приспешника/);

  // A second append does not duplicate the trigger.
  appendCarouselConditionalSteps(state);
  assert.equal(state.log.filter((entry) => entry.title === "Чумной доктор: смерть").length, 1);
  assert.equal(JSON.stringify(publicGameView(state)).includes("Чумной доктор"), false);
});

test("a poisoned or drunk Plague Doctor death records no gained Minion ability (CAR-PLAGUEDOCTOR-01)", () => {
  const poisoned = startGameWith(PLAGUE_SCRIPT, PLAGUE_ASSIGNMENT, {});
  poison(poisoned.state, "1");
  const poisonedDeath = kill(
    poisoned.state,
    "1",
    "ability",
    { phase: "night", number: 1 },
    { ability: "imp" },
  );
  assert.equal(poisonedDeath?.impaired, true, "the death records the poisoning");
  appendCarouselConditionalSteps(poisoned.state);
  assert.equal(
    poisoned.state.log.some((entry) => entry.title === "Чумной доктор: смерть"),
    false,
    "a poisoned death adds no trigger",
  );

  // Recovery after death does not revive the trigger.
  poisoned.state.effects.find((effect) => effect.id === "test-poison-1")!.active = false;
  assert.equal(isImpaired(poisoned.state, "1"), false, "the dead Plague Doctor is healthy");
  appendCarouselConditionalSteps(poisoned.state);
  assert.equal(
    poisoned.state.log.some((entry) => entry.title === "Чумной доктор: смерть"),
    false,
    "becoming healthy after an impaired death adds no trigger",
  );

  const drunk = startGameWith(PLAGUE_SCRIPT, PLAGUE_ASSIGNMENT, {});
  drunk.state.effects.push({
    id: "test-drunk-1",
    kind: "drunk",
    sourceId: "5",
    targetId: "1",
    start: { phase: "night", number: 1 },
    expires: null,
    active: true,
  });
  const drunkDeath = kill(
    drunk.state,
    "1",
    "ability",
    { phase: "night", number: 1 },
    { ability: "imp" },
  );
  assert.equal(drunkDeath?.impaired, true, "the death records the drunkenness");
  appendCarouselConditionalSteps(drunk.state);
  assert.equal(
    drunk.state.log.some((entry) => entry.title === "Чумной доктор: смерть"),
    false,
    "a drunk death adds no trigger",
  );
});

function plagueDoctorStoreGame(poisonDoctor: boolean) {
  const saved = marionetteStorage();
  const game = createGameStore(saved.ports());
  const assignment: Record<string, RoleId> = {
    "1": "plaguedoctor",
    "2": "chef",
    "3": "empath",
    "4": "banshee",
    "5": "poisoner",
    "6": "alhadikhia",
  };
  const command = (input: Parameters<GameStore["prepare"]>[0]) => {
    const prepared = game.prepare(input);
    assert.equal(prepared.ok, true, prepared.ok ? "" : prepared.reason);
    if (!prepared.ok) return;
    const result = game.dispatch(prepared.command);
    assert.equal(result.status, "allowed", JSON.stringify(result));
  };
  command({
    type: "bagUpdate",
    payload: {
      patch: {
        script: alVsAlScript(),
        count: 6,
        resetRoster: true,
        roles: Object.values(assignment),
        bluffs: [],
      },
    },
  });
  command({ type: "startGame", payload: { options: { assignment } } });
  const step = (roleId: string) => {
    const found = game.state.night.queue.find((candidate) => candidate.roleId === roleId);
    assert.ok(found, roleId + " has a night step");
    return found;
  };
  command({
    type: "completeNightStep",
    payload: { key: step("poisoner").key, targetIds: [poisonDoctor ? "1" : "2"] },
  });
  for (const roleId of ["chef", "empath"]) {
    const found = step(roleId);
    const info = infoForStep(game.state, found);
    command({
      type: "completeNightStep",
      payload: {
        key: found.key,
        ...(info.needsChoice
          ? { given: { kind: "number", value: Number(info.options?.[0] ?? 0) } }
          : {}),
      },
    });
  }
  command({ type: "endNight", payload: {} });
  command({ type: "executeByDecision", payload: { playerId: "1" } });
  const trigger = () =>
    game.state.log.filter((entry) => entry.title === "Чумной доктор: смерть").length;
  return { saved, game, command, trigger };
}

test("an impaired Plague Doctor death stays silent after recovery, undo, replay and reload (CAR-PLAGUEDOCTOR-01)", () => {
  const { saved, game, command, trigger } = plagueDoctorStoreGame(true);
  const death = game.state.deaths.find((entry) => entry.roleId === "plaguedoctor");
  assert.equal(death?.impaired, true, "the death records the poisoning");
  assert.equal(trigger(), 0, "the death adds no trigger");

  command({ type: "endDay", payload: {} });
  assert.equal(game.state.night.number, 2);
  assert.equal(isImpaired(game.state, "1"), false, "the dead Plague Doctor is healthy by night 2");
  assert.equal(trigger(), 0, "becoming healthy does not add the trigger");
  const completed = canonicalState(game.state);
  const publicBefore = publicGameView(game.state);

  assert.equal(game.undo().ok, true, "undo reverts the next night");
  assert.equal(game.state.phase, "day");
  assert.equal(trigger(), 0);
  assert.equal(game.redo().ok, true, "redo restores the next night");
  assert.equal(trigger(), 0);
  assert.deepEqual(canonicalState(game.state), completed);

  const replayed = replay(game.state.journal, createRuntime());
  assert.equal(replayed.ok, true, replayed.ok ? "" : replayed.error);
  if (replayed.ok) assert.deepEqual(canonicalState(replayed.state), completed);
  const reloaded = createGameStore(saved.ports());
  assert.deepEqual(canonicalState(reloaded.state), completed);
  assert.deepEqual(publicGameView(reloaded.state), publicBefore);
  assert.equal(
    reloaded.state.log.some((entry) => entry.title === "Чумной доктор: смерть"),
    false,
  );
});

test("a sober Plague Doctor death records the gained Minion ability once through undo, replay and reload (CAR-PLAGUEDOCTOR-01)", () => {
  const { saved, game, command, trigger } = plagueDoctorStoreGame(false);
  const death = game.state.deaths.find((entry) => entry.roleId === "plaguedoctor");
  assert.equal(death?.impaired, false, "the death records a sober Plague Doctor");
  assert.equal(trigger(), 0, "the execution itself adds no trigger");

  command({ type: "endDay", payload: {} });
  assert.equal(trigger(), 1, "the sober death records one gained Minion ability");
  const completed = canonicalState(game.state);
  const publicBefore = publicGameView(game.state);

  assert.equal(game.undo().ok, true, "undo reverts the next night");
  assert.equal(game.state.phase, "day");
  assert.equal(trigger(), 0);
  assert.equal(game.redo().ok, true, "redo restores the next night");
  assert.equal(trigger(), 1, "redo keeps one trigger");
  assert.deepEqual(canonicalState(game.state), completed);

  const replayed = replay(game.state.journal, createRuntime());
  assert.equal(replayed.ok, true, replayed.ok ? "" : replayed.error);
  if (replayed.ok) assert.deepEqual(canonicalState(replayed.state), completed);
  const reloaded = createGameStore(saved.ports());
  assert.deepEqual(canonicalState(reloaded.state), completed);
  assert.deepEqual(publicGameView(reloaded.state), publicBefore);
  assert.equal(
    reloaded.state.log.filter((entry) => entry.title === "Чумной доктор: смерть").length,
    1,
  );
});

test("the Alsaahir wins for good on a correct public guess (CAR-ALSAAHIR-01)", () => {
  const { state, run } = startGameWith(ALSA_SCRIPT, ALSA_ASSIGNMENT, {});
  finishNight(state);
  run("endNight", {});
  assert.equal(state.phase, "day");
  run("alsaahirGuess", { playerId: "1", minionIds: ["4"], demonIds: ["5"] });
  assert.equal(state.winner?.team, "good");
  assert.equal(state.winner?.reason, "alsaahir");
  assert.equal(state.phase, "over");
});

test("a wrong Alsaahir guess spends the day and does not win (CAR-ALSAAHIR-01)", () => {
  const { state, run, runtime } = startGameWith(ALSA_SCRIPT, ALSA_ASSIGNMENT, {});
  finishNight(state);
  run("endNight", {});
  run("alsaahirGuess", { playerId: "1", minionIds: ["2"], demonIds: ["5"] });
  assert.equal(state.winner, null);
  assert.equal(state.players["1"]!.used.alsaahirDay, state.day.number);
  const second = applyCommand(
    state,
    {
      id: "alsa-again",
      type: "alsaahirGuess",
      payload: { playerId: "1", minionIds: ["4"], demonIds: ["5"] },
      at: AT,
    } as Command,
    runtime,
  );
  assert.notEqual(second.status, "allowed");
});

test("a drunk or poisoned Alsaahir guess cannot win and spends the day (CAR-ALSAAHIR-01)", () => {
  // Alsaahir r3386: a drunk Alsaahir's correct guess does nothing and the
  // game continues; the once-per-day guess is still spent.
  const assertImpairedGuess = (
    kind: "drunk" | "poison",
    state: GameState,
    run: (type: Command["type"], payload?: Record<string, unknown>) => void,
    runtime: Runtime,
    replayable: boolean,
  ) => {
    assert.equal(isImpaired(state, "1", { phase: "day", number: 1 }), true, kind);
    run("alsaahirGuess", { playerId: "1", minionIds: ["4"], demonIds: ["5"] });
    assert.equal(state.winner, null, kind + " Alsaahir cannot win");
    assert.equal(state.phase, "day", kind + " Alsaahir leaves the game running");
    assert.equal(state.day.ended, false, kind + " day has not ended");
    assert.equal(state.players["1"]!.used.alsaahirDay, state.day.number, kind + " spends the day");
    const again = applyCommand(
      state,
      {
        id: "alsa-again-" + kind,
        type: "alsaahirGuess",
        payload: { playerId: "1", minionIds: ["4"], demonIds: ["5"] },
        at: AT,
      } as Command,
      runtime,
    );
    assert.notEqual(again.status, "allowed", kind + " cannot guess again that day");
    if (!replayable) return;
    const replayed = replay(state.journal, runtime);
    assert.equal(replayed.ok, true, replayed.ok ? "" : replayed.error);
    if (replayed.ok) assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
  };

  const poisoned = startGameWith(ALSA_SCRIPT, ALSA_ASSIGNMENT, {});
  completeNightThroughJournal(poisoned.state, poisoned.run, { poisonTarget: "1" });
  poisoned.run("endNight", {});
  assert.equal(poisoned.state.phase, "day");
  assertImpairedGuess("poison", poisoned.state, poisoned.run, poisoned.runtime, true);

  const drunk = startGameWith(ALSA_SCRIPT, ALSA_ASSIGNMENT, {});
  finishNight(drunk.state);
  drunk.run("endNight", {});
  assert.equal(drunk.state.phase, "day");
  drunk.state.effects.push({
    id: "test-drunk-1",
    kind: "drunk",
    sourceId: "4",
    targetId: "1",
    start: { phase: "night", number: 1 },
    expires: null,
    active: true,
  });
  assertImpairedGuess("drunk", drunk.state, drunk.run, drunk.runtime, false);
});

test("the Marionette is shown a good character and neighbours the Demon (CAR-MARIONETTE-01)", () => {
  const { state } = startGameWith(MARIONETTE_SCRIPT, MARIONETTE_ASSIGNMENT, {
    marionetteShownId: "mayor",
  });
  assert.equal(state.players["2"]!.roleId, "marionette");
  assert.equal(state.players["2"]!.shownRoleId, "mayor");
  assert.equal(state.players["2"]!.team, "evil");
  assert.equal(
    setupErrors(state).some((error) => error.code === "marionette-neighbor"),
    false,
    "the Marionette and the Demon are neighbours",
  );
  assert.equal(JSON.stringify(publicGameView(state)).includes("marionette"), false);
});

test("a Marionette away from the Demon is rejected (CAR-MARIONETTE-01)", () => {
  const state = createGame(5);
  state.script = MARIONETTE_SCRIPT;
  state.setup.roles = ["marionette", "chef", "empath", "soldier", "imp"];
  state.setup.count = 5;
  state.setup.bluffs = [];
  state.setup.marionetteShownId = "mayor";
  const dealt = dealGame(state, {
    assignment: { "1": "chef", "2": "marionette", "3": "empath", "4": "soldier", "5": "imp" },
  });
  const problems: SetupProblem[] = dealt.ok
    ? setupErrors(state)
    : ((dealt as { errors?: SetupProblem[] }).errors ?? []);
  assert.ok(problems.some((error) => error.code === "marionette-neighbor"));
});

test("the AL VS AL 2.3 scenario deals, replays and reloads with its secrets private (SYS-SCRIPTS-05, SYS-PRIVACY-01)", () => {
  const state = createGame(7);
  const runtime = createRuntime();
  let sent = 0;
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const result = applyCommand(
      state,
      { id: "alvsal-" + ++sent, type, payload, at: AT } as Command,
      runtime,
    );
    assert.equal(result.status, "allowed", type + ": " + JSON.stringify(result));
  };
  run("bagUpdate", {
    patch: {
      script: alVsAlScript(),
      count: 7,
      resetRoster: true,
      roles: ["marionette", "chef", "empath", "dreamer", "savant", "bountyhunter", "alhadikhia"],
      bluffs: ["alsaahir", "fisherman", "general"],
      marionetteShownId: "librarian",
      bountyHunterEvilId: "chef",
    },
  });
  run("startGame", {
    options: {
      assignment: {
        "1": "marionette",
        "2": "chef",
        "3": "empath",
        "4": "dreamer",
        "5": "savant",
        "6": "bountyhunter",
        "7": "alhadikhia",
      },
    },
  });
  assert.equal(state.phase, "night");
  const bounty = state.night.queue.find((step) => step.roleId === "bountyhunter");
  assert.ok(bounty, "the carousel Bounty Hunter has a first-night step");
  run("completeNightStep", { key: bounty.key, given: { kind: "player", value: "2" } });

  const replayed = replay(state.journal, runtime);
  assert.equal(replayed.ok, true, replayed.ok ? "" : replayed.error);
  if (replayed.ok) assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
  assert.equal(journalIntegrity(state), null, "the journal replays deterministically");

  const imported = importGame(exportGame(state));
  assert.equal(imported.ok, true, JSON.stringify(imported));
  if (imported.ok) assert.deepEqual(canonicalState(imported.state), canonicalState(state));

  const publicView = JSON.stringify(publicGameView(state));
  assert.equal(publicView.includes("marionette"), false, "the Minion stays private");
  assert.equal(publicView.includes("librarian"), false, "the Marionette mask stays private");
});

test("the Balloonist's +1 Outsider choice changes the composition and is legal (CAR-BALLOONIST-01)", () => {
  assert.deepEqual(compositionFor(8, ["balloonist"], 1, 1), {
    townsfolk: 4,
    outsider: 2,
    minion: 1,
    demon: 1,
  });
  const pool = [...ALL_ROLES, ...CAROUSEL_ALL];
  const roles = ["balloonist", "chef", "empath", "monk", "saint", "butler", "poisoner", "imp"];
  const bluffs = ["mayor", "virgin", "soldier"];
  assert.deepEqual(bagErrors({ count: 8, roles, bluffs, pool, balloonistOutsider: 1 }), []);
  assert.ok(
    bagErrors({ count: 8, roles, bluffs, pool }).some((error) => error.code.startsWith("team-")),
    "the same bag is illegal without the +1 shift",
  );
  assert.ok(
    bagErrors({
      count: 8,
      roles: ["chef", "empath", "monk", "soldier", "saint", "butler", "poisoner", "imp"],
      bluffs,
      pool,
      balloonistOutsider: 1,
    }).some((error) => error.code === "balloonist-unused"),
    "the shift needs the character or its mask",
  );
});

test("a Marionette shown as the Balloonist may add the Outsider (CAR-BALLOONIST-01)", () => {
  const pool = [...ALL_ROLES, ...CAROUSEL_ALL];
  const roles = ["marionette", "chef", "empath", "monk", "soldier", "saint", "butler", "imp"];
  assert.deepEqual(
    bagErrors({
      count: 8,
      roles,
      bluffs: ["mayor", "virgin", "librarian"],
      pool,
      marionetteShownId: "balloonist",
      balloonistOutsider: 1,
    }),
    [],
  );
});

test("the Marionette mask must be a good character not in play (CAR-MARIONETTE-01)", () => {
  const pool = [...ALL_ROLES, ...CAROUSEL_ALL];
  const roles = ["marionette", "chef", "empath", "soldier", "imp"];
  assert.ok(
    bagErrors({ count: 5, roles, bluffs: [], pool }).some(
      (error) => error.code === "marionette-shown",
    ),
  );
  assert.equal(
    bagErrors({ count: 5, roles, bluffs: [], pool, marionetteShownId: "mayor" }).length,
    0,
  );
  assert.ok(
    bagErrors({ count: 5, roles, bluffs: [], pool, marionetteShownId: "imp" }).some(
      (error) => error.code === "marionette-team",
    ),
  );
  assert.ok(
    bagErrors({ count: 5, roles, bluffs: [], pool, marionetteShownId: "chef" }).some(
      (error) => error.code === "marionette-inplay",
    ),
  );
});

const MARIONETTE_ALVSAL_7 = {
  roles: ["marionette", "chef", "empath", "dreamer", "savant", "seamstress", "alhadikhia"],
  assignment: {
    "1": "marionette",
    "2": "alhadikhia",
    "3": "chef",
    "4": "empath",
    "5": "dreamer",
    "6": "savant",
    "7": "seamstress",
  } as Record<string, RoleId>,
  bluffs: ["alsaahir", "fisherman", "general"] as RoleId[],
  shownId: "librarian" as RoleId,
};

const MARIONETTE_ALVSAL_10 = {
  roles: [
    "marionette",
    "poisoner",
    "chef",
    "empath",
    "dreamer",
    "savant",
    "seamstress",
    "general",
    "fisherman",
    "alhadikhia",
  ],
  assignment: {
    "1": "marionette",
    "2": "alhadikhia",
    "3": "poisoner",
    "4": "chef",
    "5": "empath",
    "6": "dreamer",
    "7": "savant",
    "8": "seamstress",
    "9": "general",
    "10": "fisherman",
  } as Record<string, RoleId>,
  bluffs: ["investigator", "alsaahir", "bountyhunter"] as RoleId[],
  shownId: "librarian" as RoleId,
};

function actorIdsOf(step: NightStep | undefined): string[] {
  return step && Array.isArray(step.actorIds) ? step.actorIds.map(String) : [];
}

function alvsalMarionetteGame(setup: typeof MARIONETTE_ALVSAL_7 | typeof MARIONETTE_ALVSAL_10): {
  state: GameState;
  run: (type: Command["type"], payload?: Record<string, unknown>) => void;
  runtime: Runtime;
} {
  const count = Object.keys(setup.assignment).length;
  const state = createGame(count);
  const runtime = createRuntime();
  let sent = 0;
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const result = applyCommand(
      state,
      { id: "alvsal-marionette-" + ++sent, type, payload, at: AT } as Command,
      runtime,
    );
    assert.equal(result.status, "allowed", type + ": " + JSON.stringify(result));
  };
  run("bagUpdate", {
    patch: {
      script: alVsAlScript(),
      count,
      resetRoster: true,
      roles: setup.roles,
      bluffs: setup.bluffs,
      marionetteShownId: setup.shownId,
    },
  });
  run("startGame", { options: { assignment: setup.assignment } });
  return { state, run, runtime };
}

test("minion info omits the Marionette while the Demon learns which player it is at 7 players (CAR-MARIONETTE-01)", () => {
  const { state, run } = alvsalMarionetteGame(MARIONETTE_ALVSAL_7);
  assert.equal(state.players["1"]!.roleId, "marionette");
  const minion = state.night.queue.find((step) => step.system === "minioninfo");
  assert.equal(
    actorIdsOf(minion).includes("1"),
    false,
    "the Marionette never wakes for minion info",
  );
  assert.equal(minion, undefined, "with no other Minion nobody wakes for minion info");
  const demon = state.night.queue.find((step) => step.system === "demoninfo");
  assert.ok(demon, "the Demon wakes on the first night");
  assert.equal(demon.marionetteId, "1", "the Demon's step names the Marionette player");
  assert.equal(infoForStep(state, demon).marionetteId, "1");
  run("completeNightStep", { key: demon.key });
  const completedDemon = state.night.queue.find((step) => step.system === "demoninfo");
  assert.equal(
    completedDemon?.given?.marionetteId,
    "1",
    "the recorded reveal keeps the Marionette pointer",
  );
  const publicText = JSON.stringify(publicGameView(state));
  assert.equal(publicText.includes("marionette"), false, "the real role stays private");
  assert.equal(publicText.includes("librarian"), false, "the shown role stays private");
});

test("minion info omits the Marionette with another Minion at 10 players while demon info identifies it (CAR-MARIONETTE-01)", () => {
  const { state } = alvsalMarionetteGame(MARIONETTE_ALVSAL_10);
  const minion = state.night.queue.find((step) => step.system === "minioninfo");
  assert.ok(minion, "the other Minion still learns the Demon and each other");
  assert.deepEqual(actorIdsOf(minion), ["3"], "only the other Minion wakes for minion info");
  assert.equal(
    actorIdsOf(minion).includes("1"),
    false,
    "the Marionette is not a minion-info actor",
  );
  const demon = state.night.queue.find((step) => step.system === "demoninfo");
  assert.ok(demon, "the Demon wakes on the first night");
  assert.equal(infoForStep(state, demon).marionetteId, "1");
});

test("the Marionette wakes as the shown good character with Drunk impairment and false information (CAR-MARIONETTE-01)", () => {
  const { state, run } = alvsalMarionetteGame(MARIONETTE_ALVSAL_7);
  const marionette = state.players["1"]!;
  assert.equal(effectiveRoleId(marionette), "librarian");
  assert.equal(hasAbility(marionette, "librarian"), true);
  assert.equal(hasTrueAbility(marionette, "librarian"), false, "the shown ability does not work");
  assert.equal(isImpaired(state, "1"), true, "the Marionette is treated as drunk");
  const step = state.night.queue.find((candidate) => candidate.roleId === "librarian");
  assert.ok(step, "the shown good character's wake is queued");
  assert.equal(step.actorId, "1");
  assert.equal(step.order, nightOrderRank("librarian", 1));
  const info = infoForStep(state, step);
  assert.equal(info.kind, "one-of-two");
  assert.equal(info.impaired, true);
  assert.equal(info.needsChoice, true, "the Storyteller chooses the false information");
  assert.ok(Array.isArray(info.options) && info.options.length > 0);
  const given = {
    kind: "one-of-two",
    roleId: String(info.options![0]),
    pair: ["2", "3"],
  };
  run("completeNightStep", { key: step.key, given });
  const completed = state.night.queue.find((candidate) => candidate.key === step.key);
  assert.equal(completed?.impaired, true);
  assert.deepEqual(completed?.given, given);
  assert.equal(JSON.stringify(publicGameView(state)).includes("librarian"), false);
});

function marionetteStorage(): {
  storage: GameStorage;
  ports(): StorePorts;
} {
  const values = new Map<string, string>();
  const storage: GameStorage = {
    read: () => (values.has("pg.game.v4") ? JSON.parse(values.get("pg.game.v4")!) : null),
    readRaw: () => values.get("pg.game.v4") ?? null,
    write: (text: string) => {
      values.set("pg.game.v4", text);
    },
    remove: () => {
      values.delete("pg.game.v4");
    },
    backup: () => null,
    watch: () => () => {},
  };
  let sent = 0;
  return {
    storage,
    ports: () => ({
      storage,
      clock: { now: () => new Date(AT) },
      ids: { next: (prefix = "cmd") => `${prefix}-${++sent}` },
      random: { seed: () => 12345 },
    }),
  };
}

// Real exports from the same seven-seat AL VS AL setup: v0.22.3 (d93923a)
// before/after Minion info, and v0.22.4 (8fad996) after Demon info. Both
// releases recorded exactly the same ruleset identity.
function marionetteBackup(kind: "pending" | "recorded" | "corrected"): string {
  return readFileSync(
    new URL(`./fixtures/legacy-marionette-${kind}-game.json`, import.meta.url),
    "utf8",
  );
}

test("v0.22.3 and v0.22.4 Marionette journals replay and import without waking the hidden Minion (CAR-MARIONETTE-01)", () => {
  for (const kind of ["recorded", "pending", "corrected"] as const) {
    const text = marionetteBackup(kind);
    const original: GameState = JSON.parse(text).game;
    assert.ok(
      original.journal.entries.every(
        (entry) => entry.rulesetVersion === HARPY_MADNESS_RULESET_VERSION,
      ),
    );
    assert.equal(journalIntegrity(original), null, kind);
    const imported = importPlayableGame(text);
    assert.ok(imported.ok);
    const { state } = imported;
    assert.deepEqual(state.journal, original.journal);
    assert.equal(journalIntegrity(state), null, kind);
    const result = replay(state.journal);
    assert.ok(result.ok);
    assert.deepEqual(canonicalState(result.state), canonicalState(state));
    if (kind !== "pending") assert.deepEqual(canonicalState(state), canonicalState(original));
    const minion = state.night.queue.find((step) => step.system === "minioninfo");
    if (kind === "recorded") {
      assert.equal(minion?.done, true);
      assert.deepEqual(minion.given, { kind: "minion-info", actorIds: ["1"], demonId: "2" });
    } else assert.equal(minion, undefined);
    const demon = state.night.queue.find((step) => step.system === "demoninfo");
    assert.ok(demon);
    assert.equal(infoForStep(state, demon).marionetteId, "1", kind);
    assert.equal(demon.done, kind === "corrected");
    if (!demon.done) assert.equal(currentStep(state)?.key, demon.key);

    const viaCommand = createGame(7);
    const applied = applyCommand(viaCommand, {
      id: "import-marionette",
      type: "importGame",
      payload: { text },
      at: AT,
    });
    assert.equal(applied.status, "allowed");
    assert.deepEqual(canonicalState(viaCommand), canonicalState(state));

    const saved = marionetteStorage();
    const store = createGameStore(saved.ports());
    assert.deepEqual(store.importGame(text), { ok: true });
    const reloaded = createGameStore(saved.ports());
    assert.deepEqual(canonicalState(reloaded.state), canonicalState(state));
    // The import preserves the verified history as a read-only prefix (#890).
    assert.deepEqual(
      reloaded.state.journal.entries,
      original.journal.entries.map((entry) => ({ ...entry, undoable: false })),
    );
    assert.equal(reloaded.canUndo(), false);
    const again = createGameStore(marionetteStorage().ports());
    assert.deepEqual(again.importGame(reloaded.exportGame()), { ok: true });
    assert.equal(journalIntegrity(again.state), null);
    assert.deepEqual(canonicalState(again.state), canonicalState(state));
    assert.deepEqual(publicGameView(again.state), publicGameView(original));
    assert.deepEqual(playerSnapshot(again.state, 0), playerSnapshot(original, 0));
    assert.equal(playerSnapshot(again.state, 0)?.shownRoleId, "librarian");
    assert.doesNotMatch(JSON.stringify(playerSnapshot(again.state, 0)), /marionette/);
  }
});

// Same base, timestamps, command IDs and payloads through each checkpoint.
// Real 10-seat AL VS AL exports from v0.22.3 (d93923a) and v0.22.4 (8fad996).
function sharedMarionetteBackup(
  release: "0223" | "0224",
  checkpoint: "start" | "minion" | "demon",
): GameState {
  const file = new URL(
    `./fixtures/legacy-shared-marionette-${release}-${checkpoint}-game.json`,
    import.meta.url,
  );
  return JSON.parse(readFileSync(file, "utf8")).game;
}

test("a shared Marionette introduction needs the actual v0.22.3 or v0.22.4 saved state, not just the journal (CAR-MARIONETTE-01)", () => {
  for (const checkpoint of ["start", "minion", "demon"] as const) {
    const old = sharedMarionetteBackup("0223", checkpoint);
    const modern = sharedMarionetteBackup("0224", checkpoint);
    assert.deepEqual(old.journal, modern.journal);
    assert.notDeepEqual(canonicalState(old), canonicalState(modern));
    for (const source of [modern, old]) {
      const text = JSON.stringify(source);
      const saved = marionetteStorage();
      const game = createGameStore(saved.ports());
      assert.equal(journalIntegrity(source), null);
      assert.deepEqual(game.importGame(text), { ok: true });
      const resumed = createGameStore(saved.ports());
      const historical = source === old && checkpoint !== "start";
      const expected = historical ? old : modern;
      assert.deepEqual(canonicalState(resumed.state), canonicalState(expected));
      const imported = importPlayableGame(text);
      assert.ok(imported.ok);
      assert.deepEqual(canonicalState(imported.state), canonicalState(expected));
      const { entries } = imported.state.journal;
      assert.deepEqual(
        entries.map(({ legacySharedMarionette: _, ...entry }) => entry),
        source.journal.entries,
      );
      assert.equal(entries.filter((e) => e.legacySharedMarionette).length, historical ? 1 : 0);
      const again = createGameStore(marionetteStorage().ports());
      assert.deepEqual(again.importGame(resumed.exportGame()), { ok: true });
      assert.deepEqual(canonicalState(again.state), canonicalState(expected));
      const played = replay(imported.state.journal);
      assert.ok(played.ok);
      assert.deepEqual(canonicalState(played.state), canonicalState(expected));
      assert.deepEqual(played.state.journal, imported.state.journal);
      const viaCommand = createGame(10);
      assert.equal(
        applyCommand(viaCommand, {
          id: "import-shared-marionette",
          type: "importGame",
          payload: { text },
          at: AT,
        }).status,
        "allowed",
      );
      assert.deepEqual(canonicalState(viaCommand), canonicalState(expected));
      const minion = again.state.night.queue.find((step) => step.system === "minioninfo")!;
      assert.deepEqual(minion.actorIds, historical ? ["1", "3"] : ["3"]);
      assert.equal(minion.done, checkpoint !== "start");
      if (checkpoint === "start") assert.equal(currentStep(again.state)?.key, minion.key);
      if (checkpoint === "minion") {
        const demon = currentStep(again.state)!;
        assert.equal(demon.system, "demoninfo");
        assert.equal(infoForStep(again.state, demon).marionetteId, "1");
      }
      assert.deepEqual(publicGameView(again.state), publicGameView(source));
      assert.deepEqual(playerSnapshot(again.state, 0), playerSnapshot(source, 0));
      assert.doesNotMatch(JSON.stringify(playerSnapshot(again.state, 0)), /marionette/);
      assert.equal(JSON.stringify(source), text);
    }
  }
});

test("a verified Marionette and Baron introduction survives into night two, when the unmarked releases agree (CAR-MARIONETTE-01)", () => {
  const firstNight = (release: "0223" | "0224") => {
    const file = new URL(
      `./fixtures/legacy-shared-marionette-baron-${release}-game.json`,
      import.meta.url,
    );
    const text = readFileSync(file, "utf8");
    return { state: JSON.parse(text).game as GameState, text };
  };
  const old = firstNight("0223");
  const modern = firstNight("0224");
  assert.deepEqual(
    old.state.journal,
    modern.state.journal,
    "the two original releases used the same journal",
  );
  assert.notDeepEqual(canonicalState(old.state), canonicalState(modern.state));
  const snapshots = [old, modern].map((source) => {
    const saved = marionetteStorage();
    let game = createGameStore(saved.ports());
    assert.deepEqual(game.importGame(source.text), { ok: true });
    const expected = source === old ? ["1", "3"] : ["3"];
    const minion = game.state.night.queue.find((step) => step.system === "minioninfo");
    const demon = game.state.night.queue.find((step) => step.system === "demoninfo");
    assert.deepEqual(minion?.actorIds, expected);
    assert.ok(minion?.done && demon?.done, "neither card appears again");
    assert.equal(currentStep(game.state), null);
    assert.deepEqual(game.state.log, source.state.log, "keep previously recorded displays");
    assert.deepEqual(publicGameView(game.state), publicGameView(source.state));
    for (let seat = 0; seat < 10; seat++) {
      assert.deepEqual(playerSnapshot(game.state, seat), playerSnapshot(source.state, seat));
      assert.doesNotMatch(JSON.stringify(playerSnapshot(game.state, seat)), /marionette/);
    }

    for (const type of ["endNight", "endDay"] as const) {
      const prepared = game.prepare({ type, payload: {} });
      assert.ok(prepared.ok);
      assert.equal(game.dispatch(prepared.command).status, "allowed");
    }
    assert.equal(game.state.night.number, 2);
    assert.equal(
      game.state.night.queue.some((step) => step.system === "minioninfo"),
      false,
    );
    game = createGameStore(saved.ports());
    assert.equal(journalIntegrity(game.state), null);
    assert.ok(game.undo().ok);
    assert.ok(game.redo().ok);
    const backup = JSON.parse(game.exportGame()) as { version: number; game: GameState };
    assert.equal(backup.version, 4);
    const again = createGameStore(marionetteStorage().ports());
    assert.deepEqual(again.importGame(JSON.stringify(backup)), { ok: true });
    const completed = again.state.journal.entries.find(
      (entry) => entry.payload?.key === minion.key,
    );
    assert.ok(completed);
    assert.equal(completed.legacySharedMarionette, source === old ? true : undefined);
    assert.deepEqual(
      again.state.journal.entries
        .map(({ legacySharedMarionette: _, ...entry }) => entry)
        .slice(0, source.state.journal.entries.length),
      source.state.journal.entries.map((entry) => ({ ...entry, undoable: false })),
    );
    const firstNightAgain = replay({
      ...again.state.journal,
      entries: again.state.journal.entries.slice(0, source.state.journal.entries.length),
    });
    assert.ok(firstNightAgain.ok);
    assert.deepEqual(
      firstNightAgain.state.night.queue.find((step) => step.system === "minioninfo")?.actorIds,
      expected,
    );
    return again.state;
  });
  const [legacy, current] = snapshots;
  assert.ok(legacy && current);
  const unmarked = structuredClone(legacy);
  const historical = unmarked.journal.entries.find((entry) => entry.legacySharedMarionette);
  assert.ok(historical);
  delete historical.legacySharedMarionette;
  assert.deepEqual(
    unmarked.journal,
    current.journal,
    "without the flag the journals are identical",
  );
  assert.deepEqual(canonicalState(unmarked), canonicalState(current));
  assert.equal(journalIntegrity(unmarked), null);
  const unmarkedAgain = createGameStore(marionetteStorage().ports());
  assert.deepEqual(unmarkedAgain.importGame(JSON.stringify(unmarked)), { ok: true });
  assert.equal(
    unmarkedAgain.state.journal.entries.some((entry) => entry.legacySharedMarionette),
    false,
    "a matching night-two save is not evidence for the older first-night recipients",
  );
});

test("undoing a shared historical introduction wakes only the Poisoner; redo keeps the recorded recipients", () => {
  const source = sharedMarionetteBackup("0223", "demon");
  const saved = marionetteStorage();
  saved.storage.write(JSON.stringify(source));
  const game = createGameStore(saved.ports());
  assert.equal(game.undo().ok, true);
  assert.equal(currentStep(game.state)?.system, "demoninfo");
  assert.equal(game.undo().ok, true);
  assert.deepEqual(currentStep(game.state)?.actorIds, ["3"]);
  assert.equal(journalIntegrity(game.state), null);
  assert.equal(game.redo().ok, true);
  assert.equal(game.redo().ok, true);
  assert.deepEqual(canonicalState(game.state), canonicalState(source));
  assert.equal(journalIntegrity(game.state), null);
  const reloaded = createGameStore(saved.ports());
  assert.equal(reloaded.state.journal.entries[2]?.legacySharedMarionette, true);
  assert.equal(journalIntegrity(reloaded.state), null);
  assert.equal(reloaded.canUndo(), true);
});

test("a forged shared Marionette marker, recipient, result or fingerprint cannot make a backup valid", () => {
  const saved = marionetteStorage();
  const game = createGameStore(saved.ports());
  const before = game.getSnapshot();
  for (const kind of ["marker", "recipient", "given", "fingerprint", "unrelated"] as const) {
    const source = sharedMarionetteBackup(
      kind === "marker" || kind === "unrelated" ? "0224" : "0223",
      "minion",
    );
    const minion = source.night.queue.find((step) => step.system === "minioninfo")!;
    if (kind === "marker") source.journal.entries[2]!.legacySharedMarionette = true;
    if (kind === "unrelated") source.journal.entries[0]!.legacySharedMarionette = true;
    if (kind === "recipient") minion.actorIds = ["1", "4"];
    if (kind === "given") minion.given!.demonId = "5";
    if (kind === "fingerprint") source.journal.entries[2]!.fingerprint = "invalid";
    assert.equal(game.importGame(JSON.stringify(source)).ok, false, kind);
    assert.equal(game.getSnapshot(), before);
    assert.equal(saved.storage.readRaw(), null);
  }
});

test("undoing the obsolete Marionette introduction never offers the Minion card; redo keeps the historical result", () => {
  const saved = marionetteStorage();
  const original: GameState = JSON.parse(marionetteBackup("recorded")).game;
  saved.storage.write(JSON.stringify(original));
  const store = createGameStore(saved.ports());
  assert.equal(store.canUndo(), true);
  assert.equal(store.undo().ok, true);
  assert.equal(currentStep(store.state)?.system, "demoninfo");
  assert.equal(journalIntegrity(store.state), null);
  assert.equal(store.redo().ok, true);
  assert.deepEqual(canonicalState(store.state), canonicalState(original));
  assert.equal(journalIntegrity(store.state), null);
});

test("Marionette replay still rejects a changed result, an unknown key or a modern command for the missing step", () => {
  const original: GameState = JSON.parse(marionetteBackup("recorded")).game;
  const recorded = original.night.queue.find((step) => step.system === "minioninfo")!;
  recorded.given!.demonId = "5";
  const store = createGameStore(marionetteStorage().ports());
  const before = store.getSnapshot();
  assert.equal(store.importGame(JSON.stringify(original)).ok, false);
  assert.equal(store.getSnapshot(), before);
  const pending: GameState = JSON.parse(marionetteBackup("pending")).game;
  pending.night.queue[0].demonId = "5";
  assert.equal(store.importGame(JSON.stringify(pending)).ok, false);
  assert.equal(store.getSnapshot(), before);
  const entry = original.journal.entries.at(-1)!;
  const initial = entry.fingerprint;
  entry.fingerprint = "not-a-valid-command";
  assert.equal(replay(original.journal).ok, false);
  entry.fingerprint = initial;
  entry.payload = { key: "n1-2-minioninfo-all" };
  assert.equal(replay(original.journal).ok, false);
  entry.payload = { key: recorded.key };
  entry.rulesetVersion = RULESET_VERSION;
  entry.fingerprint = fingerprintOf(
    { id: entry.id, type: entry.type, payload: entry.payload },
    RULESET_VERSION,
  );
  assert.equal(replay(original.journal).ok, false);
});

test("the Marionette's shown role and first-night reveal stay private through undo, replay and reload (CAR-MARIONETTE-01, SYS-PRIVACY-01)", () => {
  const saved = marionetteStorage();
  const game = createGameStore(saved.ports());
  const command = (input: Parameters<GameStore["prepare"]>[0]) => {
    const prepared = game.prepare(input);
    assert.equal(prepared.ok, true, prepared.ok ? "" : prepared.reason);
    if (!prepared.ok) return;
    const result = game.dispatch(prepared.command);
    assert.equal(result.status, "allowed", JSON.stringify(result));
  };
  command({
    type: "bagUpdate",
    payload: {
      patch: {
        script: alVsAlScript(),
        count: 7,
        resetRoster: true,
        roles: MARIONETTE_ALVSAL_7.roles,
        bluffs: MARIONETTE_ALVSAL_7.bluffs,
        marionetteShownId: MARIONETTE_ALVSAL_7.shownId,
      },
    },
  });
  command({
    type: "startGame",
    payload: { options: { assignment: MARIONETTE_ALVSAL_7.assignment } },
  });
  const demon = game.state.night.queue.find((step) => step.system === "demoninfo");
  assert.ok(demon);
  command({ type: "completeNightStep", payload: { key: demon.key } });
  const librarian = game.state.night.queue.find((step) => step.roleId === "librarian");
  assert.ok(librarian);
  const info = infoForStep(game.state, librarian);
  command({
    type: "completeNightStep",
    payload: {
      key: librarian.key,
      given: { kind: "one-of-two", roleId: String(info.options![0]), pair: ["2", "3"] },
    },
  });
  const completed = canonicalState(game.state);
  const publicBefore = publicGameView(game.state);
  const seats = Array.from({ length: 7 }, (_, seat) => playerSnapshot(game.state, seat));
  assert.equal(seats[0]!.shownRoleId, "librarian", "the player handoff shows the masked role");
  assert.equal(JSON.stringify(seats).includes("marionette"), false, "no seat handoff exposes it");

  assert.equal(game.undo().ok, true, "undo reverts the shown-role step");
  const undone = game.state.night.queue.find((step) => step.key === librarian.key);
  assert.equal(undone?.done, false);
  assert.equal(game.redo().ok, true, "redo restores the shown-role step");
  assert.deepEqual(canonicalState(game.state), completed);

  const replayed = replay(game.state.journal, createRuntime());
  assert.equal(replayed.ok, true, replayed.ok ? "" : replayed.error);
  if (replayed.ok) assert.deepEqual(canonicalState(replayed.state), completed);

  const reloaded = createGameStore(saved.ports());
  assert.deepEqual(canonicalState(reloaded.state), completed);
  assert.deepEqual(publicGameView(reloaded.state), publicBefore);
  const publicText = JSON.stringify(publicGameView(reloaded.state));
  assert.equal(publicText.includes("marionette"), false, "the real Minion stays private");
  assert.equal(publicText.includes("librarian"), false, "the shown role stays private");
});

function checkRevealImport(role: "balloonist" | "bountyhunter", route: "command" | "store") {
  const { state, run } = startGameWith(
    {
      ...(role === "balloonist" ? BALLOONIST_SCRIPT : SCRIPT),
      id: "custom-chain",
      edition: "custom",
    },
    { ...ASSIGNMENT, "1": role },
    role === "bountyhunter" ? { bountyHunterEvilId: "chef" } : {},
  );
  run("completeNightStep", {
    key: stepFor(state, role).key,
    given: { kind: "player", value: "2" },
  });
  completeNightThroughJournal(state, run);
  run("endNight");
  if (role === "bountyhunter") run("executeByDecision", { playerId: "2" });
  const text = exportGame(state);
  const publicBefore = publicGameView(state);
  const playerBefore = playerSnapshot(state, 0);
  run("endDay");
  const expected = ["4", "5"];
  assert.deepEqual(infoForStep(state, stepFor(state, role)).options?.slice().sort(), expected);

  const saved = marionetteStorage();
  let game = createGameStore(saved.ports());
  const dispatch = (input: Parameters<GameStore["prepare"]>[0]) => {
    const prepared = game.prepare(input);
    if (!prepared.ok) assert.fail(prepared.reason);
    return game.dispatch(prepared.command).status;
  };
  const load = (json: string) =>
    route === "command"
      ? dispatch({ type: "importGame", payload: { text: json } }) === "allowed"
      : game.importGame(json).ok;
  const checkNight = () => {
    assert.deepEqual(
      infoForStep(game.state, stepFor(game.state, role)).options?.slice().sort(),
      expected,
    );
    assert.deepEqual(canonicalState(game.state), canonicalState(state));
    assert.equal(journalIntegrity(game.state), null);
  };

  assert.equal(
    dispatch({ type: "setOrder", payload: { order: game.state.order.slice().reverse() } }),
    "allowed",
  );
  assert.ok(game.undo().ok);
  assert.ok(game.canRedo());
  assert.ok(load(text));
  assert.equal(game.canRedo(), false, "the other table cannot be restored");
  assert.equal(game.canUndo(), false);
  assert.deepEqual(publicGameView(game.state), publicBefore);
  assert.deepEqual(playerSnapshot(game.state, 0), playerBefore);
  const bytes = saved.storage.readRaw();
  const snapshot = game.getSnapshot();
  assert.equal(load("{"), false);
  assert.equal(game.getSnapshot(), snapshot);
  assert.equal(saved.storage.readRaw(), bytes);
  assert.equal(dispatch({ type: "endDay", payload: {} }), "allowed");
  checkNight();

  game = createGameStore(saved.ports());
  assert.ok(game.undo().ok, "the new day-end command is undoable after reload");
  assert.equal(game.state.phase, "day");
  assert.equal(game.undo().ok, false, "cannot undo gameplay from before the import");
  assert.ok(game.redo().ok);
  checkNight();
  assert.ok(game.undo().ok);
  const second = game.exportGame();
  let notify: () => void = () => assert.fail("missing storage listener");
  saved.storage.watch = (listener) => {
    notify = listener;
    return () => {};
  };
  const otherTab = createGameStore(saved.ports());
  assert.ok(load(second));
  notify();
  game = otherTab;
  assert.equal(game.state.revision, JSON.parse(saved.storage.readRaw()!).revision);
  assert.equal(game.canUndo(), false);
  assert.equal(game.canRedo(), false);
  assert.equal(dispatch({ type: "endDay", payload: {} }), "allowed");
  checkNight();
  game = createGameStore(saved.ports());
  assert.ok(game.undo().ok);
  assert.equal(game.canUndo(), false);
  assert.equal(dispatch({ type: "newGame", payload: { count: 5 } }), "allowed");
  assert.equal(game.state.journal.entries.length, 0);
  assert.equal(game.canUndo(), false);
}

test("JSON import preserves the Balloonist's previous type without restoring undo (CAR-BALLOONIST-01)", () => {
  for (const route of ["command", "store"] as const) checkRevealImport("balloonist", route);
});

test("JSON import preserves the Bounty Hunter's wake after execution without restoring undo (CAR-BOUNTYHUNTER-03)", () => {
  for (const route of ["command", "store"] as const) checkRevealImport("bountyhunter", route);
});
