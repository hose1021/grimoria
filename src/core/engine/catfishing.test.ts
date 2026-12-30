import assert from "node:assert/strict";
import test from "node:test";

import {
  applyCommand,
  canonicalState,
  replay,
  createRuntime,
  infoForStep,
  isImpaired,
  kill,
  reconcileVigormortisPoison,
} from "./index.ts";
import { minionRetainsAbility } from "../roles/retention.ts";
import type { Runtime } from "./runtime.ts";
import { nightOrderRank } from "../model/night-order.ts";
import { scriptCompatibility, scriptRunsAutomatically } from "../model/script-definition.ts";
import {
  CATFISHING_ROLES,
  CATFISHING_TRAVELLERS,
  catfishingScript,
  sectsAndVioletsScript,
  parseScript,
} from "../model/scripts.ts";
import {
  createGame,
  hasTrueAbility,
  publicGameView,
  exportGame,
  importGame,
} from "../model/state.ts";
import type {
  Command,
  CommandResult,
  GameState,
  NightStep,
  Role,
  RoleId,
  Script,
} from "../model/types.ts";

const AT = "2030-01-01T00:00:00.000Z";

function startGameWith(
  script: Script,
  assignment: Record<string, RoleId>,
  version?: string,
): {
  state: GameState;
  run: (type: Command["type"], payload?: Record<string, unknown>) => void;
  attempt: (type: Command["type"], payload?: Record<string, unknown>) => CommandResult;
  runtime: Runtime;
} {
  const state = createGame(Object.keys(assignment).length);
  const runtime = createRuntime();
  let sent = 0;
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const result = applyCommand(
      state,
      {
        id: "catfishing-" + ++sent,
        type,
        payload,
        at: AT,
        ...(version ? { rulesetVersion: version } : {}),
      } as Command,
      runtime,
    );
    assert.equal(result.status, "allowed", type + ": " + JSON.stringify(result));
  };
  const attempt = (type: Command["type"], payload: Record<string, unknown> = {}) =>
    applyCommand(
      state,
      {
        id: "catfishing-" + ++sent,
        type,
        payload,
        at: AT,
        ...(version ? { rulesetVersion: version } : {}),
      } as Command,
      runtime,
    );
  run("bagUpdate", {
    patch: {
      script,
      count: Object.keys(assignment).length,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: Object.keys(assignment).length > 6 ? ["chef", "gambler", "grandmother"] : [],
    },
  });
  run("startGame", { options: { assignment } });
  return { state, run, attempt, runtime };
}

function customScript(id: string, roles: readonly RoleId[]): Script {
  return {
    id,
    name: id,
    edition: "custom",
    source: "file",
    roles: [...roles],
  };
}

function stepFor(state: GameState, roleId: string): NightStep {
  const step = state.night.queue.find((candidate) => candidate.roleId === roleId);
  assert.ok(step, roleId + " has no step");
  return step;
}

function finishNight(state: GameState) {
  for (const step of state.night.queue) if (!step.done) step.skipped = true;
}

function startCannibalGame() {
  const assignment: Record<string, RoleId> = {
    "1": "cannibal",
    "2": "fortuneteller",
    "3": "chef",
    "4": "poisoner",
    "5": "imp",
  };
  return startGameWith(customScript("catfishing-cannibal", Object.values(assignment)), assignment);
}

function startAmnesiacGame() {
  const assignment: Record<string, RoleId> = {
    "1": "amnesiac",
    "2": "chef",
    "3": "empath",
    "4": "poisoner",
    "5": "imp",
  };
  return startGameWith(customScript("catfishing-amnesiac", Object.values(assignment)), assignment);
}

function startWidowGame() {
  const assignment: Record<string, RoleId> = {
    "1": "widow",
    "2": "chef",
    "3": "empath",
    "4": "soldier",
    "5": "imp",
  };
  return startGameWith(customScript("catfishing-widow", Object.values(assignment)), assignment);
}

test("the Cannibal gains the executed good ability and wakes with it (CAR-CANNIBAL-01)", () => {
  const { state, run } = startCannibalGame();
  finishNight(state);
  run("endNight");
  run("executeByDecision", { playerId: "2" });
  assert.equal(state.players["1"].used.cannibalAbility, "fortuneteller");
  assert.equal(state.players["1"].used.cannibalLastRole, "fortuneteller");
  run("endDay");
  assert.equal(state.phase, "night");
  const gained = stepFor(state, "fortuneteller");
  assert.equal(gained.actorId, "1");
  assert.equal(state.players["1"].alive, true);
});

test("an evil execution poisons the Cannibal until a good player is executed (CAR-CANNIBAL-02)", () => {
  const { state } = startCannibalGame();
  kill(state, "4", "execution", { phase: "day", number: 1 });
  assert.equal(state.players["1"].used.cannibalAbility, undefined);
  assert.equal(state.players["1"].used.cannibalLastRole, "poisoner");
  assert.equal(isImpaired(state, "1", { phase: "day", number: 1 }), true);
  const poison = state.effects.find((effect) => effect.cannibal === true);
  assert.ok(poison);
  assert.equal(poison.kind, "poison");
  assert.equal(poison.permanent, true);
  kill(state, "2", "execution", { phase: "day", number: 1 });
  assert.equal(state.players["1"].used.cannibalAbility, "fortuneteller");
  assert.equal(isImpaired(state, "1", { phase: "day", number: 1 }), false);
  assert.equal(poison.active, false);
});

test("the Cannibal's gained ability stays private and the host resolves edge cases (CAR-CANNIBAL-03)", () => {
  const { state } = startCannibalGame();
  kill(state, "2", "execution", { phase: "day", number: 1 });
  const publicView = JSON.stringify(publicGameView(state));
  assert.equal(publicView.includes("fortuneteller"), false);
  assert.equal(publicView.includes("Каннибал"), false);
  assert.ok(state.log.some((entry) => entry.secret && entry.title.includes("Каннибал")));

  const sweetheartAssignment: Record<string, RoleId> = {
    "1": "cannibal",
    "2": "sweetheart",
    "3": "chef",
    "4": "empath",
    "5": "poisoner",
    "6": "imp",
  };
  const sweet = startGameWith(
    customScript("catfishing-cannibal-sweetheart", Object.values(sweetheartAssignment)),
    sweetheartAssignment,
  );
  kill(sweet.state, "2", "execution", { phase: "day", number: 1 });
  assert.equal(sweet.state.players["1"].used.cannibalAbility, "sweetheart");
  kill(sweet.state, "1", "execution", { phase: "day", number: 1 });
  assert.equal(sweet.state.players["1"].alive, false);
  assert.equal(hasTrueAbility(sweet.state.players["1"], "sweetheart"), true);
});

test("the Cannibal learns when they gain the Butler ability (JINX-CANNIBAL-01)", () => {
  const assignment: Record<string, RoleId> = {
    "1": "cannibal",
    "2": "butler",
    "3": "chef",
    "4": "empath",
    "5": "poisoner",
    "6": "imp",
  };
  const { state } = startGameWith(
    customScript("catfishing-cannibal-butler", Object.values(assignment)),
    assignment,
  );
  kill(state, "2", "execution", { phase: "day", number: 1 });
  assert.equal(state.players["1"].used.cannibalAbility, "butler");
  assert.ok(
    state.log.some((entry) => entry.secret && entry.title === "Джинкс: Каннибал и Дворецкий"),
  );
});

test("the Amnesiac records one private guess and accuracy per day (CAR-AMNESIAC-01)", () => {
  const { state, run, attempt } = startAmnesiacGame();
  const step = stepFor(state, "amnesiac");
  assert.equal(step.order, nightOrderRank("amnesiac", 1));
  finishNight(state);
  run("endNight");

  run("amnesiacGuess", {
    playerId: "1",
    guess: "I learn if either is a Minion",
    accuracy: "hot",
  });
  assert.equal(state.players["1"].used.amnesiacDay, 1);
  assert.equal(state.players["1"].used.amnesiacGuess, "I learn if either is a Minion");
  assert.equal(state.players["1"].used.amnesiacAccuracy, "hot");
  assert.ok(state.log.some((entry) => entry.secret && entry.title.includes("Амнезиак")));

  const before = structuredClone(state.players["1"].used);
  const second = attempt("amnesiacGuess", {
    playerId: "1",
    guess: "I learn who is a Minion",
    accuracy: "cold",
  });
  assert.equal(second.status, "rejected");
  assert.equal(second.errorCode, "error.89");
  assert.deepEqual(state.players["1"].used, before);

  const fresh = startAmnesiacGame();
  finishNight(fresh.state);
  fresh.run("endNight");
  const blank = fresh.attempt("amnesiacGuess", {
    playerId: "1",
    guess: "   ",
    accuracy: "cold",
  });
  assert.equal(blank.status, "rejected");
  assert.equal(blank.errorCode, "error.90");
  assert.equal(fresh.state.players["1"].used.amnesiacGuess, undefined);
  const badAccuracy = fresh.attempt("amnesiacGuess", {
    playerId: "1",
    guess: "I learn who is a Minion",
    accuracy: "wrong",
  });
  assert.equal(badAccuracy.status, "rejected");
  assert.equal(badAccuracy.errorCode, "error.91");

  run("endDay");
  finishNight(state);
  run("endNight");
  assert.equal(state.day.number, 2);
  run("amnesiacGuess", {
    playerId: "1",
    guess: "I learn if either is a Minion",
    accuracy: "warm",
  });
  assert.equal(state.players["1"].used.amnesiacDay, 2);
  assert.equal(state.players["1"].used.amnesiacAccuracy, "warm");
});

test("the Widow poisons one player until she dies or is impaired (CAR-WIDOW-01)", () => {
  const { state, run } = startWidowGame();
  const step = stepFor(state, "widow");
  assert.equal(step.order, nightOrderRank("widow", 1));
  assert.equal(step.targetMode, "one-any");
  assert.equal(step.infoKind, "grimoire");
  assert.deepEqual(infoForStep(state, step), { kind: "grimoire" });
  run("completeNightStep", { key: step.key, targetIds: ["2"], knowId: "3" });
  const poison = state.effects.find((effect) => effect.widow === true);
  assert.ok(poison);
  assert.equal(poison.kind, "poison");
  assert.equal(poison.sourceId, "1");
  assert.equal(poison.targetId, "2");
  assert.equal(isImpaired(state, "2", { phase: "night", number: 1 }), true);

  kill(state, "1", "execution", { phase: "day", number: 1 });
  assert.equal(isImpaired(state, "2", { phase: "day", number: 1 }), false);

  const second = startWidowGame();
  const secondStep = stepFor(second.state, "widow");
  second.run("completeNightStep", { key: secondStep.key, targetIds: ["2"], knowId: "3" });
  assert.equal(isImpaired(second.state, "2", { phase: "night", number: 1 }), true);
  second.state.effects.push({
    id: "widow-test-drunk",
    kind: "drunk",
    sourceId: "4",
    targetId: "1",
    start: { phase: "night", number: 1 },
    active: true,
  });
  assert.equal(isImpaired(second.state, "2", { phase: "night", number: 1 }), false);
  const drunk = second.state.effects.find((effect) => effect.id === "widow-test-drunk");
  assert.ok(drunk);
  drunk.active = false;
  assert.equal(isImpaired(second.state, "2", { phase: "night", number: 1 }), true);
});

test("the Widow records one good player who learns a Widow is in play (CAR-WIDOW-02)", () => {
  const { state, run, attempt } = startWidowGame();
  const step = stepFor(state, "widow");
  const missing = attempt("completeNightStep", { key: step.key, targetIds: ["2"] });
  assert.equal(missing.status, "rejected");
  assert.equal(missing.errorCode, "error.88");
  const nonGood = attempt("completeNightStep", {
    key: step.key,
    targetIds: ["2"],
    knowId: "5",
  });
  assert.equal(nonGood.status, "rejected");
  assert.equal(nonGood.errorCode, "error.88");

  run("completeNightStep", { key: step.key, targetIds: ["2"], knowId: "3" });
  const done = state.night.queue.find((candidate) => candidate.key === step.key);
  assert.ok(done);
  assert.equal(done.done, true);
  assert.equal(done.result?.knowId, "3");
  assert.equal(done.noteKey, "note.carousel.widow");
  assert.ok(state.log.some((entry) => entry.secret && entry.title.includes("Вдова")));

  const impaired = startWidowGame();
  const impairedStep = stepFor(impaired.state, "widow");
  impaired.state.effects.push({
    id: "widow-impaired",
    kind: "drunk",
    sourceId: "4",
    targetId: "1",
    start: { phase: "night", number: 1 },
    active: true,
  });
  impaired.run("completeNightStep", { key: impairedStep.key, targetIds: ["2"] });
  const impairedDone = impaired.state.night.queue.find(
    (candidate) => candidate.key === impairedStep.key,
  );
  assert.ok(impairedDone);
  assert.equal(impairedDone.noteKey, "note.carousel.widowFailed");
  assert.equal(
    impaired.state.effects.some((effect) => effect.widow === true),
    false,
  );
});

test("the Catfishing bundle exposes its roles and Travellers and imports the archive script", () => {
  const script = catfishingScript();
  assert.equal(script.name, "Catfishing");
  assert.equal(script.author, "Emily");
  assert.deepEqual(script.roles, CATFISHING_ROLES);
  assert.deepEqual(script.travellers, CATFISHING_TRAVELLERS);
  assert.equal(scriptCompatibility(script).level, "requires-storyteller-choice");
  assert.equal(scriptRunsAutomatically(script), true);

  const archive = JSON.stringify([
    { id: "_meta", author: "Emily", name: "Catfishing" },
    ...CATFISHING_ROLES,
    ...CATFISHING_TRAVELLERS,
  ]);
  const catalog: Role[] = CATFISHING_TRAVELLERS.map((id) => ({
    id,
    name: id,
    team: "traveller",
    edition: "traveller",
  }));
  const parsed = parseScript(archive, catalog);
  assert.equal(parsed.ok, true);
  if (parsed.ok) {
    assert.equal(parsed.script.name, "Catfishing");
    assert.equal(parsed.script.author, "Emily");
    assert.deepEqual(parsed.script.roles, CATFISHING_ROLES);
    assert.deepEqual(parsed.script.travellers, CATFISHING_TRAVELLERS);
    assert.equal(parsed.script.manualOnly, undefined);
  }
});

test("the Widow self-poisons without revealing her presence (CAR-WIDOW-02)", () => {
  const { state, run } = startWidowGame();
  const step = stepFor(state, "widow");
  run("completeNightStep", { key: step.key, targetIds: ["1"], knowId: "3" });
  const done = stepFor(state, "widow");
  assert.equal(done.result?.knowId, null);
  assert.equal(done.noteKey, "note.carousel.widowSelf");
  assert.equal(isImpaired(state, "1"), true);
});

test("the old Widow self-poison record retains its previously recorded recipient", () => {
  const { state, runtime } = startWidowGame();
  const step = stepFor(state, "widow");
  const result = applyCommand(
    state,
    {
      id: "legacy-widow",
      type: "completeNightStep",
      payload: { key: step.key, targetIds: ["1"], knowId: "3" },
      rulesetVersion: "tb-bmr-snv-2026-12-25",
      at: AT,
    },
    runtime,
  );
  assert.equal(result.status, "allowed");
  assert.equal(stepFor(state, "widow").result?.knowId, "3");
  assert.equal(stepFor(state, "widow").noteKey, "note.carousel.widow");
});

function changedCannibalExecutee(target: string, roleId: RoleId) {
  const assignment: Record<string, RoleId> = {
    1: "cannibal",
    2: "dreamer",
    3: "savant",
    4: "fortuneteller",
    5: "balloonist",
    6: "amnesiac",
    7: "investigator",
    8: "pithag",
    9: "widow",
    10: "vigormortis",
  };
  const game = startGameWith(catfishingScript(), assignment);
  finishNight(game.state);
  game.run("endNight");
  game.run("endDay");
  const hag = stepFor(game.state, "pithag");
  game.run("completeNightStep", { key: hag.key, targetIds: [target], roleId });
  assert.equal(game.state.players[target]?.roleId, roleId);
  finishNight(game.state);
  game.run("endNight");
  return game;
}

test("the Cannibal checks the executee alignment after Pit-Hag character changes (CAR-CANNIBAL-02)", () => {
  const evil = changedCannibalExecutee("9", "chef");
  assert.equal(evil.state.players["9"].team, "evil");
  evil.run("executeByDecision", { playerId: "9" });
  assert.equal(evil.state.players["1"].used.cannibalAbility, undefined);
  assert.equal(isImpaired(evil.state, "1"), true);

  const good = changedCannibalExecutee("2", "cerenovus");
  assert.equal(good.state.players["2"].team, "good");
  good.run("executeByDecision", { playerId: "2" });
  assert.equal(good.state.players["1"].used.cannibalAbility, "cerenovus");
  assert.equal(isImpaired(good.state, "1"), false);
});

test("a legacy Cannibal execution still follows the recorded role category", () => {
  const game = changedCannibalExecutee("9", "chef");
  const result = applyCommand(
    game.state,
    {
      id: "legacy-cannibal",
      type: "executeByDecision",
      payload: { playerId: "9" },
      rulesetVersion: "tb-bmr-snv-2026-12-25",
      at: AT,
    },
    game.runtime,
  );
  assert.equal(result.status, "allowed");
  assert.equal(game.state.players["1"].used.cannibalAbility, "chef");
  assert.equal(isImpaired(game.state, "1"), false);
});

function widowChangedByPitHag(targetId: string, version?: string) {
  const game = startGameWith(catfishingScript(), {
    1: "cannibal",
    2: "dreamer",
    3: "savant",
    4: "fortuneteller",
    5: "balloonist",
    6: "amnesiac",
    7: "investigator",
    8: "pithag",
    9: "widow",
    10: "vigormortis",
  });
  const { state, run, runtime } = game;
  const widow = stepFor(state, "widow");
  run("completeNightStep", { key: widow.key, targetIds: [targetId], knowId: "3" });
  assert.equal(isImpaired(state, targetId), true);
  finishNight(state);
  run("endNight");
  run("endDay");
  const hag = stepFor(state, "pithag");
  const base = structuredClone(state);
  delete (base as Partial<GameState>).journal;
  state.journal = { base, entries: [] };
  state.applied = {};
  const result = applyCommand(
    state,
    {
      id: "widow-source-loss",
      type: "completeNightStep",
      payload: { key: hag.key, targetIds: ["9"], roleId: "chef" },
      at: AT,
      ...(version ? { rulesetVersion: version } : {}),
    },
    runtime,
  );
  assert.equal(result.status, "allowed", JSON.stringify(result));
  assert.equal(state.players["9"].roleId, "chef");
  const replayed = replay(state.journal);
  assert.equal(replayed.ok, true, JSON.stringify(replayed));
  assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
  return state;
}

test("Pit-Hag removes the former Widow's poison when her character changes (CAR-WIDOW-01)", () => {
  for (const targetId of ["2", "9"]) {
    const state = widowChangedByPitHag(targetId);
    assert.equal(isImpaired(state, targetId), false);
    assert.equal(state.effects.find((effect) => effect.widow)?.active, false);
  }
});

test("an older Widow source-loss command replays its previously active poison", () => {
  const state = widowChangedByPitHag("2", "tb-bmr-snv-2026-12-25");
  assert.equal(isImpaired(state, "2"), true);
  assert.equal(state.effects.find((effect) => effect.widow)?.active, true);
});

test("changing Widow by manual correction never clears independent poison", () => {
  const assignment = { "1": "widow", "2": "chef", "3": "empath", "4": "soldier", "5": "imp" };
  const game = startGameWith(
    customScript("widow-source-correction", [...Object.values(assignment), "mayor"]),
    assignment,
  );
  const { state, run } = game;
  run("completeNightStep", { key: stepFor(state, "widow").key, targetIds: ["2"], knowId: "3" });
  state.effects.push({
    id: "unrelated-source-poison",
    kind: "poison",
    sourceId: "5",
    targetId: "2",
    start: { phase: "night", number: 1 },
    active: true,
  });
  run("manualCorrection", {
    change: { kind: "role", playerId: "1", value: "mayor", reason: "correct role" },
  });
  assert.equal(state.effects.find((effect) => effect.widow)?.active, false);
  assert.equal(
    state.effects.find((effect) => effect.id === "unrelated-source-poison")?.active,
    true,
  );
  assert.equal(isImpaired(state, "2"), true);
  run("manualCorrection", {
    change: { kind: "role", playerId: "1", value: "widow", reason: "new role" },
  });
  assert.equal(
    state.effects.find((effect) => effect.widow)?.active,
    false,
    "former poison never restarts",
  );
});

test("Widow poison ends on ordinary death and cannot resume on resurrection (CAR-WIDOW-01)", () => {
  const game = startGameWith(catfishingScript(), {
    1: "widow",
    2: "cannibal",
    3: "savant",
    4: "amnesiac",
    5: "imp",
  });
  const { state, run } = game;
  for (const step of state.night.queue) {
    run("completeNightStep", {
      key: step.key,
      targetIds: step.roleId === "widow" ? ["3"] : [],
      ...(step.roleId === "widow" ? { knowId: "4" } : {}),
    });
  }
  assert.equal(isImpaired(state, "3"), true);
  run("endNight");
  run("executeByDecision", { playerId: "1" });
  assert.equal(isImpaired(state, "3"), false);
  assert.equal(state.effects.find((effect) => effect.widow)?.active, false);
  run("endDay");
  run("resurrectPlayer", { playerId: "1" });
  assert.equal(state.players["1"].alive, true);
  assert.equal(isImpaired(state, "3"), false, "fresh Widow cannot reactivate old poison");
  const replayed = replay(state.journal);
  assert.equal(replayed.ok, true);
  if (replayed.ok) assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
});

test("current resurrection clears dormant poison left by an old Widow death journal", () => {
  const assignment = { "1": "widow", "2": "chef", "3": "empath", "4": "soldier", "5": "imp" };
  const { state, runtime, run } = startGameWith(
    customScript("widow-death-legacy", Object.values(assignment)),
    assignment,
  );
  run("completeNightStep", { key: stepFor(state, "widow").key, targetIds: ["2"], knowId: "3" });
  finishNight(state);
  run("endNight");
  const death = applyCommand(
    state,
    {
      id: "widow-legacy-death",
      type: "executeByDecision",
      payload: { playerId: "1" },
      at: AT,
      rulesetVersion: "tb-bmr-snv-2026-12-25",
    },
    runtime,
  );
  assert.equal(death.status, "allowed");
  assert.equal(state.effects.find((effect) => effect.widow)?.active, true);
  assert.equal(isImpaired(state, "2"), false);
  run("endDay");
  run("resurrectPlayer", { playerId: "1" });
  assert.equal(isImpaired(state, "2"), false, "live action clears the old dormant effect");
});

test("a Vigormortis-killed Widow keeps her stored ability effect rather than losing it", () => {
  const { state, run } = startGameWith(catfishingScript(), {
    1: "cannibal",
    2: "dreamer",
    3: "savant",
    4: "fortuneteller",
    5: "balloonist",
    6: "amnesiac",
    7: "investigator",
    8: "pithag",
    9: "widow",
    10: "vigormortis",
  });
  run("completeNightStep", {
    key: stepFor(state, "widow").key,
    targetIds: ["2"],
    knowId: "3",
  });
  finishNight(state);
  run("endNight");
  run("endDay");
  run("completeNightStep", {
    key: stepFor(state, "vigormortis").key,
    targetIds: ["9"],
    deathIds: ["9"],
    poisonId: "7",
  });
  assert.equal(state.players["9"].alive, false);
  assert.equal(state.effects.find((effect) => effect.widow)?.active, true);
  assert.equal(state.effects.find((effect) => effect.vigormortis)?.active, true);
});

test("an old Widow death and resurrection keep their original active poison", () => {
  const assignment = { "1": "widow", "2": "chef", "3": "empath", "4": "soldier", "5": "imp" };
  const { state, runtime, run } = startGameWith(
    customScript("widow-death-legacy", Object.values(assignment)),
    assignment,
  );
  run("completeNightStep", { key: stepFor(state, "widow").key, targetIds: ["2"], knowId: "3" });
  finishNight(state);
  run("endNight");
  state.journal = { base: null, entries: [] };
  state.applied = {};
  const legacy = (type: Command["type"], payload: Record<string, unknown>) => {
    const result = applyCommand(
      state,
      {
        id: "widow-legacy-" + type,
        type,
        payload,
        at: AT,
        rulesetVersion: "tb-bmr-snv-2026-12-25",
      },
      runtime,
    );
    assert.equal(result.status, "allowed");
  };
  legacy("executeByDecision", { playerId: "1" });
  assert.equal(isImpaired(state, "2"), false);
  legacy("endDay", {});
  legacy("resurrectPlayer", { playerId: "1" });
  assert.equal(isImpaired(state, "2"), true);
  const replayed = replay(state.journal);
  assert.equal(replayed.ok, true);
  if (replayed.ok) assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
});

test("manual revival of a legacy ordinarily killed Widow does not restore poison (CAR-WIDOW-01)", () => {
  for (const legacyRevival of [false, true]) {
    const { state, run, runtime } = startGameWith(catfishingScript(), {
      1: "widow",
      2: "cannibal",
      3: "savant",
      4: "amnesiac",
      5: "imp",
    });
    for (const step of state.night.queue)
      run("completeNightStep", {
        key: step.key,
        targetIds: step.roleId === "widow" ? ["3"] : [],
        ...(step.roleId === "widow" ? { knowId: "4" } : {}),
      });
    run("endNight");
    const death = applyCommand(
      state,
      {
        id: "legacy-ordinary-death",
        type: "executeByDecision",
        payload: { playerId: "1" },
        at: AT,
        rulesetVersion: "tb-bmr-snv-2026-12-25",
      },
      runtime,
    );
    assert.equal(death.status, "allowed");
    assert.equal(state.effects.find((effect) => effect.widow)?.active, true);
    assert.equal(isImpaired(state, "3"), false);
    const revive = applyCommand(
      state,
      {
        id: "manual-revive",
        type: "manualCorrection",
        payload: {
          change: { kind: "alive", playerId: "1", value: true, reason: "revive prior death" },
        },
        at: AT,
        ...(legacyRevival ? { rulesetVersion: "tb-bmr-snv-2026-12-25" } : {}),
      },
      runtime,
    );
    assert.equal(revive.status, "allowed");
    assert.equal(state.effects.find((effect) => effect.widow)?.active, legacyRevival);
    assert.equal(isImpaired(state, "3"), legacyRevival);
    const result = replay(state.journal);
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(canonicalState(result.state), canonicalState(state));
  }
});

test("a manual revival keeps a genuinely Vigormortis-retained Widow effect stored", () => {
  const { state, run } = startGameWith(catfishingScript(), {
    1: "cannibal",
    2: "dreamer",
    3: "savant",
    4: "fortuneteller",
    5: "balloonist",
    6: "amnesiac",
    7: "investigator",
    8: "pithag",
    9: "widow",
    10: "vigormortis",
  });
  run("completeNightStep", { key: stepFor(state, "widow").key, targetIds: ["2"], knowId: "3" });
  finishNight(state);
  run("endNight");
  run("endDay");
  run("completeNightStep", {
    key: stepFor(state, "vigormortis").key,
    targetIds: ["9"],
    deathIds: ["9"],
    poisonId: "7",
  });
  assert.equal(state.players["9"].alive, false);
  assert.equal(state.effects.find((effect) => effect.widow)?.active, true);
  run("manualCorrection", {
    change: { kind: "alive", playerId: "9", value: true, reason: "restore retained Minion" },
  });
  assert.equal(state.effects.find((effect) => effect.widow)?.active, true);
  assert.equal(state.players["9"].alive, true);
});

test("Widow ability loss preserves real Vigormortis poison on the same target (CAR-WIDOW-01)", () => {
  const { state, run } = startGameWith(catfishingScript(), {
    1: "cannibal",
    2: "dreamer",
    3: "savant",
    4: "fortuneteller",
    5: "balloonist",
    6: "amnesiac",
    7: "investigator",
    8: "pithag",
    9: "widow",
    10: "vigormortis",
  });
  run("completeNightStep", { key: stepFor(state, "widow").key, targetIds: ["7"], knowId: "3" });
  finishNight(state);
  run("endNight");
  run("endDay");
  run("completeNightStep", {
    key: stepFor(state, "vigormortis").key,
    targetIds: ["8"],
    deathIds: ["8"],
    poisonId: "7",
  });
  run("manualCorrection", {
    change: { kind: "role", playerId: "9", value: "chef", reason: "change Widow" },
  });
  assert.equal(state.effects.find((effect) => effect.widow)?.active, false);
  const other = state.effects.find((effect) => effect.vigormortis);
  assert.equal(other?.targetId, "7");
  assert.equal(other?.active, true);
  assert.equal(isImpaired(state, "7"), true);
});

/** A normal five-seat bundled game, without skipping or rewriting any step. */
function acquiredWidowGame(version?: string) {
  const assignment = { 1: "cannibal", 2: "chef", 3: "savant", 4: "pithag", 5: "imp" };
  const state = createGame(5);
  const runtime = createRuntime();
  let serial = 0;
  const attempt = (type: Command["type"], payload: Record<string, unknown> = {}) =>
    applyCommand(
      state,
      {
        type,
        payload,
        id: "acquired-widow-" + ++serial,
        at: AT,
        ...(version ? { rulesetVersion: version } : {}),
      } as Command,
      runtime,
    );
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const result = attempt(type, payload);
    assert.equal(result.status, "allowed", JSON.stringify(result));
  };
  const finish = (roles: Record<string, Record<string, unknown>>) => {
    for (const step of state.night.queue.slice()) {
      if (!step.done && !step.skipped)
        run("completeNightStep", { key: step.key, ...roles[step.roleId ?? ""] });
    }
  };
  run("bagUpdate", {
    patch: {
      script: catfishingScript(),
      count: 5,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: [],
    },
  });
  run("startGame", { options: { assignment } });
  finish({});
  run("endNight");
  run("endDay");
  run("completeNightStep", {
    key: stepFor(state, "pithag").key,
    targetIds: ["2"],
    roleId: "widow",
  });
  return { state, run, attempt, finish };
}

test("a Pit-Hag-created Widow and Cannibal's borrowed Widow resolve their fresh first wake in Catfishing (CAR-WIDOW-01, CAR-WIDOW-02, CAR-CANNIBAL-01)", () => {
  const { state, run, attempt, finish } = acquiredWidowGame();
  const widow = stepFor(state, "widow");
  assert.equal(state.players["2"].team, "good");
  assert.equal(widow.sv, undefined);
  assert.equal(widow.acquiredWidowWake, true);
  const reveal = state.night.queue.find((step) => step.system === "rolechange")!;
  assert.ok(reveal.order! < widow.order! && widow.order! < stepFor(state, "imp").order!);
  run("completeNightStep", { key: reveal.key });
  for (const knowId of [undefined, "2", "4", "5"]) {
    const before = canonicalState(state);
    assert.notEqual(
      attempt("completeNightStep", { key: widow.key, targetIds: ["3"], knowId }).status,
      "allowed",
    );
    assert.deepEqual(canonicalState(state), before);
  }
  run("completeNightStep", { key: widow.key, targetIds: ["3"], knowId: "1" });
  assert.deepEqual(stepFor(state, "widow").result, { knowId: "1" });
  assert.equal(isImpaired(state, "3"), true);
  const effect = state.effects.find((e) => e.widow && e.sourceId === "2")!;
  assert.deepEqual(effect.start, { phase: "night", number: 2 });
  finish({ imp: { targetIds: ["4"] } });
  run("endNight");
  run("executeByDecision", { playerId: "2" });
  assert.equal(state.players["1"].used.cannibalAbility, "widow");
  assert.equal(state.effects.find((e) => e.widow && e.sourceId === "2")!.active, false);
  assert.equal(isImpaired(state, "3"), false);
  run("endDay");
  const borrowed = stepFor(state, "widow");
  assert.equal(borrowed.actorId, "1");
  assert.equal(state.players["1"].roleId, "cannibal");
  assert.equal(borrowed.acquiredWidowWake, true);
  const before = canonicalState(state);
  assert.notEqual(
    attempt("completeNightStep", { key: borrowed.key, targetIds: ["5"], knowId: "1" }).status,
    "allowed",
  );
  assert.deepEqual(canonicalState(state), before);
  run("completeNightStep", { key: borrowed.key, targetIds: ["5"], knowId: "3" });
  assert.equal(isImpaired(state, "5"), true);
  assert.deepEqual(stepFor(state, "widow").result, { knowId: "3" });
  assert.deepEqual(state.effects.find((e) => e.widow && e.sourceId === "1")!.start, {
    phase: "night",
    number: 3,
  });
  finish({ imp: { targetIds: ["1"] } });
  run("endNight");
  run("endDay");
  assert.ok(!state.night.queue.some((step) => step.roleId === "widow"));
  assert.equal(isImpaired(state, "5"), true);
  finish({ imp: { targetIds: ["1"] } });
  run("endNight");
  run("executeByDecision", { playerId: "3" });
  assert.equal(state.effects.find((e) => e.widow && e.sourceId === "1")!.active, false);
  assert.equal(isImpaired(state, "5"), false);
  const restored = replay(state.journal);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(canonicalState(restored.state), canonicalState(state));
});

test("newly gained Widow honors self-poison and impaired ability without a notice (CAR-WIDOW-02)", () => {
  for (const impaired of [false, true]) {
    const { state, run } = acquiredWidowGame();
    const widow = stepFor(state, "widow");
    if (impaired)
      state.effects.push({
        id: "test-independent-poison",
        kind: "poison",
        sourceId: "5",
        targetId: "2",
        start: { phase: "night", number: 2 },
        active: true,
      });
    run("completeNightStep", { key: widow.key, targetIds: [impaired ? "3" : "2"], knowId: "1" });
    if (impaired) {
      assert.equal(
        state.effects.some((e) => e.widow),
        false,
      );
      assert.equal(stepFor(state, "widow").result?.knowId, undefined);
    } else {
      assert.equal(state.effects.find((e) => e.widow)?.targetId, "2");
      assert.equal(stepFor(state, "widow").result?.knowId, null);
    }
  }
});

test("older Catfishing journals keep the old newly gained Widow path and no borrowed wake", () => {
  const { state, run, finish } = acquiredWidowGame("tb-bmr-snv-2026-12-25.21");
  assert.equal(stepFor(state, "widow").sv, true);
  finish({ imp: { targetIds: ["4"] }, widow: { targetIds: ["3"], knowId: "1" } });
  assert.equal(
    state.effects.some((e) => e.widow),
    false,
  );
  run("endNight");
  run("executeByDecision", { playerId: "2" });
  run("endDay");
  assert.equal(state.players["1"].used.cannibalAbility, "widow");
  assert.ok(!state.night.queue.some((step) => step.roleId === "widow"));
  const restored = replay(state.journal);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(canonicalState(restored.state), canonicalState(state));
});

test("a fresh command completes an already pending legacy Catfishing Widow wake natively", () => {
  const { state } = acquiredWidowGame("tb-bmr-snv-2026-12-25.21");
  const widow = stepFor(state, "widow");
  const key = widow.key;
  assert.equal(widow.sv, true);
  const result = applyCommand(state, {
    type: "completeNightStep",
    id: "fresh-legacy-pending-widow",
    at: AT,
    payload: { key, targetIds: ["3"], knowId: "1" },
  });
  assert.equal(result.status, "allowed");
  assert.equal(stepFor(state, "widow").key, key);
  assert.deepEqual(stepFor(state, "widow").result, { knowId: "1" });
  assert.equal(isImpaired(state, "3"), true);
  const restored = replay(state.journal);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(canonicalState(restored.state), canonicalState(state));
});

test("an acquired Widow wake cannot be used after a manual character correction", () => {
  const { state, run, attempt } = acquiredWidowGame();
  const key = stepFor(state, "widow").key;
  run("manualCorrection", {
    change: { kind: "role", playerId: "2", value: "chef", reason: "remove Widow" },
  });
  assert.equal(stepFor(state, "widow").skipped, true);
  const before = canonicalState(state);
  assert.equal(
    attempt("completeNightStep", { key, targetIds: ["3"], knowId: "1" }).status,
    "rejected",
  );
  assert.deepEqual(canonicalState(state), before);
  assert.equal(
    state.effects.some((effect) => effect.widow),
    false,
  );
});

test("manual role correction immediately reconciles neighbour poison in Catfishing and S&V (#1044)", () => {
  for (const catfishing of [true, false]) {
    for (const legacy of [true, false]) {
      const { state, run } = startGameWith(
        catfishing ? catfishingScript() : sectsAndVioletsScript(),
        catfishing
          ? { 1: "cannibal", 2: "savant", 3: "amnesiac", 4: "widow", 5: "vigormortis" }
          : { 1: "artist", 2: "savant", 3: "juggler", 4: "pithag", 5: "vigormortis" },
        legacy ? "tb-bmr-snv-2026-12-30" : undefined,
      );
      if (catfishing)
        run("completeNightStep", {
          key: stepFor(state, "widow").key,
          targetIds: ["1"],
          knowId: "2",
        });
      for (const step of state.night.queue.slice()) {
        if (!step.done && !step.skipped) run("completeNightStep", { key: step.key });
      }
      run("endNight");
      run("endDay");
      run("completeNightStep", {
        key: stepFor(state, "vigormortis").key,
        targetIds: ["4"],
        deathIds: ["4"],
        poisonId: "3",
      });
      assert.equal(isImpaired(state, "3"), true);
      run("manualCorrection", {
        change: { kind: "role", playerId: "5", value: "fanggu", reason: "replace Demon" },
      });
      assert.equal(isImpaired(state, "3"), legacy);
      const result = replay(state.journal);
      assert.equal(result.ok, true);
      if (result.ok) assert.deepEqual(canonicalState(result.state), canonicalState(state));
    }
  }
});

test("a Pit-Hag-created Vigormortis is a new ability and does not regain old kills (#1050)", () => {
  for (const legacy of [true, false]) {
    const { state, run, attempt } = startGameWith(
      catfishingScript(),
      {
        1: "cannibal",
        2: "dreamer",
        3: "savant",
        4: "fortuneteller",
        5: "balloonist",
        6: "amnesiac",
        7: "investigator",
        8: "pithag",
        9: "widow",
        10: "vigormortis",
      },
      legacy ? "tb-bmr-snv-2026-12-30.1" : undefined,
    );
    const skipOrComplete = (step: NightStep) => {
      if (
        attempt("skipStep", { key: step.key, reason: "Storyteller no action" }).status === "allowed"
      )
        return;
      const payloads: Record<string, Record<string, unknown>> = {
        fortuneteller: { targetIds: ["1", "3"] },
        dreamer: { targetIds: ["1"], given: { kind: "role-pair", pair: ["cannibal", "widow"] } },
        balloonist: { given: { kind: "player", value: state.night.number % 2 ? "1" : "8" } },
        investigator: { targetIds: ["8", "9"], roleId: "widow" },
        pithag: { targetIds: ["1"], roleId: "savant" },
      };
      run("completeNightStep", { key: step.key, ...payloads[step.roleId ?? ""] });
    };
    const until = (role?: RoleId): NightStep | null => {
      for (let n = 0; n < 100; n++) {
        const step = state.night.queue.find((s) => !s.done && !s.skipped);
        if (!step) return null;
        if (role && step.roleId === role) return step;
        skipOrComplete(step);
      }
      assert.fail("too many steps");
    };
    const next = () => {
      until();
      run("endNight");
      run("endDay");
    };
    run("completeNightStep", { key: until("widow")!.key, targetIds: ["2"], knowId: "3" });
    next();
    run("completeNightStep", {
      key: until("vigormortis")!.key,
      targetIds: ["9"],
      deathIds: ["9"],
      poisonId: "7",
    });
    assert.equal(isImpaired(state, "7"), true);
    assert.equal(minionRetainsAbility(state, "9"), true);
    next();
    run("completeNightStep", { key: until("pithag")!.key, targetIds: ["10"], roleId: "fanggu" });
    assert.equal(isImpaired(state, "7"), false);
    assert.equal(minionRetainsAbility(state, "9"), false);
    assert.equal(
      state.deaths.find((d) => d.playerId === "9")?.vigormortisRetentionEnded,
      !legacy ? true : undefined,
    );
    next();
    run("completeNightStep", {
      key: until("pithag")!.key,
      targetIds: ["10"],
      roleId: "vigormortis",
    });
    assert.equal(isImpaired(state, "7"), legacy);
    assert.equal(minionRetainsAbility(state, "9"), legacy);
    const result = replay(state.journal);
    assert.equal(result.ok, true);
    if (result.ok) assert.deepEqual(canonicalState(result.state), canonicalState(state));
    if (!legacy) {
      const valid = JSON.parse(exportGame(state));
      assert.equal(importGame(JSON.stringify(valid)).ok, true);
      for (const invalid of [null, false, 1, "true", {}]) {
        const malformed = structuredClone(valid);
        malformed.game.deaths.find(
          (death: { playerId: string }) => death.playerId === "9",
        ).vigormortisRetentionEnded = invalid;
        assert.equal(importGame(JSON.stringify(malformed)).ok, false);
        const current = createGame(7);
        const before = canonicalState(current);
        assert.equal(
          applyCommand(current, {
            id: "bad-end",
            type: "importGame",
            payload: { text: JSON.stringify(malformed) },
            at: AT,
          }).status,
          "rejected",
        );
        assert.deepEqual(canonicalState(current), before);
      }
    }
  }
});

test("temporary Demon impairment can recover but genuine death terminates bound retention (#1050)", () => {
  const { state, run } = startGameWith(catfishingScript(), {
    1: "cannibal",
    2: "savant",
    3: "amnesiac",
    4: "widow",
    5: "vigormortis",
  });
  run("completeNightStep", { key: stepFor(state, "widow").key, targetIds: ["1"], knowId: "2" });
  for (const step of state.night.queue.slice())
    if (!step.done && !step.skipped) run("completeNightStep", { key: step.key });
  run("endNight");
  run("endDay");
  run("completeNightStep", {
    key: stepFor(state, "vigormortis").key,
    targetIds: ["4"],
    deathIds: ["4"],
    poisonId: "3",
  });
  const retained = state.deaths.find((d) => d.playerId === "4")!;
  state.effects.push({
    id: "test-temporary-drunk",
    kind: "drunk",
    sourceId: "2",
    targetId: "5",
    start: { phase: "night", number: 2 },
    active: true,
    permanent: true,
  });
  reconcileVigormortisPoison(state);
  assert.equal(minionRetainsAbility(state, "4"), false);
  assert.equal(isImpaired(state, "3"), false);
  assert.equal(retained.vigormortisRetentionEnded, undefined);
  state.effects.pop();
  reconcileVigormortisPoison(state);
  assert.equal(minionRetainsAbility(state, "4"), true);
  assert.equal(isImpaired(state, "3"), true);
  // Pure death path fixture. Catfishing has no actual resurrection ability.
  kill(state, "5", "ability", { phase: "night", number: 2 });
  assert.equal(retained.vigormortisRetentionEnded, true);
  state.players["5"].alive = true;
  state.players["5"].deadAt = null;
  reconcileVigormortisPoison(state);
  assert.equal(minionRetainsAbility(state, "4"), false);
  assert.equal(isImpaired(state, "3"), false);
});
