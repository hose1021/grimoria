import type { GameState, Player } from "./types.ts";
import { roleTeam } from "./rules.ts";
import { orderedPlayers } from "./state.ts";

// Lil' Monsta r3704: the Demon is a token, not a player. The setup removes the
// Demon role and adds one Minion; a script that includes Lil' Monsta with no
// Demon role in the bag therefore has Lil' Monsta in play.
export function lilMonstaInPlay(state: GameState): boolean {
  const script = state.script;

  if (!script || script.manualOnly || !Array.isArray(script.roles)) return false;

  if (!script.roles.includes("lilmonsta")) return false;
  const roles = state.setup?.roles;

  if (!Array.isArray(roles) || roles.length === 0) return false;

  return !roles.some((id) => roleTeam(id) === "demon");
}

/** The player carrying the Lil' Monsta token. */
export function lilMonstaHolder(state: GameState): Player | null {
  if (!lilMonstaInPlay(state)) return null;

  return orderedPlayers(state).find((player) => player.used?.lilmonstaHolder === true) ?? null;
}

export function isLilMonstaHolder(state: GameState, player: Player | null | undefined): boolean {
  return Boolean(player && player.used?.lilmonstaHolder === true && lilMonstaInPlay(state));
}

/** A player who is the Demon, either by role or by holding Lil' Monsta. */
export function isDemonPlayer(state: GameState, player: Player | null | undefined): boolean {
  if (!player) return false;

  return roleTeam(player.roleId || "") === "demon" || isLilMonstaHolder(state, player);
}

/** Lil' Monsta r3704 + Marionette: their initial Demon must be a neighboring seat. */
export function initialLilMonstaHolderAllowed(state: GameState, holderId: string): boolean {
  if (state.night.number !== 1) return true;
  const players = orderedPlayers(state);
  const marionette = players.findIndex((player) => player.roleId === "marionette");

  if (marionette < 0) return true;
  const holder = players.findIndex((player) => player.id === holderId);

  return (
    holder >= 0 &&
    holder !== marionette &&
    (Math.abs(holder - marionette) === 1 || Math.abs(holder - marionette) === players.length - 1)
  );
}
