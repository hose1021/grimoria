import type { Alignment, GameState, RevolutionaryPair, RoleId } from "./types.ts";
import { COMRADE_DEMON_ROLES, scriptRoleTeam } from "./scripts.ts";

/** Automatic Revolutionary play is certified only for the exact bundled roster. */
export function automaticRevolutionary(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const script = value as Record<string, unknown>;
  const roles = script.roles;
  return (
    script.id === "comradedemon" &&
    Array.isArray(roles) &&
    roles.length === COMRADE_DEMON_ROLES.length &&
    COMRADE_DEMON_ROLES.every((role) => roles.includes(role))
  );
}
/** The bundled script's identity is supported even in imported pre-Fabled metadata. */
export function hasRevolutionary(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const script = value as Record<string, unknown>;
  return (
    script.id === "comradedemon" ||
    (Array.isArray(script.fabled) && script.fabled.includes("revolutionary"))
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
  script: unknown,
): value is RevolutionaryPair {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    !automaticRevolutionary(script)
  )
    return false;
  const item = value as Record<string, unknown>;
  return (
    item.consentConfirmed === true &&
    Array.isArray(item.pair) &&
    item.pair.every((id) => typeof id === "string") &&
    adjacentPair(order, item.pair) &&
    (item.spyAsGood === undefined || (item.spyAsGood === true && automaticRevolutionary(script)))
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

/** The Marionette's printed neighbour constraint must survive a paired deal. */
export function revolutionaryAssignmentLegal(
  state: GameState,
  assignment: readonly RoleId[],
): boolean {
  const pair = state.setup.revolutionary;
  if (!pair || !validRevolutionaryPair(pair, state.order, state.script)) return false;
  const ai = state.order.indexOf(pair.pair[0]),
    bi = state.order.indexOf(pair.pair[1]);
  if (!eligibleRevolutionaryRoles(state, assignment[ai]!, assignment[bi]!)) return false;
  const m = assignment.indexOf("marionette");
  const d = assignment.findIndex((id) => scriptRoleTeam(state.script, id) === "demon");
  return m < 0 || d < 0 || adjacentPair(state.order, [state.order[m]!, state.order[d]!]);
}
/** Place both setup constraints using only the already shuffled tokens. */
export function arrangeRevolutionaryDeal(state: GameState, shuffled: RoleId[]): boolean {
  const pair = state.setup.revolutionary;
  if (!pair) return true;
  if (!validRevolutionaryPair(pair, state.order, state.script)) return false;
  if (revolutionaryAssignmentLegal(state, shuffled)) return true;
  const ai = state.order.indexOf(pair.pair[0]),
    bi = state.order.indexOf(pair.pair[1]);
  const marionette = shuffled.find((id) => id === "marionette");
  const demon = shuffled.find((id) => scriptRoleTeam(state.script, id) === "demon");
  for (const a of shuffled)
    for (const b of shuffled) {
      if (!eligibleRevolutionaryRoles(state, a, b)) continue;
      const fixed = new Map<number, RoleId>([
        [ai, a],
        [bi, b],
      ]);
      const arrangements: Map<number, RoleId>[] = [];
      if (marionette && demon) {
        for (let m = 0; m < shuffled.length; m++)
          for (let d = 0; d < shuffled.length; d++) {
            if (m === d || !adjacentPair(state.order, [state.order[m]!, state.order[d]!])) continue;
            if (
              (fixed.has(m) && fixed.get(m) !== marionette) ||
              (fixed.has(d) && fixed.get(d) !== demon)
            )
              continue;
            if (
              (fixed.get(ai) === marionette && m !== ai) ||
              (fixed.get(bi) === marionette && m !== bi) ||
              (fixed.get(ai) === demon && d !== ai) ||
              (fixed.get(bi) === demon && d !== bi)
            )
              continue;
            arrangements.push(new Map([...fixed, [m, marionette], [d, demon]]));
          }
      } else arrangements.push(fixed);
      for (const placed of arrangements) {
        const remainder = shuffled.filter((role) => ![...placed.values()].includes(role));
        const candidate = shuffled.map((_, index) => placed.get(index) || remainder.shift()!);
        if (!revolutionaryAssignmentLegal(state, candidate)) continue;
        shuffled.splice(0, shuffled.length, ...candidate);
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
