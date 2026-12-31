import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createGame } from "../../../../core/model/state.ts";
import type { CommandInput, CommandPayloads } from "../../../../core/commands/contracts.ts";
import type { DispatchResult, FollowUp } from "../../../../core/commands/result.ts";
import type { GameState } from "../../../../core/model/types.ts";
import type { HistoryOutcome, PreviewOutcome } from "../../../ports.ts";
import {
  STEP_DRAFT_KEY,
  readStepDraft,
  stepDraftKeyFor,
  writeStepDraft,
} from "../../../screens/table/step-draft.ts";
import type { StepDraft } from "../../../screens/table/step-draft.ts";
import {
  TABLE_COMMAND_TYPES,
  choiceField,
  createTableController,
  type TableCommandIntent,
  type TableCommandType,
  type TableControllerPorts,
} from "./controller.ts";

const PREVIEW_AT = "2026-01-01T00:00:00.000Z";

const SAMPLE_PAYLOADS = {
  startNight: {},
  completeNightStep: { key: "step-1", targetIds: ["2"] },
  endNight: {},
  skipStep: { key: "step-1" },
  chooseDemonHeir: { stepKey: "step-1", heirId: "2" },
  recordVirginNomination: { nominatorId: "1", virginId: "2" },
  setVoteCount: { playerId: "1", count: 2 },
  setDeadVoteUsed: { playerId: "1", used: true },
  executeByDecision: { playerId: "1", options: { survives: false } },
  madnessPenalty: { playerId: "1", penalty: "execution", reason: "madness" },
  endDay: {},
  useSlayer: { slayerId: "1", targetId: "2" },
  gossipStatement: { truth: true },
  goblinClaim: { playerId: "1" },
  jugglerGuess: { actorId: "1", guesses: [] },
  artistQuestion: { playerId: "1", question: "?", answer: "yes" },
  savantVisit: { playerId: "1", spoken: true },
  recordAbnormal: { playerId: "1", reason: "test" },
  moonchildChoice: { targetId: "2" },
  tinkerDeath: { playerId: "1" },
  recoverClaim: { playerId: "1" },
  dealGame: {},
  claimSeat: { playerId: "1", name: "Ann" },
  manualCorrection: { change: { kind: "alive", playerId: "1", value: false, reason: "fix" } },
  setWinner: { team: "good", reason: "manual" },
  bagUpdate: { patch: { count: 5 } },
  setOrder: { order: ["1", "2"] },
  setHerring: { playerId: null },
  setSetupInfo: { roleId: "washerwoman", info: { forDrunk: false } },
  normalizeSecrets: {},
  setNotes: { notes: "hello" },
  setReviewOpen: { open: true },
  newGame: { count: 5 },
  importGame: { text: "{}" },
  recordKlutzChoice: { targetId: "2" },
  recordKlutzHistory: { playerId: "1", targetId: "2" },
  fishermanAdvice: { playerId: "1", advice: "hint" },
  alsaahirGuess: { playerId: "1", minionIds: [], demonIds: [] },
  addTraveller: { roleId: "thief", alignment: "evil" },
  exileTraveller: { playerId: "1" },
} satisfies { [K in TableCommandType]: CommandPayloads[K] };

function intentOf(type: TableCommandType): TableCommandIntent {
  // SAFETY: SAMPLE_PAYLOADS pairs each command type with its payload shape.
  return { type, payload: SAMPLE_PAYLOADS[type] } as TableCommandIntent;
}

function allowed(command: CommandInput, followUp: FollowUp | null = null): DispatchResult {
  return {
    status: "allowed",
    id: "cmd-1",
    type: command.type,
    at: PREVIEW_AT,
    result: null,
    followUp,
    events: [],
    changes: null,
    future: null,
    undoable: true,
    persisted: true,
  };
}

function rejected(command: CommandInput): DispatchResult {
  return {
    status: "rejected",
    id: "cmd-1",
    type: command.type,
    reason: "bad command",
    errorCode: "error.1",
    errors: ["first problem"],
    persisted: false,
  };
}

function nightState(): GameState {
  const game = createGame(5);
  game.phase = "night";
  game.night = {
    number: 1,
    queue: [
      {
        key: "poison-step",
        kind: "role",
        roleId: "poisoner",
        actorId: "1",
        targetMode: "one-other",
        targetIds: [],
        done: false,
      },
    ],
    currentIndex: 0,
    demonChanged: false,
  };

  return game;
}

function sampleDraft(key: string): StepDraft {
  return {
    key,
    targets: ["3"],
    redirect: null,
    registrations: { "2": "butler" },
    given: null,
    bmrDeaths: [],
    bmrResurrect: null,
    bmrRoles: null,
    bmrDrunk: null,
    widowKnow: null,
    bmrPoison: null,
    alhadikhiaChoices: null,
  };
}

function fakePorts(initial: GameState = createGame(5)) {
  const prefs = new Map<string, string>();
  const dispatched: CommandInput[] = [];
  const previewed: CommandInput[] = [];
  const historyCalls: string[] = [];
  const exported: Array<string | undefined> = [];
  let state = initial;
  let nextDispatch: (command: CommandInput) => DispatchResult = (command) => allowed(command);
  let nextPreview: PreviewOutcome = { status: "allowed", id: "preview-1", at: PREVIEW_AT };

  const ports: TableControllerPorts = {
    commands: {
      dispatch(command) {
        dispatched.push(command);

        return nextDispatch(command);
      },
      preview(command) {
        previewed.push(command);

        return nextPreview;
      },
    },
    history: {
      undo(): HistoryOutcome {
        historyCalls.push("undo");

        return { ok: true };
      },
      redo(): HistoryOutcome {
        historyCalls.push("redo");

        return { ok: true };
      },
    },
    game: {
      getSnapshot: () => ({ state }),
      exportGame(notes) {
        exported.push(notes);

        return "exported:" + (notes ?? "");
      },
    },
    notes: { read: () => "draft notes" },
    prefs: {
      read: (key) => prefs.get(key) ?? null,
      write: (key, value) => {
        if (value === null) prefs.delete(key);
        else prefs.set(key, value);
      },
    },
  };

  return {
    controller: createTableController(ports),
    prefs,
    dispatched,
    previewed,
    historyCalls,
    exported,
    setDispatch(result: (command: CommandInput) => DispatchResult) {
      nextDispatch = result;
    },
    setPreview(outcome: PreviewOutcome) {
      nextPreview = outcome;
    },
    setState(value: GameState) {
      state = value;
    },
  };
}

test("every table command intent maps to its product command", () => {
  const fake = fakePorts();

  for (const type of TABLE_COMMAND_TYPES) {
    fake.dispatched.length = 0;
    const outcome = fake.controller.run(intentOf(type));

    assert.equal(outcome.status, "allowed", type);
    assert.deepEqual(fake.dispatched, [{ type, payload: SAMPLE_PAYLOADS[type] }], type);
  }
});

test("the documented Shabaloth and Sweetheart intents reuse the production helpers", () => {
  const fake = fakePorts();

  const shabaloth = fake.controller.run({
    type: "shabalothGrandmotherReturn",
    stepKey: "n1-1-shabaloth-1",
    resurrectId: "5",
  });

  assert.equal(shabaloth.status, "allowed");
  assert.deepEqual(fake.dispatched[0], {
    type: "recordBmrOutcome",
    payload: { stepKey: "n1-1-shabaloth-1", options: { resurrectId: "5" } },
  });

  const sweetheart = fake.controller.run({
    type: "daySweetheartChoice",
    key: "d1-sweetheart",
    targetId: "3",
  });

  assert.equal(sweetheart.status, "allowed");
  assert.deepEqual(fake.dispatched[1], {
    type: "completeStep",
    payload: { key: "d1-sweetheart", options: { targetIds: ["3"] } },
  });
});

test("a previewed command applies with the preview's pinned identity", () => {
  const fake = fakePorts();
  const intent = intentOf("completeNightStep");
  const preview = fake.controller.preview(intent);

  assert.deepEqual(fake.previewed, [intent]);
  assert.deepEqual(preview, { status: "allowed", id: "preview-1", at: PREVIEW_AT });

  fake.controller.run(intent, { preview });

  assert.deepEqual(fake.dispatched, [{ ...intent, id: "preview-1", at: PREVIEW_AT }]);

  fake.dispatched.length = 0;
  fake.controller.run(intent);

  assert.deepEqual(fake.dispatched, [intent]);
});

test("a rejected command returns the engine reason and never clears the draft", () => {
  const state = nightState();
  const key = stepDraftKeyFor(state);
  assert.ok(key);
  const fake = fakePorts(state);
  fake.controller.saveStepDraft(sampleDraft(key));
  fake.setDispatch(rejected);

  const outcome = fake.controller.run(intentOf("completeNightStep"));

  assert.equal(outcome.status, "rejected");
  assert.equal(outcome.rejection.text, "first problem");
  assert.equal(outcome.rejection.code, "error.1");
  assert.equal(outcome.followUp, null);
  assert.equal(outcome.stepDraftCleared, false);
  assert.equal(fake.prefs.has(STEP_DRAFT_KEY), true);
});

test("a Storyteller choice exposes engine options and field with no prefill", () => {
  const fake = fakePorts();

  const choice = {
    kind: "redirect" as const,
    options: [{ id: "2", name: "P2", alive: true }],
    context: { errorCode: "error.43" },
  };

  fake.setDispatch(() => ({
    status: "requires-storyteller-choice",
    choice,
    reason: "Выберите перенаправление.",
    errorCode: null,
  }));

  const outcome = fake.controller.run(intentOf("completeNightStep"));

  assert.equal(fake.dispatched.length, 1, "a choice is never retried automatically");
  assert.equal(outcome.status, "requires-storyteller-choice");
  assert.equal(outcome.field, "redirectId");
  assert.deepEqual(outcome.choice, choice);
  assert.deepEqual(outcome.rejection, { text: "Выберите перенаправление.", code: null });
  assert.equal("prefill" in outcome, false);
  assert.equal("answer" in outcome, false);
  assert.equal("value" in outcome, false);
  assert.equal(outcome.followUp, null);
  assert.equal(outcome.stepDraftCleared, false);
  assert.equal(choiceField("info"), "given");
  assert.equal(choiceField("setup"), "setup");
  assert.equal(choiceField("death-source"), "targetDeath");
  assert.equal(choiceField("unknown"), null);
});

test("a follow-up surfaces the heir options and never selects one", () => {
  const fake = fakePorts();

  const options = [
    { id: "8", name: "P8", roleId: "poisoner" },
    { id: "9", name: "P9", roleId: "spy" },
  ];

  const followUp: FollowUp = {
    type: "chooseDemonHeir",
    options,
    context: { kind: "demon-inheritance", options },
  };

  fake.setDispatch((command) => allowed(command, followUp));

  const outcome = fake.controller.run(intentOf("completeNightStep"));

  assert.equal(outcome.status, "allowed");
  assert.deepEqual(outcome.status === "allowed" ? outcome.followUp : null, followUp);
  assert.equal(fake.dispatched.length, 1, "the controller never chooses the heir");
  assert.deepEqual(
    outcome.status === "allowed" && outcome.followUp ? outcome.followUp.options : null,
    options,
  );

  fake.setDispatch((command) => allowed(command));
  fake.controller.run({
    type: "chooseDemonHeir",
    payload: { stepKey: "step-1", heirId: "8" },
  });

  assert.deepEqual(fake.dispatched[1], {
    type: "chooseDemonHeir",
    payload: { stepKey: "step-1", heirId: "8" },
  });
});

test("the controller restores, saves and clears the production step draft", () => {
  const state = nightState();
  const key = stepDraftKeyFor(state);
  assert.ok(key);
  const fake = fakePorts(state);
  const chosen = sampleDraft(key);

  const write = (name: string, value: string | null) => {
    if (value === null) fake.prefs.delete(name);
    else fake.prefs.set(name, value);
  };

  writeStepDraft(write, chosen);
  assert.deepEqual(fake.controller.restoreStepDraft(), chosen);

  fake.controller.clearStepDraft();
  assert.equal(fake.prefs.has(STEP_DRAFT_KEY), false);

  fake.controller.saveStepDraft(chosen);
  assert.deepEqual(
    readStepDraft((name) => fake.prefs.get(name) ?? null, key),
    chosen,
  );
});

test("an allowed completion, skip or replacement clears the stored step draft", () => {
  const state = nightState();
  const key = stepDraftKeyFor(state);
  assert.ok(key);

  for (const type of ["completeNightStep", "skipStep", "newGame", "importGame"] as const) {
    const fake = fakePorts(type === "newGame" || type === "importGame" ? createGame(5) : state);
    fake.controller.saveStepDraft(sampleDraft(key));

    const outcome = fake.controller.run(intentOf(type));

    assert.equal(outcome.status, "allowed", type);
    assert.equal(outcome.stepDraftCleared, true, type);
    assert.equal(fake.prefs.has(STEP_DRAFT_KEY), false, type);
  }
});

test("store methods stay on undo, redo and export with the notes draft", () => {
  const fake = fakePorts();

  assert.deepEqual(fake.controller.undo(), { ok: true });
  assert.deepEqual(fake.controller.redo(), { ok: true });
  assert.deepEqual(fake.historyCalls, ["undo", "redo"]);
  assert.equal(fake.controller.exportGame(), "exported:draft notes");
  assert.equal(fake.controller.exportGame("explicit"), "exported:explicit");
  assert.deepEqual(fake.exported, ["draft notes", "explicit"]);
});

test("the adapter exposes no vote-ledger product commands", () => {
  const types = new Set<string>(TABLE_COMMAND_TYPES);

  for (const locked of [
    "openNominations",
    "nominate",
    "recordVotes",
    "cancelNomination",
    "resetVotes",
    "execute",
  ])
    assert.equal(types.has(locked), false, locked);
});

test("Partitura table sources define no local rule helpers", () => {
  const directory = fileURLToPath(new URL(".", import.meta.url));

  const forbidden = [
    "buildNightSteps",
    "validateSetup",
    "normalizeNightSkips",
    "checkAutomaticWinner",
    "registrationOf",
    "computeChef",
  ];

  for (const entry of readdirSync(directory)) {
    if (!entry.endsWith(".ts") || entry.endsWith(".test.ts")) continue;
    const source = readFileSync(new URL(entry, import.meta.url), "utf8");

    for (const name of forbidden)
      assert.equal(source.includes(name), false, entry + " defines " + name);
  }
});
