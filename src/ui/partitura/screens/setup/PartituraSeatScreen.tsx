import { useState, type ReactNode } from "react";
import type { Phase } from "../../../../core/commands/contracts.ts";
import type { DispatchResult } from "../../../../core/commands/result.ts";
import type { Player } from "../../../../core/model/types.ts";
import { setupProjection, secretsProjection } from "../../../../application/read-models/table.ts";
import { restoreBag, seatTeamOf } from "../../../bag-model.ts";
import type { ShellPorts } from "../../../ports.ts";
import { commandRejectionText } from "../../../screens/setup-messages.ts";
import { useGame } from "../../../store/use-game.ts";
import { Button, Panel, buttonClassName } from "../../components/index.ts";
import { SeatOrderPanel } from "./SeatOrderPanel.tsx";
import { setupProblemTextFor, setupRoleOf } from "./setup-model.ts";

function lockedPhase(phase: Phase): boolean {
  return phase === "night" || phase === "day" || phase === "over";
}

export function PartituraSeatScreen({ ports }: { ports: ShellPorts }) {
  const snapshot = useGame(ports.game);
  const state = snapshot.state;
  const t = ports.strings.t;
  const phase = state.phase;
  const [error, setError] = useState("");
  const order = state.order.filter((id) => state.players[id]);
  const teamOf = seatTeamOf(state.script);
  const roleLabelOf = (id: string) => setupRoleOf(ports.roles, state.script, id).name;

  const dealtPlayers = state.order
    .map((id) => state.players[id])
    .filter((player): player is Player => Boolean(player && player.roleId));

  const setupErrors = setupProjection(state).errors;
  const secretErrors = secretsProjection(state).errors;
  const problems = phase === "setup" ? setupErrors : secretErrors;
  const claimed = dealtPlayers.filter((player) => player.claimed).length;
  const total = dealtPlayers.length;
  const everyoneNamed = total > 0 && claimed === total;
  const dealing = phase === "deal" || phase === "seat";
  const canDeal = phase === "setup" && setupErrors.length === 0;
  const canStart = phase === "seat" && everyoneNamed && secretErrors.length === 0;

  const report = (result: DispatchResult) => {
    setError(result.status === "allowed" ? "" : commandRejectionText(result) || t("illegal"));

    return result;
  };

  const problemText = (problem: { code: string; message: string }) =>
    setupProblemTextFor(state, problem, teamOf, roleLabelOf);

  const deal = () => {
    if (!canDeal) return;

    if (dealtPlayers.length && !window.confirm(t("partitura.dealConfirm"))) return;
    const result = report(ports.commands.dealGame());

    if (result.status !== "allowed") return;
    ports.router.go("/player");
  };

  const startNight = () => {
    if (!canStart) return;
    const result = report(ports.commands.startNight());

    if (result.status !== "allowed") return;
    ports.router.go("/table");
  };

  const resetDeal = () => {
    if (!window.confirm(t("partitura.backToSetupConfirm"))) return;
    const result = report(ports.commands.bagUpdate(restoreBag(state)));

    if (result.status !== "allowed") return;
    ports.router.go("/bag");
  };

  const startNewGame = () => {
    if (!window.confirm(t("partitura.resetConfirm"))) return;
    const result = report(ports.commands.dispatch({ type: "newGame", payload: { count: 8 } }));

    if (result.status !== "allowed") return;
    ports.router.go("/bag");
  };

  const head = (
    <header className="pt-setup-head">
      <div>
        <p className="pt-kicker">{t("setup")}</p>
        <h1 id="pt-seat-title" className="pt-setup-title">
          {t("partitura.seatTitle")}
        </h1>
        <p className="pt-setup-lead">{t("partitura.seatLead")}</p>
      </div>
      <span className="pt-setup-count">
        {state.script ? state.script.name : t("scriptCustom")} · {order.length} {t("players")}
      </span>
    </header>
  );

  if (lockedPhase(phase)) {
    return (
      <div className="pt-setup pt-seat-screen" data-partitura-seat="">
        {head}
        <section className="pt-panel pt-seat-locked" data-seat-locked="">
          <h2>{t("partitura.seatLockedTitle")}</h2>
          <p className="pt-setup-note">{t("partitura.seatLockedHint")}</p>
          <div className="pt-setup-actions">
            <a
              className={buttonClassName("primary")}
              href={ports.router.path("table")}
              data-partitura-back-table=""
            >
              {t("partitura.seatBackTable")}
            </a>
          </div>
        </section>
      </div>
    );
  }

  if (!order.length) {
    return (
      <div className="pt-setup pt-seat-screen" data-partitura-seat="">
        {head}
        <section className="pt-panel pt-seat-locked" data-seat-empty="">
          <h2>{t("partitura.seatEmptyTitle")}</h2>
          <p className="pt-setup-note">{t("partitura.seatEmptyHint")}</p>
          <div className="pt-setup-actions">
            <a className={buttonClassName("primary")} href={ports.router.path("bag")}>
              {t("partitura.seatBuildBag")}
            </a>
          </div>
        </section>
      </div>
    );
  }

  const flowStatus = (): ReactNode => {
    if (phase === "setup") {
      return setupErrors.length ? (
        <div className="pt-setup-illegal" role="status" data-seat-flow-status="setup-errors">
          <b>{t("setupErrors")}</b>
          <ul>
            {setupErrors.map((problem, index) => (
              <li key={problem.code + ":" + index} data-setup-error={problem.code}>
                {problemText(problem)}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="pt-setup-legal" role="status" data-seat-flow-status="setup-legal">
          {t("legal")}
        </p>
      );
    }

    return (
      <div className="pt-secrets-fields">
        {problems.length ? (
          <div
            className="pt-setup-illegal pt-seat-problems"
            role="status"
            data-seat-flow-status="problems"
          >
            <b>{t("setupErrors")}</b>
            <ul>
              {problems.map((problem, index) => (
                <li key={problem.code + ":" + index} data-setup-error={problem.code}>
                  {problemText(problem)}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
        <p
          className="pt-setup-note"
          role="status"
          data-seat-flow-status={everyoneNamed ? "names-done" : "names-pending"}
        >
          {t("partitura.seatNamesCount", { claimed, total })}
        </p>
        {everyoneNamed && phase === "deal" ? (
          <p className="pt-setup-note" data-seat-flow-hint="order">
            {t("partitura.seatNamesDone")}
          </p>
        ) : null}
        {everyoneNamed && phase === "seat" && !problems.length ? (
          <p className="pt-setup-legal" data-seat-flow-hint="ready">
            {t("partitura.seatSecretsReady")}
          </p>
        ) : null}
        {everyoneNamed && phase === "seat" && problems.length ? (
          <p className="pt-setup-note" data-seat-flow-hint="secrets">
            {t("partitura.seatSecretsPending")}
          </p>
        ) : null}
      </div>
    );
  };

  return (
    <div className="pt-setup pt-seat-screen" data-partitura-seat="" data-seat-phase={phase}>
      {head}

      {error ? (
        <p className="pt-setup-alert" role="alert" data-partitura-error="">
          {error}
        </p>
      ) : null}

      <div className="pt-seat-layout">
        <SeatOrderPanel ports={ports} state={state} />

        <Panel
          title={t("partitura.seatFlow")}
          className="pt-seat-flow"
          actions={
            <span className="pt-setup-count" data-seat-claimed={claimed}>
              {claimed}/{total || order.length}
            </span>
          }
        >
          <div className="pt-secrets-fields" data-seat-flow={phase}>
            {flowStatus()}
            <div className="pt-setup-actions">
              {phase === "setup" ? (
                <Button
                  variant="primary"
                  data-act="deal"
                  data-partitura-deal=""
                  disabled={!canDeal}
                  onClick={deal}
                >
                  {t("deal")}
                </Button>
              ) : null}
              {dealing ? (
                <a
                  className={buttonClassName(!everyoneNamed ? "primary" : "secondary")}
                  data-partitura-names=""
                  href={ports.router.path("player")}
                >
                  {everyoneNamed ? t("player") : t("ui.namesFirst")}
                </a>
              ) : null}
              {dealing ? (
                <a
                  className={buttonClassName("secondary")}
                  data-partitura-secrets-link=""
                  href={ports.router.path("secrets")}
                >
                  {t("secrets")}
                </a>
              ) : null}
              {dealing ? (
                <Button
                  variant="primary"
                  data-act="start"
                  data-partitura-start=""
                  disabled={!canStart}
                  onClick={startNight}
                >
                  {t("startFirstNight")}
                </Button>
              ) : null}
            </div>
            {dealing ? (
              <div className="pt-setup-links">
                <a href={ports.router.path("bag")}>{t("setup")}</a>
                <a href={ports.router.path("table")}>{t("partitura.seatBackTable")}</a>
              </div>
            ) : null}
            {dealing ? (
              <div className="pt-setup-actions" data-seat-reset="">
                <Button variant="secondary" data-partitura-back-setup="" onClick={resetDeal}>
                  {t("partitura.backToSetup")}
                </Button>
                <Button variant="ghost" data-partitura-new-game="" onClick={startNewGame}>
                  {t("newGame")}
                </Button>
              </div>
            ) : null}
          </div>
        </Panel>
      </div>

      {phase === "setup" ? (
        <div className="pt-setup-links">
          <a href={ports.router.path("bag")}>{t("setup")}</a>
          <a href={ports.router.path("secrets")}>{t("secrets")}</a>
        </div>
      ) : null}
    </div>
  );
}
