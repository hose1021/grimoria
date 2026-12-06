import test from "node:test";
import assert from "node:assert/strict";
import { canonicalState, applyCommand, replay } from "./index.ts";
import { revealStep } from "./context.ts";
import { revealPartsFor } from "../model/reveal.ts";
import { createGame, playerById } from "../model/state.ts";
import {
  REVEAL_STEPS_RULESET_VERSION,
  RULESET_VERSION,
  STEP_CHOICE_LOG_RULESET_VERSION,
  SUPPORTED_RULESET_VERSIONS,
  SV_COMMAND_CONTRACTS_RULESET_VERSION,
  SV_DEMON_DEATH_RULESET_VERSION,
  TOKEN_REVEALS_RULESET_VERSION,
  answersZeroForAnyRole,
  buildsFirstNightTinker,
  enforcesSvCommandContracts,
  marksAnyDeathOnTinkerStep,
  marksPithagDeathsOnAnyStep,
  queuesChangeReveals,
  queuesTokenReveals,
  recordsAttackSource,
  recordsDemonAttackSource,
  recordsEvilTwinShown,
  recordsStepChoice,
  refusesKlutzChoiceAtNight,
  rejectsMandatorySkip,
  repeatsDemonWake,
  requiresInfoPair,
  requiresSweetheartDeathChoice,
  restrictsSeatOrder,
  resurrectsOnAnyStep,
  validatesOneOfTwoAnswer,
  validatesSvDemonDeath,
  freezesRevealParts,
} from "./command-versions.ts";

const CURRENT_IDENTITIES = [
  REVEAL_STEPS_RULESET_VERSION,
  SV_DEMON_DEATH_RULESET_VERSION,
  SV_COMMAND_CONTRACTS_RULESET_VERSION,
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

test("the command-contract identity is the only one that enforces the four audited contracts", () => {
  assert.equal(RULESET_VERSION, SV_COMMAND_CONTRACTS_RULESET_VERSION);
  assert.equal(SUPPORTED_RULESET_VERSIONS.has(SV_COMMAND_CONTRACTS_RULESET_VERSION), true);
  assert.equal(enforcesSvCommandContracts(SV_COMMAND_CONTRACTS_RULESET_VERSION), true);
  assert.equal(enforcesSvCommandContracts(undefined), true, "a direct call uses the current rule");
  assert.equal(requiresSweetheartDeathChoice(SV_COMMAND_CONTRACTS_RULESET_VERSION), true);
  assert.equal(
    requiresSweetheartDeathChoice(undefined),
    true,
    "a direct call uses the current rule",
  );
  assert.equal(refusesKlutzChoiceAtNight(SV_COMMAND_CONTRACTS_RULESET_VERSION), true);
  assert.equal(refusesKlutzChoiceAtNight(undefined), true, "a direct call uses the current rule");
  for (const version of [
    REVEAL_STEPS_RULESET_VERSION,
    SV_DEMON_DEATH_RULESET_VERSION,
    STEP_CHOICE_LOG_RULESET_VERSION,
  ]) {
    assert.equal(enforcesSvCommandContracts(version), false, version);
    assert.equal(requiresSweetheartDeathChoice(version), false, version);
    assert.equal(refusesKlutzChoiceAtNight(version), false, version);
  }
});

test("the freeze rule is the only behavior the token identity adds", () => {
  assert.equal(freezesRevealParts(undefined), true, "a direct call uses the current rule");
  assert.equal(freezesRevealParts(TOKEN_REVEALS_RULESET_VERSION), true);
  assert.equal(freezesRevealParts(REVEAL_STEPS_RULESET_VERSION), false);
  assert.equal(freezesRevealParts(SV_DEMON_DEATH_RULESET_VERSION), false);
});

test("the reveal writer freezes a card only under the identity that introduced the field", () => {
  // `manualCorrection` queues no reveal, so the payload has to be proven at the
  // writer: the same call under an older identity must not add the field, and
  // the card must still derive from the state at the table.
  const state = createGame(8);
  state.players["1"]!.roleId = "soldier";
  state.players["1"]!.team = "good";
  const player = playerById(state, "1")!;
  const frozen = revealStep(state, "youare", player, 1.05, [], TOKEN_REVEALS_RULESET_VERSION);
  assert.ok(frozen.revealParts?.length, "the current identity freezes the card");
  for (const version of [REVEAL_STEPS_RULESET_VERSION, SV_DEMON_DEATH_RULESET_VERSION]) {
    const legacy = revealStep(state, "youare", player, 1.05, [], version);
    assert.equal(legacy.revealParts, undefined, version + " records no frozen payload");
    assert.ok(revealPartsFor(state, legacy, player)?.length, version + " still derives the card");
  }
});

test("the split identities compose: a new game gets both fixes, each older journal keeps one", () => {
  assert.equal(RULESET_VERSION, SV_COMMAND_CONTRACTS_RULESET_VERSION);
  assert.notEqual(TOKEN_REVEALS_RULESET_VERSION, SV_COMMAND_CONTRACTS_RULESET_VERSION);
  for (const version of [undefined, SV_COMMAND_CONTRACTS_RULESET_VERSION]) {
    assert.equal(queuesTokenReveals(version), true, "token reveals for " + version);
    assert.equal(enforcesSvCommandContracts(version), true, "command contracts for " + version);
    assert.equal(freezesRevealParts(version), true, "frozen cards for " + version);
  }
  assert.equal(queuesTokenReveals(TOKEN_REVEALS_RULESET_VERSION), true);
  assert.equal(freezesRevealParts(TOKEN_REVEALS_RULESET_VERSION), true);
  assert.equal(enforcesSvCommandContracts(TOKEN_REVEALS_RULESET_VERSION), false);
  assert.equal(queuesTokenReveals(SV_DEMON_DEATH_RULESET_VERSION), false);
  assert.equal(freezesRevealParts(SV_DEMON_DEATH_RULESET_VERSION), false);
  assert.equal(enforcesSvCommandContracts(SV_DEMON_DEATH_RULESET_VERSION), false);
  assert.equal(validatesSvDemonDeath(SV_COMMAND_CONTRACTS_RULESET_VERSION), true);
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
