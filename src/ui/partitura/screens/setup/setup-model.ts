// Pure helpers for the Partitura setup room. Validation stays in the engine
// through setupProjection; these functions only select, group and format what
// production already provides.
import {
  bagCompositionFor,
  bagCounts,
  requiredBluffs,
  roleEdition,
  roleLabel,
  roleTeam,
} from "../../../../core/model/rules.ts";
import type { TeamOf } from "../../../../core/model/rules.ts";
import { scriptCharacterRole, scriptRoleTeam } from "../../../../core/model/scripts.ts";
import {
  scriptCompatibility,
  type ScriptCompatibility,
} from "../../../../core/model/script-definition.ts";
import { scriptSupport, type ScriptSupport } from "../../../../core/model/support.ts";
import type { GameState, Role, RoleId, Script } from "../../../../core/model/types.ts";
import { balloonistShiftOf, SCRIPT_IDS, shiftOf, type AnyBag } from "../../../bag-model.ts";
import type { ShellPorts } from "../../../ports.ts";
import type { SetupProblem } from "../../../screens/setup-messages.ts";
import { setupProblemText } from "../../../screens/setup-messages.ts";

export const TEAMS = ["townsfolk", "outsider", "minion", "demon"] as const;

export type SetupTeam = (typeof TEAMS)[number];

const isSetupTeam = (value: string): value is SetupTeam => TEAMS.some((item) => item === value);

export interface SetupEntry extends AnyBag {
  key: string;
  labelKey: string;
  noteKey: string;
  label?: string;
  roles: string[];
}

export interface RecommendedSetup {
  entries: SetupEntry[];
  problems: Array<string | { code: string }>;
}

export interface ScriptStatus {
  support: ScriptSupport;
  compatibility: ScriptCompatibility;
}

export function scriptStatus(script: Script): ScriptStatus {
  return {
    support: scriptSupport(script.roles),
    compatibility: scriptCompatibility(script),
  };
}

export function setupRoleOf(
  roles: ShellPorts["roles"],
  script: Script | null | undefined,
  id: RoleId | null | undefined,
): Role {
  const known = roles.byId(id ?? "");

  if (known) return known;
  const character = scriptCharacterRole(script, id);

  if (character) return character;

  const resolved = id ?? "";
  const team = scriptRoleTeam(script, resolved) ?? roleTeam(resolved) ?? "townsfolk";

  return {
    id: resolved,
    name: roleLabel(resolved),
    team,
    edition: roleEdition(resolved) ?? "custom",
    ability: "",
  };
}

export function filterRoles(roles: readonly Role[], query: string): Role[] {
  const needle = query.trim().toLocaleLowerCase();

  if (!needle) return roles.slice();

  return roles.filter((role) =>
    [role.name, role.ability ?? "", role.id].some((text) =>
      text.toLocaleLowerCase().includes(needle),
    ),
  );
}

export function groupRolesByTeam(
  roles: readonly Role[],
): Array<{ team: SetupTeam; roles: Role[] }> {
  const groups: Array<{ team: SetupTeam; roles: Role[] }> = [];

  for (const team of TEAMS) {
    const matching = roles.filter((role) => role.team === team);

    if (matching.length) groups.push({ team, roles: matching });
  }

  return groups;
}

export function recommendedEntries(
  state: GameState,
  presets: ShellPorts["presets"],
  scriptRoles: readonly RoleId[],
): RecommendedSetup {
  const count = state.setup.count;
  const isOfficial = Boolean(state.script && SCRIPT_IDS.includes(state.script.id));

  if (isOfficial && state.script) {
    const entries: SetupEntry[] = [];

    for (let variant = 0; variant < 3; variant += 1) {
      const bag = presets.bag(state.script.id, count, variant);

      if (!bag) continue;
      const labels = presets.labels[state.script.id] || [];
      const notes = presets.notes[state.script.id] || [];
      entries.push({
        key: "preset-" + variant,
        labelKey: labels[variant] ?? "",
        noteKey: notes[variant] ?? "",
        ...bag,
      });
    }

    return { entries, problems: [] };
  }

  const result = presets.suggestions(count, scriptRoles.slice());

  return {
    entries: result.suggestions.map((bag) => ({ ...bag, valid: true })),
    problems: result.problems,
  };
}

export function setupProblemTextFor(
  state: GameState,
  problem: SetupProblem,
  teamOf: TeamOf,
  roleLabel: (id: string) => string,
): string {
  const count = state.setup.count;

  const composition = bagCompositionFor({
    count,
    roles: state.setup.roles,
    pool: state.script.roles,
    godfatherOutsider: shiftOf(state),
    balloonistOutsider: balloonistShiftOf(state),
    sentinel: Boolean(state.script.fabled?.includes("sentinel")),
    teamOf,
  });

  const got = bagCounts(state.setup.roles, teamOf);
  const vars: Record<string, string | number> = {};

  if (problem.code === "size") {
    vars.count = state.setup.roles.length;
    vars.required = count;
  } else if (problem.code === "bluffs-count") {
    vars.needed = requiredBluffs(count);
    vars.count = state.setup.bluffs.length;
  } else if (
    problem.code === "godfather-minus" ||
    problem.code === "vigormortis-minus" ||
    problem.code === "composition-impossible"
  ) {
    vars.count = count;
  } else if (problem.code.startsWith("team-")) {
    const team = problem.code.slice("team-".length);

    if (isSetupTeam(team)) {
      vars.count = got[team];
      vars.required = composition ? composition[team] : 0;
    }
  }

  return setupProblemText(problem, { roleLabel, vars });
}

export function reminderTokenKey(token: string): string | null {
  switch (token) {
    case "Горожанин":
      return "partitura.reminderToken.townsfolk";
    case "Не тот":
      return "partitura.reminderToken.wrong";
    case "Изгой":
      return "partitura.reminderToken.outsider";
    case "Приспешник":
      return "partitura.reminderToken.minion";
    case "Красная селёдка":
      return "partitura.reminderToken.redHerring";
    case "Казнён сегодня":
      return "partitura.reminderToken.executedToday";
    case "Защищён":
      return "partitura.reminderToken.protected";
    case "Без способности":
      return "partitura.reminderToken.noAbility";
    case "Отравлен":
      return "partitura.reminderToken.poisoned";
    case "Стала Демоном":
      return "partitura.reminderToken.becameDemon";
    case "Мёртв":
      return "partitura.reminderToken.dead";
    case "Хозяин":
      return "partitura.reminderToken.master";
    case "Проснулся":
      return "partitura.reminderToken.woke";
    case "Пьян":
      return "partitura.reminderToken.drunk";
    case "Не может":
      return "partitura.reminderToken.cannot";
    case "Слух":
      return "partitura.reminderToken.rumor";
    case "Внук":
      return "partitura.reminderToken.grandchild";
    case "Выжил":
      return "partitura.reminderToken.survived";
    case "Воскрешён":
      return "partitura.reminderToken.resurrected";
    case "Добрый":
      return "partitura.reminderToken.good";
    case "Безумец":
      return "partitura.reminderToken.lunatic";
    case "Выбрал":
      return "partitura.reminderToken.chose";
    case "Убит":
      return "partitura.reminderToken.killed";
    case "Кукловод":
      return "partitura.reminderToken.puppeteer";
    case "Цель":
      return "partitura.reminderToken.target";
    case "Съеден":
      return "partitura.reminderToken.eaten";
    case "Вопрос":
      return "partitura.reminderToken.question";
    case "Расстояние":
      return "partitura.reminderToken.distance";
    case "Сон":
      return "partitura.reminderToken.sleep";
    case "Голосовал":
      return "partitura.reminderToken.voted";
    case "Угадал":
      return "partitura.reminderToken.guessed";
    case "Число":
      return "partitura.reminderToken.number";
    case "Мёртвые":
      return "partitura.reminderToken.deadOnes";
    case "Способность":
      return "partitura.reminderToken.ability";
    case "Убийца":
      return "partitura.reminderToken.killer";
    case "Правда":
      return "partitura.reminderToken.truth";
    case "Ложь":
      return "partitura.reminderToken.lie";
    case "Номинировал":
      return "partitura.reminderToken.nominated";
    case "Смена":
      return "partitura.reminderToken.change";
    case "Безумие":
      return "partitura.reminderToken.madness";
    case "Близнец":
      return "partitura.reminderToken.twin";
    case "Изменён":
      return "partitura.reminderToken.changed";
    case "Проклят":
      return "partitura.reminderToken.cursed";
    case "Прыжок":
      return "partitura.reminderToken.jump";
    case "Злой игрок":
      return "partitura.reminderToken.evilPlayer";
    case "Побеждает":
      return "partitura.reminderToken.wins";
    case "Совет":
      return "partitura.reminderToken.advice";
    case "Догадка":
      return "partitura.reminderToken.guess";
    case "Сосед Демона":
      return "partitura.reminderToken.demonNeighbor";
    case "Поговорить":
      return "partitura.reminderToken.talk";
    case "Знает":
      return "partitura.reminderToken.knows";
    case "?":
      return "partitura.reminderToken.unknown";
    case "Заявил":
      return "partitura.reminderToken.claimed";
    case "Хранитель":
      return "partitura.reminderToken.keeper";
    case "Обед":
      return "partitura.reminderToken.meal";
    default:
      return null;
  }
}

export function previewNote(
  bag: AnyBag,
  presets: ShellPorts["presets"],
  t: ShellPorts["strings"]["t"],
  noteKey: string,
): string {
  const parts = [t(noteKey)];
  const facts = presets.mechanics(bag.roles);

  if (facts.information) parts.push(t("bag.fact.info", { n: facts.information }));

  if (facts.protection.length) parts.push(t("bag.fact.protection"));

  if (facts.poison) parts.push(t("bag.fact.poison"));

  if (facts.risk) parts.push(t("bag.fact.risk", { n: facts.risk }));

  if (facts.baron) parts.push(t("bag.fact.baron"));

  if (facts.godfather) parts.push(t("bag.fact.godfather"));

  if (facts.fanggu) parts.push(t("bag.fact.fanggu"));

  if (facts.vigormortis) parts.push(t("bag.fact.vigormortis"));

  if (facts.drunk) parts.push(t("bag.fact.drunk"));

  if (facts.lunatic) parts.push(t("bag.fact.lunatic"));

  if (facts.evilTwin) parts.push(t("bag.fact.evilTwin"));

  if (facts.vortox) parts.push(t("bag.fact.vortox"));

  if (facts.risk >= 2 || facts.poison || facts.lunatic || facts.evilTwin) {
    parts.push(t("bag.fact.complex"));
  }

  return parts.join(" ");
}
