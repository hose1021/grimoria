import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { act, createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import type { CommandInput } from "../../../../core/commands/contracts.ts";
import type { DispatchResult } from "../../../../core/commands/result.ts";
import type { HistoryOutcome, PreviewOutcome } from "../../../ports.ts";
import type { CorrectionDraft } from "../../../screens/table/helpers.ts";
import { toPreviewOutcome } from "../../../screens/table/helpers.ts";
import { previewOnState } from "../../../../application/dispatch/preview.ts";
import type { PrivateReveal } from "../../../../core/model/reveal.ts";
import { troubleBrewingScript } from "../../../../core/model/scripts.ts";
import { createGame } from "../../../../core/model/state.ts";
import type { GameState, Role, RoleId } from "../../../../core/model/types.ts";
import { roleTeam } from "../../../../core/model/rules.ts";
import { setUiLang, t, teamText } from "../../../i18n/strings.ts";
import { createTableController } from "./controller.ts";
import type { TableController, TableRunResult } from "./controller.ts";
import { initialCorrectionDraft } from "./table-day.ts";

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

    return loadModule(target);
  };

  const execute = new Function("require", "module", "exports", output);

  execute(localRequire, module, module.exports);

  return exportsObject;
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
    dispatch(command: CommandInput): DispatchResult;
    preview(command: CommandInput): PreviewOutcome;
  };
  history: {
    undo(): HistoryOutcome;
    redo(): HistoryOutcome;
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

interface ExecutionTestProps {
  state: GameState;
  ports: FakePorts;
  controller: TableController;
  executeTarget: string;
  onExecuteTarget(value: string): void;
  executeSurvives: boolean;
  onExecuteSurvives(value: boolean): void;
  preview: PreviewOutcome | null;
  endPreview: PreviewOutcome | null;
  onResult(result: TableRunResult): void;
}

interface CorrectionTestProps {
  state: GameState;
  ports: FakePorts;
  controller: TableController;
  initial: CorrectionDraft;
  onClose(): void;
  onResult(result: TableRunResult): void;
}

interface PickerTestProps {
  state: GameState;
  ports: FakePorts;
  onShowReveal(reveal: PrivateReveal): void;
  onClose(): void;
}

interface SeatPanelTestProps {
  state: GameState;
  ports: FakePorts;
  controller: TableController;
  playerId: string;
  executeTarget: string;
  onExecuteTarget(value: string): void;
  onExecuteSurvives(value: boolean): void;
  onResult(result: TableRunResult): void;
  onOpenCorrection(playerId: string): void;
  onShowCard(playerId: string): void;
  onClose(): void;
}

const roomModule = loadModule(
  join(SRC, "ui", "partitura", "screens", "table", "TableDayScreen.tsx"),
);

const shellModule = loadModule(join(SRC, "ui", "partitura", "shell", "PartituraShell.tsx"));

const podiumModule = loadModule(
  join(SRC, "ui", "partitura", "screens", "table", "TableDayPodium.tsx"),
);

// SAFETY: the loaded modules export these components with the named props used in the test.
const PartituraTableDayScreen =
  roomModule.PartituraTableDayScreen as ComponentType<ScreenTestProps>;

// SAFETY: the loaded shell component accepts ports, path and children.
const PartituraShell = shellModule.PartituraShell as ComponentType<ShellTestProps>;

// SAFETY: the loaded podium module exports the day execution panel.
const TableDayExecution = podiumModule.TableDayExecution as ComponentType<ExecutionTestProps>;

// SAFETY: the loaded podium module exports the correction form.
const TableCorrectionForm = podiumModule.TableCorrectionForm as ComponentType<CorrectionTestProps>;

// SAFETY: the loaded podium module exports the generic reveal picker.
const TableRevealPicker = podiumModule.TableRevealPicker as ComponentType<PickerTestProps>;

// SAFETY: the loaded podium module exports the seat panel.
const TableDaySeatPanel = podiumModule.TableDaySeatPanel as ComponentType<SeatPanelTestProps>;

const ROLE_NAMES = {
  chef: "Chef",
  empath: "Empath",
  soldier: "Soldier",
  poisoner: "Poisoner",
  imp: "Imp",
  slayer: "Slayer",
  virgin: "Virgin",
  artist: "Artist",
  vortox: "Vortox",
  amnesiac: "Amnesiac",
  savant: "Savant",
  gossip: "Gossip",
  goblin: "Goblin",
  juggler: "Juggler",
  sweetheart: "Sweetheart",
  klutz: "Klutz",
  moonchild: "Moonchild",
  fisherman: "Fisherman",
  alsaahir: "Alsaahir",
  tinker: "Tinker",
  pacifist: "Pacifist",
  mathematician: "Mathematician",
  cerenovus: "Cerenovus",
  eviltwin: "Evil Twin",
  mayor: "Mayor",
  mutant: "Mutant",
  harpy: "Harpy",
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

function allowed(command: CommandInput): DispatchResult {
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

type ShimListener = (event: ShimDispatchEvent) => void;

interface ShimNativeEvent {
  type: string;
  target: ShimNode;
  srcElement: ShimNode;
  bubbles: boolean;
  cancelable: boolean;
  defaultPrevented: boolean;
  eventPhase: number;
  timeStamp: number;
  isTrusted: boolean;
  button: number;
  buttons: number;
  detail: number;
  clientX: number;
  clientY: number;
  preventDefault(): void;
  stopPropagation(): void;
  persist(): void;
}

interface ShimDispatchEvent extends ShimNativeEvent {
  currentTarget: ShimNode;
  nativeEvent: ShimNativeEvent;
}

class ShimNode {
  nodeType: number;
  nodeName: string;
  nodeValue = "";
  childNodes: ShimNode[] = [];
  parentNode: ShimNode | null = null;
  ownerDocument: ShimDocument | null = null;
  tagName = "";
  className = "";
  value = "";
  selected = false;
  defaultSelected = false;
  disabled = false;
  readonly style = {
    setProperty(_name: string, _value: string): void {},
    removeProperty(_name: string): void {},
  };
  readonly dataset: Record<string, string> = {};
  private readonly attributes = new Map<string, string>();
  private readonly listeners = new Map<string, Set<ShimListener>>();

  constructor(nodeType: number, nodeName: string) {
    this.nodeType = nodeType;
    this.nodeName = nodeName;
  }

  get firstChild(): ShimNode | null {
    return this.childNodes[0] ?? null;
  }

  get lastChild(): ShimNode | null {
    return this.childNodes[this.childNodes.length - 1] ?? null;
  }

  get nextSibling(): ShimNode | null {
    if (!this.parentNode) return null;
    const index = this.parentNode.childNodes.indexOf(this);

    return this.parentNode.childNodes[index + 1] ?? null;
  }

  get previousSibling(): ShimNode | null {
    if (!this.parentNode) return null;
    const index = this.parentNode.childNodes.indexOf(this);

    return this.parentNode.childNodes[index - 1] ?? null;
  }

  get textContent(): string {
    if (this.nodeType === 3) return this.nodeValue;
    let text = "";

    for (const child of this.childNodes) text += child.textContent;

    return text;
  }

  set textContent(value: string) {
    if (this.nodeType === 3) {
      this.nodeValue = String(value);

      return;
    }

    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];

    if (String(value) !== "") this.appendChild(this.makeText(String(value)));
  }

  get children(): ShimNode[] {
    return this.childNodes.filter((child) => child.nodeType === 1);
  }

  get options(): ShimNode[] {
    return this.childNodes.filter((child) => child.nodeType === 1 && child.nodeName === "OPTION");
  }

  appendChild(child: ShimNode): ShimNode {
    if (child.parentNode) child.parentNode.removeChild(child);
    child.parentNode = this;

    if (child.ownerDocument === null) child.ownerDocument = this.ownerDocument;
    this.childNodes.push(child);

    return child;
  }

  insertBefore(child: ShimNode, reference: ShimNode | null): ShimNode {
    if (child.parentNode) child.parentNode.removeChild(child);
    const index = reference ? this.childNodes.indexOf(reference) : -1;

    if (index === -1) this.childNodes.push(child);
    else this.childNodes.splice(index, 0, child);
    child.parentNode = this;

    if (child.ownerDocument === null) child.ownerDocument = this.ownerDocument;

    return child;
  }

  removeChild(child: ShimNode): ShimNode {
    const index = this.childNodes.indexOf(child);

    if (index >= 0) {
      this.childNodes.splice(index, 1);
      child.parentNode = null;
    }

    return child;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, String(value));
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  addEventListener(type: string, listener: ShimListener): void {
    const set = this.listeners.get(type) ?? new Set<ShimListener>();

    set.add(listener);
    this.listeners.set(type, set);
  }

  removeEventListener(type: string, listener: ShimListener): void {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event: ShimDispatchEvent): boolean {
    const listeners = this.listeners.get(event.type);

    if (listeners) {
      for (const listener of listeners) listener(event);
    }

    return true;
  }

  getBoundingClientRect() {
    return { width: 390, height: 494, top: 0, left: 0 };
  }

  focus(): void {}

  contains(node: ShimNode): boolean {
    let current: ShimNode | null = node;

    while (current) {
      if (current === this) return true;
      current = current.parentNode;
    }

    return false;
  }

  protected makeText(value: string): ShimNode {
    const node = new ShimNode(3, "#text");

    node.ownerDocument = this.ownerDocument;
    node.nodeValue = value;

    return node;
  }
}

class ShimDocument extends ShimNode {
  activeElement: ShimNode | null = null;
  hidden = false;
  visibilityState = "visible";
  defaultView: ShimWindow | null = null;

  constructor() {
    super(9, "#document");
    this.ownerDocument = this;
  }

  createElement(tag: string): ShimNode {
    const node = new ShimNode(1, tag.toUpperCase());

    node.ownerDocument = this;
    node.tagName = node.nodeName;

    return node;
  }

  createElementNS(_namespace: string, tag: string): ShimNode {
    return this.createElement(tag);
  }

  createTextNode(text: string): ShimNode {
    return this.makeText(text);
  }

  createComment(text: string): ShimNode {
    const node = new ShimNode(8, "#comment");

    node.ownerDocument = this;
    node.nodeValue = text;

    return node;
  }

  querySelector(_selector: string): ShimNode | null {
    return null;
  }

  querySelectorAll(_selector: string): ShimNode[] {
    return [];
  }
}

class ShimWindow {
  readonly document: ShimDocument;
  readonly HTMLIFrameElement = class {};

  constructor(document: ShimDocument) {
    this.document = document;
  }

  addEventListener(_type: string, _listener: () => void): void {}

  removeEventListener(_type: string, _listener: () => void): void {}
}

interface TestRoot {
  render(node: ReactNode): void;
  unmount(): void;
}

interface ReactDomClient {
  createRoot(container: ShimNode): TestRoot;
}

function createTestRoot(container: ShimNode): TestRoot {
  const client: ReactDomClient = requireFromTest("react-dom/client");

  return client.createRoot(container);
}

type TestAnimationFrame = (callback: (time: number) => void) => number;

type TestGlobalValue = ShimDocument | ShimWindow | TestAnimationFrame | (() => void) | boolean;

function defineGlobalValue(name: string, value: TestGlobalValue): void {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

function installTestDom() {
  const document = new ShimDocument();
  const windowObj = new ShimWindow(document);

  document.defaultView = windowObj;

  const saved: Array<[string, PropertyDescriptor | undefined]> = [
    ["document", Object.getOwnPropertyDescriptor(globalThis, "document")],
    ["window", Object.getOwnPropertyDescriptor(globalThis, "window")],
    ["requestAnimationFrame", Object.getOwnPropertyDescriptor(globalThis, "requestAnimationFrame")],
    ["cancelAnimationFrame", Object.getOwnPropertyDescriptor(globalThis, "cancelAnimationFrame")],
    [
      "IS_REACT_ACT_ENVIRONMENT",
      Object.getOwnPropertyDescriptor(globalThis, "IS_REACT_ACT_ENVIRONMENT"),
    ],
  ];

  defineGlobalValue("document", document);
  defineGlobalValue("window", windowObj);
  defineGlobalValue("requestAnimationFrame", (callback: (time: number) => void) => {
    callback(0);

    return 0;
  });
  defineGlobalValue("cancelAnimationFrame", () => {});
  defineGlobalValue("IS_REACT_ACT_ENVIRONMENT", true);

  const container = document.createElement("div");

  document.appendChild(container);

  return {
    container,
    restore() {
      for (const [name, descriptor] of saved) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    },
  };
}

function findByAttribute(node: ShimNode, name: string, value?: string): ShimNode | null {
  if (
    node.getAttribute(name) !== null &&
    (value === undefined || node.getAttribute(name) === value)
  )
    return node;

  for (const child of node.childNodes) {
    const found = findByAttribute(child, name, value);

    if (found) return found;
  }

  return null;
}

async function clickElement(container: ShimNode, target: ShimNode): Promise<void> {
  const nativeEvent: ShimNativeEvent = {
    type: "click",
    target,
    srcElement: target,
    bubbles: true,
    cancelable: true,
    defaultPrevented: false,
    eventPhase: 3,
    timeStamp: Date.now(),
    isTrusted: true,
    button: 0,
    buttons: 0,
    detail: 1,
    clientX: 0,
    clientY: 0,
    preventDefault() {
      this.defaultPrevented = true;
    },
    stopPropagation() {},
    persist() {},
  };

  await act(async () => {
    container.dispatchEvent({
      ...nativeEvent,
      nativeEvent,
      currentTarget: container,
    });
  });
}

interface FakePortsOptions {
  state: GameState;
  prefs?: Map<string, string>;
  handedOff?: boolean;
  beginHandoff?: boolean;
  returnHandoff?: boolean;
  duplicateSave?: boolean;
  roles?: Role[];
}

function fakePorts(options: FakePortsOptions) {
  const prefs = options.prefs ?? new Map<string, string>();
  const interrupts = new Set<() => void>();
  const previewed: CommandInput[] = [];
  const dispatched: CommandInput[] = [];
  let previewCounter = 0;
  const allRoles = options.roles ?? [];

  const snapshot = {
    state: options.state,
    gameRevision: 0,
    viewVersion: 1,
    save: { status: "saved" },
    duplicateSave: options.duplicateSave,
  };

  const ports = {
    previewDuplicateCopy: () => null,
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
      getSnapshot: () => snapshot,
      exportGame: () => "",
    },
    roles: {
      all: () => allRoles,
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
      undo: (): HistoryOutcome => ({ ok: true }),
      redo: (): HistoryOutcome => ({ ok: true }),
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

function baseDay(count = 5, roles?: RoleId[]): GameState {
  const game = createGame(count);
  const fallback: RoleId[] = ["chef", "empath", "soldier", "poisoner", "imp"];

  game.script = troubleBrewingScript();
  game.scriptId = "tb";
  game.phase = "day";
  game.day.number = 1;
  game.night.number = 1;

  game.order.forEach((id, index) => {
    const roleId = roles?.[index] ?? fallback[index % fallback.length] ?? "soldier";
    const player = game.players[id];

    if (!player) return;
    player.roleId = roleId;
    player.shownRoleId = roleId;
    player.claimed = true;
    player.name = "P" + player.seat;
  });

  return game;
}

function renderRoom(state: GameState, options: Partial<FakePortsOptions> = {}) {
  const fake = fakePorts({ state, ...options });

  const html = renderToStaticMarkup(
    createElement(
      PartituraShell,
      { ports: fake.ports, path: "/table" },
      createElement(PartituraTableDayScreen, { ports: fake.ports }),
    ),
  );

  return { html, ...fake };
}

function controllerFor(fake: ReturnType<typeof fakePorts>) {
  return createTableController({
    commands: fake.ports.commands,
    history: fake.ports.history,
    game: {
      getSnapshot: () => ({ state: fake.ports.game.getSnapshot().state }),
      exportGame: () => "",
    },
    notes: fake.ports.notes,
    prefs: fake.ports.prefs,
  });
}

test("the day room keeps one main/h1/live region and exposes the shipped day path", () => {
  const state = baseDay(5);

  state.players["4"]!.alive = false;
  state.players["4"]!.voteToken = true;
  state.day.voteCounts = { "2": 2 };
  const { html } = renderRoom(state);

  assert.equal((html.match(/<main[\s>]/g) ?? []).length, 1, "one main landmark");
  assert.equal((html.match(/<h1[\s>]/g) ?? []).length, 1, "one h1 heading");
  assert.equal((html.match(/role="status"/g) ?? []).length, 1, "one polite live region");
  assert.match(html, /class="pt-skip-link" href="#partitura-main"/);
  assert.equal((html.match(/data-table-seat="/g) ?? []).length, 5);
  assert.match(html, /data-day-execution=""/);
  assert.match(html, /data-table-execute-target=""/);
  assert.match(html, /<option value="2">P2<\/option>/);
  assert.match(html, /<option value=""[^>]*>No execution<\/option>/);
  assert.match(html, /data-table-vote-row="2"/);
  assert.match(html, /data-table-vote-count="2"[^>]*value="2"/);
  assert.match(html, /data-table-vote-saved="2">Saved: 2 votes</);
  assert.match(html, /data-table-dead-vote="4"[^>]*aria-pressed="false"/);
  assert.match(html, /data-act="execute"[^>]*disabled=""/);
  assert.match(html, /data-act="end-day"/);
  assert.doesNotMatch(html, /data-partitura-table-over=/);
  assert.doesNotMatch(html, /data-act="nominate"/);
  assert.doesNotMatch(html, /data-act="record-votes"/);
  assert.doesNotMatch(html, /data-act="open-nominations"/);
  assert.doesNotMatch(html, /data-table-nomination/);
});

test("the Pacifist survival control and execute preview come from the engine", () => {
  const state = baseDay(6, ["pacifist", "chef", "empath", "soldier", "poisoner", "imp"]);
  const fake = fakePorts({ state });
  const controller = controllerFor(fake);

  const preview = fake.ports.commands.preview({
    type: "executeByDecision",
    payload: { playerId: "2", options: { survives: true } },
  });

  const html = renderToStaticMarkup(
    createElement(TableDayExecution, {
      state,
      ports: fake.ports,
      controller,
      executeTarget: "2",
      onExecuteTarget: () => {},
      executeSurvives: true,
      onExecuteSurvives: () => {},
      preview,
      endPreview: null,
      onResult: () => {},
    }),
  );

  assert.match(html, /data-table-exec-survives=""/);
  assert.match(html, /data-day-outcome=""/);
  assert.match(html, /Consequences \(preview\)/);
  assert.match(html, /data-act="execute"(?![^>]*disabled="")[^>]*>/);
  assert.equal(
    fake.previewed.some(
      (command) =>
        command.type === "executeByDecision" &&
        command.payload.playerId === "2" &&
        command.payload.options?.survives === true,
    ),
    true,
  );
});

test("the day-help forms come from the production form list and Amnesiac is a hint only", () => {
  const state = baseDay(15, [
    "virgin",
    "slayer",
    "artist",
    "vortox",
    "amnesiac",
    "savant",
    "gossip",
    "goblin",
    "juggler",
    "sweetheart",
    "klutz",
    "moonchild",
    "fisherman",
    "alsaahir",
    "tinker",
  ]);

  state.players["10"]!.alive = false;
  state.players["10"]!.deadAt = { phase: "day", number: 1 };
  state.deaths.push({
    id: "death-sweetheart",
    playerId: "10",
    roleId: "sweetheart",
    cause: "execution",
    phase: "day",
    number: 1,
    at: "2026-01-01T00:00:00.000Z",
  });
  state.players["11"]!.alive = false;
  state.players["11"]!.deadAt = { phase: "day", number: 1 };
  state.players["12"]!.alive = false;
  state.players["12"]!.deadAt = { phase: "day", number: 1 };
  state.mastermind = { active: true };
  state.script.roles = [...state.script.roles, "gossip", "tinker"];
  const { html } = renderRoom(state);

  for (const form of [
    "virgin",
    "slayer",
    "artist",
    "amnesiac",
    "savant",
    "gossip",
    "goblin",
    "juggler",
    "sweetheart",
    "klutz",
    "moonchild",
    "fisherman",
    "alsaahir",
  ]) {
    assert.match(html, new RegExp(`data-day-form="${form}"`), form + " form");
  }

  assert.match(html, /data-virgin-form=""/);
  assert.match(html, /data-virgin-nominator=""/);
  assert.match(html, /data-virgin-spy=""/);
  assert.match(html, /data-virgin="1"/);
  assert.match(html, /data-slayer-target=""/);
  assert.match(html, /data-artist-question=""/);
  assert.match(html, /data-artist-vortox=""/);
  assert.match(html, /data-fisherman-advice=""/);
  assert.match(html, /data-alsaahir-panel=""/);
  assert.match(html, /data-day-savant="6"/);
  assert.match(html, /data-day-savant="6" data-savant-hint="savantVortoxHint"/);
  assert.match(html, new RegExp(t("savantVortoxHint")));
  assert.match(html, /data-day-goblin="8"/);
  assert.match(html, /data-day-juggler="9"/);
  assert.match(html, /data-day-moonchild=""/);
  assert.match(html, /data-day-klutz=""/);
  assert.match(html, /data-day-sweetheart=""/);
  assert.match(html, /data-day-sweetheart-target=""/);
  assert.match(html, /data-act="day-sweetheart-choice"[^>]*disabled=""/);
  assert.match(html, /data-day-mastermind=""/);
  assert.match(html, new RegExp(t("mastermindActive")));

  const amnesiac = html.match(/data-day-amnesiac="5"[\s\S]*?<\/div>/)?.[0] ?? "";

  assert.match(amnesiac, new RegExp(t("amnesiacHint")));
  assert.doesNotMatch(amnesiac, /<button|data-act=/, "the Amnesiac panel dispatches nothing");
});

test("the host actions are gated by the production host-action list", () => {
  const state = baseDay(5);

  state.players["2"]!.roleId = "mathematician";
  state.players["2"]!.shownRoleId = "mathematician";
  state.players["3"]!.roleId = "tinker";
  state.players["3"]!.shownRoleId = "tinker";
  state.script.roles = [...state.script.roles, "tinker"];
  state.abnormal = [];
  const { html } = renderRoom(state);

  assert.match(html, /data-partitura-day-host-actions=""/);
  assert.match(html, /data-abnormal-panel=""/);
  assert.match(html, /data-abnormal-player=""/);
  assert.match(html, /data-act="record-abnormal"[^>]*disabled=""/);
  assert.match(html, /data-tinker-day=""/);
  assert.match(html, /data-act="tinker-day-death"/);
  assert.doesNotMatch(html, /data-manual-winner=/);

  const manual = baseDay(5);

  manual.script.manualOnly = true;
  const manualHtml = renderRoom(manual).html;

  assert.match(manualHtml, /data-manual-winner=""/);
  assert.match(manualHtml, /data-winner-team=""/);
  assert.match(manualHtml, /data-act="declare-winner"/);
  assert.doesNotMatch(manualHtml, /data-partitura-day-help=""/, "a manual script hides role forms");
});

test("a Cerenovus madness review renders the engine verdict options", () => {
  const state = baseDay(5);

  state.players["4"]!.roleId = "cerenovus";
  state.players["4"]!.shownRoleId = "cerenovus";
  state.effects.push({
    id: "eff-madness-cerenovus",
    kind: "madness",
    madness: "cerenovus",
    roleId: "chef",
    sourceId: "4",
    targetId: "1",
    start: { phase: "day", number: 1 },
    expires: { phase: "night", number: 2 },
    active: true,
  });
  const { html } = renderRoom(state);

  assert.match(html, /data-madness-review=""/);
  assert.match(html, /data-madness-player="1"/);
  assert.match(html, /data-madness-status="pending"/);
  assert.match(html, /data-cerenovus-verdict="met"/);
  assert.match(html, /data-cerenovus-verdict="failed"/);
  assert.match(html, new RegExp(t("ui.cerenovusMet")));
  assert.match(html, new RegExp(t("ui.cerenovusFailed")));
});

test("the over panel uses the engine winner and review state", () => {
  const state = baseDay(5, ["mayor", "chef", "soldier", "poisoner", "imp"]);

  state.phase = "over";
  state.winner = { team: "good", reason: "mayor" };
  const closed = renderRoom(state).html;

  assert.match(closed, /data-partitura-table-over=""/);
  assert.match(closed, /data-win-reason="mayor"/);
  assert.match(closed, new RegExp(t("winReason.mayor")));
  assert.match(closed, /data-act="review"/);
  assert.doesNotMatch(closed, /data-table-review=""/);
  assert.match(closed, new RegExp(t("reviewHidden")));

  state.reviewOpen = true;
  const open = renderRoom(state).html;

  assert.match(open, /data-table-review=""/);
  assert.equal((open.match(/data-table-review-player="/g) ?? []).length, 5);
  assert.match(open, /data-table-review-player="1"[\s\S]*?Mayor/);
  assert.doesNotMatch(open, /data-act="review"/);

  for (const reason of ["vortox", "evil-twin", "mastermind", "demon-dead"]) {
    state.winner = { team: "good", reason };
    const html = renderRoom(state).html.replaceAll("&#x27;", "'").replaceAll("&quot;", '"');

    assert.match(html, new RegExp(`data-win-reason="${reason}"`));
    assert.equal(html.includes(t("winReason." + reason)), true, reason + " reason text");
  }

  state.winner = { team: "evil", reason: "manual" };
  const declared = renderRoom(state).html;

  assert.match(declared, new RegExp(t("winnerEvil")));
  assert.match(declared, /data-win-reason="manual"/);
});

test("the over panel opens the correction form and close returns to the over panel", async () => {
  const state = baseDay(5, ["mayor", "chef", "soldier", "poisoner", "imp"]);

  state.phase = "over";
  state.winner = { team: "good", reason: "mayor" };
  const fake = fakePorts({ state });
  const shim = installTestDom();
  const root = createTestRoot(shim.container);

  try {
    await act(async () => {
      root.render(
        createElement(
          PartituraShell,
          { ports: fake.ports, path: "/table" },
          createElement(PartituraTableDayScreen, { ports: fake.ports }),
        ),
      );
    });

    assert.ok(findByAttribute(shim.container, "data-partitura-table-over"));
    assert.equal(findByAttribute(shim.container, "data-table-correction"), null);

    const correctionButton = findByAttribute(shim.container, "data-act", "open-correction");

    assert.ok(correctionButton);
    await clickElement(shim.container, correctionButton);

    assert.ok(findByAttribute(shim.container, "data-table-correction"));
    assert.equal(findByAttribute(shim.container, "data-partitura-table-over"), null);
    assert.equal(shim.container.textContent.includes(t("correction")), true);

    const closeButton = findByAttribute(shim.container, "data-act", "close-correction");

    assert.ok(closeButton);
    await clickElement(shim.container, closeButton);

    assert.ok(findByAttribute(shim.container, "data-partitura-table-over"));
    assert.equal(findByAttribute(shim.container, "data-table-correction"), null);
  } finally {
    await act(async () => {
      root.unmount();
    });
    shim.restore();
  }
});

test("the day room never computes a winner locally", () => {
  const state = baseDay(5);

  state.phase = "day";
  state.players["5"]!.alive = false;
  state.winner = null;
  const noWinner = renderRoom(state).html;

  assert.doesNotMatch(noWinner, /data-partitura-table-over=/);
  assert.match(noWinner, /data-day-execution=""/);

  state.winner = { team: "good", reason: "demon-dead" };
  state.day.execution = {
    playerId: "5",
    cause: "execution",
    at: "2026-01-01T00:00:00.000Z",
    deathId: "death-5",
  };
  const executor = renderRoom(state).html;

  assert.match(executor, /data-win-reason="demon-dead"/);
  assert.match(executor, new RegExp(t("winReason.demon-executed")));
});

test("the correction form offers twin, every correction kind and claim recovery", () => {
  const state = baseDay(5, ["eviltwin", "chef", "soldier", "poisoner", "imp"]);

  state.players["1"]!.team = "evil";
  const fake = fakePorts({ state });
  const controller = controllerFor(fake);
  const initial = initialCorrectionDraft(state, "1");

  const html = renderToStaticMarkup(
    createElement(TableCorrectionForm, {
      state,
      ports: fake.ports,
      controller,
      initial: { ...initial, kind: "twin" },
      onClose: () => {},
      onResult: () => {},
    }),
  );

  assert.match(html, /data-table-correction=""/);
  assert.match(html, /data-correct="player"/);
  assert.match(html, /data-correct="kind"/);
  assert.match(html, /<option value="twin"[^>]*>Twin partner<\/option>/);
  assert.match(html, /data-correct="twin-value"/);
  assert.match(html, /<option value="2">2 · P2<\/option>/);
  assert.doesNotMatch(html, /<option value="1">/);
  assert.match(html, /data-correct="reason"/);
  assert.match(html, /data-act="apply-correction"/);
  assert.match(html, /data-act="recover-claim"[^>]*disabled=""/);

  const clear = renderToStaticMarkup(
    createElement(TableCorrectionForm, {
      state,
      ports: fake.ports,
      controller,
      initial: { ...initial, kind: "clear-winner", reason: "rollback" },
      onClose: () => {},
      onResult: () => {},
    }),
  );

  assert.match(clear, new RegExp(t("reviewHidden")));
  assert.match(clear, /data-act="recover-claim"(?![^>]*disabled="")[^>]*>/);

  const plain = initialCorrectionDraft(state, "2");

  const plainHtml = renderToStaticMarkup(
    createElement(TableCorrectionForm, {
      state,
      ports: fake.ports,
      controller,
      initial: plain,
      onClose: () => {},
      onResult: () => {},
    }),
  );

  assert.doesNotMatch(plainHtml, /<option value="twin">/);
});

test("the generic reveal picker offers placard, alignment, roles, players and recipient", () => {
  const state = baseDay(5);

  const roles = [
    { id: "imp", name: "Imp", team: "demon" as const, edition: "tb" as const },
    { id: "chef", name: "Chef", team: "townsfolk" as const, edition: "tb" as const },
  ];

  const fake = fakePorts({ state, roles });

  const html = renderToStaticMarkup(
    createElement(TableRevealPicker, {
      state,
      ports: fake.ports,
      onShowReveal: () => {},
      onClose: () => {},
    }),
  );

  assert.match(html, /data-reveal-picker=""/);
  assert.match(html, /data-reveal-placard=""/);
  assert.match(html, /data-reveal-alignment=""/);
  assert.match(html, /data-reveal-role=""/);
  assert.match(html, /data-reveal-player=""/);
  assert.match(html, /data-reveal-recipient=""/);
  assert.match(html, new RegExp(t("reveal.placard.selected-you")));
  assert.match(html, /<option value="chef">Chef<\/option>/);
  assert.match(html, /<option value="imp">Imp<\/option>/);
  assert.match(html, /data-act="reveal-show"[^>]*disabled=""/);
  assert.match(html, new RegExp(t("reveal.empty")));
  assert.match(html, /data-act="reveal-add-role"/);
  assert.match(html, /data-act="reveal-add-player"/);
});

test("the seat panel wires private card, correction and execution selection", () => {
  const state = baseDay(5);
  const fake = fakePorts({ state });
  const controller = controllerFor(fake);

  const html = renderToStaticMarkup(
    createElement(TableDaySeatPanel, {
      state,
      ports: fake.ports,
      controller,
      playerId: "2",
      executeTarget: "",
      onExecuteTarget: () => {},
      onExecuteSurvives: () => {},
      onResult: () => {},
      onOpenCorrection: () => {},
      onShowCard: () => {},
      onClose: () => {},
    }),
  );

  assert.match(html, /data-table-seat-panel="2"/);
  assert.match(html, /data-act="show-card"/);
  assert.match(html, /data-act="open-correction"/);
  assert.match(html, /data-act="select-for-execution"[^>]*aria-pressed="false"/);
  assert.match(html, new RegExp(t("ui.selectForExecution")));
  assert.match(html, /data-act="table-rule"/);
  assert.match(html, /data-act="player-role"/);
  assert.doesNotMatch(html, /data-traveller-exile=""/);
});

test("the seat panel offers traveller exile only in day for a living traveller", () => {
  const state = baseDay(5);

  state.players["1"]!.roleId = "beggar";
  state.players["1"]!.shownRoleId = "beggar";
  const fake = fakePorts({ state });
  const controller = controllerFor(fake);

  const props = {
    state,
    ports: fake.ports,
    controller,
    playerId: "1",
    executeTarget: "",
    onExecuteTarget: () => {},
    onExecuteSurvives: () => {},
    onResult: () => {},
    onOpenCorrection: () => {},
    onShowCard: () => {},
    onClose: () => {},
  };

  const html = renderToStaticMarkup(createElement(TableDaySeatPanel, props));

  assert.match(html, /data-traveller-exile=""/);
  assert.match(html, /data-exile-outcome=""/);
  assert.match(html, /<option value="death"[^>]*>/);
  assert.match(html, /<option value="survives"[^>]*>/);
  assert.match(html, /<option value="failed"[^>]*>/);
  assert.match(html, /data-act="exile-traveller"/);
  assert.doesNotMatch(html, /data-act="select-for-execution"/);

  state.players["1"]!.alive = false;
  assert.doesNotMatch(
    renderToStaticMarkup(createElement(TableDaySeatPanel, props)),
    /data-traveller-exile=""/,
  );

  const nightState = baseDay(5);

  nightState.players["1"]!.roleId = "beggar";
  nightState.players["1"]!.shownRoleId = "beggar";
  nightState.phase = "night";
  assert.doesNotMatch(
    renderToStaticMarkup(createElement(TableDaySeatPanel, { ...props, state: nightState })),
    /data-traveller-exile=""/,
    "night never offers exile",
  );
});

test("the day tools, over panel and chronicle expose backup and new-game controls", () => {
  const state = baseDay(5);

  const { html } = renderRoom(state, { duplicateSave: true });

  assert.match(html, /data-table-tools=""/);
  assert.match(html, /data-act="menu"/);
  assert.match(html, /data-act="roster"/);
  assert.match(html, /data-act="recover-duplicate"/);
  assert.match(html, /data-act="undo"/);

  state.phase = "over";
  state.winner = { team: "good", reason: "mayor" };
  state.reviewOpen = true;
  state.log.push({
    id: "log-1",
    at: "2026-01-01T00:00:00.000Z",
    phase: "day",
    kind: "day",
    title: "Day log",
    detail: "Detail",
    playerId: null,
    secret: false,
    phaseCode: "day",
    phaseNumber: 1,
  });
  const over = renderRoom(state).html;

  assert.match(over, /data-partitura-table-over=""/);
  assert.match(over, /data-act="new-game"/);
  assert.match(over, /data-act="export"/);
  assert.match(over, /data-log=""/);
  assert.match(over, /data-log-group="Day 1"/);
});

test("a reload with an active table handoff opens covered in the day room", () => {
  const state = baseDay(5);
  const { html } = renderRoom(state, { handedOff: true });

  assert.match(html, /data-table-covered=""/);
  assert.match(html, /data-table-handoff-return=""/);
  assert.match(html, /hidden=""[^>]*data-table-console=""/);
  assert.match(html, new RegExp(t("tableHandoffReturn")));
});

test("the day room follows the candidate-3 cue strip, grid and podium structure", () => {
  const state = baseDay(5);

  state.players["4"]!.alive = false;
  state.players["4"]!.voteToken = true;
  const { html } = renderRoom(state);

  assert.match(html, /data-table-room-head=""/);
  assert.match(html, /<h1[^>]*id="table-title"[^>]*>Day 1<\/h1>/);
  assert.match(html, /data-table-mode-hint=""/);
  assert.match(html, /data-partitura-table-cue=""/);
  assert.match(html, /data-table-day-cue=""/);
  assert.match(html, /data-table-grid=""/);
  assert.match(html, /data-table-board-col=""/);
  assert.match(html, /data-table-podium-col=""/);
  assert.match(html, /data-table-podium-head=""/);
  assert.match(html, /data-table-podium-tools=""/);
  assert.match(html, /data-table-log-preview=""/);
  assert.match(html, /data-act="open-grimoire-tool"/);
  assert.match(html, /data-act="open-log"/);
  assert.match(html, /data-act="open-timer"/);
  assert.ok(
    html.indexOf('data-partitura-table-cue=""') < html.indexOf('data-table-grid=""'),
    "the day cue strip sits above the grid",
  );
  assert.ok(
    html.indexOf('data-table-board-col=""') < html.indexOf('data-table-podium-col=""'),
    "the board column precedes the podium column",
  );
});

test("the day circle surfaces nominee, cast vote, dead and ghost-vote states", () => {
  const state = baseDay(6);

  state.players["4"]!.alive = false;
  state.players["4"]!.voteToken = true;
  state.players["5"]!.alive = false;
  state.players["5"]!.voteToken = false;
  state.players["6"]!.alive = false;
  state.players["6"]!.voteToken = true;
  state.day.nominations = [
    {
      id: "nom-1",
      nominatorId: "1",
      nomineeId: "2",
      at: "2026-01-01T00:00:00.000Z",
      votes: ["1"],
      deadVoters: ["4"],
      count: 2,
      threshold: 3,
      recorded: false,
    },
  ];
  state.day.activeNominationId = "nom-1";
  state.day.voteCounts = { "3": 2 };
  const { html } = renderRoom(state);

  assert.match(html, /class="pt-seat[^"]*is-selected[^"]*"[^>]*data-table-seat="2"/);
  assert.match(html, /data-table-seat="2"[^>]*data-nominee="true"/);
  assert.match(html, /data-table-seat-badge="nominated"/);
  assert.match(html, /class="pt-seat[^"]*is-on[^"]*"[^>]*data-table-seat="1"/);
  assert.match(html, /data-table-seat="1"[^>]*data-vote="cast"/);
  assert.match(html, /class="pt-seat[^"]*is-on[^"]*is-dead[^"]*"[^>]*data-table-seat="4"/);
  assert.match(html, /data-table-seat="4"[^>]*data-vote="ghost"/);
  assert.match(html, /data-table-seat="4"[^>]*data-ghost-vote="counted"/);
  assert.match(html, /class="pt-seat[^"]*is-off[^"]*is-dead[^"]*"[^>]*data-table-seat="5"/);
  assert.match(html, /data-table-seat="5"[^>]*data-ghost-vote="spent"/);
  assert.match(html, /class="pt-seat[^"]*is-ghost-ready[^"]*is-dead[^"]*"[^>]*data-table-seat="6"/);
  assert.match(html, /data-table-seat="6"[^>]*data-ghost-vote="ready"/);
  assert.match(html, /data-table-seat="3"[^>]*data-vote-count="2"/);
});

test("the over room follows the candidate-3 room and over podium with review and chronicle", () => {
  const state = baseDay(5);

  state.phase = "over";
  state.winner = { team: "good", reason: "mayor" };
  state.reviewOpen = true;
  state.corrections = [
    {
      at: "2026-01-01T00:00:00.000Z",
      playerId: "2",
      reason: "Correct seat",
      kind: "role",
    },
  ];
  const { html } = renderRoom(state);

  assert.match(html, /data-table-room-head=""/);
  assert.match(html, /<h1[^>]*id="table-title"[^>]*>Game over<\/h1>/);
  assert.match(html, /data-table-mode-hint=""/);
  assert.match(html, /data-partitura-table-over=""/);
  assert.match(html, /data-table-over-outcome=""/);
  assert.match(html, /data-win-reason="mayor"/);
  assert.match(html, /data-table-over-review=""/);
  assert.match(html, /data-table-review=""/);
  assert.match(html, /data-table-corrections=""/);
  assert.match(html, /data-log=""/);
  assert.match(html, /data-act="hide-review"/);
});

test("the day room renders the focus selectors its handoff controls use", () => {
  const state = baseDay(5);
  const { html } = renderRoom(state);

  assert.match(html, /data-table-seat="1"/);
  assert.match(html, /data-act="reveal-open"/);
  assert.match(html, /data-act="open-correction"/);
  assert.match(html, /data-act="execute"/);
});
