import test from "node:test";
import assert from "node:assert/strict";
import type { HandoffSelection, Seat } from "../../../application/read-models/player-handoff.ts";
import { handoffFlow, handoffStage, INITIAL_HANDOFF_FLOW } from "./handoff-stage.ts";

const seat: Seat = {
  id: "1",
  seat: 1,
  name: "Ada",
  claimed: false,
  shownRoleId: "chef",
  shownAlignment: null,
};

const selection: HandoffSelection = { session: "deal-a", seat };

test("the public handoff only reveals the card after an explicit reveal action", () => {
  assert.equal(handoffStage(INITIAL_HANDOFF_FLOW), "picker");
  assert.equal(
    handoffFlow(INITIAL_HANDOFF_FLOW, { type: "reveal" }),
    INITIAL_HANDOFF_FLOW,
    "reveal without a selected seat does nothing",
  );

  const selected = handoffFlow(INITIAL_HANDOFF_FLOW, { type: "select", selection });
  assert.equal(handoffStage(selected), "cover", "selecting a seat keeps the card covered");
  assert.equal(
    handoffStage(handoffFlow(selected, { type: "conceal" })),
    "cover",
    "conceal cannot skip an unrevealed cover",
  );

  const revealed = handoffFlow(selected, { type: "reveal" });
  assert.equal(handoffStage(revealed), "revealed");
  assert.equal(handoffFlow(revealed, { type: "conceal" }).stage, "concealed");
  assert.equal(
    handoffStage(handoffFlow(handoffFlow(revealed, { type: "conceal" }), { type: "reveal" })),
    "revealed",
    "opening again is an explicit reveal",
  );
});

test("dismissing the public handoff clears the selected seat from every stage", () => {
  const selected = handoffFlow(INITIAL_HANDOFF_FLOW, { type: "select", selection });
  const revealed = handoffFlow(selected, { type: "reveal" });
  const concealed = handoffFlow(revealed, { type: "conceal" });

  for (const state of [selected, revealed, concealed]) {
    const dismissed = handoffFlow(state, { type: "dismiss" });

    assert.equal(handoffStage(dismissed), "picker");
    assert.equal(dismissed.selection, null);
  }
});

test("selecting another seat resets an open card to the cover", () => {
  const revealed = handoffFlow(handoffFlow(INITIAL_HANDOFF_FLOW, { type: "select", selection }), {
    type: "reveal",
  });

  const switched = handoffFlow(revealed, {
    type: "select",
    selection: { session: "deal-a", seat: { ...seat, id: "2", seat: 2 } },
  });

  assert.equal(handoffStage(switched), "cover");
  assert.equal(switched.selection?.seat.id, "2");
});
