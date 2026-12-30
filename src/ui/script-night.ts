import { NIGHT_FIRST, NIGHT_OTHER, isMixedEdition, nightSequence } from "../core/model/rules.ts";
import { orderedScriptRoles } from "../core/model/night-order.ts";
import type { Script } from "../core/model/types.ts";

/** The night order for the active script: official editions keep their printed order, custom and mixed scripts follow their roster. */
export function scriptNightOrder(script: Script | null | undefined, night: number): string[] {
  if (!script) return night === 1 ? NIGHT_FIRST : NIGHT_OTHER;
  const roles = Array.isArray(script.roles) ? script.roles : [];

  if (script.edition === "custom" || isMixedEdition(roles)) {
    return orderedScriptRoles(roles, night);
  }

  return nightSequence(night, script.edition);
}
