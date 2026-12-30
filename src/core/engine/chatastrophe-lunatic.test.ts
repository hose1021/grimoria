import assert from "node:assert/strict";
import test from "node:test";
import { createGame, exportGame, importGame } from "../model/state.ts";
import { chatastropheScript } from "../model/scripts.ts";
import {
  applyCommand,
  canonicalState,
  createRuntime,
  currentStep,
  replay,
  infoForStep,
} from "./index.ts";
import type { Command } from "../model/types.ts";
import { privateContext } from "../../ui/screens/table/handoff.ts";
import { hostOnlyInformation } from "../../ui/screens/table/helpers.ts";
import {
  ACQUIRED_WIDOW_RULESET_VERSION,
  BMR_AUDIT_COMBINED_RULESET_VERSION,
  CATFISHING_ACQUISITION_RULESET_VERSION,
} from "./command-versions.ts";

function setup(mask: string, version?: string, actualDemon = "lleech") {
  const state = createGame(5),
    runtime = createRuntime();

  const assignment = {
    "1": "highpriestess",
    "2": "fisherman",
    "3": "lunatic",
    "4": "goblin",
    "5": actualDemon,
  };

  let seq = 0;

  const attempt = (type: Command["type"], payload: ExternalRecord = {}) => {
    const command: Command = {
      id: "phrase-" + ++seq,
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
      script: chatastropheScript(),
      count: 5,
      resetRoster: true,
      roles: Object.values(assignment),
      bluffs: [],
    },
  });
  run("bagUpdate", { patch: { lunaticShownId: mask, lunaticShownExplicit: true } });
  run("startGame", { options: { assignment } });
  const step = () => state.night.queue.find((s) => s.roleId === "lunatic")!;

  const check = () => {
    const r = replay(state.journal);
    assert.ok(r.ok);
    assert.deepEqual(canonicalState(r.state), canonicalState(state));
    const imported = importGame(exportGame(state));
    assert.ok(imported.ok);
    assert.deepEqual(canonicalState(imported.state), canonicalState(state));
  };

  const finishFirst = () => {
    for (let i = 0; i < 30 && currentStep(state); i++) {
      const s = currentStep(state)!;

      if (s.roleId === "lleech") {
        run("completeNightStep", { key: s.key, targetIds: ["2"] });
        continue;
      }

      if (s.roleId === "highpriestess") {
        run("completeNightStep", { key: s.key, targetIds: ["4"] });
        continue;
      }

      if (s.optional) {
        run("skipStep", { key: s.key });
        continue;
      }

      run("completeNightStep", { key: s.key });
    }

    run("endNight");
    run("endDay");
  };

  return {
    state,
    step,
    attempt,
    run,
    check,
    finishFirst,
    fresh: () => {
      version = undefined;
    },
  };
}

test("Chatastrophe Yaggababble-mask Lunatic learns tips and phrase, not a victim, and Demon learns only identity (BMR-LUNATIC-01)", () => {
  const g = setup("yaggababble"),
    step = g.step();

  assert.equal(step.pretend, false);
  assert.equal(step.minTargets, 1);
  assert.equal(step.maxTargets, 1);
  assert.equal(step.noteKey, "note.bmr.lunaticYaggaFirst");
  g.run("completeNightStep", { key: step.key, targetIds: ["1"] });
  assert.equal(g.state.players["3"].used.lunaticTarget, undefined);
  const card = g.state.night.queue.find((s) => s.system === "lunatic" && s.actorId === "5");
  assert.deepEqual(card?.targetIds, ["3"]);
  assert.equal(g.state.deaths.length, 0);
  g.check();
});

test("later Chatastrophe Yaggababble-mask reminder rejects fabricated target and produces no new Demon report (BMR-LUNATIC-01)", () => {
  const g = setup("yaggababble");
  g.run("completeNightStep", { key: g.step().key, targetIds: ["1"] });
  g.finishFirst();
  const step = g.step();
  assert.equal(step.pretend, false);
  assert.equal(step.minTargets, 0);
  assert.equal(step.maxTargets, 0);
  assert.equal(infoForStep(g.state, step).textKey, "note.bmr.lunaticYaggaLater");
  assert.equal(hostOnlyInformation(infoForStep(g.state, step)), true);
  assert.equal(privateContext(g.state, "info", step.key), null);

  const before = canonicalState(g.state),
    journal = JSON.stringify(g.state.journal);

  assert.equal(
    g.attempt("completeNightStep", { key: step.key, targetIds: ["1"] }).status,
    "rejected",
  );
  assert.deepEqual(canonicalState(g.state), before);
  assert.equal(JSON.stringify(g.state.journal), journal);
  g.run("completeNightStep", { key: step.key, targetIds: [] });
  assert.equal(g.state.players["3"].used.lunaticTarget, undefined);
  assert.equal(
    g.state.night.queue.some((s) => s.system === "lunatic"),
    false,
  );
  assert.equal(g.state.deaths.length, 0);
  g.check();
});

test("Lleech-mask Lunatic still makes the legal pretend host choice on first night (#996)", () => {
  const g = setup("lleech");
  assert.equal(g.step().pretend, true);
  g.run("completeNightStep", { key: g.step().key, targetIds: ["1"] });
  assert.equal(g.state.players["3"].used.lunaticTarget, "1");
  assert.deepEqual(
    g.state.night.queue.find((s) => s.system === "lunatic" && s.actorId === "5")?.targetIds,
    ["3", "1"],
  );
  g.check();
});

test("published Chatastrophe Yaggababble-mask journals preserve recorded old N1 and N2 choices (#996)", () => {
  const g = setup("yaggababble", ACQUIRED_WIDOW_RULESET_VERSION);
  assert.equal(g.step().pretend, true);
  g.run("completeNightStep", { key: g.step().key, targetIds: ["1"] });
  g.finishFirst();
  assert.equal(g.step().minTargets, 1);
  g.run("completeNightStep", { key: g.step().key, targetIds: ["4"] });
  assert.equal(g.state.players["3"].used.lunaticTarget, "4");
  assert.deepEqual(
    g.state.night.queue.find((s) => s.system === "lunatic" && s.actorId === "5")?.targetIds,
    ["3", "4"],
  );
  g.check();
});

test("a loaded older pending Yaggababble-mask N1 retains its recorded target contract for a fresh completion", () => {
  const g = setup("yaggababble", ACQUIRED_WIDOW_RULESET_VERSION),
    step = g.step();

  const original = exportGame(g.state);
  const prior = canonicalState(g.state);
  const imported = importGame(original);
  assert.ok(imported.ok);
  assert.deepEqual(canonicalState(imported.state), prior);
  g.fresh();
  assert.equal(infoForStep(g.state, step).textKey, "note.bmr.lunaticFirst");
  assert.equal(hostOnlyInformation(infoForStep(g.state, step)), false);
  assert.equal(g.attempt("completeNightStep", { key: step.key, targetIds: [] }).status, "rejected");
  g.run("completeNightStep", { key: step.key, targetIds: ["1"] });
  assert.equal(g.state.players["3"].used.lunaticTarget, "1");
  g.finishFirst();
  assert.equal(g.step().pretend, false);
  assert.equal(infoForStep(g.state, g.step()).textKey, "note.bmr.lunaticYaggaLater");
  g.check();
});

test("a loaded older pending Yaggababble-mask N2 retains its target and report until the next new queue", () => {
  const g = setup("yaggababble", BMR_AUDIT_COMBINED_RULESET_VERSION);
  g.run("completeNightStep", { key: g.step().key, targetIds: ["1"] });
  g.finishFirst();

  const step = g.step(),
    original = exportGame(g.state),
    prior = canonicalState(g.state);

  const imported = importGame(original);
  assert.ok(imported.ok);
  assert.deepEqual(canonicalState(imported.state), prior);
  g.fresh();
  assert.equal(infoForStep(g.state, step).textKey, "note.bmr.lunatic");
  assert.equal(hostOnlyInformation(infoForStep(g.state, step)), false);
  assert.equal(g.attempt("completeNightStep", { key: step.key, targetIds: [] }).status, "rejected");
  g.run("completeNightStep", { key: step.key, targetIds: ["4"] });
  assert.equal(g.state.players["3"].used.lunaticTarget, "4");
  assert.deepEqual(
    g.state.night.queue.find((s) => s.system === "lunatic" && s.actorId === "5")?.targetIds,
    ["3", "4"],
  );
  g.check();
});

// A synthetic first-night correction exercises the defensive #1008 boundary;
// the ordinary bundled setup does not naturally impair a Lunatic before the first wake.
test("impaired Yaggababble-mask Lunatic learns pretend tips but never grants identity (BMR-LUNATIC-01)", () => {
  const g = setup("yaggababble");
  g.state.effects.push({
    id: "first-wake-impairment-control",
    kind: "drunk",
    sourceId: "1",
    targetId: "3",
    active: true,
    start: { phase: "night", number: 1 },
    expires: { phase: "night", number: 2 },
  });
  const s = g.step();
  g.run("completeNightStep", { key: s.key, targetIds: ["1"] });
  assert.equal(s.noteKey, "note.bmr.lunaticYaggaFirst");
  assert.equal(g.state.players["3"].used.lunaticTarget, undefined);
  assert.equal(g.state.players["3"].used.lunaticReportSuppressedNight, 1);
  assert.equal(
    g.state.night.queue.some((s) => s.system === "lunatic"),
    false,
  );
});

function advanceToLunatic(g: ReturnType<typeof setup>) {
  for (let i = 0; i < 20 && currentStep(g.state)?.roleId !== "lunatic"; i++) {
    const step = currentStep(g.state)!;
    g.run(step.optional ? "skipStep" : "completeNightStep", { key: step.key });
  }

  assert.equal(currentStep(g.state)?.roleId, "lunatic");
}

test("a real Yaggababble that already learned its phrase receives the healthy Lunatic identity once afterwards (BMR-LUNATIC-01)", () => {
  const g = setup("yaggababble", undefined, "yaggababble");
  advanceToLunatic(g);
  const earlier = g.state.night.queue.find((s) => s.roleId === "yaggababble")!;
  assert.equal(earlier.done, true);
  const phrase = JSON.stringify(earlier);
  const lunatic = g.step();
  g.run("completeNightStep", { key: lunatic.key, targetIds: ["1"] });
  const card = currentStep(g.state)!;
  assert.equal(card.system, "lunatic");
  assert.equal(card.actorId, "5");
  assert.deepEqual(card.targetIds, ["3"]);
  assert.equal(card.demonKey, earlier.key);
  assert.ok(Number(card.order) > Number(lunatic.order));
  assert.equal(JSON.stringify(earlier), phrase);
  const before = canonicalState(g.state);
  assert.equal(
    g.attempt("completeNightStep", { key: lunatic.key, targetIds: ["1"] }).status,
    "rejected",
  );
  assert.deepEqual(canonicalState(g.state), before);
  g.run("completeNightStep", { key: card.key });
  assert.equal(g.state.night.queue.filter((s) => s.system === "lunatic").length, 1);
  g.finishFirst();
  assert.equal(g.step().targetMode, "none");
  g.run("completeNightStep", { key: g.step().key });
  assert.equal(
    g.state.night.queue.some((s) => s.system === "lunatic"),
    false,
  );
  g.check();
});

test("the earlier real Yaggababble still receives no identity for an impaired Lunatic and .6 preserves its old history (BMR-LUNATIC-01)", () => {
  const impaired = setup("yaggababble", undefined, "yaggababble");
  advanceToLunatic(impaired);
  impaired.state.effects.push({
    id: "earlier-yagga-impaired",
    kind: "drunk",
    sourceId: "1",
    targetId: "3",
    active: true,
    start: { phase: "night", number: 1 },
    expires: { phase: "night", number: 2 },
  });
  impaired.run("completeNightStep", { key: impaired.step().key, targetIds: ["1"] });
  assert.equal(
    impaired.state.night.queue.some((s) => s.system === "lunatic"),
    false,
  );
  const old = setup("yaggababble", CATFISHING_ACQUISITION_RULESET_VERSION, "yaggababble");
  advanceToLunatic(old);
  old.run("completeNightStep", { key: old.step().key, targetIds: ["1"] });
  assert.equal(
    old.state.night.queue.some((s) => s.system === "lunatic"),
    false,
  );
  old.check();
});
