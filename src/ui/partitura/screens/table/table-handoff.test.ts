import assert from "node:assert/strict";
import test from "node:test";
import {
  beginTableHandoff,
  go,
  onTableHandoffInterrupt,
  returnTableHandoff,
  start,
  tableHandoffActive,
} from "../../../../infrastructure/routing/history-router.ts";
import { TABLE_HANDOFF_FOCUS, focusTableHandoff, watchTableHandoff } from "./table-night.ts";

function installRouterEnvironment(t: test.TestContext) {
  const location = new URL("https://example.test/pocket/table");
  const values = new Map<string, string>();
  const pushed: string[] = [];
  const rendered: string[] = [];
  let storageBroken = false;
  let removalBroken = false;

  const sessionStorage = {
    getItem(key: string) {
      return values.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (storageBroken) throw new Error("storage unavailable");
      values.set(key, value);
    },
    removeItem(key: string) {
      if (removalBroken) throw new Error("storage unavailable");
      values.delete(key);
    },
  };

  const history = {
    pushState(_data: ExternalValue, _title: string, value: string) {
      pushed.push(value);
      location.pathname = value;
    },
    replaceState(_data: ExternalValue, _title: string, value: string) {
      location.pathname = value;
    },
  };

  const window = Object.assign(new EventTarget(), { location, history, sessionStorage });

  for (const [key, value] of Object.entries({ window, document: new EventTarget() })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() =>
      descriptor
        ? Object.defineProperty(globalThis, key, descriptor)
        : Reflect.deleteProperty(globalThis, key),
    );
  }

  start({ root: "/pocket/", handler: (route) => rendered.push(route) });

  return {
    location,
    values,
    pushed,
    rendered,
    window,
    breakWrites() {
      storageBroken = true;
    },
    fixWrites() {
      storageBroken = false;
    },
    breakRemoval() {
      removalBroken = true;
    },
    fixRemoval() {
      removalBroken = false;
    },
  };
}

test("the /table handoff guard latches a boolean and keeps the table until explicit return", (t) => {
  const env = installRouterEnvironment(t);
  let interrupted = 0;
  const unsubscribe = onTableHandoffInterrupt(() => interrupted++);

  t.after(unsubscribe);
  assert.equal(tableHandoffActive(), false);
  assert.equal(beginTableHandoff(), true);
  assert.deepEqual(
    [...env.values],
    [["pg.table-handoff.active", "1"]],
    "only the boolean latch reaches sessionStorage",
  );
  assert.equal(tableHandoffActive(), true);

  go("/player");
  assert.equal(env.rendered.at(-1), "/table", "another route cannot leave the private table");
  assert.equal(interrupted, 1, "a blocked navigation covers the private card");

  env.location.pathname = "/pocket/bag";
  env.window.dispatchEvent(new Event("popstate"));
  assert.equal(env.location.pathname, "/pocket/table");
  assert.equal(env.rendered.at(-1), "/table");
  assert.equal(interrupted, 2);

  assert.equal(returnTableHandoff(), true);
  assert.equal(env.values.size, 0);
  go("/secrets");
  assert.equal(env.rendered.at(-1), "/secrets");
  assert.equal(
    env.values.has("pg.handoff.active"),
    false,
    "the /player hold guard is a separate latch",
  );
});

test("the /table handoff guard opens only at /table and fails closed without durable storage", (t) => {
  const env = installRouterEnvironment(t);
  const before = env.pushed.slice();

  env.location.pathname = "/pocket/bag";
  start({ root: "/pocket/", handler: (route) => env.rendered.push(route) });
  assert.equal(beginTableHandoff(), false, "another route never opens a table handoff");
  assert.equal(env.values.size, 0);
  assert.deepEqual(env.pushed.slice(0, before.length), before);

  env.location.pathname = "/pocket/table";
  start({ root: "/pocket/", handler: (route) => env.rendered.push(route) });
  env.breakWrites();
  assert.equal(beginTableHandoff(), false, "a throwing storage write is fail-closed");
  assert.equal(tableHandoffActive(), false);
  assert.equal(env.values.size, 0);

  env.fixWrites();
  assert.equal(beginTableHandoff(), true);
  assert.equal(tableHandoffActive(), true);
  env.breakRemoval();
  assert.equal(returnTableHandoff(), false, "a failed removal leaves the private card guarded");
  assert.equal(tableHandoffActive(), true);
  env.fixRemoval();
  assert.equal(returnTableHandoff(), true);
  assert.equal(tableHandoffActive(), false);

  const silentFailure = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  };

  Object.defineProperty(globalThis.window, "sessionStorage", {
    configurable: true,
    value: silentFailure,
  });
  assert.equal(beginTableHandoff(), false, "a write that does not read back is fail-closed");
  assert.equal(tableHandoffActive(), false);
});

test("table handoff covers the card on visibility, pagehide and router interrupt", () => {
  let hidden = false;
  let active = true;
  let covers = 0;
  const documentListeners = new Map<string, () => void>();
  const windowListeners = new Map<string, () => void>();
  const interruptListeners = new Set<() => void>();

  const document = {
    get hidden() {
      return hidden;
    },
    addEventListener(type: "visibilitychange", listener: () => void) {
      documentListeners.set(type, listener);
    },
    removeEventListener(type: "visibilitychange", listener: () => void) {
      if (documentListeners.get(type) === listener) documentListeners.delete(type);
    },
  };

  const window = {
    addEventListener(type: "pagehide", listener: () => void) {
      windowListeners.set(type, listener);
    },
    removeEventListener(type: "pagehide", listener: () => void) {
      if (windowListeners.get(type) === listener) windowListeners.delete(type);
    },
  };

  const router = {
    tableHandoffActive: () => active,
    onTableHandoffInterrupt: (listener: () => void) => {
      interruptListeners.add(listener);

      return () => interruptListeners.delete(listener);
    },
  };

  const stop = watchTableHandoff({ document, window, router }, () => covers++);

  documentListeners.get("visibilitychange")?.();
  assert.equal(covers, 0, "a visible tab keeps the private card open");

  hidden = true;
  documentListeners.get("visibilitychange")?.();
  assert.equal(covers, 1);

  active = false;
  windowListeners.get("pagehide")?.();
  assert.equal(covers, 1, "an inactive handoff ignores pagehide");

  active = true;
  windowListeners.get("pagehide")?.();
  assert.equal(covers, 2);

  for (const listener of interruptListeners) listener();
  assert.equal(covers, 3);

  stop();
  assert.equal(documentListeners.size, 0);
  assert.equal(windowListeners.size, 0);
  assert.equal(interruptListeners.size, 0);
  assert.equal(active, true);
});

test("table handoff focuses the private card control and restores the trigger", () => {
  const focused: string[] = [];
  const elements = new Map<string, { focus(): void }>();

  for (const selector of Object.values(TABLE_HANDOFF_FOCUS)) {
    elements.set(selector, { focus: () => focused.push(selector) });
  }

  const document = {
    querySelector(selector: string) {
      return elements.get(selector) ?? null;
    },
  };

  assert.equal(focusTableHandoff(document, "private"), true);
  assert.equal(focusTableHandoff(document, "covered"), true);
  assert.equal(focusTableHandoff(document, "restore"), true);
  assert.deepEqual(focused, [
    "[data-table-handoff-close]",
    "[data-table-handoff-return]",
    "[data-table-seat]:not(:disabled)",
  ]);

  elements.clear();
  assert.equal(focusTableHandoff(document, "private"), false);
  assert.equal(focused.length, 3, "a missing control never throws");
});
