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
import { createGame, livingPlayers } from "../model/state.ts";
import { troubleBrewingScript, sectsAndVioletsScript } from "../model/scripts.ts";
import type { Command, RoleId } from "../model/types.ts";
import { ACQUIRED_WIDOW_RULESET_VERSION } from "./command-versions.ts";

function game(
  assignment: Record<string, RoleId>,
  script = troubleBrewingScript(),
  version?: string,
) {
  const state = createGame(Object.keys(assignment).length),
    runtime = createRuntime();

  let n = 0;

  const attempt = (type: Command["type"], payload: ExternalRecord = {}) => {
    const command: Command = {
      id: "exec-" + ++n,
      type,
      payload,
      at: "2030-01-01T00:00:00Z",
    };

    if (version) command.rulesetVersion = version;

    return applyCommand(state, command, runtime);
  };

  const run = (type: Command["type"], payload: ExternalRecord = {}) => {
    const x = attempt(type, payload);
    assert.equal(x.status, "allowed", JSON.stringify(x));

    return x;
  };

  const refuse = (type: Command["type"], payload: ExternalRecord = {}) => {
    const before = canonicalState(state),
      journal = JSON.stringify(state.journal);

    const x = attempt(type, payload);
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
      script,
      phase: "setup",
      count: Object.keys(assignment).length,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: [],
    },
  });
  run("startGame", { options: { assignment } });

  return { state, run, refuse, replays };
}

const tb = {
  "1": "mayor",
  "2": "chef",
  "3": "monk",
  "4": "poisoner",
  "5": "imp",
};

test("arbitrary night execution cannot be disguised as a madness penalty", () => {
  const g = game(tb);
  g.refuse("executeByDecision", { playerId: "5" });
  g.refuse("executeByDecision", { playerId: "5", options: { cause: "madness" } });
  assert.equal(g.state.players["5"]!.alive, true);
  assert.equal(g.state.winner, null);
  g.replays();
  const old = game(tb, troubleBrewingScript(), ACQUIRED_WIDOW_RULESET_VERSION);
  old.run("executeByDecision", { playerId: "5", options: { cause: "madness" } });
  assert.equal(old.state.winner?.team, "good");
  old.replays();
});

test("a genuine Mutant may still be executed via the verified night madness route (SNV-MUTANT-01)", () => {
  const g = game(
    {
      "1": "clockmaker",
      "2": "oracle",
      "3": "savant",
      "4": "mutant",
      "5": "witch",
      "6": "nodashii",
    },
    sectsAndVioletsScript(),
  );

  g.refuse("executeByDecision", { playerId: "4", options: { cause: "madness" } });
  g.run("madnessPenalty", { playerId: "4", penalty: "execute", reason: "Storyteller decision" });
  assert.equal(g.state.players["4"]!.alive, false);
  assert.equal(g.state.phase, "night");
  assert.equal(g.state.day.execution, null);
  g.replays();
});

test("a verified previous-night Cerenovus assignment can still cause a night execution (SNV-CERENOVUS-01)", () => {
  const g = game(
    { "1": "savant", "2": "clockmaker", "3": "oracle", "4": "cerenovus", "5": "nodashii" },
    sectsAndVioletsScript(),
  );

  for (let guard = 0; guard < 10 && currentStep(g.state); guard++) {
    const step = currentStep(g.state)!;

    if (step.roleId === "cerenovus") {
      g.run("completeNightStep", { key: step.key, targetIds: ["3"], roleId: "savant" });
      g.refuse("madnessPenalty", { playerId: "3", penalty: "execute", reason: "Too soon" });
    } else {
      const info = infoForStep(g.state, step);
      const payload: ExternalRecord = { key: step.key };

      if (info.needsChoice)
        // SAFETY: a night-step option is a plain string or number answer value.
        payload.given = { kind: info.kind, value: info.options?.[0] as ExternalValue };
      g.run("completeNightStep", payload);
    }
  }

  g.run("endNight");
  g.run("madnessPenalty", { playerId: "3", penalty: "none", reason: "Still convincing" });
  g.run("endDay");
  g.refuse("executeByDecision", { playerId: "3", options: { cause: "madness" } });
  g.run("madnessPenalty", { playerId: "3", penalty: "execute", reason: "Stopped convincing" });
  assert.equal(g.state.players["3"]!.alive, false);
  assert.equal(g.state.phase, "night");
  g.replays();
});

function finalDay(version?: string) {
  const g = game(tb, troubleBrewingScript(), version);
  g.run("completeNightStep", { key: currentStep(g.state)!.key, targetIds: ["3"] });
  g.run("completeNightStep", { key: currentStep(g.state)!.key });
  g.run("endNight");
  g.run("executeByDecision", { playerId: "3" });
  g.run("endDay");
  g.run("completeNightStep", { key: currentStep(g.state)!.key, targetIds: ["4"] });
  g.run("completeNightStep", { key: currentStep(g.state)!.key, targetIds: ["2"] });
  g.run("endNight");
  assert.equal(livingPlayers(g.state).length, 3);

  return g;
}

function nominate(g: ReturnType<typeof finalDay>, nominatorId: string, nomineeId: string) {
  g.run("nominate", { nominatorId, nomineeId });

  return g.state.day.activeNominationId!;
}

test("a uniquely qualified nomination must not silently become a Mayor no-execution win (SYS-VOTES-02, SYS-VOTES-04)", () => {
  const g = finalDay();
  g.run("openNominations");
  const id = nominate(g, "1", "4");
  g.refuse("endDay");
  g.run("recordVotes", { nominationId: id, voterIds: ["1", "4"] });
  g.refuse("endDay");
  g.run("execute", { nominationId: id });
  assert.equal(g.state.day.execution?.playerId, "4");
  assert.notEqual(g.state.winner?.reason, "mayor");
  g.replays();
  const old = finalDay(ACQUIRED_WIDOW_RULESET_VERSION);
  old.run("openNominations");
  old.run("recordVotes", { nominationId: nominate(old, "1", "4"), voterIds: ["1", "4"] });
  old.run("endDay");
  assert.equal(old.state.winner?.reason, "mayor");
  old.replays();
});

test("ties, below-threshold ballots, cancelled corrections and physical-table votes remain host-controlled", () => {
  const tie = finalDay();
  tie.run("openNominations");
  tie.run("recordVotes", { nominationId: nominate(tie, "1", "4"), voterIds: ["1", "4"] });
  tie.run("recordVotes", { nominationId: nominate(tie, "5", "1"), voterIds: ["1", "5"] });
  tie.run("endDay");
  assert.equal(tie.state.winner?.reason, "mayor");
  tie.replays();
  const below = finalDay();
  below.run("openNominations");
  below.run("recordVotes", { nominationId: nominate(below, "1", "4"), voterIds: ["1"] });
  below.run("endDay");
  assert.equal(below.state.winner?.reason, "mayor");
  below.replays();
  const corrected = finalDay();
  corrected.run("openNominations");
  const id = nominate(corrected, "1", "4");
  corrected.run("recordVotes", { nominationId: id, voterIds: ["1", "4"] });
  corrected.run("resetVotes", { nominationId: id, reason: "Wrong tally" });
  corrected.run("cancelNomination", { nominationId: id });
  corrected.run("endDay");
  assert.equal(corrected.state.winner?.reason, "mayor");
  corrected.replays();
  const external = finalDay();
  external.run("setVoteCount", { playerId: "4", count: 2 });
  external.run("endDay");
  assert.equal(external.state.winner?.reason, "mayor");
  external.replays();
});
