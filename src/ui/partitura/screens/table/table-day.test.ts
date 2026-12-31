import test from "node:test";
import assert from "node:assert/strict";
import type { CommandInput } from "../../../../core/commands/contracts.ts";
import type { DispatchResult } from "../../../../core/commands/result.ts";
import { createGame } from "../../../../core/model/state.ts";
import type { GameState } from "../../../../core/model/types.ts";
import type { HistoryOutcome, PreviewOutcome } from "../../../ports.ts";
import { correctionContext } from "../../../screens/table/handoff.ts";
import { TABLE_COMMAND_TYPES, createTableController } from "./controller.ts";
import {
  correctionChangeFromDraft,
  correctionKinds,
  executeByDecisionIntent,
  initialCorrectionDraft,
  parseVoteCount,
  revealFromPicker,
  runDaySweetheart,
  runEndDay,
  runExecuteByDecision,
  runSetDeadVoteUsed,
  runSetVoteCount,
  twinCandidates,
  voteCountToSave,
} from "./table-day.ts";

const PREVIEW_AT = "2026-01-01T00:00:00.000Z";

function allowed(command: CommandInput): DispatchResult {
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
}

function dayState(): GameState {
  const game = createGame(5);

  game.phase = "day";
  game.day.number = 2;

  return game;
}

function fakeController(state: GameState, options: { reject?: boolean } = {}) {
  const dispatched: CommandInput[] = [];
  const previewed: CommandInput[] = [];
  const prefs = new Map<string, string>();
  let preview: PreviewOutcome = { status: "allowed", id: "preview-1", at: PREVIEW_AT };

  const controller = createTableController({
    commands: {
      dispatch(command) {
        dispatched.push(command);

        if (options.reject)
          return {
            status: "rejected",
            id: "cmd-1",
            type: command.type,
            reason: "bad",
            errorCode: "error.1",
            errors: ["first"],
            persisted: false,
          };

        return allowed(command);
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
    game: { getSnapshot: () => ({ state }), exportGame: () => "" },
    notes: { read: () => "" },
    prefs: {
      read: (key) => prefs.get(key) ?? null,
      write: (key, value) => {
        if (value === null) prefs.delete(key);
        else prefs.set(key, value);
      },
    },
  });

  return {
    controller,
    dispatched,
    previewed,
    setPreview(next: PreviewOutcome) {
      preview = next;
    },
  };
}

test("vote notes accept an integer seat count and skip invalid or unchanged values", () => {
  assert.equal(parseVoteCount("2", 5), 2);
  assert.equal(parseVoteCount(" 0 ", 5), 0);
  assert.equal(parseVoteCount("5", 5), 5);
  assert.equal(parseVoteCount("", 5), null);
  assert.equal(parseVoteCount("6", 5), null);
  assert.equal(parseVoteCount("-1", 5), null);
  assert.equal(parseVoteCount("1.5", 5), null);
  assert.equal(parseVoteCount("abc", 5), null);
  assert.equal(voteCountToSave("3", undefined, 5), 3);
  assert.equal(voteCountToSave("0", undefined, 5), null, "zero matches the default saved count");
  assert.equal(voteCountToSave("2", 2, 5), null, "an unchanged count dispatches nothing");
  assert.equal(voteCountToSave("4", 2, 5), 4);
  assert.equal(voteCountToSave("9", 2, 5), null);
});

test("executeByDecision pins the preview identity, clears the target only on allowed", () => {
  const state = dayState();
  const { controller, dispatched } = fakeController(state);
  const cleared: Array<[string, boolean]> = [];

  const drafts = {
    setExecuteTarget: (value: string) => cleared.push(["target", Boolean(value)]),
    setExecuteSurvives: (value: boolean) => cleared.push(["survives", value]),
  };

  const preview: PreviewOutcome = { status: "allowed", id: "preview-9", at: PREVIEW_AT };

  assert.deepEqual(executeByDecisionIntent("2", true), {
    type: "executeByDecision",
    payload: { playerId: "2", options: { survives: true } },
  });

  const result = runExecuteByDecision(controller, drafts, "2", true, preview);

  assert.equal(result.status, "allowed");
  assert.equal(dispatched.length, 1);
  assert.equal(dispatched[0]?.type, "executeByDecision");
  assert.deepEqual(dispatched[0]?.payload, { playerId: "2", options: { survives: true } });
  assert.equal(dispatched[0]?.id, "preview-9");
  assert.equal(dispatched[0]?.at, PREVIEW_AT);
  assert.deepEqual(cleared, [
    ["target", false],
    ["survives", false],
  ]);

  const rejected = fakeController(state, { reject: true });
  const kept: Array<[string, boolean]> = [];

  const denied = runExecuteByDecision(
    rejected.controller,
    {
      setExecuteTarget: (value: string) => kept.push(["target", Boolean(value)]),
      setExecuteSurvives: (value: boolean) => kept.push(["survives", value]),
    },
    "2",
    false,
  );

  assert.equal(denied.status, "rejected");
  assert.equal(denied.rejection.code, "error.1");
  assert.deepEqual(kept, [], "a rejected execution keeps the chosen target");
});

test("the day commands dispatch setVoteCount, setDeadVoteUsed, endDay and day help", () => {
  const state = dayState();
  const { controller, dispatched, previewed } = fakeController(state);
  const preview: PreviewOutcome = { status: "allowed", id: "preview-2", at: PREVIEW_AT };

  runSetVoteCount(controller, "2", 3);
  runSetDeadVoteUsed(controller, "4", true);
  runEndDay(controller, preview);
  runDaySweetheart(controller, "day-sweetheart:d1", "3");
  controller.run({
    type: "artistQuestion",
    payload: { playerId: "1", question: "?", answer: "yes" },
  });
  controller.run({ type: "fishermanAdvice", payload: { playerId: "1", advice: "hint" } });
  controller.run({
    type: "alsaahirGuess",
    payload: { playerId: "1", minionIds: [], demonIds: [] },
  });
  controller.run({ type: "savantVisit", payload: { playerId: "1", spoken: true } });
  controller.run({ type: "gossipStatement", payload: { truth: true } });
  controller.run({ type: "goblinClaim", payload: { playerId: "1" } });
  controller.run({ type: "jugglerGuess", payload: { actorId: "1", guesses: [] } });
  controller.run({ type: "moonchildChoice", payload: { targetId: "2" } });
  controller.run({ type: "recordKlutzChoice", payload: { playerId: "1", targetId: "2" } });
  controller.run({ type: "recordKlutzHistory", payload: { playerId: "1", targetId: "2" } });
  controller.run({ type: "tinkerDeath", payload: { playerId: "1" } });
  controller.run({ type: "recordAbnormal", payload: { playerId: "1", reason: "test" } });
  controller.run({
    type: "madnessPenalty",
    payload: { playerId: "1", penalty: "none", reason: "ok" },
  });
  controller.run({ type: "setWinner", payload: { team: "good", reason: "manual" } });
  controller.run({ type: "recordVirginNomination", payload: { nominatorId: "1", virginId: "2" } });
  controller.run({ type: "useSlayer", payload: { slayerId: "1", targetId: "2" } });
  controller.run({ type: "recoverClaim", payload: { playerId: "1", reason: "fix" } });
  controller.run({
    type: "manualCorrection",
    payload: { change: { kind: "alive", playerId: "1", value: false, reason: "fix" } },
  });

  assert.deepEqual(
    dispatched.map((command) => command.type),
    [
      "setVoteCount",
      "setDeadVoteUsed",
      "endDay",
      "completeStep",
      "artistQuestion",
      "fishermanAdvice",
      "alsaahirGuess",
      "savantVisit",
      "gossipStatement",
      "goblinClaim",
      "jugglerGuess",
      "moonchildChoice",
      "recordKlutzChoice",
      "recordKlutzHistory",
      "tinkerDeath",
      "recordAbnormal",
      "madnessPenalty",
      "setWinner",
      "recordVirginNomination",
      "useSlayer",
      "recoverClaim",
      "manualCorrection",
    ],
  );
  assert.deepEqual(dispatched[0]?.payload, { playerId: "2", count: 3 });
  assert.deepEqual(dispatched[1]?.payload, { playerId: "4", used: true });
  assert.equal(dispatched[2]?.type, "endDay");
  assert.equal(dispatched[2]?.id, "preview-2");
  assert.equal(dispatched[2]?.at, PREVIEW_AT);
  assert.equal(previewed.length, 0, "the pinned end-day preview is reused");
  assert.equal(dispatched[3]?.type, "completeStep");
  assert.deepEqual(dispatched[3]?.payload, {
    key: "day-sweetheart:d1",
    options: { targetIds: ["3"] },
  });
  assert.equal(
    dispatched[3]?.id,
    undefined,
    "the Sweetheart helper sends only the completeStep intent",
  );
});

test("the day room surface names the shipped day path and no general nomination ledger", () => {
  const types: readonly string[] = TABLE_COMMAND_TYPES;

  for (const required of [
    "setVoteCount",
    "setDeadVoteUsed",
    "executeByDecision",
    "endDay",
    "recordVirginNomination",
    "useSlayer",
    "artistQuestion",
    "fishermanAdvice",
    "alsaahirGuess",
    "savantVisit",
    "gossipStatement",
    "goblinClaim",
    "jugglerGuess",
    "moonchildChoice",
    "recordKlutzChoice",
    "recordKlutzHistory",
  ]) {
    assert.equal(types.includes(required), true, required + " is a UI command");
  }

  for (const product of [
    "openNominations",
    "nominate",
    "recordVotes",
    "cancelNomination",
    "resetVotes",
    "execute",
  ]) {
    assert.equal(types.includes(product), false, product + " is not a UI command");
  }
});

test("corrections translate the draft into a production CorrectionChange", () => {
  const state = dayState();

  const base = {
    context: correctionContext(state),
    playerId: "1",
    kind: "alive",
    value: "dead",
    reason: "fix",
  };

  assert.deepEqual(correctionChangeFromDraft({ ...base, reason: "  " }), null);
  assert.deepEqual(correctionChangeFromDraft({ ...base, kind: "unknown" }), null);
  assert.deepEqual(correctionChangeFromDraft(base), {
    kind: "alive",
    playerId: "1",
    value: false,
    reason: "fix",
  });
  assert.deepEqual(correctionChangeFromDraft({ ...base, kind: "role", value: "imp" }), {
    kind: "role",
    playerId: "1",
    value: "imp",
    reason: "fix",
  });
  assert.deepEqual(correctionChangeFromDraft({ ...base, kind: "twin", value: "2" }), {
    kind: "twin",
    playerId: "1",
    value: "2",
    reason: "fix",
  });
  assert.deepEqual(correctionChangeFromDraft({ ...base, kind: "reminder", value: "drunk" }), {
    kind: "reminder",
    playerId: "1",
    value: "drunk",
    reason: "fix",
  });
  assert.deepEqual(correctionChangeFromDraft({ ...base, kind: "shown", value: "" }), {
    kind: "shown",
    playerId: "1",
    value: null,
    reason: "fix",
  });
  assert.deepEqual(correctionChangeFromDraft({ ...base, kind: "effect", value: "eff-1" }), {
    kind: "effect",
    effectId: "eff-1",
    value: false,
    reason: "fix",
  });
  assert.deepEqual(correctionChangeFromDraft({ ...base, kind: "clear-winner" }), {
    kind: "clear-winner",
    reason: "fix",
  });
});

test("the Evil Twin partner is offered only for the Evil Twin and only from the other team", () => {
  const state = dayState();

  state.players["1"]!.roleId = "eviltwin";
  state.players["2"]!.roleId = "chef";
  state.players["3"]!.roleId = "imp";
  state.players["4"]!.roleId = "empath";
  state.players["5"]!.roleId = "soldier";
  state.players["1"]!.team = "evil";
  state.players["3"]!.team = "evil";

  assert.deepEqual(correctionKinds(state.players["1"]), [
    "alive",
    "role",
    "twin",
    "reminder",
    "shown",
    "effect",
    "clear-winner",
  ]);
  assert.deepEqual(correctionKinds(state.players["2"]), [
    "alive",
    "role",
    "reminder",
    "shown",
    "effect",
    "clear-winner",
  ]);
  assert.deepEqual(
    twinCandidates(state, "1").map((player) => player.id),
    ["2", "4", "5"],
    "the opposite team is the only partner list",
  );
  assert.deepEqual(twinCandidates(state, "missing"), []);

  const initial = initialCorrectionDraft(state, "1");

  assert.equal(initial.playerId, "1");
  assert.equal(initial.kind, "alive");
  assert.equal(initial.value, "dead");
  assert.equal(initial.context, correctionContext(state));
  assert.equal(initialCorrectionDraft(state).playerId, "1");
});

test("the generic reveal picker builds one ordered manual PrivateReveal", () => {
  assert.equal(
    revealFromPicker({ placard: "", alignment: "", roleIds: [], playerIds: [], recipientId: "" }),
    null,
  );
  assert.deepEqual(
    revealFromPicker({
      placard: "selected-you",
      alignment: "evil",
      roleIds: ["imp", "chef"],
      playerIds: ["2"],
      recipientId: "1",
    }),
    {
      recipientId: "1",
      source: { kind: "manual" },
      parts: [
        { kind: "placard", placard: "selected-you" },
        { kind: "alignment", alignment: "evil" },
        { kind: "role", roleId: "imp" },
        { kind: "role", roleId: "chef" },
        { kind: "player", playerId: "2" },
      ],
    },
  );
  assert.equal(
    revealFromPicker({
      placard: "",
      alignment: "",
      roleIds: ["imp"],
      playerIds: [],
      recipientId: "",
    })?.recipientId,
    null,
  );
});
