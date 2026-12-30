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
} from "./index.ts";
import type { Command, RoleId } from "../model/types.ts";
import { ACQUIRED_WIDOW_RULESET_VERSION } from "./command-versions.ts";
import { stepProjection } from "../../application/read-models/table.ts";

function game(oldRole: RoleId = "fanggu", version?: string) {
  const assignment: Record<string, RoleId> =
    oldRole === "fanggu"
      ? {
          "1": "sage",
          "2": "artist",
          "3": "savant",
          "4": "flowergirl",
          "5": "barber",
          "6": "pithag",
          "7": oldRole,
        }
      : {
          "1": "sage",
          "2": "artist",
          "3": "savant",
          "4": "flowergirl",
          "5": "juggler",
          "6": "pithag",
          "7": oldRole,
        };

  const state = createGame(7),
    runtime = createRuntime();

  let seq = 0;

  const attempt = (type: Command["type"], payload: ExternalRecord = {}) => {
    const command: Command = {
      id: "pithag-night-" + ++seq,
      type,
      payload,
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

  for (let i = 0; i < 30 && currentStep(state); i++) {
    const s = currentStep(state)!;

    if (s.optional) {
      run("skipStep", { key: s.key });
      continue;
    }

    const targetIds = s.roleId === "dreamer" ? ["6"] : [];
    const info = infoForStep(state, s, { targetIds });
    const given = info.needsChoice ? { kind: info.kind, value: info.options?.[0] } : undefined;
    const payload: ExternalRecord = { key: s.key, targetIds };

    if (given) payload.given = given;
    run("completeNightStep", payload);
  }

  run("endNight");
  run("endDay");
  const hag = state.night.queue.find((s) => s.roleId === "pithag")!;

  const create = (roleId: RoleId = "nodashii") =>
    run("completeNightStep", { key: hag.key, targetIds: ["3"], roleId });

  const old = () => state.night.queue.find((s) => s.actorId === "7" && s.roleId === oldRole)!;
  const fresh = () => state.night.queue.find((s) => s.actorId === "3" && s.roleId === "nodashii")!;

  const check = () => {
    const r = replay(state.journal);
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(canonicalState(r.state), canonicalState(state));
  };

  return { state, run, attempt, create, old, fresh, check };
}

test("ordinary Pit-Hag Demon creation makes both Demon outcomes arbitrary but retains existing wake (SNV-PITHAG-01)", () => {
  const g = game();
  g.create();

  const old = g.old(),
    fresh = g.fresh();

  assert.equal(old.arbitraryDeaths, true);
  assert.equal(old.optional, false);
  assert.equal(fresh.arbitraryDeaths, true);
  assert.equal(fresh.optional, true);
  const projection = stepProjection(g.state, old, { targetIds: ["1"] });
  assert.equal(projection.minDeaths, 0);
  assert.equal(projection.deathChoices, null);
  g.run("completeNightStep", { key: old.key, targetIds: ["1"], deathIds: [] });
  g.run("completeNightStep", { key: fresh.key, targetIds: ["2"], deathIds: [] });
  assert.equal(g.state.deaths.length, 0);
  g.check();
});

test("original Demon coincident marked death requires explicit source and only its attack wakes Sage (SNV-SAGE-01)", () => {
  for (const source of ["attack", "discretion"] as const) {
    const g = game();
    g.create();
    const payload = { key: g.old().key, targetIds: ["1"], deathIds: ["1"] };

    const before = canonicalState(g.state),
      journal = JSON.stringify(g.state.journal);

    assert.equal(g.attempt("completeNightStep", payload).status, "requires-storyteller-choice");
    assert.deepEqual(canonicalState(g.state), before);
    assert.equal(JSON.stringify(g.state.journal), journal);
    g.run("completeNightStep", { ...payload, targetDeath: { playerId: "1", source } });
    const death = g.state.deaths.find((d) => d.playerId === "1");
    assert.deepEqual(
      [death?.demon, death?.ability, death?.attackerId],
      source === "attack" ? [true, "fanggu", "7"] : [false, "pithag", "6"],
    );
    assert.equal(
      g.state.night.queue.some((s) => s.roleId === "sage" && s.actorId === "1"),
      source === "attack",
    );
    g.check();
  }
});

test("original Demon may mark a different victim as a Pit-Hag death while the attack target survives", () => {
  const g = game();
  g.create();
  g.run("completeNightStep", { key: g.old().key, targetIds: ["1"], deathIds: ["2"] });
  assert.equal(g.state.players["1"].alive, true);
  const death = g.state.deaths.find((d) => d.playerId === "2");
  assert.deepEqual([death?.demon, death?.ability, death?.attackerId], [false, "pithag", "6"]);
  g.check();
});

test("Pit-Hag no-effect cannot enable arbitrary original Demon outcomes", () => {
  const g = game();
  g.create("fanggu");
  assert.notEqual(g.old().arbitraryDeaths, true);
  assert.equal(
    g.attempt("completeNightStep", { key: g.old().key, targetIds: ["1"], deathIds: [] }).status,
    "rejected",
  );
  g.run("completeNightStep", { key: g.old().key, targetIds: ["1"], deathIds: ["1"] });
  g.check();
});

test("published earlier Pit-Hag journals preserve the original mandatory Demon death", () => {
  const g = game("fanggu", ACQUIRED_WIDOW_RULESET_VERSION);
  g.create();
  assert.notEqual(g.old().arbitraryDeaths, true);
  assert.equal(
    g.attempt("completeNightStep", { key: g.old().key, targetIds: ["1"], deathIds: [] }).status,
    "rejected",
  );
  g.run("completeNightStep", { key: g.old().key, targetIds: ["1"], deathIds: ["1"] });
  assert.equal(g.state.deaths[0]?.demon, true);
  g.check();
});

test("Vigormortis only retains and poisons its actual attacked Minion, not Pit-Hag discretionary deaths (SNV-VIGORMORTIS-05)", () => {
  for (const source of ["attack", "discretion"] as const) {
    const g = game("vigormortis");
    g.create();

    const payload: ExternalRecord = {
      key: g.old().key,
      targetIds: ["6"],
      deathIds: ["6"],
      targetDeath: { playerId: "6", source },
    };

    if (source === "attack") payload.poisonId = "5";
    g.run("completeNightStep", payload);
    const death = g.state.deaths.find((d) => d.playerId === "6");
    assert.equal(death?.demon, source === "attack");
    assert.equal(
      g.state.effects.some(
        (e) => e.vigormortis === true && e.sourceId === "6" && e.targetId === "5",
      ),
      source === "attack",
    );
    g.check();
  }
});
