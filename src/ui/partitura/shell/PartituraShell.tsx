import { useEffect, useState, type ReactNode } from "react";
import { LANGUAGES } from "../../i18n/languages.ts";
import type { ShellPorts } from "../../ports.ts";
import { LiveRegion } from "../components/index.ts";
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
import { PARTITURA_NAV, partituraSectionForPath } from "./nav.ts";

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
  const t = ports.strings.t;
  const active = partituraSectionForPath(path);
  const activeLabel = PARTITURA_NAV.find((item) => item.id === active)?.labelKey;
  const liveMessage = activeLabel ? t(activeLabel) : t("partitura.liveReady");

  const [theme, setTheme] = useState<PartituraThemePreference>(() =>
    readPartituraTheme(ports.prefs),
  );

  const [systemDark, setSystemDark] = useState(
    () => window.matchMedia("(prefers-color-scheme: dark)").matches,
  );

  const [debugEnabled, setDebugEnabled] = useState(
    () =>
      readDebugPreference(ports.prefs) || debugQueryFlag(path + window.location.search) === true,
  );

  useEffect(() => {
    const flag = debugQueryFlag(path + window.location.search);

    if (flag === null) return;
    writeDebugPreference(ports.prefs, flag);
    setDebugEnabled(flag);
  }, [path, ports.prefs]);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setSystemDark(media.matches);

    update();
    media.addEventListener("change", update);

    return () => media.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    applyPartituraTheme(document.documentElement, resolvePartituraTheme(theme, systemDark));
  }, [theme, systemDark]);

  useEffect(() => {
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

  return (
    <div data-ui="partitura" className="pt-root" data-partitura-shell="">
      <a className="pt-skip-link" href="#partitura-main">
        {t("partitura.skipToMain")}
      </a>
      <header className="pt-topbar">
        <a className="pt-brand" href={ports.router.path("")} aria-label="Grimoria" title="Grimoria">
          <img className="pt-brand-mark" src={ports.assets.url("favicon.svg")} alt="" />
          <span className="pt-brand-name">Grimoria</span>
        </a>
        <nav className="pt-nav" aria-label={t("partitura.navLabel")}>
          {PARTITURA_NAV.map((item, index) => {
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
                {t(item.labelKey)}
              </a>
            );
          })}
        </nav>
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
          {debugEnabled ? <DebugMenu ports={ports} onDisable={disableDebug} /> : null}
        </div>
      </header>
      <main id="partitura-main" tabIndex={-1} className="pt-main">
        {children}
      </main>
      <LiveRegion message={liveMessage} />
    </div>
  );
}
