import { isBoolean, isExternalRecord, isNumber, isString } from "../model/external.ts";
import { usesNativeCatfishingAcquisition } from "./catfishing-acquired.ts";
import { decodeRevolutionaryRegistration } from "../model/revolutionary.ts";
// The engine's facts for one information ability. Extracted from
// `information.ts` so an engine path that decorates an answer in place (the
// Sects & Violets answer factory) can hand a role module the same context
// without importing the dispatcher and closing a cycle.
import type { CharacterTeam } from "../model/role-ids.ts";
import type { DeadAt, GameState, Player, RoleId } from "../model/types.ts";

import { ALL_ROLES, SUPPORTED_ROLES, roleTeam } from "../model/rules.ts";
import { playerById, realTeamOf, executionDeathForDay, registersAlive } from "../model/state.ts";
import { isLilMonstaHolder } from "../model/lilmonsta.ts";

import { aliveNeighbors } from "./context.ts";
import { excludesOnlyOwnMathematicianMark, readsRegisteredLife } from "./command-versions.ts";
import { isImpaired } from "./effects.ts";
import type { InformationContext } from "../roles/ability.ts";
import { CURRENT_WAKE_RULES, wokeTonight } from "../roles/wake-facts.ts";
import type { WakeRules } from "../roles/wake-facts.ts";
import { countsDeclinedWake, filtersBalloonistAnswers } from "./command-versions.ts";

export type Registrations = Record<string, string>;

// Registration is an ability (Spy r3269, Recluse r3229): a drunk or poisoned
// registrant has no ability, so the override never reaches an information path.
function registrationApplies(state: GameState, player: Player | null): boolean {
  return player ? !isImpaired(state, player.id) : false;
}

export function alignmentOf(
  state: GameState,
  player: Player | null,
  registrations: Registrations = {},
): "good" | "evil" | null {
  if (!player) return null;
  const rev = decodeRevolutionaryRegistration(registrations[player.id]);

  if (rev?.alignment) return rev.alignment;
  const override = registrationApplies(state, player) ? registrations[player.id] : undefined;

  if (override === "good" || override === "evil") return override;

  return realTeamOf(player) === "evil" ? "evil" : "good";
}

export function registersAsDemon(
  state: GameState,
  player: Player | null,
  registrations: Registrations = {},
): boolean {
  if (!player) return false;

  if (roleTeam(player.roleId || "") === "demon" || isLilMonstaHolder(state, player)) return true;

  if (player.roleId === "recluse") {
    return registrationApplies(state, player) && registrations[player.id] === "demon";
  }

  return false;
}

export function registersAsTownsfolk(
  state: GameState,
  player: Player | null,
  registrations: Registrations = {},
): boolean {
  if (!player) return false;

  if (roleTeam(player.roleId || "") === "townsfolk") return true;

  return (
    player.roleId === "spy" &&
    registrationApplies(state, player) &&
    registrations[player.id] === "townsfolk"
  );
}

export function registersAsMinion(
  state: GameState,
  player: Player | null,
  registrations: Registrations = {},
): boolean {
  if (!player) return false;

  if (roleTeam(player.roleId || "") === "minion") return true;

  return (
    player.roleId === "recluse" &&
    registrationApplies(state, player) &&
    registrations[player.id] === "minion"
  );
}

export function registersAsOutsider(
  state: GameState,
  player: Player | null,
  registrations: Registrations = {},
): boolean {
  if (!player) return false;

  if (roleTeam(player.roleId || "") === "outsider") return true;

  return (
    player.roleId === "spy" &&
    registrationApplies(state, player) &&
    registrations[player.id] === "outsider"
  );
}

export function characterChoices(
  state: GameState,
  targetId: string,
  actorImpaired: boolean = false,
  registrations: Registrations = {},
): RoleId[] {
  // The token bag holds the script's characters; a game without a script
  // keeps every supported character.
  const scriptRoles = state.script?.roles?.length ? state.script.roles : SUPPORTED_ROLES;

  if (actorImpaired) return scriptRoles.slice();
  const rev = decodeRevolutionaryRegistration(registrations[targetId]);

  if (rev?.roleId && scriptRoles.includes(rev.roleId)) return [rev.roleId];

  return registrationChoices(state, targetId, scriptRoles);
}

function registrationChoices(
  state: GameState,
  targetId: string,
  scriptRoles: readonly RoleId[],
): RoleId[] {
  const player = playerById(state, targetId);

  if (!player) return [];
  const roleId = player.roleId;

  if (!roleId) return [];

  // A drunk or poisoned Spy or Recluse has no registration to show.
  if (isImpaired(state, targetId)) return [roleId];

  if (roleId === "recluse") {
    return [roleId].concat(
      scriptRoles.filter((id) => roleTeam(id) === "minion" || roleTeam(id) === "demon"),
    );
  }

  if (roleId === "spy") {
    return [roleId].concat(
      scriptRoles.filter((id) => roleTeam(id) === "townsfolk" || roleTeam(id) === "outsider"),
    );
  }

  return [roleId];
}

// Mathematician r3365: the count is the number of characters carrying an
// ABNORMAL reminder since the last Mathematician wake. The Storyteller marks
// each abnormal working; the engine only counts and never infers the cause.
// The step clears the ledger, so the interval is exactly the live marks.
export function abnormalCount(state: GameState, exceptPlayerId?: string): number {
  const ids = new Set<string>();

  for (const mark of state.abnormal || []) {
    if (!mark || !mark.playerId || mark.playerId === exceptPlayerId) continue;
    ids.add(mark.playerId);
  }

  return ids.size;
}

function executedOn(state: GameState, dayNumber: number): InformationContext["executedToday"] {
  const death = executionDeathForDay(state, dayNumber);

  return death ? { playerId: death.playerId, roleId: death.roleId } : null;
}

// Flowergirl r3362 and Town Crier r3360: the day that just ended, read by the
// next night. Aggregate totals and token markers omit voter and nominator
// identities, so their presence never answers from a partial ledger.
export function votesOn(state: GameState, dayNumber: number): InformationContext["votesToday"] {
  const day = state.lastDay;

  if (
    !day ||
    !isNumber(day.number) ||
    !Array.isArray(day.nominations) ||
    day.number !== dayNumber ||
    day.voteCounts !== undefined
  ) {
    return null;
  }

  return {
    // Flowergirl r3362: the Demon voters recorded at vote time, so a later
    // character change neither hides the original Demon nor adds a new one.
    demonVoted: day.nominations.some((nomination) => {
      if (Array.isArray(nomination.demonVoters)) return nomination.demonVoters.length > 0;

      return (nomination.votes || []).some((id) => {
        const voter = playerById(state, String(id));

        return Boolean(voter && roleTeam(voter.roleId || "") === "demon");
      });
    }),
    // Town Crier r3360: whether the nominator was a Minion when they nominated.
    minionNominated: day.nominations.some((nomination) => {
      if (isBoolean(nomination.minionNomination)) return nomination.minionNomination;
      const nominator = playerById(state, nomination.nominatorId);

      return Boolean(nominator && roleTeam(nominator.roleId || "") === "minion");
    }),
  };
}

/** One player the Bounty Hunter was shown, and the night of the reveal. */
export interface BountyHunterReveal {
  readonly night: number;
  readonly playerId: string;
}

/**
 * The Bounty Hunter reveals the game has recorded, in journal order. The
 * journal is the only durable record: the night queue is per night. A step key
 * starts with `n<night>` and names the role, so a completed step is found
 * without re-deriving the queue.
 */
export function bountyHunterReveals(state: GameState): BountyHunterReveal[] {
  const entries =
    state.journal && Array.isArray(state.journal.entries) ? state.journal.entries : [];

  const reveals: BountyHunterReveal[] = [];
  const seen = new Set<string>();

  for (const entry of entries) {
    if (entry.type !== "completeNightStep" || !entry.payload) continue;
    const payload = entry.payload;
    const key = isString(payload.key) ? payload.key : "";

    if (!key.includes("-bountyhunter-") || seen.has(key)) continue;
    seen.add(key);
    const given = isExternalRecord(payload.given) ? payload.given : null;
    const value = given && isString(given.value) ? given.value : null;

    if (!value) continue;
    const night = Number(key.slice(1).split("-")[0]) || 1;
    reveals.push({ night, playerId: value });
  }

  return reveals;
}

/**
 * A Vortox may have forced the previous reveal to use an explicit Spy
 * or Recluse type. Keep that registration for this comparison, even if the
 * registrant is impaired now. Earlier journals use the token as before.
 */
export function previousBalloonistType(state: GameState): CharacterTeam | null {
  const entries =
    state.journal && Array.isArray(state.journal.entries) ? state.journal.entries : [];

  let previous: CharacterTeam | null = null;
  const seen = new Set<string>();

  for (const entry of entries) {
    if (entry.type !== "completeNightStep" || !entry.payload) continue;
    const payload = entry.payload;
    const key = isString(payload.key) ? payload.key : "";

    if (!key.includes("-balloonist-") || seen.has(key)) continue;
    seen.add(key);
    const given = isExternalRecord(payload.given) ? payload.given : null;
    const value = given && isString(given.value) ? given.value : null;

    if (!value) continue;
    const rawRegistrations = payload.registrations;
    const registrations = isExternalRecord(rawRegistrations) ? rawRegistrations : undefined;
    const type = registrations?.[value];
    previous =
      filtersBalloonistAnswers(entry.rulesetVersion) &&
      (type === "townsfolk" || type === "outsider" || type === "minion" || type === "demon")
        ? type
        : roleTeam(playerById(state, value)?.roleId ?? "");
  }

  return previous;
}

/** The read-only facts an information capability resolves from. */
export function informationFacts(
  state: GameState,
  query: {
    actorId: string;
    infoKind: string;
    targetIds: readonly string[];
    registrations: Registrations;
    impaired: boolean;
    at: DeadAt;
    /** v0.22.2 offered all supported tokens but only Trouble Brewing registrations. */
    legacyDreamer?: boolean;
    /** The validated Evil Twin pair, when the caller's engine path has one. */
    twins?: InformationContext["twins"];
    /** The ruleset the command was recorded under. */
    version?: string | undefined;
    /**
     * The recorded ruleset version, when a command supplies one. The wake set
     * reads a declined optional step from it, so an old journal's Chambermaid
     * answer replays exactly as recorded.
     */
    rulesetVersion?: string | undefined;
  },
): InformationContext {
  const { registrations } = query;
  const acquiredHerring = state.players[query.actorId]?.used?.catHerringId;

  const wakeRules: WakeRules =
    query.rulesetVersion === undefined
      ? CURRENT_WAKE_RULES
      : { countsDeclined: countsDeclinedWake(query.rulesetVersion) };

  return {
    actorId: query.actorId,
    infoKind: query.infoKind,
    targetIds: query.targetIds,
    impaired: query.impaired,
    at: query.at,
    seatIds: state.order.slice(),
    isAlive: (playerId) =>
      readsRegisteredLife(query.version)
        ? registersAlive(playerById(state, playerId))
        : Boolean(playerById(state, playerId)?.alive),
    abnormalCount: abnormalCount(
      state,
      query.infoKind === "mathematician" && excludesOnlyOwnMathematicianMark(query.rulesetVersion)
        ? query.actorId
        : undefined,
    ),
    wokeTonight: (playerId: string) => wokeTonight(state, playerId, wakeRules),
    aliveNeighborIds: (playerId) => aliveNeighbors(state, playerId),
    registeredTeamOf: (playerId) => alignmentOf(state, playerById(state, playerId), registrations),
    // Recluse r3229 and Spy r3269: a sober and healthy Recluse might register
    // as evil and a sober and healthy Spy as good, whatever the host has
    // chosen for this step so far.
    mayRegisterAs: (playerId, team) => {
      const player = playerById(state, playerId);

      if (alignmentOf(state, player) === team) return true;

      return Boolean(
        player &&
        player.roleId === (team === "evil" ? "recluse" : "spy") &&
        registrationApplies(state, player),
      );
    },
    registersAsDemon: (playerId) =>
      registersAsDemon(state, playerById(state, playerId), registrations),
    // The setup secret first, then the top-level field, as before the move.
    redHerringId:
      (usesNativeCatfishingAcquisition(state, query.rulesetVersion) &&
      query.infoKind === "fortuneteller" &&
      isString(acquiredHerring)
        ? acquiredHerring
        : state.setup && state.setup.herringId
          ? state.setup.herringId
          : state.herringId) ?? null,
    // Undertaker r3202: the death by execution of the day that just ended.
    executedToday: executedOn(state, query.at.number - 1),
    // The Flowergirl and Town Crier read the votes of the day that just ended.
    votesToday: votesOn(state, query.at.number - 1),
    twins: query.twins ?? null,
    shownBountyHunterIds: bountyHunterReveals(state).map((reveal) => reveal.playerId),
    previousBalloonistType: query.infoKind === "balloonist" ? previousBalloonistType(state) : null,
    // The seat's own character and, for a sober and healthy Spy or Recluse,
    // the characters it might register as, whatever the acting player's state.
    mayRegisterAsCharacters: (playerId) =>
      query.legacyDreamer
        ? registrationChoices(state, playerId, ALL_ROLES)
        : characterChoices(state, playerId, false, registrations),
    actualRoleOf: (playerId) => playerById(state, playerId)?.roleId ?? null,
    hasPlayer: (playerId) => playerById(state, playerId) != null,
    scriptRoleIds: query.legacyDreamer ? SUPPORTED_ROLES : (state.script?.roles ?? []),
  };
}
