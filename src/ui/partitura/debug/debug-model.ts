// Host-only debug menu model. Every helper builds a candidate snapshot; the
// caller dispatches it through the production command path. Nothing here
// writes the live store or bypasses validation.
import { isString } from "../../../core/model/external.ts";
import type {
  Alignment,
  DeadAt,
  Effect,
  GameState,
  Player,
  RoleId,
  Script,
  SetupInfo,
} from "../../../core/model/types.ts";

export const DEBUG_MENU_PREFERENCE = "pg.debug.menu";

export type DebugPreferenceStore = {
  read(key: string): string | null;
  write(key: string, value: string | null): void;
};

export type DebugPhase = GameState["phase"];

export type DebugEffectKind = "poison" | "drunk" | "protected";

export type DebugNightAction = "resolve" | "skip";

export interface PlayerDebugDraft {
  name: string;
  seat: number;
  roleId: RoleId | null;
  alive: boolean;
  claimed: boolean;
  team: Alignment | null;
  shownRoleId: RoleId | null;
  registeredDead: boolean;
  voteToken: boolean;
  reminders: string;
  poisoned: boolean;
  drunk: boolean;
  protected: boolean;
}

export interface InfoDebugDraft {
  roleId: RoleId | "";
  pair: [string, string];
  zero: boolean;
}

export type InfoRole = "washerwoman" | "librarian" | "investigator";

export function infoDebugDraft(state: GameState, roleId: InfoRole): InfoDebugDraft {
  const info = state.setup.info[roleId];

  if (!info) return { roleId: "", pair: ["", ""], zero: false };

  if ("zero" in info && info.zero === true) return { roleId: "", pair: ["", ""], zero: true };
  const storedRole = info.roleId;

  return {
    roleId: isString(storedRole) ? storedRole : "",
    pair: [info.pair[0] ?? "", info.pair[1] ?? ""],
    zero: false,
  };
}

export function debugQueryFlag(path: string): boolean | null {
  const query = path.split("#", 1)[0]?.split("?")[1] ?? "";

  if (!query) return null;
  const params = new URLSearchParams(query);
  const raw = params.get("debug");

  if (raw === "1") return true;

  if (raw === "0") return false;

  return null;
}

export function readDebugPreference(prefs: Pick<DebugPreferenceStore, "read">): boolean {
  return prefs.read(DEBUG_MENU_PREFERENCE) === "1";
}

export function writeDebugPreference(prefs: DebugPreferenceStore, enabled: boolean): void {
  prefs.write(DEBUG_MENU_PREFERENCE, enabled ? "1" : null);
}

export function debugSnapshot(state: GameState): GameState {
  // SAFETY: a JSON round-trip of the store's own GameState copies its data tree.
  const snapshot = JSON.parse(JSON.stringify(state)) as GameState;

  Reflect.deleteProperty(snapshot, "journal");
  Reflect.deleteProperty(snapshot, "revision");
  snapshot.applied = {};
  snapshot.storageError = null;

  return snapshot;
}

function currentCycle(state: GameState): DeadAt {
  return state.phase === "day"
    ? { phase: "day", number: Math.max(1, state.day.number) }
    : { phase: "night", number: Math.max(1, state.night.number) };
}

function uniqueId(prefix: string, existing: ReadonlySet<string>): string {
  let index = existing.size + 1;

  while (existing.has(prefix + index)) index += 1;

  return prefix + index;
}

function validEffectSource(state: GameState, targetId: string): string {
  const target = state.players[targetId];

  const candidates = state.order
    .map((id) => state.players[id])
    .filter((player): player is Player => Boolean(player));

  const usable = (player: Player) =>
    player.roleId !== "drunk" && player.roleId !== "marionette" && player.alive;

  const source =
    candidates.find((player) => player.id !== targetId && usable(player)) ??
    (target && usable(target) ? target : null) ??
    candidates.find((player) => player.roleId !== "drunk" && player.roleId !== "marionette") ??
    candidates[0];

  return source ? source.id : targetId;
}

export function setDebugEffect(
  state: GameState,
  playerId: string,
  kind: DebugEffectKind,
  active: boolean,
): void {
  state.effects = state.effects.filter(
    (effect) =>
      !(effect.targetId === playerId && effect.kind === kind && effect.id.startsWith("debug-")),
  );

  if (!active) return;
  const ids = new Set(state.effects.map((effect) => effect.id));

  const effect: Effect = {
    id: uniqueId("debug-" + kind + "-", ids),
    kind,
    sourceId: validEffectSource(state, playerId),
    targetId: playerId,
    start: currentCycle(state),
    expires: null,
    active: true,
    permanent: true,
  };

  state.effects = [...state.effects, effect];
}

export function playerHasDebugEffect(
  state: GameState,
  playerId: string,
  kind: DebugEffectKind,
): boolean {
  return state.effects.some(
    (effect) => effect.targetId === playerId && effect.kind === kind && effect.active !== false,
  );
}

export function playerDebugDraft(state: GameState, playerId: string): PlayerDebugDraft | null {
  const player = state.players[playerId];

  if (!player) return null;

  return {
    name: player.name,
    seat: player.seat,
    roleId: player.roleId,
    alive: player.alive,
    claimed: player.claimed,
    team: player.team,
    shownRoleId: player.shownRoleId,
    registeredDead: player.registeredDead === true,
    voteToken: player.voteToken,
    reminders: player.reminders.join(", "),
    poisoned: playerHasDebugEffect(state, playerId, "poison"),
    drunk: playerHasDebugEffect(state, playerId, "drunk"),
    protected: playerHasDebugEffect(state, playerId, "protected"),
  };
}

export function applyDebugPlayer(
  state: GameState,
  playerId: string,
  draft: PlayerDebugDraft,
): GameState {
  const next = debugSnapshot(state);
  const player = next.players[playerId];

  if (!player) return next;

  const desiredSeat = Math.max(1, Math.min(next.order.length, Math.trunc(draft.seat) || 1));
  const currentIndex = next.order.indexOf(playerId);

  if (currentIndex >= 0 && desiredSeat - 1 !== currentIndex) {
    next.order.splice(currentIndex, 1);
    next.order.splice(desiredSeat - 1, 0, playerId);
    next.order.forEach((id, index) => {
      const seatPlayer = next.players[id];

      if (seatPlayer) seatPlayer.seat = index + 1;
    });
  }

  const updated: Player = {
    ...player,
    name: draft.name,
    roleId: draft.roleId,
    shownRoleId: draft.shownRoleId,
    team: draft.team,
    alive: draft.alive,
    claimed: draft.claimed,
    registeredDead: draft.registeredDead,
    voteToken: draft.voteToken,
    reminders: draft.reminders
      .split(",")
      .map((entry) => entry.trim())
      .filter(Boolean),
  };

  if (draft.alive) {
    updated.deadAt = null;
  } else if (!updated.deadAt) {
    updated.deadAt = { ...currentCycle(next), cause: "debug" };
  }

  next.players[playerId] = updated;

  setDebugEffect(next, playerId, "poison", draft.poisoned);
  setDebugEffect(next, playerId, "drunk", draft.drunk);
  setDebugEffect(next, playerId, "protected", draft.protected);

  return next;
}

export function applyDebugPhase(state: GameState, phase: DebugPhase): GameState {
  const next = debugSnapshot(state);

  next.phase = phase;

  if (phase !== "over") {
    next.winner = null;
    next.reviewOpen = false;
    next.publicRevealed = false;
  }

  return next;
}

export function applyDebugScript(state: GameState, script: Script): GameState {
  const next = debugSnapshot(state);

  next.scriptId = script.id;
  next.script = structuredClone(script);

  return next;
}

export function applyDebugNightNumber(state: GameState, number: number): GameState {
  const next = debugSnapshot(state);

  next.night.number = Math.max(0, Math.trunc(number) || 0);

  return next;
}

export function applyDebugNightJump(state: GameState, index: number): GameState {
  const next = debugSnapshot(state);
  const clamped = Math.max(0, Math.min(next.night.queue.length, Math.trunc(index) || 0));

  next.night.currentIndex = clamped;

  return next;
}

export function applyDebugNightStep(
  state: GameState,
  index: number,
  action: DebugNightAction,
): GameState {
  const next = debugSnapshot(state);
  const step = next.night.queue[index];

  if (!step) return next;
  step.done = true;
  step.skipped = action === "skip";

  return next;
}

export function applyDebugDayNumber(state: GameState, number: number): GameState {
  const next = debugSnapshot(state);

  next.day.number = Math.max(0, Math.trunc(number) || 0);

  return next;
}

export function applyDebugDayStage(
  state: GameState,
  stage: { open: boolean; ended: boolean },
): GameState {
  const next = debugSnapshot(state);

  next.day.open = stage.open;
  next.day.ended = stage.ended;

  return next;
}

export function applyDebugNominationAdd(
  state: GameState,
  nominatorId: string,
  nomineeId: string,
): GameState {
  const next = debugSnapshot(state);
  const ids = new Set(next.day.nominations.map((nomination) => nomination.id));
  const id = uniqueId("debug-nomination-", ids);
  const living = next.order.filter((playerId) => next.players[playerId]?.alive).length || 1;
  const threshold = Math.min(Math.floor(living / 2) + 1, Math.ceil(next.order.length / 2));

  next.day.nominations.push({
    id,
    nominatorId,
    nomineeId,
    at: next.updatedAt || next.createdAt,
    votes: [],
    count: 0,
    threshold,
    recorded: false,
  });

  if (!next.day.activeNominationId) next.day.activeNominationId = id;

  return next;
}

export function applyDebugNominationEdit(
  state: GameState,
  nominationId: string,
  count: number,
  threshold: number,
): GameState {
  const next = debugSnapshot(state);
  const nomination = next.day.nominations.find((entry) => entry.id === nominationId);

  if (!nomination) return next;
  nomination.count = Math.max(0, Math.trunc(count) || 0);
  nomination.threshold = Math.max(0, Math.trunc(threshold) || 0);

  return next;
}

export function applyDebugNominationRemove(state: GameState, nominationId: string): GameState {
  const next = debugSnapshot(state);

  next.day.nominations = next.day.nominations.filter((entry) => entry.id !== nominationId);

  if (next.day.activeNominationId === nominationId)
    next.day.activeNominationId = next.day.nominations[0]?.id ?? null;

  return next;
}

export function applyDebugVoteCount(state: GameState, playerId: string, count: number): GameState {
  const next = debugSnapshot(state);

  next.day.voteCounts = {
    ...next.day.voteCounts,
    [playerId]: Math.max(0, Math.trunc(count) || 0),
  };

  return next;
}

export function applyDebugClearVotes(state: GameState): GameState {
  const next = debugSnapshot(state);

  delete next.day.voteCounts;

  return next;
}

export function applyDebugBluffs(state: GameState, bluffs: RoleId[]): GameState {
  const next = debugSnapshot(state);

  next.setup.bluffs = bluffs.slice();
  next.bluffs = bluffs.slice();

  return next;
}

export function applyDebugHerring(state: GameState, playerId: string | null): GameState {
  const next = debugSnapshot(state);

  next.setup.herringId = playerId;
  next.herringId = playerId;

  return next;
}

export function applyDebugDrunkMask(state: GameState, roleId: RoleId | null): GameState {
  const next = debugSnapshot(state);

  next.setup.drunkShownId = roleId;

  for (const player of Object.values(next.players)) {
    if (player.roleId === "drunk") player.shownRoleId = roleId;
  }

  return next;
}

export function applyDebugFabled(state: GameState, fabled: RoleId[]): GameState {
  const next = debugSnapshot(state);

  if (fabled.length) next.setup.fabled = fabled.slice();
  else delete next.setup.fabled;

  return next;
}

export function applyDebugInfo(
  state: GameState,
  roleId: "washerwoman" | "librarian" | "investigator",
  draft: InfoDebugDraft,
): GameState {
  const next = debugSnapshot(state);

  let record: SetupInfo;

  if (draft.zero) {
    record = { zero: true, pair: [] };
  } else {
    record = {
      roleId: draft.roleId || "",
      pair: [draft.pair[0], draft.pair[1]],
    };

    if (roleId === next.setup.drunkShownId) record.forDrunk = true;
  }

  next.setup.info = { ...next.setup.info, [roleId]: record };

  return next;
}

export function parseDebugPhase(value: string): DebugPhase | null {
  return value === "setup" ||
    value === "deal" ||
    value === "seat" ||
    value === "night" ||
    value === "day" ||
    value === "over"
    ? value
    : null;
}

export function parseAlignment(value: string): Alignment | null {
  return value === "good" || value === "evil" ? value : null;
}

export function applyDebugWinner(
  state: GameState,
  team: Alignment | null,
  reason: string,
): GameState {
  const next = debugSnapshot(state);

  if (team === null) {
    next.winner = null;
    next.reviewOpen = false;
    next.publicRevealed = false;

    if (next.phase === "over") next.phase = next.day.number ? "day" : "night";

    return next;
  }

  next.winner = {
    team,
    reason: reason.trim() || "debug",
    at: next.updatedAt || next.createdAt,
  };
  next.phase = "over";

  return next;
}
