import test from "node:test";
import assert from "node:assert/strict";
import { applyCommand, currentStep, createRuntime } from "../../../core/engine/index.ts";
import { troubleBrewingScript, sectsAndVioletsScript } from "../../../core/model/scripts.ts";
import { createGame } from "../../../core/model/state.ts";
import type { Command, GameState, NightStep, RoleId } from "../../../core/model/types.ts";
import { givenLabelKey } from "./helpers.ts";
import { stepContext } from "./step-context.ts";
import type { StepDraftSource } from "./step-context.ts";

function svDemonState(): GameState {
  const game = createGame(8);
  for (const player of Object.values(game.players)) {
    player.claimed = true;
    player.name = "Player " + player.seat;
  }
  const roles = [
    "clockmaker",
    "oracle",
    "towncrier",
    "klutz",
    "flowergirl",
    "savant",
    "cerenovus",
    "vortox",
  ];
  game.setup.count = 8;
  game.setup.roles = roles.slice();
  game.order.forEach((id, index) => {
    game.players[id].roleId = roles[index]!;
    game.players[id].shownRoleId = roles[index]!;
  });
  game.phase = "night";
  game.night.number = 2;
  return game;
}

function svDemonStep(): NightStep {
  return {
    key: "n2-9-vortox-8",
    kind: "role",
    roleId: "vortox",
    sv: true,
    canKill: true,
    bmr: false,
    actorId: "8",
    actorName: "Player 8",
    actorAlive: true,
    actorIds: [],
    order: 9,
    targetMode: "one-any",
    minTargets: 1,
    maxTargets: 1,
    infoKind: "none",
    targetIds: [],
    given: null,
    result: null,
    note: null,
    pending: null,
    done: false,
    skipped: false,
    completedAt: null,
  } as NightStep;
}

function drafts(
  key: string,
  selected: string[],
  deaths: string[] | undefined,
  guess?: RoleId,
): StepDraftSource {
  return {
    registrations: new Map(),
    targets: new Map([[key, selected]]),
    redirects: new Map(),
    givens: new Map(),
    bmrDeaths: new Map(deaths === undefined ? [] : [[key, deaths]]),
    bmrResurrect: new Map(),
    bmrRoles: new Map<string, RoleId>(guess ? [[key, guess]] : []),
    bmrDrunk: new Map(),
    widowKnow: new Map(),
    bmrPoison: new Map(),
    targetDeaths: new Map(),
    alhadikhiaChoices: new Map(),
  };
}

function keyOf(state: GameState, step: NightStep): string {
  return `${state.createdAt}:${state.night.number}:${step.key}`;
}

test("a Pit-Hag-created Demon leaves the death decision to the host (SNV-PITHAG-01)", () => {
  const state = svDemonState();
  state.script = sectsAndVioletsScript();
  state.scriptId = "snv";
  const step: NightStep = {
    ...svDemonStep(),
    roleId: "vigormortis",
    optional: true,
    arbitraryDeaths: true,
  };
  state.players["8"].roleId = "vigormortis";
  const key = keyOf(state, step);
  const choice = (target: string, deaths?: string[]) =>
    stepContext(state, drafts(key, [target], deaths), step);
  assert.deepEqual(choice("5").payload.deathIds, [], "an arbitrary outcome has no default death");
  assert.equal(choice("5").derived.deathChoices, null, "all living players can be marked");
  assert.deepEqual(choice("5", ["7"]).payload.deathIds, ["7"]);
  assert.deepEqual(
    choice("5", ["7"]).poisonChoices,
    [],
    "an extra Minion death does not grant poison",
  );
  const source = drafts(key, ["7"], ["5", "7"]);
  const waiting = stepContext(state, source, step);
  assert.ok(waiting.blockers.includes("source"));
  assert.equal(waiting.payload.targetDeath, undefined);
  assert.deepEqual(waiting.poisonChoices, []);
  source.targetDeaths.set(key, { playerId: "7", source: "discretion" });
  const extra = stepContext(state, source, step);
  assert.deepEqual(extra.poisonChoices, []);
  assert.equal(extra.payload.targetDeath?.source, "discretion");
  assert.equal(extra.blockers.includes("source"), false);
  source.targetDeaths.set(key, { playerId: "7", source: "attack" });
  const both = stepContext(state, source, step);
  source.targets.set(key, ["5"]);
  const changed = stepContext(state, source, step);
  assert.equal(changed.payload.targetDeath, undefined, "a new seat has no old answer");
  assert.ok(changed.blockers.includes("source"));
  assert.deepEqual(both.payload.deathIds, ["5", "7"]);
  assert.ok(both.poisonChoices.length > 0, "an attacked Minion is still the poison source");
  // A foreign role takes this table out of Sects & Violets. An existing
  // optional step still uses the old controls, even with a stale source.
  state.script.roles.push("imp");
  source.targets.set(key, ["7"]);
  source.targetDeaths.set(key, { playerId: "7", source: "discretion" });
  const other = stepContext(state, source, step);
  assert.equal(other.sourceTarget, null);
  assert.equal(other.payload.targetDeath, undefined);
  assert.equal(other.blockers.includes("source"), false);
  assert.deepEqual(other.poisonChoices, both.poisonChoices);
  state.script = { ...sectsAndVioletsScript(), manualOnly: true };
  const manual = stepContext(state, source, step);
  assert.equal(manual.sourceTarget, null);
  assert.equal(manual.payload.targetDeath, undefined);
  assert.equal(manual.blockers.includes("source"), false);
  assert.deepEqual(manual.poisonChoices, both.poisonChoices);
});

test("an Al-Hadikhia step blocks until each of the three choices is recorded (CAR-ALHADIKHIA-02)", () => {
  const state = svDemonState();
  const step: NightStep = {
    ...svDemonStep(),
    key: "n2-1-alhadikhia-1",
    roleId: "alhadikhia",
    sv: false,
    bmr: false,
    targetMode: "po",
    minTargets: 0,
    maxTargets: 3,
    actorId: "1",
  };
  const key = keyOf(state, step);
  const source = drafts(key, ["2", "3", "5"], undefined);
  const pending = stepContext(state, source, step);
  assert.ok(pending.blockers.includes("choices"), "a missing choice blocks the step");
  assert.deepEqual(pending.payload.liveChoices, {});

  source.alhadikhiaChoices.set(key, { "2": true, "3": false });
  assert.ok(stepContext(state, source, step).blockers.includes("choices"));

  source.alhadikhiaChoices.set(key, { "2": true, "3": false, "5": true });
  const ready = stepContext(state, source, step);
  assert.deepEqual(ready.blockers, []);
  assert.deepEqual(ready.payload.liveChoices, { "2": true, "3": false, "5": true });
});

test("a Gambler guess on a Recluse asks the Storyteller before completion", () => {
  const state = svDemonState();
  state.players["1"]!.roleId = "gambler";
  state.players["2"]!.roleId = "recluse";
  const step: NightStep = {
    ...svDemonStep(),
    key: "n2-9-gambler-1",
    roleId: "gambler",
    sv: false,
    bmr: true,
    canKill: false,
    targetMode: "one-any",
    requiresRoleChoice: true,
    actorId: "1",
  };
  const key = keyOf(state, step);
  const context = stepContext(state, drafts(key, ["2"], undefined, "imp"), step);
  assert.equal(context.info.kind, "yes-no");
  assert.equal(context.info.needsChoice, true, "the registration is the host's decision");
  assert.equal(context.given, undefined);
  assert.ok(context.blockers.includes("given"), "the step waits for the answer");
});

test("a death draft from the previous target is dropped after the target changes", () => {
  const state = svDemonState();
  const step = svDemonStep();
  const key = keyOf(state, step);
  const context = stepContext(state, drafts(key, ["3"], ["2"]), step);
  assert.deepEqual(context.payload.deathIds, ["3"], "the new target wins over the stale draft");
});

test("a mandatory Demon death cannot be cleared by an empty stale draft", () => {
  const state = svDemonState();
  const step = svDemonStep();
  const key = keyOf(state, step);
  const context = stepContext(state, drafts(key, ["3"], []), step);
  assert.deepEqual(context.payload.deathIds, ["3"], "the engine would reject an empty night");
});

test("a Bad Moon Rising killing step sends its prefilled death and keeps a cleared draft", () => {
  const state = svDemonState();
  state.players["8"]!.roleId = "shabaloth";
  state.players["8"]!.shownRoleId = "shabaloth";
  const step: NightStep = {
    ...svDemonStep(),
    key: "n2-9-shabaloth-1",
    roleId: "shabaloth",
    sv: false,
    bmr: true,
    canKill: true,
    targetMode: "two",
    minTargets: 2,
    maxTargets: 2,
  };
  const key = keyOf(state, step);
  const open = stepContext(state, drafts(key, ["2", "3"], undefined), step);
  assert.deepEqual(open.payload.deathIds, ["2", "3"], "Open step sends the lawful deaths");
  assert.equal(open.deathsAreDefault, true, "an untouched death list is marked as default");
  const cleared = stepContext(state, drafts(key, ["2", "3"], []), step);
  assert.deepEqual(cleared.payload.deathIds, [], "a cleared draft wins over the prefill");
  assert.equal(cleared.deathsAreDefault, false, "a host-edited death list is not default");
});

test("a protected target keeps an intentionally cleared death draft", () => {
  const state = svDemonState();
  state.effects.push({
    id: "context-protected-3",
    kind: "protected",
    sourceId: "1",
    targetId: "3",
    start: { phase: "night", number: 2 },
    expires: { phase: "night", number: 3 },
    active: true,
  });
  const step = svDemonStep();
  const key = keyOf(state, step);
  const context = stepContext(state, drafts(key, ["3"], []), step);
  assert.deepEqual(context.payload.deathIds, [], "protection makes the empty night legal");
});

test("a mixed Demon targeting the Mayor requires a legal answer and keeps the original attack", () => {
  const state = svDemonState();
  state.players["1"]!.roleId = "mayor";
  state.players["2"]!.alive = false;
  const step = svDemonStep();
  const key = keyOf(state, step);
  const choices = drafts(key, ["1"], []);
  for (const invalid of [null, "1", "unknown"]) {
    choices.redirects.set(key, invalid);
    const pending = stepContext(state, choices, step);
    assert.ok(pending.blockers.includes("redirect"));
    assert.equal(pending.payload.redirectId, null);
  }
  for (const answer of ["none", "2"]) {
    choices.redirects.set(key, answer);
    const ready = stepContext(state, choices, step);
    assert.deepEqual(ready.blockers, []);
    assert.equal(ready.payload.redirectId, answer);
    assert.deepEqual(ready.payload.deathIds, ["1"]);
  }
  choices.targets.set(key, ["3"]);
  assert.equal(stepContext(state, choices, step).payload.redirectId, null);
});

test("a redirected Vigormortis kill requires a legal poison choice for the replacement Minion", () => {
  const state = svDemonState();
  state.players["1"]!.roleId = "mayor";
  state.players["8"]!.roleId = "vigormortis";
  const step = { ...svDemonStep(), roleId: "vigormortis" };
  const key = keyOf(state, step);
  const choices = drafts(key, ["1"], undefined);
  choices.redirects.set(key, "7");
  choices.bmrPoison.set(key, "5");
  const pending = stepContext(state, choices, step);
  assert.deepEqual(pending.poisonChoices.toSorted(), ["1", "6"]);
  assert.ok(pending.blockers.includes("poison"));
  assert.equal(pending.payload.poisonId, null);
  choices.bmrPoison.set(key, "6");
  const ready = stepContext(state, choices, step);
  assert.deepEqual(ready.blockers, []);
  assert.equal(ready.payload.poisonId, "6");
  state.players["7"]!.alive = false;
  const dead = stepContext(state, choices, step);
  assert.deepEqual(dead.poisonChoices, []);
  assert.equal(dead.payload.poisonId, null);
});

function balloonistSheet() {
  const state = createGame(5);
  const roles: RoleId[] = ["balloonist", "chef", "empath", "poisoner", "imp"];
  state.setup.count = 5;
  state.setup.roles = roles.slice();
  state.order.forEach((id, index) => {
    state.players[id].roleId = roles[index]!;
    state.players[id].shownRoleId = roles[index]!;
    state.players[id].claimed = true;
  });
  state.phase = "night";
  state.night.number = 2;
  state.journal = {
    base: null,
    entries: [
      {
        id: "balloonist-night-1",
        type: "completeNightStep",
        payload: { key: "n1-2-balloonist-1", given: { kind: "player", value: "2" } },
        at: new Date(0).toISOString(),
        rulesetVersion: "test",
        fingerprint: "test",
        undoable: true,
      },
    ],
  };
  const step: NightStep = {
    ...svDemonStep(),
    key: "n2-3-balloonist-1",
    roleId: "balloonist",
    actorId: "1",
    actorName: "Player 1",
    infoKind: "player",
    targetMode: "none",
    sv: false,
    bmr: false,
    canKill: false,
  };
  return { state, step };
}

test("the Vortox Balloonist sheet drops a stale Spy answer when its registration changes (CAR-BALLOONIST-01, SNV-VORTOX-02)", () => {
  const { state, step } = balloonistSheet();
  state.players["5"].roleId = "vortox";
  const key = keyOf(state, step);
  const choices = drafts(key, [], undefined);
  const first = stepContext(state, choices, step);
  assert.deepEqual(first.info.options, ["1", "2", "3"]);
  assert.ok(first.blockers.includes("given"));
  state.players["4"].roleId = "spy";
  choices.registrations.set(key, { "4": "townsfolk" });
  choices.givens.set(key, { kind: "player", value: "4" });
  const registered = stepContext(state, choices, step);
  assert.deepEqual(registered.info.options, ["1", "2", "3", "4"]);
  assert.equal(registered.payload.given?.value, "4");
  choices.registrations.clear();
  const stale = stepContext(state, choices, step);
  assert.equal(stale.given, undefined);
  assert.equal(stale.payload.given, null);
  assert.ok(stale.blockers.includes("given"));
});

test("the Balloonist sheet offers only a different character type (CAR-BALLOONIST-01)", () => {
  const { state, step } = balloonistSheet();
  const info = stepContext(state, drafts(keyOf(state, step), [], undefined), step).info;
  assert.equal(info.kind, "player");
  assert.deepEqual(
    info.options?.slice().sort(),
    ["4", "5"],
    "the sheet omits the Townsfolk shown the previous night",
  );
});

test("the Bounty Hunter sheet drops stale player answers when registration changes under Vortox (CAR-BOUNTYHUNTER-01, SNV-VORTOX-02)", () => {
  const state = svDemonState();
  state.players["1"]!.roleId = "bountyhunter";
  state.players["7"]!.roleId = "spy";
  const step: NightStep = {
    ...svDemonStep(),
    roleId: "bountyhunter",
    actorId: "1",
    key: "n2-3-bountyhunter-1",
    minTargets: 0,
    maxTargets: 0,
    infoKind: "player",
    targetMode: "none",
    sv: false,
    canKill: false,
  };
  const key = keyOf(state, step);
  const choices = drafts(key, [], undefined);
  const first = stepContext(state, choices, step);
  assert.deepEqual(
    first.registrationChoices.map((item) => item.player.id),
    ["7"],
  );
  assert.equal(givenLabelKey(first.info), "falseInfo");
  assert.ok(!first.info.options?.includes("7"));
  choices.registrations.set(key, { "7": "good" });
  choices.givens.set(key, { kind: "player", value: "7" });
  const registered = stepContext(state, choices, step);
  assert.ok(registered.info.options?.includes("7"));
  assert.equal(registered.payload.given?.value, "7");
  choices.registrations.clear();
  const stale = stepContext(state, choices, step);
  assert.equal(stale.given, undefined);
  assert.equal(stale.payload.given, null);
  assert.ok(stale.blockers.includes("given"));
});

test("a repaired Empath's stale poisoned draft cannot replace the actual card or payload (#986)", () => {
  const state = createGame(5),
    runtime = createRuntime();
  let count = 0;
  const run = (type: Command["type"], payload: Record<string, unknown>) => {
    const result = applyCommand(
      state,
      { type, payload, id: "draft-" + ++count, at: "2030-01-01T00:00:00Z" } as Command,
      runtime,
    );
    assert.equal(result.status, "allowed", JSON.stringify(result));
  };
  const assignment = { "1": "chef", "2": "empath", "3": "monk", "4": "poisoner", "5": "imp" };
  run("bagUpdate", {
    patch: {
      script: troubleBrewingScript(),
      count: 5,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: [],
    },
  });
  run("startGame", { options: { assignment } });
  run("completeNightStep", { key: currentStep(state)!.key, targetIds: ["2"] });
  run("completeNightStep", { key: currentStep(state)!.key });
  const step = currentStep(state)!;
  assert.equal(step.roleId, "empath");
  const key = keyOf(state, step),
    source = drafts(key, [], undefined);
  const poisoned = stepContext(state, source, step);
  assert.equal(poisoned.info.impaired, true);
  source.givens.set(key, { ...poisoned.info, value: 2, needsChoice: false, answerText: "2" });
  const draft = stepContext(state, source, step);
  assert.equal(draft.given?.value, 2);
  assert.equal(draft.payload.given?.answerText, "2");
  const poison = state.effects.find((e) => e.kind === "poison" && e.targetId === "2")!;
  run("manualCorrection", {
    change: { kind: "effect", effectId: poison.id, value: false, reason: "correct poison" },
  });
  const repaired = stepContext(state, source, currentStep(state)!);
  assert.equal(repaired.info.impaired, false);
  assert.equal(repaired.info.value, 0);
  assert.equal(repaired.given, undefined);
  assert.equal(repaired.payload.given, null);
  assert.deepEqual(repaired.blockers, []);
  run("completeNightStep", repaired.payload);
  assert.equal(state.night.queue.find((s) => s.roleId === "empath")?.given?.value, 0);
});
