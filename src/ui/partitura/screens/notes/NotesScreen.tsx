import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import type { ShellPorts } from "../../../ports.ts";
import {
  Button,
  Dialog,
  DialogClose,
  Field,
  Panel,
  buttonClassName,
} from "../../components/index.ts";
import { useGame } from "../../../store/use-game.ts";
import { copyBackup } from "../../../screens/table/copy-backup.ts";
import {
  NOTES_LIMIT,
  appendNoteCard,
  removeNoteCard,
  replaceNoteCard,
  splitNoteCards,
} from "./notes-cards.ts";

export function PartituraNotesScreen({ ports }: { ports: ShellPorts }) {
  const { state } = useGame(ports.game);
  const { t } = ports.strings;
  const [draft, setDraft] = useState(() => ports.notes.read());
  const [backup, setBackup] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState<"copied" | "manual" | null>(null);
  const [addOpen, setAddOpen] = useState(false);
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

  useEffect(
    () => () => {
      flush();
    },
    [flush],
  );

  const save = (next: string) => {
    ports.notes.edit(next);
    setDraft(next);
    flush();
  };

  const cards = useMemo(() => splitNoteCards(draft), [draft]);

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

  const saveCard =
    (build: (text: string) => string) =>
    (text: string): string | null => {
      const next = build(text);

      if (next.length > NOTES_LIMIT) return t("partitura.notesTooLong", { limit: NOTES_LIMIT });

      save(next);

      return null;
    };

  return (
    <div className="pt-notes pt-room" data-partitura-notes="">
      <div className="pt-room-head">
        <div className="pt-room-heading">
          <p className="pt-eyebrow">{t("partitura.notesKicker")}</p>
          <h1 id="notes-title" className="pt-room-title">
            {t("partitura.notesTitle")}
          </h1>
        </div>
        <NoteEditorDialog
          ports={ports}
          title={t("partitura.notesAddTitle")}
          submitLabel={t("partitura.notesSave")}
          initial=""
          open={addOpen}
          onOpenChange={setAddOpen}
          onSave={saveCard((text) => appendNoteCard(draft, text))}
          trigger={
            <Button variant="primary" data-partitura-notes-add="">
              {t("partitura.notesAdd")}
            </Button>
          }
        />
      </div>
      <p className="pt-room-sub">{t("partitura.notesLead")}</p>
      {cards.length ? (
        <div className="pt-notes-list" data-notes-list="">
          {cards.map((text, index) => (
            <NoteCard
              key={`${index}:${text}`}
              ports={ports}
              index={index}
              text={text}
              onSave={saveCard((next) => replaceNoteCard(draft, index, next))}
              onDelete={() => save(removeNoteCard(draft, index))}
            />
          ))}
        </div>
      ) : (
        <div className="pt-empty-state" data-notes-empty="">
          <p>
            <strong>{t("partitura.notesEmptyTitle")}</strong>
          </p>
          <p className="pt-small">{t("partitura.notesEmptyHint")}</p>
          <Button variant="secondary" onClick={() => setAddOpen(true)}>
            {t("partitura.notesAddFirst")}
          </Button>
        </div>
      )}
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

function NoteCard({
  ports,
  index,
  text,
  onSave,
  onDelete,
}: {
  ports: ShellPorts;
  index: number;
  text: string;
  onSave: (text: string) => string | null;
  onDelete: () => void;
}) {
  const { t } = ports.strings;
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <article className="pt-note-card" data-note-card={index}>
      <div className="pt-note-meta">
        <span className="pt-note-tag">{t("partitura.noteTag", { index: index + 1 })}</span>
      </div>
      <p className="pt-note-text">{text}</p>
      <div className="pt-note-actions">
        <NoteEditorDialog
          ports={ports}
          title={t("partitura.notesEditTitle")}
          submitLabel={t("partitura.notesSaveChanges")}
          initial={text}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSave={onSave}
          trigger={
            <Button variant="secondary" data-note-edit={index}>
              {t("partitura.notesEditAction")}
            </Button>
          }
        />
        <Dialog
          open={deleteOpen}
          onOpenChange={setDeleteOpen}
          trigger={
            <Button variant="danger" data-note-delete={index}>
              {t("partitura.notesDeleteAction")}
            </Button>
          }
          title={t("partitura.notesDeleteTitle")}
          description={t("partitura.notesDeleteHint", {
            snippet: text.length > 80 ? `${text.slice(0, 80)}…` : text,
          })}
          closeLabel={t("cancel")}
          footer={
            <>
              <DialogClose>
                <Button variant="secondary">{t("cancel")}</Button>
              </DialogClose>
              <Button
                variant="danger"
                data-note-delete-confirm={index}
                onClick={() => {
                  onDelete();
                  setDeleteOpen(false);
                }}
              >
                {t("partitura.notesDelete")}
              </Button>
            </>
          }
        />
      </div>
    </article>
  );
}

function NoteEditorDialog({
  ports,
  title,
  submitLabel,
  initial,
  open,
  onOpenChange,
  onSave,
  trigger,
}: {
  ports: ShellPorts;
  title: string;
  submitLabel: string;
  initial: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (text: string) => string | null;
  trigger: ReactNode;
}) {
  const { t } = ports.strings;
  const fieldId = useId();
  const [text, setText] = useState(initial);
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setText(initial);
      setError("");
    }
  }, [open, initial]);

  const submit = () => {
    const value = text.trim();

    if (!value) {
      setError(t("partitura.notesEmptyError"));

      return;
    }

    const problem = onSave(value);

    if (problem) {
      setError(problem);

      return;
    }

    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      trigger={trigger}
      title={title}
      closeLabel={t("cancel")}
      footer={
        <>
          <DialogClose>
            <Button variant="secondary">{t("cancel")}</Button>
          </DialogClose>
          <Button variant="primary" data-note-save="" onClick={submit}>
            {submitLabel}
          </Button>
        </>
      }
    >
      <Field id={fieldId} label={t("partitura.notesField")} {...(error ? { error } : {})}>
        <textarea
          id={fieldId}
          className="pt-notes__input"
          data-partitura-notes-input=""
          rows={6}
          value={text}
          onChange={(event) => {
            setText(event.target.value);

            if (error) setError("");
          }}
        />
      </Field>
      <p className="pt-notes__count" aria-hidden="true">
        {text.length} / {NOTES_LIMIT}
      </p>
    </Dialog>
  );
}
