import test from "node:test";
import assert from "node:assert/strict";
import type { CommandInput } from "../../../../core/commands/contracts.ts";
import { dealGame, startNight } from "../../../../core/engine/index.ts";
import { troubleBrewingScript } from "../../../../core/model/scripts.ts";
import { createGame } from "../../../../core/model/state.ts";
import type { GameState, NightStep, RoleId } from "../../../../core/model/types.ts";
import type { HistoryOutcome, PreviewOutcome } from "../../../ports.ts";
import type { StepInfo } from "../../../screens/table/helpers.ts";
import { applySeatTarget, stepContext } from "../../../screens/table/step-context.ts";
import { writeStepDraft } from "../../../screens/table/step-draft.ts";
import { targetSeatDisabled } from "../../../../application/read-models/table.ts";
import { createTableController } from "./controller.ts";
import {
  applyChoiceOption,
  completeNightStepIntent,
  draftKeyForStep,
  givenKindFor,
  heirOptionsFrom,
  infoAnswerOptions,
  runChooseDemonHeir,
  runCompleteNightStep,
  runEndNight,
  runPoNoOne,
  runShabalothGrandmotherReturn,
  runSkipStep,
  storedDraftForStep,
  type NightDraftAccess,
} from "./table-night.ts";

const PREVIEW_AT = "2026-01-01T00:00:00.000Z";

function memoryDrafts() {
  const cleared: string[] = [];
  const targets = new Map<string, string[]>();
  const redirects = new Map<string, string | null>();
  const registrations = new Map<string, Record<string, string>>();
  const givens = new Map<string, StepInfo>();
  const bmrDeaths = new Map<string, string[]>();
  const bmrResurrect = new Map<string, string | null>();
  const bmrRoles = new Map<string, string | null>();
  const bmrDrunk = new Map<string, string | null>();
  const widowKnow = new Map<string, string | null>();
  const bmrPoison = new Map<string, string | null>();
  const alhadikhiaChoices = new Map<string, Record<string, boolean>>();
  const targetDeaths = new Map<string, { playerId: string; source: "attack" | "discretion" }>();

  const drafts: NightDraftAccess = {
    targets,
    redirects,
    registrations,
    givens,
    bmrDeaths,
    bmrResurrect,
    bmrRoles,
    bmrDrunk,
    widowKnow,
    bmrPoison,
    alhadikhiaChoices,
    targetDeaths,
    putTargets: (key, value) => targets.set(key, value),
    putRedirect: (key, value) => redirects.set(key, value),
    putGiven: (key, value) => givens.set(key, value),
    putBmrPoison: (key, value) => bmrPoison.set(key, value),
    putTargetDeath: (key, value) => targetDeaths.set(key, value),
    dropRedirect: (key) => redirects.delete(key),
    dropRegistrations: (key) => registrations.delete(key),
    dropGiven: (key) => givens.delete(key),
    dropTargetDeath: (key) => targetDeaths.delete(key),
    clearStep: (key) => {
      cleared.push(key);
      targets.delete(key);
      redirects.delete(key);
      registrations.delete(key);
      givens.delete(key);
      bmrDeaths.delete(key);
      bmrResurrect.delete(key);
      bmrRoles.delete(key);
      bmrDrunk.delete(key);
      widowKnow.delete(key);
      bmrPoison.delete(key);
      alhadikhiaChoices.delete(key);
      targetDeaths.delete(key);
    },
  };

  return { drafts, draftsRaw: drafts, cleared };
}

function tbNight(roles: RoleId[], assignment: Record<string, string>, night = 1): GameState {
  const game = createGame(roles.length);

  game.script = troubleBrewingScript();
  game.scriptId = "tb";
  game.setup.count = roles.length;
  game.setup.roles = roles.slice();
  game.setup.bluffs = [];
  assert.equal(dealGame(game, { assignment }).ok, true);

  if (night > 1) {
    game.phase = "night";
    game.night.number = night;
    game.night.queue = [];
  }

  assert.equal(startNight(game).ok, true);

  return game;
}

function advanceTo(state: GameState, roleId: RoleId): NightStep {
  const step = state.night.queue.find(
    (candidate) => candidate.roleId === roleId && !candidate.done && !candidate.skipped,
  );

  assert.ok(step, "the queue has a " + roleId + " step");

  for (const entry of state.night.queue) {
    if (entry === step) break;

    if (!entry.done && !entry.skipped) {
      entry.done = true;
      entry.skipped = true;
    }
  }

  return step;
}

test("the multi-target selection toggles, caps at its bound and clears old answers", () => {
  const { drafts, draftsRaw } = memoryDrafts();
  const state = createGame(5);
  const step: NightStep = { key: "two", kind: "role", targetMode: "two" };
  const key = draftKeyForStep(state, step);

  draftsRaw.redirects.set(key, "2");
  draftsRaw.bmrPoison.set(key, "3");
  draftsRaw.targets.set(key, ["1"]);

  applySeatTarget(drafts, state, step, "2");
  assert.deepEqual(draftsRaw.targets.get(key), ["1", "2"]);
  applySeatTarget(drafts, state, step, "3");
  assert.deepEqual(draftsRaw.targets.get(key), ["2", "3"]);
  assert.equal(draftsRaw.redirects.has(key), false);
  assert.equal(draftsRaw.bmrPoison.get(key), null);
  applySeatTarget(drafts, state, step, "2");
  assert.deepEqual(draftsRaw.targets.get(key), ["3"]);
});

test("the shared seat legality enforces self and previous-target bounds", () => {
  const state = createGame(5);
  const actor = state.players["1"]!;
  const other = state.players["2"]!;
  const previous = state.players["3"]!;

  const selfStep: NightStep = {
    key: "one-other",
    kind: "role",
    roleId: "monk",
    actorId: "1",
    targetMode: "one-other",
  };

  assert.equal(targetSeatDisabled(state, selfStep, actor), true);
  assert.equal(targetSeatDisabled(state, selfStep, other), false);
  assert.equal(targetSeatDisabled(state, { ...selfStep, previousTarget: "3" }, previous), true);
  assert.equal(targetSeatDisabled(state, selfStep, previous), false);
});

test("the complete-step action pins the preview identity and clears only on allowed", () => {
  const game = tbNight(
    ["chef", "empath", "soldier", "poisoner", "imp"],
    { 1: "chef", 2: "empath", 3: "soldier", 4: "poisoner", 5: "imp" },
    2,
  );

  const step = advanceTo(game, "imp");
  const { drafts, cleared } = memoryDrafts();
  const context = stepContext(game, drafts, step);
  const dispatched: CommandInput[] = [];
  const previewed: CommandInput[] = [];
  const preview: PreviewOutcome = { status: "allowed", id: "preview-1", at: PREVIEW_AT };

  const controller = createTableController({
    commands: {
      dispatch(command) {
        dispatched.push(command);

        return {
          status: "allowed",
          id: "cmd-1",
          type: command.type,
          at: PREVIEW_AT,
          result: null,
          followUp: null,
          events: [],
          changes: null,
          future: null,
          undoable: true,
          persisted: true,
        };
      },
      preview(command) {
        previewed.push(command);

        return preview;
      },
    },
    history: {
      undo: (): HistoryOutcome => ({ ok: true }),
      redo: (): HistoryOutcome => ({ ok: true }),
    },
    game: { getSnapshot: () => ({ state: game }), exportGame: () => "" },
    notes: { read: () => "" },
    prefs: { read: () => null, write: () => {} },
  });

  drafts.putTargets(context.draftKey, ["2"]);
  const selected = stepContext(game, drafts, step);
  const intent = completeNightStepIntent(selected);

  assert.equal(intent.type, "completeNightStep");
  assert.deepEqual(intent.payload.targetIds, ["2"]);

  const result = runCompleteNightStep(controller, drafts, selected, preview);

  assert.equal(result.status, "allowed");
  assert.deepEqual(previewed, []);
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0]?.type, "completeNightStep");
  assert.equal(dispatched[0]?.id, "preview-1");
  assert.equal(dispatched[0]?.at, PREVIEW_AT);
  assert.deepEqual(cleared, [selected.draftKey]);
});

test("a rejected step keeps the draft and returns the engine reason", () => {
  const game = tbNight(
    ["chef", "empath", "soldier", "poisoner", "imp"],
    { 1: "chef", 2: "empath", 3: "soldier", 4: "poisoner", 5: "imp" },
    2,
  );

  const step = advanceTo(game, "imp");
  const { drafts, cleared } = memoryDrafts();
  const context = stepContext(game, drafts, step);

  const controller = createTableController({
    commands: {
      dispatch(command) {
        return {
          status: "rejected",
          id: "cmd-1",
          type: command.type,
          reason: "Выберите цель.",
          errorCode: "error.39",
          errors: ["Нужна цель."],
          persisted: false,
        };
      },
      preview: () => ({ status: "rejected", reason: "Нужна цель.", errorCode: "error.39" }),
    },
    history: {
      undo: (): HistoryOutcome => ({ ok: true }),
      redo: (): HistoryOutcome => ({ ok: true }),
    },
    game: { getSnapshot: () => ({ state: game }), exportGame: () => "" },
    notes: { read: () => "" },
    prefs: { read: () => null, write: () => {} },
  });

  const result = runCompleteNightStep(controller, drafts, context);

  assert.equal(result.status, "rejected");
  assert.equal(result.rejection.text, "Нужна цель.");
  assert.equal(result.rejection.code, "error.39");
  assert.deepEqual(cleared, []);
});

test("skip, Po no-one, end-night, heir and Shabaloth actions route to product commands", () => {
  const game = tbNight(
    ["chef", "empath", "soldier", "poisoner", "imp"],
    { 1: "chef", 2: "empath", 3: "soldier", 4: "poisoner", 5: "imp" },
    2,
  );

  const step = advanceTo(game, "imp");
  const { drafts, cleared } = memoryDrafts();
  const context = stepContext(game, drafts, step);
  const dispatched: CommandInput[] = [];
  const previewed: CommandInput[] = [];
  const preview: PreviewOutcome = { status: "allowed", id: "preview-1", at: PREVIEW_AT };

  const controller = createTableController({
    commands: {
      dispatch(command) {
        dispatched.push(command);

        return {
          status: "allowed",
          id: "cmd-1",
          type: command.type,
          at: PREVIEW_AT,
          result: null,
          followUp: null,
          events: [],
          changes: null,
          future: null,
          undoable: true,
          persisted: true,
        };
      },
      preview(command) {
        previewed.push(command);

        return preview;
      },
    },
    history: {
      undo: (): HistoryOutcome => ({ ok: true }),
      redo: (): HistoryOutcome => ({ ok: true }),
    },
    game: { getSnapshot: () => ({ state: game }), exportGame: () => "" },
    notes: { read: () => "" },
    prefs: { read: () => null, write: () => {} },
  });

  runSkipStep(controller, drafts, game, step);
  runPoNoOne(controller, drafts, context);
  runEndNight(controller, preview);
  runChooseDemonHeir(controller, step.key, "4");
  runShabalothGrandmotherReturn(controller, drafts, context.draftKey, step.key, "2");

  assert.deepEqual(
    dispatched.map((command) => command.type),
    ["skipStep", "completeNightStep", "endNight", "chooseDemonHeir", "recordBmrOutcome"],
  );
  assert.equal(dispatched[1]?.type, "completeNightStep");

  if (dispatched[1]?.type === "completeNightStep")
    assert.deepEqual(dispatched[1].payload.targetIds, []);

  assert.deepEqual(dispatched[3]?.payload, { stepKey: step.key, heirId: "4" });
  assert.deepEqual(dispatched[4]?.payload, {
    stepKey: step.key,
    options: { resurrectId: "2" },
  });
  assert.equal(dispatched[2]?.id, "preview-1");
  assert.equal(previewed.length, 1, "Po no-one asks for its own empty-target preview");
  assert.ok(cleared.includes(context.draftKey));
});

test("a Storyteller choice writes the picked engine option and never a default", () => {
  const game = tbNight(["chef", "empath", "soldier", "poisoner", "imp"], {
    1: "chef",
    2: "empath",
    3: "soldier",
    4: "poisoner",
    5: "imp",
  });

  const step = advanceTo(game, "chef");
  const { drafts, draftsRaw } = memoryDrafts();

  game.effects.push({
    id: "chef-poison",
    kind: "poison",
    sourceId: "4",
    targetId: "1",
    start: { phase: "night", number: 1 },
    expires: null,
    active: true,
  });

  const poisoned = stepContext(game, drafts, step);

  assert.equal(poisoned.info.needsChoice, true);
  assert.equal(givenKindFor(poisoned.info), "number");
  assert.ok(infoAnswerOptions(game, poisoned.info).length > 0);
  assert.equal(applyChoiceOption(drafts, poisoned, "given", 2), true);
  assert.equal(draftsRaw.givens.get(poisoned.draftKey)?.value, 2);
  assert.equal(applyChoiceOption(drafts, poisoned, "given", { id: "not-scalar" }), false);

  const mayorGame = tbNight(
    ["mayor", "chef", "soldier", "poisoner", "imp"],
    { 1: "mayor", 2: "chef", 3: "soldier", 4: "poisoner", 5: "imp" },
    2,
  );

  const mayorStep = advanceTo(mayorGame, "imp");
  const mayorDrafts = memoryDrafts();
  const mayorKey = draftKeyForStep(mayorGame, mayorStep);

  mayorDrafts.draftsRaw.targets.set(mayorKey, ["1"]);
  const mayorContext = stepContext(mayorGame, mayorDrafts.drafts, mayorStep);

  assert.equal(mayorContext.targetsMayor, true);
  assert.equal(applyChoiceOption(mayorDrafts.drafts, mayorContext, "redirectId", "none"), true);
  assert.equal(mayorDrafts.draftsRaw.redirects.get(mayorKey), "none");
  assert.equal(
    applyChoiceOption(mayorDrafts.drafts, mayorContext, "redirectId", {
      id: "2",
      name: "P2",
      alive: true,
    }),
    true,
  );
  assert.equal(mayorDrafts.draftsRaw.redirects.get(mayorKey), "2");

  const sourceContext = { ...mayorContext, sourceTarget: "3" };
  const sourceDrafts = memoryDrafts();

  assert.equal(
    applyChoiceOption(sourceDrafts.drafts, sourceContext, "targetDeath", "attack"),
    true,
  );
  assert.deepEqual(sourceDrafts.draftsRaw.targetDeaths.get(sourceContext.draftKey), {
    playerId: "3",
    source: "attack",
  });
  assert.equal(applyChoiceOption(sourceDrafts.drafts, sourceContext, "targetDeath", "bad"), false);
});

test("the stored step draft snapshots the context and heir options parse engine records", () => {
  const game = tbNight(
    ["chef", "empath", "soldier", "poisoner", "imp"],
    { 1: "chef", 2: "empath", 3: "soldier", 4: "poisoner", 5: "imp" },
    2,
  );

  const step = advanceTo(game, "imp");
  const { drafts, draftsRaw } = memoryDrafts();
  const key = draftKeyForStep(game, step);

  draftsRaw.targets.set(key, ["2"]);
  draftsRaw.bmrResurrect.set(key, "1");
  const context = stepContext(game, drafts, step);
  const stored = storedDraftForStep(context, drafts);

  assert.equal(stored.key, key);
  assert.deepEqual(stored.targets, ["2"]);
  assert.equal(stored.bmrResurrect, "1");
  assert.deepEqual(stored.bmrDeaths, context.payload.deathIds ?? []);

  assert.deepEqual(
    heirOptionsFrom([
      { id: "4", name: "P4", roleId: "poisoner" },
      "not-a-record",
      { id: "2", name: "P2", roleId: 3 },
    ]),
    [{ id: "4", name: "P4", roleId: "poisoner" }],
  );
  assert.deepEqual(heirOptionsFrom(undefined), []);

  const written = new Map<string, string>();

  writeStepDraft((name, value) => {
    if (value === null) written.delete(name);
    else written.set(name, value);
  }, stored);

  assert.equal(written.get("pg.stepDraft") !== undefined, true);
  assert.equal(JSON.parse(written.get("pg.stepDraft") ?? "{}").key, key);
  assert.equal(draftKeyForStep(game, step), key);
});
