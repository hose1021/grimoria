import { useEffect, useRef, useState, type ReactNode } from "react";
import type { GameState } from "../../../core/model/types.ts";
import { progressProjection } from "../../../application/read-models/table.ts";
import { LANGUAGES } from "../../i18n/languages.ts";
import type { HistoryOutcome, ShellPorts } from "../../ports.ts";
import { commandRejectionText } from "../../screens/setup-messages.ts";
import { copyBackup } from "../../screens/table/copy-backup.ts";
import { useGame } from "../../store/use-game.ts";
import { Button, Dialog, LiveRegion } from "../components/index.ts";
import { DebugMenu } from "../debug/DebugMenu.tsx";
import { debugQueryFlag, readDebugPreference, writeDebugPreference } from "../debug/debug-model.ts";
import {
  PARTITURA_THEME_OPTIONS,
  applyPartituraTheme,
  parsePartituraTheme,
  readPartituraTheme,
  resolvePartituraTheme,
  writePartituraTheme,
  type PartituraThemePreference,
} from "../theme.ts";
import { partituraNavFor, partituraSectionForPath } from "./nav.ts";
import { UiVariantSwitch } from "./UiVariantSwitch.tsx";

function LanguageSelect({ ports }: { ports: ShellPorts }) {
  const current = ports.locale.current();
  const [value, setValue] = useState(current);

  useEffect(() => {
    setValue(current);
  }, [current]);

  return (
    <select
      className="pt-lang"
      aria-label={ports.strings.t("language")}
      value={value}
      onChange={(event) => {
        const requested = event.target.value;
        setValue(requested);
        void (async () => {
          try {
            await ports.locale.change(requested);
          } catch {
            // Keep the active locale when the catalog cannot load.
          }

          setValue(ports.locale.current());
        })();
      }}
    >
      {LANGUAGES.map((language) => (
        <option key={language.code} value={language.code}>
          {language.label}
        </option>
      ))}
    </select>
  );
}

function statusFor(
  t: (key: string, vars?: Record<string, string | number>) => string,
  state: GameState,
) {
  switch (state.phase) {
    case "setup":
      return { phase: "setup", text: t("partitura.statusSetup") };

    case "deal":
      return { phase: "setup", text: t("partitura.statusDeal") };

    case "seat":
      return { phase: "setup", text: t("partitura.statusSeat") };

    case "night": {
      const progress = progressProjection(state);
      const step = progress.total ? Math.min(progress.done + 1, progress.total) : 0;

      return {
        phase: "night",
        text:
          progress.total && progress.done < progress.total
            ? t("partitura.statusNight", {
                night: state.night.number,
                step,
                total: progress.total,
              })
            : t("partitura.statusNightDone", { night: state.night.number }),
      };
    }

    case "day": {
      const stage = state.day.ended
        ? "execution"
        : state.day.execution
          ? "execution"
          : state.day.activeNominationId
            ? "votes"
            : "nomination";

      return {
        phase: "day",
        text: t("partitura.statusDay", { day: state.day.number, stage: t(stage) }),
      };
    }

    case "over":
      return { phase: "over", text: t("partitura.statusOver") };
  }
}

function historyNoticeFor(t: (key: string) => string, outcome: HistoryOutcome): string {
  if (outcome.ok) return "";

  switch (outcome.errorCode) {
    case "nothing-to-undo":
      return t("partitura.undoEmpty");
    case "nothing-to-redo":
      return t("partitura.redoEmpty");
    case "journal-dependency":
      return t("partitura.undoBlocked");
    default:
      return outcome.error || t("storageError");
  }
}

export interface PartituraShellProps {
  ports: ShellPorts;
  path: string;
  children: ReactNode;
}

const THEME_LABEL_KEYS: Record<PartituraThemePreference, string> = {
  system: "partitura.themeSystem",
  light: "partitura.themeLight",
  dark: "partitura.themeDark",
};

export function PartituraShell({ ports, path, children }: PartituraShellProps) {
  const { t } = ports.strings;
  const { state } = useGame(ports.game);
  const navItems = partituraNavFor(state.phase);
  const active = partituraSectionForPath(path);
  const activeLabel = navItems.find((item) => item.id === active)?.labelKey;
  const status = statusFor(t, state);

  const [historyNote, setHistoryNote] = useState("");
  const [partyOpen, setPartyOpen] = useState(false);
  const [exportText, setExportText] = useState("");
  const [importText, setImportText] = useState("");
  const [partyError, setPartyError] = useState("");
  const [copyState, setCopyState] = useState<"copied" | "manual" | null>(null);
  const exportField = useRef<HTMLTextAreaElement>(null);

  const [theme, setTheme] = useState<PartituraThemePreference>(() =>
    readPartituraTheme(ports.prefs),
  );
  const [systemDark, setSystemDark] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-color-scheme: dark)").matches,
  );
  const [debugEnabled, setDebugEnabled] = useState(() => {
    const search = typeof window !== "undefined" ? (window.location?.search ?? "") : "";

    return readDebugPreference(ports.prefs) || debugQueryFlag(path + search) === true;
  });

  const canUndo = ports.history.canUndo();
  const canRedo = ports.history.canRedo();
  const blocked = ports.history.undoBlockedReason();

  const undoTitle = canUndo
    ? t("partitura.undoTitle")
    : blocked === "journal-dependency"
      ? t("partitura.undoBlocked")
      : t("partitura.undoEmpty");

  const redoTitle = canRedo ? t("partitura.redoTitle") : t("partitura.redoEmpty");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const flag = debugQueryFlag(path + (window.location?.search ?? ""));

    if (flag === null) return;
    writeDebugPreference(ports.prefs, flag);
    setDebugEnabled(flag);
  }, [path, ports.prefs]);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);

    update();
    media.addEventListener("change", update);

    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (typeof document === "undefined" || !document.documentElement) return;
    applyPartituraTheme(document.documentElement, resolvePartituraTheme(theme, systemDark));
  }, [theme, systemDark]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.shiftKey || event.altKey || event.metaKey) return;

      if (event.key.toLowerCase() !== "d") return;
      event.preventDefault();
      setDebugEnabled((current) => {
        const next = !current;

        writeDebugPreference(ports.prefs, next);

        return next;
      });
    };

    window.addEventListener("keydown", onKeyDown);

    return () => window.removeEventListener("keydown", onKeyDown);
  }, [ports.prefs]);

  const changeTheme = (value: string) => {
    const next = parsePartituraTheme(value);

    writePartituraTheme(ports.prefs, next);
    setTheme(next);
  };

  const disableDebug = () => {
    writeDebugPreference(ports.prefs, false);
    setDebugEnabled(false);
  };

  const runHistory = (kind: "undo" | "redo") => {
    const outcome = kind === "undo" ? ports.history.undo() : ports.history.redo();

    setHistoryNote(historyNoticeFor(t, outcome));
  };

  const liveMessage = historyNote || (activeLabel ? t(activeLabel) : t("partitura.liveReady"));

  const changeParty = (open: boolean) => {
    setPartyOpen(open);

    if (!open) {
      setPartyError("");
      setCopyState(null);
    }
  };

  const exportGame = () => {
    setPartyError("");
    setCopyState(null);
    setExportText(ports.game.exportGame(ports.notes.read()));
  };

  const downloadExport = () => {
    if (!exportText) return;
    const anchor = document.createElement("a");
    anchor.href = URL.createObjectURL(new Blob([exportText], { type: "application/json" }));
    anchor.download = "grimoria-game.json";
    anchor.click();
    URL.revokeObjectURL(anchor.href);
  };

  const copyExport = async () => {
    if (exportField.current) setCopyState(await copyBackup(exportField.current));
  };

  const applyImport = () => {
    const result = ports.commands.dispatch({ type: "importGame", payload: { text: importText } });

    if (result.status !== "allowed") {
      setPartyError(commandRejectionText(result) || t("importError"));

      return;
    }

    setPartyError("");
    setImportText("");
    setPartyOpen(false);
    ports.router.go("/table");
  };

  const startNewGame = () => {
    if (!window.confirm(t("partitura.resetConfirm"))) return;
    const result = ports.commands.dispatch({ type: "newGame", payload: { count: 8 } });

    if (result.status !== "allowed") {
      setPartyError(commandRejectionText(result) || t("illegal"));

      return;
    }

    setPartyError("");
    setPartyOpen(false);
    ports.router.go("/bag");
  };

  const navLinks = navItems.map((item, index) => {
    const current = item.id === active;

    return (
      <a
        key={item.id}
        className="pt-nav-link"
        data-partitura-nav={item.id}
        href={ports.router.path(item.route)}
        aria-current={current ? "page" : undefined}
      >
        <span className="pt-nav-num">{String(index + 1).padStart(2, "0")}</span>
        <span className="pt-nav-label">{t(item.labelKey)}</span>
      </a>
    );
  });

  return (
    <div data-ui="partitura" className="pt-root" data-partitura-shell="">
      <a className="pt-skip-link" href="#partitura-main">
        {t("partitura.skipToMain")}
      </a>
      <div className="pt-shell">
        <aside className="pt-rail" data-partitura-rail="">
          <div className="pt-rail-brand">
            <div className="pt-rail-brand-row">
              <a
                className="pt-brand"
                href={ports.router.path("")}
                aria-label={t("partitura.brand")}
                title={t("partitura.brand")}
              >
                <span className="pt-brand-mark" aria-hidden="true" />
                <span className="pt-brand-name">{t("partitura.brand")}</span>
              </a>
            </div>
            <span className="pt-brand-sub">{t("partitura.brandSub")}</span>
          </div>
          <nav className="pt-rail-nav" aria-label={t("partitura.navLabel")}>
            {navLinks}
          </nav>
          <p className="pt-rail-foot">{t("partitura.railFoot")}</p>
        </aside>
        <header className="pt-topbar">
          <a
            className="pt-brand-mobile"
            href={ports.router.path("")}
            aria-label={t("partitura.brand")}
            title={t("partitura.brand")}
          >
            <span className="pt-brand-mark" aria-hidden="true" />
            <span className="pt-brand-name">{t("partitura.brand")}</span>
          </a>
          <div
            className="pt-status-chip"
            data-partitura-status={status.phase}
            title={t("partitura.statusTitle")}
          >
            <span className="pt-status-dot" data-phase={status.phase} aria-hidden="true" />
            <span className="pt-status-text">{status.text}</span>
          </div>
          <div className="pt-topbar-tools">
            <select
              className="pt-theme-select"
              aria-label={t("partitura.themeLabel")}
              data-partitura-theme-select=""
              value={theme}
              onChange={(event) => changeTheme(event.target.value)}
            >
              {PARTITURA_THEME_OPTIONS.map((option) => (
                <option key={option} value={option}>
                  {t(THEME_LABEL_KEYS[option])}
                </option>
              ))}
            </select>
            <LanguageSelect ports={ports} />
            <button
              className="pt-icon-btn"
              type="button"
              data-partitura-act="undo"
              aria-label={undoTitle}
              title={undoTitle}
              disabled={!canUndo}
              onClick={() => runHistory("undo")}
            >
              ↶
            </button>
            <button
              className="pt-icon-btn"
              type="button"
              data-partitura-act="redo"
              aria-label={redoTitle}
              title={redoTitle}
              disabled={!canRedo}
              onClick={() => runHistory("redo")}
            >
              ↷
            </button>
            <Dialog
              open={partyOpen}
              onOpenChange={changeParty}
              trigger={
                <button
                  className="pt-menu-btn"
                  type="button"
                  data-partitura-act="party"
                  aria-label={t("partitura.partyMenu")}
                  title={t("partitura.partyMenu")}
                >
                  <span className="pt-menu-btn__mini" aria-hidden="true">
                    ⋯
                  </span>
                  <span className="pt-menu-btn__full">{t("partitura.party")}</span>
                </button>
              }
              title={t("partitura.party")}
              description={t("partitura.partyDescription")}
              closeLabel={t("close")}
            >
              <div className="pt-party" data-partitura-party="">
                <dl className="pt-party__state">
                  <div>
                    <dt>{t("script")}</dt>
                    <dd>{state.script ? state.script.name : t("scriptCustom")}</dd>
                  </div>
                  <div>
                    <dt>{t("setup")}</dt>
                    <dd>{status.text}</dd>
                  </div>
                  <div>
                    <dt>{t("players")}</dt>
                    <dd>{state.order.length}</dd>
                  </div>
                </dl>
                {partyError ? (
                  <p className="pt-setup-alert" role="alert" data-partitura-party-error="">
                    {partyError}
                  </p>
                ) : null}
                <section className="pt-party__section" aria-labelledby="pt-party-export">
                  <h3 id="pt-party-export" className="pt-party__title">
                    {t("export")}
                  </h3>
                  <div className="pt-setup-actions">
                    <Button variant="secondary" data-partitura-act="export" onClick={exportGame}>
                      {t("export")}
                    </Button>
                    {exportText ? (
                      <>
                        <Button
                          variant="secondary"
                          data-partitura-act="export-download"
                          onClick={downloadExport}
                        >
                          {t("save")}
                        </Button>
                        <Button
                          variant="ghost"
                          data-partitura-act="export-copy"
                          onClick={() => void copyExport()}
                        >
                          {t("ui.copy")}
                        </Button>
                      </>
                    ) : null}
                  </div>
                  {exportText ? (
                    <textarea
                      ref={exportField}
                      className="pt-field__control pt-party__text"
                      data-partitura-party-export=""
                      readOnly
                      aria-label={t("export")}
                      value={exportText}
                    />
                  ) : null}
                  {copyState ? (
                    <p className="pt-notes__status" role="status">
                      {copyState === "copied" ? t("ui.backupCopied") : t("ui.copyBackupManually")}
                    </p>
                  ) : null}
                </section>
                <section className="pt-party__section" aria-labelledby="pt-party-import">
                  <h3 id="pt-party-import" className="pt-party__title">
                    {t("import")}
                  </h3>
                  <textarea
                    className="pt-field__control pt-party__text"
                    data-partitura-party-import=""
                    aria-label={t("importLabel")}
                    placeholder={t("importLabel")}
                    value={importText}
                    onChange={(event) => {
                      setPartyError("");
                      setImportText(event.target.value);
                    }}
                  />
                  <div className="pt-setup-actions">
                    <Button
                      variant="primary"
                      data-partitura-act="import-apply"
                      disabled={!importText.trim()}
                      onClick={applyImport}
                    >
                      {t("apply")}
                    </Button>
                  </div>
                </section>
                <section className="pt-party__section" aria-label={t("partitura.switchUiLabel")}>
                  <UiVariantSwitch ports={ports} />
                </section>
                <section className="pt-party__section" aria-labelledby="pt-party-new">
                  <h3 id="pt-party-new" className="pt-party__title">
                    {t("newGame")}
                  </h3>
                  <p className="pt-setup-note">{t("partitura.resetConfirm")}</p>
                  <div className="pt-setup-actions">
                    <Button
                      variant="secondary"
                      data-partitura-act="new-game"
                      onClick={startNewGame}
                    >
                      {t("newGame")}
                    </Button>
                    <a className="pt-btn pt-btn--ghost" href={ports.router.path("help")}>
                      {t("help")}
                    </a>
                  </div>
                </section>
              </div>
            </Dialog>
            {debugEnabled ? <DebugMenu ports={ports} onDisable={disableDebug} /> : null}
          </div>
        </header>
        <main id="partitura-main" tabIndex={-1} className="pt-main">
          {children}
        </main>
        <nav className="pt-dock" aria-label={t("partitura.navLabel")} data-partitura-dock="">
          {navLinks}
        </nav>
      </div>
      <LiveRegion message={liveMessage} />
    </div>
  );
}
