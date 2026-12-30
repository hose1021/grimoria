import test from "node:test";
import assert from "node:assert/strict";
import { canonicalState, applyCommand, replay } from "./index.ts";
import { revealStep } from "./context.ts";
import { revealPartsFor } from "../model/reveal.ts";
import { createGame, playerById } from "../model/state.ts";
import {
  ALHADIKHIA_IMPAIRMENT_RULESET_VERSION,
  recordsAlHadikhiaTargetsOnly,
  suppressesImpairedAlHadikhia,
  ATTACK_ORDER_RULESET_VERSION,
  BMR_KILLING_OUTCOME_RULESET_VERSION,
  CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION,
  GAMBLER_GUESS_RULESET_VERSION,
  GAMBLER_REGISTRATION_RULESET_VERSION,
  HARPY_MADNESS_RULESET_VERSION,
  DEMON_PROTECTION_RULESET_VERSION,
  VIGORMORTIS_MONK_CHOICE_RULESET_VERSION,
  keepsMonkProtectedVigormortisChoices,
  PUKKA_PROTECTED_POISON_RULESET_VERSION,
  BOUNTY_HUNTER_VORTOX_RULESET_VERSION,
  MIXED_REPLACEMENT_WAKE_RULESET_VERSION,
  PITHAG_DEATH_SOURCE_RULESET_VERSION,
  BALLOONIST_VORTOX_RULESET_VERSION,
  CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION,
  LILMONSTA_HOLDER_SKIP_RULESET_VERSION,
  LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION,
  GOBLIN_NOMINATION_RULESET_VERSION,
  WIDOW_SELF_POISON_RULESET_VERSION,
  CANNIBAL_ALIGNMENT_RULESET_VERSION,
  SENTINEL_RULESET_VERSION,
  WIDOW_SOURCE_LOSS_RULESET_VERSION,
  REVOLUTIONARY_RULESET_VERSION,
  ACQUIRED_WIDOW_RULESET_VERSION,
  BMR_FIRST_DEATH_RULESET_VERSION,
  SOBER_INFORMATION_RULESET_VERSION,
  PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION,
  BMR_AUDIT_COMBINED_RULESET_VERSION,
  ABILITY_LIFECYCLE_RULESET_VERSION,
  CATFISHING_ACQUISITION_RULESET_VERSION,
  CHATASTROPHE_LUNATIC_RULESET_VERSION,
  TRAVELLER_EXILE_RULESET_VERSION,
  CORRECTED_VIGORMORTIS_RULESET_VERSION,
  VIGORMORTIS_INSTANCE_RULESET_VERSION,
  endsVigormortisRetentionOnAbilityLoss,
  reconcilesVigormortisAfterCorrection,
  limitsTravellerExile,
  chatastropheLunaticPhraseOnly,
  nativeCatfishingAcquisition,
  resetsReacquiredSvAbility,
  clearsPersistentAbilityOnLoss,
  usesBmrGoonAttackPrefix,
  resolvesShabalothRegurgitationFirst,
  resolvesGrandmotherAtDeath,
  suppressesImpairedLunaticReport,
  allowsAllPitHagDemonOutcomes,
  enforcesSoberInformation,
  enforcesVerifiedExecution,
  validatesMayorRedirectTarget,
  resolvesBmrFirstDeath,
  wakesAcquiredWidow,
  supportsRevolutionary,
  clearsWidowPoisonOnAbilityLoss,
  usesCannibalAlignment,
  preservesFabled,
  suppressesWidowSelfPoisonNotice,
  refusesLilMonstaHolderSkip,
  requiresLilMonstaMarionetteNeighbor,
  requiresGoblinNomination,
  attributesPitHagDeaths,
  filtersBalloonistAnswers,
  requiresCreatedDemonSource,
  filtersBountyHunterAnswers,
  usesMixedReplacementOrder,
  protectsFromDemonHarm,
  reconcilesProtectedPukkaPoison,
  INNKEEPER_NOTE_RULESET_VERSION,
  LUNATIC_FIRST_PRETEND_RULESET_VERSION,
  MOONCHILD_REGISTERED_DEAD_RULESET_VERSION,
  RESURRECTED_KNOWING_RULESET_VERSION,
  REVEAL_STEPS_RULESET_VERSION,
  RULESET_VERSION,
  STEP_CHOICE_LOG_RULESET_VERSION,
  SV_COMMAND_CONTRACTS_RULESET_VERSION,
  SV_DEMON_DEATH_RULESET_VERSION,
  FULL_RULESET_VERSION,
  RULE_FOLLOWUPS_RULESET_VERSION,
  GOON_ALIGNMENT_RULESET_VERSION,
  MOONCHILD_ANNOUNCEMENT_RULESET_VERSION,
  GODFATHER_RETURN_CARD_RULESET_VERSION,
  LATE_TWIN_WIN_RULESET_VERSION,
  SEAMSTRESS_REGISTRATION_RULESET_VERSION,
  REGISTERED_DEAD_NOMINATOR_RULESET_VERSION,
  SV_MAYOR_REDIRECT_RULESET_VERSION,
  SAVANT_VISIT_HISTORY_RULESET_VERSION,
  JUGGLER_HOLDER_DAY_RULESET_VERSION,
  BORROWED_MINSTREL_RULESET_VERSION,
  MIXED_AND_DAY_ACTION_RULESET_VERSION,
  MINSTREL_EXECUTION_CYCLE_RULESET_VERSION,
  VORTOX_FALSE_FOREIGN_INFO_RULESET_VERSION,
  WITCH_EFFECT_NIGHT_RULESET_VERSION,
  keepsLatestSavantVisit,
  perHolderJugglerDays,
  refusesRegisteredDeadNominator,
  resolvesSvMayorRedirect,
  triggersBorrowedMinstrel,
  SUPPORTED_RULESET_VERSIONS,
  LIBRARIAN_WAKE_ZERO_RULESET_VERSION,
  defersUnpairedTwinWin,
  revalidatesLibrarianZero,
  showsReturnedGodfatherCard,
  requiresMoonchildAnnouncementDay,
  queuesGoonAlignmentReveal,
  MATHEMATICIAN_HOLDERS_RULESET_VERSION,
  DAY_SWEETHEART_RULESET_VERSION,
  excludesOnlyOwnMathematicianMark,
  resolvesDaySweetheart,
  MIDGAME_TWIN_REVEALS_RULESET_VERSION,
  queuesMidgameTwinReveals,
  TOKEN_REVEALS_RULESET_VERSION,
  TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION,
  answersZeroForAnyRole,
  buildsFirstNightTinker,
  countsDeclinedWake,
  enforcesSvCommandContracts,
  lunaticFirstNightPretend,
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
  rejectsRegisteredDeadChoice,
  repeatsDemonWake,
  requiresBmrKillingOutcome,
  requiresGamblerGuess,
  requiresInfoPair,
  requiresSweetheartDeathChoice,
  requiresTwoGoodNeighbours,
  resolvesDeathsInChosenOrder,
  restrictsSeatOrder,
  resurrectsOnAnyStep,
  validatesOneOfTwoAnswer,
  validatesSvDemonDeath,
  freezesRevealParts,
  queuesCreatedDemonWake,
  readsRegisteredLife,
  refusesDeadDemonInBarberPair,
  requiresSourceCharacter,
  requiresWorkingLedgerClear,
  wakesResurrectedKnowing,
  writesTrueInnkeeperNote,
} from "./command-versions.ts";

const BRANCH_IDENTITIES = [
  SV_MAYOR_REDIRECT_RULESET_VERSION,
  SAVANT_VISIT_HISTORY_RULESET_VERSION,
  JUGGLER_HOLDER_DAY_RULESET_VERSION,
  BORROWED_MINSTREL_RULESET_VERSION,
  MIXED_AND_DAY_ACTION_RULESET_VERSION,
  MINSTREL_EXECUTION_CYCLE_RULESET_VERSION,
  VORTOX_FALSE_FOREIGN_INFO_RULESET_VERSION,
  WITCH_EFFECT_NIGHT_RULESET_VERSION,
  GAMBLER_REGISTRATION_RULESET_VERSION,
];

const CURRENT_IDENTITIES = [
  REVEAL_STEPS_RULESET_VERSION,
  SV_DEMON_DEATH_RULESET_VERSION,
  SV_COMMAND_CONTRACTS_RULESET_VERSION,
  TOKEN_REVEALS_RULESET_VERSION,
  CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION,
  TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION,
  ATTACK_ORDER_RULESET_VERSION,
  MOONCHILD_REGISTERED_DEAD_RULESET_VERSION,
  GAMBLER_GUESS_RULESET_VERSION,
  INNKEEPER_NOTE_RULESET_VERSION,
  RESURRECTED_KNOWING_RULESET_VERSION,
  LUNATIC_FIRST_PRETEND_RULESET_VERSION,
  BMR_KILLING_OUTCOME_RULESET_VERSION,
  FULL_RULESET_VERSION,
  MATHEMATICIAN_HOLDERS_RULESET_VERSION,
  DAY_SWEETHEART_RULESET_VERSION,
  MIDGAME_TWIN_REVEALS_RULESET_VERSION,
  RULE_FOLLOWUPS_RULESET_VERSION,
  GOON_ALIGNMENT_RULESET_VERSION,
  MOONCHILD_ANNOUNCEMENT_RULESET_VERSION,
  GODFATHER_RETURN_CARD_RULESET_VERSION,
  SEAMSTRESS_REGISTRATION_RULESET_VERSION,
  REGISTERED_DEAD_NOMINATOR_RULESET_VERSION,
  HARPY_MADNESS_RULESET_VERSION,
  DEMON_PROTECTION_RULESET_VERSION,
  VIGORMORTIS_MONK_CHOICE_RULESET_VERSION,
  PUKKA_PROTECTED_POISON_RULESET_VERSION,
  ALHADIKHIA_IMPAIRMENT_RULESET_VERSION,
  BOUNTY_HUNTER_VORTOX_RULESET_VERSION,
  MIXED_REPLACEMENT_WAKE_RULESET_VERSION,
  PITHAG_DEATH_SOURCE_RULESET_VERSION,
  BALLOONIST_VORTOX_RULESET_VERSION,
  CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION,
  LILMONSTA_HOLDER_SKIP_RULESET_VERSION,
  LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION,
  GOBLIN_NOMINATION_RULESET_VERSION,
  WIDOW_SELF_POISON_RULESET_VERSION,
  CANNIBAL_ALIGNMENT_RULESET_VERSION,
  SENTINEL_RULESET_VERSION,
  WIDOW_SOURCE_LOSS_RULESET_VERSION,
  REVOLUTIONARY_RULESET_VERSION,
  ...BRANCH_IDENTITIES,
];

// The one identity a new game writes today. The list above names every
// identity whose own rule stays on, so a successor never drops one silently.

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
  assert.notEqual(REVEAL_STEPS_RULESET_VERSION, SV_DEMON_DEATH_RULESET_VERSION);
  assert.notEqual(SV_DEMON_DEATH_RULESET_VERSION, BMR_KILLING_OUTCOME_RULESET_VERSION);
  assert.notEqual(BMR_KILLING_OUTCOME_RULESET_VERSION, SV_COMMAND_CONTRACTS_RULESET_VERSION);
  assert.notEqual(SV_COMMAND_CONTRACTS_RULESET_VERSION, FULL_RULESET_VERSION);
});

test("the full identity enables every #629 rule, while .11 and the token identity enable none", () => {
  for (const predicate of MERGED_FEATURES) {
    assert.equal(
      predicate(FULL_RULESET_VERSION),
      true,
      predicate.name + " must be on for the full build",
    );
    assert.equal(
      predicate(SV_COMMAND_CONTRACTS_RULESET_VERSION),
      false,
      predicate.name + " must be off for the #630 identity tb-bmr-snv-2026-12-06.11",
    );
    assert.equal(
      predicate(TOKEN_REVEALS_RULESET_VERSION),
      false,
      predicate.name + " must be off for the #626 identity tb-bmr-snv-2026-12-06",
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

test(".11 keeps the #630 contracts without the #629 rules, and 2026-12-06 keeps only the token reveals", () => {
  for (const predicate of [
    enforcesSvCommandContracts,
    requiresSweetheartDeathChoice,
    refusesKlutzChoiceAtNight,
    refusesDeadDemonInBarberPair,
    requiresSourceCharacter,
    queuesCreatedDemonWake,
    readsRegisteredLife,
    requiresWorkingLedgerClear,
  ]) {
    assert.equal(
      predicate(SV_COMMAND_CONTRACTS_RULESET_VERSION),
      true,
      predicate.name + " must be on for the #630 identity",
    );
    assert.equal(
      predicate(TOKEN_REVEALS_RULESET_VERSION),
      false,
      predicate.name + " must be off for the #626 identity",
    );
  }

  for (const predicate of [queuesTokenReveals, freezesRevealParts]) {
    assert.equal(predicate(TOKEN_REVEALS_RULESET_VERSION), true, predicate.name + " at 12-06");
    assert.equal(predicate(SV_COMMAND_CONTRACTS_RULESET_VERSION), true, predicate.name + " at .11");
  }
});

test("the outcome rule is the only new behavior the reveal identity does not have", () => {
  assert.equal(validatesSvDemonDeath(REVEAL_STEPS_RULESET_VERSION), false);
  assert.equal(validatesSvDemonDeath(SV_DEMON_DEATH_RULESET_VERSION), true);
  assert.equal(validatesSvDemonDeath(TOKEN_REVEALS_RULESET_VERSION), true);
  assert.equal(requiresBmrKillingOutcome(SV_DEMON_DEATH_RULESET_VERSION), false);
  assert.equal(requiresBmrKillingOutcome(BMR_KILLING_OUTCOME_RULESET_VERSION), true);
  assert.equal(requiresBmrKillingOutcome(undefined), true, "a direct call uses the current rule");
  assert.equal(validatesSvDemonDeath(undefined), true, "a direct call uses the current rule");
  assert.equal(queuesChangeReveals(STEP_CHOICE_LOG_RULESET_VERSION), false);
  assert.equal(queuesTokenReveals(STEP_CHOICE_LOG_RULESET_VERSION), false);
  assert.equal(validatesSvDemonDeath(STEP_CHOICE_LOG_RULESET_VERSION), false);
});

test("the command-contract identity is the only one that enforces the four audited contracts", () => {
  assert.equal(RULESET_VERSION, VIGORMORTIS_INSTANCE_RULESET_VERSION);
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
  assert.equal(RULESET_VERSION, VIGORMORTIS_INSTANCE_RULESET_VERSION);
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

test("the full identity turns on every merged fix, and the released identities turn them off", () => {
  assert.equal(RULESET_VERSION, VIGORMORTIS_INSTANCE_RULESET_VERSION);

  const everyFix = [
    ...MERGED_FEATURES,
    enforcesSvCommandContracts,
    requiresSweetheartDeathChoice,
    refusesKlutzChoiceAtNight,
    refusesDeadDemonInBarberPair,
    requiresSourceCharacter,
    queuesCreatedDemonWake,
    readsRegisteredLife,
    requiresWorkingLedgerClear,
    queuesTokenReveals,
    freezesRevealParts,
  ];

  for (const predicate of everyFix) {
    assert.equal(
      predicate(FULL_RULESET_VERSION),
      true,
      predicate.name + " must be on for tb-bmr-snv-2026-12-06.12",
    );
    assert.equal(predicate(RULESET_VERSION), true, predicate.name + " must remain on today");
    assert.equal(predicate(undefined), true, predicate.name + " must be on for a direct call");
    assert.equal(
      predicate(REVEAL_STEPS_RULESET_VERSION),
      false,
      predicate.name + " must be off for tb-bmr-snv-2026-12-05",
    );
    assert.equal(
      predicate(SV_DEMON_DEATH_RULESET_VERSION),
      false,
      predicate.name + " must be off for tb-bmr-snv-2026-12-05.1",
    );
  }
});

test("safe-from-Demon protection is on only for the new identity and direct calls", () => {
  assert.equal(protectsFromDemonHarm(undefined), true);
  assert.equal(protectsFromDemonHarm(PUKKA_PROTECTED_POISON_RULESET_VERSION), true);
  assert.equal(protectsFromDemonHarm(DEMON_PROTECTION_RULESET_VERSION), true);
  assert.equal(protectsFromDemonHarm(VIGORMORTIS_MONK_CHOICE_RULESET_VERSION), true);
  assert.equal(protectsFromDemonHarm(HARPY_MADNESS_RULESET_VERSION), false);
  assert.equal(protectsFromDemonHarm(FULL_RULESET_VERSION), false);
  assert.equal(keepsMonkProtectedVigormortisChoices(undefined), true);
  assert.equal(keepsMonkProtectedVigormortisChoices(VIGORMORTIS_MONK_CHOICE_RULESET_VERSION), true);
  assert.equal(keepsMonkProtectedVigormortisChoices(PUKKA_PROTECTED_POISON_RULESET_VERSION), true);
  assert.equal(keepsMonkProtectedVigormortisChoices(DEMON_PROTECTION_RULESET_VERSION), false);
  assert.equal(keepsMonkProtectedVigormortisChoices(HARPY_MADNESS_RULESET_VERSION), false);
  assert.equal(RULESET_VERSION, VIGORMORTIS_INSTANCE_RULESET_VERSION);
  assert.equal(PUKKA_PROTECTED_POISON_RULESET_VERSION, "tb-bmr-snv-2026-12-16.2");
});

test("only new commands demand a false Bounty Hunter seat under Vortox", () => {
  assert.equal(BOUNTY_HUNTER_VORTOX_RULESET_VERSION, "tb-bmr-snv-2026-12-17.1");
  assert.equal(filtersBountyHunterAnswers(undefined), true);

  for (const version of SUPPORTED_RULESET_VERSIONS) {
    assert.equal(
      filtersBountyHunterAnswers(version),
      version === BOUNTY_HUNTER_VORTOX_RULESET_VERSION ||
        version === MIXED_REPLACEMENT_WAKE_RULESET_VERSION ||
        version === PITHAG_DEATH_SOURCE_RULESET_VERSION ||
        version === BALLOONIST_VORTOX_RULESET_VERSION ||
        version === CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION ||
        version === LILMONSTA_HOLDER_SKIP_RULESET_VERSION ||
        version === LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION ||
        version === GOBLIN_NOMINATION_RULESET_VERSION ||
        version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  }

  assert.equal(reconcilesProtectedPukkaPoison(RULESET_VERSION), true);
});

test("standing Pukka poison obeys protection only from the successor identity", () => {
  assert.equal(reconcilesProtectedPukkaPoison(undefined), true);
  assert.equal(reconcilesProtectedPukkaPoison(PUKKA_PROTECTED_POISON_RULESET_VERSION), true);
  assert.equal(reconcilesProtectedPukkaPoison(VIGORMORTIS_MONK_CHOICE_RULESET_VERSION), false);
  assert.equal(reconcilesProtectedPukkaPoison(DEMON_PROTECTION_RULESET_VERSION), false);
  assert.equal(reconcilesProtectedPukkaPoison(HARPY_MADNESS_RULESET_VERSION), false);
});

test("a late Twin introduction is enabled only for new commands", () => {
  assert.equal(queuesMidgameTwinReveals(FULL_RULESET_VERSION), false);
  assert.equal(queuesMidgameTwinReveals(MIDGAME_TWIN_REVEALS_RULESET_VERSION), true);
  assert.equal(queuesMidgameTwinReveals(undefined), true);
});

test("standalone rule identities never acquire another follow-up, while .16 enables all three", () => {
  const predicates = [
    excludesOnlyOwnMathematicianMark,
    resolvesDaySweetheart,
    queuesMidgameTwinReveals,
  ];

  const cases = [
    [FULL_RULESET_VERSION, [false, false, false]],
    [MATHEMATICIAN_HOLDERS_RULESET_VERSION, [true, false, false]],
    [DAY_SWEETHEART_RULESET_VERSION, [false, true, false]],
    [MIDGAME_TWIN_REVEALS_RULESET_VERSION, [false, false, true]],
    [RULE_FOLLOWUPS_RULESET_VERSION, [true, true, true]],
    [RULESET_VERSION, [true, true, true]],
  ] as const;

  for (const [version, expected] of cases) {
    assert.deepEqual(
      predicates.map((predicate) => predicate(version)),
      expected,
      version,
    );
  }
});

test("the Goon alignment card is enabled from .17, but not .16 or earlier rule identities", () => {
  for (const version of CURRENT_IDENTITIES) {
    assert.equal(
      queuesGoonAlignmentReveal(version),
      version === GOON_ALIGNMENT_RULESET_VERSION ||
        version === MOONCHILD_ANNOUNCEMENT_RULESET_VERSION ||
        version === GODFATHER_RETURN_CARD_RULESET_VERSION ||
        version === SEAMSTRESS_REGISTRATION_RULESET_VERSION ||
        version === REGISTERED_DEAD_NOMINATOR_RULESET_VERSION ||
        version === HARPY_MADNESS_RULESET_VERSION ||
        version === DEMON_PROTECTION_RULESET_VERSION ||
        version === VIGORMORTIS_MONK_CHOICE_RULESET_VERSION ||
        version === PUKKA_PROTECTED_POISON_RULESET_VERSION ||
        version === ALHADIKHIA_IMPAIRMENT_RULESET_VERSION ||
        version === BOUNTY_HUNTER_VORTOX_RULESET_VERSION ||
        version === MIXED_REPLACEMENT_WAKE_RULESET_VERSION ||
        version === PITHAG_DEATH_SOURCE_RULESET_VERSION ||
        version === BALLOONIST_VORTOX_RULESET_VERSION ||
        version === CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION ||
        version === LILMONSTA_HOLDER_SKIP_RULESET_VERSION ||
        version === LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION ||
        version === GOBLIN_NOMINATION_RULESET_VERSION ||
        version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION ||
        BRANCH_IDENTITIES.includes(version),
      version,
    );
  }

  assert.equal(queuesGoonAlignmentReveal(undefined), true);
});

test("the Moonchild limit starts at .18 and stays enabled today", () => {
  assert.equal(requiresMoonchildAnnouncementDay(undefined), true);

  for (const version of CURRENT_IDENTITIES) {
    assert.equal(
      requiresMoonchildAnnouncementDay(version),
      version === MOONCHILD_ANNOUNCEMENT_RULESET_VERSION ||
        version === GODFATHER_RETURN_CARD_RULESET_VERSION ||
        version === SEAMSTRESS_REGISTRATION_RULESET_VERSION ||
        version === REGISTERED_DEAD_NOMINATOR_RULESET_VERSION ||
        version === HARPY_MADNESS_RULESET_VERSION ||
        version === DEMON_PROTECTION_RULESET_VERSION ||
        version === VIGORMORTIS_MONK_CHOICE_RULESET_VERSION ||
        version === PUKKA_PROTECTED_POISON_RULESET_VERSION ||
        version === ALHADIKHIA_IMPAIRMENT_RULESET_VERSION ||
        version === BOUNTY_HUNTER_VORTOX_RULESET_VERSION ||
        version === MIXED_REPLACEMENT_WAKE_RULESET_VERSION ||
        version === PITHAG_DEATH_SOURCE_RULESET_VERSION ||
        version === BALLOONIST_VORTOX_RULESET_VERSION ||
        version === CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION ||
        version === LILMONSTA_HOLDER_SKIP_RULESET_VERSION ||
        version === LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION ||
        version === GOBLIN_NOMINATION_RULESET_VERSION ||
        version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION ||
        BRANCH_IDENTITIES.includes(version),
      version,
    );
  }
});

test("the returned Godfather card is gated to the new identity", () => {
  assert.equal(showsReturnedGodfatherCard(undefined), true);

  for (const version of CURRENT_IDENTITIES) {
    assert.equal(
      showsReturnedGodfatherCard(version),
      version === GODFATHER_RETURN_CARD_RULESET_VERSION ||
        version === SEAMSTRESS_REGISTRATION_RULESET_VERSION ||
        version === REGISTERED_DEAD_NOMINATOR_RULESET_VERSION ||
        version === HARPY_MADNESS_RULESET_VERSION ||
        version === DEMON_PROTECTION_RULESET_VERSION ||
        version === VIGORMORTIS_MONK_CHOICE_RULESET_VERSION ||
        version === PUKKA_PROTECTED_POISON_RULESET_VERSION ||
        version === ALHADIKHIA_IMPAIRMENT_RULESET_VERSION ||
        version === BOUNTY_HUNTER_VORTOX_RULESET_VERSION ||
        version === MIXED_REPLACEMENT_WAKE_RULESET_VERSION ||
        version === PITHAG_DEATH_SOURCE_RULESET_VERSION ||
        version === BALLOONIST_VORTOX_RULESET_VERSION ||
        version === CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION ||
        version === LILMONSTA_HOLDER_SKIP_RULESET_VERSION ||
        version === LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION ||
        version === GOBLIN_NOMINATION_RULESET_VERSION ||
        version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION ||
        BRANCH_IDENTITIES.includes(version),
      version,
    );
  }
});

test("wake-time Librarian validation is new and inherits every previous rule", () => {
  assert.equal(revalidatesLibrarianZero(GODFATHER_RETURN_CARD_RULESET_VERSION), false);
  assert.equal(revalidatesLibrarianZero(RULESET_VERSION), true);
  assert.equal(revalidatesLibrarianZero(undefined), true);

  for (const predicate of [
    showsReturnedGodfatherCard,
    requiresMoonchildAnnouncementDay,
    queuesGoonAlignmentReveal,
    queuesMidgameTwinReveals,
    resolvesDaySweetheart,
    excludesOnlyOwnMathematicianMark,
  ]) {
    assert.equal(predicate(GODFATHER_RETURN_CARD_RULESET_VERSION), true, predicate.name);
    assert.equal(predicate(RULESET_VERSION), true, predicate.name);
  }
});

test("the late-twin ruleset and its successors defer the no-Demon win for an unpaired Evil Twin", () => {
  assert.equal(defersUnpairedTwinWin(RULESET_VERSION), true);
  assert.equal(defersUnpairedTwinWin(LATE_TWIN_WIN_RULESET_VERSION), true);
  assert.equal(defersUnpairedTwinWin(LIBRARIAN_WAKE_ZERO_RULESET_VERSION), false);
});

test("the registered-dead nominator check stays enabled for later rulesets", () => {
  assert.equal(refusesRegisteredDeadNominator(undefined), true);

  for (const version of SUPPORTED_RULESET_VERSIONS) {
    assert.equal(
      refusesRegisteredDeadNominator(version),
      version === REGISTERED_DEAD_NOMINATOR_RULESET_VERSION ||
        version === HARPY_MADNESS_RULESET_VERSION ||
        version === DEMON_PROTECTION_RULESET_VERSION ||
        version === VIGORMORTIS_MONK_CHOICE_RULESET_VERSION ||
        version === PUKKA_PROTECTED_POISON_RULESET_VERSION ||
        version === ALHADIKHIA_IMPAIRMENT_RULESET_VERSION ||
        version === BOUNTY_HUNTER_VORTOX_RULESET_VERSION ||
        version === MIXED_REPLACEMENT_WAKE_RULESET_VERSION ||
        version === PITHAG_DEATH_SOURCE_RULESET_VERSION ||
        version === BALLOONIST_VORTOX_RULESET_VERSION ||
        version === CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION ||
        version === LILMONSTA_HOLDER_SKIP_RULESET_VERSION ||
        version === LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION ||
        version === GOBLIN_NOMINATION_RULESET_VERSION ||
        version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION ||
        BRANCH_IDENTITIES.includes(version),
      version,
    );
  }
});

// Four distinct pre-merge identities were emitted by the two branches.
test("journals retain their recorded Mayor, Minstrel, Savant and Juggler behavior across the merge", () => {
  const enabled = new Map([
    [SV_MAYOR_REDIRECT_RULESET_VERSION, [true, false, false, false]],
    [SAVANT_VISIT_HISTORY_RULESET_VERSION, [false, false, true, false]],
    [JUGGLER_HOLDER_DAY_RULESET_VERSION, [false, false, true, true]],
    [BORROWED_MINSTREL_RULESET_VERSION, [true, true, false, false]],
    [MIXED_AND_DAY_ACTION_RULESET_VERSION, [true, true, true, true]],
    [MINSTREL_EXECUTION_CYCLE_RULESET_VERSION, [true, true, true, true]],
    [VORTOX_FALSE_FOREIGN_INFO_RULESET_VERSION, [true, true, true, true]],
    [WITCH_EFFECT_NIGHT_RULESET_VERSION, [true, true, true, true]],
    [GAMBLER_REGISTRATION_RULESET_VERSION, [true, true, true, true]],
    [HARPY_MADNESS_RULESET_VERSION, [true, true, true, true]],
    [DEMON_PROTECTION_RULESET_VERSION, [true, true, true, true]],
    [VIGORMORTIS_MONK_CHOICE_RULESET_VERSION, [true, true, true, true]],
    [PUKKA_PROTECTED_POISON_RULESET_VERSION, [true, true, true, true]],
    [ALHADIKHIA_IMPAIRMENT_RULESET_VERSION, [true, true, true, true]],
    [BOUNTY_HUNTER_VORTOX_RULESET_VERSION, [true, true, true, true]],
    [MIXED_REPLACEMENT_WAKE_RULESET_VERSION, [true, true, true, true]],
    [PITHAG_DEATH_SOURCE_RULESET_VERSION, [true, true, true, true]],
    [BALLOONIST_VORTOX_RULESET_VERSION, [true, true, true, true]],
    [CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION, [true, true, true, true]],
    [LILMONSTA_HOLDER_SKIP_RULESET_VERSION, [true, true, true, true]],
    [LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION, [true, true, true, true]],
    [GOBLIN_NOMINATION_RULESET_VERSION, [true, true, true, true]],
    [WIDOW_SELF_POISON_RULESET_VERSION, [true, true, true, true]],
    [CANNIBAL_ALIGNMENT_RULESET_VERSION, [true, true, true, true]],
    [SENTINEL_RULESET_VERSION, [true, true, true, true]],
    [WIDOW_SOURCE_LOSS_RULESET_VERSION, [true, true, true, true]],
    [REVOLUTIONARY_RULESET_VERSION, [true, true, true, true]],
    [ACQUIRED_WIDOW_RULESET_VERSION, [true, true, true, true]],
    [BMR_FIRST_DEATH_RULESET_VERSION, [true, true, true, true]],
    [SOBER_INFORMATION_RULESET_VERSION, [true, true, true, true]],
    [PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION, [true, true, true, true]],
    [BMR_AUDIT_COMBINED_RULESET_VERSION, [true, true, true, true]],
    [ABILITY_LIFECYCLE_RULESET_VERSION, [true, true, true, true]],
    [CATFISHING_ACQUISITION_RULESET_VERSION, [true, true, true, true]],
    [CHATASTROPHE_LUNATIC_RULESET_VERSION, [true, true, true, true]],
    [TRAVELLER_EXILE_RULESET_VERSION, [true, true, true, true]],
    [CORRECTED_VIGORMORTIS_RULESET_VERSION, [true, true, true, true]],
    [VIGORMORTIS_INSTANCE_RULESET_VERSION, [true, true, true, true]],
  ]);

  const predicates = [
    resolvesSvMayorRedirect,
    triggersBorrowedMinstrel,
    keepsLatestSavantVisit,
    perHolderJugglerDays,
  ];

  for (const version of SUPPORTED_RULESET_VERSIONS) {
    assert.deepEqual(
      predicates.map((predicate) => predicate(version)),
      enabled.get(version) ?? [false, false, false, false],
      version,
    );
  }

  assert.deepEqual(
    predicates.map((predicate) => predicate(undefined)),
    [true, true, true, true],
  );
});

test("Al-Hadikhia preserves both target-only and pre-impairment journals without losing earlier rules", () => {
  assert.equal(ALHADIKHIA_IMPAIRMENT_RULESET_VERSION, "tb-bmr-snv-2026-12-17");
  assert.equal(protectsFromDemonHarm(RULESET_VERSION), true);
  assert.equal(keepsMonkProtectedVigormortisChoices(RULESET_VERSION), true);
  assert.equal(reconcilesProtectedPukkaPoison(RULESET_VERSION), true);

  for (const version of [...SUPPORTED_RULESET_VERSIONS, undefined]) {
    assert.equal(recordsAlHadikhiaTargetsOnly(version), version === "tb-bmr-snv-2026-12-14");
    assert.equal(
      suppressesImpairedAlHadikhia(version),
      version === undefined ||
        version === ALHADIKHIA_IMPAIRMENT_RULESET_VERSION ||
        version === BOUNTY_HUNTER_VORTOX_RULESET_VERSION ||
        version === MIXED_REPLACEMENT_WAKE_RULESET_VERSION ||
        version === PITHAG_DEATH_SOURCE_RULESET_VERSION ||
        version === BALLOONIST_VORTOX_RULESET_VERSION ||
        version === CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION ||
        version === LILMONSTA_HOLDER_SKIP_RULESET_VERSION ||
        version === LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION ||
        version === GOBLIN_NOMINATION_RULESET_VERSION ||
        version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
    );
  }
});

test("unreleased .17.2-.17.4 drafts are not reused by the mixed replacement ruleset", () => {
  for (const suffix of [2, 3, 4]) {
    const draft = `tb-bmr-snv-2026-12-17.${suffix}`;
    assert.equal(SUPPORTED_RULESET_VERSIONS.has(draft), false);
    assert.equal(usesMixedReplacementOrder(draft), false);
  }
});

test("mixed replacement order is gated independently and retains the protection rules", () => {
  assert.equal(MIXED_REPLACEMENT_WAKE_RULESET_VERSION, "tb-bmr-snv-2026-12-17.5");
  assert.equal(usesMixedReplacementOrder(undefined), true);
  assert.equal(suppressesImpairedAlHadikhia(RULESET_VERSION), true);
  assert.equal(filtersBountyHunterAnswers(RULESET_VERSION), true);

  for (const version of SUPPORTED_RULESET_VERSIONS) {
    assert.equal(
      usesMixedReplacementOrder(version),
      version === MIXED_REPLACEMENT_WAKE_RULESET_VERSION ||
        version === PITHAG_DEATH_SOURCE_RULESET_VERSION ||
        version === BALLOONIST_VORTOX_RULESET_VERSION ||
        version === CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION ||
        version === LILMONSTA_HOLDER_SKIP_RULESET_VERSION ||
        version === LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION ||
        version === GOBLIN_NOMINATION_RULESET_VERSION ||
        version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  }

  assert.equal(protectsFromDemonHarm(RULESET_VERSION), true);
  assert.equal(keepsMonkProtectedVigormortisChoices(RULESET_VERSION), true);
  assert.equal(reconcilesProtectedPukkaPoison(RULESET_VERSION), true);
});

test("only the new identity distinguishes additional Pit-Hag deaths, retaining earlier protections", () => {
  assert.equal(PITHAG_DEATH_SOURCE_RULESET_VERSION, "tb-bmr-snv-2026-12-17.6");
  assert.equal(attributesPitHagDeaths(undefined), true);

  for (const version of SUPPORTED_RULESET_VERSIONS) {
    assert.equal(
      attributesPitHagDeaths(version),
      version === PITHAG_DEATH_SOURCE_RULESET_VERSION ||
        version === BALLOONIST_VORTOX_RULESET_VERSION ||
        version === CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION ||
        version === LILMONSTA_HOLDER_SKIP_RULESET_VERSION ||
        version === LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION ||
        version === GOBLIN_NOMINATION_RULESET_VERSION ||
        version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
    );
  }

  assert.equal(protectsFromDemonHarm(RULESET_VERSION), true);
  assert.equal(keepsMonkProtectedVigormortisChoices(RULESET_VERSION), true);
  assert.equal(reconcilesProtectedPukkaPoison(RULESET_VERSION), true);
});

test("only new commands require the previous Balloonist type under a Vortox", () => {
  assert.equal(BALLOONIST_VORTOX_RULESET_VERSION, "tb-bmr-snv-2026-12-17.7");

  for (const version of [...SUPPORTED_RULESET_VERSIONS, undefined]) {
    assert.equal(
      filtersBalloonistAnswers(version),
      version === undefined ||
        version === BALLOONIST_VORTOX_RULESET_VERSION ||
        version === CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION ||
        version === LILMONSTA_HOLDER_SKIP_RULESET_VERSION ||
        version === LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION ||
        version === GOBLIN_NOMINATION_RULESET_VERSION ||
        version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  }
});

test("only current commands ask who killed a created Demon's target", () => {
  assert.equal(RULESET_VERSION, VIGORMORTIS_INSTANCE_RULESET_VERSION);

  for (const version of [...SUPPORTED_RULESET_VERSIONS, undefined]) {
    assert.equal(
      requiresCreatedDemonSource(version),
      version === undefined ||
        version === CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION ||
        version === LILMONSTA_HOLDER_SKIP_RULESET_VERSION ||
        version === LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION ||
        version === GOBLIN_NOMINATION_RULESET_VERSION ||
        version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  }
});

test("only current commands refuse to skip Lil' Monsta's holder choice", () => {
  assert.equal(refusesLilMonstaHolderSkip(undefined), true);

  for (const version of [...SUPPORTED_RULESET_VERSIONS, undefined]) {
    assert.equal(
      refusesLilMonstaHolderSkip(version),
      version === undefined ||
        version === LILMONSTA_HOLDER_SKIP_RULESET_VERSION ||
        version === LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION ||
        version === GOBLIN_NOMINATION_RULESET_VERSION ||
        version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  }
});

test("only new commands require the initial Lil' Monsta holder to neighbor the Marionette", () => {
  for (const version of [...SUPPORTED_RULESET_VERSIONS, undefined]) {
    assert.equal(
      requiresLilMonstaMarionetteNeighbor(version),
      version === undefined ||
        version === LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION ||
        version === GOBLIN_NOMINATION_RULESET_VERSION ||
        version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
    );
  }
});

test("the cumulative Goblin ruleset preserves the Marionette gate without reusing the isolated .2 or .8 drafts", () => {
  assert.equal(requiresGoblinNomination(LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION), false);
  assert.equal(requiresLilMonstaMarionetteNeighbor(RULESET_VERSION), true);
  assert.equal(requiresGoblinNomination(RULESET_VERSION), true);
  assert.equal(SUPPORTED_RULESET_VERSIONS.has("tb-bmr-snv-2026-12-25.2"), false);
  assert.equal(SUPPORTED_RULESET_VERSIONS.has("tb-bmr-snv-2026-12-25.8"), false);
  const state = createGame(5);
  const before = canonicalState(state);

  const result = applyCommand(state, {
    id: "isolated-goblin-draft",
    type: "startNight",
    payload: {},
    rulesetVersion: "tb-bmr-snv-2026-12-25.2",
    at: "2030-01-01T00:00:00Z",
  });

  assert.equal(result.status, "rejected");
  assert.equal(result.errorCode, "ruleset-version-unsupported");
  assert.deepEqual(canonicalState(state), before);
});

test("the cumulative Widow fix preserves earlier identities and rejects the isolated .3 draft", () => {
  assert.equal(suppressesWidowSelfPoisonNotice(undefined), true);

  for (const version of SUPPORTED_RULESET_VERSIONS)
    assert.equal(
      suppressesWidowSelfPoisonNotice(version),
      version === WIDOW_SELF_POISON_RULESET_VERSION ||
        version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  assert.equal(SUPPORTED_RULESET_VERSIONS.has("tb-bmr-snv-2026-12-25.3"), false);
  const state = createGame(5);
  const before = canonicalState(state);

  const rejected = applyCommand(state, {
    id: "isolated-widow",
    type: "startNight",
    payload: {},
    rulesetVersion: "tb-bmr-snv-2026-12-25.3",
    at: "2030-01-01T00:00:00Z",
  });

  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.errorCode, "ruleset-version-unsupported");
  assert.deepEqual(canonicalState(state), before);
});

test("the cumulative Cannibal fix preserves earlier identities and rejects the isolated .4 draft", () => {
  assert.equal(usesCannibalAlignment(undefined), true);

  for (const version of SUPPORTED_RULESET_VERSIONS)
    assert.equal(
      usesCannibalAlignment(version),
      version === CANNIBAL_ALIGNMENT_RULESET_VERSION ||
        version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  assert.equal(SUPPORTED_RULESET_VERSIONS.has("tb-bmr-snv-2026-12-25.4"), false);
  const state = createGame(5);
  const before = canonicalState(state);

  const rejected = applyCommand(state, {
    id: "isolated-cannibal",
    type: "startNight",
    payload: {},
    rulesetVersion: "tb-bmr-snv-2026-12-25.4",
    at: "2030-01-01T00:00:00Z",
  });

  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.errorCode, "ruleset-version-unsupported");
  assert.deepEqual(canonicalState(state), before);
});

test("the cumulative Sentinel fix preserves prior identities and refuses the isolated .5 draft", () => {
  assert.equal(preservesFabled(undefined), true);

  for (const version of SUPPORTED_RULESET_VERSIONS)
    assert.equal(
      preservesFabled(version),
      version === SENTINEL_RULESET_VERSION ||
        version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  assert.equal(SUPPORTED_RULESET_VERSIONS.has("tb-bmr-snv-2026-12-25.5"), false);
  assert.equal(usesCannibalAlignment(RULESET_VERSION), true);
  assert.equal(suppressesWidowSelfPoisonNotice(RULESET_VERSION), true);
  assert.equal(requiresGoblinNomination(RULESET_VERSION), true);
  assert.equal(requiresLilMonstaMarionetteNeighbor(RULESET_VERSION), true);
  const state = createGame(5);
  const before = canonicalState(state);

  const result = applyCommand(state, {
    id: "isolated-sentinel",
    type: "startNight",
    payload: {},
    rulesetVersion: "tb-bmr-snv-2026-12-25.5",
    at: "2030-01-01T00:00:00Z",
  });

  assert.equal(result.status, "rejected");
  assert.equal(result.errorCode, "ruleset-version-unsupported");
  assert.deepEqual(canonicalState(state), before);
});

test("the cumulative Widow source-loss ruleset rejects the isolated .7, .16 and .20 identities", () => {
  for (const version of SUPPORTED_RULESET_VERSIONS)
    assert.equal(
      clearsWidowPoisonOnAbilityLoss(version),
      version === WIDOW_SOURCE_LOSS_RULESET_VERSION ||
        version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  assert.equal(clearsWidowPoisonOnAbilityLoss(undefined), true);

  for (const version of [
    "tb-bmr-snv-2026-12-25.7",
    "tb-bmr-snv-2026-12-25.16",
    "tb-bmr-snv-2026-12-25.20",
  ]) {
    assert.equal(SUPPORTED_RULESET_VERSIONS.has(version), false);
    const state = createGame(5);
    const before = canonicalState(state);

    const result = applyCommand(state, {
      id: "isolated-widow-source-loss",
      type: "startNight",
      payload: {},
      rulesetVersion: version,
      at: "2030-01-01T00:00:00Z",
    });

    assert.equal(result.status, "rejected");
    assert.equal(result.errorCode, "ruleset-version-unsupported");
    assert.deepEqual(canonicalState(state), before);
  }
});

test("cumulative Revolutionary gate preserves every predecessor and rejects isolated .25.6", () => {
  for (const version of SUPPORTED_RULESET_VERSIONS)
    assert.equal(
      supportsRevolutionary(version),
      version === REVOLUTIONARY_RULESET_VERSION ||
        version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  assert.equal(supportsRevolutionary(undefined), true);
  assert.equal(clearsWidowPoisonOnAbilityLoss(REVOLUTIONARY_RULESET_VERSION), true);
  assert.equal(preservesFabled(REVOLUTIONARY_RULESET_VERSION), true);
  assert.equal(SUPPORTED_RULESET_VERSIONS.has("tb-bmr-snv-2026-12-25.6"), false);

  const state = createGame(5),
    before = canonicalState(state);

  const rejected = applyCommand(state, {
    id: "isolated-revolutionary",
    type: "startNight",
    payload: {},
    rulesetVersion: "tb-bmr-snv-2026-12-25.6",
    at: "2030-01-01T00:00:00Z",
  });

  assert.equal(rejected.status, "rejected");
  assert.equal(rejected.errorCode, "ruleset-version-unsupported");
  assert.deepEqual(canonicalState(state), before);
});

test("only the cumulative acquired Widow ruleset adds the new first wake", () => {
  for (const version of SUPPORTED_RULESET_VERSIONS)
    assert.equal(
      wakesAcquiredWidow(version),
      version === ACQUIRED_WIDOW_RULESET_VERSION ||
        version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  assert.equal(wakesAcquiredWidow(undefined), true);
});

test("only the cumulative BMR first-death ruleset resolves automatic first-death replacements", () => {
  for (const version of SUPPORTED_RULESET_VERSIONS) {
    assert.equal(
      resolvesBmrFirstDeath(version),
      version === BMR_FIRST_DEATH_RULESET_VERSION ||
        version === SOBER_INFORMATION_RULESET_VERSION ||
        version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  }

  assert.equal(resolvesBmrFirstDeath(undefined), true);
});

test("the cumulative information, execution and Mayor redirect contracts activate only from their own identity", () => {
  for (const predicate of [
    enforcesSoberInformation,
    enforcesVerifiedExecution,
    validatesMayorRedirectTarget,
  ]) {
    for (const version of SUPPORTED_RULESET_VERSIONS) {
      assert.equal(
        predicate(version),
        version === SOBER_INFORMATION_RULESET_VERSION ||
          version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
          version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
          version === ABILITY_LIFECYCLE_RULESET_VERSION ||
          version === CATFISHING_ACQUISITION_RULESET_VERSION ||
          version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
          version === TRAVELLER_EXILE_RULESET_VERSION ||
          version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
          version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
        version,
      );
    }

    assert.equal(predicate(undefined), true);
  }
});

test("only the new cumulative identity adds ordinary Pit-Hag arbitrary deaths to every Demon turn", () => {
  for (const version of SUPPORTED_RULESET_VERSIONS)
    assert.equal(
      allowsAllPitHagDemonOutcomes(version),
      version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
        version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  assert.equal(allowsAllPitHagDemonOutcomes(undefined), true);
});

test("only the cumulative BMR audit identity enables ordered attacks, fresh revival, immediate child death and suppression", () => {
  for (const predicate of [
    usesBmrGoonAttackPrefix,
    resolvesShabalothRegurgitationFirst,
    resolvesGrandmotherAtDeath,
    suppressesImpairedLunaticReport,
  ]) {
    for (const version of SUPPORTED_RULESET_VERSIONS)
      assert.equal(
        predicate(version),
        version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
          version === ABILITY_LIFECYCLE_RULESET_VERSION ||
          version === CATFISHING_ACQUISITION_RULESET_VERSION ||
          version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
          version === TRAVELLER_EXILE_RULESET_VERSION ||
          version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
          version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
        version,
      );
    assert.equal(predicate(undefined), true);
  }
});

test("only the cumulative ability lifecycle identity resets genuine acquisition and clears truly lost sources", () => {
  for (const gate of [resetsReacquiredSvAbility, clearsPersistentAbilityOnLoss]) {
    for (const version of SUPPORTED_RULESET_VERSIONS)
      assert.equal(
        gate(version),
        version === ABILITY_LIFECYCLE_RULESET_VERSION ||
          version === CATFISHING_ACQUISITION_RULESET_VERSION ||
          version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
          version === TRAVELLER_EXILE_RULESET_VERSION ||
          version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
          version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
        version,
      );
    assert.equal(gate(undefined), true);
    assert.equal(gate("local-ability-lifecycle-never-publish"), false);
  }

  assert.equal(SUPPORTED_RULESET_VERSIONS.has("local-ability-lifecycle-never-publish"), false);
});

test("native Catfishing acquisition is only enabled in the cumulative .26.6 identity", () => {
  for (const version of SUPPORTED_RULESET_VERSIONS)
    assert.equal(
      nativeCatfishingAcquisition(version),
      version === CATFISHING_ACQUISITION_RULESET_VERSION ||
        version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  assert.equal(nativeCatfishingAcquisition(undefined), true);
  assert.equal(nativeCatfishingAcquisition("local-catfishing-acquisition-never-publish"), false);
  assert.equal(SUPPORTED_RULESET_VERSIONS.has("local-catfishing-acquisition-never-publish"), false);
});

test("only the cumulative Chatastrophe Lunatic ruleset adds phrase-only waking", () => {
  for (const version of SUPPORTED_RULESET_VERSIONS)
    assert.equal(
      chatastropheLunaticPhraseOnly(version),
      version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
        version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
      version,
    );
  assert.equal(chatastropheLunaticPhraseOnly(undefined), true);
});

test("only current rules limit a Traveller to one exile call per day", () => {
  for (const version of SUPPORTED_RULESET_VERSIONS)
    assert.equal(
      limitsTravellerExile(version),
      version === TRAVELLER_EXILE_RULESET_VERSION ||
        version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
    );
  assert.equal(limitsTravellerExile(undefined), true);
});

test("only current rules reconcile neighbour poison after manual correction", () => {
  for (const version of SUPPORTED_RULESET_VERSIONS)
    assert.equal(
      reconcilesVigormortisAfterCorrection(version),
      version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
        version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
    );
  assert.equal(reconcilesVigormortisAfterCorrection(undefined), true);
});

test("only the current identity ends genuine lost Vigormortis instances", () => {
  for (const version of SUPPORTED_RULESET_VERSIONS)
    assert.equal(
      endsVigormortisRetentionOnAbilityLoss(version),
      version === VIGORMORTIS_INSTANCE_RULESET_VERSION,
    );
  assert.equal(endsVigormortisRetentionOnAbilityLoss(undefined), true);
});
