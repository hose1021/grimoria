import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import vm from "node:vm";
import {
  beginTableHandoff,
  go,
  hold,
  onTableHandoffInterrupt,
  returnTableHandoff,
  start,
  restorePath,
  tableHandoffActive,
} from "./history-router.ts";

test("release shortcuts use native fragment navigation and Pages restores the fragment on direct visits", (t) => {
  const location = new URL("https://example.test/grimoria/changelog");
  const document = new EventTarget();

  class Anchor {
    href = new URL("#release-0.1.0", location).href;
    closest() {
      return this;
    }
    hasAttribute() {
      return false;
    }
  }

  for (const [key, value] of Object.entries({
    window: Object.assign(new EventTarget(), { location }),
    document,
    Element: Anchor,
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() =>
      descriptor
        ? Object.defineProperty(globalThis, key, descriptor)
        : Reflect.deleteProperty(globalThis, key),
    );
  }

  let routes = 0;
  start({ root: "/grimoria/", handler: () => routes++ });
  const click = Object.assign(new Event("click", { cancelable: true }), { button: 0 });
  Object.defineProperty(click, "target", { value: new Anchor() });
  document.dispatchEvent(click);
  assert.equal(click.defaultPrevented, false);
  assert.equal(routes, 1);
  assert.equal(
    restorePath("/grimoria/changelog#release-0.1.0"),
    "/grimoria/changelog#release-0.1.0",
  );
});

test("a Pages deep link restores its local path, query and fragment when session storage is unavailable", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pg-pages-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const generator = fileURLToPath(new URL("../../../scripts/build-fallback.ts", import.meta.url));
  const location = new URL("https://example.test/");

  const navigate = (value: string) => {
    location.href = new URL(value, location).href;
  };

  let legacyRoute: string | null = null;

  const storage = {
    setItem() {
      throw new Error("Storage is full");
    },
    getItem() {
      return legacyRoute;
    },
    removeItem() {
      legacyRoute = null;
    },
  };

  const history = {
    replaceState(_data: ExternalValue, _title: string, value: string) {
      navigate(value);
    },
  };

  for (const [key, value] of Object.entries({
    window: Object.assign(new EventTarget(), { location, history }),
    document: new EventTarget(),
    sessionStorage: storage,
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() =>
      descriptor
        ? Object.defineProperty(globalThis, key, descriptor)
        : Reflect.deleteProperty(globalThis, key),
    );
  }

  for (const root of ["/", "/grimoria/"]) {
    await promisify(execFile)(process.execPath, [generator, "--root", dir], {
      env: { ...process.env, BASE_PATH: root },
    });
    const html = await readFile(join(dir, "404.html"), "utf8");
    const script = html.match(/<script>([\s\S]+?)<\/script>/)?.[1];
    assert.ok(script);
    const requested = root + "reference/empath/?from=shared%20sheet#ability";
    navigate(requested);
    vm.runInNewContext(script, {
      location: Object.assign(location, { replace: navigate }),
      sessionStorage: storage,
    });
    assert.equal(location.pathname, root, "the redirect loads the configured app entry");
    let rendered = "";
    start({
      root,
      handler: (route) => {
        rendered = route;
      },
    });
    assert.equal(rendered, "/reference/empath");
    assert.equal(location.pathname + location.search + location.hash, requested.replace("/?", "?"));
  }

  navigate("/grimoria/");
  legacyRoute = "/grimoria/table?old=1";
  start({ root: "/grimoria/", handler() {} });
  assert.equal(
    location.pathname + location.search,
    "/grimoria/table?old=1",
    "an older fallback can still hand off its stored route",
  );
  navigate("/grimoria/#/../elsewhere");
  start({ root: "/grimoria/", handler() {} });
  assert.equal(location.pathname, "/grimoria/", "a route fragment cannot leave the deployment");
});

test("holding a route keeps one buffer entry on that route", (t) => {
  const location = new URL("https://example.test/grimoria/table");
  const pushed: string[] = [];
  const rendered: string[] = [];
  const storage = new Map<string, string>();

  const sessionStorage = {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  };

  const history = {
    pushState(_data: ExternalValue, _title: string, value: string) {
      pushed.push(value);
      location.pathname = value;
    },
  };

  const window = Object.assign(new EventTarget(), {
    location,
    history: { ...history, replaceState: history.pushState },
    sessionStorage,
  });

  for (const [key, value] of Object.entries({
    window,
    document: new EventTarget(),
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() =>
      descriptor
        ? Object.defineProperty(globalThis, key, descriptor)
        : Reflect.deleteProperty(globalThis, key),
    );
  }

  start({ root: "/grimoria/", handler: (route) => rendered.push(route) });
  hold("/player");
  assert.deepEqual(pushed, []);
  go("/player");
  assert.deepEqual(pushed, ["/grimoria/player", "/grimoria/player"]);
  window.dispatchEvent(new Event("popstate"));
  assert.deepEqual(pushed, ["/grimoria/player", "/grimoria/player", "/grimoria/player"]);
  assert.deepEqual(rendered, ["/table", "/player", "/player"]);
  go("/player");
  assert.equal(pushed.length, 3, "redispatching the same route does not grow history");
  go("/table");
  assert.equal(rendered.at(-1), "/table", "confirmed navigation can leave the handoff");
  hold("/player");
  assert.equal(pushed.length, 4, "holding is idempotent away from the handoff");
  assert.equal(storage.size, 0, "confirmed Return clears the tab latch");
  go("/player");
  assert.equal(storage.size, 1);
  // A fresh document with an old host location is restored before dispatch.
  location.pathname = "/grimoria/table";
  rendered.length = 0;
  start({ root: "/grimoria/", guard: "/player", handler: (route) => rendered.push(route) });
  assert.deepEqual(rendered, ["/player"], "no host route was dispatched on restore");
  go("/table");
  assert.equal(storage.size, 0);
  assert.equal(rendered.at(-1), "/table");
});

test("the /player guard fails closed when its tab marker cannot be written", (t) => {
  const location = new URL("https://example.test/grimoria/table");
  const pushed: string[] = [];
  const rendered: string[] = [];
  const values = new Map<string, string>();
  let writesFail = true;

  const sessionStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (writesFail) throw new Error("storage unavailable");
      values.set(key, value);
    },
    removeItem: (key: string) => values.delete(key),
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

  start({ root: "/grimoria/", guard: "/player", handler: (route) => rendered.push(route) });
  assert.deepEqual(rendered, ["/table"]);
  go("/player");
  assert.deepEqual(rendered, ["/table"], "the unguarded handoff does not open");
  assert.equal(location.pathname, "/grimoria/table");
  assert.deepEqual(pushed, []);

  // A direct load at /player without a writable guard falls back to the host.
  location.pathname = "/grimoria/player";
  rendered.length = 0;
  start({ root: "/grimoria/", guard: "/player", handler: (route) => rendered.push(route) });
  assert.deepEqual(rendered, ["/"]);
  assert.equal(location.pathname, "/grimoria/");

  writesFail = false;
  location.pathname = "/grimoria/player";
  rendered.length = 0;
  start({ root: "/grimoria/", guard: "/player", handler: (route) => rendered.push(route) });
  assert.deepEqual(rendered, ["/player"]);
  assert.deepEqual([...values], [["pg.handoff.active", "1"]]);
  go("/table");
  assert.deepEqual([...values], [], "leaving the handoff clears the tab marker");
});

test("private table handoff survives router restart and history; only explicit Return clears it", (t) => {
  const location = new URL("https://example.test/grimoria/table");
  const values = new Map<string, string>();

  const sessionStorage = {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => values.set(key, value),
    removeItem: (key: string) => values.delete(key),
  };

  const history = {
    pushState(_data: ExternalValue, _title: string, value: string) {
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

  const rendered: string[] = [];
  start({ root: "/grimoria/", guard: "/player", handler: (route) => rendered.push(route) });
  assert.equal(tableHandoffActive(), false);
  assert.equal(beginTableHandoff(), true);
  assert.deepEqual(
    [...values],
    [["pg.table-handoff.active", "1"]],
    "no card contents enter storage",
  );
  let interrupted = 0;
  const unsubscribe = onTableHandoffInterrupt(() => interrupted++);
  t.after(unsubscribe);
  location.pathname = "/grimoria/bag";
  window.dispatchEvent(new Event("popstate"));
  assert.equal(location.pathname, "/grimoria/table");
  assert.equal(rendered.at(-1), "/table");
  assert.equal(interrupted, 1);
  go("/player");
  assert.equal(rendered.at(-1), "/table");
  assert.equal(tableHandoffActive(), true);
  location.pathname = "/grimoria/secrets";
  rendered.length = 0;
  start({ root: "/grimoria/", guard: "/player", handler: (route) => rendered.push(route) });
  assert.deepEqual(rendered, ["/table"]);
  assert.equal(tableHandoffActive(), true);
  assert.equal(returnTableHandoff(), true);
  assert.equal(values.size, 0);
  go("/secrets");
  assert.equal(rendered.at(-1), "/secrets");
  go("/player");
  assert.deepEqual(
    [...values],
    [["pg.handoff.active", "1"]],
    "the /player guard remains independent",
  );
  go("/table");
  assert.equal(values.size, 0);
  sessionStorage.setItem = () => {
    throw new Error("storage unavailable");
  };

  assert.equal(beginTableHandoff(), false, "no private card without reload protection");
  assert.equal(tableHandoffActive(), false);
});
