// The shell's top bar: four primary sections, the active section's tabs, the
// phase and one language select. The menu controller owns `aria-expanded`.
import { useEffect, useRef } from "react";
import {
  NAV_SECTIONS,
  contextForScreen,
  preferredRoute,
  sectionLabelKey,
} from "../../navigation.ts";
import { useShellPorts } from "../../ports.ts";
import { useGame } from "../../store/use-game.ts";
import { LanguageSwitch } from "../language-switch.tsx";
import { initAppBarMenu } from "./app-bar-menu.ts";
import {
  APP_BAR,
  APP_BAR_BRAND,
  APP_BAR_CONTEXT,
  APP_BAR_CONTEXT_NAV,
  APP_BAR_MENU,
  APP_BAR_NAME,
  APP_BAR_PRIMARY_NAV,
  APP_BAR_ROW,
  APP_BAR_SUBTITLE,
  APP_BAR_TITLE,
  APP_BAR_TOGGLE,
  APP_BAR_TOOLS,
  appBarNavLink,
  appBarTabLink,
  type ArcaneScreen,
} from "./app-bar-parts.ts";

export type { ArcaneScreen };

export function ArcaneAppBar({ current }: { current: ArcaneScreen }) {
  const ports = useShellPorts();
  const state = useGame(ports.game).state;
  const t = ports.strings.t;
  const bar = useRef<HTMLElement>(null);
  const closeMenu = useRef<() => void>(() => {});
  const context = contextForScreen(current, state.phase);
  const labelKey = sectionLabelKey(current, state.phase);
  const readPref = (key: string) => ports.prefs.read(key);

  useEffect(() => {
    if (!bar.current) return;
    const controller = new AbortController();
    closeMenu.current = initAppBarMenu(bar.current, controller.signal);

    return () => {
      controller.abort();
      closeMenu.current = () => {};
    };
  }, []);

  useEffect(() => {
    closeMenu.current();
  }, [current]);

  return (
    <header className={APP_BAR} ref={bar}>
      <div className={APP_BAR_ROW}>
        <a
          className={APP_BAR_BRAND}
          href={ports.router.path("")}
          aria-label="Grimoria"
          title="Grimoria"
        >
          <img className="brand-mark" src={ports.assets.url("favicon.svg")} alt="" />
          <span className={APP_BAR_NAME}>
            <b className={APP_BAR_TITLE}>Grimoria</b>
            <small className={APP_BAR_SUBTITLE}>
              {t(labelKey)}
              {state.script ? ` · ${state.script.name}` : ""}
            </small>
          </span>
        </a>
        <button
          type="button"
          className={APP_BAR_TOGGLE}
          data-app-bar-toggle=""
          aria-controls="app-bar-menu"
          aria-label={t("navSections")}
        >
          <svg
            className="size-5"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            aria-hidden="true"
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <div id="app-bar-menu" className={APP_BAR_MENU} data-app-bar-menu="">
          <nav data-primary-nav="" aria-label={t("navSections")} className={APP_BAR_PRIMARY_NAV}>
            {NAV_SECTIONS.map((section) => {
              const active = context.section === section.id;

              return (
                <a
                  key={section.id}
                  href={ports.router.path(preferredRoute(section.id, state.phase, readPref))}
                  aria-current={active ? "page" : undefined}
                  className={appBarNavLink(active)}
                >
                  {t(section.label)}
                </a>
              );
            })}
          </nav>
        </div>
        <div className={APP_BAR_TOOLS} data-app-bar-tools="">
          <LanguageSwitch />
        </div>
      </div>
      {context.section && context.tabs.length > 0 ? (
        <div className={APP_BAR_CONTEXT} data-app-context="">
          <nav aria-label={t(labelKey)} className={APP_BAR_CONTEXT_NAV}>
            {context.tabs.map((tab) => {
              const active = context.activeTab === tab.id;

              return (
                <a
                  key={tab.id}
                  data-tab={tab.id}
                  href={ports.router.path(tab.route)}
                  aria-current={active ? "page" : undefined}
                  className={appBarTabLink(active)}
                >
                  {t(tab.label)}
                </a>
              );
            })}
          </nav>
        </div>
      ) : null}
    </header>
  );
}
