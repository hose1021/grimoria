// Shared data and class strings for the two app bars: the React one and the
// markup one the two string-composed screens use. The primary row holds the
// brand, four sections and the tools; the context row holds the active
// section's tabs.
import type { NavScreen } from "../../navigation.ts";
import { cx } from "./classes.ts";

export type ArcaneScreen = NavScreen;

export const APP_BAR = "sticky top-0 z-40 border-b border-edge bg-crypt";

export const APP_BAR_ROW =
  "flex min-h-14 items-center gap-2 px-3 min-[720px]:gap-4 min-[720px]:px-4";

export const APP_BAR_BRAND =
  "setup-brand flex min-h-11 min-w-0 flex-1 items-center gap-1.5 no-underline min-[720px]:flex-none min-[720px]:gap-2.5";

export const APP_BAR_NAME = "hidden min-w-0 min-[360px]:grid";

export const APP_BAR_TITLE =
  "text-[13px] leading-none font-semibold tracking-[-0.01em] text-text min-[720px]:text-[16px]";

export const APP_BAR_SUBTITLE = "label-mono mt-1 truncate text-[9.5px] text-muted";

export const APP_BAR_TOGGLE =
  "inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-sm border border-edge-2 bg-crypt-2 text-text min-[720px]:hidden";

export const APP_BAR_MENU =
  "absolute top-full right-0 left-0 z-50 max-h-[calc(100dvh-3.5rem)] overflow-y-auto border-b border-edge-2 bg-crypt-2 p-3 shadow-lg max-[719px]:hidden max-[719px]:data-[open]:flex max-[719px]:flex-col min-[720px]:static min-[720px]:ml-auto min-[720px]:flex min-[720px]:min-w-0 min-[720px]:shrink-0 min-[720px]:items-center min-[720px]:overflow-visible min-[720px]:border-0 min-[720px]:bg-transparent min-[720px]:p-0 min-[720px]:shadow-none";

export const APP_BAR_PRIMARY_NAV =
  "flex min-w-0 flex-col gap-1 min-[720px]:flex-row min-[720px]:items-center min-[720px]:gap-0.5";

export const APP_BAR_TOOLS =
  "flex shrink-0 items-center gap-1.5 min-[720px]:gap-3 min-[720px]:border-l min-[720px]:border-edge min-[720px]:pl-3";

export const APP_BAR_CONTEXT = "border-t border-edge bg-crypt";

export const APP_BAR_CONTEXT_NAV =
  "flex min-h-11 items-center gap-0.5 overflow-x-auto px-2 min-[720px]:px-3";

/** The look of one primary section link: a row in the panel, a tab inline. */
export function appBarNavLink(active: boolean): string {
  return cx(
    "inline-flex min-h-11 items-center whitespace-nowrap border-x-0 border-t-0 border-b-2 px-2.5 text-[13px] font-medium",
    active
      ? "border-amber text-text max-[719px]:bg-selected"
      : "border-transparent text-muted hover:border-edge-2 hover:text-text",
    "max-[719px]:w-full max-[719px]:border-0 max-[719px]:px-3",
  );
}

/** The look of one contextual tab in the second row. */
export function appBarTabLink(active: boolean): string {
  return cx(
    "inline-flex min-h-11 shrink-0 items-center whitespace-nowrap border-x-0 border-t-0 border-b-2 px-2.5 text-[12.5px] font-medium",
    active
      ? "border-amber text-accent-text"
      : "border-transparent text-muted hover:border-edge-2 hover:text-text",
  );
}
