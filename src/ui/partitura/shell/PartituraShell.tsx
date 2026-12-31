import { useEffect, useState, type ReactNode } from "react";
import { LANGUAGES } from "../../i18n/languages.ts";
import type { ShellPorts } from "../../ports.ts";
import { LiveRegion } from "../components/index.ts";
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

export function PartituraShell({ ports, path, children }: PartituraShellProps) {
  const t = ports.strings.t;
  const active = partituraSectionForPath(path);
  const activeLabel = PARTITURA_NAV.find((item) => item.id === active)?.labelKey;
  const liveMessage = activeLabel ? t(activeLabel) : t("partitura.liveReady");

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
          <LanguageSelect ports={ports} />
        </div>
      </header>
      <main id="partitura-main" tabIndex={-1} className="pt-main">
        {children}
      </main>
      <LiveRegion message={liveMessage} />
    </div>
  );
}
