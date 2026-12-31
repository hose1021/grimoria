// The pre-night surface of Partitura's table route: setup step rail, claimed
// roster and the one action the current setup step owes. It reads production
// projections and dispatches startNight through the PR-10 controller.
import type { ReactNode } from "react";
import { orderedPlayers } from "../../../../core/model/state.ts";
import { isManualScript } from "../../../../core/model/rules.ts";
import type { GameState } from "../../../../core/model/types.ts";
import { secretsProjection } from "../../../../application/read-models/table.ts";
import type { ShellPorts } from "../../../ports.ts";
import { displayName, rejectionText, type Rejection } from "../../../screens/table/helpers.ts";
import { buttonClassName } from "../../components/index.ts";
import type { TableController, TableRunResult } from "./controller.ts";

const STEPS = ["roles", "names", "seats", "secrets"] as const;

type SetupStep = (typeof STEPS)[number];

export interface TableSetupBoardProps {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  rejection?: Rejection | null;
  tools?: ReactNode;
  onResult(result: TableRunResult): void;
}

export function TableSetupBoard({
  state,
  ports,
  controller,
  rejection,
  tools,
  onResult,
}: TableSetupBoardProps) {
  const t = ports.strings.t;
  const players = orderedPlayers(state);
  const claimed = players.filter((player) => player.claimed).length;
  const everyoneNamed = players.length > 0 && claimed === players.length;
  const seated = state.phase === "seat";

  const step: SetupStep =
    state.phase === "setup" && !state.setup.roles.length
      ? "roles"
      : !everyoneNamed
        ? "names"
        : !seated
          ? "seats"
          : "secrets";

  const current = STEPS.indexOf(step);
  const errors = step === "secrets" ? secretsProjection(state).errors : [];

  const labels: Record<SetupStep, string> = {
    roles: t("ui.setupRoles"),
    names: t("ui.setupNames"),
    seats: t("seats"),
    secrets: t("secrets"),
  };

  const titles: Record<SetupStep, string> = {
    roles: t("noRoles"),
    names: t("ui.names"),
    seats: t("ui.arrange"),
    secrets: t("ui.checkSecrets"),
  };

  const route = step === "names" ? "player" : step === "seats" ? "seat" : null;
  const manual = isManualScript(state.script);
  const edition = state.script ? state.script.edition : "tb";
  const bmrHost = edition === "bmr" || edition === "snv";

  const startNight = () => onResult(controller.run({ type: "startNight", payload: {} }));

  return (
    <div className="pt-table-room" data-partitura-table-setup="">
      <div className="pt-table-console">
        <header className="pt-table-head">
          <p className="pt-kicker">{t("setup")}</p>
          <h1 id="table-title" className="pt-dict-title">
            {titles[step]}
          </h1>
          {step === "roles" ? <p className="pt-table-lead">{t("setupIntro")}</p> : null}
        </header>

        {tools}

        {rejection ? (
          <div className="pt-alert" role="alert" data-table-rejection="">
            <b className="pt-alert-title">{t("ui.rejectedTitle")}</b>
            <p>{rejectionText(rejection, t) || t("setupErrors")}</p>
          </div>
        ) : null}

        <section
          className="pt-table-podium"
          data-partitura-setup-board=""
          data-setup-step={step}
          aria-label={t("setup")}
        >
          <ol className="pt-board-steps" aria-label={t("setup")}>
            {STEPS.map((entry, index) => {
              const mark = index < current ? "done" : index === current ? "current" : "pending";

              return (
                <li
                  key={entry}
                  className="pt-board-step"
                  data-board-step={entry}
                  data-state={mark}
                  aria-current={mark === "current" ? "step" : undefined}
                >
                  <span aria-hidden="true">{mark === "done" ? "✓" : index + 1}</span>
                  <span>{labels[entry]}</span>
                </li>
              );
            })}
          </ol>

          {manual ? (
            <p className="pt-alert">
              <b className="pt-alert-title">{t("manualOnlyTitle")}</b> {t("manualOnlyWarning")}
            </p>
          ) : null}
          {bmrHost ? (
            <p className="pt-alert">
              <b className="pt-alert-title">{t("bmrHostWarningTitle")}</b>{" "}
              {t(edition === "snv" ? "svHostWarning" : "bmrHostWarning")}
            </p>
          ) : null}

          <p className="pt-help" data-board-count="">
            {t("ui.namesCount", { claimed, total: players.length })}
          </p>
          <ul className="pt-board-roster">
            {players.map((player) => {
              const named = player.claimed && Boolean(player.name);

              return (
                <li
                  key={player.id}
                  className="pt-board-seat"
                  data-board-seat={player.seat}
                  data-board-claim={player.claimed ? "claimed" : "unclaimed"}
                >
                  <span className="pt-board-seat__num">{player.seat}</span>
                  <span className="pt-board-seat__name">
                    {named ? displayName(player, t) : t("ui.unclaimed")}
                  </span>
                  <span aria-hidden="true">{player.claimed ? "✓" : "·"}</span>
                </li>
              );
            })}
          </ul>

          {step === "secrets" && errors.length ? (
            <div className="pt-alert" role="alert">
              <b className="pt-alert-title">{t("setupErrors")}</b>
              <ul className="pt-board-errors">
                {errors.map((error) => {
                  const localized = t(error.code);

                  return (
                    <li key={error.code + error.message}>
                      {localized !== error.code ? localized : error.message}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          <div className="pt-actions">
            {step === "roles" ? (
              <a
                className={buttonClassName("primary")}
                data-board-primary=""
                href={ports.router.path("bag")}
              >
                {t("ui.begin")}
              </a>
            ) : null}
            {route ? (
              <a
                className={buttonClassName("primary")}
                data-board-primary=""
                href={ports.router.path(route)}
              >
                {route === "player" ? t("ui.handoff") : t("ui.seats")}
              </a>
            ) : null}
            {step === "secrets" ? (
              <button
                className={buttonClassName("primary")}
                type="button"
                data-board-primary=""
                data-act="start-night"
                disabled={errors.length > 0}
                onClick={startNight}
              >
                {t("startFirstNight")}
              </button>
            ) : null}
          </div>
          <div className="pt-actions">
            {step === "roles"
              ? null
              : (
                  [
                    ["player", t("ui.handoff")],
                    ["seat", t("seats")],
                    ["secrets", t("secrets")],
                  ] as const
                ).flatMap(([target, label]) =>
                  target === route
                    ? []
                    : [
                        <a
                          key={target}
                          className={buttonClassName("ghost")}
                          data-board-link=""
                          href={ports.router.path(target)}
                        >
                          {label}
                        </a>,
                      ],
                )}
            <button
              className={buttonClassName("ghost")}
              type="button"
              data-act="demo-15"
              title={t("ui.demoHint")}
              onClick={() => ports.router.go("demo")}
            >
              {t("demo")}
            </button>
          </div>
          {step === "roles" ? null : <p className="pt-help">{t("discussWarning")}</p>}
        </section>
      </div>
    </div>
  );
}
