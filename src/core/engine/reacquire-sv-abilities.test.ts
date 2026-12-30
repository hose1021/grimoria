import assert from "node:assert/strict";
import test from "node:test";
import { createGame } from "../model/state.ts";
import { sectsAndVioletsScript } from "../model/scripts.ts";
import {
  applyCommand,
  canonicalState,
  createRuntime,
  currentStep,
  infoForStep,
  replay,
  jugglerRecordFor,
} from "./index.ts";
import type { Command, RoleId } from "../model/types.ts";
import {
  ACQUIRED_WIDOW_RULESET_VERSION,
  PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION,
  BMR_AUDIT_COMBINED_RULESET_VERSION,
} from "./command-versions.ts";

function game(role: RoleId, version?: string) {
  const assignment = {
    "1": role,
    "2": "sage",
    "3": "savant",
    "4": "flowergirl",
    "5": "barber",
    "6": "pithag",
    "7": "fanggu",
  };

  const state = createGame(7),
    runtime = createRuntime();

  let seq = 0;

  const attempt = (type: Command["type"], payload: ExternalRecord = {}) => {
    const command: Command = {
      type,
      payload,
      id: "fresh-" + ++seq,
      at: "2030-01-01T00:00:00Z",
    };

    if (version) command.rulesetVersion = version;

    return applyCommand(state, command, runtime);
  };

  const run = (type: Command["type"], payload: ExternalRecord = {}) => {
    const r = attempt(type, payload);
    assert.equal(r.status, "allowed", JSON.stringify({ type, payload, r }));
  };

  run("bagUpdate", {
    patch: {
      script: sectsAndVioletsScript(),
      count: 7,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: ["clockmaker", "oracle", "mathematician"],
    },
  });
  run("startGame", { options: { assignment } });

  const finish = (hagRole?: RoleId, spendSeamstress = false) => {
    for (let i = 0; i < 40 && currentStep(state); i++) {
      const s = currentStep(state)!;

      if (s.roleId === "pithag") {
        run("completeNightStep", { key: s.key, targetIds: ["1"], roleId: hagRole ?? "pithag" });
        continue;
      }

      if (s.roleId === "fanggu") {
        run("completeNightStep", { key: s.key, targetIds: ["4"], deathIds: [] });
        continue;
      }

      if (s.roleId === "seamstress" && spendSeamstress) {
        run("completeNightStep", { key: s.key, targetIds: ["2", "3"] });
        continue;
      }

      if (s.optional) {
        run("skipStep", { key: s.key });
        continue;
      }

      const info = infoForStep(state, s);
      const payload: ExternalRecord = { key: s.key };

      if (info.needsChoice) payload.given = { kind: info.kind, value: info.options?.[0] };
      run("completeNightStep", payload);
    }

    assert.equal(currentStep(state), null);
    run("endNight");
  };

  const check = () => {
    const r = replay(state.journal);
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(canonicalState(r.state), canonicalState(state));
  };

  return { state, run, attempt, finish, check };
}

test("Artist reacquired via two legal Pit-Hag changes gets a fresh private question (SNV-ARTIST-01)", () => {
  for (const version of [
    undefined,
    ACQUIRED_WIDOW_RULESET_VERSION,
    PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION,
    BMR_AUDIT_COMBINED_RULESET_VERSION,
  ]) {
    const g = game("artist", version);
    g.finish();
    const question = { playerId: "1", question: "Is it so?", answer: "yes" };
    g.run("artistQuestion", question);
    g.run("executeByDecision", { playerId: "4" });
    g.run("endDay");
    g.finish("philosopher");
    g.run("endDay");
    g.finish("artist");
    assert.equal(g.state.players["1"].roleId, "artist");
    assert.equal(g.attempt("artistQuestion", question).status, version ? "rejected" : "allowed");
    g.check();
  }
});

test("Seamstress reacquired after a true role change has a fresh once-per-game wake (SNV-SEAMSTRESS-01)", () => {
  const g = game("seamstress");
  g.finish(undefined, true);
  assert.equal(g.state.players["1"].used.seamstress, true);
  g.run("executeByDecision", { playerId: "4" });
  g.run("endDay");
  g.finish("philosopher");
  g.run("endDay");
  g.finish("seamstress", true);
  assert.equal(g.state.players["1"].used.seamstress, true);
  assert.ok(
    g.state.night.queue.some((s) => s.roleId === "seamstress" && s.actorId === "1" && s.done),
  );
  g.check();
});

test("Juggler reacquired with new first day retains the recorded earlier guess but may guess again (SNV-JUGGLER-01)", () => {
  for (const version of [
    undefined,
    ACQUIRED_WIDOW_RULESET_VERSION,
    PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION,
    BMR_AUDIT_COMBINED_RULESET_VERSION,
  ]) {
    const g = game("juggler", version);
    g.finish();
    g.run("jugglerGuess", { actorId: "1", guesses: [{ playerId: "2", roleId: "sage" }] });
    const old = JSON.stringify(g.state.jugglers?.["1"]);
    g.run("executeByDecision", { playerId: "4" });
    g.run("endDay");
    g.finish("philosopher");
    g.run("endDay");
    g.finish("juggler");
    assert.equal(JSON.stringify(g.state.jugglers?.["1"]), old);
    assert.equal(jugglerRecordFor(g.state, "1")?.day ?? null, version ? 1 : null);

    const result = g.attempt("jugglerGuess", {
      actorId: "1",
      guesses: [{ playerId: "2", roleId: "sage" }],
    });

    assert.equal(result.status, version ? "rejected" : "allowed");

    if (!version) assert.equal(g.state.jugglers?.["1"].day, 3);
    g.check();
  }
});

test("Juggler's newly acquired first day cannot be postponed (SNV-JUGGLER-01)", () => {
  const g = game("artist");
  g.finish();
  g.run("executeByDecision", { playerId: "4" });
  g.run("endDay");
  g.finish("juggler");
  g.run("endDay");
  g.finish("pithag");
  assert.equal(
    g.attempt("jugglerGuess", {
      actorId: "1",
      guesses: [{ playerId: "2", roleId: "sage" }],
    }).status,
    "rejected",
  );
  g.check();
});
