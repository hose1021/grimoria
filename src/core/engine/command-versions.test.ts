import test from "node:test";
import assert from "node:assert/strict";
import { canonicalState, applyCommand, replay } from "./index.ts";
import { createGame } from "../model/state.ts";
import {
  REVEAL_STEPS_RULESET_VERSION,
  STEP_CHOICE_LOG_RULESET_VERSION,
  SV_DEMON_DEATH_RULESET_VERSION,
  TOKEN_REVEALS_RULESET_VERSION,
  answersZeroForAnyRole,
  buildsFirstNightTinker,
  marksAnyDeathOnTinkerStep,
  marksPithagDeathsOnAnyStep,
  queuesChangeReveals,
  queuesTokenReveals,
  recordsAttackSource,
  recordsDemonAttackSource,
  recordsEvilTwinShown,
  recordsStepChoice,
  rejectsMandatorySkip,
  repeatsDemonWake,
  requiresInfoPair,
  restrictsSeatOrder,
  resurrectsOnAnyStep,
  validatesOneOfTwoAnswer,
  validatesSvDemonDeath,
  freezesRevealParts,
} from "./command-versions.ts";

const CURRENT_IDENTITIES = [
  REVEAL_STEPS_RULESET_VERSION,
  SV_DEMON_DEATH_RULESET_VERSION,
  TOKEN_REVEALS_RULESET_VERSION,
];

const SHARED_FEATURES = [
  requiresInfoPair,
  recordsAttackSource,
  recordsDemonAttackSource,
  recordsStepChoice,
  rejectsMandatorySkip,
  restrictsSeatOrder,
  buildsFirstNightTinker,
  validatesOneOfTwoAnswer,
  recordsEvilTwinShown,
  queuesChangeReveals,
];

const RETIRED_FEATURES = [
  repeatsDemonWake,
  marksAnyDeathOnTinkerStep,
  marksPithagDeathsOnAnyStep,
  resurrectsOnAnyStep,
  answersZeroForAnyRole,
];

test("every current ruleset identity enables every shared feature predicate", () => {
  for (const version of CURRENT_IDENTITIES) {
    for (const predicate of SHARED_FEATURES) {
      assert.equal(predicate(version), true, version + " must enable " + predicate.name);
    }
    for (const predicate of RETIRED_FEATURES) {
      assert.equal(predicate(version), false, version + " must not enable " + predicate.name);
    }
  }
  assert.equal(new Set(CURRENT_IDENTITIES).size, CURRENT_IDENTITIES.length);
  assert.equal(queuesTokenReveals(REVEAL_STEPS_RULESET_VERSION), false);
  assert.equal(queuesTokenReveals(SV_DEMON_DEATH_RULESET_VERSION), false);
  assert.equal(queuesTokenReveals(TOKEN_REVEALS_RULESET_VERSION), true);
});

test("the outcome rule is the only new behavior the reveal identity does not have", () => {
  assert.equal(validatesSvDemonDeath(REVEAL_STEPS_RULESET_VERSION), false);
  assert.equal(validatesSvDemonDeath(SV_DEMON_DEATH_RULESET_VERSION), true);
  assert.equal(validatesSvDemonDeath(TOKEN_REVEALS_RULESET_VERSION), true);
  assert.equal(validatesSvDemonDeath(undefined), true, "a direct call uses the current rule");
  assert.equal(queuesChangeReveals(STEP_CHOICE_LOG_RULESET_VERSION), false);
  assert.equal(queuesTokenReveals(STEP_CHOICE_LOG_RULESET_VERSION), false);
  assert.equal(validatesSvDemonDeath(STEP_CHOICE_LOG_RULESET_VERSION), false);
});

test("the freeze rule is the only behavior the token identity adds", () => {
  assert.equal(freezesRevealParts(undefined), true, "a direct call uses the current rule");
  assert.equal(freezesRevealParts(TOKEN_REVEALS_RULESET_VERSION), true);
  assert.equal(freezesRevealParts(REVEAL_STEPS_RULESET_VERSION), false);
  assert.equal(freezesRevealParts(SV_DEMON_DEATH_RULESET_VERSION), false);
});

test("a change-reveal journal recorded before the freeze rule replays without the field", () => {
  // A journal recorded under an older identity queued its reveals with no
  // frozen payload. Replay must rebuild exactly that shape, or journal
  // integrity refuses the save and undo is disabled.
  for (const version of [REVEAL_STEPS_RULESET_VERSION, SV_DEMON_DEATH_RULESET_VERSION]) {
    const state = createGame(8);
    const result = applyCommand(
      state,
      {
        id: "legacy-freeze-" + version,
        type: "manualCorrection",
        payload: {
          change: { kind: "role", playerId: "1", value: "soldier", reason: "version matrix" },
        },
        rulesetVersion: version,
      },
      undefined,
    );
    assert.equal(result.status, "allowed", version + ": " + JSON.stringify(result));
    const replayed = replay(state.journal);
    assert.equal(replayed.ok, true, version + ": " + (replayed.ok ? "" : replayed.error));
    if (!replayed.ok) continue;
    assert.deepEqual(
      canonicalState(replayed.state),
      canonicalState(state),
      version + " replays to its canonical state, with no frozen payload added",
    );
  }
});

test("a journal recorded under either current identity replays deterministically", () => {
  for (const version of CURRENT_IDENTITIES) {
    const state = createGame(5);
    const result = applyCommand(state, {
      id: "replay-" + version,
      type: "manualCorrection",
      payload: {
        change: { kind: "alive", playerId: "1", value: false, reason: "version matrix" },
      },
      rulesetVersion: version,
    });
    assert.equal(result.status, "allowed", version + ": " + JSON.stringify(result));
    assert.equal(state.journal?.entries.at(-1)?.rulesetVersion, version);
    const replayed = replay(state.journal);
    assert.equal(replayed.ok, true, version + ": " + (replayed.ok ? "" : replayed.error));
    if (!replayed.ok) continue;
    assert.deepEqual(
      canonicalState(replayed.state),
      canonicalState(state),
      version + " replays to its canonical state",
    );
  }
});
