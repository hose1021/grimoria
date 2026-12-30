import test from "node:test";
import assert from "node:assert/strict";
import { ALL_ROLES, isGoodRole } from "../model/rules.ts";
import { createGame, validateState, exportGame, importGame } from "../model/state.ts";
import { badMoonRisingScript, sectsAndVioletsScript } from "../model/scripts.ts";
import {
  RULESET_VERSION,
  SUPPORTED_RULESET_VERSIONS,
  addTraveller,
  applyCommand,
  replay,
  canonicalState,
  autoSecrets,
  buildNightQueue,
  checkWin,
  completeStep,
  dealGame,
  executeByDecision,
  kill,
  setupErrors,
} from "./index.ts";
import type { GameState } from "../model/types.ts";
import { ANY_STEP_RESURRECTS_RULESET_VERSION } from "./command-versions.ts";

function makeTb(assignment: Record<string, string>): GameState {
  const count = Object.keys(assignment).length;
  const state = createGame(count);

  for (const id of Object.keys(assignment)) state.players[id].name = "P" + id;
  const roles = [...new Set(Object.values(assignment))];
  state.setup.count = count;
  state.setup.roles = roles;
  state.setup.bluffs =
    count >= 7 ? ALL_ROLES.filter((id) => isGoodRole(id) && !roles.includes(id)).slice(0, 3) : [];
  const dealt = dealGame(state, { assignment });
  assert.equal(dealt.ok, true, JSON.stringify(dealt));
  autoSecrets(state);

  return state;
}

function makeEdition(script: "bmr" | "snv", assignment: Record<string, string>): GameState {
  const count = Object.keys(assignment).length;
  const state = createGame(count);
  state.script = script === "bmr" ? badMoonRisingScript() : sectsAndVioletsScript();
  state.scriptId = state.script.id;

  for (const id of Object.keys(assignment)) state.players[id].name = "P" + id;
  const roles = [...new Set(Object.values(assignment))];
  state.setup.count = count;
  state.setup.roles = roles;
  state.setup.bluffs = [];
  const dealt = dealGame(state, { assignment });
  assert.equal(dealt.ok, true, JSON.stringify(dealt));
  autoSecrets(state);

  return state;
}

function toDay(state: GameState): GameState {
  state.phase = "day";
  state.day = {
    number: 1,
    morning: [],
    nominations: [],
    activeNominationId: null,
    execution: null,
    ended: false,
    open: true,
  };

  return state;
}

function send(state: GameState, id: string, type: string, payload: ExternalRecord) {
  return applyCommand(state, { id, type, payload, rulesetVersion: RULESET_VERSION });
}

test("bag stores selected Fabled outside the roster and validates them", () => {
  const state = createGame(8);
  const bad = send(state, "fabled-bad", "bagUpdate", { patch: { fabled: ["imp"] } });
  assert.equal(bad.status, "rejected");
  assert.equal(bad.errorCode, "error.fabled");
  assert.equal(state.setup.fabled, undefined);

  const duplicate = send(state, "fabled-dup", "bagUpdate", {
    patch: { fabled: ["sentinel", "sentinel"] },
  });

  assert.equal(duplicate.status, "rejected");

  const good = applyCommand(state, {
    id: "fabled-good",
    type: "bagUpdate",
    payload: { patch: { fabled: ["sentinel", "revolutionary"] } },
    rulesetVersion: RULESET_VERSION,
  });

  assert.equal(good.status, "allowed", JSON.stringify(good));
  assert.deepEqual(state.setup.fabled, ["sentinel", "revolutionary"]);
  assert.equal(state.order.length, 8);
  assert.deepEqual(validateState(state), []);

  const cleared = applyCommand(state, {
    id: "fabled-clear",
    type: "bagUpdate",
    payload: { patch: { fabled: [] } },
    rulesetVersion: RULESET_VERSION,
  });

  assert.equal(cleared.status, "allowed");
  assert.equal(state.setup.fabled, undefined);
});

test("a selected Sentinel lets the host choose the composition", () => {
  const state = createGame(8);
  state.setup.count = 8;
  state.setup.roles = ["chef", "empath", "monk", "soldier", "mayor", "butler", "saint", "imp"];
  state.setup.bluffs = ["washerwoman", "librarian", "investigator"];
  assert.ok(setupErrors(state).some((problem) => problem.code.startsWith("team-")));

  const selected = applyCommand(state, {
    id: "fabled-sentinel",
    type: "bagUpdate",
    payload: { patch: { fabled: ["sentinel"] } },
    rulesetVersion: RULESET_VERSION,
  });

  assert.equal(selected.status, "allowed", JSON.stringify(selected));
  assert.equal(
    setupErrors(state).some((problem) => problem.code.startsWith("team-")),
    false,
  );
});

test("a Traveller joins mid-game as an extra seat without changing the bag", () => {
  const state = makeTb({ 1: "chef", 2: "empath", 3: "monk", 4: "poisoner", 5: "imp" });
  state.phase = "night";
  state.night.number = 1;
  const beforeRoles = state.setup.roles.slice();

  const joined = send(state, "traveller-1", "addTraveller", {
    roleId: "scapegoat",
    alignment: "evil",
    name: "Guest",
  });

  assert.equal(joined.status, "allowed", JSON.stringify(joined));
  const id = state.order.at(-1)!;
  assert.equal(id, "t1");
  assert.equal(state.order.length, 6);
  assert.equal(state.players[id].roleId, "scapegoat");
  assert.equal(state.players[id].team, "evil");
  assert.equal(state.players[id].seat, 6);
  assert.equal(state.players[id].name, "Guest");
  assert.equal(state.setup.count, 5);
  assert.deepEqual(state.setup.roles, beforeRoles);
  assert.deepEqual(validateState(state), []);

  const replay = send(state, "traveller-1", "addTraveller", {
    roleId: "scapegoat",
    alignment: "evil",
    name: "Guest",
  });

  assert.equal(replay.status, "allowed");
  assert.equal(replay.idempotent, true);
  assert.equal(state.order.length, 6);

  const repeated = send(state, "traveller-2", "addTraveller", {
    roleId: "scapegoat",
    alignment: "good",
  });

  assert.equal(repeated.status, "rejected");
  assert.equal(repeated.errorCode, "error.traveller-role");

  const notTraveler = send(state, "traveller-3", "addTraveller", {
    roleId: "chef",
    alignment: "good",
  });

  assert.equal(notTraveler.status, "rejected");
  assert.equal(notTraveler.errorCode, "error.traveller-role");

  const setup = createGame(5);

  const early = send(setup, "traveller-early", "addTraveller", {
    roleId: "scapegoat",
    alignment: "good",
  });

  assert.equal(early.status, "rejected");
  assert.equal(early.errorCode, "error.traveller-phase");
});

test("exile kills a Traveller in the day without execution and allows repeats", () => {
  const state = makeTb({ 1: "chef", 2: "empath", 3: "monk", 4: "poisoner", 5: "imp" });
  toDay(state);
  assert.equal(
    send(state, "traveller-a", "addTraveller", { roleId: "scapegoat", alignment: "good" }).status,
    "allowed",
  );
  assert.equal(
    send(state, "traveller-b", "addTraveller", { roleId: "beggar", alignment: "evil" }).status,
    "allowed",
  );
  const first = state.order.at(-2)!;
  const second = state.order.at(-1)!;

  const nominated = send(state, "nominate-traveller", "nominate", {
    nominatorId: "1",
    nomineeId: first,
  });

  assert.equal(nominated.status, "rejected");
  assert.equal(nominated.errorCode, "error.traveller-execute");
  const executed = send(state, "execute-traveller", "executeByDecision", { playerId: first });
  assert.equal(executed.status, "rejected");
  assert.equal(executed.errorCode, "error.traveller-execute");

  const one = send(state, "exile-1", "exileTraveller", { playerId: first });
  assert.equal(one.status, "allowed", JSON.stringify(one));
  assert.equal(state.players[first].alive, false);
  assert.equal(state.deaths.at(-1)?.cause, "exile");
  assert.equal(state.day.execution, null);
  assert.equal(state.day.ended, false);
  assert.equal(state.executions.length, 0);

  const two = send(state, "exile-2", "exileTraveller", { playerId: second });
  assert.equal(two.status, "allowed", JSON.stringify(two));
  assert.equal(state.players[second].alive, false);
  assert.equal(state.executions.length, 0);
  assert.equal(state.deaths.filter((death) => death.cause === "exile").length, 2);

  const bad = send(state, "exile-bad", "exileTraveller", { playerId: "1" });
  assert.equal(bad.status, "rejected");
  assert.equal(bad.errorCode, "error.traveller-target");
  const dead = send(state, "exile-dead", "exileTraveller", { playerId: first });
  assert.equal(dead.status, "rejected");
  assert.equal(dead.errorCode, "error.traveller-target");
  assert.deepEqual(validateState(state), []);
});

test("an exile can be survived and does not change the execution state", () => {
  const state = makeTb({ 1: "chef", 2: "empath", 3: "monk", 4: "poisoner", 5: "imp" });
  toDay(state);
  send(state, "traveller-s", "addTraveller", {
    roleId: "deviant",
    alignment: "good",
  });
  const id = state.order.at(-1)!;

  const survived = send(state, "exile-survive", "exileTraveller", {
    playerId: id,
    survives: true,
  });

  assert.equal(survived.status, "allowed");
  assert.equal(state.players[id].alive, true);
  assert.equal(state.day.execution, null);
  assert.equal(state.deaths.length, 0);
});

test("base win counts exclude Travellers while the Mayor count includes them", () => {
  const state = makeTb({ 1: "mayor", 2: "chef", 3: "empath", 4: "poisoner", 5: "imp" });
  toDay(state);
  send(state, "traveller-m", "addTraveller", { roleId: "scapegoat", alignment: "good" });
  state.players["2"].alive = false;
  state.players["3"].alive = false;
  state.players["4"].alive = false;
  // Living: Mayor, Imp and one Traveller. The base two-alive rule counts only
  // the first two; the Mayor rule counts all three players.
  const forMayor = structuredClone(state);
  assert.equal(checkWin(state)?.team, "evil");
  assert.equal(checkWin(state)?.reason, "two-alive");
  assert.equal(checkWin(forMayor, { endOfDay: true })?.team, "good");
  assert.equal(checkWin(forMayor, { endOfDay: true })?.reason, "mayor");
});

test("Scarlet Woman does not count a Traveller toward five alive", () => {
  const state = makeTb({
    1: "chef",
    2: "monk",
    3: "mayor",
    4: "scarletwoman",
    5: "imp",
  });

  toDay(state);
  send(state, "traveller-s", "addTraveller", { roleId: "scapegoat", alignment: "good" });
  kill(state, "1", "test", { phase: "day", number: 1 });
  const result = executeByDecision(state, "5");
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(state.players["4"].roleId, "scarletwoman");
  assert.equal(state.winner?.team, "good");
  assert.equal(state.winner?.reason, "demon-dead");
});

test("the Minstrel does not drunk a Traveller", () => {
  const state = makeEdition("bmr", {
    1: "minstrel",
    2: "chambermaid",
    3: "courtier",
    4: "assassin",
    5: "zombuul",
  });

  toDay(state);
  send(state, "traveller-minstrel", "addTraveller", {
    roleId: "scapegoat",
    alignment: "good",
  });
  const traveller = state.order.at(-1)!;
  const result = executeByDecision(state, "4");
  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(
    state.effects.some((effect) => effect.kind === "drunk" && effect.targetId === traveller),
    false,
  );
  assert.equal(
    state.effects.some((effect) => effect.kind === "drunk" && effect.targetId === "2"),
    true,
  );
});

test("the Dreamer cannot choose a Traveller", () => {
  const state = makeEdition("snv", {
    1: "dreamer",
    2: "clockmaker",
    3: "oracle",
    4: "witch",
    5: "vortox",
  });

  state.phase = "night";
  state.night = { number: 2, queue: [], currentIndex: 0, demonChanged: false };
  const added = addTraveller(state, { roleId: "scapegoat", alignment: "good" });
  assert.equal(added.ok, true, JSON.stringify(added));
  const traveller = state.order.at(-1)!;
  state.night.queue = buildNightQueue(state);
  const step = state.night.queue.find((candidate) => candidate.roleId === "dreamer");
  assert.ok(step, "the Dreamer has a second-night step");
  const result = completeStep(state, step!.key, { targetIds: [traveller] });
  assert.equal(result.ok, false);

  if (!("errorCode" in result)) assert.fail("expected a Traveller rejection");
  assert.equal(result.errorCode, "error.traveller-dreamer");
});

test("a survived or failed exile consumes only that Traveller's attempt for the day (SYS-EXILE-01)", () => {
  const state = makeTb({ 1: "chef", 2: "empath", 3: "monk", 4: "poisoner", 5: "imp" });
  toDay(state);
  send(state, "join-one", "addTraveller", { roleId: "scapegoat", alignment: "good" });
  send(state, "join-two", "addTraveller", { roleId: "beggar", alignment: "evil" });
  const first = state.order.at(-2)!;
  const second = state.order.at(-1)!;
  assert.equal(
    send(state, "failed", "exileTraveller", { playerId: first, failed: true }).status,
    "allowed",
  );
  assert.equal(
    send(state, "survived", "exileTraveller", { playerId: second, survives: true }).status,
    "allowed",
  );

  for (const playerId of [first, second]) {
    const before = structuredClone(state);
    const result = send(state, "again-" + playerId, "exileTraveller", { playerId });
    assert.equal(result.status, "rejected");
    assert.equal(result.errorCode, "error.traveller-exile-repeat");
    assert.deepEqual(state, before);
    assert.equal(state.players[playerId].alive, true);
  }

  assert.equal(state.day.execution, null);
  assert.equal(state.executions.length, 0);
  const imported = importGame(exportGame(state));
  assert.equal(imported.ok, true);

  if (!imported.ok) return;
  const replayed = replay(imported.state.journal!);
  assert.equal(replayed.ok, true);

  if (replayed.ok) assert.deepEqual(canonicalState(replayed.state), canonicalState(state));
  assert.equal(send(state, "end-first-day", "endDay", {}).status, "allowed");

  while (state.night.queue.some((step) => !step.done && !step.skipped)) {
    const step = state.night.queue.find((candidate) => !candidate.done && !candidate.skipped)!;

    // Legacy fixture skip deliberately avoids unrelated mandatory night decisions.
    const skipped = applyCommand(state, {
      id: "skip-" + step.key,
      type: "skipStep",
      payload: { key: step.key, reason: "fixture" },
      rulesetVersion: ANY_STEP_RESURRECTS_RULESET_VERSION,
    });

    assert.equal(skipped.status, "allowed", JSON.stringify(skipped));
  }

  assert.equal(send(state, "end-next-night", "endNight", {}).status, "allowed");
  assert.equal(state.day.number, 2);
  assert.equal(send(state, "tomorrow", "exileTraveller", { playerId: first }).status, "allowed");
  assert.equal(state.players[first].alive, false);
});

test("historical .7 survived exile permits the recorded repeat without changing replay", () => {
  const state = makeTb({ 1: "chef", 2: "empath", 3: "monk", 4: "poisoner", 5: "imp" });
  toDay(state);
  send(state, "join-old", "addTraveller", { roleId: "scapegoat", alignment: "good" });
  const playerId = state.order.at(-1)!;
  const rulesetVersion = "tb-bmr-snv-2026-12-26.7";
  assert.equal(SUPPORTED_RULESET_VERSIONS.has(rulesetVersion), true);
  assert.equal(
    applyCommand(state, {
      id: "legacy-survive",
      type: "exileTraveller",
      payload: { playerId, survives: true },
      rulesetVersion,
    }).status,
    "allowed",
  );
  const copy = structuredClone(state);
  assert.equal(
    applyCommand(copy, {
      id: "legacy-repeat",
      type: "exileTraveller",
      payload: { playerId },
      rulesetVersion,
    }).status,
    "allowed",
  );
  assert.equal(copy.players[playerId].alive, false);
  assert.equal(send(state, "current-repeat", "exileTraveller", { playerId }).status, "rejected");

  for (const saved of [state, copy]) {
    const exported = exportGame(saved);
    const imported = importGame(exported);
    assert.equal(imported.ok, true);

    if (!imported.ok) continue;
    const played = replay(imported.state.journal!);
    assert.equal(played.ok, true);

    if (played.ok) assert.deepEqual(canonicalState(played.state), canonicalState(saved));
  }
});
