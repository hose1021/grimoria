// The first native screen. It is read-only: the filter and the language are UI
// preferences, and nothing here dispatches a command or writes the saved game.
// Styling is Tailwind only; `css/sheet.css` is gone. The legacy class names
// remain as inert hooks for the browser checks.
import { useEffect, useState } from "react";
import { COMPOSITION, isSupportedRole } from "../../core/model/rules.ts";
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
import type { Role } from "../../core/model/types.ts";
import { RoleCard } from "../components/arcane/role-card.tsx";
import { ArcaneAppBar } from "../components/arcane/app-bar.tsx";
import { useShellPorts } from "../ports.ts";
import { TipsDialog } from "./sheet-tips/tips-dialog.tsx";
import { sheetPath, type SheetEdition } from "../sheet-route.ts";
import { useGame } from "../store/use-game.ts";
import {
  ALL_TRAVELLER_IDS,
  SCENARIO_ROLES,
  SCENARIO_TRAVELLERS,
  scenarioNightOrder,
  type SheetScenario,
} from "./sheet-scenarios.ts";

type ScenarioKey = SheetScenario;

const SHEET_IDS = SCENARIO_ROLES.all.concat(
  AL_VS_AL_ROLES,
  CHATASTROPHE_ROLES,
  COMRADE_DEMON_ROLES,
  CATFISHING_ROLES,
  ALL_TRAVELLER_IDS,
);

// The sheet filter is a reading preference: it never touches game setup.
const SCENARIO_ORDER: readonly ScenarioKey[] = [
  "tb",
  "bmr",
  "snv",
  "alvsal",
  "chatastrophe",
  "comradedemon",
  "catfishing",
  "all",
];

const SCENARIO_LABELS: Record<ScenarioKey, string> = {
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

const SCENARIO_KEY = "pg.sheetScenario";
const TRAVELLERS_KEY = "pg.sheetTravellers";

const isScenarioKey = (value: string): value is ScenarioKey => value in SCENARIO_ROLES;

const TEAMS = ["townsfolk", "outsider", "minion", "demon", "fabled"] as const;

type TeamStyleKey = "townsfolk" | "outsider" | "minion" | "demon" | "traveller" | "fabled";

const TEAM_BORDER = {
  townsfolk: "data-[team=townsfolk]:border-l-townsfolk",
  outsider: "data-[team=outsider]:border-l-outsider",
  minion: "data-[team=minion]:border-l-minion",
  demon: "data-[team=demon]:border-l-demon",
  traveller: "data-[team=traveller]:border-l-traveller",
  fabled: "data-[team=fabled]:border-l-edge",
} satisfies Record<TeamStyleKey, string>;

const TEAM_DOT = {
  townsfolk: "group-data-[team=townsfolk]:bg-townsfolk",
  outsider: "group-data-[team=outsider]:bg-outsider",
  minion: "group-data-[team=minion]:bg-minion",
  demon: "group-data-[team=demon]:bg-demon",
  traveller: "group-data-[team=traveller]:bg-traveller",
  fabled: "group-data-[team=fabled]:bg-muted",
} satisfies Record<TeamStyleKey, string>;

const TEAM_TEXT = {
  townsfolk: "text-townsfolk",
  outsider: "text-outsider",
  minion: "text-minion",
  demon: "text-demon",
} satisfies Record<(typeof COMPOSITION_ROWS)[number]["team"], string>;

// All three scenarios use the same setup sheet counts, so one table serves
// every scenario tab. 15+ keeps the 15-player row: extra players become
// Travellers (Setup r1361).
const PLAYER_COUNTS = [5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15] as const;

const COMPOSITION_ROWS = [
  { team: "townsfolk", column: 0 },
  { team: "outsider", column: 1 },
  { team: "minion", column: 2 },
  { team: "demon", column: 3 },
] as const;

function isError(value: unknown): value is Error {
  return value instanceof Error;
}

export interface SheetScreenProps {
  lang: string;
  edition: SheetEdition | null;
}

export function SheetScreen({ lang, edition }: SheetScreenProps) {
  const ports = useShellPorts();
  const game = useGame(ports.game);
  const [attempt, setAttempt] = useState(0);

  const [catalog, setCatalog] = useState<Role[] | null>(() =>
    ports.locale.current() === lang ? ports.roles.all() : null,
  );

  const [error, setError] = useState<string | null>(null);

  const [preferredScenario, setPreferredScenario] = useState<ScenarioKey>(() => {
    const saved = ports.prefs.read(SCENARIO_KEY);

    if (saved && isScenarioKey(saved)) return saved;
    const scriptId = game.state.script?.id;

    return scriptId === "bmr" ||
      scriptId === "snv" ||
      scriptId === "alvsal" ||
      scriptId === "chatastrophe" ||
      scriptId === "comradedemon" ||
      scriptId === "catfishing"
      ? scriptId
      : "tb";
  });

  const scenario = edition ?? preferredScenario;

  const [showTravellers, setShowTravellers] = useState(
    () => ports.prefs.read(TRAVELLERS_KEY) === "true",
  );

  const [tipsFor, setTipsFor] = useState<Role | null>(null);

  useEffect(() => {
    const request = new AbortController();
    setError(null);

    if (ports.locale.current() !== lang) setCatalog(null);
    ports.locale
      .load(lang, request.signal)
      .then((applied) => {
        if (request.signal.aborted || !applied || ports.locale.current() !== lang) return;
        ports.locale.use(lang);
        setCatalog(ports.roles.all());
      })
      .catch((failure) => {
        if (!request.signal.aborted) setError(isError(failure) ? failure.message : String(failure));
      });

    return () => request.abort();
  }, [lang, attempt, ports]);

  const chooseScenario = (next: ScenarioKey) => {
    if (next === scenario) return;
    setPreferredScenario(next);
    ports.prefs.write(SCENARIO_KEY, next);

    if (edition) ports.router.go(sheetPath(lang));
  };

  const toggleTravellers = () => {
    const next = !showTravellers;
    setShowTravellers(next);
    ports.prefs.write(TRAVELLERS_KEY, String(next));
  };

  const byId = new Map((catalog ?? []).map((role) => [role.id, role]));

  const standard = SCENARIO_ROLES[scenario]
    .map((id) => byId.get(id))
    .filter((role): role is Role => role !== undefined);

  const missing = catalog ? SHEET_IDS.filter((id) => !byId.has(id)) : [];
  const travellerIds = SCENARIO_TRAVELLERS[scenario];

  const travellers = travellerIds
    .map((id) => byId.get(id))
    .filter((role): role is Role => role !== undefined);

  const summaryCount = SCENARIO_ROLES[scenario].length;
  const summary = `${ports.strings.t(SCENARIO_LABELS[scenario])} · ${summaryCount} ${ports.strings.roleCount(summaryCount)}`;

  const nightLabel = (id: string) => {
    const role = byId.get(id);

    if (role) return role.name;
    const key = "system." + id;
    const label = ports.strings.t(key);

    return label === key ? id : label;
  };

  const nightOrder = [
    ["firstNightList", scenarioNightOrder(scenario, 1)],
    ["otherNightList", scenarioNightOrder(scenario, 2)],
  ] as const;

  return (
    <>
      <ArcaneAppBar current="sheet" />
      <div
        className="sheet-page mx-auto min-w-0 w-[min(1180px,100%)] px-4 pb-12 pt-3.5 max-[680px]:px-3 max-[680px]:pb-10 max-[680px]:pt-3"
        aria-busy={catalog === null}
      >
        <header className="sheet-head flex flex-wrap items-start justify-between gap-3.5 border-b border-edge pb-4 pt-1">
          <div className="min-w-0">
            <div className="min-w-0">
              <h1 className="mb-0.5 mt-0 font-role text-[clamp(26px,3vw,36px)] font-medium leading-tight text-text">
                {ports.strings.t("roleSheet")}
              </h1>
              <p className="m-0 mt-1.5 text-[11px] leading-[1.45] text-muted max-[680px]:text-[12px]">
                {ports.strings.t("roleSheetIntro")}
              </p>
              <p
                className="sheet-summary m-0 mt-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-accent-text"
                data-sheet-summary=""
                aria-live="polite"
              >
                {summary}
              </p>
            </div>
          </div>
          <div
            className="sheet-filters flex grow shrink-0 basis-full flex-wrap items-center gap-1.5 max-[680px]:gap-1.25"
            data-sheet-filters=""
          >
            <span
              className="text-[9px] font-[650] uppercase tracking-[0.18em] text-brass max-[680px]:basis-full"
              id="sheet-scenario-label"
            >
              {ports.strings.t("sheetScenario")}
            </span>
            <div
              className="sheet-scenario-group flex flex-wrap gap-1 max-[680px]:grid max-[680px]:w-full max-[680px]:grid-cols-2 max-[680px]:gap-1.25"
              role="group"
              aria-labelledby="sheet-scenario-label"
            >
              {SCENARIO_ORDER.map((id) => {
                const on = id === scenario;

                return (
                  <button
                    key={id}
                    type="button"
                    className={
                      on
                        ? "sheet-scenario-btn is-on inline-flex min-h-11 items-center justify-center gap-1.75 rounded-sm border border-amber-dim bg-amber-dim px-2.5 py-1.75 text-[11px] uppercase tracking-[0.1em] text-accent-text no-underline disabled:cursor-not-allowed disabled:opacity-40 max-[680px]:px-1.5 max-[680px]:py-1 max-[680px]:text-[10.5px]/[1.2]"
                        : "sheet-scenario-btn inline-flex min-h-11 items-center justify-center gap-1.75 rounded-sm border border-edge-2 bg-crypt-2 px-2.5 py-1.75 text-[11px] uppercase tracking-[0.1em] text-muted no-underline transition-colors hover:bg-crypt-3 hover:text-text disabled:cursor-not-allowed disabled:opacity-40 max-[680px]:px-1.5 max-[680px]:py-1 max-[680px]:text-[10.5px]/[1.2]"
                    }
                    data-scenario={id}
                    aria-pressed={on}
                    onClick={() => chooseScenario(id)}
                  >
                    {ports.strings.t(SCENARIO_LABELS[id])}
                    <span
                      className={
                        on
                          ? "sheet-filter-count tabular-nums text-[10.5px] text-inherit opacity-75"
                          : "sheet-filter-count tabular-nums text-[10.5px] text-muted"
                      }
                    >
                      {SCENARIO_ROLES[id].length}
                    </span>
                  </button>
                );
              })}
            </div>
            {travellerIds.length ? (
              <button
                type="button"
                className={
                  showTravellers
                    ? "sheet-travellers-btn is-on inline-flex min-h-11 items-center justify-center gap-1.75 rounded-sm border border-amber-dim bg-amber-dim px-2.5 py-1.75 text-[11px] uppercase tracking-[0.1em] text-accent-text no-underline disabled:cursor-not-allowed disabled:opacity-40 max-[680px]:grow max-[680px]:shrink-0 max-[680px]:basis-full"
                    : "sheet-travellers-btn inline-flex min-h-11 items-center justify-center gap-1.75 rounded-sm border border-edge-2 bg-crypt-2 px-2.5 py-1.75 text-[11px] uppercase tracking-[0.1em] text-muted no-underline transition-colors hover:bg-crypt-3 hover:text-text disabled:cursor-not-allowed disabled:opacity-40 max-[680px]:grow max-[680px]:shrink-0 max-[680px]:basis-full"
                }
                data-travellers=""
                aria-pressed={showTravellers}
                onClick={toggleTravellers}
              >
                {ports.strings.t("sheetTravellersToggle")}
                <span
                  className={
                    showTravellers
                      ? "sheet-filter-count tabular-nums text-[10.5px] text-inherit opacity-75"
                      : "sheet-filter-count tabular-nums text-[10.5px] text-muted"
                  }
                >
                  {travellerIds.length}
                </span>
              </button>
            ) : null}
          </div>
        </header>

        {error ? (
          <div
            className="host-alert is-bad mt-3 grid gap-2 rounded-md border border-crimson-dim bg-crimson-dim/20 p-3 text-[12px] leading-[1.5] text-danger"
            role="alert"
          >
            <p className="m-0 font-semibold">{ports.strings.t("screenFailed")}</p>
            <p className="m-0">{error}</p>
            <button
              type="button"
              className="inline-flex min-h-11 w-fit items-center justify-center gap-1.5 rounded-sm border border-edge-2 bg-crypt-2 px-3 py-2 text-[12px] font-medium text-text transition-colors hover:border-brass/60 hover:bg-crypt-3 disabled:cursor-not-allowed disabled:opacity-40"
              onClick={() => setAttempt((value) => value + 1)}
            >
              {ports.strings.t("retry")}
            </button>
          </div>
        ) : null}

        {missing.length ? (
          <div className="host-alert is-bad mt-3 rounded-md border border-crimson-dim bg-crimson-dim/20 p-3 text-[12px] text-danger">
            {ports.strings.t("ui.sheetMissingRoles", { roles: missing.join(", ") })}
          </div>
        ) : null}

        <section
          className="sheet-composition mt-3.5 min-w-0 rounded-md border border-edge bg-crypt-2 p-3"
          data-sheet-composition=""
          aria-labelledby="sheet-composition-title"
        >
          <h2
            className="m-0 mb-2 text-[14px] font-semibold tracking-[0.02em] text-text"
            id="sheet-composition-title"
          >
            {ports.strings.t("sheetComposition")}
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[340px] table-fixed border-collapse text-center text-[10.5px] tabular-nums">
              <thead>
                <tr>
                  <th
                    scope="col"
                    className="w-[76px] border border-edge bg-crypt-3 px-1 py-1 text-left text-[9px] font-[650] uppercase tracking-[0.12em] text-brass"
                  >
                    {ports.strings.t("sheetPlayers")}
                  </th>
                  {PLAYER_COUNTS.map((count) => (
                    <th
                      key={count}
                      scope="col"
                      className="border border-edge bg-crypt-3 px-0.5 py-1 font-semibold text-text"
                    >
                      {count === 15 ? `${count}+` : count}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {COMPOSITION_ROWS.map((row) => (
                  <tr key={row.team} data-team={row.team}>
                    <th
                      scope="row"
                      className={`border border-edge px-1 py-1 text-left text-[10px] font-semibold ${TEAM_TEXT[row.team]}`}
                    >
                      {ports.strings.teamText(row.team)}
                    </th>
                    {PLAYER_COUNTS.map((count) => (
                      <td key={count} className="border border-edge px-0.5 py-1 text-text">
                        {COMPOSITION[count]?.[row.column]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {catalog ? (
          <div
            className="sheet-night-order mt-3.5 grid gap-2.5 min-[720px]:grid-cols-2"
            data-sheet-night-order=""
          >
            {nightOrder.map(([titleKey, ids]) => (
              <section
                key={titleKey}
                className="min-w-0 rounded-md border border-edge bg-crypt-2 p-3"
              >
                <h2 className="m-0 mb-2 text-[14px] font-semibold tracking-[0.02em] text-text">
                  {ports.strings.t(titleKey)}
                </h2>
                <ol className="m-0 grid list-none gap-1 p-0">
                  {ids.map((id, index) => (
                    <li key={id} className="flex items-baseline gap-2 text-[11.5px] leading-[1.4]">
                      <span className="w-4 shrink-0 text-right text-[9px] tabular-nums text-brass">
                        {index + 1}
                      </span>
                      <span className="min-w-0 text-text">{nightLabel(id)}</span>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        ) : null}

        <main className="sheet-sections mt-3.5 grid gap-2.5" data-sheet-sections="">
          {TEAMS.map((team) => {
            const roles = standard.filter((role) => role.team === team);

            if (!roles.length) return null;

            return (
              <section
                key={team}
                className={`sheet-team group min-w-0 rounded-md border border-l-[3px] border-edge bg-crypt-2 p-3 ${TEAM_BORDER[team]}`}
                data-team={team}
              >
                <div className="sheet-team-head mb-2 flex items-center gap-2">
                  <span
                    className={`sheet-team-dot size-2 rounded-full ${TEAM_DOT[team]}`}
                    aria-hidden="true"
                  />
                  <h2 className="m-0 text-[14px] font-semibold tracking-[0.02em] text-text">
                    {ports.strings.teamText(team)}
                  </h2>
                  <span className="sheet-team-count ml-auto text-[9px] tabular-nums text-muted">
                    {roles.length}
                  </span>
                </div>
                <div className="sheet-grid grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-1.5 max-[680px]:grid-cols-1">
                  {roles.map((role) => (
                    <div key={role.id} className="sheet-role min-w-0" data-role-id={role.id}>
                      <RoleCard
                        role={{
                          name: role.name,
                          teamLabel: ports.strings.teamText(role.team),
                          ability: role.ability ?? "",
                        }}
                        image={ports.roles.image(role)}
                        orientation="row"
                        mode="compact"
                        className="h-full transition-colors hover:border-brass/50"
                        action={
                          isSupportedRole(role.id) ? (
                            <button
                              type="button"
                              className="inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center whitespace-nowrap rounded-sm border border-edge-2 px-2 py-1 text-[10px] font-medium uppercase tracking-[.06em] text-muted transition-colors hover:border-amber-dim hover:text-accent-text"
                              data-role-tips={role.id}
                              aria-haspopup="dialog"
                              aria-label={ports.strings.t("sheetTipsTitle", {
                                role: role.name,
                              })}
                              onClick={() => setTipsFor(role)}
                            >
                              {ports.strings.t("sheetTips")}
                            </button>
                          ) : undefined
                        }
                      />
                    </div>
                  ))}
                </div>
              </section>
            );
          })}
          {showTravellers && travellers.length ? (
            <div
              className="sheet-travellers mt-0.5 grid gap-2 border-t border-dashed border-edge-2 pt-3.5"
              id="sheet-travellers"
            >
              <p className="sheet-travellers-note m-0 text-[11px] leading-[1.45] text-muted">
                {ports.strings.t("sheetTravellersNote")}
              </p>
              <section
                className={`sheet-team group min-w-0 rounded-md border border-l-[3px] border-edge bg-crypt-2 p-3 ${TEAM_BORDER.traveller}`}
                data-team="traveller"
              >
                <div className="sheet-team-head mb-2 flex items-center gap-2">
                  <span
                    className={`sheet-team-dot size-2 rounded-full ${TEAM_DOT.traveller}`}
                    aria-hidden="true"
                  />
                  <h2 className="m-0 text-[14px] font-semibold tracking-[0.02em] text-text">
                    {ports.strings.teamText("traveller")}
                  </h2>
                  <span className="sheet-team-count ml-auto text-[9px] tabular-nums text-muted">
                    {travellers.length}
                  </span>
                </div>
                <div className="sheet-grid grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-1.5 max-[680px]:grid-cols-1">
                  {travellers.map((role) => (
                    <div key={role.id} className="sheet-role min-w-0" data-role-id={role.id}>
                      <RoleCard
                        role={{
                          name: role.name,
                          teamLabel: ports.strings.teamText(role.team),
                          ability: role.ability ?? "",
                        }}
                        image={ports.roles.image(role)}
                        orientation="row"
                        mode="compact"
                        className="h-full transition-colors hover:border-brass/50"
                      />
                    </div>
                  ))}
                </div>
              </section>
            </div>
          ) : null}
        </main>

        <footer className="sheet-foot mt-4 flex flex-wrap gap-x-3.5 gap-y-1 border-t border-edge pt-3 text-[11px] leading-[1.5] text-muted">
          <p className="m-0">{ports.strings.t("nightExceptFirst")}</p>
          <p className="m-0">{ports.strings.t("roleSheetHint")}</p>
        </footer>
      </div>
      {tipsFor ? (
        <TipsDialog
          role={tipsFor}
          open
          onOpenChange={(next) => {
            if (!next) setTipsFor(null);
          }}
        />
      ) : null}
    </>
  );
}
