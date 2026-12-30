import assert from "node:assert/strict";
import test from "node:test";
import { createGame, exportGame, importGame } from "../model/state.ts";
import { catfishingScript } from "../model/scripts.ts";
import type { Command, RoleId, NightStep } from "../model/types.ts";
import {
  applyCommand,
  canonicalState,
  createRuntime,
  currentStep,
  infoForStep,
  replay,
} from "./index.ts";
import { privateContext } from "../../ui/screens/table/handoff.ts";
import { stepCardRoleId } from "../../ui/screens/table/helpers.ts";

function fixture(assignment: Record<string, RoleId>, version?: string) {
  const state = createGame(Object.keys(assignment).length),
    runtime = createRuntime();

  let seq = 0;

  const attempt = (type: Command["type"], payload: ExternalRecord = {}) => {
    const command: Command = {
      id: "cat-native-" + ++seq,
      type,
      payload,
      at: "2030-01-01T00:00:00Z",
    };

    if (version) command.rulesetVersion = version;

    return applyCommand(state, command, runtime);
  };

  const run = (type: Command["type"], payload: ExternalRecord = {}) => {
    const r = attempt(type, payload);
    assert.equal(r.status, "allowed", JSON.stringify({ type, payload, result: r }));
  };

  run("bagUpdate", {
    patch: {
      script: catfishingScript(),
      count: Object.keys(assignment).length,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: Object.keys(assignment).length >= 7 ? ["dreamer", "balloonist", "gambler"] : [],
    },
  });

  if (Object.values(assignment).includes("drunk"))
    run("bagUpdate", { patch: { drunkShownId: "fortuneteller" } });
  run("startGame", { options: { assignment } });

  const step = (roleId: string, actorId?: string) =>
    state.night.queue.find(
      (s) => s.roleId === roleId && (!actorId || s.actorId === actorId) && !s.done && !s.skipped,
    );

  const complete = (s: NightStep, payload: ExternalRecord = {}) =>
    run("completeNightStep", { key: s.key, ...payload });

  const finish = () => {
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
    assert.ok(r.ok, JSON.stringify(r));
    assert.deepEqual(canonicalState(r.state), canonicalState(state));
    const imported = importGame(exportGame(state));
    assert.ok(imported.ok);
    assert.deepEqual(canonicalState(imported.state), canonicalState(state));
  };

  return {
    state,
    run,
    attempt,
    step,
    complete,
    finish,
    check,
    fresh: () => {
      version = undefined;
    },
  };
}

function acquired(g: ReturnType<typeof fixture>, role: string, id: string) {
  const s = g.step(role, id)!;
  assert.ok(s, role + " native wake");
  assert.equal(s.sv, undefined);

  if (role === "chef") {
    assert.equal(infoForStep(g.state, s).kind, "number");
    assert.equal(infoForStep(g.state, s).value, 1);
    g.complete(s);
  } else if (role === "investigator") {
    const info = infoForStep(g.state, s);
    assert.equal(info.kind, "one-of-two");
    assert.ok(info.options?.includes("pithag"));

    const before = canonicalState(g.state),
      journal = JSON.stringify(g.state.journal);

    assert.notEqual(
      g.attempt("completeNightStep", {
        key: s.key,
        given: { kind: "one-of-two", roleId: "pithag", pair: ["1", "2"] },
      }).status,
      "allowed",
    );
    assert.deepEqual(canonicalState(g.state), before);
    assert.equal(JSON.stringify(g.state.journal), journal);
    g.complete(s, { given: { kind: "one-of-two", roleId: "pithag", pair: ["4", "2"] } });
  } else if (role === "grandmother") {
    assert.equal(s.bmr, true);
    const info = infoForStep(g.state, s, { targetIds: ["2"] });
    assert.equal(info.kind, "character");
    assert.equal(info.roleId, g.state.players["2"].roleId);
    g.complete(s, { targetIds: ["2"] });
    assert.equal(g.state.players[id].used.catGrandchildId, "2");
  } else if (role === "fortuneteller") {
    assert.equal(s.acquiredHerringChoice, true);
    assert.equal(privateContext(g.state, "info", s.key), null);
    assert.notEqual(
      g.attempt("completeNightStep", { key: s.key, targetIds: ["4"] }).status,
      "allowed",
    );
    g.complete(s, { targetIds: ["2"] });
    const wake = g.step(role, id)!;
    assert.equal(wake.acquiredHerringChoice, undefined);
    assert.equal(infoForStep(g.state, wake, { targetIds: ["2", "3"] }).value, true);
    g.complete(wake, { targetIds: ["2", "3"] });
  }

  g.check();
}

function philosopherGains(role: RoleId) {
  const g = fixture({
    "1": "philosopher",
    "2": "savant",
    "3": "ravenkeeper",
    "4": "pithag",
    "5": "imp",
  });

  g.complete(g.step("philosopher", "1")!, { roleId: role });
  acquired(g, role, "1");
}

function pitHagCreates(role: RoleId) {
  const g = fixture({
    "1": "cannibal",
    "2": "savant",
    "3": "ravenkeeper",
    "4": "pithag",
    "5": "imp",
  });

  g.finish();
  g.run("endDay");
  g.complete(g.step("pithag", "4")!, { targetIds: ["3"], roleId: role });
  acquired(g, role, "3");
}

test("Catfishing Philosopher gains native chef wake (#992, SNV-PHILOSOPHER-01, TB-CHEF-01)", () =>
  philosopherGains("chef"));

test("Catfishing Pit-Hag creates native chef wake (#993, SNV-PITHAG-01, TB-CHEF-01)", () =>
  pitHagCreates("chef"));

test("Catfishing Philosopher gains native investigator wake (#992, SNV-PHILOSOPHER-01, TB-INVESTIGATOR-01)", () =>
  philosopherGains("investigator"));

test("Catfishing Pit-Hag creates native investigator wake (#993, SNV-PITHAG-01, TB-INVESTIGATOR-01)", () =>
  pitHagCreates("investigator"));

test("Catfishing Philosopher gains native grandmother wake (#992, SNV-PHILOSOPHER-01, BMR-GRANDMOTHER-01)", () =>
  philosopherGains("grandmother"));

test("Catfishing Pit-Hag creates native grandmother wake (#993, SNV-PITHAG-01, BMR-GRANDMOTHER-01)", () =>
  pitHagCreates("grandmother"));

test("Catfishing Philosopher gains native fortuneteller wake (#992, SNV-PHILOSOPHER-01, TB-FORTUNETELLER-01)", () =>
  philosopherGains("fortuneteller"));

test("Catfishing Pit-Hag creates native fortuneteller wake (#993, SNV-PITHAG-01, TB-FORTUNETELLER-01)", () =>
  pitHagCreates("fortuneteller"));

test("Catfishing Cannibal gains native Chef wake after the execution (#993) (CAR-CANNIBAL-01, TB-CHEF-01)", () => {
  const g = fixture({ "1": "cannibal", "2": "chef", "3": "savant", "4": "pithag", "5": "imp" });
  g.finish();
  g.run("executeByDecision", { playerId: "2" });
  g.run("endDay");
  const wake = g.step("chef", "1")!;
  assert.equal(stepCardRoleId(g.state.players["1"], wake), "cannibal");
  acquired(g, "chef", "1");
});

test("Catfishing Cannibal receives a fresh Red Herring, and its recurring wake stays private (#993) (CAR-CANNIBAL-01, CAR-CANNIBAL-03, TB-FORTUNETELLER-01)", () => {
  const g = fixture({
    "1": "cannibal",
    "2": "fortuneteller",
    "3": "savant",
    "4": "pithag",
    "5": "imp",
  });

  g.complete(g.step("fortuneteller", "2")!, { targetIds: ["1", "3"] });
  g.finish();
  g.run("executeByDecision", { playerId: "2" });
  g.run("endDay");
  acquired(g, "fortuneteller", "1");
  assert.equal(g.state.players["1"].used.catHerringId, "2");

  const wake = g.state.night.queue.find(
    (s) => s.roleId === "fortuneteller" && s.actorId === "1" && !s.acquiredHerringChoice,
  )!;

  assert.equal(stepCardRoleId(g.state.players["1"], wake), "cannibal");
  g.complete(g.step("pithag", "4")!, { targetIds: ["3"], roleId: "pithag" });
  g.complete(g.step("imp", "5")!, { targetIds: ["2"] });
  g.finish();
  g.run("endDay");
  assert.equal(g.step("fortuneteller", "1")?.acquiredHerringChoice, undefined);
  assert.ok(g.step("fortuneteller", "1"));
  g.check();
});

test("Catfishing Cannibal with Grandmother's power only dies when its own chosen child is killed by the Demon (#993) (CAR-CANNIBAL-01, BMR-GRANDMOTHER-01, BMR-GRANDMOTHER-02)", () => {
  const g = fixture({
    "1": "cannibal",
    "2": "grandmother",
    "3": "savant",
    "4": "pithag",
    "5": "imp",
  });

  g.complete(g.step("grandmother", "2")!, { targetIds: ["3"] });
  g.finish();
  g.run("executeByDecision", { playerId: "2" });
  g.run("endDay");
  const wake = g.step("grandmother", "1")!;
  assert.equal(wake.bmr, true);
  g.complete(wake, { targetIds: ["3"] });
  g.complete(g.step("pithag", "4")!, { targetIds: ["3"], roleId: "pithag" });
  g.complete(g.step("imp", "5")!, { targetIds: ["3"] });
  assert.equal(g.state.players["1"].alive, false);
  assert.deepEqual(
    g.state.deaths.filter((d) => d.phase === "night").map((d) => d.playerId),
    ["3", "1"],
  );
  g.check();
});

test("old Catfishing acquisition journals retain absent borrowed Chef wake", () => {
  const g = fixture(
    { "1": "cannibal", "2": "chef", "3": "savant", "4": "pithag", "5": "imp" },
    "tb-bmr-snv-2026-12-25.23",
  );

  g.finish();
  g.run("executeByDecision", { playerId: "2" });
  g.run("endDay");
  assert.equal(g.step("chef", "1"), undefined);
  g.check();
});

test("native and borrowed Fortune Teller holders keep independent red herrings and native recurring wakes (SNV-PHILOSOPHER-01, TB-FORTUNETELLER-01)", () => {
  const g = fixture({
    "1": "philosopher",
    "2": "fortuneteller",
    "3": "savant",
    "4": "pithag",
    "5": "imp",
  });

  const native = g.step("fortuneteller", "2")!;
  const nativeHerring = g.state.setup.herringId!;
  const other = g.state.order.find((id) => id !== nativeHerring && id !== "4" && id !== "5")!;
  g.complete(g.step("philosopher", "1")!, { roleId: "fortuneteller" });
  const setup = g.step("fortuneteller", "1")!;
  assert.equal(setup.acquiredHerringChoice, true);
  g.complete(setup, { targetIds: [other] });
  const borrowed = g.step("fortuneteller", "1")!;
  assert.equal(g.state.players["1"].used.catHerringId, other);
  assert.equal(g.state.setup.herringId, nativeHerring);

  const third = g.state.order.find(
    (id) => id !== nativeHerring && id !== other && id !== "4" && id !== "5",
  )!;

  // The original Fortune Teller is drunk from the Philosopher and can be
  // shown either answer, but its computed answer stays based on its own mark.
  assert.equal(infoForStep(g.state, borrowed, { targetIds: [other, third] }).value, true);
  assert.equal(infoForStep(g.state, native, { targetIds: [other, third] }).value, false);
  g.complete(borrowed, { targetIds: [other, third] });
  g.complete(native, { targetIds: [other, third], given: { kind: "yes-no", value: false } });
  g.finish();
  g.run("endDay");
  assert.ok(g.step("fortuneteller", "1"));
  assert.ok(g.step("fortuneteller", "2"));
  assert.equal(g.step("fortuneteller", "1")?.acquiredHerringChoice, undefined);
  g.check();
});

test("native and borrowed Catfishing Grandmothers have independent children (SNV-PHILOSOPHER-01, BMR-GRANDMOTHER-01, BMR-GRANDMOTHER-02)", () => {
  const g = fixture({
    "1": "philosopher",
    "2": "grandmother",
    "3": "savant",
    "4": "pithag",
    "5": "imp",
  });

  g.complete(g.step("philosopher", "1")!, { roleId: "grandmother" });
  g.complete(g.step("grandmother", "1")!, { targetIds: ["3"] });
  g.complete(g.step("grandmother", "2")!, {
    targetIds: ["1"],
    given: { kind: "character", roleId: "philosopher" },
  });
  assert.equal(g.state.players["1"].used.catGrandchildId, "3");
  assert.equal(g.state.players["2"].used.catGrandchildId, "1");
  g.finish();
  g.run("endDay");
  g.complete(g.step("pithag", "4")!, { targetIds: ["3"], roleId: "pithag" });
  g.complete(g.step("imp", "5")!, { targetIds: ["3"] });
  assert.equal(g.state.players["1"].alive, false);
  assert.equal(g.state.players["2"].alive, true);
  g.check();
});

function completeLegacyAcquired(role: RoleId) {
  const g = fixture(
    { "1": "cannibal", "2": "savant", "3": "ravenkeeper", "4": "pithag", "5": "imp" },
    "tb-bmr-snv-2026-12-25.23",
  );

  g.finish();
  g.run("endDay");
  g.complete(g.step("pithag", "4")!, { targetIds: ["3"], roleId: role });
  const step = g.step(role, "3")!;
  assert.ok(step);
  assert.equal(step.sv, true);

  const old = exportGame(g.state),
    prior = canonicalState(g.state);

  const imported = importGame(old);
  assert.ok(imported.ok);
  assert.deepEqual(canonicalState(imported.state), prior);
  g.fresh();
  assert.equal(infoForStep(g.state, step).kind, role === "chef" ? "number" : "one-of-two");
  g.complete(
    step,
    role === "chef" ? {} : { given: { kind: "one-of-two", roleId: "pithag", pair: ["4", "2"] } },
  );
  const done = g.state.night.queue.find((s) => s.key === step.key)!;
  assert.equal(done.done, true);
  assert.equal(done.sv, undefined);
  const priorAgain = importGame(old);
  assert.ok(priorAgain.ok);
  assert.deepEqual(canonicalState(priorAgain.state), prior);
  g.check();
}

test("new command completes a legacy Catfishing pending chef wake natively (SNV-PITHAG-01, TB-CHEF-01)", () =>
  completeLegacyAcquired("chef"));

test("new command completes a legacy Catfishing pending investigator wake natively (SNV-PITHAG-01, TB-INVESTIGATOR-01)", () =>
  completeLegacyAcquired("investigator"));

test("legacy acquired Fortune Teller keeps its pending old wake, while the fresh next queue gets its own Herring (SNV-PITHAG-01, TB-FORTUNETELLER-01)", () => {
  const g = fixture(
    { "1": "cannibal", "2": "savant", "3": "ravenkeeper", "4": "pithag", "5": "imp" },
    "tb-bmr-snv-2026-12-25.23",
  );

  g.finish();
  g.run("executeByDecision", { playerId: "2" });
  g.run("endDay");
  g.complete(g.step("pithag", "4")!, { targetIds: ["3"], roleId: "fortuneteller" });
  const old = g.step("fortuneteller", "3")!;
  assert.ok(old);
  assert.equal(old.acquiredHerringChoice, undefined);
  g.fresh();
  g.complete(old, { targetIds: ["1", "2"] });
  assert.equal(g.state.players["3"].used.catHerringId, undefined);
  g.complete(g.step("imp", "5")!, { targetIds: ["2"] });
  g.finish();
  g.run("endDay");
  const choice = g.step("fortuneteller", "3")!;
  assert.equal(choice.acquiredHerringChoice, true);
  g.complete(choice, { targetIds: ["1"] });
  assert.equal(g.state.players["3"].used.catHerringId, "1");
  g.check();
});

test("a loaded old borrowed Fortune Teller wake hides the borrowed role in the current player card without mutating its journal (CAR-CANNIBAL-03, TB-FORTUNETELLER-01)", () => {
  const g = fixture(
    { "1": "cannibal", "2": "fortuneteller", "3": "savant", "4": "pithag", "5": "imp" },
    "tb-bmr-snv-2026-12-25.23",
  );

  g.complete(g.step("fortuneteller", "2")!, { targetIds: ["1", "3"] });
  g.finish();
  g.run("executeByDecision", { playerId: "2" });
  g.run("endDay");

  const old = g.step("fortuneteller", "1")!,
    before = canonicalState(g.state),
    journal = JSON.stringify(g.state.journal);

  assert.equal(old.hideBorrowedRole, undefined);
  assert.equal(stepCardRoleId(g.state.players["1"], old, g.state), "cannibal");
  assert.deepEqual(canonicalState(g.state), before);
  assert.equal(JSON.stringify(g.state.journal), journal);
  g.fresh();
  g.complete(old, { targetIds: ["2", "3"] });
  g.check();
});

test("a Drunk shown Fortune Teller keeps its fake mandatory wake and false information each night (TB-DRUNK-01, TB-FORTUNETELLER-01)", () => {
  for (const v of [undefined, "tb-bmr-snv-2026-12-25.23"]) {
    const g = fixture(
      { "1": "chef", "2": "savant", "3": "ravenkeeper", "4": "drunk", "5": "pithag", "6": "imp" },
      v,
    );

    const first = g.step("fortuneteller", "4")!;
    assert.ok(first);
    assert.equal(first.targetMode, "two");
    const info = infoForStep(g.state, first, { targetIds: ["1", "2"] });
    assert.equal(info.impaired, true);
    assert.equal(info.needsChoice, true);
    assert.deepEqual(info.options, [true, false]);
    g.complete(first, { targetIds: ["1", "2"], given: { kind: "yes-no", value: true } });
    g.finish();
    g.run("endDay");
    const second = g.step("fortuneteller", "4")!;
    assert.ok(second);
    assert.equal(second.acquiredHerringChoice, undefined);
    g.complete(second, { targetIds: ["1", "2"], given: { kind: "yes-no", value: false } });
    assert.equal(g.state.players["4"].used.catHerringId, undefined);
    g.check();
  }
});

test("a later actual Fortune Teller and the existing masked Drunk retain separate wakes (TB-DRUNK-01, TB-FORTUNETELLER-01)", () => {
  const g = fixture({
    "1": "chef",
    "2": "savant",
    "3": "ravenkeeper",
    "4": "drunk",
    "5": "pithag",
    "6": "imp",
  });

  g.complete(g.step("fortuneteller", "4")!, {
    targetIds: ["1", "2"],
    given: { kind: "yes-no", value: false },
  });
  g.finish();
  g.run("endDay");
  g.complete(g.step("pithag", "5")!, { targetIds: ["3"], roleId: "fortuneteller" });
  const herring = g.step("fortuneteller", "3")!;
  assert.equal(herring.acquiredHerringChoice, true);
  g.complete(herring, { targetIds: ["1"] });
  g.complete(g.step("fortuneteller", "3")!, { targetIds: ["1", "2"] });
  const fake = g.step("fortuneteller", "4")!;
  assert.ok(fake);
  g.complete(fake, { targetIds: ["1", "2"], given: { kind: "yes-no", value: false } });
  g.complete(g.step("imp", "6")!, { targetIds: ["2"] });
  g.finish();
  g.run("endDay");
  assert.ok(g.step("fortuneteller", "3"));
  assert.ok(g.step("fortuneteller", "4"));
  assert.equal(g.step("fortuneteller", "4")?.acquiredHerringChoice, undefined);
  assert.equal(g.state.players["4"].used.catHerringId, undefined);
  g.check();
});
