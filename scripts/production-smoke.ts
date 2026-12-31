#!/usr/bin/env node
// Minimal production-build smoke: normal Vite output, no test-entry module,
// real Chromium boot through CDP. CI and local release checks run this file.
import { execFile, spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import type { Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import {
  isExternalRecord,
  isNumber,
  isString,
  type ExternalRecord,
} from "../src/core/model/external.ts";
import { createDistServer } from "./serve-dist.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const run = promisify(execFile);
const BASE_PATH = "/pocket/";

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
].filter((value): value is string => Boolean(value));

interface Cdp {
  send(method: string, params?: ExternalRecord): Promise<ExternalRecord>;
  on(method: string, listener: (params: ExternalRecord) => void): void;
  close(): void;
}

interface PageState {
  ready: boolean;
  loading: boolean;
  route: string | null;
  lang: string;
  textLength: number;
  mains: number;
  partitura: boolean;
  shell: boolean;
  handoff: boolean;
  changelog: boolean;
  demo: boolean;
  intel: boolean;
  classicConsole: boolean;
  flag: string | null;
  gameKey: string | null;
  partituraKeys: string[];
  rawKeys: string[];
  cyrillic: string[];
  testEntry: boolean;
}

function isDirectRouteFallback(url: string): boolean {
  const path = new URL(url).pathname;

  return path.startsWith(BASE_PATH) && !path.slice(BASE_PATH.length).includes(".");
}

function pageState(cdp: Cdp): Promise<PageState> {
  return evaluate<PageState>(
    cdp,
    `(() => {
      const text = document.body?.innerText ?? "";
      const screen = document.querySelector("#screen");
      const screenText = (screen?.innerText ?? "").trim();
      return {
        ready: document.readyState === "complete" && !!screen && screen.children.length > 0,
        loading: ["Загрузка…", "Loading…", "Yüklənir…"].includes(screenText),
        route: document.body.dataset.route ?? null,
        lang: document.documentElement.lang,
        textLength: (screen?.innerText ?? "").trim().length,
        mains: document.querySelectorAll("main").length,
        partitura: !!document.querySelector('[data-ui="partitura"]'),
        shell: !!document.querySelector("[data-partitura-shell]"),
        handoff: !!document.querySelector("[data-partitura-handoff]"),
        changelog: !!document.querySelector("[data-partitura-changelog]"),
        demo: !!document.querySelector("#screen .demo"),
        intel: !!document.querySelector("#screen main"),
        classicConsole: !!document.querySelector('[data-console="table"]'),
        flag: localStorage.getItem("pg.ui.partitura"),
        gameKey: localStorage.getItem("pg.game.v4"),
        partituraKeys: Object.keys(localStorage).filter((key) => key.startsWith("partitura.")),
        rawKeys: [...new Set(text.match(/partitura\\.[a-z][\\w.]*/gi) ?? [])].slice(0, 5),
        cyrillic: [...new Set(text.match(/[\\u0400-\\u04FF]/g) ?? [])].slice(0, 5),
        testEntry: typeof window.PG_MODULES !== "undefined",
      };
    })()`,
  );
}

async function connectCdp(webSocketUrl: string): Promise<Cdp> {
  const ws = new WebSocket(webSocketUrl);
  const opened = Promise.withResolvers<void>();
  ws.addEventListener("open", () => opened.resolve(), { once: true });
  ws.addEventListener("error", () => opened.reject(new Error("CDP websocket error")), {
    once: true,
  });
  await opened.promise;

  let sequence = 0;

  const pending = new Map<
    number,
    { resolve: (value: ExternalRecord) => void; reject: (error: Error) => void }
  >();

  const listeners = new Map<string, Array<(params: ExternalRecord) => void>>();

  ws.addEventListener("message", (event: MessageEvent) => {
    const message: unknown = JSON.parse(String(event.data));

    if (!isExternalRecord(message)) return;

    const id = message.id;

    if (isNumber(id) && pending.has(id)) {
      const waiter = pending.get(id);

      pending.delete(id);

      if (isExternalRecord(message.error)) {
        waiter?.reject(new Error(String(message.error.message ?? "CDP command failed")));
      } else {
        waiter?.resolve(isExternalRecord(message.result) ? message.result : {});
      }

      return;
    }

    if (!isString(message.method)) return;

    const params = isExternalRecord(message.params) ? message.params : {};

    for (const listener of listeners.get(message.method) ?? []) listener(params);
  });

  return {
    send(method, params = {}) {
      const command = Promise.withResolvers<ExternalRecord>();
      const id = ++sequence;

      pending.set(id, { resolve: command.resolve, reject: command.reject });
      ws.send(JSON.stringify({ id, method, params }));

      return command.promise;
    },
    on(method, listener) {
      const current = listeners.get(method) ?? [];

      current.push(listener);
      listeners.set(method, current);
    },
    close() {
      ws.close();
    },
  };
}

async function evaluate<T>(cdp: Cdp, expression: string): Promise<T> {
  const response = await cdp.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
    userGesture: true,
  });

  if (response.exceptionDetails !== undefined) {
    throw new Error(`Page evaluation failed: ${JSON.stringify(response.exceptionDetails)}`);
  }

  const result = response.result;

  if (!isExternalRecord(result)) throw new Error("CDP evaluation returned no result");

  // SAFETY: Runtime.evaluate with returnByValue returns the JSON value the
  // caller's predicate validates; this boundary only forwards that value.
  return result.value as T;
}

async function waitFor<T>(read: () => Promise<T>, predicate: (value: T) => boolean): Promise<T> {
  const deadline = Date.now() + 10_000;

  while (Date.now() < deadline) {
    try {
      const value = await read();

      if (predicate(value)) return value;
    } catch {
      /* page is still loading */
    }

    await delay(50);
  }

  throw new Error("Timed out waiting for production page boot");
}

async function main(): Promise<void> {
  const chrome = CHROME_CANDIDATES.find((candidate) => existsSync(candidate));

  if (!chrome) throw new Error("No Chromium browser found; set CHROME_PATH");

  const temp = await mkdtemp(join(tmpdir(), "pg-production-smoke-"));
  const dist = join(temp, "dist");
  const profile = join(temp, "profile");
  let server: Server | null = null;
  let browser: ChildProcess | null = null;
  let cdp: Cdp | null = null;

  try {
    await run(
      process.execPath,
      [join(root, "node_modules/vite/bin/vite.js"), "build", "--outDir", dist],
      { cwd: root, env: { ...process.env, BASE_PATH } },
    );
    await run(process.execPath, [join(root, "scripts/build-fallback.ts"), "--root", dist], {
      cwd: root,
      env: { ...process.env, BASE_PATH },
    });
    await run(
      process.execPath,
      [join(root, "scripts/build-offline.ts"), "--root", dist, "--out", join(dist, "sw.js")],
      { cwd: root, env: { ...process.env, BASE_PATH } },
    );

    const files = await readdir(dist);

    if (files.includes("test-entry.js")) {
      throw new Error("Production build unexpectedly contains test-entry.js");
    }

    server = createDistServer({ root: dist, prefix: BASE_PATH });
    const listening = Promise.withResolvers<void>();
    server.once("error", listening.reject);
    server.listen(0, "127.0.0.1", () => listening.resolve());
    await listening.promise;

    const address = server.address();

    if (!address || isString(address)) throw new Error("Smoke server has no port");

    const port = address.port;
    const debugPort = 9400 + Math.floor(Math.random() * 100);
    const errors: string[] = [];
    const consoleErrors: string[] = [];
    const failedRequests: string[] = [];
    const badResponses: string[] = [];

    browser = spawn(
      chrome,
      [
        "--headless=new",
        `--remote-debugging-port=${debugPort}`,
        `--user-data-dir=${profile}`,
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-extensions",
        "--disable-background-networking",
        "--disable-sync",
        "--disable-gpu",
        "--hide-scrollbars",
        "--force-device-scale-factor=1",
        "about:blank",
      ],
      { stdio: ["ignore", "ignore", "pipe"] },
    );

    for (let attempt = 0; attempt < 100; attempt += 1) {
      try {
        const response = await fetch(`http://127.0.0.1:${debugPort}/json/version`);

        if (response.ok) break;
      } catch {
        /* browser is still starting */
      }

      await delay(100);

      if (attempt === 99) throw new Error("Chromium did not start");
    }

    const targetResponse = await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`, {
      method: "PUT",
    });

    if (!targetResponse.ok) throw new Error("Could not create a Chromium page target");

    const target: unknown = await targetResponse.json();

    if (!isExternalRecord(target) || !isString(target.webSocketDebuggerUrl)) {
      throw new Error("Chromium page target has no websocket URL");
    }

    const client = await connectCdp(target.webSocketDebuggerUrl);

    cdp = client;

    client.on("Runtime.exceptionThrown", (params) => {
      errors.push(JSON.stringify(params.exceptionDetails ?? params));
    });
    client.on("Runtime.consoleAPICalled", (params) => {
      if (params.type !== "error") return;

      const args = Array.isArray(params.args) ? params.args : [];

      consoleErrors.push(
        args
          .map((arg) =>
            isExternalRecord(arg) ? String(arg.value ?? arg.description ?? "") : String(arg),
          )
          .join(" "),
      );
    });
    client.on("Network.loadingFailed", (params) => {
      failedRequests.push(String(params.errorText ?? "loading failed"));
    });
    client.on("Network.responseReceived", (params) => {
      const response = isExternalRecord(params.response) ? params.response : {};
      const status = isNumber(response.status) ? response.status : 0;

      if (status >= 400) {
        const failedUrl = String(response.url ?? "");

        // GitHub Pages serves 404.html for direct SPA route reloads; the
        // fallback restores the route from its hash and is not a broken asset.
        if (status === 404 && isDirectRouteFallback(failedUrl)) return;
        badResponses.push(`${failedUrl} (${status})`);
      }
    });
    client.on("Log.entryAdded", (params) => {
      const entry = isExternalRecord(params.entry) ? params.entry : {};

      if (entry.level === "error") {
        const entryUrl = String(entry.url ?? "");

        if (
          entryUrl &&
          isDirectRouteFallback(entryUrl) &&
          /status of 404|404 \(Not Found\)/i.test(String(entry.text ?? ""))
        )
          return;
        consoleErrors.push(String(entry.text ?? "page log error"));
      }
    });

    await client.send("Runtime.enable");
    await client.send("Page.enable");
    await client.send("Network.enable");
    await client.send("Log.enable");
    await client.send("Emulation.setDeviceMetricsOverride", {
      width: 390,
      height: 844,
      deviceScaleFactor: 1,
      mobile: true,
    });
    await client.send("Page.navigate", { url: `http://127.0.0.1:${port}${BASE_PATH}` });

    const smoke = await waitFor(
      () =>
        evaluate<{
          ready: boolean;
          hasScreen: boolean;
          route: string | null;
          textLength: number;
          hasTestEntry: boolean;
          partituraKeys: string[];
          flag: string | null;
          gameKey: string | null;
        }>(
          client,
          `(() => {
            const screen = document.querySelector("#screen");
            return {
              ready: document.readyState === "complete" && !!screen && screen.children.length > 0,
              hasScreen: !!screen,
              route: document.body.dataset.route ?? null,
              textLength: (screen?.innerText ?? "").trim().length,
              hasTestEntry: typeof window.PG_MODULES !== "undefined",
              partituraKeys: Object.keys(localStorage).filter((key) => key.startsWith("partitura.")),
              flag: localStorage.getItem("pg.ui.partitura"),
              gameKey: localStorage.getItem("pg.game.v4"),
            };
          })()`,
        ),
      (value) => value.ready && value.textLength > 0,
    );

    if (!smoke.hasScreen || smoke.route !== "home" || smoke.hasTestEntry) {
      throw new Error(`Unexpected production boot state: ${JSON.stringify(smoke)}`);
    }

    if (smoke.partituraKeys.length || smoke.flag !== null || smoke.gameKey !== null) {
      throw new Error(`Flag or game save leaked into storage: ${JSON.stringify(smoke)}`);
    }

    const baseUrl = `http://127.0.0.1:${port}${BASE_PATH}`;

    const routeTo = async (path: string, expectedRoute: string): Promise<PageState> => {
      await evaluate(
        client,
        `(() => {
          history.pushState(null, "", ${JSON.stringify(BASE_PATH + path.replace(/^\//, ""))});
          dispatchEvent(new PopStateEvent("popstate"));
        })()`,
      );

      return waitFor(
        () => pageState(client),
        (state) =>
          state.ready && !state.loading && state.route === expectedRoute && state.textLength > 0,
      );
    };

    const reloadTop = async (): Promise<PageState> => {
      await client.send("Page.navigate", { url: baseUrl });

      return waitFor(
        () => pageState(client),
        (state) => state.ready && !state.loading && state.route === "home" && state.textLength > 0,
      );
    };

    const waitForElement = async (selector: string): Promise<void> => {
      await waitFor(
        () => evaluate<boolean>(client, `!!document.querySelector(${JSON.stringify(selector)})`),
        Boolean,
      );
    };

    const assertState = (condition: boolean, message: string, state: PageState): void => {
      if (!condition) throw new Error(`${message}: ${JSON.stringify(state)}`);
    };

    // Flag-off classic parity routes, preserved routes and unknown fallback.
    const classicRoutes: Array<[string, string, "demo" | "intel" | "console" | "chapter"]> = [
      ["/help", "help", "chapter"],
      ["/demo", "demo", "demo"],
      ["/changelog", "changelog", "chapter"],
      ["/intel", "intel", "intel"],
      ["/reference", "reference", "chapter"],
      ["/sheet", "sheet", "chapter"],
      ["/bag", "bag", "chapter"],
      ["/seat", "seat", "chapter"],
      ["/secrets", "secrets", "chapter"],
      ["/notes", "notes", "chapter"],
      ["/table", "table", "console"],
      ["/player", "player", "chapter"],
    ];

    for (const [path, route, kind] of classicRoutes) {
      const state = await routeTo(path, route);

      assertState(!state.partitura && !state.shell, `${path}: flag-off classic shell`, state);

      if (kind === "demo") assertState(state.demo, `${path}: demo renders`, state);

      if (kind === "intel") assertState(state.intel, `${path}: intel renders`, state);

      if (kind === "console") assertState(state.classicConsole, `${path}: classic table`, state);
      assertState(state.mains >= 1, `${path}: has a main landmark`, state);
    }

    const classicFallback = await routeTo("/unknown-production-route", "table");

    assertState(
      !classicFallback.partitura && classicFallback.classicConsole,
      "flag-off unknown fallback stays classic table",
      classicFallback,
    );

    // Flag-on Partitura parity routes, preserved routes and unknown fallback.
    await evaluate(client, `localStorage.setItem("pg.ui.partitura", "1")`);
    const partituraHome = await reloadTop();

    assertState(
      partituraHome.partitura && partituraHome.shell && !partituraHome.testEntry,
      "flag-on boot uses Partitura without test-entry",
      partituraHome,
    );

    const partituraRoutes: Array<
      [string, string, "shell" | "handoff" | "changelog" | "demo" | "intel"]
    > = [
      ["/", "home", "shell"],
      ["/help", "help", "shell"],
      ["/changelog", "changelog", "changelog"],
      ["/reference", "reference", "shell"],
      ["/sheet", "sheet", "shell"],
      ["/bag", "bag", "shell"],
      ["/seat", "seat", "shell"],
      ["/secrets", "secrets", "shell"],
      ["/notes", "notes", "shell"],
      ["/table", "table", "shell"],
      ["/player", "player", "handoff"],
      ["/demo", "demo", "demo"],
      ["/intel", "intel", "intel"],
    ];

    for (const [path, route, kind] of partituraRoutes) {
      const state = await routeTo(path, route);

      if (kind === "shell" || kind === "changelog") {
        assertState(
          state.partitura && state.shell && !state.classicConsole,
          `${path}: Partitura shell`,
          state,
        );
        assertState(state.mains === 1, `${path}: one main landmark`, state);

        if (kind === "changelog") {
          assertState(state.changelog, `${path}: Partitura changelog frame`, state);
        }
      } else if (kind === "handoff") {
        assertState(
          state.partitura && state.handoff && !state.shell && !state.classicConsole,
          `${path}: public handoff outside the host shell`,
          state,
        );
      } else if (kind === "demo") {
        assertState(!state.partitura && state.demo, `${path}: preserved classic demo`, state);
      } else {
        assertState(!state.partitura && state.intel, `${path}: preserved classic intel`, state);
      }
    }

    const partituraFallback = await routeTo("/unknown-production-route", "table");

    assertState(
      partituraFallback.partitura && partituraFallback.shell && !partituraFallback.classicConsole,
      "flag-on unknown fallback stays Partitura table",
      partituraFallback,
    );
    assertState(
      partituraFallback.mains === 1,
      "flag-on unknown fallback keeps one main landmark",
      partituraFallback,
    );

    // EN and AZ catalogs never show raw keys or Russian literals.
    const localizedRoutes: Array<[string, string]> = [
      ["/", "home"],
      ["/help", "help"],
      ["/changelog", "changelog"],
      ["/reference", "reference"],
      ["/sheet", "sheet"],
      ["/bag", "bag"],
      ["/seat", "seat"],
      ["/secrets", "secrets"],
      ["/notes", "notes"],
      ["/table", "table"],
      ["/player", "player"],
      ["/demo", "demo"],
      ["/intel", "intel"],
    ];

    for (const lang of ["en", "az"]) {
      await evaluate(
        client,
        `localStorage.setItem("pg.lang", ${JSON.stringify(lang)}); localStorage.setItem("pg.ui.partitura", "1");`,
      );
      await client.send("Page.navigate", { url: baseUrl });
      await waitFor(
        () => pageState(client),
        (state) => state.ready && !state.loading && state.route === "home" && state.lang === lang,
      );

      for (const [path, route] of localizedRoutes) {
        const state = await routeTo(path, route);

        assertState(state.textLength > 0, `${lang}${path}: renders content`, state);
        assertState(state.rawKeys.length === 0, `${lang}${path}: no raw catalog keys`, state);
        assertState(state.cyrillic.length === 0, `${lang}${path}: no Cyrillic literals`, state);
      }
    }

    // Localized interface switch in the production build: validated write,
    // reload into the chosen shell, and rollback without game mutation.
    await evaluate(
      client,
      `localStorage.setItem("pg.lang", "ru"); localStorage.removeItem("pg.ui.partitura");`,
    );
    await reloadTop();
    const classicHelp = await routeTo("/help", "help");

    assertState(
      !classicHelp.partitura && classicHelp.textLength > 0,
      "classic help renders",
      classicHelp,
    );
    const gameBeforeSwitch = classicHelp.gameKey;
    await waitForElement('[data-ui-variant="partitura"]');

    const switchText = await evaluate<string>(
      client,
      `document.querySelector("[data-ui-variant-section]")?.textContent ?? ""`,
    );

    if (!switchText.includes("Интерфейс") || !switchText.includes("Партитура")) {
      throw new Error(`Classic help switch is not localized: ${switchText.slice(0, 160)}`);
    }

    await evaluate(client, `document.querySelector('[data-ui-variant="partitura"]').click()`);

    const switched = await waitFor(
      () => pageState(client),
      (state) =>
        state.ready && !state.loading && state.route === "help" && state.shell && state.partitura,
    );

    assertState(switched.flag === "1", "switch to Partitura writes the flag", switched);
    assertState(
      switched.gameKey === gameBeforeSwitch,
      "switch leaves pg.game.v4 untouched",
      switched,
    );
    assertState(switched.partituraKeys.length === 0, "switch writes no partitura.* keys", switched);
    await waitForElement('[data-partitura-help] [data-ui-variant="classic"]');
    await evaluate(
      client,
      `document.querySelector('[data-partitura-help] [data-ui-variant="classic"]').click()`,
    );

    const rolledBack = await waitFor(
      () => pageState(client),
      (state) =>
        state.ready &&
        !state.loading &&
        state.route === "help" &&
        !state.partitura &&
        state.textLength > 0,
    );

    assertState(rolledBack.flag === "0", "rollback writes the classic flag", rolledBack);
    assertState(
      rolledBack.gameKey === gameBeforeSwitch,
      "rollback leaves pg.game.v4 untouched",
      rolledBack,
    );

    if (errors.length || consoleErrors.length || failedRequests.length || badResponses.length) {
      throw new Error(
        `Production page errors: ${JSON.stringify({ errors, consoleErrors, failedRequests, badResponses })}`,
      );
    }

    console.log(
      "PASS production smoke: normal build without test-entry boots /pocket/ classic and flag-on Partitura parity routes, preserved /demo /changelog /intel, unknown fallback, EN/AZ catalogs without raw keys/Cyrillic, switch read-back and rollback; no page/console/network errors; no partitura storage",
    );
  } finally {
    cdp?.close();
    browser?.kill();
    server?.close();
    await rm(temp, { recursive: true, force: true });
  }
}

await main();
