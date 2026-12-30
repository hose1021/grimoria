import type { GameState, NightStep } from "../model/types.ts";
import { decodeRevolutionaryRegistration, validRevolutionaryPair } from "../model/revolutionary.ts";
import { realTeamOf } from "../model/state.ts";
import { aliveNeighbors } from "./context.ts";
import { isImpaired } from "./effects.ts";
import { supportsRevolutionary } from "./command-versions.ts";

/** Only specific observations read the override. Never grant permanent alternate identity. */
export function revolutionaryRegistrationError(
  state: GameState,
  step: NightStep,
  targets: readonly string[],
  registrations: Record<string, string> = {},
  version?: string,
): string | null {
  const chosen = Object.entries(registrations).filter(([, value]) => value.startsWith("rev:"));

  if (!chosen.length) return null;
  const pair = state.setup.revolutionary;

  if (
    !supportsRevolutionary(version) ||
    !pair ||
    !validRevolutionaryPair(pair, state.order, state.script) ||
    pair.spent ||
    chosen.length !== 1
  )
    return "Ложная регистрация Революционеров недоступна.";
  const [id, value] = chosen[0]!;
  const override = decodeRevolutionaryRegistration(value);
  const player = state.players[id];

  if (!override || !player || !pair.pair.includes(id))
    return "Выберите участника пары Революционеров.";

  if (
    (override.roleId &&
      (!state.script.roles.includes(override.roleId) || override.roleId === player.roleId)) ||
    (override.alignment && override.alignment === realTeamOf(player))
  )
    return "Выберите отличающуюся регистрацию.";

  // An impaired observer can already receive false information. Do not spend
  // the once-per-game registration on an observation that has no checked truth.
  if (!step.actorId || isImpaired(state, step.actorId))
    return "Нет действующей способности для этой регистрации.";

  // The initial implemented paths are deliberately limited to observations
  // that pass through the registered facts. All other paths reject, not guess.
  if (step.roleId === "dreamer" && targets[0] === id && override.roleId) return null;

  if (
    step.roleId === "empath" &&
    aliveNeighbors(state, step.actorId).includes(id) &&
    override.alignment
  )
    return null;

  if (step.roleId === "noble" && targets.includes(id) && override.alignment) return null;

  if (["investigator", "washerwoman", "librarian"].includes(step.roleId || "")) {
    const prepared = state.setup.info[step.roleId || ""];

    if (prepared) {
      const pair: readonly string[] = prepared.pair;

      if ("roleId" in prepared && pair.includes(id) && override.roleId === prepared.roleId)
        return null;
    }
  }

  return "Эта регистрация не относится к текущему действию.";
}

export function spendRevolutionaryRegistration(
  state: GameState,
  step: NightStep,
  registrations: Record<string, string>,
  version?: string,
): void {
  if (!supportsRevolutionary(version) || !state.setup.revolutionary) return;

  const chosen = Object.entries(registrations).find(([, value]) =>
    decodeRevolutionaryRegistration(value),
  );

  if (chosen)
    state.setup.revolutionary.spent = {
      playerId: chosen[0],
      observation: step.key,
      value: chosen[1],
    };
}
