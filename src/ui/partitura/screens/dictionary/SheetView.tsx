import { useEffect, useState } from "react";
import { COMPOSITION, isSupportedRole } from "../../../../core/model/rules.ts";
import type { Role } from "../../../../core/model/types.ts";
import type { ShellPorts } from "../../../ports.ts";
import { sheetPath, type SheetEdition } from "../../../sheet-route.ts";
import { useGame } from "../../../store/use-game.ts";
import {
  SCENARIO_ROLES,
  SCENARIO_TRAVELLERS,
  scenarioNightOrder,
  type SheetScenario,
} from "../../../screens/sheet-scenarios.ts";
import {
  SHEET_COMPOSITION_ROWS,
  SHEET_IDS,
  SHEET_PLAYER_COUNTS,
  SHEET_SCENARIO_KEY,
  SHEET_SCENARIO_LABELS,
  SHEET_SCENARIO_ORDER,
  SHEET_TEAMS,
  SHEET_TRAVELLERS_KEY,
  defaultSheetScenario,
  isSheetScenarioKey,
} from "../../../screens/sheet-presentation.ts";
import { buttonClassName, Button } from "../../components/index.ts";
import { DictionaryFooter, RoleToken, teamDotClass } from "./parts.tsx";
import { OrderPanels } from "./OrderPanels.tsx";
import { referenceSupport } from "./reference-catalog.ts";
import { TipsDialog } from "./TipsDialog.tsx";

function isError(value: unknown): value is Error {
  return value instanceof Error;
}

export interface SheetViewProps {
  ports: ShellPorts;
  lang: string | null;
  edition: SheetEdition | null;
}

export function SheetView({ ports, lang, edition }: SheetViewProps) {
  const game = useGame(ports.game);
  const t = ports.strings.t;
  const routeLang = lang ?? ports.locale.current();

  const [catalog, setCatalog] = useState<Role[] | null>(() =>
    ports.locale.current() === routeLang ? ports.roles.all() : null,
  );

  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  const [preferredScenario, setPreferredScenario] = useState<SheetScenario>(() => {
    const saved = ports.prefs.read(SHEET_SCENARIO_KEY);

    if (saved && isSheetScenarioKey(saved)) return saved;

    return defaultSheetScenario(game.state.script?.id);
  });

  const [showTravellers, setShowTravellers] = useState(
    () => ports.prefs.read(SHEET_TRAVELLERS_KEY) === "true",
  );

  const [tipsFor, setTipsFor] = useState<Role | null>(null);

  const scenario = edition ?? preferredScenario;

  useEffect(() => {
    const request = new AbortController();
    setError(null);

    if (ports.locale.current() !== routeLang) setCatalog(null);
    ports.locale
      .load(routeLang, request.signal)
      .then((applied) => {
        if (request.signal.aborted || !applied || ports.locale.current() !== routeLang) return;
        ports.locale.use(routeLang);
        setCatalog(ports.roles.all());
      })
      .catch((failure) => {
        if (!request.signal.aborted) setError(isError(failure) ? failure.message : String(failure));
      });

    return () => request.abort();
  }, [routeLang, attempt, ports]);

  const chooseScenario = (next: SheetScenario) => {
    if (next === scenario) return;
    setPreferredScenario(next);
    ports.prefs.write(SHEET_SCENARIO_KEY, next);

    if (edition) ports.router.go(sheetPath(routeLang));
  };

  const toggleTravellers = () => {
    const next = !showTravellers;
    setShowTravellers(next);
    ports.prefs.write(SHEET_TRAVELLERS_KEY, String(next));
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
  const summary = `${ports.strings.t(SHEET_SCENARIO_LABELS[scenario])} · ${summaryCount} ${ports.strings.roleCount(summaryCount)}`;

  const nightLabel = (id: string) => {
    const role = byId.get(id);

    if (role) return role.name;
    const key = "system." + id;
    const label = t(key);

    return label === key ? id : label;
  };

  const nightOrder = [
    ["firstNightList", scenarioNightOrder(scenario, 1)],
    ["otherNightList", scenarioNightOrder(scenario, 2)],
  ] as const;

  return (
    <div className="pt-dict-body pt-sheet" data-partitura-sheet="" aria-busy={catalog === null}>
      <header className="pt-dict-head">
        <p className="pt-kicker">{t("partitura.navDictionary")}</p>
        <h1 className="pt-dict-title">{t("roleSheet")}</h1>
        <p className="pt-dict-lead">{t("roleSheetIntro")}</p>
        <p className="pt-sheet-summary" data-sheet-summary="">
          {summary}
        </p>
      </header>
      <section className="pt-dict-card pt-sheet-controls" aria-labelledby="pt-sheet-scenario">
        <span className="pt-field__label" id="pt-sheet-scenario">
          {t("sheetScenario")}
        </span>
        <div className="pt-sheet-chips" role="group" aria-labelledby="pt-sheet-scenario">
          {SHEET_SCENARIO_ORDER.map((id) => {
            const on = id === scenario;

            return (
              <button
                key={id}
                type="button"
                data-scenario={id}
                aria-pressed={on}
                className={buttonClassName(on ? "primary" : "secondary", false, "pt-chip")}
                onClick={() => chooseScenario(id)}
              >
                {t(SHEET_SCENARIO_LABELS[id])}
                <span className="pt-chip-count">{SCENARIO_ROLES[id].length}</span>
              </button>
            );
          })}
        </div>
        {travellerIds.length ? (
          <button
            type="button"
            data-travellers=""
            aria-pressed={showTravellers}
            className={buttonClassName(showTravellers ? "primary" : "secondary", false, "pt-chip")}
            onClick={toggleTravellers}
          >
            {t("sheetTravellersToggle")}
            <span className="pt-chip-count">{travellerIds.length}</span>
          </button>
        ) : null}
      </section>

      {error ? (
        <div className="pt-alert" role="alert">
          <p className="pt-alert-title">{t("screenFailed")}</p>
          <p>{error}</p>
          <Button onClick={() => setAttempt((value) => value + 1)}>{t("retry")}</Button>
        </div>
      ) : null}

      {missing.length ? (
        <div className="pt-alert" role="alert">
          {t("ui.sheetMissingRoles", { roles: missing.join(", ") })}
        </div>
      ) : null}

      <section className="pt-dict-card" aria-labelledby="pt-sheet-composition">
        <h2 id="pt-sheet-composition" className="pt-dict-subtitle">
          {t("sheetComposition")}
        </h2>
        <div className="pt-table-wrap">
          <table className="pt-table" data-sheet-composition="">
            <thead>
              <tr>
                <th scope="col" className="pt-table-rowhead">
                  {t("sheetPlayers")}
                </th>
                {SHEET_PLAYER_COUNTS.map((count) => (
                  <th key={count} scope="col">
                    {count === 15 ? `${count}+` : count}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {SHEET_COMPOSITION_ROWS.map((row) => (
                <tr key={row.team} data-team={row.team}>
                  <th scope="row" className="pt-table-rowhead">
                    {ports.strings.teamText(row.team)}
                  </th>
                  {SHEET_PLAYER_COUNTS.map((count) => (
                    <td key={count}>{COMPOSITION[count]?.[row.column]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {catalog ? (
        <div data-sheet-night-order="">
          <OrderPanels
            ports={ports}
            groups={nightOrder.map(([titleKey, ids]) => ({
              key: titleKey,
              title: t(titleKey),
              steps: ids.map((id) => {
                const role = byId.get(id);

                return {
                  id,
                  label: nightLabel(id),
                  support: role ? referenceSupport(role) : null,
                };
              }),
            }))}
          />
        </div>
      ) : null}

      <div className="pt-sheet-sections" data-sheet-sections="">
        {SHEET_TEAMS.map((team) => {
          const roles = standard.filter((role) => role.team === team);

          if (!roles.length) return null;

          return (
            <section key={team} className="pt-team-section" data-team={team}>
              <div className="pt-team-head">
                <span aria-hidden="true" className={`pt-team-dot ${teamDotClass(team)}`} />
                <h2 className="pt-team-title">{ports.strings.teamText(team)}</h2>
                <span className="pt-team-count">{roles.length}</span>
              </div>
              <div className="pt-role-grid">
                {roles.map((role) => (
                  <article key={role.id} className="pt-role" data-role-id={role.id}>
                    <RoleToken ports={ports} role={role} />
                    <div className="pt-role-copy">
                      <h3 className="pt-role-name">{role.name}</h3>
                      <p className="pt-role-team">{ports.strings.teamText(role.team)}</p>
                      <p className="pt-role-ability">{role.ability ?? ""}</p>
                    </div>
                    {isSupportedRole(role.id) ? (
                      <button
                        type="button"
                        className={buttonClassName("secondary", false, "pt-role-tips")}
                        data-role-tips={role.id}
                        aria-haspopup="dialog"
                        aria-label={t("sheetTipsTitle", { role: role.name })}
                        onClick={() => setTipsFor(role)}
                      >
                        {t("sheetTips")}
                      </button>
                    ) : null}
                  </article>
                ))}
              </div>
            </section>
          );
        })}
        {showTravellers && travellers.length ? (
          <section className="pt-team-section" data-team="traveller" data-sheet-travellers="">
            <p className="pt-ref-note">{t("sheetTravellersNote")}</p>
            <div className="pt-team-head">
              <span aria-hidden="true" className="pt-team-dot pt-team-dot--muted" />
              <h2 className="pt-team-title">{ports.strings.teamText("traveller")}</h2>
              <span className="pt-team-count">{travellers.length}</span>
            </div>
            <div className="pt-role-grid">
              {travellers.map((role) => (
                <article key={role.id} className="pt-role" data-role-id={role.id}>
                  <RoleToken ports={ports} role={role} />
                  <div className="pt-role-copy">
                    <h3 className="pt-role-name">{role.name}</h3>
                    <p className="pt-role-team">{ports.strings.teamText(role.team)}</p>
                    <p className="pt-role-ability">{role.ability ?? ""}</p>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ) : null}
      </div>

      <footer className="pt-sheet-foot">
        <p>{t("nightExceptFirst")}</p>
        <p>{t("roleSheetHint")}</p>
      </footer>
      <DictionaryFooter ports={ports} />
      {tipsFor ? (
        <TipsDialog
          ports={ports}
          role={tipsFor}
          open
          onOpenChange={(next) => {
            if (!next) setTipsFor(null);
          }}
        />
      ) : null}
    </div>
  );
}
