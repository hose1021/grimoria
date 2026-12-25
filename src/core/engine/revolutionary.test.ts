import test from "node:test";
import assert from "node:assert/strict";
import { applyCommand, canonicalState, createRuntime, infoForStep, replay } from "./index.ts";
import { createGame, realTeamOf } from "../model/state.ts";
import { comradeDemonScript } from "../model/scripts.ts";
import type { Command, RoleId, Script } from "../model/types.ts";
import { encodeRevolutionaryRegistration } from "../model/revolutionary.ts";

const roles: Record<string, RoleId> = {
  1: "noble",
  2: "empath",
  3: "dreamer",
  4: "spy",
  5: "pukka",
};
const AT = "2030-01-01T00:00:00.000Z";
function fixture(script: Script = comradeDemonScript()) {
  const state = createGame(5);
  const runtime = createRuntime();
  let count = 0;
  const attempt = (type: Command["type"], payload: Record<string, unknown>) =>
    applyCommand(state, { type, payload, id: "rev-" + ++count, at: AT } as Command, runtime);
  const run = (type: Command["type"], payload: Record<string, unknown>) => {
    const result = attempt(type, payload);
    assert.equal(result.status, "allowed", JSON.stringify(result));
  };
  run("bagUpdate", {
    patch: { script, count: 5, resetRoster: true, roles: Object.values(roles), bluffs: [] },
  });
  return { state, attempt, run };
}
test("Revolutionary requires consent and circular adjacency, and forbids cross-alignment assignments", () => {
  const { state, attempt, run } = fixture();
  assert.equal(
    attempt("bagUpdate", {
      patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: false } },
    }).status,
    "rejected",
  );
  assert.equal(
    attempt("bagUpdate", { patch: { revolutionary: { pair: ["1", "3"], consentConfirmed: true } } })
      .status,
    "rejected",
  );
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "5"], consentConfirmed: true } } });
  assert.equal(attempt("startGame", { options: { assignment: roles } }).status, "rejected");
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment: roles } });
  assert.deepEqual(state.setup.revolutionary?.pair, ["1", "2"]);
  const restored = replay(state.journal);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(canonicalState(restored.state), canonicalState(state));
});
test("Comrade Demon permits only an explicitly chosen good+Spy pairing", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["3", "4"], consentConfirmed: true } } });
  assert.equal(attempt("startGame", { options: { assignment: roles } }).status, "rejected");
  run("bagUpdate", {
    patch: { revolutionary: { pair: ["3", "4"], consentConfirmed: true, spyAsGood: true } },
  });
  run("startGame", { options: { assignment: roles } });
  assert.equal(realTeamOf(state.players["3"]), "good");
  assert.equal(realTeamOf(state.players["4"]), "evil");
  assert.equal(Boolean(state.setup.revolutionary?.spent), false);
  const wrong = fixture();
  wrong.run("bagUpdate", {
    patch: { revolutionary: { pair: ["1", "5"], consentConfirmed: true, spyAsGood: true } },
  });
  assert.equal(wrong.attempt("startGame", { options: { assignment: roles } }).status, "rejected");
});
test("Revolutionary deal constrains random role assignments and preserves pair adjacency", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "5"], consentConfirmed: true } } });
  run("dealGame", {});
  assert.equal(realTeamOf(state.players["1"]), realTeamOf(state.players["5"]));
  const badOrder = ["1", "2", "5", "3", "4"];
  assert.equal(attempt("setOrder", { order: badOrder }).status, "rejected");
});
test("Dreamer uses one explicitly chosen Revolutionary registration without weakening correct answers", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment: roles } });
  const dreamer = state.night.queue.find((s) => s.roleId === "dreamer")!;
  assert.ok(dreamer);
  const good = { kind: "role-pair", pair: ["noble", "pukka"] };
  const falseAnswer = { kind: "role-pair", pair: ["fisherman", "pukka"] };
  const ordinary = infoForStep(state, dreamer, { targetIds: ["1"] });
  assert.ok(ordinary.options?.includes("noble|pukka"));
  assert.ok(!ordinary.options?.includes("fisherman|pukka"));
  const rejected = attempt("completeNightStep", {
    key: dreamer.key,
    targetIds: ["1"],
    given: falseAnswer,
  });
  assert.notEqual(rejected.status, "allowed");
  assert.equal(Boolean(state.setup.revolutionary?.spent), false);
  const registrations = { "1": encodeRevolutionaryRegistration("fisherman", null) };
  const options = infoForStep(state, dreamer, { targetIds: ["1"], registrations });
  assert.ok(options.options?.includes("fisherman|pukka"));
  assert.ok(!options.options?.includes("noble|pukka"));
  assert.notEqual(
    attempt("completeNightStep", { key: dreamer.key, targetIds: ["1"], registrations, given: good })
      .status,
    "allowed",
  );
  assert.equal(Boolean(state.setup.revolutionary?.spent), false);
  run("completeNightStep", {
    key: dreamer.key,
    targetIds: ["1"],
    registrations,
    given: falseAnswer,
  });
  assert.equal(state.setup.revolutionary?.spent?.playerId, "1");
  const restored = replay(state.journal);
  assert.equal(restored.ok, true, JSON.stringify(restored));
  assert.deepEqual(canonicalState(restored.state), canonicalState(state));
  const empath = state.night.queue.find((s) => s.roleId === "empath")!;
  assert.notEqual(
    attempt("completeNightStep", {
      key: empath.key,
      registrations: { "1": encodeRevolutionaryRegistration(null, "evil") },
    }).status,
    "allowed",
  );
});

test("Empath registration changes only the chosen observation and is consumed atomically", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment: roles } });
  const empath = state.night.queue.find((s) => s.roleId === "empath")!;
  const before = infoForStep(state, empath, {}).value;
  assert.equal(before, 0);
  const registrations = { "1": encodeRevolutionaryRegistration(null, "evil") };
  assert.equal(infoForStep(state, empath, { registrations }).value, 1);
  assert.notEqual(
    attempt("completeNightStep", {
      key: empath.key,
      registrations: { "2": encodeRevolutionaryRegistration(null, "evil") },
    }).status,
    "allowed",
  );
  assert.equal(Boolean(state.setup.revolutionary?.spent), false);
  run("completeNightStep", { key: empath.key, registrations });
  assert.equal(state.setup.revolutionary?.spent?.value, "rev::evil");
  const dreamer = state.night.queue.find((s) => s.roleId === "dreamer")!;
  assert.notEqual(
    attempt("completeNightStep", {
      key: dreamer.key,
      targetIds: ["2"],
      registrations: { "2": encodeRevolutionaryRegistration("fisherman", null) },
      given: { kind: "role-pair", pair: ["fisherman", "pukka"] },
    }).status,
    "allowed",
  );
});
test("Noble may spend Revolutionary registration only on a valid one-evil trio", () => {
  const { state, attempt, run } = fixture();
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment: roles } });
  const noble = state.night.queue.find((s) => s.roleId === "noble")!;
  const registrations = { "2": encodeRevolutionaryRegistration(null, "evil") };
  assert.notEqual(
    attempt("completeNightStep", { key: noble.key, targetIds: ["2", "4", "5"], registrations })
      .status,
    "allowed",
  );
  assert.equal(Boolean(state.setup.revolutionary?.spent), false);
  run("completeNightStep", { key: noble.key, targetIds: ["1", "2", "3"], registrations });
  assert.equal(state.setup.revolutionary?.spent?.playerId, "2");
});

test("imported generic Revolutionary script keeps its Fabled identity but rejects good+Spy exception", () => {
  const { state, attempt, run } = fixture({ ...comradeDemonScript(), id: "custom-rev" });
  assert.deepEqual(state.script.fabled, ["revolutionary"]);
  assert.equal(
    attempt("bagUpdate", {
      patch: { revolutionary: { pair: ["3", "4"], consentConfirmed: true, spyAsGood: true } },
    }).status,
    "rejected",
  );
  run("bagUpdate", { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } });
  run("startGame", { options: { assignment: roles } });
});
