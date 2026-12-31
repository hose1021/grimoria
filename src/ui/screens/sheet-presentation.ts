// Shared role sheet presentation constants for the classic and Partitura
// views: the scenario tabs and their labels come from the bundled scripts.
import {
  AL_VS_AL_ROLES,
  CATFISHING_ROLES,
  CHATASTROPHE_ROLES,
  COMRADE_DEMON_ROLES,
  alVsAlScript,
  catfishingScript,
  chatastropheScript,
  comradeDemonScript,
} from "../../core/model/scripts.ts";
import { ALL_TRAVELLER_IDS, SCENARIO_ROLES, type SheetScenario } from "./sheet-scenarios.ts";

export const SHEET_SCENARIO_ORDER: readonly SheetScenario[] = [
  "tb",
  "bmr",
  "snv",
  "alvsal",
  "chatastrophe",
  "comradedemon",
  "catfishing",
  "all",
];

export const SHEET_SCENARIO_LABELS: Record<SheetScenario, string> = {
  tb: "sheetScenarioTb",
  bmr: "sheetScenarioBmr",
  snv: "sheetScenarioSnv",
  // The script titles read the same in every language, so they are not locale keys.
  alvsal: alVsAlScript().name,
  chatastrophe: chatastropheScript().name,
  comradedemon: comradeDemonScript().name,
  catfishing: catfishingScript().name,
  all: "sheetScenarioAll",
};

export const SHEET_SCENARIO_KEY = "pg.sheetScenario";
export const SHEET_TRAVELLERS_KEY = "pg.sheetTravellers";

export const SHEET_TEAMS = ["townsfolk", "outsider", "minion", "demon", "fabled"] as const;

export const SHEET_PLAYER_COUNTS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;

export const SHEET_COMPOSITION_ROWS = [
  { team: "townsfolk", column: 0 },
  { team: "outsider", column: 1 },
  { team: "minion", column: 2 },
  { team: "demon", column: 3 },
] as const;

export const SHEET_IDS = SCENARIO_ROLES.all.concat(
  AL_VS_AL_ROLES,
  CHATASTROPHE_ROLES,
  COMRADE_DEMON_ROLES,
  CATFISHING_ROLES,
  ALL_TRAVELLER_IDS,
);

export function isSheetScenarioKey(value: string): value is SheetScenario {
  return value in SCENARIO_ROLES;
}

export function defaultSheetScenario(scriptId: string | undefined): SheetScenario {
  return scriptId === "bmr" ||
    scriptId === "snv" ||
    scriptId === "alvsal" ||
    scriptId === "chatastrophe" ||
    scriptId === "comradedemon" ||
    scriptId === "catfishing"
    ? scriptId
    : "tb";
}
