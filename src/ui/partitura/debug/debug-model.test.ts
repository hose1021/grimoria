import test from "node:test";
import assert from "node:assert/strict";
import { createGame, validateState } from "../../../core/model/state.ts";
import { badMoonRisingScript } from "../../../core/model/scripts.ts";
import {
  DEBUG_MENU_PREFERENCE,
  applyDebugBluffs,
  applyDebugDayNumber,
  applyDebugDayStage,
  applyDebugDrunkMask,
  applyDebugFabled,
  applyDebugHerring,
  applyDebugInfo,
  applyDebugNightJump,
  applyDebugNightNumber,
  applyDebugNightStep,
  applyDebugNominationAdd,
  applyDebugNominationEdit,
  applyDebugNominationRemove,
  applyDebugPhase,
  applyDebugPlayer,
  applyDebugScript,
  applyDebugVoteCount,
  applyDebugWinner,
  debugQueryFlag,
  debugSnapshot,
  playerDebugDraft,
  readDebugPreference,
  writeDebugPreference,
} from "./debug-model.ts";

function memoryPreferences() {
  const values = new Map<string, string>();

  return {
    values,
    read: (key: string) => values.get(key) ?? null,
    write: (key: string, value: string | null) => {
      if (value === null) values.delete(key);
      else values.set(key, value);
    },
  };
}

test("debug gate hides by default, accepts ?debug=1 and persists explicitly", () => {
  assert.equal(debugQueryFlag("/"), null);
  assert.equal(debugQueryFlag("/?debug=1"), true);
  assert.equal(debugQueryFlag("/bag?debug=0#top"), false);
  assert.equal(debugQueryFlag("/?debug=yes"), null);

  const prefs = memoryPreferences();

  assert.equal(readDebugPreference(prefs), false);
  writeDebugPreference(prefs, true);
  assert.equal(prefs.values.get(DEBUG_MENU_PREFERENCE), "1");
  assert.equal(readDebugPreference(prefs), true);
  writeDebugPreference(prefs, false);
  assert.equal(prefs.values.get(DEBUG_MENU_PREFERENCE), undefined);
  assert.equal(readDebugPreference(prefs), false);
});

test("debugSnapshot is a validated domain copy without journal bookkeeping", () => {
  const state = createGame(7);
  const snapshot = debugSnapshot(state);

  assert.equal("journal" in snapshot, false);
  assert.deepEqual(snapshot.applied, {});
  assert.equal(snapshot.storageError, null);
  assert.deepEqual(validateState(snapshot), []);

  snapshot.players["1"].name = "Changed";

  assert.equal(state.players["1"].name, "", "the live state is untouched");
});

test("debug edits build valid candidate snapshots for every game stage", () => {
  const state = createGame(7);
  const scripted = applyDebugScript(state, badMoonRisingScript());
  const night = applyDebugNightNumber(applyDebugPhase(scripted, "night"), 2);

  night.night.queue = [
    { key: "a", kind: "role", actorId: "1", roleId: "grandmother" },
    { key: "b", kind: "role", actorId: "2", roleId: "sailor" },
  ];
  assert.deepEqual(validateState(night), []);

  const jumped = applyDebugNightJump(night, 1);

  assert.equal(jumped.night.currentIndex, 1);
  assert.equal(applyDebugNightJump(night, 99).night.currentIndex, 2);
  assert.equal(applyDebugNightStep(jumped, 1, "skip").night.queue[1]?.skipped, true);
  assert.equal(applyDebugNightStep(jumped, 1, "resolve").night.queue[1]?.done, true);
  assert.equal(applyDebugNightStep(jumped, 1, "resolve").night.queue[1]?.skipped, false);

  const day = applyDebugDayNumber(applyDebugPhase(state, "day"), 3);
  const staged = applyDebugDayStage(day, { open: true, ended: false });
  const nominated = applyDebugNominationAdd(staged, "1", "2");
  const nomination = nominated.day.nominations[0];

  assert.ok(nomination);
  assert.equal(staged.day.number, 3);
  assert.equal(staged.day.open, true);
  assert.equal(nominated.day.activeNominationId, nomination.id);
  assert.ok(nomination.threshold > 0);

  const edited = applyDebugNominationEdit(nominated, nomination.id, 4, 3);

  assert.equal(edited.day.nominations[0]?.count, 4);
  assert.equal(edited.day.nominations[0]?.threshold, 3);
  assert.equal(applyDebugNominationRemove(edited, nomination.id).day.nominations.length, 0);
  assert.equal(applyDebugVoteCount(day, "2", 3).day.voteCounts?.["2"], 3);

  const even = applyDebugPhase(createGame(10), "day");

  even.players["1"]!.alive = false;
  even.players["2"]!.alive = false;

  const evenNomination = applyDebugNominationAdd(
    applyDebugDayStage(even, { open: true, ended: false }),
    "3",
    "4",
  ).day.nominations[0];

  assert.equal(evenNomination?.threshold, 4, "eight living players need four votes");
});

test("player edits cover seat, role, alignment, masks, ghost vote, reminders and effects", () => {
  const state = createGame(7);
  const draft = playerDebugDraft(state, "2");

  assert.ok(draft);
  assert.deepEqual(validateState(state), []);

  const next = applyDebugPlayer(state, "2", {
    ...draft,
    name: "Debug Player",
    seat: 4,
    roleId: "chef",
    shownRoleId: "saint",
    alive: false,
    claimed: true,
    team: "evil",
    registeredDead: true,
    voteToken: false,
    reminders: "poisoned, watched",
    poisoned: true,
    drunk: true,
    protected: true,
  });

  assert.equal(next.players["2"]?.name, "Debug Player");
  assert.equal(next.players["2"]?.seat, 4);
  assert.equal(next.order[3], "2");
  assert.equal(next.players["4"]?.seat, 3);
  assert.equal(next.players["2"]?.roleId, "chef");
  assert.equal(next.players["2"]?.shownRoleId, "saint");
  assert.equal(next.players["2"]?.alive, false);
  assert.equal(next.players["2"]?.claimed, true);
  assert.equal(next.players["2"]?.team, "evil");
  assert.equal(next.players["2"]?.registeredDead, true);
  assert.equal(next.players["2"]?.voteToken, false);
  assert.deepEqual(next.players["2"]?.reminders, ["poisoned", "watched"]);
  assert.equal(next.players["2"]?.deadAt?.cause, "debug");

  for (const kind of ["poison", "drunk", "protected"]) {
    assert.ok(
      next.effects.some((effect) => effect.targetId === "2" && effect.kind === kind),
      kind + " effect is added",
    );
  }

  const cleared = applyDebugPlayer(next, "2", {
    ...playerDebugDraft(next, "2")!,
    poisoned: false,
    drunk: false,
    protected: false,
  });

  assert.equal(
    cleared.effects.some((effect) => effect.targetId === "2" && effect.id.startsWith("debug-")),
    false,
    "unchecking removes debug effects",
  );
});

test("setup secrets, outcome and reset helpers keep state valid", () => {
  const state = createGame(7);

  assert.deepEqual(validateState(state), []);

  const bluffs = applyDebugBluffs(state, ["washerwoman", "librarian", "monk"]);

  assert.deepEqual(bluffs.setup.bluffs, ["washerwoman", "librarian", "monk"]);
  assert.deepEqual(bluffs.bluffs, bluffs.setup.bluffs);
  assert.equal(applyDebugHerring(state, "3").setup.herringId, "3");
  assert.equal(applyDebugHerring(state, "3").herringId, "3");
  assert.equal(applyDebugDrunkMask(state, "chef").setup.drunkShownId, "chef");
  assert.deepEqual(applyDebugFabled(state, ["sentinel"]).setup.fabled, ["sentinel"]);
  assert.equal("fabled" in applyDebugFabled(state, []).setup, false);

  const info = applyDebugInfo(state, "washerwoman", {
    roleId: "chef",
    pair: ["1", "2"],
    zero: false,
  });

  assert.deepEqual(info.setup.info.washerwoman, { roleId: "chef", pair: ["1", "2"] });
  assert.deepEqual(
    applyDebugInfo(state, "librarian", { roleId: "", pair: ["", ""], zero: true }).setup.info
      .librarian,
    { zero: true, pair: [] },
  );

  const won = applyDebugWinner(state, "evil", "debug test");

  assert.equal(won.phase, "over");
  assert.equal(won.winner?.team, "evil");
  assert.equal(won.winner?.reason, "debug test");
  assert.equal(applyDebugWinner(won, null, "").winner, null);
  assert.equal(applyDebugWinner(won, null, "").phase, "night");
});
