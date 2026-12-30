import { roleTeam } from "../model/rules.ts";
import type { GameState } from "../model/types.ts";
import { endsVigormortisRetentionOnAbilityLoss } from "./command-versions.ts";

/** Vigormortis r3318 and Pit-Hag r3326: a genuine loss of the retaining
 * Demon instance ends its own prior bound kills permanently. Temporary
 * impairment and manual corrections are not genuine character events.
 * Older unbound kills identify no particular Demon and are left untouched.
 */
export function endVigormortisRetention(
  state: GameState,
  killerId: string,
  version?: string,
): void {
  if (!endsVigormortisRetentionOnAbilityLoss(version)) return;

  for (const death of state.deaths) {
    if (
      !death.fake &&
      death.ability === "vigormortis" &&
      death.demon === true &&
      death.killerBinding === true &&
      roleTeam(death.roleId || "") === "minion" &&
      death.attackerId === killerId
    )
      death.vigormortisRetentionEnded = true;
  }
}
