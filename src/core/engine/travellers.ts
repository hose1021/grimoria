import type { CommandPayloads } from "../commands/contracts.ts";
import type { GameState } from "../model/types.ts";
import { emptyPlayer, orderedPlayers } from "../model/state.ts";
import { isTravellerRole } from "../model/travellers.ts";
import { systemPorts } from "../model/ports.ts";
import type { CommandExecutionContext } from "../model/ports.ts";
import { addLog } from "./context.ts";
import { lifecycleGuard } from "./lifecycle.ts";

/** A Traveller joins late; the top player chooses the character and the ST the alignment. */
export function addTraveller(
  state: GameState,
  payload: CommandPayloads["addTraveller"],
  ports: CommandExecutionContext = systemPorts,
) {
  const guard = lifecycleGuard(state, "addTraveller");

  if (guard) return guard;
  const roleId = payload.roleId;

  if (!isTravellerRole(state.script, roleId)) {
    return {
      ok: false,
      errorCode: "error.traveller-role",
      error: "Неизвестная роль: " + roleId + ".",
    };
  }

  if (payload.alignment !== "good" && payload.alignment !== "evil") {
    return {
      ok: false,
      errorCode: "error.traveller-alignment",
      error: "Выберите мировоззрение Странника.",
    };
  }

  if (orderedPlayers(state).some((player) => player.alive && player.roleId === roleId)) {
    return { ok: false, errorCode: "error.traveller-role", error: "Этот Странник уже в игре." };
  }

  let sequence = 1;

  while (Object.hasOwn(state.players, "t" + sequence)) sequence += 1;
  const id = "t" + sequence;
  const player = emptyPlayer(id, state.order.length);
  player.name = String(payload.name ?? "")
    .trim()
    .slice(0, 80);
  player.claimed = true;
  player.roleId = roleId;
  player.shownRoleId = null;
  player.team = payload.alignment;
  state.players[id] = player;
  state.order.push(id);
  addLog(
    state,
    {
      secret: true,
      kind: "phase",
      title: "Странник присоединяется",
      detail:
        "Роль: " +
        roleId +
        ". Мировоззрение: " +
        (payload.alignment === "evil" ? "злой" : "добрый") +
        ".",
      playerId: id,
    },
    ports,
  );

  return { ok: true, playerId: id };
}
