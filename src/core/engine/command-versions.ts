/** New commands use the current version; recorded commands keep their behavior. */
export const LEGACY_RULESET_VERSION = "tb-bmr-snv-2026-11-10";

/**
 * The last version that answered a zero prepared for any role as the
 * Librarian's. From the next one the zero is the answer of the role that
 * declares it (Librarian r3256).
 */
export const ANY_ROLE_ZERO_RULESET_VERSION = "tb-bmr-snv-2026-11-16";

/**
 * The last version that woke a new Demon a second time on the night after a
 * night succession, and queued the wake of a heir the host named only when a
 * later step of that night ended. From the next one the new Demon is woken
 * once, the night of the change (Imp r3242, Scarlet Woman r3267).
 */
export const REPEATED_DEMON_WAKE_RULESET_VERSION = "tb-bmr-snv-2026-11-17";

/**
 * The last version whose Tinker step took any death the host marked, also
 * while the Tinker was drunk or poisoned. From the next one only the Tinker
 * dies there, and only while the ability works (Tinker r3282, States r1039).
 */
export const OPEN_TINKER_STEP_RULESET_VERSION = "tb-bmr-snv-2026-11-17.1";

/**
 * The last version whose Bad Moon Rising night steps took any resurrection
 * the host marked. From the next one only a step whose ability resurrects
 * brings a player back (Professor r3298, Shabaloth r3265).
 */
export const ANY_STEP_RESURRECTS_RULESET_VERSION = "tb-bmr-snv-2026-11-17.2";

/**
 * The last version whose Pit-Hag step offered arbitrary deaths before a Demon
 * was created. From the next one the step gains that control only when the
 * chosen character is a Demon (Pit-Hag r3326).
 */
export const OPEN_PITHAG_STEP_RULESET_VERSION = "tb-bmr-snv-2026-11-17.3";

/**
 * The first version whose Dreamer and Sage steps require a checked pair
 * (Dreamer r3368, Sage r3346). A command recorded before it keeps the old
 * free-text note answer, so its journal still replays.
 */
export const INFO_PAIR_RULESET_VERSION = "tb-bmr-snv-2026-11-18";

/**
 * The first version that refuses a skip of a living actor's mandatory night
 * step. A command recorded before it keeps the old skip, so its journal still
 * replays (Imp r3242, Po r3266).
 */
export const MANDATORY_STEP_SKIP_RULESET_VERSION = "tb-bmr-snv-2026-11-19";

/**
 * The first version that keeps the seat order fixed after setup. A command
 * recorded before it may reorder the seats mid-game, so its journal still
 * replays and undoes as written (SYS-LIFECYCLE-02, issue #328).
 */
export const SEAT_ORDER_SETUP_RULESET_VERSION = "tb-bmr-snv-2026-11-20";

/**
 * The first version whose one-of-two answer must name both players and, while
 * the ability works, the prepared character and pair. A command recorded
 * before it keeps the role-only check, so its journal still replays
 * (Washerwoman r2630; Librarian r3256; Investigator r3194).
 */
export const FULL_ONE_OF_TWO_RULESET_VERSION = "tb-bmr-snv-2026-11-20.1";

/**
 * The first version whose Tinker step exists on the first night (Tinker r3282:
 * "You might die at any time"). A journal recorded before it keeps the old
 * first-night queue, so its later step keys still replay.
 */
export const FIRST_NIGHT_TINKER_RULESET_VERSION = "tb-bmr-snv-2026-11-21";

/**
 * The first version whose Evil Twin note records the typed introduction: the
 * two players and the character each other learns. A command recorded before
 * it keeps the text-only note, so its journal and undo finish as written.
 */
export const EVIL_TWIN_SHOWN_RULESET_VERSION = "tb-bmr-snv-2026-11-21.1";

/**
 * The first version that records the Demon attribution on a typed attack
 * death. Older journals kept the attacker but no `demon` flag, so replay must
 * not add one; from this version the Sage and Banshee see a real Demon attack.
 */
export const DEMON_ATTACK_SOURCE_RULESET_VERSION = "tb-bmr-snv-2026-11-23";

/**
 * The first version that records every night choice on the log line and the
 * Courtier's character note. Older journals have neither, so replay must not
 * add them and break equality.
 */
export const STEP_CHOICE_LOG_RULESET_VERSION = "tb-bmr-snv-2026-11-24";

/**
 * The first version that queues a private reveal step for every rule-driven
 * character or alignment change (issues #594, #595). Older journals added no
 * such step, so replay must not insert one and break equality.
 */
export const REVEAL_STEPS_RULESET_VERSION = "tb-bmr-snv-2026-12-05";

/**
 * The first version that repeats only the chosen target on a Sects & Violets
 * Demon outcome and refuses an empty night for a working Demon (Fang Gu
 * r2974). Older journals keep the deaths they recorded.
 */
export const SV_DEMON_DEATH_RULESET_VERSION = "tb-bmr-snv-2026-12-05.1";

/**
 * The first version whose Tea Lady protects only with two distinct good
 * registered-alive neighbours, one on each side of her seat. A journal
 * recorded before it protected the lone surviving neighbour, so its recorded
 * prevention must still replay (Tea Lady r3293, issue #629).
 */
export const TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION = "tb-bmr-snv-2026-12-06.2";

/**
 * The first version that counts an optional night step the actor woke for and
 * declined as a wake (Chambermaid r3310: the Assassin woke and did not use the
 * ability, so the answer is 1). A journal recorded before it keeps the old
 * count, so its recorded Chambermaid note still replays.
 */
export const CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION = "tb-bmr-snv-2026-12-06.1";

/**
 * The first version that resolves an attack's deaths in the order the host
 * chose the players, so a Tea Lady picked before her neighbour dies first and
 * stops protecting her (Shabaloth r3265, Po r3266). A journal recorded before
 * it keeps the deaths in the order its outcome marked them.
 */
export const ATTACK_ORDER_RULESET_VERSION = "tb-bmr-snv-2026-12-06.4";

/**
 * The first version that refuses a Moonchild choice of a player who registers
 * dead, also while that player is still physically alive (Moonchild r3281:
 * "publicly choose 1 alive player", issue #629). A journal recorded before it
 * keeps the old physically-alive check, so its recorded choice replays.
 */
export const MOONCHILD_REGISTERED_DEAD_RULESET_VERSION = "tb-bmr-snv-2026-12-06.5";

/**
 * The first version whose Gambler step cannot complete on a target alone: the
 * printed ability names a character as well as a player, so the host must
 * record the guess (Gambler r3304: "choose a player & guess their character").
 * A journal recorded before it keeps the target-only completion that recorded
 * no guess, so its step still replays as written.
 */
export const GAMBLER_GUESS_RULESET_VERSION = "tb-bmr-snv-2026-12-06.6";

/**
 * The first version whose Innkeeper note tells what actually happened when the
 * Innkeeper made themself drunk: no protection, as the printed ability says
 * (Innkeeper r3305). A step recorded before it keeps the note it recorded, and
 * its journal still replays as written.
 */
export const INNKEEPER_NOTE_RULESET_VERSION = "tb-bmr-snv-2026-12-06.7";

/**
 * The first version that wakes a resurrected "you start knowing" player at
 * once, right after the reviving step, instead of at the role's printed slot
 * (Professor r3298, Shabaloth r3265, issue #629). A journal recorded before it
 * keeps the printed slot, so its queued step replays where it was saved.
 */
export const RESURRECTED_KNOWING_RULESET_VERSION = "tb-bmr-snv-2026-12-06.8";

/**
 * The first version whose first-night Lunatic step, when the Lunatic was shown
 * a Demon that acts on the first night, is that Demon's pretend attack rather
 * than only the Minion tips (Lunatic r3112, Pukka r3249, issue #629). A journal
 * recorded before it keeps the Minion-tip target bounds, so its recorded
 * completion still replays as written.
 */
export const LUNATIC_FIRST_PRETEND_RULESET_VERSION = "tb-bmr-snv-2026-12-06.9";

/**
 * The first version that refuses to complete a Bad Moon Rising killing step
 * while a chosen, living, unprotected target still has no recorded death
 * (Shabaloth r3265, Po r3266, Zombuul r3263, Gossip r3302, Godfather r3279).
 * Older journals keep the empty outcome they recorded.
 */
export const BMR_KILLING_OUTCOME_RULESET_VERSION = "tb-bmr-snv-2026-12-06.10";

/**
 * The first version that queues a private reveal for the Exorcist block, the
 * Cerenovus madness, the Godfather's first-night Outsiders, the Evil Twin pair
 * and the Lunatic's pick (issues #596, #597, #598, #599). Older journals added
 * no such step, so replay must not insert one and break equality.
 */
export const TOKEN_REVEALS_RULESET_VERSION = "tb-bmr-snv-2026-12-06";

/**
 * The .11 identity means the #630 command contracts below. The local #629
 * merge briefly used the same number for the merged #629 rules; that meaning is
 * not supported. An .11 journal whose #629 behavior differs fails
 * `journalIntegrity`, which refuses it instead of guessing and leaves the file
 * untouched. The full build is .12.
 */
export const SV_COMMAND_CONTRACTS_RULESET_VERSION = "tb-bmr-snv-2026-12-06.11";

/**
 * The full build of #626, #629 and #630: every rule in the merged branch is
 * on at once, and each earlier identity keeps the behavior it recorded.
 */
export const FULL_RULESET_VERSION = "tb-bmr-snv-2026-12-06.12";

/** Per-recipient Mathematician counts; .12 journals keep their original behavior. */
export const MATHEMATICIAN_HOLDERS_RULESET_VERSION = "tb-bmr-snv-2026-12-06.13";
export const DAY_SWEETHEART_RULESET_VERSION = "tb-bmr-snv-2026-12-06.14";
export const MIDGAME_TWIN_REVEALS_RULESET_VERSION = "tb-bmr-snv-2026-12-06.15";
export const RULE_FOLLOWUPS_RULESET_VERSION = "tb-bmr-snv-2026-12-06.16";

/** The Goon's private alignment reveal is new; older journals have no card. */
export const GOON_ALIGNMENT_RULESET_VERSION = "tb-bmr-snv-2026-12-06.17";

/** The Moonchild's choice closes at the end of its announcement day. */
export const MOONCHILD_ANNOUNCEMENT_RULESET_VERSION = "tb-bmr-snv-2026-12-06.18";

/** The Godfather relearns the whole in-play list after resurrection. */
export const GODFATHER_RETURN_CARD_RULESET_VERSION = "tb-bmr-snv-2026-12-06.19";
export const LIBRARIAN_WAKE_ZERO_RULESET_VERSION = "tb-bmr-snv-2026-12-06.20";
export const LATE_TWIN_WIN_RULESET_VERSION = "tb-bmr-snv-2026-12-06.21";
export const SEAMSTRESS_REGISTRATION_RULESET_VERSION = "tb-bmr-snv-2026-12-06.22";

/**
 * The first version whose Virgin nomination refuses a nominator who registers
 * dead, also while that player is still physically alive (Zombuul r3263: a
 * first-dead Zombuul "cannot nominate"; Virgin r3211 keeps the ability when
 * the nomination does not count). A journal recorded before it may hold the
 * recorded nomination, so it keeps the physically-alive check and replays.
 */
export const REGISTERED_DEAD_NOMINATOR_RULESET_VERSION = "tb-bmr-snv-2026-12-06.23";

/** Earlier S&V Demon outcomes did not offer the Mayor a redirection. */
export const SV_MAYOR_REDIRECT_RULESET_VERSION = "tb-bmr-snv-2026-12-10";

/** Preserve a legacy Savant visit when its holder shares the ability (Savant r3356). */
export const SAVANT_VISIT_HISTORY_RULESET_VERSION = "tb-bmr-snv-2026-12-10.1";

/** Each Juggler wakes after their own first day of guesses (Juggler r3347). */
export const JUGGLER_HOLDER_DAY_RULESET_VERSION = "tb-bmr-snv-2026-12-11";

/** Earlier executions looked only for a native Minstrel (Minstrel r3295, Philosopher r3351). */
export const BORROWED_MINSTREL_RULESET_VERSION = "tb-bmr-snv-2026-12-11.1";

/** New commands combine both branches. Older journals retain their branch's feature set. */
export const MIXED_AND_DAY_ACTION_RULESET_VERSION = "tb-bmr-snv-2026-12-11.2";

/** The Minstrel can suspend the poison which freed them from borrowed drunkenness. */
export const MINSTREL_EXECUTION_CYCLE_RULESET_VERSION = "tb-bmr-snv-2026-12-11.3";

/**
 * The first version that hides a foreign information answer under a living
 * Vortox and asks the Storyteller for the false one. A command recorded before
 * it keeps the automatic answer, so its journal still replays and its undo
 * stays available (Vortox r3316).
 */
export const VORTOX_FALSE_FOREIGN_INFO_RULESET_VERSION = "tb-bmr-snv-2026-12-12";

/**
 * The first version whose Witch effect id carries the night, so cursing the
 * same seat on two nights keeps two effects. Older journals keep the old id.
 */
export const WITCH_EFFECT_NIGHT_RULESET_VERSION = "tb-bmr-snv-2026-12-13";

/**
 * The first version whose Gambler guess against a Spy or Recluse is the
 * Storyteller's registration choice rather than an automatic match (Recluse
 * r3229: "the Storyteller chooses whether the Recluse registers as that
 * specific Minion or Demon"; Spy r3269). A journal recorded before it stored
 * no such choice, so it keeps the printed-character comparison and replays as
 * written.
 */
export const GAMBLER_REGISTRATION_RULESET_VERSION = "tb-bmr-snv-2026-12-14";

/**
 * The first version whose Harpy step stores the madness token and its private
 * reveal (Harpy r3471: "tomorrow, the 1st player is mad that the 2nd is
 * evil"). Older journals completed the same step as a host-choice with no
 * effect, so replay must not add one.
 */
export const HARPY_MADNESS_RULESET_VERSION = "tb-bmr-snv-2026-12-15";

/**
 * The first version whose safe-from-Demon rules cover every harmful Demon
 * effect, not only killing: the Pukka's poison and delayed death, the
 * Vigormortis poison choices and standing poison, the No Dashii poison, the
 * Monk's protection in the shared death check, and the reconciling at the
 * Monk's step and at dawn (Soldier r3260, Monk r3257). A journal recorded
 * before it keeps its old recorded behavior.
 */
export const DEMON_PROTECTION_RULESET_VERSION = "tb-bmr-snv-2026-12-16";

/**
 * The first version whose Vigormortis poison neighbours exclude only a
 * permanent Demon immunity (the healthy Soldier), so a Monk-protected
 * Townsfolk stays a legal target and its permanent poison resumes at dawn.
 */
export const VIGORMORTIS_MONK_CHOICE_RULESET_VERSION = "tb-bmr-snv-2026-12-16.1";

/**
 * The first version whose standing Pukka poison obeys Monk and Soldier
 * protection for the whole night: the poison is suspended while the target
 * is safe and resumes at dawn while unresolved (Monk r3257, Soldier r3260).
 * A journal recorded under the earlier demon-protection or Vigormortis
 * identity keeps its standing poison as recorded.
 */
export const PUKKA_PROTECTED_POISON_RULESET_VERSION = "tb-bmr-snv-2026-12-16.2";

/** Earlier journals applied the life/death choices even if the Demon was impaired. */
export const ALHADIKHIA_IMPAIRMENT_RULESET_VERSION = "tb-bmr-snv-2026-12-17";

// Bounty Hunter r3396 and Vortox r3316: a seat that registers evil is
// always a true answer, not just the first seat in the Storyteller's list.
// Earlier journals may have recorded one of those other evil seats.
export const BOUNTY_HUNTER_VORTOX_RULESET_VERSION = "tb-bmr-snv-2026-12-17.1";

/**
 * Mixed queues store a global rank, not the local S&V index. Earlier
 * journals must retain the exact steps their character changes queued.
 */
export const MIXED_REPLACEMENT_WAKE_RULESET_VERSION = "tb-bmr-snv-2026-12-17.5";

/** Sage r3346: extra Pit-Hag deaths are not attacks by the created Demon. */
export const PITHAG_DEATH_SOURCE_RULESET_VERSION = "tb-bmr-snv-2026-12-17.6";

/** Under a Vortox (r3316), older Balloonist journals (r3392) may name a different type. */
export const BALLOONIST_VORTOX_RULESET_VERSION = "tb-bmr-snv-2026-12-17.7";

/** Earlier journals assumed that a marked chosen target died to the Demon. */
export const CREATED_DEMON_TARGET_SOURCE_RULESET_VERSION = "tb-bmr-snv-2026-12-17.8";

/**
 * The first version that refuses to skip the first-night Lil' Monsta holder
 * choice and never declares good's "no Demon" win while no holder was ever
 * recorded (Lil' Monsta r3704: the Minions choose the holder every night, and
 * a dead holder gives good the win). Earlier journals keep their recorded skip
 * and result so replay stays exact.
 */
export const LILMONSTA_HOLDER_SKIP_RULESET_VERSION = "tb-bmr-snv-2026-12-25";

/** The first version requiring the first Lil' Monsta holder to sit beside the Marionette. */
export const LILMONSTA_MARIONETTE_NEIGHBOR_RULESET_VERSION = "tb-bmr-snv-2026-12-25.1";

/** Cumulative Goblin timing + Lil' Monsta neighbor rules. Isolated .2 drafts were never released. */
export const GOBLIN_NOMINATION_RULESET_VERSION = "tb-bmr-snv-2026-12-25.11";

/** Cumulative Widow self-poison notification. The isolated .3 draft identity is not supported. */
export const WIDOW_SELF_POISON_RULESET_VERSION = "tb-bmr-snv-2026-12-25.12";

/** Cumulative Cannibal real-alignment execution. The isolated .4 draft identity is not supported. */
export const CANNIBAL_ALIGNMENT_RULESET_VERSION = "tb-bmr-snv-2026-12-25.13";

/** Cumulative Sentinel composition and Fabled metadata. Isolated .5 drafts are unsupported. */
export const SENTINEL_RULESET_VERSION = "tb-bmr-snv-2026-12-25.14";

/** Cumulative Widow source-loss and revival cleanup. Isolated .7, .16 and .20 drafts are not supported. */
export const WIDOW_SOURCE_LOSS_RULESET_VERSION = "tb-bmr-snv-2026-12-25.21";

/** Cumulative Revolutionary Comrade Demon setup and scoped registration. Isolated .6 draft is unsupported. */
export const REVOLUTIONARY_RULESET_VERSION = "tb-bmr-snv-2026-12-25.22";

/** Catfishing: execute a Widow ability gained after the first night. */
export const ACQUIRED_WIDOW_RULESET_VERSION = "tb-bmr-snv-2026-12-25.23";

/** Ordinary BMR: resolve the first-death replacement even when no actual death is marked. */
export const BMR_FIRST_DEATH_RULESET_VERSION = "tb-bmr-snv-2026-12-26.1";
export const SOBER_INFORMATION_RULESET_VERSION = "tb-bmr-snv-2026-12-26.2";

/** Ordinary S&V: every Demon outcome becomes arbitrary on the Pit-Hag creation night. */
export const PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION = "tb-bmr-snv-2026-12-26.3";

/** Ordered ordinary BMR attacks, resurrection/Grandmother timing, and impaired Lunatic reports (#985, #988, #989, #1008). */
export const BMR_AUDIT_COMBINED_RULESET_VERSION = "tb-bmr-snv-2026-12-26.4";

/** Genuine ability acquisition and source-loss effects; temporary impairment stays distinct (#987, #994). */
export const ABILITY_LIFECYCLE_RULESET_VERSION = "tb-bmr-snv-2026-12-26.5";
export const CATFISHING_ACQUISITION_RULESET_VERSION = "tb-bmr-snv-2026-12-26.6";

/** Bundled Chatastrophe: Yaggababble-mask Lunatic learns a phrase, not a victim (#996). */
export const CHATASTROPHE_LUNATIC_RULESET_VERSION = "tb-bmr-snv-2026-12-26.7";
export const TRAVELLER_EXILE_RULESET_VERSION = "tb-bmr-snv-2026-12-30";
export const CORRECTED_VIGORMORTIS_RULESET_VERSION = "tb-bmr-snv-2026-12-30.1";
export const VIGORMORTIS_INSTANCE_RULESET_VERSION = "tb-bmr-snv-2026-12-30.2";
export const RULESET_VERSION = VIGORMORTIS_INSTANCE_RULESET_VERSION;

export function limitsTravellerExile(version?: string | null): boolean {
  return (
    version == null ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function nativeCatfishingAcquisition(version: string | undefined): boolean {
  return (
    version == null ||
    version === CATFISHING_ACQUISITION_RULESET_VERSION ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function resetsReacquiredSvAbility(version: string | undefined): boolean {
  return (
    version == null ||
    version === ABILITY_LIFECYCLE_RULESET_VERSION ||
    version === CATFISHING_ACQUISITION_RULESET_VERSION ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function clearsPersistentAbilityOnLoss(version: string | undefined): boolean {
  return (
    version == null ||
    version === ABILITY_LIFECYCLE_RULESET_VERSION ||
    version === CATFISHING_ACQUISITION_RULESET_VERSION ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function allowsAllPitHagDemonOutcomes(version: string | undefined): boolean {
  return (
    version == null ||
    version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
    version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
    version === ABILITY_LIFECYCLE_RULESET_VERSION ||
    version === CATFISHING_ACQUISITION_RULESET_VERSION ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

/** Strict information, day execution and Mayor redirection for this cumulative identity. */
export function enforcesSoberInformation(version: string | undefined): boolean {
  return (
    version == null ||
    version === SOBER_INFORMATION_RULESET_VERSION ||
    version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
    version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
    version === ABILITY_LIFECYCLE_RULESET_VERSION ||
    version === CATFISHING_ACQUISITION_RULESET_VERSION ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function enforcesVerifiedExecution(version: string | undefined): boolean {
  return (
    version == null ||
    version === SOBER_INFORMATION_RULESET_VERSION ||
    version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
    version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
    version === ABILITY_LIFECYCLE_RULESET_VERSION ||
    version === CATFISHING_ACQUISITION_RULESET_VERSION ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function validatesMayorRedirectTarget(version: string | undefined): boolean {
  return (
    version == null ||
    version === SOBER_INFORMATION_RULESET_VERSION ||
    version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
    version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
    version === ABILITY_LIFECYCLE_RULESET_VERSION ||
    version === CATFISHING_ACQUISITION_RULESET_VERSION ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function resolvesBmrFirstDeath(version: string | undefined): boolean {
  return (
    version == null ||
    version === BMR_FIRST_DEATH_RULESET_VERSION ||
    version === SOBER_INFORMATION_RULESET_VERSION ||
    version === PITHAG_ALL_DEMON_OUTCOMES_RULESET_VERSION ||
    version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
    version === ABILITY_LIFECYCLE_RULESET_VERSION ||
    version === CATFISHING_ACQUISITION_RULESET_VERSION ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function wakesAcquiredWidow(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function supportsRevolutionary(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function clearsWidowPoisonOnAbilityLoss(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function preservesFabled(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function usesCannibalAlignment(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function suppressesWidowSelfPoisonNotice(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function requiresGoblinNomination(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function requiresLilMonstaMarionetteNeighbor(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

/** Whether a command recorded under this version refuses to skip Lil' Monsta's holder step. */
export function refusesLilMonstaHolderSkip(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function requiresCreatedDemonSource(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function filtersBalloonistAnswers(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function attributesPitHagDeaths(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function usesMixedReplacementOrder(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function filtersBountyHunterAnswers(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

/** v0.21.0 recorded the targets only; v0.22.0 added the three individual choices. */
export function recordsAlHadikhiaTargetsOnly(version: string | undefined): boolean {
  return version === GAMBLER_REGISTRATION_RULESET_VERSION;
}

export function suppressesImpairedAlHadikhia(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

/** Whether a command recorded under this version protects from every harmful Demon effect. */
export function protectsFromDemonHarm(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

/** Whether a Monk-protected neighbour stays a legal Vigormortis poison choice. */
export function keepsMonkProtectedVigormortisChoices(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

/** Whether a standing Pukka poison is suspended while protection works and resumes at dawn. */
export function reconcilesProtectedPukkaPoison(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

/** Whether a Harpy step recorded under this version writes the madness. */
export function harpyMadness(version: string | undefined): boolean {
  return (
    version == null ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

/**
 * Whether a command recorded under this version applies the mixed-game Vortox
 * guard. A direct call without a version uses the new rule.
 */
export function falsifiesForeignVortoxInfo(version: string | undefined): boolean {
  return (
    version == null ||
    version === VORTOX_FALSE_FOREIGN_INFO_RULESET_VERSION ||
    version === WITCH_EFFECT_NIGHT_RULESET_VERSION ||
    version === GAMBLER_REGISTRATION_RULESET_VERSION ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

/** Whether a Witch effect id recorded under this version carries the night. */
export function includesNightInWitchEffectId(version: string | undefined): boolean {
  return (
    version == null ||
    version === WITCH_EFFECT_NIGHT_RULESET_VERSION ||
    version === GAMBLER_REGISTRATION_RULESET_VERSION ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

/**
 * Whether a Gambler guess that a Spy or Recluse may register as waits for the
 * Storyteller's choice. A direct call without a version uses the new rule;
 * older journals recorded no choice and keep the printed-character comparison.
 */
export function requiresGamblerRegistration(version: string | undefined): boolean {
  return (
    version == null ||
    version === GAMBLER_REGISTRATION_RULESET_VERSION ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function resolvesMinstrelExecutionCycle(version: string | undefined): boolean {
  return (
    version == null ||
    version === MINSTREL_EXECUTION_CYCLE_RULESET_VERSION ||
    version === VORTOX_FALSE_FOREIGN_INFO_RULESET_VERSION ||
    version === WITCH_EFFECT_NIGHT_RULESET_VERSION ||
    version === GAMBLER_REGISTRATION_RULESET_VERSION ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function triggersBorrowedMinstrel(version: string | undefined): boolean {
  return (
    version == null ||
    version === BORROWED_MINSTREL_RULESET_VERSION ||
    version === MIXED_AND_DAY_ACTION_RULESET_VERSION ||
    version === MINSTREL_EXECUTION_CYCLE_RULESET_VERSION ||
    version === VORTOX_FALSE_FOREIGN_INFO_RULESET_VERSION ||
    version === WITCH_EFFECT_NIGHT_RULESET_VERSION ||
    version === GAMBLER_REGISTRATION_RULESET_VERSION ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function resolvesSvMayorRedirect(version: string | undefined): boolean {
  return triggersBorrowedMinstrel(version) || version === SV_MAYOR_REDIRECT_RULESET_VERSION;
}

export function perHolderJugglerDays(version: string | undefined): boolean {
  return (
    version == null ||
    version === JUGGLER_HOLDER_DAY_RULESET_VERSION ||
    version === MIXED_AND_DAY_ACTION_RULESET_VERSION ||
    version === MINSTREL_EXECUTION_CYCLE_RULESET_VERSION ||
    version === VORTOX_FALSE_FOREIGN_INFO_RULESET_VERSION ||
    version === WITCH_EFFECT_NIGHT_RULESET_VERSION ||
    version === GAMBLER_REGISTRATION_RULESET_VERSION ||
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
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function keepsLatestSavantVisit(version: string | undefined): boolean {
  return perHolderJugglerDays(version) || version === SAVANT_VISIT_HISTORY_RULESET_VERSION;
}

/** Both branches inherited the registered-dead nominator check from .23. */
export function refusesRegisteredDeadNominator(version: string | undefined): boolean {
  return (
    version === REGISTERED_DEAD_NOMINATOR_RULESET_VERSION ||
    resolvesSvMayorRedirect(version) ||
    keepsLatestSavantVisit(version)
  );
}

export function comparesSeamstressRegistrations(version: string | undefined): boolean {
  return (
    refusesRegisteredDeadNominator(version) || version === SEAMSTRESS_REGISTRATION_RULESET_VERSION
  );
}

/** Older journals awarded the no-Demon win immediately, before pairing. */
export function defersUnpairedTwinWin(version: string | undefined): boolean {
  return comparesSeamstressRegistrations(version) || version === LATE_TWIN_WIN_RULESET_VERSION;
}

export function revalidatesLibrarianZero(version: string | undefined): boolean {
  return defersUnpairedTwinWin(version) || version === LIBRARIAN_WAKE_ZERO_RULESET_VERSION;
}

export function showsReturnedGodfatherCard(version: string | undefined): boolean {
  return revalidatesLibrarianZero(version) || version === GODFATHER_RETURN_CARD_RULESET_VERSION;
}

export function requiresMoonchildAnnouncementDay(version: string | undefined): boolean {
  return showsReturnedGodfatherCard(version) || version === MOONCHILD_ANNOUNCEMENT_RULESET_VERSION;
}

export function queuesGoonAlignmentReveal(version: string | undefined): boolean {
  return requiresMoonchildAnnouncementDay(version) || version === GOON_ALIGNMENT_RULESET_VERSION;
}

function usesIntegratedRules(version: string | undefined): boolean {
  return (
    version === FULL_RULESET_VERSION ||
    version === MATHEMATICIAN_HOLDERS_RULESET_VERSION ||
    version === DAY_SWEETHEART_RULESET_VERSION ||
    version === MIDGAME_TWIN_REVEALS_RULESET_VERSION ||
    version === RULE_FOLLOWUPS_RULESET_VERSION ||
    version === GOON_ALIGNMENT_RULESET_VERSION ||
    version === MOONCHILD_ANNOUNCEMENT_RULESET_VERSION ||
    version === GODFATHER_RETURN_CARD_RULESET_VERSION ||
    version === LIBRARIAN_WAKE_ZERO_RULESET_VERSION ||
    version === LATE_TWIN_WIN_RULESET_VERSION ||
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
    (version != null && comparesSeamstressRegistrations(version))
  );
}

export function excludesOnlyOwnMathematicianMark(version: string | undefined): boolean {
  return (
    version == null ||
    version === MATHEMATICIAN_HOLDERS_RULESET_VERSION ||
    version === RULE_FOLLOWUPS_RULESET_VERSION ||
    version === GOON_ALIGNMENT_RULESET_VERSION ||
    version === MOONCHILD_ANNOUNCEMENT_RULESET_VERSION ||
    version === GODFATHER_RETURN_CARD_RULESET_VERSION ||
    version === LIBRARIAN_WAKE_ZERO_RULESET_VERSION ||
    version === LATE_TWIN_WIN_RULESET_VERSION ||
    comparesSeamstressRegistrations(version)
  );
}

export function resolvesDaySweetheart(version: string | undefined): boolean {
  return (
    version == null ||
    version === DAY_SWEETHEART_RULESET_VERSION ||
    version === RULE_FOLLOWUPS_RULESET_VERSION ||
    version === GOON_ALIGNMENT_RULESET_VERSION ||
    version === MOONCHILD_ANNOUNCEMENT_RULESET_VERSION ||
    version === GODFATHER_RETURN_CARD_RULESET_VERSION ||
    version === LIBRARIAN_WAKE_ZERO_RULESET_VERSION ||
    version === LATE_TWIN_WIN_RULESET_VERSION ||
    comparesSeamstressRegistrations(version)
  );
}

export function queuesMidgameTwinReveals(version: string | undefined): boolean {
  return (
    version == null ||
    version === MIDGAME_TWIN_REVEALS_RULESET_VERSION ||
    version === RULE_FOLLOWUPS_RULESET_VERSION ||
    version === GOON_ALIGNMENT_RULESET_VERSION ||
    version === MOONCHILD_ANNOUNCEMENT_RULESET_VERSION ||
    version === GODFATHER_RETURN_CARD_RULESET_VERSION ||
    version === LIBRARIAN_WAKE_ZERO_RULESET_VERSION ||
    version === LATE_TWIN_WIN_RULESET_VERSION ||
    comparesSeamstressRegistrations(version)
  );
}

export const SUPPORTED_RULESET_VERSIONS = new Set([
  LEGACY_RULESET_VERSION,
  ANY_ROLE_ZERO_RULESET_VERSION,
  REPEATED_DEMON_WAKE_RULESET_VERSION,
  OPEN_TINKER_STEP_RULESET_VERSION,
  ANY_STEP_RESURRECTS_RULESET_VERSION,
  OPEN_PITHAG_STEP_RULESET_VERSION,
  // The released 0.4.1 version: its journals keep the free-text Dreamer and
  // Sage answers, so it must stay importable and replayable.
  "tb-bmr-snv-2026-11-17.4",
  INFO_PAIR_RULESET_VERSION,
  MANDATORY_STEP_SKIP_RULESET_VERSION,
  SEAT_ORDER_SETUP_RULESET_VERSION,
  FULL_ONE_OF_TWO_RULESET_VERSION,
  FIRST_NIGHT_TINKER_RULESET_VERSION,
  EVIL_TWIN_SHOWN_RULESET_VERSION,
  DEMON_ATTACK_SOURCE_RULESET_VERSION,
  STEP_CHOICE_LOG_RULESET_VERSION,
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
  SV_COMMAND_CONTRACTS_RULESET_VERSION,
  TOKEN_REVEALS_RULESET_VERSION,
  FULL_RULESET_VERSION,
  MATHEMATICIAN_HOLDERS_RULESET_VERSION,
  DAY_SWEETHEART_RULESET_VERSION,
  MIDGAME_TWIN_REVEALS_RULESET_VERSION,
  RULE_FOLLOWUPS_RULESET_VERSION,
  GOON_ALIGNMENT_RULESET_VERSION,
  MOONCHILD_ANNOUNCEMENT_RULESET_VERSION,
  GODFATHER_RETURN_CARD_RULESET_VERSION,
  LIBRARIAN_WAKE_ZERO_RULESET_VERSION,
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
  GAMBLER_REGISTRATION_RULESET_VERSION,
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
]);

/** Whether a command recorded under this version answers a zero held for any role. */
export function answersZeroForAnyRole(version: string | undefined): boolean {
  return version === LEGACY_RULESET_VERSION || version === ANY_ROLE_ZERO_RULESET_VERSION;
}

/**
 * Whether a command recorded under this version requires the checked Dreamer
 * and Sage pair. A direct call without a version uses current behavior; every
 * recorded version before `INFO_PAIR_RULESET_VERSION` keeps the free-text note.
 */
export function requiresInfoPair(version: string | undefined): boolean {
  return (
    version == null ||
    version === INFO_PAIR_RULESET_VERSION ||
    version === MANDATORY_STEP_SKIP_RULESET_VERSION ||
    version === SEAT_ORDER_SETUP_RULESET_VERSION ||
    version === FULL_ONE_OF_TWO_RULESET_VERSION ||
    version === FIRST_NIGHT_TINKER_RULESET_VERSION ||
    version === EVIL_TWIN_SHOWN_RULESET_VERSION ||
    version === DEMON_ATTACK_SOURCE_RULESET_VERSION ||
    version === STEP_CHOICE_LOG_RULESET_VERSION ||
    version === REVEAL_STEPS_RULESET_VERSION ||
    version === SV_DEMON_DEATH_RULESET_VERSION ||
    version === TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION ||
    version === CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION ||
    version === ATTACK_ORDER_RULESET_VERSION ||
    version === MOONCHILD_REGISTERED_DEAD_RULESET_VERSION ||
    version === GAMBLER_GUESS_RULESET_VERSION ||
    version === INNKEEPER_NOTE_RULESET_VERSION ||
    version === RESURRECTED_KNOWING_RULESET_VERSION ||
    version === LUNATIC_FIRST_PRETEND_RULESET_VERSION ||
    version === BMR_KILLING_OUTCOME_RULESET_VERSION ||
    usesIntegratedRules(version) ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    version === TOKEN_REVEALS_RULESET_VERSION
  );
}

/**
 * Whether a death recorded under this version names the attacker. Older
 * journals have no such field, so replay must not add one and break equality.
 */
export function recordsAttackSource(version: string | undefined): boolean {
  return (
    version == null ||
    version === INFO_PAIR_RULESET_VERSION ||
    version === MANDATORY_STEP_SKIP_RULESET_VERSION ||
    version === SEAT_ORDER_SETUP_RULESET_VERSION ||
    version === FULL_ONE_OF_TWO_RULESET_VERSION ||
    version === FIRST_NIGHT_TINKER_RULESET_VERSION ||
    version === EVIL_TWIN_SHOWN_RULESET_VERSION ||
    version === DEMON_ATTACK_SOURCE_RULESET_VERSION ||
    version === STEP_CHOICE_LOG_RULESET_VERSION ||
    version === REVEAL_STEPS_RULESET_VERSION ||
    version === SV_DEMON_DEATH_RULESET_VERSION ||
    version === TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION ||
    version === CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION ||
    version === ATTACK_ORDER_RULESET_VERSION ||
    version === MOONCHILD_REGISTERED_DEAD_RULESET_VERSION ||
    version === GAMBLER_GUESS_RULESET_VERSION ||
    version === INNKEEPER_NOTE_RULESET_VERSION ||
    version === RESURRECTED_KNOWING_RULESET_VERSION ||
    version === LUNATIC_FIRST_PRETEND_RULESET_VERSION ||
    version === BMR_KILLING_OUTCOME_RULESET_VERSION ||
    usesIntegratedRules(version) ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    version === TOKEN_REVEALS_RULESET_VERSION
  );
}

/**
 * Whether a death recorded under this version records the Demon attribution
 * on a typed attack. Older journals have the attacker without `demon`, so
 * replay must not add it and break equality.
 */
export function recordsDemonAttackSource(version: string | undefined): boolean {
  return (
    version == null ||
    version === DEMON_ATTACK_SOURCE_RULESET_VERSION ||
    version === STEP_CHOICE_LOG_RULESET_VERSION ||
    version === REVEAL_STEPS_RULESET_VERSION ||
    version === SV_DEMON_DEATH_RULESET_VERSION ||
    version === TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION ||
    version === CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION ||
    version === ATTACK_ORDER_RULESET_VERSION ||
    version === MOONCHILD_REGISTERED_DEAD_RULESET_VERSION ||
    version === GAMBLER_GUESS_RULESET_VERSION ||
    version === INNKEEPER_NOTE_RULESET_VERSION ||
    version === RESURRECTED_KNOWING_RULESET_VERSION ||
    version === LUNATIC_FIRST_PRETEND_RULESET_VERSION ||
    version === BMR_KILLING_OUTCOME_RULESET_VERSION ||
    usesIntegratedRules(version) ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    version === TOKEN_REVEALS_RULESET_VERSION
  );
}

/**
 * Whether a command recorded under this version writes the actor, the targets
 * and the Courtier's character to the log. Older journals stay as recorded.
 */
export function recordsStepChoice(version: string | undefined): boolean {
  return (
    version == null ||
    version === STEP_CHOICE_LOG_RULESET_VERSION ||
    version === REVEAL_STEPS_RULESET_VERSION ||
    version === SV_DEMON_DEATH_RULESET_VERSION ||
    version === TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION ||
    version === CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION ||
    version === ATTACK_ORDER_RULESET_VERSION ||
    version === MOONCHILD_REGISTERED_DEAD_RULESET_VERSION ||
    version === GAMBLER_GUESS_RULESET_VERSION ||
    version === INNKEEPER_NOTE_RULESET_VERSION ||
    version === RESURRECTED_KNOWING_RULESET_VERSION ||
    version === LUNATIC_FIRST_PRETEND_RULESET_VERSION ||
    version === BMR_KILLING_OUTCOME_RULESET_VERSION ||
    usesIntegratedRules(version) ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    version === TOKEN_REVEALS_RULESET_VERSION
  );
}

/**
 * Whether a command recorded under this version validates the Sects & Violets
 * Demon outcome: only the chosen target, no more deaths than the step allows,
 * and no empty night for a sober, healthy Demon. A direct call without a
 * version uses the new rule; older journals keep what they recorded.
 */
export function validatesSvDemonDeath(version: string | undefined): boolean {
  return (
    version == null ||
    version === SV_DEMON_DEATH_RULESET_VERSION ||
    version === TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION ||
    version === CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION ||
    version === ATTACK_ORDER_RULESET_VERSION ||
    version === MOONCHILD_REGISTERED_DEAD_RULESET_VERSION ||
    version === GAMBLER_GUESS_RULESET_VERSION ||
    version === INNKEEPER_NOTE_RULESET_VERSION ||
    version === RESURRECTED_KNOWING_RULESET_VERSION ||
    version === LUNATIC_FIRST_PRETEND_RULESET_VERSION ||
    version === BMR_KILLING_OUTCOME_RULESET_VERSION ||
    usesIntegratedRules(version) ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    version === TOKEN_REVEALS_RULESET_VERSION
  );
}

/**
 * Whether a command recorded under this version wakes a new Demon the way it
 * did before the fix: again on the night after a night change, and, after a
 * named heir, only when a later step of the night ends.
 */
export function repeatsDemonWake(version: string | undefined): boolean {
  return (
    version === LEGACY_RULESET_VERSION ||
    version === ANY_ROLE_ZERO_RULESET_VERSION ||
    version === REPEATED_DEMON_WAKE_RULESET_VERSION
  );
}

/**
 * Whether a command recorded under this version lets the host mark any death
 * on the Tinker's step, also while the Tinker is drunk or poisoned.
 */
export function marksAnyDeathOnTinkerStep(version: string | undefined): boolean {
  return (
    version === LEGACY_RULESET_VERSION ||
    version === ANY_ROLE_ZERO_RULESET_VERSION ||
    version === REPEATED_DEMON_WAKE_RULESET_VERSION ||
    version === OPEN_TINKER_STEP_RULESET_VERSION
  );
}

/**
 * Whether a command recorded under this version lets the host mark deaths on
 * a Pit-Hag step before the chosen character creates a Demon.
 */
export function marksPithagDeathsOnAnyStep(version: string | undefined): boolean {
  return (
    version === LEGACY_RULESET_VERSION ||
    version === ANY_ROLE_ZERO_RULESET_VERSION ||
    version === REPEATED_DEMON_WAKE_RULESET_VERSION ||
    version === OPEN_TINKER_STEP_RULESET_VERSION ||
    version === ANY_STEP_RESURRECTS_RULESET_VERSION ||
    version === OPEN_PITHAG_STEP_RULESET_VERSION
  );
}

/**
 * Whether a command recorded under this version lets the host bring a player
 * back on a Bad Moon Rising night step whose ability does not resurrect.
 */
export function resurrectsOnAnyStep(version: string | undefined): boolean {
  return (
    version === LEGACY_RULESET_VERSION ||
    version === ANY_ROLE_ZERO_RULESET_VERSION ||
    version === REPEATED_DEMON_WAKE_RULESET_VERSION ||
    version === OPEN_TINKER_STEP_RULESET_VERSION ||
    version === ANY_STEP_RESURRECTS_RULESET_VERSION
  );
}

/**
 * Whether a command recorded under this version refuses a skip of a living
 * actor's mandatory step. A direct call without a version uses the new rule;
 * every recorded version before it keeps the old skip so its journal replays.
 */
export function rejectsMandatorySkip(version: string | undefined): boolean {
  return (
    version == null ||
    version === MANDATORY_STEP_SKIP_RULESET_VERSION ||
    version === SEAT_ORDER_SETUP_RULESET_VERSION ||
    version === FULL_ONE_OF_TWO_RULESET_VERSION ||
    version === FIRST_NIGHT_TINKER_RULESET_VERSION ||
    version === EVIL_TWIN_SHOWN_RULESET_VERSION ||
    version === DEMON_ATTACK_SOURCE_RULESET_VERSION ||
    version === STEP_CHOICE_LOG_RULESET_VERSION ||
    version === REVEAL_STEPS_RULESET_VERSION ||
    version === SV_DEMON_DEATH_RULESET_VERSION ||
    version === TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION ||
    version === CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION ||
    version === ATTACK_ORDER_RULESET_VERSION ||
    version === MOONCHILD_REGISTERED_DEAD_RULESET_VERSION ||
    version === GAMBLER_GUESS_RULESET_VERSION ||
    version === INNKEEPER_NOTE_RULESET_VERSION ||
    version === RESURRECTED_KNOWING_RULESET_VERSION ||
    version === LUNATIC_FIRST_PRETEND_RULESET_VERSION ||
    version === BMR_KILLING_OUTCOME_RULESET_VERSION ||
    usesIntegratedRules(version) ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    version === TOKEN_REVEALS_RULESET_VERSION
  );
}

/**
 * Whether a command recorded under this version keeps the seat order fixed
 * after setup. A direct call without a version uses the new rule; every
 * recorded version before it keeps the mid-game reorder so its journal replays.
 */
export function restrictsSeatOrder(version: string | undefined): boolean {
  return (
    version == null ||
    version === SEAT_ORDER_SETUP_RULESET_VERSION ||
    version === FULL_ONE_OF_TWO_RULESET_VERSION ||
    version === FIRST_NIGHT_TINKER_RULESET_VERSION ||
    version === EVIL_TWIN_SHOWN_RULESET_VERSION ||
    version === DEMON_ATTACK_SOURCE_RULESET_VERSION ||
    version === STEP_CHOICE_LOG_RULESET_VERSION ||
    version === REVEAL_STEPS_RULESET_VERSION ||
    version === SV_DEMON_DEATH_RULESET_VERSION ||
    version === TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION ||
    version === CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION ||
    version === ATTACK_ORDER_RULESET_VERSION ||
    version === MOONCHILD_REGISTERED_DEAD_RULESET_VERSION ||
    version === GAMBLER_GUESS_RULESET_VERSION ||
    version === INNKEEPER_NOTE_RULESET_VERSION ||
    version === RESURRECTED_KNOWING_RULESET_VERSION ||
    version === LUNATIC_FIRST_PRETEND_RULESET_VERSION ||
    version === BMR_KILLING_OUTCOME_RULESET_VERSION ||
    usesIntegratedRules(version) ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    version === TOKEN_REVEALS_RULESET_VERSION
  );
}

/**
 * Whether the first-night queue includes the Tinker's death step. A direct
 * call without a version uses current behavior; every recorded version before
 * `FIRST_NIGHT_TINKER_RULESET_VERSION` keeps its old queue so its journal
 * replays as written.
 */
export function buildsFirstNightTinker(version: string | undefined): boolean {
  return (
    version == null ||
    version === FIRST_NIGHT_TINKER_RULESET_VERSION ||
    version === EVIL_TWIN_SHOWN_RULESET_VERSION ||
    version === DEMON_ATTACK_SOURCE_RULESET_VERSION ||
    version === STEP_CHOICE_LOG_RULESET_VERSION ||
    version === REVEAL_STEPS_RULESET_VERSION ||
    version === SV_DEMON_DEATH_RULESET_VERSION ||
    version === TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION ||
    version === CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION ||
    version === ATTACK_ORDER_RULESET_VERSION ||
    version === MOONCHILD_REGISTERED_DEAD_RULESET_VERSION ||
    version === GAMBLER_GUESS_RULESET_VERSION ||
    version === INNKEEPER_NOTE_RULESET_VERSION ||
    version === RESURRECTED_KNOWING_RULESET_VERSION ||
    version === LUNATIC_FIRST_PRETEND_RULESET_VERSION ||
    version === BMR_KILLING_OUTCOME_RULESET_VERSION ||
    usesIntegratedRules(version) ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    version === TOKEN_REVEALS_RULESET_VERSION
  );
}

/** Whether a command recorded under this version must name both players of a
 * one-of-two answer and, while the ability works, the prepared character and
 * pair. A direct call without a version uses the new rule; every recorded
 * version before `FULL_ONE_OF_TWO_RULESET_VERSION` keeps the role-only check.
 */
export function validatesOneOfTwoAnswer(version: string | undefined): boolean {
  return (
    version == null ||
    version === FULL_ONE_OF_TWO_RULESET_VERSION ||
    version === FIRST_NIGHT_TINKER_RULESET_VERSION ||
    version === EVIL_TWIN_SHOWN_RULESET_VERSION ||
    version === DEMON_ATTACK_SOURCE_RULESET_VERSION ||
    version === STEP_CHOICE_LOG_RULESET_VERSION ||
    version === REVEAL_STEPS_RULESET_VERSION ||
    version === SV_DEMON_DEATH_RULESET_VERSION ||
    version === TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION ||
    version === CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION ||
    version === ATTACK_ORDER_RULESET_VERSION ||
    version === MOONCHILD_REGISTERED_DEAD_RULESET_VERSION ||
    version === GAMBLER_GUESS_RULESET_VERSION ||
    version === INNKEEPER_NOTE_RULESET_VERSION ||
    version === RESURRECTED_KNOWING_RULESET_VERSION ||
    version === LUNATIC_FIRST_PRETEND_RULESET_VERSION ||
    version === BMR_KILLING_OUTCOME_RULESET_VERSION ||
    usesIntegratedRules(version) ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    version === TOKEN_REVEALS_RULESET_VERSION
  );
}

/**
 * Whether a command recorded under this version records the typed Evil Twin
 * introduction. A direct call without a version uses current behavior; every
 * recorded version before `EVIL_TWIN_SHOWN_RULESET_VERSION` keeps the
 * text-only note so its journal replays as written.
 */
export function recordsEvilTwinShown(version: string | undefined): boolean {
  return (
    version == null ||
    version === EVIL_TWIN_SHOWN_RULESET_VERSION ||
    version === DEMON_ATTACK_SOURCE_RULESET_VERSION ||
    version === STEP_CHOICE_LOG_RULESET_VERSION ||
    version === REVEAL_STEPS_RULESET_VERSION ||
    version === SV_DEMON_DEATH_RULESET_VERSION ||
    version === TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION ||
    version === CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION ||
    version === ATTACK_ORDER_RULESET_VERSION ||
    version === MOONCHILD_REGISTERED_DEAD_RULESET_VERSION ||
    version === GAMBLER_GUESS_RULESET_VERSION ||
    version === INNKEEPER_NOTE_RULESET_VERSION ||
    version === RESURRECTED_KNOWING_RULESET_VERSION ||
    version === LUNATIC_FIRST_PRETEND_RULESET_VERSION ||
    version === BMR_KILLING_OUTCOME_RULESET_VERSION ||
    usesIntegratedRules(version) ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    version === TOKEN_REVEALS_RULESET_VERSION
  );
}

/** Whether a command recorded under this version queues the change reveals. */
export function queuesChangeReveals(version: string | undefined): boolean {
  return (
    version === REVEAL_STEPS_RULESET_VERSION ||
    version === SV_DEMON_DEATH_RULESET_VERSION ||
    version === TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION ||
    version === CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION ||
    version === ATTACK_ORDER_RULESET_VERSION ||
    version === MOONCHILD_REGISTERED_DEAD_RULESET_VERSION ||
    version === GAMBLER_GUESS_RULESET_VERSION ||
    version === INNKEEPER_NOTE_RULESET_VERSION ||
    version === RESURRECTED_KNOWING_RULESET_VERSION ||
    version === LUNATIC_FIRST_PRETEND_RULESET_VERSION ||
    version === BMR_KILLING_OUTCOME_RULESET_VERSION ||
    usesIntegratedRules(version) ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    version === TOKEN_REVEALS_RULESET_VERSION
  );
}

/**
 * Whether a Tea Lady protection requires two distinct good registered-alive
 * neighbours, one on each side of her seat. A direct call without a version
 * uses the new rule; every recorded version before
 * `TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION` protected a lone surviving
 * neighbour, so its recorded prevention still replays.
 */
export function requiresTwoGoodNeighbours(version: string | undefined): boolean {
  return (
    version == null ||
    version === TEALADY_GOOD_NEIGHBOURS_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether a command recorded under this version counts an optional step the
 * actor woke for and declined as a wake. A direct call without a version uses
 * the new rule; every recorded version before
 * `CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION` keeps the old count so its
 * journal's note replays as written (Chambermaid r3310).
 */
export function countsDeclinedWake(version: string | undefined): boolean {
  return (
    version == null ||
    version === CHAMBERMAID_DECLINED_WAKE_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether a command recorded under this version resolves an attack's deaths in
 * the order the host chose the targets. A direct call without a version uses
 * the new rule; every recorded version before `ATTACK_ORDER_RULESET_VERSION`
 * keeps the old order so its journal replays.
 */
export function resolvesDeathsInChosenOrder(version: string | undefined): boolean {
  return (
    version == null || version === ATTACK_ORDER_RULESET_VERSION || usesIntegratedRules(version)
  );
}

/**
 * Whether a command recorded under this version refuses a Moonchild choice of
 * a player who registers dead. A direct call without a version uses the new
 * rule; every recorded version before `MOONCHILD_REGISTERED_DEAD_RULESET_VERSION`
 * keeps the physically-alive check so its journal replays as written.
 */
export function rejectsRegisteredDeadChoice(version: string | undefined): boolean {
  return (
    version == null ||
    version === MOONCHILD_REGISTERED_DEAD_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether a command recorded under this version requires the Gambler's
 * character guess. A direct call without a version uses the new rule; every
 * recorded version before `GAMBLER_GUESS_RULESET_VERSION` keeps the target-only
 * completion so its journal replays as written (Gambler r3304, issue #629).
 */
export function requiresGamblerGuess(version: string | undefined): boolean {
  return (
    version == null || version === GAMBLER_GUESS_RULESET_VERSION || usesIntegratedRules(version)
  );
}

/**
 * Whether an Innkeeper step recorded under this version writes the note that
 * tells what actually happened. A direct call without a version uses the new
 * note; every recorded version before `INNKEEPER_NOTE_RULESET_VERSION` keeps
 * the note it recorded, so its journal replays byte-identically (Innkeeper
 * r3305, issue #629).
 */
export function writesTrueInnkeeperNote(version: string | undefined): boolean {
  return (
    version == null || version === INNKEEPER_NOTE_RULESET_VERSION || usesIntegratedRules(version)
  );
}

/**
 * Whether a command recorded under this version wakes a resurrected "you start
 * knowing" player at once, right after the reviving step. A direct call without
 * a version uses the new rule; every recorded version before
 * `RESURRECTED_KNOWING_RULESET_VERSION` keeps the printed slot so its journal
 * replays as written.
 */
export function wakesResurrectedKnowing(version: string | undefined): boolean {
  return (
    version == null ||
    version === RESURRECTED_KNOWING_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether a first-night Lunatic step is the shown Demon's pretend attack.
 * A direct call without a version uses the new rule; every recorded version
 * before `LUNATIC_FIRST_PRETEND_RULESET_VERSION` keeps the Minion-tip step so
 * its journal replays as written (Lunatic r3112, Pukka r3249, issue #629).
 */
export function lunaticFirstNightPretend(version: string | undefined): boolean {
  return (
    version == null ||
    version === LUNATIC_FIRST_PRETEND_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether a command recorded under this version refuses a Bad Moon Rising
 * killing step whose chosen, living, unprotected target has no recorded death.
 * A direct call without a version uses the new rule; older journals keep the
 * deaths they recorded.
 */
export function requiresBmrKillingOutcome(version: string | undefined): boolean {
  return (
    version == null ||
    version === BMR_KILLING_OUTCOME_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether a command recorded under this version enforces the four audited
 * Sects & Violets command contracts. A direct call without a version uses the
 * new rule; every recorded version before `SV_COMMAND_CONTRACTS_RULESET_VERSION`
 * keeps the outcome it was recorded with.
 */
export function enforcesSvCommandContracts(version: string | undefined): boolean {
  return (
    version == null ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether the Sweetheart's death choice is mandatory while the ability works,
 * so the night cannot close without the drunk (Sweetheart r3338). A command
 * recorded before it keeps the old skip so its journal replays.
 */
export function requiresSweetheartDeathChoice(version: string | undefined): boolean {
  return (
    version == null ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether the Klutz records the public choice only after the death is
 * announced, never during the night that hid it (Klutz r3335). A command
 * recorded before it keeps its night choice so its journal replays.
 */
export function refusesKlutzChoiceAtNight(version: string | undefined): boolean {
  return (
    version == null ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether a Barber pair that holds a dead Demon is refused (Barber r3341: the
 * Demon may choose 2 players, but never another Demon; a dead Demon has no
 * ability and cannot be the chooser). A command recorded before it keeps the
 * old acceptance so its journal replays.
 */
export function refusesDeadDemonInBarberPair(version: string | undefined): boolean {
  return (
    version == null ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether a persistent curse or madness needs its source to still hold the
 * character. A source that changed character no longer owns the effect it
 * placed (States r1039, Glossary r3403). A command recorded before this
 * version keeps the old read so its journal replays as written.
 */
export function requiresSourceCharacter(version: string | undefined): boolean {
  return (
    version == null ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether a Demon the Pit-Hag creates takes its own optional step instead of
 * being suppressed (Pit-Hag r3326: the host may wake the new Demon, see its
 * choice, and decide that no one dies). A command recorded before it keeps the
 * old suppression so its journal replays.
 */
export function queuesCreatedDemonWake(version: string | undefined): boolean {
  return (
    version == null ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * The first version whose Snake Charmer, Oracle and Klutz checks read the
 * registered death instead of physical life (Zombuul r3263: "counts as a dead
 * player in almost every way"). A command recorded before it keeps the old
 * reading, so its journal replays unchanged.
 */
export const SV_REGISTERED_LIFE_RULESET_VERSION = "tb-bmr-snv-2026-12-06.11";

/** Whether a command recorded under this version reads the registered death. */
export function readsRegisteredLife(version: string | undefined): boolean {
  return (
    version == null ||
    version === SV_REGISTERED_LIFE_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * The first version whose completed Mathematician wake removes the ABNORMAL
 * reminders only while the holder's ability works (Mathematician r3365,
 * States r1039). A command recorded before it keeps the old unconditional
 * clear, so its journal replays unchanged.
 */
export const WORKING_MATHEMATICIAN_LEDGER_RULESET_VERSION = "tb-bmr-snv-2026-12-06.11";

/** Whether only a working holder's completed wake removes the reminders. */
export function requiresWorkingLedgerClear(version: string | undefined): boolean {
  return (
    version == null ||
    version === WORKING_MATHEMATICIAN_LEDGER_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether a command recorded under this version queues the separate token
 * reveals: the Exorcist block, the Cerenovus madness, the Godfather Outsiders,
 * the Evil Twin pair and the Lunatic pick. A direct call without a version uses
 * the new rule; older journals keep their queue so they replay as written.
 */
export function queuesTokenReveals(version: string | undefined): boolean {
  return (
    version == null ||
    version === TOKEN_REVEALS_RULESET_VERSION ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

/**
 * Whether a command recorded under this version freezes a reveal's parts on
 * the step. The change-reveal identities that predate it queued their steps
 * without the field, so replay must not add one and break journal equality. A
 * direct call without a version uses the current rule.
 */
export function freezesRevealParts(version: string | undefined): boolean {
  return (
    version == null ||
    version === TOKEN_REVEALS_RULESET_VERSION ||
    version === SV_COMMAND_CONTRACTS_RULESET_VERSION ||
    usesIntegratedRules(version)
  );
}

export function usesBmrGoonAttackPrefix(version?: string | null): boolean {
  return (
    version == null ||
    version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
    version === ABILITY_LIFECYCLE_RULESET_VERSION ||
    version === CATFISHING_ACQUISITION_RULESET_VERSION ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function resolvesShabalothRegurgitationFirst(version?: string | null): boolean {
  return (
    version == null ||
    version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
    version === ABILITY_LIFECYCLE_RULESET_VERSION ||
    version === CATFISHING_ACQUISITION_RULESET_VERSION ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function resolvesGrandmotherAtDeath(version?: string | null): boolean {
  return (
    version == null ||
    version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
    version === ABILITY_LIFECYCLE_RULESET_VERSION ||
    version === CATFISHING_ACQUISITION_RULESET_VERSION ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function suppressesImpairedLunaticReport(version?: string | null): boolean {
  return (
    version == null ||
    version === BMR_AUDIT_COMBINED_RULESET_VERSION ||
    version === ABILITY_LIFECYCLE_RULESET_VERSION ||
    version === CATFISHING_ACQUISITION_RULESET_VERSION ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function chatastropheLunaticPhraseOnly(version?: string | null): boolean {
  return (
    version == null ||
    version === CHATASTROPHE_LUNATIC_RULESET_VERSION ||
    version === TRAVELLER_EXILE_RULESET_VERSION ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function reconcilesVigormortisAfterCorrection(version?: string): boolean {
  return (
    version == null ||
    version === CORRECTED_VIGORMORTIS_RULESET_VERSION ||
    version === VIGORMORTIS_INSTANCE_RULESET_VERSION
  );
}

export function endsVigormortisRetentionOnAbilityLoss(version?: string): boolean {
  return version == null || version === VIGORMORTIS_INSTANCE_RULESET_VERSION;
}
