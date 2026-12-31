// Two-level navigation: four primary sections, with contextual tabs that
// depend on the game phase. Routes stay the single source of truth. The last
// valid tab per section is stored in preferences so primary links resume it.
import type { Phase } from "../core/model/types.ts";
import { parseReferenceRoute } from "./reference-route.ts";
import { parseSheetRoute } from "./sheet-route.ts";

export type NavSectionId = "home" | "play" | "setup" | "library";

export type NavTabId =
  | "table"
  | "intel"
  | "player"
  | "bag"
  | "seat"
  | "secrets"
  | "sheet"
  | "reference"
  | "help";

export type NavScreen = "home" | NavTabId | "notes" | "changelog" | "demo" | "prototypes";

export interface NavSection {
  id: NavSectionId;
  label: string;
  defaultTab: NavTabId | null;
}

export interface NavTab {
  id: NavTabId;
  route: string;
  label: string;
}

export interface NavContext {
  section: NavSectionId | null;
  tabs: readonly NavTab[];
  activeTab: NavTabId | null;
}

export const NAV_SECTIONS: readonly NavSection[] = [
  { id: "home", label: "navHome", defaultTab: null },
  { id: "play", label: "navGroupPlay", defaultTab: "table" },
  { id: "setup", label: "navGroupSetup", defaultTab: "bag" },
  { id: "library", label: "navGroupLibrary", defaultTab: "sheet" },
];

export const NAV_TAB_KEYS = {
  play: "pg.nav.play",
  setup: "pg.nav.setup",
  library: "pg.nav.library",
} as const;

const TABS: Record<NavTabId, NavTab> = {
  table: { id: "table", route: "table", label: "table" },
  intel: { id: "intel", route: "intel", label: "intelNav" },
  player: { id: "player", route: "player", label: "navPlayer" },
  bag: { id: "bag", route: "bag", label: "ui.setupRoles" },
  seat: { id: "seat", route: "seat", label: "seats" },
  secrets: { id: "secrets", route: "secrets", label: "secrets" },
  sheet: { id: "sheet", route: "sheet", label: "roleSheet" },
  reference: { id: "reference", route: "reference", label: "referenceNav" },
  help: { id: "help", route: "help", label: "help" },
};

const NAMES_TAB: NavTab = { id: "player", route: "player", label: "ui.setupNames" };

export function isSetupPhase(phase: Phase): boolean {
  return phase === "setup" || phase === "deal" || phase === "seat";
}

export function isActivePhase(phase: Phase): boolean {
  return phase === "night" || phase === "day" || phase === "over";
}

export function tabsFor(section: NavSectionId, phase: Phase): readonly NavTab[] {
  if (section === "play") {
    return isActivePhase(phase) ? [TABS.table, TABS.intel, TABS.player] : [TABS.table, TABS.intel];
  }

  if (section === "setup") {
    return isSetupPhase(phase)
      ? [TABS.bag, NAMES_TAB, TABS.seat, TABS.secrets]
      : [TABS.bag, TABS.seat, TABS.secrets];
  }

  if (section === "library") return [TABS.sheet, TABS.reference, TABS.help];

  return [];
}

export function screenFromPath(path: string): string {
  const clean = path.split(/[?#]/)[0] ?? "";

  if (parseSheetRoute(clean)) return "sheet";

  if (parseReferenceRoute(clean)) return "reference";
  const first = clean.replace(/^\/+/, "").split("/")[0];

  if (!first) return "home";

  const exact = [
    "table",
    "intel",
    "notes",
    "player",
    "bag",
    "seat",
    "secrets",
    "help",
    "demo",
    "changelog",
    "prototypes",
  ];

  return clean === "/" + first && exact.includes(first) ? first : "table";
}

export function sectionOfScreen(screen: string, phase: Phase): NavSectionId | null {
  if (screen === "home") return "home";

  if (screen === "table" || screen === "intel") return "play";

  if (screen === "bag" || screen === "seat" || screen === "secrets") return "setup";

  if (screen === "player") return isSetupPhase(phase) ? "setup" : "play";

  if (screen === "sheet" || screen === "reference" || screen === "help") return "library";

  return null;
}

export function tabOfScreen(screen: string, phase: Phase): NavTabId | null {
  const section = sectionOfScreen(screen, phase);

  if (!section) return null;
  const tab = tabsFor(section, phase).find((item) => item.id === screen);

  return tab ? tab.id : null;
}

export function contextForScreen(screen: string, phase: Phase): NavContext {
  const section = sectionOfScreen(screen, phase);

  if (!section) return { section: null, tabs: [], activeTab: null };

  return {
    section,
    tabs: tabsFor(section, phase),
    activeTab: tabOfScreen(screen, phase),
  };
}

export function sectionLabelKey(screen: string, phase: Phase): string {
  const id = sectionOfScreen(screen, phase);

  if (!id) return screen;

  return NAV_SECTIONS.find((section) => section.id === id)?.label ?? screen;
}

function navTabKey(section: NavSectionId): string | undefined {
  return section === "home" ? undefined : NAV_TAB_KEYS[section];
}

export function preferredRoute(
  section: NavSectionId,
  phase: Phase,
  readPref: (key: string) => string | null,
): string {
  const definition = NAV_SECTIONS.find((item) => item.id === section);

  if (!definition?.defaultTab) return "";
  const key = navTabKey(section);
  const tabs = tabsFor(section, phase);
  const saved = key ? readPref(key) : null;
  const match = tabs.find((tab) => tab.id === saved);

  if (match) return match.route;

  return tabs.find((tab) => tab.id === definition.defaultTab)?.route ?? "";
}

export function recordNavVisit(
  screen: string,
  phase: Phase,
  write: (key: string, value: string) => void,
): void {
  const section = sectionOfScreen(screen, phase);

  if (!section) return;
  const key = navTabKey(section);

  if (!key) return;
  const tab = tabOfScreen(screen, phase);

  if (tab) write(key, tab);
}

export interface PhaseState {
  readonly phase: Phase;
  readonly night: { readonly number: number };
  readonly day: { readonly number: number };
}

export function phaseLabel(t: (key: string) => string, state: PhaseState): string {
  switch (state.phase) {
    case "setup":
      return t("setup");
    case "deal":
      return t("phaseDeal");
    case "seat":
      return t("seats");
    case "night":
      return `${t("night")} ${state.night.number}`;
    case "day":
      return `${t("day")} ${state.day.number}`;
    case "over":
      return t("gameOver");
  }
}
