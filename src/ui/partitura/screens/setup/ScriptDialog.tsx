import { useEffect, useRef, useState } from "react";
import { bagCounts } from "../../../../core/model/rules.ts";
import { OFFICIAL_SCRIPTS, parseScript } from "../../../../core/model/scripts.ts";
import type { GameState, Script } from "../../../../core/model/types.ts";
import { SCRIPT_FACTORIES, SCRIPT_IDS, isScriptKey, seatTeamOf } from "../../../bag-model.ts";
import type { ShellPorts } from "../../../ports.ts";
import { Button, Dialog, Field } from "../../components/index.ts";
import { ScriptSupport } from "./ScriptSupport.tsx";

export interface ScriptDialogProps {
  ports: ShellPorts;
  state: GameState;
  onApply(script: Script): boolean;
}

interface ScriptPreview {
  script: Script;
  travellers?: string[];
}

export function ScriptDialog({ ports, state, onApply }: ScriptDialogProps) {
  const t = ports.strings.t;
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState("custom");
  const [section, setSection] = useState<"file" | "url" | "clipboard" | "">("");
  const [url, setUrl] = useState("");
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<ScriptPreview | null>(null);
  const read = useRef<AbortController | null>(null);

  const cancelRead = () => {
    read.current?.abort();
    read.current = null;
  };

  useEffect(() => () => cancelRead(), []);

  const resetFromCurrent = () => {
    cancelRead();
    const official = state.script && SCRIPT_IDS.includes(state.script.id);
    setChoice(official ? state.script.id : "custom");
    setPreview(
      !official
        ? {
            script: { ...state.script, roles: state.script.roles.slice() },
            travellers: state.script.travellers?.slice() ?? [],
          }
        : null,
    );
    setSection("");
    setError("");
  };

  const changeOpen = (next: boolean) => {
    if (next) resetFromCurrent();
    else cancelRead();

    setOpen(next);
  };

  const loadText = (value: string, source: string) => {
    const result = parseScript(value, ports.roles.all(), source, t("scriptUntitled"));

    if (!result.ok) {
      setError(result.errorKey ? t(result.errorKey, result.errorVars) : result.error);
      setPreview(null);

      return;
    }

    setError("");
    setPreview(result);
    setChoice("custom");
    setSection(source === "url" ? "url" : source === "file" ? "file" : "clipboard");
  };

  const startRead = () => {
    cancelRead();
    const controller = new AbortController();
    read.current = controller;
    setPreview(null);
    setChoice("custom");
    setError("");

    return controller;
  };

  const loadUrl = async () => {
    const target = url.trim();
    const request = startRead();

    if (!/^https?:\/\//i.test(target)) {
      setError(t("scriptUrlInvalid"));

      return;
    }

    const timer = setTimeout(() => request.abort(), 12000);

    try {
      const response = await fetch(target, {
        signal: request.signal,
        headers: { Accept: "application/json, text/plain" },
      });

      if (!response.ok) throw new Error("HTTP " + response.status);
      const body = await response.text();

      if (!request.signal.aborted && read.current === request) loadText(body, "url");
    } catch {
      if (read.current === request) {
        setError(t(request.signal.aborted ? "scriptUrlTimeout" : "scriptUrlFailed"));
      }
    } finally {
      clearTimeout(timer);
    }
  };

  const loadFile = async (selected: File) => {
    const request = startRead();

    try {
      const body = await selected.text();

      if (!request.signal.aborted) loadText(body, "file");
    } catch {
      if (!request.signal.aborted) setError(t("scriptFileFailed"));
    }
  };

  const pasteClipboard = async () => {
    const request = startRead();

    try {
      const body = await navigator.clipboard.readText();

      if (request.signal.aborted) return;
      setText(body);
      loadText(body, "clipboard");
    } catch {
      if (!request.signal.aborted) setError(t("scriptClipboardFailed"));
    }
  };

  const applyChoice = () => {
    const factory = isScriptKey(choice) ? SCRIPT_FACTORIES[choice] : undefined;

    if (factory) {
      if (onApply(factory())) setOpen(false);

      return;
    }

    if (preview) {
      if (onApply(preview.script)) setOpen(false);

      return;
    }

    setError(t("scriptNothingSelected"));
  };

  const previewMarkup = () => {
    if (!preview || choice !== "custom") return null;
    const script = preview.script;
    const counts = bagCounts(script.roles, seatTeamOf(script));

    const teamText = [
      t("townsfolk") + " " + counts.townsfolk,
      t("outsider") + " " + counts.outsider,
      t("minion") + " " + counts.minion,
      t("demon") + " " + counts.demon,
    ].join(" · ");

    return (
      <div className="pt-setup-script-preview" data-setup-script-preview="" role="status">
        <b>{script.name}</b>
        <span>
          {script.roles.length} {ports.strings.roleCount(script.roles.length)} · {teamText}
        </span>
        {script.author ? (
          <span>
            {t("scriptAuthor")}: {script.author}
          </span>
        ) : null}
        {preview.travellers && preview.travellers.length ? (
          <span>{t("scriptTravellersIgnored")}</span>
        ) : null}
        {script.characters && Object.keys(script.characters).length ? null : (
          <ScriptSupport ports={ports} script={script} />
        )}
      </div>
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={changeOpen}
      trigger={
        <Button variant="secondary" data-setup-act="script-open">
          {t("scriptPicker")}
        </Button>
      }
      title={t("scriptPicker")}
      description={t("scriptSoonHint")}
      closeLabel={t("close")}
      footer={
        <>
          <Button onClick={() => changeOpen(false)}>{t("cancel")}</Button>
          <Button
            variant="primary"
            data-setup-act="apply-script"
            disabled={choice === "custom" && !preview}
            onClick={applyChoice}
          >
            {t("scriptApply")}
          </Button>
        </>
      }
    >
      <section className="pt-setup-script-section">
        <h3>{t("scriptOfficial")}</h3>
        <div className="pt-setup-script-choices">
          {OFFICIAL_SCRIPTS.map((entry) => (
            <label key={entry.id} className="pt-setup-script-choice">
              <input
                type="radio"
                name="pt-script-pick"
                value={entry.id}
                data-setup-script-choice={entry.id}
                checked={choice === entry.id}
                disabled={!entry.supported}
                onChange={() => {
                  cancelRead();
                  setError("");
                  setChoice(entry.id);
                }}
              />
              <span>{entry.name}</span>
              {entry.status ? (
                <small>{t(entry.status === "beta" ? "statusBeta" : "statusAlpha")}</small>
              ) : null}
              <small>
                {entry.roleCount} {ports.strings.roleCount(entry.roleCount)}
              </small>
            </label>
          ))}
        </div>
      </section>

      <details
        className="pt-setup-script-section"
        data-setup-script-section="file"
        open={section === "file"}
        onToggle={(event) => {
          if (event.currentTarget.open) setSection("file");
        }}
      >
        <summary onClick={cancelRead}>{t("scriptLoadFile")}</summary>
        <Field id="pt-script-file" label={t("scriptLoadFile")}>
          <input
            type="file"
            accept=".json,application/json"
            data-setup-script-file=""
            onChange={(event) => {
              const input = event.currentTarget;
              const selected = input.files?.[0];

              if (!selected) return;
              input.value = "";
              void loadFile(selected);
            }}
          />
        </Field>
        <p className="pt-setup-note">{t("scriptFormatHint")}</p>
      </details>

      <details
        className="pt-setup-script-section"
        data-setup-script-section="url"
        open={section === "url"}
        onToggle={(event) => {
          if (event.currentTarget.open) setSection("url");
        }}
      >
        <summary onClick={cancelRead}>{t("scriptUrl")}</summary>
        <Field id="pt-script-url" label={t("scriptUrl")}>
          <input
            type="url"
            inputMode="url"
            placeholder="https://…"
            data-setup-script-url=""
            value={url}
            onChange={(event) => {
              cancelRead();
              setUrl(event.target.value);
            }}
          />
        </Field>
        <div className="pt-setup-actions">
          <Button data-setup-act="script-url" onClick={() => void loadUrl()}>
            {t("scriptLoad")}
          </Button>
        </div>
        <p className="pt-setup-note">{t("scriptUrlHint")}</p>
      </details>

      <details
        className="pt-setup-script-section"
        data-setup-script-section="clipboard"
        open={section === "clipboard"}
        onToggle={(event) => {
          if (event.currentTarget.open) setSection("clipboard");
        }}
      >
        <summary onClick={cancelRead}>{t("scriptClipboard")}</summary>
        <div className="pt-setup-actions">
          <Button data-setup-act="script-clipboard" onClick={() => void pasteClipboard()}>
            {t("scriptPaste")}
          </Button>
          <Button
            data-setup-act="script-text"
            onClick={() => {
              cancelRead();
              loadText(text, "text");
            }}
          >
            {t("scriptParse")}
          </Button>
        </div>
        <Field id="pt-script-text" label={t("scriptClipboard")}>
          <textarea
            data-setup-script-text=""
            placeholder={t("scriptFormatHint")}
            value={text}
            onChange={(event) => {
              cancelRead();
              setText(event.target.value);
            }}
          />
        </Field>
      </details>

      <a
        className="pt-setup-link"
        href="https://script.bloodontheclocktower.com/"
        target="_blank"
        rel="noopener"
      >
        {t("scriptBotc")} ↗
      </a>

      {previewMarkup()}
      {error ? (
        <p className="pt-setup-alert" role="alert" data-setup-script-error="">
          {error}
        </p>
      ) : null}
    </Dialog>
  );
}
