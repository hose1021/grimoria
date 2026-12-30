// The top bar for the string-composed screens. It shares the navigation model,
// menu controller and class strings with the React bar; the legacy translator
// injects the native language select into the tools strip.
import type { Phase } from "../../../core/model/types.ts";
import { esc } from "../../dom.ts";
import { t } from "../../i18n/strings.ts";
import {
  NAV_SECTIONS,
  contextForScreen,
  preferredRoute,
  sectionLabelKey,
} from "../../navigation.ts";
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
} from "./app-bar-parts.ts";

const BURGER =
  '<svg class="size-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" ' +
  'stroke-width="1.8" stroke-linecap="round" aria-hidden="true">' +
  '<path d="M4 7h16M4 12h16M4 17h16"/></svg>';

export function appBarMarkup({
  active,
  scriptName = "",
  gamePhase,
  href,
  brandUrl,
  readPref,
}: {
  active: string;
  scriptName?: string;
  gamePhase: Phase;
  href: (name: string) => string;
  brandUrl: string;
  readPref: (key: string) => string | null;
}): string {
  const context = contextForScreen(active, gamePhase);
  const labelKey = sectionLabelKey(active, gamePhase);

  const sections = NAV_SECTIONS.map((section) => {
    const isActive = context.section === section.id;

    return `<a class="${appBarNavLink(isActive)}" href="${esc(
      href(preferredRoute(section.id, gamePhase, readPref)),
    )}"${isActive ? ' aria-current="page"' : ""}>${esc(t(section.label))}</a>`;
  }).join("");

  const tabs =
    context.section && context.tabs.length
      ? `<div class="${APP_BAR_CONTEXT}" data-app-context>
      <nav aria-label="${esc(t(labelKey))}" class="${APP_BAR_CONTEXT_NAV}">${context.tabs
        .map((tab) => {
          const isActive = context.activeTab === tab.id;

          return `<a class="${appBarTabLink(isActive)}" data-tab="${esc(
            tab.id,
          )}" href="${esc(href(tab.route))}"${
            isActive ? ' aria-current="page"' : ""
          }>${esc(t(tab.label))}</a>`;
        })
        .join("")}</nav>
    </div>`
      : "";

  return `<header class="${APP_BAR}">
    <div class="${APP_BAR_ROW}">
      <a class="${APP_BAR_BRAND}" href="${esc(href(""))}" aria-label="Grimoria" title="Grimoria">
        <img class="brand-mark" src="${esc(brandUrl)}" alt="">
        <span class="${APP_BAR_NAME}">
          <b class="${APP_BAR_TITLE}">Grimoria</b>
          <small class="${APP_BAR_SUBTITLE}">${esc(t(labelKey))}${
            scriptName ? ` · ${esc(scriptName)}` : ""
          }</small>
        </span>
      </a>
      <button type="button" class="${APP_BAR_TOGGLE}" data-app-bar-toggle aria-expanded="false" aria-controls="app-bar-menu" aria-label="${esc(
        t("navSections"),
      )}">${BURGER}</button>
      <div id="app-bar-menu" class="${APP_BAR_MENU}" data-app-bar-menu>
        <nav data-primary-nav aria-label="${esc(t("navSections"))}" class="${APP_BAR_PRIMARY_NAV}">${sections}</nav>
      </div>
      <div class="${APP_BAR_TOOLS}" data-app-bar-tools></div>
    </div>
    ${tabs}
  </header>`;
}
