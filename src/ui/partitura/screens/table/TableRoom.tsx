// Shared Partitura table room pieces: the candidate-3 room header, cue strip,
// podium tools and log preview. Every value comes from production state.
import { playerById } from "../../../../core/model/state.ts";
import type { GameState, NightStep, Role } from "../../../../core/model/types.ts";
import type { TableProjection } from "../../../../application/read-models/table.ts";
import type { ShellPorts } from "../../../ports.ts";
import { displayName, roleNameOf } from "../../../screens/table/helpers.ts";
import { gameLogEntries } from "../../../screens/table/log.tsx";
import { buttonClassName } from "../../components/classes.ts";
import { TableRuleButton } from "./TableRuleSheet.tsx";

export interface TableRoomHeaderProps {
  state: GameState;
  ports: ShellPorts;
  phase: "night" | "day" | "over";
}

export function TableRoomHeader({ state, ports, phase }: TableRoomHeaderProps) {
  const t = ports.strings.t;
  const scriptName = state.script?.name ?? t("sheetScenarioTb");

  const eyebrow = `${t("partitura.navStage")} · ${
    phase === "night" ? t("night") : phase === "day" ? t("day") : t("partitura.tableOverKicker")
  }`;

  const title =
    phase === "night"
      ? `${t("night")} ${state.night.number}`
      : phase === "day"
        ? `${t("day")} ${state.day.number}`
        : t("partitura.tableOverTitle");

  const hint =
    phase === "night"
      ? t("partitura.tableLead")
      : phase === "day"
        ? t("partitura.tableDayLead")
        : t("partitura.tableOverLead");

  return (
    <>
      <header className="pt-room-head" data-table-room-head="">
        <div className="pt-room-head__copy">
          <p className="pt-kicker" data-table-room-eyebrow="">
            {eyebrow}
          </p>
          <h1 id="table-title" className="pt-room-title" tabIndex={-1}>
            {title}
          </h1>
        </div>
        <p className="pt-room-script" data-table-script="">
          {scriptName}
        </p>
      </header>
      <p className="pt-mode-hint" data-table-mode-hint="">
        {hint}
      </p>
    </>
  );
}

export interface TableNightCueProps {
  state: GameState;
  ports: ShellPorts;
  projection: TableProjection;
  onOpenBluffs?: () => void;
}

export function TableNightCue({ state, ports, projection, onOpenBluffs }: TableNightCueProps) {
  const t = ports.strings.t;

  return (
    <section className="pt-cue-strip" aria-labelledby="table-cue-title" data-partitura-table-cue="">
      <div className="pt-cue-strip__head">
        <h2 id="table-cue-title" className="pt-kicker">
          {t("partitura.tableCue")}
        </h2>
        <span className="pt-help" data-table-progress="">
          {projection.progress.done} / {projection.progress.total}
        </span>
        {onOpenBluffs ? (
          <button
            className={buttonClassName("secondary")}
            type="button"
            data-act="open-bluffs"
            onClick={onOpenBluffs}
          >
            {t("ui.bluffs")}
          </button>
        ) : null}
      </div>
      <ol className="pt-cue-list" data-table-queue="" aria-label={t("partitura.tableCue")}>
        {state.night.queue.map((entry, index) => {
          const status = entry.done
            ? "done"
            : entry.skipped
              ? "skipped"
              : entry.key === projection.step?.key
                ? "current"
                : entry.pending
                  ? "pending"
                  : "waiting";

          const label = entry.roleId
            ? roleNameOf(entry.roleId, ports.roles.byId)
            : entry.system
              ? t("system." + entry.system)
              : t("step");

          const actor = entry.actorId ? state.players[entry.actorId] : null;
          const actorName = actor ? displayName(actor, t) : "";

          const stateClass =
            status === "current"
              ? "is-current"
              : status === "done"
                ? "is-done"
                : status === "skipped"
                  ? "is-skipped"
                  : "is-future";

          const stateLabel =
            status === "current"
              ? t("currentStep")
              : status === "done"
                ? t("finished")
                : status === "skipped"
                  ? t("ui.skipped")
                  : "";

          return (
            <li
              key={entry.key}
              className={`pt-cue-item ${stateClass}`}
              data-table-queue-item={entry.key}
              data-state={status}
              aria-current={status === "current" ? "step" : undefined}
              aria-label={`${t("step")} ${index + 1}: ${label}${
                actorName ? `, ${actorName}` : ""
              }${stateLabel ? `, ${stateLabel}` : ""}`}
              title={`${label}${actorName ? ` · ${actorName}` : ""}`}
            >
              <span className="pt-cue-num">{index + 1}</span>
              <span className="pt-cue-name">{label}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function TableDayCue({
  state,
  ports,
  projection,
}: {
  state: GameState;
  ports: ShellPorts;
  projection: TableProjection;
}) {
  const t = ports.strings.t;
  const players = state.order.length;

  const executed = state.day.execution ? playerById(state, state.day.execution.playerId) : null;

  return (
    <section
      className="pt-cue-strip pt-day-cue"
      data-partitura-table-cue=""
      data-table-day-cue=""
      aria-label={`${t("day")} ${state.day.number}`}
    >
      <div className="pt-day-cue__row">
        <span className="pt-day-cue__item">
          <b>{t("ui.aliveCount")}:</b> {projection.living}
        </span>
        <span className="pt-day-cue__item">
          <b>{t("threshold")}:</b> {projection.threshold}
        </span>
        <span className="pt-day-cue__item">
          <b>{t("ui.deadCount")}:</b> {Math.max(0, players - projection.living)}
        </span>
        <span className="pt-day-cue__item">
          <b>{t("execution")}:</b> {executed ? displayName(executed, t) : t("noExecutionShort")}
        </span>
      </div>
    </section>
  );
}

export type TablePodiumTool = "queue" | "grimoire" | "log" | "timer" | "menu";

export interface TablePodiumHeaderProps {
  eyebrow: string;
  ports: ShellPorts;
  role?: Role | null | undefined;
  step?: NightStep | undefined;
  showQueue?: boolean | undefined;
  onOpenTool?: ((tool: TablePodiumTool) => void) | undefined;
}

export function TablePodiumHeader({
  eyebrow,
  ports,
  role,
  step,
  showQueue,
  onOpenTool,
}: TablePodiumHeaderProps) {
  const t = ports.strings.t;

  return (
    <header className="pt-podium-head" data-table-podium-head="">
      <span className="pt-podium-eyebrow pt-kicker">{eyebrow}</span>
      <div className="pt-podium-tools" data-table-podium-tools="">
        {showQueue ? (
          <button
            className="pt-tool-btn"
            type="button"
            data-act="open-queue"
            onClick={() => onOpenTool?.("queue")}
          >
            {t("partitura.tableQueueTool")}
          </button>
        ) : null}
        <button
          className="pt-tool-btn"
          type="button"
          data-act="open-grimoire-tool"
          onClick={() => onOpenTool?.("grimoire")}
        >
          {t("ui.grimoire")}
        </button>
        <button
          className="pt-tool-btn"
          type="button"
          data-act="open-log"
          onClick={() => onOpenTool?.("log")}
        >
          {t("log")}
        </button>
        {role ? <TableRuleButton ports={ports} role={role} step={step} /> : null}
        <button
          className="pt-tool-btn"
          type="button"
          data-act="open-timer"
          onClick={() => onOpenTool?.("timer")}
        >
          {t("partitura.tableTimerTool")}
        </button>
        <button
          className="pt-tool-btn"
          type="button"
          data-act="open-tools-menu"
          onClick={() => onOpenTool?.("menu")}
        >
          {t("menu")}
        </button>
      </div>
    </header>
  );
}

export function TableLogPreview({
  state,
  ports,
  onOpenLog,
}: {
  state: GameState;
  ports: ShellPorts;
  onOpenLog: () => void;
}) {
  const t = ports.strings.t;
  const entries = gameLogEntries({ state, ports }, false).slice(-4).reverse();

  return (
    <section className="pt-log-preview" data-table-log-preview="" aria-label={t("log")}>
      <div className="pt-log-preview__head">
        <span className="pt-kicker">{t("log")}</span>
        <button
          className={buttonClassName("ghost")}
          type="button"
          data-act="open-log-preview"
          onClick={onOpenLog}
        >
          {t("ui.showFullJournal")}
        </button>
      </div>
      {entries.length ? (
        <ol className="pt-log-preview__list">
          {entries.map((entry, index) => (
            <li
              key={`${entry.title}-${index}`}
              className="pt-log-preview__item"
              data-entry-case={entry.case}
              data-tone={entry.tone}
            >
              <span className="pt-log-preview__tag">{entry.title}</span>
              {entry.detail ? <span className="pt-log-preview__text">{entry.detail}</span> : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="pt-help">{t("none")}</p>
      )}
    </section>
  );
}
