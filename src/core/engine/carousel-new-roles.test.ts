import assert from "node:assert/strict";
import test from "node:test";

import {
  applyCommand,
  bagSummary,
  canonicalState,
  replay,
  createRuntime,
  isImpaired,
  kill,
  registersAsDemon,
} from "./index.ts";
import {
  CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION,
  LILMONSTA_HOLDER_SKIP_RULESET_VERSION,
} from "./command-versions.ts";
import { createGame, realTeamOf } from "../model/state.ts";
import { isDemonPlayer, lilMonstaHolder } from "../model/lilmonsta.ts";
import { chatastropheScript, comradeDemonScript } from "../model/scripts.ts";
import { bagCounts, swapCandidates, swapBagRole } from "../model/rules.ts";
import type { Command, GameState, NightStep, RoleId, Script } from "../model/types.ts";
import type { Runtime } from "./runtime.ts";

const AT = "2030-01-01T00:00:00.000Z";

function startGameWith(
  script: Script,
  assignment: Record<string, RoleId>,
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
      { id: "new-carousel-" + ++sent, type, payload, at: AT } as Command,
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

test("bundled scenarios build automatic queues for the new carousel roles", () => {
  const chat = startGameWith(chatastropheScript(), {
    "1": "highpriestess",
    "2": "amnesiac",
    "3": "fisherman",
    "4": "goblin",
    "5": "lleech",
  });
  assert.equal(stepFor(chat.state, "highpriestess").targetMode, "one-any");
  assert.equal(stepFor(chat.state, "amnesiac").targetMode, "none");
  assert.equal(stepFor(chat.state, "lleech").targetMode, "one-any");
  assert.equal(
    chat.state.night.queue.some((step) => step.roleId === "goblin"),
    false,
    "the Goblin has no night step",
  );

  const comrade = startGameWith(comradeDemonScript(), {
    "1": "noble",
    "2": "nightwatchman",
    "3": "dreamer",
    "4": "spy",
    "5": "marionette",
  });
  assert.equal(stepFor(comrade.state, "noble").targetMode, "po");
  assert.equal(stepFor(comrade.state, "nightwatchman").optional, true);
  assert.equal(stepFor(comrade.state, "lilmonsta").targetMode, "one-any");
  assert.equal(
    Object.values(comrade.state.players).some((player) => player.roleId === "lilmonsta"),
    false,
    "Lil' Monsta is not dealt to a player",
  );
});

test("Lil' Monsta is a token passed by Minions and the holder is the Demon (CAR-LILMONSTA-01)", () => {
  const { state, run } = startGameWith(comradeDemonScript(), {
    "1": "noble",
    "2": "nightwatchman",
    "3": "dreamer",
    "4": "spy",
    "5": "marionette",
  });
  const holderStep = stepFor(state, "lilmonsta");
  assert.equal(holderStep.lilmonstaStep, "holder");
  assert.equal(holderStep.actorId, "4", "a Minion wakes; the Marionette does not");
  assert.equal(lilMonstaHolder(state), null, "no holder before the first choice");
  run("completeNightStep", { key: holderStep.key, targetIds: ["1"] });
  assert.equal(lilMonstaHolder(state)?.id, "1");
  assert.equal(state.players["1"].roleId, "noble", "the holder keeps their own role");
  assert.equal(realTeamOf(state.players["1"]), "good", "a good holder stays good");
  assert.equal(
    registersAsDemon(state, state.players["1"]!),
    true,
    "the holder registers as the Demon",
  );
  assert.equal(isDemonPlayer(state, state.players["1"]), true);
  assert.equal(Boolean(state.winner), false, "a living holder keeps the game running");
  finishNight(state);
  run("endNight");
  assert.equal(Boolean(state.winner), false);
  run("executeByDecision", { playerId: "1" });
  assert.equal(state.winner?.team, "good");
  assert.equal(state.winner?.reason, "demon-dead");
});

test("Lil' Monsta moves each night and the Storyteller chooses the night death (CAR-LILMONSTA-01)", () => {
  const { state, run } = startGameWith(comradeDemonScript(), {
    "1": "noble",
    "2": "nightwatchman",
    "3": "dreamer",
    "4": "spy",
    "5": "marionette",
  });
  const first = stepFor(state, "lilmonsta");
  run("completeNightStep", { key: first.key, targetIds: ["1"] });
  finishNight(state);
  run("endNight");
  run("endDay");
  run("startNight");
  const second = state.night.queue.filter((step) => step.roleId === "lilmonsta");
  assert.equal(second.length, 2, "the holder choice and the optional night death");
  const holderStep = second.find((step) => step.lilmonstaStep === "holder")!;
  const deathStep = second.find((step) => step.lilmonstaStep === "death")!;
  assert.equal(deathStep.optional, true);
  run("completeNightStep", { key: holderStep.key, targetIds: ["2"] });
  assert.equal(lilMonstaHolder(state)?.id, "2", "the holder moves");
  assert.equal(state.players["1"].used.lilmonstaHolder, undefined);
  run("skipStep", { key: deathStep.key });
  assert.equal(state.deaths.length, 0, "the Storyteller may choose no death");
  finishNight(state);
  run("endNight");
  run("endDay");
  run("startNight");
  const nextHolder = state.night.queue.find(
    (step) => step.roleId === "lilmonsta" && step.lilmonstaStep === "holder",
  )!;
  const nextDeath = state.night.queue.find(
    (step) => step.roleId === "lilmonsta" && step.lilmonstaStep === "death",
  )!;
  run("completeNightStep", { key: nextHolder.key, targetIds: ["2"] });
  run("completeNightStep", { key: nextDeath.key, targetIds: ["3"] });
  assert.equal(state.players["3"].alive, false, "the Storyteller's chosen player dies");
  assert.equal(state.winner, null, "the living holder keeps the game running");
});

test("the first-night Lil' Monsta holder choice cannot be skipped (CAR-LILMONSTA-01)", () => {
  const { state, runtime } = startGameWith(comradeDemonScript(), {
    "1": "noble",
    "2": "nightwatchman",
    "3": "dreamer",
    "4": "spy",
    "5": "marionette",
  });
  const holderStep = stepFor(state, "lilmonsta");
  assert.equal(holderStep.lilmonstaStep, "holder");
  const skipped = applyCommand(
    state,
    {
      id: "lilmonsta-holder-skip",
      type: "skipStep",
      payload: { key: holderStep.key, reason: "host pressed skip" },
      at: AT,
    },
    runtime,
  );
  assert.equal(skipped.status, "rejected", JSON.stringify(skipped));
  assert.equal(skipped.errorCode, "error.80");
  assert.equal(holderStep.skipped, false, "the holder choice stays open");
  assert.equal(lilMonstaHolder(state), null);
  assert.equal(state.winner, null, "the missing holder has not lost the game");
  finishNight(state);
  const ended = applyCommand(
    state,
    { id: "lilmonsta-holder-end-night", type: "endNight", payload: {}, at: AT },
    runtime,
  );
  assert.equal(ended.status, "allowed", JSON.stringify(ended));
  assert.equal(state.winner, null, "an unchosen holder is not a dead Demon");
});

test("a journal recorded before the Lil' Monsta holder-skip fix keeps its old skip", () => {
  const { state, runtime } = startGameWith(comradeDemonScript(), {
    "1": "noble",
    "2": "nightwatchman",
    "3": "dreamer",
    "4": "spy",
    "5": "marionette",
  });
  const holderStep = stepFor(state, "lilmonsta");
  const skipped = applyCommand(
    state,
    {
      id: "legacy-lilmonsta-holder-skip",
      type: "skipStep",
      payload: { key: holderStep.key, reason: "legacy" },
      rulesetVersion: CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION,
      at: AT,
    },
    runtime,
  );
  assert.equal(skipped.status, "allowed", JSON.stringify(skipped));
  finishNight(state);
  const ended = applyCommand(
    state,
    {
      id: "legacy-lilmonsta-end-night",
      type: "endNight",
      payload: {},
      rulesetVersion: CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION,
      at: AT,
    },
    runtime,
  );
  assert.equal(ended.status, "allowed", JSON.stringify(ended));
  assert.equal(state.winner?.team, "good", "the old journal keeps its recorded result");
  assert.equal(state.winner?.reason, "demon-dead");
});

test("Noble requires three distinct players and records them", () => {
  const script: Script = {
    id: "carousel-noble",
    name: "Carousel Noble",
    edition: "carousel",
    source: "file",
    roles: ["noble", "chef", "empath", "goblin", "lleech"],
  };
  const { state, run } = startGameWith(script, {
    "1": "noble",
    "2": "chef",
    "3": "empath",
    "4": "goblin",
    "5": "lleech",
  });
  const step = stepFor(state, "noble");
  const short = applyCommand(
    state,
    {
      id: "noble-short",
      type: "completeNightStep",
      payload: { key: step.key, targetIds: ["2", "3"] },
      at: AT,
    } as Command,
    createRuntime(),
  );
  assert.equal(short.status, "rejected");
  run("completeNightStep", { key: step.key, targetIds: ["2", "3", "4"] });
  assert.deepEqual(stepFor(state, "noble").targetIds, ["2", "3", "4"]);
});

test("Nightwatchman wakes once and then loses the wake", () => {
  const script: Script = {
    id: "carousel-nightwatchman",
    name: "Carousel Nightwatchman",
    edition: "carousel",
    source: "file",
    roles: ["nightwatchman", "noble", "amnesiac", "goblin", "lleech"],
  };
  const { state, run } = startGameWith(script, {
    "1": "nightwatchman",
    "2": "noble",
    "3": "amnesiac",
    "4": "goblin",
    "5": "lleech",
  });
  const first = stepFor(state, "nightwatchman");
  run("completeNightStep", { key: first.key, targetIds: ["2"] });
  assert.equal(state.players["1"].used.nightwatchmanTarget, "2");
  finishNight(state);
  run("endNight");
  run("endDay");
  run("startNight");
  assert.equal(
    state.night.queue.some((step) => step.roleId === "nightwatchman"),
    false,
    "the used Nightwatchman does not wake again",
  );
});

test("Lleech poisons its host, cannot die while the host lives, and dies with the host", () => {
  const script: Script = {
    id: "carousel-lleech",
    name: "Carousel Lleech",
    edition: "carousel",
    source: "file",
    roles: ["lleech", "chef", "empath", "poisoner", "soldier"],
  };
  const { state, run } = startGameWith(script, {
    "1": "lleech",
    "2": "poisoner",
    "3": "chef",
    "4": "empath",
    "5": "soldier",
  });
  const step = stepFor(state, "lleech");
  run("completeNightStep", { key: step.key, targetIds: ["2"] });
  assert.equal(state.players["1"].used.lleechTarget, "2");
  assert.equal(isImpaired(state, "2", { phase: "night", number: 1 }), true, "the host is poisoned");
  assert.equal(kill(state, "1", "ability", { phase: "night", number: 1 }), null);
  assert.equal(state.players["1"].alive, true);
  assert.ok(kill(state, "2", "ability", { phase: "night", number: 1 }));
  assert.equal(state.players["1"].alive, false, "the host's death kills the Lleech");
});

test("Goblin claim followed by that day's execution wins for evil", () => {
  const script: Script = {
    id: "carousel-goblin",
    name: "Carousel Goblin",
    edition: "carousel",
    source: "file",
    roles: ["goblin", "chef", "empath", "soldier", "imp"],
  };
  const { state, run } = startGameWith(script, {
    "1": "goblin",
    "2": "chef",
    "3": "empath",
    "4": "soldier",
    "5": "imp",
  });
  finishNight(state);
  run("endNight");
  run("goblinClaim", { playerId: "1" });
  run("executeByDecision", { playerId: "1" });
  assert.equal(state.winner?.team, "evil");
  assert.equal(state.winner?.reason, "goblin");
});

test("Yaggababble kills the players named on a later night", () => {
  const script: Script = {
    id: "carousel-yaggababble",
    name: "Carousel Yaggababble",
    edition: "carousel",
    source: "file",
    roles: ["yaggababble", "chef", "empath", "poisoner", "soldier"],
  };
  const { state, run } = startGameWith(script, {
    "1": "yaggababble",
    "2": "poisoner",
    "3": "chef",
    "4": "empath",
    "5": "soldier",
  });
  const first = stepFor(state, "yaggababble");
  assert.equal(first.targetMode, "none");
  finishNight(state);
  run("endNight");
  run("endDay");
  run("startNight");
  const second = stepFor(state, "yaggababble");
  assert.equal(second.targetMode, "any");
  run("completeNightStep", { key: second.key, targetIds: ["3", "4"] });
  assert.equal(state.players["3"].alive, false);
  assert.equal(state.players["4"].alive, false);
});

test("Sentinel permits one extra or one fewer Outsider, never two", () => {
  const testBag = (roles: RoleId[], expected: boolean, script: Script = chatastropheScript()) => {
    const count = roles.length;
    const state = createGame(count);
    const runtime = createRuntime();
    let id = 0;
    const run = (
      type: Command["type"],
      payload: Record<string, unknown>,
      rulesetVersion?: string,
    ) =>
      applyCommand(
        state,
        {
          id: "sentinel-" + ++id,
          type,
          payload,
          at: AT,
          ...(rulesetVersion ? { rulesetVersion } : {}),
        } as Command,
        runtime,
      );
    assert.equal(
      run("bagUpdate", {
        patch: {
          script,
          count,
          resetRoster: true,
          roles,
          bluffs: [],
          drunkShownId: roles.includes("drunk") ? "fisherman" : null,
          lunaticShownId: roles.includes("lunatic") ? "lleech" : null,
        },
      }).status,
      "allowed",
    );
    assert.deepEqual(state.script.fabled, script.fabled);
    if (expected) {
      assert.deepEqual(
        bagSummary(state).required,
        bagCounts(roles),
        "read model agrees with legal bag",
      );
      const swapFrom = roles[0]!;
      const swaps = swapCandidates({
        count,
        roles,
        pool: script.roles,
        from: swapFrom,
        sentinel: true,
      });
      assert.ok(swaps.length, "a legal shifted bag allows a same-team swap");
      const swapped = swapBagRole(
        {
          ...state.setup,
          lunaticBluffs: state.setup.lunaticBluffs ?? [],
          evilTwinGoodId: state.setup.evilTwinGoodId ?? null,
          godfatherOutsider: state.setup.godfatherOutsider === -1 ? -1 : 1,
          balloonistOutsider: state.setup.balloonistOutsider === 1 ? 1 : 0,
          sentinel: true,
        },
        swapFrom,
        swaps[0]!,
        script.roles,
        () => 0.5,
      );
      assert.ok(swapped);
      assert.deepEqual(
        bagCounts(swapped.roles),
        bagCounts(roles),
        "swap preserves effective team counts",
      );
    }
    const assignment = Object.fromEntries(roles.map((role, i) => [String(i + 1), role]));
    const started = run("startGame", { options: { assignment } });
    assert.equal(started.status === "allowed", expected, JSON.stringify(started));
    if (expected) {
      const restored = replay(state.journal);
      assert.equal(restored.ok, true, JSON.stringify(restored));
      assert.deepEqual(canonicalState(restored.state), canonicalState(state));
    }
  };
  testBag(["highpriestess", "amnesiac", "drunk", "goblin", "lleech"], true);
  testBag(["highpriestess", "amnesiac", "fisherman", "goblin", "lleech"], true);
  testBag(["highpriestess", "drunk", "lunatic", "goblin", "lleech"], false);
  testBag(["highpriestess", "amnesiac", "fisherman", "artist", "goblin", "lleech"], true);
  testBag(["highpriestess", "amnesiac", "drunk", "goblin", "cerenovus", "lleech"], false);
  testBag(["noble", "dreamer", "moonchild", "spy", "marionette"], true, comradeDemonScript());
  testBag(["noble", "moonchild", "barber", "spy", "marionette"], false, comradeDemonScript());
  testBag(["noble", "dreamer", "moonchild", "spy", "pukka"], true, comradeDemonScript());
  testBag(["noble", "dreamer", "spy", "marionette", "pukka"], false, comradeDemonScript());
});

test("old bag journal still drops Fabled exactly as before", () => {
  const state = createGame(5);
  const runtime = createRuntime();
  const result = applyCommand(
    state,
    {
      id: "legacy-fabled",
      type: "bagUpdate",
      payload: {
        patch: {
          script: chatastropheScript(),
          count: 5,
          resetRoster: true,
          roles: ["highpriestess", "amnesiac", "fisherman", "goblin", "lleech"],
        },
      },
      at: AT,
      rulesetVersion: LILMONSTA_HOLDER_SKIP_RULESET_VERSION,
    },
    runtime,
  );
  assert.equal(result.status, "allowed");
  assert.equal(state.script.fabled, undefined);
  const restored = replay(state.journal);
  assert.equal(restored.ok, true);
  assert.deepEqual(canonicalState(restored.state), canonicalState(state));
});
