// Partitura table tools shared by the night, day and over rooms: menu, roster,
// undo/redo, duplicate-save recovery and the utility dialog switch.
import type { GameState } from "../../../../core/model/types.ts";
import type { ShellPorts } from "../../../ports.ts";
import {
  historyReasonKey,
  rejectionOfHistory,
  type Rejection,
} from "../../../screens/table/helpers.ts";
import type { TableDrafts } from "../../../screens/table/drafts.ts";
import { Countdown } from "../../../screens/table/countdown.tsx";
import { buttonClassName } from "../../components/index.ts";
import type { TableController, TableRunResult } from "./controller.ts";
import {
  TableExportDialog,
  TableImportDialog,
  TableRosterDialog,
  TableTravellerDialog,
} from "./TableDialogs.tsx";
import { TableMenuDialog } from "./TableMenu.tsx";
import type { TableMenuSection, TableUtilityOverlay } from "./table-utilities.ts";

export interface TableUtilitiesBarProps {
  ports: ShellPorts;
  controller: TableController;
  drafts: TableDrafts;
  duplicateSave?: boolean | undefined;
  onRejection(rejection: Rejection | null): void;
  onOpenOverlay(overlay: TableUtilityOverlay): void;
}

export function TableUtilitiesBar({
  ports,
  controller,
  drafts,
  duplicateSave,
  onRejection,
  onOpenOverlay,
}: TableUtilitiesBarProps) {
  const t = ports.strings.t;
  const undoable = ports.history.canUndo();
  const redoable = ports.history.canRedo();

  const undoTitle = undoable
    ? t("undo")
    : t(historyReasonKey(ports.history.undoBlockedReason() ?? "nothing-to-undo"));

  const redoTitle = redoable ? t("redo") : t(historyReasonKey("nothing-to-redo"));

  const undo = () => {
    const result = controller.undo();

    if (!result.ok) onRejection(rejectionOfHistory(result));
    else drafts.closeOverlay();
  };

  const redo = () => {
    const result = controller.redo();

    if (!result.ok) onRejection(rejectionOfHistory(result));
    else drafts.closeOverlay();
  };

  return (
    <div className="pt-table-tools" data-table-tools="">
      <div className="pt-table-tools__group">
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="menu"
          onClick={() => onOpenOverlay("menu")}
        >
          {t("menu")}
        </button>
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="roster"
          onClick={() => onOpenOverlay("roster")}
        >
          {t("roster")}
        </button>
      </div>
      <div className="pt-table-tools__group">
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="undo"
          aria-label={undoTitle}
          title={undoTitle}
          disabled={!undoable}
          onClick={undo}
        >
          {t("undo")}
        </button>
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="redo"
          aria-label={redoTitle}
          title={redoTitle}
          disabled={!redoable}
          onClick={redo}
        >
          {t("redo")}
        </button>
      </div>
      {drafts.timerEnd && !drafts.overlay ? (
        <span className="pt-timer__inline" data-timer="">
          <Countdown end={drafts.timerEnd} />
        </span>
      ) : null}
      {duplicateSave ? (
        <button
          className={buttonClassName("primary")}
          type="button"
          data-act="recover-duplicate"
          onClick={() => onOpenOverlay("import")}
        >
          {t("ui.checkSavedCopy")}
        </button>
      ) : null}
    </div>
  );
}

export interface TableUtilityDialogsProps {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  drafts: TableDrafts;
  onResult(result: TableRunResult): void;
  onRejection(rejection: Rejection | null): void;
  onOpenOverlay(overlay: TableUtilityOverlay): void;
  onCloseOverlay(): void;
  onOpenReveal(): void;
  onOpenBluffs(): void;
  menuSection?: TableMenuSection | null | undefined;
}

export function TableUtilityDialogs({
  state,
  ports,
  controller,
  drafts,
  onResult,
  onRejection,
  onOpenOverlay,
  onCloseOverlay,
  onOpenReveal,
  onOpenBluffs,
  menuSection,
}: TableUtilityDialogsProps) {
  switch (drafts.overlay) {
    case "menu":
      return (
        <TableMenuDialog
          state={state}
          ports={ports}
          drafts={drafts}
          controller={controller}
          onResult={onResult}
          onRejection={onRejection}
          onOpenOverlay={onOpenOverlay}
          onCloseOverlay={onCloseOverlay}
          onOpenReveal={onOpenReveal}
          onOpenBluffs={onOpenBluffs}
          menuSection={menuSection}
          onClose={onCloseOverlay}
        />
      );

    case "traveller":
      return (
        <TableTravellerDialog
          state={state}
          ports={ports}
          controller={controller}
          onResult={onResult}
          onRejection={onRejection}
          onClose={onCloseOverlay}
        />
      );

    case "export":
      return <TableExportDialog ports={ports} drafts={drafts} onClose={onCloseOverlay} />;

    case "import":
      return (
        <TableImportDialog
          ports={ports}
          drafts={drafts}
          controller={controller}
          onResult={onResult}
          onClose={onCloseOverlay}
        />
      );

    case "roster":
      return <TableRosterDialog state={state} ports={ports} onClose={onCloseOverlay} />;

    default:
      return null;
  }
}
