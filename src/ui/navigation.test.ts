import test from "node:test";
import assert from "node:assert/strict";
import {
  NAV_SECTIONS,
  contextForScreen,
  phaseLabel,
  preferredRoute,
  recordNavVisit,
  screenFromPath,
  sectionLabelKey,
  sectionOfScreen,
  tabOfScreen,
  tabsFor,
} from "./navigation.ts";

const ids = (section: Parameters<typeof tabsFor>[0], phase: Parameters<typeof tabsFor>[1]) =>
  tabsFor(section, phase).map((tab) => tab.id);

test("primary sections are Home, Play, Setup and Library with their defaults", () => {
  assert.deepEqual(
    NAV_SECTIONS.map((section) => [section.id, section.label, section.defaultTab]),
    [
      ["home", "navHome", null],
      ["play", "navGroupPlay", "table"],
      ["setup", "navGroupSetup", "bag"],
      ["library", "navGroupLibrary", "sheet"],
    ],
  );
});

test("play tabs include the player only while a game is active", () => {
  for (const phase of ["setup", "deal", "seat"] as const) {
    assert.deepEqual(ids("play", phase), ["table", "intel"], phase);
  }

  for (const phase of ["night", "day", "over"] as const) {
    assert.deepEqual(ids("play", phase), ["table", "intel", "player"], phase);
  }
});

test("setup tabs include the player only during pre-game phases", () => {
  for (const phase of ["setup", "deal", "seat"] as const) {
    assert.deepEqual(ids("setup", phase), ["bag", "player", "seat", "secrets"], phase);
  }

  for (const phase of ["night", "day", "over"] as const) {
    assert.deepEqual(ids("setup", phase), ["bag", "seat", "secrets"], phase);
  }
});

test("library tabs are sheet, reference and help in every phase", () => {
  for (const phase of ["setup", "deal", "seat", "night", "day", "over"] as const) {
    assert.deepEqual(ids("library", phase), ["sheet", "reference", "help"], phase);
  }

  assert.deepEqual(ids("home", "night"), []);
});

test("the player route belongs to setup before the game and to play after it", () => {
  assert.equal(sectionOfScreen("player", "setup"), "setup");
  assert.equal(sectionOfScreen("player", "deal"), "setup");
  assert.equal(sectionOfScreen("player", "seat"), "setup");
  assert.equal(sectionOfScreen("player", "night"), "play");
  assert.equal(sectionOfScreen("player", "day"), "play");
  assert.equal(sectionOfScreen("player", "over"), "play");
  assert.equal(tabOfScreen("player", "setup"), "player");
  assert.equal(tabOfScreen("player", "night"), "player");
  assert.equal(
    contextForScreen("player", "deal").tabs.find((tab) => tab.id === "player")?.label,
    "ui.setupNames",
  );
  assert.equal(
    contextForScreen("player", "night").tabs.find((tab) => tab.id === "player")?.label,
    "navPlayer",
  );
});

test("seat and secrets belong only to setup and service routes belong to no section", () => {
  assert.equal(sectionOfScreen("seat", "night"), "setup");
  assert.equal(sectionOfScreen("secrets", "day"), "setup");
  assert.equal(sectionOfScreen("changelog", "night"), null);
  assert.equal(sectionOfScreen("demo", "setup"), null);
  assert.equal(contextForScreen("demo", "night").tabs.length, 0);
  assert.equal(contextForScreen("changelog", "night").section, null);
});

test("paths map to screens, tabs and active sections", () => {
  assert.equal(screenFromPath("/"), "home");
  assert.equal(screenFromPath("/notes"), "notes");
  assert.equal(screenFromPath("/notes?from=home"), "notes");
  assert.equal(screenFromPath("/sheet/ru/tb"), "sheet");
  assert.equal(screenFromPath("/reference/imp"), "reference");
  assert.equal(screenFromPath("/help"), "help");
  assert.equal(screenFromPath("/sheet/en/nope"), "table");
  assert.equal(screenFromPath("/reference/chef/extra"), "table");
  assert.equal(screenFromPath("/unknown"), "table");
  assert.equal(sectionOfScreen("reference", "night"), "library");
  assert.equal(sectionLabelKey("help", "night"), "navGroupLibrary");
  assert.equal(sectionLabelKey("demo", "night"), "demo");
  const context = contextForScreen("table", "night");
  assert.equal(context.section, "play");
  assert.equal(context.activeTab, "table");
  assert.deepEqual(
    context.tabs.map((tab) => tab.id),
    ["table", "intel", "player"],
  );
});

test("primary links resume the last valid tab and otherwise fall back to the default", () => {
  const read = (saved: Record<string, string>) => (key: string) => saved[key] ?? null;

  assert.equal(
    preferredRoute("library", "setup", read({ "pg.nav.library": "reference" })),
    "reference",
  );
  assert.equal(preferredRoute("library", "setup", read({ "pg.nav.library": "bogus" })), "sheet");
  assert.equal(preferredRoute("play", "night", read({ "pg.nav.play": "player" })), "player");
  assert.equal(preferredRoute("play", "setup", read({ "pg.nav.play": "player" })), "table");
  assert.equal(preferredRoute("setup", "setup", read({ "pg.nav.setup": "player" })), "player");
  assert.equal(preferredRoute("setup", "night", read({ "pg.nav.setup": "player" })), "bag");
  assert.equal(preferredRoute("home", "night", read({})), "");
});

test("route visits record the active tab under the section preference key", () => {
  const writes: Array<[string, string]> = [];
  const write = (key: string, value: string) => writes.push([key, value]);

  recordNavVisit("table", "night", write);
  recordNavVisit("reference", "day", write);
  recordNavVisit("player", "setup", write);
  recordNavVisit("player", "night", write);
  recordNavVisit("home", "night", write);
  recordNavVisit("demo", "night", write);

  assert.deepEqual(writes, [
    ["pg.nav.play", "table"],
    ["pg.nav.library", "reference"],
    ["pg.nav.setup", "player"],
    ["pg.nav.play", "player"],
  ]);
});

test("phase labels cover every phase and include the night and day numbers", () => {
  const t = (key: string) => key;

  const state = (phase: "setup" | "deal" | "seat" | "night" | "day" | "over") => ({
    phase,
    night: { number: 2 },
    day: { number: 3 },
  });

  assert.equal(phaseLabel(t, state("setup")), "setup");
  assert.equal(phaseLabel(t, state("deal")), "phaseDeal");
  assert.equal(phaseLabel(t, state("seat")), "seats");
  assert.equal(phaseLabel(t, state("night")), "night 2");
  assert.equal(phaseLabel(t, state("day")), "day 3");
  assert.equal(phaseLabel(t, state("over")), "gameOver");
});
