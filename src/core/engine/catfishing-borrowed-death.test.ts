import assert from "node:assert/strict";
import test from "node:test";
import { createGame } from "../model/state.ts";
import { catfishingScript } from "../model/scripts.ts";
import type { Command, RoleId, NightStep } from "../model/types.ts";
import {
  applyCommand,
  canonicalState,
  createRuntime,
  currentStep,
  infoForStep,
  isImpaired,
  replay,
} from "./index.ts";
import { privateContext } from "../../ui/screens/table/handoff.ts";
import { stepCardRoleId, hostOnlyAcquiredSetup } from "../../ui/screens/table/helpers.ts";
function fixture(assignment: Record<string, RoleId>, version?: string) {
  const state = createGame(Object.keys(assignment).length),
    runtime = createRuntime();
  let seq = 0;
  const run = (type: Command["type"], payload: Record<string, unknown> = {}) => {
    const r = applyCommand(
      state,
      {
        id: "cat-gain-" + ++seq,
        type,
        payload,
        at: "2030-01-01T00:00:00Z",
        ...(version ? { rulesetVersion: version } : {}),
      } as Command,
      runtime,
    );
    assert.equal(r.status, "allowed", JSON.stringify({ type, payload, result: r }));
  };
  const roles = Object.values(assignment);
  run("bagUpdate", {
    patch: {
      script: catfishingScript(),
      count: roles.length,
      resetRoster: true,
      roles,
      bluffs: roles.length > 6 ? ["dreamer", "balloonist", "fortuneteller"] : [],
    },
  });
  run("startGame", { options: { assignment } });
  const step = (roleId: string, actorId?: string) =>
    state.night.queue.find(
      (s) => s.roleId === roleId && (!actorId || s.actorId === actorId) && !s.done && !s.skipped,
    );
  const complete = (s: NightStep, payload: Record<string, unknown> = {}) =>
    run("completeNightStep", { key: s.key, ...payload });
  const finishNight = () => {
    for (let i = 0; i < 50 && currentStep(state); i++) {
      const s = currentStep(state)!;
      if (s.optional) {
        run("skipStep", { key: s.key });
        continue;
      }
      const info = infoForStep(state, s);
      assert.ok(!info.needsChoice, JSON.stringify(s));
      complete(s);
    }
    assert.equal(currentStep(state), null);
    run("endNight");
  };
  const check = () => {
    const r = replay(state.journal);
    assert.ok(r.ok);
    assert.deepEqual(canonicalState(r.state), canonicalState(state));
  };
  return { state, run, step, complete, finishNight, check };
}
test("Catfishing Cannibal borrowing Ravenkeeper wakes when killed at night (#995) (CAR-CANNIBAL-01, CAR-CANNIBAL-03, TB-RAVENKEEPER-01)", () => {
  const { state, run, step, complete, finishNight, check } = fixture({
    "1": "cannibal",
    "2": "ravenkeeper",
    "3": "savant",
    "4": "pithag",
    "5": "imp",
  });
  finishNight();
  run("executeByDecision", { playerId: "2" });
  run("endDay");
  complete(step("pithag", "4")!, { targetIds: ["3"], roleId: "pithag" });
  complete(step("imp", "5")!, { targetIds: ["1"] });
  assert.equal(state.players["1"].alive, false);
  const wake = step("ravenkeeper", "1")!;
  assert.ok(wake);
  assert.equal(wake.hideBorrowedRole, true);
  assert.equal(stepCardRoleId(state.players["1"], wake), "cannibal");
  const info = infoForStep(state, wake, { targetIds: ["4"] });
  assert.equal(info.kind, "character");
  assert.equal(info.roleId, "pithag");
  complete(wake, { targetIds: ["4"] });
  check();
});
test("Catfishing Cannibal borrowing Sweetheart resolves its own death drunkenness (#995) (CAR-CANNIBAL-01, CAR-CANNIBAL-03, SNV-SWEETHEART-01)", () => {
  const { state, run, step, complete, finishNight, check } = fixture({
    "1": "cannibal",
    "2": "sweetheart",
    "3": "savant",
    "4": "chef",
    "5": "philosopher",
    "6": "ravenkeeper",
    "7": "pithag",
    "8": "imp",
  });
  finishNight();
  run("executeByDecision", { playerId: "2" });
  const death = state.deaths.find((d) => d.playerId === "2")!;
  run("completeStep", { key: "day-sweetheart:" + death.id, options: { targetIds: ["3"] } });
  run("endDay");
  complete(step("philosopher", "5")!);
  complete(step("pithag", "7")!, { targetIds: ["3"], roleId: "pithag" });
  complete(step("imp", "8")!, { targetIds: ["1"] });
  const wake = step("sweetheart", "1")!;
  assert.ok(wake);
  assert.equal(wake.hideBorrowedRole, true);
  assert.equal(stepCardRoleId(state.players["1"], wake), "cannibal");
  assert.equal(hostOnlyAcquiredSetup(wake), true);
  assert.equal(privateContext(state, "info", wake.key), null);
  complete(wake, { targetIds: ["8"] });
  assert.equal(isImpaired(state, "8"), true);
  check();
});
test("released Catfishing Cannibal borrowed death journals retain the recorded absent wake", () => {
  const { state, run, step, complete, finishNight, check } = fixture(
    { "1": "cannibal", "2": "ravenkeeper", "3": "savant", "4": "pithag", "5": "imp" },
    "tb-bmr-snv-2026-12-25.23",
  );
  finishNight();
  run("executeByDecision", { playerId: "2" });
  run("endDay");
  complete(step("pithag", "4")!, { targetIds: ["3"], roleId: "pithag" });
  complete(step("imp", "5")!, { targetIds: ["1"] });
  assert.equal(state.players["1"].alive, false);
  assert.equal(step("ravenkeeper", "1"), undefined);
  check();
});
