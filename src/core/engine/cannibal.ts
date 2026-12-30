import type { CommandExecutionContext } from "../model/ports.ts";
import { idSuffix, systemPorts } from "../model/ports.ts";
import { isManualScript, roleLabel, roleTeam } from "../model/rules.ts";
import { orderedPlayers, realTeamOf } from "../model/state.ts";
import type { DeadAt, Death, GameState, Player } from "../model/types.ts";
import { addLog } from "./context.ts";
import { usesCannibalAlignment } from "./command-versions.ts";
import { clearPersistentAbilityEffects } from "./persistent-ability-loss.ts";
import { clearCatfishingHolderSetup } from "./catfishing-acquired.ts";
import { clearWidowPoison } from "./widow-poison.ts";

// Cannibal r3578: "You have the ability of the recently killed executee. If
// they are evil, you are poisoned until a good player dies by execution." The
// execution death is the trigger; the stored ability is read by `hasAbility`.
export function recordCannibalExecution(
  state: GameState,
  death: Death,
  at: DeadAt,
  ports: CommandExecutionContext = systemPorts,
): void {
  if (isManualScript(state.script)) return;

  if (death.cause !== "execution" || !death.roleId) return;

  const cannibal = orderedPlayers(state).find(
    (player) => player.roleId === "cannibal" && player.alive && player.id !== death.playerId,
  );

  if (!cannibal) return;
  // Cannibal r3578: each execution death replaces the previous ability.
  clearPersistentAbilityEffects(state, cannibal.id, ports.rulesetVersion);
  clearCatfishingHolderSetup(state, cannibal, ports.rulesetVersion);
  clearWidowPoison(state, cannibal.id, ports.rulesetVersion);

  for (const effect of state.effects) {
    if (effect.cannibal === true) effect.active = false;
  }

  cannibal.used = cannibal.used || {};
  cannibal.used.cannibalLastRole = death.roleId;
  const team = roleTeam(death.roleId);

  // The character change does not change the executee’s alignment (Cannibal r3578).
  const good = usesCannibalAlignment(ports.rulesetVersion)
    ? realTeamOf(state.players[death.playerId]) === "good"
    : team === "townsfolk" || team === "outsider";

  if (good) {
    cannibal.used.cannibalAbility = death.roleId;
    addLog(
      state,
      {
        secret: true,
        kind: "ability",
        title: "Каннибал: способность казнённого",
        detail: "Каннибал получает способность казнённого: " + roleLabel(death.roleId) + ".",
        playerId: cannibal.id,
      },
      ports,
    );

    if (death.roleId === "butler") {
      addLog(
        state,
        {
          secret: true,
          kind: "ability",
          title: "Джинкс: Каннибал и Дворецкий",
          detail: "Каннибал узнаёт, что получил способность Дворецкого.",
          playerId: cannibal.id,
        },
        ports,
      );
    }

    return;
  }

  delete cannibal.used.cannibalAbility;
  state.effects.push({
    id: "eff-cannibal-" + cannibal.id + "-" + (state.effects.length + 1) + "-" + idSuffix(ports, 4),
    kind: "poison",
    sourceId: cannibal.id,
    targetId: cannibal.id,
    start: at,
    active: true,
    permanent: true,
    cannibal: true,
  });
  addLog(
    state,
    {
      secret: true,
      kind: "ability",
      title: "Каннибал: отравлен",
      detail:
        "Казнённый был злым (" +
        roleLabel(death.roleId) +
        "). Каннибал отравлен до казни доброго игрока; ведущий может разыграть чужую способность.",
      playerId: cannibal.id,
    },
    ports,
  );
}

/** A character change removes the borrowed Cannibal ability and its poison. */
export function clearCannibalState(state: GameState, player: Player): void {
  if (player.used) {
    delete player.used.cannibalAbility;
    delete player.used.cannibalLastRole;
  }

  for (const effect of state.effects) {
    if (effect.cannibal === true && effect.sourceId === player.id) effect.active = false;
  }
}
