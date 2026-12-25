import type { Alignment, GameState, RevolutionaryPair, RoleId, Script } from "./types.ts";
import { scriptRoleTeam } from "./scripts.ts";

/** The bundled script's identity is supported even in imported pre-Fabled metadata. */
export function hasRevolutionary(script: Script): boolean {
  return Boolean(
    script && (script.id === "comradedemon" || script.fabled?.includes("revolutionary")),
  );
}

export function adjacentPair(order: readonly string[], pair: readonly string[]): boolean {
  if (pair.length !== 2 || pair[0] === pair[1]) return false;
  const a = order.indexOf(pair[0]!);
  const b = order.indexOf(pair[1]!);
  return a >= 0 && b >= 0 && (Math.abs(a - b) === 1 || Math.abs(a - b) === order.length - 1);
}

export function validRevolutionaryPair(
  value: unknown,
  order: readonly string[],
  script: Script,
): value is RevolutionaryPair {
  if (!value || typeof value !== "object" || Array.isArray(value) || !hasRevolutionary(script))
    return false;
  const item = value as Record<string, unknown>;
  return (
    item.consentConfirmed === true &&
    Array.isArray(item.pair) &&
    item.pair.every((id) => typeof id === "string") &&
    adjacentPair(order, item.pair) &&
    (item.spyAsGood === undefined || (item.spyAsGood === true && script.id === "comradedemon"))
  );
}

function startingAlignment(state: GameState, roleId: RoleId): Alignment {
  const type = scriptRoleTeam(state.script, roleId);
  return state.setup.bountyHunterEvilId === roleId || type === "minion" || type === "demon"
    ? "evil"
    : "good";
}

export function eligibleRevolutionaryRoles(
  state: GameState,
  first: RoleId,
  second: RoleId,
): boolean {
  if (first === second) return false;
  const a = startingAlignment(state, first);
  const b = startingAlignment(state, second);
  if (state.setup.revolutionary?.spyAsGood === true)
    return (
      (first === "spy" && a === "evil" && b === "good") ||
      (second === "spy" && b === "evil" && a === "good")
    );
  return a === b;
}

/** Insert a legal pair into their fixed seats, using only already shuffled roles. */
export function arrangeRevolutionaryDeal(state: GameState, shuffled: RoleId[]): boolean {
  const pair = state.setup.revolutionary;
  if (!pair) return true;
  if (!validRevolutionaryPair(pair, state.order, state.script)) return false;
  const ai = state.order.indexOf(pair.pair[0]);
  const bi = state.order.indexOf(pair.pair[1]);
  const first = shuffled[ai];
  const second = shuffled[bi];
  if (first && second && eligibleRevolutionaryRoles(state, first, second)) return true;
  for (const a of shuffled) {
    for (const b of shuffled) {
      if (!eligibleRevolutionaryRoles(state, a, b)) continue;
      const x = shuffled.indexOf(a);
      [shuffled[ai], shuffled[x]] = [a, shuffled[ai]!];
      const y = shuffled.indexOf(b);
      [shuffled[bi], shuffled[y]] = [b, shuffled[bi]!];
      return true;
    }
  }
  return false;
}

export type RevolutionaryRegistration = { roleId: RoleId | null; alignment: Alignment | null };

export function decodeRevolutionaryRegistration(
  value: string | undefined,
): RevolutionaryRegistration | null {
  if (!value?.startsWith("rev:")) return null;
  const parts = value.split(":");
  if (
    parts.length !== 3 ||
    (parts[2] && parts[2] !== "good" && parts[2] !== "evil") ||
    (!parts[1] && !parts[2])
  )
    return null;
  return { roleId: parts[1] || null, alignment: (parts[2] || null) as Alignment | null };
}

export function encodeRevolutionaryRegistration(
  roleId: RoleId | null,
  alignment: Alignment | null,
): string {
  return "rev:" + (roleId || "") + ":" + (alignment || "");
}
