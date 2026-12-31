import { bagCounts, bagCompositionFor } from "../../../../core/model/rules.ts";
import { OFFICIAL_SCRIPTS } from "../../../../core/model/scripts.ts";
import { livingPlayers, orderedPlayers } from "../../../../core/model/state.ts";
import type { Role } from "../../../../core/model/types.ts";
import { progressProjection, tableProjection } from "../../../../application/read-models/table.ts";
import { phaseLabel } from "../../../navigation.ts";
import type { ShellPorts } from "../../../ports.ts";
import { sheetPath } from "../../../sheet-route.ts";
import { scriptNightOrder } from "../../../script-night.ts";
import { useGame } from "../../../store/use-game.ts";
import { APP_VERSION } from "../../../version.ts";
import { buttonClassName } from "../../components/classes.ts";

const CUSTOM_SCRIPTS_EMBLEM = {
  alvsal: "alhadikhia",
  chatastrophe: "cerenovus",
  comradedemon: "pukka",
  catfishing: "widow",
} satisfies Record<string, string>;

type CustomScriptEmblemKey = keyof typeof CUSTOM_SCRIPTS_EMBLEM;

const isCustomScriptEmblemKey = (id: string): id is CustomScriptEmblemKey =>
  id in CUSTOM_SCRIPTS_EMBLEM;

const EDITIONS = [
  { id: "tb", name: "sheetScenarioTb", emblem: "imp" },
  { id: "bmr", name: "sheetScenarioBmr", emblem: "zombuul" },
  { id: "snv", name: "sheetScenarioSnv", emblem: "vortox" },
] as const;

const TEAMS = ["townsfolk", "outsider", "minion", "demon"] as const;

export function PartituraHomeScreen({ ports }: { ports: ShellPorts }) {
  const { state } = useGame(ports.game);
  const { t, roleCount, teamText } = ports.strings;
  const resume = state.phase !== "setup";
  const players = orderedPlayers(state);
  const living = livingPlayers(state).length;
  const dead = players.length - living;
  const claimed = players.filter((player) => player.claimed).length;
  const threshold = tableProjection(state).threshold;
  const progress = progressProjection(state);
  const composition = bagCounts(state.setup.roles);

  const target =
    bagCompositionFor({
      count: state.setup.count,
      roles: state.setup.roles,
      pool: state.script.roles,
      godfatherOutsider: state.setup.godfatherOutsider === -1 ? -1 : 1,
      balloonistOutsider: state.setup.balloonistOutsider === 1 ? 1 : 0,
      sentinel: Boolean(state.script.fabled?.includes("sentinel")),
    }) ?? composition;

  const scriptName = state.script?.name ?? t("sheetScenarioTb");
  const phase = phaseLabel(t, state);
  const scenarios = ports.roles.all().filter((role) => role.team !== "traveller");

  const edition =
    state.script?.edition === "bmr" || state.script?.edition === "snv"
      ? state.script.edition
      : "tb";

  const custom = state.script?.edition === "custom";

  const cast = custom
    ? (state.script?.roles.length ?? 0)
    : scenarios.filter((role) => role.edition === edition).length;

  const scenarioLabel = custom
    ? state.script?.name || t("scriptUntitled")
    : t(EDITIONS.find((item) => item.id === edition)?.name ?? "sheetScenarioTb");

  const order = scriptNightOrder(state.script, 1)
    .map((id) => ports.roles.byId(id))
    .filter((role): role is Role => role !== null);

  const stats: Array<[string | number, string, string]> = custom
    ? [[cast, scenarioLabel, "custom"]]
    : [
        [cast, scenarioLabel, edition],
        [order.length, t("firstNight"), edition],
      ];

  const share = (done: number, total: number) => (total > 0 ? Math.round((done / total) * 100) : 0);

  const action = resume
    ? t("newRound")
    : t(state.setup.roles.length ? "homeResumeSetup" : "homeStart");

  return (
    <div className="pt-home" data-partitura-home="">
      <section className="pt-hero" aria-labelledby="home-title">
        {resume ? (
          <a className="pt-continue" data-act="home-secondary" href={ports.router.path("table")}>
            <span className="pt-continue-label">
              <span aria-hidden="true" className="pt-continue-dot" />
              {t(state.phase === "over" ? "review" : "homeContinueCase")}
            </span>
            <span className="pt-continue-meta">
              {phase} · {scriptName} · {living} {t("alive")}
            </span>
            <span aria-hidden="true" className="pt-continue-arrow">
              →
            </span>
          </a>
        ) : null}
        <div className="pt-hero-body">
          <div className="pt-hero-copy">
            <p className="pt-kicker">{t("partitura.homeKicker")}</p>
            <h1 id="home-title" className="pt-hero-title">
              {t("homeTitle")}
            </h1>
            <p className="pt-hero-lead">{t("homeLead")}</p>
            <div className="pt-actions">
              <a
                className={buttonClassName("primary")}
                data-act="home-start"
                href={ports.router.path("bag")}
              >
                {action}
              </a>
              {!resume ? (
                <a
                  className={buttonClassName("ghost")}
                  data-act="home-secondary"
                  href={ports.router.path("demo")}
                >
                  {t("homeRunDemo")} →
                </a>
              ) : null}
            </div>
          </div>
          <dl className="pt-stats">
            {stats.map(([value, label, key], index) => (
              <div key={label} data-home-cast={index === 0 ? key : undefined}>
                <dd className="pt-stat-value">{value}</dd>
                <dt className="pt-stat-label">{label}</dt>
              </div>
            ))}
            <div>
              <dd className="pt-stat-value">5–15</dd>
              <dt className="pt-stat-label">{t("players")}</dt>
            </div>
          </dl>
        </div>
      </section>

      <section aria-labelledby="home-now" className="pt-section">
        <div className="pt-section-head">
          <h2 id="home-now" className="pt-section-title">
            {resume ? phase : t("setupTitle")}
          </h2>
          <span className="pt-section-meta">
            {scriptName}
            {state.winner ? (
              <span className="pt-winner">
                {t(state.winner.team === "good" ? "winnerGood" : "winnerEvil")}
              </span>
            ) : null}
          </span>
        </div>
        <div className="pt-status-board">
          {resume ? (
            <dl className="pt-status-grid pt-status-grid--three">
              {[
                [living, t("alive")],
                [dead, t("deadCount")],
                [threshold, t("threshold")],
              ].map(([value, label]) => (
                <div key={String(label)} className="pt-status-cell">
                  <dd className="pt-status-value">{value}</dd>
                  <dt className="pt-status-label">{label}</dt>
                </div>
              ))}
            </dl>
          ) : (
            <dl className="pt-status-grid">
              {TEAMS.map((team) => {
                const need = target[team];
                const picked = composition[team];
                const wrong = state.setup.roles.length > 0 && picked !== need;

                return (
                  <div key={team} className="pt-status-cell">
                    <dd
                      className={
                        wrong ? "pt-status-value pt-status-value--wrong" : "pt-status-value"
                      }
                    >
                      {picked}
                      <span className="pt-status-need">/{need}</span>
                    </dd>
                    <dt className="pt-status-label">{t(team)}</dt>
                  </div>
                );
              })}
            </dl>
          )}
          <div className="pt-progress-row">
            {resume ? (
              <div className="pt-progress">
                <div className="pt-progress-head">
                  <span>{t("currentStep")}</span>
                  <strong>{progress.total ? `${progress.done} / ${progress.total}` : "—"}</strong>
                </div>
                <span className="pt-progress-track" role="presentation">
                  <span
                    className="pt-progress-fill"
                    style={{ width: `${share(progress.done, progress.total)}%` }}
                  />
                </span>
              </div>
            ) : (
              (
                [
                  [t("ui.setupRoles"), state.setup.roles.length, state.setup.count],
                  [t("ui.setupNames"), claimed, players.length],
                ] as const
              ).map(([label, done, total]) => (
                <div key={label} className="pt-progress">
                  <div className="pt-progress-head">
                    <span>{label}</span>
                    <strong>
                      {done} / {total}
                    </strong>
                  </div>
                  <span className="pt-progress-track" role="presentation">
                    <span
                      className="pt-progress-fill"
                      style={{ width: `${share(Number(done), Number(total))}%` }}
                    />
                  </span>
                </div>
              ))
            )}
          </div>
          <a
            className={buttonClassName("primary", true)}
            data-act="home-now-action"
            href={ports.router.path(resume ? "table" : "bag")}
          >
            {t(resume ? "table" : "navBag")} →
          </a>
        </div>
      </section>

      <section aria-labelledby="home-scripts" className="pt-section">
        <div className="pt-section-head">
          <h2 id="home-scripts" className="pt-section-title">
            {t("scriptOfficial")}
          </h2>
        </div>
        <div className="pt-script-grid">
          {EDITIONS.map((item) => {
            const count = scenarios.filter((role) => role.edition === item.id).length;
            const role = ports.roles.byId(item.emblem);

            return (
              <a
                key={item.id}
                className="pt-script-card"
                data-script-card={item.id}
                href={ports.router.path(sheetPath(ports.locale.current(), item.id))}
              >
                {role ? (
                  <img className="pt-script-art" src={ports.roles.image(role)} alt="" />
                ) : null}
                <span className="pt-script-copy">
                  <span className="pt-script-name">{t(item.name)}</span>
                  <span className="pt-script-meta">
                    {item.id.toUpperCase()} · {count} {roleCount(count)}
                  </span>
                </span>
                <span aria-hidden="true" className="pt-card-arrow">
                  →
                </span>
              </a>
            );
          })}
          {OFFICIAL_SCRIPTS.filter((entry) => entry.edition === "custom").map((entry) => {
            const role = ports.roles.byId(
              isCustomScriptEmblemKey(entry.id) ? CUSTOM_SCRIPTS_EMBLEM[entry.id] : "",
            );

            return (
              <a
                key={entry.id}
                className="pt-script-card"
                data-scenario-card={entry.id}
                href={ports.router.path("bag")}
              >
                {role ? (
                  <img className="pt-script-art" src={ports.roles.image(role)} alt="" />
                ) : null}
                <span className="pt-script-copy">
                  <span className="pt-script-name">{entry.name}</span>
                  <span className="pt-script-meta">
                    {entry.roleCount} {roleCount(entry.roleCount)}
                    {entry.status ? (
                      <span className="pt-script-status">
                        {t(entry.status === "beta" ? "statusBeta" : "statusAlpha")}
                      </span>
                    ) : null}
                  </span>
                </span>
                <span aria-hidden="true" className="pt-card-arrow">
                  →
                </span>
              </a>
            );
          })}
        </div>
      </section>

      <section aria-labelledby="home-night" className="pt-section">
        <div className="pt-section-head">
          <h2 id="home-night" className="pt-section-title">
            {t("firstNightList")}
          </h2>
          <span className="pt-section-meta">
            {scriptName} · {order.length}
          </span>
        </div>
        <ol className="pt-night-list">
          {order.map((role, index) => (
            <li key={role.id} className="pt-night-item">
              <span className="pt-night-num">{String(index + 1).padStart(2, "0")}</span>
              <img className="pt-night-art" src={ports.roles.image(role)} alt="" />
              <span className="pt-night-copy">
                <span className="pt-night-name">{role.name}</span>
                <span className="pt-night-team">{teamText(role.team)}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="home-how" className="pt-section">
        <h2 id="home-how" className="pt-section-title">
          {t("homeHow")}
        </h2>
        <p className="pt-section-lead">{t("homeSupportLead")}</p>
        <div className="pt-how-grid">
          {(
            [
              ["homeMemberTitle", "homeMemberLead"],
              ["homeOffline", "homeOfflineLead"],
            ] as const
          ).map(([heading, body]) => (
            <div key={heading} className="pt-how-card">
              <h3>{t(heading)}</h3>
              <p>{t(body)}</p>
            </div>
          ))}
        </div>
      </section>

      <footer className="pt-footer">
        <p>{t("homeFormLead")}</p>
        <a href={ports.router.path("changelog")}>Grimoria v{APP_VERSION}</a>
      </footer>
    </div>
  );
}
