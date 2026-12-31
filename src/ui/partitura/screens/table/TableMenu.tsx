// The Partitura table menu: tools, queue, timer, notes, log and backup
// entries. Every action reads production state or dispatches through the
// PR-10 controller; nothing here computes a rule.
import { useCallback, useEffect, useRef, useState } from "react";
import { scriptCharacterRole } from "../../../../core/model/scripts.ts";
import { playerById } from "../../../../core/model/state.ts";
import type { GameState } from "../../../../core/model/types.ts";
import { tableProjection } from "../../../../application/read-models/table.ts";
import type { ShellPorts } from "../../../ports.ts";
import {
  dayHelpFormCount,
  dayHostActions,
  displayName,
  roleNameOf,
  type Rejection,
} from "../../../screens/table/helpers.ts";
import type { TableDrafts } from "../../../screens/table/drafts.ts";
import { Countdown } from "../../../screens/table/countdown.tsx";
import { Button, Dialog, buttonClassName } from "../../components/index.ts";
import type { TableController, TableRunResult } from "./controller.ts";
import { TableDayHelp } from "./TableDayHelp.tsx";
import { TableGameLog } from "./TableGameLog.tsx";
import type { TableMenuSection, TableUtilityOverlay } from "./table-utilities.ts";

export interface TableQueuePanelProps {
  state: GameState;
  ports: ShellPorts;
}

export function TableQueuePanel({ state, ports }: TableQueuePanelProps) {
  const t = ports.strings.t;
  const [open, setOpen] = useState(false);
  const { step: current, progress } = tableProjection(state);
  const { done, total } = progress;

  const stepLabel = (step: GameState["night"]["queue"][number]) =>
    step.roleId
      ? roleNameOf(step.roleId, ports.roles.byId)
      : step.system
        ? t("system." + step.system)
        : t("step");

  const next = state.night.queue
    .filter((step) => !step.done && !step.skipped && step.key !== current?.key)
    .slice(0, 3)
    .map(stepLabel)
    .join(", ");

  return (
    <section className="pt-menu-section" data-panel="queue" aria-label={t("queue")}>
      <span className="pt-field__label">{t("queue")}</span>
      <div className="pt-queue__count">
        <b>{done}</b>
        <span>{t("ui.queueOf", { total })}</span>
      </div>
      <progress className="pt-queue__bar" aria-label={t("queue")} value={done} max={total || 1} />
      <p className="pt-help">
        {next ? t("ui.queueNext", { names: next }) : total ? t("ui.done") : t("noWake")}
      </p>
      <button
        className={buttonClassName("secondary", true)}
        type="button"
        data-act="show-order"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {open ? t("ui.hideOrder") : t("ui.showOrder")}
      </button>
      {open ? (
        <ol className="pt-queue__list">
          {state.night.queue.map((step) => {
            const active = current?.key === step.key && !step.done;

            return (
              <li
                key={step.key}
                className="pt-queue__item"
                data-queue-item={step.key}
                data-state={
                  active ? "current" : step.done ? "done" : step.skipped ? "skipped" : "pending"
                }
              >
                <span className="pt-cue-dot" aria-hidden="true" />
                <span className="pt-cue-copy">
                  <b>{stepLabel(step)}</b>
                  <small>
                    {step.actorName || ""}
                    {step.skipped ? t("ui.skipped") : step.done ? t("ui.done") : ""}
                  </small>
                </span>
              </li>
            );
          })}
        </ol>
      ) : null}
    </section>
  );
}

export interface TableTimerPanelProps {
  state: GameState;
  ports: ShellPorts;
  drafts: TableDrafts;
}

export function TableTimerPanel({ state, ports, drafts }: TableTimerPanelProps) {
  const t = ports.strings.t;
  const executed = state.day.execution ? playerById(state, state.day.execution.playerId) : null;

  return (
    <section className="pt-menu-section" data-panel="timer" aria-label={t("timer")}>
      <span className="pt-field__label">{t("ui.dayResult")}</span>
      <p className={executed ? "pt-day-summary" : "pt-help"}>
        {executed ? `${t("execution")}: ${displayName(executed, t)}` : t("noExecutionShort")}
      </p>
      <span className="pt-field__label">{t("timer")}</span>
      <b className="pt-timer__clock" data-countdown="">
        <Countdown end={drafts.timerEnd} />
      </b>
      <div className="pt-actions">
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="timer-start"
          onClick={() => drafts.setTimerEnd(Date.now() + 5 * 60 * 1000)}
        >
          {t("startTimer")}
        </button>
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="timer-stop"
          onClick={() => drafts.setTimerEnd(null)}
        >
          {t("resetTimer")}
        </button>
      </div>
    </section>
  );
}

export interface TableNotesFieldProps {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  onRejection(rejection: Rejection | null): void;
}

export function TableNotesField({ state, ports, controller, onRejection }: TableNotesFieldProps) {
  const t = ports.strings.t;
  const notes = ports.notes;
  const value = state.notes || "";
  const [draft, setDraft] = useState(() => notes.read());

  const commit = (text: string) => {
    const result = controller.run({ type: "setNotes", payload: { notes: text } });

    if (result.status !== "allowed") onRejection(result.rejection);

    return result.status === "allowed";
  };

  const commitRef = useRef(commit);
  commitRef.current = commit;
  const flush = useCallback(() => notes.flush((text) => commitRef.current(text)), [notes]);

  useEffect(() => {
    setDraft(notes.read());
  }, [value, notes]);

  useEffect(() => {
    if (draft === value) return;
    const id = setTimeout(flush, 600);

    return () => clearTimeout(id);
  }, [draft, value, flush]);

  useEffect(
    () => () => {
      flush();
    },
    [flush],
  );

  return (
    <section className="pt-menu-section">
      <label className="pt-field">
        <span className="pt-field__label">{t("notes")}</span>
        <textarea
          className="pt-field__control pt-menu-notes"
          data-notes=""
          maxLength={4000}
          value={draft}
          onChange={(event) => {
            notes.edit(event.target.value);
            setDraft(event.target.value);
          }}
          onBlur={flush}
        />
      </label>
      <p className="pt-help">{t("correctionHint")}</p>
    </section>
  );
}

export interface TableMenuPanelProps {
  state: GameState;
  ports: ShellPorts;
  drafts: TableDrafts;
  controller: TableController;
  onResult(result: TableRunResult): void;
  onRejection(rejection: Rejection | null): void;
  onOpenOverlay(overlay: TableUtilityOverlay): void;
  onCloseOverlay(): void;
  onOpenReveal(): void;
  onOpenBluffs(): void;
  menuSection?: TableMenuSection | null | undefined;
}

export function TableMenuPanel({
  state,
  ports,
  drafts,
  controller,
  onResult,
  onRejection,
  onOpenOverlay,
  onCloseOverlay,
  onOpenReveal,
  onOpenBluffs,
  menuSection,
}: TableMenuPanelProps) {
  const t = ports.strings.t;

  useEffect(() => {
    if (!menuSection) return;

    const timer = setTimeout(() => {
      const selector = menuSection === "log" ? "[data-log]" : `[data-panel="${menuSection}"]`;
      const node = document.querySelector<HTMLElement>(selector);

      node?.scrollIntoView({ block: "start" });
      node?.querySelector<HTMLElement>("button, input, textarea, select, [tabindex]")?.focus({
        preventScroll: true,
      });
    }, 0);

    return () => clearTimeout(timer);
  }, [menuSection]);
  const canAddTraveller = (state.phase === "night" || state.phase === "day") && !state.winner;
  const hostActions = dayHostActions(state);
  const helpCount = dayHelpFormCount(state);

  const fabled = (state.setup.fabled ?? []).map(
    (id) =>
      ports.roles.byId(id)?.name ??
      (state.script ? scriptCharacterRole(state.script, id)?.name : null) ??
      id,
  );

  const bluffs = state.bluffs?.length ? state.bluffs : state.setup.bluffs || [];

  const herring =
    state.setup.herringId || state.herringId
      ? playerById(state, state.setup.herringId || state.herringId || "")
      : null;

  const openExport = () => {
    try {
      drafts.setExportText(controller.exportGame());
      onOpenOverlay("export");
    } catch (error) {
      onRejection({
        code: null,
        text: error instanceof Error ? error.message : String(error),
      });
    }
  };

  return (
    <div className="pt-menu" data-menu="" data-partitura-menu="">
      {state.setup.revolutionary ? (
        <div className="pt-menu-section" data-revolutionary-status="">
          <b>{t("revolutionarySetup")}</b>
          <p>
            {state.setup.revolutionary.pair
              .map((id) => {
                const player = state.players[id];

                return player ? displayName(player, t) : id;
              })
              .join(" + ")}
          </p>
          <span>
            {t(state.setup.revolutionary.spent ? "revolutionarySpent" : "revolutionaryAvailable")}
          </span>
        </div>
      ) : state.setup.revolutionaryManual ? (
        <p className="pt-help" data-revolutionary-status="">
          {t("revolutionaryManualSelected")}
        </p>
      ) : null}

      {canAddTraveller ? (
        <button
          className={buttonClassName("secondary", true)}
          type="button"
          data-act="add-traveller"
          onClick={() => onOpenOverlay("traveller")}
        >
          {t("ui.addTraveller")}
        </button>
      ) : null}

      {fabled.length ? (
        <div className="pt-menu-section" data-fabled-in-play="">
          <span className="pt-field__label">{t("fabled")}</span>
          <p className="pt-help">{fabled.join(", ")}</p>
        </div>
      ) : null}

      {state.phase === "night" || state.phase === "day" || state.phase === "over" ? (
        <>
          <button
            className={buttonClassName("secondary", true)}
            type="button"
            data-act="reveal-open"
            onClick={onOpenReveal}
          >
            {t("reveal.title")}
          </button>
          <button
            className={buttonClassName("secondary", true)}
            type="button"
            data-act="bluffs-card"
            onClick={onOpenBluffs}
          >
            {t("ui.bluffs")}
          </button>
        </>
      ) : null}

      {state.phase === "day" ? (
        <p className="pt-help" data-day-instruction="">
          {t("ui.tableVotes")}
        </p>
      ) : null}

      {state.storageError ? (
        <p className="pt-alert" role="alert" data-storage-error="">
          <b className="pt-alert-title">{t("storageError")}</b> {state.storageError}
        </p>
      ) : null}

      <TableGameLog state={state} ports={ports} previewCount={8} />

      <section className="pt-menu-section" data-menu-bluffs="">
        <span className="pt-field__label">{t("bluffs")}</span>
        <div className="pt-menu__bluffs">
          {bluffs.length ? (
            bluffs.map((id) => (
              <span key={id} className="pt-private__token">
                {roleNameOf(id, ports.roles.byId)}
              </span>
            ))
          ) : (
            <span className="pt-help">{t(state.setup.count < 7 ? "noBluffs" : "none")}</span>
          )}
        </div>
        {herring ? (
          <p className="pt-help">
            {t("herring")}: {displayName(herring, t)}
          </p>
        ) : null}
      </section>

      <TableNotesField
        state={state}
        ports={ports}
        controller={controller}
        onRejection={onRejection}
      />

      <section className="pt-menu-section">
        <span className="pt-field__label">{t("ui.backup")}</span>
        <div className="pt-actions">
          <button
            className={buttonClassName("secondary")}
            type="button"
            data-act="export"
            onClick={openExport}
          >
            {t("export")}
          </button>
          <button
            className={buttonClassName("secondary")}
            type="button"
            data-act="import"
            onClick={() => onOpenOverlay("import")}
          >
            {t("import")}
          </button>
        </div>
        <p className="pt-help">{t("exportWarning")}</p>
      </section>

      {state.phase === "night" || state.phase === "day" ? (
        <TableQueuePanel state={state} ports={ports} />
      ) : null}

      <TableTimerPanel state={state} ports={ports} drafts={drafts} />

      <section className="pt-menu-section">
        <label className="pt-check">
          <input
            type="checkbox"
            data-guided-toggle=""
            checked={drafts.guided}
            onChange={(event) => {
              const open = event.target.checked;

              drafts.setGuided(open);
              ports.prefs.write("pg.guided", String(open));
            }}
          />
          <span>{t("guidedInstructions")}</span>
        </label>
      </section>

      {state.phase === "day" && helpCount > 0 ? (
        <button
          className={buttonClassName("secondary", true)}
          type="button"
          data-act="day-help"
          onClick={() => {
            onCloseOverlay();
            requestAnimationFrame(() => {
              document.querySelector<HTMLElement>("[data-partitura-day-help]")?.scrollIntoView({
                block: "start",
              });
            });
          }}
        >
          {t("ui.dayHelp")} · {helpCount}
        </button>
      ) : null}

      {state.phase === "night" && hostActions.length ? (
        <div className="pt-menu-section" data-menu-host-actions="">
          <span className="pt-field__label">{t("ui.dayHelp")}</span>
          <TableDayHelp
            state={state}
            ports={ports}
            controller={controller}
            drafts={drafts}
            onResult={onResult}
          />
        </div>
      ) : null}
    </div>
  );
}

export interface TableMenuDialogProps extends TableMenuPanelProps {
  onClose(): void;
}

export function TableMenuDialog({ onClose, ...props }: TableMenuDialogProps) {
  const t = props.ports.strings.t;

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      trigger={<span hidden data-partitura-menu-anchor="" />}
      title={t("tableMenu")}
      closeLabel={t("close")}
      footer={
        <Button data-act="close" onClick={onClose}>
          {t("close")}
        </Button>
      }
    >
      <TableMenuPanel {...props} onCloseOverlay={onClose} />
    </Dialog>
  );
}
