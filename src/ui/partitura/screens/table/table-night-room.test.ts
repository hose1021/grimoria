import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { previewOnState } from "../../../../application/dispatch/preview.ts";
import { tableProjection } from "../../../../application/read-models/table.ts";
import type { CommandInput } from "../../../../core/commands/contracts.ts";
import type { StorytellerChoice } from "../../../../core/commands/result.ts";
import { dealGame, startNight } from "../../../../core/engine/index.ts";
import type { ExternalRecord, ExternalValue } from "../../../../core/model/external.ts";
import type { PrivateReveal } from "../../../../core/model/reveal.ts";
import { troubleBrewingScript } from "../../../../core/model/scripts.ts";
import { createGame } from "../../../../core/model/state.ts";
import type { GameState, NightStep, Role, RoleId } from "../../../../core/model/types.ts";
import { roleTeam } from "../../../../core/model/rules.ts";
import { t, teamText, setUiLang } from "../../../i18n/strings.ts";
import type { PreviewOutcome } from "../../../ports.ts";
import { displayName, toPreviewOutcome } from "../../../screens/table/helpers.ts";
import type { StepContext, StepDraftSource } from "../../../screens/table/step-context.ts";
import { stepContext } from "../../../screens/table/step-context.ts";
import { writeStepDraft } from "../../../screens/table/step-draft.ts";
import type { StepDraft } from "../../../screens/table/step-draft.ts";
import type { ChoiceField } from "./controller.ts";
import type { PrivateCardKind } from "./TablePrivateCards.tsx";

setUiLang("en");

interface LoadedModule {
  [name: string]: ComponentType<object> | undefined;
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

  modules.set(file, exportsObject);
  const module = { exports: exportsObject };

  const localRequire = (specifier: string): LoadedModule => {
    if (!specifier.startsWith(".")) {
      // SAFETY: Node resolves React runtime modules that expose the component surface.
      return requireFromTest(specifier) as LoadedModule;
    }

    const requested = resolve(dirname(file), specifier);
    const target = existsSync(requested) ? requested : requested.replace(/\.js$/, ".ts");

    return target.endsWith(".ts") || target.endsWith(".tsx")
      ? loadModule(target)
      : loadModule(target);
  };

  const execute = new Function("require", "module", "exports", output);

  execute(localRequire, module, module.exports);

  return exportsObject;
}

interface AllowedDispatchResult {
  status: "allowed";
  id: string;
  type: string;
  at: string;
  result: null;
  followUp: null;
  events: never[];
  changes: null;
  future: null;
  undoable: boolean;
  persisted: true;
}

interface FakePorts {
  notes: { read(): string };
  router: {
    current(): string;
    path(name?: string): string;
    go(name?: string): void;
    tableHandoffActive(): boolean;
    beginTableHandoff(): boolean;
    returnTableHandoff(): boolean;
    onTableHandoffInterrupt(listener: () => void): () => void;
  };
  game: {
    subscribe(listener: () => void): () => void;
    getSnapshot(): { state: GameState; viewVersion: number };
    exportGame(notes?: string): string;
  };
  roles: {
    all(): Role[];
    byId(id: string): Role | null;
    image(role: Role | null | undefined): string;
  };
  commands: {
    dispatch(command: CommandInput): AllowedDispatchResult;
    preview(command: CommandInput): PreviewOutcome;
  };
  history: {
    undo(): { ok: boolean };
    redo(): { ok: boolean };
  };
  guidance: {
    for(): { host: string; player: string; grimoire: string; publicLine: string; check: string };
  };
  strings: {
    t(key: string, vars?: Record<string, string | number>): string;
    text(key: string): string;
    uiLang(): string;
    teamText(team: string): string;
    roleCount(count?: number | string): string;
  };
  locale: { current(): string; change(code: string): Promise<void> };
  assets: { url(name: string): string };
  prefs: {
    read(key: string): string | null;
    write(key: string, value: string | null): void;
  };
}

interface ShellTestProps {
  ports: FakePorts;
  path: string;
  children?: ReactNode;
}

interface ScreenTestProps {
  ports: FakePorts;
}

interface PrivateCardTestProps {
  state: GameState;
  ports: FakePorts;
  kind: PrivateCardKind;
  handoffKey: string | null;
  context: StepContext | null;
  reveal: PrivateReveal | null;
  onClose(): void;
}

interface ChoicePromptTestProps {
  choice: StorytellerChoice["choice"];
  field: ChoiceField;
  context: StepContext;
  drafts: StepDraftSource;
  ports: FakePorts;
  state: GameState;
  onApplied(): void;
}

const roomModule = loadModule(
  join(SRC, "ui", "partitura", "screens", "table", "TableNightScreen.tsx"),
);

const shellModule = loadModule(join(SRC, "ui", "partitura", "shell", "PartituraShell.tsx"));

const privateModule = loadModule(
  join(SRC, "ui", "partitura", "screens", "table", "TablePrivateCards.tsx"),
);

const podiumModule = loadModule(
  join(SRC, "ui", "partitura", "screens", "table", "TableNightPodium.tsx"),
);

const menuModule = loadModule(join(SRC, "ui", "partitura", "screens", "table", "TableMenu.tsx"));

const logModule = loadModule(join(SRC, "ui", "partitura", "screens", "table", "TableGameLog.tsx"));

interface QueueTestProps {
  state: GameState;
  ports: FakePorts;
}

interface TimerTestProps {
  state: GameState;
  ports: FakePorts;
  drafts: { timerEnd: number | null; setTimerEnd(value: number | null): void };
}

interface LogTestProps {
  state: GameState;
  ports: FakePorts;
  grouped?: boolean;
  previewCount?: number;
}

// SAFETY: the loaded menu module exports the queue and timer sections with these props.
const TableQueuePanel = menuModule.TableQueuePanel as ComponentType<QueueTestProps>;

// SAFETY: the loaded menu module exports the timer section with these props.
const TableTimerPanel = menuModule.TableTimerPanel as ComponentType<TimerTestProps>;

// SAFETY: the loaded log module exports the scoped game log with these props.
const TableGameLog = logModule.TableGameLog as ComponentType<LogTestProps>;

// SAFETY: the loaded modules export these components with the named props used in the test.
const PartituraTableNightScreen =
  roomModule.PartituraTableNightScreen as ComponentType<ScreenTestProps>;

// SAFETY: the loaded shell component accepts ports, path and children.
const PartituraShell = shellModule.PartituraShell as ComponentType<ShellTestProps>;

// SAFETY: the loaded private card component accepts the handoff card props below.
const TablePrivateCard = privateModule.TablePrivateCard as ComponentType<PrivateCardTestProps>;

// SAFETY: the loaded choice prompt component accepts the engine choice props below.
const TableChoicePrompt = podiumModule.TableChoicePrompt as ComponentType<ChoicePromptTestProps>;

const ROLE_NAMES = {
  chef: "Chef",
  empath: "Empath",
  soldier: "Soldier",
  poisoner: "Poisoner",
  imp: "Imp",
  mayor: "Mayor",
  spy: "Spy",
  recluse: "Recluse",
  monk: "Monk",
  drunk: "Drunk",
  lunatic: "Lunatic",
  marionette: "Marionette",
  goon: "Goon",
  bountyhunter: "Bounty Hunter",
} satisfies Record<string, string>;

function isKnownRoleName(id: string): id is keyof typeof ROLE_NAMES {
  return Object.hasOwn(ROLE_NAMES, id);
}

function lookupRole(id: string): Role | null {
  const team = roleTeam(id);

  if (!team) return null;

  const name = isKnownRoleName(id) ? ROLE_NAMES[id] : id;

  return { id, name, team, edition: "tb" };
}

function allowed(command: { type: string }): AllowedDispatchResult {
  return {
    status: "allowed",
    id: "cmd-1",
    type: command.type,
    at: "2026-01-01T00:00:00.000Z",
    result: null,
    followUp: null,
    events: [],
    changes: null,
    future: null,
    undoable: true,
    persisted: true,
  };
}

interface FakePortsOptions {
  state: GameState;
  prefs?: Map<string, string>;
  handedOff?: boolean;
  beginHandoff?: boolean;
  returnHandoff?: boolean;
  duplicateSave?: boolean;
  preview?: (command: CommandInput) => PreviewOutcome;
}

function fakePorts(options: FakePortsOptions) {
  const prefs = options.prefs ?? new Map<string, string>();
  let previewCounter = 0;
  const interrupts = new Set<() => void>();
  const previewed: CommandInput[] = [];
  const dispatched: CommandInput[] = [];

  const ports = {
    notes: { read: () => "" },
    router: {
      current: () => "/table",
      path: (name = "") => "/" + name,
      go: () => {},
      tableHandoffActive: () => options.handedOff ?? false,
      beginTableHandoff: () => options.beginHandoff ?? true,
      returnTableHandoff: () => options.returnHandoff ?? true,
      onTableHandoffInterrupt: (listener: () => void) => {
        interrupts.add(listener);

        return () => interrupts.delete(listener);
      },
    },
    game: {
      subscribe: () => () => {},
      getSnapshot: () => ({
        state: options.state,
        gameRevision: 0,
        viewVersion: 1,
        save: { status: "saved" },
        duplicateSave: options.duplicateSave,
      }),
      exportGame: () => "",
    },
    roles: {
      all: () => [],
      byId: lookupRole,
      image: (role: Role | null | undefined) => (role ? "/roles/" + role.id + ".webp" : ""),
    },
    commands: {
      dispatch: (command: CommandInput) => {
        dispatched.push(command);

        return allowed(command);
      },
      preview: (command: CommandInput) => {
        previewed.push(command);

        if (options.preview) return options.preview(command);

        previewCounter += 1;

        return toPreviewOutcome(
          previewOnState(options.state, command, "preview-" + previewCounter),
        );
      },
    },
    history: {
      canUndo: () => false,
      canRedo: () => false,
      undoBlockedReason: () => null,
      undo: () => ({ ok: true }),
      redo: () => ({ ok: true }),
    },
    guidance: {
      for: () => ({
        host: "Host guidance",
        player: "Player guidance",
        grimoire: "Grimoire note",
        publicLine: "Public line",
        check: "Check",
      }),
    },
    strings: {
      t,
      text: t,
      uiLang: () => "en",
      teamText,
      roleCount: (count: number | string = 0) => String(count),
    },
    locale: {
      current: () => "en",
      change: async () => {},
      load: async () => true,
      use: () => {},
      watch: () => () => {},
    },
    assets: { url: (name: string) => "/pocket/" + name },
    prefs: {
      read: (key: string) => prefs.get(key) ?? null,
      write: (key: string, value: string | null) => {
        if (value === null) prefs.delete(key);
        else prefs.set(key, value);
      },
    },
  };

  return { ports, prefs, previewed, dispatched, interrupts };
}

function tbNight(
  roles: RoleId[],
  assignment: Record<string, string>,
  night = 1,
  bluffs: RoleId[] = [],
): GameState {
  const game = createGame(roles.length);

  game.script = troubleBrewingScript();
  game.scriptId = "tb";
  game.setup.count = roles.length;
  game.setup.roles = roles.slice();
  game.setup.bluffs = bluffs.slice();
  assert.equal(dealGame(game, { assignment }).ok, true);

  if (night > 1) {
    game.phase = "night";
    game.night.number = night;
    game.night.queue = [];
  }

  assert.equal(startNight(game).ok, true);

  return game;
}

function currentStepFor(state: GameState, roleId: RoleId): NightStep {
  const found = state.night.queue.find(
    (step) => step.roleId === roleId && !step.done && !step.skipped,
  );

  assert.ok(found, "the queue has a " + roleId + " step");

  for (const entry of state.night.queue) {
    if (entry === found) break;

    if (!entry.done && !entry.skipped) {
      entry.done = true;
      entry.skipped = true;
    }
  }

  assert.equal(tableProjection(state).step?.key, found.key);

  return found;
}

function blankDraft(key: string, targets: string[] = []): StepDraft {
  return {
    key,
    targets,
    redirect: null,
    registrations: {},
    given: null,
    bmrDeaths: [],
    bmrResurrect: null,
    bmrRoles: null,
    bmrDrunk: null,
    widowKnow: null,
    bmrPoison: null,
    alhadikhiaChoices: null,
  };
}

function prefsWithDraft(state: GameState, targets: string[]): Map<string, string> {
  const prefs = new Map<string, string>();
  const step = tableProjection(state).step;

  assert.ok(step, "the state has a current step");

  writeStepDraft(
    (key, value) => {
      if (value === null) prefs.delete(key);
      else prefs.set(key, value);
    },
    blankDraft(`${state.createdAt}:${state.night.number}:${step.key}`, targets),
  );

  return prefs;
}

function draftSource(): StepDraftSource {
  return {
    registrations: new Map(),
    targets: new Map(),
    redirects: new Map(),
    givens: new Map(),
    bmrDeaths: new Map(),
    bmrResurrect: new Map(),
    bmrRoles: new Map(),
    bmrDrunk: new Map(),
    widowKnow: new Map(),
    bmrPoison: new Map(),
    targetDeaths: new Map(),
    alhadikhiaChoices: new Map(),
  };
}

function renderRoom(state: GameState, options: Partial<FakePortsOptions> = {}) {
  const fake = fakePorts({ state, ...options });

  const html = renderToStaticMarkup(
    createElement(
      PartituraShell,
      { ports: fake.ports, path: "/table" },
      createElement(PartituraTableNightScreen, { ports: fake.ports }),
    ),
  );

  return { html, ...fake };
}

function baseNight(night = 2): GameState {
  return tbNight(
    ["chef", "empath", "soldier", "poisoner", "imp"],
    { 1: "chef", 2: "empath", 3: "soldier", 4: "poisoner", 5: "imp" },
    night,
  );
}

test("the night room keeps one main/h1/live region and renders the production queue and circle", () => {
  const state = baseNight(1);
  const { html } = renderRoom(state);

  assert.equal((html.match(/<main[\s>]/g) ?? []).length, 1, "one main landmark");
  assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1, "one h1 heading");
  assert.equal((html.match(/role="status"/g) ?? []).length, 1, "one polite live region");
  assert.match(html, /class="pt-skip-link" href="#partitura-main"/);
  assert.match(html, /aria-current="page"/);
  assert.equal((html.match(/data-table-seat="/g) ?? []).length, 5);
  assert.equal((html.match(/data-table-queue-item="/g) ?? []).length, state.night.queue.length);
  assert.match(html, /data-table-queue-item="n1-2-poisoner-4" data-state="current"/);
  assert.match(html, /data-table-progress="">0 \/ 3</);
  assert.match(html, /data-table-step="n1-2-poisoner-4"/);
  assert.match(html, /data-table-seat="4"[^>]*data-actor="true"/);
  assert.match(html, /data-act="complete"/);
  assert.doesNotMatch(html, /data-act="skip"/, "a living mandatory wake has no skip control");
});

test("the night room follows the candidate-3 room, cue strip, grid and podium structure", () => {
  const state = baseNight(1);
  const { html } = renderRoom(state);

  assert.match(html, /data-table-room-head=""/);
  assert.match(html, /data-table-room-eyebrow=""[^>]*>Stage · Night</);
  assert.match(html, /<h1[^>]*id="table-title"[^>]*>Night 1<\/h1>/);
  assert.match(html, /data-table-mode-hint=""/);
  assert.match(html, /data-table-grid=""/);
  assert.match(html, /data-table-board-col=""/);
  assert.match(html, /data-table-podium-col=""/);
  assert.match(html, /data-table-podium-head=""/);
  assert.match(html, /data-table-podium-tools=""/);
  assert.match(html, /data-table-guidance=""/);
  assert.match(html, /data-table-actor-line=""/);

  for (const act of [
    "open-queue",
    "open-grimoire-tool",
    "open-log",
    "open-timer",
    "open-tools-menu",
  ])
    assert.match(html, new RegExp(`data-act="${act}"`));

  assert.match(html, /data-table-log-preview=""/);
  assert.ok(
    html.indexOf('data-partitura-table-cue=""') < html.indexOf('data-table-grid=""'),
    "the cue strip sits above the grid",
  );
  assert.ok(
    html.indexOf('data-table-board-col=""') < html.indexOf('data-table-podium-col=""'),
    "the board column precedes the podium column",
  );
});

test("the night cue strip exposes done, skipped and current steps", () => {
  const state = baseNight(1);
  const queue = state.night.queue;

  assert.equal(queue.length >= 3, true);
  queue[0] = { ...queue[0]!, done: true, skipped: false };
  queue[1] = { ...queue[1]!, done: false, skipped: true };
  const current = tableProjection(state).step;

  assert.ok(current);
  const { html } = renderRoom(state);

  assert.match(html, /class="pt-cue-item is-done"/);
  assert.match(html, /class="pt-cue-item is-skipped"/);
  assert.match(html, /class="pt-cue-item is-current"/);
  assert.match(html, new RegExp(`data-table-queue-item="${queue[0]!.key}" data-state="done"`));
  assert.match(html, new RegExp(`data-table-queue-item="${queue[1]!.key}" data-state="skipped"`));
  assert.match(html, /aria-current="step"/);
});

test("the seat circle highlights actor, numbered pair targets, disabled reasons and a keyboard list", () => {
  const state = baseNight(2);
  const step = currentStepFor(state, "imp");

  step.targetMode = "two";
  step.minTargets = 2;
  step.maxTargets = 2;
  step.previousTarget = "3";
  const prefs = prefsWithDraft(state, ["2", "4"]);
  const { html } = renderRoom(state, { prefs });

  assert.match(html, /class="pt-seat[^"]*is-actor[^"]*"[^>]*data-table-seat="5"/);
  assert.match(html, /class="pt-seat[^"]*is-selected[^"]*"[^>]*data-table-seat="2"/);
  assert.match(html, /class="pt-seat[^"]*is-selected[^"]*"[^>]*data-table-seat="4"/);
  assert.match(html, /data-table-seat-flag=""[^>]*>1</);
  assert.match(html, /data-table-seat-flag=""[^>]*>2</);
  assert.match(html, /data-table-seat="3"[^>]*data-disabled-reason="previous-target"/);
  assert.match(
    html,
    new RegExp(`data-table-seat="3"[^>]*aria-label="[^"]*${displayName(state.players["3"]!, t)}`),
  );
  assert.match(html, /data-table-seat-fallback=""/);
  assert.match(html, /data-table-seat-list-item="2"/);
  assert.equal(html.split('data-table-seat-list-item="').length - 1, 5);
});

test("the seat circle exposes dead, ghost-vote, poison and protection states", () => {
  const state = baseNight(2);

  currentStepFor(state, "imp");
  state.players["3"]!.alive = false;
  state.players["3"]!.voteToken = true;
  state.effects.push(
    {
      id: "circle-poison",
      kind: "poison",
      sourceId: "4",
      targetId: "2",
      start: { phase: "night", number: 1 },
      expires: null,
      active: true,
    },
    {
      id: "circle-protection",
      kind: "protected",
      sourceId: "1",
      targetId: "4",
      start: { phase: "night", number: 1 },
      expires: null,
      active: true,
    },
  );
  const { html } = renderRoom(state);

  assert.match(html, /class="pt-seat[^"]*is-dead[^"]*"[^>]*data-table-seat="3"/);
  assert.match(html, /data-table-seat="3"[^>]*data-ghost-vote="ready"/);
  assert.match(html, /data-table-seat-badge="poison"/);
  assert.match(html, /data-table-seat-badge="protection"/);
  assert.match(html, /data-table-seat-badge="dead"/);
  assert.match(html, /data-table-seat-badge="ghost-vote"/);
});

test("a dead actor makes the step skippable in the podium", () => {
  const state = baseNight(1);

  state.players["4"]!.alive = false;
  assert.equal(tableProjection(state).skippable, true);
  const { html } = renderRoom(state);

  assert.match(html, /data-act="skip"/);
  assert.match(html, /data-table-seat="4"[^>]*data-dead="true"/);
});

test("target bounds, legal seats and selected targets drive the circle", () => {
  const state = baseNight(2);
  const step = currentStepFor(state, "imp");

  step.targetMode = "two";
  step.minTargets = 2;
  step.maxTargets = 2;
  step.previousTarget = "3";
  const prefs = prefsWithDraft(state, ["2", "4"]);
  const { html } = renderRoom(state, { prefs });

  assert.match(html, /data-table-target-bounds="2-2"/);
  assert.match(html, /data-table-seat="2"[^>]*aria-pressed="true"/);
  assert.match(html, /data-table-seat="4"[^>]*aria-pressed="true"/);
  assert.match(html, /data-table-seat="3"[^>]*disabled=""/);
  assert.match(html, /data-table-seat="5"(?![^>]*disabled="")[^>]*>/);
  assert.match(html, /data-table-chosen-target=""/);
  assert.match(html, new RegExp(displayName(state.players["2"]!, t)));
});

test("the outcome card previews consequences through completeNightStep", () => {
  const state = baseNight(2);
  const step = currentStepFor(state, "imp");
  const prefs = prefsWithDraft(state, ["2"]);
  const { html, previewed } = renderRoom(state, { prefs });

  assert.match(html, new RegExp(`data-table-step="${step.key}"`));
  assert.match(html, /data-table-outcome=""/);
  assert.match(html, /data-consequence="target"/);
  assert.match(html, /data-consequence="death"/);
  assert.match(html, /data-act="complete"/);
  assert.equal(
    previewed.some(
      (command) =>
        command.type === "completeNightStep" &&
        command.payload.key === step.key &&
        command.payload.targetIds?.includes("2"),
    ),
    true,
    "the outcome reads the production completeNightStep preview",
  );
});

test("the Mayor redirect select includes the explicit none choice and no prefill", () => {
  const state = tbNight(
    ["mayor", "chef", "soldier", "poisoner", "imp"],
    { 1: "mayor", 2: "chef", 3: "soldier", 4: "poisoner", 5: "imp" },
    2,
  );

  const step = currentStepFor(state, "imp");
  const prefs = prefsWithDraft(state, ["1"]);
  const { html } = renderRoom(state, { prefs });

  assert.match(html, new RegExp(`data-table-redirect="${step.key}"`));
  assert.match(html, /<select[^>]*data-table-redirect="[^"]*"/);
  assert.match(html, /<option value="none">Mayor dies<\/option>/);
  assert.doesNotMatch(html, /<option value="1"/, "the Mayor is never her own redirect");
  assert.match(html, /<option value="2"/);
  assert.match(html, /<option value="" disabled=""[^>]*>/);
});

test("registration checkboxes come from the engine registration projection", () => {
  const state = baseNight(1);

  state.players["2"]!.roleId = "spy";
  state.players["2"]!.shownRoleId = "spy";
  state.players["3"]!.roleId = "recluse";
  state.players["3"]!.shownRoleId = "recluse";
  const step = currentStepFor(state, "chef");
  const { html } = renderRoom(state);

  assert.match(
    html,
    new RegExp(`data-table-reg="${step.key}" data-reg-player="2" data-reg-value="good"`),
  );
  assert.match(
    html,
    new RegExp(`data-table-reg="${step.key}" data-reg-player="3" data-reg-value="evil"`),
  );
  assert.match(html, /Spy/);
  assert.match(html, /Recluse/);
  assert.doesNotMatch(html, /checked=""/, "registration is never prefilled");
});

test("false information presents the engine options and keeps show-card blocked without an answer", () => {
  const state = baseNight(1);

  currentStepFor(state, "chef");
  state.effects.push({
    id: "chef-poison-room",
    kind: "poison",
    sourceId: "4",
    targetId: "1",
    start: { phase: "night", number: 1 },
    expires: null,
    active: true,
  });
  const { html } = renderRoom(state);

  assert.match(html, /data-given-kind="number"/);
  assert.match(html, /<option value="0"/);
  assert.match(html, /<option value="1"/);
  assert.match(html, /data-act="show-template"[^>]*disabled=""/);
  assert.doesNotMatch(html, /<option value="0" selected/);
});

test("the Storyteller choice prompt lists engine options and never prefills a selection", () => {
  const state = baseNight(1);
  const step = currentStepFor(state, "chef");

  state.effects.push({
    id: "chef-poison-choice",
    kind: "poison",
    sourceId: "4",
    targetId: "1",
    start: { phase: "night", number: 1 },
    expires: null,
    active: true,
  });
  const context = stepContext(state, draftSource(), step);
  const fake = fakePorts({ state });
  const drafts = draftSource();
  const scalarOptions: ExternalValue[] = [0, 1, 2];
  // SAFETY: the engine returns scalar information options in choice.options; the type names ExternalRecord.
  const optionRecords = scalarOptions as ExternalRecord[];

  const infoChoice: StorytellerChoice["choice"] = {
    kind: "info",
    options: optionRecords,
    context: {},
  };

  const promptHtml = renderToStaticMarkup(
    createElement(TableChoicePrompt, {
      choice: infoChoice,
      field: "given",
      context,
      drafts,
      ports: fake.ports,
      state,
      onApplied: () => {},
    }),
  );

  assert.match(promptHtml, /data-table-choice-prompt="given"/);
  assert.match(promptHtml, /data-choice-option="0"/);
  assert.match(promptHtml, /data-choice-option="1"/);
  assert.match(promptHtml, /data-choice-option="2"/);
  assert.doesNotMatch(promptHtml, /aria-pressed="true"/);
  assert.match(promptHtml, /aria-pressed="false"/);
});

test("the redirect choice prompt offers the engine options plus the documented none answer", () => {
  const state = tbNight(
    ["mayor", "chef", "soldier", "poisoner", "imp"],
    { 1: "mayor", 2: "chef", 3: "soldier", 4: "poisoner", 5: "imp" },
    2,
  );

  const step = currentStepFor(state, "imp");
  const source = draftSource();

  source.targets.set(`${state.createdAt}:${state.night.number}:${step.key}`, ["1"]);
  const context = stepContext(state, source, step);
  const fake = fakePorts({ state });

  const choice: StorytellerChoice["choice"] = {
    kind: "redirect",
    options: [
      { id: "2", name: "P2", alive: true },
      { id: "3", name: "P3", alive: true },
    ],
    context: {},
  };

  const html = renderToStaticMarkup(
    createElement(TableChoicePrompt, {
      choice,
      field: "redirectId",
      context,
      drafts: source,
      ports: fake.ports,
      state,
      onApplied: () => {},
    }),
  );

  assert.match(html, /data-choice-option="2"/);
  assert.match(html, /data-choice-option="3"/);
  assert.match(html, /data-choice-option="none"/);
  assert.match(html, /Mayor dies/);
  assert.doesNotMatch(html, /aria-pressed="true"/);
});

test("the pending Demon heir lists engine options with no selected default", () => {
  const state = baseNight(2);

  state.night.queue = [
    {
      key: "n2-pending-heir",
      kind: "role",
      roleId: "imp",
      actorId: "5",
      actorIds: [],
      targetMode: "none",
      order: 1,
      infoKind: "none",
      pending: {
        kind: "demon-inheritance",
        options: [
          { id: "4", name: "P4", roleId: "poisoner" },
          { id: "2", name: "P2", roleId: "empath" },
        ],
      },
      done: false,
      skipped: false,
      completedAt: null,
    },
  ];
  const { html } = renderRoom(state);

  assert.match(html, /data-table-pending-heir=""/);
  assert.match(html, /data-table-heir="n2-pending-heir"/);
  assert.match(html, /data-table-heir-option="4"/);
  assert.match(html, /data-table-heir-option="2"/);
  assert.match(html, /Poisoner/);
  assert.match(html, /Empath/);
  assert.match(html, /aria-pressed="false"/);
  assert.doesNotMatch(html, /data-table-heir-option="4"[^>]*aria-pressed="true"/);
});

test("private player cards reveal the shown-role mask, never the real role", () => {
  const cases = [
    ["drunk", "chef"],
    ["lunatic", "imp"],
    ["marionette", "empath"],
    ["goon", "soldier"],
    ["bountyhunter", "mayor"],
  ] as const;

  for (const [real, shown] of cases) {
    const state = createGame(5);

    state.players["1"]!.roleId = real;
    state.players["1"]!.shownRoleId = shown;
    const fake = fakePorts({ state });

    const html = renderToStaticMarkup(
      createElement(TablePrivateCard, {
        state,
        ports: fake.ports,
        kind: "player",
        handoffKey: "1",
        context: null,
        reveal: null,
        onClose: () => {},
      }),
    );

    assert.match(html, new RegExp(`data-table-private-role="${shown}"`), real + " mask");
    assert.match(html, new RegExp(lookupRole(shown)?.name ?? shown), real + " shown name");
    assert.doesNotMatch(html, new RegExp(`data-table-private-role="${real}"`), real + " leak");
    assert.match(html, /data-table-handoff-close=""/);
  }
});

test("the private information card masks the shown role and suppresses host-only information", () => {
  const state = baseNight(1);
  const step = currentStepFor(state, "chef");

  state.players["1"]!.roleId = "drunk";
  state.players["1"]!.shownRoleId = "chef";
  const source = draftSource();
  const context = stepContext(state, source, step);
  const fake = fakePorts({ state });

  const card = renderToStaticMarkup(
    createElement(TablePrivateCard, {
      state,
      ports: fake.ports,
      kind: "info",
      handoffKey: step.key,
      context,
      reveal: null,
      onClose: () => {},
    }),
  );

  assert.match(card, /data-table-private-role="chef"/);
  assert.match(card, />Chef</);
  assert.doesNotMatch(card, /data-table-private-role="drunk"/);

  // SAFETY: host-only StepInfo can carry a textKey; the check reads its presence only.
  const hostOnly = {
    ...context,
    info: { ...context.info, textKey: "note.bmr.lunaticReportSuppressed" },
  };

  const suppressed = renderToStaticMarkup(
    createElement(TablePrivateCard, {
      state,
      ports: fake.ports,
      kind: "info",
      handoffKey: step.key,
      context: hostOnly,
      reveal: null,
      onClose: () => {},
    }),
  );

  assert.equal(suppressed, "", "host-only information never mounts a player card");
});

test("minion info never exposes Demon bluffs while demon info still does", () => {
  const state = tbNight(
    ["chef", "empath", "soldier", "mayor", "monk", "poisoner", "imp"],
    {
      1: "chef",
      2: "empath",
      3: "soldier",
      4: "mayor",
      5: "monk",
      6: "poisoner",
      7: "imp",
    },
    1,
    ["washerwoman", "librarian", "butler"],
  );

  assert.deepEqual(state.setup.bluffs, ["washerwoman", "librarian", "butler"]);
  const minionStep = state.night.queue.find((step) => step.system === "minioninfo");
  const demonStep = state.night.queue.find((step) => step.system === "demoninfo");

  assert.ok(minionStep);
  assert.ok(demonStep);

  const fake = fakePorts({ state });

  const minionHtml = renderToStaticMarkup(
    createElement(TablePrivateCard, {
      state,
      ports: fake.ports,
      kind: "info",
      handoffKey: minionStep.key,
      context: stepContext(state, draftSource(), minionStep),
      reveal: null,
      onClose: () => {},
    }),
  );

  assert.match(minionHtml, /data-table-private-generic="minioninfo"/);
  assert.doesNotMatch(minionHtml, /data-table-private-bluffs/);
  assert.equal(minionHtml.includes("washerwoman"), false);
  assert.equal(minionHtml.includes("librarian"), false);
  assert.equal(minionHtml.includes("butler"), false);

  const demonHtml = renderToStaticMarkup(
    createElement(TablePrivateCard, {
      state,
      ports: fake.ports,
      kind: "info",
      handoffKey: demonStep.key,
      context: stepContext(state, draftSource(), demonStep),
      reveal: null,
      onClose: () => {},
    }),
  );

  assert.match(demonHtml, /data-table-private-generic="demoninfo"/);
  assert.match(demonHtml, /data-table-private-bluffs/);
  assert.equal(demonHtml.includes("washerwoman"), true);
  assert.equal(demonHtml.includes("librarian"), true);
  assert.equal(demonHtml.includes("butler"), true);
});

test("a private reveal card renders its placard, alignment and role parts", () => {
  const state = createGame(5);
  const fake = fakePorts({ state });

  const reveal: PrivateReveal = {
    recipientId: "1",
    source: { kind: "manual" },
    parts: [
      { kind: "placard", placard: "selected-you" },
      { kind: "alignment", alignment: "evil" },
      { kind: "role", roleId: "imp" },
    ],
  };

  const html = renderToStaticMarkup(
    createElement(TablePrivateCard, {
      state,
      ports: fake.ports,
      kind: "reveal",
      handoffKey: null,
      context: null,
      reveal,
      onClose: () => {},
    }),
  );

  assert.equal(html.includes(t("reveal.placard.selected-you")), true);
  assert.match(html, /data-reveal-alignment="evil"/);
  assert.match(html, /data-reveal-part="role"/);
  assert.match(html, />Imp</);
  assert.equal(html.includes(displayName(state.players["1"]!, t)), true);
});

test("a reload with an active table handoff opens covered and hides the host console", () => {
  const state = baseNight(2);
  const { html } = renderRoom(state, { handedOff: true });

  assert.match(html, /data-table-covered=""/);
  assert.match(html, /data-table-handoff-return=""/);
  assert.doesNotMatch(html, /data-table-private="/);
  assert.match(html, /hidden=""[^>]*data-table-console=""/);
  assert.match(html, new RegExp(t("tableHandoffReturn")));
});

test("the night room exposes the table tools, rule sheet and duplicate recovery", () => {
  const state = baseNight(1);
  const { html } = renderRoom(state, { duplicateSave: true });

  assert.match(html, /data-table-tools=""/);
  assert.match(html, /data-act="menu"/);
  assert.match(html, /data-act="roster"/);
  assert.match(html, /data-act="undo"[^>]*disabled=""/);
  assert.match(html, /data-act="redo"[^>]*disabled=""/);
  assert.match(html, /data-act="recover-duplicate"/);
  assert.match(html, /data-act="table-rule"/);
  assert.match(html, /data-act="open-bluffs"/);
});

test("the night podium renders the BMR/SnV outcome controls without local rule math", () => {
  const state = baseNight(2);
  const step = currentStepFor(state, "imp");

  step.bmr = true;
  step.sv = false;
  step.canKill = true;
  step.targetMode = "two";
  step.minTargets = 2;
  step.maxTargets = 2;
  const { html } = renderRoom(state);

  assert.match(html, /data-bmr-outcome=""/);
  assert.match(html, new RegExp(t("bmrOutcome")));
  assert.match(html, /data-bmr-decision="marking"/);
  assert.match(html, new RegExp(`data-bmr-death="${step.key}"`));
  assert.match(html, /data-bmr-deaths=""/);
  assert.match(html, /data-act="complete"/);
});

test("the Tinker outcome offers die or live and never the generic death marking", () => {
  const state = baseNight(2);
  const step = currentStepFor(state, "imp");

  step.roleId = "tinker";
  step.bmr = true;
  step.canKill = true;
  step.targetMode = "one-any";
  step.minTargets = 1;
  step.maxTargets = 1;
  const { html } = renderRoom(state);

  assert.match(html, /data-bmr-decision="tinker"/);
  assert.match(html, /data-tinker-decision="die"/);
  assert.match(html, /data-tinker-decision="live"/);
  assert.doesNotMatch(html, /data-bmr-decision="marking"/);
});

test("a BMR role choice renders the role decision block and the grandmother-return action", () => {
  const state = baseNight(2);
  const step = currentStepFor(state, "imp");

  step.bmr = true;
  step.canResurrect = true;
  step.roleChoices = ["imp", "chef"];
  state.players["2"]!.alive = false;
  const { html } = renderRoom(state);

  assert.match(html, /data-bmr-decision="role"/);
  assert.match(html, new RegExp(`data-bmr-role="${step.key}"`));
  assert.match(html, /data-bmr-resurrect="[^"]*"/);
  assert.match(html, new RegExp(t("bmrRoleChoice")));
});

test("the queue, timer and game log utilities render their production controls", () => {
  const state = baseNight(1);
  const fake = fakePorts({ state });
  const timerValues: Array<number | null> = [];
  const queue = renderToStaticMarkup(createElement(TableQueuePanel, { state, ports: fake.ports }));

  const timer = renderToStaticMarkup(
    createElement(TableTimerPanel, {
      state,
      ports: fake.ports,
      drafts: { timerEnd: null, setTimerEnd: (value) => timerValues.push(value) },
    }),
  );

  const log = renderToStaticMarkup(
    createElement(TableGameLog, { state, ports: fake.ports, previewCount: 8 }),
  );

  assert.match(queue, /data-panel="queue"/);
  assert.match(queue, /data-act="show-order"[^>]*aria-expanded="false"/);
  assert.match(queue, new RegExp(`aria-label="${t("queue")}"`));
  assert.match(timer, /data-panel="timer"/);
  assert.match(timer, /data-countdown=""/);
  assert.match(timer, /data-act="timer-start"/);
  assert.match(timer, /data-act="timer-stop"/);
  assert.match(log, /data-log=""/);
  assert.match(log, /data-log-filter="night"/);
  assert.match(log, /data-log-filter="day"/);
  assert.match(log, /data-log-filter="death"/);
  assert.equal(timerValues.length, 0);
});

test("the room renders the focus selectors its handoff controls use", () => {
  const state = baseNight(2);
  const { html } = renderRoom(state);

  assert.match(html, /data-table-seat="1"/);
  assert.match(html, /data-table-seat="2"/);
  assert.match(html, /data-act="complete"/);
});
