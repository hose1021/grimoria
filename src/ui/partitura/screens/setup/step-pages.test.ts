// Node-level checks for the Partitura setup step pages: circular seat geometry,
// highlight state, SSR structure and the absence of pre-deal name/role editors.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { BagPatch } from "../../../../core/commands/contracts.ts";
import { bagUpdate } from "../../../../core/engine/setup-commands.ts";
import { dealGame } from "../../../../core/engine/setup.ts";
import { troubleBrewingScript } from "../../../../core/model/scripts.ts";
import { createGame } from "../../../../core/model/state.ts";
import type { GameState, Role, Team } from "../../../../core/model/types.ts";
import { setUiLang, t, teamText } from "../../../i18n/strings.ts";
import {
  changedSeatIds,
  moveOrderBy,
  ringPositions,
  seatHighlights,
  swapOrderAt,
} from "./seat-step.ts";

interface ScreenPorts {
  game: {
    subscribe(listener: () => void): () => void;
    getSnapshot(): { state: GameState };
  };
  commands: {
    bagUpdate(): void;
    normalizeSecrets(): void;
    setHerring(): void;
    setSetupInfo(): void;
    startNight(): void;
    dealGame(): void;
    dispatch(): void;
  };
  roles: {
    all(): Role[];
    byId(id: string): Role | null;
    image(role?: Role | null): string;
  };
  router: {
    current(): string;
    path(name?: string): string;
    go(name?: string): void;
  };
  strings: {
    t: typeof t;
    text(key: string): string;
    uiLang(): string;
    teamText: typeof teamText;
    roleCount(count?: number | string): string;
  };
}

interface ScreenProps {
  ports: ScreenPorts;
}

interface LoadedModule {
  [name: string]: ComponentType<ScreenProps> | undefined;
}

const requireFromTest = createRequire(import.meta.url);
const SRC = fileURLToPath(new URL("../../../../", import.meta.url));
const modules = new Map<string, LoadedModule>();

function loadModule(file: string): LoadedModule {
  const cached = modules.get(file);

  if (cached) return cached;

  const output = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      verbatimModuleSyntax: false,
    },
    fileName: file,
  }).outputText;

  const exportsObject: LoadedModule = {};
  const module = { exports: exportsObject };

  modules.set(file, exportsObject);

  const localRequire = (specifier: string): LoadedModule => {
    if (!specifier.startsWith(".")) {
      // SAFETY: Node resolves React runtime modules that expose the component surface.
      return requireFromTest(specifier) as LoadedModule;
    }

    const requested = resolve(dirname(file), specifier);
    const target = existsSync(requested) ? requested : requested.replace(/\.js$/, ".ts");

    return loadModule(target);
  };

  const execute = new Function("require", "module", "exports", output);

  execute(localRequire, module, module.exports);

  return exportsObject;
}

const secretsModule = loadModule(
  join(SRC, "ui", "partitura", "screens", "setup", "PartituraSecretsScreen.tsx"),
);

const seatModule = loadModule(
  join(SRC, "ui", "partitura", "screens", "setup", "PartituraSeatScreen.tsx"),
);

// SAFETY: the loaded modules export the screen components with a ports prop.
const PartituraSecretsScreen = secretsModule.PartituraSecretsScreen as ComponentType<ScreenProps>;

// SAFETY: the loaded modules export the screen components with a ports prop.
const PartituraSeatScreen = seatModule.PartituraSeatScreen as ComponentType<ScreenProps>;

const ROLES = {
  chef: { name: "Chef", team: "townsfolk" },
  empath: { name: "Empath", team: "townsfolk" },
  monk: { name: "Monk", team: "townsfolk" },
  soldier: { name: "Soldier", team: "townsfolk" },
  virgin: { name: "Virgin", team: "townsfolk" },
  washerwoman: { name: "Washerwoman", team: "townsfolk" },
  librarian: { name: "Librarian", team: "outsider" },
  drunk: { name: "Drunk", team: "outsider" },
  saint: { name: "Saint", team: "outsider" },
  poisoner: { name: "Poisoner", team: "minion" },
  investigator: { name: "Investigator", team: "minion" },
  imp: { name: "Imp", team: "demon" },
  fortuneteller: { name: "Fortune Teller", team: "townsfolk" },
  sentinel: { name: "Sentinel", team: "fabled" },
  revolutionary: { name: "Revolutionary", team: "fabled" },
} as const satisfies Record<string, { name: string; team: Team }>;

function isKnownRole(id: string): id is keyof typeof ROLES {
  return Object.hasOwn(ROLES, id);
}

function roleFor(id: string): Role | null {
  if (!isKnownRole(id)) return null;

  const entry = ROLES[id];

  return { id, name: entry.name, team: entry.team, edition: "tb", ability: "" };
}

function fakePorts(state: GameState): ScreenPorts {
  const roles: Role[] = Object.keys(ROLES).map((id) => {
    const role = roleFor(id);

    if (!role) throw new Error("unknown test role: " + id);

    return role;
  });

  const snapshot = { state };
  const notUsed = () => {};

  return {
    game: {
      subscribe: () => () => {},
      getSnapshot: () => snapshot,
    },
    commands: {
      bagUpdate: notUsed,
      normalizeSecrets: notUsed,
      setHerring: notUsed,
      setSetupInfo: notUsed,
      startNight: notUsed,
      dealGame: notUsed,
      dispatch: notUsed,
    },
    roles: {
      all: () => roles,
      byId: (id: string) => roleFor(id),
      image: () => "/assets/role.svg",
    },
    router: {
      current: () => "/secrets",
      path: (name = "") => "/" + name,
      go: () => {},
    },
    strings: {
      t,
      text: (key: string) => t(key),
      uiLang: () => "ru",
      teamText,
      roleCount: (count?: number | string) => String(count ?? 0),
    },
  };
}

function setupState(
  roles: string[],
  count: number,
  options: { bluffs?: string[]; drunkShownId?: string | null } = {},
): GameState {
  const state = createGame(count);

  state.script = troubleBrewingScript();
  state.scriptId = "tb";

  const patch: BagPatch = {
    count,
    resetRoster: true,
    roles,
    bluffs: options.bluffs ?? [],
  };

  if (options.drunkShownId !== undefined) patch.drunkShownId = options.drunkShownId;

  const result = bagUpdate(state, { patch });

  assert.equal(result.ok, true, JSON.stringify(result));

  return state;
}

function render(Component: ComponentType<ScreenProps>, state: GameState): string {
  return renderToStaticMarkup(createElement(Component, { ports: fakePorts(state) }));
}

test("ringPositions places every seat on a circle clockwise from the top", () => {
  const six = ringPositions(6);

  assert.equal(six.length, 6);
  assert.ok(Math.abs((six[0]?.x ?? 0) - 50) < 1e-9);
  assert.ok(Math.abs((six[0]?.y ?? 0) - 10) < 1e-9);
  assert.ok(Math.abs((six[3]?.x ?? 0) - 50) < 1e-9);
  assert.ok(Math.abs((six[3]?.y ?? 0) - 90) < 1e-9);

  for (const point of six) {
    const radius = Math.hypot(point.x - 50, point.y - 50);

    assert.ok(Math.abs(radius - 40) < 1e-9, "every seat centre sits on the 40% radius");
  }

  const fifteen = ringPositions(15);

  assert.equal(fifteen.length, 15);
  assert.equal(
    new Set(fifteen.map((point) => point.x.toFixed(3) + "," + point.y.toFixed(3))).size,
    15,
  );
  assert.deepEqual(ringPositions(0), []);
});

test("order swaps and neighbour moves change only valid positions", () => {
  const order = ["a", "b", "c", "d"];

  assert.deepEqual(swapOrderAt(order, 0, 2), { order: ["c", "b", "a", "d"], changed: true });
  assert.deepEqual(swapOrderAt(order, 1, 1), { order: ["a", "b", "c", "d"], changed: false });
  assert.deepEqual(moveOrderBy(order, 0, -1), { order, to: null, changed: false });
  assert.deepEqual(moveOrderBy(order, 3, 1), { order, to: null, changed: false });
  assert.deepEqual(moveOrderBy(order, 1, 1), {
    order: ["a", "c", "b", "d"],
    to: 2,
    changed: true,
  });
  assert.deepEqual([...changedSeatIds(order, ["a", "c", "b", "d"])].sort(), ["b", "c"]);
  assert.equal(changedSeatIds(order, order).size, 0);
});

test("seatHighlights marks selected, moving, active and changed seats", () => {
  const changed = new Set(["b", "c"]);

  assert.deepEqual(
    seatHighlights("b", { selectedId: "b", movingId: "b", activeId: "b", changed }),
    { selected: true, moving: true, active: true, changed: true },
  );
  assert.deepEqual(
    seatHighlights("a", { selectedId: "b", movingId: "c", activeId: "b", changed }),
    { selected: false, moving: false, active: false, changed: false },
  );
});

test("the secrets step renders the candidate-3 Storyteller secrets panel", () => {
  setUiLang("ru");

  const state = setupState(
    ["chef", "empath", "monk", "soldier", "virgin", "drunk", "poisoner", "imp"],
    8,
  );

  const markup = render(PartituraSecretsScreen, state);

  assert.match(markup, /data-partitura-secrets=""/);
  assert.match(markup, /data-secrets-panel="hero"/);
  assert.match(markup, /data-secrets-panel="secrets"/);
  assert.match(markup, /data-secrets-host-tag=""/);
  assert.match(markup, /data-secrets-host-warning=""/);
  assert.match(markup, /data-secret-block="bluffs"/);
  assert.equal(
    (markup.match(/data-bluff-select="\d"/g) ?? []).length,
    3,
    "seven-plus games use three bluff selects",
  );
  assert.match(markup, /data-secret-block="herring"/);
  assert.match(markup, /data-secret-block="drunk"/);
  assert.match(markup, /data-drunk-mask=""/);
  assert.match(markup, /data-secret-block="first-night"/);
  assert.match(markup, /data-secret-block="fabled"/);
  assert.match(markup, /data-secrets-scenario-note=""/);
  assert.match(markup, /data-secrets-back="bag"/);
  assert.match(markup, /data-secrets-next="seat"/);
  assert.match(markup, /Тайны ведущего/);
  assert.match(markup, /Только ведущий/);
});

test("the dealt secrets step shows empty first-night obligations and red herring controls", () => {
  setUiLang("ru");

  const state = setupState(
    ["washerwoman", "librarian", "fortuneteller", "chef", "empath", "drunk", "poisoner", "imp"],
    8,
    { bluffs: ["monk", "soldier", "virgin"], drunkShownId: "investigator" },
  );

  assert.equal(dealGame(state).ok, true);

  const markup = render(PartituraSecretsScreen, state);

  assert.match(markup, /data-obligation="herring"/);
  assert.match(markup, /data-herring=""/);
  assert.match(markup, /data-secret-block="first-night"/);
  assert.match(markup, /data-obligation="washerwoman"/);
  assert.match(markup, /data-obligation="librarian"/);
  assert.match(markup, /data-obligation="investigator"/);
  assert.match(markup, /data-info-role="washerwoman"/);
  assert.match(markup, /data-player="pair-a-washerwoman"/);
  assert.equal(state.setup.herringId ?? null, null, "the red herring is not auto-filled");
  assert.equal(state.setup.info.washerwoman ?? null, null, "first-night info is not auto-filled");
});

test("the seat step renders hero, circular ring, list alternatives and no pre-deal name editor", () => {
  setUiLang("ru");

  const state = setupState(["chef", "empath", "soldier", "saint", "poisoner", "imp"], 6);

  const markup = render(PartituraSeatScreen, state);

  assert.match(markup, /data-partitura-seat=""/);
  assert.match(markup, /data-seat-panel="hero"/);
  assert.match(markup, /data-seat-panel="seats"/);
  assert.match(markup, /data-seat-panel="flow"/);
  assert.match(markup, /data-seat-ring=""/);
  assert.equal((markup.match(/data-seat-ring-seat="\d"/g) ?? []).length, 6);
  assert.match(markup, /style="left:50\.00%;top:10\.00%"/);
  assert.match(markup, /data-seat-list=""/);
  assert.equal((markup.match(/data-seat-row="\d"/g) ?? []).length, 6);
  assert.match(markup, /data-seat-move="-1"/);
  assert.match(markup, /data-seat-move="1"/);
  assert.match(markup, /data-setup-act="seat-use"/);
  assert.match(markup, /data-partitura-deal=""/);
  assert.match(markup, /data-seat-back="bag"/);
  assert.match(markup, /data-seat-next="secrets"/);
  assert.doesNotMatch(markup, /<input/);
  assert.doesNotMatch(markup, /name-input/);
});
