// The public handoff holds one covered card at a time. Selecting a seat only
// opens the cover; the shown role stays unmounted until an explicit reveal,
// and dismissing clears the selection so no private card survives a hide.
import type { HandoffSelection } from "../../../application/read-models/player-handoff.ts";

export type HandoffStage = "picker" | "cover" | "revealed" | "concealed";

export interface HandoffFlowState {
  readonly selection: HandoffSelection | null;
  readonly stage: Exclude<HandoffStage, "picker">;
}

export const INITIAL_HANDOFF_FLOW: HandoffFlowState = {
  selection: null,
  stage: "cover",
};

export type HandoffFlowAction =
  | { readonly type: "select"; readonly selection: HandoffSelection }
  | { readonly type: "reveal" }
  | { readonly type: "conceal" }
  | { readonly type: "dismiss" };

export function handoffStage(flow: HandoffFlowState): HandoffStage {
  return flow.selection ? flow.stage : "picker";
}

export function handoffFlow(state: HandoffFlowState, action: HandoffFlowAction): HandoffFlowState {
  switch (action.type) {
    case "select":
      return { selection: action.selection, stage: "cover" };
    case "reveal":
      return state.selection ? { selection: state.selection, stage: "revealed" } : state;
    case "conceal":
      return state.selection && state.stage === "revealed"
        ? { selection: state.selection, stage: "concealed" }
        : state;
    case "dismiss":
      return state.selection ? INITIAL_HANDOFF_FLOW : state;
  }
}
