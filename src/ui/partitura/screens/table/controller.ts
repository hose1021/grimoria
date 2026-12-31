// Partitura's pure action adapter over the production command surface. Every
// intent maps to a product command, a store method or one of the two
// documented legacy helpers; no rule is computed and no state is buffered here.
import type { CommandPayloads } from "../../../../core/commands/contracts.ts";
import type {
  DispatchResult,
  FollowUp,
  StorytellerChoice,
} from "../../../../core/commands/result.ts";
import type { GameState } from "../../../../core/model/types.ts";
import type { HistoryOutcome, PreviewOutcome, ShellPorts } from "../../../ports.ts";
import {
  previewIdentity,
  rejectionOf,
  runDaySweetheartChoice,
  runShabalothGrandmotherReturn,
  type CommandRunner,
  type Rejection,
} from "../../../screens/table/helpers.ts";
import {
  readStepDraft,
  stepDraftKeyFor,
  writeStepDraft,
  type StepDraft,
} from "../../../screens/table/step-draft.ts";

export const TABLE_COMMAND_TYPES = [
  "startNight",
  "completeNightStep",
  "endNight",
  "skipStep",
  "chooseDemonHeir",
  "recordVirginNomination",
  "setVoteCount",
  "setDeadVoteUsed",
  "executeByDecision",
  "madnessPenalty",
  "endDay",
  "useSlayer",
  "gossipStatement",
  "goblinClaim",
  "jugglerGuess",
  "artistQuestion",
  "savantVisit",
  "recordAbnormal",
  "moonchildChoice",
  "tinkerDeath",
  "recoverClaim",
  "dealGame",
  "claimSeat",
  "manualCorrection",
  "setWinner",
  "bagUpdate",
  "setOrder",
  "setHerring",
  "setSetupInfo",
  "normalizeSecrets",
  "setNotes",
  "setReviewOpen",
  "newGame",
  "importGame",
  "recordKlutzChoice",
  "recordKlutzHistory",
  "fishermanAdvice",
  "alsaahirGuess",
  "addTraveller",
  "exileTraveller",
] as const;

export type TableCommandType = (typeof TABLE_COMMAND_TYPES)[number];

export type TableCommandIntent = {
  [K in TableCommandType]: { type: K; payload: CommandPayloads[K] };
}[TableCommandType];

export type TableHelperIntent =
  | { type: "shabalothGrandmotherReturn"; stepKey: string; resurrectId: string }
  | { type: "daySweetheartChoice"; key: string; targetId: string };

export type TableIntent = TableCommandIntent | TableHelperIntent;

export type ChoiceField = "given" | "redirectId" | "setup" | "targetDeath" | null;

export interface TableRunOptions {
  /** The preview whose pinned id and timestamp the apply must reuse. */
  preview?: PreviewOutcome | null;
}

export type TableRunResult =
  | {
      status: "allowed";
      result: Extract<DispatchResult, { status: "allowed" }>;
      rejection: null;
      followUp: FollowUp | null;
      stepDraftCleared: boolean;
    }
  | {
      status: "rejected";
      result: Extract<DispatchResult, { status: "rejected" }>;
      rejection: Rejection;
      followUp: null;
      stepDraftCleared: false;
    }
  | {
      status: "requires-storyteller-choice";
      result: StorytellerChoice;
      rejection: Rejection;
      followUp: null;
      choice: StorytellerChoice["choice"];
      field: ChoiceField;
      stepDraftCleared: false;
    };

export interface TableControllerPorts {
  commands: Pick<ShellPorts["commands"], "dispatch" | "preview">;
  history: Pick<ShellPorts["history"], "undo" | "redo">;
  game: {
    getSnapshot(): { state: GameState };
    exportGame(notes?: string): string;
  };
  notes: { read(): string };
  prefs: Pick<ShellPorts["prefs"], "read" | "write">;
}

export function tableControllerPorts(ports: ShellPorts): TableControllerPorts {
  return {
    commands: ports.commands,
    history: ports.history,
    game: ports.game,
    notes: ports.notes,
    prefs: ports.prefs,
  };
}

export interface TableController {
  preview(intent: TableCommandIntent): PreviewOutcome;
  run(intent: TableIntent, options?: TableRunOptions): TableRunResult;
  undo(): HistoryOutcome;
  redo(): HistoryOutcome;
  exportGame(notes?: string): string;
  restoreStepDraft(): StepDraft | null;
  saveStepDraft(draft: StepDraft): void;
  clearStepDraft(): void;
}

interface CommandIdentity {
  id?: string;
  at?: string;
}

/** The payload field a Storyteller choice answers; setup is not a payload field. */
export function choiceField(kind: string): ChoiceField {
  switch (kind) {
    case "info":
      return "given";

    case "redirect":
      return "redirectId";

    case "setup":
      return "setup";

    case "death-source":
      return "targetDeath";

    default:
      return null;
  }
}

export function createTableController(ports: TableControllerPorts): TableController {
  const actions: CommandRunner = {
    run: (command) => ports.commands.dispatch(command),
  };

  const writeDraft = (draft: StepDraft | null) =>
    writeStepDraft((key, value) => ports.prefs.write(key, value), draft);

  const dispatchCommand = (
    intent: TableCommandIntent,
    identity: CommandIdentity,
  ): DispatchResult => {
    switch (intent.type) {
      case "startNight":
        return ports.commands.dispatch({
          type: "startNight",
          payload: intent.payload,
          ...identity,
        });

      case "completeNightStep":
        return ports.commands.dispatch({
          type: "completeNightStep",
          payload: intent.payload,
          ...identity,
        });

      case "endNight":
        return ports.commands.dispatch({ type: "endNight", payload: intent.payload, ...identity });

      case "skipStep":
        return ports.commands.dispatch({ type: "skipStep", payload: intent.payload, ...identity });

      case "chooseDemonHeir":
        return ports.commands.dispatch({
          type: "chooseDemonHeir",
          payload: intent.payload,
          ...identity,
        });

      case "recordVirginNomination":
        return ports.commands.dispatch({
          type: "recordVirginNomination",
          payload: intent.payload,
          ...identity,
        });

      case "setVoteCount":
        return ports.commands.dispatch({
          type: "setVoteCount",
          payload: intent.payload,
          ...identity,
        });

      case "setDeadVoteUsed":
        return ports.commands.dispatch({
          type: "setDeadVoteUsed",
          payload: intent.payload,
          ...identity,
        });

      case "executeByDecision":
        return ports.commands.dispatch({
          type: "executeByDecision",
          payload: intent.payload,
          ...identity,
        });

      case "madnessPenalty":
        return ports.commands.dispatch({
          type: "madnessPenalty",
          payload: intent.payload,
          ...identity,
        });

      case "endDay":
        return ports.commands.dispatch({ type: "endDay", payload: intent.payload, ...identity });

      case "useSlayer":
        return ports.commands.dispatch({ type: "useSlayer", payload: intent.payload, ...identity });

      case "gossipStatement":
        return ports.commands.dispatch({
          type: "gossipStatement",
          payload: intent.payload,
          ...identity,
        });

      case "goblinClaim":
        return ports.commands.dispatch({
          type: "goblinClaim",
          payload: intent.payload,
          ...identity,
        });

      case "jugglerGuess":
        return ports.commands.dispatch({
          type: "jugglerGuess",
          payload: intent.payload,
          ...identity,
        });

      case "artistQuestion":
        return ports.commands.dispatch({
          type: "artistQuestion",
          payload: intent.payload,
          ...identity,
        });

      case "savantVisit":
        return ports.commands.dispatch({
          type: "savantVisit",
          payload: intent.payload,
          ...identity,
        });

      case "recordAbnormal":
        return ports.commands.dispatch({
          type: "recordAbnormal",
          payload: intent.payload,
          ...identity,
        });

      case "moonchildChoice":
        return ports.commands.dispatch({
          type: "moonchildChoice",
          payload: intent.payload,
          ...identity,
        });

      case "tinkerDeath":
        return ports.commands.dispatch({
          type: "tinkerDeath",
          payload: intent.payload,
          ...identity,
        });

      case "recoverClaim":
        return ports.commands.dispatch({
          type: "recoverClaim",
          payload: intent.payload,
          ...identity,
        });

      case "dealGame":
        return ports.commands.dispatch({ type: "dealGame", payload: intent.payload, ...identity });

      case "claimSeat":
        return ports.commands.dispatch({ type: "claimSeat", payload: intent.payload, ...identity });

      case "manualCorrection":
        return ports.commands.dispatch({
          type: "manualCorrection",
          payload: intent.payload,
          ...identity,
        });

      case "setWinner":
        return ports.commands.dispatch({ type: "setWinner", payload: intent.payload, ...identity });

      case "bagUpdate":
        return ports.commands.dispatch({ type: "bagUpdate", payload: intent.payload, ...identity });

      case "setOrder":
        return ports.commands.dispatch({ type: "setOrder", payload: intent.payload, ...identity });

      case "setHerring":
        return ports.commands.dispatch({
          type: "setHerring",
          payload: intent.payload,
          ...identity,
        });

      case "setSetupInfo":
        return ports.commands.dispatch({
          type: "setSetupInfo",
          payload: intent.payload,
          ...identity,
        });

      case "normalizeSecrets":
        return ports.commands.dispatch({
          type: "normalizeSecrets",
          payload: intent.payload,
          ...identity,
        });

      case "setNotes":
        return ports.commands.dispatch({ type: "setNotes", payload: intent.payload, ...identity });

      case "setReviewOpen":
        return ports.commands.dispatch({
          type: "setReviewOpen",
          payload: intent.payload,
          ...identity,
        });

      case "newGame":
        return ports.commands.dispatch({ type: "newGame", payload: intent.payload, ...identity });

      case "importGame":
        return ports.commands.dispatch({
          type: "importGame",
          payload: intent.payload,
          ...identity,
        });

      case "recordKlutzChoice":
        return ports.commands.dispatch({
          type: "recordKlutzChoice",
          payload: intent.payload,
          ...identity,
        });

      case "recordKlutzHistory":
        return ports.commands.dispatch({
          type: "recordKlutzHistory",
          payload: intent.payload,
          ...identity,
        });

      case "fishermanAdvice":
        return ports.commands.dispatch({
          type: "fishermanAdvice",
          payload: intent.payload,
          ...identity,
        });

      case "alsaahirGuess":
        return ports.commands.dispatch({
          type: "alsaahirGuess",
          payload: intent.payload,
          ...identity,
        });

      case "addTraveller":
        return ports.commands.dispatch({
          type: "addTraveller",
          payload: intent.payload,
          ...identity,
        });

      case "exileTraveller":
        return ports.commands.dispatch({
          type: "exileTraveller",
          payload: intent.payload,
          ...identity,
        });

      default: {
        const unreachable: never = intent;

        throw new Error("Unhandled Partitura table intent: " + String(unreachable));
      }
    }
  };

  const finish = (
    type: TableIntent["type"],
    result: DispatchResult,
    draftKey: string | null,
  ): TableRunResult => {
    if (result.status === "allowed") {
      const clearsDraft =
        type === "newGame" ||
        type === "importGame" ||
        (draftKey !== null && (type === "completeNightStep" || type === "skipStep"));

      if (clearsDraft) writeDraft(null);

      return {
        status: "allowed",
        result,
        rejection: null,
        followUp: result.followUp,
        stepDraftCleared: clearsDraft,
      };
    }

    const rejection = rejectionOf(result) ?? {
      text: result.reason || "",
      code: result.errorCode ?? null,
    };

    if (result.status === "rejected") {
      return { status: "rejected", result, rejection, followUp: null, stepDraftCleared: false };
    }

    return {
      status: "requires-storyteller-choice",
      result,
      rejection,
      followUp: null,
      choice: result.choice,
      field: choiceField(result.choice.kind),
      stepDraftCleared: false,
    };
  };

  return {
    preview(intent) {
      return ports.commands.preview(intent);
    },

    run(intent, options) {
      const draftKey =
        intent.type === "completeNightStep" || intent.type === "skipStep"
          ? stepDraftKeyFor(ports.game.getSnapshot().state)
          : null;

      if (intent.type === "shabalothGrandmotherReturn") {
        const result = runShabalothGrandmotherReturn(actions, intent.stepKey, intent.resurrectId);

        return finish(intent.type, result, draftKey);
      }

      if (intent.type === "daySweetheartChoice") {
        const result = runDaySweetheartChoice(actions, intent.key, intent.targetId);

        return finish(intent.type, result, draftKey);
      }

      const result = dispatchCommand(intent, previewIdentity(options?.preview ?? null));

      return finish(intent.type, result, draftKey);
    },

    undo() {
      return ports.history.undo();
    },

    redo() {
      return ports.history.redo();
    },

    exportGame(notes) {
      return ports.game.exportGame(notes ?? ports.notes.read());
    },

    restoreStepDraft() {
      const key = stepDraftKeyFor(ports.game.getSnapshot().state);

      if (!key) return null;

      return readStepDraft((name) => ports.prefs.read(name), key);
    },

    saveStepDraft(draft) {
      writeDraft(draft);
    },

    clearStepDraft() {
      writeDraft(null);
    },
  };
}
