// Partitura's table utility dialogs: add traveller, export, import with
// duplicate recovery and the roster. Every mutation is a production command
// dispatched through the PR-10 controller.
import { useRef, useState } from "react";
import { livingPlayers, orderedPlayers } from "../../../../core/model/state.ts";
import type { GameState } from "../../../../core/model/types.ts";
import { seatProjection, tableProjection } from "../../../../application/read-models/table.ts";
import { importReason } from "../../../i18n/strings.ts";
import type { ShellPorts } from "../../../ports.ts";
import { copyBackup } from "../../../screens/table/copy-backup.ts";
import {
  displayName,
  rejectionOf,
  rejectionText,
  roleNameOf,
  type Rejection,
} from "../../../screens/table/helpers.ts";
import { SEAT_BADGE_KEY, seatBadges } from "../../../screens/table/ring.ts";
import type { TableDrafts } from "../../../screens/table/drafts.ts";
import { Button, Dialog } from "../../components/index.ts";
import type { TableController, TableRunResult } from "./controller.ts";
import { TableRoleCardDialog } from "./TableRoleDialog.tsx";
import {
  TABLE_EXPORT_NAME,
  TABLE_RECOVERY_NAME,
  travellerAddPayload,
  type TravellerAlignment,
} from "./table-utilities.ts";

function alignmentOf(value: string): "" | TravellerAlignment {
  return value === "good" || value === "evil" ? value : "";
}

function downloadJson(text: string, name: string): void {
  const blob = new Blob([text], { type: "application/json" });
  const anchor = document.createElement("a");

  anchor.href = URL.createObjectURL(blob);
  anchor.download = name;
  anchor.click();
  URL.revokeObjectURL(anchor.href);
}

export interface TableTravellerDialogProps {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  onResult(result: TableRunResult): void;
  onRejection(rejection: Rejection | null): void;
  onClose(): void;
}

export function TableTravellerDialog({
  state,
  ports,
  controller,
  onResult,
  onRejection,
  onClose,
}: TableTravellerDialogProps) {
  const t = ports.strings.t;
  const [roleId, setRoleId] = useState("");
  const [alignment, setAlignment] = useState<"" | TravellerAlignment>("");
  const [name, setName] = useState("");
  const [failure, setFailure] = useState("");
  const canAdd = (state.phase === "night" || state.phase === "day") && !state.winner;
  const choices = ports.roles.all().filter((role) => role.team === "traveller");
  const payload = travellerAddPayload(roleId, alignment, name);

  if (!canAdd) return null;

  const apply = () => {
    if (!payload) return;
    const result = controller.run({ type: "addTraveller", payload });

    if (result.status === "allowed") {
      setFailure("");
      onRejection(null);
      onResult(result);
      onClose();

      return;
    }

    setFailure(rejectionText(rejectionOf(result), t));
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      trigger={<span hidden data-partitura-traveller-anchor="" />}
      title={t("ui.addTraveller")}
      closeLabel={t("close")}
      footer={
        <>
          <Button data-act="close" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button variant="primary" data-act="traveller-add" disabled={!payload} onClick={apply}>
            {t("ui.travellerAdd")}
          </Button>
        </>
      }
    >
      <div className="pt-dialog-form" data-traveller-dialog="">
        <label className="pt-field">
          <span className="pt-field__label">{t("ui.travellerRole")}</span>
          <select
            className="pt-field__control"
            data-traveller-role=""
            value={roleId}
            onChange={(event) => setRoleId(event.target.value)}
          >
            <option value="">{t("ui.travellerChooseRole")}</option>
            {choices.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </select>
        </label>
        <label className="pt-field">
          <span className="pt-field__label">{t("ui.travellerAlignment")}</span>
          <select
            className="pt-field__control"
            data-traveller-alignment=""
            value={alignment}
            onChange={(event) => setAlignment(alignmentOf(event.target.value))}
          >
            <option value="">—</option>
            <option value="good">{t("good")}</option>
            <option value="evil">{t("evil")}</option>
          </select>
        </label>
        <label className="pt-field">
          <span className="pt-field__label">{t("ui.travellerName")}</span>
          <input
            className="pt-field__control"
            data-traveller-name=""
            maxLength={80}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
        </label>
        {failure ? (
          <p className="pt-alert" role="alert" data-traveller-failure="">
            {failure}
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

export interface TableExportDialogProps {
  ports: ShellPorts;
  drafts: TableDrafts;
  onClose(): void;
}

export function TableExportDialog({ ports, drafts, onClose }: TableExportDialogProps) {
  const t = ports.strings.t;
  const field = useRef<HTMLTextAreaElement>(null);
  const [copyStatus, setCopyStatus] = useState<"copied" | "manual" | null>(null);

  const copy = async () => {
    if (field.current) setCopyStatus(await copyBackup(field.current));
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      trigger={<span hidden data-partitura-export-anchor="" />}
      title={t("export")}
      closeLabel={t("close")}
      footer={
        <>
          <Button
            data-act="download"
            onClick={() => downloadJson(drafts.exportText, TABLE_EXPORT_NAME)}
          >
            {t("save")}
          </Button>
          <Button data-act="copy" onClick={() => void copy()}>
            {t("ui.copy")}
          </Button>
          <Button data-act="close" onClick={onClose}>
            {t("close")}
          </Button>
        </>
      }
    >
      <div className="pt-dialog-form" data-partitura-export="">
        <p className="pt-alert">{t("exportWarning")}</p>
        <textarea
          ref={field}
          className="pt-field__control pt-notes__backup-text"
          aria-label={t("export")}
          data-export-text=""
          readOnly
          value={drafts.exportText}
        />
        <p role="status" className="pt-help">
          {copyStatus === "copied"
            ? t("ui.backupCopied")
            : copyStatus === "manual"
              ? t("ui.copyBackupManually")
              : ""}
        </p>
      </div>
    </Dialog>
  );
}

export interface TableImportDialogProps {
  ports: ShellPorts;
  drafts: TableDrafts;
  controller: TableController;
  onResult(result: TableRunResult): void;
  onClose(): void;
}

export function TableImportDialog({
  ports,
  drafts,
  controller,
  onResult,
  onClose,
}: TableImportDialogProps) {
  const t = ports.strings.t;
  const [failure, setFailure] = useState<Rejection | null>(null);

  const [recovery, setRecovery] = useState(() =>
    drafts.importText ? null : ports.previewDuplicateCopy(),
  );

  const [downloaded, setDownloaded] = useState(false);

  if (recovery) {
    const ready = recovery.status === "ready";

    const downloadRecovery = () => {
      if (recovery.status !== "ready") return;
      const text = recovery.download(t("ui.copyReason"));

      if (!text) {
        setRecovery({ status: "unavailable" });

        return;
      }

      downloadJson(text, TABLE_RECOVERY_NAME);
      setDownloaded(true);
    };

    return (
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) onClose();
        }}
        trigger={<span hidden data-partitura-import-anchor="" />}
        title={t("ui.checkSavedCopy")}
        closeLabel={t("close")}
        footer={
          <>
            {ready ? (
              <Button
                variant="primary"
                data-act="download-duplicate-copy"
                onClick={downloadRecovery}
              >
                {t("ui.downloadSavedCopy")}
              </Button>
            ) : null}
            <Button
              data-act="back-to-import"
              onClick={() => {
                setRecovery(null);
                setDownloaded(false);
              }}
            >
              {t("import")}
            </Button>
          </>
        }
      >
        <div className="pt-dialog-form" data-partitura-import="">
          <p
            className={ready ? "pt-help" : "pt-alert"}
            data-duplicate-preview=""
            role={ready ? "status" : "alert"}
          >
            {recovery.status === "ready"
              ? t("ui.duplicatePreview", {
                  first: recovery.existingSeat,
                  second: recovery.correctedSeat,
                  role: roleNameOf(recovery.duplicate, ports.roles.byId),
                  previous: roleNameOf(recovery.previous, ports.roles.byId),
                })
              : t("ui.duplicateUnavailable")}
          </p>
          {recovery.status === "ready" ? <p className="pt-alert">{t("exportWarning")}</p> : null}
          {downloaded ? <p role="status">{t("ui.copyDownloaded")}</p> : null}
        </div>
      </Dialog>
    );
  }

  const apply = () => {
    const proposal = ports.previewDuplicateCopy(drafts.importText);

    if (proposal) {
      setFailure(null);
      setRecovery(proposal);

      return;
    }

    if (!window.confirm(t("ui.importConfirm"))) return;
    const result = controller.run({ type: "importGame", payload: { text: drafts.importText } });

    if (result.status !== "allowed") {
      setFailure(result.rejection);

      return;
    }

    setFailure(null);
    onResult(result);
    onClose();
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      trigger={<span hidden data-partitura-import-anchor="" />}
      title={t("import")}
      closeLabel={t("close")}
      footer={
        <>
          <Button data-act="close" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button variant="primary" data-act="apply-import" onClick={apply}>
            {t("apply")}
          </Button>
        </>
      }
    >
      <div className="pt-dialog-form" data-partitura-import="">
        <p className="pt-alert">{t("exportWarning")}</p>
        <textarea
          className="pt-field__control pt-notes__backup-text"
          data-import-text=""
          placeholder={t("importLabel")}
          aria-label={t("importLabel")}
          aria-describedby={failure ? "pt-import-reason" : undefined}
          aria-invalid={failure ? true : undefined}
          value={drafts.importText}
          onChange={(event) => {
            setFailure(null);
            drafts.setImportText(event.target.value);
          }}
        />
        {failure ? (
          <div className="pt-alert" data-rejection="">
            <p id="pt-import-reason" role="alert">
              <b>{t("importError")}</b>{" "}
              {failure.text !== t("importError")
                ? importReason(rejectionText(failure, t), t)
                : null}
            </p>
            <Button data-act="dismiss-rejection" onClick={() => setFailure(null)}>
              {t("ui.dismiss")}
            </Button>
          </div>
        ) : null}
      </div>
    </Dialog>
  );
}

export interface TableRosterDialogProps {
  state: GameState;
  ports: ShellPorts;
  onClose(): void;
}

export function TableRosterDialog({ state, ports, onClose }: TableRosterDialogProps) {
  const t = ports.strings.t;
  const projection = tableProjection(state);

  const nomination =
    state.day.nominations.find((entry) => entry.id === state.day.activeNominationId) ??
    state.day.nominations[state.day.nominations.length - 1];

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      trigger={<span hidden data-partitura-roster-anchor="" />}
      title={t("roster")}
      description={t("rosterHint")}
      closeLabel={t("close")}
      footer={
        <Button data-act="close" onClick={onClose}>
          {t("close")}
        </Button>
      }
    >
      <div className="pt-roster" data-partitura-roster="">
        <p className="pt-help" data-roster-counts="">
          {t("ui.aliveCount")} {livingPlayers(state).length} · {t("ui.deadCount")}{" "}
          {orderedPlayers(state).length - livingPlayers(state).length}
        </p>
        <ol className="pt-roster__list" data-roster="">
          {orderedPlayers(state).map((player) => {
            const seat = seatProjection(state, player.id);
            const role = player.roleId ? ports.roles.byId(player.roleId) : null;

            const badges = seatBadges({
              alive: player.alive,
              voteToken: player.voteToken,
              acting: projection.step?.actorId === player.id,
              nominated: nomination?.nomineeId === player.id,
              impaired: seat.impaired && player.roleId !== "drunk",
              drunk: seat.drunk && player.roleId !== "drunk",
              poisoned: seat.poisoned && player.roleId !== "drunk",
              protected: seat.protected,
            });

            return (
              <li key={player.id} className="pt-roster__row" data-roster-player={player.id}>
                <span className="pt-roster__seat" data-seat-number="">
                  {player.seat}
                </span>
                <span className="pt-roster__copy">
                  <b>{displayName(player, t)}</b>
                  <small>
                    {role ? role.name : t("ui.unknown")}
                    {role ? ` · ${ports.strings.teamText(role.team)}` : ""}
                  </small>
                  {badges.length ? (
                    <span className="pt-roster__badges">
                      {badges.map((badge) => (
                        <span key={badge} className="pt-badge">
                          {t(SEAT_BADGE_KEY[badge])}
                        </span>
                      ))}
                    </span>
                  ) : null}
                </span>
                <TableRoleCardDialog ports={ports} role={role} />
              </li>
            );
          })}
        </ol>
      </div>
    </Dialog>
  );
}
