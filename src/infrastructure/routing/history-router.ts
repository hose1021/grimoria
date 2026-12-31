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
let lastHostRoute: string = "/";
let handoffGuard = false;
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

function writeHandoffGuard(active: boolean): boolean {
  try {
    if (active) {
      window.sessionStorage.setItem(HANDOFF_GUARD_KEY, "1");

      return window.sessionStorage.getItem(HANDOFF_GUARD_KEY) === "1";
    }

    window.sessionStorage.removeItem(HANDOFF_GUARD_KEY);

    return window.sessionStorage.getItem(HANDOFF_GUARD_KEY) === null;
  } catch {
    return false;
  }
}

function ensureHandoffGuard(): boolean {
  if (handoffGuard || hasHandoffGuard()) {
    handoffGuard = true;

    return true;
  }

  handoffGuard = writeHandoffGuard(true);

  return handoffGuard;
}

function dispatch(): void {
  if (tableHandoffActive()) restoreTableHandoff();
  const next = current();

  // A real in-app link uses go(), not popstate. Buffer the handoff before
  // rendering it, regardless of how it was entered.
  if (next === heldRoute && lastRoute !== next) {
    window.history.pushState(null, "", path(next));
  }

  if (heldRoute && next === heldRoute && !ensureHandoffGuard()) {
    // Fail closed: a private handoff does not open without its tab-scoped
    // reload guard, so restore the last host route instead.
    const fallback = lastHostRoute !== heldRoute ? lastHostRoute : DEFAULT;

    try {
      window.history.replaceState(null, "", path(fallback));
    } catch {
      // The URL stays on the unguarded path, but the host screen is the one rendered.
    }

    lastRoute = fallback;
    lastHostRoute = fallback;

    if (onRoute) onRoute(fallback);

    return;
  }

  lastRoute = next;

  if (heldRoute && next !== heldRoute && handoffGuard) {
    writeHandoffGuard(false);
    handoffGuard = false;
  }

  if (next !== heldRoute) lastHostRoute = next;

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

  // A guarded route opens only after its reload guard is durably written.
  if (heldRoute === next && !ensureHandoffGuard()) return;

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
  handoffGuard = hasHandoffGuard();

  // A browser history jump can reload an earlier document and discard all
  // in-memory router state. Carry only the active handoff flag in this tab
  // until an explicit app navigation leaves it. Restore before host rendering.
  if (handoffGuard && current() !== next) {
    window.history.replaceState(null, "", path(next));
  }

  if (current() === next) {
    window.history.pushState(null, "", path(next));
    lastRoute = next;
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
  lastHostRoute = DEFAULT;
  handoffGuard = false;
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
