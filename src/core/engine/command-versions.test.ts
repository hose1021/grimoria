import test from "node:test";
import assert from "node:assert/strict";
import { canonicalState, applyCommand, replay } from "./index.ts";
import { createGame } from "../model/state.ts";
import {
  ATTACK_ORDER_RULESET_VERSION,
  BMR_KILLING_OUTCOME_RULESET_VERSION,
  CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION,
  GAMBLER_GUESS_RULESET_VERSION,
  INNKEEPER_NOTE_RULESET_VERSION,
  LUNATIC_FIRST_PRETEND_RULESET_VERSION,
  MERGED_629_RULESET_VERSION,
  MOONCHILD_REGISTERED_DEAD_RULESET_VERSION,
  RESURRECTED_KNOWING_RULESET_VERSION,
  REVEAL_STEPS_RULESET_VERSION,
  STEP_CHOICE_LOG_RULESET_VERSION,
  SV_DEMON_DEATH_RULESET_VERSION,
  TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION,
  answersZeroForAnyRole,
  buildsFirstNightTinker,
  countsDeclinedWake,
  lunaticFirstNightPretend,
  marksAnyDeathOnTinkerStep,
  marksPithagDeathsOnAnyStep,
  queuesChangeReveals,
  recordsAttackSource,
  recordsDemonAttackSource,
  recordsEvilTwinShown,
  recordsStepChoice,
  rejectsMandatorySkip,
  rejectsRegisteredDeadChoice,
  repeatsDemonWake,
  requiresBmrKillingOutcome,
  requiresGamblerGuess,
  requiresInfoPair,
  requiresTwoGoodNeighbours,
  resolvesDeathsInChosenOrder,
  restrictsSeatOrder,
  resurrectsOnAnyStep,
  validatesOneOfTwoAnswer,
  validatesSvDemonDeath,
  wakesResurrectedKnowing,
  writesTrueInnkeeperNote,
} from "./command-versions.ts";

const CURRENT_IDENTITIES = [
  REVEAL_STEPS_RULESET_VERSION,
  SV_DEMON_DEATH_RULESET_VERSION,
  CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION,
  TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION,
  ATTACK_ORDER_RULESET_VERSION,
  MOONCHILD_REGISTERED_DEAD_RULESET_VERSION,
  GAMBLER_GUESS_RULESET_VERSION,
  INNKEEPER_NOTE_RULESET_VERSION,
  RESURRECTED_KNOWING_RULESET_VERSION,
  LUNATIC_FIRST_PRETEND_RULESET_VERSION,
  BMR_KILLING_OUTCOME_RULESET_VERSION,
  MERGED_629_RULESET_VERSION,
];

// The nine #629 rules, each gated by its own identity. The merged identity
// turns all of them on; the last released identity turns none of them on.
const MERGED_FEATURES = [
  requiresTwoGoodNeighbours,
  countsDeclinedWake,
  resolvesDeathsInChosenOrder,
  rejectsRegisteredDeadChoice,
  requiresGamblerGuess,
  writesTrueInnkeeperNote,
  wakesResurrectedKnowing,
  lunaticFirstNightPretend,
  requiresBmrKillingOutcome,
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

test("both current ruleset identities enable every shared feature predicate", () => {
  for (const version of CURRENT_IDENTITIES) {
    for (const predicate of SHARED_FEATURES) {
      assert.equal(predicate(version), true, version + " must enable " + predicate.name);
    }
    for (const predicate of RETIRED_FEATURES) {
      assert.equal(predicate(version), false, version + " must not enable " + predicate.name);
    }
  }
  assert.notEqual(REVEAL_STEPS_RULESET_VERSION, SV_DEMON_DEATH_RULESET_VERSION);
  assert.notEqual(SV_DEMON_DEATH_RULESET_VERSION, BMR_KILLING_OUTCOME_RULESET_VERSION);
  assert.notEqual(BMR_KILLING_OUTCOME_RULESET_VERSION, MERGED_629_RULESET_VERSION);
});

test("the merged identity enables every #629 rule and the released identity enables none", () => {
  for (const predicate of MERGED_FEATURES) {
    assert.equal(
      predicate(MERGED_629_RULESET_VERSION),
      true,
      predicate.name + " must be on for the merged identity",
    );
    assert.equal(
      predicate(SV_DEMON_DEATH_RULESET_VERSION),
      false,
      predicate.name + " must be off for tb-bmr-snv-2026-12-05.1",
    );
    assert.equal(
      predicate(REVEAL_STEPS_RULESET_VERSION),
      false,
      predicate.name + " must be off for tb-bmr-snv-2026-12-05",
    );
  }
});

test("the outcome rule is the only new behavior the reveal identity does not have", () => {
  assert.equal(validatesSvDemonDeath(REVEAL_STEPS_RULESET_VERSION), false);
  assert.equal(validatesSvDemonDeath(SV_DEMON_DEATH_RULESET_VERSION), true);
  assert.equal(requiresBmrKillingOutcome(SV_DEMON_DEATH_RULESET_VERSION), false);
  assert.equal(requiresBmrKillingOutcome(BMR_KILLING_OUTCOME_RULESET_VERSION), true);
  assert.equal(requiresBmrKillingOutcome(undefined), true, "a direct call uses the current rule");
  assert.equal(validatesSvDemonDeath(undefined), true, "a direct call uses the current rule");
  assert.equal(queuesChangeReveals(STEP_CHOICE_LOG_RULESET_VERSION), false);
  assert.equal(validatesSvDemonDeath(STEP_CHOICE_LOG_RULESET_VERSION), false);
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
