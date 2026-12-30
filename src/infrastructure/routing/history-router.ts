// Path routing for static hosting. The root is injected by the entry point from
// the configured base, never derived from this module's URL.
import { normalizeBasePath } from "../../../scripts/base-path.ts";
import { isString } from "../../core/model/external.ts";

const DEFAULT = "/";

let ROOT = "/";

type RouteHandler = (route: string) => void;

let onRoute: RouteHandler | null = null;
let heldRoute: string | null = null;
let lastRoute: string | null = null;
const HANDOFF_GUARD_KEY = "pg.handoff.active";

// A table card is an in-place phone handoff rather than the /player route.
// Persist only a boolean in this tab, never the card, role, or saved game.
const TABLE_HANDOFF_KEY = "pg.table-handoff.active";
let tableHeld = false;
const tableInterruptListeners = new Set<() => void>();

export function tableHandoffActive(): boolean {
  try {
    tableHeld = window.sessionStorage.getItem(TABLE_HANDOFF_KEY) === "1";
  } catch {
    // A card which already opened remains covered if storage becomes unavailable.
  }

  return tableHeld;
}

export function beginTableHandoff(): boolean {
  if (current() !== "/table") return false;

  // Without a durable tab marker a reload cannot be made safe. Keep the host
  // surface and let the Storyteller communicate the information orally instead.
  try {
    window.sessionStorage.setItem(TABLE_HANDOFF_KEY, "1");

    if (window.sessionStorage.getItem(TABLE_HANDOFF_KEY) !== "1") return false;
    tableHeld = true;
  } catch {
    return false;
  }

  // Restore the guarded route even if Back skips over this buffer.
  try {
    window.history.pushState(null, "", path("/table"));
  } catch {
    // The tab marker still guards reloads and any history change that occurs.
  }

  return true;
}

export function returnTableHandoff(): boolean {
  try {
    window.sessionStorage.removeItem(TABLE_HANDOFF_KEY);

    if (window.sessionStorage.getItem(TABLE_HANDOFF_KEY) !== null) return false;
    tableHeld = false;

    return true;
  } catch {
    return false;
  }
}

export function onTableHandoffInterrupt(listener: () => void): () => void {
  tableInterruptListeners.add(listener);

  return () => tableInterruptListeners.delete(listener);
}

function restoreTableHandoff(): void {
  if (current() !== "/table") window.history.replaceState(null, "", path("/table"));

  for (const listener of tableInterruptListeners) listener();
}

function hasHandoffGuard(): boolean {
  try {
    return window.sessionStorage.getItem(HANDOFF_GUARD_KEY) === "1";
  } catch {
    return false;
  }
}

function writeHandoffGuard(active: boolean): void {
  try {
    if (active) window.sessionStorage.setItem(HANDOFF_GUARD_KEY, "1");
    else window.sessionStorage.removeItem(HANDOFF_GUARD_KEY);
  } catch {
    // Same-document history is still guarded if session storage is unavailable.
  }
}

function dispatch(): void {
  if (tableHandoffActive()) restoreTableHandoff();
  const next = current();

  // A real in-app link uses go(), not popstate. Buffer the handoff before
  // rendering it, regardless of how it was entered.
  if (next === heldRoute && lastRoute !== next) {
    window.history.pushState(null, "", path(next));
  }

  lastRoute = next;

  if (heldRoute) writeHandoffGuard(next === heldRoute);

  if (onRoute) onRoute(next);
}

function onPopState(event: Event): void {
  if (tableHandoffActive()) {
    window.history.pushState(null, "", path("/table"));
    dispatch();

    return;
  }

  const next = current();

  // Browser history is not the Storyteller's confirmed Return action.
  // Restore the guarded URL before notifying any screen subscribers, even
  // if the browser skips over the buffer entry.
  if (heldRoute && (next === heldRoute || (event.isTrusted && lastRoute === heldRoute))) {
    window.history.pushState(null, "", path(heldRoute));
    lastRoute = heldRoute;
  }

  dispatch();
}

export function current(): string {
  const name = window.location.pathname.startsWith(ROOT)
    ? window.location.pathname.slice(ROOT.length)
    : window.location.pathname;

  const route = "/" + name.replace(/^\/+|\/+$/g, "");

  return route === "/" ? DEFAULT : route;
}

export function path(name?: string): string {
  return ROOT + String(name || "").replace(/^\/+/, "");
}

export function go(name?: string): void {
  // The only way to leave an active private table handoff is its explicit
  // Storyteller confirmation. Links and browser history cannot clear it.
  if (tableHandoffActive()) {
    dispatch();

    return;
  }

  const route = "/" + String(name || "").replace(/^\/+/, "");
  const next = route === "/" ? DEFAULT : route;

  if (current() === next) {
    dispatch();

    return;
  }

  window.history.pushState(null, "", path(next));
  dispatch();
}

// Keeps one buffer entry so Back on a guarded route lands on it again.
export function hold(name: string): void {
  const route = "/" + String(name || "").replace(/^\/+/, "");
  const next = route === "/" ? DEFAULT : route;

  if (heldRoute === next) return;
  heldRoute = next;

  // A browser history jump can reload an earlier document and discard all
  // in-memory router state. Carry only the active handoff flag in this tab
  // until an explicit app navigation leaves it. Restore before host rendering.
  if (hasHandoffGuard() && current() !== next) {
    window.history.replaceState(null, "", path(next));
  }

  if (current() === next) {
    window.history.pushState(null, "", path(next));
    lastRoute = next;
    writeHandoffGuard(true);
  }
}

export function restorePath(value: string): string | null {
  if (!isString(value) || !value.startsWith(ROOT)) return null;
  let url;

  try {
    url = new URL(value, window.location.origin);
  } catch {
    return null;
  }

  if (url.origin !== window.location.origin) return null;

  if (!url.pathname.startsWith(ROOT)) return null;

  if (url.pathname.includes("..") || url.pathname.includes("\\") || url.pathname.includes("//"))
    return null;

  const pathname =
    url.pathname !== ROOT && url.pathname.endsWith("/")
      ? url.pathname.replace(/\/+$/, "")
      : url.pathname;

  return pathname + url.search + url.hash;
}

export function start({
  root,
  handler,
  guard,
}: {
  root?: string;
  handler: RouteHandler;
  guard?: string;
}): void {
  ROOT = normalizeBasePath(root);
  onRoute = handler;
  lastRoute = null;
  heldRoute = null;
  tableHeld = false;
  let legacyRedirect: string | null = null;

  try {
    // Pages fallbacks from earlier releases handed off through session storage.
    legacyRedirect = sessionStorage.getItem("pg.redirect");

    if (legacyRedirect) sessionStorage.removeItem("pg.redirect");
  } catch {
    /* private mode */
  }

  if (window.location.hash.startsWith("#/")) {
    const restored = restorePath(path(window.location.hash.slice(1)));
    window.history.replaceState(null, "", restored ?? ROOT);
  } else if (legacyRedirect && window.location.pathname === ROOT) {
    const restored = restorePath(legacyRedirect);

    if (restored) window.history.replaceState(null, "", restored);
  }

  if (guard) hold(guard);
  window.addEventListener("popstate", onPopState);
  document.addEventListener(
    "click",
    (event) => {
      if (
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey
      )
        return;

      if (!(event.target instanceof Element)) return;
      const link = event.target.closest<HTMLAnchorElement>("a[href]");

      if (!link || (link.target && link.target !== "_self") || link.hasAttribute("download"))
        return;
      const url = new URL(link.href, window.location.href);

      if (url.origin !== window.location.origin || !url.pathname.startsWith(ROOT)) return;

      if (url.hash) return;
      event.preventDefault();
      go(url.pathname.slice(ROOT.length - 1) + url.search);
    },
    true,
  );
  dispatch();
}
