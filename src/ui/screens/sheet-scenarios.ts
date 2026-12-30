// The role sheet's tabs read their roster from the bundled script data, so the
// sheet never keeps a second copy of a script. The Travellers are separate:
// each edition prints its own five, so the sheet shows the Travellers of the
// selected scenario instead of the TB five on every scenario. The AL VS AL
// script prints no Travellers of its own.
import { ALL_ROLES, BMR_ALL, SNV_ALL, nightSequence } from "../../core/model/rules.ts";
import { orderedScriptRoles } from "../../core/model/night-order.ts";
import type { RoleId } from "../../core/model/types.ts";
import {
  AL_VS_AL_ROLES,
  CATFISHING_ROLES,
  CATFISHING_TRAVELLERS,
  CHATASTROPHE_FABLED,
  CHATASTROPHE_ROLES,
  COMRADE_DEMON_FABLED,
  COMRADE_DEMON_ROLES,
} from "../../core/model/scripts.ts";

export type SheetScenario =
  | "tb"
  | "bmr"
  | "snv"
  | "alvsal"
  | "chatastrophe"
  | "comradedemon"
  | "catfishing"
  | "all";

export const SCENARIO_ROLES: Record<SheetScenario, readonly RoleId[]> = {
  tb: ALL_ROLES,
  bmr: BMR_ALL,
  snv: SNV_ALL,
  alvsal: AL_VS_AL_ROLES,
  chatastrophe: [...CHATASTROPHE_ROLES, ...CHATASTROPHE_FABLED],
  comradedemon: [...COMRADE_DEMON_ROLES, ...COMRADE_DEMON_FABLED],
  catfishing: CATFISHING_ROLES,
  all: [...ALL_ROLES, ...BMR_ALL, ...SNV_ALL],
};

export const SCENARIO_TRAVELLERS: Record<SheetScenario, readonly string[]> = {
  tb: ["scapegoat", "gunslinger", "beggar", "bureaucrat", "thief"],
  bmr: ["apprentice", "bishop", "judge", "matron", "voudon"],
  snv: ["barista", "bonecollector", "butcher", "deviant", "harlot"],
  alvsal: [],
  chatastrophe: [],
  comradedemon: [],
  catfishing: CATFISHING_TRAVELLERS,
  all: [
    "scapegoat",
    "gunslinger",
    "beggar",
    "bureaucrat",
    "thief",
    "apprentice",
    "bishop",
    "judge",
    "matron",
    "voudon",
    "barista",
    "bonecollector",
    "butcher",
    "deviant",
    "harlot",
  ],
};

export const ALL_TRAVELLER_IDS: readonly string[] = SCENARIO_TRAVELLERS.all;

/** The scenario's night order: printed edition sequences keep their system steps; other tabs follow the roster. */
export function scenarioNightOrder(scenario: SheetScenario, night: number): readonly RoleId[] {
  if (scenario === "tb" || scenario === "bmr" || scenario === "snv") {
    return nightSequence(night, scenario);
  }

  return orderedScriptRoles(SCENARIO_ROLES[scenario], night);
}
