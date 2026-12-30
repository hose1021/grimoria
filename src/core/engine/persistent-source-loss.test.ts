import { createGameStore } from "../../application/store/create-game-store.ts";
import type { StorePorts } from "../../application/ports/index.ts";
import assert from "node:assert/strict";
import test from "node:test";
import { createGame, exportGame, importGame } from "../model/state.ts";
import {
  sectsAndVioletsScript,
  badMoonRisingScript,
  comradeDemonScript,
} from "../model/scripts.ts";
import {
  applyCommand,
  canonicalState,
  createRuntime,
  currentStep,
  infoForStep,
  isImpaired,
  replay,
} from "./index.ts";
import type { Command, RoleId } from "../model/types.ts";
import {
  ACQUIRED_WIDOW_RULESET_VERSION,
  PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION,
  BMR_AUDIT_COMBINED_RULESET_VERSION,
} from "./command-versions.ts";

function fixture(
  assignment: Record<string, RoleId>,
  script = sectsAndVioletsScript(),
  initialVersion?: string,
) {
  const state = createGame(Object.keys(assignment).length),
    runtime = createRuntime();

  let seq = 0;
  let version = initialVersion;

  const run = (type: Command["type"], payload: ExternalRecord = {}) => {
    const command: Command = {
      type,
      payload,
      id: "source-" + ++seq,
      at: "2030-01-01T00:00:00Z",
    };

    if (version) command.rulesetVersion = version;
    const r = applyCommand(state, command, runtime);

    assert.equal(r.status, "allowed", JSON.stringify({ type, payload, r }));
  };

  run("bagUpdate", {
    patch: {
      script,
      count: Object.keys(assignment).length,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: Object.keys(assignment).length >= 7 ? ["clockmaker", "oracle", "flowergirl"] : [],
    },
  });

  if (script.id === "comradedemon")
    run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment } });

  const step = (roleId: string) =>
    state.night.queue.find((s) => s.roleId === roleId && !s.done && !s.skipped)!;

  const finish = () => {
    for (let i = 0; i < 30 && currentStep(state); i++) {
      const s = currentStep(state)!;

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

  const fresh = () => {
    version = undefined;
  };

  return { state, run, step, finish, check, fresh };
}

function sweetheart(version?: string, target = "7") {
  const g = fixture(
    {
      "1": "sweetheart",
      "2": "sage",
      "3": "philosopher",
      "4": "artist",
      "5": "savant",
      "6": "pithag",
      "7": "fanggu",
    },
    sectsAndVioletsScript(),
    version,
  );

  g.finish();
  g.run("executeByDecision", { playerId: "1" });
  const death = g.state.deaths.find((d) => d.playerId === "1")!;
  g.run("completeStep", { key: "day-sweetheart:" + death.id, options: { targetIds: [target] } });
  assert.equal(isImpaired(g.state, target), true);
  g.run("endDay");

  return g;
}

test("changing a dead Sweetheart to a different role ends that source's death drunk (SNV-SWEETHEART-01)", () => {
  for (const v of [
    undefined,
    ACQUIRED_WIDOW_RULESET_VERSION,
    PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION,
    BMR_AUDIT_COMBINED_RULESET_VERSION,
  ]) {
    const g = sweetheart(v);
    g.run("skipStep", { key: g.step("philosopher").key });
    g.run("completeNightStep", { key: g.step("pithag").key, targetIds: ["1"], roleId: "barber" });
    assert.equal(g.state.players["1"].roleId, "barber");
    assert.equal(isImpaired(g.state, "7"), Boolean(v));
    g.check();
  }
});

test("dead Sweetheart ongoing drunk suspends under current healthy Philosopher and resumes on recovery (SNV-SWEETHEART-01)", () => {
  for (const v of [
    undefined,
    ACQUIRED_WIDOW_RULESET_VERSION,
    PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION,
    BMR_AUDIT_COMBINED_RULESET_VERSION,
  ]) {
    const g = sweetheart(v);
    g.run("completeNightStep", { key: g.step("philosopher").key, roleId: "sweetheart" });
    assert.equal(isImpaired(g.state, "1"), true);
    assert.equal(isImpaired(g.state, "7"), Boolean(v));
    g.run("completeNightStep", { key: g.step("pithag").key, targetIds: ["2"], roleId: "pithag" });
    g.run("completeNightStep", {
      key: g.step("fanggu").key,
      targetIds: ["3"],
      deathIds: v ? [] : ["3"],
    });
    assert.equal(g.state.players["3"].alive, Boolean(v));
    assert.equal(isImpaired(g.state, "7"), true);
    g.check();
  }
});

test("a new healthy borrow of an older saved Sweetheart suspends only from the new command (SNV-SWEETHEART-01)", () => {
  const g = sweetheart(ACQUIRED_WIDOW_RULESET_VERSION);

  const old = exportGame(g.state),
    oldState = canonicalState(g.state);

  const loaded = importGame(old);
  assert.ok(loaded.ok);
  assert.deepEqual(canonicalState(loaded.state), oldState);
  assert.equal(g.state.effects.find((e) => e.onDeath)?.resumeOnHealthy, undefined);
  g.fresh();
  g.run("completeNightStep", { key: g.step("philosopher").key, roleId: "sweetheart" });
  assert.equal(g.state.effects.find((e) => e.onDeath)?.resumeOnHealthy, true);
  assert.equal(isImpaired(g.state, "7"), false);
  const again = importGame(old);
  assert.ok(again.ok);
  assert.deepEqual(canonicalState(again.state), oldState);
  g.check();
});

test("an actual role correction replacing Pukka cannot reactivate its old poison or delayed death on reacquisition (BMR-PUKKA-05)", () => {
  for (const v of [
    undefined,
    ACQUIRED_WIDOW_RULESET_VERSION,
    PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION,
    BMR_AUDIT_COMBINED_RULESET_VERSION,
  ]) {
    const g = fixture(
      { "1": "tealady", "2": "gossip", "3": "professor", "4": "assassin", "5": "pukka" },
      badMoonRisingScript(),
      v,
    );

    g.run("completeNightStep", { key: g.step("pukka").key, targetIds: ["2"] });
    assert.equal(isImpaired(g.state, "2"), true);
    g.run("manualCorrection", {
      change: { kind: "role", playerId: "5", value: "shabaloth", reason: "Correct role" },
    });
    g.run("manualCorrection", {
      change: { kind: "role", playerId: "5", value: "pukka", reason: "Correct role" },
    });
    assert.equal(isImpaired(g.state, "2"), Boolean(v));
    assert.equal(
      g.state.effects.some((e) => e.kind === "pukka-death" && e.active !== false),
      Boolean(v),
    );
    g.check();
  }
});

test("Comrade Demon Barber swaps Pukka after an actual attack: old source's next poison and pending death end (BMR-PUKKA-05, SNV-BARBER-01)", () => {
  for (const v of [
    undefined,
    ACQUIRED_WIDOW_RULESET_VERSION,
    PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION,
    BMR_AUDIT_COMBINED_RULESET_VERSION,
  ]) {
    const g = fixture(
      { "1": "noble", "2": "fisherman", "3": "barber", "4": "spy", "5": "pukka" },
      comradeDemonScript(),
      v,
    );

    g.run("completeNightStep", { key: g.step("noble").key, targetIds: ["1", "2", "4"] });
    g.run("completeNightStep", { key: g.step("pukka").key, targetIds: ["1"] });
    g.finish();
    g.run("executeByDecision", { playerId: "3" });
    g.run("endDay");
    g.run("completeNightStep", { key: g.step("pukka").key, targetIds: ["2"] });
    assert.equal(g.state.players["1"].alive, false);
    assert.equal(isImpaired(g.state, "2"), true);
    g.run("completeNightStep", { key: g.step("barber").key, targetIds: ["2", "5"] });
    assert.equal(g.state.players["5"].roleId, "fisherman");
    assert.equal(g.state.players["2"].roleId, "pukka");
    assert.equal(isImpaired(g.state, "2"), Boolean(v));
    assert.equal(
      g.state.effects.some(
        (e) => e.sourceId === "5" && e.kind === "pukka-death" && e.active !== false,
      ),
      Boolean(v),
    );
    assert.equal(
      g.state.effects.some((e) => e.sourceId === "5" && e.pukka && e.active !== false),
      Boolean(v),
    );
    g.check();
  }
});

test("a revived Sweetheart loses its old drunk at a genuine Fang Gu jump (SNV-SWEETHEART-01, SNV-FANGGU-01)", () => {
  for (const v of [
    undefined,
    ACQUIRED_WIDOW_RULESET_VERSION,
    PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION,
    BMR_AUDIT_COMBINED_RULESET_VERSION,
  ]) {
    const g = sweetheart(v, "2");
    g.run("manualCorrection", {
      change: { kind: "alive", playerId: "1", value: true, reason: "Correct restoration" },
    });
    assert.equal(isImpaired(g.state, "2"), true);
    g.run("skipStep", { key: g.step("philosopher").key });
    g.run("completeNightStep", { key: g.step("pithag").key, targetIds: ["3"], roleId: "pithag" });
    g.run("completeNightStep", { key: g.step("fanggu").key, targetIds: ["1"], deathIds: ["1"] });
    assert.equal(g.state.players["1"].roleId, "fanggu");
    assert.equal(g.state.players["7"].alive, false);
    assert.equal(isImpaired(g.state, "2"), Boolean(v));
    g.check();
  }
});

test("imported old Sweetheart replays through store undo redo and reload with its source bytes untouched (SNV-SWEETHEART-01)", () => {
  const old = sweetheart(ACQUIRED_WIDOW_RULESET_VERSION);

  const original = exportGame(old.state),
    prior = canonicalState(old.state);

  let raw: string | null = null,
    seq = 0;

  const ports: StorePorts = {
    storage: {
      read: () => (raw === null ? null : JSON.parse(raw)),
      readRaw: () => raw,
      write: (text) => {
        raw = text;
      },
      remove: () => {
        raw = null;
      },
      backup: () => null,
      watch: () => () => {},
    },
    clock: { now: () => new Date("2030-01-01T00:00:00Z") },
    ids: { next: (prefix = "cmd") => prefix + "-" + ++seq },
    random: { seed: () => 321 },
  };

  const store = createGameStore(ports);
  assert.ok(store.importGame(original).ok);
  assert.deepEqual(canonicalState(store.state), prior);
  const before = raw;
  const step = store.state.night.queue.find((s) => s.roleId === "philosopher")!;

  const prepared = store.prepare({
    type: "completeNightStep",
    payload: { key: step.key, roleId: "sweetheart" },
  });

  assert.ok(prepared.ok);
  assert.equal(store.dispatch(prepared.command).status, "allowed");
  const after = canonicalState(store.state);
  assert.equal(store.state.effects.find((e) => e.onDeath)?.resumeOnHealthy, true);
  assert.equal(isImpaired(store.state, "7"), false);
  const reloaded = createGameStore(ports);
  assert.deepEqual(canonicalState(reloaded.state), after);
  assert.ok(reloaded.undo().ok);
  assert.deepEqual(canonicalState(reloaded.state), prior);
  assert.equal(reloaded.state.effects.find((e) => e.onDeath)?.resumeOnHealthy, undefined);
  assert.equal(isImpaired(reloaded.state, "7"), true);
  assert.ok(reloaded.redo().ok);
  assert.deepEqual(canonicalState(reloaded.state), after);
  const independentlyLoaded = importGame(original);
  assert.ok(independentlyLoaded.ok);
  assert.deepEqual(canonicalState(independentlyLoaded.state), prior);
  assert.notEqual(raw, before);
});
