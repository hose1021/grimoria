import { useCallback, useEffect, useRef, useState } from "react";
import type { ShellPorts } from "../../../ports.ts";
import { Field, Panel, buttonClassName } from "../../components/index.ts";
import { useGame } from "../../../store/use-game.ts";
import { copyBackup } from "../../../screens/table/copy-backup.ts";

const NOTES_LIMIT = 4000;
const NOTES_DEBOUNCE_MS = 600;

export function PartituraNotesScreen({ ports }: { ports: ShellPorts }) {
  const { state } = useGame(ports.game);
  const { t } = ports.strings;
  const [draft, setDraft] = useState(() => ports.notes.read());
  const [backup, setBackup] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<"copied" | "manual" | null>(null);
  const backupField = useRef<HTMLTextAreaElement>(null);

  const commit = useCallback(
    (text: string) =>
      ports.commands.dispatch({ type: "setNotes", payload: { notes: text } }).status === "allowed",
    [ports],
  );

  const flush = useCallback(() => ports.notes.flush(commit), [ports, commit]);

  useEffect(() => {
    setDraft(ports.notes.read());
  }, [state.createdAt, state.notes, ports.notes]);

  useEffect(() => {
    if (draft === state.notes) return;
    const id = setTimeout(flush, NOTES_DEBOUNCE_MS);

    return () => clearTimeout(id);
  }, [draft, state.notes, flush]);

  useEffect(
    () => () => {
      flush();
    },
    [flush],
  );

  const exportNotes = () => {
    setCopyStatus(null);
    setBackup(ports.game.exportGame(ports.notes.read()));
  };

  const download = () => {
    if (backup === null) return;
    const blob = new Blob([backup], { type: "application/json" });
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(blob);
    anchor.download = "grimoria-tb.json";
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  };

  const copy = async () => {
    if (backupField.current) setCopyStatus(await copyBackup(backupField.current));
  };

  return (
    <div className="pt-notes" data-partitura-notes="">
      <section className="pt-hero" aria-labelledby="notes-title">
        <div className="pt-hero-copy">
          <p className="pt-kicker">{t("partitura.notesKicker")}</p>
          <h1 id="notes-title" className="pt-hero-title">
            {t("partitura.notesTitle")}
          </h1>
          <p className="pt-hero-lead">{t("partitura.notesLead")}</p>
        </div>
      </section>
      <Panel title={t("notes")}>
        <Field id="notes-text" label={t("partitura.notesField")} hint={t("partitura.notesHint")}>
          <textarea
            className="pt-notes__input"
            data-partitura-notes-input=""
            maxLength={NOTES_LIMIT}
            rows={10}
            value={draft}
            onChange={(event) => {
              const text = event.target.value;
              ports.notes.edit(text);
              setDraft(text);
            }}
            onBlur={flush}
          />
        </Field>
        <p className="pt-notes__count" aria-hidden="true">
          {draft.length} / {NOTES_LIMIT}
        </p>
      </Panel>
      <Panel title={t("ui.backup")} description={t("exportWarning")}>
        <div className="pt-actions">
          <button
            className={buttonClassName("primary")}
            type="button"
            data-act="notes-export"
            onClick={exportNotes}
          >
            {t("export")}
          </button>
        </div>
        {backup !== null ? (
          <div className="pt-notes__backup">
            <label className="pt-field__label" htmlFor="notes-backup-text">
              {t("ui.backup")}
            </label>
            <textarea
              id="notes-backup-text"
              ref={backupField}
              className="pt-field__control pt-notes__backup-text"
              data-partitura-notes-backup=""
              readOnly
              value={backup}
            />
            <div className="pt-actions">
              <button
                className={buttonClassName()}
                type="button"
                data-act="notes-download"
                onClick={download}
              >
                {t("save")}
              </button>
              <button
                className={buttonClassName()}
                type="button"
                data-act="notes-copy"
                onClick={() => void copy()}
              >
                {t("ui.copy")}
              </button>
            </div>
            {copyStatus ? (
              <p role="status" className="pt-notes__status">
                {copyStatus === "copied" ? t("ui.backupCopied") : t("ui.copyBackupManually")}
              </p>
            ) : null}
          </div>
        ) : null}
      </Panel>
    </div>
  );
}
