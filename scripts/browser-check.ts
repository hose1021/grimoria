// Optional browser verification. Set PLAYWRIGHT_MODULE to an installed Playwright ESM entry.
// No browser package is required to run or deploy the application.
import { execFile } from "node:child_process";
import { rmSync } from "node:fs";
import { mkdtemp, readFile, mkdir } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import { promisify } from "node:util";
import assert from "node:assert/strict";
import type {
  Browser,
  BrowserContext,
  Page,
  PageDialog,
  PageResponse,
  Playwright,
} from "./playwright.ts";
import type { AddressInfo } from "node:net";
import type { IncomingMessage, ServerResponse } from "node:http";
import { createDistServer } from "./serve-dist.ts";
import { timed } from "./harness.ts";
import { setUiLang, t } from "../src/ui/i18n/strings.ts";
import { createGame as createModelGame } from "../src/core/model/state.ts";
import { isNumber, isString } from "../src/core/model/external.ts";
import type { CommandInput } from "../src/core/commands/contracts.ts";
import type { GameState } from "../src/core/model/types.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const BASE = "/pocket/";
const run = promisify(execFile);
const screenshots = join(tmpdir(), "pocket-grimoire-check");
const errors: string[] = [];
const failed: string[] = [];
let page: Page;
let browser: Browser;
let context: BrowserContext;
let url = "";
let dist = "";
let distRoot = "";
let releaseOverride: string | null = null;

/** Installs the test-entry module loader and fixture-only skip in a page. */
function installTestEntry(): void {
  try {
    sessionStorage.setItem(
      "pg-test-loads",
      String(Number(sessionStorage.getItem("pg-test-loads") || "0") + 1),
    );
  } catch {
    /* storage can be unavailable during teardown */
  }

  // Test-mode entry: the page resolves this specifier at runtime, so the
  // harness never bundles it.
  window.PG_MODULES = () => import(String("/pocket/test-entry.js"));
  // Fixtures advance the night without playing an ability. A permitted skip is
  // the engine's; a mandatory living step is marked directly, because the host
  // rule is not what the fixture exercises.
  window.fixtureSkip = (engine, game, key, reason = "browser check") => {
    const step = game.night.queue.find((entry) => entry.key === key);

    if (!step || step.done || step.skipped) return false;

    if (engine.skipStep(game, key, reason).ok) return true;
    step.done = true;
    step.skipped = true;

    return true;
  };
}

// Closing a player-facing card must first cover it, then require the
// Storyteller to deliberately return. Older case assertions still read the
// same host screen after the explicit hand-back; test the neutral boundary too.
async function returnCoveredToHost() {
  await page.locator("[data-handoff-covered]").waitFor();
  assert.equal(await page.locator("[data-console]").isVisible(), false);
  assert.equal(await page.locator("[data-player-card-role], [data-grimoire-seat]").count(), 0);
  await page.locator('[data-act="return-host"]').click();
  await page.locator("[data-handoff-covered]").waitFor({ state: "detached" });
}

async function hideAndReturnToHost() {
  if (!(await page.locator("[data-handoff-covered]").count())) {
    await page.locator('[data-act="hide-card"], [data-act="hide-grimoire"]').click();
  }

  await returnCoveredToHost();
}

async function escapeAndReturnToHost() {
  const privateCard = await page
    .locator('[data-act="hide-card"], [data-act="hide-grimoire"]')
    .count();

  await page.keyboard.press("Escape");

  if (privateCard) await returnCoveredToHost();
}

// #591: the demon bluffs have a private card of their own in the table menu.
// It reads the same list as the first-night demon info card of the same save,
// so the two compare token for token in both phases.
async function bluffsCard() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(7);
  await route("/table");

  const opened = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    const game = structuredClone(store.state);
    const step = game.night.queue.find((entry) => entry.system === "demoninfo");

    if (!step) return "no demoninfo step";

    for (let index = 0; index < game.night.queue.length; index++) {
      const entry = game.night.queue[index];

      if (entry === step) break;
      engine.completeStep(game, entry.key, {});
    }

    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return "ok";
  });

  assert.equal(opened, "ok", "the demon info step is reached");
  await settled();
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="show-info"]').click();
  await page.waitForSelector("[data-info-bluffs]");

  const nightBluffs = await page
    .locator("[data-info-bluffs] > *")
    .evaluateAll((nodes) => nodes.map((node) => node.textContent?.trim() ?? ""));

  assert.equal(nightBluffs.length, 3, "the demon info card lists the three bluffs");
  await hideAndReturnToHost();
  await settled();
  // The info card returns to the step sheet; close it before the menu opens.
  await escapeAndReturnToHost();
  await settled();

  const cardTokens = async () => {
    await page.locator('[data-act="menu"]').click();
    await page.locator('[data-act="bluffs-card"]').click();
    await page.waitForSelector("[data-bluffs-card]");

    const ids = await page
      .locator("[data-bluffs-card] [data-role-token]")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-role-token") ?? ""));

    const names = await page
      .locator("[data-bluffs-card] [data-role-token]")
      .evaluateAll((nodes) => nodes.map((node) => node.textContent?.trim() ?? ""));

    const body = await page.locator("[data-bluffs-card]").innerText();
    await escapeAndReturnToHost();
    await page.locator("[data-bluffs-card]").waitFor({ state: "detached" });

    return { ids, names, body };
  };

  const nightCard = await cardTokens();
  assert.deepEqual(
    nightCard.ids,
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.bluffs),
    "the card renders exactly the saved bluffs",
  );
  assert.deepEqual(
    nightCard.names,
    nightBluffs,
    "the card names the same three bluffs as the demon info card",
  );

  for (const leak of ["herring", "notes", "shownRoleId", "Селёдка"]) {
    assert.equal(nightCard.body.includes(leak), false, `the bluffs card leaks ${leak}`);
  }

  // The card opens after the first night too, and keeps the same three tokens.
  await finishNight();
  const dayCard = await cardTokens();
  assert.deepEqual(dayCard.ids, nightCard.ids, "the bluffs card survives into the day phase");
  assert.deepEqual(dayCard.names, nightBluffs, "the day card names the same bluffs");

  // The card is a private handoff, not a live read: a changed bluffs list
  // published while the recipient holds it is replaced by the covered surface
  // instead of redrawing under their eyes.
  await page.locator('[data-act="menu"]').click();
  await page.locator('[data-act="bluffs-card"]').click();
  await page.waitForSelector("[data-bluffs-card]");

  const changed = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const next = structuredClone(store.state);
    next.bluffs = ["soldier", "monk", "butler"];
    const replaced = store.replaceState(next);

    return { ok: replaced.ok, bluffs: next.bluffs };
  });

  assert.equal(changed.ok, true, "a changed bluffs list is an accepted save");
  await page.locator("[data-handoff-covered]").waitFor();
  assert.equal(
    await page.locator("[data-bluffs-card]").count(),
    0,
    "a changed bluffs list replaces the open card instead of redrawing it",
  );
  assert.equal(
    await page.locator("[data-bluffs-empty]").count(),
    0,
    "the live list never reaches the open card",
  );
  await hideAndReturnToHost();
  await page.waitForSelector("[data-console]");

  // A 5–6 player game deals no bluffs: the card says so instead of rendering empty.
  const five = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();
    const game = model.createGame(5);
    const assignment = { "1": "chef", "2": "empath", "3": "soldier", "4": "poisoner", "5": "imp" };
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = [];
    game.order.forEach((id) => {
      game.players[id].name = "P" + id;
      game.players[id].claimed = true;
    });
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(five.ok, true, JSON.stringify(five));
  await route("/table");
  await page.locator('[data-act="menu"]').click();
  await page.locator('[data-act="bluffs-card"]').click();
  await page.waitForSelector("[data-bluffs-card]");
  assert.equal(await page.locator("[data-bluffs-card]").getAttribute("data-bluffs-card"), "none");
  assert.match(
    await page.locator("[data-bluffs-empty]").innerText(),
    /Нет блефов|No bluffs|Blef yoxdur/,
    "a game without bluffs says so",
  );
  await escapeAndReturnToHost();
  await page.locator("[data-bluffs-card]").waitFor({ state: "detached" });
}

// Issue #675: the Spy's grimoire overlay carries every Storyteller token: the
// impairment and protection with their source role, a Drunk's mask, madness, a
// scheduled and a registered death, the red herring and the prepared pairs.
// Notes and Demon bluffs stay out of it.
async function spyGrimoireOverlay() {
  await page.setViewportSize({ width: 390, height: 844 });
  // The token labels are asserted in Russian; an earlier case may have switched
  // the stored language, so boot again under the pinned locale.
  await page.evaluate(() => localStorage.setItem("pg.lang", "ru"));
  await page.reload();

  const seeded = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();

    const assignment = {
      1: "washerwoman",
      2: "fortuneteller",
      3: "monk",
      4: "empath",
      5: "undertaker",
      6: "virgin",
      7: "drunk",
      8: "saint",
      9: "poisoner",
      10: "spy",
      11: "imp",
      12: "slayer",
    };

    const game = model.createGame(12);
    game.order.forEach((id) => {
      game.players[id].name = "P" + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 12;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = ["soldier", "mayor", "ravenkeeper"];
    game.setup.drunkShownId = "chef";
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.setup.info.washerwoman = { roleId: "slayer", pair: ["12", "2"] };
    game.setup.herringId = "3";
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;
    const spy = game.night.queue.find((entry) => entry.roleId === "spy");

    if (!spy) return { ok: false, errors: [{ code: "step", message: "spy" }] };
    // Fixture setup: the tokens the Storyteller places in play.
    game.effects.push({
      id: "check-poison",
      kind: "poison",
      sourceId: "9",
      targetId: "2",
      start: { phase: "night", number: 1 },
      expires: { phase: "day", number: 2 },
      active: true,
    });
    game.effects.push({
      id: "check-protection",
      kind: "protected",
      sourceId: "3",
      targetId: "8",
      start: { phase: "night", number: 1 },
      expires: { phase: "day", number: 2 },
      active: true,
    });
    game.effects.push({
      id: "check-madness",
      kind: "madness",
      madness: "mutant",
      roleId: null,
      sourceId: "5",
      targetId: "5",
      start: { phase: "night", number: 1 },
      expires: null,
      active: true,
    });
    game.effects.push({
      id: "check-death",
      kind: "pukka-death",
      sourceId: "11",
      targetId: "12",
      start: { phase: "night", number: 1 },
      expires: null,
      active: true,
    });
    game.players["6"].registeredDead = true;
    game.players["1"].notes = "host secret";

    for (const step of game.night.queue) {
      if (step === spy) break;
      step.done = true;
      step.skipped = true;
    }

    if (engine.currentStep(game)?.key !== spy.key) return { ok: false, errors: [spy.key] };
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="show-grimoire"]').click();
  await page.waitForSelector("[data-grimoire-seat]");

  const seatText = async (id: string) =>
    (await page.locator(`[data-grimoire-seat="${id}"]`).innerText()).replace(/\s+/g, " ").trim();

  assert.match(await seatText("2"), /Отравлен: Отравитель/, "the poison chip names the Poisoner");
  assert.match(await seatText("8"), /Защищён: Монах/, "the protection chip names the Monk");
  assert.match(
    await seatText("7"),
    /Пьяница.*Думает, что он Повар/,
    "the Drunk is marked and the shown role is named",
  );
  assert.match(await seatText("5"), /Безумие: Аутсайдер/, "the madness is a token");
  assert.match(await seatText("12"), /Смерть запланирована/, "the pending death is a token");
  assert.match(await seatText("6"), /Считается мёртвым/, "the registered death is a token");
  assert.match(await seatText("3"), /Селёдка/, "the red herring is a token");
  const pairs = await page.locator("[data-grimoire-pairs]").innerText();
  assert.match(pairs, /Прачка.*P1.*Истребитель.*P12 или P2/, "the prepared pair is listed");
  const body = await page.locator('[role="dialog"][aria-label="Гримуар"]').innerText();
  assert.equal(body.includes("host secret"), false, "a host note stays out of the grimoire");

  // Bluffs render as localized names, so a raw role id can never appear and an
  // assertion on it would pass whatever the overlay printed.
  for (const bluff of ["Солдат", "Мэр", "Смотритель Воронов"]) {
    assert.equal(body.includes(bluff), false, `the Demon bluff ${bluff} stays out of the grimoire`);
  }

  await hideAndReturnToHost();
  await page.locator("[data-grimoire-seat]").waitFor({ state: "detached" });
}

// The game-over review shows the whole narrative log, not only the side-panel
// preview. The chronicle is rebuilt from the saved log and keeps the winner.
async function gameEndChronicle() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();

    const assignment = {
      1: "chef",
      2: "empath",
      3: "soldier",
      4: "poisoner",
      5: "imp",
    };

    const game = model.createGame(5);
    game.order.forEach((id) => {
      game.players[id].name = "P" + id;
    });
    game.setup.count = 5;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const night = engine.endNight(game);

    if (!night.ok) return night;

    const ports = {
      clock: { now: () => new Date().toISOString() },
      rng: { next: () => 0.5 },
      idFactory: { suffix: (length: number) => "c".repeat(length) },
    };

    engine.addLog(
      game,
      { secret: true, kind: "game", title: "Хроника: проверка", detail: "Ночная запись." },
      ports,
    );
    engine.addLog(
      game,
      {
        secret: true,
        kind: "night",
        title: "Хроника: выбор",
        detail: "Шаг выполнен.",
        actorId: "1",
        targetIds: ["2"],
      },
      ports,
    );
    engine.setWinner(game, "good", "demon-dead");
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };

    return store.replaceState(game);
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");
  await page.locator('[data-step="over"]').waitFor();
  await page.locator('[data-act="review"]').click();
  const chronicle = page.locator('[data-step="over"] [data-log]');
  await chronicle.waitFor();
  const text = (await chronicle.innerText()) ?? "";
  assert.ok(text.includes("Хроника: проверка"), "the review keeps the narrative lines");
  assert.ok(text.includes("P1 → P2"), "the chronicle names the actor and the target");
  assert.ok(text.includes("Победа добра"), "the winner line is part of the chronicle");
  const groups = page.locator('[data-step="over"] [data-log-group]');
  assert.ok((await groups.count()) >= 2, "the chronicle is grouped by phase");

  const labels = await groups.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("data-log-group")),
  );

  assert.ok(labels.includes("Ночь 1"), "the first section is the night");
  await page.screenshot({ path: join(screenshots, "over-chronicle-390.png") });
}

// A Sects & Violets Demon kills the player it chose (Fang Gu r3320). The
// outcome control marks that death by itself, and the Storyteller can clear it
// when a protection, an impairment or an already dead seat stops the kill.
async function svDemonOutcomePrefill() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "clockmaker",
      2: "oracle",
      3: "towncrier",
      4: "klutz",
      5: "flowergirl",
      6: "savant",
      7: "cerenovus",
      8: "vortox",
    };

    const game = model.createGame(Object.keys(assignment).length);
    game.scriptId = "snv";
    game.script = {
      ...game.script,
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      source: "official",
      roles: rules.SNV_ALL.slice(),
    };
    game.setup.count = Object.keys(assignment).length;
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = ["sage", "mathematician", "seamstress"];
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";

    if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

    for (let guard = 0; guard < 40; guard += 1) {
      const step = engine.currentStep(game);

      if (!step) break;
      window.fixtureSkip(engine, game, step.key, "browser check");
    }

    if (!engine.endNight(game).ok) return { ok: false, error: "night 1 did not end" };

    if (!engine.executeByDecision(game, "6").ok)
      return { ok: false, error: "the day did not execute" };

    if (!engine.endDay(game).ok) return { ok: false, error: "day 1 did not end" };

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "vortox") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (engine.currentStep(game)?.roleId !== "vortox") {
      return { ok: false, error: "the Vortox does not wake" };
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");

  await page.locator('[data-target][data-id="2"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-bmr-death][data-id="2"]').waitFor();
  assert.equal(
    await page.locator("[data-bmr-deaths-default]").count(),
    1,
    "the projected death list is labelled as a default",
  );
  assert.equal(
    await page.locator("[data-preview-default-deaths]").count(),
    1,
    "the completion preview repeats the default label",
  );

  const marked = await page
    .locator('[data-bmr-death][data-id="2"]')
    .evaluate((element) => element.className.includes("!bg-selected"));

  assert.equal(marked, true, "the chosen target is pre-marked as the night's death");
  assert.equal(
    await page.locator('[data-bmr-death][data-id="3"]').count(),
    0,
    "an unchosen seat is not offered as a death",
  );
  await page.locator('[data-bmr-death][data-id="2"]').click();
  await settled();
  assert.equal(
    await page.locator("[data-bmr-deaths-default]").count(),
    1,
    "a refused mandatory-death edit keeps the default label",
  );

  const stillMarked = await page
    .locator('[data-bmr-death][data-id="2"]')
    .evaluate((element) => element.className.includes("!bg-selected"));

  assert.equal(stillMarked, true, "the mandatory chosen death cannot be cleared");
  await page.locator('[data-act="step-confirm"]').click();
  await settled();

  const after = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return {
      alive: store.state.players["2"].alive,
      lastDeath: store.state.deaths.at(-1)?.playerId ?? null,
    };
  });

  assert.deepEqual(after, { alive: false, lastDeath: "2" }, "the prefilled death lands on confirm");
  await overflow();
  await page.screenshot({ path: join(screenshots, "sv-demon-prefill-390.png") });
}

// Issue #662: the Barber's swap belongs to the Demon, so the host needs an
// explicit private invitation. The card must name no other role, no other
// player and no pair before the Demon points; another Demon is never offered;
// a decline is a first-class answer; and the change cards after a real swap
// stay exactly one per swapped player.
async function seedBarberPrompt(secondDemon = true) {
  const seeded = await page.evaluate(async (secondDemon) => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "clockmaker",
      2: "barber",
      3: "oracle",
      4: "klutz",
      5: "flowergirl",
      6: "pithag",
      7: "savant",
      8: "fanggu",
    };

    const game = model.createGame(Object.keys(assignment).length);
    game.scriptId = "snv";
    game.script = {
      ...game.script,
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      source: "official",
      roles: rules.SNV_ALL.slice(),
    };
    game.setup.count = Object.keys(assignment).length;
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = ["sage", "mathematician", "seamstress"];
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";

    if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (!engine.endNight(game).ok) return { ok: false, error: "night 1 did not end" };

    if (!engine.endDay(game).ok) return { ok: false, error: "day 1 did not end" };

    if (!engine.startNight(game).ok) return { ok: false, error: "night 2 did not start" };

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "pithag") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const pithag = engine.currentStep(game);

    if (pithag?.roleId !== "pithag") return { ok: false, error: "the Pit-Hag does not wake" };

    // The Pit-Hag makes a second living Demon and kills the Barber in the same
    // step, so both the invitation and the "no other Demon" rule are real.
    const created = engine.applyCommand(game, {
      id: "browser-barber-pithag",
      type: "completeNightStep",
      payload: {
        key: pithag.key,
        targetIds: ["3"],
        roleId: "vortox",
        deathIds: ["2"],
      },
    });

    if (created.status !== "allowed") return { ok: false, created };

    if (!secondDemon && !engine.kill(game, "3", "demon")) {
      return { ok: false, error: "the first Demon did not die" };
    }

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "barber") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (engine.currentStep(game)?.roleId !== "barber") {
      return {
        ok: false,
        error: "the Barber swap does not wake",
        queue: game.night.queue.map((step) => step.roleId),
      };
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  }, secondDemon);

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");
}

async function barberPromptRevealsToTheActingDemon() {
  const card = page.locator("[data-player-card]");
  const open = page.locator('[data-act="barber-prompt"]');
  const invite = page.locator('[data-act="barber-invite"]');
  const hostSeat = (id: string) => page.locator(`[data-barber-seat="${id}"]`);
  const demon = (id: string) => page.locator(`[data-barber-demon="${id}"]`);

  const privateCard = async () => {
    await card.waitFor();
    assert.equal(await page.locator("[data-table-stage]").isVisible(), false);
    assert.equal(await card.locator("[data-barber-invite]").count(), 1);
    assert.equal(await card.locator('[data-reveal-placard="selected-you"]').count(), 1);
    assert.equal(await card.locator('[data-role-token="barber"]').count(), 1);
    assert.equal(await card.locator("[data-role-token]").count(), 1);
    assert.equal(await card.locator("[data-reveal-recipient]").count(), 0);
    assert.equal(await page.locator("[data-barber-seat], [data-barber-demon]").count(), 0);
    await overflow();

    return card.innerText();
  };

  // One-Demon games still hand off directly. Record a refusal as host.
  await page.setViewportSize({ width: 390, height: 844 });
  await seedBarberPrompt(false);
  assert.equal(await open.count(), 1);
  await open.click();
  const singleCard = await privateCard();
  await hideAndReturnToHost();
  await card.waitFor({ state: "detached" });

  const before = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return JSON.stringify({
      players: store.state.players,
      cards: store.state.night.queue.filter((entry) => entry.system === "rolechange"),
    });
  });

  await page.locator('[data-act="barber-decline"]').click();
  await settled();

  const declined = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return {
      skipped: store.state.night.queue.find((entry) => entry.roleId === "barber")?.skipped,
      after: JSON.stringify({
        players: store.state.players,
        cards: store.state.night.queue.filter((entry) => entry.system === "rolechange"),
      }),
    };
  });

  assert.equal(declined.skipped, true);
  assert.equal(declined.after, before, "a refusal moves no character and queues no card");
  assert.equal(await open.count(), 0);

  // With two Demons the host picks either, including the second one in seat order.
  await seedBarberPrompt();
  await open.click();
  await demon("3").waitFor();
  await demon("8").waitFor();
  assert.equal(await invite.count(), 0, "the host must choose the acting Demon");
  await demon("8").click();
  await invite.click();
  assert.equal(await privateCard(), singleCard, "the card does not disclose a second Demon");
  await page.screenshot({ path: join(screenshots, "barber-prompt-390.png") });
  await page.setViewportSize({ width: 1280, height: 900 });
  await overflow();
  await page.screenshot({ path: join(screenshots, "barber-prompt-1280.png") });
  await hideAndReturnToHost();
  await card.waitFor({ state: "detached" });
  assert.equal(await demon("8").getAttribute("aria-pressed"), "true");
  assert.equal(await hostSeat("3").count(), 0, "another Demon is not a legal target");
  await hostSeat("8").click();
  await hostSeat("4").click();

  const leak = await page.evaluate(async () => {
    const { model, store } = await window.PG_MODULES();

    return JSON.stringify(model.publicGameView(store.state));
  });

  for (const secret of ["barber", "vortox", "fanggu", "swap", "token"]) {
    assert.equal(leak.includes(secret), false, "the public view exposes no " + secret);
  }

  const cardsBefore = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return store.state.night.queue
      .filter((entry) => entry.system === "rolechange")
      .map((entry) => entry.key);
  });

  await page.locator('[data-act="barber-apply"]').click();
  await settled();

  const swapped = await page.evaluate(async (before: string[]) => {
    const { store } = await window.PG_MODULES();
    const cards = store.state.night.queue.filter((entry) => entry.system === "rolechange");

    return {
      three: store.state.players["3"].roleId,
      four: store.state.players["4"].roleId,
      eight: store.state.players["8"].roleId,
      added: cards
        .filter((entry) => !before.includes(entry.key))
        .map((entry) => String(entry.actorId))
        .sort(),
      unique: new Set(cards.map((entry) => entry.key)).size === cards.length,
    };
  }, cardsBefore);

  assert.equal(swapped.three, "vortox", "the other Demon is unchanged");
  assert.equal(swapped.four, "fanggu");
  assert.equal(swapped.eight, "klutz");
  assert.deepEqual(swapped.added, ["4", "8"]);
  assert.equal(swapped.unique, true);
  assert.equal(await open.count(), 0, "the invitation cannot reopen over the change cards");
  await page.setViewportSize({ width: 390, height: 844 });
  await overflow();
}

export interface BrowserCase {
  name: string;
  run: () => Promise<void>;
  /** A legacy sequence shares page state with its predecessors, so only a full run may start it. */
  focused: boolean;
}

/** One canonical registry. Focused execution, the full run and the manifest all read it. */
async function checkIntelNotebook() {
  const squareButton = page.locator('[data-intel-pane="square"]:visible');
  const playerButton = page.locator('[data-intel-pane="player"]:visible');
  const addButton = page.locator("[data-intel-add]:visible");
  const dossier = page.locator("[data-intel-dossier]:visible");
  const seats = page.locator("[data-intel-seat]:visible");

  async function expectSquare(count = 7) {
    await seats.first().waitFor();
    assert.equal(await seats.count(), count);
    assert.equal(await dossier.count(), 0, "the phone square displays only the town");
  }

  async function expectPlayer(name: string) {
    await dossier.waitFor();
    assert.equal(await dossier.locator("h2").innerText(), name);
    assert.equal(await seats.count(), 0, "the phone player pane displays only the dossier");
  }

  async function showSquare(count = 7) {
    await squareButton.click();
    await expectSquare(count);
  }

  async function expectBottomActions() {
    const actions = page.locator("[data-intel-pane]:visible, [data-intel-add]:visible");

    const controls = await actions.evaluateAll((nodes) =>
      nodes.map((node) => {
        const rect = node.getBoundingClientRect();

        const hit = document.elementFromPoint(
          rect.left + rect.width / 2,
          rect.top + rect.height / 2,
        );

        return {
          control: node.getAttribute("data-intel-pane") ?? "add",
          usable:
            rect.width >= 44 &&
            rect.height >= 44 &&
            rect.top >= innerHeight / 2 &&
            rect.bottom <= innerHeight + 1 &&
            rect.left >= 0 &&
            rect.right <= innerWidth + 1 &&
            hit !== null &&
            node.contains(hit),
        };
      }),
    );

    assert.deepEqual(controls.map((c) => c.control).sort(), ["add", "player", "square"]);
    assert.ok(
      controls.every((c) => c.usable),
      JSON.stringify(controls),
    );
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(url);
  await route("/table");
  await seed(7);
  await page.evaluate(() => localStorage.removeItem("pg.intel.tb.v1"));
  const before = await page.evaluate(() => localStorage.getItem("pg.game.v4"));
  await route("/intel");
  await page.locator("[data-intel-roster]").fill("Ada\nBen\nCaro\nDia\nEli\nFinn\nGia");
  await page.locator("[data-intel-token]").selectOption("fortuneteller");
  await page.locator("[data-intel-create]").click();
  await expectSquare();
  await expectBottomActions();
  await playerButton.click();
  await expectPlayer("Ada");
  setUiLang((await page.locator("html").getAttribute("lang")) ?? "ru");
  // Ada's Fortune Teller token rules out her public Chef story as a real Chef result.
  await addButton.click();
  await page.locator('[name="source"]').selectOption("reported");
  await page.locator('[name="role"]').selectOption("chef");
  await page.locator('[name="result"]').selectOption("7");
  await page.locator('main form button[type="submit"]').click();
  await expectPlayer("Ada");
  assert.ok(
    (await dossier.locator("li > p:visible").allTextContents()).includes(
      t("intelClue_privateAbilityBluff"),
    ),
  );
  assert.equal(await dossier.locator("[data-intel-poison]:visible").count(), 0);
  await showSquare();
  await page.locator('[data-intel-seat="6"]').click();
  await expectPlayer("Gia");
  await addButton.click();
  await page.locator('[name="role"]').selectOption("chef");
  await page.locator('main form button[type="submit"]').click();
  await expectPlayer("Gia");
  assert.ok(
    (await dossier.locator("li > p:visible").allTextContents()).includes(
      t("intelClue_doubleClaim"),
    ),
  );
  await showSquare();
  await page.locator('[data-intel-seat="2"]:visible').click();
  await expectPlayer("Caro");
  await addButton.click();
  await page.locator('[name="kind"]').selectOption("day");
  await page.locator('[name="round"]').fill("4");
  await page.locator('[name="role"]').selectOption("slayer");
  await page.locator('[name="targetA"]').selectOption("1");
  await page.locator('[name="result"]').selectOption("died");
  await page.locator('[name="source"]').selectOption("observed");
  await page.locator('main form button[type="submit"]').click();
  await expectPlayer("Caro");
  await showSquare();
  await page.waitForSelector('[data-intel-seat="2"][data-verdict="good"]');
  assert.equal(await page.locator("#intel-round").inputValue(), "4");
  assert.equal(await page.locator('[data-intel-seat="1"]').getAttribute("data-verdict"), "open");
  // The Slayer can be executed after shooting. Both readers learn about that
  // executed seat on Night 5 and disclose their results in Round 6.
  await addButton.click();
  await page.locator('[name="kind"]').selectOption("day");
  await page.locator('[name="role"]').selectOption("execution");
  await page.locator('[name="result"]').selectOption("died");
  await page.locator('[name="source"]').selectOption("observed");
  await page.locator('main form button[type="submit"]').click();
  await expectPlayer("Caro");
  await page.reload();
  await expectSquare();
  await page.waitForSelector('[data-intel-seat="2"][data-verdict="good"]');
  await page.locator('[data-intel-seat="2"]').click();
  await expectPlayer("Caro");
  await showSquare();
  await page.locator("#intel-round").fill("6");
  await page.locator("#intel-round").evaluate((element) => element.blur());
  await page.locator('[data-intel-seat="4"]').click();
  await expectPlayer("Eli");
  await addButton.click();
  await page.locator('[name="kind"]').selectOption("night");
  await page.locator('[name="round"]').fill("5");
  await page.locator('[name="role"]').selectOption("ravenkeeper");
  await page.locator('[name="targetA"]').selectOption("2");
  await page.locator('[name="result"]').selectOption("chef");
  await page.locator('main form button[type="submit"]').click();
  await expectPlayer("Eli");
  await page.waitForSelector('[data-intel-poison="5"]');
  assert.ok((await dossier.innerText()).includes("Caro"));
  await showSquare();
  await page.waitForSelector('[data-intel-seat="4"][data-verdict="conflict"]');
  await page.locator('[data-intel-seat="3"]').click();
  await expectPlayer("Dia");
  await addButton.click();
  await page.locator('[name="kind"]').selectOption("night");
  await page.locator('[name="round"]').fill("5");
  await page.locator('[name="role"]').selectOption("undertaker");
  await page.locator('[name="targetA"]').selectOption("2");
  await page.locator('[name="result"]').selectOption("mayor");
  await page.locator('main form button[type="submit"]').click();
  await expectPlayer("Dia");
  const tied = page.locator('[data-intel-poison="5"][data-poison-leaders="3,4"]');
  await tied.first().waitFor();
  assert.match(await tied.first().innerText(), /Dia/);
  assert.match(await tied.first().innerText(), /Eli/);
  await showSquare();
  await page.locator('[data-intel-night-leaders="5"] button[data-leader-seat="4"]').click();
  await expectPlayer("Eli");
  await showSquare();
  await page.locator("#intel-round").fill("5");
  await page.locator("#intel-round").evaluate((element) => element.blur());
  await page.waitForSelector('[data-intel-seat="4"][data-verdict="open"]');
  assert.equal(await page.locator("[data-intel-night-leaders]:visible").count(), 0);
  await page.locator('[data-intel-seat="4"]').click();
  await expectPlayer("Eli");
  assert.equal(await page.locator("[data-intel-poison]:visible").count(), 0);
  await overflow();

  // Ada saw the Fortune Teller token. Her nomination can miss a healthy Virgin if Ada is the Drunk.
  await showSquare();
  await page.locator('[data-intel-seat="5"]').click();
  await expectPlayer("Finn");
  await addButton.click();
  await page.locator('[name="kind"]').selectOption("claim");
  await page.locator('[name="round"]').fill("2");
  await page.locator('[name="recordedRound"]').fill("2");
  await page.locator('[name="role"]').selectOption("virgin");
  await page.locator('main form button[type="submit"]').click();
  await expectPlayer("Finn");
  await addButton.click();
  await page.locator('[name="kind"]').selectOption("day");
  await page.locator('[name="round"]').fill("2");
  await page.locator('[name="role"]').selectOption("virgin");
  await page.locator('[name="targetA"]').selectOption("0");
  await page.locator('[name="result"]').selectOption("nothing");
  await page.locator('[name="source"]').selectOption("observed");
  await page.locator('main form button[type="submit"]').click();
  await expectPlayer("Finn");
  const explanations = await dossier.locator("li > p:visible").allTextContents();
  assert.ok(explanations.includes(t("intelClue_virginNominatorDrunk")), explanations.join("\n"));
  const lead = dossier.locator('[data-intel-poison="2"][data-poison-actor="5"]');
  assert.equal(await lead.locator(":scope > p:visible").innerText(), t("intelPoisonBasis_claim"));
  await showSquare();
  assert.equal(await page.locator('[data-intel-seat="5"]').getAttribute("data-verdict"), "open");

  // Ada publicly claims Virgin. Gia's Chef claim cannot turn Ada's missed nomination into a poison clue.
  await page.locator('[data-intel-seat="0"]').click();
  await expectPlayer("Ada");
  await addButton.click();
  await page.locator('[name="kind"]').selectOption("claim");
  await page.locator('[name="round"]').fill("7");
  await page.locator('[name="role"]').selectOption("virgin");
  const virgin = await page.locator('[name="role"] option:checked').innerText();
  await page.locator('main form button[type="submit"]').click();
  await expectPlayer("Ada");
  await addButton.click();
  await page.locator('[name="kind"]').selectOption("day");
  await page.locator('[name="role"]').selectOption("virgin");
  await page.locator('[name="targetA"]').selectOption("6");
  await page.locator('[name="result"]').selectOption("nothing");
  await page.locator('[name="source"]').selectOption("observed");
  await page.locator('main form button[type="submit"]').click();
  await expectPlayer("Ada");
  const claims = await dossier.locator('li[id^="intel-e-"] p:visible').allTextContents();
  assert.ok(claims.includes(t("intelClaimsRole", { who: "Ada", role: virgin })));
  assert.equal(await dossier.locator('[data-intel-poison="7"]').count(), 0);
  await showSquare();
  await page.locator('[data-intel-seat="6"]').click();
  await expectPlayer("Gia");
  const nominatorClues = await dossier.locator("li > p:visible").allTextContents();
  assert.ok(nominatorClues.includes(t("intelClue_virginNomineePrivateRole")));
  assert.ok(!nominatorClues.includes(t("intelClue_virginNominatorDrunk")));

  await page.setViewportSize({ width: 320, height: 568 });
  await page.evaluate(() => localStorage.removeItem("pg.intel.tb.v1"));
  await page.reload();

  const names = Array.from(
    { length: 15 },
    (_, i) => `AlexandrovnaKonstantinopoulouGulnarHasanli${i + 1}`,
  );

  await page.locator("[data-intel-roster]").fill(names.join("\n"));
  await page.locator("[data-intel-token]").selectOption("poisoner");
  await overflow();
  await page.locator("[data-intel-create]").click();
  await expectSquare(15);
  await overflow();

  const buttons = await seats.evaluateAll((nodes) =>
    nodes.map((node) => {
      const rect = node.getBoundingClientRect();

      return {
        label: node.getAttribute("aria-label"),
        width: rect.width,
        height: rect.height,
        inside: rect.left >= 0 && rect.right <= innerWidth + 1,
      };
    }),
  );

  for (const [i, button] of buttons.entries()) {
    assert.ok(button.label?.includes(names[i]!), "each seat retains its full accessible name");
    assert.ok(button.width >= 44 && button.height >= 44 && button.inside, JSON.stringify(button));
  }

  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  await expectBottomActions();
  await page.locator('[data-intel-seat="14"]:visible').click();
  await expectPlayer(names[14]!);
  await overflow();
  await expectBottomActions();
  await addButton.click();
  await page.locator('[name="kind"]').selectOption("note");
  await page.locator('[name="actor"]').selectOption("13");
  await page.locator('[name="note"]').fill("Recorded for the adjacent seat");
  await page.locator('main form button[type="submit"]').click();
  await expectPlayer(names[13]!);
  assert.ok((await dossier.innerText()).includes("Recorded for the adjacent seat"));
  await showSquare(15);
  await page.locator('[data-intel-seat="14"]:visible').click();
  await expectPlayer(names[14]!);
  assert.ok(!(await dossier.innerText()).includes("Recorded for the adjacent seat"));

  // The owner's public Chef bluff remains in the notebook after another player reads their role.
  const editor = page.locator("[data-intel-editor]:visible");
  const field = (name: string) => editor.locator('[name="' + name + '"]');

  async function logEntry(
    actor: number,
    round: number,
    kind: "claim" | "day" | "night",
    role: string,
    details: Record<string, string> = {},
  ) {
    await addButton.click();
    await field("kind").selectOption(kind);
    await field("actor").selectOption(String(actor));
    await field("round").fill(String(round));
    await field("role").selectOption(role);
    const roleName = await field("role").locator("option:checked").innerText();

    for (const [control, value] of Object.entries(details))
      await field(control).selectOption(value);
    await editor.locator('button[type="submit"]').click();
    await expectPlayer(names[actor]!);

    return roleName;
  }

  const chef = await logEntry(0, 1, "claim", "chef");
  await logEntry(1, 2, "day", "virgin", { targetA: "0", result: "nothing", source: "observed" });
  assert.ok(
    (await dossier.locator("li > p:visible").allTextContents()).includes(t("intelClue_virginMiss")),
  );
  assert.equal(await dossier.locator("[data-intel-poison]:visible").count(), 0);

  await logEntry(2, 3, "day", "dawn", { result: "died", source: "observed" });
  await logEntry(2, 3, "night", "ravenkeeper", { targetA: "0", result: "poisoner" });
  assert.equal(await dossier.locator("[data-intel-poison]:visible").count(), 0);

  await page.reload();
  await expectSquare(15);

  for (const seat of [1, 2])
    assert.equal(
      await page.locator('[data-intel-seat="' + seat + '"]').getAttribute("data-verdict"),
      "open",
    );
  await page.locator('[data-intel-seat="0"][data-verdict="evil"]').click();
  await expectPlayer(names[0]!);
  const history = await dossier.locator('li[id^="intel-e-"] p:visible').allTextContents();
  assert.ok(history.includes(t("intelClaimsRole", { who: names[0], role: chef })));

  assert.equal(await page.evaluate(() => localStorage.getItem("pg.game.v4")), before);
  await page.setViewportSize({ width: 390, height: 844 });
}

async function sandboxScriptFromPaste() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const characters = [
    ["ashwarden", "Ashwarden", "townsfolk", "Ferry a soul past the gate."],
    ["bellringer", "Bellringer", "townsfolk", "Ring before dawn."],
    ["cinder", "Cinder", "townsfolk", "Warm a cold seat."],
    ["duskcaller", "Duskcaller", "townsfolk", "Call the evening."],
    ["emberwright", "Emberwright", "townsfolk", "Forge a quiet promise."],
    ["frostseer", "Frostseer", "townsfolk", "Read the frost."],
    ["glimmer", "Glimmer", "townsfolk", "Shine on one player."],
    ["hollow", "Hollow", "outsider", "A hollow witness."],
    ["ironjaw", "Ironjaw", "minion", "Bite through a vote."],
    ["nightmaw", "Nightmaw", "demon", "Swallow the lantern."],
  ] as const;

  const script = {
    _meta: { name: "Ashen Vigil", author: "Sandbox" },
    roles: characters.map(([id, name, team, ability]) => ({ id, name, team, ability })),
  };

  await page.locator('[data-act="script"]').click();
  await page.locator('details[data-script-section="clipboard"] > summary').click();
  await page.locator("[data-script-text]").fill(JSON.stringify(script));
  await page.locator('[data-act="script-text"]').click();
  await page.locator(".script-preview").waitFor();
  const preview = await page.locator(".script-preview").innerText();
  assert.match(preview, /Ashen Vigil/);
  assert.match(preview, /10/, "all ten script roles are counted");
  const acceptScriptDialog = (dialog: PageDialog) => dialog.accept();
  page.on("dialog", acceptScriptDialog);
  await page.locator('[data-act="apply-script"]').click();
  page.off("dialog", acceptScriptDialog);
  await page.locator('[data-tab="manual"]').click();
  const card = page.locator('.bag-role[data-role="ashwarden"]');
  await card.waitFor();
  await card.scrollIntoViewIfNeeded();
  assert.equal(await card.getAttribute("data-team"), "townsfolk");
  const cardText = await card.innerText();
  assert.match(cardText, /Ashwarden/);
  assert.match(cardText, /Ferry a soul past the gate/);
  assert.match(cardText, /Горожане|Townsfolk/i, "the team label resolves from the definition");

  const started = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const assignment = {
      "1": "ashwarden",
      "2": "bellringer",
      "3": "cinder",
      "4": "duskcaller",
      "5": "emberwright",
      "6": "ironjaw",
      "7": "nightmaw",
    };

    const patched = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          count: 7,
          resetRoster: true,
          phase: "setup",
          roles: Object.values(assignment),
          bluffs: ["frostseer", "glimmer", "hollow"],
          drunkShownId: null,
          lunaticShownId: null,
          evilTwinGoodId: null,
        },
      },
    });

    if (patched.status !== "allowed") return patched;

    return store.dispatch({ type: "startGame", payload: { options: { assignment } } });
  });

  assert.equal(started.status, "allowed", JSON.stringify(started));
  await route("/table");
  await page.locator('[data-console="table"]').waitFor();
  await overflow();

  const board = (
    await page
      .locator("[data-game-table] button")
      .evaluateAll((els) => els.map((el) => el.getAttribute("aria-label") ?? ""))
  )
    .join(" ")
    .toLowerCase();

  for (const name of ["Ashwarden", "Nightmaw", "Ironjaw"]) {
    assert.ok(board.includes(name.toLowerCase()), name + " is on the board");
  }

  await page.screenshot({ path: join(screenshots, "sandbox-script-table-390.png") });

  await page.reload();
  await settled();

  const restored = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return {
      id: store.state.script?.id ?? "",
      characters: Object.keys(store.state.script?.characters ?? {}),
      roles: Object.values(store.state.players ?? {}).map((player) => player.roleId),
    };
  });

  assert.ok(restored.id.startsWith("custom-"), "the sandbox script survives a reload");
  assert.ok(restored.characters.includes("ashwarden"), "the definitions survive a reload");
  assert.ok(restored.roles.includes("ashwarden"), "the seats keep their sandbox roles");
  assert.ok(restored.roles.includes("nightmaw"), "the Demon seat keeps its sandbox role");

  await page.evaluate(() => {
    history.pushState(null, "", "/pocket/");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.waitForFunction(() => document.body.dataset.route === "home");
  const customCast = page.locator('[data-home-cast="custom"]');
  await customCast.waitFor();
  const customCastText = await customCast.innerText();
  assert.match(customCastText, /10/, "a custom scenario shows its own role count");
  assert.match(customCastText, /Ashen Vigil/i, "a custom scenario shows its own name");
  assert.equal(
    /Trouble Brewing/i.test(customCastText),
    false,
    "a custom scenario is not labelled as Trouble Brewing",
  );
}

async function azReferenceAndTips() {
  const reader = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await reader.addInitScript(() => localStorage.setItem("pg.lang", "az"));
    const tab = await reader.newPage();
    await tab.goto(new URL("reference/chef", url).href);
    await tab.waitForFunction(() => document.documentElement.lang === "az");

    const role = await tab.evaluate(() => {
      const chef = window.PG?.roles?.find((entry) => entry.id === "chef");

      return chef ? { name: chef.name, ability: chef.ability } : null;
    });

    assert.ok(role && role.name && role.ability, "the Azerbaijani role catalog loads");
    await tab.getByRole("heading", { name: role.name }).waitFor();

    const azBehavior = await tab.evaluate(async (base) => {
      const response = await fetch(new URL("assets/data/reference.az.json", base));

      // SAFETY: the locally served reference catalog is generated from this repo's role data.
      const data = (await response.json()) as {
        roles: Record<string, { rules: Array<{ behavior: string }> }>;
      };

      return data.roles.chef?.rules[0]?.behavior ?? "";
    }, url);

    assert.ok(azBehavior.length > 20, "the Azerbaijani reference dataset is served");
    await tab.waitForFunction(
      (text) => document.querySelector("article")?.innerText.includes(text) ?? false,
      azBehavior,
    );
    const article = await tab.locator("article").innerText();
    assert.match(
      article,
      new RegExp(role.ability.slice(0, 12)),
      "the Azerbaijani ability is shown",
    );
    assert.doesNotMatch(
      article,
      /The role module counts each pair/,
      "no English fallback rule text",
    );
    assert.equal(
      await tab.locator('select.lang-switch[aria-label="Dil"]').count(),
      1,
      "the localized language dropdown is present",
    );
    assert.equal(
      await tab.locator('[aria-label="Language"]').count(),
      0,
      "aria labels are localized",
    );

    await sheetRouteFor(tab, "/sheet/az");
    await tab.locator('[data-scenario="tb"]').click();
    await tab.waitForSelector('[data-role-tips="chef"]');
    await tab.locator('[data-role-tips="chef"]').click();
    await tab.waitForSelector('[data-tips-dialog="chef"]');

    const tips = await tab.evaluate(async (base) => {
      // SAFETY: the locally served Azerbaijani tips catalog uses the shipped roles map.
      const az = (await (await fetch(new URL("assets/data/tips.az.json", base))).json()) as {
        roles: Record<string, { main: string }>;
      };

      // SAFETY: the locally served tips catalog uses the shipped roles map.
      const en = (await (await fetch(new URL("assets/data/tips.json", base))).json()) as {
        roles: Record<string, { main: string }>;
      };

      const dialog = document.querySelector<HTMLElement>('[data-tips-dialog="chef"]');

      return {
        shown: dialog?.querySelector("p")?.textContent ?? "",
        az: az.roles.chef?.main ?? "",
        en: en.roles.chef?.main ?? "",
      };
    }, url);

    assert.equal(tips.shown.trim(), tips.az.trim(), "the Azerbaijani tips dataset is shown");
    assert.notEqual(tips.shown.trim(), tips.en.trim(), "the English tips are not used for AZ");

    const fallback = await readFile(join(dist, "404.html"), "utf8");

    for (const text of [
      "Grimoria недоступна по этому адресу.",
      "Grimoria is not available at this path.",
      "Grimoria bu ünvanda əlçatan deyil.",
    ])
      assert.ok(fallback.includes(text), `fallback copy present: ${text}`);
    assert.match(fallback, /document\.documentElement\.lang = lang/);
    const index = await readFile(join(dist, "index.html"), "utf8");
    assert.match(index, /<noscript>[^<]*[\u0400-\u04FF]/, "the built noscript copy is localized");
  } finally {
    await reader.close();
  }
}

async function demoLanguages() {
  const cases = [
    {
      lang: "en",
      expectedTitle: "First night: introducing evil",
      expectedDone: "Summary",
      expectedWinner: "Good wins",
      languageLabel: "Language",
      labels: ["Log", "Seats", "Next step", "Reset demo", "Roles dealt"],
      names: ["Amy", "Boris"],
    },
    {
      lang: "az",
      expectedTitle: "İlk gecə: şərin tanıdılması",
      expectedDone: "Yekun",
      expectedWinner: "Xeyir qalib gəldi",
      languageLabel: "Dil",
      labels: ["Jurnal", "Yerlər", "Növbəti addım", "Nümunəni sıfırla", "Rollar paylandı"],
      names: ["Aysel", "Boris"],
    },
  ] as const;

  for (const item of cases) {
    const reader = await browser.newContext({ viewport: { width: 390, height: 844 } });

    try {
      await reader.addInitScript(LANGUAGE_INIT[item.lang]!);
      const tab = await reader.newPage();
      await tab.goto(new URL("demo", url).href);
      await tab.waitForSelector(".demo");
      await tab.waitForFunction((code) => document.documentElement.lang === code, item.lang);
      const title = await tab.locator(".demo-card h2").first().innerText();
      assert.equal(title, item.expectedTitle, `${item.lang}: the demo title follows the language`);
      const body = await tab.locator(".demo").innerText();
      assert.doesNotMatch(body, /[А-Яа-яЁё]/, `${item.lang}: the demo has no Russian copy`);
      const seats = await tab.locator(".demo-seats").innerText();

      for (const name of item.names) assert.ok(seats.includes(name), `${item.lang}: seat ${name}`);

      for (const label of item.labels)
        assert.ok(
          body.toLocaleLowerCase(item.lang).includes(label.toLocaleLowerCase(item.lang)),
          `${item.lang}: localized label ${label}`,
        );
      assert.equal(
        await tab.locator("select.lang-switch").getAttribute("aria-label"),
        item.languageLabel,
        `${item.lang}: the legacy language control is localized`,
      );
      const next = tab.locator('[data-act="next"]');
      let advanced = 0;

      while (await next.isEnabled()) {
        const previous = await tab.locator(".demo-card h2").first().innerText();
        await next.click();
        await tab.waitForFunction((prev) => {
          const button = document.querySelector<HTMLButtonElement>('[data-act="next"]');

          return (
            Boolean(button?.disabled) ||
            document.querySelector(".demo-card h2")?.textContent !== prev
          );
        }, previous);
        assert.equal(
          await tab.locator("[data-demo-error]").count(),
          0,
          `${item.lang}: the demo step does not fail`,
        );
        assert.doesNotMatch(
          await tab.locator(".demo").innerText(),
          /[А-Яа-яЁё]/,
          `${item.lang}: the demo log stays localized after step ${advanced + 1}`,
        );
        advanced += 1;
        assert.ok(advanced <= 20, `${item.lang}: the demo terminates`);
      }

      assert.equal(advanced, 18, `${item.lang}: every demo scene ran`);
      assert.equal(
        await tab.locator(".demo-card h2").first().innerText(),
        item.expectedDone,
        `${item.lang}: the demo completes`,
      );
      const finalBody = await tab.locator(".demo").innerText();
      assert.ok(finalBody.includes("18 / 18"), `${item.lang}: every demo scene ran`);
      assert.ok(
        finalBody.includes(item.expectedWinner),
        `${item.lang}: the localized winner appears`,
      );
    } finally {
      await reader.close();
    }
  }

  const reader = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await reader.addInitScript(LANGUAGE_INIT.en!);
    const tab = await reader.newPage();
    await tab.goto(new URL("demo", url).href);
    await tab.waitForSelector(".demo");
    await tab.locator('[data-act="next"]').click();
    await tab.waitForFunction(() =>
      document.querySelector(".demo-card h2")?.textContent?.startsWith("First night: "),
    );
    assert.ok((await tab.locator(".demo-seats").innerText()).includes("Amy"), "EN names start");
    await tab.locator("[data-app-bar-toggle]").click();
    await tab.locator("select.lang-switch").selectOption("az");
    await tab.waitForFunction(
      (title) => document.querySelector(".demo-card h2")?.textContent === title,
      "İlk gecə: şərin tanıdılması",
    );
    await tab.waitForFunction(() => document.documentElement.lang === "az");
    const azBody = await tab.locator(".demo").innerText();
    assert.ok(
      (await tab.locator(".demo-seats").innerText()).includes("Aysel"),
      "AZ names replace EN names",
    );
    assert.equal(
      (await tab.locator(".demo-seats").innerText()).includes("Amy"),
      false,
      "no stale EN name",
    );
    assert.ok(
      azBody.includes("Jurnal") && azBody.includes("Yerlər"),
      "AZ labels follow the switch",
    );
    assert.doesNotMatch(azBody, /[А-Яа-яЁё]/, "the switched demo has no Russian copy");
    await tab.locator("[data-app-bar-toggle]").click();
    await tab.locator("select.lang-switch").selectOption("en");
    await tab.waitForFunction(
      (title) => document.querySelector(".demo-card h2")?.textContent === title,
      "First night: introducing evil",
    );
    await tab.waitForFunction(() => document.documentElement.lang === "en");
    assert.ok((await tab.locator(".demo-seats").innerText()).includes("Amy"), "EN names return");
    assert.equal(
      (await tab.locator(".demo-seats").innerText()).includes("Aysel"),
      false,
      "no stale AZ name",
    );
  } finally {
    await reader.close();
  }
}

async function privateDraftAndRouteHygiene() {
  await page.setViewportSize({ width: 390, height: 844 });

  // F-26: a restored reading page keeps its route, while a host page hands off.
  for (const path of ["/help", "/demo"]) {
    await route(path);
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
    );
    await settled();
    assert.equal(
      new URL(page.url()).pathname,
      "/pocket" + path,
      `a restored ${path} page keeps its reading route`,
    );
    assert.equal(
      await page.evaluate(() => document.body.dataset.route),
      path.slice(1),
      `a restored ${path} page keeps its screen`,
    );
  }

  await route("/table");
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  );
  await page.waitForFunction(() => document.body.dataset.route === "player");
  assert.equal(
    new URL(page.url()).pathname,
    "/pocket/player",
    "a restored host page still returns to handoff",
  );

  // F-27: the design prototypes route does not ship as a production route.
  await seed(7);
  await route("/table");
  await page.evaluate((href) => {
    history.pushState(null, "", href);
    dispatchEvent(new PopStateEvent("popstate"));
  }, "/pocket/prototypes");
  await page.waitForFunction(() =>
    ["prototypes", "table"].includes(document.body.dataset.route ?? ""),
  );
  await settled();
  assert.equal(
    await page.evaluate(() => document.body.dataset.route),
    "table",
    "/prototypes falls back instead of serving the prototype screen",
  );
  assert.equal(
    await page.locator('header :text-is("Prototypes")').count(),
    0,
    "no prototype screen copy ships in production",
  );

  // F-24: import and export JSON never persists and clears from memory.
  await route("/table");
  await openTableMenu();
  await page.locator('[data-act="import"]:visible').click();
  await page.waitForSelector("[data-import-text]");
  await page.locator("[data-import-text]").fill("PRIVATE_IMPORT_JSON_MARKER");
  assert.equal(
    await page.evaluate(() =>
      Object.values(localStorage).some((value) => value?.includes("PRIVATE_IMPORT_JSON_MARKER")),
    ),
    false,
    "import text is never written to storage",
  );
  await page.locator('[role="dialog"] [data-act="close"]').first().click();
  await settled();
  await openTableMenu();
  await page.locator('[data-act="import"]:visible').click();
  await page.waitForSelector("[data-import-text]");
  assert.equal(
    await page.locator("[data-import-text]").inputValue(),
    "",
    "reopening import after close shows no prior JSON",
  );

  const exported = await page.evaluate(async () => (await window.PG_MODULES()).store.exportGame());
  assert.match(exported, /pocket-grimoire/);
  await page.locator("[data-import-text]").fill(exported);
  await page.evaluate(() => localStorage.setItem("pg.stepDraft", "PRIVATE_STEP_DRAFT_MARKER"));
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator('[data-act="apply-import"]').click();
  await page.locator('[role="dialog"]').waitFor({ state: "hidden" });
  await settled();
  assert.equal(
    await page.evaluate(
      () => localStorage.getItem("pg.stepDraft")?.includes("PRIVATE_STEP_DRAFT_MARKER") ?? false,
    ),
    false,
    "import replacement clears the prior step draft",
  );
  await openTableMenu();
  await page.locator('[data-act="import"]:visible').click();
  await page.waitForSelector("[data-import-text]");
  assert.equal(
    await page.locator("[data-import-text]").inputValue(),
    "",
    "reopening import after a successful apply shows no private JSON",
  );
  await page.locator('[role="dialog"] [data-act="close"]').first().click();
  await settled();

  await openTableMenu();
  await page.locator('[data-act="export"]:visible').first().click();
  await page.waitForSelector("textarea[readonly]");
  assert.match(await page.locator("textarea[readonly]").inputValue(), /pocket-grimoire/);
  assert.equal(
    await page.evaluate(() =>
      Object.values(localStorage).some((value) => value?.includes("pocket-grimoire")),
    ),
    false,
    "export JSON is never written to storage",
  );
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    store.dispatch({ type: "newGame", payload: { count: 8 } });
  });
  await page.waitForFunction(
    () => document.querySelector<HTMLTextAreaElement>("textarea[readonly]")?.value === "",
  );
  await page.locator('[role="dialog"] [data-act="close"]').first().click();
  await settled();

  // F-25: lifecycle changes remove the stored step draft key.
  await seed(7);
  await route("/table");
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector("[data-step-sheet]");
  await page.waitForFunction(() => localStorage.getItem("pg.stepDraft") !== null);

  const live = await page.evaluate(() => {
    const draft = JSON.parse(localStorage.getItem("pg.stepDraft") ?? "null");

    return { key: draft?.key ?? null, targets: Array.isArray(draft?.targets) };
  });

  assert.equal(isString(live.key), true, "a live night step stores its draft");
  assert.equal(live.targets, true, "the stored draft carries its step fields");
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const result = store.dispatch({
      type: "setWinner",
      payload: { team: "good", reason: "manual" },
    });

    if (result.status !== "allowed") throw new Error(JSON.stringify(result));
  });
  await page.waitForSelector('[data-step="over"]');
  await page.waitForFunction(() => localStorage.getItem("pg.stepDraft") === null);
  assert.equal(
    await page.evaluate(async () => {
      const { store } = await window.PG_MODULES();

      return store.getSnapshot().state.night.queue.some((step) => !step.done && !step.skipped);
    }),
    true,
    "the night queue still holds an unfinished step when the game ends",
  );
  assert.equal(
    await page.evaluate(() => localStorage.getItem("pg.stepDraft")),
    null,
    "reaching game over removes the live step draft",
  );

  await page.evaluate(() => localStorage.setItem("pg.stepDraft", "PRIVATE_STEP_DRAFT_MARKER"));
  await page.reload();
  await page.waitForSelector('[data-step="over"]');
  await page.waitForFunction(() => localStorage.getItem("pg.stepDraft") === null);
  await settled();
  assert.equal(
    await page.evaluate(() => localStorage.getItem("pg.stepDraft")),
    null,
    "reloading on a finished game discards a stale draft without reading it",
  );
  assert.equal(
    await page.locator("[data-step-sheet]").count(),
    0,
    "a finished game shows no live night step",
  );

  await page.evaluate(() => localStorage.setItem("pg.stepDraft", "PRIVATE_STEP_DRAFT_MARKER"));
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator('[data-act="new-game"]').click();
  await page.locator('[data-act="new-game"]').click();
  await page.waitForURL(/\/bag/);
  assert.equal(
    await page.evaluate(() => localStorage.getItem("pg.stepDraft")),
    null,
    "starting a new game removes the prior step draft",
  );

  await seed(7, "deal");
  await page.evaluate(() => localStorage.setItem("pg.stepDraft", "PRIVATE_STEP_DRAFT_MARKER"));
  await route("/table");
  await page.waitForFunction(() => localStorage.getItem("pg.stepDraft") === null);
  assert.equal(
    await page.evaluate(() => localStorage.getItem("pg.stepDraft")),
    null,
    "a table without a live night step removes a stale draft",
  );
}

async function sheetRouteFor(tab: Page, path: string) {
  await tab.evaluate((href) => {
    history.pushState(null, "", href);
    dispatchEvent(new PopStateEvent("popstate"));
  }, "/pocket" + path);
  await tab.waitForSelector(".sheet-page");
  await settled(tab);
}

// #823: a corrupt v4 save is backed up and warned about without losing the
// original; a valid legacy v3 save migrates into v4 on boot.
async function corruptSaveAndLegacyFallback() {
  const corruptRaw = '{"v":4,"revision":9,"players":null}';
  const corruptContext = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await corruptContext.addInitScript(installTestEntry);
    await corruptContext.addInitScript((raw) => {
      if (sessionStorage.getItem("pg-test-corrupt-seeded") !== "1") {
        sessionStorage.setItem("pg-test-corrupt-seeded", "1");
        localStorage.setItem("pg.game.v4", raw);
      }
    }, corruptRaw);
    const tab = await corruptContext.newPage();
    await tab.goto(new URL("help", url).href);
    await tab.waitForSelector(".help");

    const corrupt = await tab.evaluate(async () => {
      const { store } = await window.PG_MODULES();
      const backups: Array<{ key: string; value: string | null }> = [];

      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);

        if (key?.startsWith("pg.game.broken."))
          backups.push({ key, value: localStorage.getItem(key) });
      }

      return {
        backups,
        backupKey: store.loadStatus.backupKey,
        loadStatus: { ...store.loadStatus },
        primary: localStorage.getItem("pg.game.v4"),
        warningHidden: document.getElementById("storage-status")?.hidden ?? true,
        warningText: document.getElementById("storage-status")?.textContent ?? "",
        storageError: store.state.storageError,
        fresh: {
          v: store.state.v,
          phase: store.state.phase,
          seats: store.state.order.length,
        },
      };
    });

    assert.equal(
      corrupt.loadStatus.ok,
      false,
      "a corrupt save reports a failed load: " + JSON.stringify(corrupt),
    );
    assert.equal(
      corrupt.backupKey?.startsWith("pg.game.broken."),
      true,
      "a backup key is returned",
    );
    assert.equal(corrupt.backups.length, 1, "exactly one backup is written");
    assert.equal(corrupt.backups[0]!.key, corrupt.backupKey, "the backup key names the backup");
    assert.equal(corrupt.backups[0]!.value, corruptRaw, "the backup keeps the original bytes");
    assert.equal(corrupt.primary, corruptRaw, "the damaged primary is not overwritten");
    assert.match(corrupt.loadStatus.error ?? "", /kept as pg\.game\.broken\./);
    assert.equal(corrupt.warningHidden, false, "the storage warning is visible");
    assert.ok(corrupt.warningText.trim().length > 0, "the storage warning has localized copy");
    assert.deepEqual(
      corrupt.fresh,
      { v: 4, phase: "setup", seats: 8 },
      "a fresh setup game is usable after the corrupt load",
    );
    assert.ok(corrupt.storageError, "the fresh state carries the recovery error");

    // Navigating to the bag without a document reload applies the first
    // random bag; that save recovers the primary while keeping the backup.
    await tab.evaluate(() => {
      history.pushState(null, "", "/pocket/bag");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await tab.waitForSelector(".setup");
    await tab.waitForFunction(async () => {
      const { store } = await window.PG_MODULES();

      return store.state.setup.roles.length > 0;
    });

    const recovered = await tab.evaluate(async () => {
      const { store } = await window.PG_MODULES();
      const keys: string[] = [];

      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);

        if (key?.startsWith("pg.game.broken.")) keys.push(key);
      }

      // SAFETY: the check just persisted this v4 save to localStorage.
      const primary = JSON.parse(localStorage.getItem("pg.game.v4") ?? "null") as {
        v?: number;
        phase?: string;
      } | null;

      return {
        keys,
        primary,
        backup: localStorage.getItem(store.loadStatus.backupKey ?? ""),
        warningHidden: document.getElementById("storage-status")?.hidden ?? true,
        roles: store.state.setup.roles.length,
      };
    });

    assert.deepEqual(recovered.keys, [corrupt.backupKey], "recovery keeps one backup");
    assert.equal(recovered.backup, corruptRaw, "recovery leaves the original backup intact");
    assert.equal(recovered.primary?.v, 4, "the recovered primary is a valid v4 save");
    assert.equal(recovered.primary?.phase, "setup", "the recovered primary is a setup game");
    assert.ok(recovered.roles > 0, "the bag applies a playable setup after recovery");
    assert.equal(recovered.warningHidden, true, "the warning clears after the fresh save");

    await tab.reload();
    await tab.waitForSelector(".setup");

    const afterReload = await tab.evaluate(async (backupKey) => {
      const { store } = await window.PG_MODULES();
      const keys: string[] = [];

      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);

        if (key?.startsWith("pg.game.broken.")) keys.push(key);
      }

      // SAFETY: the check just persisted this v4 save to localStorage.
      const primary = JSON.parse(localStorage.getItem("pg.game.v4") ?? "null") as {
        v?: number;
      } | null;

      return {
        keys,
        primary,
        backup: localStorage.getItem(backupKey),
        roles: store.state.setup.roles.length,
        warningHidden: document.getElementById("storage-status")?.hidden ?? true,
      };
    }, corrupt.backupKey);

    assert.deepEqual(
      afterReload.keys,
      [corrupt.backupKey],
      "a reload keeps one backup, not a copy",
    );
    assert.equal(afterReload.backup, corruptRaw, "the backup survives the recovered reload");
    assert.equal(afterReload.primary?.v, 4, "the recovered game reloads as v4");
    assert.ok(afterReload.roles > 0, "the recovered roles survive a reload");
    assert.equal(afterReload.warningHidden, true, "no stale warning returns after reload");
  } finally {
    await corruptContext.close();
  }

  // SAFETY: JSON round-trip of the model's own state; the v3 fixture only edits known top-level fields.
  const legacy = JSON.parse(JSON.stringify(createModelGame(7))) as ExternalRecord;
  legacy.v = 3;
  legacy.scriptId = "tb";
  delete legacy.script;
  // SAFETY: createModelGame populates every seat id with a player object carrying `name`.
  const legacyPlayers = legacy.players as Record<string, { name: string }>;
  legacyPlayers["1"]!.name = "Legacy";
  const legacyContext = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await legacyContext.addInitScript(installTestEntry);
    await legacyContext.addInitScript(
      (save) => localStorage.setItem("pg.game.v3", save),
      JSON.stringify(legacy),
    );
    const tab = await legacyContext.newPage();
    await tab.goto(new URL("help", url).href);
    await tab.waitForSelector(".help");

    const migrated = await tab.evaluate(async () => {
      const { store } = await window.PG_MODULES();

      return {
        v: store.state.v,
        scriptId: store.state.scriptId ?? store.state.script?.id ?? null,
        migratedFrom: store.state.migratedFrom,
        migrated: store.loadStatus.migrated,
        legacyName: store.state.players["1"]?.name,
        scriptRoles: store.state.script?.roles?.length ?? 0,
        v4: localStorage.getItem("pg.game.v4") !== null,
        v3: localStorage.getItem("pg.game.v3") !== null,
      };
    });

    assert.equal(migrated.v, 4, "the legacy save boots as schema v4");
    assert.equal(migrated.scriptId, "tb", "a v3 save gets the Trouble Brewing script");
    assert.equal(migrated.migratedFrom, "v3", "the state records the v3 migration");
    assert.equal(migrated.migrated, true, "the load status records the migration");
    assert.equal(migrated.legacyName, "Legacy", "the saved player name survives migration");
    assert.equal(migrated.scriptRoles, 22, "the migrated script holds the Trouble Brewing roles");
    assert.equal(migrated.v4, true, "the migrated game is written to pg.game.v4");
    assert.equal(migrated.v3, true, "the legacy key remains available on disk");
  } finally {
    await legacyContext.close();
  }
}

// #823: a private player handoff with the Goon, Lunatic and Marionette masks
// hides its card on a hidden page, pagehide and a persisted bfcache pageshow,
// and never prints the real role, the secret note or the other seats' roles.
async function bfcachePrivateHandoffMasks() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seedMasks = (goonCover: boolean) =>
    page.evaluate(async (maskGoon) => {
      const { model, engine, store } = await window.PG_MODULES();

      const script = {
        id: "custom-privacy-masks",
        name: "Mask privacy",
        edition: "custom" as const,
        source: "file",
        manualOnly: true,
        roles: [
          "bountyhunter",
          "empath",
          "soldier",
          "monk",
          "slayer",
          "fortuneteller",
          "undertaker",
          "virgin",
          "librarian",
          "goon",
          "recluse",
          "lunatic",
          "marionette",
          "imp",
        ],
      };

      const game = model.createGame(9);
      game.scriptId = script.id;
      game.script = script;
      game.setup.count = 9;
      game.setup.roles = [
        "bountyhunter",
        "empath",
        "soldier",
        "monk",
        "slayer",
        maskGoon ? "recluse" : "goon",
        "lunatic",
        "marionette",
        "imp",
      ];
      game.setup.bluffs = ["fortuneteller", "undertaker", "virgin"];
      game.setup.marionetteShownId = maskGoon ? "goon" : "librarian";
      game.setup.lunaticShownId = "imp";
      game.setup.drunkShownId = null;
      game.setup.bountyHunterEvilId = "empath";
      game.order.forEach((id) => {
        game.players[id].name = "P" + id;
        game.players[id].claimed = false;
      });

      const dealt = engine.dealGame(game, {
        assignment: {
          1: "bountyhunter",
          2: maskGoon ? "recluse" : "goon",
          3: "lunatic",
          4: "marionette",
          5: "imp",
          6: "empath",
          7: "soldier",
          8: "monk",
          9: "slayer",
        },
      });

      if (!dealt.ok) return dealt;
      game.notes = "SECRET-NOTE-MASK";
      const errors = model.validateState(game);

      if (errors.length) return { ok: false, errors };
      store.replaceState(game);
      dispatchEvent(new PopStateEvent("popstate"));

      return { ok: true };
    }, goonCover);

  const seeded = await seedMasks(false);
  assert.equal(seeded.ok, true, JSON.stringify(seeded));

  const names = await page.evaluate(() => {
    const byId = new Map((window.PG?.roles ?? []).map((role) => [role.id, role.name]));

    return {
      goon: byId.get("goon") ?? "goon",
      imp: byId.get("imp") ?? "imp",
      lunatic: byId.get("lunatic") ?? "lunatic",
      marionette: byId.get("marionette") ?? "marionette",
      librarian: byId.get("librarian") ?? "librarian",
      empath: byId.get("empath") ?? "empath",
    };
  });

  const cases = [
    { seat: 1, real: names.goon, shown: names.goon, realId: "goon", shownId: "goon" },
    { seat: 2, real: names.lunatic, shown: names.imp, realId: "lunatic", shownId: "imp" },
    {
      seat: 3,
      real: names.marionette,
      shown: names.librarian,
      realId: "marionette",
      shownId: "librarian",
    },
  ] as const;

  await route("/player");
  await page.waitForSelector("[data-seat]");
  // A preceding browser case may leave any of the three UI languages.
  // Match the assertion translator to the actual private card language.
  const cardLanguage = (await page.locator("html").getAttribute("lang")) ?? "ru";
  setUiLang(cardLanguage);
  // Both sides use the same private information as the numbered handoff.
  // With this exact roster, the third good candidate must be the Marionette
  // cover and the first evil candidate must be the Lunatic cover.
  let evilTownsfolkRoleCard = "";

  for (const entry of [
    { side: "good", random: 0.4, seat: 3, shown: names.librarian },
    { side: "evil", random: 0, seat: 2, shown: names.imp },
    { side: "evil", random: 0.99, seat: 5, shown: names.empath },
  ]) {
    await page.evaluate((value) => {
      const original = Math.random;
      Math.random = () => {
        Math.random = original;

        return value;
      };
    }, entry.random);
    await page.locator(`[data-side-choice="${entry.side}"]`).click();
    await page.waitForSelector(".player-card");
    const sideCard = await page.locator(".player-card").innerText();

    if (entry.seat === 5) {
      evilTownsfolkRoleCard = await page.locator("[data-role-card]").innerText();
      const roleLabel = page.locator("[data-role-card] span").first();
      assert.equal(await roleLabel.isVisible(), true);
      assert.equal(
        (await roleLabel.innerText()).toLocaleLowerCase(cardLanguage),
        `${t("townsfolk")} · ${t("evil")}`.toLocaleLowerCase(cardLanguage),
        "the actual evil Townsfolk privately learns allegiance without changing character category",
      );
    }

    assert.ok(sideCard.includes(entry.shown), `${entry.side} shows ${entry.shown}`);
    await page.keyboard.press("Escape");
    await page.waitForSelector(".player-card", { state: "detached" });
    await page.locator(`[data-seat="${entry.seat}"]`).click();
    await page.waitForSelector(".player-card");
    assert.equal(await page.locator(".player-card").innerText(), sideCard);
    await page.keyboard.press("Escape");
    await page.waitForSelector(".player-card", { state: "detached" });
  }

  let realGoonCard = "";

  for (const entry of cases) {
    await page.locator(`[data-seat="${entry.seat}"]`).click();
    await page.waitForSelector(".player-card");
    const card = await page.locator(".player-card").innerText();

    if (entry.realId === "goon") realGoonCard = await page.locator("[data-role-card]").innerText();
    assert.ok(card.includes(entry.shown), `seat ${entry.seat}: shows ${entry.shown}`);

    if (entry.real !== entry.shown)
      assert.equal(card.includes(entry.real), false, `seat ${entry.seat}: hides ${entry.real}`);
    const body = await page.locator("body").innerText();
    assert.equal(body.includes("SECRET-NOTE-MASK"), false, "the secret note stays off the handoff");

    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.waitForSelector(".player-card", { state: "detached" });
    assert.equal(
      (await page.locator("body").innerText()).includes(entry.shown),
      false,
      "a hidden page dismisses the private card",
    );
    await page.evaluate(() => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
    });

    await page.locator(`[data-seat="${entry.seat}"]`).click();
    await page.waitForSelector(".player-card");
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
    });
    await page.waitForSelector(".player-card", { state: "detached" });
    await page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    });
    await settled();
    assert.equal(
      await page.locator(".player-card").count(),
      0,
      "a restored bfcache handoff shows no stale card",
    );
    assert.equal(
      (await page.locator("body").innerText()).includes(entry.shown),
      false,
      "a restored bfcache handoff prints no shown role",
    );
    assert.equal(
      await page.evaluate(async (id) => {
        const { store } = await window.PG_MODULES();

        return Object.values(store.state.players).some((player) => player.roleId === id);
      }, entry.realId),
      true,
      "the seeded real role remains in the host state",
    );
    assert.ok(
      await page.evaluate(async (id) => {
        const { store } = await window.PG_MODULES();

        return Object.values(store.state.players).some((player) => player.shownRoleId === id);
      }, entry.shownId),
      "the seeded shown role remains in the host state",
    );
  }

  await page.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
  });

  // Reordering seats before claims changes deal -> seat. This is still the
  // first private role handoff, so the actual evil Townsfolk must be informed.
  const reordered = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const outcome = store.dispatch({
      type: "setOrder",
      payload: { order: store.state.order.slice().reverse() },
    });

    return { status: outcome.status, phase: store.state.phase };
  });

  assert.deepEqual(reordered, { status: "allowed", phase: "seat" });
  await route("/player");
  await page.waitForSelector("[data-seat]");
  assert.equal(await page.locator("[data-side-choice]").count(), 0);
  await page.locator('[data-seat="3"]').click();
  await page.waitForSelector(".player-card");
  assert.equal(await page.locator("[data-role-card]").innerText(), evilTownsfolkRoleCard);
  await page.locator("#player-name").fill("Evil Townsfolk Player");
  await page.locator(".player-save").click();
  await page.waitForSelector(".player-card", { state: "detached" });
  assert.equal(await page.locator('[data-seat="3"]').count(), 0, "the claimed card cannot reopen");
  await page.reload();
  await page.waitForSelector("[data-seat]");
  assert.equal(await page.locator(".player-card").count(), 0);
  assert.equal(await page.locator('[data-seat="3"]').count(), 0);
  await page.setViewportSize({ width: 320, height: 844 });
  const alternate = await seedMasks(true);
  assert.equal(alternate.ok, true, JSON.stringify(alternate));
  await route("/player");
  await page.waitForSelector("[data-side-choice='good']");
  await page.evaluate(() => {
    const original = Math.random;
    Math.random = () => {
      Math.random = original;

      return 0.4;
    };
  });
  await page.locator("[data-side-choice='good']").click();
  await page.waitForSelector(".player-card");
  assert.equal(
    await page.locator("[data-role-card]").innerText(),
    realGoonCard,
    "a Marionette shown Goon receives the same apparent good card as a real Goon",
  );
}

// #823: the global reduced-motion rule removes animations and transitions on
// the home progress bars and role cards while no-preference still animates.
async function reducedMotionHome() {
  await page.setViewportSize({ width: 390, height: 844 });

  const openHome = async () => {
    await page.evaluate(() => {
      history.pushState(null, "", "/pocket/");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForFunction(() => document.body.dataset.route === "home");
    await settled();
  };

  const styles = () =>
    page.evaluate(() => {
      const rise = document.querySelector<HTMLElement>(".rise");
      const bar = document.querySelector<HTMLElement>(".bar-fill");

      const read = (node: HTMLElement | null) => {
        if (!node) return null;
        const style = getComputedStyle(node);

        return {
          animationName: style.animationName,
          animationDuration: style.animationDuration,
          transitionDuration: style.transitionDuration,
        };
      };

      return { rise: read(rise), bar: read(bar) };
    });

  await page.emulateMedia({ reducedMotion: "no-preference" });
  await openHome();
  const moving = await styles();
  assert.ok(moving.rise && moving.bar, "the home surface renders animated items");
  assert.notEqual(moving.rise!.animationName, "none", "no-preference animates the role cards");
  assert.notEqual(moving.bar!.animationName, "none", "no-preference animates the progress bars");

  await page.emulateMedia({ reducedMotion: "reduce" });
  const reduced = await styles();
  assert.ok(reduced.rise && reduced.bar, "the home surface keeps its items under reduce");

  for (const [name, value] of Object.entries(reduced)) {
    assert.equal(value!.animationName, "none", `${name}: reduced motion removes animation`);
    assert.equal(
      value!.animationDuration.split(",").every((part) => Number.parseFloat(part) === 0),
      true,
      `${name}: reduced-motion animation duration ${value!.animationDuration}`,
    );
    assert.equal(
      value!.transitionDuration.split(",").every((part) => Number.parseFloat(part) === 0),
      true,
      `${name}: reduced-motion transition duration ${value!.transitionDuration}`,
    );
  }

  await page.emulateMedia({ reducedMotion: "no-preference" });
}

// #823: AL VS AL 2.3 surfaces at 360 px in EN and AZ: the bag lists the 24
// characters, the home first-night list names the localized carousel roles in
// order through #home-night, /help lists all 92 in the selected language, and
// none of the surfaces scroll horizontally.
async function alVsAl360Locales() {
  const expected = {
    en: {
      harpy: "Harpy",
      marionette: "Marionette",
      alhadikhia: "Al-Hadikhia",
      general: "General",
    },
    az: {
      harpy: "Harpiya",
      marionette: "Marionetka",
      alhadikhia: "Əl-Hadixiya",
      general: "General",
    },
  } as const;

  for (const lang of ["en", "az"] as const) {
    const reader = await browser.newContext({ viewport: { width: 360, height: 800 } });

    try {
      await reader.addInitScript(LANGUAGE_INIT[lang]);
      await reader.addInitScript(installTestEntry);
      const tab = await reader.newPage();
      await tab.goto(new URL("bag", url).href);
      await tab.waitForSelector(".setup");
      await tab.waitForFunction((code) => document.documentElement.lang === code, lang);

      const seeded = await tab.evaluate(async () => {
        const { store, scripts } = await window.PG_MODULES();

        const result = store.dispatch({
          type: "bagUpdate",
          payload: {
            patch: {
              script: scripts.alVsAlScript(),
              count: 7,
              resetRoster: true,
              phase: "setup",
              roles: [
                "marionette",
                "chef",
                "empath",
                "dreamer",
                "savant",
                "seamstress",
                "alhadikhia",
              ],
              bluffs: ["alsaahir", "fisherman", "general"],
              marionetteShownId: "librarian",
            },
          },
        });

        return result.status;
      });

      assert.equal(seeded, "allowed", `${lang}: the AL VS AL state seeds cleanly`);

      const open = async (path: string) => {
        await tab.evaluate(
          (href) => {
            history.pushState(null, "", href);
            dispatchEvent(new PopStateEvent("popstate"));
          },
          "/pocket/" + (path === "home" ? "" : path),
        );
        await tab.waitForFunction((route) => document.body.dataset.route === route, path);
        await settled(tab);
      };

      const noOverflow = async (surface: string) => {
        const width = await tab.evaluate(() => ({
          scrollWidth: document.documentElement.scrollWidth,
          innerWidth: window.innerWidth,
        }));

        assert.ok(
          width.scrollWidth <= width.innerWidth + 1,
          `${lang}: ${surface} fits 360px (${width.scrollWidth} > ${width.innerWidth})`,
        );
      };

      await open("bag");
      await tab.waitForSelector(".setup");
      await tab.locator('[data-tab="manual"]').click();
      await tab.locator('.bag-role[data-role="marionette"]').waitFor();
      assert.equal(await tab.locator(".bag-role").count(), 24, `${lang}: 24 AL VS AL roles`);
      const bagText = await tab.locator(".setup").innerText();
      assert.ok(
        bagText.includes(expected[lang].marionette),
        `${lang}: bag names ${expected[lang].marionette}`,
      );
      assert.doesNotMatch(bagText, /\bsystem\.[a-z]/i, `${lang}: bag shows no raw system keys`);
      await noOverflow("bag");

      await open("home");
      const homeNight = tab.locator('section[aria-labelledby="home-night"]');
      await homeNight.waitFor();
      const homeText = await homeNight.innerText();

      // The first-night list names the carousel roles that wake on night one;
      // Al-Hadikhia wakes on other nights and stays on /help.
      for (const id of ["harpy", "marionette", "general"] as const) {
        assert.ok(homeText.includes(expected[lang][id]), `${lang}: #home-night names ${id}`);
      }

      assert.ok(
        homeText.indexOf(expected[lang].marionette) < homeText.indexOf(expected[lang].harpy) &&
          homeText.indexOf(expected[lang].harpy) < homeText.indexOf(expected[lang].general),
        `${lang}: #home-night keeps the AL VS AL order`,
      );
      assert.doesNotMatch(homeText, /\bsystem\.[a-z]/i, `${lang}: home shows no raw system keys`);
      await noOverflow("home");

      await open("help");
      await tab.locator(".help").waitFor();
      const helpText = await tab.locator(".help").innerText();
      assert.equal(await tab.locator(".help-role").count(), 92, `${lang}: /help lists 92 roles`);

      for (const id of ["harpy", "marionette", "alhadikhia", "general"] as const) {
        assert.ok(helpText.includes(expected[lang][id]), `${lang}: /help names ${id}`);
      }

      assert.doesNotMatch(helpText, /\bsystem\.[a-z]/i, `${lang}: /help shows no raw system keys`);
      await noOverflow("help");
    } finally {
      await reader.close();
    }
  }
}

// Catfishing end to end through the console: select the bundled script and a
// recommended bag, run the Widow and Amnesiac first-night steps, confirm the
// daily Amnesiac reminder, execute a good player, and confirm the Cannibal
// wakes with the borrowed Fortune Teller card on the next night.
async function catfishingPlaythrough() {
  await page.setViewportSize({ width: 390, height: 844 });

  await route("/bag");
  await page.waitForSelector(".setup");
  await page.locator('[data-act="script"]').click();
  await page.waitForSelector(".script-modal");
  await page.locator('input[name="script-pick"][value="catfishing"]').check();
  const acceptDialog = (dialog: PageDialog) => dialog.accept();
  page.on("dialog", acceptDialog);

  try {
    await page.locator('[data-act="apply-script"]').click();
    await page.waitForSelector(".script-modal", { state: "detached" });
  } finally {
    page.off("dialog", acceptDialog);
  }

  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.scriptId),
    "catfishing",
    "the Catfishing script is active",
  );
  assert.match(await page.locator(".setup-brand small").innerText(), /catf/i);
  await page.locator('[data-tab="recommended"]').click();
  assert.equal(await page.locator(".bag-preset-card").count(), 3, "three Catfishing presets");
  await page.locator(".bag-preset-card [data-apply]").nth(1).click();
  await page.waitForSelector(".bag-status.is-ok");
  assert.equal(await page.locator('[data-act="deal"]').isDisabled(), false);
  await page.locator('[data-act="deal"]').click();
  await page.waitForFunction(() => document.body.dataset.route === "player");
  await settled();

  const seeded = await page.evaluate(async () => {
    const { model, scripts, engine, store } = await window.PG_MODULES();

    const assignment = {
      "1": "widow",
      "2": "amnesiac",
      "3": "cannibal",
      "4": "fortuneteller",
      "5": "chef",
      "6": "dreamer",
      "7": "imp",
    };

    const game = model.createGame(7);
    game.script = scripts.catfishingScript();
    game.scriptId = "catfishing";

    for (const id of Object.keys(assignment)) {
      game.players[id].name = "P" + id;
      game.players[id].claimed = true;
    }

    game.setup.count = 7;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = ["investigator", "grandmother", "balloonist"];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return { ok: false, step: "deal", detail: dealt };
    engine.autoSecrets(game);
    game.phase = "seat";
    const begun = engine.startNight(game);

    if (!begun.ok) return { ok: false, step: "startNight", detail: begun };
    const replaced = store.replaceState(game);

    if (!replaced.ok) return { ok: false, step: "replace", detail: replaced };
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await route("/table");
  await settled();

  const currentRole = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();

      return engine.currentStep(store.state)?.roleId ?? null;
    });

  for (let guard = 0; guard < 12 && (await currentRole()) !== "widow"; guard += 1)
    await advanceFixtureStep();
  assert.equal(await currentRole(), "widow", "the Widow is the first role step");

  await page.locator('[data-target][data-id="5"]').click();
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector("[data-widow-know]");

  const knowOptions = await page
    .locator("[data-widow-know] option")
    .evaluateAll((options) =>
      options
        .map((option) => (option instanceof HTMLOptionElement ? option.value : ""))
        .filter(Boolean),
    );

  assert.ok(knowOptions.includes("4"), "the good-player select includes the Fortune Teller");
  assert.equal(knowOptions.includes("1"), false, "the Widow cannot name herself");
  assert.equal(knowOptions.includes("7"), false, "an evil player is not offered");
  assert.equal(
    await page.locator('[data-act="step-confirm"]').isDisabled(),
    true,
    "the Widow step waits for the good-player call",
  );
  await page.locator("[data-widow-know]").selectOption("4");
  assert.equal(
    await page.locator('[data-act="step-confirm"]').isDisabled(),
    false,
    "the Widow step becomes confirmable",
  );
  await page.locator('[data-act="show-grimoire"]').click();
  await page.waitForSelector('[data-grimoire-seat="1"]');
  assert.equal(
    await page.locator("[data-grimoire-seat]").count(),
    7,
    "the Grimoire shows all seats",
  );
  await hideAndReturnToHost();
  await page.waitForSelector("[data-grimoire-seat]", { state: "detached" });
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-act="step-confirm"]');
  await page.locator('[data-act="step-confirm"]').click();
  await settled();

  const widow = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const step = store.state.night.queue.find((entry) => entry.roleId === "widow");

    return {
      done: step?.done,
      know: step?.result?.knowId,
      poison: store.state.effects.find((effect) => effect.widow === true)?.targetId,
    };
  });

  assert.equal(widow.done, true, "the Widow step completed");
  assert.equal(widow.know, "4", "the chosen good player is recorded");
  assert.equal(widow.poison, "5", "the chosen player is poisoned");

  assert.equal(await currentRole(), "amnesiac", "the Amnesiac reminder follows");
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.equal(await currentRole(), "chef", "the remaining first-night steps follow");
  await finishNight();

  await route("/table");

  if (await page.locator('[data-act="dawn-dismiss"]').count())
    await page.locator('[data-act="dawn-dismiss"]').click();

  if (!(await page.locator('[data-amnesiac-panel="2"]').count())) await openDayHelp();
  const amnesiac = page.locator('[data-amnesiac-panel="2"]');
  await amnesiac.waitFor();
  assert.equal(
    await amnesiac.locator("input, select, button").count(),
    0,
    "the Amnesiac panel is a reminder, not a recording form",
  );
  assert.equal(
    await page.evaluate(
      async () => (await window.PG_MODULES()).store.state.players["2"].used.amnesiacDay,
    ),
    undefined,
    "the Amnesiac reminder records nothing",
  );
  await escapeAndReturnToHost();
  await settled();

  await page.locator('[data-seat-open="4"]').click();
  await page.waitForSelector("[data-player-sheet]");
  await page.locator('[data-act="player-execute"]').click();
  await executeNow();
  await page.waitForSelector("[data-executed]");

  const cannibal = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return {
      ability: store.state.players["3"].used.cannibalAbility,
      dead: store.state.players["4"].alive === false,
      amnesiac: store.state.players["2"].used,
    };
  });

  assert.equal(cannibal.ability, "fortuneteller", "the Cannibal gains the executed ability");
  assert.equal(cannibal.dead, true, "the executed Fortune Teller dies");
  assert.equal(cannibal.amnesiac.amnesiacDay, undefined);
  assert.equal(cannibal.amnesiac.amnesiacGuess, undefined);
  assert.equal(cannibal.amnesiac.amnesiacAccuracy, undefined);

  await page.locator('[data-act="end-day"]').click();
  await page.waitForFunction(async () => (await window.PG_MODULES()).store.state.phase === "night");

  for (let guard = 0; guard < 12 && (await currentRole()) !== "fortuneteller"; guard += 1)
    await advanceFixtureStep();
  assert.equal(
    await currentRole(),
    "fortuneteller",
    "the Cannibal receives the private host setup",
  );
  assert.equal(
    await page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();

      return engine.currentStep(store.state)?.acquiredHerringChoice;
    }),
    true,
  );
  await page.locator('[data-target][data-id="2"]').click();
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector("[data-step-sheet]");
  assert.equal(
    await page.locator('[data-act="show-info"]').count(),
    0,
    "a Red Herring choice is host-only",
  );
  assert.equal(await page.locator('[data-act="show-template"]').count(), 0);
  await page.locator('[data-act="step-confirm"]').click();
  await settled();

  for (let guard = 0; guard < 12 && (await currentRole()) !== "fortuneteller"; guard++)
    await advanceFixtureStep();
  assert.equal(
    await currentRole(),
    "fortuneteller",
    "the normal borrowed wake follows private setup",
  );
  await page.locator('[data-target][data-id="2"]').click();
  await page.locator('[data-target][data-id="5"]').click();
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector("[data-step-sheet]");

  const names = await page.evaluate(() => {
    const roles = window.PG?.roles ?? [];

    return {
      fortune: roles.find((role) => role.id === "fortuneteller")?.name ?? "",
      cannibal: roles.find((role) => role.id === "cannibal")?.name ?? "",
    };
  });

  assert.ok(names.fortune, "the catalog names the Fortune Teller");
  const stepText = await page.locator("[data-step-sheet]").innerText();
  assert.match(stepText, new RegExp(names.fortune), "the step sheet names the borrowed ability");
  assert.equal(
    stepText.includes(names.cannibal),
    false,
    "the borrowed-ability step sheet does not show the Cannibal",
  );
  await page.locator('[data-act="show-info"]').click();
  await page.waitForSelector("[data-player-card-role]");
  const cardTitle = await page.locator("[data-player-card-role]").innerText();
  assert.match(
    cardTitle,
    new RegExp(names.cannibal),
    "the player card does not reveal the borrowed character",
  );
  assert.equal(
    cardTitle.includes(names.fortune),
    false,
    "the Cannibal never sees the borrowed token",
  );
  await page.screenshot({ path: join(screenshots, "catfishing-cannibal-night2-390.png") });
  await hideAndReturnToHost();
}

// #995: an actual borrowed death wake must not reveal the borrowed character.
async function catfishingBorrowedDeathPrivacy() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const seeded = await page.evaluate(async () => {
    const { model, scripts, engine, store } = await window.PG_MODULES();

    const assignment = {
      "1": "cannibal",
      "2": "ravenkeeper",
      "3": "savant",
      "4": "pithag",
      "5": "imp",
    } as const;

    const game = model.createGame(5);
    const runtime = engine.createRuntime();
    let seq = 0;

    const dispatch = (type: string, payload: ExternalRecord = {}) => {
      const result = engine.applyCommand(
        game,
        {
          type,
          payload,
          id: "death-privacy-" + ++seq,
          at: "2030-01-01T00:00:00Z",
        },
        runtime,
      );

      if (result.status !== "allowed") throw new Error(JSON.stringify({ type, result }));
    };

    dispatch("bagUpdate", {
      patch: {
        script: scripts.catfishingScript(),
        count: 5,
        resetRoster: true,
        roles: Object.values(assignment),
        bluffs: [],
      },
    });
    dispatch("startGame", { options: { assignment } });

    for (let guard = 0; guard < 20 && engine.currentStep(game); guard++) {
      const step = engine.currentStep(game)!;
      dispatch(step.optional ? "skipStep" : "completeNightStep", { key: step.key });
    }

    dispatch("endNight");
    dispatch("executeByDecision", { playerId: "2" });
    dispatch("endDay");
    const hag = game.night.queue.find((step) => step.roleId === "pithag")!;
    dispatch("completeNightStep", { key: hag.key, targetIds: ["3"], roleId: "pithag" });
    const imp = game.night.queue.find((step) => step.roleId === "imp")!;
    dispatch("completeNightStep", { key: imp.key, targetIds: ["1"] });
    const replaced = store.replaceState(game);

    if (!replaced.ok) throw new Error(JSON.stringify(replaced));
    dispatchEvent(new PopStateEvent("popstate"));

    return engine.currentStep(game)?.roleId;
  });

  assert.equal(seeded, "ravenkeeper");
  await route("/table");
  await settled();
  await page.locator('[data-target][data-id="4"]').click();
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector("[data-step-sheet]");

  const names = await page.evaluate(() => {
    const roles = window.PG?.roles ?? [];

    return {
      cannibal: roles.find((r) => r.id === "cannibal")?.name ?? "",
      ravenkeeper: roles.find((r) => r.id === "ravenkeeper")?.name ?? "",
    };
  });

  assert.ok(names.cannibal && names.ravenkeeper);
  assert.match(await page.locator("[data-step-sheet]").innerText(), new RegExp(names.ravenkeeper));
  await page.locator('[data-act="show-info"]').click();
  await page.waitForSelector("[data-player-card-role]");
  const title = await page.locator("[data-player-card-role]").innerText();
  assert.match(title, new RegExp(names.cannibal));
  assert.equal(title.includes(names.ravenkeeper), false);
  await hideAndReturnToHost();
}

async function catfishingBorrowedSweetheartHostOnly() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const seed = await page.evaluate(async () => {
    const { model, scripts, engine, store } = await window.PG_MODULES();

    const assignment = {
      "1": "cannibal",
      "2": "sweetheart",
      "3": "savant",
      "4": "chef",
      "5": "philosopher",
      "6": "ravenkeeper",
      "7": "pithag",
      "8": "imp",
    } as const;

    const game = model.createGame(8),
      runtime = engine.createRuntime();

    let seq = 0;

    const dispatch = (type: string, payload: ExternalRecord = {}) => {
      const r = engine.applyCommand(
        game,
        {
          type,
          payload,
          id: "sweetheart-private-" + ++seq,
          at: "2030-01-01T00:00:00Z",
        },
        runtime,
      );

      if (r.status !== "allowed") throw new Error(JSON.stringify({ type, r }));
    };

    dispatch("bagUpdate", {
      patch: {
        script: scripts.catfishingScript(),
        count: 8,
        resetRoster: true,
        roles: Object.values(assignment),
        bluffs: ["dreamer", "balloonist", "fortuneteller"],
      },
    });
    dispatch("startGame", { options: { assignment } });

    for (let i = 0; i < 30 && engine.currentStep(game); i++) {
      const s = engine.currentStep(game)!;
      dispatch(s.optional ? "skipStep" : "completeNightStep", { key: s.key });
    }

    dispatch("endNight");
    dispatch("executeByDecision", { playerId: "2" });
    const death = game.deaths.find((d) => d.playerId === "2")!;
    dispatch("completeStep", { key: "day-sweetheart:" + death.id, options: { targetIds: ["3"] } });
    dispatch("endDay");
    const phi = game.night.queue.find((s) => s.roleId === "philosopher")!;
    dispatch("completeNightStep", { key: phi.key });
    const hag = game.night.queue.find((s) => s.roleId === "pithag")!;
    dispatch("completeNightStep", { key: hag.key, targetIds: ["3"], roleId: "pithag" });
    const imp = game.night.queue.find((s) => s.roleId === "imp")!;
    dispatch("completeNightStep", { key: imp.key, targetIds: ["1"] });
    const replaced = store.replaceState(game);

    if (!replaced.ok) throw new Error(JSON.stringify(replaced));
    dispatchEvent(new PopStateEvent("popstate"));

    return {
      role: engine.currentStep(game)?.roleId,
      marker: engine.currentStep(game)?.hideBorrowedRole,
    };
  });

  assert.deepEqual(seed, { role: "sweetheart", marker: true });
  await route("/table");
  await settled();
  await page.locator('[data-target][data-id="8"]').click();
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector("[data-step-sheet]");
  assert.equal(
    await page.locator('[data-act="show-info"]').count(),
    0,
    "borrowed Sweetheart is a Storyteller decision",
  );
  assert.equal(await page.locator('[data-act="show-template"]').count(), 0);
  assert.equal(await page.locator("[data-player-card-role]").count(), 0);
  await page.locator('[data-act="step-confirm"]').click();
  await settled();

  const result = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const wake = store.state.night.queue.find(
      (s) => s.roleId === "sweetheart" && s.actorId === "1",
    );

    return {
      done: wake?.done,
      drunk: store.state.effects.some(
        (e) => e.kind === "drunk" && e.sourceId === "1" && e.targetId === "8" && e.onDeath,
      ),
    };
  });

  assert.deepEqual(result, { done: true, drunk: true });
}

// #996: the Yaggababble mask has no fabricated victim on later nights.
async function chatastropheLunaticPhraseOnly(actualDemon = "lleech") {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const seeded = await page.evaluate(async (actualDemon) => {
    const { model, scripts, engine, store } = await window.PG_MODULES();

    const assignment = {
      "1": "highpriestess",
      "2": "fisherman",
      "3": "lunatic",
      "4": "goblin",
      "5": actualDemon,
    } as const;

    const game = model.createGame(5);
    const runtime = engine.createRuntime();
    let n = 0;

    const dispatch = (type: string, payload: ExternalRecord = {}) => {
      const result = engine.applyCommand(
        game,
        { type, payload, id: "yagga-phrase-" + ++n, at: "2030-01-01T00:00:00Z" },
        runtime,
      );

      if (result.status !== "allowed") throw new Error(JSON.stringify({ type, result }));
    };

    dispatch("bagUpdate", {
      patch: {
        script: scripts.chatastropheScript(),
        count: 5,
        resetRoster: true,
        roles: Object.values(assignment),
        bluffs: [],
      },
    });
    dispatch("bagUpdate", { patch: { lunaticShownId: "yaggababble", lunaticShownExplicit: true } });
    dispatch("startGame", { options: { assignment } });

    for (let i = 0; i < 20 && engine.currentStep(game)?.roleId !== "lunatic"; i++) {
      const step = engine.currentStep(game)!;
      dispatch(step.optional ? "skipStep" : "completeNightStep", { key: step.key });
    }

    const lunatic = game.night.queue.find((s) => s.roleId === "lunatic")!;
    dispatch("completeNightStep", { key: lunatic.key, targetIds: ["1"] });
    const privateCard = game.night.queue.find((s) => s.system === "lunatic" && s.actorId === "5");
    const firstIdentity = privateCard?.targetIds;

    for (let i = 0; i < 30 && engine.currentStep(game); i++) {
      const step = engine.currentStep(game)!;

      if (step.system === "lunatic") break;

      if (step.roleId === "lleech")
        dispatch("completeNightStep", { key: step.key, targetIds: ["2"] });
      else if (step.roleId === "highpriestess")
        dispatch("completeNightStep", { key: step.key, targetIds: ["4"] });
      else dispatch(step.optional ? "skipStep" : "completeNightStep", { key: step.key });
    }

    const replaced = store.replaceState(game);

    if (!replaced.ok) throw new Error(JSON.stringify(replaced));
    dispatchEvent(new PopStateEvent("popstate"));

    return { firstIdentity, current: engine.currentStep(game)?.system };
  }, actualDemon);

  assert.deepEqual(seeded.firstIdentity, ["3"]);
  assert.equal(seeded.current, "lunatic");
  await route("/table");
  await settled();
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="show-step-reveal"]').click();
  await page.locator("[data-player-card]").waitFor();
  assert.equal(
    await page.locator('[data-reveal-part="role"] [data-role-token="lunatic"]').count(),
    1,
  );
  assert.equal(
    await page.locator('[data-reveal-part="player"]').count(),
    1,
    "identity only, not a victim",
  );
  await hideAndReturnToHost();
  await settled();

  const pending = await page.evaluate(async () => {
    const { store, engine } = await window.PG_MODULES();

    return engine.currentStep(store.state)?.system === "lunatic";
  });

  if (pending) {
    if (!(await page.locator('[data-act="step-confirm"]').count()))
      await page.locator('[data-act="complete"]').click();
    await page.locator('[data-act="step-confirm"]').click();
    await settled();
  }

  await page.evaluate(async () => {
    const { store, engine } = await window.PG_MODULES();

    const run = (type: string, payload: ExternalRecord = {}) => {
      const r = store.dispatch({ type, payload });

      if (r.status !== "allowed") throw Error(JSON.stringify(r));
    };

    for (let i = 0; i < 30 && engine.currentStep(store.state); i++) {
      const step = engine.currentStep(store.state)!;

      if (step.roleId === "lleech") run("completeNightStep", { key: step.key, targetIds: ["2"] });
      else if (step.roleId === "highpriestess")
        run("completeNightStep", { key: step.key, targetIds: ["4"] });
      else run(step.optional ? "skipStep" : "completeNightStep", { key: step.key });
    }

    run("endNight");
    run("endDay");
  });
  await page.reload();
  await settled();
  assert.equal(
    await page.locator("[data-target]").count(),
    0,
    "the phrase-only mask offers no victims",
  );
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector("[data-step-sheet]");
  assert.equal(
    await page.locator('[data-act="show-info"]').count(),
    0,
    "later reminder is host-only",
  );
  assert.equal(await page.locator('[data-act="show-template"]').count(), 0);
  await page.locator('[data-act="step-confirm"]').click();
  await settled();

  const result = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const step = store.state.night.queue.find((s) => s.roleId === "lunatic");

    return {
      done: step?.done,
      targets: step?.targetIds,
      report: store.state.night.queue.some((s) => s.system === "lunatic"),
      victim: store.state.players["3"].used.lunaticTarget,
    };
  });

  assert.deepEqual(result, { done: true, targets: [], report: false, victim: undefined });
}

async function chatastropheLunaticAfterYaggaPhrase() {
  await chatastropheLunaticPhraseOnly("yaggababble");
}

async function revolutionaryRegistration() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const seeded = await page.evaluate(async () => {
    const { store, scripts } = await window.PG_MODULES();
    const assignment = { "1": "noble", "2": "empath", "3": "dreamer", "4": "spy", "5": "pukka" };

    const setup = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: scripts.comradeDemonScript(),
          resetRoster: true,
          count: 5,
          phase: "setup",
          roles: Object.values(assignment),
          bluffs: [],
        },
      },
    });

    if (setup.status !== "allowed") return setup;

    return store.dispatch({
      type: "bagUpdate",
      payload: { patch: { revolutionary: { pair: ["1", "2"], consentConfirmed: true } } },
    });
  });

  assert.equal(seeded.status, "allowed", JSON.stringify(seeded));

  const started = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return store.dispatch({
      type: "startGame",
      payload: {
        options: {
          assignment: { "1": "noble", "2": "empath", "3": "dreamer", "4": "spy", "5": "pukka" },
        },
      },
    });
  });

  assert.equal(started.status, "allowed", JSON.stringify(started));
  await route("/table");
  await settled();

  const role = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();

      return engine.currentStep(store.state)?.roleId;
    });

  for (let guard = 0; guard < 12 && (await role()) !== "dreamer"; guard++) {
    const advanced = await page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const step = engine.currentStep(store.state);

      if (!step) return null;

      const payload =
        step.roleId === "pukka"
          ? { key: step.key, targetIds: ["4"] }
          : step.roleId === "noble"
            ? { key: step.key, targetIds: ["1", "2", "5"] }
            : { key: step.key };

      return store.dispatch({ type: "completeNightStep", payload });
    });

    assert.equal(advanced?.status, "allowed", JSON.stringify(advanced));
    await settled();
  }

  assert.equal(await role(), "dreamer");
  await page.locator('[data-target][data-id="1"]').click();
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-revolutionary-registration="1"]').selectOption("rev:fisherman:");
  const selection = page.locator('[data-given-kind="pair"]');
  await selection.waitFor();
  await selection.selectOption("fisherman|pukka");
  await page.locator('[data-act="show-info"]').click();
  assert.equal(
    await page.locator("[data-revolutionary-registration]").count(),
    0,
    "private handoff hides the registration control",
  );
  await hideAndReturnToHost();

  if (!(await page.locator('[data-act="step-confirm"]').isVisible()))
    await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();

  const spent = await page.evaluate(
    async () => (await window.PG_MODULES()).store.state.setup.revolutionary?.spent,
  );

  assert.equal(spent?.playerId, "1");
  assert.equal(spent?.value, "rev:fisherman:");
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.route === "table");
  assert.deepEqual(
    await page.evaluate(
      async () => (await window.PG_MODULES()).store.state.setup.revolutionary?.spent,
    ),
    spent,
  );
  await page.locator('[data-act="menu"]').click();
  await page.locator("[data-revolutionary-status]").waitFor();
  assert.match(await page.locator("[data-revolutionary-status]").innerText(), /использована|used/i);
  await overflow();
}

async function fishermanOralAdvice() {
  await page.setViewportSize({ width: 320, height: 640 });
  await route("/table");
  const original = (await page.locator("html").getAttribute("lang")) ?? "ru";

  try {
    for (const lang of ["ru", "en", "az"]) {
      for (const note of ["", "Optional ST note"]) {
        const seeded = await page.evaluate(async () => {
          const { store, scripts, engine } = await window.PG_MODULES();

          const assignment = {
            "1": "highpriestess",
            "2": "amnesiac",
            "3": "fisherman",
            "4": "goblin",
            "5": "lleech",
          };

          const configured = store.dispatch({
            type: "bagUpdate",
            payload: {
              patch: {
                script: scripts.chatastropheScript(),
                resetRoster: true,
                count: 5,
                phase: "setup",
                roles: Object.values(assignment),
                bluffs: [],
              },
            },
          });

          if (configured.status !== "allowed") return configured;

          const started = store.dispatch({
            type: "startGame",
            payload: { options: { assignment } },
          });

          if (started.status !== "allowed") return started;

          for (let guard = 0; guard < 20; guard++) {
            const step = engine.currentStep(store.state);

            if (!step) break;

            const payload =
              step.roleId === "lleech"
                ? { key: step.key, targetIds: ["2"] }
                : step.roleId === "highpriestess"
                  ? { key: step.key, targetIds: ["4"] }
                  : { key: step.key };

            const result = store.dispatch({ type: "completeNightStep", payload });

            if (result.status !== "allowed") return result;
          }

          return store.dispatch({ type: "endNight", payload: {} });
        });

        assert.equal(seeded.status, "allowed", JSON.stringify(seeded));
        await route("/table");
        await chooseLanguage(lang);
        setUiLang(lang);
        await openDayHelp();
        const panel = page.locator("[data-fisherman-panel]");
        const advice = panel.locator('[data-act="fisherman-advice"]');
        await advice.waitFor();
        assert.equal(await advice.isEnabled(), true, lang + ": oral confirmation permits blank");
        assert.equal(await advice.textContent(), t("fishermanAdviceGiven"));
        assert.ok((await panel.textContent())?.includes(t("fishermanOralHint")));

        if (note) await panel.locator("[data-fisherman-advice]").fill(note);
        await advice.click();
        await page.waitForFunction(async () =>
          Boolean((await window.PG_MODULES()).store.state.players["3"].used.fisherman),
        );

        const recorded = await page.evaluate(async () => {
          const { store, engine } = await window.PG_MODULES();
          const state = store.state;
          const entry = state.log.findLast((item) => item.title === "Рыбак: совет");
          const replay = engine.replay(structuredClone(state.journal));

          return {
            detail: entry?.detail,
            secret: entry?.secret,
            used: state.players["3"].used.fisherman,
            same:
              replay.ok &&
              JSON.stringify(engine.canonicalState(replay.state)) ===
                JSON.stringify(engine.canonicalState(state)),
          };
        });

        assert.deepEqual(recorded, {
          detail: note || "Совет передан устно.",
          secret: true,
          used: true,
          same: true,
        });
        assert.equal(await panel.count(), 0, "one-use ability disappears");
        const daySheet = page.locator('[role="dialog"]');
        await daySheet.locator('[data-act="close"]').click();
        await daySheet.waitFor({ state: "detached" });
      }
    }
  } finally {
    await chooseLanguage(original);
    setUiLang(original);
    await page.setViewportSize({ width: 390, height: 844 });
  }
}

async function revolutionaryDayChoices() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const seeded = await page.evaluate(async () => {
    const { store, scripts, engine } = await window.PG_MODULES();

    const assignment = {
      "1": "noble",
      "2": "empath",
      "3": "fisherman",
      "4": "spy",
      "5": "pukka",
      "6": "moonchild",
    };

    const inputs: CommandInput[] = [
      {
        type: "bagUpdate",
        payload: {
          patch: {
            script: scripts.comradeDemonScript(),
            resetRoster: true,
            count: 6,
            phase: "setup",
            roles: Object.values(assignment),
            bluffs: [],
          },
        },
      },
      {
        type: "bagUpdate",
        payload: {
          patch: { revolutionary: { pair: ["3", "4"], consentConfirmed: true, spyAsGood: true } },
        },
      },
      { type: "startGame", payload: { options: { assignment } } },
    ];

    for (const input of inputs) {
      const result = store.dispatch(input);

      if (result.status !== "allowed") return result;
    }

    for (let guard = 0; guard < 20; guard++) {
      const step = engine.currentStep(store.state);

      if (!step) break;

      const payload =
        step.roleId === "pukka"
          ? { key: step.key, targetIds: ["2"] }
          : step.roleId === "noble"
            ? { key: step.key, targetIds: ["1", "3", "5"] }
            : step.roleId === "empath"
              ? { key: step.key, given: { kind: "number", value: 0 } }
              : { key: step.key };

      const result = store.dispatch({ type: "completeNightStep", payload });

      if (result.status !== "allowed") return result;
    }

    return store.dispatch({ type: "endNight", payload: {} });
  });

  assert.equal(seeded.status, "allowed", JSON.stringify(seeded));
  await route("/table");
  await openDayHelp();
  const sheet = page.locator('[role="dialog"]');
  const advice = sheet.locator('[data-act="fisherman-advice"]');
  await advice.waitFor();
  assert.equal(await advice.isDisabled(), false, "oral advice needs no text");
  await sheet.locator("[data-fisherman-revolutionary]").selectOption("4|rev:empath:");
  await advice.click();
  await page.waitForFunction(
    async () =>
      (await window.PG_MODULES()).store.state.setup.revolutionary?.spent?.playerId === "4",
  );

  const spent = await page.evaluate(
    async () => (await window.PG_MODULES()).store.state.setup.revolutionary?.spent,
  );

  await escapeAndReturnToHost();

  const execution = await page.evaluate(async () =>
    (await window.PG_MODULES()).store.dispatch({
      type: "executeByDecision",
      payload: { playerId: "6" },
    }),
  );

  assert.equal(execution.status, "allowed", JSON.stringify(execution));
  await openDayHelp();
  await sheet.locator("[data-moonchild-target]").selectOption("4");
  await sheet.locator("[data-moonchild-spy]").check();
  await sheet.locator('[data-act="moonchild-choice"]').click();
  await page.waitForFunction(
    async () => (await window.PG_MODULES()).store.state.players["6"].used.moonchildTarget === "4",
  );

  const result = await page.evaluate(async () => {
    const { state } = (await window.PG_MODULES()).store;

    return {
      targetEvil: state.players["6"].used.moonchildTargetEvil,
      spent: state.setup.revolutionary?.spent,
    };
  });

  assert.equal(result.targetEvil, false);
  assert.deepEqual(result.spent, spent);
  await overflow();
  // Leave the host console in its normal closed-sheet state before the next case.
  await sheet.locator('[data-act="close"]').click();
  await sheet.waitFor({ state: "detached" });
}

// #975: native Widow wake gained by the Pit-Hag and inherited by a Cannibal.
async function acquiredWidowPlaythrough() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const setup = await page.evaluate(async () => {
    const { scripts, store } = await window.PG_MODULES();
    const assignment = { "1": "cannibal", "2": "chef", "3": "savant", "4": "pithag", "5": "imp" };

    const dispatch = (type: string, payload: ExternalRecord = {}) =>
      store.dispatch({ type, payload });

    const results = [
      dispatch("bagUpdate", {
        patch: {
          script: scripts.catfishingScript(),
          count: 5,
          resetRoster: true,
          roles: Object.values(assignment),
          bluffs: [],
        },
      }),
      dispatch("startGame", { options: { assignment } }),
    ];

    const chef = store.state.night.queue.find((step) => step.roleId === "chef")!;
    results.push(
      dispatch("completeNightStep", { key: chef.key }),
      dispatch("endNight"),
      dispatch("endDay"),
    );
    const hag = store.state.night.queue.find((step) => step.roleId === "pithag")!;
    results.push(
      dispatch("completeNightStep", { key: hag.key, targetIds: ["2"], roleId: "widow" }),
    );
    const reveal = store.state.night.queue.find((step) => step.system === "rolechange")!;
    results.push(dispatch("completeNightStep", { key: reveal.key }));

    return results.map((result) => result.status);
  });

  assert.ok(
    setup.every((status) => status === "allowed"),
    JSON.stringify(setup),
  );
  await route("/table");

  const wake = async (actor: string, target: string, recipient: string) => {
    assert.equal(
      await page.evaluate(async () => {
        const { store, engine } = await window.PG_MODULES();

        return engine.currentStep(store.state)?.actorId;
      }),
      actor,
    );
    await page.locator(`[data-target][data-id="${target}"]`).click();
    await page.locator('[data-act="complete"]').click();
    await page.waitForSelector("[data-widow-know]");

    const choices = await page
      .locator("[data-widow-know] option")
      .evaluateAll((nodes) =>
        nodes.map((node) => (node instanceof HTMLOptionElement ? node.value : "")).filter(Boolean),
      );

    assert.ok(choices.includes(recipient));
    assert.ok(!choices.includes(actor));
    assert.ok(!choices.includes("5"));
    assert.equal(await page.locator('[data-act="step-confirm"]').isDisabled(), true);
    await page.locator("[data-widow-know]").selectOption(recipient);
    await page.locator('[data-act="show-grimoire"]').click();
    await page.waitForSelector("[data-grimoire-seat]");
    const header = await page.locator('[role="dialog"][aria-modal="true"]').innerText();

    const roles = await page.evaluate(() => window.PG?.roles ?? []);

    const title = await page
      .locator('[role="dialog"][aria-modal="true"] .label')
      .first()
      .innerText();

    const privateRoleNames = roles
      .filter((role) => ["widow", "cannibal", "spy"].includes(role.id))
      .map((role) => role.name);

    assert.equal(privateRoleNames.length, 3);
    assert.ok(
      privateRoleNames.every((name) => !title.includes(name)),
      title,
    );
    assert.ok(header.length > 0);
    await hideAndReturnToHost();
    await page.waitForSelector("[data-grimoire-seat]", { state: "detached" });
    await page.locator('[data-act="complete"]').click();
    await page.locator('[data-act="step-confirm"]').click();

    const result = await page.evaluate(async (actor) => {
      const { store } = await window.PG_MODULES();

      const step = store.state.night.queue.find(
        (step) => step.roleId === "widow" && step.actorId === actor,
      );

      return {
        done: step?.done,
        know: step?.result?.knowId,
        poison: store.state.effects.find((effect) => effect.widow && effect.sourceId === actor)
          ?.targetId,
      };
    }, actor);

    assert.deepEqual(result, { done: true, know: recipient, poison: target });
    await overflow();
  };

  await wake("2", "3", "1");

  const transition = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const imp = store.state.night.queue.find((step) => step.roleId === "imp")!;

    return [
      store.dispatch({ type: "completeNightStep", payload: { key: imp.key, targetIds: ["4"] } }),
      store.dispatch({ type: "endNight", payload: {} }),
      store.dispatch({ type: "executeByDecision", payload: { playerId: "2" } }),
      store.dispatch({ type: "endDay", payload: {} }),
    ].map((result) => result.status);
  });

  assert.ok(
    transition.every((status) => status === "allowed"),
    JSON.stringify(transition),
  );
  await route("/table");
  await wake("1", "5", "3");
}

// #990: a first-death replacement is not an actual death checkbox; the
// normal confirmation resolves it and persists the spent protection.
async function bmrFirstDeathPlaythrough() {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const kind of ["fool", "zombuul"] as const) {
    await route("/bag");

    const statuses = await page.evaluate(async (kind) => {
      const { store, scripts, engine } = await window.PG_MODULES();

      const assignment = {
        1: kind === "fool" ? "po" : "zombuul",
        2: "mastermind",
        3: "pacifist",
        4: "minstrel",
        5: "gossip",
        6: "professor",
        7: "fool",
      };

      const results = [
        store.dispatch({
          type: "bagUpdate",
          payload: {
            patch: {
              script: scripts.badMoonRisingScript(),
              count: 7,
              resetRoster: true,
              phase: "setup",
              roles: Object.values(assignment),
              bluffs: ["sailor", "courtier", "chambermaid"],
            },
          },
        }),
        store.dispatch({ type: "startGame", payload: { options: { assignment } } }),
      ];

      while (engine.currentStep(store.state)) {
        const step = engine.currentStep(store.state)!;
        results.push(store.dispatch({ type: "completeNightStep", payload: { key: step.key } }));

        if (results.at(-1)?.status !== "allowed") break;
      }

      results.push(
        store.dispatch({ type: "endNight", payload: {} }),
        store.dispatch({ type: "endDay", payload: {} }),
      );

      return results.map((r) => r.status);
    }, kind);

    assert.ok(
      statuses.every((status) => status === "allowed"),
      JSON.stringify(statuses),
    );
    await route("/table");
    const target = kind === "fool" ? "7" : "1";
    await page.locator(`[data-target][data-id="${target}"]`).click();
    await page.locator('[data-act="complete"]').click();
    await page.locator(`[data-first-death-replacement="${kind}"]`).waitFor();
    const marker = page.locator(`[data-bmr-death][data-id="${target}"]`);
    assert.equal(
      await marker.evaluate((element) => element.className.includes("!bg-selected")),
      false,
    );
    await page.locator('[data-act="step-confirm"]').click();
    await settled();
    await page.reload();
    await settled();

    const result = await page.evaluate(
      async ({ target, kind }) => {
        const { store } = await window.PG_MODULES();
        const player = store.state.players[target];

        return {
          alive: player.alive,
          spent: player.used[kind],
          registeredDead: player.registeredDead === true,
          records: store.state.deaths.filter((death) => death.playerId === target).length,
        };
      },
      { target, kind },
    );

    assert.deepEqual(result, {
      alive: true,
      spent: true,
      registeredDead: kind === "zombuul",
      records: kind === "zombuul" ? 1 : 0,
    });
    await overflow();
  }
}

// #1008: the real host flow still accepts the impaired Lunatic's simulated
// choice, but neither queues a private report nor advises revealing it.
async function impairedLunaticPlaythrough() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const statuses = await page.evaluate(async () => {
    const { store, scripts, engine } = await window.PG_MODULES();

    const assignment = {
      1: "po",
      2: "lunatic",
      3: "mastermind",
      4: "pacifist",
      5: "courtier",
      6: "gossip",
      7: "professor",
      8: "fool",
    };

    const results = [
      store.dispatch({
        type: "bagUpdate",
        payload: {
          patch: {
            script: scripts.badMoonRisingScript(),
            count: 8,
            resetRoster: true,
            phase: "setup",
            roles: Object.values(assignment),
            bluffs: ["sailor", "minstrel", "chambermaid"],
            lunaticShownId: "po",
            lunaticShownExplicit: true,
          },
        },
      }),
      store.dispatch({ type: "startGame", payload: { options: { assignment } } }),
    ];

    while (engine.currentStep(store.state)) {
      const step = engine.currentStep(store.state)!;
      const completePayload: ExternalRecord = { key: step.key };

      if (step.roleId === "lunatic") completePayload.targetIds = ["3"];
      results.push(
        step.optional
          ? store.dispatch({ type: "skipStep", payload: { key: step.key } })
          : store.dispatch({ type: "completeNightStep", payload: completePayload }),
      );

      if (results.at(-1)?.status !== "allowed") break;
    }

    results.push(
      store.dispatch({ type: "endNight", payload: {} }),
      store.dispatch({ type: "executeByDecision", payload: { playerId: "4" } }),
      store.dispatch({ type: "endDay", payload: {} }),
      store.dispatch({
        type: "completeNightStep",
        payload: {
          key: engine.currentStep(store.state)!.key,
          roleId: "lunatic",
        },
      }),
    );

    return results.map((r) => r.status);
  });

  assert.ok(
    statuses.every((status) => status === "allowed"),
    JSON.stringify(statuses),
  );
  await route("/table");
  await page.locator('[data-target][data-id="6"]').click();
  await page.locator('[data-act="complete"]').click();
  await page.locator("[data-lunatic-report-suppressed]").waitFor();
  assert.equal(await page.locator('[data-act="step-confirm"]').isDisabled(), false);
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  await page.reload();
  await settled();

  const outcome = await page.evaluate(async () => {
    const { store, engine } = await window.PG_MODULES();
    const step = engine.currentStep(store.state)!;
    const info = engine.infoForStep(store.state, step);

    return {
      next: step.roleId,
      cards: store.state.night.queue.filter((s) => s.system === "lunatic").length,
      chosen: store.state.night.queue.find((s) => s.roleId === "lunatic")?.targetIds,
      note: info.textKey,
      vars: info.textVars ?? null,
    };
  });

  assert.deepEqual(outcome, {
    next: "po",
    cards: 0,
    chosen: ["6"],
    note: "note.bmr.lunaticReportSuppressed",
    vars: null,
  });
  await page.locator('[data-target][data-id="4"]').click();
  await page.locator('[data-act="complete"]').click();
  await page.locator("[data-lunatic-report-suppressed]").waitFor();
  assert.equal(await page.locator('[data-act="show-step-reveal"]').count(), 0);
  assert.equal(await page.locator('[data-act="show-info"]').count(), 0);
  assert.equal(await page.locator('[data-act="show-template"]').count(), 0);
  assert.equal(await page.locator("[data-player-card-text]").count(), 0);
  await overflow();
}

// Returned Grandmother: fresh private knowledge before the next attack.
async function shabalothGrandmotherPrewake() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const seeded = await page.evaluate(async () => {
    const { store, scripts, engine } = await window.PG_MODULES();

    const assignment = {
      1: "shabaloth",
      2: "mastermind",
      3: "grandmother",
      4: "innkeeper",
      5: "pacifist",
      6: "gossip",
      7: "professor",
    };

    const run = (type: string, payload: ExternalRecord = {}) => {
      const r = store.dispatch({ type, payload });

      if (r.status !== "allowed") throw new Error(JSON.stringify(r));
    };

    run("bagUpdate", {
      patch: {
        script: scripts.badMoonRisingScript(),
        phase: "setup",
        count: 7,
        resetRoster: true,
        roles: Object.values(assignment),
        bluffs: ["sailor", "courtier", "chambermaid"],
      },
    });
    run("startGame", { options: { assignment } });

    const finish = () => {
      for (let i = 0; i < 25 && engine.currentStep(store.state); i++) {
        const step = engine.currentStep(store.state)!;

        if (step.roleId === "grandmother" && step.infoKind === "character")
          run("completeNightStep", { key: step.key, targetIds: ["5"] });
        else run(step.optional ? "skipStep" : "completeNightStep", { key: step.key });
      }

      run("endNight");
      run("endDay");
    };

    finish();
    run("completeNightStep", {
      key: engine.currentStep(store.state)!.key,
      targetIds: ["5", "6"],
      drunkId: "5",
    });
    run("completeNightStep", {
      key: engine.currentStep(store.state)!.key,
      targetIds: ["3", "4"],
      deathIds: ["3", "4"],
    });
    finish();

    return engine.currentStep(store.state)?.roleId;
  });

  assert.equal(seeded, "shabaloth");
  await route("/table");
  await page.locator('[data-act="complete"]').click();
  await page.locator("[data-bmr-resurrect]").selectOption("3");
  await page.locator('[data-act="shabaloth-return-grandmother"]').waitFor();
  assert.equal(await page.locator('[data-act="step-confirm"]').isDisabled(), true);
  await page.locator('[data-act="shabaloth-return-grandmother"]').click();
  await page.waitForFunction(async () => {
    const { store, engine } = await window.PG_MODULES();

    return (
      engine.currentStep(store.state)?.roleId === "grandmother" &&
      store.state.setup.grandmotherId === null
    );
  });
  await page.reload();
  await settled();
  await page.locator('[data-target][data-id="7"]').click();
  await page.locator('[data-act="complete"]').click();
  assert.equal(await page.locator('[data-act="step-skip"]').count(), 0);
  await page.locator('[data-act="show-info"]').click();
  await page.locator("[data-player-card-text]").waitFor();
  await hideAndReturnToHost();
  await page.locator('[data-act="step-confirm"]').click();
  await page.waitForFunction(async () => {
    const { store, engine } = await window.PG_MODULES();

    return (
      engine.currentStep(store.state)?.roleId === "shabaloth" &&
      store.state.setup.grandmotherId === "7"
    );
  });
  await page.locator('[data-target][data-id="5"]').click();
  await page.locator('[data-target][data-id="6"]').click();
  await page.locator('[data-act="complete"]').click();
  assert.equal(await page.locator("[data-bmr-resurrect]").count(), 0);
  await page.locator('[data-act="step-confirm"]').click();
  await settled();

  const result = await page.evaluate(async () => {
    const { store, engine } = await window.PG_MODULES();

    return {
      grandmother: store.state.players["3"].alive,
      child: store.state.setup.grandmotherId,
      former: store.state.players["5"].alive,
      replay: engine.replay(store.state.journal).ok,
    };
  });

  assert.deepEqual(result, { grandmother: true, child: "7", former: false, replay: true });
  await overflow();
}

async function partituraHomeShell() {
  const setFlag = async (on: boolean) => {
    await page.evaluate((enabled) => {
      if (enabled) localStorage.setItem("pg.ui.partitura", "1");
      else localStorage.removeItem("pg.ui.partitura");
    }, on);
    await page.goto(url);
  };

  await page.setViewportSize({ width: 1280, height: 800 });
  await setFlag(true);
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
  await page.waitForSelector('body[data-route="home"]');
  await page.locator(".pt-lang").selectOption("ru");
  await page.waitForFunction(() => document.documentElement.lang === "ru");
  setUiLang("ru");

  assert.equal(
    await page.locator("main").count(),
    1,
    "Partitura renders exactly one main landmark",
  );
  assert.equal(await page.locator("h1").count(), 1, "Partitura Home renders exactly one h1");
  assert.equal(
    await page
      .locator('[data-ui="partitura"] [role="status"][aria-live="polite"][aria-atomic="true"]')
      .count(),
    1,
    "a single live region announces the active section",
  );
  assert.equal(
    await page.locator("[data-partitura-rail] [data-partitura-nav]").count(),
    3,
    "the desktop rail carries three sections",
  );
  assert.equal(
    await page.locator("[data-partitura-dock] [data-partitura-nav]").count(),
    3,
    "the mobile dock carries three sections",
  );
  assert.equal(await page.locator("[data-partitura-nav]:visible").count(), 3);
  assert.equal(await page.locator("[data-partitura-rail]").isVisible(), true, "desktop rail");
  assert.equal(await page.locator("[data-partitura-dock]").isVisible(), false, "hidden dock");
  assert.ok(
    ((await page.locator("[data-partitura-rail]").textContent()) ?? "").includes(
      t("partitura.brand"),
    ),
    "the rail carries the Partitura brand",
  );
  assert.ok(
    ((await page.locator("[data-partitura-rail]").textContent()) ?? "").includes(
      t("partitura.railFoot"),
    ),
    "the rail carries its footer note",
  );
  assert.ok(
    ((await page.locator("[data-partitura-status]").textContent()) ?? "").includes(
      t("partitura.statusSetup"),
    ),
    "the topbar status chip reports the setup phase",
  );
  assert.equal(await page.locator('[data-partitura-act="undo"]').count(), 1);
  assert.equal(await page.locator('[data-partitura-act="redo"]').count(), 1);
  assert.equal(await page.locator('[data-partitura-act="party"]').isVisible(), true);
  assert.equal(await page.locator(".pt-lang").isVisible(), true);
  assert.equal(
    await page.locator('[data-partitura-nav="stage"]:visible').getAttribute("aria-current"),
    "page",
  );
  assert.match(
    (await page.locator('[data-partitura-nav="stage"]:visible').getAttribute("href")) ?? "",
    /\/bag$/,
    "01 Афиша points at the setup route",
  );
  assert.match(
    (await page.locator('[data-partitura-nav="notes"]:visible').getAttribute("href")) ?? "",
    /\/notes$/,
    "02 Суфлёр points at the notes room",
  );
  assert.match(
    (await page.locator('[data-partitura-nav="dictionary"]:visible').getAttribute("href")) ?? "",
    /\/reference$/,
    "03 Словарь points at the dictionary",
  );
  assert.match(
    (await page.locator('[data-act="home-start"]').getAttribute("href")) ?? "",
    /\/bag$/,
  );
  assert.ok(
    (await page.locator("[data-script-card]").count()) >= 3,
    "the official shelf is present",
  );
  assert.ok(
    (await page.locator("[data-scenario-card]").count()) >= 1,
    "bundled scenarios stay reachable",
  );
  assert.ok(
    (await page.locator('section[aria-labelledby="home-night"] ol li').count()) > 0,
    "the first-night order stays on Home",
  );
  assert.ok(
    (await page.locator('a[href$="/changelog"]').count()) > 0,
    "the version/changelog capability stays on Home",
  );

  await page.screenshot({ path: join(screenshots, "partitura-home-1280.png"), fullPage: true });

  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement?.className),
    "pt-skip-link",
    "the skip link is the first tab stop",
  );

  await page.locator('[data-partitura-act="party"]').click();
  await page.waitForSelector("[data-partitura-party]");
  assert.equal(
    await page.locator('[data-partitura-party] [data-partitura-act="export"]').isVisible(),
    true,
    "the party menu exposes production export",
  );
  assert.equal(
    await page.locator('[data-partitura-party] [data-partitura-act="import-apply"]').isVisible(),
    true,
    "the party menu exposes production import",
  );
  assert.equal(
    await page.locator('[data-partitura-party] [data-partitura-act="new-game"]').isVisible(),
    true,
    "the party menu exposes the new-game reset",
  );
  await page.locator('[data-partitura-party] [data-partitura-act="export"]').click();
  await page.waitForSelector("[data-partitura-party-export]");

  const exported = JSON.parse(await page.locator("[data-partitura-party-export]").inputValue());

  assert.ok(exported?.game, "the export reads the production game");

  await page.keyboard.press("Escape");
  await page.waitForSelector("[data-partitura-party]", { state: "detached" });

  for (const lang of ["en", "az", "ru"] as const) {
    await page.locator(".pt-lang").selectOption(lang);
    await page.waitForFunction((code) => document.documentElement.lang === code, lang);
    setUiLang(lang);
    const expectedNav = t("partitura.navHome");
    const expectedNotes = t("partitura.notesTitle");
    const expectedDictionary = t("partitura.navDictionary");
    const expectedTitle = t("homeTitle");
    await page.waitForFunction(
      (expected) => document.querySelector("h1")?.textContent?.includes(expected) ?? false,
      expectedTitle,
    );
    assert.ok(
      (await page.locator('[data-partitura-nav="stage"]:visible').innerText()).includes(
        expectedNav,
      ),
      `${lang}: 01 Афиша navigation is localized`,
    );
    assert.ok(
      (await page.locator('[data-partitura-nav="notes"]:visible').innerText()).includes(
        expectedNotes,
      ),
      `${lang}: 02 Суфлёр navigation is localized`,
    );
    assert.ok(
      (await page.locator('[data-partitura-nav="dictionary"]:visible').innerText()).includes(
        expectedDictionary,
      ),
      `${lang}: 03 Словарь navigation is localized`,
    );
  }

  for (const width of [320, 390, 768, 960, 1120, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const desktop = width >= 960;
    assert.equal(
      await page.locator("[data-partitura-rail]").isVisible(),
      desktop,
      `${width}: rail visibility`,
    );
    assert.equal(
      await page.locator("[data-partitura-dock]").isVisible(),
      !desktop,
      `${width}: dock visibility`,
    );

    if (width === 390) {
      await page.screenshot({ path: join(screenshots, "partitura-home-390.png"), fullPage: true });
    }

    await overflow();
  }

  await setFlag(false);
  await page.waitForSelector('body[data-route="home"] [data-act="home-start"]');
  assert.equal(await page.locator('[data-ui="partitura"]').count(), 0, "flag off stays classic");
  assert.equal(
    await page.locator("main").count(),
    1,
    "classic Home has one main after the landmark fix",
  );
  assert.equal(await page.locator("h1").count(), 1, "classic Home has one h1");
  await page.locator(".lang-switch").selectOption("ru");
  await page.waitForFunction(() => document.documentElement.lang === "ru");
  setUiLang("ru");

  for (const path of ["/player", "/reference", "/secrets"]) {
    await route(path);
    await page.waitForSelector("#screen > *");
    assert.equal(
      await page.locator("main").count(),
      1,
      `${path} renders exactly one main landmark after the root element change`,
    );
  }
}

async function partituraSetup() {
  const setFlag = async (on: boolean) => {
    await page.evaluate((enabled) => {
      if (enabled) localStorage.setItem("pg.ui.partitura", "1");
      else localStorage.removeItem("pg.ui.partitura");
    }, on);
    await page.goto(url);
  };

  const setupState = () =>
    page.evaluate(async () => {
      const { store } = await window.PG_MODULES();

      return {
        script: store.state.script.id,
        name: store.state.script.name,
        roles: store.state.setup.roles.slice(),
        count: store.state.setup.count,
        order: store.state.order.slice(),
        pool: store.state.script.roles.slice(),
        position: store.state.players["1"]?.name ?? "",
      };
    });

  await page.setViewportSize({ width: 1280, height: 800 });
  await setFlag(true);
  await route("/bag");
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell] [data-partitura-setup]');
  await page.locator(".pt-lang").selectOption("ru");
  await page.waitForFunction(() => document.documentElement.lang === "ru");
  setUiLang("ru");

  assert.equal(await page.locator("main").count(), 1, "Partitura Setup has one main landmark");
  assert.equal(await page.locator("h1").count(), 1, "Partitura Setup has one h1");
  assert.equal(
    await page
      .locator('[data-ui="partitura"] [role="status"][aria-live="polite"][aria-atomic="true"]')
      .count(),
    1,
    "the shell owns the single live region",
  );

  // Candidate-3 Афиша structure: hero + Сценарий + Состав + Мешок; seats and
  // secrets are separate step pages, never editors inside /bag.
  assert.equal(await page.locator('[data-setup-panel="hero"]').count(), 1, "the hero panel");
  assert.equal(await page.locator("[data-setup-panel]").count(), 4, "four Афиша panels");
  assert.equal(
    await page.locator("[data-setup-panel]").first().getAttribute("data-setup-panel"),
    "hero",
  );
  assert.equal(await page.locator('[data-setup-panel="script"]').count(), 1, "Сценарий panel");
  assert.equal(await page.locator('[data-setup-panel="composition"]').count(), 1, "Состав panel");
  assert.equal(await page.locator('[data-setup-panel="bag"]').count(), 1, "Мешок panel");
  assert.equal(
    await page.locator("[data-setup-hero-summary] .pt-team-pill").count(),
    4,
    "the hero shows four composition chips",
  );
  assert.equal(await page.locator("[data-setup-chip]").count(), 4);
  assert.ok(
    ((await page.locator('[data-setup-panel="hero"] .pt-kicker').textContent()) ?? "").trim()
      .length > 0,
    "the hero kicker identifies Афиша",
  );
  assert.equal(await page.locator("[data-partitura-secrets]").count(), 0, "no secrets editor");
  assert.equal(await page.locator("[data-setup-seat]").count(), 0, "no seat editor");
  assert.equal(await page.locator("[data-setup-travellers]").count(), 0, "no traveller panel");
  assert.match(
    (await page.locator('[data-setup-next="secrets"]').getAttribute("href")) ?? "",
    /\/secrets$/,
    "secrets stay a separate deep-linked step",
  );
  assert.match(
    (await page.locator('[data-setup-next="seat"]').getAttribute("href")) ?? "",
    /\/seat$/,
    "seats stay a separate deep-linked step",
  );
  assert.equal(
    await page.locator('[data-partitura-nav="stage"]:visible').getAttribute("aria-current"),
    "page",
    "01 Афиша marks the setup route active",
  );
  assert.match(
    (await page.locator('[data-partitura-nav="stage"]:visible').getAttribute("href")) ?? "",
    /\/bag$/,
  );
  assert.ok(
    ((await page.locator("[data-partitura-status]").textContent()) ?? "").includes(
      t("partitura.statusSetup"),
    ),
    "the topbar status reports the setup phase",
  );
  assert.equal((await page.locator('[data-setup-act="deal"]').innerText()).trim(), t("deal"));
  await page.screenshot({ path: join(screenshots, "partitura-setup-1280.png"), fullPage: true });

  const initialCount = (await setupState()).count;

  await page.locator('[data-setup-act="count-minus"]').click();
  await settled();
  assert.equal((await setupState()).count, initialCount - 1, "the count stepper writes bagUpdate");
  await page.locator('[data-setup-act="count-plus"]').click();
  await settled();
  assert.equal((await setupState()).count, initialCount);
  await page.locator('[data-partitura-act="undo"]').click();
  await settled();
  assert.equal(
    (await setupState()).count,
    initialCount - 1,
    "the shell undo reverts the last bagUpdate through production history",
  );
  await page.locator('[data-partitura-act="redo"]').click();
  await settled();
  assert.equal(
    (await setupState()).count,
    initialCount,
    "the shell redo replays the command through production history",
  );

  await page.locator('[data-setup-scenario="bmr"]').click();
  await page.waitForFunction(
    () => document.querySelector("h1")?.textContent?.includes("Bad Moon Rising") ?? false,
  );
  await settled();
  assert.equal(
    (await setupState()).script,
    "bmr",
    "scenario selection applies the production script",
  );

  await page.locator('[data-setup-scenario="tb"]').click();
  await page.waitForFunction(
    () => document.querySelector("h1")?.textContent?.includes("Trouble Brewing") ?? false,
  );
  await page.waitForSelector("[data-setup-apply]");
  await page.locator('[data-setup-apply="preset-0"]').click();
  await page.waitForSelector('[data-setup-status="legal"]');
  const preset = await setupState();

  assert.equal(preset.script, "tb");
  assert.equal(preset.roles.length, initialCount, "the preset fills the chosen count");
  assert.equal(
    await page.locator('[data-setup-act="deal"]').isDisabled(),
    false,
    "a legal bag enables the hero deal CTA",
  );

  await page.locator('[data-setup-tab="manual"]').click();
  await page.locator("[data-setup-search]").fill("imp");
  await settled();
  assert.equal(
    await page.locator('[data-setup-role="imp"]').count(),
    1,
    "search narrows the roles",
  );
  assert.equal(
    await page.locator("[data-setup-role]").count(),
    1,
    "only the matching role remains",
  );
  await page.locator('[data-setup-role="imp"]').click();
  await settled();
  const withoutImp = await setupState();

  assert.equal(withoutImp.roles.filter((id) => id === "imp").length, 0, "clicking removes a role");
  await page.locator('[data-setup-role="imp"]').click();
  await settled();
  const withImp = await setupState();

  assert.equal(withImp.roles.filter((id) => id === "imp").length, 1, "a role is never duplicated");
  await page.locator("[data-setup-search]").fill("");
  await page.locator('[data-setup-act="clear"]').click();
  await page.waitForSelector('[data-setup-status="illegal"]');
  await settled();
  assert.equal((await setupState()).roles.length, 0, "clear empties the bag");
  assert.equal(
    await page.locator('[data-setup-act="deal"]').isDisabled(),
    true,
    "an illegal bag disables the hero deal CTA",
  );
  assert.ok(
    (await page.locator("#pt-setup-reasons li").count()) > 0,
    "the hero lists the engine reasons beside the CTA",
  );
  await page.locator('[data-setup-act="undo"]').click();
  await page.waitForSelector('[data-setup-status="legal"]');
  await settled();
  assert.equal(
    (await setupState()).roles.length,
    initialCount,
    "undo restores the production bag patch",
  );
  assert.equal(
    await page.locator('[data-setup-act="deal"]').isDisabled(),
    false,
    "undo re-enables the deal CTA",
  );

  await page.locator('[data-setup-tab="random"]').click();
  await page.waitForSelector("[data-setup-rolled]");
  await page.locator("[data-setup-rolled]").first().click();
  await page.waitForSelector("[data-setup-swap-from]");
  await page.locator("[data-setup-swap-to]").first().click();
  await settled();
  await page.waitForSelector('[data-setup-status="legal"]');
  assert.equal(
    (await setupState()).roles.length,
    initialCount,
    "swap keeps the production bag size",
  );

  await page.locator('[data-setup-act="script-open"]').click();
  await page.waitForSelector("[data-setup-script-choice]");
  await page.locator('details[data-setup-script-section="clipboard"] > summary').click();

  const customText = JSON.stringify([
    { id: "_meta", name: "Jinx Party" },
    { id: "chef" },
    { id: "empath" },
    { id: "monk" },
    { id: "soldier" },
    { id: "washerwoman" },
    { id: "librarian" },
    { id: "virgin" },
    { id: "slayer" },
    { id: "butler" },
    { id: "recluse" },
    { id: "scarletwoman" },
    { id: "fanggu" },
  ]);

  await page.locator("[data-setup-script-text]").fill(customText);
  await page.locator('[data-setup-act="script-text"]').click();
  await page.waitForSelector("[data-setup-script-preview]");
  assert.ok(
    (await page.locator("[data-setup-script-preview] [data-setup-jinx]").count()) > 0,
    "the custom preview reports its official jinx status",
  );
  assert.ok(
    (await page.locator("[data-setup-script-preview] [data-script-support]").count()) > 0,
    "the custom preview reports its support level",
  );
  await page.locator('[data-setup-act="apply-script"]').click();
  await page.waitForFunction(
    () => document.querySelector("h1")?.textContent?.includes("Jinx Party") ?? false,
  );
  await page.waitForSelector('[data-setup-status="legal"]');
  const imported = await setupState();

  assert.equal(imported.name, "Jinx Party", "the imported custom script is applied");
  assert.ok(imported.pool.includes("fanggu"), "the custom pool is stored on the script");

  await page.locator('[data-setup-act="library-open"]').click();
  await page.waitForSelector("[data-setup-library-name]");
  await page.locator("[data-setup-library-name]").fill("Browser bag");
  await page.locator('[data-setup-act="save-bag"]').click();
  await page.waitForSelector("[data-setup-load-bag]");
  const library = await page.evaluate(() => localStorage.getItem("pg.library.v1"));

  assert.ok(library?.includes("Browser bag"), "the saved bag is written through ports.library");
  await page.keyboard.press("Escape");
  await page.waitForSelector("[data-setup-library-name]", { state: "detached" });

  // Seats, names and secrets are separate production steps, not /bag editors.
  assert.equal(await page.locator("[data-setup-seat]").count(), 0, "seats stay off /bag");
  assert.equal(await page.locator("[data-setup-seat-grid]").count(), 0);
  assert.equal(await page.locator('[data-setup-act="seat-use"]').count(), 0);
  assert.equal(await page.locator("[data-partitura-secrets]").count(), 0);

  for (const lang of ["en", "az", "ru"] as const) {
    await page.locator(".pt-lang").selectOption(lang);
    await page.waitForFunction((code) => document.documentElement.lang === code, lang);
    setUiLang(lang);
    const text = await page.locator("[data-partitura-setup]").innerText();

    assert.ok(
      text.includes(t("partitura.setupBagTitle")),
      `${lang}: the setup labels are localized`,
    );
    assert.doesNotMatch(text, /\b(partitura|bag|script|tab)\.[A-Za-z]/, `${lang}: no raw keys`);
  }

  for (const width of [320, 390, 768, 960, 1120, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    const desktop = width >= 960;
    assert.equal(
      await page.locator("[data-partitura-rail]").isVisible(),
      desktop,
      `${width}: rail visibility`,
    );
    assert.equal(
      await page.locator("[data-partitura-dock]").isVisible(),
      !desktop,
      `${width}: dock visibility`,
    );

    if (width === 390) {
      await page.screenshot({ path: join(screenshots, "partitura-setup-390.png"), fullPage: true });
    }

    await overflow();
  }

  await setFlag(false);
  await page.waitForSelector('[data-route="home"]');
  await route("/bag");
  await page.waitForSelector(".setup");
  assert.equal(
    await page.locator('[data-ui="partitura"]').count(),
    0,
    "flag off keeps the classic bag screen",
  );
  assert.equal(await page.locator("main").count(), 1, "classic bag keeps one main landmark");
}

// The Partitura public handoff is a standalone minimal surface outside the
// host shell: a covered picker, one card at a time, an explicit reveal,
// privacy conceal and confirmed return, with setup Names/claim over the shared
// projection and the Drunk mask.
async function partituraPublicHandoff() {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => localStorage.setItem("pg.lang", "ru"));
  setUiLang("ru");

  const setFlag = async (on: boolean) => {
    await page.evaluate((enabled) => {
      if (enabled) localStorage.setItem("pg.ui.partitura", "1");
      else localStorage.removeItem("pg.ui.partitura");
    }, on);
    await page.goto(url);
  };

  const openSeat = async (seat: number) => {
    await page.locator(`[data-seat="${seat}"]`).click();
    await page.waitForSelector('main.handoff[data-stage="cover"]');
    assert.equal(await page.locator(".reveal-name").count(), 0, "a selected seat starts covered");
    await page.locator('[data-act="handoff-reveal"]').click();
    await page.waitForSelector('main.handoff[data-stage="revealed"]');
    await page.waitForSelector(".reveal-name");
  };

  const hideToPicker = async () => {
    await page.keyboard.press("Escape");
    await page.waitForSelector('main.handoff[data-stage="picker"]');
    assert.equal(await page.locator(".reveal-name").count(), 0, "hiding unmounts the role card");
  };

  const returnToHost = async () => {
    await page.locator('[data-act="back"]').click();
    await page.waitForSelector('[data-act="back-confirm"]');
    assert.equal(await page.locator(".pt-dialog__title").innerText(), t("backToTable"));
    await page.locator('[data-act="back-confirm"]').click();
    await page.waitForFunction(() => document.body.dataset.route === "table");
    await settled();
  };

  await seed(7, "deal");
  await setFlag(true);
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
  await route("/player");
  await page.waitForSelector('[data-ui="partitura"][data-partitura-handoff]');
  await page.waitForSelector('main.handoff[data-stage="picker"]');

  assert.equal(await page.locator("[data-partitura-shell]").count(), 0, "no host Partitura shell");
  assert.equal(await page.locator("[data-primary-nav]").count(), 0, "no host navigation");
  assert.equal(await page.locator("[data-console]").count(), 0, "no Storyteller console");
  assert.equal(await page.locator('[data-act="menu"]').count(), 0, "no host table menu");
  assert.equal(await page.locator("main").count(), 1, "the public route renders one main");
  assert.equal(await page.locator("h1").count(), 1, "the public route renders one h1");
  assert.equal(
    await page.locator("main.handoff .handoff-shell .handoff-id h1.handoff-name").count(),
    1,
    "the minimal public shell holds the seat title and state",
  );
  assert.equal(
    await page.locator(".handoff-top .handoff-brand").count(),
    1,
    "the public shell names Partitura and the player card",
  );
  assert.equal(await page.locator(".handoff-card").count(), 1, "one card at a time");
  assert.equal(await page.locator(".handoff-seat-pill").count(), 0, "no seat pill before a choice");
  assert.equal(await page.locator("[data-seat]").count(), 7, "setup Names offers every seat");
  assert.equal(await page.evaluate(() => document.body.classList.contains("is-public")), true);

  await page.waitForFunction(() => document.activeElement?.getAttribute("data-seat") === "0");
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("data-fk")),
    "handoff-primary",
    "the first available seat owns initial focus",
  );
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement?.getAttribute("data-seat")),
    "1",
    "tab order continues through the number picker",
  );

  const focusRing = await page.evaluate(() => {
    const node = document.activeElement;
    const style = node ? getComputedStyle(node) : null;

    return { style: style?.outlineStyle, color: style?.outlineColor };
  });

  assert.equal(focusRing.style, "solid", "keyboard focus shows a visible ring");
  assert.equal(focusRing.color, "rgb(255, 210, 122)", "the handoff focus ring is warm amber");

  const roleNames = await page.evaluate(() => {
    const names: Record<string, string> = {};

    for (const role of window.PG?.roles ?? []) names[role.id] = role.name;

    return names;
  });

  await page.locator('[data-seat="0"]').click();
  await page.waitForSelector('main.handoff[data-stage="cover"]');
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("data-act") === "handoff-reveal",
  );
  assert.equal(await page.locator(".cover-seal").innerText(), "1", "the cover shows the seat");
  assert.equal(await page.locator(".cover-title").innerText(), t("handoffCovered"));
  assert.equal(
    (await page.locator(".handoff-seat-pill").textContent())?.trim(),
    t("handoffSeat", { seat: 1 }),
  );

  const seatOneName = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return store.state.players["1"]?.name ?? "";
  });

  assert.equal(
    await page.locator(".handoff-name").innerText(),
    seatOneName,
    "the cover title uses the public seat name",
  );
  assert.equal(await page.locator(".handoff-sub").innerText(), t("handoffCovered"));
  assert.equal(await page.locator(".reveal-name").count(), 0, "the role is not mounted yet");
  assert.equal(
    (await page.locator("body").innerText()).includes(roleNames.chef ?? ""),
    false,
    "the covered card does not leak the role",
  );

  await page.locator('[data-act="handoff-reveal"]').click();
  await page.waitForSelector('main.handoff[data-stage="revealed"]');
  await page.waitForFunction(
    () => document.activeElement?.getAttribute("data-act") === "handoff-conceal",
  );
  assert.equal(
    (await page.locator(".reveal-name").innerText()).trim(),
    roleNames.chef,
    "the revealed card shows the dealt role in the active language",
  );
  assert.equal(await page.locator(".handoff-sub").innerText(), t("handoffYourRole"));
  assert.equal(
    await page.locator(".handoff-card").getAttribute("aria-label"),
    t("handoffOpenCard"),
  );
  assert.equal(await page.locator(".reveal-art").count(), 1, "the safe role art renders");
  assert.equal(await page.locator(".reveal-ability").count(), 1, "the safe ability renders");

  await page.locator("#player-name").fill("Partitura Player");
  await page.locator(".player-save").click();
  await page.waitForSelector('main.handoff[data-stage="picker"]');
  assert.equal(await page.locator(".reveal-name").count(), 0, "claiming hides the role card");

  const claimed = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const session = Object.fromEntries(
      Object.entries(sessionStorage).filter(([key]) => key !== "pg-test-loads"),
    );

    return {
      name: store.state.players["1"].name,
      claimed: store.state.players["1"].claimed,
      session,
    };
  });

  assert.equal(claimed.name, "Partitura Player", "claim forwards the typed name");
  assert.equal(claimed.claimed, true, "claim persists through the production command");
  assert.deepEqual(
    claimed.session,
    { "pg.handoff.active": "1" },
    "only the handoff boolean is stored in the tab, never a card",
  );
  assert.equal(await page.locator('[data-seat="0"]').count(), 0, "a claimed seat stays hidden");

  // Escape and hidden/pagehide dismiss the private card; reload keeps only the picker.
  await openSeat(1);
  await hideToPicker();
  await openSeat(1);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForSelector('main.handoff[data-stage="picker"]');
  assert.equal(await page.locator(".reveal-name").count(), 0, "hiding the tab clears the role");
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => false });
  });
  await openSeat(1);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true }));
  });
  await page.waitForSelector('main.handoff[data-stage="picker"]');
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
  });
  await settled();
  assert.equal(await page.locator(".reveal-name").count(), 0, "restored page has no stale card.");
  await page.reload();
  await page.waitForSelector("[data-partitura-handoff]");
  await page.waitForSelector('main.handoff[data-stage="picker"]');
  assert.equal(await page.locator(".reveal-name").count(), 0, "reload restores only the picker");
  assert.equal(
    await page.locator('[data-seat="0"]').count(),
    0,
    "the claimed seat stays hidden after reload",
  );

  // Side choice is offered during deal for large games and keeps the Drunk mask.
  await seed(12, "deal");
  await route("/player");
  await page.waitForSelector('main.handoff[data-stage="picker"]');
  await page.waitForSelector('[data-side-choice="good"]');
  assert.equal(await page.locator('[data-side-choice="evil"]').isEnabled(), true);
  await page.locator('[data-side-choice="good"]').click();
  await page.waitForSelector('main.handoff[data-stage="cover"]');
  assert.equal(await page.locator(".reveal-name").count(), 0, "side choice opens a cover first");
  await page.locator('[data-act="handoff-reveal"]').click();
  await page.waitForSelector('main.handoff[data-stage="revealed"]');
  await hideToPicker();
  await page.locator('[data-side-choice="evil"]').click();
  await page.waitForSelector('main.handoff[data-stage="cover"]');
  await page.locator('[data-act="handoff-reveal"]').click();
  await page.waitForSelector('main.handoff[data-stage="revealed"]');
  await page.waitForSelector(".reveal-name");
  await hideToPicker();

  await page.locator('[data-seat="7"]').click();
  await page.waitForSelector('main.handoff[data-stage="cover"]');
  await page.locator('[data-act="handoff-reveal"]').click();
  await page.waitForSelector('main.handoff[data-stage="revealed"]');
  const masked = await page.locator(".handoff-card").innerText();
  assert.ok(masked.includes(roleNames.washerwoman), "the Drunk sees the shown Washerwoman card");
  assert.equal(masked.includes(roleNames.drunk), false, "the Drunk mask hides the real role");

  await page.locator('[data-act="handoff-conceal"]').click();
  await page.waitForSelector('main.handoff[data-stage="concealed"]');
  await page.waitForFunction(() => document.activeElement?.getAttribute("data-act") === "back");
  assert.equal(await page.locator(".reveal-name").count(), 0, "concealing unmounts the role card");
  assert.equal(
    (await page.locator("body").innerText()).includes(roleNames.washerwoman ?? ""),
    false,
    "the concealed card shows no role",
  );
  assert.equal(await page.locator(".cover-seal").innerText(), "✓");
  assert.equal(await page.locator(".cover-title").innerText(), t("handoffConcealed"));
  assert.equal(await page.locator(".handoff-sub").innerText(), t("handoffConcealed"));
  assert.equal(
    (await page.locator(".handoff-divider").textContent())?.trim(),
    t("handoffHostOnly"),
  );
  assert.equal(
    await page.locator(".handoff-actions .handoff-btn.primary").innerText(),
    t("handoffReturnHost"),
  );

  await page.locator('[data-act="handoff-reveal-again"]').click();
  await page.waitForSelector('main.handoff[data-stage="revealed"]');
  await page.waitForSelector(".reveal-name");
  await page.locator('[data-act="handoff-conceal"]').click();
  await page.waitForSelector('main.handoff[data-stage="concealed"]');

  await returnToHost();
  assert.equal(await page.evaluate(() => document.body.classList.contains("is-public")), false);

  for (const lang of ["ru", "en", "az"] as const) {
    await page.evaluate((code) => localStorage.setItem("pg.lang", code), lang);
    await page.goto(url);
    await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
    await route("/player");
    await page.waitForSelector("[data-partitura-handoff]");
    await page.waitForSelector('main.handoff[data-stage="picker"]');
    setUiLang(lang);
    const text = await page.locator("body").innerText();
    assert.equal(await page.evaluate(() => document.documentElement.lang), lang);
    assert.ok(text.includes(t("playerPick")), `${lang}: the picker title is localized`);
    assert.equal(
      (await page.locator(".handoff-brand").textContent())?.trim(),
      t("handoffBrand"),
      `${lang}: the shell brand is localized`,
    );
    assert.ok(text.includes(t("playerBack")), `${lang}: the return control is localized`);
    assert.equal(/partitura\.|playerPick|playerBack|hostHandoff/.test(text), false);
    await page.locator('[data-seat="0"]').click();
    await page.waitForSelector('main.handoff[data-stage="cover"]');
    const coverText = await page.locator("body").innerText();
    assert.ok(coverText.includes(t("handoffCovered")), `${lang}: the cover title is localized`);
    assert.ok(coverText.includes(t("handoffOpen")), `${lang}: the open action is localized`);
    assert.equal(await page.locator("main").count(), 1);
    assert.equal(await page.locator("h1").count(), 1);
    await hideToPicker();
    await returnToHost();
  }

  // The covered picker and the revealed card fit 320-1280 with no overflow.
  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: width >= 768 ? 900 : 844 });
    await page.goto(url);
    await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
    await route("/player");
    await page.waitForSelector("[data-partitura-handoff]");
    await page.waitForSelector('main.handoff[data-stage="picker"]');

    const pickerFit = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      inner: window.innerWidth,
    }));

    assert.ok(
      pickerFit.scroll <= pickerFit.inner,
      `${width}px picker fits without horizontal overflow`,
    );
    await page.locator('[data-seat="0"]').click();
    await page.waitForSelector('main.handoff[data-stage="cover"]');

    const coverFit = await page.evaluate(() => ({
      scroll: document.documentElement.scrollWidth,
      inner: window.innerWidth,
    }));

    assert.ok(
      coverFit.scroll <= coverFit.inner,
      `${width}px cover fits without horizontal overflow`,
    );
    await page.locator('[data-act="handoff-reveal"]').click();
    await page.waitForSelector('main.handoff[data-stage="revealed"]');

    const revealedFit = await page.evaluate(() => {
      const card = document.querySelector(".handoff-card")?.getBoundingClientRect();

      return {
        scroll: document.documentElement.scrollWidth,
        inner: window.innerWidth,
        left: card?.left ?? -1,
        right: card?.right ?? window.innerWidth + 1,
      };
    });

    assert.ok(
      revealedFit.scroll <= revealedFit.inner,
      `${width}px revealed card fits without horizontal overflow`,
    );
    assert.ok(
      revealedFit.left >= 0 && revealedFit.right <= revealedFit.inner,
      `${width}px revealed card stays inside the viewport`,
    );
    await page.locator('[data-act="handoff-conceal"]').click();
    await page.waitForSelector('main.handoff[data-stage="concealed"]');
    await returnToHost();
  }

  // Reduced motion disables every animation and transition in the handoff.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(url);
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
  await route("/player");
  await page.waitForSelector("[data-partitura-handoff]");
  await page.waitForSelector('main.handoff[data-stage="picker"]');
  await page.locator('[data-seat="0"]').click();
  await page.waitForSelector('main.handoff[data-stage="cover"]');
  await page.locator('[data-act="handoff-reveal"]').click();
  await page.waitForSelector('main.handoff[data-stage="revealed"]');

  const motion = await page.evaluate(() => {
    const nodes = [document.querySelector(".handoff")!, ...document.querySelectorAll(".handoff *")];

    const durations = (value: string) =>
      value.split(",").map((entry) => entry.trim().replace(/s$/, ""));

    return {
      reduce: matchMedia("(prefers-reduced-motion: reduce)").matches,
      animated: nodes.some((node) => {
        const style = getComputedStyle(node);

        return (
          durations(style.animationDuration).some((value) => Number(value) > 0) ||
          durations(style.transitionDuration).some((value) => Number(value) > 0)
        );
      }),
    };
  });

  assert.equal(motion.reduce, true, "the reduced-motion media query is active");
  assert.equal(motion.animated, false, "the handoff runs no animation under reduced motion");
  await page.locator('[data-act="handoff-conceal"]').click();
  await page.waitForSelector('main.handoff[data-stage="concealed"]');
  await returnToHost();
  await page.emulateMedia({ reducedMotion: "no-preference" });

  await page.evaluate(() => localStorage.setItem("pg.lang", "ru"));
  await setFlag(false);
  await page.waitForSelector('body[data-route="home"]');
  assert.equal(await page.locator("[data-partitura-shell]").count(), 0, "flag off is classic");
}

// A public handoff never exposes host DOM or body-level banners, its /player
// guard survives Back/reload, and a failed guard write keeps the handoff shut.
async function partituraPublicPrivacy() {
  await page.setViewportSize({ width: 390, height: 844 });

  const setFlag = async (on: boolean) => {
    await page.evaluate((enabled) => {
      if (enabled) localStorage.setItem("pg.ui.partitura", "1");
      else localStorage.removeItem("pg.ui.partitura");
    }, on);
    await page.goto(url);
  };

  const bannerState = () =>
    page.evaluate(() => {
      const read = (id: string) => {
        const node = document.getElementById(id);

        if (!node) return null;

        const style = getComputedStyle(node);

        return {
          hidden: node.hidden,
          display: style.display,
          visibility: style.visibility,
          text: node.textContent ?? "",
        };
      };

      return {
        publicMode: document.body.classList.contains("is-public"),
        storage: read("storage-status"),
        language: read("language-status"),
        update: read("update-banner"),
      };
    });

  await seed(7, "deal");
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const next = structuredClone(store.state);
    next.notes = "HOST-ONLY-SECRET-NOTE";

    if (!store.replaceState(next).ok) throw new Error("notes were rejected");
  });
  await setFlag(true);
  await route("/player");
  await page.waitForSelector("[data-partitura-handoff]");

  assert.equal(await page.locator("[data-console]").count(), 0, "no host console DOM");
  assert.equal(await page.locator("[data-partitura-shell]").count(), 0, "no host shell DOM");
  assert.equal(
    (await page.locator("body").innerText()).includes("HOST-ONLY-SECRET-NOTE"),
    false,
    "the host notes never reach the public surface",
  );
  assert.equal(
    await page.locator(".handoff-card").count(),
    1,
    "the privacy surface shows one card",
  );
  await page.locator('[data-seat="0"]').click();
  await page.waitForSelector('main.handoff[data-stage="cover"]');
  assert.equal(
    (await page.locator("body").innerText()).includes("HOST-ONLY-SECRET-NOTE"),
    false,
    "the covered card never shows host notes",
  );
  await page.locator('[data-act="handoff-reveal"]').click();
  await page.waitForSelector('main.handoff[data-stage="revealed"]');
  assert.equal(
    (await page.locator("body").innerText()).includes("HOST-ONLY-SECRET-NOTE"),
    false,
    "the revealed player card never shows host notes",
  );
  await page.keyboard.press("Escape");
  await page.waitForSelector('main.handoff[data-stage="picker"]');
  let banners = await bannerState();
  assert.equal(banners.publicMode, true);
  assert.equal(banners.storage?.hidden, true, "storage status is suppressed on /player");
  assert.equal(banners.storage?.text, "", "storage status copy is cleared on /player");
  assert.equal(banners.language?.hidden, true, "language status is suppressed on /player");
  assert.equal(banners.update?.hidden, true, "update banner is suppressed on /player");
  assert.equal(await page.locator("#storage-status").isVisible(), false);
  assert.equal(await page.locator("#language-status").isVisible(), false);
  assert.equal(await page.locator("#update-banner").isVisible(), false);

  // A quota failure while the public surface is open still writes no banner.
  const quota = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const original = Storage.prototype.setItem;

    Storage.prototype.setItem = function setItem(key: string, value: string) {
      if (key === "pg.game.v4") throw new Error("Quota exceeded");

      return original.call(this, key, value);
    };

    try {
      const result = store.dispatch({ type: "setNotes", payload: { notes: "quota" } });

      return { status: result.status, storageError: store.state.storageError };
    } finally {
      Storage.prototype.setItem = original;
    }
  });

  assert.equal(quota.status, "rejected", "the failed write is rejected");
  assert.ok(quota.storageError, "the store records the persistence error");
  banners = await bannerState();
  assert.equal(banners.storage?.hidden, true, "quota failure stays suppressed on /player");
  assert.equal(await page.locator("#storage-status").isVisible(), false);

  // The same failure is shown again on a host route, then clears on a good save.
  await route("/seat");
  await page.waitForSelector("[data-partitura-seat]");
  await page.waitForFunction(() => {
    const node = document.getElementById("storage-status");

    return Boolean(node && !node.hidden && (node.textContent ?? "").trim());
  });
  assert.equal(
    await page.evaluate(() => document.body.classList.contains("is-public")),
    false,
    "leaving the public route restores host chrome",
  );

  const recovered = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return store.dispatch({ type: "setNotes", payload: { notes: "recovered" } }).status;
  });

  assert.equal(recovered, "allowed");
  await page.waitForFunction(() => document.getElementById("storage-status")?.hidden === true);

  await route("/player");
  await page.waitForSelector("[data-partitura-handoff]");

  // A banner presented while the route is public remains hidden by the route rule.
  const suppressed = await page.evaluate(() => {
    const update = document.getElementById("update-banner")!;
    const language = document.getElementById("language-status")!;
    update.dataset.state = "available";
    update.hidden = false;
    language.hidden = false;

    return {
      updateDisplay: getComputedStyle(update).display,
      languageDisplay: getComputedStyle(language).display,
    };
  });

  assert.equal(suppressed.updateDisplay, "none", "update banner is hidden on the public route");
  assert.equal(suppressed.languageDisplay, "none", "language banner is hidden on the public route");
  await page.evaluate(() => {
    const update = document.getElementById("update-banner")!;
    const language = document.getElementById("language-status")!;
    update.dataset.state = "idle";
    update.hidden = true;
    language.hidden = true;
  });

  // The /player guard marks the tab and buffers Back; reload and a host URL
  // under the active guard both return to the public surface.
  const marker = await page.evaluate(() => sessionStorage.getItem("pg.handoff.active"));
  assert.equal(marker, "1", "the handoff writes only its tab guard");
  await page.goBack();
  await page.waitForTimeout(250);
  await settled();
  assert.equal(
    await page.locator("[data-partitura-handoff]").count(),
    1,
    "Back stays on the public handoff",
  );
  assert.equal(await page.locator("[data-console]").count(), 0);
  assert.equal(
    await page.evaluate(() => location.pathname.endsWith("/player")),
    true,
    "Back keeps the handoff URL",
  );

  await page.reload();
  await page.waitForSelector("[data-partitura-handoff]");
  assert.equal(await page.locator("[data-console]").count(), 0, "reload stays public");
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("pg.handoff.active")),
    "1",
    "reload restores the guard before rendering",
  );

  await page.goto(url);
  await page.waitForSelector("[data-partitura-handoff]");
  assert.equal(
    await page.evaluate(() => location.pathname.endsWith("/player")),
    true,
    "a host URL while guarded restores the public handoff",
  );
  assert.equal(await page.locator("[data-console]").count(), 0);

  await page.locator('[data-act="back"]').click();
  await page.locator('[data-act="back-confirm"]').click();
  await page.waitForFunction(() => document.body.dataset.route === "table");
  await settled();
  assert.equal(
    await page.evaluate(() => sessionStorage.getItem("pg.handoff.active")),
    null,
    "the confirmed return clears the guard",
  );

  await setFlag(false);
  await page.waitForSelector('body[data-route="home"]');

  // A corrupt save boots with a visible storage warning on the host, and the
  // public route suppresses that warning in a fresh document.
  const corruptContext = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await corruptContext.addInitScript(installTestEntry);
    await corruptContext.addInitScript(() => {
      localStorage.setItem("pg.ui.partitura", "1");
      localStorage.setItem("pg.game.v4", '{"v":4,"revision":9,"players":null}');
    });
    const tab = await corruptContext.newPage();
    await tab.goto(url);
    await tab.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
    assert.equal(
      await tab.locator("#storage-status").isVisible(),
      true,
      "the corrupt-save warning is visible on the host",
    );

    await tab.evaluate(() => {
      history.pushState(null, "", "/pocket/player");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await tab.waitForSelector("[data-partitura-handoff]");
    assert.equal(await tab.locator("#storage-status").isVisible(), false);
    assert.equal(await tab.evaluate(() => document.getElementById("storage-status")?.hidden), true);
    assert.equal(
      await tab.evaluate(() => document.getElementById("storage-status")?.textContent),
      "",
    );
    assert.equal(await tab.locator("[data-console]").count(), 0);
    assert.equal(await tab.locator("main").count(), 1);
    assert.equal(await tab.locator("h1").count(), 1);
  } finally {
    await corruptContext.close();
  }
}

async function assertPartituraDictionaryChrome(label: string) {
  assert.equal(await page.locator("main").count(), 1, `${label}: one main landmark`);
  assert.equal(await page.locator("h1").count(), 1, `${label}: one h1`);
  assert.equal(
    await page
      .locator('[data-ui="partitura"] [role="status"][aria-live="polite"][aria-atomic="true"]')
      .count(),
    1,
    `${label}: one polite live region`,
  );
  assert.equal(
    await page.locator(".pt-skip-link").getAttribute("href"),
    "#partitura-main",
    `${label}: skip link targets the main landmark`,
  );
  assert.equal(await page.locator("#partitura-main").count(), 1, `${label}: main target exists`);
}

// PR-5 (#1061): the Dictionary room serves the production reference, role
// sheet and help data on /reference, /sheet and /help without mutating the
// saved game, in all three catalogs and across the supported widths.
async function partituraDictionary() {
  const saved = await page.evaluate(() => ({
    lang: localStorage.getItem("pg.lang"),
    scenario: localStorage.getItem("pg.sheetScenario"),
    travellers: localStorage.getItem("pg.sheetTravellers"),
  }));

  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => localStorage.setItem("pg.ui.partitura", "1"));
  await page.goto(new URL("reference", url).href);
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
  await page.waitForSelector('body[data-route="reference"]');
  await page.waitForSelector("[data-reference-index]");

  const gameBefore = await page.evaluate(() => localStorage.getItem("pg.game.v4"));

  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement?.className),
    "pt-skip-link",
    "the Dictionary keeps the skip link as the first tab stop",
  );
  await assertPartituraDictionaryChrome("/reference");

  const selectLang = async (lang: "en" | "ru" | "az") => {
    if ((await page.evaluate(() => document.documentElement.lang)) !== lang) {
      await page.locator(".pt-lang").selectOption(lang);
      await page.waitForFunction((code) => document.documentElement.lang === code, lang);
    }

    setUiLang(lang);
    await settled();
  };

  await selectLang("en");
  assert.equal(
    await page.locator('[data-partitura-nav="dictionary"]:visible').getAttribute("aria-current"),
    "page",
    "the Dictionary nav marks its section",
  );
  assert.equal(
    await page.locator('[data-dict-tab="reference"]').getAttribute("aria-current"),
    "page",
    "the reference tab marks itself",
  );
  assert.equal(
    await page.locator("h1").innerText(),
    t("partitura.navDictionary"),
    "the dictionary room shows its title",
  );
  assert.ok(
    await page.locator(".pt-room-head .pt-eyebrow").innerText(),
    "the dictionary room shows an eyebrow",
  );
  assert.equal(
    await page.locator(".pt-dict-tabs [role='tab']").count(),
    3,
    "the reference room has role, order and help tabs",
  );
  assert.equal(
    await page.locator('[data-dict-tab="sheet"]').count(),
    1,
    "the production role sheet link stays available",
  );
  assert.equal(
    await page.locator("[data-reference-role]").count(),
    124,
    "the reference lists the full production catalog",
  );
  assert.equal(
    await page.locator("[data-reference-role] [class*='pt-support-']").count(),
    124,
    "every role card carries a support badge",
  );
  assert.equal(
    await page.locator("[data-reference-role] .pt-team-pill").count(),
    124,
    "every role card carries a team badge",
  );
  assert.ok(
    await page.locator('[data-reference-role="chef"] img').count(),
    "role cards render role art",
  );
  assert.match(
    await page.locator('[data-reference-role="chef"]').innerText(),
    /Chef/,
    "role cards show the localized name and English name",
  );
  assert.match(
    await page.locator("[data-reference-count]").innerText(),
    /124/,
    "the result count names the catalog total",
  );

  const search = page.getByRole("searchbox");
  await search.fill("Chef");
  await page.waitForFunction(() => document.querySelectorAll("[data-reference-role]").length === 1);
  assert.equal(
    await page.locator("[data-reference-role]").getAttribute("data-reference-role"),
    "chef",
    "search narrows the reference to the matching character",
  );

  await page.locator('[data-reference-role="chef"]').click();
  await page.waitForSelector('[data-reference-dialog="chef"]');
  await page.getByRole("heading", { name: "Chef", exact: true }).waitFor();
  const chefDialog = page.locator('[data-reference-dialog="chef"]');
  assert.ok(await chefDialog.locator("img").count(), "the role dialog shows role art");
  assert.equal(
    (await chefDialog.locator(".pt-role-detail-en").innerText()).trim(),
    "Chef",
    "the role dialog shows the English name",
  );
  assert.equal(await chefDialog.locator(".pt-team-pill").count(), 1);
  assert.equal(
    await chefDialog.locator("[data-reference-support]").getAttribute("data-reference-support"),
    "requires-storyteller-choice",
    "the role dialog shows the support badge",
  );
  assert.match(
    (await chefDialog.locator(".pt-panel-tag").last().innerText()).trim(),
    /Trouble Brewing/,
    "the role dialog shows the edition",
  );
  assert.match(
    (await chefDialog.locator(".pt-ref-ability").innerText()).trim(),
    /You start knowing how many pairs of evil players/,
    "the role dialog shows the production ability text",
  );
  await page.getByRole("button", { name: "Close" }).click();
  await page.waitForSelector('[data-reference-dialog="chef"]', { state: "detached" });
  assert.equal(
    await page.getByRole("searchbox").inputValue(),
    "Chef",
    "closing the role dialog keeps the reference search",
  );
  await settled();

  await page.locator('[data-ref-edition="bmr"]').click();
  await page.waitForSelector("[data-reference-empty]");
  assert.match(
    await page.locator("[data-reference-empty]").innerText(),
    /No matching characters/,
    "edition and search filters intersect with an empty state",
  );
  await page.locator("[data-reference-empty] button").click();
  await page.locator('[data-reference-role="chef"]').waitFor();
  assert.equal(
    await page.getByRole("searchbox").inputValue(),
    "",
    "resetting the filters restores the full list",
  );

  await page.locator('[data-ref-team="traveller"]').click();
  await page.waitForFunction(
    () => document.querySelectorAll("[data-reference-role]").length === 18,
  );
  assert.match(
    await page.locator("[data-reference-count]").innerText(),
    /18/,
    "the team filter narrows the result count",
  );
  await page.locator('[data-ref-team="all"]').click();
  await page.locator("[data-ref-support]").selectOption("manual");
  await page.waitForFunction(
    () =>
      document.querySelectorAll("[data-reference-role]").length > 0 &&
      [...document.querySelectorAll("[data-reference-role]")].every(
        (card) => card.getAttribute("data-reference-support") === "manual",
      ),
  );
  assert.match(
    await page.locator("[data-reference-count]").innerText(),
    /30/,
    "manual support covers travellers and non-engine Fabled roles",
  );
  await page.locator("[data-ref-support]").selectOption("all");

  await page.locator('[data-ref-edition="alvsal"]').click();
  await page.locator("[data-reference-summary]").waitFor();
  assert.match(
    await page.locator("[data-reference-summary]").innerText(),
    /AL VS AL 2\.3 · Ekin · 24 roles/,
    "the script filter names its script, author and roster",
  );
  await page.locator('[data-ref-edition="all"]').click();

  await page.locator('[data-dict-tab="order"]').click();
  await page.waitForSelector("[data-reference-order]");
  assert.match(new URL(page.url()).search, /tab=order/);
  assert.equal(
    await page.locator('[data-dict-tab="order"]').getAttribute("aria-current"),
    "page",
    "the night-order tab marks itself",
  );
  assert.equal(
    await page.locator("[data-reference-order] .pt-order-grid section").count(),
    2,
    "the order tab shows first-night and other-night panels",
  );
  assert.ok(
    (await page.locator("[data-reference-order] [data-order-role]").count()) > 10,
    "the night-order panels list the production order",
  );

  await page.locator('[data-dict-tab="help"]').click();
  await page.waitForSelector("[data-partitura-help]");
  await page.waitForSelector("[data-partitura-legend]");
  assert.equal(new URL(page.url()).pathname, "/pocket/help");
  assert.equal(
    await page.locator('[data-dict-tab="help"]').getAttribute("aria-current"),
    "page",
    "the help tab marks itself",
  );
  assert.equal(
    await page.locator("[data-partitura-legend] .pt-team-pill").count(),
    4,
    "the help legend names the four seat teams",
  );
  assert.equal(
    await page.locator("[data-partitura-legend] .pt-panel-tag").count(),
    3,
    "the help legend names dead, ghost vote and yes vote markers",
  );

  await page.locator('[data-dict-tab="reference"]').click();
  await page.waitForSelector("[data-reference-index]");

  for (const lang of ["en", "ru", "az"] as const) {
    await selectLang(lang);
    const title = t("partitura.navDictionary");

    await page.waitForFunction(
      (expected) => document.querySelector("h1")?.textContent?.trim() === expected,
      title,
    );
    assert.equal(
      await page.locator(".pt-dict-tabs").getAttribute("aria-label"),
      t("partitura.dictionaryNav"),
      `${lang}: the dictionary tabs are localized`,
    );
    assert.equal(
      (await page.locator("h1").textContent())?.trim(),
      title,
      `${lang}: the title is localized`,
    );
    assert.equal(
      (await page.locator('[data-dict-tab="order"]').innerText()).trim(),
      t("partitura.dictionaryOrder"),
      `${lang}: the night-order tab is localized`,
    );
  }

  await selectLang("en");
  await page.goto(new URL("reference/chef", url).href);
  await page.waitForSelector('[data-reference-detail="chef"]');
  await page.getByRole("heading", { name: "Chef", exact: true }).waitFor();
  await page.getByRole("heading", { name: "Ability" }).waitFor();
  await assertPartituraDictionaryChrome("/reference/chef");
  assert.match(
    await page.locator("[data-reference-detail]").innerText(),
    /You start knowing how many pairs of evil players/,
    "the character page shows the production reference data",
  );
  await page.locator(".pt-ref-top a.pt-back").click();
  await page.waitForSelector("[data-reference-index]");
  await selectLang("en");

  await page.locator('[data-dict-tab="sheet"]').click();
  await page.waitForSelector("[data-partitura-sheet]");
  await page.waitForSelector('body[data-route="sheet"]');
  await assertPartituraDictionaryChrome("/sheet");
  assert.equal(
    (await page.locator("h1").textContent())?.trim(),
    t("roleSheet"),
    "the production role sheet keeps its title",
  );

  await page.locator('[data-scenario="tb"]').click();
  await page.waitForFunction(() => document.querySelectorAll("[data-role-id]").length === 22);
  assert.equal(await page.locator('[data-scenario="tb"]').getAttribute("aria-pressed"), "true");
  assert.match(
    (await page.locator("[data-sheet-summary]").textContent()) ?? "",
    /Trouble Brewing · 22 roles/,
    "the sheet summary counts the scenario roles",
  );

  const composition = await page
    .locator("[data-sheet-composition] tbody tr")
    .evaluateAll((rows) =>
      Object.fromEntries(
        rows.map((row) => [
          row.dataset.team,
          [...row.querySelectorAll("td")].map((cell) => Number(cell.textContent)),
        ]),
      ),
    );

  assert.deepEqual(
    composition,
    {
      townsfolk: [3, 3, 5, 5, 5, 7, 7, 7, 9, 9, 9],
      outsider: [0, 1, 0, 1, 2, 0, 1, 2, 0, 1, 2],
      minion: [1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3],
      demon: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    },
    "the sheet shows the official 5 to 15 player composition",
  );
  assert.equal(
    await page.locator("[data-sheet-night-order] section").count(),
    2,
    "the sheet shows both night orders",
  );
  assert.ok(
    (await page.locator("[data-sheet-night-order] ol li").count()) > 10,
    "the night orders list the scenario roles",
  );

  await page.locator('[data-role-tips="chef"]').click();
  await page.waitForSelector('[data-tips-dialog="chef"]');
  assert.ok(
    (await page.locator('[data-tips-dialog="chef"] .pt-tips-main').innerText()).length > 0,
    "the tips dialog opens the production advice",
  );
  await page.keyboard.press("Escape");
  await page.waitForSelector('[data-tips-dialog="chef"]', { state: "detached" });

  await page.locator('[data-scenario="snv"]').click();
  await page.waitForFunction(() => document.querySelectorAll("[data-role-id]").length === 25);
  assert.equal(await page.locator('[data-role-id="clockmaker"]').count(), 1);
  assert.equal(await page.locator('[data-role-id="mayor"]').count(), 0);
  assert.match(
    (await page.locator("[data-sheet-summary]").textContent()) ?? "",
    /Sects and Violets · 25 roles/,
    "the scenario switch changes the roster and summary",
  );
  await page.locator('[data-scenario="tb"]').click();
  await page.waitForFunction(() => document.querySelectorAll("[data-role-id]").length === 22);

  await page.locator("[data-travellers]").click();
  await page.waitForSelector("[data-sheet-travellers]");
  assert.equal(await page.locator("[data-travellers]").getAttribute("aria-pressed"), "true");
  assert.equal(
    await page.locator("[data-sheet-travellers] [data-role-id]").count(),
    5,
    "the Travellers toggle adds the scenario Travellers separately",
  );
  await page.locator("[data-travellers]").click();
  await page.waitForSelector("[data-sheet-travellers]", { state: "detached" });

  for (const lang of ["ru", "az"] as const) {
    await selectLang(lang);
    const title = t("roleSheet");

    await page.waitForFunction(
      (expected) => document.querySelector("h1")?.textContent?.trim() === expected,
      title,
    );
    assert.ok(
      (await page.locator('[data-scenario="tb"]').innerText()).includes(t("sheetScenarioTb")),
      `${lang}: the scenario labels are localized`,
    );
  }

  await selectLang("en");

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await settled();
    await overflow();
  }

  await route("/help");
  await page.waitForSelector("[data-partitura-help]");
  await assertPartituraDictionaryChrome("/help");
  assert.equal(
    await page.locator('[data-dict-tab="help"]').getAttribute("aria-current"),
    "page",
    "the help tab marks itself",
  );

  for (const lang of ["en", "ru", "az"] as const) {
    await selectLang(lang);
    const title = t("partitura.navDictionary");

    await page.waitForFunction(
      (expected) => document.querySelector("h1")?.textContent?.trim() === expected,
      title,
    );
    assert.equal(
      await page.locator(".pt-help-role").count(),
      92,
      `${lang}: help lists all 92 implemented roles`,
    );
    assert.doesNotMatch(
      await page.locator("[data-partitura-help]").innerText(),
      /\bsystem\.[a-z]/i,
      `${lang}: help shows no raw system keys`,
    );
  }

  await selectLang("en");

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await settled();
    await overflow();
  }

  assert.equal(
    await page.evaluate(() => localStorage.getItem("pg.game.v4")),
    gameBefore,
    "the Dictionary views never mutate the saved game",
  );

  await page.evaluate((values) => {
    const restore = (key: string, value: string | null) => {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    };

    restore("pg.lang", values.lang);
    restore("pg.sheetScenario", values.scenario);
    restore("pg.sheetTravellers", values.travellers);
    localStorage.removeItem("pg.ui.partitura");
  }, saved);
  await page.goto(url);
  await page.waitForSelector("#screen > *");
  setUiLang("ru");
}

async function partituraNotesRoom() {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    localStorage.setItem("pg.ui.partitura", "1");
    localStorage.removeItem("pg.lang");
  });

  // Deep link boots straight into the notes room.
  await page.goto(new URL("notes", url).href);
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
  await page.waitForSelector("[data-partitura-notes]");
  await page.waitForSelector('body[data-route="notes"]');
  setUiLang("ru");

  assert.equal(await page.locator("main").count(), 1, "notes room has one main landmark");
  assert.equal(await page.locator("h1").count(), 1, "notes room has one h1");
  assert.equal(
    await page
      .locator('[data-ui="partitura"] [role="status"][aria-live="polite"][aria-atomic="true"]')
      .count(),
    1,
    "a single live region announces the active section",
  );
  assert.equal(
    await page.locator('[data-partitura-nav="notes"]:visible').getAttribute("aria-current"),
    "page",
    "the notes room highlights its own Суфлёр section",
  );
  assert.match(
    (await page.locator('[data-partitura-nav="notes"]:visible').getAttribute("href")) ?? "",
    /\/notes$/,
    "02 Суфлёр points at the notes room",
  );

  const notesTitle = await page.locator("h1").innerText();
  assert.equal(notesTitle, t("partitura.notesTitle"), "the notes room title is localized");
  assert.ok(
    await page.locator(".pt-room-head .pt-eyebrow").innerText(),
    "the notes room shows its eyebrow",
  );
  await page.waitForSelector("[data-notes-empty]");
  assert.equal(await page.locator("[data-note-card]").count(), 0, "a fresh game has no notes");

  // Empty state opens the add dialog; save commits through production setNotes.
  const before = await page.evaluate(
    async () => (await window.PG_MODULES()).store.state.journal.entries.length,
  );

  await page.locator("[data-notes-empty] button").click();
  const field = page.locator("[data-partitura-notes-input]");
  await field.waitFor();
  const first = "The Imp sits at seat 5.";
  await field.fill(first);
  await page.locator("[data-note-save]").click();
  await page.waitForSelector('[data-note-card="0"]');
  assert.match(
    await page.locator('[data-note-card="0"]').innerText(),
    /The Imp sits at seat 5\./,
    "the saved note renders as a card",
  );

  const after = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return {
      entries: store.state.journal.entries.length,
      notes: store.state.notes,
      saved: JSON.parse(localStorage.getItem("pg.game.v4")!).notes,
    };
  });

  assert.equal(after.notes, first, "the saved note lands in production state.notes");
  assert.equal(after.saved, first, "the production game save carries the note");
  assert.ok(after.entries - before <= 1, "one note save journals at most one setNotes command");

  // Add a second card and edit it in place.
  await page.locator("[data-partitura-notes-add]").click();
  await page.locator("[data-partitura-notes-input]").fill("Second observation");
  await page.locator("[data-note-save]").click();
  await page.waitForSelector('[data-note-card="1"]');
  assert.equal(await page.locator("[data-note-card]").count(), 2, "each paragraph is a card");

  await page.locator('[data-note-edit="1"]').click();
  await page.locator("[data-partitura-notes-input]").fill("Second observation, revised");
  await page.locator("[data-note-save]").click();
  await page.waitForFunction(
    () => document.querySelector('[data-note-card="1"]')?.textContent?.includes("revised") ?? false,
  );
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.notes),
    "The Imp sits at seat 5.\n\nSecond observation, revised",
    "editing one card rewrites only that paragraph of state.notes",
  );

  // Failed save keeps the draft; the backup export carries it and pagehide flushes it.
  await page.evaluate(() => {
    const original = Storage.prototype.setItem;
    // SAFETY: this test window owns the temporary restore hook and checks its shape via the optional call below.
    (window as typeof window & { __restoreSetItem?: () => void }).__restoreSetItem = () => {
      Storage.prototype.setItem = original;
    };

    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === "pg.game.v4") throw new Error("quota exceeded");

      return original.call(this, key, value);
    };
  });
  const pending = "The Imp sits at seat 5.\n\nDraft for the backup";
  await page.locator('[data-note-edit="1"]').click();
  await page.locator("[data-partitura-notes-input]").fill("Draft for the backup");
  await page.locator("[data-note-save]").click();
  await page.waitForFunction(
    () =>
      document
        .querySelector('[data-note-card="1"]')
        ?.textContent?.includes("Draft for the backup") ?? false,
  );
  await page.locator('[data-act="notes-export"]').click();
  await page.waitForSelector("[data-partitura-notes-backup]");
  const backup = JSON.parse(await page.locator("[data-partitura-notes-backup]").inputValue());
  assert.equal(backup.game.notes, pending, "the backup export carries the pending note");
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.getItem("pg.game.v4")!).notes),
    "The Imp sits at seat 5.\n\nSecond observation, revised",
    "a failed save leaves the production save untouched",
  );
  assert.equal(
    await page.evaluate(() =>
      Object.keys(localStorage).some((key) => key.startsWith("partitura.")),
    ),
    false,
    "the notes room writes no partitura.* storage",
  );
  assert.equal(
    await page.evaluate(() => localStorage.getItem("pg.intel.tb.v1")),
    null,
    "storyteller notes never touch the separate player notebook",
  );

  await page.evaluate(() => {
    // SAFETY: the same test window set this optional restore hook above before triggering pagehide.
    (window as typeof window & { __restoreSetItem?: () => void }).__restoreSetItem?.();
    window.dispatchEvent(new Event("pagehide"));
  });
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.getItem("pg.game.v4")!).notes),
    pending,
    "pagehide flushes the pending draft",
  );

  // Reload and bfcache restore both stay on /notes, never redirecting to /player.
  await page.reload();
  await page.waitForSelector("[data-partitura-notes]");
  await page.waitForSelector('body[data-route="notes"]');
  assert.equal(new URL(page.url()).pathname, "/pocket/notes");
  assert.equal(await page.locator("[data-note-card]").count(), 2, "reload restores both cards");
  assert.match(
    await page.locator('[data-note-card="1"]').innerText(),
    /Draft for the backup/,
    "the second note renders from the saved string",
  );

  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  );
  await settled();
  assert.equal(
    new URL(page.url()).pathname,
    "/pocket/notes",
    "a restored notes page never hands off to /player",
  );
  assert.equal(await page.evaluate(() => document.body.dataset.route), "notes");

  // /intel stays a separate private notebook with none of the host notes.
  await route("/intel");
  await page.waitForSelector("[data-intel-roster]");
  assert.equal(await page.locator("[data-partitura-notes]").count(), 0);
  assert.equal((await page.locator("body").innerText()).includes("Draft for the backup"), false);
  assert.equal(await page.evaluate(() => localStorage.getItem("pg.intel.tb.v1")), null);

  await route("/notes");
  await page.waitForSelector("[data-partitura-notes]");

  // Delete confirmation removes one paragraph and keeps the other.
  await page.locator('[data-note-delete="1"]').click();
  await page.locator('[data-note-delete-confirm="1"]').click();
  await page.waitForFunction(() => document.querySelectorAll("[data-note-card]").length === 1);
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.notes),
    "The Imp sits at seat 5.",
    "deleting a card removes only its paragraph",
  );

  // Reset: a new game clears production notes and the open room reflects it.
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    store.dispatch({ type: "newGame", payload: { count: 7 } });
  });
  await page.waitForSelector("[data-notes-empty]");
  assert.equal(await page.locator("[data-note-card]").count(), 0, "reset clears note cards");
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.getItem("pg.game.v4")!).notes),
    "",
  );

  // RU/EN/AZ label the room through the catalogs.
  for (const lang of ["en", "az", "ru"] as const) {
    await page.locator(".pt-lang").selectOption(lang);
    await page.waitForFunction((code) => document.documentElement.lang === code, lang);
    setUiLang(lang);
    const expected = t("partitura.notesTitle");
    await page.waitForFunction(
      (title) => document.querySelector("h1")?.textContent?.includes(title) ?? false,
      expected,
    );
  }

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await overflow();
  }

  // Flag off keeps the classic table route that hosts the notes field.
  await page.evaluate(() => localStorage.removeItem("pg.ui.partitura"));
  await page.goto(new URL("notes", url).href);
  await page.waitForSelector('[data-console="table"]');
  assert.equal(await page.locator('[data-ui="partitura"]').count(), 0, "flag off stays classic");
  assert.equal(await page.locator("main").count(), 1, "classic /notes fallback keeps one main");
}

async function partituraSecrets() {
  await page.setViewportSize({ width: 1280, height: 800 });
  setUiLang("ru");

  const setFlag = async (on: boolean) => {
    await page.evaluate((enabled) => {
      if (enabled) localStorage.setItem("pg.ui.partitura", "1");
      else localStorage.removeItem("pg.ui.partitura");
    }, on);
  };

  // 6-player setup bag: zero bluffs, engine setup status, Fabled support.
  const seeded = await page.evaluate(async () => {
    const { model, scripts, store } = await window.PG_MODULES();
    const game = model.createGame(6);

    game.script = scripts.troubleBrewingScript();
    game.scriptId = "tb";
    game.setup.count = 6;
    game.setup.roles = ["chef", "empath", "soldier", "saint", "poisoner", "imp"];
    game.setup.bluffs = [];

    return store.replaceState(game);
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await setFlag(true);
  await page.goto(new URL("secrets", url).href);
  await page.waitForSelector(
    '[data-ui="partitura"][data-partitura-shell] [data-partitura-secrets]',
  );
  await page.waitForSelector('body[data-route="secrets"]');

  assert.equal(await page.locator("main").count(), 1, "Partitura secrets has one main");
  assert.equal(await page.locator("h1").count(), 1, "Partitura secrets has one h1");
  assert.equal(
    await page.locator(".secrets").count(),
    0,
    "no classic secrets shell inside Partitura",
  );
  assert.equal(await page.locator("[data-partitura-setup]").count(), 0, "no setup shell fallback");
  assert.equal(await page.locator('[data-secrets-panel="hero"]').count(), 1, "secrets hero panel");
  assert.equal(
    await page.locator('[data-secrets-panel="secrets"]').count(),
    1,
    "secrets Storyteller panel",
  );
  assert.equal(
    (await page.locator("[data-secrets-host-tag]").innerText()).trim(),
    t("partitura.secretsHostOnly"),
    "host-only tag is localized",
  );
  assert.equal(await page.locator("[data-secrets-host-warning]").isVisible(), true);
  assert.ok(
    (await page.locator("[data-secrets-host-warning]").innerText()).includes(
      t("partitura.secretsHostWarningTitle"),
    ),
    "host-only warning explains who may see the panel",
  );
  assert.equal(await page.locator('[data-secret-block="bluffs"]').count(), 1);
  assert.equal(await page.locator('[data-secret-block="herring"]').count(), 1);
  assert.equal(await page.locator('[data-secret-block="drunk"]').count(), 1);
  assert.equal(await page.locator('[data-secret-block="first-night"]').count(), 1);
  assert.equal(await page.locator('[data-secret-block="fabled"]').count(), 1);
  assert.equal(
    await page.locator("[data-secrets-scenario-note]").isVisible(),
    true,
    "scenario note closes the panel",
  );
  assert.ok(
    (await page.locator("[data-secrets-scenario-note]").innerText()).includes("Trouble Brewing"),
    "scenario note names the script",
  );
  assert.ok(
    (await page.locator('[data-secrets-next="seat"]').getAttribute("href"))?.endsWith("/seat"),
    "secrets next-step link opens the seat/deal step",
  );
  assert.ok(
    (await page.locator('[data-secrets-back="bag"]').getAttribute("href"))?.endsWith("/bag"),
    "secrets back-step link returns to the playbill",
  );
  assert.equal(
    await page.locator("[data-drunk-mask]").isDisabled(),
    true,
    "the Drunk mask is disabled when the Drunk is not in the bag",
  );
  assert.ok(
    (await page.locator("[data-secrets-drunk-hint]").innerText()).length > 0,
    "the Drunk mask block always explains its state",
  );
  assert.equal(
    await page.locator("[data-secrets-first-night]").getAttribute("data-secrets-first-night"),
    "after-deal",
    "first-night obligations wait for the deal",
  );
  assert.equal(
    await page.locator('[data-secrets-status="setup-legal"]').count(),
    1,
    "the engine reports the legal setup",
  );
  assert.equal(
    await page.locator("[data-bluff-slot]").count(),
    0,
    "5-6 player games render no bluff slots",
  );
  assert.equal(await page.locator("[data-bluff-role]").count(), 0, "no bluff candidates at 6");
  assert.equal(
    await page
      .locator('[data-bluffs-count="demon"]')
      .innerText()
      .then((text) => text.trim()),
    "0/0",
    "the bluff counter reports zero at 6",
  );
  assert.ok(
    (await page.locator('[data-bluffs-none="demon"]').innerText()).length > 0,
    "the no-bluffs explanation is shown",
  );

  assert.equal(
    await page.locator('[data-fabled="sentinel"]').getAttribute("data-fabled-support"),
    "host-choice",
    "sentinel exposes its real setup support",
  );
  assert.equal(
    await page.locator('[data-fabled="revolutionary"]').getAttribute("data-fabled-support"),
    "host-choice",
    "revolutionary exposes its real setup support",
  );
  assert.ok(
    (await page.locator('[data-fabled-support="unsupported"]').count()) > 0,
    "catalog-only Fabled entries are marked as manual markers",
  );
  await page.locator('[data-fabled="sentinel"]').click();
  await settled();
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.fabled),
    ["sentinel"],
    "Fabled selection writes bagUpdate.fabled",
  );

  // Modifiers use production bagUpdate patches.
  const modifierSeed = await page.evaluate(async () => {
    const { scripts, store } = await window.PG_MODULES();

    return store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: scripts.badMoonRisingScript(),
          count: 8,
          resetRoster: true,
          roles: ["godfather"],
          bluffs: [],
        },
      },
    });
  });

  assert.equal(modifierSeed.status, "allowed", JSON.stringify(modifierSeed));
  await page.waitForSelector('[data-setup-modifier="godfather"]');
  await page.locator('[data-godfather="-1"]').click();
  await settled();
  assert.equal(
    await page.evaluate(
      async () => (await window.PG_MODULES()).store.state.setup.godfatherOutsider,
    ),
    -1,
    "the Godfather modifier writes bagUpdate",
  );

  // Bluff selects and Drunk mask write production bagUpdate patches without auto-filling.
  const drunkSeed = await page.evaluate(async () => {
    const { scripts, store } = await window.PG_MODULES();

    return store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: scripts.troubleBrewingScript(),
          count: 8,
          resetRoster: true,
          roles: ["chef", "empath", "monk", "soldier", "virgin", "drunk", "poisoner", "imp"],
          bluffs: [],
          drunkShownId: null,
        },
      },
    });
  });

  assert.equal(drunkSeed.status, "allowed", JSON.stringify(drunkSeed));
  assert.equal(
    await page.locator("[data-bluff-select]").count(),
    3,
    "seven-plus games render three selects",
  );
  assert.equal(await page.locator("[data-bluff-select]").nth(0).isDisabled(), false);
  assert.equal(
    await page.locator("[data-bluff-select]").nth(1).isDisabled(),
    true,
    "a later bluff slot waits for the previous one",
  );
  assert.equal(
    await page
      .locator('[data-bluffs-count="demon"]')
      .innerText()
      .then((text) => text.trim()),
    "0/3",
    "empty demon bluffs start at zero",
  );
  await page.locator('[data-bluff-select="0"]').selectOption("librarian");
  await settled();
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.bluffs),
    ["librarian"],
    "the first bluff select writes only the chosen role",
  );
  assert.equal(
    await page.locator('[data-bluff-select="1"]').isDisabled(),
    false,
    "the next bluff slot opens after the first choice",
  );
  await page.locator('[data-bluff-select="1"]').selectOption("investigator");
  await settled();
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.bluffs),
    ["librarian", "investigator"],
    "the second bluff select does not auto-fill the third",
  );
  await page.waitForSelector("[data-drunk-mask]:not([disabled])");
  assert.equal(
    await page.locator('[data-drunk-mask] option[value="washerwoman"]').count(),
    1,
    "the Drunk mask offers unused Townsfolk",
  );
  await page.locator("[data-drunk-mask]").selectOption("washerwoman");
  await settled();
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.drunkShownId),
    "washerwoman",
    "the Drunk mask writes bagUpdate.drunkShownId",
  );

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await overflow();
    assert.equal(await page.locator('[data-secrets-panel="hero"]').isVisible(), true);
    assert.equal(await page.locator('[data-secret-block="drunk"]').isVisible(), true);
  }

  // Dealt 8-player game: herring, real info roles and a Drunk-masked Investigator.
  const dealtSeed = await page.evaluate(async () => {
    const { model, scripts, engine, store } = await window.PG_MODULES();
    const game = model.createGame(8);

    game.script = scripts.troubleBrewingScript();
    game.scriptId = "tb";
    game.setup.count = 8;
    game.setup.roles = [
      "washerwoman",
      "librarian",
      "fortuneteller",
      "chef",
      "empath",
      "drunk",
      "poisoner",
      "imp",
    ];
    game.setup.bluffs = ["monk", "soldier", "virgin"];
    game.setup.drunkShownId = "investigator";

    const dealt = engine.dealGame(game, {
      assignment: {
        1: "washerwoman",
        2: "librarian",
        3: "fortuneteller",
        4: "chef",
        5: "empath",
        6: "drunk",
        7: "poisoner",
        8: "imp",
      },
    });

    if (!dealt.ok) return dealt;
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.phase = "seat";

    return store.replaceState(game);
  });

  assert.equal(dealtSeed.ok, true, JSON.stringify(dealtSeed));
  await settled();
  await page.waitForSelector('[data-obligation="herring"]');

  const obligationIds = await page
    .locator("[data-obligation]")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-obligation") || ""));

  assert.ok(obligationIds.includes("herring"), "the Fortune Teller creates the herring obligation");
  assert.ok(obligationIds.includes("washerwoman"), "the Washerwoman obligation is listed");
  assert.ok(obligationIds.includes("librarian"), "the Librarian obligation is listed");
  assert.ok(
    obligationIds.includes("investigator"),
    "the Drunk-masked Investigator obligation is listed",
  );
  assert.ok(
    (await page.locator('[data-obligation="investigator"]').innerText()).includes(t("ui.drunk")),
    "the masked obligation names the Drunk",
  );
  assert.match(
    await page.locator('[data-obligation="herring"]').innerText(),
    /○/,
    "an unanswered herring is not done",
  );

  assert.equal(
    await page.locator("[data-herring]").inputValue(),
    "",
    "the red herring starts empty rather than auto-filled",
  );
  assert.equal(
    await page.locator('[data-info-role="washerwoman"]').inputValue(),
    "",
    "first-night info roles start empty",
  );
  assert.equal(
    await page.locator('[data-player="pair-a-washerwoman"]').inputValue(),
    "",
    "first-night player pairs start empty",
  );

  await page.locator("[data-herring]").selectOption("4");
  await settled();
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.herringId),
    "4",
    "the red herring writes setHerring",
  );
  assert.match(await page.locator('[data-obligation="herring"]').innerText(), /✓/);

  await page.locator('[data-info-role="washerwoman"]').selectOption("chef");
  await settled();
  await page.locator('[data-player="pair-a-washerwoman"]').selectOption("4");
  await page.locator('[data-player="pair-b-washerwoman"]').selectOption("5");
  await settled();
  assert.match(await page.locator('[data-obligation="washerwoman"]').innerText(), /✓/);

  assert.equal(
    await page.locator('[data-info-zero="librarian"]').count(),
    0,
    "the Librarian zero is not offered while the Drunk is an Outsider in play",
  );
  await page.locator('[data-info-role="librarian"]').selectOption("drunk");
  await settled();
  await page.locator('[data-player="pair-a-librarian"]').selectOption("6");
  await page.locator('[data-player="pair-b-librarian"]').selectOption("5");
  await settled();
  assert.match(await page.locator('[data-obligation="librarian"]').innerText(), /✓/);

  await page.locator('[data-info-role="investigator"]').selectOption("poisoner");
  await settled();
  await page.locator('[data-player="pair-a-investigator"]').selectOption("7");
  await page.locator('[data-player="pair-b-investigator"]').selectOption("4");
  await settled();
  assert.equal(
    await page.evaluate(
      async () => (await window.PG_MODULES()).store.state.setup.info.investigator?.forDrunk,
    ),
    true,
    "the Drunk-masked info record carries forDrunk",
  );
  assert.match(await page.locator('[data-obligation="investigator"]').innerText(), /✓/);

  await page.waitForSelector('[data-secrets-status="ok"]');
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.phase),
    "seat",
    "editing setup secrets keeps the seat phase",
  );
  assert.equal(
    await page.locator("[data-partitura-start]").isDisabled(),
    false,
    "the engine-ready setup enables the first-night start",
  );

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await overflow();
    assert.equal(await page.locator('[data-obligation="herring"]').isVisible(), true);
    assert.equal(await page.locator("[data-secrets-host-warning]").isVisible(), true);
  }

  for (const lang of ["en", "az", "ru"] as const) {
    await page.locator(".pt-lang").selectOption(lang);
    await page.waitForFunction((code) => document.documentElement.lang === code, lang);
    setUiLang(lang);
    const expected = t("partitura.secretsTitle");

    await page.waitForFunction(
      (title) =>
        document.querySelector("[data-partitura-secrets] h1")?.textContent?.includes(title) ??
        false,
      expected,
    );
    const text = (await page.locator("[data-partitura-secrets]").textContent()) ?? "";

    assert.ok(text.includes(expected), `${lang}: the secrets title is localized`);
    assert.ok(
      text.includes(t("partitura.secretsHostOnly")),
      `${lang}: the host-only tag is localized`,
    );
    assert.doesNotMatch(
      text,
      /\b(partitura|secrets|setup|error)\.[A-Za-z]/,
      `${lang}: no raw keys`,
    );
  }

  // Public screens never receive the host secrets step DOM or its hidden data,
  // and stay overflow-free at every supported width.
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/player");
  await page.waitForSelector("[data-partitura-handoff]");

  assert.equal(await page.locator("[data-partitura-secrets]").count(), 0, "no host secrets step");
  assert.equal(
    await page.locator("[data-secret-block]").count(),
    0,
    "no secret blocks in public DOM",
  );
  assert.equal(await page.locator("[data-obligation]").count(), 0, "no obligations in public DOM");
  assert.equal(await page.locator("[data-herring]").count(), 0, "no red herring control publicly");
  assert.equal(await page.locator("[data-secrets-host-warning]").count(), 0);
  assert.equal(await page.locator("[data-partitura-start]").count(), 0, "no host start control");

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await overflow();
  }

  await route("/secrets");
  await page.waitForSelector("[data-partitura-secrets]");
  await page.setViewportSize({ width: 1280, height: 800 });
  setUiLang("ru");

  // Reset through the production bagUpdate roster reset keeps the bag and script.
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("[data-partitura-back-setup]").click();
  await page.waitForFunction(() => document.body.dataset.route === "bag");
  await settled();
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.phase),
    "setup",
    "back to setup resets the deal",
  );
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.roles.slice()),
    ["washerwoman", "librarian", "fortuneteller", "chef", "empath", "drunk", "poisoner", "imp"],
    "back to setup keeps the bag",
  );

  await setFlag(false);
  await page.goto(new URL("secrets", url).href);
  await page.waitForSelector(".secrets");
  assert.equal(await page.locator('[data-ui="partitura"]').count(), 0, "flag off keeps classic");
  assert.equal(await page.locator("main").count(), 1, "classic secrets keeps one main");
}

async function partituraSeat() {
  await page.setViewportSize({ width: 1280, height: 800 });
  setUiLang("ru");

  const setFlag = async (on: boolean) => {
    await page.evaluate((enabled) => {
      if (enabled) localStorage.setItem("pg.ui.partitura", "1");
      else localStorage.removeItem("pg.ui.partitura");
    }, on);
  };

  const seedSetup = (roles: string[]) =>
    page.evaluate(async (roles) => {
      const { model, scripts, store } = await window.PG_MODULES();
      const game = model.createGame(6);

      game.script = scripts.troubleBrewingScript();
      game.scriptId = "tb";
      game.setup.count = 6;
      game.setup.roles = roles;
      game.setup.bluffs = [];

      return store.replaceState(game);
    }, roles);

  // An illegal bag disables the deal from the engine's setupErrors.
  const illegal = await seedSetup(["chef", "empath"]);
  assert.equal(illegal.ok, true, JSON.stringify(illegal));
  await setFlag(true);
  await page.goto(new URL("seat", url).href);
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell] [data-partitura-seat]');
  await page.locator(".pt-lang").selectOption("ru");
  await page.waitForFunction(() => document.documentElement.lang === "ru");
  await page.waitForSelector('[data-seat-flow-status="setup-errors"]');
  assert.equal(
    await page.locator('[data-partitura-deal=""]').isDisabled(),
    true,
    "an illegal bag cannot be dealt",
  );
  assert.ok(
    (await page.locator("[data-setup-error]").count()) > 0,
    "the engine setup error is visible",
  );

  const legal = await seedSetup(["chef", "fortuneteller", "soldier", "saint", "poisoner", "imp"]);
  assert.equal(legal.ok, true, JSON.stringify(legal));
  await settled();
  await page.waitForSelector('[data-seat-flow-status="setup-legal"]');
  const seatBox = await page.locator("[data-partitura-seat]").boundingBox();
  assert.ok(
    seatBox && seatBox.width >= 600,
    "Partitura seat room keeps its full layout width: " + JSON.stringify(seatBox),
  );
  assert.equal(await page.locator("main").count(), 1, "Partitura seat has one main");
  assert.equal(await page.locator("h1").count(), 1, "Partitura seat has one h1");
  assert.equal(await page.locator('[data-console="seat"]').count(), 0, "no classic seat shell");
  assert.equal(await page.locator('[data-seat-panel="hero"]').count(), 1, "seat hero panel");
  assert.equal(await page.locator('[data-seat-panel="seats"]').count(), 1, "seat order panel");
  assert.equal(await page.locator('[data-seat-panel="flow"]').count(), 1, "deal/start panel");
  assert.equal(await page.locator("[data-seat-ring]").count(), 1, "circular seat ring exists");
  assert.equal(
    await page.locator("[data-seat-ring-seat]").count(),
    6,
    "ring has one seat per player",
  );
  assert.equal(
    await page.locator("[data-seat-row]").count(),
    6,
    "list alternative has one row per player",
  );
  assert.equal(
    await page.locator("[data-seat-list] input").count(),
    0,
    "the seat step never edits pre-deal names",
  );
  assert.equal(
    await page.locator("[data-seat-list] select").count(),
    0,
    "the seat step never edits pre-deal roles",
  );
  assert.equal(
    await page.locator('[data-seat-move="-1"]').first().isDisabled(),
    true,
    "the first seat cannot move up",
  );
  assert.ok((await page.locator("[data-seat-ring-hint]").innerText()).length > 0);
  assert.ok(
    (await page.locator('[data-seat-back="bag"]').getAttribute("href"))?.endsWith("/bag"),
    "seat step links back to the playbill",
  );
  assert.ok(
    (await page.locator('[data-seat-next="secrets"]').getAttribute("href"))?.endsWith("/secrets"),
    "seat step links to the secrets step",
  );

  const ringBox = await page.locator("[data-seat-ring]").boundingBox();
  const ringSeats = page.locator("[data-seat-ring-seat]");
  const firstSeatBox = await ringSeats.nth(0).boundingBox();
  const fourthSeatBox = await ringSeats.nth(3).boundingBox();

  assert.ok(ringBox && firstSeatBox && fourthSeatBox, "ring and seats have boxes");
  assert.ok(
    firstSeatBox.x > ringBox.x && firstSeatBox.x < ringBox.x + ringBox.width,
    "the first seat sits inside the ring horizontally",
  );
  assert.ok(
    firstSeatBox.y >= ringBox.y && firstSeatBox.y < ringBox.y + ringBox.height / 2,
    "seat 1 sits at the top of the circle",
  );
  assert.ok(
    fourthSeatBox.y > ringBox.y + ringBox.height / 2,
    "the opposite seat sits at the bottom of the circle",
  );

  const publishedOrder = await page.evaluate(async () =>
    (await window.PG_MODULES()).store.state.order.slice(),
  );

  await ringSeats.nth(0).focus();
  assert.equal(
    await ringSeats.nth(0).getAttribute("data-seat-active"),
    "true",
    "the focused seat is highlighted as active on the ring",
  );
  await ringSeats.nth(0).click();
  assert.equal(await ringSeats.nth(0).getAttribute("data-seat-selected"), "true");
  assert.equal(await ringSeats.nth(0).getAttribute("data-seat-moving"), "true");
  assert.equal(await ringSeats.nth(0).getAttribute("aria-pressed"), "true");
  await ringSeats.nth(1).click();
  await settled();
  assert.ok(
    (await page.locator('[data-seat-ring-seat][data-seat-changed="true"]').count()) >= 2,
    "swapped seats are highlighted around the ring",
  );
  assert.ok(
    (await page.locator('[data-seat-ring-seat][data-seat-moving="true"]').count()) >= 1,
    "the moved seat stays highlighted around the ring",
  );
  assert.equal(
    await page.locator('[data-seat-row][data-seat-changed="true"]').count(),
    2,
    "the list rows mirror the order change",
  );
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.order.slice()),
    publishedOrder,
    "a draft ring swap does not publish before Use this order",
  );

  await page.locator('[data-seat-ring-seat="2"]').focus();
  await page.keyboard.press("ArrowRight");
  await settled();
  assert.ok(
    (await page.locator('[data-seat-ring-seat][data-seat-changed="true"]').count()) >= 2,
    "arrow keys move a ring seat to its neighbour",
  );
  await page.locator('[data-seat-move="1"][data-seat-move-index="0"]').click();
  await settled();
  assert.ok(
    (await page.locator('[data-seat-row][data-seat-changed="true"]').count()) >= 2,
    "the list move button changes the seat order",
  );

  for (let undo = 0; undo < 3; undo += 1) {
    const button = page.locator('[data-setup-act="seat-undo"]');

    if (await button.isDisabled()) break;
    await button.click();
    await settled();
  }

  assert.equal(
    await page.locator('[data-seat-ring-seat][data-seat-changed="true"]').count(),
    0,
    "undo clears the order-change highlight",
  );
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.order.slice()),
    publishedOrder,
    "undo leaves the published order unchanged",
  );

  for (const lang of ["en", "az", "ru"] as const) {
    await page.locator(".pt-lang").selectOption(lang);
    await page.waitForFunction((code) => document.documentElement.lang === code, lang);
    setUiLang(lang);
    const expected = t("partitura.seatTitle");

    await page.waitForFunction(
      (title) =>
        document.querySelector("[data-partitura-seat] h1")?.textContent?.includes(title) ?? false,
      expected,
    );
    const text = (await page.locator("[data-partitura-seat]").textContent()) ?? "";

    assert.ok(text.includes(expected), `${lang}: the seat title is localized`);
    assert.doesNotMatch(text, /\b(partitura|seats|setup)\.?[A-Za-z]/, `${lang}: no raw keys`);
  }

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await overflow();
    assert.equal(await page.locator('[data-seat-panel="hero"]').isVisible(), true);
    assert.equal(await page.locator("[data-seat-ring]").isVisible(), true);
    assert.equal(await page.locator("[data-seat-ring-seat]").count(), 6);
  }

  // The engine gates the deal; dealGame opens the public Names route flag-on.
  assert.equal(await page.locator('[data-partitura-deal=""]').isDisabled(), false);
  await page.locator('[data-partitura-deal=""]').click();
  await page.waitForFunction(() => document.body.dataset.route === "player");
  await page.waitForSelector("[data-partitura-handoff]");
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.phase),
    "deal",
    "dealGame moves the game to the deal phase",
  );
  assert.equal(await page.locator("[data-partitura-shell]").count(), 0, "Names has no host shell");

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await overflow();
    assert.equal(
      await page.locator("[data-partitura-seat]").count(),
      0,
      "public Names has no seat step DOM",
    );
    assert.equal(await page.locator("[data-seat-ring]").count(), 0, "no host seat ring publicly");
    assert.equal(
      await page.locator("[data-seat-next-nav]").count(),
      0,
      "no host step navigation publicly",
    );
    assert.equal(await page.locator("[data-partitura-secrets]").count(), 0);
    assert.equal(await page.locator("[data-secret-block]").count(), 0);
  }

  await page.setViewportSize({ width: 1280, height: 800 });

  for (let seat = 0; seat < 6; seat += 1) {
    await page.locator(`[data-seat="${seat}"]`).click();
    await page.waitForSelector('main.handoff[data-stage="cover"]');
    await page.locator('[data-act="handoff-reveal"]').click();
    await page.waitForSelector('main.handoff[data-stage="revealed"]');
    await page.locator("#player-name").fill("Seat " + (seat + 1));
    await page.locator(".player-save").click();
    await page.waitForSelector('main.handoff[data-stage="picker"]');
    await settled();
  }

  await page.waitForSelector('[data-act="to-seat"]');
  await page.locator('[data-act="to-seat"]').click();
  await page.waitForFunction(() => document.body.dataset.route === "seat");
  await page.waitForSelector("[data-partitura-seat]");
  assert.equal(
    await page.evaluate(async () =>
      Object.values((await window.PG_MODULES()).store.state.players).every(
        (player) => player.claimed,
      ),
    ),
    true,
    "Names claims every seat through claimSeat",
  );
  assert.equal(await page.locator('[data-seat-flow-status="names-done"]').count(), 1);
  assert.equal(
    await page.locator('[data-partitura-start=""]').isDisabled(),
    true,
    "the deal phase needs the seat order saved before night",
  );

  await page.locator('[data-setup-act="seat-use"]').click();
  await settled();
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.phase),
    "seat",
    "Use this order moves the deal to the seat phase",
  );
  await page.waitForSelector('[data-seat-phase="seat"]');

  // The Fortune Teller's herring is still missing: engine secretsErrors gates start.
  await page.waitForSelector('[data-seat-flow-status="problems"]');
  assert.equal(
    await page.locator('[data-partitura-start=""]').isDisabled(),
    true,
    "missing secrets disable the first-night start",
  );
  await page.waitForSelector("[data-partitura-secrets-link]");
  await page.locator("[data-partitura-secrets-link]").click();
  await page.waitForFunction(() => document.body.dataset.route === "secrets");
  await page.waitForSelector('[data-obligation="herring"]');

  const herringSeat = await page
    .locator('[data-herring] option:not([value=""])')
    .first()
    .getAttribute("value");

  assert.ok(herringSeat, "the red herring select lists at least one good seat");
  await page.locator("[data-herring]").selectOption(herringSeat);
  await settled();
  await route("/seat");
  await page.waitForSelector('[data-seat-flow-status="names-done"]');
  await page.waitForFunction(
    () => {
      const button = document.querySelector<HTMLButtonElement>('[data-partitura-start=""]');

      return button !== null && !button.disabled;
    },
    undefined,
    { timeout: 3000 },
  );
  await page.locator('[data-partitura-start=""]').click();
  await page.waitForFunction(() => document.body.dataset.route === "table");
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.phase),
    "night",
    "startNight opens the first night from the seat flow",
  );

  // During play the seat circle is locked and offers no reorder or start control.
  await route("/seat");
  await page.waitForSelector("[data-seat-locked]");
  assert.equal(await page.locator('[data-setup-act="seat-use"]').count(), 0);
  assert.equal(await page.locator("[data-partitura-start]").count(), 0);
  assert.ok(
    ((await page.locator('[data-partitura-nav="stage"]:visible').textContent()) ?? "").includes(
      t("partitura.navStage"),
    ),
    "01 navigation switches to Сцена during an active game",
  );
  assert.match(
    (await page.locator('[data-partitura-nav="stage"]:visible').getAttribute("href")) ?? "",
    /\/table$/,
    "01 Сцена points at the table route once the game is live",
  );
  assert.equal(
    await page.locator("[data-seat-ring]").count(),
    0,
    "locked seat step hides the ring",
  );
  assert.equal(await page.locator("[data-seat-row]").count(), 0, "locked seat step hides the rows");

  // Reset flows: bagUpdate keeps the bag; newGame starts a fresh game.
  const dealt = await page.evaluate(async () => {
    const { model, scripts, engine, store } = await window.PG_MODULES();
    const game = model.createGame(6);

    game.script = scripts.troubleBrewingScript();
    game.scriptId = "tb";
    game.setup.count = 6;
    game.setup.roles = ["chef", "empath", "soldier", "saint", "poisoner", "imp"];
    game.setup.bluffs = [];

    const result = engine.dealGame(game, {
      assignment: {
        1: "chef",
        2: "empath",
        3: "soldier",
        4: "saint",
        5: "poisoner",
        6: "imp",
      },
    });

    if (!result.ok) return result;
    game.phase = "seat";

    return store.replaceState(game);
  });

  assert.equal(dealt.ok, true, JSON.stringify(dealt));
  await route("/seat");
  await page.waitForSelector('[data-seat-phase="seat"]');
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("[data-partitura-back-setup]").click();
  await page.waitForFunction(() => document.body.dataset.route === "bag");
  await settled();
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.phase),
    "setup",
    "back to setup resets the deal through bagUpdate",
  );
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.roles.length),
    6,
    "back to setup keeps the bag",
  );

  const freshDeal = await page.evaluate(async () => {
    const { model, scripts, engine, store } = await window.PG_MODULES();
    const game = model.createGame(6);

    game.script = scripts.troubleBrewingScript();
    game.scriptId = "tb";
    game.setup.count = 6;
    game.setup.roles = ["chef", "empath", "soldier", "saint", "poisoner", "imp"];
    game.setup.bluffs = [];

    const result = engine.dealGame(game, {
      assignment: {
        1: "chef",
        2: "empath",
        3: "soldier",
        4: "saint",
        5: "poisoner",
        6: "imp",
      },
    });

    if (!result.ok) return result;
    game.phase = "seat";

    return store.replaceState(game);
  });

  assert.equal(freshDeal.ok, true, JSON.stringify(freshDeal));
  await route("/seat");
  await page.waitForSelector('[data-seat-phase="seat"]');
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator("[data-partitura-new-game]").click();
  await page.waitForFunction(() => document.body.dataset.route === "bag");
  await settled();
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.phase),
    "setup",
    "newGame returns to setup",
  );
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.count),
    8,
    "newGame starts the fresh 8-player game",
  );
  assert.equal(
    await page.evaluate(
      async () => Object.keys((await window.PG_MODULES()).store.state.players).length,
    ),
    8,
    "newGame creates the fresh roster",
  );

  // Flag off keeps the classic seat screen.
  await setFlag(false);
  await page.goto(new URL("seat", url).href);
  await page.waitForSelector('[data-console="seat"]');
  assert.equal(await page.locator('[data-ui="partitura"]').count(), 0, "flag off stays classic");
  assert.equal(await page.locator(".seat-ring").count(), 1, "classic seat ring renders");
}

async function partituraDebugMenu() {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => {
    localStorage.setItem("pg.ui.partitura", "1");
    localStorage.removeItem("pg.debug.menu");
    localStorage.removeItem("pg.partitura.theme");
  });
  await page.goto(url);
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
  await page.waitForSelector('[data-act="home-start"]');

  assert.equal(
    await page.locator("[data-partitura-debug-open]").count(),
    0,
    "the debug menu is hidden by default",
  );

  await page.keyboard.press("Control+Shift+D");
  await page.waitForSelector("[data-partitura-debug-open]");
  assert.equal(await page.evaluate(() => localStorage.getItem("pg.debug.menu")), "1");
  await page.keyboard.press("Control+Shift+D");
  await page.waitForSelector("[data-partitura-debug-open]", { state: "detached" });
  assert.equal(await page.evaluate(() => localStorage.getItem("pg.debug.menu")), null);

  await page.goto(url + "?debug=1");
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
  await page.waitForSelector("[data-partitura-debug-open]");
  assert.equal(await page.evaluate(() => localStorage.getItem("pg.debug.menu")), "1");

  await page.locator("[data-partitura-debug-open]").click();
  await page.waitForSelector("[data-partitura-debug-dialog]");

  for (const lang of ["en", "az", "ru"] as const) {
    await page.locator(".pt-lang").selectOption(lang);
    await page.waitForFunction((code) => document.documentElement.lang === code, lang);
    setUiLang(lang);
    const dialogText = await page.locator("[data-partitura-debug-dialog]").innerText();
    const themeText = await page.locator("[data-partitura-theme-select]").innerText();

    assert.ok(
      dialogText.includes(t("partitura.debugTitle")),
      `${lang}: the debug dialog title is localized`,
    );
    assert.ok(
      themeText.includes(t("partitura.themeDark")),
      `${lang}: the theme options are localized`,
    );
    assert.doesNotMatch(dialogText, /\b(partitura|debug)\.[A-Za-z]/, `${lang}: no raw debug keys`);
    assert.doesNotMatch(themeText, /\b(partitura|theme)\.[A-Za-z]/, `${lang}: no raw theme keys`);
  }

  const read = () =>
    page.evaluate(async () => {
      const { store } = await window.PG_MODULES();
      const s = store.state;

      return {
        phase: s.phase,
        scriptId: s.scriptId,
        nightNumber: s.night.number,
        currentIndex: s.night.currentIndex,
        queue: s.night.queue.map((step) => ({
          key: step.key,
          done: Boolean(step.done),
          skipped: Boolean(step.skipped),
        })),
        dayNumber: s.day.number,
        dayOpen: s.day.open,
        dayEnded: s.day.ended,
        nominations: s.day.nominations.map((nomination) => ({
          id: nomination.id,
          nominatorId: nomination.nominatorId,
          nomineeId: nomination.nomineeId,
          count: nomination.count,
          threshold: nomination.threshold,
        })),
        voteCounts: s.day.voteCounts ?? {},
        execution: s.day.execution?.playerId ?? null,
        order: s.order.slice(),
        players: Object.fromEntries(
          Object.entries(s.players).map(([id, player]) => [
            id,
            {
              name: player.name,
              seat: player.seat,
              roleId: player.roleId,
              alive: player.alive,
              claimed: player.claimed,
              team: player.team,
              shownRoleId: player.shownRoleId,
              registeredDead: Boolean(player.registeredDead),
              voteToken: player.voteToken,
              reminders: player.reminders.slice(),
            },
          ]),
        ),
        bluffs: s.setup.bluffs.slice(),
        herringId: s.setup.herringId,
        drunkShownId: s.setup.drunkShownId,
        fabled: (s.setup.fabled ?? []).slice(),
        info: s.setup.info,
        effects: s.effects.map((effect) => ({
          kind: effect.kind,
          targetId: effect.targetId,
          active: effect.active,
        })),
        winner: s.winner ? { team: s.winner.team, reason: s.winner.reason } : null,
        reviewOpen: s.reviewOpen,
        notes: s.notes,
        journal: s.journal.entries.length,
      };
    });

  // Scenario and phase controls dispatch debugState through the store.
  assert.equal((await read()).scriptId, "tb");
  await page.locator("[data-debug-script]").selectOption("bmr");
  await page.locator("[data-debug-script-apply]").click();
  await settled();
  assert.equal((await read()).scriptId, "bmr", "scenario control writes the production store");
  await page.locator("[data-debug-script]").selectOption("tb");
  await page.locator("[data-debug-script-apply]").click();
  await settled();
  assert.equal((await read()).scriptId, "tb");

  await page.locator("[data-debug-phase]").selectOption("day");
  await page.locator("[data-debug-phase-apply]").click();
  await settled();
  assert.equal((await read()).phase, "day", "phase control reaches the production store");

  await page.locator("[data-debug-undo]").click();
  await settled();
  assert.equal((await read()).phase, "setup", "undo restores the pre-debug phase");
  await page.locator("[data-debug-redo]").click();
  await settled();
  assert.equal((await read()).phase, "day", "redo reapplies the debug command");
  await page.locator("[data-debug-undo]").click();
  await settled();
  assert.equal((await read()).phase, "setup");

  await page.locator("[data-debug-close]").click();
  await page.waitForSelector("[data-partitura-debug-dialog]", { state: "detached" });

  await seed(7, "night");
  await page.locator("[data-partitura-debug-open]").click();
  await page.waitForSelector("[data-partitura-debug-dialog]");

  const nightState = await read();

  assert.ok(nightState.queue.length > 0, "the seeded night has a queue");
  await page.locator('[data-debug-step-jump="1"]').click();
  await settled();
  assert.equal((await read()).currentIndex, 1, "jump sets the current night step");
  await page.locator('[data-debug-step-resolve="1"]').click();
  await settled();
  {
    const step = (await read()).queue[1];

    assert.equal(step?.done, true);
    assert.equal(step?.skipped, false);
  }

  await page.locator('[data-debug-step-skip="1"]').click();
  await settled();
  {
    const step = (await read()).queue[1];

    assert.equal(step?.done, true);
    assert.equal(step?.skipped, true, "skip marks the step skipped");
  }

  await page.locator("[data-debug-night-number]").fill("2");
  await page.locator("[data-debug-night-number-apply]").click();
  await settled();
  assert.equal((await read()).nightNumber, 2, "night number control writes state");

  await page.locator("[data-debug-phase]").selectOption("day");
  await page.locator("[data-debug-phase-apply]").click();
  await settled();
  assert.equal((await read()).phase, "day");

  await page.locator("[data-debug-day-number]").fill("3");
  await page.locator("[data-debug-day-number-apply]").click();
  await settled();
  assert.equal((await read()).dayNumber, 3);

  await page.locator("[data-debug-day-open]").check();
  await page.locator("[data-debug-day-stage-apply]").click();
  await settled();
  {
    const day = await read();

    assert.equal(day.dayOpen, true);
    assert.equal(day.dayEnded, false);
  }

  await page.locator("[data-debug-nom-add]").click();
  await settled();
  {
    const nominations = (await read()).nominations;

    assert.equal(nominations.length, 1, "nomination control adds a record");
    assert.ok(nominations[0]);
    await page.locator("[data-debug-nom-count]").fill("2");
    await page.locator("[data-debug-nom-threshold]").fill("3");
    await page.locator("[data-debug-nom-edit-apply]").click();
    await settled();
    const edited = (await read()).nominations[0];

    assert.equal(edited?.count, 2);
    assert.equal(edited?.threshold, 3);
  }

  await page.locator("[data-debug-vote-player]").selectOption("2");
  await page.locator("[data-debug-vote-count]").fill("3");
  await page.locator("[data-debug-vote-apply]").click();
  await settled();
  assert.equal((await read()).voteCounts["2"], 3, "vote count control writes the day ledger");

  await page.locator("[data-debug-execute-player]").selectOption("3");
  await page.locator("[data-debug-execute]").click();
  await settled();
  {
    const executed = await read();

    assert.equal(executed.execution, "3", "execution control uses the production command");
    assert.equal(executed.players["3"]?.alive, false);
  }

  // Player editor: name, seat, role, alignment, masks, ghost vote, reminders and effects.
  await page.locator("[data-debug-player-select]").selectOption("2");
  await page.locator("[data-debug-player-name]").fill("Debug Player");
  await page.locator("[data-debug-player-seat]").fill("4");
  await page.locator("[data-debug-player-role]").selectOption("monk");
  await page.locator("[data-debug-player-shown]").selectOption("saint");
  await page.locator("[data-debug-player-team]").selectOption("evil");
  await page.locator("[data-debug-player-reminders]").fill("debug mark, watched");
  await page.locator("[data-debug-player-alive]").click();
  await page.locator("[data-debug-player-claimed]").check();
  await page.locator("[data-debug-player-registered-dead]").check();
  await page.locator("[data-debug-player-vote-token]").click();
  await page.locator('[data-debug-player-effect="poison"]').check();
  await page.locator('[data-debug-player-effect="drunk"]').check();
  await page.locator('[data-debug-player-effect="protected"]').check();
  await page.locator("[data-debug-player-apply]").click();
  await settled();
  {
    const playerState = await read();
    const player = playerState.players["2"];

    assert.equal(player?.name, "Debug Player");
    assert.equal(player?.seat, 4);
    assert.equal(playerState.order[3], "2");
    assert.equal(player?.roleId, "monk");
    assert.equal(player?.shownRoleId, "saint");
    assert.equal(player?.team, "evil");
    assert.equal(player?.alive, false);
    assert.equal(player?.claimed, true);
    assert.equal(player?.registeredDead, true);
    assert.equal(player?.voteToken, false);
    assert.deepEqual(player?.reminders, ["debug mark", "watched"]);

    for (const kind of ["poison", "drunk", "protected"]) {
      assert.ok(
        playerState.effects.some(
          (effect) => effect.targetId === "2" && effect.kind === kind && effect.active !== false,
        ),
        `${kind} effect is present in state`,
      );
    }
  }

  // Setup secrets: bluffs, red herring, drunk mask, first-night info and Fabled.
  await page.locator('[data-debug-bluff="washerwoman"]').click();
  await page.locator('[data-debug-bluff="soldier"]').check();
  await page.locator("[data-debug-bluffs-apply]").click();
  await settled();
  {
    const bluffs = (await read()).bluffs;

    assert.ok(bluffs.includes("soldier"));
    assert.equal(bluffs.includes("washerwoman"), false);
  }

  await page.locator("[data-debug-herring]").selectOption("1");
  await page.locator("[data-debug-herring-apply]").click();
  await settled();
  assert.equal((await read()).herringId, "1");

  await page.locator("[data-debug-drunk-mask]").selectOption("chef");
  await page.locator("[data-debug-drunk-mask-apply]").click();
  await settled();
  assert.equal((await read()).drunkShownId, "chef");

  await page.locator('[data-debug-fabled="sentinel"]').check();
  await page.locator("[data-debug-fabled-apply]").click();
  await settled();
  assert.ok((await read()).fabled.includes("sentinel"));

  await page.locator('[data-debug-info-role="washerwoman"]').selectOption("chef");
  await page.locator('[data-debug-info-pair0="washerwoman"]').selectOption("1");
  await page.locator('[data-debug-info-pair1="washerwoman"]').selectOption("2");
  await page.locator('[data-debug-info-apply="washerwoman"]').click();
  await settled();
  assert.deepEqual((await read()).info.washerwoman, { roleId: "chef", pair: ["1", "2"] });

  // Winner and review controls.
  await page.locator("[data-debug-winner-team]").selectOption("evil");
  await page.locator("[data-debug-winner-reason]").fill("Debug win");
  await page.locator("[data-debug-winner-apply]").click();
  await settled();
  {
    const outcome = await read();

    assert.equal(outcome.phase, "over");
    assert.deepEqual(outcome.winner, { team: "evil", reason: "Debug win" });
  }

  await page.locator("[data-debug-review]").check();
  await settled();
  assert.equal((await read()).reviewOpen, true);
  await page.locator("[data-debug-winner-team]").selectOption("");
  await page.locator("[data-debug-winner-apply]").click();
  await settled();
  assert.equal((await read()).winner, null);

  // Local timer is a control only; it never changes the game snapshot.
  await page.locator("[data-debug-timer-seconds]").fill("5");
  await page.locator("[data-debug-timer-start]").click();
  await page.waitForFunction(
    () => (document.querySelector("[data-debug-timer]")?.textContent ?? "").trim() !== "—",
  );
  await page.locator("[data-debug-timer-pause]").click();
  await page.locator("[data-debug-timer-reset]").click();
  assert.equal(
    (await page.locator("[data-debug-timer]").innerText()).trim(),
    "—",
    "timer reset clears the display",
  );

  // Validated JSON snapshot edit and invalid snapshot rejection.
  const snapshot = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    // SAFETY: JSON round-trip of the store's own GameState fixture; only existing fields are edited.
    const next = JSON.parse(JSON.stringify(store.state)) as GameState;

    Reflect.deleteProperty(next, "journal");
    next.applied = {};
    next.players["1"].name = "Snapshot Name";

    return JSON.stringify(next, null, 2);
  });

  await page.locator("[data-debug-snapshot-text]").fill(snapshot);
  await page.locator("[data-debug-snapshot-apply]").click();
  await settled();
  assert.equal((await read()).players["1"]?.name, "Snapshot Name");

  await page.locator("[data-debug-snapshot-text]").fill("{");
  await page.locator("[data-debug-snapshot-apply]").click();
  await page.waitForSelector("[data-debug-error]");
  assert.equal((await read()).players["1"]?.name, "Snapshot Name", "invalid JSON changes nothing");
  await page.locator("[data-debug-snapshot-refresh]").click();

  // Export, reset and import round-trip through the production commands.
  await page.locator("[data-debug-reset-count]").fill("5");
  await page.locator("[data-debug-reset]").click();
  await settled();
  assert.equal((await read()).order.length, 5, "reset starts a new game");
  assert.equal((await read()).phase, "setup");

  const importSnapshot = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    // SAFETY: JSON round-trip of the store's own GameState fixture; only existing fields are edited.
    const next = JSON.parse(JSON.stringify(store.state)) as GameState;

    Reflect.deleteProperty(next, "journal");
    next.applied = {};
    next.players["1"].name = "Imported Name";

    return JSON.stringify(next, null, 2);
  });

  await page.locator("[data-debug-snapshot-text]").fill(importSnapshot);
  await page.locator("[data-debug-snapshot-apply]").click();
  await settled();
  assert.equal((await read()).players["1"]?.name, "Imported Name");

  await page.locator("[data-debug-export]").click();
  await settled();
  const exported = await page.locator("[data-debug-export-text]").inputValue();

  assert.match(exported, /"format": "pocket-grimoire"/);
  assert.ok(exported.includes("Imported Name"), "the export includes the edited snapshot");

  await page.locator("[data-debug-reset]").click();
  await settled();
  assert.equal((await read()).players["1"]?.name, "", "reset clears the edited state");

  await page.locator("[data-debug-import-text]").fill(exported);
  await page.locator("[data-debug-import]").click();
  await settled();
  assert.equal((await read()).players["1"]?.name, "Imported Name", "import restores the export");
  assert.equal((await read()).order.length, 5);

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await settled();
    await overflow();
    assert.equal(
      await page
        .locator("[data-partitura-debug-dialog]")
        .evaluate((node) => node.scrollWidth > node.clientWidth + 1),
      false,
      `${width}px: the debug dialog has no horizontal overflow`,
    );
  }

  await page.screenshot({ path: join(screenshots, "partitura-debug-390.png") });

  await page.locator("[data-debug-close]").click();
  await page.waitForSelector("[data-partitura-debug-dialog]", { state: "detached" });
  await seed(7, "deal");
  await route("/player");
  await page.waitForSelector("[data-ui='partitura'][data-partitura-handoff]");
  assert.equal(await page.locator("[data-partitura-debug]").count(), 0, "no debug DOM on /player");
  assert.equal(await page.locator("[data-partitura-debug-open]").count(), 0);
  assert.equal(await page.locator("[data-partitura-shell]").count(), 0);
  assert.equal(
    (await page.locator("body").innerText()).includes("Отладка ведущего"),
    false,
    "the debug copy never reaches the public handoff",
  );
  assert.equal(await page.evaluate(() => localStorage.getItem("pg.debug.menu")), "1");

  await route("/notes");
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell] [data-partitura-notes]');
  await page.waitForSelector("[data-partitura-debug-open]");
  assert.equal(
    await page.locator("[data-partitura-debug-open]").count(),
    1,
    "the host debug trigger returns on host routes",
  );

  await page.locator("[data-partitura-debug-open]").click();
  await page.locator("[data-debug-disable]").click();
  await page.waitForSelector("[data-partitura-debug-dialog]", { state: "detached" });
  await page.waitForSelector("[data-partitura-debug-open]", { state: "detached" });
  assert.equal(await page.evaluate(() => localStorage.getItem("pg.debug.menu")), null);
}

async function partituraTheme() {
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.emulateMedia({ colorScheme: "light" });
  await page.evaluate(() => {
    localStorage.setItem("pg.ui.partitura", "1");
    localStorage.removeItem("pg.partitura.theme");
    localStorage.removeItem("pg.debug.menu");
  });
  await page.goto(url);
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
  await page.waitForSelector("[data-partitura-theme-select]");

  const readTheme = () =>
    page.evaluate(() => {
      const root = document.querySelector('[data-ui="partitura"]');
      const primary = document.querySelector('[data-act="home-start"]');
      const style = root ? getComputedStyle(root) : null;
      const primaryStyle = primary ? getComputedStyle(primary) : null;

      return {
        attribute: document.documentElement.dataset.ptTheme ?? "",
        stored: localStorage.getItem("pg.partitura.theme"),
        game: localStorage.getItem("pg.game.v4"),
        select:
          document.querySelector<HTMLSelectElement>("[data-partitura-theme-select]")?.value ?? "",
        scheme: style?.colorScheme ?? "",
        background: style?.backgroundColor ?? "",
        accent: style?.getPropertyValue("--pt-accent").trim() ?? "",
        primaryBackground: primaryStyle?.backgroundColor ?? "",
        primaryColor: primaryStyle?.color ?? "",
      };
    });

  const initial = await readTheme();

  assert.equal(initial.attribute, "light", "system light is the default");
  assert.equal(initial.select, "system");
  assert.equal(initial.accent, "#1f5fc4", "the Partitura primary token is blue");
  assert.equal(initial.primaryBackground, "rgb(31, 95, 196)", "primary buttons use the blue token");
  assert.equal(initial.primaryColor, "rgb(255, 255, 255)");
  assert.equal(initial.scheme, "light");

  await page.locator("[data-partitura-theme-select]").selectOption("dark");
  await page.waitForFunction(() => document.documentElement.dataset.ptTheme === "dark");
  await page.waitForTimeout(250);
  const dark = await readTheme();

  assert.equal(dark.stored, "dark", "theme preference is stored separately from the game");
  assert.equal(dark.game, initial.game, "changing the theme never writes the game save");
  assert.equal(dark.scheme, "dark");
  assert.equal(dark.background, "rgb(16, 22, 19)");
  assert.equal(dark.accent, "#4d8df7");
  assert.equal(dark.primaryBackground, "rgb(77, 141, 247)");
  assert.equal(dark.primaryColor, "rgb(6, 20, 46)");

  await page.reload();
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
  await page.waitForSelector("[data-partitura-theme-select]");
  await page.waitForSelector('[data-act="home-start"]');
  await settled();
  const persisted = await readTheme();

  assert.equal(persisted.attribute, "dark", "the no-flash bootstrap restores dark before paint");
  assert.equal(persisted.select, "dark");
  assert.equal(persisted.background, "rgb(16, 22, 19)");
  assert.equal(persisted.primaryBackground, "rgb(77, 141, 247)");

  await page.emulateMedia({ colorScheme: "dark" });
  await page.locator("[data-partitura-theme-select]").selectOption("system");
  await page.waitForFunction(() => document.documentElement.dataset.ptTheme === "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(() => document.documentElement.dataset.ptTheme === "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.locator("[data-partitura-theme-select]").selectOption("light");
  await page.waitForFunction(() => document.documentElement.dataset.ptTheme === "light");
  assert.equal((await readTheme()).background, "rgb(234, 236, 229)");

  await page.locator("[data-partitura-theme-select]").selectOption("dark");
  await page.waitForFunction(() => document.documentElement.dataset.ptTheme === "dark");

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await settled();
    await overflow();
  }

  await page.screenshot({ path: join(screenshots, "partitura-theme-dark-390.png") });

  await page.evaluate(() => localStorage.setItem("pg.debug.menu", "1"));
  await seed(7, "deal");
  await route("/player");
  await page.waitForSelector('[data-ui="partitura"][data-partitura-handoff]');

  const handoff = await page.evaluate(() => ({
    background: getComputedStyle(document.querySelector(".pt-public")!).backgroundColor,
    debug: document.querySelectorAll("[data-partitura-debug]").length,
    themeSelect: document.querySelectorAll("[data-partitura-theme-select]").length,
    shell: document.querySelectorAll("[data-partitura-shell]").length,
  }));

  assert.equal(handoff.background, "rgb(16, 22, 19)", "the handoff uses the dark token set");
  assert.equal(handoff.debug, 0, "the debug menu never renders on the public handoff");
  assert.equal(handoff.themeSelect, 0, "the public handoff has no host theme control");
  assert.equal(handoff.shell, 0);
}

export const browserCases: BrowserCase[] = [
  { name: "load and identity", run: legacyLoadAndIdentity, focused: false },
  { name: "fallback matrix", run: legacyFallbackMatrix, focused: false },
  { name: "demo isolation", run: legacyDemoIsolation, focused: false },
  { name: "table surface", run: legacyTableSurface, focused: false },
  { name: "script switching", run: legacyScriptSwitching, focused: false },
  { name: "bag", run: legacyBag, focused: false },
  { name: "manual play", run: legacyManualPlay, focused: false },
  { name: "role steps", run: legacyRoleSteps, focused: false },
  { name: "console dialogs", run: legacyConsoleDialogs, focused: false },
  { name: "privacy and seat", run: legacyPrivacyAndSeat, focused: false },
  { name: "routes and sheet", run: legacyRoutesAndSheet, focused: false },
  { name: "offline and update", run: legacyOfflineAndUpdate, focused: false },
  { name: "offline-role-art", run: offlineRoleArt, focused: true },
  { name: "phone acceptance", run: legacyPhoneAcceptance, focused: false },
  { name: "partitura-home", run: partituraHomeShell, focused: true },
  { name: "partitura-setup", run: partituraSetup, focused: true },
  { name: "partitura-secrets", run: partituraSecrets, focused: true },
  { name: "partitura-seat", run: partituraSeat, focused: true },
  { name: "partitura-dictionary", run: partituraDictionary, focused: true },
  { name: "partitura-notes-room", run: partituraNotesRoom, focused: true },
  { name: "partitura-player-handoff", run: partituraPublicHandoff, focused: true },
  { name: "partitura-public-privacy", run: partituraPublicPrivacy, focused: true },
  { name: "partitura-debug-menu", run: partituraDebugMenu, focused: true },
  { name: "partitura-theme", run: partituraTheme, focused: true },
  { name: "sheet-tips-target", run: sheetTipsTarget, focused: true },
  { name: "reference-reading", run: referenceReading, focused: true },
  { name: "private-draft-hygiene", run: privateDraftAndRouteHygiene, focused: true },
  { name: "az-reference-tips", run: azReferenceAndTips, focused: true },
  { name: "demo-languages", run: demoLanguages, focused: true },
  { name: "language-retry", run: languageRetry, focused: true },
  { name: "script-refusal-language", run: scriptRefusalLanguage, focused: true },
  { name: "first-bag-race", run: firstBagRace, focused: true },
  { name: "bag-edit-races", run: bagEditRaces, focused: true },
  { name: "saved-custom-bag", run: savedCustomBagRestoresPool, focused: true },
  { name: "mixed-script", run: mixedScriptDiagnostics, focused: true },
  { name: "sandbox-script", run: sandboxScriptFromPaste, focused: true },
  { name: "verified-jinx", run: verifiedJinxDiagnostics, focused: true },
  { name: "mobile-bag-order", run: mobileBagOrder, focused: true },
  { name: "active-game-redeal", run: activeGameRedeal, focused: true },
  { name: "dense-table-labels", run: denseTableLabels, focused: true },
  { name: "random-swap", run: randomTabSwap, focused: true },
  { name: "no-beta-labels", run: officialScriptsAreNotBeta, focused: true },
  { name: "community-scenarios-setup", run: communityScenariosSetup, focused: true },
  { name: "community-scenarios-sheet", run: communityScenariosSheet, focused: true },
  { name: "revolutionary-day-choices", run: revolutionaryDayChoices, focused: true },
  { name: "fisherman-oral-advice", run: fishermanOralAdvice, focused: true },
  { name: "revolutionary-registration", run: revolutionaryRegistration, focused: true },
  { name: "alvsal-setup", run: alVsAlScenarioPersists, focused: true },
  { name: "alvsal-surfaces-bag", run: alVsAlSurfacesBag, focused: true },
  { name: "alvsal-surfaces-home", run: alVsAlSurfacesHome, focused: true },
  { name: "alvsal-surfaces-help", run: alVsAlSurfacesHelp, focused: true },
  { name: "alhadikhia-choices", run: alHadikhiaChoices, focused: true },
  { name: "harpy-madness", run: harpyMadness, focused: true },
  { name: "alsaahir-guess", run: alsaahirGuess, focused: true },
  { name: "marionette-setup", run: marionetteSetup, focused: true },
  { name: "marionette-first-night", run: marionetteFirstNight, focused: true },
  { name: "role-corrections", run: currentScriptRoleCorrections, focused: true },
  { name: "duplicate-save-recovery", run: duplicateSaveRecovery, focused: true },
  { name: "incompatible-draft-startup", run: incompatibleDraftStartup, focused: true },
  { name: "malformed-nomination-import", run: malformedNominationImport, focused: true },
  { name: "madness-execution", run: madnessExecutionFromTable, focused: true },
  { name: "abnormal-ledger", run: abnormalLedgerNeedsAWake, focused: true },
  { name: "sweetheart-day", run: sweetheartChoiceAtExecution, focused: true },
  { name: "player-voting", run: playerBubbleVoting, focused: true },
  { name: "player-card", run: playerCardHasNoCountdown, focused: true },
  { name: "seat-lock", run: seatOrderIsFixedAfterStart, focused: true },
  { name: "minion-intro", run: minionIntroHighlight, focused: true },
  { name: "drunk-slayer", run: drunkSlayerFromTable, focused: true },
  { name: "queue-panel", run: queuePanelReachable, focused: true },
  { name: "notes-debounce", run: notesDebounce, focused: true },
  { name: "secrets-checks", run: secretsChecks, focused: true },
  { name: "corrections", run: correctionSurface, focused: true },
  {
    name: "sober-information-after-correction",
    run: soberInformationAfterCorrection,
    focused: true,
  },
  { name: "pacifist-survival", run: pacifistSurvivalControl, focused: true },
  { name: "day-reset", run: dayChangeClearsExecutionDrafts, focused: true },
  { name: "lunatic-setup", run: lunaticSetupControls, focused: true },
  { name: "verification-contracts", run: verificationContracts, focused: true },
  { name: "setup-zero", run: setupZeroIsTheLibrariansAlone, focused: true },
  { name: "tb-wake-registration", run: tbWakeRegistration, focused: true },
  { name: "washerwoman", run: washerwomanFalseInformationCard, focused: true },
  { name: "demon-wake", run: newDemonWakesOnce, focused: true },
  { name: "pukka-goon", run: pukkaChoosesGoonWhileSelfPoisoned, focused: true },
  { name: "goon-alignment", run: goonAlignmentReveal, focused: true },
  { name: "mayor-redirect", run: mayorRedirectIsAsked, focused: true },
  { name: "heir-question", run: heirQuestionLeadsTheNight, focused: true },
  { name: "heir-sheet", run: heirQuestionLeadsAnOpenSheet, focused: true },
  { name: "chef-label", run: chefRegistrationIsLabelled, focused: true },
  { name: "created-demon-source", run: createdDemonSource, focused: true },
  { name: "pithag-deaths", run: pithagArbitraryDeathReachable, focused: true },
  { name: "pithag-alignment", run: pithagAlignmentPrivate, focused: true },
  { name: "tinker-first-night", run: tinkerFirstNightDeathReachable, focused: true },
  { name: "journal-pairs", run: journalInformationPairsInspectable, focused: true },
  { name: "dreamer-pair", run: dreamerInformationPairThroughTable, focused: true },
  { name: "evil-twin-introduction", run: evilTwinIntroductionThroughTable, focused: true },
  { name: "tinker-night", run: tinkerNightDeathNeedsTheAbility, focused: true },
  { name: "night-resurrection", run: nightResurrectionNeedsTheAbility, focused: true },
  { name: "notes-4000", run: notesInputStaysCompact, focused: true },
  { name: "moonchild-day", run: moonchildAnnouncementDay, focused: true },
  { name: "klutz-day", run: klutzDayChoice, focused: true },
  { name: "step-action", run: stepActionOpensReadyStep, focused: true },
  { name: "mandatory-skip", run: mandatoryStepHasNoSkip, focused: true },
  { name: "step-role-ability", run: stepRoleAbility, focused: true },
  { name: "execute-stale", run: executionConfirmRejectsStaleSelection, focused: true },
  { name: "table-handoff-replacement", run: tableHandoffReplacement, focused: true },
  { name: "reveal-placards", run: privateRevealPlacards, focused: true },
  { name: "step-reveal", run: stepRevealThroughTable, focused: true },
  { name: "token-reveal", run: tokenRevealThroughTable, focused: true },
  { name: "godfather-card", run: godfatherCardThroughTable, focused: true },
  { name: "evil-twin-card", run: evilTwinCardsThroughTable, focused: true },
  { name: "lunatic-card", run: lunaticCardThroughTable, focused: true },
  { name: "storefront-welcome", run: storefrontWelcomeAt390, focused: true },
  { name: "heir-reload", run: heirChoiceSurvivesReload, focused: true },
  { name: "vortox-label", run: vortoxFalseInformationLabel, focused: true },
  { name: "artist-vortox", run: artistVortoxWarning, focused: true },
  { name: "savant-visits", run: savantVisitsFromTable, focused: true },
  { name: "juggler-guesses", run: jugglerGuessesFromTable, focused: true },
  { name: "ability-lifecycle", run: abilityLifecycle, focused: true },
  { name: "sv-demon-prefill", run: svDemonOutcomePrefill, focused: true },
  { name: "cerenovus-privacy", run: cerenovusMadnessStaysPrivate, focused: true },
  { name: "adjudication-persistence", run: adjudicationPersistence, focused: true },
  { name: "game-end-chronicle", run: gameEndChronicle, focused: true },
  { name: "bluffs-card", run: bluffsCard, focused: true },
  { name: "spy-grimoire", run: spyGrimoireOverlay, focused: true },
  { name: "barber-prompt", run: barberPromptRevealsToTheActingDemon, focused: true },
  { name: "intel-notebook", run: checkIntelNotebook, focused: true },
  { name: "import-dialog-rejection", run: importDialogRejection, focused: true },
  { name: "corrupt-save-recovery", run: corruptSaveAndLegacyFallback, focused: true },
  { name: "bfcache-private-handoff", run: bfcachePrivateHandoffMasks, focused: true },
  { name: "reduced-motion", run: reducedMotionHome, focused: true },
  { name: "alvsal-360-locales", run: alVsAl360Locales, focused: true },
  { name: "catfishing-playthrough", run: catfishingPlaythrough, focused: true },
  { name: "chatastrophe-lunatic-phrase-only", run: chatastropheLunaticPhraseOnly, focused: true },
  {
    name: "chatastrophe-lunatic-after-yagga-phrase",
    run: chatastropheLunaticAfterYaggaPhrase,
    focused: true,
  },
  { name: "catfishing-borrowed-death-privacy", run: catfishingBorrowedDeathPrivacy, focused: true },
  {
    name: "catfishing-borrowed-sweetheart-host-only",
    run: catfishingBorrowedSweetheartHostOnly,
    focused: true,
  },
  { name: "acquired-widow-playthrough", run: acquiredWidowPlaythrough, focused: true },
  { name: "bmr-first-death-playthrough", run: bmrFirstDeathPlaythrough, focused: true },
  { name: "shabaloth-grandmother-prewake", run: shabalothGrandmotherPrewake, focused: true },
  { name: "impaired-lunatic-playthrough", run: impairedLunaticPlaythrough, focused: true },
  { name: "compact-storyteller-dock", run: compactStorytellerDock, focused: true },
  { name: "navigation-architecture", run: navigationArchitecture, focused: true },
  { name: "player-back-guard", run: playerBackStaysOnHandoff, focused: true },
  { name: "table-private-back-guard", run: tablePrivateBackGuard, focused: true },
  { name: "traveller-exile-once SYS-EXILE-01", run: travellerExileOnce, focused: true },
  { name: "partitura-table-night", run: partituraTableNight, focused: true },
  { name: "partitura-table-day", run: partituraTableDay, focused: true },
  { name: "partitura-table-over", run: partituraTableOver, focused: true },
  { name: "partitura-table-utilities", run: partituraTableUtilities, focused: true },
  { name: "partitura-table-handoff", run: partituraTableHandoff, focused: true },
  { name: "partitura-table-privacy", run: partituraTablePrivacy, focused: true },
  { name: "partitura-table-export-import", run: partituraTableExportImport, focused: true },
  { name: "partitura-table-timer-guided", run: partituraTableTimerGuided, focused: true },
  { name: "partitura-table-bmr", run: partituraTableBmr, focused: true },
  { name: "partitura-rollout-readiness", run: partituraRolloutReadiness, focused: true },
];

const browserCaseByName = new Map<string, BrowserCase>();

for (const entry of browserCases) {
  if (browserCaseByName.has(entry.name)) throw new Error("Duplicate browser check: " + entry.name);
  browserCaseByName.set(entry.name, entry);
}

const executed = new Set<string>();

async function runCase(name: string): Promise<void> {
  const entry = browserCaseByName.get(name);

  if (!entry) throw new Error("Unknown browser check: " + name);

  if (executed.has(name)) throw new Error("Browser check ran twice: " + name);
  await timed(name, entry.run);
  executed.add(name);
}

async function runFull(): Promise<void> {
  for (const entry of browserCases) if (!executed.has(entry.name)) await runCase(entry.name);
  assert.equal(
    executed.size,
    browserCases.length,
    `the full run executed ${executed.size} of ${browserCases.length} browser checks`,
  );
}

async function main(): Promise<void> {
  // SAFETY: the module resolves to an installed Playwright ESM entry exporting the declared API.
  const { chromium } = (await import(
    process.env.PLAYWRIGHT_MODULE ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href : "playwright"
  )) as Playwright;

  const focusedName = process.env.PG_BROWSER_CHECK;
  const focused = focusedName ? browserCaseByName.get(focusedName) : undefined;

  if (focusedName && !focused) throw new Error("Unknown browser check: " + focusedName);

  if (focused && !focused.focused) {
    throw new Error("Browser check is full-run only: " + focusedName);
  }

  // Build and serve a private artifact. A shared dist/ is rewritten by every
  // build, so a concurrent build can swap assets under a running check.
  const artifacts = process.env.PG_SKIP_BUILD
    ? null
    : await mkdtemp(join(tmpdir(), "pg-browsercheck-"));

  if (artifacts) {
    process.on("exit", () => {
      try {
        rmSync(artifacts, { recursive: true, force: true });
      } catch {
        /* the OS temp directory is cleaned eventually */
      }
    });
  }

  dist = artifacts ? join(artifacts, "dist") : join(root, "dist");
  distRoot = artifacts ? join(artifacts, "dist-root") : join(root, "dist-root");

  // The harness drives the built artifact, not the source tree. Build once with
  // the subpath base (and again at the root base for the fallback matrix), then
  // generate the fallback document and the worker from each build.
  if (!process.env.PG_SKIP_BUILD) {
    const build = (base: string, outDir?: string) =>
      run(
        process.execPath,
        [
          join(root, "node_modules/vite/bin/vite.js"),
          "build",
          "--mode",
          "test",
          ...(outDir ? ["--outDir", outDir] : []),
        ],
        { cwd: root, env: { ...process.env, BASE_PATH: base } },
      );

    const post = (base: string, target: string) =>
      Promise.all([
        run(process.execPath, [join(root, "scripts/build-fallback.ts"), "--root", target], {
          cwd: root,
          env: { ...process.env, BASE_PATH: base },
        }),
        run(
          process.execPath,
          [
            join(root, "scripts/build-offline.ts"),
            "--root",
            target,
            "--out",
            join(target, "sw.js"),
          ],
          { cwd: root, env: { ...process.env, BASE_PATH: base } },
        ),
      ]);

    await build(BASE, dist);
    await post(BASE, dist);

    if (!focusedName) {
      await build("/", distRoot);
      await post("/", distRoot);
    }
  }

  if (focusedName) {
    console.log(`Focused check: ${focusedName}; project-base artifact only.`);
  }

  // A mutable release lets the update-flow check deploy a second worker version.
  async function before(request: IncomingMessage, response: ServerResponse, pathname: string) {
    if (!pathname.startsWith(BASE)) return false;
    const relative = pathname.slice(BASE.length);

    if (relative === "sw.js" && releaseOverride !== null) {
      response.writeHead(200, {
        "content-type": "text/javascript",
        "cache-control": "no-store",
      });
      response.end(releaseOverride);

      return true;
    }

    return false;
  }

  const server = createDistServer({ root: dist, prefix: BASE, before });
  await new Promise<void>((done) =>
    server.listen(0, "127.0.0.1", () => {
      done();
    }),
  );
  // SAFETY: the server is bound to a TCP port, so address() returns an AddressInfo.
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}${BASE}`;
  browser = await chromium.launch({ headless: true });
  context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(installTestEntry);
  page = await context.newPage();
  context.on("page", (tab) => tab.on("pageerror", (error) => errors.push(error.message)));
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  page.on("response", (response) => {
    if (response.status() >= 400) failed.push(`${response.status()} ${response.url()}`);
  });
  await mkdir(screenshots, { recursive: true });

  try {
    if (focused) {
      await page.goto(url);
      await route("/table");
      await runCase(focused.name);
      assert.deepEqual(errors, [], `console: ${errors.join(" | ")}; failed: ${failed.join(" | ")}`);
      console.log("Browser check passed: " + focused.name);
    } else {
      await runFull();
      assert.deepEqual(errors, [], `console: ${errors.join(" | ")}; failed: ${failed.join(" | ")}`);
      console.log(`Browser checks passed: ${browserCases.length} cases.`);
      console.log("Screenshots: " + screenshots);
    }
  } finally {
    await browser.close();
    await new Promise((done) => server.close(done));
  }
}

const stepRole = () =>
  page.evaluate(async () => {
    const { currentStep } = (await window.PG_MODULES()).engine;
    const { state } = (await window.PG_MODULES()).store;
    const step = currentStep(state);

    return step && (step.roleId || step.system);
  });

async function settled(target: Page = page) {
  await target.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      }),
  );
}

/** One icon of the web app manifest the identity check reads. */
interface ManifestIcon {
  sizes?: string;
  src: string;
  type?: string;
}

/** The web app manifest fields the identity check reads. */
interface ManifestBody {
  icons?: ManifestIcon[];
  name?: string;
  short_name?: string;
}

async function route(path: string) {
  // Mirror real navigation: stay inside the app's project subpath so that a
  // reload still resolves to a served document.
  await page.evaluate((href) => {
    history.pushState(null, "", href);
    dispatchEvent(new PopStateEvent("popstate"));
  }, "/pocket" + path);
  await page.waitForFunction((path) => document.body.dataset.route === path.slice(1), path);
  await settled();
}

// #729: a script that names a Loric character is refused with a catalog key,
// so an English or Azerbaijani host reads the refusal in their own language
// with the refused character named, never the raw Russian sentence. A Fabled
// character is data since #745 and no longer a refusal.
const LANGUAGE_INIT = {
  en: () => localStorage.setItem("pg.lang", "en"),
  az: () => localStorage.setItem("pg.lang", "az"),
} satisfies Record<"en" | "az", () => void>;

async function scriptRefusalLanguage() {
  const cases: Array<["en" | "az", RegExp]> = [
    ["en", /outside the playable teams cannot be in a script: /],
    ["az", /kənar rollar ssenaridə ola bilməz: /],
  ];

  const pool = ["chef", "empath", "undertaker", "monk", "slayer", "poisoner", "imp", "zenomancer"];

  for (const [lang, expected] of cases) {
    const reader = await browser.newContext({ viewport: { width: 390, height: 844 } });

    try {
      await reader.addInitScript(LANGUAGE_INIT[lang]);
      const tab = await reader.newPage();
      await tab.goto(new URL("bag", url).href);
      await tab.locator('[data-act="script"]').click();
      await tab.locator('details[data-script-section="clipboard"] > summary').click();
      await tab.locator("[data-script-text]").fill(JSON.stringify(pool));
      await tab.locator('[data-act="script-text"]').click();
      const error = tab.locator("[data-script-error]");
      await error.waitFor();
      const text = await error.innerText();

      const name = await tab.evaluate(
        () => window.PG?.roles?.find((role) => role.id === "zenomancer")?.name ?? "zenomancer",
      );

      assert.match(text, expected, `${lang}: the refusal is translated`);
      assert.ok(text.includes(name), `${lang}: the refused character is named: ` + name);
      assert.doesNotMatch(text, /Не поддерживаются/, `${lang}: the raw Russian refusal is gone`);
    } finally {
      await reader.close();
    }
  }
}

// #983: importing a journal-less snapshot with an oversized nomination
// threshold must neither overwrite the previous game nor crash the table.
async function malformedNominationImport() {
  const healthy = JSON.parse(
    await readFile(join(root, "fixtures/regression/v0.22.2-dreamer-imp.json"), "utf8"),
  ).game;

  const malformed = structuredClone(healthy);
  malformed.phase = "day";
  malformed.day.number = 1;
  malformed.day.open = true;
  malformed.day.ended = false;
  malformed.journal = { base: null, entries: [] };
  malformed.day.activeNominationId = "n1";
  malformed.day.nominations = [
    {
      id: "n1",
      nominatorId: "1",
      nomineeId: "2",
      at: "2026-12-25T23:00:00Z",
      votes: [],
      count: 0,
      threshold: 4294967296,
      recorded: false,
    },
  ];
  const source = JSON.stringify({ format: "pocket-grimoire", version: 4, game: malformed });
  const damaged = JSON.stringify(malformed);
  const reader = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await reader.addInitScript(LANGUAGE_INIT.en!);
    const tab = await reader.newPage();
    const table = new URL("table", url).href;
    const primary = () => tab.evaluate(() => localStorage.getItem("pg.game.v4"));
    await tab.goto(table);
    await tab.evaluate((raw) => localStorage.setItem("pg.game.v4", raw), JSON.stringify(healthy));
    await tab.reload();
    await tab.locator('[data-act="roster"]').waitFor();
    const original = await primary();
    assert.equal(JSON.parse(original!).players["1"].roleId, "artist");
    await openTableMenu(tab);
    await tab.locator('[data-act="import"]:visible').click();
    await tab.locator("[data-import-text]").fill(source);
    tab.once("dialog", (dialog) => dialog.accept());
    await tab.locator('[data-act="apply-import"]').click();
    const refusal = tab.locator('[role="dialog"] [data-rejection] [role="alert"]');
    await refusal.waitFor();
    assert.match(await refusal.innerText(), /Invalid nomination record/);
    assert.equal(await tab.locator("[data-import-text]").inputValue(), source);
    assert.equal(await primary(), original, "rejected import preserves the healthy game bytes");
    await tab.locator('[role="dialog"] [data-act="close"]').first().click();
    await tab.reload();
    await tab.locator('[data-act="roster"]').waitFor();
    assert.equal(await primary(), original);
    assert.equal(await tab.locator("[data-seat-role]:visible").count(), 5);

    // Booting with a damaged primary cannot show a broken table. Keep the
    // exact bytes backed up and show an explicit load failure instead.
    await tab.evaluate((raw) => localStorage.setItem("pg.game.v4", raw), damaged);
    await tab.reload();
    await tab.locator("#storage-status:visible").waitFor();
    assert.ok((await tab.locator("#storage-status").innerText()).trim());
    assert.equal(await primary(), damaged);
    assert.ok(
      await tab.evaluate(
        (raw) =>
          Object.keys(localStorage).some(
            (key) => key.startsWith("pg.game.broken.") && localStorage.getItem(key) === raw,
          ),
        damaged,
      ),
      "the original corrupt primary remains recoverable",
    );
    await tab.locator("[data-console]").waitFor({ state: "visible" });
  } finally {
    await reader.close();
  }
}

// #998: the release refuses an unpublished ruleset at the browser storage
// boundary just as it refuses an explicit file, and navigation is not consent
// to overwrite the rejected game with the setup placeholder.
async function incompatibleDraftStartup() {
  const text = await readFile(
    join(root, "src/core/engine/fixtures/draft-widow-source-loss-25-7-game.json"),
    "utf8",
  );

  const value = JSON.parse(text);
  const damaged = JSON.stringify(value.game ?? value);

  const healthy = await readFile(
    join(root, "fixtures/regression/v0.22.2-dreamer-imp.json"),
    "utf8",
  );

  const reader = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await reader.addInitScript(LANGUAGE_INIT.en!);
    const tab = await reader.newPage();
    const table = new URL("table", url).href;
    const primary = () => tab.evaluate(() => localStorage.getItem("pg.game.v4"));

    const recovered = () =>
      tab.evaluate(
        (raw) =>
          Object.keys(localStorage).some(
            (key) => key.startsWith("pg.game.broken.") && localStorage.getItem(key) === raw,
          ),
        damaged,
      );

    await tab.goto(table);
    await tab.evaluate((raw) => localStorage.setItem("pg.game.v4", raw), damaged);
    await tab.reload();
    const warning = tab.locator("#storage-status:visible");
    await warning.waitFor();
    assert.match(await warning.innerText(), /saved journal cannot be replayed safely/);
    await tab.locator("[data-console]").waitFor({ state: "visible" });
    assert.equal(await tab.locator("[data-seat-role]:visible").count(), 0);
    assert.equal(await primary(), damaged);
    assert.equal(await recovered(), true);

    // The fresh setup placeholder must not create a bag merely because the
    // user visits the setup screen or reloads the tab.
    await tab.goto(new URL("bag", url).href);
    await tab.waitForSelector('[data-tab="manual"]');
    await settled(tab);
    assert.equal(await primary(), damaged);
    await tab.reload();
    await tab.waitForSelector('[data-tab="manual"]');
    await settled(tab);
    assert.equal(await primary(), damaged);
    assert.equal(await recovered(), true);

    await tab.goto(table);
    await openTableMenu(tab);
    await tab.locator('[data-act="import"]:visible').click();
    await tab.locator("[data-import-text]").fill(healthy);
    tab.once("dialog", (dialog) => dialog.accept());
    await tab.locator('[data-act="apply-import"]').click();
    await tab.locator("[data-import-text]").waitFor({ state: "detached" });
    await tab.reload();
    await tab.locator('[data-act="roster"]').waitFor();
    assert.equal(await tab.locator("[data-seat-role]:visible").count(), 5);
    assert.equal(await tab.locator("#storage-status").isVisible(), false);
    assert.equal(JSON.parse((await primary())!).players["1"].roleId, "artist");
    assert.equal(await recovered(), true, "explicit replacement retains the original backup");
  } finally {
    await reader.close();
  }
}

// Keep recovery in an isolated browser profile: no test should inherit the
// damaged primary, fallback table, or private download from #893.
async function duplicateSaveRecovery() {
  const source = await readFile(
    join(root, "fixtures/regression/v0.20.0-duplicate-chef.json"),
    "utf8",
  );

  const damaged = JSON.stringify(JSON.parse(source).game);
  const reader = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await reader.addInitScript(LANGUAGE_INIT.en!);
    const tab = await reader.newPage();
    const table = new URL("table", url).href;
    await tab.goto(table);
    const primary = () => tab.evaluate(() => localStorage.getItem("pg.game.v4"));
    await openTableMenu(tab);
    await tab.locator('[data-act="import"]:visible').click();
    const original = await primary();
    await tab.locator("[data-import-text]").fill(source);
    await tab.locator('[data-act="apply-import"]').click();
    const preview = tab.locator("[data-duplicate-preview]");
    assert.match(await preview.innerText(), /Chef.*1.*2.*Empath/);
    const download = tab.waitForEvent("download");
    await tab.locator('[data-act="download-duplicate-copy"]').click();
    const copy = await readFile(await (await download).path(), "utf8");
    assert.equal(await primary(), original, "a download cannot adopt the copy");
    await tab.locator('[data-act="back-to-import"]').click();
    assert.equal(await tab.locator("[data-import-text]").inputValue(), source);
    await tab.locator("[data-import-text]").fill(copy);
    tab.once("dialog", (dialog) => dialog.accept());
    await tab.locator('[data-act="apply-import"]').click();
    await tab.locator("[data-import-text]").waitFor({ state: "detached" });
    await tab.reload();
    await tab.waitForSelector(".host");
    const loaded = JSON.parse((await primary())!);
    assert.equal(loaded.players["2"].roleId, "empath");
    assert.equal(loaded.journal.entries.length, 4);

    // Reject a confirmed import while backup storage is unavailable. The
    // offline update retry can create a backup but must not save the fallback.
    await reader.addInitScript(installTestEntry);
    await reader.addInitScript(() => {
      if (!sessionStorage.getItem("block-duplicate-backup")) return;
      window.__pgSetItem = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith("pg.game.broken.")) throw new Error("Quota exceeded");

        return window.__pgSetItem!.call(this, key, value);
      };
    });
    await tab.evaluate((raw) => {
      localStorage.setItem("pg.game.v4", raw);
      sessionStorage.setItem("block-duplicate-backup", "1");
    }, damaged);
    await tab.reload();
    await tab.locator('[data-act="recover-duplicate"]').click();
    await tab.locator('[data-act="back-to-import"]').click();
    await tab.locator("[data-import-text]").fill(copy);
    tab.once("dialog", (dialog) => dialog.accept());
    await tab.locator('[data-act="apply-import"]').click();
    await tab.locator('[role="dialog"] [data-rejection] [role="alert"]').waitFor();
    assert.equal(await primary(), damaged);

    const saved = await tab.evaluate(async () => {
      sessionStorage.removeItem("block-duplicate-backup");
      Storage.prototype.setItem = window.__pgSetItem!;
      const { store } = await window.PG_MODULES();

      return store.hasLocalChanges() && store.saveIfNeeded();
    });

    assert.equal(saved, true);
    assert.equal(await primary(), damaged);
    assert.equal(
      await tab.evaluate(
        (raw) =>
          Object.keys(localStorage).some(
            (key) => key.startsWith("pg.game.broken.") && localStorage.getItem(key) === raw,
          ),
        damaged,
      ),
      true,
    );
    await tab.keyboard.press("Escape");
    await tab.locator('[data-act="recover-duplicate"]').click();
    assert.match(await preview.innerText(), /Chef.*1.*2.*Empath/);
    assert.equal(await primary(), damaged);
    await tab.goto(new URL("player", url).href);
    await tab.waitForSelector(".player-view");
    assert.equal(
      await tab.locator('[data-duplicate-preview], [data-act="recover-duplicate"]').count(),
      0,
    );
    assert.equal(await primary(), damaged);

    // A same-tab host navigation cannot bypass a live player handoff. The
    // recovery fixture must explicitly return the device before testing bag
    // auto-seeding (the damaged primary remains protected throughout).
    await tab.goto(new URL("bag", url).href);
    await tab.waitForSelector(".player-view");
    assert.equal(tab.url(), new URL("player", url).href);
    assert.equal(await primary(), damaged);
    await tab.locator('[data-act="back"]').click();
    await tab.locator('[data-act="back-confirm"]').click();
    await tab.waitForSelector('body[data-route="table"]');
    assert.equal(await primary(), damaged);

    // Opening the bag normally seeds a roster. Navigation alone must not
    // overwrite the protected source with the eight-seat fallback.
    await tab.goto(new URL("bag", url).href);
    await tab.waitForSelector('[data-tab="manual"]');
    await tab.evaluate(
      () =>
        new Promise<void>((done) =>
          requestAnimationFrame(() => requestAnimationFrame(() => done())),
        ),
    );
    assert.ok((await primary()) === damaged, "bag auto-seed replaced the rejected primary");
    await tab.goto(table);
    await tab.locator('[data-act="recover-duplicate"]').waitFor();

    // No candidate seats, characters or notes for an unproven snapshot.
    const divergent = JSON.stringify({ ...JSON.parse(damaged), notes: "private mismatch" });
    await tab.evaluate((raw) => localStorage.setItem("pg.game.v4", raw), divergent);
    await tab.goto(table);
    await tab.locator('[data-act="recover-duplicate"]').click();
    assert.match(await preview.innerText(), /cannot verify/);
    assert.doesNotMatch(await preview.innerText(), /Chef|Empath|private mismatch|[0-9]/);
    assert.equal(await tab.locator('[data-act="download-duplicate-copy"]').count(), 0);
    await tab.goto(new URL("player", url).href);
    await tab.waitForSelector(".player-view");
    assert.doesNotMatch(
      await tab.locator(".player-view").innerText(),
      /Chef|Empath|private mismatch/,
    );
    assert.equal(await tab.locator("[data-duplicate-preview]").count(), 0);
    assert.equal(await primary(), divergent);
  } finally {
    await reader.close();
  }
}

async function languageRetry() {
  const reader = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await reader.addInitScript(() => {
      localStorage.setItem("pg.lang", "en");
      const append = Element.prototype.append;
      Element.prototype.append = function (...nodes) {
        for (const node of nodes) {
          if (node instanceof HTMLScriptElement && node.src.endsWith("/ru_RU.js")) {
            node.src = "data:text/javascript,void%200";
            Element.prototype.append = append;
          }
        }

        append.apply(this, nodes);
      };
    });
    const tab = await reader.newPage();
    await tab.goto(new URL("reference/chef", url).href);
    const language = tab.locator(".lang-switch");
    await language.selectOption("ru");
    await tab.getByRole("button", { name: /^Retry$/ }).waitFor();
    assert.equal(await tab.locator("html").getAttribute("lang"), "en");
    assert.equal(await tab.getByRole("heading", { name: /^Chef$/ }).count(), 1);
    assert.equal(
      await language.inputValue(),
      "en",
      "a failed catalog load restores the selected language",
    );
    await tab.getByRole("button", { name: /^Retry$/ }).click();
    await tab.getByRole("heading", { name: /^Повар$/ }).waitFor();
    assert.equal(await tab.locator("html").getAttribute("lang"), "ru");
    assert.equal(await language.inputValue(), "ru");
    assert.equal(await tab.locator("#language-status").isVisible(), false);
  } finally {
    await reader.close();
  }
}

async function referenceReading() {
  const reader = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await reader.addInitScript(() => {
      localStorage.setItem("pg.lang", "en");
      const fetch = window.fetch.bind(window);

      const failedRequest = new Promise<Response>((resolve) => {
        window.addEventListener(
          "reference-test-offline",
          () => resolve(new Response(null, { status: 503 })),
          { once: true },
        );
      });

      window.fetch = (input, options) => {
        if (String(input).endsWith("/assets/data/reference.json")) {
          window.fetch = fetch;

          return failedRequest;
        }

        return fetch(input, options);
      };
    });
    const tab = await reader.newPage();
    await tab.goto(new URL("reference/pithag", url).href);
    await tab.getByRole("heading", { name: "Ability" }).waitFor();
    const status = tab.locator("article [role=status]");
    assert.match(await status.innerText(), /Loading/);
    assert.doesNotMatch(await tab.locator("article").innerText(), /no separate interactions/i);
    await tab.evaluate(() => window.dispatchEvent(new Event("reference-test-offline")));
    await tab.getByRole("button", { name: "Retry" }).waitFor();
    assert.match(await status.innerText(), /could not be loaded/);
    assert.doesNotMatch(await tab.locator("article").innerText(), /no separate interactions/i);
    await tab.getByRole("button", { name: "Retry" }).click();
    await tab.getByRole("link", { name: "Goon" }).waitFor();
    const readingUrl = new URL("reference/pithag?from=sheet#ability", url).href;
    await tab.evaluate((href) => {
      history.replaceState(history.state, "", href);
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true }));
    }, readingUrl);
    await settled(tab);
    assert.equal(tab.url(), readingUrl);
    await tab.getByRole("link", { name: "Goon" }).waitFor();
    await tab.getByRole("link", { name: /All characters/ }).click();
    const search = tab.getByRole("searchbox");
    await search.fill("Chef");
    const chef = tab.locator("a[href$='/reference/chef']");
    await chef.click();
    await tab.getByRole("heading", { name: "Chef" }).waitFor();
    await tab.evaluate(() => history.back());
    await search.waitFor();
    assert.equal(await search.inputValue(), "Chef");
    await chef.click();
    await tab.getByRole("link", { name: /All characters/ }).click();
    await search.waitFor();
    assert.equal(await search.inputValue(), "Chef");

    await tab.getByRole("button", { name: "Bad Moon Rising" }).click();
    await tab.getByRole("button", { name: "Reset filters" }).waitFor();
    assert.equal(await chef.count(), 0, "edition and name filters intersect");
    await tab.getByRole("button", { name: "Reset filters" }).click();
    assert.equal(await search.inputValue(), "");
    await chef.waitFor();

    // The bundled AL VS AL script is a scenario, not an edition: its tab lists
    // the 24 script characters and its carousel pages carry rules in both
    // reference datasets.
    await tab.getByRole("button", { name: "AL VS AL 2.3" }).click();
    assert.equal(
      await tab.locator("[data-reference-summary]").innerText(),
      "AL VS AL 2.3 · Ekin · 24 roles",
      "the scenario names its script, author and roster size",
    );
    assert.equal(
      await tab.locator("article section li").count(),
      24,
      "the scenario lists its 24 characters",
    );
    await tab.locator("a[href$='/reference/bountyhunter']").click();
    await tab.getByRole("heading", { name: "Bounty Hunter" }).waitFor();
    const reading = await tab.locator("article").innerText();
    assert.match(reading, /AL VS AL 2\.3/, "the character page names its script");
    assert.match(reading, /Know/, "the reminder token is listed");
    await tab.getByRole("heading", { name: "Quick reference" }).waitFor();
    assert.equal(await tab.getByRole("heading", { name: "Character interactions" }).count(), 1);
    await tab.locator(".lang-switch").selectOption("ru");
    await tab.getByRole("heading", { name: "Охотник за головами" }).waitFor();
    await tab.getByRole("heading", { name: "Быстрая справка" }).waitFor();
    assert.match(
      await tab.locator("article").innerText(),
      /Выберите одного злого игрока/,
      "the Russian reference carries the carousel rule",
    );

    for (const path of ["sheets", "sheet/en/nope", "reference/chef/extra"]) {
      await tab.goto(new URL(path, url).href);
      await tab.waitForSelector("body[data-route=table]");
    }

    await tab.goto(new URL("table", url).href);
    await tab.waitForSelector("body[data-route=table]");
    await tab.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
    );
    await tab.waitForSelector("body[data-route=player]");
    assert.equal(tab.url(), new URL("player", url).href);
  } finally {
    await reader.close();
  }
}

async function sheetRoute(path: string) {
  await page.evaluate((href) => {
    history.pushState(null, "", href);
    dispatchEvent(new PopStateEvent("popstate"));
  }, "/pocket" + path);
  await page.waitForFunction(() => document.body.dataset.route === "sheet");
  await settled();
}

async function overflow() {
  const detail = await page.evaluate(() => ({
    overflow: document.documentElement.scrollWidth > innerWidth,
    route: location.pathname,
    width: innerWidth,
    elements: [...document.querySelectorAll("#screen *")]
      .filter((el) => el.getBoundingClientRect().right > innerWidth + 1)
      .slice(0, 6)
      .map((el) => ({
        tag: el.tagName,
        class: el.className,
        right: el.getBoundingClientRect().right,
      })),
  }));

  assert.equal(detail.overflow, false, JSON.stringify(detail));
}

// Issue #819: every interactive control on /sheet, including each role's Tips
// button, must be at least 44x44 at the supported widths.
async function sheetControlsMeetTarget(label: string) {
  const detail = await page.evaluate(() => {
    const visible = (el: HTMLElement) => {
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();

      return (
        style.display !== "none" &&
        style.visibility !== "hidden" &&
        rect.width > 0 &&
        rect.height > 0
      );
    };

    const describe = (el: HTMLElement) => {
      const rect = el.getBoundingClientRect();

      const id = el.dataset.roleTips
        ? `[data-role-tips="${el.dataset.roleTips}"]`
        : el.dataset.scenario
          ? `[data-scenario="${el.dataset.scenario}"]`
          : "";

      const name = (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 28);

      return `${el.tagName.toLowerCase()}${id} "${name}" ${rect.width.toFixed(1)}x${rect.height.toFixed(1)}`;
    };

    const controls = [
      ...document.querySelectorAll<HTMLElement>(
        '#screen a[href], #screen button, #screen [role="button"]',
      ),
    ].filter(visible);

    const undersized = controls.flatMap((el) => {
      const rect = el.getBoundingClientRect();

      // The minimum is 44 raw CSS pixels; rounding admits 43.5-44px controls.
      return rect.width < 44 || rect.height < 44 ? [describe(el)] : [];
    });

    const tips = document.querySelector<HTMLElement>('[data-role-tips="chef"]');
    const rect = tips?.getBoundingClientRect();

    return {
      route: document.body.dataset.route ?? "",
      viewport: innerWidth,
      scrollWidth: document.documentElement.scrollWidth,
      count: controls.length,
      undersized,
      tips: rect ? { width: rect.width, height: rect.height } : null,
    };
  });

  assert.equal(detail.route, "sheet", `${label}: the sheet route is active`);
  assert.ok(detail.count > 0, `${label}: interactive controls are present`);
  assert.ok(detail.tips, `${label}: the per-role Tips control is present`);
  console.log(
    `${label}: ${detail.count} controls; Chef Tips ${detail.tips.width.toFixed(1)}x${detail.tips.height.toFixed(1)}px at ${detail.viewport}px viewport`,
  );
  assert.ok(
    detail.tips.width >= 44 && detail.tips.height >= 44,
    `${label}: Chef Tips ${detail.tips.width.toFixed(1)}x${detail.tips.height.toFixed(1)}px is below 44x44`,
  );
  assert.equal(
    detail.scrollWidth <= detail.viewport,
    true,
    `${label}: horizontal overflow ${detail.scrollWidth} > ${detail.viewport}`,
  );
  assert.deepEqual(
    detail.undersized,
    [],
    `${label}: controls below 44x44: ${detail.undersized.join("; ")}`,
  );
}

// Issue #819: a focused accessibility case on /sheet covering the Tips target
// at 390/360/320, localized names, visible focus, keyboard activation and
// reduced motion.
async function sheetTipsTarget() {
  const locales = [
    ["en", "Tips"],
    ["ru", "Советы"],
    ["az", "Məsləhətlər"],
  ] as const;

  await sheetRoute("/sheet/en");
  await page.waitForSelector(".sheet-page");
  await page.locator('[data-scenario="tb"]').click();
  await page.waitForSelector('[data-role-tips="chef"]');

  for (const width of [390, 360, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await settled();
    await page.screenshot({ path: join(screenshots, `sheet-tips-${width}.png`) });
    await sheetControlsMeetTarget(`${width}px /sheet`);
  }

  // A raw width just below 44px must fail even though Math.round would pass it.
  const probe = await page.evaluate(() => {
    const target = [...document.querySelectorAll<HTMLElement>("[data-role-tips]")].find(
      (el) => el.dataset.roleTips !== "chef",
    );

    if (!target) return null;
    const role = target.dataset.roleTips ?? "";
    target.style.boxSizing = "border-box";
    target.style.width = "43.6px";
    target.style.minWidth = "0px";
    target.style.maxWidth = "none";
    target.style.height = "44px";
    target.style.minHeight = "44px";
    const rect = target.getBoundingClientRect();

    return { role, width: rect.width, height: rect.height };
  });

  assert.ok(probe, "a second Tips control is present for the raw-target probe");
  assert.ok(
    probe.width >= 43.5 && probe.width < 44 && probe.height >= 44,
    `probe control is ${probe.width.toFixed(3)}x${probe.height.toFixed(3)}`,
  );

  try {
    await assert.rejects(sheetControlsMeetTarget("sub-44 raw control"), (error) => {
      assert.ok(error instanceof Error, "the audit throws an error");
      assert.ok(
        error.message.includes("controls below 44x44"),
        `the audit rejects the raw sub-44 control (${error.message})`,
      );
      assert.ok(
        error.message.includes(`[data-role-tips="${probe.role}"]`),
        `the failure names the undersized control (${error.message})`,
      );
      assert.ok(
        error.message.includes(`${probe.width.toFixed(1)}x${probe.height.toFixed(1)}`),
        `the failure reports its raw dimensions (${error.message})`,
      );

      return true;
    });
  } finally {
    await page.evaluate((role) => {
      const target = document.querySelector<HTMLElement>(`[data-role-tips="${role}"]`);

      if (!target) return;
      target.style.boxSizing = "";
      target.style.width = "";
      target.style.minWidth = "";
      target.style.maxWidth = "";
      target.style.height = "";
      target.style.minHeight = "";
    }, probe.role);
  }

  for (const [code, label] of locales) {
    await sheetRoute(`/sheet/${code}`);
    await page.waitForSelector(".sheet-page");
    await page.waitForFunction((lang) => document.documentElement.lang === lang, code);
    await page.waitForFunction(
      (expected) =>
        document.querySelector('[data-role-tips="chef"]')?.textContent?.trim() === expected,
      label,
    );

    const tips = await page.locator('[data-role-tips="chef"]').evaluate((el) => ({
      text: (el.textContent ?? "").trim(),
      label: el.getAttribute("aria-label") ?? "",
      type: el instanceof HTMLButtonElement ? el.type : "",
      disabled: el instanceof HTMLButtonElement && el.disabled,
      dialog: el.getAttribute("aria-haspopup"),
    }));

    assert.equal(tips.text, label, `${code}: the Tips label is localized`);
    assert.equal(
      tips.label.startsWith(label + ": "),
      true,
      `${code}: the accessible name names the role (${tips.label})`,
    );
    assert.equal(tips.type, "button", `${code}: Tips is a plain button`);
    assert.equal(tips.disabled, false, `${code}: Tips is enabled`);
    assert.equal(tips.dialog, "dialog", `${code}: Tips opens a dialog`);
  }

  await sheetRoute("/sheet/en");
  await page.waitForSelector(".sheet-page");
  await page.locator('[data-scenario="tb"]').click();
  await page.waitForFunction(
    () => document.querySelector('[data-role-tips="chef"]')?.textContent?.trim() === "Tips",
  );
  await page.setViewportSize({ width: 390, height: 844 });
  await settled();
  await page.evaluate(() => {
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
  });
  let reached = false;

  for (let step = 0; step < 120; step += 1) {
    await page.keyboard.press("Tab");

    const roleId = await page.evaluate(() =>
      document.activeElement instanceof HTMLElement
        ? (document.activeElement.dataset.roleTips ?? null)
        : null,
    );

    if (roleId === "chef") {
      reached = true;
      break;
    }
  }

  assert.equal(reached, true, "keyboard Tab reaches the Chef Tips button");

  const focus = await page.evaluate(() => {
    const active = document.activeElement;

    if (!(active instanceof HTMLElement)) return null;
    const style = getComputedStyle(active);

    return {
      focusVisible: active.matches(":focus-visible"),
      outlineStyle: style.outlineStyle,
      outlineWidth: Number.parseFloat(style.outlineWidth),
    };
  });

  assert.ok(focus, "the focused element is readable");
  assert.equal(focus.focusVisible, true, "the Tips button shows :focus-visible");
  assert.notEqual(focus.outlineStyle, "none", `focus outline style ${focus.outlineStyle}`);
  assert.ok(focus.outlineWidth >= 2, `focus outline width ${focus.outlineWidth}px`);
  await page.screenshot({ path: join(screenshots, "sheet-tips-focus-390.png") });

  await page.keyboard.press("Enter");
  await page.waitForSelector('[data-tips-dialog="chef"]');
  await escapeAndReturnToHost();
  await page.waitForSelector('[data-tips-dialog="chef"]', { state: "detached" });

  await page.emulateMedia({ reducedMotion: "reduce" });

  const motion = await page.evaluate(() => {
    const button = document.querySelector<HTMLElement>('[data-role-tips="chef"]');

    if (!button) return null;
    const style = getComputedStyle(button);

    return {
      transitionDuration: style.transitionDuration,
      animationDuration: style.animationDuration,
    };
  });

  assert.ok(motion, "the Tips button is present under reduced motion");
  assert.equal(
    motion.transitionDuration.split(",").every((part) => Number.parseFloat(part) === 0),
    true,
    `reduced-motion transition ${motion.transitionDuration}`,
  );
  assert.equal(
    motion.animationDuration.split(",").every((part) => Number.parseFloat(part) === 0),
    true,
    `reduced-motion animation ${motion.animationDuration}`,
  );
  await page.emulateMedia({ reducedMotion: "no-preference" });
}

// Issue #143: a role card must show its complete role. The ability text comes
// from the loaded catalog, no clamp applies, and the card grows instead of
// clipping the text.
async function sheetLegibility(widths: number[], expected = 77) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await settled();
    assert.equal(
      await page.locator(".sheet-role").count(),
      expected,
      `${width}px: every standard role and Traveller is present`,
    );

    const problems = await page.evaluate(() => {
      const abilityById = new Map(
        (window.PG?.roles ?? []).map((role) => [role.id, role.ability ?? ""]),
      );

      const problems = [];

      for (const card of document.querySelectorAll<HTMLElement>(".sheet-role")) {
        const id = card.dataset.roleId ?? "";
        const article = card.querySelector("article");
        const name = card.querySelector("h3");
        const text = card.querySelector("p");

        if (!article || !name || !text) {
          problems.push(`${id}: incomplete card markup`);
          continue;
        }

        if (text.textContent !== abilityById.get(id))
          problems.push(`${id}: ability text differs from the catalog`);
        const clamp = getComputedStyle(text).webkitLineClamp;

        if (clamp !== "none") problems.push(`${id}: -webkit-line-clamp is ${clamp}`);

        if (text.scrollHeight > text.clientHeight + 1)
          problems.push(`${id}: ability clips ${text.scrollHeight}>${text.clientHeight}`);

        if (article.scrollHeight > article.clientHeight + 1)
          problems.push(`${id}: card clips ${article.scrollHeight}>${article.clientHeight}`);
        const abilitySize = parseFloat(getComputedStyle(text).fontSize);

        if (abilitySize < 12) problems.push(`${id}: ability font size ${abilitySize}px`);
        const nameSize = parseFloat(getComputedStyle(name).fontSize);

        if (nameSize < 16) problems.push(`${id}: name font size ${nameSize}px`);
      }

      return problems.slice(0, 8);
    });

    assert.deepEqual(problems, [], `${width}px: ${problems.join("; ")}`);

    // The 44px touch target requirement applies to the phone widths.
    if (width <= 390) await sheetControlsMeetTarget(`${width}px sheet`);
    await overflow();
  }
}

async function chooseLanguage(lang: string) {
  await page.locator(".lang-switch:visible").selectOption(lang);
  await page.waitForSelector(`html[lang="${lang}"]`);
  await settled();
}

// The host tools live in the table menu; open it only when it is closed.
async function openTableMenu(target: Page = page) {
  if (await target.locator("[data-menu]").count()) return;
  await target.locator('[data-act="menu"]:visible').click();
  await target.waitForSelector("[data-menu]");
}

// The day-help sheet owns the host actions. Open it from the dock when the
// table is showing, otherwise from the menu's plain link to the sheet.
async function openDayHelp(target: Page = page) {
  const dock = target.locator('footer [data-act="day-help"]');

  if (await dock.count()) {
    await dock.click();
  } else {
    await openTableMenu(target);
    await target.locator('[data-menu] [data-act="day-help"]').click();
  }

  await target.locator('[role="dialog"]').waitFor();
}

// Execution is a two-step control: arm from the dock, confirm in the sheet.
async function executeNow(target: Page = page) {
  await target.locator('[data-act="execute"]').click();
  await target.waitForSelector('[data-act="execute-confirm"]');
  await target.locator('[data-act="execute-confirm"]').click();
}

// The dock action opens the sheet only when the step holds every required
// input, and that sheet can confirm.
async function stepActionOpensReadyStep() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedMayorNight2();
  await route("/table");
  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  const target = page.locator('[data-target][data-id="1"]');
  assert.equal(await target.getAttribute("aria-pressed"), "true", "the choice is selected");
  const initialUrl = page.url();
  const hubRule = page.locator('[data-act="table-rule"]');
  await hubRule.click();
  const rulePane = page.locator("[data-table-rule-sheet]");
  await rulePane.waitFor();
  const ruleDialog = page.locator('[role="dialog"]:has([data-table-rule-sheet])');
  const bounds = await ruleDialog.boundingBox();
  assert.ok(bounds && bounds.x >= 0 && bounds.x + bounds.width <= 390);
  assert.ok(bounds.y + bounds.height >= 843, "the quick reference is a bottom sheet");
  await rulePane.locator('a[href*="oldid="]').waitFor();
  assert.equal(
    await rulePane.locator('a[href*="/reference/"]').getAttribute("target"),
    "_blank",
    "reading the full reference leaves the table open",
  );
  await ruleDialog.locator('[data-act="close"]').click();
  await rulePane.waitFor({ state: "hidden" });
  assert.equal(page.url(), initialUrl, "the reference does not navigate");
  assert.equal(await target.getAttribute("aria-pressed"), "true", "closing keeps the choice");
  await page.waitForFunction(
    (selector) => Boolean(document.activeElement?.matches(selector)),
    '[data-act="table-rule"]',
    { timeout: 3000 },
  );

  const action = page.locator('[data-act="complete"]');
  assert.equal(await action.isEnabled(), true, "a ready step enables the dock action");
  await action.click();
  const confirm = page.locator('[data-act="step-confirm"]');
  await confirm.waitFor();
  assert.equal(await confirm.isEnabled(), true, "a ready step opens a confirmable sheet");
  const nestedRule = page.locator('[data-step-sheet] [data-act="table-rule"]');
  await nestedRule.click();
  await rulePane.waitFor();
  await escapeAndReturnToHost();
  await rulePane.waitFor({ state: "hidden" });
  assert.equal(await confirm.isEnabled(), true, "Escape closes only the rule, not the step");
  await page.waitForFunction(
    (selector) => Boolean(document.activeElement?.matches(selector)),
    '[data-step-sheet] [data-act="table-rule"]',
    { timeout: 3000 },
  );
  await settled();

  const previewKeys = () =>
    page.evaluate(async () => {
      const { engine } = await window.PG_MODULES();

      return [...engine.defaultRuntime.timestamps.keys()];
    });

  const beforeTick = await previewKeys();
  // One second used to re-render the whole console and allocate a new preview.
  await page.waitForTimeout(1100);
  assert.deepEqual(
    await previewKeys(),
    beforeTick,
    "the idle step sheet does not rerun its preview",
  );
  await confirm.click();
  await settled();
  assert.equal(
    await page.locator('[data-act="step-confirm"]').count(),
    0,
    "a confirmed step closes the sheet",
  );
  assert.equal(
    await page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();

      return engine.currentStep(store.state)?.roleId ?? null;
    }),
    "imp",
    "the confirmed step advances the wake",
  );
}

// A living actor's mandatory step offers no Skip control, the command is
// refused, and the Po records "no one" through the ordinary confirmation.
async function mandatoryStepHasNoSkip() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedImpAttackNight2();
  await route("/table");
  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  assert.equal(
    await page.locator('[data-table-dock] [data-act="skip"]').count(),
    0,
    "the dock offers no skip on the Imp's mandatory step",
  );
  await page.locator('[data-act="complete"]').click();
  const confirm = page.locator('[data-act="step-confirm"]');
  await confirm.waitFor();
  assert.equal(
    await page.locator('[data-act="step-skip"]').count(),
    0,
    "the step sheet offers no skip",
  );

  const refused = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();

    return store.dispatch({
      id: "mandatory-skip-" + crypto.randomUUID(),
      type: "skipStep",
      payload: { key: engine.currentStep(store.state)!.key },
    });
  });

  assert.equal(refused.status, "rejected", "the command is refused");
  assert.equal(refused.errorCode, "error.80");
  await escapeAndReturnToHost();
  await settled();

  await seedPoNight2();
  await route("/table");
  assert.equal(
    await page.locator('[data-act="no-one"]').count(),
    1,
    "the dock names the Po's no-one choice",
  );
  assert.equal(
    await page.locator('[data-table-dock] [data-act="skip"]').count(),
    0,
    "the dock offers no skip on the Po's step",
  );
  await page.locator('[data-act="complete"]').click();
  const poConfirm = page.locator('[data-act="step-confirm"]');
  await poConfirm.waitFor();
  assert.equal(await page.locator('[data-act="step-skip"]').count(), 0, "the Po offers no skip");
  assert.equal(
    await page.locator('[data-act="step-no-one"]').count(),
    1,
    "the sheet names the Po's no-one choice",
  );
  assert.equal(
    await page.locator("[data-step-no-one-hint]").count(),
    1,
    "the sheet explains what the choice does",
  );
  await page.locator('[data-act="step-no-one"]').click();
  await settled();

  const recorded = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return store.state.players["6"].used.poNoOne === true;
  });

  assert.equal(recorded, true, "the no-one choice is recorded");

  const next = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    const game = structuredClone(store.state);

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    for (const type of ["endNight", "endDay", "startNight"]) {
      const result = engine.applyCommand(game, { id: "po-next-" + type, type, payload: {} });

      if (result.status !== "allowed") throw new Error(type + ": " + JSON.stringify(result));
    }

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "po") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const step = engine.currentStep(game);

    return {
      role: step?.roleId ?? null,
      min: step?.minTargets ?? null,
      max: step?.maxTargets ?? null,
    };
  });

  assert.deepEqual(next, { role: "po", min: 3, max: 3 }, "the next Po step takes three targets");
  await seedPoNight2(true);
  await route("/table");
  await page.locator('[data-act="table-rule"]').click();
  const rulePane = page.locator("[data-table-rule-sheet]");
  await rulePane.waitFor();
  const lang = await page.locator("html").getAttribute("lang");
  const three = lang === "ru" ? "Три игрока" : lang === "az" ? "Üç oyunçu" : "Three players";
  assert.deepEqual(
    (await rulePane.locator("dd").allTextContents()).slice(-1),
    [three],
    "the quick rule reports three targets on the charged Po's 390px layout",
  );
  await escapeAndReturnToHost();
  await rulePane.waitFor({ state: "hidden" });
}

// A Bad Moon Rising role wake shows the character's ability: its guide check
// is the shared edition sentence, not a role-specific prompt. A system step
// keeps the generic guide text.
async function stepRoleAbility() {
  await page.setViewportSize({ width: 390, height: 844 });

  const result = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "tinker",
      2: "courtier",
      3: "chambermaid",
      4: "gossip",
      5: "sailor",
      6: "exorcist",
      7: "assassin",
      8: "po",
    };

    const game = model.createGame(8);
    game.scriptId = "bmr";
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };
    Object.keys(assignment).forEach((id) => {
      game.players[id].name = id === "1" ? "Alice" : "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 8;
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = ["innkeeper", "grandmother", "minstrel"];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();
  await route("/table");
  await page.waitForSelector("[data-dock-hint]");

  const abilities = await page.evaluate(() =>
    (window.PG?.roles ?? []).map((role) => role.ability || ""),
  );

  const systemHint = await page.locator("[data-dock-hint]").innerText();
  assert.equal(
    abilities.some((text) => text && systemHint.includes(text)),
    false,
    "a system step's dock hint is not a role ability",
  );

  const currentRole = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();

      return engine.currentStep(store.state)?.roleId ?? null;
    });

  for (let i = 0; i < 4 && (await currentRole()) !== "sailor"; i++) {
    await page.locator('[data-act="complete"]').click();
    await settled();
    const confirm = page.locator('[data-act="step-confirm"]');

    if (await confirm.count()) {
      await confirm.click();
      await settled();
    }
  }

  assert.equal(await currentRole(), "sailor", "the Sailor step is current");

  const ability = await page.evaluate(
    () => window.PG?.roles?.find((role) => role.id === "sailor")?.ability || "",
  );

  assert.ok(ability, "the catalog states the Sailor's ability");
  assert.ok(
    (await page.locator("[data-dock-hint]").innerText()).includes(ability),
    "the dock hint names the Sailor's ability",
  );
  // A role-specific guide check wins over the ability itself, so the hint must
  // name the check, not repeat the Poisoner's ability text.
  await seed(7);
  await route("/table");
  await page.waitForSelector("[data-dock-hint]");

  for (let i = 0; i < 6 && (await currentRole()) !== "poisoner"; i++) {
    await page.locator('[data-act="complete"]').click();
    await settled();
    const confirm = page.locator('[data-act="step-confirm"]');

    if (await confirm.count()) {
      await confirm.click();
      await settled();
    }
  }

  assert.equal(await currentRole(), "poisoner", "the Poisoner step is current");

  const poisonerAbility = await page.evaluate(
    () => window.PG?.roles?.find((role) => role.id === "poisoner")?.ability || "",
  );

  assert.ok(poisonerAbility, "the catalog states the Poisoner's ability");
  const poisonerHint = await page.locator("[data-dock-hint]").innerText();
  assert.ok(poisonerHint.trim(), "the Poisoner step's dock hint is not empty");
  assert.equal(
    poisonerHint.includes(poisonerAbility),
    false,
    "the role-specific guide check beats the Poisoner's ability",
  );
  await seed(7);
  await route("/table");
}

// Fixture setup, not a host action: advance the current night step even when the
// console rightly offers no Skip control for a mandatory wake.
async function advanceFixtureStep(target: Page = page) {
  await target.evaluate(async () => {
    const { store, engine } = await window.PG_MODULES();
    const step = engine.currentStep(store.state);

    if (!step) return;
    const applied = store.dispatch({ type: "skipStep", payload: { key: step.key } });

    if (applied.status === "allowed") return;
    const next = structuredClone(store.state);
    const entry = next.night.queue.find((candidate) => candidate.key === step.key);

    if (!entry) return;
    entry.done = true;
    entry.skipped = true;
    store.replaceState(next);
  });
  await settled(target);
}

async function tableHandoffReplacement() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(7);
  await route("/table");

  const openPlayer = async () => {
    await page.locator('[data-act="roster"]').click();
    await page.locator('[data-roster-player="1"] [data-act="role-card"]').click();
  };

  const returnCoveredDevice = async () => {
    await page.locator("[data-handoff-covered]").waitFor();
    assert.equal(await page.locator("[data-player-card-role]").count(), 0);
    assert.equal(await page.locator('[data-act="hide-grimoire"]').count(), 0);
    assert.equal(await page.locator("[data-console]").isVisible(), false);
    await hideAndReturnToHost();
    await page.locator("[data-console]").waitFor();
  };

  await openPlayer();
  await page.locator('[data-act="player-card"]').click();
  const role = await page.locator("[data-player-card-role]").innerText();
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const result = store.dispatch({ type: "setNotes", payload: { notes: "host note" } });

    if (result.status !== "allowed") throw new Error(JSON.stringify(result));
  });
  assert.equal(await page.locator("[data-player-card-role]").innerText(), role);
  await seed(15);
  await returnCoveredDevice();

  await openPlayer();
  await page.locator('[data-act="player-correct"]').click();
  await page.locator('[data-correct="reason"]').fill("old correction");
  await seed(7);
  assert.equal(await page.locator('[data-act="apply-correction"]').count(), 0);
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.players["1"].alive),
    true,
  );

  // Advance fixture wakes without changing the route behind the open card.
  await seed(15);

  for (const roleId of ["chef", "spy"]) {
    await page.evaluate(async (roleId) => {
      const { engine, store } = await window.PG_MODULES();
      const next = structuredClone(store.state);
      const target = next.night.queue.find((step) => step.roleId === roleId);

      if (!target) throw new Error("Missing fixture wake " + roleId);

      // Present either fixture independently of the edition's wake order.
      for (const step of next.night.queue) {
        step.done = step !== target;
        step.skipped = false;
      }

      if (engine.currentStep(next)?.key !== target.key) throw new Error("Wrong fixture wake");
      store.replaceState(next);
    }, roleId);
    await page.locator('[data-act="complete"]').click();

    if (roleId === "chef") {
      // The 15-seat fixture has a healthy Spy. The Chef's permitted counts
      // depend on registration; no private card may open until the host chooses.
      const information = await page.evaluate(async () => {
        const { engine, store } = await window.PG_MODULES();

        return engine.infoForStep(store.state, engine.currentStep(store.state)!);
      });

      assert.equal(information.kind, "number");
      assert.equal(information.needsChoice, true);
      const values = (information.options ?? []).filter(isNumber);
      assert.ok(values.length > 1, "the Chef has multiple lawful registration counts");
      const show = page.locator('[data-act="show-info"]');
      assert.equal(await show.isDisabled(), true, "unselected information stays private");
      await page.locator('[data-given-kind="number"]').selectOption(String(values[0]));
      assert.equal(await show.isEnabled(), true, "a lawful choice unlocks the card");
      await show.click();
      const answer = page.locator("[data-player-card-text]");
      await answer.waitFor();
      assert.match(await answer.innerText(), new RegExp("\\b" + values[0] + "\\b"));
    } else {
      await page.locator('[data-act="show-grimoire"]').click();
    }

    await advanceFixtureStep();
    await returnCoveredDevice();
  }
}

// Issue #600: the private reveal shows one player the chosen placards behind
// the privacy surface and records nothing in the game state.
async function privateRevealPlacards() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(7);
  await route("/table");
  await escapeAndReturnToHost();
  await settled();

  const before = await page.evaluate(async () =>
    JSON.stringify((await window.PG_MODULES()).store.state),
  );

  const openPicker = async () => {
    await openTableMenu();
    await page.locator('[data-act="reveal-open"]').click();
    await page.locator("[data-reveal-picker]").waitFor();
  };

  await openPicker();
  await page.screenshot({ path: join(screenshots, "reveal-picker-390.png") });
  await page.locator("select[data-reveal-placard]").selectOption("you-are");

  for (const role of ["chef", "empath"]) {
    await page.locator("select[data-reveal-role]").selectOption(role);
    await page.locator('[data-act="reveal-add-role"]').click();
  }

  for (const player of ["2", "3"]) {
    await page.locator("select[data-reveal-player]").selectOption(player);
    await page.locator('[data-act="reveal-add-player"]').click();
  }

  await page.locator("select[data-reveal-recipient]").selectOption("1");
  await page.locator('[data-act="reveal-show"]').click();
  await page.locator("[data-player-card]").waitFor();
  assert.match(
    await page.locator('[data-reveal-placard="you-are"]').innerText(),
    /Ваша роль|You are the|Sizin rolunuz/i,
    "the card shows the chosen placard",
  );
  assert.equal(
    await page.locator('[data-reveal-part="role"]').count(),
    2,
    "the card holds every chosen character token",
  );

  for (const role of ["chef", "empath"]) {
    assert.equal(
      await page.locator(`[data-reveal-part="role"] [data-role-token="${role}"]`).count(),
      1,
      "the chosen role " + role + " is present",
    );
  }

  assert.ok(
    (await page.locator('[data-reveal-part="role"]').first().innerText()).trim().length > 0,
    "the chosen role is named",
  );
  assert.equal(
    await page.locator('[data-reveal-part="player"]').count(),
    2,
    "the card holds every chosen player reference",
  );
  assert.match(
    await page.locator('[data-reveal-part="player"]').first().innerText(),
    /Player 2/,
    "the chosen player is named",
  );
  assert.match(
    await page.locator("[data-reveal-recipient]").innerText(),
    /Alice/,
    "the card names the chosen recipient",
  );
  assert.equal(
    await page.locator("[data-console]").isVisible(),
    false,
    "the console stays covered by the handoff",
  );
  await page.screenshot({ path: join(screenshots, "reveal-card-390.png") });

  await escapeAndReturnToHost();
  await page.locator("[data-reveal-card]").waitFor({ state: "detached" });
  assert.equal(await page.locator("[data-reveal-card]").count(), 0, "Escape closes the reveal");
  await page.waitForSelector("[data-console]");
  assert.equal(await page.locator("[data-console]").isVisible(), true, "the console returns");

  await openPicker();
  await page.locator("select[data-reveal-recipient]").selectOption("");
  await page.locator("select[data-reveal-placard]").selectOption("this-demon");
  await page.locator('[data-act="reveal-show"]').click();
  await page.locator("[data-player-card]").waitFor();
  assert.match(
    await page.locator('[data-reveal-placard="this-demon"]').innerText(),
    /Этот игрок — Демон|This is the Demon|Bu Şeytandır/i,
    "the card shows the chosen placard",
  );
  assert.equal(
    await page.locator('[data-reveal-part="role"]').count(),
    0,
    "an unchosen role part is absent",
  );
  assert.equal(
    await page.locator('[data-reveal-part="player"]').count(),
    0,
    "an unchosen player part is absent",
  );
  assert.equal(
    await page.locator('[data-reveal-part="alignment"]').count(),
    0,
    "an unchosen alignment part is absent",
  );
  assert.equal(
    await page.locator("[data-reveal-recipient]").count(),
    0,
    "an unchosen recipient is absent",
  );
  await hideAndReturnToHost();
  await page.locator("[data-player-card]").waitFor({ state: "detached" });

  const after = await page.evaluate(async () =>
    JSON.stringify((await window.PG_MODULES()).store.state),
  );

  assert.equal(after, before, "the reveal leaves the game state untouched");

  await finishNight();

  if (await page.locator('[data-act="dawn-dismiss"]').count())
    await page.locator('[data-act="dawn-dismiss"]').click();
  await openTableMenu();
  assert.equal(
    await page.locator('[data-act="reveal-open"]').count(),
    1,
    "the day menu still offers the reveal",
  );
  await page.locator('[data-act="reveal-open"]').click();
  await page.locator("[data-reveal-picker]").waitFor();
  await escapeAndReturnToHost();
  await page.locator("[data-reveal-picker]").waitFor({ state: "detached" });
  assert.equal(await page.locator("[data-reveal-picker]").count(), 0, "Escape closes the picker");
}

// A rule-driven character change queues a private reveal step; that step must
// offer the handoff and the card must show the new role to its owner.
async function stepRevealThroughTable() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const roles = [
      "clockmaker",
      "dreamer",
      "artist",
      "sweetheart",
      "klutz",
      "snakecharmer",
      "eviltwin",
      "fanggu",
    ];

    const game = model.createGame(roles.length);
    game.scriptId = "snv";
    game.script = {
      ...game.script,
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      roles: [...rules.SNV_ALL],
    };
    game.setup.count = roles.length;
    game.setup.roles = [...roles];
    game.setup.bluffs = ["juggler", "savant", "mutant"];
    game.setup.evilTwinGoodId = "clockmaker";
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });

    const dealt = engine.dealGame(game, {
      assignment: {
        "1": "clockmaker",
        "2": "dreamer",
        "3": "snakecharmer",
        "4": "artist",
        "5": "sweetheart",
        "6": "klutz",
        "7": "eviltwin",
        "8": "fanggu",
      },
    });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";

    if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const endedNight = engine.endNight(game);

    if (!endedNight.ok) return { ok: false, step: "night 1", endedNight };
    const endedDay = engine.endDay(game);

    if (!endedDay.ok) return { ok: false, step: "day 1", endedDay };

    if (!engine.startNight(game).ok) return { ok: false, error: "night 2 did not start" };

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "snakecharmer") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (engine.currentStep(game)?.roleId !== "snakecharmer") {
      return { ok: false, error: "the Snake Charmer does not wake" };
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");

  await page.locator('[data-target][data-id="8"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  await page.waitForFunction(
    async () => {
      const { store } = await window.PG_MODULES();
      const current = store.state.night.queue.find((step) => !step.done && !step.skipped);

      return current?.system === "youare" && current.actorId === "3";
    },
    undefined,
    { timeout: 5000 },
  );
  await settled();

  const queued = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return store.state.night.queue
      .filter((step) => step.system === "youare")
      .map((step) => String(step.actorId))
      .sort();
  });

  assert.deepEqual(
    queued,
    ["3", "8"],
    "the swap queues a reveal for the new Demon and the new Snake Charmer",
  );

  const stateBefore = await page.evaluate(async () =>
    JSON.stringify((await window.PG_MODULES()).store.state),
  );

  // The step sheet renders the current reveal step and offers the handoff.
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').waitFor();
  await page.locator('[data-act="show-step-reveal"]').first().click();
  await page.locator("[data-player-card]").waitFor();
  assert.equal(
    await page.locator('[data-reveal-placard="you-are"]').count(),
    2,
    "the Snake Charmer sequence repeats the YOU ARE placard",
  );
  assert.match(
    await page.locator('[data-reveal-placard="you-are"]').first().innerText(),
    /Ваша роль|You are the|Sizin rolunuz/i,
    "the reveal step opens the you-are placard",
  );
  assert.equal(
    await page.locator('[data-reveal-part="role"] [data-role-token="fanggu"]').count(),
    1,
    "the new Demon sees the Demon token",
  );
  assert.equal(
    await page.locator('[data-reveal-part="alignment"]').count(),
    1,
    "the new Demon sees the alignment placard",
  );
  assert.match(
    await page.locator("[data-reveal-recipient]").innerText(),
    /Player 3/,
    "the reveal names its owner",
  );
  await page.screenshot({ path: join(screenshots, "step-reveal-390.png") });
  await hideAndReturnToHost();
  await page.locator("[data-player-card]").waitFor({ state: "detached" });

  const stateAfter = await page.evaluate(async () =>
    JSON.stringify((await window.PG_MODULES()).store.state),
  );

  assert.equal(stateAfter, stateBefore, "opening the reveal step changes no state");

  const confirmReveal = page.locator('[data-act="step-confirm"]');

  if (await confirmReveal.count()) {
    await confirmReveal.click();
  } else {
    await page.locator('[data-act="complete"]').click();
    await confirmReveal.click();
  }

  await settled();
  await page.waitForFunction(
    async () => {
      const { store } = await window.PG_MODULES();
      const current = store.state.night.queue.find((step) => !step.done && !step.skipped);

      return current?.system === "youare" && current.actorId === "8";
    },
    undefined,
    { timeout: 5000 },
  );
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').waitFor();
  await page.locator('[data-act="show-step-reveal"]').first().click();
  await page.locator("[data-player-card]").waitFor();
  assert.equal(
    await page.locator('[data-reveal-part="role"] [data-role-token="snakecharmer"]').count(),
    1,
    "the new Snake Charmer sees the Snake Charmer token",
  );
  await hideAndReturnToHost();
  await page.locator("[data-player-card]").waitFor({ state: "detached" });
}

// The Cerenovus and the Exorcist address a card to one player: the mad target
// learns the character they must be mad about, and the blocked Demon learns who
// blocked it. Both open from the step that wrote them and expose nothing else.
async function tokenRevealThroughTable() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    // Eight seats: the Fang Gu adds an Outsider, so the bag holds four
    // Townsfolk, two Outsiders, the Cerenovus and the Demon (Fang Gu r3320).
    const roles = [
      "clockmaker",
      "dreamer",
      "artist",
      "towncrier",
      "klutz",
      "sweetheart",
      "cerenovus",
      "fanggu",
    ];

    const game = model.createGame(8);
    game.scriptId = "snv";
    game.script = {
      ...game.script,
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      roles: [...rules.SNV_ALL],
    };
    game.setup.count = 8;
    game.setup.roles = [...roles];
    game.setup.bluffs = ["oracle", "sage", "savant"];
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });

    const dealt = engine.dealGame(game, {
      assignment: {
        "1": "clockmaker",
        "2": "dreamer",
        "3": "towncrier",
        "4": "klutz",
        "5": "sweetheart",
        "6": "artist",
        "7": "cerenovus",
        "8": "fanggu",
      },
    });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";

    if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "cerenovus") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (engine.currentStep(game)?.roleId !== "cerenovus") {
      return { ok: false, error: "the Cerenovus does not wake" };
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");

  // The Cerenovus picks seat 3 and a character; the card names that character.
  await page.locator('[data-target][data-id="3"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  await page.locator("[data-bmr-role]").selectOption("artist");
  await settled();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  await page.waitForFunction(
    async () => {
      const { store } = await window.PG_MODULES();
      const current = store.state.night.queue.find((step) => !step.done && !step.skipped);

      return current?.system === "cerenovus" && current.actorId === "3";
    },
    undefined,
    { timeout: 5000 },
  );
  await settled();
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').waitFor();
  await page.locator('[data-act="show-step-reveal"]').first().click();
  await page.locator("[data-player-card]").waitFor();
  assert.equal(
    await page.locator('[data-reveal-placard="selected-you"]').count(),
    1,
    "the Cerenovus card opens the THIS CHARACTER SELECTED YOU placard",
  );
  assert.equal(
    await page.locator('[data-reveal-part="role"] [data-role-token="cerenovus"]').count(),
    1,
    "the card shows the Cerenovus token",
  );
  assert.equal(
    await page.locator('[data-reveal-part="role"]').count(),
    2,
    "the card shows the Cerenovus token and the forbidden character",
  );
  assert.match(
    await page.locator("[data-reveal-recipient]").innerText(),
    /Player 3/,
    "the card names the mad player",
  );
  await page.screenshot({ path: join(screenshots, "cerenovus-card-390.png") });
  await hideAndReturnToHost();
  await page.locator("[data-player-card]").waitFor({ state: "detached" });

  // The Exorcist block is a different game: the Demon learns the Exorcist.
  const blocked = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();
    const roles = ["exorcist", "chambermaid", "sailor", "courtier", "devilsadvocate", "po"];
    const game = model.createGame(7);
    game.scriptId = "bmr";
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };
    game.setup.count = 7;
    game.setup.roles = [...roles, "grandmother"];
    game.setup.bluffs = ["innkeeper", "gambler", "gossip"];
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });

    const dealt = engine.dealGame(game, {
      assignment: {
        "1": "chambermaid",
        "2": "courtier",
        "3": "sailor",
        "4": "exorcist",
        "5": "devilsadvocate",
        "6": "po",
        "7": "grandmother",
      },
    });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";

    if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (!engine.endNight(game).ok || !engine.endDay(game).ok) {
      return { ok: false, error: "day 1 did not end" };
    }

    if (!engine.startNight(game).ok) return { ok: false, error: "night 2 did not start" };

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "exorcist") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (engine.currentStep(game)?.roleId !== "exorcist") {
      return { ok: false, error: "the Exorcist does not wake" };
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(blocked.ok, true, JSON.stringify(blocked));
  await settled();
  await route("/table");

  await page.locator('[data-target][data-id="6"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  await page.waitForFunction(
    async () => {
      const { store } = await window.PG_MODULES();
      const current = store.state.night.queue.find((step) => !step.done && !step.skipped);

      return current?.system === "exorcist" && current.actorId === "6";
    },
    undefined,
    { timeout: 5000 },
  );
  await settled();
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').waitFor();
  await page.locator('[data-act="show-step-reveal"]').first().click();
  await page.locator("[data-player-card]").waitFor();
  assert.equal(
    await page.locator('[data-reveal-placard="selected-you"]').count(),
    1,
    "the blocked Demon opens the THIS CHARACTER SELECTED YOU placard",
  );
  assert.equal(
    await page.locator('[data-reveal-part="role"] [data-role-token="exorcist"]').count(),
    1,
    "the card shows the Exorcist token",
  );
  assert.equal(
    await page.locator('[data-reveal-part="player"]').count(),
    1,
    "the card points at one player",
  );
  assert.match(
    await page.locator("[data-reveal-recipient]").innerText(),
    /Player 6/,
    "the card goes to the Demon",
  );
  await page.screenshot({ path: join(screenshots, "exorcist-card-390.png") });
  await hideAndReturnToHost();
  await page.locator("[data-player-card]").waitFor({ state: "detached" });
}

// Three rule-driven reveals the pinned pages address to one player: the
// Godfather's in-play Outsider tokens (r2394), the Twin pair (r3101) and the
// Lunatic's pick (r3112). Each opens from the step that produced it and stops
// at the end of that step's own form.
async function godfatherCardThroughTable() {
  await page.setViewportSize({ width: 390, height: 844 });
  await godfatherCardCase(false);
  await godfatherCardCase(true);
}

async function godfatherCardCase(returned: boolean) {
  const seeded = await page.evaluate(async (returned) => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const roles = [
      "godfather",
      "chambermaid",
      "sailor",
      "gambler",
      "courtier",
      "moonchild",
      "tinker",
      returned ? "shabaloth" : "po",
    ];

    const game = model.createGame(8);
    game.scriptId = "bmr";
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };
    game.setup.count = 8;
    game.setup.roles = [...roles];
    game.setup.bluffs = ["innkeeper", "gossip", "fool"];
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });

    const dealt = engine.dealGame(game, {
      assignment: {
        "1": "godfather",
        "2": "chambermaid",
        "3": "sailor",
        "4": "gambler",
        "5": "courtier",
        "6": "moonchild",
        "7": "tinker",
        "8": returned ? "shabaloth" : "po",
      },
    });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";

    if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

    if (returned) {
      const advanceUntil = (role: string | null) => {
        let current = engine.currentStep(game);

        for (let n = 0; current && current.roleId !== role && n < 40; n += 1) {
          window.fixtureSkip(engine, game, current.key, "browser check");
          current = engine.currentStep(game);
        }

        return current;
      };

      // Finish all steps, including the initial information cards.
      const finish = () => {
        for (let n = 0; engine.currentStep(game) && n < 40; n += 1) {
          window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
        }

        return engine.endNight(game).ok;
      };

      if (!finish() || !engine.endDay(game).ok)
        return { ok: false, error: "night 2 did not start" };
      const first = advanceUntil("shabaloth");

      if (
        !first ||
        !engine.completeStep(game, first.key, { targetIds: ["1", "2"] }).ok ||
        !engine.recordBmrOutcome(game, first.key, { deathIds: ["1"] }).ok ||
        !finish()
      ) {
        return { ok: false, error: "the first Shabaloth attack failed" };
      }

      if (
        !engine.kill(game, "6", "execution", { phase: "day", number: game.day.number }) ||
        !engine.endDay(game).ok
      ) {
        return { ok: false, error: "the Outsider death was not recorded" };
      }

      const second = advanceUntil("shabaloth");

      if (
        !second ||
        !engine.completeStep(game, second.key, { targetIds: ["2", "3"] }).ok ||
        !engine.recordBmrOutcome(game, second.key, { resurrectId: "1" }).ok
      ) {
        return { ok: false, error: "regurgitation failed" };
      }
    }

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "godfather") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (engine.currentStep(game)?.roleId !== "godfather") {
      return { ok: false, error: "the Godfather does not wake" };
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  }, returned);

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");

  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  await page.waitForFunction(
    async () => {
      const { store } = await window.PG_MODULES();
      const current = store.state.night.queue.find((step) => !step.done && !step.skipped);

      return current?.system === "godfather";
    },
    undefined,
    { timeout: 5000 },
  );
  await settled();

  const outsiders = await page.evaluate(async () => {
    const { store, model } = await window.PG_MODULES();
    const { state } = store;

    return state.order
      .filter((id) => model.realTeamOf(state.players[id]) === "good")
      .filter((id) => {
        const role = state.players[id].roleId;

        return role === "moonchild" || role === "tinker";
      })
      .map((id) => state.players[id].roleId)
      .sort();
  });

  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').waitFor();
  await page.locator('[data-act="show-step-reveal"]').first().click();
  await page.locator("[data-player-card]").waitFor();

  const tokens = await page
    .locator('[data-reveal-part="role"] [data-role-token]')
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-role-token")).sort());

  assert.deepEqual(tokens, outsiders, "the card shows exactly the in-play Outsider tokens");
  assert.equal(
    await page.locator('[data-reveal-part="placard"]').count(),
    0,
    "the Godfather card carries tokens only",
  );
  assert.match(await page.locator("[data-reveal-recipient]").innerText(), /Player 1/);
  await page.screenshot({
    path: join(
      screenshots,
      returned ? "godfather-returned-card-390.png" : "godfather-card-390.png",
    ),
  });
  await hideAndReturnToHost();
  await page.locator("[data-player-card]").waitFor({ state: "detached" });

  if (returned) {
    assert.ok(tokens.includes("moonchild"), "the dead Outsider remains in play");
  }
}

async function evilTwinCardsThroughTable() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const roles = [
      "clockmaker",
      "dreamer",
      "artist",
      "snakecharmer",
      "klutz",
      "sweetheart",
      "eviltwin",
      "fanggu",
    ];

    const game = model.createGame(8);
    game.scriptId = "snv";
    game.script = {
      ...game.script,
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      roles: [...rules.SNV_ALL],
    };
    game.setup.count = 8;
    game.setup.roles = [...roles];
    game.setup.bluffs = ["juggler", "savant", "mutant"];
    game.setup.evilTwinGoodId = "clockmaker";
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });

    const dealt = engine.dealGame(game, {
      assignment: {
        "1": "clockmaker",
        "2": "dreamer",
        "3": "artist",
        "4": "snakecharmer",
        "5": "klutz",
        "6": "sweetheart",
        "7": "eviltwin",
        "8": "fanggu",
      },
    });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";

    if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "eviltwin") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (engine.currentStep(game)?.roleId !== "eviltwin") {
      return { ok: false, error: "the Evil Twin does not wake" };
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true, pair: [game.setup.evilTwinGoodPlayerId, game.setup.evilTwinPlayerId] };
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");

  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  await page.waitForFunction(
    async () => {
      const { store } = await window.PG_MODULES();
      const current = store.state.night.queue.find((step) => !step.done && !step.skipped);

      return current?.system === "eviltwin";
    },
    undefined,
    { timeout: 5000 },
  );
  await settled();
  assert.equal(
    await page.evaluate(async () => {
      const { store } = await window.PG_MODULES();

      return store.state.night.queue.filter((step) => step.system === "eviltwin").length;
    }),
    2,
    "each twin has a card",
  );

  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').waitFor();
  await page.locator('[data-act="show-step-reveal"]').first().click();
  await page.locator("[data-player-card]").waitFor();
  assert.equal(
    await page.locator('[data-reveal-part="player"]').count(),
    1,
    "a twin card points at the other twin",
  );
  assert.equal(
    await page.locator('[data-reveal-part="role"] [data-role-token]').count(),
    1,
    "a twin card shows the other twin's character",
  );
  await page.screenshot({ path: join(screenshots, "evil-twin-card-390.png") });
  await hideAndReturnToHost();
  await page.locator("[data-player-card]").waitFor({ state: "detached" });
}

async function lunaticCardThroughTable() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    // Nine seats: five Townsfolk, two Outsiders, the Devil's Advocate and the
    // Zombuul. The Lunatic is shown the Zombuul, so both steps take one target
    // through the ordinary seat control (Lunatic r3112).
    const roles = [
      "lunatic",
      "chambermaid",
      "sailor",
      "courtier",
      "exorcist",
      "gambler",
      "moonchild",
      "devilsadvocate",
      "zombuul",
    ];

    const game = model.createGame(9);
    game.scriptId = "bmr";
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };
    game.setup.count = 9;
    game.setup.roles = [...roles];
    game.setup.bluffs = ["innkeeper", "gossip", "fool"];
    game.setup.lunaticShownId = "zombuul";
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });

    const dealt = engine.dealGame(game, {
      assignment: {
        "1": "lunatic",
        "2": "chambermaid",
        "3": "sailor",
        "4": "courtier",
        "5": "exorcist",
        "6": "gambler",
        "7": "moonchild",
        "8": "devilsadvocate",
        "9": "zombuul",
      },
    });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";

    if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (!engine.endNight(game).ok || !engine.endDay(game).ok) {
      return { ok: false, error: "day 1 did not end" };
    }

    if (!engine.startNight(game).ok) return { ok: false, error: "night 2 did not start" };

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "lunatic") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (engine.currentStep(game)?.roleId !== "lunatic") {
      return { ok: false, error: "the Lunatic does not wake" };
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");

  // The Lunatic picks seat 3 through the same command the dock sends; the
  // confirmation form is exercised by the other reveal cases.
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const current = store.state.night.queue.find((step) => !step.done && !step.skipped)!;

    const result = store.dispatch({
      id: "browser-lunatic-pick",
      type: "completeNightStep",
      payload: { key: current.key, targetIds: ["3"] },
    });

    if (result.status !== "allowed") throw new Error(JSON.stringify(result));
  });
  await settled();
  // The Exorcist acts before the Demon's wake. Choosing a seat that is not the
  // Demon leaves the wake, and its Lunatic card, intact.
  await page.waitForFunction(
    async () => {
      const { store } = await window.PG_MODULES();
      const current = store.state.night.queue.find((step) => !step.done && !step.skipped);

      return current?.roleId === "exorcist";
    },
    undefined,
    { timeout: 5000 },
  );
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const current = store.state.night.queue.find((step) => !step.done && !step.skipped)!;

    const result = store.dispatch({
      id: "browser-exorcist-miss",
      type: "completeNightStep",
      payload: { key: current.key, targetIds: ["2"] },
    });

    if (result.status !== "allowed") throw new Error(JSON.stringify(result));
  });
  await settled();
  await page.waitForFunction(
    async () => {
      const { store } = await window.PG_MODULES();
      const current = store.state.night.queue.find((step) => !step.done && !step.skipped);

      return current?.system === "lunatic" && Boolean(current.revealParts?.length);
    },
    undefined,
    { timeout: 5000 },
  );
  await settled();

  const position = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const queue = store.state.night.queue;
    const card = queue.find((step) => step.system === "lunatic");
    const demon = queue.find((step) => step.roleId === "zombuul");

    return {
      cardAfterDemonStep: Boolean(card && demon && queue.indexOf(card) < queue.indexOf(demon)),
      demonCarriesParts: Boolean(demon && demon.revealParts?.length),
    };
  });

  assert.equal(position.cardAfterDemonStep, true, "the card sits before the Demon's wake");
  assert.equal(position.demonCarriesParts, false, "the Demon's role step carries no payload");

  // The card is its own step; the dock opens its sheet and the sheet carries
  // the handoff button.
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').waitFor();
  await page.locator('[data-act="show-step-reveal"]').first().click();
  await page.locator("[data-player-card]").waitFor();
  assert.equal(
    await page.locator('[data-reveal-part="role"] [data-role-token="lunatic"]').count(),
    1,
    "the card shows the Lunatic token to the real Demon",
  );
  assert.equal(
    await page.locator('[data-reveal-part="player"]').count(),
    2,
    "the card points at the Lunatic and at the pick",
  );
  assert.match(await page.locator("[data-reveal-recipient]").innerText(), /Player 9/);
  await page.screenshot({ path: join(screenshots, "lunatic-card-390.png") });
  await hideAndReturnToHost();
  await page.locator("[data-player-card]").waitFor({ state: "detached" });
}

// A confirmation opened for one player must not execute that player when the
// day already recorded another execution behind the sheet.
async function executionConfirmRejectsStaleSelection() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(7);
  await route("/table");
  await finishNight();
  await page.locator('[data-act="dawn-dismiss"]').click();
  await page.locator('[data-seat-open="2"]').click();
  const playerSheet = page.locator("[data-player-sheet]");
  await playerSheet.waitFor();
  await playerSheet.locator('[data-act="table-rule"]').click();
  const rulePane = page.locator("[data-table-rule-sheet]");
  await rulePane.waitFor();
  await escapeAndReturnToHost();
  await rulePane.waitFor({ state: "hidden" });
  await playerSheet.waitFor();
  assert.equal(await playerSheet.isVisible(), true, "closing the rule returns to the player");
  await playerSheet.locator('[data-act="player-execute"]').click();
  const execute = page.locator('[data-table-dock] [data-act="execute"]');
  assert.equal(await execute.isEnabled(), true, "the selected player arms execution");
  await execute.click();
  await page.waitForSelector('[data-act="execute-confirm"]');
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const result = store.dispatch({
      id: "browser-stale-" + crypto.randomUUID(),
      type: "executeByDecision",
      payload: { playerId: "3" },
    });

    if (result.status !== "allowed") throw new Error(JSON.stringify(result));
  });
  await page.locator('[data-act="execute-confirm"]').click();
  await settled();

  const outcome = await page.evaluate(async () => {
    const { state } = (await window.PG_MODULES()).store;

    return {
      executed: state.day.execution?.playerId ?? null,
      selectedAlive: state.players["2"].alive,
    };
  });

  assert.deepEqual(
    outcome,
    { executed: "3", selectedAlive: true },
    "the stale selection is rejected and the recorded execution stays",
  );
}

async function seed(count: number, phase = "night") {
  const result = await page.evaluate(
    async ({ count, phase }) => {
      const model = (await window.PG_MODULES()).model;
      const engine = (await window.PG_MODULES()).engine;
      const store = (await window.PG_MODULES()).store;

      const seedBags = new Map([
        [
          7,
          {
            roles: ["chef", "empath", "fortuneteller", "undertaker", "virgin", "poisoner", "imp"],
            bluffs: ["washerwoman", "librarian", "monk"],
            drunkShownId: null,
          },
        ],
        [
          8,
          {
            roles: [
              "chef",
              "empath",
              "fortuneteller",
              "undertaker",
              "virgin",
              "butler",
              "poisoner",
              "imp",
            ],
            bluffs: ["washerwoman", "librarian", "monk"],
            drunkShownId: null,
          },
        ],
        [
          12,
          {
            roles: [
              "chef",
              "empath",
              "fortuneteller",
              "undertaker",
              "monk",
              "slayer",
              "mayor",
              "drunk",
              "saint",
              "poisoner",
              "scarletwoman",
              "imp",
            ],
            bluffs: ["soldier", "virgin", "ravenkeeper"],
            drunkShownId: "washerwoman",
          },
        ],
        // The fifteen-player pool from the console's demo deal: nine
        // Townsfolk, two Outsiders, three Minions and the Imp.
        [
          15,
          {
            roles: [
              "washerwoman",
              "librarian",
              "investigator",
              "chef",
              "empath",
              "fortuneteller",
              "undertaker",
              "monk",
              "ravenkeeper",
              "butler",
              "saint",
              "poisoner",
              "spy",
              "scarletwoman",
              "imp",
            ],
            bluffs: ["virgin", "slayer", "soldier"],
            drunkShownId: null,
          },
        ],
      ]);

      const game = model.createGame(count);
      const bag = seedBags.get(count);

      if (bag) Object.assign(game.setup, structuredClone(bag));

      const assignment = Object.fromEntries(
        game.order.map((id, index) => [id, game.setup.roles[index]]),
      );

      const result = engine.dealGame(game, { assignment });

      if (!result.ok) return result;
      game.order.forEach((id) => {
        game.players[id].name = id === "1" ? "Alice" : "Player " + id;
        game.players[id].claimed = phase !== "deal";
      });
      engine.autoSecrets(game);

      if (count === 12)
        game.setup.info.washerwoman = { forDrunk: true, roleId: "chef", pair: ["1", "2"] };

      if (phase !== "deal") {
        game.phase = "seat";
        const start = engine.startNight(game);

        if (!start.ok) return start;
      }

      const errors = model.validateState(game);

      if (errors.length) return { ok: false, errors };
      store.replaceState(game);
      dispatchEvent(new PopStateEvent("popstate"));

      return { ok: true };
    },
    { count, phase },
  );

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();
}

// The random tab lists the rolled bag by type and swaps one role for another
// legal role of the same type; picked cards in the role grid wear their team.
async function randomTabSwap() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/table");

  const configured = await page.evaluate(async () => {
    const { store, rules } = await window.PG_MODULES();

    return store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: {
            id: "bmr",
            name: "Bad Moon Rising",
            edition: "bmr",
            source: "official",
            roles: rules.BMR_ALL.slice(),
          },
          count: 8,
          resetRoster: true,
          phase: "setup",
          roles: [
            "grandmother",
            "sailor",
            "courtier",
            "gossip",
            "minstrel",
            "goon",
            "devilsadvocate",
            "po",
          ],
          bluffs: ["professor", "fool", "pacifist"],
          drunkShownId: null,
          lunaticShownId: null,
          evilTwinGoodId: null,
        },
      },
    });
  });

  assert.equal(configured.status, "allowed", JSON.stringify(configured));
  await route("/bag");
  await page.locator('[data-tab="random"]').click();
  assert.equal(await page.locator("[data-rolled]").count(), 8, "every rolled role is listed");
  assert.deepEqual(
    await page
      .locator("[data-rolled-team]")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-rolled-team"))),
    ["townsfolk", "outsider", "minion", "demon"],
    "the rolled roles are grouped by type",
  );

  await page.locator('[data-rolled="devilsadvocate"]').click();

  const minions = await page
    .locator("[data-swap-to]")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-swap-to")));

  assert.deepEqual(
    minions.sort(),
    ["assassin", "mastermind"],
    "the Godfather is not offered: it would need another Outsider",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "random-swap-390.png") });

  await page.locator('[data-rolled="sailor"]').click();
  assert.equal(
    await page.locator('[data-swap-from="devilsadvocate"]').count(),
    0,
    "one swap list is open at a time",
  );
  await page.locator('[data-swap-to="professor"]').click();

  const after = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const { setup } = store.state;

    return { roles: setup.roles.slice(), bluffs: setup.bluffs.slice() };
  });

  assert.ok(after.roles.includes("professor") && !after.roles.includes("sailor"));
  assert.equal(after.bluffs.length, 3, "the bluffs are refilled");
  assert.ok(!after.bluffs.includes("professor"), "an in-play role is no bluff");
  assert.ok(after.bluffs.includes("fool") && after.bluffs.includes("pacifist"));
  assert.equal(await page.locator("[data-swap-from]").count(), 0, "the swap list closes");
  assert.equal(await page.locator('[data-rolled="professor"]').count(), 1);
  await page.locator('[data-tab="manual"]').click();
  await page.locator('[data-act="undo"]').click();
  await page.waitForFunction(
    async () => (await window.PG_MODULES()).store.state.setup.roles.includes("sailor"),
    undefined,
    { timeout: 3000 },
  );

  assert.equal(await page.locator(".bag-role.is-on").count(), 8);
  assert.equal(
    await page.locator(".bag-role.is-on .bag-role-check").count(),
    8,
    "every picked card carries the team check",
  );
  assert.equal(await page.locator(".bag-role.is-off .bag-role-check").count(), 0);

  for (const [lang, title, team] of [
    ["en", "Rolled roles", "Townsfolk"],
    ["az", "Düşən rollar", "Şəhər sakinləri"],
    ["ru", "Выпавшие роли", "Горожане"],
  ] as const) {
    await page.evaluate((code) => localStorage.setItem("pg.lang", code), lang);
    await page.reload();
    await page.waitForSelector(".setup");
    await page.locator('[data-tab="random"]').click();
    assert.equal((await page.locator(".bag-random h3").innerText()).trim(), title);
    assert.equal(
      (await page.locator('[data-rolled-team="townsfolk"] h4').innerText()).trim(),
      team,
      `the team name is localized in ${lang}`,
    );
    await page.locator('[data-rolled="goon"]').click();
    assert.ok((await page.locator("[data-swap-to]").count()) > 0, `swaps render in ${lang}`);
    await overflow();
  }
}

// The circle is fixed during play (SYS-LIFECYCLE-02): the seat screen must not
// offer a reorder once the first night starts.
async function seatOrderIsFixedAfterStart() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(7);
  await route("/seat");
  await page.waitForSelector("[data-seat-locked]");
  assert.equal(
    await page.locator("[data-seat-locked]").count(),
    1,
    "night renders the locked seat screen",
  );
  assert.equal(
    await page.locator('[data-act="use"]').count(),
    0,
    "the locked screen offers no commit control",
  );

  const result = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const before = store.state.order.slice();

    const outcome = store.dispatch({
      type: "setOrder",
      payload: { order: before.slice().reverse() },
    });

    return { status: outcome.status, before, after: store.state.order.slice() };
  });

  assert.equal(result.status, "rejected", "the engine refuses a mid-game reorder");
  assert.deepEqual(result.after, result.before, "the circle is unchanged");
  await seed(7, "deal");
  await route("/seat");
  await page.waitForSelector(".seat-ring");
  assert.equal(await page.locator("[data-seat-locked]").count(), 0, "setup renders the ring");
  assert.equal(
    await page.locator('[data-act="use"]').count(),
    1,
    "setup offers the commit control",
  );
  // An in-flight interaction is announced again in the new UI language.
  await page.setViewportSize({ width: 1180, height: 844 });
  const seats = page.locator(".seat-item");
  const status = page.locator(".seat-status");
  const previousLang = await page.locator("html").getAttribute("lang");

  try {
    await chooseLanguage("ru");
    await seats.first().click();
    assert.match(await status.innerText(), /Выбрано место 1/);
    assert.match((await seats.first().getAttribute("aria-label")) ?? "", /Место 1/);
    await chooseLanguage("az");
    assert.match(await status.innerText(), /Yer 1 seçildi/);
    await seats.nth(1).click();
    assert.match(await status.innerText(), /Yer 1 ilə yer 2|Yer 2 indi/);
    await page.locator('[data-act="undo"]').click();
    assert.match(await status.innerText(), /geri alındı/);
  } finally {
    if (previousLang && (await page.locator("html").getAttribute("lang")) !== previousLang) {
      await chooseLanguage(previousLang);
    }

    await page.setViewportSize({ width: 390, height: 844 });
  }
}

// The night-one Minion introduction marks every Minion seat, and only then.
async function minionIntroHighlight() {
  await page.setViewportSize({ width: 390, height: 844 });

  const assertMarkedMinions = async (label: string, count: number) => {
    const { marked, minions } = await page.evaluate(async () => {
      const { rules, store } = await window.PG_MODULES();
      const state = store.state;

      return {
        marked: Array.from(document.querySelectorAll("[data-seat-minion-intro]"), (node) => ({
          id: node.getAttribute("data-seat-open"),
          mark: node.getAttribute("data-seat-minion-intro"),
        })),
        minions: state.order.filter((id) => {
          const roleId = state.players[id].roleId;

          return Boolean(roleId && rules.roleTeam(roleId) === "minion");
        }),
      };
    });

    assert.equal(minions.length, count, `the ${label} bag has ${count} Minions`);
    assert.deepEqual(
      marked.map((seat) => seat.mark),
      minions.map(() => "true"),
      `every marked seat carries data-seat-minion-intro="true": ${label}`,
    );
    assert.deepEqual(
      marked.map((seat) => seat.id).sort(),
      [...minions].sort(),
      `the marked seats are exactly the Minions: ${label}`,
    );
  };

  await seed(7);
  await route("/table");
  await assertMarkedMinions("one-Minion", 1);
  assert.match(
    (await page.locator('[data-seat-minion-intro="true"]').first().getAttribute("aria-label")) ??
      "",
    /приспешники|minions|qulluqçular/i,
    "the highlighted seat names the Minion introduction",
  );
  await completeStep();
  await settled();
  assert.equal(
    await page.locator("[data-seat-minion-intro]").count(),
    0,
    "the next step clears the Minion highlight",
  );

  await seed(12);
  await route("/table");
  await assertMarkedMinions("two-Minion", 2);

  await page.setViewportSize({ width: 1440, height: 900 });
}

// Night 2 of a 5-player Mayor game, with the Poisoner's step waiting. Night 1
// is completed with the Chef poisoned so the Mayor starts healthy.
async function seedMayorNight2() {
  const result = await page.evaluate(async () => {
    const model = (await window.PG_MODULES()).model;
    const engine = (await window.PG_MODULES()).engine;
    const store = (await window.PG_MODULES()).store;
    const assignment = { 1: "mayor", 2: "chef", 3: "empath", 4: "poisoner", 5: "imp" };
    const game = model.createGame(5);
    Object.entries(assignment).forEach(([id]) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 5;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;
    engine.completeStep(game, game.night.queue.find((step) => step.roleId === "poisoner")!.key, {
      targetIds: ["2"],
    });

    while (engine.currentStep(game))
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    engine.endNight(game);
    engine.endDay(game);
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();
}

// Night 2 of a 5-player game with the Imp's mandatory attack waiting.
async function seedImpAttackNight2() {
  const result = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();
    const assignment = { 1: "soldier", 2: "chef", 3: "empath", 4: "poisoner", 5: "imp" };
    const game = model.createGame(5);
    Object.entries(assignment).forEach(([id]) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 5;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const night = engine.endNight(game);

    if (!night.ok) return night;
    const day = engine.endDay(game);

    if (!day.ok) return day;
    const second = engine.startNight(game);

    if (!second.ok) return second;

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "imp") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(
    await page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();

      return engine.currentStep(store.state)?.roleId ?? null;
    }),
    "imp",
    "the Imp's attack waits",
  );
  await settled();
}

// Night 2 of an 8-player Bad Moon Rising game with the Po's step waiting.
async function seedPoNight2(charged = false) {
  const result = await page.evaluate(async (charged) => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "chambermaid",
      2: "courtier",
      3: "sailor",
      4: "gossip",
      5: "devilsadvocate",
      6: "po",
      7: "tinker",
      8: "exorcist",
    };

    const game = model.createGame(8);
    game.script = {
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };
    game.scriptId = "bmr";
    Object.entries(assignment).forEach(([id]) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 8;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = ["fool", "moonchild", "grandmother"];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const night = engine.endNight(game);

    if (!night.ok) return night;

    if (charged) game.players["6"].used.poNoOne = true;
    const day = engine.endDay(game);

    if (!day.ok) return day;
    const second = engine.startNight(game);

    if (!second.ok) return second;

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "po") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  }, charged);

  assert.equal(result.ok, true, JSON.stringify(result));
  assert.equal(
    await page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();

      return engine.currentStep(store.state)?.roleId ?? null;
    }),
    "po",
    "the Po's step waits",
  );
  await settled();
}

// Night 2 of a 5-player game where the healthy Soldier is the Imp's target:
// the attack is blocked and the preview must show a prevented death.
async function seedSoldierNight() {
  const result = await page.evaluate(async () => {
    const model = (await window.PG_MODULES()).model;
    const engine = (await window.PG_MODULES()).engine;
    const store = (await window.PG_MODULES()).store;
    const assignment = { 1: "soldier", 2: "chef", 3: "empath", 4: "poisoner", 5: "imp" };
    const game = model.createGame(5);
    Object.entries(assignment).forEach(([id]) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 5;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    engine.endNight(game);
    engine.endDay(game);

    while (engine.currentStep(game)!.roleId !== "imp") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();
}

// Night 2 of a 7-player Mayor game. P2 is already dead, the Monk
// protects P3 tonight, and P5 is a healthy Soldier. All three are valid Mayor
// replacements, but a dead or protected replacement must not die.
async function seedMayorRedirectTargets(demon: "imp" | "vigormortis" = "imp") {
  const result = await page.evaluate(async (demon) => {
    const model = (await window.PG_MODULES()).model;
    const engine = (await window.PG_MODULES()).engine;
    const store = (await window.PG_MODULES()).store;

    const assignment = {
      1: "mayor",
      2: "chef",
      3: "empath",
      4: "monk",
      5: "soldier",
      6: "poisoner",
      7: demon,
    };

    const game = model.createGame(7);
    Object.entries(assignment).forEach(([id]) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 7;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = ["washerwoman", "librarian", "investigator"];

    if (demon === "vigormortis") {
      game.script = {
        id: "custom-mayor-vigormortis",
        name: "Mayor and Vigormortis",
        source: "file",
        edition: "custom",
        roles: [...game.setup.roles, ...game.setup.bluffs],
      };
      game.scriptId = game.script.id;
    }

    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    let start = engine.startNight(game);

    if (!start.ok) return start;
    engine.completeStep(game, game.night.queue.find((step) => step.roleId === "poisoner")!.key, {
      targetIds: ["5"],
    });

    while (engine.currentStep(game)) {
      const step = engine.currentStep(game)!;

      if (step.roleId === "imp") engine.completeStep(game, step.key, { targetIds: ["2"] });
      else window.fixtureSkip(engine, game, step.key, "browser check");
    }

    engine.endNight(game);
    // P2 died away from a night wake: the Imp does not wake on night 1, so the
    // host records the death before night 2 begins.
    engine.kill(game, "2", "test");
    engine.endDay(game);
    start = engine.startNight(game);

    if (!start.ok) return start;
    engine.completeStep(game, game.night.queue.find((step) => step.roleId === "poisoner")!.key, {
      targetIds: ["2"],
    });
    engine.completeStep(game, game.night.queue.find((step) => step.roleId === "monk")!.key, {
      targetIds: ["3"],
    });
    const current = engine.currentStep(game);

    if (!current || current.roleId !== demon)
      return { ok: false, errors: [{ code: "step", message: String(current && current.roleId) }] };
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  }, demon);

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();
}

// Night 1 of a 7-player Fortune Teller game, stopped on the Fortune Teller step
// with a known red herring so the self-target read is deterministic.
async function seedFortuneTellerNight() {
  const result = await page.evaluate(async () => {
    const model = (await window.PG_MODULES()).model;
    const engine = (await window.PG_MODULES()).engine;
    const store = (await window.PG_MODULES()).store;

    const assignment = {
      1: "fortuneteller",
      2: "chef",
      3: "empath",
      4: "monk",
      5: "soldier",
      6: "poisoner",
      7: "imp",
    };

    const game = model.createGame(7);
    Object.entries(assignment).forEach(([id]) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 7;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = ["washerwoman", "librarian", "investigator"];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.setup.herringId = "3";
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;

    while (engine.currentStep(game)!.roleId !== "fortuneteller") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const current = engine.currentStep(game);

    if (!current || current.roleId !== "fortuneteller")
      return { ok: false, errors: [{ code: "step", message: String(current && current.roleId) }] };
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();
}

// Night 1 of an 8-player Bad Moon Rising game, stopped on the Lunatic step.
// The Lunatic is shown the Po, the same Demon as the real Demon.
async function seedLunaticNight(independentBluffs = true) {
  const result = await page.evaluate(async (independentBluffs) => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "lunatic",
      2: "exorcist",
      3: "courtier",
      4: "gambler",
      5: "gossip",
      6: "grandmother",
      7: "assassin",
      8: "po",
    };

    const game = model.createGame(8);
    game.scriptId = "bmr";
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };
    Object.entries(assignment).forEach(([id]) => {
      game.players[id].name = "Player " + id;
    });
    game.setup.count = 8;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [...rules.BMR_ALL]
      .filter(
        (id) =>
          !game.setup.roles.includes(id) &&
          ["townsfolk", "outsider"].includes(rules.roleTeam(id) ?? ""),
      )
      .slice(0, 3);
    game.setup.lunaticShownId = "po";

    if (independentBluffs) game.setup.lunaticBluffs = ["exorcist", "courtier", "gambler"];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;

    while (engine.currentStep(game)!.roleId !== "lunatic") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const current = engine.currentStep(game);

    if (!current || current.roleId !== "lunatic")
      return { ok: false, errors: [{ code: "step", message: String(current && current.roleId) }] };
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  }, independentBluffs);

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();
}

// with seat 1 already dead, so the picker must not offer that seat.
async function seedSnakeCharmerNight() {
  const result = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "clockmaker",
      2: "dreamer",
      3: "snakecharmer",
      4: "artist",
      5: "mutant",
      6: "witch",
      7: "fanggu",
    };

    const game = model.createGame(7);
    game.scriptId = "snv";
    // The script catalog is not exposed to the harness; the edition flag is
    // what routes the night into the Sects & Violets queue.
    game.script = {
      ...game.script,
      id: "snv",
      name: "Sects and Violets",
      edition: "snv",
      roles: [...rules.SNV_ALL],
    };
    Object.entries(assignment).forEach(([id]) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 7;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [...rules.SNV_ALL]
      .filter((id) => !game.setup.roles.includes(id))
      .slice(0, 3);
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.players["1"].alive = false;
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;

    while (engine.currentStep(game)!.roleId !== "snakecharmer") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const current = engine.currentStep(game);

    if (!current || current.roleId !== "snakecharmer")
      return { ok: false, errors: [{ code: "step", message: String(current && current.roleId) }] };
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();
}

// The Evil Twin holder is dead but keeps the ability through the living
// Vigormortis, and the Storyteller has not chosen the other Twin yet. The night
// gate must offer the choice in the dock, not only in the manual-correction
// menu (Evil Twin r3323, Vigormortis r3318).
async function seedRetainedTwinNight() {
  const result = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "clockmaker",
      2: "dreamer",
      3: "snakecharmer",
      4: "mathematician",
      5: "artist",
      6: "eviltwin",
      7: "vigormortis",
      8: "oracle",
    };

    const game = model.createGame(8);
    game.scriptId = "snv";
    game.script = {
      ...game.script,
      id: "snv",
      name: "Sects and Violets",
      edition: "snv",
      roles: [...rules.SNV_ALL],
    };
    Object.entries(assignment).forEach(([id]) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 8;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [...rules.SNV_ALL]
      .filter((id) => !game.setup.roles.includes(id))
      .slice(0, 3);
    game.setup.evilTwinGoodId = "artist";
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;
    // The Vigormortis killed the Evil Twin. The death record is the shape the
    // engine writes, so the retention predicate accepts it.
    game.players["6"].alive = false;
    game.deaths.push({
      id: "browser-evil-twin-death",
      playerId: "6",
      roleId: "eviltwin",
      cause: "demon",
      phase: "night",
      number: 1,
      at: new Date().toISOString(),
      impaired: false,
      livingBefore: 8,
      demon: true,
      ability: "vigormortis",
    });
    // The other Twin is the Storyteller's pending choice, and every step is
    // resolved so the partner gate is the only reason the night cannot end.
    game.players["5"].alive = false;
    game.setup.evilTwinPlayerId = null;
    game.setup.evilTwinGoodPlayerId = null;

    for (const step of game.night.queue) {
      step.done = true;
      step.skipped = true;
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();
}

async function finishNight() {
  for (let i = 0; i < 30; i++) {
    if (await page.locator('[data-act="end-night"]').count()) {
      await page.locator('[data-act="end-night"]').click();

      return;
    }

    const targets = page.locator("[data-target]:not(:disabled)");

    if (await targets.count()) {
      const mode = await page.evaluate(async () => {
        const { state } = (await window.PG_MODULES()).store;
        const { currentStep } = (await window.PG_MODULES()).engine;

        return currentStep(state)!.targetMode;
      });

      await targets.nth(0).click();

      if (mode === "two") await page.locator("[data-target]:not(:disabled)").nth(1).click();
    }

    const complete = page.locator('[data-act="complete"]');
    assert.equal(await complete.isEnabled(), true, "night step should be completable");
    await complete.click();
    const roleChoice = page.locator('[data-bmr-decision="role"] select:visible');

    if (await roleChoice.count()) {
      const value = await roleChoice
        .locator("option")
        .evaluateAll((options) =>
          options
            .map((option) => (option instanceof HTMLOptionElement ? option.value : ""))
            .find(Boolean),
        );

      if (value) await roleChoice.selectOption(value);
    }

    const given = page.locator("select[data-given]:visible");

    if (await given.count()) {
      const value = await given
        .locator("option")
        .evaluateAll((options) =>
          options
            .map((option) => (option instanceof HTMLOptionElement ? option.value : ""))
            .find(Boolean),
        );

      if (value) await given.selectOption(value);
    }

    const confirm = page.locator('[data-act="step-confirm"]');
    assert.equal(await confirm.isEnabled(), true, "the step sheet should be confirmable");
    await confirm.click();
  }

  throw new Error("Night did not end");
}

/** Opens the step sheet from the dock and confirms the prepared step. */
async function completeStep() {
  const complete = page.locator('[data-act="complete"]');
  await complete.click();
  const confirm = page.locator('[data-act="step-confirm"]');

  if (await confirm.count()) await confirm.click();
}

async function notesInputStaysCompact() {
  if (!(await page.locator("[data-notes]").count())) {
    await route("/table");
    await seed(7, "night");
    await openTableMenu();
  }

  const intermediate = "n2000:" + "x".repeat(1994);
  const final = "n4000:" + "x".repeat(3994);
  await page.locator("[data-notes]").fill(intermediate);
  await page.waitForFunction(
    async (expected) => (await window.PG_MODULES()).store.state.notes === expected,
    intermediate,
  );
  await page.locator("[data-notes]").fill(final);
  await page.waitForFunction(
    async (expected) => (await window.PG_MODULES()).store.state.notes === expected,
    final,
  );

  const measured = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const applied = Object.values(store.state.applied);
    const isStringValue = (value: unknown): value is string => typeof value === "string";

    return {
      bytes: (localStorage.getItem("pg.game.v4") ?? "").length,
      compact: applied.every((entry) => isStringValue(entry.identity)),
      intermediate: JSON.stringify(store.state.applied).includes("n2000:"),
    };
  });

  assert.ok(measured.bytes < 2_000_000, "4000 notes stay compact: " + measured.bytes);
  assert.equal(measured.compact, true, "applied entries use compact identities");
  assert.equal(measured.intermediate, false, "applied entries keep no intermediate text");
  await page.locator("[data-notes]").fill("Browser verification");
  await page.waitForFunction(() => {
    const raw = localStorage.getItem("pg.game.v4");

    return raw ? JSON.parse(raw).notes === "Browser verification" : false;
  });

  const persisted = await page.evaluate(() => {
    const raw = localStorage.getItem("pg.game.v4");

    return raw ? JSON.parse(raw).notes : null;
  });

  assert.equal(persisted, "Browser verification", "the 4000 character edit is saved");
}

// Issue #467: on a phone the scenario picker and the composition summary must
// follow the player-count header, before the preset and manual pickers.
async function activeGameRedeal() {
  await page.setViewportSize({ width: 320, height: 640 });
  const original = (await page.locator("html").getAttribute("lang")) ?? "ru";

  try {
    for (const lang of ["ru", "en", "az"]) {
      await seed(7);
      await route("/bag");
      await chooseLanguage(lang);
      setUiLang(lang);

      for (const phase of ["night", "day"]) {
        if (phase === "day") {
          const result = await page.evaluate(async () => {
            const { store, engine } = await window.PG_MODULES();
            const game = structuredClone(store.state);

            for (const step of game.night.queue) {
              step.done = true;
              step.skipped = true;
            }

            return engine.endNight(game).ok && store.replaceState(game).ok;
          });

          assert.equal(result, true);
          await route("/bag");
        }

        const before = await page.evaluate(() => localStorage.getItem("pg.game.v4"));
        const deal = page.locator('[data-act="deal"]');
        await deal.waitFor();
        assert.equal(await deal.isDisabled(), true, lang + " " + phase + ": no redeal action");
        assert.equal(await deal.getAttribute("aria-describedby"), "redeal-blocked");
        assert.equal(
          await page.locator("[data-redeal-blocked]").innerText(),
          t("bag.redealBlocked"),
        );

        const rejected = await page.evaluate(async () => {
          const { store } = await window.PG_MODULES();

          return store.dispatch({ type: "dealGame", payload: {} });
        });

        assert.equal(rejected.status, "rejected");
        assert.equal("errorCode" in rejected ? rejected.errorCode : null, "error.47");
        assert.equal(await page.evaluate(() => localStorage.getItem("pg.game.v4")), before);
      }

      await seed(7, "deal");
      await route("/bag");
      const deal = page.locator('[data-act="deal"]');
      await deal.waitFor();
      assert.equal(await deal.isEnabled(), true, lang + ": redeal remains allowed during setup");
      assert.equal(await page.locator("[data-redeal-blocked]").count(), 0);
      await deal.click();
      assert.equal(await deal.textContent(), t("confirm"));
    }
  } finally {
    await chooseLanguage(original);
    setUiLang(original);
    await page.setViewportSize({ width: 390, height: 844 });
  }
}

async function denseTableLabels() {
  const original = (await page.locator("html").getAttribute("lang")) ?? "ru";

  const make = async (count: number, lang: string) => {
    const result = await page.evaluate(
      async ({ count, lang }) => {
        const { model, engine, store } = await window.PG_MODULES();

        const rolesByCount = new Map([
          [5, ["chef", "empath", "soldier", "poisoner", "imp"]],
          [7, ["chef", "empath", "fortuneteller", "undertaker", "virgin", "poisoner", "imp"]],
          [
            9,
            [
              "chef",
              "empath",
              "fortuneteller",
              "undertaker",
              "virgin",
              "butler",
              "saint",
              "poisoner",
              "imp",
            ],
          ],
          [
            15,
            [
              "washerwoman",
              "librarian",
              "investigator",
              "chef",
              "empath",
              "fortuneteller",
              "undertaker",
              "monk",
              "ravenkeeper",
              "butler",
              "saint",
              "poisoner",
              "spy",
              "scarletwoman",
              "imp",
            ],
          ],
        ]);

        const game = model.createGame(count);
        game.setup.roles = rolesByCount.get(count)!;
        game.setup.count = count;
        game.setup.bluffs = count > 6 ? ["slayer", "mayor", "soldier"] : [];

        const assignment = Object.fromEntries(
          game.order.map((id, index) => [id, game.setup.roles[index]]),
        );

        const dealt = engine.dealGame(game, { assignment });

        if (!dealt.ok) return dealt;

        for (const id of game.order) {
          game.players[id].name =
            (lang === "ru"
              ? "Александр Александрович "
              : lang === "az"
                ? "Məhəmməd Əbdüləziz oğlu "
                : "Alexander Christopher ") + id;
          game.players[id].claimed = true;
        }

        engine.autoSecrets(game);
        game.phase = "seat";
        const started = engine.startNight(game);

        if (!started.ok) return started;

        while (engine.currentStep(game)?.system) {
          const current = engine.currentStep(game)!;
          const confirmed = engine.completeStep(game, current.key, {});

          if (!confirmed.ok) return confirmed;
        }

        return { ok: store.replaceState(game).ok, step: engine.currentStep(store.state)?.roleId };
      },
      { count, lang },
    );

    assert.equal(result.ok, true, JSON.stringify(result));
    assert.equal("step" in result ? result.step : null, "poisoner");
    await route("/table");
    await chooseLanguage(lang);

    if (count === 15) {
      const bottom = page.locator('[data-target][data-id="8"]');
      await bottom.scrollIntoViewIfNeeded();
      await bottom.click();
      assert.equal(await bottom.getAttribute("aria-pressed"), "true");
      await bottom.click();
      assert.equal(await bottom.getAttribute("aria-pressed"), "false");
    }

    await page.locator('[data-target][data-id="4"]').click();
    await page.locator('[data-act="complete"]').click();
    await page.locator('[data-act="step-confirm"]').click();
    await page.waitForSelector('[data-seat-open="4"] [data-seat-badge="poison"]');
  };

  const geometry = async (count: number, label: string) => {
    const measured = await page.evaluate(() => {
      const stage = document.querySelector<HTMLElement>("[data-table-stage]")!;
      stage.scrollLeft = 0;

      const labels = Array.from(stage.querySelectorAll<HTMLElement>("[data-seat-name]"), (node) =>
        node.parentElement!.getBoundingClientRect(),
      );

      const expectedLimit = innerWidth >= 620 ? "170px" : "92px";

      const labelLimits = Array.from(stage.querySelectorAll<HTMLElement>("[data-seat-name]")).every(
        (node) =>
          getComputedStyle(node.parentElement!).getPropertyValue("--seat-label-limit").trim() ===
          expectedLimit,
      );

      const overlaps: string[] = [];

      for (let i = 0; i < labels.length; i++)
        for (let j = i + 1; j < labels.length; j++) {
          const a = labels[i]!,
            b = labels[j]!;

          if (
            a.left < b.right - 2 &&
            a.right > b.left + 2 &&
            a.top < b.bottom - 2 &&
            a.bottom > b.top + 2
          )
            overlaps.push(i + 1 + "/" + (j + 1));
        }

      const clipped = labels.filter(
        (rect) => rect.left < -0.5 || rect.right > innerWidth + 0.5,
      ).length;

      const oversize = Array.from(stage.querySelectorAll<HTMLElement>("[data-seat-badge]")).filter(
        (node) => {
          const rect = node.getBoundingClientRect(),
            label = node
              .closest("[data-seat-open]")!
              .querySelector("[data-seat-name]")!
              .parentElement!.getBoundingClientRect();

          return rect.left < label.left - 0.5 || rect.right > label.right + 0.5;
        },
      ).length;

      return {
        count: labels.length,
        labelLimits,
        stageWidth: stage.clientWidth,
        scrollWidth: stage.scrollWidth,
        overlaps,
        clipped,
        oversize,
      };
    });

    assert.equal(measured.count, count, label);
    assert.equal(measured.labelLimits, true, label + " uses the declared responsive caption token");
    assert.equal(measured.scrollWidth, measured.stageWidth, label + " has no sideways scroll");
    assert.deepEqual(measured.overlaps, [], label + " labels do not overlap");
    assert.equal(measured.clipped, 0, label + " labels fit the viewport");
    assert.equal(measured.oversize, 0, label + " status badges wrap inside labels");
  };

  try {
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });

      for (const lang of ["ru", "en", "az"]) {
        await make(15, lang);
        await geometry(15, width + " " + lang + " night");
        await page.locator('[data-seat-open="8"]').scrollIntoViewIfNeeded();

        const bottom = await page.locator('[data-seat-open="8"]').evaluate((node) => {
          const rect = node.getBoundingClientRect();

          return document
            .elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
            ?.closest("[data-seat-open]")
            ?.getAttribute("data-seat-open");
        });

        assert.equal(bottom, "8", "bottom seat stays reachable without horizontal scroll");

        const day = await page.evaluate(async () => {
          const { engine, store } = await window.PG_MODULES();
          const game = structuredClone(store.state);

          for (const step of game.night.queue)
            if (!step.done) {
              step.done = true;
              step.skipped = true;
            }

          return engine.endNight(game).ok && store.replaceState(game).ok;
        });

        assert.equal(day, true);
        await route("/table");
        await geometry(15, width + " " + lang + " day");

        for (const count of [5, 7, 9]) {
          await make(count, lang);
          await geometry(count, width + " " + lang + " ordinary " + count + " seats");
        }
      }
    }
  } finally {
    await chooseLanguage(original);
    await page.setViewportSize({ width: 390, height: 844 });
  }
}

async function mobileBagOrder() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const tops = await page.evaluate(() => {
    const top = (selector: string) =>
      Math.round(document.querySelector(selector)?.getBoundingClientRect().top ?? -1);

    return {
      count: top("#bag-composition"),
      script: top('[aria-labelledby="bag-script"]'),
      composition: top('[aria-labelledby="bag-composition-left"]'),
      tabs: top(".bag-tabs"),
    };
  });

  assert.ok(
    tops.script > tops.count,
    `the scenario card follows the count: ${JSON.stringify(tops)}`,
  );
  assert.ok(
    tops.composition > tops.script,
    `the composition card follows the scenario card: ${JSON.stringify(tops)}`,
  );
  assert.ok(
    tops.tabs > tops.composition,
    `the pickers follow the composition: ${JSON.stringify(tops)}`,
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "mobile-bag-order-390.png") });
}

// Every bundled scenario is production-ready, so neither the bag editor nor
// the picker may show a maturity badge.
async function officialScriptsAreNotBeta() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  for (const id of ["tb", "bmr", "snv", "alvsal", "chatastrophe", "comradedemon"]) {
    assert.doesNotMatch(
      (await page.locator(`[data-scenario="${id}"]`).innerText()) ?? "",
      /beta|бета/i,
      `${id} has no beta badge in the bag editor`,
    );
  }

  await page.locator('[data-act="script"]').click();
  await page.waitForSelector(".script-modal");

  for (const id of ["tb", "bmr", "snv", "alvsal", "chatastrophe", "comradedemon"]) {
    const label = page.locator(`input[name="script-pick"][value="${id}"]`).locator("..");
    assert.doesNotMatch(
      await label.innerText(),
      /beta|бета/i,
      `${id} has no beta badge in the picker`,
    );
  }

  await escapeAndReturnToHost();
  await settled();
}

// Chatastrophe and Comrade Demon are selectable sandbox scenarios: their
// published rosters appear in the bag editor and a manual bag can start.
async function communityScenariosSetup() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");
  await page.waitForSelector(".setup");

  const count = await page.evaluate(
    async () => (await window.PG_MODULES()).store.state.setup.count,
  );

  for (let current = count; current > 5; current -= 1) {
    await page.locator('[data-count="-1"]').click();
  }

  for (let current = count; current < 5; current += 1) {
    await page.locator('[data-count="1"]').click();
  }

  const scenarios = [
    {
      id: "chatastrophe",
      name: "Chatastrophe",
      roster: 12,
      unsupported: ["highpriestess", "amnesiac", "goblin", "yaggababble", "lleech"],
      bag: ["savant", "artist", "fisherman", "cerenovus", "lleech"],
    },
    {
      id: "comradedemon",
      name: "Comrade Demon",
      roster: 13,
      unsupported: ["noble", "nightwatchman", "lilmonsta"],
      bag: ["investigator", "empath", "dreamer", "spy", "pukka"],
    },
  ] as const;

  for (const scenario of scenarios) {
    await page.locator('[data-act="script"]').click();
    await page.waitForSelector(".script-modal");
    await page.locator(`input[name="script-pick"][value="${scenario.id}"]`).check();
    await page.locator('[data-act="apply-script"]').click();
    await page.waitForSelector(".script-modal", { state: "detached" });
    assert.match(
      await page.locator(".setup-brand small").innerText(),
      new RegExp(scenario.name, "i"),
      `${scenario.name} is the active scenario`,
    );
    await page.locator('[data-tab="manual"]').click();
    assert.equal(
      await page.locator(".bag-role").count(),
      scenario.roster,
      `${scenario.name} lists its published roster`,
    );

    for (const id of scenario.unsupported) {
      const role = page.locator(`.bag-role[data-role="${id}"]`);
      assert.equal(await role.count(), 1, `${scenario.name} offers unsupported ${id}`);
      assert.ok((await role.innerText()).trim().length > 0, `${id} renders its official data`);
    }

    while (await page.locator(".bag-role.is-on").count()) {
      await page.locator(".bag-role.is-on").first().click();
    }

    for (const id of scenario.bag) {
      const role = page.locator(`.bag-role[data-role="${id}"]`);
      await role.scrollIntoViewIfNeeded();
      await role.click();
    }

    if (scenario.id === "comradedemon") {
      assert.equal(await page.locator('[data-act="deal"]').isDisabled(), true);
      await page.locator("[data-revolutionary-pair-select]").selectOption("5");
      await page.locator("[data-revolutionary-consent]").check();
      assert.equal(await page.locator("[data-revolutionary-confirm]").isDisabled(), false);
      await page.locator('[data-count="1"]').click();
      assert.equal(
        await page.locator("[data-revolutionary-consent]").isChecked(),
        false,
        "5+6 cannot inherit consent from 5+1",
      );
      assert.equal(await page.locator("[data-revolutionary-confirm]").isDisabled(), true);
      await page.locator('[data-count="-1"]').click();
      await page.locator("[data-revolutionary-pair-select]").selectOption("1");
      assert.equal(await page.locator("[data-revolutionary-confirm]").isDisabled(), true);
      await page.locator("[data-revolutionary-consent]").check();
      await page.locator("[data-revolutionary-confirm]").click();
      await page.locator("[data-revolutionary-pair]").waitFor();
    }

    await page.waitForFunction(() => {
      const button = document.querySelector<HTMLButtonElement>('[data-act="deal"]');

      return button !== null && !button.disabled;
    });
    assert.equal(
      await page.locator(".bag-selected .bag-token").count(),
      5,
      `${scenario.name} accepts a five-player manual bag`,
    );
    await overflow();
  }

  // Sentinel +/-1 and the Lil' Monsta token must agree in the validator,
  // bag counters, home setup summary, and an actual same-team swap.
  const shifted = [
    {
      script: "chatastrophe",
      roles: ["highpriestess", "amnesiac", "drunk", "goblin", "lleech"],
      counters: ["2/2", "1/1", "1/1", "1/1"],
      from: "highpriestess",
      to: "artist",
    },
    {
      script: "chatastrophe",
      roles: ["highpriestess", "amnesiac", "artist", "savant", "goblin", "lleech"],
      counters: ["4/4", "0/0", "1/1", "1/1"],
      from: "savant",
      to: "fisherman",
    },
    {
      script: "comradedemon",
      roles: ["noble", "dreamer", "moonchild", "spy", "marionette"],
      counters: ["2/2", "1/1", "2/2", "0/0"],
      from: "noble",
      to: "empath",
    },
  ] as const;

  for (const fixture of shifted) {
    const configured = await page.evaluate(async (fixture) => {
      const { store, scripts } = await window.PG_MODULES();

      const script =
        fixture.script === "chatastrophe"
          ? scripts.chatastropheScript()
          : scripts.comradeDemonScript();

      return store.dispatch({
        type: "bagUpdate",
        payload: {
          patch: {
            script,
            count: fixture.roles.length,
            resetRoster: true,
            roles: [...fixture.roles],
            bluffs: [],
            drunkShownId: [...fixture.roles].includes("drunk") ? "fisherman" : null,
          },
        },
      });
    }, fixture);

    assert.equal(configured.status, "allowed");
    await page.locator('[data-tab="manual"]').click();
    assert.deepEqual(
      await page.locator("[data-team-group] [data-team-count] b").allTextContents(),
      [...fixture.counters],
    );

    if (
      fixture.script === "comradedemon" &&
      !(await page.locator("[data-revolutionary-pair]").count())
    ) {
      await page.locator("[data-revolutionary-pair-select]").selectOption("1");
      await page.locator("[data-revolutionary-consent]").check();
      await page.locator("[data-revolutionary-confirm]").click();
      await page.locator("[data-revolutionary-pair]").waitFor();
    }

    assert.equal(await page.locator('[data-act="deal"]').isEnabled(), true);
    await page.evaluate(() => {
      history.pushState(null, "", "/pocket/");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForSelector('body[data-route="home"]');
    assert.deepEqual((await page.locator("dl dd").allTextContents()).slice(-4), [
      ...fixture.counters,
    ]);
    await route("/bag");
    await page.locator('[data-tab="random"]').click();
    await page.locator(`[data-rolled="${fixture.from}"]`).click();
    await page.locator(`[data-swap-to="${fixture.to}"]`).click();
    await page.locator('[data-tab="manual"]').click();
    assert.deepEqual(
      await page.locator("[data-team-group] [data-team-count] b").allTextContents(),
      [...fixture.counters],
    );

    if (
      fixture.script === "comradedemon" &&
      !(await page.locator("[data-revolutionary-pair]").count())
    ) {
      await page.locator("[data-revolutionary-pair-select]").selectOption("1");
      await page.locator("[data-revolutionary-consent]").check();
      await page.locator("[data-revolutionary-confirm]").click();
      await page.locator("[data-revolutionary-pair]").waitFor();
    }

    assert.equal(await page.locator('[data-act="deal"]').isEnabled(), true);
    await overflow();
  }

  await page.locator('[data-act="deal"]').click();
  await page.waitForFunction(() => document.body.dataset.route === "player");
  assert.ok((await page.locator(".player-view").count()) > 0, "the scenario starts the deal");

  const started = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return {
      id: store.state.script?.id,
      manualOnly: store.state.script?.manualOnly,
      phase: store.state.phase,
      queue: store.state.night.queue.length,
      pair: store.state.setup.revolutionary?.pair,
      teams: store.state.setup.revolutionary?.pair.map((id) => store.state.players[id]?.team),
    };
  });

  assert.deepEqual(started.pair, ["1", "2"]);
  assert.equal(started.teams?.[0], started.teams?.[1]);
  assert.equal(started.id, "comradedemon", "a community scenario starts as the active script");
  assert.equal(started.manualOnly, false, "a community scenario is automatic");
  assert.equal(started.phase, "deal");
  assert.equal(started.queue, 0);
  await overflow();
  await route("/bag");
  await page.locator("[data-revolutionary-remove]").waitFor();
  assert.equal(
    await page.locator("[data-revolutionary-remove]").isDisabled(),
    true,
    "consent is locked once roles are dealt",
  );
}

// The role sheet exposes both community scenario rosters; unsupported
// characters show their official catalog text without a fake tips entry.
async function communityScenariosSheet() {
  await page.setViewportSize({ width: 390, height: 844 });
  await sheetRouteFor(page, "/sheet/en");

  for (const scenario of [
    { id: "chatastrophe", count: 13, role: "goblin" },
    { id: "comradedemon", count: 15, role: "lilmonsta" },
  ]) {
    await page.locator(`[data-scenario="${scenario.id}"]`).click();
    await page.waitForFunction(
      (count) => document.querySelectorAll(".sheet-role").length === count,
      scenario.count,
    );
    assert.equal(
      await page.locator(`.sheet-role[data-role-id="${scenario.role}"]`).count(),
      1,
      `${scenario.id} lists ${scenario.role}`,
    );
    assert.ok(
      (
        (await page.locator(`.sheet-role[data-role-id="${scenario.role}"]`).innerText()) ?? ""
      ).trim().length > 0,
      `${scenario.role} shows its official data`,
    );
    assert.equal(
      await page.locator(`[data-role-tips="${scenario.role}"]`).count(),
      1,
      `${scenario.role} has its tips button`,
    );
  }

  await overflow();
}

// #481: the scenario must survive a reload as the active script, offer
// its three recommended bags, and expose the Balloonist's +0/+1 Outsider
// choice at 390 px.
async function alVsAlScenarioPersists() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");
  await page.waitForSelector(".setup");
  await page.locator('[data-act="script"]').click();
  await page.waitForSelector(".script-modal");
  await page.locator('input[name="script-pick"][value="alvsal"]').check();
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator('[data-act="apply-script"]').click();
  await page.waitForSelector(".script-modal", { state: "detached" });
  assert.match(await page.locator(".setup-brand small").innerText(), /AL VS AL 2\.3/i);

  await page.locator('[data-tab="recommended"]').click();
  assert.equal(await page.locator(".bag-preset-card").count(), 3, "three AL VS AL bags");
  // The third ("Pressure") bag holds the Balloonist at every count.
  await page.locator(".bag-preset-card [data-apply]").nth(2).click();
  await page.waitForSelector(".bag-status.is-ok");
  assert.equal(
    await page.locator('[data-balloonist="1"]').count(),
    1,
    "the Balloonist's +1 Outsider choice is offered",
  );
  assert.equal(await page.locator('[data-act="deal"]').isDisabled(), false);

  await page.reload();
  await page.waitForSelector(".setup");
  assert.match(
    await page.locator(".setup-brand small").innerText(),
    /AL VS AL 2\.3/i,
    "the scenario survives a reload",
  );
  await settled();
}

// #816 F-07: the custom manual picker and pool editor list all 92 implemented
// characters, including the twenty carousel roles, while official scripts stay
// scoped to their own role pool.
async function alVsAlSurfacesBag() {
  await page.setViewportSize({ width: 390, height: 844 });

  const custom = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const script = {
      id: "custom-alvsal-surfaces",
      name: "Custom surfaces",
      edition: "custom",
      source: "file",
      roles: ["chef", "empath", "monk", "poisoner", "imp"],
    };

    const roles = ["chef", "empath", "monk", "poisoner", "imp"];

    const result = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: { script, count: 5, resetRoster: true, phase: "setup", roles, bluffs: [] },
      },
    });

    return result.status;
  });

  assert.equal(custom, "allowed", "the custom script seeds cleanly");
  await route("/bag");
  await page.locator('[data-tab="manual"]').click();
  assert.equal(
    await page.locator(".bag-role").count(),
    92,
    "the custom manual picker lists all 92 implemented characters",
  );

  for (const id of ["harpy", "marionette", "alhadikhia", "general"]) {
    assert.equal(
      await page.locator(`.bag-role[data-role="${id}"]`).count(),
      1,
      `the custom manual picker offers ${id}`,
    );
  }

  const harpy = page.locator('.bag-role[data-role="harpy"]');
  await harpy.scrollIntoViewIfNeeded();
  await harpy.click();

  const picked = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return { roles: store.state.setup.roles.slice(), pool: store.state.script.roles.slice() };
  });

  assert.ok(picked.roles.includes("harpy"), "the custom picker adds Harpy to the bag");
  assert.ok(picked.pool.includes("harpy"), "the custom picker adds Harpy to the pool");

  await page.locator('[data-act="edit-pool"]').click();
  assert.equal(
    await page.locator(".bag-role").count(),
    92,
    "the custom pool editor lists all 92 implemented characters",
  );
  const pooledHarpy = page.locator('.bag-role[data-role="harpy"]');
  await pooledHarpy.scrollIntoViewIfNeeded();
  await pooledHarpy.click();
  const marionette = page.locator('.bag-role[data-role="marionette"]');
  await marionette.scrollIntoViewIfNeeded();
  await marionette.click();

  const pooled = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return { roles: store.state.setup.roles.slice(), pool: store.state.script.roles.slice() };
  });

  assert.equal(pooled.pool.includes("harpy"), false, "the pool editor removes Harpy");
  assert.equal(pooled.roles.includes("harpy"), false, "removing from the pool drops the bag pick");
  assert.equal(pooled.pool.includes("marionette"), true, "the pool editor adds Marionette");

  const official = await page.evaluate(async () => {
    const { store, scripts } = await window.PG_MODULES();

    const result = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: scripts.alVsAlScript(),
          count: 7,
          resetRoster: true,
          phase: "setup",
          roles: ["marionette", "chef", "empath", "dreamer", "savant", "seamstress", "alhadikhia"],
          bluffs: ["alsaahir", "fisherman", "general"],
          marionetteShownId: "librarian",
        },
      },
    });

    return result.status;
  });

  assert.equal(official, "allowed", "the official AL VS AL script seeds cleanly");
  await route("/bag");
  await page.locator('[data-tab="manual"]').click();
  assert.equal(
    await page.locator(".bag-role").count(),
    24,
    "an official script picker stays scoped to its 24 roles",
  );
  assert.equal(
    await page.locator('.bag-role[data-role="monk"]').count(),
    0,
    "the official AL VS AL picker does not offer an off-script role",
  );
}

// #816 F-09: the home first-night list follows the active script's roster for
// AL VS AL and custom scripts instead of printing the Trouble Brewing order.
async function alVsAlSurfacesHome() {
  await page.setViewportSize({ width: 390, height: 844 });

  const openHome = async () => {
    await page.evaluate(() => {
      history.pushState(null, "", "/pocket/");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForFunction(() => document.body.dataset.route === "home");
    await settled();
  };

  const nightIds = () =>
    page.evaluate(() => {
      const byName = new Map((window.PG?.roles ?? []).map((role) => [role.name, role.id]));

      return [...document.querySelectorAll('section[aria-labelledby="home-night"] ol li')].map(
        (node) => {
          const name =
            node.querySelector(":scope > span:nth-child(3) > span")?.textContent?.trim() ?? "";

          return byName.get(name) ?? name;
        },
      );
    });

  const seeded = await page.evaluate(async () => {
    const { store, scripts } = await window.PG_MODULES();

    const result = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: scripts.alVsAlScript(),
          count: 7,
          resetRoster: true,
          phase: "setup",
          roles: ["marionette", "chef", "empath", "dreamer", "savant", "seamstress", "alhadikhia"],
          bluffs: ["alsaahir", "fisherman", "general"],
          marionetteShownId: "librarian",
        },
      },
    });

    return result.status;
  });

  assert.equal(seeded, "allowed", "the AL VS AL state seeds cleanly");
  await openHome();
  assert.deepEqual(
    await nightIds(),
    [
      "marionette",
      "poisoner",
      "harpy",
      "librarian",
      "investigator",
      "chef",
      "empath",
      "dreamer",
      "seamstress",
      "balloonist",
      "bountyhunter",
      "spy",
      "general",
    ],
    "home shows the AL VS AL first-night order",
  );

  const custom = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const result = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: {
            id: "custom-home-order",
            name: "Custom home order",
            edition: "custom",
            source: "file",
            roles: ["chef", "empath", "soldier", "poisoner", "imp"],
          },
          count: 5,
          resetRoster: true,
          phase: "setup",
          roles: ["chef", "empath", "soldier", "poisoner", "imp"],
          bluffs: [],
        },
      },
    });

    return result.status;
  });

  assert.equal(custom, "allowed", "the custom single-edition script seeds cleanly");
  await openHome();
  assert.deepEqual(
    await nightIds(),
    ["poisoner", "chef", "empath"],
    "home shows the custom script's own first-night order",
  );
}

// #816 F-10: /help names every supported role and the current carousel roles in
// RU, EN and AZ without leaving raw system.* keys in the night orders.
async function alVsAlSurfacesHelp() {
  await page.setViewportSize({ width: 390, height: 844 });

  const expected = {
    ru: {
      harpy: "Гарпия",
      marionette: "Марионетка",
      alhadikhia: "Аль-Адихия",
      general: "Генерал",
    },
    en: { harpy: "Harpy", marionette: "Marionette", alhadikhia: "Al-Hadikhia", general: "General" },
    az: {
      harpy: "Harpiya",
      marionette: "Marionetka",
      alhadikhia: "Əl-Hadixiya",
      general: "General",
    },
  } as const;

  const seeded = await page.evaluate(async () => {
    const { store, scripts } = await window.PG_MODULES();

    const result = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: scripts.alVsAlScript(),
          count: 7,
          resetRoster: true,
          phase: "setup",
          roles: ["marionette", "chef", "empath", "dreamer", "savant", "seamstress", "alhadikhia"],
          bluffs: ["alsaahir", "fisherman", "general"],
          marionetteShownId: "librarian",
        },
      },
    });

    return result.status;
  });

  assert.equal(seeded, "allowed", "the AL VS AL state seeds cleanly");
  await route("/help");
  await page.waitForSelector(".help");

  const setHelpLang = async (lang: string) => {
    if ((await page.evaluate(() => document.documentElement.lang)) === lang) return;
    await page.locator("header .lang-switch").selectOption(lang);
    await page.waitForFunction((code) => document.documentElement.lang === code, lang);
    await page.waitForSelector(".help");
    await settled();
  };

  const initialLang = await page.evaluate(() => document.documentElement.lang);

  try {
    for (const lang of ["ru", "en", "az"] as const) {
      await setHelpLang(lang);
      await page.waitForSelector(".help");
      await settled();
      const names = expected[lang];
      const text = await page.locator(".help").innerText();
      assert.doesNotMatch(text, /\bsystem\.[a-z]/i, lang + ": /help shows no raw system.* keys");
      assert.equal(
        await page.locator(".help-role").count(),
        92,
        lang + ": /help lists all 92 implemented roles",
      );
      const roles = await page.locator(".help-roles").innerText();

      for (const id of ["harpy", "marionette", "alhadikhia", "general"] as const) {
        assert.ok(roles.includes(names[id]), `${lang}: /help names ${id} as ${names[id]}`);
      }

      const orders = page.locator(".help-order");
      const first = await orders.nth(0).innerText();
      const other = await orders.nth(1).innerText();

      const positions = [names.marionette, names.harpy, names.general].map((name) =>
        first.indexOf(name),
      );

      assert.ok(
        positions.every((index) => index >= 0),
        lang + ": the first-night list names the carousel roles",
      );
      assert.ok(
        positions[0]! < positions[1]! && positions[1]! < positions[2]!,
        lang + ": the first-night list keeps the AL VS AL order",
      );
      assert.ok(
        other.includes(names.alhadikhia),
        lang + ": the other-night list names Al-Hadikhia",
      );
    }
  } finally {
    await setHelpLang(initialLang);
  }
}

// #481: the Al-Hadikhia's three live or die choices are recorded through the
// step sheet, and the engine applies the deaths from them.
async function alHadikhiaChoices() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { store, engine } = await window.PG_MODULES();

    const script = {
      id: "carousel-alhadikhia-browser",
      name: "Carousel Al-Hadikhia",
      edition: "custom",
      source: "file",
      roles: ["alhadikhia", "chef", "empath", "soldier", "poisoner"],
    };

    const roles = ["alhadikhia", "chef", "empath", "soldier", "poisoner"];

    const bag = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: { script, count: 5, resetRoster: true, phase: "setup", roles, bluffs: [] },
      },
    });

    if (bag.status !== "allowed") return { error: "bag", bag };

    const start = store.dispatch({
      type: "startGame",
      payload: {
        options: {
          assignment: {
            "1": "alhadikhia",
            "2": "chef",
            "3": "empath",
            "4": "soldier",
            "5": "poisoner",
          },
        },
      },
    });

    if (start.status !== "allowed") return { error: "start", start };
    const steps = Array.from(store.state.night.queue);

    for (const step of steps) {
      if (step.done || step.skipped) continue;
      const payload: ExternalRecord = { key: step.key };

      if (step.roleId === "poisoner") payload.targetIds = ["2"];
      else if (
        (step.roleId === "chef" || step.roleId === "empath") &&
        engine.infoForStep(store.state, step).needsChoice
      )
        payload.given = {
          kind: "number",
          value: engine.infoForStep(store.state, step).options?.[0],
        };
      const done = store.dispatch({ type: "completeNightStep", payload });

      if (done.status !== "allowed") return { error: "step " + (step.roleId || step.system), done };
    }

    for (const type of ["endNight", "endDay"]) {
      const phase = store.dispatch({ type, payload: {} });

      if (phase.status !== "allowed") return { error: type, phase };
    }

    // Night two opens on the Poisoner and the Empath; the Al-Hadikhia wakes
    // after them. Complete the earlier steps so the sheet shows its choices.
    for (;;) {
      const step = store.state.night.queue.find((entry) => !entry.done && !entry.skipped);

      if (!step || step.roleId === "alhadikhia") break;
      const payload: ExternalRecord = { key: step.key };

      if (step.roleId === "poisoner") payload.targetIds = ["3"];
      else if (step.roleId === "empath") {
        const info = engine.infoForStep(store.state, step);

        if (info.needsChoice) payload.given = { kind: "number", value: info.options?.[0] };
      } else return { error: "unexpected night step " + (step.roleId || step.system), step };
      const done = store.dispatch({ type: "completeNightStep", payload });

      if (done.status !== "allowed") return { error: "night two", done };
    }

    return { error: null };
  });

  assert.equal(seeded.error, null, JSON.stringify(seeded));

  await route("/table");
  await page.locator('[data-target][data-id="2"]').click();
  await page.locator('[data-target][data-id="3"]').click();
  await page.locator('[data-target][data-id="5"]').click();
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector("[data-alhadikhia-choices]");
  await page.locator('[data-alhadikhia-die="2"]').click();
  await page.locator('[data-alhadikhia-live="3"]').click();
  await page.locator('[data-alhadikhia-live="5"]').click();
  assert.equal(
    await page.locator('[data-alhadikhia-die="2"]').getAttribute("aria-pressed"),
    "true",
    "the die choice is pressed",
  );

  const selectedBg = await page
    .locator('[data-alhadikhia-die="2"]')
    .evaluate((el) => getComputedStyle(el).backgroundColor);

  const idleBg = await page
    .locator('[data-alhadikhia-live="2"]')
    .evaluate((el) => getComputedStyle(el).backgroundColor);

  assert.notEqual(selectedBg, idleBg, "the chosen option is visibly filled");
  assert.match(
    (await page.locator('[data-act="step-no-one"]').innerText()) ?? "",
    /никого|no one/i,
    "the no-one button is translated",
  );
  await page.locator('[data-act="step-confirm"]').click();
  await settled();

  const after = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return {
      alive: ["2", "3", "5"].map((id) => store.state.players[id]?.alive),
      choices: store.state.night.queue.find((step) => step.roleId === "alhadikhia")?.liveChoices,
      secret: store.state.log.filter((entry) => entry.title === "Аль-Хадикха: итог").length,
    };
  });

  assert.deepEqual(after.alive, [false, true, true], "the recorded choices decide who dies");
  assert.deepEqual(after.choices, { "2": false, "3": true, "5": true });
  assert.equal(after.secret, 1, "the host sees the secret outcome line");
  await page.screenshot({ path: join(screenshots, "alhadikhia-choices-390.png") });
}

async function harpyMadness() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { store, engine } = await window.PG_MODULES();

    const script = {
      id: "carousel-harpy-browser",
      name: "Carousel Harpy",
      edition: "custom",
      source: "file",
      roles: ["harpy", "chef", "empath", "soldier", "imp"],
    };

    const roles = ["harpy", "chef", "empath", "soldier", "imp"];

    const bag = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: { script, count: 5, resetRoster: true, phase: "setup", roles, bluffs: [] },
      },
    });

    if (bag.status !== "allowed") return { error: "bag", bag };

    const start = store.dispatch({
      type: "startGame",
      payload: {
        options: {
          assignment: {
            "1": "harpy",
            "2": "chef",
            "3": "empath",
            "4": "soldier",
            "5": "imp",
          },
        },
      },
    });

    if (start.status !== "allowed") return { error: "start", start };

    // The Harpy step queues its private card, so refetch the queue after
    // every completion instead of walking a snapshot.
    for (;;) {
      const step = store.state.night.queue.find((entry) => !entry.done && !entry.skipped);

      if (!step) break;
      const payload: ExternalRecord = { key: step.key };

      if (step.roleId === "harpy") payload.targetIds = ["2", "3"];
      else if (step.roleId === "imp") payload.targetIds = ["4"];
      else if (
        (step.roleId === "chef" || step.roleId === "empath") &&
        engine.infoForStep(store.state, step).needsChoice
      )
        payload.given = {
          kind: "number",
          value: engine.infoForStep(store.state, step).options?.[0],
        };
      const done = store.dispatch({ type: "completeNightStep", payload });

      if (done.status !== "allowed") return { error: "step " + (step.roleId || step.system), done };
    }

    const night = store.dispatch({ type: "endNight", payload: {} });

    if (night.status !== "allowed") return { error: "endNight", night };

    return { error: null, phase: store.state.phase };
  });

  assert.equal(seeded.error, null, JSON.stringify(seeded));
  assert.equal(seeded.phase, "day");
  await route("/table");
  await openDayHelp();
  const card = page.locator('[data-madness-player="2"]');
  await card.waitFor();
  assert.equal(await card.getAttribute("data-madness-status"), "pending");
  assert.match(
    await card.innerText(),
    /убедить|must convince|inandırmalıdır/i,
    "the Harpy condition is translated",
  );
  await card.locator('[data-madness-kill="3"]').click();
  assert.equal(
    await card.locator('[data-madness-kill="3"]').getAttribute("aria-pressed"),
    "true",
    "the chosen kill is pressed",
  );

  const selectedBg = await card
    .locator('[data-madness-kill="3"]')
    .evaluate((el) => getComputedStyle(el).backgroundColor);

  const idleBg = await card
    .locator('[data-madness-kill="2"]')
    .evaluate((el) => getComputedStyle(el).backgroundColor);

  assert.notEqual(selectedBg, idleBg, "the chosen kill is visibly filled");
  await card
    .locator('[data-madness-reason="2"]')
    .fill("The first player did not call the second evil.");
  await card.locator('[data-madness-action="harpy"]').click();
  await page.waitForFunction(
    async () => !(await window.PG_MODULES()).store.state.players["3"].alive,
  );

  const after = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const effect = store.state.effects.find((candidate) => candidate.madness === "harpy");
    const panel = document.querySelector('[data-madness-player="2"]');

    return {
      penalty: effect?.decidedPenalty,
      kills: effect?.decidedKillIds,
      execution: store.state.day.execution,
      firstAlive: store.state.players["2"].alive,
      secondAlive: store.state.players["3"].alive,
      status: panel ? panel.getAttribute("data-madness-status") : null,
    };
  });

  assert.equal(after.penalty, "kill");
  assert.deepEqual(after.kills, ["3"]);
  assert.equal(after.firstAlive, true, "the first player lives when only the second is killed");
  assert.equal(after.secondAlive, false);
  assert.equal(after.execution, null, "the Harpy kill is not the day's execution");
  assert.equal(after.status, "killed");
  await page.screenshot({ path: join(screenshots, "harpy-madness-390.png") });
}

async function alsaahirGuess() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { store, engine } = await window.PG_MODULES();

    const script = {
      id: "carousel-alsaahir-browser",
      name: "Carousel Alsaahir",
      edition: "custom",
      source: "file",
      roles: ["alsaahir", "chef", "empath", "poisoner", "imp"],
    };

    const roles = ["alsaahir", "chef", "empath", "poisoner", "imp"];

    const bag = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: { script, count: 5, resetRoster: true, phase: "setup", roles, bluffs: [] },
      },
    });

    if (bag.status !== "allowed") return { error: "bag", bag };

    const start = store.dispatch({
      type: "startGame",
      payload: {
        options: {
          assignment: {
            "1": "alsaahir",
            "2": "chef",
            "3": "empath",
            "4": "poisoner",
            "5": "imp",
          },
        },
      },
    });

    if (start.status !== "allowed") return { error: "start", start };

    for (;;) {
      const step = store.state.night.queue.find((entry) => !entry.done && !entry.skipped);

      if (!step) break;
      const payload: ExternalRecord = { key: step.key };

      if (step.roleId === "poisoner") payload.targetIds = ["2"];
      else if (step.roleId === "imp") payload.targetIds = ["3"];
      else if (
        (step.roleId === "chef" || step.roleId === "empath") &&
        engine.infoForStep(store.state, step).needsChoice
      )
        payload.given = {
          kind: "number",
          value: engine.infoForStep(store.state, step).options?.[0],
        };
      const done = store.dispatch({ type: "completeNightStep", payload });

      if (done.status !== "allowed") return { error: "step " + (step.roleId || step.system), done };
    }

    const night = store.dispatch({ type: "endNight", payload: {} });

    if (night.status !== "allowed") return { error: "endNight", night };

    return { error: null, phase: store.state.phase };
  });

  assert.equal(seeded.error, null, JSON.stringify(seeded));
  assert.equal(seeded.phase, "day");
  await route("/table");

  if (!(await page.locator("[data-alsaahir-panel]").count())) {
    if (await page.locator('[data-act="dawn-dismiss"]').count())
      await page.locator('[data-act="dawn-dismiss"]').click();
    await openDayHelp();
  }

  const panel = page.locator("[data-alsaahir-panel]");
  await panel.waitFor();
  await panel.locator('[data-alsaahir-player="4"]').selectOption("minion");
  await panel.locator('[data-alsaahir-player="5"]').selectOption("demon");
  await panel.locator('[data-act="alsaahir-guess"]').click();
  await page.waitForFunction(
    async () => (await window.PG_MODULES()).store.state.winner?.reason === "alsaahir",
  );

  const after = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return {
      team: store.state.winner?.team,
      reason: store.state.winner?.reason,
      guess: store.state.log.filter((entry) => entry.title.startsWith("Аль-Сахир")).length,
    };
  });

  assert.equal(after.team, "good", "a correct Alsaahir guess makes good win");
  assert.equal(after.reason, "alsaahir");
  assert.equal(after.guess, 1, "the public guess is recorded once");
  await page.screenshot({ path: join(screenshots, "alsaahir-guess-390.png") });
}

async function marionetteSetup() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const script = {
      id: "carousel-marionette-browser",
      name: "Carousel Marionette",
      edition: "custom",
      source: "file",
      roles: ["chef", "marionette", "imp", "empath", "soldier", "mayor"],
    };

    const roles = ["chef", "marionette", "imp", "empath", "soldier"];

    const bag = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: { script, count: 5, resetRoster: true, phase: "setup", roles, bluffs: [] },
      },
    });

    if (bag.status !== "allowed") return { error: "bag", bag };

    return { error: null };
  });

  assert.equal(seeded.error, null, JSON.stringify(seeded));
  await route("/bag");
  const token = page.locator('[data-marionette-role="mayor"]');
  await token.waitFor();
  await token.click();
  assert.equal(
    await page.evaluate(
      async () => (await window.PG_MODULES()).store.state.setup.marionetteShownId,
    ),
    "mayor",
    "the Storyteller chooses the good character the Marionette sees",
  );

  const started = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return store.dispatch({
      type: "startGame",
      payload: {
        options: {
          assignment: {
            "1": "chef",
            "2": "marionette",
            "3": "imp",
            "4": "empath",
            "5": "soldier",
          },
        },
      },
    });
  });

  assert.equal(started.status, "allowed", JSON.stringify(started));

  const after = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const player = store.state.players["2"];

    return { role: player.roleId, shown: player.shownRoleId, team: player.team };
  });

  assert.equal(after.role, "marionette", "the Marionette keeps the real Minion role");
  assert.equal(after.shown, "mayor", "the Marionette sees the chosen good character");
  assert.equal(after.team, "evil", "the Marionette is evil in the host data");
  await page.screenshot({ path: join(screenshots, "marionette-setup-390.png") });
}

async function marionetteFirstNight() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const roles = [
      "librarian",
      "investigator",
      "chef",
      "empath",
      "dreamer",
      "savant",
      "seamstress",
      "sweetheart",
      "barber",
      "recluse",
      "drunk",
      "poisoner",
      "spy",
      "baron",
      "bountyhunter",
      "general",
      "balloonist",
      "alsaahir",
      "fisherman",
      "banshee",
      "plaguedoctor",
      "harpy",
      "marionette",
      "alhadikhia",
    ];

    const script = {
      id: "alvsal",
      name: "AL VS AL 2.3",
      edition: "custom",
      source: "official",
      author: "Ekin",
      roles,
    };

    const bag = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script,
          count: 7,
          resetRoster: true,
          roles: ["marionette", "chef", "empath", "dreamer", "savant", "seamstress", "alhadikhia"],
          bluffs: ["alsaahir", "fisherman", "general"],
          marionetteShownId: "librarian",
        },
      },
    });

    if (bag.status !== "allowed") return { error: "bag", bag };

    const started = store.dispatch({
      type: "startGame",
      payload: {
        options: {
          assignment: {
            "1": "marionette",
            "2": "alhadikhia",
            "3": "chef",
            "4": "empath",
            "5": "dreamer",
            "6": "savant",
            "7": "seamstress",
          },
        },
      },
    });

    if (started.status !== "allowed") return { error: "start", started };
    const state = store.state;

    return {
      error: null,
      hasMinionInfo: state.night.queue.some((step) => step.system === "minioninfo"),
      librarianActor:
        state.night.queue.find((step) => step.roleId === "librarian")?.actorId ?? null,
      marionetteId:
        state.night.queue.find((step) => step.system === "demoninfo")?.marionetteId ?? null,
    };
  });

  assert.equal(seeded.error, null, JSON.stringify(seeded));
  assert.equal(seeded.hasMinionInfo, false, "the Marionette alone has no minion-info wake");
  assert.equal(seeded.librarianActor, "1", "the Marionette wakes as the shown Librarian");
  assert.equal(seeded.marionetteId, "1", "the Demon's step names the Marionette player");
  await route("/table");
  await settled();
  await page.locator('[data-act="complete"]').click();
  await settled();
  await page.locator('[data-act="show-info"]').click();
  await page.waitForSelector("[data-info-marionette]");
  assert.match(
    await page.locator("[data-info-marionette]").innerText(),
    /Игрок 1|Player 1/,
    "the Demon card identifies the Marionette seat",
  );
  await page.screenshot({ path: join(screenshots, "marionette-first-night-390.png") });
  await hideAndReturnToHost();
  await page.locator("[data-console]").waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem("pg.table-handoff.active")), null);
}

async function savedCustomBagRestoresPool() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/table");

  const configured = await page.evaluate(async () => {
    const { store, rules } = await window.PG_MODULES();

    return store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: {
            id: "custom-draft",
            name: "Saved custom pool",
            edition: "custom",
            source: "manual",
            author: "Browser regression",
            roles: rules.ALL_ROLES.slice(),
            manualOnly: false,
          },
          count: 5,
          resetRoster: true,
          phase: "setup",
          roles: ["chef", "empath", "soldier", "poisoner", "imp"],
          bluffs: [],
          drunkShownId: null,
          lunaticShownId: null,
          evilTwinGoodId: null,
        },
      },
    });
  });

  assert.equal(configured.status, "allowed", JSON.stringify(configured));
  await route("/bag");
  await page.locator('[data-tab="manual"]').click();

  const saved = await page.evaluate(async () => {
    const { state } = (await window.PG_MODULES()).store;

    return { script: structuredClone(state.script), roles: state.setup.roles.slice() };
  });

  await page.locator('[data-act="library"]').click();
  await page.locator('[data-act="export-library"]').focus();
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => document.activeElement?.matches('[data-act="import-library"]')),
    true,
    "keyboard navigation reaches library import",
  );
  await page.locator("[data-library-name]").fill("Same-ID custom bag regression");
  await page.locator('[data-act="save-bag"]').click();
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>("[data-library-name]")?.value === "",
  );

  const savedBagId = await page.evaluate(() => {
    const library = JSON.parse(localStorage.getItem("pg.library.v1") || "{}");

    // SAFETY: the custom bag was just saved under that exact name.
    return library.bags.find(
      (bag: { name: string }) => bag.name === "Same-ID custom bag regression",
    ).id as string;
  });

  await page.locator('[data-act="close-library"]').last().click();
  await page.locator('[data-act="edit-pool"]').click();
  await page.locator('.bag-role[data-role="chef"]').click();
  assert.equal(
    await page.evaluate(async () =>
      (await window.PG_MODULES()).store.state.script.roles.includes("chef"),
    ),
    false,
    "editing the pool removes a role from the saved bag without changing the script ID",
  );
  await page.locator('[data-act="library"]').click();
  await page.locator(`[data-load-bag="${savedBagId}"]`).click();

  const restored = await page.evaluate(async () => {
    const { state } = (await window.PG_MODULES()).store;

    return { script: structuredClone(state.script), roles: state.setup.roles.slice() };
  });

  assert.deepEqual(
    restored,
    saved,
    "loading a same-ID custom bag restores its pool and selected roles",
  );
  await page.waitForSelector("[data-library-name]", { state: "detached" });
  await page.reload();
  await page.waitForSelector(".setup");
  assert.deepEqual(
    await page.evaluate(async () => {
      const { state } = (await window.PG_MODULES()).store;

      return { script: structuredClone(state.script), roles: state.setup.roles.slice() };
    }),
    saved,
    "the restored custom pool and bag survive a reload",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "restored-custom-bag-390.png") });
  await page.setViewportSize({ width: 1280, height: 900 });
  await overflow();
  await page.screenshot({ path: join(screenshots, "restored-custom-bag-1280.png") });

  const previousLibrary = await page.evaluate(() => localStorage.getItem("pg.library.v1"));
  assert.ok(previousLibrary);
  // SAFETY: `previousLibrary` is the serialized library this check just wrote.
  const library = JSON.parse(previousLibrary) as { bags: { id: string; name: string }[] };
  const template = library.bags.find((bag) => bag.id === savedBagId);
  assert.ok(template);

  const bags = Array.from({ length: 200 }, (_, i) => ({
    ...template,
    id: `capacity-${i}`,
    name: `Saved bag ${i}`,
  }));

  await page.locator('[data-act="library"]').click();
  await page.locator("[data-library-file]").setInputFiles({
    name: "full-library.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({ ...library, format: "pocket-grimoire-library", version: 1, bags }),
    ),
  });
  await page.locator('[data-load-bag="capacity-199"]').waitFor({ state: "attached" });
  const nameInput = page.locator("[data-library-name]");
  await nameInput.fill("One more bag");
  await page.locator('[data-act="save-bag"]').click();
  assert.match(
    await page.locator('[aria-labelledby="library-title"] [role="alert"]').innerText(),
    /200/,
  );
  assert.equal(await nameInput.inputValue(), "One more bag");
  await page.reload();
  await page.locator('[data-act="library"]').click();
  assert.deepEqual(
    await page
      .locator("[data-load-bag]")
      .evaluateAll((buttons) => buttons.map((button) => button.dataset.loadBag)),
    bags.map((bag) => bag.id),
    "rejecting the 201st bag preserves every saved ID after reload",
  );
  const damaged = '{"bags":';
  await page.evaluate((raw) => localStorage.setItem("pg.library.v1", raw), damaged);
  await page.reload();
  await page.locator('[data-act="library"]').click();

  const backupFile = {
    name: "last-good-library.json",
    mimeType: "application/json",
    buffer: Buffer.from(
      JSON.stringify({
        format: "pocket-grimoire-library",
        version: 1,
        ...JSON.parse(previousLibrary),
      }),
    ),
  };

  await page.locator("[data-library-file]").setInputFiles(backupFile);
  await page.locator(`[data-load-bag="${savedBagId}"]`).waitFor({ state: "attached" });
  assert.equal(
    await page.evaluate(
      (raw) =>
        Object.keys(localStorage).some(
          (key) => key.startsWith("pg.library.v1.broken.") && localStorage.getItem(key) === raw,
        ),
      damaged,
    ),
    true,
    "a confirmed import keeps the damaged original",
  );
  const changed = '{"pools":';
  await page.evaluate((raw) => localStorage.setItem("pg.library.v1", raw), changed);
  await page.locator("[data-library-file]").setInputFiles(backupFile);
  await page.locator('[aria-labelledby="library-title"] [role="alert"]').waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("pg.library.v1")), changed);
  await page.locator("[data-library-file]").setInputFiles(backupFile);
  await page.locator(`[data-load-bag="${savedBagId}"]`).waitFor({ state: "attached" });
  const restoredBytes = await page.evaluate(() => localStorage.getItem("pg.library.v1"));
  await page.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = async function () {
      File.prototype.text = read;
      const text = await read.call(this);

      return new Promise<string>((resolve) => {
        document.body.dataset.pendingLibrary = "yes";
        window.addEventListener("release-library-file", () => resolve(text), { once: true });
      });
    };
  });
  await page.locator("[data-library-file]").setInputFiles({
    ...backupFile,
    buffer: Buffer.from(JSON.stringify({ format: "pocket-grimoire-library", version: 1, bags })),
  });
  await page.waitForSelector("body[data-pending-library]");
  await escapeAndReturnToHost();
  await page.waitForSelector('[aria-labelledby="library-title"]', { state: "detached" });
  await page.evaluate(() => window.dispatchEvent(new Event("release-library-file")));
  await settled();
  assert.equal(
    await page.evaluate(() => localStorage.getItem("pg.library.v1")),
    restoredBytes,
    "closing the library discards an unfinished import",
  );
  await page.reload();
}

async function mixedScriptDiagnostics() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const unsupported = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: {
            id: "custom-mixed-manual",
            name: "Mixed manual fallback",
            edition: "custom",
            source: "file",
            manualOnly: true,
            roles: [
              "fanggu",
              "scarletwoman",
              "monk",
              "chef",
              "empath",
              "soldier",
              "clockmaker",
              "ravenkeeper",
              "oracle",
              "tealady",
            ],
          },
          count: 7,
          resetRoster: true,
          phase: "setup",
          roles: ["monk", "chef", "empath", "soldier", "clockmaker", "scarletwoman", "fanggu"],
          bluffs: ["ravenkeeper", "oracle", "tealady"],
        },
      },
    });
  });

  assert.equal(unsupported.status, "allowed", JSON.stringify(unsupported));
  await page.locator('[data-tab="manual"]').click();
  assert.equal(
    await page.locator('[data-mixed-mode="manual"]').count(),
    1,
    "the explicit manual fallback is shown",
  );

  const certified = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: {
            id: "custom-mixed-proof",
            name: "Mixed proof",
            edition: "custom",
            source: "file",
            roles: [
              "soldier",
              "monk",
              "sailor",
              "courtier",
              "clockmaker",
              "poisoner",
              "imp",
              "ravenkeeper",
              "oracle",
              "tealady",
            ],
          },
          count: 7,
          resetRoster: true,
          phase: "setup",
          roles: ["soldier", "monk", "sailor", "courtier", "clockmaker", "poisoner", "imp"],
          bluffs: ["ravenkeeper", "oracle", "tealady"],
        },
      },
    });
  });

  assert.equal(certified.status, "allowed", JSON.stringify(certified));
  await route("/bag");
  await page.locator('[data-tab="manual"]').click();
  assert.equal(
    await page.locator('[data-mixed-mode="automatic"]').count(),
    1,
    "a certified pool is shown as automatic",
  );
  assert.equal(
    await page.locator("[data-manual-only]").isChecked(),
    false,
    "the manual fallback is off for a certified pool",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "mixed-script-390.png") });

  const started = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const result = store.dispatch({
      type: "startGame",
      payload: {
        options: {
          assignment: {
            "1": "soldier",
            "2": "monk",
            "3": "sailor",
            "4": "courtier",
            "5": "clockmaker",
            "6": "poisoner",
            "7": "imp",
          },
        },
      },
    });

    return {
      status: result.status,
      roles: store.state.night.queue.map((step) => step.roleId || step.system),
    };
  });

  assert.equal(started.status, "allowed", JSON.stringify(started));
  assert.deepEqual(started.roles, [
    "minioninfo",
    "demoninfo",
    "sailor",
    "poisoner",
    "courtier",
    "clockmaker",
  ]);
  await route("/table");
  await overflow();
  await page.screenshot({ path: join(screenshots, "mixed-script-table-390.png") });
}

async function verifiedJinxDiagnostics() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/table");

  const configured = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: {
            id: "custom-verified-jinx",
            name: "Verified jinx",
            edition: "custom",
            source: "file",
            roles: [
              "fanggu",
              "scarletwoman",
              "soldier",
              "monk",
              "chef",
              "empath",
              "clockmaker",
              "klutz",
              "oracle",
              "tealady",
              "ravenkeeper",
            ],
          },
          count: 7,
          resetRoster: true,
          phase: "setup",
          roles: ["fanggu", "scarletwoman", "soldier", "monk", "chef", "empath", "klutz"],
          bluffs: ["clockmaker", "oracle", "tealady"],
        },
      },
    });
  });

  assert.equal(configured.status, "allowed", JSON.stringify(configured));
  await route("/bag");
  await page.locator('[data-tab="manual"]').click();
  assert.equal(
    await page.locator('[data-mixed-mode="automatic"]').count(),
    1,
    "a verified jinxed pool is automatic",
  );
  assert.equal(
    await page.locator('[data-interaction="jinx:fanggu+scarletwoman"]').count(),
    0,
    "the verified pair is not listed as a gap",
  );

  const started = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const result = store.dispatch({
      type: "startGame",
      payload: {
        options: {
          assignment: {
            "1": "fanggu",
            "2": "scarletwoman",
            "3": "soldier",
            "4": "monk",
            "5": "chef",
            "6": "empath",
            "7": "klutz",
          },
        },
      },
    });

    return { status: result.status, queue: store.state.night.queue.length };
  });

  assert.equal(started.status, "allowed", JSON.stringify(started));
  assert.ok(started.queue > 0, "the composed night queue is reachable");
  await overflow();
  await page.screenshot({ path: join(screenshots, "verified-jinx-390.png") });
}

async function playerBubbleVoting() {
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 844 });
    await seed(7);
    await page.evaluate(async () => {
      const { store, engine } = await window.PG_MODULES();
      const game = structuredClone(store.state);

      while (engine.currentStep(game)) {
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser vote controls");
      }

      engine.endNight(game);
      game.players["3"].alive = false;
      store.replaceState(game);
    });
    await route("/table");
    await page.locator('[data-seat-open="2"]').click();
    assert.equal(
      await page.locator("[data-vote-count]").count(),
      1,
      "a player bubble offers a vote count",
    );
    await page.locator("[data-vote-count]").fill("8");
    await page.keyboard.press("Enter");
    assert.equal(
      await page.locator('[data-seat-open="2"] [data-seat-vote-count]').count(),
      0,
      "an out-of-range count is not recorded",
    );
    await page.locator("[data-vote-count]").fill("4");
    await page.keyboard.press("Enter");
    await escapeAndReturnToHost();
    assert.equal(
      await page
        .locator('[data-seat-open="2"] [data-seat-vote-count]')
        .getAttribute("data-seat-vote-count"),
      "4",
    );
    await page.locator('[data-seat-open="3"]').click();
    await page.locator('[data-act="toggle-dead-vote"]').click();
    await escapeAndReturnToHost();
    assert.equal(
      await page.locator('[data-seat-open="3"] [data-seat-badge="no-ghost-vote"]').count(),
      1,
    );
    await page.reload();
    await page.waitForSelector("[data-game-table]");

    const persisted = await page.evaluate(async () => {
      const { state } = (await window.PG_MODULES()).store;

      return {
        count: state.day.voteCounts?.["2"],
        token: state.players["3"].voteToken,
        nominations: state.day.nominations.length,
        execution: state.day.execution,
        phase: state.phase,
        alive: state.players["2"].alive,
      };
    });

    assert.deepEqual(
      persisted,
      { count: 4, token: false, nominations: 0, execution: null, phase: "day", alive: true },
      "vote totals and spent token persist without inventing a nomination or execution",
    );
    await page.locator('[data-seat-open="2"]').click();
    assert.equal(await page.locator("[data-vote-count]").inputValue(), "4");
    assert.equal(
      await page.locator('[data-act="toggle-dead-vote"]').count(),
      0,
      "living players have no dead-vote control",
    );
    await page.locator("[data-vote-count]").fill("0");
    await page.keyboard.press("Enter");
    await escapeAndReturnToHost();
    await page.locator('[data-seat-open="3"]').click();
    await page.locator('[data-act="toggle-dead-vote"]').click();
    await overflow();
    await page.screenshot({ path: join(screenshots, `player-voting-${width}.png`) });
    await escapeAndReturnToHost();
    assert.equal(
      await page.evaluate(
        async () => (await window.PG_MODULES()).store.state.players["3"].voteToken,
      ),
      true,
      "the host can correct a mistaken spent-vote marker",
    );
  }

  const registeredDead = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();
    const game = model.createGame(5);
    // The Virgin form is the day's nominator picker; a custom list keeps it
    // legal beside the BMR seats this fixture needs.
    game.script = {
      id: "custom",
      name: "Custom",
      edition: "custom",
      source: "custom",
      roles: [...rules.BMR_ALL, "virgin"],
    };
    game.scriptId = "custom";
    const assignment = { 1: "virgin", 2: "courtier", 3: "gambler", 4: "assassin", 5: "zombuul" };
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = [];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.phase = "seat";
    engine.startNight(game);

    while (engine.currentStep(game))
      window.fixtureSkip(
        engine,
        game,
        engine.currentStep(game)!.key,
        "registered dead browser check",
      );
    engine.kill(game, "5", "demon");
    engine.endNight(game);
    const invalid = model.validateState(game);

    if (invalid.length) return { ok: false, invalid };
    store.replaceState(game);

    return {
      ok: true,
      alive: game.players["5"].alive,
      registeredDead: game.players["5"].registeredDead,
    };
  });

  assert.deepEqual(registeredDead, { ok: true, alive: true, registeredDead: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/table");
  await page.locator('[data-seat-open="5"]').click();
  await page.locator('[data-act="toggle-dead-vote"]').click();
  await escapeAndReturnToHost();
  assert.equal(
    await page.locator('[data-seat-open="5"] [data-seat-badge="no-ghost-vote"]').count(),
    1,
    "a registered-dead Zombuul shows its spent vote on the bubble",
  );
  await page.reload();
  await page.waitForSelector("[data-game-table]");
  assert.equal(
    await page.locator('[data-seat-open="5"] [data-seat-badge="no-ghost-vote"]').count(),
    1,
  );

  // #573: the day nomination picker never offers the registered-dead Zombuul
  // as a nominator, while a living seat stays available.
  await page.locator('[data-act="day-help"]').click();
  const nominatorForm = page.locator('[data-virgin-form] select[name="nominator"]');
  await nominatorForm.waitFor();

  const nominatorOptions = await nominatorForm.evaluateAll((nodes) =>
    nodes.flatMap((node) =>
      node instanceof HTMLSelectElement
        ? Array.from(node.options).map((option) => option.value)
        : [],
    ),
  );

  assert.equal(
    nominatorOptions.includes("5"),
    false,
    "the registered-dead Zombuul is not offered as a nominator",
  );
  assert.ok(nominatorOptions.includes("1"), "a living seat is offered as a nominator");
  await escapeAndReturnToHost();
}

async function verificationContracts() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedLunaticNight(false);

  const names = await page.evaluate(() =>
    (window.PG?.roles ?? [])
      .filter((role) => ["po", "lunatic", "imp"].includes(role.id))
      .map((role) => role.name),
  );

  await route("/player");
  await page.locator("[data-seat]:not([disabled])").first().click();
  const card = page.locator(".player-card");
  await card.waitFor();
  const cardText = await card.innerText();
  assert.ok(cardText.length > 0, "the handoff card is visible");
  assert.equal(
    cardText.includes(names[1] ?? ""),
    false,
    "the handoff card never names the real Lunatic role",
  );
  await escapeAndReturnToHost();
  await route("/table");
  await page.waitForSelector("[data-hub-step]", { timeout: 5000 });
  assert.ok(
    (await page.locator("[data-hub-step]").innerText()).length > 0,
    "the table keeps the current step",
  );
}

async function lunaticSetupControls() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const configured = await page.evaluate(async () => {
    const { store, rules } = await window.PG_MODULES();

    return store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: {
            id: "bmr",
            name: "Bad Moon Rising",
            edition: "bmr",
            source: "official",
            roles: [...rules.BMR_ALL],
          },
          count: 8,
          resetRoster: true,
          phase: "setup",
          roles: [
            "lunatic",
            "exorcist",
            "courtier",
            "gambler",
            "gossip",
            "grandmother",
            "assassin",
            "po",
          ],
          bluffs: ["sailor", "chambermaid", "innkeeper"],
          lunaticShownExplicit: false,
          lunaticBluffs: [],
          drunkShownId: null,
          evilTwinGoodId: null,
        },
      },
    });
  });

  assert.equal(configured.status, "allowed", JSON.stringify(configured));
  await route("/bag");
  await page.locator('[data-tab="manual"]').click();
  const lunaticBluffNames = () => page.locator("[data-lunatic-bluff-slot] b").allTextContents();

  const demonBluffNames = () =>
    page.evaluate(async () => {
      const { setup } = (await window.PG_MODULES()).store.state;

      return setup.bluffs.map((id) => window.PG?.roles?.find((role) => role.id === id)?.name ?? id);
    });

  assert.deepEqual(
    await lunaticBluffNames(),
    await demonBluffNames(),
    "an unchosen Lunatic bluff list displays the real Demon's three bluffs",
  );
  assert.equal(
    (await page.locator('[aria-labelledby="bag-lunatic-bluffs"] > div > b').textContent())?.trim(),
    "3/3",
    "the default Lunatic bluff count matches the real Demon's list",
  );
  await page.reload();
  await page.waitForSelector(".setup");
  await page.locator('[data-tab="manual"]').click();
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.lunaticBluffs),
    [],
    "reload preserves the unchosen Lunatic list without copying a default into state",
  );
  assert.deepEqual(
    await lunaticBluffNames(),
    await demonBluffNames(),
    "the inherited Lunatic bluffs survive reload",
  );
  await page.locator('[data-act="library"]').click();
  await page.locator("[data-library-name]").fill("Legacy Lunatic defaults");
  await page.locator('[data-act="save-bag"]').click();
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>("[data-library-name]")?.value === "",
  );

  const legacyBagId = await page.evaluate(() => {
    // SAFETY: the legacy library is the serialized library this check just wrote.
    const library = JSON.parse(localStorage.getItem("pg.library.v1") || "{}") as {
      bags: { id: string; name: string; lunaticBluffs?: string[] }[];
    };

    const bag = library.bags.find((entry) => entry.name === "Legacy Lunatic defaults")!;
    delete bag.lunaticBluffs;
    localStorage.setItem("pg.library.v1", JSON.stringify(library));

    return bag.id;
  });

  await page.reload();
  await page.waitForSelector(".setup");
  await page.locator('[data-act="library"]').click();
  await page.locator(`[data-load-bag="${legacyBagId}"]`).click();
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.lunaticBluffs),
    [],
    "loading a legacy saved bag keeps the Lunatic list following the Demon",
  );
  await page.locator('[data-shuffle-bluffs="demon"]').click();
  assert.deepEqual(
    await lunaticBluffNames(),
    await demonBluffNames(),
    "the Lunatic inherits a later Demon shuffle after a legacy saved bag loads",
  );
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const legacy = structuredClone(store.state);
    delete legacy.setup.lunaticBluffs;
    store.replaceState(legacy);
  });
  await route("/bag");
  await page.locator('[data-tab="manual"]').click();
  await page.locator('[data-shuffle-bluffs="demon"]').click();
  await page.locator('[data-act="undo"]').click();
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.lunaticBluffs),
    [],
    "setup undo keeps an absent legacy Lunatic list following the Demon",
  );
  await page.locator('[data-shuffle-bluffs="demon"]').click();
  assert.deepEqual(
    await lunaticBluffNames(),
    await demonBluffNames(),
    "the Lunatic bluffs still follow a Demon shuffle after legacy setup undo",
  );
  assert.equal(
    await page.locator('[data-act="lunatic-follow-demon"]').count(),
    1,
    "Lunatic setup offers an explicit follow-Demon default",
  );

  const mask = () =>
    page.evaluate(async () => {
      const { setup } = (await window.PG_MODULES()).store.state;

      return { role: setup.lunaticShownId, explicit: setup.lunaticShownExplicit };
    });

  assert.deepEqual(await mask(), { role: "po", explicit: false });
  await page.locator('.bag-role[data-role="po"]').click();
  await page.locator('.bag-role[data-role="shabaloth"]').click();
  assert.deepEqual(await mask(), { role: "shabaloth", explicit: false });
  await page.locator('[data-lunatic-role="zombuul"]').click();
  await page.locator('.bag-role[data-role="shabaloth"]').click();
  await page.locator('.bag-role[data-role="pukka"]').click();
  assert.deepEqual(
    await mask(),
    { role: "zombuul", explicit: true },
    "an explicit shown Demon survives a real Demon change",
  );
  await page.locator('[data-act="lunatic-follow-demon"]').click();
  assert.deepEqual(await mask(), { role: "pukka", explicit: false });
  await page.locator('[data-shuffle-bluffs="demon"]').click();

  const demonBluffs = await page.evaluate(async () => {
    const { store, rules } = await window.PG_MODULES();
    const { setup } = store.state;

    return {
      ids: setup.bluffs,
      legal: setup.bluffs.every(
        (id) =>
          !setup.roles.includes(id) && ["townsfolk", "outsider"].includes(rules.roleTeam(id) ?? ""),
      ),
    };
  });

  assert.equal(demonBluffs.ids.length, 3);
  assert.equal(new Set(demonBluffs.ids).size, 3);
  assert.equal(demonBluffs.legal, true);
  assert.deepEqual(
    await lunaticBluffNames(),
    await demonBluffNames(),
    "the unchosen Lunatic bluffs follow a real Demon bluff shuffle",
  );
  await page.locator('[data-act="edit-bluffs"]').click();
  assert.equal(
    await page.locator('[data-bluff-role="exorcist"]').count(),
    0,
    "the real Demon picker excludes an occupied good character",
  );
  await page.locator('[data-shuffle-bluffs="lunatic"]').click();
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.bluffs),
    demonBluffs.ids,
    "Lunatic shuffle leaves the real Demon's bluffs alone",
  );

  for (let index = 0; index < 2; index++)
    await page.locator('[data-lunatic-bluff-slot="0"]').click();

  const remainingBluff = await page.evaluate(
    async () => (await window.PG_MODULES()).store.state.setup.lunaticBluffs?.[0],
  );

  if (remainingBluff !== "exorcist") {
    await page.locator('[data-lunatic-bluff-role="exorcist"]').click();
    await page.locator('[data-lunatic-bluff-slot="0"]').click();
  }

  for (const id of ["courtier", "gambler"])
    await page.locator(`[data-lunatic-bluff-role="${id}"]`).click();
  const independentNames = await lunaticBluffNames();
  await page.locator('[data-lunatic-bluff-slot="2"]').click();
  assert.deepEqual(
    await lunaticBluffNames(),
    independentNames.slice(0, 2),
    "a partial explicit Lunatic list keeps its choices without adding Demon bluffs",
  );
  await page.locator('[data-lunatic-bluff-role="gambler"]').click();
  assert.deepEqual(await lunaticBluffNames(), independentNames);
  assert.equal(
    await page.locator('[data-bluff-role="exorcist"]').count(),
    0,
    "an occupied good role is not offered to the real Demon",
  );

  const openedBluffs = await page.evaluate(
    async () => (await window.PG_MODULES()).store.state.setup.bluffs,
  );

  const offeredBluff = page.locator("[data-bluff-role]").first();
  const pickedBluff = await offeredBluff.getAttribute("data-bluff-role");
  await offeredBluff.click();

  const replacedBluffs = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const { setup } = store.state;

    return {
      ids: setup.bluffs,
      outsideBag: setup.bluffs.every((id: string) => !setup.roles.includes(id)),
    };
  });

  assert.equal(replacedBluffs.ids.length, 3, "a full Demon list keeps three bluffs");
  assert.equal(
    replacedBluffs.ids[2],
    pickedBluff,
    "a full Demon list accepts the picked character",
  );
  assert.notDeepEqual(replacedBluffs.ids, openedBluffs, "the pick replaces the oldest bluff");
  assert.equal(replacedBluffs.outsideBag, true, "the replacement stays outside the bag");
  await page.locator('[data-act="library"]').click();
  await page.locator("[data-library-name]").fill("Independent Lunatic setup");
  await page.locator('[data-act="save-bag"]').click();
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>("[data-library-name]")?.value === "",
  );

  const savedBagId = await page.evaluate(() => {
    const library = JSON.parse(localStorage.getItem("pg.library.v1") || "{}");

    // SAFETY: the bag was just saved under that exact name.
    return library.bags.find((bag: { name: string }) => bag.name === "Independent Lunatic setup")
      .id as string;
  });

  await page.locator('[data-act="close-library"]').last().click();
  await page.locator('[data-lunatic-role="po"]').click();
  await page.locator('[data-shuffle-bluffs="lunatic"]').click();
  await page.locator('[data-act="library"]').click();
  await page.locator(`[data-load-bag="${savedBagId}"]`).click();
  await page.reload();
  await page.waitForSelector(".setup");
  assert.deepEqual(await mask(), { role: "pukka", explicit: false });
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.lunaticBluffs),
    ["exorcist", "courtier", "gambler"],
    "independent occupied Lunatic bluffs survive reload",
  );
  await overflow();
  await page.locator('[data-act="lunatic-follow-demon"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(screenshots, "lunatic-setup-390.png") });
  await page.locator('[aria-labelledby="bag-lunatic-bluffs"]').scrollIntoViewIfNeeded();
  await page.screenshot({ path: join(screenshots, "lunatic-bluffs-390.png") });
  await page.setViewportSize({ width: 1280, height: 900 });
  await overflow();
  await page.screenshot({ path: join(screenshots, "lunatic-setup-1280.png") });

  for (let index = 0; index < 3; index++)
    await page.locator('[data-lunatic-bluff-slot="0"]').click();
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.lunaticBluffs),
    [],
    "removing the final explicit bluff clears the Lunatic override",
  );
  assert.deepEqual(
    await lunaticBluffNames(),
    await demonBluffNames(),
    "clearing the Lunatic override resumes the real Demon's bluffs",
  );

  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const legacy = structuredClone(store.state);
    delete legacy.setup.lunaticShownExplicit;
    delete legacy.setup.lunaticBluffs;
    legacy.setup.lunaticShownId = null;
    legacy.setup.roles = legacy.setup.roles.filter((id) => id !== "lunatic" && id !== "pukka");
    store.replaceState(legacy);
  });
  await route("/bag");
  await page.locator('[data-tab="manual"]').click();
  await page.locator('.bag-role[data-role="lunatic"]').click();
  await page.locator('.bag-role[data-role="shabaloth"]').click();
  assert.deepEqual(
    await mask(),
    { role: "shabaloth", explicit: false },
    "editing an old setup with no mask adopts the follow-Demon default",
  );
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const legacy = structuredClone(store.state);
    delete legacy.setup.lunaticShownExplicit;
    legacy.setup.lunaticShownId = "po";
    store.replaceState(legacy);
  });
  await route("/bag");
  await page.locator('[data-tab="manual"]').click();
  await page.locator('.bag-role[data-role="shabaloth"]').click();
  await page.locator('.bag-role[data-role="pukka"]').click();
  assert.deepEqual(
    await mask(),
    { role: "po", explicit: true },
    "editing an old setup preserves a previously chosen mask",
  );

  await page.setViewportSize({ width: 390, height: 844 });
  await seedLunaticNight(false);
  await route("/table");
  await page.locator('[data-target][data-id="3"]').click();
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="show-info"]').click();
  await page.waitForSelector("[data-lunatic-card]");

  const defaultCardBluffs = await page
    .locator("[data-lunatic-card] [data-info-bluffs] > *")
    .allTextContents();

  assert.deepEqual(
    defaultCardBluffs.map((name) => name.trim()),
    await demonBluffNames(),
    "the Lunatic's first-night card shows all three inherited Demon bluffs",
  );
  const defaultCard = await page.locator("[data-lunatic-card]").innerText();
  assert.ok(!defaultCard.includes("Player 7"), "inheriting bluffs keeps the real Minion private");
  assert.ok(!defaultCard.includes("Player 8"), "inheriting bluffs keeps the real Demon private");
  await overflow();
  await page.screenshot({ path: join(screenshots, "lunatic-default-bluffs-390.png") });
  await escapeAndReturnToHost();
  await escapeAndReturnToHost();
}

// Issue #200: "Or that zero are in play" is the Librarian's answer alone
// (Librarian r3256). A zero held for the Washerwoman is no prepared answer: the
// step asks for setup instead of telling her about Outsiders, and the secrets
// screen keeps the fields the host repairs it with.
async function setupZeroIsTheLibrariansAlone() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(15);
  await route("/table");

  const stepRole = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();

      return engine.currentStep(store.state)?.roleId ?? null;
    });

  for (let guard = 0; guard < 12 && (await stepRole()) !== "washerwoman"; guard += 1) {
    await advanceFixtureStep();
  }

  assert.equal(await stepRole(), "washerwoman", "the Washerwoman's step is open");

  // The table offers the zero for the Librarian only, so this record needs a
  // command sent after the night began, an import or an older save.
  const stored = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return (["washerwoman", "librarian"] as const).map(
      (roleId) => store.dispatch({ type: "setSetupInfoZero", payload: { roleId } }).status,
    );
  });

  assert.deepEqual(stored, ["allowed", "allowed"]);
  await settled();

  assert.equal(
    await page.locator('[data-act="open-secrets"]').count(),
    1,
    "a Washerwoman step that holds a zero offers the secret setup route",
  );
  assert.equal(
    await page.locator('[data-act="step-confirm"]').count(),
    0,
    "a step blocked by missing setup opens no sheet",
  );
  // What the table reads for the step: no answer is prepared, in any language.
  assert.deepEqual(
    await page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const step = engine.currentStep(store.state);

      return step ? engine.infoForStep(store.state, step, {}) : null;
    }),
    { kind: "one-of-two", missing: true, needsChoice: true },
    "the Washerwoman is not told that no Outsiders are in play",
  );
  assert.ok(
    (await page.locator('[data-blocker-reason="secrets"]').count()) > 0,
    "the step names the missing setup as what blocks it",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "setup-zero-washerwoman-step-390.png") });

  await page.locator('[data-act="open-secrets"]').click();
  await page.waitForFunction(() => document.body.dataset.route === "secrets");
  await settled();
  // The checksheet opens one obligation at a time, so each editor is read
  // through its index item.
  await page.locator('[data-obligation="washerwoman"]').click();
  await settled();
  assert.equal(
    await page.locator('[data-info-role="washerwoman"]').isVisible(),
    true,
    "the Washerwoman's editor keeps the character select",
  );
  assert.equal(await page.locator('[data-player="pair-a-washerwoman"]').isVisible(), true);
  assert.equal(await page.locator('[data-player="pair-b-washerwoman"]').isVisible(), true);
  assert.equal(
    await page.locator('[data-info-zero="washerwoman"]').count(),
    0,
    "the zero is not a choice of the Washerwoman's editor",
  );
  // The Librarian's stored zero is shown as the zero and stays editable.
  await page.locator('[data-obligation="librarian"]').click();
  await settled();
  assert.equal(await page.locator('[data-info-zero="librarian"]').isChecked(), true);
  assert.equal(await page.locator('[data-info-role="librarian"]').count(), 0);
  await overflow();
  await page.screenshot({ path: join(screenshots, "setup-zero-secrets-390.png"), fullPage: true });

  await page.locator('[data-obligation="washerwoman"]').click();
  await settled();
  await page.locator('[data-info-role="washerwoman"]').selectOption("chef");
  await page.locator('[data-player="pair-a-washerwoman"]').selectOption("4");
  await page.locator('[data-player="pair-b-washerwoman"]').selectOption("5");
  await route("/table");
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-act="step-confirm"]');
  assert.equal(
    await page.locator('[data-act="step-confirm"]').isEnabled(),
    true,
    "the step completes once a character and two players are prepared",
  );
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.deepEqual(
    await page.evaluate(async () => {
      const { state } = (await window.PG_MODULES()).store;
      const step = state.night.queue.find((entry) => entry.roleId === "washerwoman");
      // SAFETY: the engine stores this step's host choices as the given draft record.
      const given = step?.given as { pair?: string[]; roleId?: string; zero?: boolean } | null;

      return {
        done: step?.done,
        roleId: given?.roleId,
        pair: [...(given?.pair ?? [])].sort(),
        zero: given?.zero ?? false,
      };
    }),
    { done: true, roleId: "chef", pair: ["4", "5"], zero: false },
    "the Washerwoman learns the prepared character and players",
  );
}

async function tbWakeRegistration() {
  await page.setViewportSize({ width: 390, height: 844 });

  async function seedFor(actor: "librarian" | "chef", poisoned: string) {
    const result = await page.evaluate(
      async ({ actor, poisoned }) => {
        const { model, engine, store } = await window.PG_MODULES();

        const assignment = {
          1: actor,
          2: "recluse",
          3: "empath",
          4: "soldier",
          5: "poisoner",
          6: "imp",
        };

        const game = model.createGame(6);
        game.setup.roles = Object.values(assignment);

        for (const [id, player] of Object.entries(game.players)) {
          player.name = "P" + id;
          player.claimed = true;
        }

        const dealt = engine.dealGame(game, { assignment });

        if (!dealt.ok) return dealt;
        engine.autoSecrets(game);

        if (actor === "librarian") game.setup.info.librarian = { zero: true, pair: [] };
        const started = engine.startNight(game);

        if (!started.ok) return started;
        const step = engine.currentStep(game);

        if (step?.roleId !== "poisoner") return { ok: false, step };
        const completed = engine.completeStep(game, step.key, { targetIds: [poisoned] });

        if (!completed.ok) return completed;
        store.replaceState(game);
        dispatchEvent(new PopStateEvent("popstate"));

        return { ok: true };
      },
      { actor, poisoned },
    );

    assert.equal(result.ok, true, JSON.stringify(result));
    await route("/table");
  }

  const registration = page.locator('[data-reg-player="2"][data-reg-value="evil"]');

  for (const poisoned of ["2", "4"]) {
    await seedFor("chef", poisoned);
    await page.locator('[data-act="complete"]').click();
    await page.waitForSelector('[data-act="step-confirm"]');
    assert.equal(await registration.count(), poisoned === "2" ? 0 : 1);

    if (poisoned === "4") {
      await registration.check();
      await page.locator('[data-act="step-confirm"]').click();
      await settled();
      assert.equal(
        await page.evaluate(async () => {
          const { store } = await window.PG_MODULES();

          return store.state.night.queue.find((entry) => entry.roleId === "chef")?.registrations?.[
            "2"
          ];
        }),
        "evil",
      );
    } else {
      await escapeAndReturnToHost();
      await page.waitForSelector('[data-act="step-confirm"]', { state: "hidden" });
    }
  }

  await seedFor("librarian", "2");
  assert.equal(await page.locator('[data-act="open-secrets"]').count(), 1);
  assert.equal(await page.locator('[data-act="complete"]').count(), 0);
  await page.locator('[data-act="open-secrets"]').click();
  await page.waitForFunction(() => document.body.dataset.route === "secrets");
  await page.locator('[data-obligation="librarian"]').click();
  await page.locator('[data-info-zero="librarian"]').click();
  await page.locator('[data-info-role="librarian"]').selectOption("recluse");
  await page.locator('[data-player="pair-a-librarian"]').selectOption("2");
  await page.locator('[data-player="pair-b-librarian"]').selectOption("4");
  await route("/table");
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="show-info"]').click();
  const card = page.locator("[data-player-card]");
  await card.waitFor();
  assert.match(await card.innerText(), /Затворник/);
  await escapeAndReturnToHost();
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.equal(
    await page.evaluate(async () => {
      const { store } = await window.PG_MODULES();

      return store.state.night.queue.find((entry) => entry.roleId === "librarian")?.given?.roleId;
    }),
    "recluse",
  );
  await overflow();
}

async function washerwomanFalseInformationCard() {
  await page.setViewportSize({ width: 390, height: 844 });
  const text = "P2 или P3 — Монах.";

  const seed = async (poisoned: boolean) => {
    const result = await page.evaluate(async (poisoned) => {
      const { model, engine, store } = await window.PG_MODULES();

      const assignment = {
        1: "washerwoman",
        2: "librarian",
        3: "investigator",
        4: "saint",
        5: "chef",
        6: "empath",
        7: "poisoner",
        8: "imp",
      };

      const game = model.createGame(8);
      Object.entries(assignment).forEach(([id]) => {
        game.players[id].name = "P" + id;
        game.players[id].claimed = true;
      });
      game.setup.count = 8;
      game.setup.roles = [...new Set(Object.values(assignment))];
      game.setup.bluffs = ["monk", "virgin", "mayor"];
      const dealt = engine.dealGame(game, { assignment });

      if (!dealt.ok) return dealt;
      engine.autoSecrets(game);
      game.setup.info.washerwoman = { roleId: "chef", pair: ["6", "5"], matchIndex: 1 };
      game.phase = "seat";
      const start = engine.startNight(game);

      if (!start.ok) return start;

      for (const system of ["minioninfo", "demoninfo"]) {
        const step = game.night.queue.find((entry) => entry.system === system);

        if (!step) return { ok: false, errors: [{ code: "step", message: system }] };
        engine.completeStep(game, step.key, {});
      }

      const poisoner = game.night.queue.find((entry) => entry.roleId === "poisoner");

      if (!poisoner) return { ok: false, errors: [{ code: "step", message: "poisoner" }] };
      const poisonedTarget = poisoned ? "1" : "4";
      engine.completeStep(game, poisoner.key, { targetIds: [poisonedTarget] });
      const errors = model.validateState(game);

      if (errors.length) return { ok: false, errors };
      store.replaceState(game);
      dispatchEvent(new PopStateEvent("popstate"));

      return { ok: true };
    }, poisoned);

    assert.equal(result.ok, true, JSON.stringify(result));
    await settled();
    await route("/table");
  };

  const recorded = () =>
    page.evaluate(async () => {
      const { store } = await window.PG_MODULES();
      const step = store.state.night.queue.find((entry) => entry.roleId === "washerwoman");
      const given = step?.given;

      return {
        done: Boolean(step?.done),
        roleId: given?.roleId ?? null,
        pair: given?.pair ?? null,
        answerText: given?.answerText ?? null,
      };
    });

  await seed(true);
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-given-kind="role"]');
  assert.equal(
    await page.locator('[data-act="show-info"]').count(),
    0,
    "a poisoned actor is never offered the computed card",
  );
  await page.locator('select[data-given-kind="role"]').selectOption("monk");
  await page.locator('[data-player-pair="0"]').selectOption("2");
  await page.locator('[data-player-pair="1"]').selectOption("3");
  assert.equal(
    await page.locator('[data-act="show-template"]').isDisabled(),
    false,
    "a chosen answer alone opens the card",
  );
  await page.locator('[data-act="show-template"]').click();
  await page.waitForSelector("[data-player-card-text]");
  const chosen = await page.locator("[data-player-card-text]").innerText();
  assert.match(chosen, /Monk|Монах/, "the card shows the chosen Townsfolk");
  assert.match(chosen, /P2/, "the card shows the chosen first player");
  assert.match(chosen, /P3/, "the card shows the chosen second player");
  await escapeAndReturnToHost();

  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-act="step-confirm"]');
  await page.locator('[data-act="step-confirm"]').click();
  await page.waitForFunction(async () => {
    const { store } = await window.PG_MODULES();
    const step = store.state.night.queue.find((entry) => entry.roleId === "washerwoman");

    return Boolean(step?.done);
  });
  assert.deepEqual(
    await recorded(),
    { done: true, roleId: "monk", pair: ["2", "3"], answerText: null },
    "the command records the chosen role and both players",
  );
  assert.equal(
    await page.evaluate(() => localStorage.getItem("pg.stepDraft")),
    null,
    "the completed step leaves no draft behind",
  );
  await openTableMenu();
  const firstJournal = await page.locator("[data-menu]").innerText();
  assert.match(firstJournal, /Monk|Монах/, "the journal names the chosen Townsfolk");
  assert.match(firstJournal, /P2/, "the journal names the first player");
  assert.match(firstJournal, /P3/, "the journal names the second player");
  await escapeAndReturnToHost();
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.route === "table");
  await openTableMenu();
  assert.match(
    await page.locator("[data-menu]").innerText(),
    /P3/,
    "the recorded pair survives a reload",
  );
  await escapeAndReturnToHost();

  // The same answer with the Storyteller's own wording: one draft, one
  // command, and the wording is what the journal and the card show.
  await seed(true);
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-given-kind="role"]');
  await page.locator('select[data-given-kind="role"]').selectOption("monk");
  await page.locator('[data-player-pair="0"]').selectOption("2");
  await page.locator('[data-player-pair="1"]').selectOption("3");
  await page.locator("[data-info-template]").fill(text);
  await page.locator('[data-act="show-template"]').click();
  await page.waitForSelector("[data-player-card-text]");
  assert.equal(
    await page.locator("[data-player-card-text]").innerText(),
    text,
    "the card shows the Storyteller's wording",
  );
  await escapeAndReturnToHost();

  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-given-kind="role"]');
  assert.equal(
    await page.locator("[data-info-template]").inputValue(),
    text,
    "the wording survives closing the sheet",
  );
  await page.locator('[data-act="step-confirm"]').click();
  await page.waitForFunction(async () => {
    const { store } = await window.PG_MODULES();
    const step = store.state.night.queue.find((entry) => entry.roleId === "washerwoman");

    return Boolean(step?.done);
  });
  assert.deepEqual(
    await recorded(),
    { done: true, roleId: "monk", pair: ["2", "3"], answerText: text },
    "the command records the role, both players and the wording",
  );
  await openTableMenu();
  assert.match(
    await page.locator("[data-menu]").innerText(),
    /P2 или P3 — Монах\./,
    "the journal shows the recorded wording",
  );
  await escapeAndReturnToHost();
  await page.reload();
  await page.waitForFunction(() => document.body.dataset.route === "table");
  await openTableMenu();
  assert.match(
    await page.locator("[data-menu]").innerText(),
    /P2 или P3 — Монах\./,
    "the recorded answer survives a reload",
  );
  await escapeAndReturnToHost();

  // A healthy Washerwoman keeps the prepared answer and never shows a
  // false-information control.
  await seed(false);
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-act="show-info"]');
  assert.equal(
    await page.locator("[data-info-template]").count(),
    0,
    "a healthy actor has no false-information control",
  );
  await page.locator('[data-act="show-info"]').click();
  await page.waitForSelector("[data-player-card-text]");
  const card = await page.locator("[data-player-card-text]").innerText();
  assert.match(card, /Chef|Повар/, "the card names the prepared Townsfolk");
  assert.match(card, /P6/, "the card names the prepared player");
  await escapeAndReturnToHost();
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-act="step-confirm"]');
  await page.locator('[data-act="step-confirm"]').click();
  await page.waitForFunction(async () => {
    const { store } = await window.PG_MODULES();
    const step = store.state.night.queue.find((entry) => entry.roleId === "washerwoman");

    return Boolean(step?.done);
  });
  assert.deepEqual(
    await recorded(),
    { done: true, roleId: "chef", pair: ["6", "5"], answerText: null },
    "the healthy answer is the prepared one",
  );
}

async function drunkSlayerFromTable() {
  await page.setViewportSize({ width: 390, height: 844 });

  const result = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();

    const assignment = {
      1: "drunk",
      2: "chef",
      3: "empath",
      4: "soldier",
      5: "poisoner",
      6: "imp",
    };

    const game = model.createGame(6);
    game.setup.roles = Object.values(assignment);
    game.setup.drunkShownId = "slayer";
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;

    for (const player of Object.values(game.players)) player.claimed = true;
    engine.autoSecrets(game);
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const ended = engine.endNight(game);

    if (!ended.ok) return ended;

    return store.replaceState(game);
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();
  await route("/table");
  const seat = page.locator('[data-seat-open="1"]');
  const badge = seat.locator('[data-seat-badge="drunk-role"]');
  assert.equal(await badge.count(), 1, "the actual Drunk gets one host-only badge");
  assert.equal(
    await seat.locator('[data-seat-role="slayer"]').count(),
    1,
    "the shown role owns the large seat token",
  );
  assert.equal(await seat.locator('[data-seat-role="drunk"]').count(), 0);
  assert.equal(
    await page.locator('[data-seat-open="2"] [data-seat-badge="drunk-role"]').count(),
    0,
  );
  await page.locator('[data-act="roster"]').click();
  await page.locator('[data-roster-player="1"] [data-act="role-card"]').click();
  await page.locator('[data-act="player-card"]').click();
  const handoff = page.locator("[data-player-card-role]");
  await handoff.waitFor();
  assert.match(await handoff.innerText(), /Slayer|Истребитель|Qatil/i);
  assert.equal(
    await page.locator('[data-seat-badge="drunk-role"]').isVisible(),
    false,
    "the host badge is not visible in the handoff",
  );
  await hideAndReturnToHost();
  await page.locator("[data-console]").waitFor();
  await seat.click();
  const sheet = page.locator("[data-player-sheet]");
  await sheet.locator("[data-slayer-target]").selectOption("6");
  await sheet.locator('[data-act="slayer"]').click();
  await page.waitForFunction(
    async () => (await window.PG_MODULES()).store.state.players["1"].used.slayer === true,
  );
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.players["6"].alive),
    true,
  );
  assert.equal(await sheet.locator('[data-act="slayer"]').count(), 0);
}

// Night 2 of a ten-player game with a Poisoner, a Scarlet Woman and the Imp.
// Two Minions, so the host names the heir; only seat 3 (the Empath, or the
// Fortune Teller, who takes targets) wakes after the Imp.
async function klutzDayChoice() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seed = (laterKlutz: boolean) =>
    page.evaluate(async (laterKlutz) => {
      const { model, engine, store, rules } = await window.PG_MODULES();

      const assignment = {
        1: "klutz",
        2: laterKlutz ? "philosopher" : "clockmaker",
        3: "dreamer",
        4: "artist",
        5: "savant",
        6: "witch",
        7: "fanggu",
      };

      const game = model.createGame(7);
      game.scriptId = "snv";
      game.script = {
        ...game.script,
        id: "snv",
        name: "Sects and Violets",
        edition: "snv",
        roles: [...rules.SNV_ALL],
      };

      for (const id of Object.keys(assignment)) {
        game.players[id].name = "P" + id;
        game.players[id].claimed = true;
      }

      game.setup.count = 7;
      game.setup.roles = [...new Set(Object.values(assignment))];
      game.setup.bluffs = [...rules.SNV_ALL]
        .filter((id) => !game.setup.roles.includes(id))
        .slice(0, 3);
      const dealt = engine.dealGame(game, { assignment });

      if (!dealt.ok) return dealt;
      engine.autoSecrets(game);
      game.phase = "seat";
      const started = engine.startNight(game);

      if (!started.ok) return started;

      while (engine.currentStep(game)) {
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
      }

      const night = engine.endNight(game);

      if (!night.ok) return night;
      const executed = engine.executeByDecision(game, "1");

      if (!executed.ok) return executed;

      if (game.players["1"].alive) return { ok: false, errorCode: "klutz-alive" };

      if (game.players["1"].used.klutz) return { ok: false, errorCode: "klutz-preused" };

      if (laterKlutz) {
        const dusk = engine.endDay(game);

        if (!dusk.ok) return dusk;
        game.players["2"].used.philosopherAbility = "klutz";

        if (!engine.kill(game, "2", "ability", { phase: "night", number: 2 }, { demon: true }))
          return { ok: false, errorCode: "second-klutz-alive" };

        while (engine.currentStep(game)) {
          window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
        }

        const dawn = engine.endNight(game);

        if (!dawn.ok) return dawn;
      }

      return store.replaceState(game);
    }, laterKlutz);

  const seeded = await seed(false);
  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");
  await escapeAndReturnToHost();
  await settled();
  await page.locator('[data-act="day-help"]').click();
  const panel = page.locator("[data-klutz-target]");
  await panel.waitFor();
  assert.equal(
    await page.evaluate(
      async () => (await window.PG_MODULES()).store.state.players["1"].used.klutz,
    ),
    undefined,
    "the executed Klutz has not chosen yet",
  );
  await panel.selectOption("6");
  await page.locator('[data-act="klutz-choice"]').click();
  await page.waitForFunction(
    async () => (await window.PG_MODULES()).store.state.winner?.reason === "klutz",
  );

  const result = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return {
      winner: store.state.winner,
      used: store.state.players["1"].used.klutzTarget,
      log: store.state.log
        .map((entry) => entry.title)
        .filter((title) => title.startsWith("Растяпа")),
    };
  });

  assert.equal(result.winner?.team, "evil", "an evil target loses the game for the Klutz's team");
  assert.equal(result.used, "6", "the choice is recorded");
  assert.ok(result.log.length >= 1, "the journal names the Klutz choice");
  await settled();
  await page.reload();
  await page.waitForSelector(".host");
  await route("/table");
  assert.equal(
    await page.locator("[data-klutz-target]").count(),
    0,
    "a recorded choice does not offer the panel again",
  );

  const later = await seed(true);
  assert.equal(later.ok, true, JSON.stringify(later));
  await settled();
  await route("/table");
  await escapeAndReturnToHost();
  await page.locator('[data-act="day-help"]').click();
  await page.locator('[data-act="klutz-choice"]').waitFor({ timeout: 5000 });
  assert.equal(await page.locator('[data-act="klutz-history"]').count(), 0);
  await panel.selectOption("3");
  await page.locator('[data-act="klutz-choice"]').click();
  await page.locator('[data-act="klutz-history"]').waitFor({ timeout: 5000 });
  await panel.selectOption("6");
  await page.locator('[data-act="klutz-history"]').click();
  await panel.waitFor({ state: "detached", timeout: 5000 });

  const second = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return {
      used: store.state.players["2"].used.klutzTarget,
      winner: store.state.winner,
      historic: store.state.log.some((entry) => entry.case === "klutz-history"),
    };
  });

  assert.deepEqual(second, { used: "3", winner: null, historic: true });
  // This suite shares the page with the next night-action check.
  await escapeAndReturnToHost();
  await page.locator("[data-shell-overlay]").waitFor({ state: "hidden", timeout: 5000 });
}

async function pacifistSurvivalControl() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seed = async (variant: "healthy" | "dead" | "impaired" | "absent") => {
    const result = await page.evaluate(async (variant) => {
      const { model, engine, store, rules } = await window.PG_MODULES();

      const assignment = {
        1: "pacifist",
        2: "chambermaid",
        3: "sailor",
        4: "fool",
        5: "exorcist",
        6: "goon",
        7: "assassin",
        8: "po",
      };

      const game = model.createGame(8);
      game.scriptId = "bmr";
      game.script = {
        ...game.script,
        id: "bmr",
        name: "Bad Moon Rising",
        edition: "bmr",
        roles: [...rules.BMR_ALL],
      };

      for (const id of Object.keys(assignment)) {
        game.players[id].name = "P" + id;
        game.players[id].claimed = true;
      }

      game.setup.count = 8;
      game.setup.roles = [...new Set(Object.values(assignment))];
      game.setup.bluffs = [...rules.BMR_ALL]
        .filter((id) => !game.setup.roles.includes(id))
        .slice(0, 3);
      const dealt = engine.dealGame(game, { assignment });

      if (!dealt.ok) return dealt;
      engine.autoSecrets(game);
      game.phase = "seat";
      const started = engine.startNight(game);

      if (!started.ok) return started;

      while (engine.currentStep(game)) {
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
      }

      const night = engine.endNight(game);

      if (!night.ok) return night;

      if (variant === "dead") game.players["1"].alive = false;

      if (variant === "impaired")
        game.effects.push({
          id: "pacifist-check-drunk",
          kind: "drunk",
          sourceId: "7",
          targetId: "1",
          start: { phase: "day", number: 1 },
          expires: null,
          active: true,
        });

      if (variant === "absent") game.players["1"].roleId = "minstrel";

      return store.replaceState(game);
    }, variant);

    assert.equal(result.ok, true, variant + ": " + JSON.stringify(result));
    await settled();
    await route("/table");
    await escapeAndReturnToHost();
    await settled();
    await page.locator('[data-seat-open="2"]').click();
    await page.locator('[data-act="player-execute"]').click();

    return page.locator("[data-exec-survives]").count();
  };

  assert.equal(
    await seed("healthy"),
    1,
    "a living healthy Pacifist offers survival for a good target",
  );
  await page.locator('[data-seat-open="7"]').click();
  await page.locator('[data-act="player-execute"]').click();
  assert.equal(
    await page.locator("[data-exec-survives]").count(),
    0,
    "an evil target cannot survive",
  );
  assert.equal(await seed("dead"), 0, "a dead Pacifist offers no control");
  assert.equal(await seed("impaired"), 0, "an impaired Pacifist offers no control");
  assert.equal(await seed("absent"), 0, "a script without a living Pacifist offers no control");
}

async function dayChangeClearsExecutionDrafts() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "pacifist",
      2: "chambermaid",
      3: "sailor",
      4: "fool",
      5: "exorcist",
      6: "goon",
      7: "assassin",
      8: "po",
    };

    const game = model.createGame(8);
    game.scriptId = "bmr";
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [
        ...rules.BMR.townsfolk,
        ...rules.BMR.outsider,
        ...rules.BMR.minion,
        ...rules.BMR.demon,
      ],
    };

    for (const id of Object.keys(assignment)) {
      game.players[id].name = "P" + id;
      game.players[id].claimed = true;
    }

    game.setup.count = 8;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [
      ...rules.BMR.townsfolk,
      ...rules.BMR.outsider,
      ...rules.BMR.minion,
      ...rules.BMR.demon,
    ]
      .filter((id) => !game.setup.roles.includes(id))
      .slice(0, 3);
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const night = engine.endNight(game);

    if (!night.ok) return night;

    return store.replaceState(game);
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");
  await escapeAndReturnToHost();
  await settled();
  await page.locator('[data-seat-open="2"]').click();
  await page.locator('[data-act="player-execute"]').click();
  await page.locator("[data-exec-survives]").check();
  assert.equal(await page.locator("[data-exec-survives]").isChecked(), true);

  const changed = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const next = structuredClone(store.state);
    next.day.number += 1;

    return store.replaceState(next);
  });

  assert.equal(changed.ok, true);
  await settled();
  assert.equal(
    await page.locator("[data-exec-survives]").count(),
    0,
    "the survival flag does not survive a new day",
  );
  assert.equal(
    await page.locator('[data-act="execute"]').isDisabled(),
    true,
    "the previous execution target is cleared",
  );
}

// #986: a poisoned answer must not survive a correction restoring a healthy ability.
async function soberInformationAfterCorrection() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const seeded = await page.evaluate(async () => {
    const { store, engine, scripts } = await window.PG_MODULES();
    const assignment = { "1": "chef", "2": "empath", "3": "monk", "4": "poisoner", "5": "imp" };

    const setup = store.dispatch({
      type: "bagUpdate",
      payload: {
        patch: {
          script: scripts.troubleBrewingScript(),
          phase: "setup",
          count: 5,
          resetRoster: true,
          roles: Object.values(assignment),
          bluffs: [],
        },
      },
    });

    if (setup.status !== "allowed") return { error: JSON.stringify(setup) };
    const started = store.dispatch({ type: "startGame", payload: { options: { assignment } } });

    if (started.status !== "allowed") return { error: JSON.stringify(started) };

    for (const role of ["poisoner", "chef"]) {
      const step = engine.currentStep(store.state);

      if (!step || step.roleId !== role) return { error: "unexpected step " + step?.roleId };

      const payload: ExternalRecord = { key: step.key };

      if (role === "poisoner") payload.targetIds = ["2"];
      const done = store.dispatch({ type: "completeNightStep", payload });

      if (done.status !== "allowed") return { error: JSON.stringify(done) };
    }

    return {
      poisonId: store.state.effects.find((e) => e.kind === "poison" && e.targetId === "2")?.id,
    };
  });

  assert.ok(seeded.poisonId, JSON.stringify(seeded));
  await route("/table");
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-given-kind="number"]').selectOption("2");
  await page.locator("[data-info-template]").fill("2");
  await page.locator('[data-act="show-template"]').click();
  await page.locator("[data-player-card-text]").waitFor();
  assert.equal(await page.locator("[data-player-card-text]").innerText(), "2");
  await hideAndReturnToHost();
  await escapeAndReturnToHost();
  await settled();
  await page.locator('[data-seat-open="2"]').click();
  await page.locator('[data-correct="kind"]').selectOption("effect");
  await page.locator('[data-correct="effect"]').selectOption(seeded.poisonId!);
  await page.locator('[data-correct="reason"]').fill("Wrong poison");
  await page.locator('[data-act="apply-correction"]').click();
  await page.waitForFunction(async () => {
    const { store } = await window.PG_MODULES();

    return store.state.effects.some(
      (e) => e.kind === "poison" && e.targetId === "2" && e.active === false,
    );
  });
  await page.locator('[data-act="complete"]').click();
  assert.equal(await page.locator("[data-info-template]").count(), 0);
  await page.locator('[data-act="show-info"]').click();
  const answer = page.locator("[data-player-card-text]");
  await answer.waitFor();
  assert.match(await answer.innerText(), /\b0\b/);
  assert.doesNotMatch(await answer.innerText(), /\b2\b/);
  await hideAndReturnToHost();
  await page.locator('[data-act="step-confirm"]').click();

  const recorded = await page.evaluate(async () => {
    const { store, engine } = await window.PG_MODULES();
    const step = store.state.night.queue.find((s) => s.roleId === "empath");

    return {
      done: step?.done,
      value: step?.given?.value,
      replay: engine.replay(store.state.journal).ok,
    };
  });

  assert.deepEqual(recorded, { done: true, value: 0, replay: true });
}

async function correctionSurface() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "chef",
      2: "empath",
      3: "soldier",
      4: "poisoner",
      5: "imp",
      6: "butler",
    };

    const game = model.createGame(6);
    game.scriptId = "tb";
    game.script = {
      ...game.script,
      id: "tb",
      name: "Trouble Brewing",
      edition: "tb",
      roles: [...rules.TB.townsfolk, ...rules.TB.outsider, ...rules.TB.minion, ...rules.TB.demon],
    };

    for (const id of Object.keys(assignment)) {
      game.players[id].name = "P" + id;
      game.players[id].claimed = true;
    }

    game.setup.count = 6;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const night = engine.endNight(game);

    if (!night.ok) return night;
    game.effects.push({
      id: "eff-check-poison",
      kind: "poison",
      sourceId: "4",
      targetId: "2",
      start: { phase: "day", number: 1 },
      expires: null,
      active: true,
    });
    game.players["3"].shownRoleId = "chef";

    return store.replaceState(game);
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");
  await escapeAndReturnToHost();
  await settled();

  await page.locator('[data-seat-open="2"]').click();
  await page.locator('[data-act="player-correct"]').click();
  // A live correction used to persist two Chefs and reopen as a blank table (#909).
  const before = await page.evaluate(() => localStorage.getItem("pg.game.v4"));
  assert.ok(before);
  await page.locator('[data-correct="kind"]').selectOption("role");
  await page.locator('[data-correct="role-value"]').selectOption("chef");
  await page.locator('[data-correct="reason"]').fill("Duplicate character");
  await page.locator('[data-act="apply-correction"]').click();
  const failure = page.locator('[role="dialog"] [role="alert"]');
  await failure.waitFor();
  assert.ok((await failure.innerText()).trim().length > 0);
  assert.equal(await page.evaluate(() => localStorage.getItem("pg.game.v4")), before);
  await page.locator('[data-correct="kind"]').selectOption("effect");
  assert.equal(await failure.count(), 0);
  await page.locator('[data-correct="effect"]').selectOption("eff-check-poison");
  await page.locator('[data-correct="reason"]').fill("The effect ended.");
  await page.locator('[data-act="apply-correction"]').click();
  await page.waitForFunction(async () => {
    const { store } = await window.PG_MODULES();
    const effect = store.state.effects.find((item) => item.id === "eff-check-poison");

    return effect ? effect.active === false : false;
  });

  await page.locator('[data-seat-open="3"]').click();
  await page.locator('[data-act="player-correct"]').click();
  await page.locator('[data-correct="kind"]').selectOption("shown");
  await page.locator('[data-correct="shown"]').selectOption("soldier");
  await page.locator('[data-correct="reason"]').fill("The shown card was wrong.");
  await page.locator('[data-act="apply-correction"]').click();
  await page.waitForFunction(
    async () => (await window.PG_MODULES()).store.state.players["3"].shownRoleId === "soldier",
  );

  const journal = await page.evaluate(async () =>
    (await window.PG_MODULES()).store.state.log.map((entry) => entry.title),
  );

  assert.ok(
    journal.some((title) => title.includes("правк") || title.includes("Правк")),
    "the journal records the correction reason: " + JSON.stringify(journal.slice(-4)),
  );
}

async function secretsChecks() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();

    const assignment = {
      1: "washerwoman",
      2: "chef",
      3: "soldier",
      4: "saint",
      5: "spy",
      6: "imp",
    };

    const game = model.createGame(6);
    game.setup.count = 6;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.phase = "seat";

    return store.replaceState(game);
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/secrets");

  const label = () =>
    page
      .locator('[data-obligation="washerwoman"]')
      .innerText()
      .then((value) => value || "");

  assert.match(await label(), /○/, "an unanswered obligation is not done");

  const setInfo = (roleId: string, pair: string[]) =>
    page.evaluate(
      async ({ roleId, pair }) => {
        const { store } = await window.PG_MODULES();

        return store.dispatch({
          id: "secrets-" + crypto.randomUUID(),
          type: "setSetupInfo",
          payload: { roleId: "washerwoman", info: { roleId, pair } },
        });
      },
      { roleId, pair },
    );

  assert.equal((await setInfo("empath", ["1", "2"])).status, "allowed");
  assert.match(await label(), /○/, "a not-in-play role without the Spy is not done");
  assert.equal((await setInfo("chef", ["1", "2"])).status, "allowed");
  assert.match(await label(), /✓/, "the real Chef with a fitting pair is done");
  assert.equal((await setInfo("empath", ["1", "5"])).status, "allowed");
  assert.match(await label(), /✓/, "the Spy in the pair makes the not-in-play role legal");
}

async function notesDebounce() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();

    const assignment = {
      1: "chef",
      2: "empath",
      3: "soldier",
      4: "poisoner",
      5: "imp",
      6: "butler",
    };

    const game = model.createGame(6);
    game.setup.count = 6;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const night = engine.endNight(game);

    if (!night.ok) return night;

    return store.replaceState(game);
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");
  await escapeAndReturnToHost();
  await settled();
  await page.locator('[data-act="menu"]').click();
  await page.locator("[data-notes]").waitFor();

  const before = await page.evaluate(
    async () => (await window.PG_MODULES()).store.state.journal.entries.length,
  );

  const text = "Заметка ведущего ".repeat(6).slice(0, 100);
  const field = page.locator("[data-notes]");

  for (let index = 10; index <= text.length; index += 10) {
    await field.fill(text.slice(0, index));
  }

  await field.fill(text);
  await page.waitForTimeout(1200);

  const after = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return { entries: store.state.journal.entries.length, notes: store.state.notes };
  });

  assert.equal(after.notes, text, "the debounced commit stores the whole note");
  assert.ok(
    after.entries - before <= 1,
    "100 typed characters journal at most one command, got " + (after.entries - before),
  );
  await page.reload();
  await page.waitForSelector(".host");
  await route("/table");
  await page.locator('[data-act="menu"]').click();
  assert.equal(await page.locator("[data-notes]").inputValue(), text, "the note survives a reload");

  // Suspend during the next input event, before the timer or blur can commit it.
  await page.evaluate(() => {
    window.addEventListener("input", () => window.dispatchEvent(new Event("pagehide")), {
      once: true,
    });
  });
  await field.fill("Last edit before suspension");
  assert.equal(
    await page.evaluate(() => JSON.parse(localStorage.getItem("pg.game.v4")!).notes),
    "Last edit before suspension",
  );
}

async function queuePanelReachable() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();

    const assignment = {
      1: "chef",
      2: "empath",
      3: "soldier",
      4: "poisoner",
      5: "imp",
      6: "butler",
    };

    const game = model.createGame(6);
    game.setup.count = 6;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const night = engine.endNight(game);

    if (!night.ok) return night;

    return store.replaceState(game);
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");
  await escapeAndReturnToHost();
  await settled();
  await page.locator('[data-act="menu"]').click();
  await page.locator('[data-panel="queue"]').waitFor();
  assert.equal(await page.locator('[data-panel="queue"]').count(), 1, "the queue is reachable");
  await page.locator('[data-act="show-order"]').click();
  assert.equal(
    await page.locator('[data-act="show-order"]').getAttribute("aria-expanded"),
    "true",
    "the night order opens",
  );
  assert.ok(
    (await page.locator('[data-panel="queue"] ol li').count()) > 0,
    "the order lists steps",
  );
}

async function seedImpHeirNight2(third: "empath" | "fortuneteller" = "empath") {
  const result = await page.evaluate(async (third) => {
    const { model, engine, store } = await window.PG_MODULES();

    const assignment = {
      1: "soldier",
      2: "mayor",
      3: third,
      4: "chef",
      5: "virgin",
      6: "slayer",
      7: "washerwoman",
      8: "poisoner",
      9: "scarletwoman",
      10: "imp",
    };

    const game = model.createGame(10);
    Object.keys(assignment).forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 10;
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = ["monk", "ravenkeeper", "undertaker"];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;

    while (engine.currentStep(game))
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    const night = engine.endNight(game);

    if (!night.ok) return night;
    const day = engine.endDay(game);

    if (!day.ok) return day;
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  }, third);

  assert.equal(result.ok, true, JSON.stringify(result));
}

// Issue #200, Imp r3242: after a night self-kill the host names the new Imp,
// who is woken once that night ("Wake the new Imp, show them the YOU ARE info
// token") and not again the next night, when it wakes only for its own step.
async function newDemonWakesOnce() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedImpHeirNight2();
  await settled();
  await route("/table");

  const current = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const step = engine.currentStep(store.state);

      if (!step) return null;

      return step.system ? step.system : step.roleId + ":" + step.actorId;
    });

  const wakes = () =>
    page.evaluate(async () => {
      const { store } = await window.PG_MODULES();

      return store.state.night.queue.filter((step) => step.system === "demonchange").length;
    });

  const confirmWith = async (targetId: string) => {
    await page.locator(`[data-target][data-id="${targetId}"]`).click();
    await completeStep();
    await settled();
  };

  // The Poisoner poisons the Scarlet Woman, so she does not take the role, and
  // the Imp kills itself.
  assert.equal(await current(), "poisoner:8", "night 2 opens on the Poisoner");
  await confirmWith("9");
  assert.equal(await current(), "imp:10");
  await confirmWith("10");

  // The host names the Poisoner as the new Imp, from the dock.
  await page.waitForSelector("[data-dock-heir] [data-heir]");
  await overflow();
  await page.screenshot({ path: join(screenshots, "demon-wake-heir-390.png") });
  await page.locator('[data-dock-heir] [data-heir][data-id="8"]').click();
  await settled();
  assert.equal(await current(), "demonchange", "the new Imp is woken next, before the Empath");
  assert.equal(await wakes(), 1);
  await overflow();
  await page.screenshot({ path: join(screenshots, "demon-wake-step-390.png") });
  const confirm = page.locator('[data-act="step-confirm"]');

  if (!(await confirm.count())) await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.equal(await current(), "empath:3");
  await finishNight();
  await page.waitForFunction(
    async () => (await window.PG_MODULES()).store.state.phase === "day",
    null,
    { timeout: 3000 },
  );

  // Day 2 ends with no execution. On night 3 the new Imp wakes for its own
  // step only.
  await page.locator('[data-act="end-day"]').click();
  await page.waitForFunction(
    async () => (await window.PG_MODULES()).store.state.phase === "night",
    null,
    { timeout: 3000 },
  );
  assert.equal(await wakes(), 0, "the new Imp is not shown the YOU ARE token again");
  assert.equal(await current(), "imp:8", "night 3 opens on the new Imp's own step");
  await overflow();
  await page.screenshot({ path: join(screenshots, "demon-wake-night-3-390.png") });
}

// Issue #200, Goon r3286: "The Goon still changes alignment, and makes the
// player drunk, if the player choosing the Goon was already drunk or poisoned."
// A Pukka poisoned by its own poison chooses the sober Goon on night 3.
async function pukkaChoosesGoonWhileSelfPoisoned() {
  await page.setViewportSize({ width: 390, height: 844 });

  const result = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "pukka",
      2: "goon",
      3: "chambermaid",
      4: "pacifist",
      5: "professor",
      6: "gossip",
      7: "sailor",
      8: "mastermind",
    };

    const game = model.createGame(8);
    game.scriptId = "bmr";
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };
    Object.keys(assignment).forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 8;
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = ["exorcist", "innkeeper", "grandmother"];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;

    const toPukka = () => {
      while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "pukka")
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");

      return engine.currentStep(game)!;
    };

    // Night 1 the Pukka poisons the Chambermaid, night 2 itself.
    for (const targetId of ["3", "1"]) {
      const done = engine.completeStep(game, toPukka().key, { targetIds: [targetId] });

      if (!done.ok) return done;

      while (engine.currentStep(game))
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
      const night = engine.endNight(game);

      if (!night.ok) return night;
      const day = engine.endDay(game);

      if (!day.ok) return day;
    }

    toPukka();
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();
  await route("/table");

  const read = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const { state } = store;
      const step = state.night.queue.find((entry) => entry.roleId === "pukka");

      return {
        night: state.night.number,
        current: engine.currentStep(state)?.roleId ?? engine.currentStep(state)?.system ?? null,
        pukkaImpaired: engine.isImpaired(state, "1"),
        done: step?.done ?? false,
        goonTeam: state.players["2"].team,
        goonDrunk: state.effects.filter((effect) => effect.bmr === "goon").length,
      };
    });

  assert.deepEqual(
    await read(),
    {
      night: 3,
      current: "pukka",
      pukkaImpaired: true,
      done: false,
      goonTeam: "good",
      goonDrunk: 0,
    },
    "night 3 opens on the Pukka's step, the Pukka poisoned by its own poison",
  );

  await page.locator('[data-target][data-id="2"]').click();
  await settled();
  assert.equal(
    await page.locator("[data-preview-reason]").count(),
    0,
    "the preview of the choice names no rejection",
  );
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-act="step-confirm"]');
  await overflow();
  await page.screenshot({ path: join(screenshots, "pukka-goon-step-390.png") });
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.equal(await page.locator("[data-rejection]").count(), 0, "the step is not refused");
  assert.deepEqual(
    await read(),
    {
      night: 3,
      current: "goonalignment",
      pukkaImpaired: true,
      done: true,
      goonTeam: "evil",
      goonDrunk: 1,
    },
    "the Pukka is drunk and the Goon receives a dedicated handoff before the next wake",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "pukka-goon-done-390.png") });
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="show-step-reveal"]').click();
  const card = page.locator("[data-player-card]");
  await card.waitFor();
  assert.match(await card.locator("[data-reveal-recipient]").innerText(), /Player 2/);
  assert.equal(
    await card.locator('[data-reveal-part="alignment"][data-reveal-alignment="evil"]').count(),
    1,
  );
  assert.equal(
    await card.locator('[data-reveal-part="role"], [data-reveal-part="player"]').count(),
    0,
  );
  assert.doesNotMatch(
    await card.innerText(),
    /Player 1|Pukka|Пукка/i,
    "the chooser is not on the card",
  );
  await hideAndReturnToHost();
  await card.waitFor({ state: "detached" });
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.equal((await read()).current, "professor", "the next wake follows the private handoff");
}

// Issue #200, Goon r3286 §How to Run: when the Goon's alignment changes, wake
// the Goon and give a thumbs-up or thumbs-down indicating the new alignment.
// The player handoff shows it on the role card; the host journal keeps the
// consequence. No real role, note or effect joins the handoff.
async function goonAlignmentReveal() {
  await page.setViewportSize({ width: 390, height: 844 });

  const result = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "pukka",
      2: "goon",
      3: "chambermaid",
      4: "pacifist",
      5: "professor",
      6: "gossip",
      7: "sailor",
      8: "mastermind",
    };

    const game = model.createGame(8);
    game.scriptId = "bmr";
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };
    Object.keys(assignment).forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = id !== "2";
    });
    game.setup.count = 8;
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = ["exorcist", "innkeeper", "grandmother"];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.phase = "seat";
    engine.autoSecrets(game);
    const start = engine.startNight(game);

    if (!start.ok) return start;

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "pukka")
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    const step = engine.currentStep(game);

    if (!step) return { ok: false, error: "no Pukka step" };
    const done = engine.completeStep(game, step.key, { targetIds: ["2"] });

    if (!done.ok) return done;
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();

  const goon = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();

    return {
      team: store.state.players["2"].team,
      drunk: engine.isImpaired(store.state, "1"),
      shownRoleId: store.state.players["2"].shownRoleId,
    };
  });

  assert.deepEqual(
    goon,
    { team: "evil", drunk: true, shownRoleId: "goon" },
    "the Pukka is drunk and the Goon turns evil",
  );

  await route("/table");
  await openTableMenu();
  const hostLog = await page.locator("[data-log]").innerText();
  assert.match(hostLog, /Наёмник теперь злой/, "the host journal records the new alignment");
  await overflow();
  await page.screenshot({ path: join(screenshots, "goon-alignment-table-390.png") });

  await route("/player");
  await page.locator('[data-seat="1"]').click();
  await page.waitForSelector('[data-role-card="revealed"]');
  const card = await page.locator('[data-role-card="revealed"]').innerText();
  assert.match(card, /evil|злой/i, "the Goon sees the evil alignment after turning");
  assert.doesNotMatch(
    card,
    /outsider|изгои/i,
    "the printed role team is replaced by the revealed alignment",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "goon-alignment-player-390.png") });
}

// Mayor r3261: "If you die at night, another player might die instead." The
// Storyteller decides, so the table asks and never answers (AGENTS.md): a seat
// tap on the Mayor leaves the redirect unanswered and the step blocked.
async function mayorRedirectIsAsked() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedMayorNight2();
  await route("/table");

  const stepRole = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const step = engine.currentStep(store.state);

      return step && (step.roleId || step.system);
    });

  assert.equal(await stepRole(), "poisoner");
  await page.locator('[data-target][data-id="2"]').click();
  await settled();
  await completeStep();
  await settled();
  assert.equal(await stepRole(), "imp");

  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  assert.equal(
    await page.locator('[data-table-dock] [data-blocker-reason="redirect"]').count(),
    1,
    "the dock asks for the Mayor's fate",
  );
  await page.locator('[data-act="complete"]').click();
  const select = page.locator("select[data-redirect]");
  assert.equal(await select.count(), 1, "a healthy Mayor offers a redirection");
  assert.equal(await select.inputValue(), "", "the seat tap leaves the Mayor's fate unanswered");
  assert.equal(
    await page.locator('[data-act="step-confirm"]').isDisabled(),
    true,
    "the step waits for the host's answer",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "mayor-redirect-asked-390.png") });

  await select.selectOption("none");
  await settled();
  assert.equal(await page.locator('[data-act="step-confirm"]').isDisabled(), false);
  await page.locator('[data-act="step-confirm"]').click();
  await settled();

  const after = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return { mayorAlive: store.state.players["1"].alive, deaths: store.state.deaths.length };
  });

  assert.deepEqual(after, { mayorAlive: false, deaths: 1 }, "the host let the Mayor die");

  await seedMayorRedirectTargets("vigormortis");
  await route("/table");
  await page.locator('[data-target][data-id="1"]').click();
  await page.locator('[data-table-dock] [data-blocker-reason="redirect"]').waitFor();
  await page.locator('[data-act="complete"]').click();
  const confirm = page.locator('[data-act="step-confirm"]');
  assert.equal(await select.inputValue(), "", "the Minion redirect starts unanswered");
  assert.equal(await confirm.isDisabled(), true, "the step waits for the redirect");
  assert.equal(
    await select.locator('option[value="1"]').count(),
    0,
    "the Mayor is not a replacement for the Minion",
  );
  assert.equal(await select.locator('option[value="none"]').count(), 1);
  await select.selectOption("6");
  const poison = page.locator("select[data-bmr-poison]");
  assert.equal(
    await poison.inputValue(),
    "1",
    "the Soldier is immune, so the Mayor is the only poison neighbour",
  );
  assert.equal(
    await poison.locator('option[value="5"]').count(),
    0,
    "the protected Soldier is not a poison choice",
  );
  assert.equal(await confirm.isDisabled(), false, "the sole poison choice enables confirm");
  await select.selectOption("2");
  assert.equal(await poison.count(), 0, "a dead replacement leaves no poison choice");
  assert.equal(await confirm.isDisabled(), false);
  await overflow();
  await confirm.click();
  await settled();

  const mixed = await page.evaluate(async () => {
    const { state } = (await window.PG_MODULES()).store;

    return {
      mayorAlive: state.players["1"].alive,
      minionAlive: state.players["6"].alive,
      nightDeaths: state.deaths.filter((death) => death.phase === "night" && death.number === 2)
        .length,
      completed: state.night.queue.find((step) => step.roleId === "vigormortis")?.done,
    };
  });

  assert.deepEqual(mixed, { mayorAlive: true, minionAlive: true, nightDeaths: 0, completed: true });
}

// Imp r3242: "If the Imp killed themself at night, choose an alive Minion [...]
// Wake the new Imp". The heir is the night's question until the host answers:
// the dock and the table show it at once and offer no control of the step
// that waits behind it.
async function heirQuestionLeadsTheNight() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedImpHeirNight2("fortuneteller");
  await settled();
  await route("/table");

  const current = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const step = engine.currentStep(store.state);

      if (!step) return null;

      return step.system ? step.system : step.roleId + ":" + step.actorId;
    });

  for (const targetId of ["9", "10"]) {
    await page.locator(`[data-target][data-id="${targetId}"]`).click();
    await completeStep();
    await settled();
  }

  assert.equal(
    await current(),
    "fortuneteller:3",
    "the engine's next step is the Fortune Teller's",
  );

  const heirLabel = /Choose the Demon heir|Выберите наследника Демона|Demonun varisini seç/;
  assert.match(await page.locator("[data-dock-step]").innerText(), heirLabel);
  assert.match(await page.locator("[data-hub-step]").innerText(), heirLabel);
  assert.deepEqual(
    await page
      .locator("[data-dock-heir] [data-heir]")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-id"))),
    ["8", "9"],
    "the dock offers both Minions",
  );

  for (const act of ["complete", "skip", "reset-step", "end-night"]) {
    assert.equal(
      await page.locator(`[data-table-dock] [data-act="${act}"]`).count(),
      0,
      `the dock offers no ${act} while the heir is unnamed`,
    );
  }

  assert.equal(
    await page.locator("[data-target]").count(),
    0,
    "no seat is a target of the Fortune Teller",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "heir-question-dock-390.png") });
  // A seat tap opens the player's correction, as on a step without targets,
  // and chooses no target for the Fortune Teller.
  await page.locator('[data-seat-open="4"]').click();
  await page.waitForSelector('[data-correct="player"]');
  assert.equal(
    await page.locator('[data-correct="player"]').inputValue(),
    "4",
    "the seat tap opens that player's correction",
  );
  await escapeAndReturnToHost();
  await page.waitForSelector('[data-correct="player"]', { state: "detached" });

  await page.locator('[data-dock-heir] [data-heir][data-id="8"]').click();
  await settled();
  assert.equal(await current(), "demonchange", "the named heir is woken next");
  assert.equal(await page.locator("[data-dock-heir]").count(), 0);
  assert.equal(await page.locator('[data-table-dock] [data-act="complete"]').count(), 1);

  const roles = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return { heir: store.state.players["8"].roleId, other: store.state.players["9"].roleId };
  });

  assert.deepEqual(roles, { heir: "imp", other: "scarletwoman" });

  // The wake done, the Fortune Teller's step opens with no target chosen.
  await completeStep();
  await settled();
  assert.equal(await current(), "fortuneteller:3");
  assert.equal(
    await page.locator('[data-target][aria-pressed="true"]').count(),
    0,
    "the earlier seat tap chose no target",
  );
}

// Imp r3242: the heir comes first even in a step sheet that was open when
// another window recorded the Imp's self-kill. The sheet adopts the saved game
// and asks only for the heir; it offers no control of the step behind it.
async function heirQuestionLeadsAnOpenSheet() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedImpHeirNight2("fortuneteller");
  await settled();
  await route("/table");
  // The sheet can only open once the step has its targets (issue #311).
  await page.locator('[data-target][data-id="1"]').click();
  await page.locator('[data-target][data-id="2"]').click();
  await page.locator('[data-table-dock] [data-act="complete"]').click();
  await page.waitForSelector('[data-act="step-confirm"]');

  const other = await context.newPage();
  await other.goto(url);
  await other.evaluate(() => {
    history.pushState(null, "", "/pocket/table");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await other.waitForSelector(".host");

  const recorded = await other.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    const statuses: string[] = [];

    for (const targetId of ["9", "10"]) {
      const step = engine.currentStep(store.state);

      if (!step) return { statuses, pending: false };
      statuses.push(
        store.dispatch({
          type: "completeNightStep",
          payload: { key: step.key, targetIds: [targetId] },
        }).status,
      );
    }

    return { statuses, pending: Boolean(engine.demonChangePending(store.state)) };
  });

  await other.close();
  assert.deepEqual(recorded, { statuses: ["allowed", "allowed"], pending: true });

  // The host's window adopts the other window's save with the sheet open.
  await page.waitForFunction(async () => {
    const { engine, store } = await window.PG_MODULES();

    return Boolean(engine.demonChangePending(store.state));
  });
  await page.waitForSelector('[role="dialog"] [data-heir]');
  assert.deepEqual(
    await page
      .locator('[role="dialog"] [data-heir]')
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-id"))),
    ["8", "9"],
    "the open sheet offers both Minions",
  );

  for (const act of ["step-skip", "step-confirm"]) {
    assert.equal(
      await page.locator(`[data-act="${act}"]`).count(),
      0,
      `the open sheet offers no ${act} while the heir is unnamed`,
    );
  }

  await overflow();
  await page.screenshot({ path: join(screenshots, "heir-question-sheet-390.png") });

  await page.locator('[role="dialog"] [data-heir][data-id="8"]').click();
  await page.waitForFunction(async () => {
    const { store } = await window.PG_MODULES();

    return store.state.players["8"].roleId === "imp";
  });
  // The sheet goes on with the new Imp's wake; close it for the next check.
  await page.waitForSelector('[data-act="step-confirm"]');
  await escapeAndReturnToHost();
  await page.waitForSelector('[data-act="step-confirm"]', { state: "detached" });
}

// Chef r3193, Example 4: beside a Spy the Chef's count is one the Storyteller
// picks among the registrations. It is a registration, not false information.
async function chefRegistrationIsLabelled() {
  await page.setViewportSize({ width: 390, height: 844 });

  const result = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();

    const assignment = {
      1: "chef",
      2: "spy",
      3: "imp",
      4: "empath",
      5: "soldier",
    };

    const game = model.createGame(5);
    Object.keys(assignment).forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 5;
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = [];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "chef")
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true, step: engine.currentStep(game)?.roleId };
  });

  assert.deepEqual(result, { ok: true, step: "chef" });
  await settled();
  await route("/table");
  await page.locator('[data-act="complete"]').click();
  const select = page.locator("select[data-given]");
  await select.waitFor();

  // The label is upper-cased by CSS; read its text, not its rendering.
  const label = (
    (await page.locator("label:has(select[data-given]) > .label").textContent()) ?? ""
  ).trim();

  assert.match(
    label,
    /^(Registration|Регистрация|Qeydəalma)$/,
    "the Chef's count is a registration",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "chef-registration-label-390.png") });
  await escapeAndReturnToHost();
}

// #919: seat 5 is a sober Sage. On the optional wake, deciding who killed
// that same seat changes both the source in the journal and the wake queue.
async function createdDemonSource() {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const [original, source] of [
    [false, "discretion"],
    [false, "attack"],
    [true, "discretion"],
    [true, "attack"],
    [true, "none"],
  ] as const) {
    const seeded = await page.evaluate(async (original: boolean) => {
      const { model, engine, store, rules } = await window.PG_MODULES();

      const roles = [
        "clockmaker",
        "barber",
        "klutz",
        "artist",
        "sage",
        "pithag",
        "dreamer",
        "fanggu",
      ];

      const game = model.createGame(8);
      game.scriptId = "snv";
      game.script = {
        ...game.script,
        id: "snv",
        name: "Sects & Violets",
        edition: "snv",
        roles: [...rules.SNV_ALL],
      };
      game.setup.count = 8;
      game.setup.roles = roles;
      game.setup.bluffs = ["flowergirl", "juggler", "mathematician"];
      game.order.forEach((id) => {
        game.players[id].name = "Player " + id;
        game.players[id].claimed = true;
      });
      const assignment = Object.fromEntries(game.order.map((id, i) => [id, roles[i]]));
      const dealt = engine.dealGame(game, { assignment });

      if (!dealt.ok) return false;
      engine.autoSecrets(game);
      game.phase = "seat";

      if (!engine.startNight(game).ok) return false;

      while (engine.currentStep(game))
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key);

      if (!engine.endNight(game).ok || !engine.endDay(game).ok) return false;
      const pit = engine.currentStep(game);

      if (pit?.roleId !== "pithag") return false;
      const made = engine.completeStep(game, pit.key, { targetIds: ["3"], roleId: "nodashii" });

      if (!made.ok) return false;

      while (engine.currentStep(game)?.system === "rolechange") {
        if (!engine.completeStep(game, engine.currentStep(game)!.key, {}).ok) return false;
      }

      // The original Fang Gu's unrelated turn has no bearing on the new Demon's source.
      if (!original && engine.currentStep(game)?.roleId === "fanggu")
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key);

      if (
        engine.currentStep(game)?.roleId !== (original ? "fanggu" : "nodashii") ||
        engine.isImpaired(game, "5")
      )
        return false;
      const result = store.replaceState(game);
      dispatchEvent(new PopStateEvent("popstate"));

      return result.ok;
    }, original);

    assert.equal(seeded, true, "seed selected Demon wake");
    await settled();
    await route("/table");
    await page.locator('[data-target][data-id="5"]').click();
    await page.locator('[data-act="complete"]').click();
    const mark = page.locator('[data-bmr-death][data-id="5"]');
    const confirm = page.locator('[data-act="step-confirm"]');
    const buttons = page.locator("[data-death-source]");
    assert.equal(await buttons.count(), 0);

    if (source === "none") {
      assert.equal(await confirm.isDisabled(), false, "the original Demon may record no death");
      await confirm.click();
      await settled();

      const outcome = await page.evaluate(async () => {
        const { engine, store } = await window.PG_MODULES();
        const state = store.state;
        const r = engine.replay(structuredClone(state.journal));

        return {
          alive: state.players["5"].alive,
          completed: state.night.queue.some((s) => s.roleId === "fanggu" && s.done),
          replay:
            r.ok &&
            JSON.stringify(engine.canonicalState(r.state)) ===
              JSON.stringify(engine.canonicalState(state)),
        };
      });

      assert.deepEqual(outcome, { alive: true, completed: true, replay: true });
      continue;
    }

    await mark.click();
    await page.waitForSelector('[data-death-source-target="5"]');
    assert.equal(await buttons.count(), 2);
    assert.equal(await page.locator('[data-death-source][aria-pressed="true"]').count(), 0);
    assert.ok(await confirm.isDisabled());
    await page.locator('[data-death-source="attack"]').click();
    assert.equal(await confirm.isDisabled(), false);
    await mark.click();
    assert.equal(await buttons.count(), 0);
    await mark.click();
    assert.ok(await confirm.isDisabled(), "unmarking the death discards the old source");
    await page.locator('[data-death-source="' + source + '"]').click();
    assert.equal(await confirm.isDisabled(), false);
    await overflow();
    await confirm.click();
    await settled();

    const result = await page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const state = store.state;
      const death = state.deaths.find((item) => item.playerId === "5");
      const replayed = engine.replay(structuredClone(state.journal));

      return {
        killer: death?.ability,
        attacker: death?.attackerId,
        wakes: state.night.queue.some((s) => s.roleId === "sage" && s.actorId === "5"),
        replay:
          replayed.ok &&
          JSON.stringify(engine.canonicalState(replayed.state)) ===
            JSON.stringify(engine.canonicalState(state)),
      };
    });

    const attack = source === "attack";
    assert.deepEqual(result, {
      killer: attack ? (original ? "fanggu" : "nodashii") : "pithag",
      attacker: attack ? (original ? "8" : "3") : "6",
      wakes: attack,
      replay: true,
    });
  }
}

async function seedPitHag(poisoned = false) {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async (impaired: boolean) => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const roles = [
      "clockmaker",
      "dreamer",
      "artist",
      "juggler",
      "sweetheart",
      "klutz",
      "barber",
      "pithag",
      "fanggu",
    ];

    const game = model.createGame(roles.length);
    game.scriptId = "snv";
    game.script = {
      ...game.script,
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      roles: [...rules.SNV_ALL],
    };
    game.setup.count = roles.length;
    game.setup.roles = [...roles];
    game.setup.bluffs = ["sage", "oracle", "savant"];
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    const assignment = Object.fromEntries(game.order.map((id, index) => [id, roles[index]]));
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";

    if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const endedNight = engine.endNight(game);

    if (!endedNight.ok) return { ok: false, step: "night 1", endedNight };
    const endedDay = engine.endDay(game);

    if (!endedDay.ok) return { ok: false, step: "day 1", endedDay };

    if (!engine.startNight(game).ok) return { ok: false, error: "night 2 did not start" };

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "pithag") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (engine.currentStep(game)?.roleId !== "pithag") {
      return {
        ok: false,
        error: "the Pit-Hag does not wake",
        queue: game.night.queue.map((s) => s.roleId),
      };
    }

    if (impaired) {
      game.effects.push({
        id: "browser-pithag-poison",
        kind: "poison",
        sourceId: "9",
        targetId: "8",
        start: { phase: "night", number: 2 },
        expires: { phase: "day", number: 2 },
        active: true,
      });
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  }, poisoned);

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");
}

async function pithagAlignmentPrivate() {
  const hint = page.locator("[data-pithag-alignment-preview]");
  const badges = page.locator("[data-good-demon-badge]");
  const rolePicker = page.locator("[data-bmr-role]");

  const settings = [
    {
      lang: "ru",
      good: /останется на стороне добра/,
      evil: /останется на стороне зла/,
      badge: "Добрый",
    },
    { lang: "en", good: /stay on the good team/, evil: /stay on the evil team/, badge: "Good" },
    { lang: "az", good: /yaxşı tərəfdə qalacaq/, evil: /pis tərəfdə qalacaq/, badge: "Yaxşı" },
  ];

  const choose = async (seat: string, role: string) => {
    await page.locator(`[data-target][data-id="${seat}"]`).click();
    await page.locator('[data-act="complete"]').click();
    await rolePicker.selectOption(role);
    await settled();
  };

  const confirm = async () => {
    await page.locator('[data-act="step-confirm"]').click();
    await settled();
  };

  await seedPitHag(true);
  await choose("1", "nodashii");
  assert.equal(await hint.count(), 0, "a poisoned Pit-Hag cannot promise a transformation");
  await escapeAndReturnToHost();

  for (const { lang, good, evil, badge } of settings) {
    await seedPitHag();
    await chooseLanguage(lang);
    await choose("8", "fanggu");
    assert.equal(await hint.count(), 0, "the original living Fang Gu cannot be duplicated");
    await rolePicker.selectOption("nodashii");
    assert.match(await hint.innerText(), evil);
    assert.equal(await page.locator('[data-seat-open="8"] [data-seat-role="pithag"]').count(), 1);
    await confirm();
    assert.equal(await page.locator('[data-seat-open="8"] [data-seat-role="nodashii"]').count(), 1);
    assert.equal(await page.locator('[data-seat-open="9"] [data-seat-role="fanggu"]').count(), 1);
    assert.equal(await badges.count(), 0, "there are no extra badges on two evil Demons");

    await seedPitHag();
    await choose("1", "nodashii");
    const text = await hint.innerText();
    assert.match(text, /Player 1/);
    assert.match(text, good);
    await confirm();
    const newDemon = page.locator('[data-seat-open="1"]');
    const oldDemon = page.locator('[data-seat-open="9"]');
    assert.equal(await newDemon.locator("[data-good-demon-badge]").innerText(), badge);
    assert.equal(await oldDemon.locator("[data-good-demon-badge]").count(), 0);
    assert.equal(await newDemon.locator('[data-seat-role="nodashii"]').count(), 1);
    assert.equal(await oldDemon.locator('[data-seat-role="fanggu"]').count(), 1);
    assert.ok((await newDemon.getAttribute("aria-label"))?.split(", ").includes(badge));
    await overflow();

    await page.locator('[data-act="complete"]').click();
    await page.locator('[data-act="show-step-reveal"]').click();
    await page.locator("[data-reveal-card]").waitFor();
    assert.equal(await badges.count(), 0, "the host badge is not mounted during handoff");
    assert.equal(await hint.count(), 0, "the player card does not contain the host's preview");
    assert.ok(!(await newDemon.getAttribute("aria-label"))?.split(", ").includes(badge));
    await hideAndReturnToHost();

    await route("/player");
    assert.equal(await badges.count(), 0, "no new fields on the player surface");
    await route("/seat");
    await page.locator("[data-seat-locked]").waitFor();
    assert.equal(await badges.count(), 0, "no badge on the locked seating screen");
    // The hide-roles control is a setup-only surface. Keep the role and team
    // from this game but put the browser fixture back into that phase.
    await page.evaluate(async () => {
      const { store } = await window.PG_MODULES();
      store.run((fixture) => {
        fixture.phase = "seat";
      });
    });
    const showRoles = page.locator('[data-act="seat-roles"]');

    if ((await showRoles.getAttribute("aria-pressed")) === "true") await showRoles.click();
    assert.equal(await showRoles.getAttribute("aria-pressed"), "false");
    assert.equal(await page.locator("[data-seat-role]").count(), 0);
    assert.equal(await badges.count(), 0, "no alignment badge in hidden seating mode");
  }

  await chooseLanguage("en");
  await route("/table");
}

// Pit-Hag r3326: "If a Demon is made, deaths tonight are arbitrary." The death
// control must appear after the host drafts a not-in-play Demon, and the
// outcome must land a real death that the journal replays and undo returns.
async function pithagArbitraryDeathReachable() {
  await seedPitHag();
  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  await page.locator("[data-bmr-role]").waitFor();
  // A character already in play is a legal no-op and must not expose deaths.
  await page.locator("[data-bmr-role]").selectOption("clockmaker");
  await settled();
  assert.equal(
    await page.locator('[data-bmr-decision="marking"]').count(),
    0,
    "an in-play character exposes no arbitrary death",
  );

  const refused = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    const step = store.state.night.queue.find((candidate) => candidate.roleId === "pithag")!;

    const preview = engine.previewCommand(store.state, {
      id: "browser-pithag-in-play",
      type: "completeNightStep",
      payload: { key: step.key, targetIds: ["1"], roleId: "clockmaker", deathIds: ["2"] },
    });

    return {
      status: preview.status,
      errorCode: "errorCode" in preview ? (preview.errorCode ?? null) : null,
    };
  });

  assert.deepEqual(
    refused,
    { status: "rejected", errorCode: "error.51" },
    "an arbitrary death without a created Demon is refused",
  );

  await page.locator("[data-bmr-role]").selectOption("nodashii");
  await settled();
  assert.equal(
    await page.locator('[data-bmr-decision="marking"]').count(),
    1,
    "a drafted not-in-play Demon exposes the death control",
  );
  await page.locator('[data-bmr-death][data-id="2"]').click();
  await settled();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();

  const after = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    const { state } = store;

    return {
      roleId: state.players["1"].roleId,
      victimAlive: state.players["2"].alive,
      deaths: state.deaths.map((death) => death.playerId),
      current: engine.currentStep(state)?.roleId ?? null,
      currentSystem: engine.currentStep(state)?.system ?? null,
      currentActor: engine.currentStep(state)?.actorId ?? null,
      journal: state.journal.entries.length,
    };
  });

  assert.deepEqual(
    after,
    {
      roleId: "nodashii",
      victimAlive: false,
      deaths: ["2"],
      current: null,
      currentSystem: "rolechange",
      currentActor: "1",
      journal: 1,
    },
    "the created Demon and the arbitrary death are applied together, and the new Demon sees the reveal first",
  );

  const lifecycle = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    const journal = structuredClone(store.state.journal);
    const replayed = engine.replay(journal);

    const same =
      replayed.ok &&
      JSON.stringify(engine.canonicalState(replayed.state)) ===
        JSON.stringify(engine.canonicalState(store.state));

    const undone = store.undo();

    const afterUndo = {
      roleId: store.state.players["1"].roleId,
      victimAlive: store.state.players["2"].alive,
    };

    const redone = store.redo();

    const afterRedo = {
      roleId: store.state.players["1"].roleId,
      victimAlive: store.state.players["2"].alive,
    };

    return { same, undone, afterUndo, redone, afterRedo };
  });

  assert.deepEqual(
    lifecycle,
    {
      same: true,
      undone: true,
      afterUndo: { roleId: "clockmaker", victimAlive: true },
      redone: true,
      afterRedo: { roleId: "nodashii", victimAlive: false },
    },
    "the Pit-Hag outcome replays and undo and redo restore both seats",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "pithag-arbitrary-death-390.png") });
}

// Tinker r3282: "You might die at any time." The first night has a Tinker step,
// the host marks the death there, and a protected Tinker cannot die from it.
async function tinkerFirstNightDeathReachable() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seed = (protectedByTeaLady: boolean) =>
    page.evaluate(async (protectedByTeaLady) => {
      const { model, engine, store, rules } = await window.PG_MODULES();

      const roles = protectedByTeaLady
        ? ["tinker", "tealady", "chambermaid", "courtier", "gossip", "fool", "assassin", "po"]
        : ["tinker", "chambermaid", "courtier", "gossip", "fool", "sailor", "assassin", "po"];

      const game = model.createGame(roles.length);
      game.scriptId = "bmr";
      game.script = {
        ...game.script,
        id: "bmr",
        name: "Bad Moon Rising",
        edition: "bmr",
        roles: [...rules.BMR_ALL],
      };
      game.setup.count = roles.length;
      game.setup.roles = [...roles];
      game.setup.bluffs = ["innkeeper", "grandmother", "minstrel"];
      game.order.forEach((id) => {
        game.players[id].name = "Player " + id;
        game.players[id].claimed = true;
      });
      const assignment = Object.fromEntries(game.order.map((id, index) => [id, roles[index]]));
      const dealt = engine.dealGame(game, { assignment });

      if (!dealt.ok) return dealt;
      engine.autoSecrets(game);
      game.phase = "seat";

      if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

      while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "tinker") {
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
      }

      if (engine.currentStep(game)?.roleId !== "tinker") {
        return { ok: false, error: "the Tinker has no first-night step", night: game.night.number };
      }

      const errors = model.validateState(game);

      if (errors.length) return { ok: false, errors };
      store.replaceState(game);
      dispatchEvent(new PopStateEvent("popstate"));

      return { ok: true };
    }, protectedByTeaLady);

  const read = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const { state } = store;
      const step = state.night.queue.find((candidate) => candidate.roleId === "tinker");

      return {
        night: state.night.number,
        current: engine.currentStep(state)?.roleId ?? null,
        alive: state.players["1"].alive,
        done: step?.done ?? false,
        deaths: state.deaths.map((death) => death.playerId),
        prevented: state.log.some((entry) => entry.consequence === "prevented"),
        winner: state.winner ? state.winner.reason : null,
      };
    });

  const replay = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const replayed = engine.replay(structuredClone(store.state.journal));

      return {
        ok: replayed.ok,
        same:
          replayed.ok &&
          JSON.stringify(engine.canonicalState(replayed.state)) ===
            JSON.stringify(engine.canonicalState(store.state)),
      };
    });

  const reloadTable = async () => {
    await page.reload();
    await page.waitForSelector(".host");
    await page.waitForFunction(() => document.body.dataset.route === "table");
    await settled();
  };

  const sober = await seed(false);
  assert.equal(sober.ok, true, JSON.stringify(sober));
  await settled();
  await route("/table");
  assert.deepEqual(
    await read(),
    {
      night: 1,
      current: "tinker",
      alive: true,
      done: false,
      deaths: [],
      prevented: false,
      winner: null,
    },
    "night 1 opens on the Tinker's step",
  );
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-act="step-confirm"]');
  await page.locator('[data-tinker-decision="die"]').click();
  await settled();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.deepEqual(
    await read(),
    {
      night: 1,
      current: null,
      alive: false,
      done: true,
      deaths: ["1"],
      prevented: false,
      winner: null,
    },
    "the first-night Tinker dies and the step advances",
  );
  const applied = await read();
  assert.deepEqual(await replay(), { ok: true, same: true }, "the Tinker journal replays");
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.undo()),
    true,
    "the Tinker death is undoable",
  );
  assert.deepEqual(
    await read(),
    {
      night: 1,
      current: "tinker",
      alive: true,
      done: false,
      deaths: [],
      prevented: false,
      winner: null,
    },
    "undo restores the Tinker and reopens the step",
  );
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.redo()),
    true,
    "the Tinker death is redoable",
  );
  assert.deepEqual(await read(), applied, "redo restores the Tinker death");
  await reloadTable();
  assert.deepEqual(await read(), applied, "the first-night Tinker death survives reload");
  assert.deepEqual(await replay(), { ok: true, same: true }, "the saved Tinker journal replays");
  await overflow();

  const protectedSeed = await seed(true);
  assert.equal(protectedSeed.ok, true, JSON.stringify(protectedSeed));
  await settled();
  await route("/table");
  assert.equal((await read()).current, "tinker");
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-act="step-confirm"]');
  await page.locator('[data-tinker-decision="die"]').click();
  await settled();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.deepEqual(
    await read(),
    {
      night: 1,
      current: null,
      alive: true,
      done: true,
      deaths: [],
      prevented: true,
      winner: null,
    },
    "the Tea Lady protects the Tinker from the first-night ability death",
  );
  await page.screenshot({ path: join(screenshots, "tinker-first-night-390.png") });
}

// Dreamer r3368 and Sage r3346 record host-shown pairs in the journal. The
// full history stays inspectable after the preview limit, and reload keeps it.
async function journalInformationPairsInspectable() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const roles = [
      "dreamer",
      "clockmaker",
      "sage",
      "artist",
      "sweetheart",
      "klutz",
      "witch",
      "fanggu",
    ];

    const game = model.createGame(roles.length);
    game.scriptId = "snv";
    game.script = {
      ...game.script,
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      roles: [...rules.SNV_ALL],
    };
    game.setup.count = roles.length;
    game.setup.roles = [...roles];
    game.setup.bluffs = ["oracle", "savant", "mutant"];
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    const assignment = Object.fromEntries(game.order.map((id, index) => [id, roles[index]]));
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";

    if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "dreamer") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const dreamerStep = engine.currentStep(game);

    if (!dreamerStep) return { ok: false, error: "the Dreamer does not wake" };
    const dreamerInfo = engine.infoForStep(game, dreamerStep, { targetIds: ["2"] });

    if (
      !dreamerInfo.needsChoice ||
      !Array.isArray(dreamerInfo.options) ||
      !dreamerInfo.options.length
    )
      return { ok: false, error: "the Dreamer has no pair to show" };
    const dreamerPair = String(dreamerInfo.options[0]).split("|");
    const dreamerBase = structuredClone(game);

    // SAFETY: the cloned GameState owns a top-level journal field that Partial exposes as optional.
    delete (dreamerBase as Partial<typeof dreamerBase>).journal;
    dreamerBase.applied = {};
    game.journal = { base: dreamerBase, entries: [] };
    game.applied = {};

    const dreamerResult = engine.applyCommand(game, {
      id: "journal-dreamer-pair",
      type: "completeNightStep",
      payload: {
        key: dreamerStep.key,
        targetIds: ["2"],
        given: { kind: dreamerInfo.kind, pair: dreamerPair },
      },
    });

    if (dreamerResult.status !== "allowed") return { ok: false, dreamerResult };
    const dreamerReplay = engine.replay(game.journal);

    const dreamerReplayedPair = dreamerReplay.ok
      ? dreamerReplay.state.log.filter((entry) => entry.case === "information-pair").length
      : -1;

    // Sage r3346: the Demon killed the Sage, so the host records the pair the
    // dead Sage is shown. The kill is a direct engine call in this fixture; the
    // answer still goes through the command boundary and its own journal base.
    game.night.number = 2;

    const death = engine.kill(
      game,
      "3",
      "ability",
      { phase: "night", number: 2 },
      { demon: true, ability: "fanggu" },
    );

    if (!death) return { ok: false, error: "the Sage did not die" };
    engine.appendConditionalSteps(game);

    const sageStep = game.night.queue.find(
      (candidate) => candidate.roleId === "sage" && !candidate.done && !candidate.skipped,
    );

    if (!sageStep) return { ok: false, error: "the dead Sage has no step" };
    const sageInfo = engine.infoForStep(game, sageStep);

    if (!sageInfo.needsChoice || !Array.isArray(sageInfo.options) || !sageInfo.options.length)
      return { ok: false, error: "the Sage has no pair to show" };
    const sagePair = String(sageInfo.options[0]).split("|");
    const sageBase = structuredClone(game);

    // SAFETY: the cloned GameState owns a top-level journal field that Partial exposes as optional.
    delete (sageBase as Partial<typeof sageBase>).journal;
    sageBase.applied = {};
    game.journal = { base: sageBase, entries: [] };
    game.applied = {};

    const sageResult = engine.applyCommand(game, {
      id: "journal-sage-pair",
      type: "completeNightStep",
      payload: { key: sageStep.key, given: { kind: sageInfo.kind, pair: sagePair } },
    });

    if (sageResult.status !== "allowed") return { ok: false, sageResult };
    const sageReplay = engine.replay(game.journal);

    const sageReplayedPair = sageReplay.ok
      ? sageReplay.state.log.filter((entry) => entry.case === "information-pair").length
      : -1;

    // Push both answers beyond the eight-line preview with ordinary journal
    // lines, using the same log writer the engine uses.
    const ports = {
      clock: { now: () => new Date().toISOString() },
      rng: { next: () => 0.5 },
      idFactory: { suffix: (length: number) => "f".repeat(length) },
    };

    for (let index = 0; index < 12; index += 1) {
      engine.addLog(
        game,
        { secret: true, kind: "game", title: "Journal filler " + index, detail: "Filler." },
        ports,
      );
    }

    const pairIndexes = game.log
      .map((entry, index) => (entry.case === "information-pair" ? index : -1))
      .filter((index) => index >= 0);

    const hidden =
      pairIndexes.length >= 2 && pairIndexes.every((index) => game.log.length - index > 8);

    const sageLabel = sagePair.map((id) => game.players[id].name).join(" / ");
    const publicView = JSON.stringify(model.publicGameView(game));

    const pairHiddenInPublic =
      !publicView.includes(dreamerPair.join("|")) && !publicView.includes(sagePair.join("|"));

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return {
      ok: true,
      hidden,
      sageLabel,
      dreamerReplayedPair,
      sageReplayedPair,
      pairHiddenInPublic,
    };
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));

  // SAFETY: the assertion above rejects the failure branch, leaving the success fields populated.
  const result = seeded as {
    hidden: boolean;
    pairHiddenInPublic: boolean;
    dreamerReplayedPair: number;
    sageReplayedPair: number;
    sageLabel: string;
  };

  await settled();
  await route("/table");
  assert.equal(result.hidden, true, "both answers are older than the preview window");
  assert.equal(result.pairHiddenInPublic, true, "the public projection omits both pairs");
  assert.equal(result.dreamerReplayedPair, 1, "the Dreamer pair survives replay");
  assert.equal(result.sageReplayedPair, 2, "the Sage pair survives replay");

  await openTableMenu();
  assert.equal(await page.locator("[data-log]").count(), 1, "the journal panel is present");
  const pairEntries = page.locator('[data-entry-case="information-pair"]');
  assert.equal(await pairEntries.count(), 0, "the preview hides both historical pairs");
  const toggle = page.locator("[data-log-toggle]");
  assert.equal(await toggle.count(), 1, "the journal offers the full history");
  await toggle.click();
  await settled();
  assert.equal(await pairEntries.count(), 2, "both historical pairs are inspectable");
  const pairTexts = await pairEntries.allTextContents();
  assert.ok(
    pairTexts.some((text: string) => text.includes(result.sageLabel)),
    "the Sage pair names the two players it was shown",
  );
  await overflow();

  await page.reload();
  await page.waitForFunction(() => document.body.dataset.route === "table");
  await settled();
  await openTableMenu();
  await page.locator("[data-log-toggle]").click();
  await settled();
  assert.equal(await pairEntries.count(), 2, "both pairs survive reload");
  await page.screenshot({ path: join(screenshots, "journal-pairs-390.png") });
  await escapeAndReturnToHost();
  await settled();
}

// Dreamer r3368: the pair is chosen on /table, recorded as a secret host choice
// and survives reload and replay. The capability declares the pools; the host
// still picks the two characters.
async function dreamerInformationPairThroughTable() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const roles = [
      "dreamer",
      "clockmaker",
      "sage",
      "artist",
      "sweetheart",
      "klutz",
      "witch",
      "fanggu",
    ];

    const game = model.createGame(roles.length);
    game.scriptId = "snv";
    game.script = {
      ...game.script,
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      roles: [...rules.SNV_ALL],
    };
    game.setup.count = roles.length;
    game.setup.roles = [...roles];
    game.setup.bluffs = ["oracle", "savant", "mutant"];
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    const assignment = Object.fromEntries(game.order.map((id, index) => [id, roles[index]]));
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";

    if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "dreamer") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    if (engine.currentStep(game)?.roleId !== "dreamer") {
      return { ok: false, error: "the Dreamer does not wake" };
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true, target: "2" };
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");

  await page.locator('[data-target][data-id="2"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  const select = page.locator('select[data-given][data-given-kind="pair"]');
  await select.waitFor();

  const pair = await select.locator("option").evaluateAll((options) => {
    const values = options
      .map((option) => (option instanceof HTMLOptionElement ? option.value : ""))
      .filter((value) => value.includes("|"));

    return values[0] ?? "";
  });

  assert.match(pair, /^[a-z]+\|[a-z]+$/, "the Dreamer offers a legal good|evil pair");
  await select.selectOption(pair);
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  await page.waitForFunction(
    async () => {
      const { store } = await window.PG_MODULES();
      const step = store.state.night.queue.find((entry) => entry.roleId === "dreamer");

      return step?.given?.kind === "role-pair";
    },
    undefined,
    { timeout: 5000 },
  );

  const applied = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();
    const step = store.state.night.queue.find((entry) => entry.roleId === "dreamer")!;
    // SAFETY: the engine writes the Dreamer's kind and pair into this given draft record.
    const given = step.given as { kind?: string; pair?: string[] } | null;
    const choice = store.state.log.find((entry) => entry.case === "information-pair");

    return {
      given: step.given,
      secret: choice?.secret === true,
      inPublic: JSON.stringify(model.publicGameView(store.state)).includes(
        String(given?.pair?.join("|")),
      ),
      replayed: (() => {
        const result = engine.replay(structuredClone(store.state.journal));

        return (
          result.ok &&
          JSON.stringify(engine.canonicalState(result.state)) ===
            JSON.stringify(engine.canonicalState(store.state))
        );
      })(),
    };
  });

  // SAFETY: the Dreamer step's given draft is the engine-written kind/pair record.
  assert.deepEqual(
    {
      kind: (applied.given as { kind?: string } | null)?.kind,
      pair: (applied.given as { pair?: string[] } | null)?.pair,
      secret: applied.secret,
      inPublic: applied.inPublic,
    },
    { kind: "role-pair", pair: pair.split("|"), secret: true, inPublic: false },
    "the pair is stored, journaled in secret and kept out of the public view",
  );
  assert.equal(applied.replayed, true, "the Dreamer pair replays");

  await openTableMenu();
  const entries = page.locator('[data-entry-case="information-pair"]');
  assert.equal(await entries.count(), 1, "the journal holds the Dreamer pair");
  assert.equal(
    (await entries.first().textContent())?.trim().length ? true : false,
    true,
    "the journal names the pair it recorded",
  );
  await escapeAndReturnToHost();
  await settled();

  await page.reload();
  await page.waitForFunction(() => document.body.dataset.route === "table");
  await settled();

  const reloaded = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    const step = store.state.night.queue.find((entry) => entry.roleId === "dreamer")!;
    const result = engine.replay(structuredClone(store.state.journal));

    return {
      given: step.given,
      replayed:
        result.ok &&
        JSON.stringify(engine.canonicalState(result.state)) ===
          JSON.stringify(engine.canonicalState(store.state)),
    };
  });

  // SAFETY: the persisted Dreamer step keeps the engine-written kind/pair given record.
  assert.deepEqual(
    {
      kind: (reloaded.given as { kind?: string } | null)?.kind,
      pair: (reloaded.given as { pair?: string[] } | null)?.pair,
      replayed: reloaded.replayed,
    },
    { kind: "role-pair", pair: pair.split("|"), replayed: true },
    "the Dreamer pair survives reload and replays",
  );
  await page.screenshot({ path: join(screenshots, "dreamer-pair-390.png") });
}

// Evil Twin r3323: the Storyteller points at each Twin and shows the other's
// token. The record keeps the two players and the characters, stays out of the
// public view and survives reload and replay.
async function evilTwinIntroductionThroughTable() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const roles = [
      "clockmaker",
      "dreamer",
      "sage",
      "artist",
      "sweetheart",
      "klutz",
      "eviltwin",
      "fanggu",
    ];

    const game = model.createGame(roles.length);
    game.scriptId = "snv";
    game.script = {
      ...game.script,
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      roles: [...rules.SNV_ALL],
    };
    game.setup.count = roles.length;
    game.setup.roles = [...roles];
    game.setup.bluffs = ["oracle", "savant", "mutant"];
    game.setup.evilTwinGoodId = "clockmaker";
    game.order.forEach((id) => {
      game.players[id].name = "P" + id;
      game.players[id].claimed = true;
    });

    const dealt = engine.dealGame(game, {
      assignment: {
        "1": "clockmaker",
        "2": "dreamer",
        "3": "sage",
        "4": "artist",
        "5": "sweetheart",
        "6": "klutz",
        "7": "fanggu",
        "8": "eviltwin",
      },
    });

    if (!dealt.ok) return dealt;
    game.phase = "seat";

    if (!engine.startNight(game).ok) return { ok: false, error: "night 1 did not start" };

    for (const system of ["minioninfo", "demoninfo"]) {
      const step = game.night.queue.find((entry) => entry.system === system);

      if (!step) return { ok: false, error: system };
      engine.completeStep(game, step.key, {});
    }

    if (engine.currentStep(game)?.roleId !== "eviltwin") {
      return { ok: false, error: "the Evil Twin does not wake" };
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
  await route("/table");

  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="show-info"]').waitFor();
  await page.locator('[data-act="show-info"]').click();
  await page.waitForSelector("[data-player-card-text]");
  const card = await page.locator("[data-player-card-text]").innerText();
  assert.match(card, /P8/, "the card names the Evil Twin");
  assert.match(card, /P1/, "the card names the Good Twin");
  assert.match(card, /Часовщик|Clockmaker/, "the card shows the Good Twin's character");
  await hideAndReturnToHost();
  await settled();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  await page.waitForFunction(
    async () => {
      const { store } = await window.PG_MODULES();
      const step = store.state.night.queue.find((entry) => entry.roleId === "eviltwin");

      // SAFETY: the Evil Twin step's given draft holds the engine-written shown list.
      return Array.isArray((step?.given as { shown?: unknown[] } | null)?.shown);
    },
    undefined,
    { timeout: 5000 },
  );

  const applied = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();
    const step = store.state.night.queue.find((entry) => entry.roleId === "eviltwin")!;
    // SAFETY: the engine writes each twin's player and role into this given draft record.
    const given = step.given as { shown?: { playerId: string; roleId: string | null }[] } | null;
    const publicView = JSON.stringify(model.publicGameView(store.state));
    const result = engine.replay(structuredClone(store.state.journal));

    return {
      shown: given?.shown ?? null,
      leaked: ["shown", "eviltwin", "clockmaker"].filter((secret) => publicView.includes(secret)),
      replayed:
        result.ok &&
        JSON.stringify(engine.canonicalState(result.state)) ===
          JSON.stringify(engine.canonicalState(store.state)),
    };
  });

  assert.deepEqual(
    applied.shown,
    [
      { playerId: "8", roleId: "eviltwin" },
      { playerId: "1", roleId: "clockmaker" },
    ],
    "the step records the Evil Twin first and the Good Twin's character second",
  );
  assert.deepEqual(applied.leaked, [], "the introduction stays out of the public view");
  assert.equal(applied.replayed, true, "the Evil Twin introduction replays");

  await page.reload();
  await page.waitForFunction(() => document.body.dataset.route === "table");
  await settled();

  const reloaded = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    const step = store.state.night.queue.find((entry) => entry.roleId === "eviltwin")!;
    const result = engine.replay(structuredClone(store.state.journal));

    // SAFETY: the persisted Evil Twin step keeps the engine-written shown list in given.
    return {
      shown: (step.given as { shown?: unknown[] } | null)?.shown ?? null,
      replayed:
        result.ok &&
        JSON.stringify(engine.canonicalState(result.state)) ===
          JSON.stringify(engine.canonicalState(store.state)),
    };
  });

  assert.deepEqual(
    reloaded,
    {
      shown: [
        { playerId: "8", roleId: "eviltwin" },
        { playerId: "1", roleId: "clockmaker" },
      ],
      replayed: true,
    },
    "the introduction survives reload and replays",
  );
  await page.screenshot({ path: join(screenshots, "evil-twin-introduction-390.png") });
}

async function currentScriptRoleCorrections() {
  for (const { edition, width } of [
    { edition: "bmr", width: 390 },
    { edition: "snv", width: 390 },
    { edition: "bmr", width: 1280 },
    { edition: "snv", width: 1280 },
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await route("/bag");

    const configured = await page.evaluate(async (edition) => {
      const { store, rules } = await window.PG_MODULES();

      const roles =
        edition === "bmr"
          ? ["gambler", "courtier", "fool", "pacifist", "professor", "assassin", "shabaloth"]
          : ["artist", "savant", "seamstress", "dreamer", "oracle", "witch", "vortox"];

      const pool = (edition === "bmr" ? rules.BMR_ALL : rules.SNV_ALL).slice();

      const result = store.dispatch({
        type: "bagUpdate",
        payload: {
          patch: {
            script: { id: edition, name: edition, edition, source: "official", roles: pool },
            count: 7,
            resetRoster: true,
            phase: "setup",
            roles,
            bluffs:
              edition === "bmr"
                ? ["chambermaid", "exorcist", "sailor"]
                : ["clockmaker", "mathematician", "sage"],
            drunkShownId: null,
            lunaticShownId: null,
            evilTwinGoodId: null,
          },
        },
      });

      if (result.status !== "allowed") return result;

      return store.dispatch({
        type: "dealGame",
        payload: {
          options: {
            assignment: Object.fromEntries(roles.map((role, index) => [String(index + 1), role])),
          },
        },
      });
    }, edition);

    assert.equal(configured.status, "allowed", JSON.stringify(configured));
    await route("/table");

    // A service-worker prompt can cover the dock during a long run; this check
    // is about role corrections, so dismiss it the way a host would.
    if (await page.locator("#update-banner").isVisible()) {
      await page
        .waitForFunction(
          () => {
            const banner = document.getElementById("update-banner");

            return !banner || banner.hidden || banner.dataset.state !== "applying";
          },
          { timeout: 7000 },
        )
        .catch(() => {});
      const later = page.locator("#update-later");

      if (await later.isEnabled()) await later.click();
      else
        await page.evaluate(() => {
          const banner = document.getElementById("update-banner");

          if (banner) banner.hidden = true;
        });
    }

    await page.locator('[data-act="roster"]').click();
    await page.locator('[data-roster-player="1"] [data-act="role-card"]').click();
    await page.locator('[data-act="player-correct"]').click();
    await page.locator('[data-correct="kind"]').selectOption("role");

    const expected = await page.evaluate(
      async () => (await window.PG_MODULES()).store.state.script.roles,
    );

    const options = await page
      .locator('[data-correct="role-value"] option')
      .evaluateAll((elements) =>
        elements.map((element) => (element instanceof HTMLOptionElement ? element.value : "")),
      );

    assert.deepEqual(
      options,
      expected,
      `${edition}: correction offers the active script's characters`,
    );
    const corrected = edition === "bmr" ? "chambermaid" : "clockmaker";
    await page.locator('[data-correct="role-value"]').selectOption(corrected);
    await page.locator('[data-correct="reason"]').fill("Correct the recorded character.");
    await overflow();
    await page.screenshot({ path: join(screenshots, `role-correction-${edition}-${width}.png`) });
    await page.locator('[data-act="apply-correction"]').click();
    await page.waitForSelector('[data-correct="kind"]', { state: "detached" });
    await page.reload();
    await page.waitForSelector(".host");
    assert.deepEqual(
      await page.evaluate(async () => {
        const { state } = (await window.PG_MODULES()).store;
        const player = state.players["1"];

        return {
          roleId: player.roleId,
          shownRoleId: player.shownRoleId,
          reason: state.corrections.at(-1)?.reason,
        };
      }),
      { roleId: corrected, shownRoleId: corrected, reason: "Correct the recorded character." },
      `${edition}: the selected correction persists across reload`,
    );
  }
}

async function inStorytellerLanguage(lang: string) {
  await page.evaluate((code) => localStorage.setItem("pg.lang", code), lang);
  await page.reload();
  await page.waitForFunction((code) => document.documentElement.lang === code, lang);
  await page.waitForSelector(".host");
  setUiLang(lang);
}

async function madnessExecutionFromTable() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/bag");

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();
    const game = model.createGame(7);
    game.script = {
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      source: "official",
      roles: rules.SNV_ALL.slice(),
    };
    game.scriptId = "snv";
    game.setup.roles = [
      "artist",
      "savant",
      "seamstress",
      "mathematician",
      "oracle",
      "cerenovus",
      "vortox",
    ];
    game.setup.bluffs = ["clockmaker", "sage", "dreamer"];

    const dealt = engine.dealGame(game, {
      assignment: Object.fromEntries(
        game.setup.roles.map((role, index) => [String(index + 1), role]),
      ),
    });

    if (!dealt.ok) return dealt;
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    for (const step of game.night.queue) {
      if (step.roleId === "cerenovus") {
        const completed = engine.completeStep(game, step.key, {
          targetIds: ["2"],
          roleId: "clockmaker",
        });

        if (!completed.ok) return completed;
      } else {
        window.fixtureSkip(engine, game, step.key, "Unrelated wake in the browser fixture");
      }
    }

    const ended = engine.endNight(game);

    if (!ended.ok) return ended;

    return store.replaceState(game);
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await route("/table");
  // The dock counts every entry the sheet holds: the Artist and Savant forms
  // plus the madness review and the abnormal mark.
  assert.match(
    await page.locator('footer [data-act="day-help"]').innerText(),
    /·\s*4\b/,
    "the dock counts the role forms and the host actions the sheet holds",
  );
  const review = page.locator('[data-madness-player="2"]');
  const verdict = (id: string) => review.locator(`[data-cerenovus-verdict="${id}"]`);

  for (const lang of ["en", "az", "ru"]) {
    await inStorytellerLanguage(lang);
    await openDayHelp();
    assert.equal(await page.locator("[data-abnormal-panel]").count(), 1);
    assert.equal(await review.locator("input, textarea").count(), 0);
    assert.equal(await review.locator('[data-madness-action="execute"]').count(), 0);
    assert.equal(await review.locator("button").count(), 2);
    assert.equal(await verdict("met").textContent(), t("ui.cerenovusMet"));
    assert.equal(await verdict("failed").textContent(), t("ui.cerenovusFailed"));
    assert.match(await review.locator("b").innerText(), /Player 2.*\?/i);
    const savant = page.locator('[data-savant-panel="2"]');
    assert.equal(await savant.locator("p").innerText(), t("savantVortoxHint"));
    await overflow();
    await review.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(screenshots, "cerenovus-verdict-" + lang + "-390.png") });
    const choice = lang === "az" ? "failed" : "met";
    await verdict(choice).click();

    if (choice === "failed") {
      assert.equal(await review.getAttribute("data-madness-status"), "pending");
      await review.locator('[data-madness-action="none"]').click();
    }

    await page.waitForSelector('[data-madness-player="2"][data-madness-status="reviewed"]');

    const outcome = await page.evaluate(async () => {
      const { state } = (await window.PG_MODULES()).store;
      const effect = state.effects.find((item) => item.madness === "cerenovus");

      return {
        alive: state.players["2"].alive,
        reason: effect?.decidedReason,
        penalty: effect?.decidedPenalty,
      };
    });

    assert.deepEqual(outcome, {
      alive: true,
      reason: t(choice === "met" ? "ui.cerenovusMet" : "ui.cerenovusFailed"),
      penalty: "none",
    });
    assert.equal(await page.evaluate(async () => (await window.PG_MODULES()).store.undo()), true);
  }

  await review.locator('[data-cerenovus-verdict="failed"]').click();
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.players["2"].alive),
    true,
    "a failed attempt alone never executes",
  );
  await review.locator('[data-madness-action="execute"]').click();
  await page.waitForFunction(
    async () => !(await window.PG_MODULES()).store.state.players["2"].alive,
  );

  const execution = await page.evaluate(async () => {
    const { state } = (await window.PG_MODULES()).store;
    const command = state.journal.entries.findLast((entry) => entry.type === "madnessPenalty");

    return {
      commandAt: command?.at,
      deathAt: state.deaths.findLast((death) => death.playerId === "2")?.at,
      executionAt: state.day.execution?.at,
      executedPlayer: state.day.execution?.playerId,
    };
  });

  assert.equal(execution.executedPlayer, "2", "the host's madness decision executes its target");
  assert.ok(execution.commandAt);
  assert.equal(execution.deathAt, execution.commandAt, "madness death uses the command timestamp");
  assert.equal(
    execution.executionAt,
    execution.commandAt,
    "madness execution uses the command timestamp",
  );
  // #589: the abnormal ability mark is a host action of the same sheet.
  await page.locator("[data-abnormal-player]").selectOption("3");
  await page.locator("[data-abnormal-reason]").fill("The Clockmaker's information was false.");
  await page.locator('[data-act="record-abnormal"]').click();
  await page.waitForFunction(
    async () => ((await window.PG_MODULES()).store.state.abnormal || []).length === 1,
  );

  const abnormal = await page.evaluate(async () => {
    const { state } = (await window.PG_MODULES()).store;

    return {
      mark: state.abnormal?.[0]?.playerId,
      reason: state.abnormal?.[0]?.reason,
      logged: state.log.some((entry) => entry.title === "Отметка аномальной способности"),
    };
  });

  assert.deepEqual(
    abnormal,
    { mark: "3", reason: "The Clockmaker's information was false.", logged: true },
    "the abnormal mark is recorded from the day-help sheet and read back from the state",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "madness-execution-390.png") });
  await escapeAndReturnToHost();
}

// #592: the abnormal ledger has exactly one consumer, the Mathematician's
// wake. A standard Sects & Violets script that names the Pit-Hag, the
// Philosopher and the Professor still offers no mark while nobody holds the
// ability; a living holder offers it.
async function seedSnvDayTable({
  mathematician = false,
  sweetheart = false,
  borrowedAbility,
  waitToBorrow = false,
}: {
  mathematician?: boolean;
  sweetheart?: boolean;
  borrowedAbility?: "savant" | "juggler";
  waitToBorrow?: boolean;
} = {}) {
  const seeded = await page.evaluate(
    async ({ mathematician, sweetheart, borrowedAbility, waitToBorrow }) => {
      const { model, engine, store, rules } = await window.PG_MODULES();
      const game = model.createGame(10);
      game.script = {
        id: "snv",
        name: "Sects & Violets",
        edition: "snv",
        source: "official",
        roles: rules.SNV_ALL.slice(),
      };
      game.scriptId = "snv";
      game.setup.roles = [
        "clockmaker",
        "dreamer",
        "savant",
        "oracle",
        "sage",
        "artist",
        "mutant",
        "cerenovus",
        "pithag",
        "fanggu",
      ];

      if (mathematician) game.setup.roles[5] = "mathematician";

      if (borrowedAbility) {
        game.setup.roles[2] = borrowedAbility;
        game.setup.roles[5] = "philosopher";
      }

      // Keep the Mutant's separate daily madness review out of the multi-day fixture.
      if (waitToBorrow) game.setup.roles[6] = "klutz";

      if (sweetheart) game.setup.roles[6] = "sweetheart";
      game.setup.bluffs = [sweetheart ? "mutant" : "sweetheart", "barber", "seamstress"];

      const dealt = engine.dealGame(game, {
        assignment: Object.fromEntries(
          game.setup.roles.map((role, index) => [String(index + 1), role]),
        ),
      });

      if (!dealt.ok) return dealt;
      game.order.forEach((id) => {
        game.players[id].name = "Player " + id;
        game.players[id].claimed = true;
      });
      game.phase = "seat";
      const started = engine.startNight(game);

      if (!started.ok) return started;

      for (let step = engine.currentStep(game); step; step = engine.currentStep(game)) {
        if (step.roleId === "philosopher" && borrowedAbility) {
          const borrowed = engine.completeStep(
            game,
            step.key,
            waitToBorrow ? {} : { roleId: borrowedAbility },
          );

          if (!borrowed.ok) return borrowed;
        } else {
          window.fixtureSkip(engine, game, step.key, "Unrelated wake in the browser fixture");
        }
      }

      const ended = engine.endNight(game);

      if (!ended.ok) return ended;
      const errors = model.validateState(game);

      if (errors.length) return { ok: false, errors };

      return store.replaceState(game);
    },
    { mathematician, sweetheart, borrowedAbility, waitToBorrow },
  );

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await settled();
}

async function savantVisitsFromTable() {
  await page.setViewportSize({ width: 390, height: 844 });

  for (const lang of ["en", "az", "ru"]) {
    await seedSnvDayTable({ borrowedAbility: "savant" });
    await route("/table");
    await inStorytellerLanguage(lang);

    const publicView = () =>
      page.evaluate(async () => {
        const { model, store } = await window.PG_MODULES();

        return model.publicGameView(store.state);
      });

    const before = await publicView();
    await openDayHelp();
    assert.equal(
      await page.locator("[data-savant-panel]").count(),
      2,
      "each holder may visit today",
    );
    await overflow();

    await page.screenshot({ path: join(screenshots, "spoken-savant-" + lang + "-390.png") });

    // Seat 6 borrowed the ability. The original Savant in seat 3 is drunk.
    // Visit in reverse seat order to prove the Storyteller may choose either.
    const visits = [
      { day: 1, playerId: "6", spoken: true },
      { day: 1, playerId: "3", spoken: true },
    ];

    for (const visit of visits) {
      const panel = page.locator(`[data-savant-panel="${visit.playerId}"]`);
      assert.match(
        await panel.locator(".label").innerText(),
        new RegExp("Player " + visit.playerId, "i"),
      );
      assert.equal(await panel.locator("input, textarea, select").count(), 0);
      assert.equal(await panel.locator("button").count(), 1);
      assert.equal(
        await panel.locator("p").innerText(),
        t(visit.playerId === "6" ? "savantHint" : "savantImpairedHint"),
      );
      assert.equal(await panel.locator("button").textContent(), t("recordSavant"));
      await panel.locator('[data-act="savant-visit"]').click();
      await panel.waitFor({ state: "detached" });
    }

    await page.reload();
    await page.waitForSelector(".host");
    assert.deepEqual(
      await page.evaluate(async () => (await window.PG_MODULES()).store.state.savantVisits),
      visits,
      "both visits survive reload with only the day, holder and delivery flag",
    );
    assert.deepEqual(await publicView(), before);

    for (const where of ["/seat", "/player"]) {
      await route(where);
      const text = await page.locator("body").innerText();

      for (const key of ["savantHint", "savantImpairedHint", "recordSavant"])
        assert.equal(text.includes(t(key)), false);
    }

    // Keep a real typed record as a privacy canary for earlier exports.
    await route("/table");
    await seedSnvDayTable();

    const typed = await page.evaluate(async () => {
      const { store } = await window.PG_MODULES();

      return store.dispatch({
        type: "savantVisit",
        payload: { playerId: "3", statements: ["Private jade", "Private copper"], truth: "first" },
      });
    });

    assert.equal(typed.status, "allowed");

    for (const where of ["/seat", "/player"]) {
      await route(where);
      assert.doesNotMatch(await page.locator("body").innerText(), /Private jade|Private copper/);
    }
  }
}

async function jugglerGuessesFromTable() {
  await page.setViewportSize({ width: 390, height: 844 });
  const panelFor = (id: string) => page.locator('[data-juggler-panel="' + id + '"]');

  const playerScreens = async () => {
    const screens = [];

    for (const path of ["/seat", "/player"]) {
      await route(path);
      screens.push(await page.locator("#screen").innerText());
    }

    return screens;
  };

  for (const order of [
    ["3", "6"],
    ["6", "3"],
  ]) {
    await seedSnvDayTable({ borrowedAbility: "juggler" });
    const before = await playerScreens();
    await route("/table");
    await openDayHelp();
    assert.equal(await page.locator("[data-juggler-target]").count(), 2, "each holder can guess");
    await overflow();

    await panelFor("3").locator("[data-juggler-target]").selectOption("2");
    await panelFor("3").locator("[data-juggler-role]").selectOption("dreamer");
    assert.equal(await panelFor("6").locator("[data-juggler-target]").inputValue(), "");
    assert.equal(await panelFor("6").locator("[data-juggler-role]").inputValue(), "");

    // The native Juggler makes no guesses. The Philosopher guesses the
    // Clockmaker correctly five times. Both orders must produce the same ledgers.
    for (const holderId of order) {
      const panel = panelFor(holderId);
      assert.match(await panel.innerText(), new RegExp("Player " + holderId, "i"));
      const zero = panel.locator('[data-act="juggler-none"]');

      if (holderId === "3") {
        await zero.click();
        assert.equal(await zero.isDisabled(), true);
        continue;
      }

      const target = panel.locator("[data-juggler-target]");
      const role = panel.locator("[data-juggler-role]");
      const add = panel.locator('[data-act="juggler-guess"]');
      await role.selectOption("clockmaker");

      for (let count = 1; count <= 5; count++) {
        await target.selectOption("1");
        await add.click();
        assert.match(
          await panel.locator("[data-juggler-count]").innerText(),
          new RegExp(count + " / 5"),
        );
      }

      await target.selectOption("1");
      assert.equal(await add.isDisabled(), true, "a sixth guess is unavailable");
    }

    await page.reload();
    await page.waitForSelector(".host");
    const saved = await page.evaluate(async () => (await window.PG_MODULES()).store.state.jugglers);
    assert.deepEqual(saved, {
      "3": { day: 1, holderId: "3", guesses: [], correct: 0 },
      "6": {
        day: 1,
        holderId: "6",
        guesses: Array.from({ length: 5 }, () => ({ playerId: "1", roleId: "clockmaker" })),
        correct: 5,
      },
    });
    assert.deepEqual(
      await playerScreens(),
      before,
      "the private tallies stay off both player screens",
    );
  }

  await seedSnvDayTable({ borrowedAbility: "juggler", waitToBorrow: true });
  await route("/table");
  await openDayHelp();
  const native = panelFor("3");
  await native.locator("[data-juggler-target]").selectOption("1");
  await native.locator("[data-juggler-role]").selectOption("clockmaker");
  await native.locator('[data-act="juggler-guess"]').click();
  await escapeAndReturnToHost();
  await page.locator('[data-act="end-day"]').click();

  const advanceTo = async (role: string | null) => {
    let current = await stepRole();

    while (current && current !== role) {
      await advanceFixtureStep();
      current = await stepRole();
    }

    assert.equal(current ?? null, role);
  };

  await advanceTo("philosopher");
  await page.locator('[data-act="complete"]').click();
  await page.locator("[data-bmr-role]").selectOption("juggler");
  await page.locator('[data-act="step-confirm"]').click();

  const jugglerWakes = () =>
    page.evaluate(async () =>
      (await window.PG_MODULES()).store.state.night.queue
        .filter((step) => step.roleId === "juggler")
        .map((step) => step.actorId),
    );

  assert.deepEqual(
    await jugglerWakes(),
    ["3"],
    "only the day-one guesser learns a night-two answer",
  );
  await advanceTo("juggler");
  await page.locator('[data-act="complete"]').click();
  await page.locator('select[data-given-kind="number"]').selectOption("2");
  await page.locator('[data-act="step-confirm"]').click();
  await advanceTo(null);
  await page.locator('[data-act="end-night"]').click();

  await openDayHelp();
  assert.equal(await native.count(), 0, "the native Juggler has already heard their answer");
  await panelFor("6").locator('[data-act="juggler-none"]').click();
  await escapeAndReturnToHost();
  await page.locator('[data-act="end-day"]').click();
  assert.deepEqual(
    await jugglerWakes(),
    ["6"],
    "only the day-two guesser learns a night-three answer",
  );
  await advanceTo("juggler");
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="show-info"]').click();
  assert.match(
    await page.locator("[data-player-card-text]").innerText(),
    /\b0\b/,
    "the borrowed Juggler sees their own zero",
  );
  await escapeAndReturnToHost();
  await completeStep();
}

// #987/#994: actual commands seed the prior history; refreshed Storyteller
// controls perform the next choice without rewriting that history.
async function abilityLifecycle() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seed = async (role: "juggler" | "sweetheart") => {
    const result = await page.evaluate(async (role) => {
      const { model, engine, store, scripts } = await window.PG_MODULES();

      const assignment = {
        "1": role,
        "2": "sage",
        "3": "savant",
        "4": "flowergirl",
        "5": role === "sweetheart" ? "philosopher" : "barber",
        "6": "pithag",
        "7": "fanggu",
      } as const;

      const game = model.createGame(7);
      const runtime = engine.createRuntime();
      let seq = 0;

      const run = (
        type: import("../src/core/model/types.ts").Command["type"],
        payload: ExternalRecord = {},
      ) => {
        const r = engine.applyCommand(
          game,
          {
            id: "life-browser-" + ++seq,
            type,
            payload,
            at: "2030-01-01T00:00:00Z",
          },
          runtime,
        );

        if (r.status !== "allowed") throw new Error(JSON.stringify({ type, payload, r }));
      };

      run("bagUpdate", {
        patch: {
          script: scripts.sectsAndVioletsScript(),
          count: 7,
          resetRoster: true,
          roles: Object.values(assignment),
          bluffs: ["clockmaker", "oracle", "mathematician"],
        },
      });
      run("startGame", { options: { assignment } });

      const finish = (hagRole?: string) => {
        for (let i = 0; i < 40 && engine.currentStep(game); i++) {
          const step = engine.currentStep(game)!;

          if (step.roleId === "pithag")
            run("completeNightStep", {
              key: step.key,
              targetIds: ["1"],
              roleId: hagRole ?? "pithag",
            });
          else if (step.roleId === "fanggu")
            run("completeNightStep", { key: step.key, targetIds: ["4"], deathIds: [] });
          else if (step.optional) run("skipStep", { key: step.key });
          else {
            const info = engine.infoForStep(game, step);
            const payload: ExternalRecord = { key: step.key };

            if (info.needsChoice) payload.given = { kind: info.kind, value: info.options?.[0] };
            run("completeNightStep", payload);
          }
        }

        if (engine.currentStep(game)) throw new Error("Night did not finish");
        run("endNight");
      };

      finish();

      if (role === "juggler") {
        run("jugglerGuess", { actorId: "1", guesses: [{ playerId: "2", roleId: "sage" }] });
        run("executeByDecision", { playerId: "4" });
        run("endDay");
        finish("philosopher");
        run("endDay");
        finish("juggler");
      } else {
        run("executeByDecision", { playerId: "1" });
        const death = game.deaths.find((d) => d.playerId === "1")!;
        run("completeStep", { key: "day-sweetheart:" + death.id, options: { targetIds: ["7"] } });
        run("endDay");

        while (engine.currentStep(game)?.roleId === "philosopher") {
          run("skipStep", { key: engine.currentStep(game)!.key });
        }

        if (engine.currentStep(game)?.roleId !== "pithag") throw new Error("Pit-Hag is not next");
      }

      return store.replaceState(game);
    }, role);

    assert.equal(result.ok, true, JSON.stringify(result));
    await settled();
    await route("/table");
  };

  await seed("juggler");
  await openDayHelp();
  const panel = page.locator('[data-juggler-panel="1"]');
  await panel.waitFor();
  assert.match(await panel.locator("[data-juggler-count]").innerText(), /0 \/ 5/);
  await panel.locator("[data-juggler-target]").selectOption("2");
  await panel.locator("[data-juggler-role]").selectOption("sage");
  await panel.locator('[data-act="juggler-guess"]').click();
  assert.match(await panel.locator("[data-juggler-count]").innerText(), /1 \/ 5/);
  await escapeAndReturnToHost();
  await page.reload();
  await page.waitForSelector(".host");

  const guess = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    const state = store.state;
    const replay = engine.replay(structuredClone(state.journal));

    return {
      day: state.jugglers?.["1"].day,
      count: state.jugglers?.["1"].guesses.length,
      replay:
        replay.ok &&
        JSON.stringify(engine.canonicalState(replay.state)) ===
          JSON.stringify(engine.canonicalState(state)),
    };
  });

  assert.deepEqual(guess, { day: 3, count: 1, replay: true });
  await seed("sweetheart");
  const drunk = page.locator('[data-seat-open="7"] [data-seat-badge="drunk"]');
  assert.equal(await drunk.count(), 1);
  await page.locator('[data-target][data-id="1"]').click();
  await page.locator('[data-act="complete"]').click();
  await page.locator("[data-bmr-role]").selectOption("artist");
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.equal(await drunk.count(), 0, "lost Sweetheart no longer causes drunkenness");
  await page.reload();
  await page.waitForSelector(".host");

  const changed = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    const state = store.state;
    const r = engine.replay(structuredClone(state.journal));

    return {
      role: state.players["1"].roleId,
      impaired: engine.isImpaired(state, "7"),
      replay:
        r.ok &&
        JSON.stringify(engine.canonicalState(r.state)) ===
          JSON.stringify(engine.canonicalState(state)),
    };
  });

  assert.deepEqual(changed, { role: "artist", impaired: false, replay: true });
  await overflow();
  await escapeAndReturnToHost();
}

async function abnormalLedgerNeedsAWake() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedSnvDayTable();
  await route("/table");
  await openTableMenu();
  const noConsumerSheet = page.locator('[data-menu] [data-act="day-help"]');

  if (await noConsumerSheet.count()) {
    await noConsumerSheet.click();
  }

  assert.equal(
    await page.locator("[data-abnormal-panel]").count(),
    0,
    "a script naming the creators does not offer the abnormal mark without a holder",
  );
  assert.equal(
    await page.locator('[data-act="record-abnormal"]').count(),
    0,
    "the abnormal action is absent too",
  );
  await page.screenshot({ path: join(screenshots, "abnormal-ledger-idle-390.png") });
  await escapeAndReturnToHost();
  await settled();

  await seedSnvDayTable({ mathematician: true });
  await route("/table");
  await openTableMenu();
  await page.locator('[data-menu] [data-act="day-help"]').click();
  await page.locator("[data-abnormal-panel]").waitFor();
  assert.equal(
    await page.locator('[data-act="record-abnormal"]').count(),
    1,
    "a living Mathematician offers the abnormal mark",
  );
  await page.screenshot({ path: join(screenshots, "abnormal-ledger-holder-390.png") });
  await escapeAndReturnToHost();
}

async function moonchildAnnouncementDay() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const roles = [
      "moonchild",
      "courtier",
      "sailor",
      "chambermaid",
      "fool",
      "professor",
      "devilsadvocate",
      "po",
    ];

    const game = model.createGame(roles.length);
    game.scriptId = "bmr";
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };
    game.setup.roles = [...roles];
    game.setup.bluffs = ["innkeeper", "gossip", "tinker"];

    const dealt = engine.dealGame(game, {
      assignment: Object.fromEntries(roles.map((role, index) => [String(index + 1), role])),
    });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    for (const step of game.night.queue) {
      if (!step.done && !step.skipped)
        window.fixtureSkip(engine, game, step.key, "Browser fixture");
    }

    const dawn = engine.endNight(game);

    if (!dawn.ok) return dawn;

    return store.replaceState(game);
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await route("/table");
  await page.locator('[data-seat-open="1"]').click();
  await page.waitForSelector("[data-player-sheet]");
  await page.locator('[data-act="player-execute"]').click();
  await executeNow();
  await openDayHelp();
  const sheet = page.locator('[role="dialog"]');
  const choice = sheet.locator("[data-moonchild-target]");
  await choice.selectOption("2");
  await sheet.locator('[data-act="moonchild-choice"]').click();
  await page.waitForFunction(async () => {
    const { state } = (await window.PG_MODULES()).store;

    return state.players["1"].used.moonchildTarget === "2";
  });
  await choice.waitFor({ state: "hidden" });
  await escapeAndReturnToHost();
}

async function sweetheartChoiceAtExecution() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedSnvDayTable({ sweetheart: true });
  await route("/table");
  await page.locator('[data-seat-open="7"]').click();
  await page.waitForSelector("[data-player-sheet]");
  await page.locator('[data-act="player-execute"]').click();
  await executeNow();
  const choice = page.locator("[data-day-sweetheart]");
  await choice.waitFor();
  const sweetheartLabel = await choice.locator(".label").innerText();
  assert.notEqual(
    sweetheartLabel,
    "role.sweetheart",
    "the Sweetheart panel label resolves in the catalog",
  );
  assert.match(sweetheartLabel, /Sweetheart|Душечка|Şirin ürək/i);
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.phase),
    "day",
  );
  await choice.locator("[data-day-sweetheart-target]").selectOption("10");
  await choice.locator('[data-act="day-sweetheart-choice"]').click();
  await choice.waitFor({ state: "hidden" });
  await escapeAndReturnToHost();
  await page.locator('[data-act="end-day"]').click();
  await page.waitForFunction(async () => {
    const { engine, store } = await window.PG_MODULES();

    return store.state.phase === "night" && engine.isImpaired(store.state, "10");
  });
}

// #216/#222: the four residual Storyteller choices — the Mayor's redirect, the
// Pacifist's survival, a Cerenovus madness execution and a Slayer shot at a
// Recluse that registers as the Demon — must survive a real page reload and
// replay from their journals, and undo/redo must restore them. Every decision
// goes through the production /table controls; only the fixture seeding writes
// the store directly.
type PersistenceState =
  | { mayorAlive: boolean; redirectedVictimAlive: boolean; deaths: string[] }
  | {
      day: number;
      executed: string | null;
      dayEnded: boolean;
      executedAlive: boolean;
      deaths: string[];
    }
  | {
      executed: string | null;
      executedAlive: boolean;
      winner: string | null;
      deaths: string[];
    }
  | {
      shotAlive: boolean;
      slayerUsed: boolean;
      winner: string | null;
      registrations: number;
    };

async function adjudicationPersistence() {
  await page.setViewportSize({ width: 390, height: 844 });

  const read = (choice: "mayor" | "pacifist" | "madness" | "slayer") =>
    page.evaluate(async (choice): Promise<PersistenceState> => {
      const { store } = await window.PG_MODULES();
      const state = store.state;

      if (choice === "mayor")
        return {
          mayorAlive: state.players["1"].alive,
          redirectedVictimAlive: state.players["3"].alive,
          deaths: state.deaths.map((death) => death.playerId),
        };

      if (choice === "pacifist")
        return {
          day: state.day.number,
          executed: state.day.execution?.playerId ?? null,
          dayEnded: state.day.ended,
          executedAlive: state.players["2"].alive,
          deaths: state.deaths.map((death) => death.playerId),
        };

      if (choice === "madness")
        return {
          executed: state.day.execution?.playerId ?? null,
          executedAlive: state.players["2"].alive,
          winner: state.winner?.team ?? null,
          deaths: state.deaths.map((death) => death.playerId),
        };

      return {
        shotAlive: state.players["4"].alive,
        slayerUsed: state.players["1"].used.slayer === true,
        winner: state.winner?.team ?? null,
        registrations: state.log.filter(
          (entry) => entry.case === "registration" && entry.playerId === "4",
        ).length,
      };
    }, choice);

  const replay = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const replayed = engine.replay(structuredClone(store.state.journal));

      return {
        ok: replayed.ok,
        same:
          replayed.ok &&
          JSON.stringify(engine.canonicalState(replayed.state)) ===
            JSON.stringify(engine.canonicalState(store.state)),
      };
    });

  const reloadTable = async () => {
    await page.reload();
    await page.waitForSelector(".host");
    await page.waitForFunction(() => document.body.dataset.route === "table");
    await settled();
  };

  const assertLifecycle = async (
    choice: "mayor" | "pacifist" | "madness" | "slayer",
    applied: PersistenceState,
    undone: PersistenceState,
    label: string,
  ) => {
    assert.deepEqual(await replay(), { ok: true, same: true }, label + ": the journal replays");
    assert.equal(
      await page.evaluate(async () => (await window.PG_MODULES()).store.undo()),
      true,
      label + ": the decision is undoable",
    );
    assert.deepEqual(await read(choice), undone, label + ": undo restores the state before it");
    assert.equal(
      await page.evaluate(async () => (await window.PG_MODULES()).store.redo()),
      true,
      label + ": the decision is redoable",
    );
    assert.deepEqual(await read(choice), applied, label + ": redo restores the decision");
    await reloadTable();
    assert.deepEqual(await read(choice), applied, label + ": the decision survives a reload");
    assert.deepEqual(
      await replay(),
      { ok: true, same: true },
      label + ": the saved journal replays",
    );
  };

  // Mayor r3261: the redirect is a Storyteller answer, not a seat tap.
  await seedMayorNight2();
  await route("/table");
  await page.locator('[data-target][data-id="2"]').click();
  await settled();
  await completeStep();
  await settled();
  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  const redirect = page.locator("select[data-redirect]");
  await redirect.waitFor();
  await redirect.selectOption("3");
  await settled();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  const mayor = await read("mayor");
  assert.deepEqual(
    mayor,
    { mayorAlive: true, redirectedVictimAlive: false, deaths: ["3"] },
    "the Mayor redirect kills Player 3 instead of the Mayor",
  );
  // Undo and redo are host controls, not only store methods.
  const redo = page.locator('[data-act="redo"]');
  assert.equal(await redo.isDisabled(), true, "no redo before an undo");
  await page.locator('[data-act="undo"]').click();
  await settled();
  assert.equal(await redo.isEnabled(), true, "undo opens the redo control");
  assert.deepEqual(
    await read("mayor"),
    { mayorAlive: true, redirectedVictimAlive: true, deaths: [] },
    "the dock undo restores the state before the redirect",
  );
  await redo.click();
  await settled();
  assert.deepEqual(await read("mayor"), mayor, "the dock redo reapplies the redirect");
  await assertLifecycle(
    "mayor",
    mayor,
    { mayorAlive: true, redirectedVictimAlive: true, deaths: [] },
    "Mayor redirect",
  );

  // Pacifist r3290: a living healthy Pacifist lets the executed survive.
  const pacifistSeed = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "pacifist",
      2: "chambermaid",
      3: "sailor",
      4: "fool",
      5: "exorcist",
      6: "goon",
      7: "assassin",
      8: "po",
    };

    const game = model.createGame(8);
    game.scriptId = "bmr";
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };

    for (const id of Object.keys(assignment)) {
      game.players[id].name = "P" + id;
      game.players[id].claimed = true;
    }

    game.setup.count = 8;
    game.setup.roles = [...new Set(Object.values(assignment))];
    game.setup.bluffs = [...rules.BMR_ALL]
      .filter((id) => !game.setup.roles.includes(id))
      .slice(0, 3);
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    engine.autoSecrets(game);
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const night = engine.endNight(game);

    if (!night.ok) return night;

    return store.replaceState(game);
  });

  assert.equal(pacifistSeed.ok, true, JSON.stringify(pacifistSeed));
  await settled();
  await route("/table");
  await escapeAndReturnToHost();
  await settled();
  await page.locator('[data-seat-open="2"]').click();
  await page.locator('[data-act="player-execute"]').click();
  const survives = page.locator("[data-table-dock] [data-exec-survives]");
  await survives.waitFor();
  await survives.check();
  await page.locator('[data-table-dock] [data-act="execute"]').click();
  await page.waitForSelector('[data-act="execute-confirm"]');
  await page.locator('[data-act="execute-confirm"]').click();
  await settled();
  const pacifist = await read("pacifist");
  assert.deepEqual(
    pacifist,
    { day: 1, executed: "2", dayEnded: true, executedAlive: true, deaths: [] },
    "the Pacifist's survival prevents the execution's death and closes the day",
  );
  await assertLifecycle(
    "pacifist",
    pacifist,
    { day: 1, executed: null, dayEnded: false, executedAlive: true, deaths: [] },
    "Pacifist survival",
  );

  // Cerenovus r3329: a failed madness is the host's penalty decision.
  const madnessSeed = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();
    const game = model.createGame(7);
    game.script = {
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      source: "official",
      roles: rules.SNV_ALL.slice(),
    };
    game.scriptId = "snv";
    game.setup.roles = [
      "artist",
      "savant",
      "seamstress",
      "dreamer",
      "oracle",
      "cerenovus",
      "vortox",
    ];
    game.setup.bluffs = ["clockmaker", "mathematician", "sage"];

    const dealt = engine.dealGame(game, {
      assignment: Object.fromEntries(
        game.setup.roles.map((role, index) => [String(index + 1), role]),
      ),
    });

    if (!dealt.ok) return dealt;
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    for (const step of game.night.queue) {
      if (step.roleId === "cerenovus") {
        const completed = engine.completeStep(game, step.key, {
          targetIds: ["2"],
          roleId: "clockmaker",
        });

        if (!completed.ok) return completed;
      } else {
        window.fixtureSkip(engine, game, step.key, "Unrelated wake in the browser fixture");
      }
    }

    const ended = engine.endNight(game);

    if (!ended.ok) return ended;

    return store.replaceState(game);
  });

  assert.equal(madnessSeed.ok, true, JSON.stringify(madnessSeed));
  await route("/table");
  await openDayHelp();
  const review = page.locator('[data-madness-player="2"]');
  assert.equal(await review.locator("input, textarea").count(), 0);
  assert.equal(await review.locator('[data-madness-action="execute"]').count(), 0);
  await review.locator('[data-cerenovus-verdict="failed"]').click();
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.players["2"].alive),
    true,
    "a failed attempt alone never executes",
  );
  await review.locator('[data-madness-action="execute"]').click();
  await page.waitForFunction(
    async () => !(await window.PG_MODULES()).store.state.players["2"].alive,
  );
  const madness = await read("madness");
  assert.deepEqual(
    madness,
    { executed: "2", executedAlive: false, winner: null, deaths: ["2"] },
    "the madness penalty executes its target without ending the game",
  );
  await assertLifecycle(
    "madness",
    madness,
    { executed: null, executedAlive: true, winner: null, deaths: [] },
    "Cerenovus madness execution",
  );

  // Recluse r3229: the Storyteller may register the Recluse as the Demon for
  // the Slayer's public shot; the shot kills the Recluse and no game ends.
  const slayerSeed = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();

    const assignment = {
      1: "slayer",
      2: "chef",
      3: "empath",
      4: "recluse",
      5: "poisoner",
      6: "imp",
    };

    const game = model.createGame(6);
    game.setup.roles = Object.values(assignment);
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;

    for (const player of Object.values(game.players)) player.claimed = true;
    engine.autoSecrets(game);
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    while (engine.currentStep(game)) {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    const ended = engine.endNight(game);

    if (!ended.ok) return ended;

    return store.replaceState(game);
  });

  assert.equal(slayerSeed.ok, true, JSON.stringify(slayerSeed));
  await settled();
  await route("/table");
  await page.locator('[data-seat-open="1"]').click();
  const sheet = page.locator("[data-player-sheet]");
  await sheet.locator("[data-slayer-target]").selectOption("4");
  const registration = sheet.locator("[data-recluse-slayer]");
  await registration.waitFor();
  assert.equal(
    await registration.isChecked(),
    false,
    "the Recluse's registration starts unanswered",
  );
  await registration.check();
  await sheet.locator('[data-act="slayer"]').click();
  await page.waitForFunction(
    async () => (await window.PG_MODULES()).store.state.players["1"].used.slayer === true,
  );

  const recorded = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const entry = store.state.journal.entries.findLast(
      (candidate) => candidate.type === "useSlayer",
    );

    // SAFETY: the Slayer journal entry records its legal registration options object.
    const options = entry?.payload?.options as { recluseRegistersDemon?: boolean } | undefined;

    return options?.recluseRegistersDemon ?? null;
  });

  assert.equal(recorded, true, "the Slayer command records the legal Recluse registration");
  const slayer = await read("slayer");
  assert.deepEqual(
    slayer,
    { shotAlive: false, slayerUsed: true, winner: null, registrations: 1 },
    "the Recluse registers as the Demon and dies without ending the game",
  );
  await assertLifecycle(
    "slayer",
    slayer,
    { shotAlive: true, slayerUsed: false, winner: null, registrations: 0 },
    "Slayer x Recluse",
  );
}

// Tinker r3282: "At any time, you may decide that the Tinker dies." States
// r1039: "A drunk or poisoned player has no ability." On a drunk Tinker's step
// the table refuses the death the host marks, keeps the step open and the
// Tinker alive; the Tinker who survives completes it. A sober Tinker still
// dies there.
async function tinkerNightDeathNeedsTheAbility() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seed = (drunk: boolean) =>
    page.evaluate(async (drunk) => {
      const { model, engine, store, rules } = await window.PG_MODULES();

      const assignment = {
        1: "tinker",
        2: "courtier",
        3: "chambermaid",
        4: "gossip",
        5: "sailor",
        6: "exorcist",
        7: "assassin",
        8: "po",
      };

      const game = model.createGame(8);
      game.scriptId = "bmr";
      game.script = {
        ...game.script,
        id: "bmr",
        name: "Bad Moon Rising",
        edition: "bmr",
        roles: [...rules.BMR_ALL],
      };
      Object.keys(assignment).forEach((id) => {
        game.players[id].name = "Player " + id;
        game.players[id].claimed = true;
      });
      game.setup.count = 8;
      game.setup.roles = Object.values(assignment);
      game.setup.bluffs = ["innkeeper", "grandmother", "minstrel"];
      const dealt = engine.dealGame(game, { assignment });

      if (!dealt.ok) return dealt;
      game.phase = "seat";
      const start = engine.startNight(game);

      if (!start.ok) return start;

      while (engine.currentStep(game))
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
      const night = engine.endNight(game);

      if (!night.ok) return night;
      const day = engine.endDay(game);

      if (!day.ok) return day;

      // Night 2: the Courtier makes the Tinker drunk, or skips.
      while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "tinker") {
        const step = engine.currentStep(game)!;

        if (drunk && step.roleId === "courtier") {
          const done = engine.completeStep(game, step.key, { roleId: "tinker" });

          if (!done.ok) return done;
        } else window.fixtureSkip(engine, game, step.key, "browser check");
      }

      const errors = model.validateState(game);

      if (errors.length) return { ok: false, errors };
      store.replaceState(game);
      dispatchEvent(new PopStateEvent("popstate"));

      return { ok: true };
    }, drunk);

  const read = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const { state } = store;
      const step = state.night.queue.find((entry) => entry.roleId === "tinker");

      return {
        night: state.night.number,
        current: engine.currentStep(state)?.roleId ?? null,
        tinkerDrunk: engine.isImpaired(state, "1"),
        tinkerAlive: state.players["1"].alive,
        done: step?.done ?? false,
        deaths: state.deaths.map((death) => death.playerId),
      };
    });

  const previewOf = (deathIds: string[]) =>
    page.evaluate(async (deathIds) => {
      const { engine, store } = await window.PG_MODULES();
      const step = store.state.night.queue.find((entry) => entry.roleId === "tinker")!;

      const preview = engine.previewCommand(store.state, {
        id: "browser-check-tinker",
        type: "completeNightStep",
        payload: { key: step.key, deathIds },
      });

      return {
        status: preview.status,
        errorCode: "errorCode" in preview ? (preview.errorCode ?? null) : null,
      };
    }, deathIds);

  const dialog = page.locator('[role="dialog"]');

  const drunk = await seed(true);
  assert.equal(drunk.ok, true, JSON.stringify(drunk));
  await settled();
  await route("/table");
  assert.deepEqual(
    await read(),
    { night: 2, current: "tinker", tinkerDrunk: true, tinkerAlive: true, done: false, deaths: [] },
    "night 2 opens on the Tinker's step, the Tinker drunk",
  );
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-act="step-confirm"]');
  await dialog.locator('[data-tinker-decision="die"]').click();
  await settled();
  assert.deepEqual(await previewOf(["1"]), { status: "rejected", errorCode: "error.59" });
  await overflow();
  await page.screenshot({ path: join(screenshots, "tinker-drunk-dies-390.png") });
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  await page.screenshot({ path: join(screenshots, "tinker-drunk-refused-390.png") });
  assert.equal(await page.locator("[data-rejection]").count(), 1, "the death is refused");
  assert.equal(await dialog.count(), 1, "the step sheet stays open");
  assert.deepEqual(
    await read(),
    { night: 2, current: "tinker", tinkerDrunk: true, tinkerAlive: true, done: false, deaths: [] },
    "the drunk Tinker lives and the step stays open",
  );
  await dialog.locator('[data-tinker-decision="live"]').click();
  await settled();
  assert.deepEqual(await previewOf([]), { status: "allowed", errorCode: null });
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.equal(await page.locator("[data-rejection]").count(), 0, "the refusal clears");
  assert.deepEqual(
    await read(),
    {
      night: 2,
      current: "chambermaid",
      tinkerDrunk: true,
      tinkerAlive: true,
      done: true,
      deaths: [],
    },
    "the Tinker who survives completes the step",
  );

  const sober = await seed(false);
  assert.equal(sober.ok, true, JSON.stringify(sober));
  await settled();
  await route("/table");
  assert.equal((await read()).tinkerDrunk, false);
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-act="step-confirm"]');
  await dialog.locator('[data-tinker-decision="die"]').click();
  await settled();
  assert.deepEqual(await previewOf(["1"]), { status: "allowed", errorCode: null });
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.equal(await page.locator("[data-rejection]").count(), 0);
  assert.deepEqual(
    await read(),
    {
      night: 2,
      current: "chambermaid",
      tinkerDrunk: false,
      tinkerAlive: false,
      done: true,
      deaths: ["1"],
    },
    "a sober Tinker dies on the step",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "tinker-sober-dies-390.png") });
}

// Professor r3298 and Shabaloth r3265 are the Bad Moon Rising abilities that
// bring a player back. On night 2 the Po kills the Gossip and the Assassin the
// Chambermaid: the Professor's step offers the resurrection and brings the
// Gossip back; the Tinker's step offers none, and the engine refuses one sent
// there.
async function nightResurrectionNeedsTheAbility() {
  await page.setViewportSize({ width: 390, height: 844 });

  const result = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "tinker",
      2: "professor",
      3: "chambermaid",
      4: "gossip",
      5: "sailor",
      6: "exorcist",
      7: "assassin",
      8: "po",
    };

    const game = model.createGame(8);
    game.scriptId = "bmr";
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };
    Object.keys(assignment).forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.setup.count = 8;
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = ["innkeeper", "grandmother", "minstrel"];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) return start;

    while (engine.currentStep(game))
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    const night = engine.endNight(game);

    if (!night.ok) return night;
    const day = engine.endDay(game);

    if (!day.ok) return day;
    // Night 2: the Po kills the Gossip, the Assassin the Chambermaid.
    const kills = { po: "4", assassin: "3" } satisfies Record<string, string>;
    let sent = 0;

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "professor") {
      const step = engine.currentStep(game)!;

      const victim =
        step.roleId === "po" || step.roleId === "assassin" ? kills[step.roleId] : undefined;

      if (victim) {
        const done = engine.applyCommand(game, {
          id: "browser-check-kill-" + ++sent,
          type: "completeNightStep",
          payload: { key: step.key, targetIds: [victim], deathIds: [victim] },
        });

        if (done.status !== "allowed") return { ok: false, done };
      } else window.fixtureSkip(engine, game, step.key, "browser check");
    }

    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(result.ok, true, JSON.stringify(result));
  await settled();
  await route("/table");

  const read = () =>
    page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const { state } = store;

      return {
        night: state.night.number,
        current: engine.currentStep(state)?.roleId ?? null,
        alive: state.order.filter((id) => state.players[id].alive),
      };
    });

  const previewOnTinker = (resurrectId: string) =>
    page.evaluate(async (resurrectId) => {
      const { engine, store } = await window.PG_MODULES();
      const step = store.state.night.queue.find((entry) => entry.roleId === "tinker")!;

      const preview = engine.previewCommand(store.state, {
        id: "browser-check-resurrect",
        type: "completeNightStep",
        payload: { key: step.key, resurrectId },
      });

      return {
        status: preview.status,
        errorCode: "errorCode" in preview ? (preview.errorCode ?? null) : null,
      };
    }, resurrectId);

  const dialog = page.locator('[role="dialog"]');

  assert.deepEqual(
    await read(),
    { night: 2, current: "professor", alive: ["1", "2", "5", "6", "7", "8"] },
    "night 2 reaches the Professor with the Gossip and the Chambermaid dead",
  );
  await page.locator('[data-target][data-id="4"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-act="step-confirm"]');
  const professorPick = dialog.locator("select[data-bmr-resurrect]");
  assert.equal(await professorPick.count(), 1, "the Professor's step offers the resurrection");
  await professorPick.selectOption("4");
  await settled();
  await overflow();
  await page.screenshot({ path: join(screenshots, "resurrection-professor-390.png") });
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.equal(await page.locator("[data-rejection]").count(), 0, "the Professor is not refused");
  assert.deepEqual(
    await read(),
    { night: 2, current: "tinker", alive: ["1", "2", "4", "5", "6", "7", "8"] },
    "the Professor brings the Gossip back and the night moves to the Tinker",
  );

  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('[data-act="step-confirm"]');
  assert.equal(
    await dialog.locator("select[data-bmr-resurrect]").count(),
    0,
    "the Tinker's step offers no resurrection while the Chambermaid is dead",
  );
  assert.deepEqual(await previewOnTinker("3"), { status: "rejected", errorCode: "error.51" });
  await overflow();
  await page.screenshot({ path: join(screenshots, "resurrection-tinker-390.png") });
  await dialog.locator('[data-tinker-decision="live"]').click();
  await settled();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  assert.equal(await page.locator("[data-rejection]").count(), 0);
  const after = await read();
  assert.deepEqual(after.alive, ["1", "2", "4", "5", "6", "7", "8"], "the Chambermaid stays dead");
  assert.notEqual(after.current, "tinker", "the Tinker's step is done");
}

// A revealed role card carries no countdown and no cancel control: it stays
// until the name is saved, and only Escape or a hidden page dismisses it.
async function playerCardHasNoCountdown() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(7, "deal");
  await page.clock.install();
  await route("/player");
  await page.locator('[data-seat="0"]').click();
  await page.waitForSelector(".player-card");
  await page.clock.fastForward(120000);
  assert.equal(
    await page.locator(".player-card").count(),
    1,
    "the revealed card stays open without a countdown",
  );
  await escapeAndReturnToHost();
  assert.equal(await page.locator(".player-card").count(), 0, "Escape closes the card");
  await page.locator('[data-seat="0"]').click();
  await page.waitForSelector(".player-card");
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const [first, second, ...rest] = store.state.order;

    const result = store.dispatch({
      type: "setOrder",
      payload: { order: [second, first, ...rest] },
    });

    if (result.status !== "allowed") throw new Error(result.reason);
  });
  await page.waitForSelector(".player-card", { state: "detached" });
  assert.equal(
    await page.locator("[data-seat]").count(),
    7,
    "a reordered handoff requires a fresh reveal",
  );
  await page.clock.resume();
}

// Audit S1: a player holding the device must not reach the Storyteller console
// with the browser or system Back. The handoff keeps a buffer history entry so
// Back stays on `/player`; the confirmed Return control is the way out.
async function playerBackStaysOnHandoff() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(7, "deal");
  // Enter through the real link. The route() fixture dispatches popstate
  // artificially, masking a missing buffer on normal in-app navigation.
  await route("/seat");

  if (!(await page.locator("[data-seat-role]").count())) {
    await page.locator('[data-act="seat-roles"]').click();
  }

  assert.equal(
    await page.locator("[data-seat-role]").count(),
    7,
    "host roles are visible before handoff",
  );
  await page.locator('a[href$="/player"]').first().click();
  await page.waitForSelector('body[data-route="player"] [data-seat]');

  const back = async () => {
    await page.goBack();
    await page.waitForTimeout(250);
    await settled();
  };

  const state = () =>
    page.evaluate(() => ({
      route: document.body.dataset.route,
      path: location.pathname,
      console: document.querySelectorAll('[data-act="menu"]').length,
      roles: document.querySelectorAll("[data-seat-role]").length,
    }));

  await back();
  let after = await state();
  assert.equal(after.route, "player", "the first Back stays on the handoff");
  assert.ok(after.path.endsWith("/player"), "Back keeps the handoff URL: " + after.path);
  assert.equal(after.console, 0, "Back does not render the Storyteller console");
  assert.equal(after.roles, 0, "Back does not render the actual secret roles");
  await back();
  after = await state();
  assert.equal(after.route, "player", "a repeated Back stays on the handoff");
  assert.equal(after.roles, 0, "repeated Back does not render secret roles");

  await page.reload();
  await page.waitForSelector("[data-seat]");
  await back();
  after = await state();
  assert.equal(after.route, "player", "Back after a reload stays on the handoff");
  assert.equal(after.console, 0, "Back after a reload does not render the console");
  assert.equal(after.roles, 0, "Back after a reload does not render secret roles");

  await page.locator('[data-act="back"]').click();
  await page.locator('[data-act="back-confirm"]').click();
  await page.waitForFunction(() => document.body.dataset.route === "table");
  await settled();
  assert.equal(
    await page.evaluate(() => document.body.dataset.route),
    "table",
    "the confirmed Return control still reaches the table",
  );

  // The table also has a real handoff link. A history jump bypassing both
  // same-route entries may not reveal the covered host screen either.
  await page.locator('a[href$="/player"]:visible').first().click();
  await page.waitForSelector('body[data-route="player"] [data-seat]');
  await page.reload();
  await page.waitForSelector('body[data-route="player"] [data-seat]');
  await page.evaluate(() => history.go(-3));
  await page.waitForTimeout(250);
  await settled();
  after = await state();
  assert.equal(after.route, "player", "jumping past the buffer after reload stays on the handoff");
  assert.equal(after.roles, 0, "the host roles stay hidden across a history jump");
  await page.locator('[data-act="back"]').click();
  await page.locator('[data-act="back-confirm"]').click();
  await page.waitForFunction(() => document.body.dataset.route === "table");

  await page.goto(new URL("table", url).href);
  await page.waitForSelector('body[data-route="table"]');
  assert.equal(
    await page.evaluate(() => document.body.dataset.route),
    "table",
    "a direct link to the table still loads the table",
  );
}

// #984: a table information/role card is also a phone handoff. The /player
// route's existing latch is not sufficient because these overlays stay on /table.
async function tablePrivateBackGuard() {
  for (const width of [320, 390]) {
    await page.setViewportSize({ width, height: width === 320 ? 640 : 844 });
    await seed(7);
    await route("/bag");
    // An actual app link creates a trusted Back history, not only synthetic popstate.
    await page.locator("[data-app-bar-toggle]").click();
    await page.locator('[data-primary-nav] a[href$="/table"]').click();
    await page.waitForSelector('[data-console="table"]');
    const bytes = await page.evaluate(() => localStorage.getItem("pg.game.v4"));

    const state = () =>
      page.evaluate(() => ({
        route: document.body.dataset.route,
        latch: sessionStorage.getItem("pg.table-handoff.active"),
        covered: !!document.querySelector("[data-handoff-covered]"),
        visibleRoles: Array.from(document.querySelectorAll("[data-seat-role-name]")).filter(
          (node) => node.getClientRects().length > 0,
        ).length,
        privateRoles: document.querySelectorAll("[data-player-card-role], [data-grimoire-seat]")
          .length,
        bytes: localStorage.getItem("pg.game.v4"),
      }));

    const openBluffs = async () => {
      await page.locator('[data-act="menu"]').click();
      await page.locator('[data-act="bluffs-card"]').click();
      await page.waitForSelector("[data-bluffs-card]");
      assert.equal((await state()).visibleRoles, 0);
      assert.equal((await state()).latch, "1");
    };

    const covered = async () => {
      await page.locator("[data-handoff-covered]").waitFor();
      const s = await state();
      assert.equal(s.route, "table");
      assert.equal(s.latch, "1");
      assert.equal(s.visibleRoles, 0);
      assert.equal(s.privateRoles, 0);
      assert.equal(s.bytes, bytes, "handoff does not change the saved game");
    };

    const returned = async () => {
      await returnCoveredToHost();
      await page.locator("[data-console]").waitFor();
      const s = await state();
      assert.equal(s.latch, null);
      assert.equal(s.visibleRoles, 7);
      assert.equal(s.bytes, bytes);
    };

    await openBluffs();
    await page.reload();
    await covered();
    await page.goBack();
    await covered();
    await page.goBack();
    await covered();
    await page.keyboard.press("Escape");
    await covered();
    await returned();

    // A real Night 1 information card uses the same guard; ordinary Hide
    // covers the card without revealing the StepSheet to the recipient.
    await page.locator('[data-act="complete"]').click();
    await page.locator('[data-act="show-info"]').click();
    await page.waitForSelector("[data-player-card-role]");
    assert.equal((await state()).visibleRoles, 0);
    await page.locator('[data-act="hide-card"]').click();
    await covered();
    await returnCoveredToHost();
    await page.locator('[data-act="show-info"]').waitFor();
    assert.equal((await state()).latch, null);
    assert.equal((await state()).bytes, bytes);
    await page.locator('[data-act="show-info"]').click();
    await page.waitForSelector("[data-player-card-role]");
    await page.reload();
    await covered();
    await page.evaluate(() => history.go(-3));
    await page.waitForTimeout(250);
    await covered();
    await returned();

    await openBluffs();
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pagehide", { persisted: true })),
    );
    await covered();
    await page.evaluate(() =>
      window.dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
    );
    await covered();
    await returned();

    // Explicit same-tab direct host navigation while a role card is open
    // must restore the neutral screen even after a different document loads.
    await page.locator('[data-act="roster"]').click();
    await page.locator('[data-roster-player="1"] [data-act="role-card"]').click();
    await page.locator('[data-act="player-card"]').click();
    await page.waitForSelector("[data-player-card-role]");
    const loads = await page.evaluate(() => Number(sessionStorage.getItem("pg-test-loads")));
    await page.evaluate(() => location.assign("/pocket/bag"));
    await page.waitForFunction(
      (before) => Number(sessionStorage.getItem("pg-test-loads")) > before,
      loads,
    );
    await covered();
    await returned();

    // Fresh direct table access after explicit Return stays an ordinary host view.
    await page.reload();
    await page.locator("[data-console]").waitFor();
    assert.equal((await state()).visibleRoles, 7);
    await page.evaluate(() => {
      const set = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "pg.table-handoff.active") throw new Error("storage unavailable");

        return set.call(this, key, value);
      };
    });
    await page.locator('[data-act="menu"]').click();
    await page.locator('[data-act="bluffs-card"]').click();
    await page.locator("[data-rejection]").waitFor();
    assert.equal(
      await page.locator("[data-bluffs-card]").count(),
      0,
      "fail closed without durable guard",
    );
    assert.equal((await state()).latch, null);
    assert.equal((await state()).bytes, bytes);
    await page.reload();
    await page.locator("[data-console]").waitFor();
  }
}

// Storefront r384: `/` is the welcome page. At 390 px the language switch
// works, the yellow action opens the setup route, a saved game continues into
// the table, and the page never scrolls sideways.
async function storefrontWelcomeAt390() {
  // `route` keys off the path without its leading slash, so the root route
  // (whose key is "home") gets its own navigation here.
  const home = async () => {
    await page.evaluate(() => {
      history.pushState(null, "", "/pocket/");
      dispatchEvent(new PopStateEvent("popstate"));
    });
    await page.waitForFunction(() => document.body.dataset.route === "home");
    await settled();
  };

  // Page responses include service-worker cache hits and are independent of the fixture clock.
  const scriptPathsDuring = async (navigate: () => Promise<void>) => {
    const paths: string[] = [];

    const record = (response: PageResponse) => {
      const path = new URL(response.url()).pathname;

      if (path.endsWith(".js")) paths.push(path);
    };

    page.on("response", record);

    try {
      await navigate();

      return paths;
    } finally {
      page.off("response", record);
    }
  };

  await page.setViewportSize({ width: 390, height: 844 });
  await home();
  await page.waitForSelector("main h1");
  assert.equal(await page.evaluate(() => document.body.dataset.route), "home");
  const homeCast = page.locator("[data-home-cast]").first();
  const castEdition = await homeCast.getAttribute("data-home-cast");

  const castName =
    castEdition === "bmr"
      ? "Bad Moon Rising"
      : castEdition === "snv"
        ? "Sects and Violets"
        : "Trouble Brewing";

  const castText = await homeCast.innerText();
  assert.match(castText, /\d+/, "the home cast counter shows the scenario size");
  assert.ok(
    castText.toLowerCase().includes(castName.toLowerCase()),
    "the cast counter names its scenario: " + castText,
  );
  await chooseLanguage("en");

  const homeResources = await scriptPathsDuring(async () => {
    await page.reload();
    await page.waitForSelector('body[data-route="home"] [data-act="home-start"]');
  });

  assert.deepEqual(
    homeResources.filter((path) => /\/assets\/data\/[^/]+\.js$/.test(path)),
    ["/pocket/assets/data/en_GB.js"],
    "a cold English startup only requests the selected role catalog",
  );
  assert.equal(await page.evaluate(() => document.documentElement.lang), "en");
  assert.equal(
    ((await page.locator("main h1").textContent()) ?? "").trim(),
    "The town sleeps. You run it.",
    "the storefront headline follows the language switch",
  );
  await overflow();
  await page.screenshot({ path: join(screenshots, "storefront-welcome-en-390.png") });

  await page.setViewportSize({ width: 1440, height: 900 });
  await overflow();
  const sheets = page.locator("main article a");
  assert.equal(
    await sheets.count(),
    7,
    "the three editions and four community scenarios are listed",
  );

  for (let index = 0; index < 3; index++) {
    const box = await sheets.nth(index).boundingBox();
    assert.ok(
      box && box.height >= 44 && box.y + box.height <= 900,
      "each desktop scenario is visible and tappable",
    );
  }

  const alvsal = sheets.nth(3);
  const alvsalText = (await alvsal.innerText()).toLowerCase();
  assert.ok(alvsalText.includes("al vs al 2.3"), "the Al vs Al scenario is listed");
  assert.equal(alvsalText.includes("beta"), false, "the released scenario shows no beta label");
  assert.ok(
    ((await alvsal.getAttribute("href")) ?? "").endsWith("/bag"),
    "the Al vs Al scenario opens the setup",
  );
  const alvsalBox = await alvsal.boundingBox();
  assert.ok(
    alvsalBox && alvsalBox.height >= 44 && alvsalBox.y + alvsalBox.height <= 900,
    "the Al vs Al scenario is visible and tappable",
  );

  for (const [index, id, name] of [
    [4, "chatastrophe", "Chatastrophe"],
    [5, "comradedemon", "Comrade Demon"],
    [6, "catfishing", "Catfishing"],
  ] as const) {
    const card = sheets.nth(index);
    const text = (await card.innerText()).toLowerCase();
    assert.ok(text.includes(name.toLowerCase()), `${name} scenario is listed`);
    assert.equal(text.includes("beta"), false, `${name} shows no beta label`);
    assert.ok(
      ((await card.getAttribute("href")) ?? "").endsWith("/bag"),
      `${name} opens the setup`,
    );
    const box = await card.boundingBox();
    assert.ok(box && box.height >= 44, `${name} is tappable`);
    assert.equal(await card.getAttribute("data-scenario-card"), id);
  }

  await page.screenshot({ path: join(screenshots, "storefront-welcome-en-1440.png") });
  await page.setViewportSize({ width: 390, height: 844 });

  const preferred = await page.evaluate(() => localStorage.getItem("pg.sheetScenario"));
  await page.evaluate(() => localStorage.setItem("pg.sheetScenario", "all"));

  try {
    for (const [index, edition] of ["tb", "bmr", "snv"].entries()) {
      await page.locator("main article a").nth(index).click();
      await page.waitForSelector(`[data-scenario="${edition}"][aria-pressed="true"]`);
      assert.ok(new URL(page.url()).pathname.endsWith("/sheet/en/" + edition));
      await home();
    }

    await sheetRoute("/sheet");
    await page.waitForSelector('[data-scenario="all"][aria-pressed="true"]');
  } finally {
    await page.evaluate((saved) => {
      if (saved === null) localStorage.removeItem("pg.sheetScenario");
      else localStorage.setItem("pg.sheetScenario", saved);
    }, preferred);
  }

  await home();

  // The primary action is the setup entry, not the table.
  const bagResources = await scriptPathsDuring(async () => {
    await page.locator('main [data-act="home-start"]').first().click();
    await page.waitForSelector('body[data-route="bag"] .setup');
  });

  assert.ok(
    bagResources.some(
      (path) => /\/assets\/bag-[^/]+\.js$/.test(path) && !homeResources.includes(path),
    ),
    "opening the bag requests its deferred screen code",
  );
  assert.match(await page.evaluate(() => location.pathname), /\/bag$/);
  await overflow();

  // A live saved game offers its continuation, which opens the table.
  await seed(7);
  await home();
  await page.waitForSelector("main h1");
  const resume = page.locator('main [data-act="home-secondary"]');
  assert.equal(await resume.count(), 1, "a live game offers the continuation");
  assert.match((await resume.textContent()) ?? "", /continue/i);
  assert.equal(
    await page.locator("main [data-act]").first().getAttribute("data-act"),
    "home-secondary",
    "the saved session is the first action",
  );
  await resume.click();
  await page.waitForSelector('body[data-route="table"] .host');
  await overflow();
  await page.screenshot({ path: join(screenshots, "storefront-continue-390.png") });
}

// Imp r3242: a night self-kill leaves the heir unanswered in the save. A
// reload keeps the question, offers no end-night, keeps roles out of the
// public views and still wakes the named heir once.
async function heirChoiceSurvivesReload() {
  await page.setViewportSize({ width: 390, height: 844 });
  await seedImpHeirNight2("fortuneteller");
  await settled();
  await route("/table");

  const confirmWith = async (targetId: string) => {
    await page.locator(`[data-target][data-id="${targetId}"]`).click();
    await completeStep();
    await settled();
  };

  await confirmWith("9");
  await confirmWith("10");
  await page.waitForSelector("[data-dock-heir] [data-heir]");

  await page.reload();
  await page.waitForSelector(".host");
  await page.waitForSelector("[data-dock-heir] [data-heir]");

  const pending = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    const clone = structuredClone(store.state);
    const ended = engine.endNight(clone);

    return {
      phase: store.state.phase,
      night: store.state.night.number,
      winner: store.state.winner,
      pending: Boolean(engine.demonChangePending(store.state)),
      heirs: [...document.querySelectorAll("[data-dock-heir] [data-heir]")].map((node) =>
        node.getAttribute("data-id"),
      ),
      endNight: document.querySelectorAll('[data-table-dock] [data-act="end-night"]').length,
      confirm: document.querySelectorAll('[data-act="step-confirm"]').length,
      endNightRefused: !ended.ok,
      endNightPhase: clone.phase,
    };
  });

  assert.deepEqual(pending, {
    phase: "night",
    night: 2,
    winner: null,
    pending: true,
    heirs: ["8", "9"],
    endNight: 0,
    confirm: 0,
    endNightRefused: true,
    endNightPhase: "night",
  });

  // The public seat view and the player handoff carry no role, note or effect.
  const secrets = await page.evaluate(async () => {
    const { model, store } = await window.PG_MODULES();
    const view = model.publicGameView(store.state);

    const ids = new Set(
      store.state.order.map((id) => store.state.players[id].roleId).filter(Boolean),
    );

    return {
      keys: Object.keys(view).sort(),
      text: JSON.stringify(view),
      roleNames: (window.PG?.roles ?? [])
        .filter((role) => ids.has(role.id))
        .map((role) => role.name),
    };
  });

  assert.deepEqual(secrets.keys, ["day", "deaths", "living", "night", "phase", "total", "winner"]);

  for (const field of ["roleId", "shownRoleId", "effects", "notes", "demonchange"]) {
    assert.equal(secrets.text.includes(field), false, `the public view leaks ${field}`);
  }

  assert.ok(secrets.roleNames.length >= 3, "the fixture hides the evil team's roles");

  for (const where of ["/seat", "/player"]) {
    await route(where);
    await settled();
    const body = await page.evaluate(() => document.body.innerText);

    for (const name of secrets.roleNames) {
      assert.equal(body.includes(name), false, `${where} shows the role ${name}`);
    }

    assert.equal(await page.locator("[data-madness-review]").count(), 0);
  }

  await overflow();
  await page.screenshot({ path: join(screenshots, "heir-reload-public-390.png") });

  // The named heir is woken once, and the wake is the visible story step.
  await route("/table");
  await page.waitForSelector("[data-dock-heir] [data-heir]");
  await page.locator('[data-dock-heir] [data-heir][data-id="8"]').click();
  await settled();

  const wake = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();

    return {
      system: engine.currentStep(store.state)?.system ?? null,
      wakes: store.state.night.queue.filter((step) => step.system === "demonchange").length,
      heir: store.state.players["8"].roleId,
    };
  });

  assert.deepEqual(wake, { system: "demonchange", wakes: 1, heir: "imp" });
  assert.match(
    await page.locator("[data-dock-step]").innerText(),
    /Смена Демона|Demon changed|Demon dəyişdi/,
    "the dock names the new Demon's wake",
  );
  await page.locator('[data-act="complete"]').click();
  const stepNote = page.locator("[data-step-note]").first();
  await stepNote.waitFor({ state: "attached" });
  assert.match(
    ((await stepNote.textContent()) ?? "").trim(),
    /Чёрт|Imp|İmp|Demon|Devil/,
    "the wake tells the Storyteller to show the new Demon",
  );
  assert.equal(await page.locator('[data-act="step-confirm"]').count(), 1);
  await overflow();
  await page.screenshot({ path: join(screenshots, "heir-reload-wake-390.png") });
  await escapeAndReturnToHost();
}

// Vortox r3316: a living Vortox makes a Townsfolk answer false. The host
// prompt is labelled false information, the true answer is not offered, and
// the recorded answer stays out of the public views.
async function vortoxFalseInformationLabel() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seeded = await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "clockmaker",
      2: "cerenovus",
      3: "vortox",
      4: "mutant",
      5: "savant",
      6: "dreamer",
      7: "oracle",
      8: "artist",
    };

    const game = model.createGame(Object.keys(assignment).length);
    game.script = {
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      source: "official",
      roles: rules.SNV_ALL.slice(),
    };
    game.scriptId = "snv";
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = ["sage", "mathematician", "seamstress"];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    while (engine.currentStep(game) && engine.currentStep(game)!.roleId !== "clockmaker")
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(seeded.ok, true, JSON.stringify(seeded));
  await route("/table");
  await page.locator('[data-act="complete"]').click();
  await page.waitForSelector('select[data-given-kind="number"]');

  const label = (
    (await page.locator('label:has(select[data-given-kind="number"]) > .label').textContent()) ?? ""
  ).trim();

  assert.match(label, /^(Ложная информация|False information|Yanlış məlumat)$/);
  assert.doesNotMatch(label, /Регистрация|Registration|Qeydəalma/);
  assert.equal(
    await page.locator("[data-madness-review]").count(),
    0,
    "the false answer is not a madness review",
  );

  const options = await page
    .locator('select[data-given-kind="number"] option')
    .evaluateAll((nodes) =>
      nodes.map((node) => (node instanceof HTMLOptionElement ? node.value : "")),
    );

  const info = await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    const step = engine.currentStep(store.state)!;
    const result = engine.infoForStep(store.state, step);

    return { value: result.value, options: result.options, falsified: result.falsifiedSuffix };
  });

  assert.equal(info.falsified, true, "a living Vortox makes the answer mandatory false");
  assert.equal(info.options!.includes(info.value), false, "the true answer is not offered");
  const chosen = options.find((value) => value !== "" && value !== String(info.value));
  assert.ok(chosen, "the host has a false answer to give");
  await page.locator('select[data-given-kind="number"]').selectOption(chosen!);
  await page.locator('[data-act="step-confirm"]').click();
  await page.waitForFunction(async () => {
    const { store } = await window.PG_MODULES();

    return Boolean(store.state.night.queue.find((step) => step.roleId === "clockmaker")?.done);
  });

  const recorded = await page.evaluate(async () => {
    const { model, store } = await window.PG_MODULES();
    const step = store.state.night.queue.find((entry) => entry.roleId === "clockmaker");
    const view = model.publicGameView(store.state);

    // SAFETY: the completed Clockmaker step stores its chosen answer in the given draft.
    return {
      value: (step?.given as { value?: unknown } | null | undefined)?.value ?? null,
      keys: Object.keys(view).sort(),
      text: JSON.stringify(view),
    };
  });

  assert.equal(recorded.value, Number(chosen));
  assert.deepEqual(recorded.keys, ["day", "deaths", "living", "night", "phase", "total", "winner"]);

  for (const field of ["given", "journal", "clockmaker", "vortox"]) {
    assert.equal(recorded.text.includes(field), false, `the public view leaks ${field}`);
  }

  for (const where of ["/seat", "/player"]) {
    await route(where);
    await settled();
    const body = await page.evaluate(() => document.body.innerText);
    assert.doesNotMatch(body, /Ложная информация|False information|Yanlış məlumat/);
    assert.doesNotMatch(body, /Часовщик|Clockmaker|Вортокс|Vortox/);
    assert.equal(await page.locator("[data-given]").count(), 0);
  }

  await overflow();
  await page.screenshot({ path: join(screenshots, "vortox-false-label-390.png") });
}

// Vortox r3316: "Anytime a Townsfolk player gets information from their
// ability, they get false information. Even if they are drunk or poisoned, it
// must be false." The Artist panel says so before the Storyteller answers,
// while a living, unimpaired Vortox is in play, and stays silent otherwise.
async function artistVortoxWarning() {
  await page.setViewportSize({ width: 390, height: 844 });

  const seed = async (
    variant: "healthy" | "dead-vortox" | "impaired-vortox" | "impaired-artist" | "artist-alone",
  ) => {
    const result = await page.evaluate(async (variant) => {
      const { model, engine, store, rules } = await window.PG_MODULES();

      const assignment = {
        1: "artist",
        2: "clockmaker",
        3: "cerenovus",
        4: "vortox",
        5: "mutant",
        6: "savant",
        7: "dreamer",
        8: "oracle",
      };

      const game = model.createGame(Object.keys(assignment).length);
      game.script = {
        id: "snv",
        name: "Sects & Violets",
        edition: "snv",
        source: "official",
        roles: rules.SNV_ALL.slice(),
      };
      game.scriptId = "snv";
      game.setup.roles = Object.values(assignment);
      game.setup.bluffs = ["sage", "mathematician", "seamstress"];
      const dealt = engine.dealGame(game, { assignment });

      if (!dealt.ok) return dealt;
      game.order.forEach((id) => {
        game.players[id].name = "Player " + id;
        game.players[id].claimed = true;
      });
      game.phase = "seat";
      const started = engine.startNight(game);

      if (!started.ok) return started;

      while (engine.currentStep(game)) {
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
      }

      const night = engine.endNight(game);

      if (!night.ok) return night;

      if (variant === "dead-vortox") game.players["4"].alive = false;

      if (variant === "impaired-vortox")
        game.effects.push({
          id: "warning-check-vortox-drunk",
          kind: "drunk",
          sourceId: "5",
          targetId: "4",
          start: { phase: "day", number: 1 },
          expires: null,
          active: true,
        });

      if (variant === "impaired-artist" || variant === "artist-alone")
        game.effects.push({
          id: "warning-check-artist-drunk",
          kind: "drunk",
          sourceId: "5",
          targetId: "1",
          start: { phase: "day", number: 1 },
          expires: null,
          active: true,
        });

      if (variant === "artist-alone") game.players["4"].roleId = "barber";

      return store.replaceState(game);
    }, variant);

    assert.equal(result.ok, true, variant + ": " + JSON.stringify(result));
    await settled();
    await route("/table");
    await escapeAndReturnToHost();
    await settled();
    await page.locator('[data-act="day-help"]').click();
    await page.locator("[data-artist-panel]").waitFor();
  };

  await seed("healthy");
  const warn = page.locator("[data-artist-vortox]");
  assert.equal(await warn.count(), 1, "a living, unimpaired Vortox warns the Storyteller");
  assert.match(
    (await warn.textContent()) ?? "",
    /ложн|false|yalan/i,
    "the warning names the answer as false information",
  );

  const order = await page.evaluate(() => {
    const panel = document.querySelector("[data-artist-panel]");

    if (!panel) return null;
    const warning = panel.querySelector("[data-artist-vortox]");
    const answer = panel.querySelector("[data-artist-answer]");

    return Boolean(
      warning &&
      answer &&
      warning.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING,
    );
  });

  assert.equal(order, true, "the warning comes before the answer choice");

  const answers = await page
    .locator("[data-artist-answer] option")
    .evaluateAll((nodes) =>
      nodes.map((node) => (node instanceof HTMLOptionElement ? node.value : "")),
    );

  assert.deepEqual(
    answers,
    ["yes", "no", "unknown"],
    "no automatic truth check narrows the answer options",
  );
  const height = await page.locator("[data-artist-panel]").boundingBox();
  assert.ok(height && height.width <= 390, "the panel fits at 390px");
  await overflow();
  await page.screenshot({ path: join(screenshots, "artist-vortox-warning-390.png") });

  await seed("dead-vortox");
  assert.equal(
    await page.locator("[data-artist-vortox]").count(),
    0,
    "a dead Vortox forces nothing",
  );

  await seed("impaired-vortox");
  assert.equal(
    await page.locator("[data-artist-vortox]").count(),
    0,
    "an impaired Vortox forces nothing",
  );

  await seed("impaired-artist");
  assert.equal(
    await page.locator("[data-artist-vortox]").count(),
    1,
    "a drunk or poisoned Townsfolk still gets false information under a Vortox",
  );

  await seed("artist-alone");
  assert.equal(
    await page.locator("[data-artist-vortox]").count(),
    0,
    "an impaired Artist with no Vortox in play is not told to lie",
  );
  // The harness runs every case in one page, so this case must hand the table
  // back with no sheet open or the next case clicks through an overlay.
  await escapeAndReturnToHost();
  await settled();
  assert.equal(
    await page.locator("[data-shell-overlay]").count(),
    0,
    "the case leaves no sheet open for the next case",
  );
}

// Cerenovus: the madness role, the source and every note/effect stay out of
// the public seat view and the player handoff; the Storyteller keeps the
// review at the table.
async function cerenovusMadnessStaysPrivate() {
  await page.setViewportSize({ width: 390, height: 844 });
  const note = "CERENOVUS SECRET NOTE: seat 2 is mad about the Clockmaker.";

  const seeded = await page.evaluate(async (note) => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "clockmaker",
      2: "savant",
      3: "dreamer",
      4: "oracle",
      5: "artist",
      6: "cerenovus",
      7: "nodashii",
      8: "mutant",
    };

    const game = model.createGame(Object.keys(assignment).length);
    game.script = {
      id: "snv",
      name: "Sects & Violets",
      edition: "snv",
      source: "official",
      roles: rules.SNV_ALL.slice(),
    };
    game.scriptId = "snv";
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = ["sage", "mathematician", "seamstress"];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.notes = note;
    game.phase = "seat";
    const started = engine.startNight(game);

    if (!started.ok) return started;

    while (engine.currentStep(game)) {
      const step = engine.currentStep(game)!;

      if (step.roleId === "cerenovus") {
        const completed = engine.completeStep(game, step.key, {
          targetIds: ["2"],
          roleId: "clockmaker",
        });

        if (!completed.ok) return completed;
      } else {
        window.fixtureSkip(engine, game, step.key, "browser check");
      }
    }

    const ended = engine.endNight(game);

    if (!ended.ok) return ended;
    const errors = model.validateState(game);

    if (errors.length) return { ok: false, errors };
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return {
      ok: true,
      effect: game.effects.some((effect) => effect.madness === "cerenovus"),
    };
  }, note);

  assert.deepEqual(seeded, { ok: true, effect: true }, JSON.stringify(seeded));

  const secrets = await page.evaluate(async () => {
    const { model, store } = await window.PG_MODULES();
    const view = model.publicGameView(store.state);

    const ids = new Set(
      store.state.order.map((id) => store.state.players[id].roleId).filter(Boolean),
    );

    return {
      keys: Object.keys(view).sort(),
      text: JSON.stringify(view),
      roleNames: (window.PG?.roles ?? [])
        .filter((role) => ids.has(role.id))
        .map((role) => role.name),
    };
  });

  assert.deepEqual(secrets.keys, ["day", "deaths", "living", "night", "phase", "total", "winner"]);

  for (const field of [
    "roleId",
    "shownRoleId",
    "effects",
    "notes",
    "madness",
    "cerenovus",
    "clockmaker",
  ]) {
    assert.equal(secrets.text.includes(field), false, `the public view leaks ${field}`);
  }

  assert.ok(secrets.roleNames.length >= 7, "the fixture hides every role");

  for (const where of ["/seat", "/player"]) {
    await route(where);
    await settled();
    const body = await page.evaluate(() => document.body.innerText);

    for (const name of secrets.roleNames) {
      assert.equal(body.includes(name), false, `${where} shows the role ${name}`);
    }

    assert.equal(body.includes(note), false, `${where} shows the host note`);
    assert.equal(body.includes("cerenovus"), false, `${where} shows the madness source`);
    assert.equal(await page.locator("[data-madness-review]").count(), 0);
  }

  await overflow();
  await page.screenshot({ path: join(screenshots, "cerenovus-privacy-390.png") });

  await route("/table");
  await openDayHelp();
  const review = page.locator('[data-madness-player="2"]');
  await review.waitFor();
  assert.equal(await review.getAttribute("data-madness-status"), "pending");
  assert.match(await review.innerText(), /Player 2/);
  assert.match(await review.innerText(), /Clockmaker|Часовщик/);
  assert.match(await page.locator("[data-madness-review]").innerText(), /Madness review|ПРОВЕРКА/i);
  await overflow();
  await page.screenshot({ path: join(screenshots, "cerenovus-review-390.png") });
  await escapeAndReturnToHost();
}

async function bagEditRaces() {
  const shared = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await shared.addInitScript(() => {
      window.PG_MODULES = () => import(String("/pocket/test-entry.js"));
    });
    const editor = await shared.newPage();
    await editor.goto(url + "bag");
    await editor.waitForSelector(".bag-status.is-ok");
    await editor.locator('[data-tab="manual"]').click();
    const undo = editor.locator('[data-act="undo"]');
    const readSave = (tab: Page) => tab.evaluate(() => localStorage.getItem("pg.game.v4"));
    const before = JSON.parse((await readSave(editor))!);
    await editor.locator('[data-act="clear"]').click();
    await editor.evaluate(() => {
      const original = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "pg.game.v4") {
          Storage.prototype.setItem = original;
          throw new DOMException("Test write failure", "QuotaExceededError");
        }

        original.call(this, key, value);
      };
    });
    await undo.click();
    assert.equal(await undo.isEnabled(), true, "a failed Undo can be retried");
    await undo.click();
    await editor.waitForSelector(".bag-status.is-ok");
    assert.deepEqual(JSON.parse((await readSave(editor))!).setup.roles, before.setup.roles);
    assert.equal(await undo.isDisabled(), true);

    await editor.locator('[data-shuffle-bluffs="demon"]').click();
    await editor.locator('[data-shuffle-bluffs="demon"]').click();
    await undo.click();
    assert.equal(await undo.isEnabled(), true, "a second local Undo still applies");
    const sibling = await shared.newPage();
    await sibling.goto(url + "bag");
    await sibling.waitForSelector(".bag-status.is-ok");
    await sibling.locator('[data-shuffle-bluffs="demon"]').click();
    await editor.waitForSelector('[data-act="undo"]:disabled');
    assert.equal(await undo.isDisabled(), true, "a sibling setup edit invalidates local Undo");
    await editor.locator('[data-shuffle-bluffs="demon"]').click();
    assert.equal(await undo.isEnabled(), true);
    // Let the other window adopt that last edit before it deals the bag.
    // SAFETY: the persisted v4 save records its monotonic revision as a number.
    const revision = JSON.parse((await readSave(editor))!).revision as number;
    await sibling.waitForFunction(
      async (revision) => (await window.PG_MODULES()).store.state.revision === revision,
      revision,
    );
    await sibling.locator('[data-act="deal"]').click();
    await sibling.waitForSelector(".player-numbers");
    await editor.waitForSelector(".setup-banner");
    assert.equal(await undo.isDisabled(), true, "local history cannot erase another window's deal");
    const dealt = JSON.parse((await readSave(editor))!);
    assert.equal(dealt.phase, "deal");
    // SAFETY: a dealt save stores every player's assigned roleId in its players map.
    assert.ok(Object.values(dealt.players).every((p) => (p as { roleId: string }).roleId));

    const picked: string = dealt.setup.roles[0];
    const roleButton = editor.locator(`.bag-role[data-role="${picked}"]`);
    // Refuse the host's actual selection. An intermediate roster reset would
    // still reach disk and lose the deal before this failure.
    await editor.evaluate(() => {
      const write = Storage.prototype.setItem;
      Storage.prototype.setItem = function (key, value) {
        if (key === "pg.game.v4" && JSON.parse(value).setup.roles.length > 0) {
          Storage.prototype.setItem = write;
          throw new DOMException("Test write failure", "QuotaExceededError");
        }

        write.call(this, key, value);
      };
    });
    editor.once("dialog", (dialog) => void dialog.accept());
    await roleButton.click();
    assert.deepEqual(
      JSON.parse((await readSave(editor))!),
      dealt,
      "a failed edit preserves the deal",
    );
    editor.once("dialog", (dialog) => void dialog.accept());
    await roleButton.click();
    const edited = JSON.parse((await readSave(editor))!);
    assert.equal(edited.phase, "setup");
    assert.equal(edited.revision, dealt.revision + 1, "the edit performs one save");
    assert.deepEqual(
      edited.setup.roles,
      dealt.setup.roles.filter((id: string) => id !== picked),
    );

    // Hold the response even if the browser cancels the request. This checks
    // the ownership of the result, independently of transport cancellation.
    await editor.evaluate(() => {
      const nativeFetch = window.fetch.bind(window);
      window.fetch = (resource, options) => {
        if (String(resource) !== "https://example.test/late-script")
          return nativeFetch(resource, options);
        document.body.dataset.pendingScript = "yes";

        return new Promise<Response>((resolve) => {
          window.addEventListener(
            "finish-script",
            () =>
              resolve(
                Response.json([
                  { id: "_meta", name: "Old request" },
                  "chef",
                  "empath",
                  "monk",
                  "poisoner",
                  "imp",
                ]),
              ),
            { once: true },
          );
        });
      };
    });
    await editor.locator('[data-act="script"]').click();
    await editor.locator('[data-script-section="url"] summary').click();
    await editor.locator("[data-script-url]").fill("https://example.test/late-script");
    await editor.locator('[data-act="script-url"]').click();
    await editor.waitForSelector("body[data-pending-script]");
    const official = editor.locator('input[name="script-pick"][value="bmr"]');
    await official.check();
    await editor.evaluate(() => window.dispatchEvent(new Event("finish-script")));
    await settled(editor);
    assert.equal(
      await official.isChecked(),
      true,
      "late responses cannot change the chosen script",
    );
    assert.equal(await editor.locator(".script-preview").count(), 0);

    await editor.locator('[data-act="script-url"]').click();
    await editor.locator('[data-act="close-script"]').first().click();
    await editor.locator('[data-act="script"]').click();
    await editor.evaluate(() => window.dispatchEvent(new Event("finish-script")));
    await settled(editor);
    assert.equal(await editor.locator('input[value="tb"]').isChecked(), true);
    assert.equal(
      await editor.locator(".script-preview").count(),
      0,
      "a closed picker discards its late read",
    );
  } finally {
    await shared.close();
  }
}

async function firstBagRace() {
  const shared = await browser.newContext({ viewport: { width: 390, height: 844 } });

  try {
    await shared.addInitScript(() => {
      window.PG_MODULES = () => import(String("/pocket/test-entry.js"));
    });
    const first = await shared.newPage();
    const second = await shared.newPage();
    await Promise.all([first.goto(url), second.goto(url)]);
    await Promise.all([
      first.waitForSelector("#screen > *"),
      second.waitForSelector("#screen > *"),
    ]);
    // Hold the storage notification until after both tabs have tried to seed.
    // The second tab must then discover the first bag during its own save.
    await second.evaluate(() => {
      window.addEventListener("storage", (event) => event.stopImmediatePropagation(), true);
    });

    const openBag = async (tab: Page) => {
      await tab.evaluate(() => {
        history.pushState(null, "", "/pocket/bag");
        dispatchEvent(new PopStateEvent("popstate"));
      });
      await tab.waitForSelector("#bag-composition");
      await settled(tab);
    };

    await openBag(first);
    const winner = await first.evaluate(() => localStorage.getItem("pg.game.v4"));
    assert.ok(winner && JSON.parse(winner).setup.roles.length, "the first tab seeds an empty bag");
    await openBag(second);
    assert.equal(await second.evaluate(() => localStorage.getItem("pg.game.v4")), winner);
    assert.deepEqual(
      await second.evaluate(async () => (await window.PG_MODULES()).store.state.setup.roles),
      JSON.parse(winner).setup.roles,
      "the second tab displays the winning roles",
    );
    assert.equal(await second.locator(".setup-banner.is-error").count(), 0);
  } finally {
    await shared.close();
  }
}

async function legacyLoadAndIdentity() {
  await page.goto(url);
  await route("/table");
  assert.equal(
    await page.locator("#update-banner").isVisible(),
    false,
    "first install must not show an update prompt",
  );

  // Identity: the shell, the manifest and every header name Grimoria.
  assert.equal(await page.title(), "Grimoria", "document title");
  const identityManifestUrl = new URL("manifest.webmanifest", url).href;

  const identityManifest = await page.evaluate(async (href) => {
    const response = await fetch(href);

    // SAFETY: the manifest URL is the build's own identity manifest with that declared shape.
    return { ok: response.ok, body: (await response.json()) as ManifestBody };
  }, identityManifestUrl);

  assert.equal(identityManifest.ok, true, "manifest loads");
  assert.equal(identityManifest.body.name, "Grimoria", "manifest name");
  assert.equal(identityManifest.body.short_name, "Grimoria", "manifest short name");

  // Chrome installs the app only with a raster icon at each required size.
  for (const size of [192, 512]) {
    const icon = (identityManifest.body.icons ?? []).find((entry) =>
      String(entry.sizes ?? "")
        .split(/\s+/)
        .includes(`${size}x${size}`),
    );

    assert.ok(icon, `manifest declares a ${size}x${size} icon`);
    assert.equal(icon.type, "image/png", `${size}x${size} icon is a PNG`);

    const iconResponse = await page.evaluate(async (href) => {
      const response = await fetch(href);

      return { status: response.status, type: response.headers.get("content-type") ?? "" };
    }, new URL(icon.src, identityManifestUrl).href);

    assert.equal(iconResponse.status, 200, `${size}x${size} icon resolves`);
    assert.match(iconResponse.type, /^image\/png/, `${size}x${size} icon is served as PNG`);
  }

  assert.equal(
    (await page.locator(".setup-brand").innerText()).includes("PG"),
    false,
    "table header has no PG mark",
  );
  assert.equal(
    await page
      .locator(".setup-brand img.brand-mark")
      .evaluate((img) => img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0),
    true,
    "table header mark loads",
  );
  {
    const identity = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const tab = await identity.newPage();

    for (const [path, header, image] of [
      ["bag", ".setup-brand", ".setup-brand img.brand-mark"],
      ["sheet/ru", ".setup-brand", ".setup-brand img.brand-mark"],
      ["help", ".setup-brand", ".setup-brand img.brand-mark"],
    ]) {
      await tab.goto(url + path);
      await tab.waitForSelector(header);
      assert.equal(
        (await tab.locator(header).innerText()).includes("PG"),
        false,
        `${path} has no PG mark`,
      );
      assert.equal(
        await tab.locator(header).getAttribute("aria-label"),
        "Grimoria",
        `${path} brand name`,
      );
      assert.equal(
        await tab
          .locator(image)
          .evaluate(
            (img) => img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0,
          ),
        true,
        `${path} brand image loads`,
      );
    }

    await identity.close();
  }
}

async function legacyFallbackMatrix() {
  await runCase("first-bag-race");
  await runCase("bag-edit-races");

  // Pages-like fallback matrix: a real 404 for a nested route, exactly one
  // redirect, the route restored; the same cases at the root base.
  const matrix = async (target: string, cases: { final?: string; path: string }[]) => {
    for (const testCase of cases) {
      const cold = await browser.newContext({ viewport: { width: 390, height: 844 } });
      const tab = await cold.newPage();
      const fallbacks = [];
      tab.on("response", (response) => {
        if (response.status() === 404 && response.request().resourceType() === "document")
          fallbacks.push(response.url());
      });
      await tab.goto(target + testCase.path);
      await tab.waitForSelector("#screen > *", { timeout: 15000 });
      assert.equal(
        fallbacks.length,
        1,
        `${testCase.path} produced ${fallbacks.length} fallback responses`,
      );
      assert.equal(tab.url().startsWith(target), true, `${testCase.path} stayed inside the base`);

      if (testCase.final) assert.equal(tab.url(), target + testCase.final, testCase.path);
      await cold.close();
    }
  };

  await matrix(url, [
    { path: "table" },
    { path: "table/", final: "table" },
    { path: "table?x=1", final: "table?x=1" },
    { path: "sheet/ru" },
    { path: "sheet/en" },
    { path: "sheet/az" },
    { path: "unknown-route" },
  ]);

  // A path outside the project base is not stored and never bounces elsewhere.
  {
    const cold = await browser.newContext({ viewport: { width: 390, height: 844 } });
    const tab = await cold.newPage();
    await tab.goto(new URL("/outside", url).href);
    await tab.waitForSelector("#screen > *", { timeout: 15000 });
    assert.equal(tab.url(), url, "an outside path lands on the base welcome page");
    assert.equal(
      await tab.evaluate(() => document.body.dataset.route),
      "home",
      "the base renders the welcome page, not the table",
    );
    await cold.close();
  }

  const rootServer = createDistServer({ root: distRoot, prefix: "/" });
  await new Promise<void>((done) =>
    rootServer.listen(0, "127.0.0.1", () => {
      done();
    }),
  );
  // SAFETY: the server is bound to a TCP port, so address() returns an AddressInfo.
  const rootUrl = `http://127.0.0.1:${(rootServer.address() as AddressInfo).port}/`;

  try {
    await matrix(rootUrl, [
      { path: "table" },
      { path: "table/", final: "table" },
      { path: "table?x=1", final: "table?x=1" },
      { path: "sheet/ru" },
      { path: "unknown-route" },
    ]);
  } finally {
    await new Promise((done) => rootServer.close(done));
  }
}

async function legacyDemoIsolation() {
  await chooseLanguage("en");
  await seed(7);

  // The demo keeps its own game and never reads or writes the saved one.
  const savedBeforeDemo = await page.evaluate(() => localStorage.getItem("pg.game.v4"));
  await route("/demo");
  await page.waitForSelector("#screen > *");
  await settled();
  assert.equal(
    await page.evaluate(() => localStorage.getItem("pg.game.v4")),
    savedBeforeDemo,
    "the demo must not touch the saved game",
  );
  await route("/table");
}

async function legacyTableSurface() {
  await overflow();
  assert.equal(await page.locator("[data-table-stage]").isVisible(), true);
  assert.equal(await page.locator(".host-seats").count(), 0, "the ring replaces the seat rail");
  const ringBox = await page.locator("[data-game-table]").last().boundingBox();
  const dockBox = await page.locator("[data-table-dock]").boundingBox();
  assert.ok(
    ringBox && dockBox && ringBox.y < dockBox.y,
    "the table renders above the dock on a phone",
  );
  await page.screenshot({ path: join(screenshots, "phone-night.png"), fullPage: true });

  // ---- Velvet table window (issue #164) -----------------------------------
  // One host table: a scrollable stage, a fixed dock, fifteen visible names,
  // text state badges, the threshold, the dawn report and the player card.
  const cornerRadius = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((node) => Number.parseFloat(getComputedStyle(node).borderTopLeftRadius));

  const tableWindow = async (
    width: number,
    height: number,
    { scrolls = false }: { scrolls?: boolean } = {},
  ) => {
    await page.setViewportSize({ width, height });
    await route("/table");
    await page.waitForSelector("[data-table-dock]");

    const names = await page
      .locator("[data-seat-name]")
      .evaluateAll((nodes) => nodes.map((node) => node.textContent.trim()));

    assert.equal(names.length, 15, `${width}px: fifteen seats render a name`);
    assert.equal(
      names.filter((name) => name.length > 0).length,
      15,
      `${width}px: every seat name has text`,
    );
    assert.equal(
      await page.locator("[data-seat-name]:visible").count(),
      15,
      `${width}px: all fifteen names are visible on the table`,
    );
    const dock = await page.locator("[data-table-dock]").boundingBox();
    assert.ok(dock, `${width}px: the action dock renders`);
    assert.ok(
      Math.abs(dock.y + dock.height - height) <= 2,
      `${width}px: the dock stays at the viewport bottom (${dock?.y}+${dock?.height})`,
    );

    const stage = await page.locator("[data-table-stage]").evaluate((element) => ({
      overflowY: getComputedStyle(element).overflowY,
      scrollHeight: element.scrollHeight,
      clientHeight: element.clientHeight,
      top: element.getBoundingClientRect().top,
      bottom: element.getBoundingClientRect().bottom,
    }));

    assert.equal(stage.overflowY, "auto", `${width}px: the table stage owns the scroll`);
    assert.ok(
      stage.top >= 0 && stage.bottom <= dock.y + 1,
      `${width}px: the stage sits between the bar and the dock`,
    );

    if (scrolls) {
      assert.ok(
        stage.scrollHeight > stage.clientHeight,
        `${width}px: a short viewport scrolls the table inside the stage`,
      );
    } else {
      const underDock = await page
        .locator("[data-seat-name]")
        .evaluateAll(
          (nodes, dockTop) =>
            nodes.filter((node) => node.getBoundingClientRect().bottom > dockTop + 1).length,
          dock.y,
        );

      assert.equal(underDock, 0, `${width}px: no seat name sits under the dock`);
    }

    await overflow();

    const seats = await page.locator("[data-seat-open]").evaluateAll((nodes) =>
      nodes.map((node) => {
        const box = node.getBoundingClientRect();

        return { x: box.x, y: box.y, width: box.width, height: box.height };
      }),
    );

    assert.equal(seats.length, 15, `${width}px: every seat is a control`);
    assert.deepEqual(
      seats.filter((seat) => seat.width < 44 || seat.height < 44),
      [],
      `${width}px: every seat keeps a 44x44 target`,
    );
    assert.deepEqual(
      seats.filter((seat, index) =>
        seats.some(
          (other, otherIndex) =>
            otherIndex > index &&
            Math.abs(seat.x - other.x) < (seat.width + other.width) / 2 &&
            Math.abs(seat.y - other.y) < (seat.height + other.height) / 2,
        ),
      ),
      [],
      `${width}px: no two seat medallions overlap`,
    );
    const tableBox = await page.locator("[data-game-table]").boundingBox();
    assert.ok(tableBox, `${width}px: the table box renders`);
    const lowest = seats.reduce((low, seat) => (seat.y > low.y ? seat : low));
    assert.ok(
      Math.abs(lowest.x + lowest.width / 2 - (tableBox.x + tableBox.width / 2)) > 8,
      `${width}px: no seat owns the bottom centre`,
    );
    assert.equal(await page.locator("[data-table-rail]").count(), 1, `${width}px: one rail`);

    const felt = await page.locator("[data-table-felt]").evaluateAll((nodes) =>
      nodes.map((node) => {
        const style = getComputedStyle(node);

        return { image: style.backgroundImage, shadow: style.boxShadow };
      }),
    );

    assert.equal(felt.length, 1, `${width}px: the table renders one felt surface`);
    assert.match(felt[0]!.image, /radial-gradient/, `${width}px: the felt is one soft gradient`);

    const railShadow = await page
      .locator("[data-table-rail]")
      .evaluate((node) => getComputedStyle(node).boxShadow);

    assert.notEqual(railShadow, "none", `${width}px: the rail carries the surface shadow`);
    assert.ok(
      (await cornerRadius('[data-act="roster"]')) <= 4,
      `${width}px: the dock icon control is squared, not a pill`,
    );
    assert.match(
      await page.locator("[data-dock-phase]").innerText(),
      /Night 1|Ночь 1|Gecə 1/i,
      `${width}px: the dock shows the phase and the night`,
    );
    assert.ok(
      (await page.locator("[data-dock-step]").innerText()).trim().length > 0,
      `${width}px: the dock names the current step or the next action`,
    );
  };

  await seed(15);

  const tableViewports = [
    [1440, 900, false],
    [390, 844, true],
    [360, 640, true],
  ] satisfies [number, number, boolean][];

  for (const [width, height, scrolls] of tableViewports) {
    await tableWindow(width, height, { scrolls });
  }

  // A visibility query alone misses names painted behind adjacent tokens.
  // Use long localized names plus a status badge, in each phase and width.
  for (const phase of ["night", "day"]) {
    await seed(15, phase);
    await page.evaluate(async (phase) => {
      const { store, engine } = await window.PG_MODULES();
      store.run((game) => {
        if (phase === "day") {
          for (const step of game.night.queue) window.fixtureSkip(engine, game, step.key);

          if (!engine.endNight(game).ok) throw new Error("Cannot advance fixture to day");
        } else {
          let step = engine.currentStep(game);

          while (step && step.roleId !== "poisoner") {
            window.fixtureSkip(engine, game, step.key);
            step = engine.currentStep(game);
          }

          if (!step) throw new Error("Cannot reach target selection fixture");
        }

        for (const player of Object.values(game.players)) {
          player.name = "Александр Константинович " + player.seat;
        }

        game.effects.push({
          id: "dense-seat-poison",
          kind: "poison",
          sourceId: "12",
          targetId: "4",
          start: { phase: "night", number: 1 },
          expires: { phase: "night", number: 2 },
          active: true,
        });

        return { ok: true };
      });
      dispatchEvent(new PopStateEvent("popstate"));
    }, phase);

    for (const [width, height] of [
      [390, 844],
      [360, 640],
    ]) {
      await page.setViewportSize({ width: width!, height: height! });
      await route("/table");
      await settled();

      const overlaps = await page.locator("[data-seat-open]").evaluateAll((nodes) => {
        const intersect = (a: DOMRect, b: DOMRect) =>
          Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;

        const seats = nodes.map((node) => {
          const label = node.querySelector("[data-seat-name]")?.parentElement;

          if (!label) throw new Error("Seat label missing");

          return {
            id: node.getAttribute("data-seat-open"),
            chip: node.getBoundingClientRect(),
            label: label.getBoundingClientRect(),
          };
        });

        return seats.flatMap((seat) =>
          seats
            .filter(
              (other) =>
                other.id !== seat.id &&
                (intersect(seat.label, other.chip) || intersect(seat.label, other.label)),
            )
            .map((other) => [seat.id, other.id]),
        );
      });

      assert.deepEqual(overlaps, [], `${phase} ${width}px: no adjacent seat obscures a label`);

      const lowestId = await page
        .locator("[data-seat-open]")
        .evaluateAll((nodes) =>
          nodes
            .reduce((lowest, node) =>
              node.getBoundingClientRect().bottom > lowest.getBoundingClientRect().bottom
                ? node
                : lowest,
            )
            .getAttribute("data-seat-open"),
        );

      const bottomSeat = page.locator(`[data-seat-open="${lowestId}"]`);
      await bottomSeat.scrollIntoViewIfNeeded();
      const bottomBox = await bottomSeat.boundingBox();
      const dock = await page.locator("[data-table-dock]").boundingBox();
      assert.ok(bottomBox && dock, "bottom seat and action dock render");
      assert.ok(bottomBox.y + bottomBox.height <= dock.y + 1, "bottom seat scrolls above the dock");
      assert.ok(
        Math.abs(dock.y + dock.height - height!) <= 2,
        "the dock remains fixed while scrolling",
      );

      if (phase === "day") {
        await bottomSeat.click();
        await page.waitForSelector("[data-player-sheet]");
        await page.locator('[data-act="player-execute"]').click();
        assert.equal(await page.locator('[data-act="execute"]').isEnabled(), true);
        await bottomSeat.click();
        await page.waitForSelector("[data-player-sheet]");
        await page.locator('[data-act="player-execute"]').click();
      } else {
        if ((await bottomSeat.getAttribute("aria-pressed")) === "true") await bottomSeat.click();
        await bottomSeat.click();
        assert.equal(
          await bottomSeat.getAttribute("aria-pressed"),
          "true",
          "bottom target is selectable",
        );
        await bottomSeat.click();
      }

      await overflow();
    }
  }

  await seed(15);

  // Desktop: the table fits the viewport above the dock, without scrolling.
  await page.setViewportSize({ width: 1440, height: 900 });
  await route("/table");
  {
    const table = await page.locator("[data-game-table]").last().boundingBox();
    const dockBox = await page.locator("[data-table-dock]").boundingBox();
    assert.ok(table && dockBox, "the table and the dock render");
    assert.ok(table.y >= 0, "the table starts inside the viewport");
    assert.ok(table.y + table.height <= dockBox.y + 1, "the table fits above the dock");
  }

  // State badges are text, and the acting seat keeps its outline.
  await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    store.run((game) => {
      let step = engine.currentStep(game);

      while (step && !step.actorId) {
        window.fixtureSkip(engine, game, step.key, "browser check");
        step = engine.currentStep(game);
      }

      return { ok: true };
    });
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await route("/table");
  assert.equal(
    await page.locator('[data-seat-badge="acting"]').count(),
    1,
    "the acting seat shows one acting text badge",
  );
  assert.match(
    await page.locator('[data-seat-badge="acting"]').innerText(),
    /Acting|Действует|Fəaliyyətdə/i,
    "the acting badge is text, not colour alone",
  );

  const actorOutline = await page.locator('[data-seat-badge="acting"]').evaluate((badge) => {
    const seat = badge.closest("[data-seat-open]");

    return seat && seat.firstElementChild ? getComputedStyle(seat.firstElementChild).boxShadow : "";
  });

  assert.ok(actorOutline && actorOutline !== "none", "the acting seat also keeps an outline");
  assert.ok(
    (await cornerRadius("[data-seat-badge]")) <= 4,
    "state badges use the table radius, not a pill",
  );
  assert.equal(
    await page.evaluate(() => {
      const badge = document.querySelector('[data-seat-badge="acting"]');
      const seat = badge?.closest("[data-seat-open]");

      return seat ? getComputedStyle(seat).animationName : "";
    }),
    "none",
    "the acting highlight is static, never a looping animation",
  );

  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    store.run((game) => {
      game.players["3"].alive = false;
      game.players["3"].voteToken = true;
      game.players["4"].alive = false;
      game.players["4"].voteToken = false;
      game.effects.push({
        id: "browser-poison",
        kind: "poison",
        sourceId: "12",
        targetId: "5",
        start: { phase: "night", number: 1 },
        expires: { phase: "night", number: 2 },
        active: true,
      });
      game.effects.push({
        id: "browser-protection",
        kind: "protected",
        sourceId: "8",
        targetId: "6",
        start: { phase: "night", number: 1 },
        expires: { phase: "night", number: 2 },
        active: true,
      });

      return { ok: true };
    });
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await route("/table");
  assert.equal(await page.locator('[data-seat-badge="dead"]').count(), 2, "dead seats say so");
  assert.equal(
    await page.locator('[data-seat-badge="ghost-vote"]').count(),
    1,
    "a dead seat with an unspent ghost vote says so",
  );
  assert.equal(
    await page.locator('[data-seat-badge="no-ghost-vote"]').count(),
    1,
    "a dead seat with a spent ghost vote says so",
  );
  assert.equal(
    await page.locator('[data-seat-badge="poison"]').count(),
    1,
    "a poisoned seat says so",
  );
  assert.equal(
    await page.locator('[data-seat-badge="protection"]').count(),
    1,
    "a protected seat says so",
  );

  // Night information card: full screen, focus in, Escape out, no command.
  const seedPoisonedFortuneTeller = async () => {
    const result = await page.evaluate(async () => {
      const { model, engine, store } = await window.PG_MODULES();

      const assignment = {
        1: "fortuneteller",
        2: "chef",
        3: "empath",
        4: "poisoner",
        5: "imp",
      };

      const game = model.createGame(5);
      Object.entries(assignment).forEach(([id]) => {
        game.players[id].name = "Player " + id;
        game.players[id].claimed = true;
      });
      game.setup.count = 5;
      game.setup.roles = [...new Set(Object.values(assignment))];
      game.setup.bluffs = [];
      const dealt = engine.dealGame(game, { assignment });

      if (!dealt.ok) return dealt;
      engine.autoSecrets(game);
      game.phase = "seat";
      const start = engine.startNight(game);

      if (!start.ok) return start;
      const poisoner = game.night.queue.find((step) => step.roleId === "poisoner");
      engine.completeStep(game, poisoner!.key, { targetIds: ["1"] });

      while (engine.currentStep(game)!.roleId !== "fortuneteller") {
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
      }

      const current = engine.currentStep(game);

      if (!current || current.roleId !== "fortuneteller")
        return {
          ok: false,
          errors: [{ code: "step", message: String(current && current.roleId) }],
        };
      const errors = model.validateState(game);

      if (errors.length) return { ok: false, errors };
      store.replaceState(game);
      dispatchEvent(new PopStateEvent("popstate"));

      return { ok: true };
    });

    assert.equal(result.ok, true, JSON.stringify(result));
    await settled();
  };

  await seedPoisonedFortuneTeller();
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/table");
  await page.locator('[data-target][data-id="1"]').click();
  await page.locator('[data-target][data-id="2"]').click();
  await page.locator('[data-act="complete"]').click();
  assert.equal(
    await page.locator('[data-act="show-info"]').count(),
    0,
    "a poisoned actor is never offered the true information card",
  );
  await page.locator("[data-info-template]").fill("1 · Yes · Player 2");
  await page.locator('[data-act="show-template"]').click();
  {
    const card = page.locator("[data-player-card]");
    await card.waitFor();
    assert.equal(await page.locator(".host").isVisible(), false, "the console is hidden");
    assert.equal(await page.locator("[data-table-dock]").isVisible(), false, "the dock is hidden");
    assert.equal(
      await page.locator("[data-table-stage]").isVisible(),
      false,
      "the table is hidden",
    );
    assert.equal(await page.locator("[data-notes]").count(), 0, "host notes are not in the card");
    assert.match(
      await page.locator("[data-player-card-text]").innerText(),
      /1 · Yes · Player 2/,
      "the template text is the only information shown",
    );
    assert.equal(
      await page.evaluate(
        () =>
          document.querySelector("[data-player-card]")?.contains(document.activeElement) ?? false,
      ),
      true,
      "focus moves into the card",
    );
    await escapeAndReturnToHost();
    await card.waitFor({ state: "detached" });
    await page.waitForFunction(() => document.activeElement?.closest("#screen") !== null, {
      timeout: 2000,
    });
    assert.equal(await page.locator(".host").isVisible(), true, "closing returns to the console");
  }

  await escapeAndReturnToHost();

  // The role card from the player list: a Drunk shows the believed role.
  await seed(12);
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/table");
  await page.locator('[data-act="roster"]').click();
  await page.waitForSelector("[data-roster]");
  assert.equal(
    await page.locator("[data-roster-player]").count(),
    12,
    "the player list carries every seat",
  );
  assert.equal(
    await page.locator('[data-roster-player="8"] [data-seat-number]').innerText(),
    "8",
    "the player list keeps the seat number",
  );
  await page.locator('[data-roster-player="8"] [data-act="role-card"]').click();
  await page.locator('[data-act="player-card"]').click();
  {
    const believed = await page.evaluate(
      () => window.PG?.roles?.find((role) => role.id === "washerwoman")?.name ?? "Washerwoman",
    );

    const drunk = await page.evaluate(
      () => window.PG?.roles?.find((role) => role.id === "drunk")?.name ?? "Drunk",
    );

    const card = page.locator("[data-player-card]");
    await card.waitFor();
    assert.match(
      await page.locator("[data-player-card-role]").innerText(),
      new RegExp(believed),
      "the Drunk's card shows the believed role",
    );
    assert.equal(
      (await card.innerText()).includes(drunk),
      false,
      "the Drunk's card never names the Drunk role",
    );
    assert.equal(await page.locator("[data-table-dock]").isVisible(), false, "the dock is hidden");
    await escapeAndReturnToHost();
    await card.waitFor({ state: "detached" });
  }

  // The day hub: threshold, nomination, votes and the execution result.
  await seed(15);
  await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    store.run((game) => {
      while (engine.currentStep(game)) {
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
      }

      engine.endNight(game);

      return { ok: true };
    });
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await route("/table");
  assert.match(
    await page.locator("[data-hub-threshold]").innerText(),
    /8/,
    "the hub shows the threshold for fifteen living players",
  );
  assert.match(
    await page.locator("[data-dawn]").innerText(),
    /nobody died|никто не погиб|heç kim ölmədi/i,
    "a night without deaths reports that nobody died",
  );
  await page.locator('[data-act="dawn-dismiss"]').click();
  assert.equal(await page.locator("[data-dawn]").count(), 0, "the dawn report is dismissible");
  assert.match(
    await page.locator("[data-nomination-none]").innerText(),
    /Номинации нет|No nomination is open|Namizədlik yoxdur/,
  );
  assert.equal(
    await page.locator('[data-act="open-nomination"]').count(),
    0,
    "the console does not open nominations",
  );
  assert.equal(
    await page.locator('[data-act="open-votes"]').count(),
    0,
    "the console does not record votes",
  );
  const dayHelpCount = await page.locator('[data-act="day-help"]').count();
  assert.ok(
    dayHelpCount === 0 || dayHelpCount === 1,
    "the dock offers at most one day-help entry, and none when the sheet is empty",
  );
  assert.equal(await page.locator('[data-act="end-day"]').count(), 1);

  for (const act of ["execute", "end-day", ...(dayHelpCount ? ["day-help"] : [])]) {
    assert.ok(
      (await cornerRadius(`[data-act="${act}"]`)) <= 4,
      `the ${act} action uses the table radius, not a pill`,
    );
  }

  assert.equal(
    await page.locator('[data-act="execute"]').isDisabled(),
    true,
    "execute waits for a selected player",
  );
  await page.locator('[data-seat-open="2"]').click();
  await page.waitForSelector("[data-player-sheet]");
  await page.locator('[data-act="player-execute"]').click();
  assert.equal(
    await page.locator('[data-act="execute"]').isEnabled(),
    true,
    "the host records the execution without entering votes",
  );
  await executeNow();
  await page.waitForSelector("[data-executed]");
  assert.match(
    await page.locator("[data-executed]").innerText(),
    /Player 2/,
    "the centre shows the executed player",
  );
  assert.match(
    await page.locator("[data-executed]").innerText(),
    /Librarian|Библиотекарь|Kitabxanaçı/,
    "the centre shows the executed role",
  );
  await page.locator('[data-act="end-day"]').click();
  await finishNight();
  assert.match(
    await page.locator("[data-dawn]").innerText(),
    /nobody died|никто не погиб|heç kim ölmədi/i,
    "the next day opens a fresh dawn report",
  );

  // A night with a death names the dead player and role and counts survivors.
  await seed(15);
  await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    store.run((game) => {
      while (engine.currentStep(game)) {
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
      }

      engine.kill(game, "5", "demon");
      engine.endNight(game);

      return { ok: true };
    });
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await route("/table");
  assert.equal(await page.locator("[data-dawn-death]").count(), 1, "one death is reported");
  assert.match(
    await page.locator("[data-dawn-death]").innerText(),
    /Player 5/,
    "the dawn report names the dead player",
  );
  assert.match(
    await page.locator("[data-dawn-death]").innerText(),
    /Empath|Эмпат/,
    "the dawn report names the dead role",
  );
  assert.match(
    await page.locator("[data-dawn-survivors]").innerText(),
    /14/,
    "the dawn report counts the survivors",
  );
  await page.locator('[data-act="dawn-dismiss"]').click();
  assert.equal(
    await page.locator("[data-hub-phase]").isVisible(),
    true,
    "dismissing returns to the nomination view",
  );

  // The hub hero: a saved nomination puts the tally at the centre.
  await seed(15);
  await page.evaluate(async () => {
    const { engine, store } = await window.PG_MODULES();
    store.run((game) => {
      while (engine.currentStep(game)) {
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
      }

      engine.endNight(game);
      game.day.nominations.push({
        id: "browser-nomination",
        nominatorId: "1",
        nomineeId: "2",
        at: new Date(0).toISOString(),
        votes: ["1", "2", "3", "4", "5"],
        count: 5,
        threshold: 8,
        recorded: true,
      });
      game.day.activeNominationId = "browser-nomination";

      return { ok: true };
    });
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/table");
  {
    const tally = page.locator("[data-nomination-tally]");
    assert.match(await tally.innerText(), /5\s*\/\s*8/, "the hub shows the tally as 5 / 8");
    assert.equal(
      await page.locator('[data-nomination-dot="filled"]').count(),
      5,
      "five threshold dots are filled",
    );
    assert.equal(
      await page.locator("[data-nomination-dot]").count(),
      8,
      "the threshold dot row matches the threshold",
    );

    const heroSize = await tally.evaluate((node) =>
      Number.parseFloat(getComputedStyle(node).fontSize),
    );

    const labelSize = await page
      .locator("[data-hub-threshold]")
      .evaluate((node) => Number.parseFloat(getComputedStyle(node).fontSize));

    assert.ok(heroSize > labelSize * 1.5, "the tally is the hub's largest numeral");
  }

  // The setup board: the roster and the step rail replace the old single card.
  await seed(8, "deal");
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    store.run((game) => {
      for (const id of ["1", "2", "3"]) game.players[id].claimed = true;
    });
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await route("/table");
  {
    const board = page.locator("[data-setup-board]");
    assert.equal(await board.count(), 1, "the setup phase renders the setup board");

    const seats = await page
      .locator("[data-board-seat]")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-board-seat")));

    assert.deepEqual(
      seats,
      ["1", "2", "3", "4", "5", "6", "7", "8"],
      "the board lists every seat in the saved order",
    );
    assert.equal(
      await page.locator('[data-board-claim="claimed"]').count(),
      3,
      "three claimed seats render as claimed",
    );
    assert.equal(
      await page.locator('[data-board-claim="unclaimed"]').count(),
      5,
      "five seats still read as unclaimed",
    );
    assert.match(
      await page.locator("[data-board-count]").innerText(),
      /3\s*\/\s*8/,
      "the board counts three claimed names out of eight",
    );
    assert.equal(await page.locator("[data-board-step]").count(), 4, "the rail names four steps");
    assert.equal(
      await page.locator('[data-board-step][aria-current="step"]').count(),
      1,
      "exactly one step is current",
    );
    assert.equal(
      await page.locator('[data-board-step][data-state="done"]').count(),
      1,
      "the roles step is done",
    );
    assert.equal(
      await page.locator('[data-board-step][data-state="pending"]').count(),
      2,
      "the seats and secrets steps are pending",
    );
    assert.equal(
      await page.locator("[data-board-primary]").getAttribute("href"),
      "/pocket/player",
      "the names step passes the device to the player route",
    );
    assert.equal(await board.locator("img").count(), 0, "the board shows no role artwork");
    assert.equal(await board.locator("[data-role]").count(), 0, "the board shows no role hook");
    const boardText = await board.innerText();

    for (const id of ["chef", "empath", "fortuneteller", "undertaker", "virgin", "poisoner", "imp"])
      assert.doesNotMatch(boardText, new RegExp("\\b" + id + "\\b", "i"), `no ${id} role text`);

    await page.setViewportSize({ width: 390, height: 844 });
    await overflow();

    const heights = await page
      .locator("[data-board-primary], [data-board-link]")
      .evaluateAll((nodes) =>
        nodes.map((node) => ({ text: node.textContent?.trim(), height: node.clientHeight })),
      );

    assert.deepEqual(
      heights.filter((entry) => entry.height < 44),
      [],
      "every board control is at least 44 px tall: " + JSON.stringify(heights),
    );
  }

  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    store.run((game) => {
      for (const id of game.order) game.players[id].claimed = true;
    });
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await route("/table");
  assert.equal(
    await page.locator("[data-board-primary]").getAttribute("href"),
    "/pocket/seat",
    "claiming every name moves the primary to the seat route",
  );
  assert.equal(
    await page.locator('[data-board-step][data-state="current"]').getAttribute("data-board-step"),
    "seats",
    "the seats step is current once every name is claimed",
  );

  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    store.run((game) => {
      game.phase = "seat";
    });
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await route("/table");
  {
    const start = page.locator('[data-board-primary][data-act="start-night"]');
    assert.equal(await start.count(), 1, "the secrets step's primary starts the first night");
    assert.equal(await start.isDisabled(), false, "a clean secrets list enables the first night");
    assert.equal(
      await page.locator('[data-board-link][href="/pocket/secrets"]').count(),
      1,
      "the secrets route stays reachable beside the primary",
    );
  }

  await seed(7);
  await route("/table");
}

async function legacyScriptSwitching() {
  await runCase("step-role-ability");

  // The dock action must never open a sheet that cannot confirm. A targeting
  // step with no target names the missing input and stays disabled until the
  // host picks a seat; the sheet appears only then.
  {
    await page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      let step = engine.currentStep(store.state);

      while (step && step.targetMode === "none") {
        const applied = store.dispatch({ type: "skipStep", payload: { key: step.key } });

        if (applied.status !== "allowed") {
          const next = structuredClone(store.state);
          const entry = next.night.queue.find((candidate) => candidate.key === step!.key);

          if (entry) {
            entry.done = true;
            entry.skipped = true;
            store.replaceState(next);
          }
        }

        step = engine.currentStep(store.state);
      }
    });
    await page.waitForSelector("[data-target]");
    const action = page.locator('[data-act="complete"]');
    assert.equal(await action.isDisabled(), true, "a blocked step disables the dock action");
    assert.match(
      await action.innerText(),
      /выберите цель|choose a target/i,
      "the action names the missing target",
    );
    assert.equal(
      await page.locator('[data-act="step-confirm"]').count(),
      0,
      "a blocked step opens no sheet",
    );
    await page.locator("[data-target]").first().locator("[data-seat-name]").click();
    assert.equal(
      await page.locator("[data-target]").first().getAttribute("aria-pressed"),
      "true",
      "the seat name is part of the target control",
    );
    assert.equal(await action.isEnabled(), true, "a chosen target enables the dock action");
    await page.reload();
    await page.waitForSelector("[data-game-table]");
  }

  // The wake order lives in the menu instead of an orphaned panel.
  {
    await openTableMenu();
    assert.equal(
      await page.locator('[data-menu] [data-panel="queue"]').count(),
      1,
      "the menu shows the wake order",
    );
    assert.match(
      await page.locator('[data-menu] [data-panel="queue"]').innerText(),
      /далее|Next:/i,
      "the queue names the next wakes",
    );
    await page.locator('[data-menu] [data-act="show-order"]').click();
    assert.ok(
      (await page.locator('[data-menu] [data-panel="queue"] li').count()) > 0,
      "the full night order expands",
    );
    await escapeAndReturnToHost();
  }

  // Seat numbers stay readable on the phone-first surface.
  {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForSelector("[data-seat-number]");

    const numbers = await page.locator("[data-seat-number]").evaluateAll((nodes) =>
      nodes.map((node) => ({
        text: node.textContent?.trim() ?? "",
        shown: getComputedStyle(node).display !== "none",
        size: parseFloat(getComputedStyle(node).fontSize),
      })),
    );

    assert.equal(numbers.length, 7, "every seat carries its number at 390 px");
    assert.ok(
      numbers.every((entry) => entry.shown && entry.text && entry.size >= 12),
      `seat numbers are visible at 12 px: ${JSON.stringify(numbers)}`,
    );
    await page.setViewportSize({ width: 1440, height: 900 });
  }

  // The Minion introduction marks the Minion seats only while it is current.
  await runCase("minion-intro");

  await seed(7);
  await route("/table");

  // ---- end of the Velvet table window assertions --------------------------

  // Regression: switching scripts without a reload must replace the bag's
  // role pool. The old mount-time role list kept showing roles from the
  // previous script.
  await page.evaluate(async () => {
    const store = (await window.PG_MODULES()).store;
    store.reset(7);
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await route("/bag");
  await page.waitForSelector(".setup");
  await page.locator('[data-tab="manual"]').click();
  assert.equal(
    await page.locator(".bag-role").count(),
    22,
    "Trouble Brewing exposes its full roster",
  );

  // `chef` is `requires-storyteller-choice` since TB-CHEF-02 (the pinned
  // per-pair registration), so a fully verified fixture cannot include it.
  const customRoles = [
    "washerwoman",
    "mayor",
    "undertaker",
    "monk",
    "slayer",
    "soldier",
    "ravenkeeper",
    "fortuneteller",
    "butler",
    "poisoner",
    "imp",
  ];

  const customJson = JSON.stringify([
    { id: "_meta", name: "Browser Script" },
    ...customRoles.map((id) => ({ id })),
  ]);

  const supportCounts = (scope: string) =>
    page
      .locator(`${scope} [data-support-level]`)
      .evaluateAll((nodes) =>
        Object.fromEntries(
          nodes.map((node) => [node.dataset.supportLevel, Number(node.dataset.supportCount)]),
        ),
      );

  await page.locator('[data-act="script"]').click();
  await page.waitForSelector(".script-modal");
  await page.locator("details[data-script-section='clipboard'] summary").click();
  await page.locator("[data-script-text]").fill(customJson);
  await page.locator('[data-act="script-text"]').click();
  await page.waitForSelector(".script-preview");
  assert.equal(
    await page.locator('.script-preview [data-script-support="verified"]').count(),
    1,
    "a fully verified custom script shows the verified level before apply",
  );
  assert.deepEqual(
    await supportCounts(".script-preview"),
    { verified: customRoles.length, "requires-storyteller-choice": 0, unsupported: 0 },
    "the import preview shows the count in each support level",
  );
  await page.locator('[data-act="apply-script"]').click();
  await page.waitForSelector(".script-modal", { state: "detached" });
  assert.match(await page.locator(".setup-brand small").innerText(), /browser script/i);
  assert.equal(
    await page.locator(".bag-role").count(),
    92,
    "custom mode exposes the full 92-role catalog",
  );

  const shownRoles = await page
    .locator(".bag-role")
    .evaluateAll((nodes) =>
      nodes.map((node) => (node instanceof HTMLElement ? node.dataset.role : undefined)),
    );

  assert.ok(
    customRoles.every((id) => shownRoles.includes(id)),
    "the imported pool is part of the manual picker",
  );

  const selectedRoles = await page
    .locator(".bag-role.is-on")
    .evaluateAll((nodes) =>
      nodes.map((node) => (node instanceof HTMLElement ? node.dataset.role : undefined)),
    );

  assert.ok(
    selectedRoles.every((id) => customRoles.includes(id ?? "")),
    "the auto-filled bag uses only the new script's roles",
  );

  // Manual edits preserve the custom script ID. The original file must still
  // restore its contents when it is applied a second time.
  await page.locator('[data-act="edit-pool"]').click();
  await page.locator('.bag-role[data-role="slayer"]').click();
  await page.locator('[data-act="edit-pool"]').click();
  assert.equal(
    await page.evaluate(async () =>
      (await window.PG_MODULES()).store.state.script.roles.includes("slayer"),
    ),
    false,
  );
  await page.locator('[data-act="script"]').click();
  await page.locator("[data-script-file]").setInputFiles({
    name: "browser-script.json",
    mimeType: "application/json",
    buffer: Buffer.from(customJson),
  });
  await page.waitForSelector(
    `.script-preview [data-support-level="verified"][data-support-count="${customRoles.length}"]`,
  );
  await page.locator('[data-act="apply-script"]').click();
  await page.waitForSelector(".script-modal", { state: "detached" });
  assert.deepEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.script.roles),
    customRoles,
  );

  // Switching back to the official script restores the full roster.
  await page.locator('[data-act="script"]').click();
  await page.waitForSelector(".script-modal");
  await page.locator('input[name="script-pick"][value="tb"]').check();
  await page.locator('[data-act="apply-script"]').click();
  await page.waitForSelector(".script-modal", { state: "detached" });
  assert.equal(
    await page.locator(".bag-role").count(),
    22,
    "Trouble Brewing roles return after the switch",
  );
  assert.equal(await page.locator('.bag-role[data-role="mayor"]').count(), 1);
  assert.equal(
    await page.locator('[data-script-support="requires-storyteller-choice"]').count(),
    1,
    "the Trouble Brewing script reports its Storyteller-choice role",
  );
  assert.deepEqual(
    await supportCounts("[data-script-support]"),
    { verified: 20, "requires-storyteller-choice": 2, unsupported: 0 },
    "the setup screen shows the Trouble Brewing counts",
  );

  // Bad Moon Rising is a real picker choice with its own 25-role pool and
  // script name; switching to it must replace the Trouble Brewing roster.
  await page.locator('[data-act="script"]').click();
  await page.waitForSelector(".script-modal");
  await page.locator('input[name="script-pick"][value="bmr"]').check();
  await page.locator('[data-act="apply-script"]').click();
  await page.waitForSelector(".script-modal", { state: "detached" });
  assert.match(await page.locator(".setup-brand small").innerText(), /bad moon rising/i);
  assert.equal(
    await page.locator(".bag-role").count(),
    25,
    "Bad Moon Rising exposes its full roster",
  );
  assert.equal(await page.locator('.bag-role[data-role="chambermaid"]').count(), 1);
  assert.equal(
    await page.locator('[data-script-support="unsupported"]').count(),
    0,
    "Bad Moon Rising has no unsupported character",
  );
  assert.deepEqual(
    await supportCounts("[data-script-support]"),
    { verified: 21, "requires-storyteller-choice": 4, unsupported: 0 },
    "Bad Moon Rising shows four Storyteller-choice roles and none unsupported",
  );
  assert.equal(
    await page.locator('.bag-role[data-role="mayor"]').count(),
    0,
    "Trouble Brewing roles are not in the Bad Moon Rising pool",
  );

  const bmrRoles = await page
    .locator(".bag-role")
    .evaluateAll((nodes) =>
      nodes.map((node) => (node instanceof HTMLElement ? node.dataset.role : undefined)),
    );

  assert.ok(
    bmrRoles.every((id) =>
      [
        "chambermaid",
        "courtier",
        "exorcist",
        "fool",
        "gambler",
        "gossip",
        "grandmother",
        "innkeeper",
        "minstrel",
        "pacifist",
        "professor",
        "sailor",
        "tealady",
        "goon",
        "lunatic",
        "moonchild",
        "tinker",
        "assassin",
        "devilsadvocate",
        "godfather",
        "mastermind",
        "po",
        "pukka",
        "shabaloth",
        "zombuul",
      ].includes(id ?? ""),
    ),
    "the Bad Moon Rising pool contains only Bad Moon Rising roles",
  );
  assert.equal(
    await page.locator(".bag-note.bmr-warning").count(),
    1,
    "the Bad Moon Rising host-mode warning is visible",
  );

  // Sects and Violets is the third selectable scenario with its own pool.
  await page.locator('[data-act="script"]').click();
  await page.waitForSelector(".script-modal");
  await page.locator('input[name="script-pick"][value="snv"]').check();
  await page.locator('[data-act="apply-script"]').click();
  await page.waitForSelector(".script-modal", { state: "detached" });
  assert.match(await page.locator(".setup-brand small").innerText(), /sects and violets/i);
  assert.equal(
    await page.locator(".bag-role").count(),
    25,
    "Sects and Violets exposes its full roster",
  );
  assert.equal(await page.locator('.bag-role[data-role="clockmaker"]').count(), 1);
  assert.equal(
    await page.locator('.bag-role[data-role="chambermaid"]').count(),
    0,
    "Bad Moon Rising roles are not in the Sects and Violets pool",
  );
  assert.equal(
    await page.locator(".bag-note.snv-warning").count(),
    1,
    "the Sects and Violets host-mode warning is visible",
  );

  await page.locator('[data-act="script"]').click();
  await page.waitForSelector(".script-modal");
  await page.locator('input[name="script-pick"][value="tb"]').check();
  await page.locator('[data-act="apply-script"]').click();
  await page.waitForSelector(".script-modal", { state: "detached" });
}

async function legacyBag() {
  // Issue #17: three suggested bags, preview/apply, manual editing, undo and
  // the mixed-edition block.
  await route("/bag");
  await page.waitForSelector(".setup");
  await page.locator('[data-tab="recommended"]').click();
  assert.equal(
    await page.locator(".bag-preset-card").count(),
    3,
    "three suggested bags at seven players",
  );
  await page.locator(".bag-preset-card [data-preview]").first().click();
  await page.waitForSelector(".bag-preview");
  assert.ok((await page.locator(".bag-preview .bag-token").count()) > 0);
  await page.locator('[data-act="close-preview"]').first().click();
  await page.locator(".bag-preset-card [data-apply]").first().click();
  await page.waitForSelector(".bag-status.is-ok");
  assert.equal(
    await page.locator('[data-act="deal"]').isDisabled(),
    false,
    "a valid preset enables the deal",
  );
  await page.locator('[data-tab="manual"]').click();
  assert.equal(
    await page.locator(".bag-selected .bag-token").count(),
    7,
    "the applied bag is editable in the manual picker",
  );

  await page.locator('[data-count="1"]').click();
  assert.equal(
    await page.locator(".bag-selected .bag-token").count(),
    7,
    "growing the count keeps the chosen roles",
  );
  await page.locator('[data-count="-1"]').click();

  assert.equal(await page.locator("[data-search]").count(), 0, "the manual picker has no search");
  assert.equal(await page.locator("[data-edition]").count(), 0, "no edition filter");
  assert.equal(await page.locator("[data-team-filter]").count(), 0, "no team filter");
  assert.equal(await page.locator("[data-team-group]").count(), 4, "roles are grouped by team");
  assert.equal(await page.locator(".bag-role").count(), 22, "all script roles remain visible");
  await page.locator('.bag-role[data-role="mayor"]').click();
  assert.equal(
    await page.locator(".bag-selected .bag-token").count(),
    8,
    "manual selection adds a token",
  );
  await page.locator('[data-act="undo"]').click();
  assert.equal(
    await page.locator(".bag-selected .bag-token").count(),
    7,
    "undo restores the previous bag",
  );

  // Library: save the current bag, clear it, load it back.
  await page.locator('[data-act="library"]').click();
  await page.waitForSelector("[data-library-name]");
  await page.locator("[data-library-name]").fill("Browser bag");
  await page.locator('[data-act="save-bag"]').click();
  await page.waitForFunction(
    () => document.querySelector<HTMLInputElement>("[data-library-name]")?.value === "",
  );
  await page.waitForSelector("[data-load-bag]");
  await page.locator('[data-act="close-library"]').last().click();
  await page.locator('[data-tab="manual"]').click();
  await page.locator('[data-act="clear"]').click();
  assert.equal(await page.locator(".bag-selected .bag-token").count(), 0, "clear empties the bag");
  assert.equal(
    await page.locator('[data-act="deal"]').isDisabled(),
    true,
    "an empty bag cannot be dealt",
  );
  await page.locator('[data-act="library"]').click();
  await page.locator("[data-load-bag]").first().click();
  await page.waitForFunction(
    () => document.querySelectorAll(".bag-selected .bag-token").length === 7,
  );

  // A custom draft survives a reload, and a mixed pool becomes playable in
  // explicit manual-only mode.
  await page.locator('[data-scenario="custom"]').click();
  await page.waitForSelector(".bag-pool-hint");
  await page.reload();
  await page.waitForSelector(".setup");
  assert.equal(
    await page.locator(".setup-banner.is-error").count(),
    0,
    "a short custom draft is not treated as corrupt",
  );
  assert.match(await page.locator(".setup-brand small").innerText(), /custom|свой сценарий/i);
  await page.locator('[data-act="edit-pool"]').click();
  await page.waitForSelector(".bag-pool-hint");

  for (const id of ["chef", "empath", "monk", "poisoner", "imp", "chambermaid"]) {
    await page.locator(`.bag-role[data-role="${id}"]`).click();
  }

  assert.equal(
    await page.locator('[data-mixed-mode="automatic"]').count(),
    1,
    "a certified mixed pool enters automatic mode",
  );
  assert.equal(await page.locator(".setup-banner.is-warning").count(), 0);
  assert.equal(await page.locator("[data-manual-only]").isChecked(), false);

  // Undo restores the pool, not only the bag selection.
  await page.locator('.bag-role[data-role="mayor"]').click();
  await page.locator('[data-act="undo"]').click();
  assert.equal(
    await page.evaluate(async () => {
      const { state } = (await window.PG_MODULES()).store;

      return state.script.roles.includes("mayor");
    }),
    false,
    "undo restores the custom pool",
  );

  await page.locator('[data-act="edit-pool"]').click();
  await page.locator('[data-count="-1"]').click();
  await page.locator('[data-count="-1"]').click();

  for (const id of ["chef", "empath", "chambermaid", "poisoner", "imp"]) {
    await page.locator(`.bag-role[data-role="${id}"]`).click();
  }

  await page.waitForSelector(".bag-status.is-ok");
  assert.equal(
    await page.locator('[data-act="deal"]').isDisabled(),
    false,
    "a legal mixed bag can be dealt in manual-only mode",
  );

  // The bag picker localizes in all three languages and never overflows.
  for (const [lang, manual] of [
    ["az", "Əl ilə"],
    ["ru", "Вручную"],
    ["en", "Manual"],
  ]) {
    await page.evaluate((code) => localStorage.setItem("pg.lang", code), lang);
    await page.reload();
    await page.waitForSelector(".setup");
    await page.locator('[data-tab="manual"]').click();
    const folded = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
    assert.equal(
      folded((await page.locator('[data-tab="manual"]').innerText()).trim()),
      folded(manual),
      `the manual tab is localized in ${lang}`,
    );
    assert.ok((await page.locator(".bag-role b").count()) > 20, `role names render in ${lang}`);
    await overflow();
  }

  assert.equal(
    await page.locator(".bag-selected .bag-token").count(),
    5,
    "the mixed bag survives reload",
  );
  assert.equal(
    await page.locator('[data-act="deal"]').isDisabled(),
    false,
    "the saved mixed bag is ready to deal",
  );
  assert.equal(
    await page.locator("[data-manual-only]").isChecked(),
    false,
    "automatic mixed mode survives reload",
  );
  await page.locator('[data-act="deal"]').click();
  await page.waitForFunction(() => document.body.dataset.route === "player");
  assert.equal(
    (await page.locator(".player-view").count()) > 0,
    true,
    "the saved mixed bag starts the deal",
  );
  await settled();
}

async function legacyManualPlay() {
  // Mixed-edition manual gameplay: deal, empty automatic night, day and a
  // host-declared winner.
  const mixedSeeded = await page.evaluate(async () => {
    const model = (await window.PG_MODULES()).model;
    const engine = (await window.PG_MODULES()).engine;
    const store = (await window.PG_MODULES()).store;
    const game = model.createGame(5);
    game.script = {
      id: "custom-mixed",
      name: "Mixed manual",
      edition: "custom",
      source: "manual",
      roles: ["fortuneteller", "chambermaid", "monk", "poisoner", "imp"],
      manualOnly: true,
    };
    game.scriptId = game.script.id;
    game.setup.count = 5;
    game.setup.roles = ["fortuneteller", "chambermaid", "monk", "poisoner", "imp"];
    game.setup.bluffs = [];
    const assignment = { 1: "fortuneteller", 2: "chambermaid", 3: "monk", 4: "poisoner", 5: "imp" };
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.phase = "seat";
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(mixedSeeded.ok, true, JSON.stringify(mixedSeeded));
  await route("/table");
  assert.equal(await page.locator(".manual-warning").count(), 1, "manual warning on the deal card");
  await page.locator('[data-act="start-night"]').click();
  await page.waitForSelector('[data-table-dock][data-phase="night"]');
  assert.equal(
    await page.locator(".manual-warning").count(),
    1,
    "manual warning on the night card",
  );
  await page.locator('[data-act="end-night"]').click();
  await page.waitForSelector('[data-table-dock][data-phase="day"]');
  // The table menu owns the day timer and the notes; both go through the store.
  await openTableMenu();
  await page.locator('[data-act="timer-start"]').click();
  await page.waitForFunction(
    () => (document.querySelector('[data-panel="day-result"] b')?.textContent || "—") !== "—",
    undefined,
    { timeout: 3000 },
  );
  const countdown = await page.locator('[data-panel="day-result"] [data-countdown]').innerText();
  await page.waitForFunction(
    (initial) =>
      document.querySelector('[data-panel="day-result"] [data-countdown]')?.textContent !== initial,
    countdown,
    { timeout: 3000 },
  );
  await page.locator('[data-act="timer-stop"]').click();
  assert.equal(await page.locator('[data-panel="day-result"] [data-countdown]').innerText(), "—");
  await page.locator("[data-notes]").fill("Browser verification");
  await page.waitForFunction(async () => {
    const { store } = await window.PG_MODULES();

    return store.state.notes === "Browser verification";
  });
  await runCase("notes-4000");
  await page.locator('[data-act="close"]:visible').first().click();
  await openDayHelp();
  assert.equal(
    await page.locator("[data-winner-team]").count(),
    1,
    "the host can declare a winner",
  );
  await page.locator("[data-winner-team]").selectOption("evil");
  await page.locator('[data-act="declare-winner"]').click();
  await page.waitForSelector('[data-table-dock][data-phase="over"]');
  assert.match(await page.locator('[data-step="over"] h1').innerText(), /Evil|Зло/);
  await escapeAndReturnToHost();

  // Editing a dealt custom pool requires confirmation; cancelling must leave
  // the saved game byte-for-byte intact.
  const customDealt = await page.evaluate(async () => {
    const model = (await window.PG_MODULES()).model;
    const engine = (await window.PG_MODULES()).engine;
    const store = (await window.PG_MODULES()).store;
    const { ALL_ROLES } = (await window.PG_MODULES()).rules;
    const game = model.createGame(7);
    game.script = {
      id: "custom-tb",
      name: "Custom TB",
      edition: "custom",
      source: "manual",
      roles: ALL_ROLES.slice(),
    };
    game.scriptId = game.script.id;
    game.setup.count = 7;
    game.setup.roles = [
      "chef",
      "empath",
      "fortuneteller",
      "undertaker",
      "washerwoman",
      "poisoner",
      "imp",
    ];
    game.setup.bluffs = ["librarian", "investigator", "monk"];

    const assignment = {
      1: "chef",
      2: "empath",
      3: "fortuneteller",
      4: "undertaker",
      5: "washerwoman",
      6: "poisoner",
      7: "imp",
    };

    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.order.forEach((id) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    game.phase = "deal";
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));

    return { ok: true };
  });

  assert.equal(customDealt.ok, true, JSON.stringify(customDealt));
  await route("/bag");
  await page.waitForSelector(".setup");
  await page.locator('[data-tab="manual"]').click();
  await page.locator('[data-act="edit-pool"]').click();

  const savedBefore = await page.evaluate(async () => {
    const { KEY } = (await window.PG_MODULES()).store;

    return localStorage.getItem(KEY);
  });

  let cancelled = false;
  page.once("dialog", (dialog) => {
    cancelled = true;
    dialog.dismiss();
  });
  await page.locator('.bag-role[data-role="mayor"]').click();
  await settled();

  const savedAfter = await page.evaluate(async () => {
    const { KEY } = (await window.PG_MODULES()).store;

    return localStorage.getItem(KEY);
  });

  assert.equal(cancelled, true, "editing a dealt pool asks for confirmation");
  assert.equal(savedAfter, savedBefore, "cancelling leaves the saved game byte-for-byte intact");

  await seed(7);
  await route("/table");
}

async function legacyRoleSteps() {
  // Regression (issue #1): the Poisoner's step must never ask for a Mayor
  // redirection. Selecting the Mayor as a poison target shows no redirect
  // control and leaves "Complete step" enabled.
  await seedMayorNight2();
  await route("/table");
  assert.equal(await stepRole(), "poisoner", "Mayor scenario should start on the Poisoner");
  // Issue #45: an unanswered mandatory target blocks the step and explains why.
  // Issue #311: the action cannot open a sheet that cannot confirm, so the
  // dock itself states the blockage and keeps one quiet line instead of a
  // duplicate rejection preview.
  assert.equal(
    await page.locator('[data-act="complete"]').isDisabled(),
    true,
    "the Poisoner step is blocked until a target is chosen",
  );
  assert.equal(
    await page.locator('[data-act="step-confirm"]').count(),
    0,
    "a blocked step opens no sheet",
  );
  assert.equal(
    await page.locator('[data-blocker-reason="targets"]').count(),
    1,
    "the dock names the missing target",
  );
  assert.equal(
    await page.locator("[data-preview]").count(),
    0,
    "an incomplete target selection shows no duplicate preview",
  );
  assert.equal(
    await page.locator("[data-dock-quiet]").count(),
    0,
    "the blocker line replaces the quiet line",
  );
  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  assert.equal(
    await page.locator('[data-blocker-reason="targets"]').count(),
    0,
    "choosing a target clears the blocking reason",
  );
  assert.match(
    await page.locator('[data-consequence="target"]').innerText(),
    /Player 1/,
    "the preview names the chosen target",
  );
  assert.equal(
    await page.locator('[data-consequence="applied"]').count(),
    1,
    "the Poisoner's poison is an applied state, not a death",
  );
  assert.equal(
    await page.locator('[data-consequence="scheduled"]').count(),
    0,
    "an expiry-only poison is not a scheduled death",
  );
  // Correcting a wrong draft clears it locally; the trigger is not applied.
  await page.locator('[data-act="reset-step"]').click();
  await settled();
  assert.equal(
    await page.locator('[data-blocker-reason="targets"]').count(),
    1,
    "clearing the step input restores the blocking reason",
  );
  assert.equal(
    await page.locator('[data-consequence="target"]').count(),
    0,
    "the cleared draft no longer previews a target",
  );
  // Desktop smoke inside the table scenario, not the PWA update flow.
  await page.setViewportSize({ width: 1440, height: 900 });
  await overflow();
  assert.equal(
    await page.locator('[data-act="complete"]').isDisabled(),
    true,
    "the desktop step stays blocked without a target",
  );
  assert.equal(
    await page.locator('[data-act="step-confirm"]').count(),
    0,
    "the desktop blocked step opens no sheet",
  );
  await page.screenshot({
    path: join(screenshots, "storyteller-step-preview-desktop.png"),
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  await page.screenshot({
    path: join(screenshots, "storyteller-step-preview-phone.png"),
    fullPage: true,
  });
  await page.locator('[data-act="complete"]').click();
  assert.equal(
    await page.locator("select[data-redirect]").count(),
    0,
    "the Poisoner's step must not offer a Mayor redirection",
  );
  assert.equal(
    await page.locator('[data-act="step-confirm"]').isEnabled(),
    true,
    "the step confirm stays enabled when the Mayor is only poisoned",
  );
  await page.screenshot({
    path: join(screenshots, "mayor-poison-poisoner-step.png"),
    fullPage: true,
  });
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  // The poisoned Mayor loses the ability, so the Imp's step also asks nothing.
  assert.equal(await stepRole(), "imp");
  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  assert.equal(
    await page.locator("select[data-redirect]").count(),
    0,
    "a poisoned Mayor attacked by the Imp must not offer a redirection",
  );
  await page.locator('[data-act="step-confirm"]').click();
  await settled();

  const mayorDead = await page.evaluate(
    async () => (await window.PG_MODULES()).store.state.players["1"].alive,
  );

  assert.equal(mayorDead, false, "the poisoned Mayor dies to the Demon");

  // A stored redirection belongs to one victim: changing the Demon's target
  // must clear it instead of silently reusing the old replacement.
  await seedMayorNight2();
  await route("/table");
  await page.locator('[data-target][data-id="2"]').click();
  await settled();
  await completeStep();
  await settled();
  assert.equal(await stepRole(), "imp");
  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  assert.equal(
    await page.locator("select[data-redirect]").count(),
    1,
    "a healthy Mayor still offers a redirection",
  );
  await page.locator("select[data-redirect]").selectOption("2");
  await settled();
  await escapeAndReturnToHost();
  await page.locator('[data-target][data-id="3"]').click();
  await settled();
  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  assert.equal(
    await page.locator("select[data-redirect]").inputValue(),
    "",
    "retargeting the Imp must reset the stored Mayor redirection to unanswered",
  );
  assert.equal(
    await page.locator('[data-act="step-confirm"]').isDisabled(),
    true,
    "the reset redirection blocks the step until the host answers again",
  );
  await escapeAndReturnToHost();

  // A dead or protected player can be named as the Mayor's replacement, but
  // the attack then kills nobody and the Mayor survives.
  await seedMayorRedirectTargets();
  await route("/table");
  assert.equal(await stepRole(), "imp");
  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  const redirectSelect = page.locator("select[data-redirect]");
  assert.equal(await redirectSelect.count(), 1, "a healthy Mayor offers a redirection");

  const redirectOptions = await redirectSelect.locator("option").evaluateAll((nodes) =>
    nodes.map((node) => ({
      value: node instanceof HTMLOptionElement ? node.value : "",
      text: node.textContent?.trim() ?? "",
    })),
  );

  assert.ok(
    redirectOptions.some(
      (option) => option.value === "2" && /already dead|уже мёртв|artıq ölü/.test(option.text),
    ),
    "a dead player is offered as a replacement and labelled as no death: " +
      JSON.stringify(redirectOptions),
  );
  assert.ok(
    redirectOptions.some(
      (option) => option.value === "3" && /protected|под защитой|qorunur/.test(option.text),
    ),
    "a Monk-protected player is offered and labelled as no death",
  );
  await redirectSelect.selectOption("2");
  await settled();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();

  let mayorState: { mayorAlive: boolean; nightDeaths: number; protectedAlive?: boolean } =
    await page.evaluate(async () => {
      const { state } = (await window.PG_MODULES()).store;

      return {
        mayorAlive: state.players["1"].alive,
        nightDeaths: state.deaths.filter((death) => death.phase === "night" && death.number === 2)
          .length,
      };
    });

  assert.equal(mayorState.mayorAlive, true, "the Mayor survives a redirect to a dead player");
  assert.equal(mayorState.nightDeaths, 0, "a dead replacement produces no extra death");

  await seedMayorRedirectTargets();
  await route("/table");
  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  await page.locator("select[data-redirect]").selectOption("3");
  await settled();
  await page.locator('[data-act="step-confirm"]').click();
  await settled();
  mayorState = await page.evaluate(async () => {
    const { state } = (await window.PG_MODULES()).store;

    return {
      mayorAlive: state.players["1"].alive,
      protectedAlive: state.players["3"].alive,
      nightDeaths: state.deaths.filter((death) => death.phase === "night" && death.number === 2)
        .length,
    };
  });
  assert.equal(mayorState.mayorAlive, true, "the Mayor survives a redirect to a protected player");
  assert.equal(mayorState.protectedAlive, true, "the Monk-protected replacement survives");
  assert.equal(mayorState.nightDeaths, 0, "a protected replacement produces no extra death");

  // The Sailor's drunk picker reads the same draft as the target list.
  await page.evaluate(async () => {
    const { model, engine, store, rules } = await window.PG_MODULES();

    const assignment = {
      1: "sailor",
      2: "innkeeper",
      3: "courtier",
      4: "tinker",
      5: "assassin",
      6: "shabaloth",
    };

    const game = model.createGame(6);
    game.scriptId = "bmr";
    // The script catalog is not exposed to the harness; the edition flag is
    // what routes the night into the Bad Moon Rising queue.
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };
    game.setup.count = 6;
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = [];
    Object.entries(assignment).forEach(([id]) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
    });
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) throw new Error(JSON.stringify(dealt));
    engine.autoSecrets(game);
    game.phase = "seat";
    const start = engine.startNight(game);

    if (!start.ok) throw new Error(JSON.stringify(start));

    while (engine.currentStep(game)!.roleId !== "sailor") {
      window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
    }

    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await route("/table");
  assert.equal(await stepRole(), "sailor");
  await page.locator('[data-target][data-id="2"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  assert.equal(
    await page.locator("select[data-bmr-drunk]").count(),
    1,
    "the Sailor can name the drunk target",
  );
  assert.ok(
    (await page.locator("select[data-bmr-drunk] option").allTextContents()).some((text) =>
      /Player 2/.test(text),
    ),
    "the selected target is offered as the drunk pick",
  );
  await escapeAndReturnToHost();

  const seedBmrStep = async (roles: string[], target: string) => {
    const seeded = await page.evaluate(
      async ({ roles, target }) => {
        const { model, engine, store, rules } = await window.PG_MODULES();
        const game = model.createGame(roles.length);
        game.scriptId = "bmr";
        game.script = {
          ...game.script,
          id: "bmr",
          name: "Bad Moon Rising",
          edition: "bmr",
          roles: [...rules.BMR_ALL],
        };
        game.setup.count = roles.length;
        game.setup.roles = [...roles];
        game.setup.bluffs = [];
        game.order.forEach((id) => {
          game.players[id].name = "Player " + id;
          game.players[id].claimed = true;
        });
        const assignment = Object.fromEntries(game.order.map((id, index) => [id, roles[index]]));
        const dealt = engine.dealGame(game, { assignment });

        if (!dealt.ok) return dealt;
        engine.autoSecrets(game);
        game.phase = "seat";
        let start = engine.startNight(game);

        if (!start.ok) return start;

        for (let night = 1; night <= 2; night += 1) {
          if (game.night.queue.some((step) => step.roleId === target)) break;

          while (engine.currentStep(game)) {
            window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
          }

          if (!engine.endNight(game).ok || !engine.endDay(game).ok) break;
          start = engine.startNight(game);

          if (!start.ok) return start;
        }

        while (engine.currentStep(game)!.roleId !== target) {
          window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
        }

        store.replaceState(game);
        dispatchEvent(new PopStateEvent("popstate"));

        return { ok: true };
      },
      { roles, target },
    );

    assert.equal(seeded.ok, true, JSON.stringify(seeded));
    await settled();
  };

  await seedBmrStep(["sailor", "innkeeper", "gambler", "goon", "assassin", "shabaloth"], "gambler");
  await route("/table");
  await page.locator('[data-target][data-id="2"]').click();
  await page.locator('[data-act="complete"]').click();
  assert.equal(
    await page.locator('[data-bmr-decision="role"]').count(),
    1,
    "the Gambler guess has its own section",
  );
  assert.equal(
    await page.locator('[data-bmr-decision="marking"]').count(),
    0,
    "the engine resolves the Gambler's death, so the host records no death",
  );
  assert.equal(
    await page.locator('[data-bmr-decision="role"] [data-bmr-role]').count(),
    1,
    "the guess is inside the role decision",
  );
  await escapeAndReturnToHost();

  await seedBmrStep(["sailor", "gambler", "courtier", "tinker", "assassin", "shabaloth"], "tinker");
  await route("/table");
  await page.locator('[data-act="complete"]').click();
  assert.equal(
    await page.locator('[data-bmr-decision="tinker"]').count(),
    1,
    "the Tinker has an explicit decision",
  );
  assert.equal(await page.locator('[data-tinker-decision="die"]').count(), 1);
  assert.equal(await page.locator('[data-tinker-decision="live"]').count(), 1);
  assert.equal(await page.locator("[data-bmr-death]").count(), 0);
  assert.equal(
    await page.locator('[role="dialog"] .bmr-warning').count(),
    0,
    "the step sheet does not repeat the tracking warning",
  );
  await escapeAndReturnToHost();

  await page.evaluate(async () => {
    const { model, store, rules } = await window.PG_MODULES();
    const roles = ["sailor", "gambler", "tinker", "courtier", "assassin", "shabaloth"];
    const game = model.createGame(6);
    game.scriptId = "bmr";
    game.script = {
      ...game.script,
      id: "bmr",
      name: "Bad Moon Rising",
      edition: "bmr",
      roles: [...rules.BMR_ALL],
    };
    game.setup.count = 6;
    game.setup.roles = [...roles];
    game.setup.bluffs = [];
    game.order.forEach((id, index) => {
      game.players[id].name = "Player " + id;
      game.players[id].claimed = true;
      game.players[id].roleId = roles[index];
    });
    game.phase = "setup";
    store.replaceState(game);
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await route("/table");
  assert.equal(
    await page.locator(".bmr-warning").count(),
    1,
    "the deal screen shows the tracking warning once",
  );

  // The Fortune Teller may pick themself as one of the two targets.
  await seedFortuneTellerNight();
  await route("/table");
  assert.equal(await stepRole(), "fortuneteller");
  const selfButton = page.locator('[data-target][data-id="1"]');
  assert.equal(await selfButton.isDisabled(), false, "the Fortune Teller can select themself");
  await selfButton.click();
  await page.locator('[data-target][data-id="2"]').click();
  await settled();
  assert.equal(
    await page.locator('[data-act="complete"]').isEnabled(),
    true,
    "self plus another player is a complete Fortune Teller choice",
  );
  await completeStep();
  await settled();

  const fortuneGiven = await page.evaluate(async () => {
    const { state } = (await window.PG_MODULES()).store;
    const step = state.night.queue.find((candidate) => candidate.roleId === "fortuneteller");

    return { targets: step!.targetIds, given: step!.given && step!.given.value };
  });

  assert.deepEqual(fortuneGiven.targets, ["1", "2"], "self-selection is recorded as a target");
  assert.equal(fortuneGiven.given, false, "no Demon and no red herring in the pair");

  // The Lunatic sees the same Demon as the real Demon on the deal card and the
  // same card layout in the night; the real Demon's player never reaches it.
  await seedLunaticNight();

  const poName = await page.evaluate(
    () => (window.PG?.roles ?? []).find((role) => role.id === "po")?.name || "",
  );

  assert.ok(poName, "the role catalog exposes the Po name");
  await route("/player");
  await page.locator('[data-seat="0"]').click();
  assert.equal(
    (await page.locator(".player-role-name").textContent()) ?? "",
    poName,
    "the Lunatic's deal card shows the same Demon as the real Demon",
  );
  await route("/table");
  // The host points at any player as the Minion tip: pick the Townsfolk at
  // seat 3, not the real Minion at seat 7.
  await page.locator('[data-target][data-id="3"]').click();
  await settled();
  await page.locator('[data-act="complete"]').click();
  await page.locator('[data-act="show-info"]').click();
  await page.waitForSelector("[data-lunatic-card]");
  assert.equal(
    (await page.locator("[data-lunatic-mask]").textContent()) ?? "",
    "Player 1 · " + poName,
    "the Lunatic card shows their own seat as the Demon they believe they are",
  );

  const minionRows = await page
    .locator("[data-lunatic-card] [data-info-minions] li")
    .evaluateAll((nodes) =>
      nodes.map((node) => [
        node.querySelector("span")?.textContent?.trim(),
        node.querySelector("b")?.textContent?.trim(),
      ]),
    );

  assert.deepEqual(
    minionRows,
    [["3", "Player 3"]],
    "the Lunatic card lists the Storyteller's picks, not the real Minions",
  );
  const lunaticCard = await page.locator("[data-lunatic-card]").innerText();
  assert.ok(!lunaticCard.includes("Player 7"), "the real Minion does not reach the Lunatic card");
  assert.ok(
    !lunaticCard.includes("Player 8"),
    "the real Demon's player does not reach the Lunatic card",
  );
  assert.equal(
    await page.locator("[data-lunatic-card] [data-info-bluffs] > *").count(),
    3,
    "the Lunatic card lists the three bluffs",
  );

  const privateBluffs = await page.evaluate(async () => {
    const { state } = (await window.PG_MODULES()).store;
    const nameOf = (id: string) => window.PG?.roles?.find((role) => role.id === id)?.name ?? id;

    return {
      lunatic: state.setup.lunaticBluffs!.map(nameOf),
      demon: state.setup.bluffs.map(nameOf),
    };
  });

  const shownBluffs = await page
    .locator("[data-lunatic-card] [data-info-bluffs] > *")
    .allTextContents();

  assert.deepEqual(
    shownBluffs.map((name) => name.trim()),
    privateBluffs.lunatic,
    "the Lunatic card shows its independently selected in-play bluffs",
  );

  for (const name of privateBluffs.demon)
    assert.ok(
      !shownBluffs.includes(name),
      "the real Demon's distinct bluff list stays out of the Lunatic card",
    );
  await escapeAndReturnToHost();
  await escapeAndReturnToHost();

  // The /secrets picker must offer the Fortune Teller as their own red herring.
  await seedFortuneTellerNight();
  await route("/secrets");

  const herringOptions = await page.locator("select[data-herring] option").evaluateAll((nodes) =>
    nodes.map((node) => ({
      value: node instanceof HTMLOptionElement ? node.value : "",
      text: node.textContent?.trim() ?? "",
    })),
  );

  assert.ok(
    herringOptions.some((option) => option.value === "1" && /Fortune Teller/.test(option.text)),
    "the Fortune Teller can be their own red herring: " + JSON.stringify(herringOptions),
  );
  await page.locator("select[data-herring]").selectOption("1");
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.herringId),
    "1",
    "choosing the red herring writes the command",
  );

  // Issue #45: the Imp's blocked attack on a healthy Soldier previews a
  // prevented death, not a death.
  await seedSoldierNight();
  await route("/table");
  assert.equal(await stepRole(), "imp");
  await page.locator('[data-target][data-id="1"]').click();
  await settled();
  assert.ok(
    (await page.locator('[data-consequence="prevented"]').innerText()).trim().length > 0,
    "the blocked Soldier attack is a prevented death",
  );
  assert.equal(
    await page.locator('[data-consequence="death"]').count(),
    0,
    "a prevented death is never shown as a death",
  );

  // Issue #104: a dead seat is not selectable on the Snake Charmer step, while
  // a living seat remains selectable; the engine keeps rejecting a dead target.
  await seedSnakeCharmerNight();
  await route("/table");
  assert.equal(await stepRole(), "snakecharmer");
  assert.equal(
    await page.locator('[data-target][data-id="1"]').isDisabled(),
    true,
    "the dead seat is disabled on the Snake Charmer step",
  );
  assert.equal(
    await page.locator('[data-target][data-id="2"]').isDisabled(),
    false,
    "a living seat stays selectable on the Snake Charmer step",
  );

  // Restore the seven-player game the rest of the script expects.
  await seed(7);
  await route("/table");
}

// #891: a banner behind the modal can have text but is hidden from the host.
async function importDialogRejection() {
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/table");
  await seed(8);
  const valid = await page.evaluate(async () => (await window.PG_MODULES()).store.exportGame());
  const save = JSON.parse(valid);
  const base = { ...save.game };
  delete base.journal;
  save.game.journal = {
    base,
    entries: [{ id: "broken-891", type: "completeStep", payload: { key: "missing-step" } }],
  };
  const invalid = JSON.stringify(save);
  const dialog = page.getByRole("dialog");
  const field = dialog.locator("[data-import-text]");
  const alert = dialog.locator('[role="alert"]');

  const open = async () => {
    await openTableMenu();
    await page.locator('[data-act="import"]:visible').click();
    await field.waitFor();
    assert.equal(await alert.count(), 0, "no stale import error on open");
  };

  const apply = async (text: string) => {
    await field.fill(text);
    page.once("dialog", (confirmation) => confirmation.accept());
    await dialog.locator('[data-act="apply-import"]').click();
    await settled();
  };

  const snapshot = () =>
    page.evaluate(async () => ({
      game: JSON.stringify((await window.PG_MODULES()).store.state),
      stored: localStorage.getItem("pg.game.v4"),
    }));

  for (const [lang, reason] of [
    ["ru", "Шаг не найден."],
    ["en", "Step not found."],
    ["az", "Addım tapılmadı."],
  ] as const) {
    await page.evaluate((code) => localStorage.setItem("pg.lang", code), lang);
    await page.reload();
    await route("/table");
    await seed(7);
    const before = await snapshot();
    assert.ok(before.stored, "the seven-seat table is persisted");
    await open();
    await apply(invalid);
    assert.equal(await alert.count(), 1, "the active import dialog contains the alert");
    assert.equal(await alert.isVisible(), true);
    assert.equal(await alert.evaluate((node) => !!node.closest('[aria-hidden="true"]')), false);
    const text = await alert.innerText();
    assert.ok(text.includes("broken-891") && text.includes(reason), lang + ": " + text);
    assert.equal(await field.inputValue(), invalid, "the rejected text can still be corrected");
    assert.deepEqual(await snapshot(), before, "the running game and stored bytes are unchanged");
    await escapeAndReturnToHost();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await page.locator("[data-rejection]").count(), 0, "no error behind the dialog");
    await open();
    await apply(invalid);
    assert.equal(await alert.count(), 1);
    await apply(valid);
    await dialog.waitFor({ state: "hidden" });
    assert.equal(
      await page.evaluate(async () => (await window.PG_MODULES()).store.state.order.length),
      8,
    );
    await open();
    await dialog.locator('[data-act="close"]').first().click();
    await dialog.waitFor({ state: "hidden" });
  }
}

async function legacyConsoleDialogs() {
  // Issue #45: a malformed import still shows a dismissible reason.
  await openTableMenu();
  await page.locator('[data-act="import"]:visible').click();
  await page.waitForSelector("[data-import-text]");
  await page.locator("[data-import-text]").fill("not a game");
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator('[data-act="apply-import"]').click();
  await page.waitForSelector("[data-rejection]");
  assert.ok(
    (await page.locator("[data-rejection]").innerText()).trim().length > 0,
    "the rejected import shows a reason",
  );
  await page.locator('[data-act="dismiss-rejection"]').click();
  assert.equal(await page.locator("[data-rejection]").count(), 0, "the reason is dismissible");
  await page.locator('[data-act="close"]').first().click();

  // Regression: a stale table Escape listener must never act on another route.
  await route("/player");
  await escapeAndReturnToHost();
  assert.equal(await page.locator(".player-view").count(), 1);
  assert.equal(await page.locator(".host").count(), 0);
  assert.equal(
    await page.evaluate(() => location.pathname),
    "/pocket/player",
    "Escape on the handoff stays on the handoff",
  );
  // Issue #150: the console opens directly after a private route. No hide
  // control, no cover and no reveal step exist any more.
  await route("/table");
  assert.equal(await page.locator(".host").count(), 1, "the console opens directly");
  assert.equal(await page.locator('[data-act="hide"]').count(), 0, "no hide control");
  assert.equal(await page.locator('[data-act="reveal"]').count(), 0, "no reveal control");
  assert.equal(await page.locator('[aria-modal="true"]').count(), 0, "no overlay on mount");
  // Exercise extracted correction and export dialogs with real DOM interaction.
  await page.locator('[data-seat-open="1"]').click();
  await page.locator('[data-correct="kind"]').selectOption("role");
  await page.locator('[data-correct="role-value"]').selectOption("chef");
  await page.locator('[data-correct="reason"]').fill("Browser verification");
  await page.locator('[data-act="apply-correction"]').click();
  assert.equal(await page.locator('[aria-modal="true"]').count(), 0);
  await openTableMenu();
  await page.locator('[data-act="export"]:visible').first().click();
  assert.match(await page.locator("textarea[readonly]").inputValue(), /pocket-grimoire/);
  await page.evaluate(() => {
    const previous = Object.getOwnPropertyDescriptor(navigator, "clipboard");

    try {
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: undefined });
      document.querySelector<HTMLButtonElement>('[data-act="copy"]')!.click();
    } finally {
      if (previous) Object.defineProperty(navigator, "clipboard", previous);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });
  await page.waitForFunction(() => {
    const field = document.querySelector<HTMLTextAreaElement>("textarea[readonly]");

    return (
      field !== null &&
      field.value.length > 0 &&
      field === document.activeElement &&
      field.selectionStart === 0 &&
      field.selectionEnd === field.value.length
    );
  });
  const exportDownload = page.waitForEvent("download");
  await page.locator('[data-act="download"]').click();
  assert.match(
    (await exportDownload).suggestedFilename(),
    /^grimoria-tb\.json$/,
    "game export file name",
  );
  await page.locator('[data-act="close"]').click();
  await finishNight();
  await page.locator('[data-act="day-help"]').click();
  assert.equal(await page.locator("[data-virgin-form]").count(), 1);
  assert.equal(
    await page.locator('[data-act="end-day"]').isEnabled(),
    true,
    "the day transition button stays enabled",
  );
  assert.equal(
    await page.locator("[data-dock-quiet]").count(),
    1,
    "the day dock states the quiet state in one line",
  );
  await page.locator("[data-virgin-form] select").selectOption("1");
  await page.locator("[data-virgin-form] button").click();
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.day.execution?.cause),
    "virgin",
  );
  await page.reload();
  await page.waitForSelector(".host");
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.players["1"].name),
    "Alice",
  );

  // A bluff token opens the role card, and notes follow the store when another
  // game replaces this one.
  await openTableMenu();
  await page.locator(".host-bluffs [data-role-card]").first().click();
  assert.equal(
    await page.locator('[aria-modal="true"]').count(),
    1,
    "a bluff token opens the role card",
  );
  await page.locator('[data-act="close"]').click();
  await openTableMenu();
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const next = structuredClone(store.state);
    next.notes = "External note";
    store.replaceState(next);
  });
  await page.waitForFunction(
    () => {
      const notes = document.querySelector("[data-notes]");

      return notes instanceof HTMLTextAreaElement && notes.value === "External note";
    },
    undefined,
    { timeout: 3000 },
  );
  await page.locator('[data-act="close"]:visible').first().click();

  // The review owns no rule of its own; a Mutant madness needs no character
  // source, so the existing game stays untouched.
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const next = structuredClone(store.state);
    next.effects.push({
      id: "browser-madness-review",
      kind: "madness",
      madness: "mutant",
      roleId: "clockmaker",
      sourceId: "6",
      targetId: "2",
      start: { phase: "night", number: 1 },
      expires: { phase: "night", number: 2 },
      active: true,
    });
    store.replaceState(next);
  });
  await openDayHelp();
  await page.waitForSelector('[data-madness-review] [data-madness-status="pending"]');
  assert.match(
    (await page.locator("[data-preview-reason]").textContent()) ?? "",
    /Review every active madness effect/,
    "the engine preview blocks a day with an unreviewed madness effect",
  );
  await page.locator('[data-madness-reason="2"]').fill("Player stayed convincingly mad.");
  await page.locator('[data-madness-action="none"]').click();
  await page.waitForSelector('[data-madness-review] [data-madness-status="reviewed"]');
  assert.equal(
    await page.evaluate(async () => {
      const { store } = await window.PG_MODULES();

      return store.state.effects.find((effect) => effect.id === "browser-madness-review")
        ?.decidedPenalty;
    }),
    "none",
    "the Storyteller's review is stored on the madness effect",
  );
  await escapeAndReturnToHost();
  await page.locator('[data-act="end-day"]').click();
  await finishNight();
  await page.locator('[data-seat-open="7"]').click();
  await page.waitForSelector("[data-player-sheet]");
  await page.locator('[data-act="player-execute"]').click();
  await executeNow();
  assert.equal(await page.locator(".host-review").count(), 0);
  await page.locator('[data-act="review"]').click();
  assert.equal(await page.locator(".host-review").count(), 1);
}

async function legacyPrivacyAndSeat() {
  // Privacy projection and interrupted role timer cannot overwrite another route.
  await seed(7, "deal");
  await route("/player");
  assert.equal(await page.locator(".player-card").count(), 0);
  // A publish outside the screen refreshes the picker without navigation.
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const next = structuredClone(store.state);
    next.players["2"].claimed = true;
    store.replaceState(next);
  });
  await page.waitForFunction(() => document.querySelector('[data-seat="1"]') === null, undefined, {
    timeout: 3000,
  });
  await page.locator('[data-seat="0"]').click();
  assert.equal(
    await page.locator(".player-card").count(),
    1,
    "the number tap reveals the role card",
  );
  assert.equal(await page.locator(".player-role-name").count(), 1);
  await page.locator("#player-name").fill("Alice");
  await page.locator(".player-save").click();
  assert.equal(
    await page.locator(".player-card").count(),
    0,
    "the role card hides after saving the name",
  );
  assert.equal(
    await page.locator(".player-numbers").count(),
    1,
    "the number picker returns after saving the name",
  );
  await page.locator('[data-act="back"]').click();
  await page.keyboard.press("Tab");
  assert.equal(
    await page.evaluate(() => Boolean(document.activeElement?.closest('[aria-modal="true"]'))),
    true,
  );
  await page.locator('[data-act="back-cancel"]').click();
  await route("/help");
  await route("/player");
  await route("/bag");
  assert.equal(
    await page.locator("#return-host").count(),
    0,
    "a setup route opens without a hand-back cover",
  );
  await page.waitForSelector(".setup");

  // The seat ring follows the store for names, but a publish never replaces an
  // order the host is editing.
  await seed(7, "deal");
  await route("/seat");
  await page.waitForSelector('.seat-item[data-index="0"]');
  assert.equal(
    await page.locator(".seat-item [data-seat-role]").count(),
    7,
    "the seat order shows each player's role badge by default",
  );
  await page.locator('[data-act="seat-roles"]').click();
  assert.equal(
    await page.locator(".seat-item [data-seat-role]").count(),
    0,
    "the host can hide the roles before passing the device",
  );
  await page.locator('[data-act="seat-roles"]').click();
  assert.equal(
    await page.locator(".seat-item [data-seat-role]").count(),
    7,
    "showing the roles again restores the badges",
  );

  const seatNames = () =>
    page
      .locator(".seat-item .seat-name")
      .evaluateAll((nodes) => nodes.map((node) => node.textContent));

  const [, secondName, thirdName, ...remainingNames] = await seatNames();
  await page.locator('.seat-item[data-index="1"]').click();
  await page.locator('.seat-item[data-index="2"]').click();
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const result = store.dispatch({ type: "claimSeat", payload: { playerId: "1", name: "Zed" } });

    if (result.status !== "allowed") throw new Error(result.reason);
  });
  await page.waitForFunction(
    () => document.querySelector('.seat-item[data-index="0"] .seat-name')?.textContent === "Zed",
    undefined,
    { timeout: 3000 },
  );
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    const result = store.dispatch({
      type: "setOrder",
      payload: { order: store.state.order.slice().reverse() },
    });

    if (result.status !== "allowed") throw new Error(result.reason);
  });
  await page.waitForSelector('[data-act="use"]:disabled');
  assert.equal(
    (await page.locator('.seat-item[data-index="0"] .seat-name').textContent()) ?? "",
    "Zed",
    "a publish keeps the seat draft",
  );
  assert.deepEqual(await seatNames(), ["Zed", thirdName, secondName, ...remainingNames]);

  // Regression: dragging a seat onto another must swap them, and enter undo.
  await seed(7, "deal");
  await route("/seat");
  await page.waitForSelector('.seat-item[data-index="0"]');
  const beforeDrag = await seatNames();

  const beforeIds = await page.evaluate(async () =>
    (await window.PG_MODULES()).store.state.order.slice(),
  );

  assert.equal(
    await page.locator("aside .seat-actions").count(),
    0,
    "the left rail keeps no action block",
  );
  const seatRingBox = await page.locator("#seat-ring").boundingBox();
  const seatBarBox = await page.locator(".seat-actions").boundingBox();
  assert.ok(
    seatRingBox && seatBarBox && seatBarBox.y > seatRingBox.y,
    "the actions render under the ring",
  );
  assert.equal(
    await page.locator('.seat-actions a[href$="/player"]').count(),
    1,
    "one player control remains",
  );
  assert.equal(
    await page.locator('.seat-actions a[href$="/secrets"]').count(),
    0,
    "the seat screen keeps no secrets shortcut",
  );
  await page.locator("#seat-ring").scrollIntoViewIfNeeded();
  assert.equal(
    await page.locator("#seat-ring [data-table-rail]").count(),
    1,
    "the seat ring renders the table rail",
  );
  assert.equal(
    await page.locator("#seat-ring [data-table-felt]").count(),
    1,
    "the seat ring renders the table felt",
  );

  const seatFelt = await page.locator("#seat-ring [data-table-felt]").evaluate((node) => {
    const style = getComputedStyle(node);

    return { backgroundImage: style.backgroundImage, boxShadow: style.boxShadow };
  });

  assert.match(seatFelt.backgroundImage, /radial-gradient/, "the seat felt is one radial surface");

  const seatRailShadow = await page
    .locator("#seat-ring [data-table-rail]")
    .evaluate((node) => getComputedStyle(node).boxShadow);

  assert.ok(seatRailShadow !== "none", "the seat ring rail carries the surface shadow");

  const medallions = await page.locator("[data-seat-medallion]").evaluateAll((nodes) =>
    nodes.map((node) => {
      const style = getComputedStyle(node);
      const box = node.getBoundingClientRect();
      const value = style.borderTopLeftRadius;

      const round = value.endsWith("%")
        ? parseFloat(value) >= 50
        : parseFloat(value) >= box.height / 2 - 0.5;

      return { clip: style.clipPath, round, width: box.width, height: box.height };
    }),
  );

  assert.equal(medallions.length, beforeDrag.length, "every seat renders a medallion");
  assert.deepEqual(
    medallions.filter((medallion) => !medallion.round),
    [],
    "every medallion is round",
  );
  assert.deepEqual(
    medallions.filter((medallion) => medallion.clip !== "none"),
    [],
    "no medallion keeps the amber hexagon clip",
  );
  assert.equal(
    await page.locator("[data-seat-count]").innerText(),
    String(beforeDrag.length),
    "the centre count equals the rendered seats",
  );
  assert.equal(
    await page.locator("[data-seat-dead]").getAttribute("data-seat-dead"),
    "0",
    "the centre reports the dead count",
  );
  const dragFrom = await page.locator('.seat-item[data-index="0"]').boundingBox();
  const dragTo = await page.locator('.seat-item[data-index="2"]').boundingBox();
  assert.ok(dragFrom && dragTo, "the ring renders the dragged seat and the target");
  await page.mouse.move(dragFrom.x + dragFrom.width / 2, dragFrom.y + dragFrom.height / 2);
  await page.mouse.down();
  await page.mouse.move(dragTo.x + dragTo.width / 2, dragTo.y + dragTo.height / 2, { steps: 12 });
  await page.mouse.up();
  await settled();
  assert.deepEqual(
    await seatNames(),
    [beforeDrag[2], beforeDrag[1], beforeDrag[0], ...beforeDrag.slice(3)],
    "a drag swaps the picked seat with the drop target",
  );
  assert.equal(
    await page.locator(".seat-item.is-selected").count(),
    0,
    "a drag leaves no seat selected",
  );
  assert.equal(
    (await page.locator(".seat-status").textContent())?.trim(),
    `${beforeDrag[0]} now sits at seat 3.`,
    "the drag announces the arriving player",
  );
  assert.equal(
    await page.locator('[data-act="undo"]').isDisabled(),
    false,
    "a drag enters the undo history",
  );
  await page.locator('[data-act="undo"]').click();
  assert.deepEqual(await seatNames(), beforeDrag, "undo restores the dragged order");

  // Click pairing swaps the same way and announces the arriving player.
  await page.locator('.seat-item[data-index="0"]').click();
  await page.locator('.seat-item[data-index="2"]').click();
  assert.deepEqual(
    await seatNames(),
    [beforeDrag[2], beforeDrag[1], beforeDrag[0], ...beforeDrag.slice(3)],
    "clicking two seats swaps them",
  );
  assert.equal(
    (await page.locator(".seat-status").textContent())?.trim(),
    `${beforeDrag[0]} now sits at seat 3.`,
    "the click swap announces the arriving player",
  );

  const clickedOrder = [beforeDrag[2], beforeDrag[1], beforeDrag[0], ...beforeDrag.slice(3)];

  // The history is a stack: two swaps, two undos return to the click swap.
  await page.locator('.seat-item[data-index="0"]').click();
  await page.locator('.seat-item[data-index="1"]').click();
  await page.locator('.seat-item[data-index="2"]').click();
  await page.locator('.seat-item[data-index="3"]').click();
  await page.locator('[data-act="undo"]').click();
  await page.locator('[data-act="undo"]').click();
  assert.deepEqual(await seatNames(), clickedOrder, "two undos restore two swaps");

  // Shuffle reorders the draft (retry once for the identity permutation) and
  // undo restores it.
  await page.locator('[data-act="shuffle"]').click();
  let shuffledOrder = await seatNames();

  if (JSON.stringify(shuffledOrder) === JSON.stringify(clickedOrder)) {
    await page.locator('[data-act="undo"]').click();
    await page.locator('[data-act="shuffle"]').click();
    shuffledOrder = await seatNames();
  }

  assert.notDeepEqual(shuffledOrder, clickedOrder, "shuffle reorders the draft");
  assert.equal((await page.locator(".seat-status").textContent())?.trim(), "Seats shuffled.");
  assert.equal(
    await page.locator('[data-act="undo"]').isDisabled(),
    false,
    "shuffle enters the history",
  );
  await page.locator('[data-act="undo"]').click();
  assert.deepEqual(await seatNames(), clickedOrder, "undo restores the shuffled order");

  // A language switch must not remount the screen and lose the draft.
  const seatLang = await page.evaluate(() => document.documentElement.lang);
  const otherLang = seatLang === "en" ? "ru" : "en";
  await chooseLanguage(otherLang);
  await page.waitForFunction((lang) => document.documentElement.lang === lang, otherLang);
  assert.equal(
    (await page.locator(".seat-title > span").first().textContent())?.trim(),
    otherLang === "ru" ? "Порядок мест" : "Seat order",
    "the language switch translates the screen",
  );
  await page.waitForFunction(
    (expected) =>
      JSON.stringify(
        [...document.querySelectorAll(".seat-item .seat-name")].map((node) => node.textContent),
      ) === JSON.stringify(expected),
    clickedOrder,
  );
  assert.equal(
    await page.locator('[data-act="undo"]').isDisabled(),
    false,
    "the draft and its history survive a language switch",
  );

  // The use action is the only commit; from deal it moves the game to seat and
  // continues to secrets. The saved order must equal the order on the ring.
  const displayedNames = await seatNames();

  const displayedIds = await page.evaluate(async (names) => {
    const { store } = await window.PG_MODULES();

    const byName = new Map(
      Object.entries(store.state.players).map(([id, player]) => [player.name, id]),
    );

    return names.map((name) => byName.get(name));
  }, displayedNames);

  await page.locator('[data-act="use"]').click();
  await page.waitForFunction(() => document.body.dataset.route === "secrets");

  const savedOrder = await page.evaluate(async () =>
    (await window.PG_MODULES()).store.state.order.slice(),
  );

  assert.deepEqual(
    savedOrder,
    [beforeIds[2], beforeIds[1], beforeIds[0], ...beforeIds.slice(3)],
    "the use action commits the draft",
  );
  assert.deepEqual(savedOrder, displayedIds, "the saved order equals the displayed order");

  const savedSeats = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();

    return store.state.order.map((id) => store.state.players[id]?.seat);
  });

  assert.deepEqual(
    savedSeats,
    displayedIds.map((_, index) => index + 1),
    "each player seat matches its position",
  );
  await route("/seat");
  await page.waitForSelector('.seat-item[data-index="0"]');
  assert.deepEqual(await seatNames(), displayedNames, "the ring shows the committed order");

  // The action dock wraps at a phone width without shrinking its controls.
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/seat");
  await page.waitForSelector('.seat-item[data-index="0"]');
  await overflow();

  const actionHeights = await page
    .locator(".seat-actions .btn")
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));

  assert.equal(actionHeights.length, 5, "five actions render in the dock");
  assert.deepEqual(
    actionHeights.filter((height) => height < 44),
    [],
    "every action is at least 44 pixels high",
  );
  await route("/table");
  await seed(15, "deal");
  await route("/seat");
  await page.waitForSelector('.seat-item[data-index="0"]');
  assert.equal(await page.locator(".seat-item").count(), 15, "the ring renders fifteen seats");
  assert.equal(
    await page.locator(".seat-name:visible").count(),
    15,
    "all fifteen names stay visible on the seat ring",
  );
  await overflow();
  await page.setViewportSize({ width: 1440, height: 900 });
}

async function legacyRoutesAndSheet() {
  // Full night/day transition at tablet size using a 12-player game.
  await page.setViewportSize({ width: 1024, height: 900 });
  await route("/table");
  await seed(12);
  await finishNight();
  await overflow();
  await page.locator('[data-act="end-day"]').click();
  await page.screenshot({ path: join(screenshots, "tablet-night.png"), fullPage: true });

  for (const lang of ["ru", "en", "az"]) {
    await chooseLanguage(lang);
    await overflow();
  }

  await page.setViewportSize({ width: 360, height: 800 });
  await overflow();
  await page.screenshot({ path: join(screenshots, "phone-az.png"), fullPage: true });

  // All production routes and locale sheets remain usable at narrow and wide sizes.
  for (const width of [360, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });

    for (const path of [
      "/bag",
      "/seat",
      "/secrets",
      "/help",
      "/sheet/en",
      "/sheet/ru",
      "/sheet/az",
      "/demo",
      "/table",
    ]) {
      await page.evaluate((path) => {
        history.pushState(null, "", path);
        dispatchEvent(new PopStateEvent("popstate"));
      }, "/pocket" + path);

      const marker = {
        "/bag": ".setup",
        "/seat": ".seat-ring, [data-seat-locked]",
        "/secrets": ".secrets-head",
      }[path];

      if (marker) await page.waitForSelector(marker);
      await settled();
      await overflow();
    }
  }

  // Two-level contextual navigation: primary sections stay reachable, the
  // contextual row follows the active section, and one dropdown carries the
  // language. The version moved to the footer.
  await page.evaluate(() => {
    for (const key of ["pg.nav.play", "pg.nav.setup", "pg.nav.library"]) {
      localStorage.removeItem(key);
    }
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/table");
  await page.waitForSelector(".host");
  const menuToggle = page.locator("[data-app-bar-toggle]");
  const menuPanel = page.locator("[data-app-bar-menu]");
  const primaryNav = page.locator("[data-primary-nav]");
  assert.equal(await menuToggle.isVisible(), true, "the section switcher renders at 390 px");
  assert.equal(await menuPanel.isVisible(), false, "the section panel starts closed");
  assert.equal(await menuToggle.getAttribute("aria-expanded"), "false");
  assert.equal(
    await primaryNav.isVisible(),
    false,
    "the inline primary row waits for tablet and desktop",
  );
  assert.equal(
    await page.locator("header .lang-switch").isVisible(),
    true,
    "the language dropdown stays visible on phones",
  );
  assert.equal(
    await page.locator("[data-app-context]").isVisible(),
    true,
    "the active section shows its contextual tabs",
  );

  const contextHrefs = await page
    .locator("[data-app-context] a")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href") || ""));

  assert.equal(
    new Set(contextHrefs).size,
    contextHrefs.length,
    "contextual tabs carry no duplicate route",
  );
  assert.ok(
    contextHrefs.every((href) => !href.endsWith("/seat") && !href.endsWith("/secrets")),
    `gameplay tabs do not repeat setup routes: ${JSON.stringify(contextHrefs)}`,
  );
  assert.equal(
    /v\d+\.\d+\.\d+/.test(await page.locator("header").first().innerText()),
    false,
    "the version leaves the header for the footer",
  );
  await menuToggle.click();
  assert.equal(await menuToggle.getAttribute("aria-expanded"), "true");
  assert.equal(await menuPanel.isVisible(), true);

  const sectionHrefs = await menuPanel
    .locator("a")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href") || ""));

  assert.equal(sectionHrefs.length, 4, "the primary panel carries one link per section");
  assert.ok(
    sectionHrefs.some((href) => href.endsWith("/table")),
    "the panel links the play section",
  );
  assert.ok(
    sectionHrefs.some((href) => href.endsWith("/bag")),
    "the panel links the setup section",
  );
  assert.ok(
    sectionHrefs.some((href) => href.endsWith("/sheet")),
    "the panel links the library section",
  );
  const gameBeforeMenu = await page.evaluate(() => localStorage.getItem("pg.game.v4"));
  await escapeAndReturnToHost();
  assert.equal(await menuToggle.getAttribute("aria-expanded"), "false", "Escape closes the menu");
  assert.equal(await menuPanel.isVisible(), false);
  assert.equal(
    await page.evaluate(() => document.activeElement?.hasAttribute("data-app-bar-toggle")),
    true,
    "Escape returns focus to the toggle",
  );
  assert.equal(
    await page.evaluate(() => localStorage.getItem("pg.game.v4")),
    gameBeforeMenu,
    "the menu never writes the game",
  );
  await menuToggle.click();
  await page.evaluate(() =>
    document.body.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })),
  );
  assert.equal(await menuPanel.isVisible(), false, "an outside press closes the menu");
  await menuToggle.click();
  await menuPanel.locator('a[href$="/bag"]').click();
  await page.waitForSelector(".setup");
  assert.equal(
    await page.locator("[data-app-bar-toggle]").getAttribute("aria-expanded"),
    "false",
    "the next screen starts closed",
  );
  assert.equal(await page.locator("[data-app-bar-menu]").isVisible(), false);

  const setupContextHrefs = await page
    .locator("[data-app-context] a")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href") || ""));

  const setupRoutes = setupContextHrefs.map((href) => href.replace(/^.*\//, ""));
  assert.equal(
    new Set(setupRoutes).size,
    setupRoutes.length,
    "setup tabs carry no duplicate route",
  );

  for (const name of ["bag", "seat", "secrets"]) {
    assert.ok(
      setupRoutes.includes(name),
      `preparation offers /${name}: ${JSON.stringify(setupRoutes)}`,
    );
  }

  assert.ok(
    !setupRoutes.includes("table") && !setupRoutes.includes("intel"),
    `preparation does not repeat gameplay tabs: ${JSON.stringify(setupRoutes)}`,
  );

  await page.setViewportSize({ width: 360, height: 640 });
  await route("/table");
  await page.waitForSelector(".host");
  await page.locator("[data-app-bar-toggle]").click();
  await overflow();

  const menuRows = await page
    .locator("[data-app-bar-menu] a")
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));

  assert.ok(
    menuRows.every((height) => height >= 44),
    "every section row is 44 px: " + JSON.stringify(menuRows),
  );
  await escapeAndReturnToHost();

  await page.setViewportSize({ width: 1024, height: 768 });
  await route("/table");
  await page.waitForSelector(".host");
  assert.equal(await primaryNav.isVisible(), true, "1024 px shows the inline primary section row");
  assert.equal(await menuToggle.isVisible(), false, "the section switcher is hidden at tablet");
  assert.equal(
    await menuPanel.isVisible(),
    true,
    "the primary row sits inline at tablet instead of a closed panel",
  );
  assert.equal(await page.locator("[data-app-context]").isVisible(), true);

  const barHeight = await page
    .locator("header")
    .first()
    .evaluate((node) => node.clientHeight);

  assert.ok(barHeight <= 104, "the two-row header stays compact at tablet: " + barHeight);

  await page.setViewportSize({ width: 1440, height: 900 });
  await route("/table");
  await page.waitForSelector(".host");
  assert.equal(await menuToggle.isVisible(), false, "no section switcher at desktop");
  assert.equal(await primaryNav.isVisible(), true, "the inline primary row stays visible");
  assert.equal(await primaryNav.locator("a").count(), 4, "four sections share the top row");
  assert.equal(
    await page.locator("header .lang-switch").isVisible(),
    true,
    "the language dropdown stays in the header",
  );
  assert.equal(
    await page.locator("header a[href$='/help']").count(),
    0,
    "Help belongs to the Library tabs, not the top bar",
  );

  await page.setViewportSize({ width: 390, height: 844 });

  for (const path of ["/help", "/demo"]) {
    await route(path);
    await page.waitForSelector("#screen > *");
    await page.locator("header .lang-switch").waitFor();
    assert.equal(
      await page.locator("[data-app-bar-toggle]").isVisible(),
      true,
      `${path} renders the section switcher`,
    );
    assert.equal(
      await page.locator("header .lang-switch").isVisible(),
      true,
      `${path} keeps the language dropdown in the header`,
    );
    assert.equal(
      (await page.locator("[data-app-context]").count()) > 0,
      path === "/help",
      `${path} shows contextual tabs only inside a section`,
    );
    await page.locator("[data-app-bar-toggle]").click();
    assert.equal(
      await page.locator("[data-app-bar-menu]").isVisible(),
      true,
      `${path} opens the section panel`,
    );
    await escapeAndReturnToHost();

    if (path === "/demo") {
      await page.locator('[data-act="next"]').click();
      await page.locator("[data-app-bar-toggle]").click();
      assert.equal(
        await page.locator("[data-app-bar-menu]").isVisible(),
        true,
        "the demo re-render keeps the menu usable",
      );
      await escapeAndReturnToHost();
    }
  }

  await route("/help");
  await page.waitForSelector("#screen > *");
  await page.locator("header .lang-switch").waitFor();
  await page.locator("header .lang-switch").selectOption("en");
  await page.waitForFunction(() => document.documentElement.lang === "en");
  assert.equal(
    new URL(page.url()).pathname.endsWith("/help"),
    true,
    "the header language change keeps the route",
  );

  // Role sheet scenario selector (issue #14): edition filtering, a separate
  // Travellers toggle, language/reload persistence and game-state isolation.
  await page.setViewportSize({ width: 390, height: 844 });

  const sheetGame = await page.evaluate(async () => {
    const { KEY } = (await window.PG_MODULES()).store;

    return localStorage.getItem(KEY);
  });

  const sheetTeamCounts = () =>
    page
      .locator(".sheet-team")
      .evaluateAll((nodes) =>
        Object.fromEntries(
          nodes.map((node) => [
            node.dataset.team,
            Number(node.querySelector(".sheet-team-count")?.textContent ?? ""),
          ]),
        ),
      );

  await sheetRoute("/sheet/en");
  await page.waitForSelector(".sheet-page");
  assert.equal(
    await page.locator('[data-scenario="tb"]').getAttribute("aria-pressed"),
    "true",
    "the sheet defaults to the active Trouble Brewing game",
  );
  assert.equal(await page.locator(".sheet-role").count(), 22, "Trouble Brewing shows its 22 roles");
  assert.deepEqual(await sheetTeamCounts(), { townsfolk: 13, outsider: 4, minion: 4, demon: 1 });
  assert.equal(
    await page.locator(".sheet-team[data-team='traveller']").count(),
    0,
    "Travellers stay out of the scenario count",
  );
  assert.match(
    (await page.locator("[data-sheet-summary]").textContent()) ?? "",
    /Trouble Brewing · 22 roles/,
  );

  const composition = () =>
    page
      .locator("[data-sheet-composition] tbody tr")
      .evaluateAll((rows) =>
        Object.fromEntries(
          rows.map((row) => [
            row.dataset.team,
            [...row.querySelectorAll("td")].map((cell) => Number(cell.textContent)),
          ]),
        ),
      );

  assert.deepEqual(
    await composition(),
    {
      townsfolk: [3, 3, 5, 5, 5, 7, 7, 7, 9, 9, 9],
      outsider: [0, 1, 0, 1, 2, 0, 1, 2, 0, 1, 2],
      minion: [1, 1, 1, 1, 1, 2, 2, 2, 3, 3, 3],
      demon: [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    },
    "the sheet shows the official 5 to 15 player composition",
  );
  await overflow();

  await page.locator('[data-scenario="bmr"]').click();
  await page.waitForFunction(() => document.querySelectorAll(".sheet-role").length === 25);
  assert.deepEqual(await sheetTeamCounts(), { townsfolk: 13, outsider: 4, minion: 4, demon: 4 });
  assert.equal(
    await page.locator('[data-role-id="mayor"]').count(),
    0,
    "Trouble Brewing roles leave the Bad Moon Rising sheet",
  );
  assert.equal(await page.locator('[data-role-id="chambermaid"]').count(), 1);
  assert.match(
    (await page.locator("[data-sheet-summary]").textContent()) ?? "",
    /Bad Moon Rising · 25 roles/,
  );
  await overflow();

  await page.locator('[data-scenario="snv"]').click();
  await page.waitForFunction(() => document.querySelectorAll(".sheet-role").length === 25);
  assert.deepEqual(await sheetTeamCounts(), { townsfolk: 13, outsider: 4, minion: 4, demon: 4 });
  assert.equal(await page.locator('[data-role-id="clockmaker"]').count(), 1);
  assert.equal(await page.locator('[data-role-id="chambermaid"]').count(), 0);
  assert.match(
    (await page.locator("[data-sheet-summary]").textContent()) ?? "",
    /Sects and Violets · 25 roles/,
  );

  // The bundled AL VS AL 2.3 scenario reads its roster from the script, with no
  // Travellers of its own, and the route opens it directly.
  await page.locator('[data-scenario="alvsal"]').click();
  await page.waitForFunction(() => document.querySelectorAll(".sheet-role").length === 24);
  assert.equal(await page.locator('[data-scenario="alvsal"]').getAttribute("aria-pressed"), "true");
  assert.deepEqual(await sheetTeamCounts(), { townsfolk: 13, outsider: 5, minion: 5, demon: 1 });
  assert.equal(await page.locator('[data-role-id="alhadikhia"]').count(), 1);
  assert.equal(await page.locator('[data-role-id="mayor"]').count(), 0);
  assert.match(
    (await page.locator("[data-sheet-summary]").textContent()) ?? "",
    /AL VS AL 2\.3 · 24 roles/,
  );
  assert.equal(
    await page.locator("[data-travellers]").count(),
    0,
    "the script prints no Travellers, so the toggle is absent",
  );
  await overflow();
  await sheetRoute("/sheet/en/alvsal");
  await page.waitForSelector(".sheet-page");
  assert.equal(
    await page.locator('[data-scenario="alvsal"]').getAttribute("aria-pressed"),
    "true",
    "the route selects the Al vs Al scenario",
  );
  assert.equal(await page.locator(".sheet-role").count(), 24);

  await page.locator('[data-scenario="all"]').click();
  await page.waitForFunction(() => document.querySelectorAll(".sheet-role").length === 72);
  assert.deepEqual(await sheetTeamCounts(), { townsfolk: 39, outsider: 12, minion: 12, demon: 9 });
  assert.equal(await page.locator('[data-role-id="mayor"]').count(), 1);
  assert.equal(await page.locator("[data-travellers]").getAttribute("aria-pressed"), "false");

  // Native buttons keep the filter keyboard-operable.
  await page.locator('[data-scenario="tb"]').focus();
  await page.keyboard.press("Space");
  await page.waitForFunction(() => document.querySelectorAll(".sheet-role").length === 22);
  assert.equal(await page.locator('[data-scenario="tb"]').getAttribute("aria-pressed"), "true");

  // Travellers are a separate, explicitly labelled section, not a fifth team.
  await page.locator("[data-travellers]").click();
  await page.waitForSelector(".sheet-travellers");
  assert.equal(
    await page.locator(".sheet-sections > .sheet-team").count(),
    4,
    "Travellers are not mixed into the scenario teams",
  );
  assert.equal(
    (await page.locator(".sheet-travellers .sheet-team-count").textContent()) ?? "",
    "5",
  );
  assert.equal(await page.locator(".sheet-travellers .sheet-role").count(), 5);
  assert.match(
    (await page.locator(".sheet-travellers-note").textContent()) ?? "",
    /Outside the selected scenario/,
  );
  assert.equal(await page.locator("[data-travellers]").getAttribute("aria-pressed"), "true");
  await overflow();

  // The shared header is the only navigation surface: the sheet header carries
  // no route link and no language control of its own (issue #151). The
  // Library context row carries the reference and help tabs.
  assert.equal(
    await page.locator(".sheet-head a").count(),
    0,
    "the sheet header repeats no navigation",
  );
  assert.equal(
    await page.locator("[data-app-context]").isVisible(),
    true,
    "the Library context row is visible on the sheet",
  );

  const libraryTabs = await page
    .locator("[data-app-context] a")
    .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href") || ""));

  assert.ok(
    libraryTabs.some((href) => href.endsWith("/reference")),
    `the context row carries the reference tab: ${JSON.stringify(libraryTabs)}`,
  );
  assert.ok(
    libraryTabs.some((href) => href.endsWith("/help")),
    `the context row carries the Help tab: ${JSON.stringify(libraryTabs)}`,
  );
  assert.equal(
    await page.locator('[data-app-context] a[href$="/sheet"]').getAttribute("aria-current"),
    "page",
    "the sheet tab is current",
  );
  assert.equal(
    await page.locator("header .lang-switch").isVisible(),
    true,
    "the header carries the single language dropdown",
  );

  // Language switching and reload keep both preferences.
  await page.locator('[data-scenario="bmr"]').click();
  await page.waitForFunction(
    () => document.querySelectorAll(".sheet-sections > .sheet-team").length === 4,
  );

  for (const [lang, allLabel, travellersLabel] of [
    ["ru", "Все сценарии", "Странники"],
    ["az", "Bütün ssenarilər", "Səyahətçilər"],
  ]) {
    await chooseLanguage(lang);
    await page.waitForFunction(
      (code) =>
        document.documentElement.lang === code && location.pathname.endsWith("/sheet/" + code),
      lang,
    );
    assert.equal(
      await page.locator('[data-scenario="bmr"]').getAttribute("aria-pressed"),
      "true",
      `the scenario survives ${lang}`,
    );
    assert.equal(
      await page.locator("[data-travellers]").getAttribute("aria-pressed"),
      "true",
      `the Travellers toggle survives ${lang}`,
    );
    assert.match(
      (await page.locator('[data-scenario="all"]').textContent()) ?? "",
      new RegExp(allLabel),
    );
    assert.match(
      (await page.locator("[data-travellers]").textContent()) ?? "",
      new RegExp(travellersLabel),
    );
    assert.equal(await page.locator(".sheet-role").count(), 30, "25 BMR + 5 Travellers");
    await overflow();
  }

  await page.reload();
  await page.waitForSelector(".sheet-page");
  await page.waitForFunction(() => document.body.dataset.route === "sheet");
  assert.equal(
    await page.locator('[data-scenario="bmr"]').getAttribute("aria-pressed"),
    "true",
    "the scenario survives a reload",
  );
  assert.equal(
    await page.locator("[data-travellers]").getAttribute("aria-pressed"),
    "true",
    "the Travellers toggle survives a reload",
  );
  assert.equal(await page.locator(".sheet-role").count(), 30);
  await overflow();

  // The filter is a UI preference: the saved game stays byte-for-byte intact.
  assert.equal(
    await page.evaluate(async () => {
      const { KEY } = (await window.PG_MODULES()).store;

      return localStorage.getItem(KEY);
    }),
    sheetGame,
    "the sheet filter must not write the saved game",
  );
  assert.equal(await page.evaluate(() => localStorage.getItem("pg.sheetScenario")), "bmr");

  // Native sheet: role counts per language, the Travellers section, route
  // disposal in both directions and no write to the saved game.
  for (const code of ["ru", "en", "az"]) {
    // The sheet reads the scenario preference at mount; leave the route so it
    // remounts with the preference set below.
    await route("/table");
    await page.evaluate(() => {
      localStorage.setItem("pg.sheetScenario", "all");
      localStorage.setItem("pg.sheetTravellers", "false");
    });
    await sheetRoute(`/sheet/${code}`);
    await page.waitForSelector(".sheet-page");
    await page.waitForFunction((lang) => document.documentElement.lang === lang, code);
    await page.waitForFunction(() => document.querySelectorAll(".sheet-role").length === 72);
    assert.equal(
      await page.locator(".sheet-sections > .sheet-team").count(),
      4,
      `${code}: four standard teams`,
    );
    assert.equal(
      await page.locator(".sheet-travellers").count(),
      0,
      `${code}: Travellers start hidden`,
    );
    assert.equal(await page.locator("[data-travellers]").getAttribute("aria-pressed"), "false");
    await page.locator("[data-travellers]").click();
    await page.waitForSelector(".sheet-travellers");
    assert.equal(
      await page.locator(".sheet-travellers .sheet-role").count(),
      15,
      `${code}: every scenario's five Travellers`,
    );
    assert.equal(
      await page.locator(".sheet-role").count(),
      87,
      `${code}: 72 standard roles and 15 Travellers`,
    );
    assert.equal(
      await page.locator(".sheet-sections > .sheet-team").count(),
      4,
      `${code}: Travellers stay separate`,
    );
    await sheetLegibility([320, 360, 390, 768, 1280, 1440], 87);
    await page.setViewportSize({ width: 390, height: 844 });
    await settled();
    await overflow();
  }

  assert.equal(
    await page.evaluate(async () => {
      const { KEY } = (await window.PG_MODULES()).store;

      return localStorage.getItem(KEY);
    }),
    sheetGame,
    "the native sheet never writes the saved game",
  );

  // Every role row opens its own advice. The dialog leads with the main tip,
  // previews the rest, keeps the nested wiki bullets and closes on Escape.
  await sheetRoute("/sheet/en");
  await page.waitForSelector(".sheet-page");
  await page.locator('[data-scenario="tb"]').click();
  await page.waitForFunction(
    () =>
      document.querySelectorAll(".sheet-role").length >= 22 &&
      document.querySelector('[data-role-tips="chef"]') !== null,
  );
  assert.equal(
    await page.locator('[data-role-tips="chef"]').innerText(),
    "TIPS",
    "the control is labelled in the current locale",
  );
  await page.locator('[data-role-tips="chef"]').click();
  await page.waitForSelector('[data-tips-dialog="chef"]');

  const chefTips = await page.evaluate(() => {
    const dialog = document.querySelector<HTMLElement>('[data-tips-dialog="chef"]');

    if (!dialog) return null;

    return {
      main: dialog.firstElementChild?.textContent ?? "",
      preview: dialog.querySelectorAll(":scope > div > ul > li").length,
      bluff: dialog.querySelector("h3")?.textContent ?? "",
      more: Array.from(dialog.querySelectorAll("button")).map((b) => b.textContent),
      source: dialog.lastElementChild?.textContent ?? "",
    };
  });

  assert.ok(chefTips && chefTips.main.length > 20, "the dialog leads with the main tip");
  assert.equal(chefTips.preview, 3, "three tips show before the control expands them");
  assert.match(chefTips.bluff, /Bluffing/, "the bluff section is named");
  assert.match(chefTips.more.join(" "), /Show all/, "the expand control names the remainder");
  assert.match(chefTips.source, /wiki/i, "the dialog marks the text as wiki advice");
  await page.locator('[data-tips-dialog="chef"] button:has-text("Show all")').first().click();
  assert.equal(
    await page.locator('[data-tips-dialog="chef"] > div > ul > li').count(),
    8,
    "expanding shows every remaining Chef tip",
  );
  await escapeAndReturnToHost();
  await page.waitForSelector('[data-tips-dialog="chef"]', { state: "detached" });

  await page.locator('[data-scenario="snv"]').click();
  await page.waitForSelector('[data-role-id="philosopher"]');
  await page.locator('[data-role-tips="philosopher"]').scrollIntoViewIfNeeded();
  await page.locator('[data-role-tips="philosopher"]').click();
  await page.waitForSelector('[data-tips-dialog="philosopher"]');
  assert.ok(
    (await page.locator('[data-tips-dialog="philosopher"] li li').count()) > 5,
    "the nested wiki bullets survive into the dialog",
  );
  await escapeAndReturnToHost();
  await page.waitForSelector('[data-tips-dialog="philosopher"]', { state: "detached" });

  // The Al vs Al sheet opens the same advice for its carousel rows.
  await page.locator('[data-scenario="alvsal"]').click();
  await page.waitForSelector('[data-role-tips="harpy"]');
  await page.locator('[data-role-tips="harpy"]').scrollIntoViewIfNeeded();
  await page.locator('[data-role-tips="harpy"]').click();
  await page.waitForSelector('[data-tips-dialog="harpy"]');
  assert.match(
    (await page.locator('[data-tips-dialog="harpy"] p').first().textContent()) ?? "",
    /Choose the same two players every night/,
    "the Al vs Al scenario serves the Harpy advice",
  );
  await escapeAndReturnToHost();
  await page.waitForSelector('[data-tips-dialog="harpy"]', { state: "detached" });

  await sheetRoute("/sheet/ru");
  await page.waitForSelector(".sheet-page");
  await page.locator('[data-scenario="tb"]').click();
  await page.waitForSelector('[data-role-id="chef"]');
  await page.locator('[data-role-tips="chef"]').click();
  await page.waitForSelector('[data-tips-dialog="chef"]');
  assert.match(
    (await page.locator('[data-tips-dialog="chef"] p').first().textContent()) ?? "",
    /[А-Яа-я]/,
    "the Russian sheet shows the Russian advice",
  );
  await escapeAndReturnToHost();
  await page.waitForSelector('[data-tips-dialog="chef"]', { state: "detached" });

  await sheetRoute("/sheet/en");
  await page.waitForSelector(".sheet-page");
  await route("/table");
  await page.waitForSelector(".host");
  assert.equal(await page.locator(".sheet-page").count(), 0, "leaving the sheet unmounts it");
  await sheetRoute("/sheet/en");
  await page.waitForSelector(".sheet-page");
  assert.equal(await page.locator(".host").count(), 0, "the sheet disposes the previous screen");

  // One stylesheet ships from the origin, and the document surface still
  // carries the pre-migration typography. The per-element comparison against
  // the recorded baseline lives in scripts/style-parity.ts.
  await route("/table");
  await page.waitForSelector(".host");
  assert.equal(
    await page.evaluate(() => document.querySelectorAll("link[rel='stylesheet']").length),
    1,
    "the document loads one stylesheet",
  );

  const surface = await page.evaluate(() => {
    const body = getComputedStyle(document.body);

    return {
      fontSize: body.fontSize,
      lineHeight: body.lineHeight,
      fontFamily: body.fontFamily,
      margin: body.margin,
    };
  });

  assert.equal(surface.fontSize, "14px", "the body font size is unchanged");
  assert.equal(surface.lineHeight, "20.3px", "the body line height is unchanged");
  assert.match(surface.fontFamily, /Golos Text/, "the body uses the store prose face");
  assert.equal(surface.margin, "0px", "the base layer keeps the margin reset");

  // Shared dialog contract: focus in, Escape, overlay and close control,
  // focus restore, accessible name, aria-modal and a 390 px viewport.
  await page.evaluate(async () => {
    const container = document.createElement("div");
    container.id = "dialog-probe";
    container.style.cssText = "position:fixed;left:4px;top:4px;z-index:900";
    document.body.append(container);
    window.__dialogProbe = (await window.PG_MODULES()).probe.mountDialogProbe(container);
  });
  const dialog = page.locator("[role='dialog']");
  await page.locator("#probe-open").click();
  await dialog.waitFor();
  assert.equal(
    await dialog.getAttribute("aria-modal"),
    "true",
    "the dialog is modal for assistive technology",
  );
  assert.equal(
    await page.evaluate(() => {
      const element = document.querySelector("[role='dialog']");
      const labelledBy = element?.getAttribute("aria-labelledby");

      return labelledBy ? (document.getElementById(labelledBy)?.textContent ?? null) : null;
    }),
    "Probe dialog",
    "the dialog has an accessible name",
  );
  assert.equal(
    await page.evaluate(
      () => document.querySelector("[role='dialog']")?.contains(document.activeElement) ?? false,
    ),
    true,
    "focus moves inside the dialog",
  );
  const dialogBox = await dialog.boundingBox();
  assert.ok(
    dialogBox && dialogBox.x >= 0 && dialogBox.x + dialogBox.width <= 390,
    "the dialog fits a 390 px viewport: " + JSON.stringify(dialogBox),
  );
  await escapeAndReturnToHost();
  await dialog.waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement?.id === "probe-open", undefined, {
    timeout: 2000,
  });
  await page.locator("#probe-open").click();
  await dialog.waitFor();
  await page.locator("[data-shell-overlay]").click({ position: { x: 380, y: 4 } });
  await dialog.waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement?.id === "probe-open", undefined, {
    timeout: 2000,
  });
  await page.locator("#probe-open").click();
  await dialog.waitFor();
  await page.getByRole("button", { name: "Close probe" }).click();
  await dialog.waitFor({ state: "detached" });
  await page.waitForFunction(() => document.activeElement?.id === "probe-open", undefined, {
    timeout: 2000,
  });
  await page.evaluate(() => {
    window.__dialogProbe?.();
    document.getElementById("dialog-probe")?.remove();
    delete window.__dialogProbe;
  });

  const saved = await page.evaluate(async () => {
    const { KEY } = (await window.PG_MODULES()).store;

    return localStorage.getItem(KEY);
  });

  await route("/demo");

  for (let i = 0; i < 20 && (await page.locator('[data-act="next"]:not(:disabled)').count()); i++) {
    await page.locator('[data-act="next"]').click();
  }

  assert.equal(
    await page.evaluate(async () => {
      const { KEY } = (await window.PG_MODULES()).store;

      return localStorage.getItem(KEY);
    }),
    saved,
    "demo must not change the saved game",
  );
  await route("/table");
}

async function offlineRoleArt() {
  await page.waitForFunction(
    async () => !!(await navigator.serviceWorker.getRegistration())?.active,
    { timeout: 30000 },
  );
  await page.reload();
  await page.waitForSelector(".host");

  const carousel = [
    "harpy",
    "marionette",
    "alhadikhia",
    "bountyhunter",
    "alsaahir",
    "balloonist",
    "plaguedoctor",
    "banshee",
    "fisherman",
    "general",
  ];

  try {
    await context.setOffline(true);
    await page.goto(new URL("sheet/en/alvsal", url).href);
    await page.waitForSelector('[data-role-id="alhadikhia"]');
    await page.waitForFunction(() =>
      [...document.querySelectorAll(".sheet-role img")].every(
        (img) => img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0,
      ),
    );

    const sheetImages = await page
      .locator(".sheet-role img")
      .evaluateAll((images) => images.map((img) => img.getAttribute("src") ?? ""));

    assert.equal(sheetImages.length, 24, "the offline AL VS AL sheet shows all 24 characters");

    for (const id of carousel) {
      assert.ok(
        sheetImages.some((src) => src.includes(`/assets/img/roles/${id}_`)),
        `${id} art is read from the offline cache`,
      );
    }

    await page.goto(new URL("reference/harpy", url).href);
    await page.waitForSelector("article img");
    await page.waitForFunction(() => {
      const image = document.querySelector("article img");

      return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
    });
    assert.match(
      (await page.locator("article img").getAttribute("src")) ?? "",
      /\/assets\/img\/roles\/harpy_e\.webp$/,
      "the offline reference shows the carousel role art",
    );
  } finally {
    await context.setOffline(false);
  }
}

async function legacyOfflineAndUpdate() {
  // Project-subpath offline bootstrap, including dynamically imported engine modules.
  await page.waitForFunction(
    async () => !!(await navigator.serviceWorker.getRegistration())?.active,
    { timeout: 30000 },
  );
  await page.reload();
  await page.waitForSelector(".host");
  await context.setOffline(true);
  await page.reload();
  await page.waitForSelector(".host");
  await chooseLanguage("en");
  assert.equal(await page.locator("[data-table-stage]").count(), 1);
  await finishNight();
  await page.locator('[data-seat-open="12"]').click();
  await page.waitForSelector("[data-player-sheet]");
  await page.locator('[data-act="player-execute"]').click();
  await executeNow();
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.players["11"].roleId),
    "imp",
  );
  await page.locator('[data-act="end-day"]').click();
  await finishNight();
  await page.locator('[data-seat-open="11"]').click();
  await page.waitForSelector("[data-player-sheet]");
  await page.locator('[data-act="player-execute"]').click();
  await executeNow();
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.winner?.team),
    "good",
  );
  await context.setOffline(false);

  // Fast update (issue #156): the app checks for a deploy as soon as it opens
  // and applies what that check installs without a prompt once its save
  // preflight succeeds. A deploy found while the page stays open keeps the
  // prompt, and a failed save holds the update back in every phase (#814).
  const swSource = await readFile(join(dist, "sw.js"), "utf8");
  const baseCache = /const CACHE = "([^"]+)";/.exec(swSource)![1];
  const versionSource = (cache: string) => swSource.replace(baseCache, cache);
  const nextCache = "pg-static-browsercheck-v2";
  const thirdCache = "pg-static-browsercheck-v3";
  const fourthCache = "pg-static-browsercheck-v4";
  const fifthCache = "pg-static-browsercheck-v5";

  // An automatic reload can destroy the document mid-read, so both readers retry
  // until the page settles.
  const readPage = async <T>(target: Page, read: () => Promise<T> | T): Promise<T> => {
    for (let attempt = 0; attempt < 30; attempt += 1) {
      try {
        return await target.evaluate(read);
      } catch {
        // Deliberate: retry after a reload that destroyed the reading document.
        await target.waitForTimeout(200);
      }
    }

    throw new Error("the page kept navigating");
  };

  const workerVersion = (target: Page = page): Promise<string | null> =>
    readPage(
      target,
      () =>
        new Promise<string | null>((done) => {
          const controller = navigator.serviceWorker.controller;

          if (!controller) {
            done(null);

            return;
          }

          const channel = new MessageChannel();
          channel.port1.onmessage = (event) => done(event.data && event.data.version);
          controller.postMessage({ type: "GET_VERSION" }, [channel.port2]);
          setTimeout(() => done(null), 2000);
        }),
    );

  const loadCount = (target = page) =>
    readPage(target, () => Number(sessionStorage.getItem("pg-test-loads") || "0"));

  // Publish a worker without asking the page to look for it: only the opening
  // check can find this one.
  const publish = (cache: string, installDelay = 0) => {
    releaseOverride = versionSource(cache);

    if (installDelay > 0) {
      releaseOverride += `\nself.addEventListener("install", (event) => {
  const { promise, resolve } = Promise.withResolvers();
  setTimeout(resolve, ${installDelay});
  event.waitUntil(promise);
});\n`;
    }
  };

  // The banner can turn visible while the service worker swaps documents.
  // A DOM predicate survives that swap; a CSS selector wait can resolve and
  // still time out on the stale document. The actionable prompt is ready only.
  const waitForBanner = (target: Page = page) =>
    target.waitForFunction(() => {
      const banner = document.getElementById("update-banner");

      return Boolean(banner && !banner.hidden && banner.dataset.state === "available");
    });

  const waitForDownloading = (target: Page = page) =>
    target.waitForFunction(() => {
      const banner = document.getElementById("update-banner");

      return Boolean(banner && !banner.hidden && banner.dataset.state === "downloading");
    });

  const deploy = async (cache: string) => {
    publish(cache);
    await page.evaluate(async () => {
      const reg = await navigator.serviceWorker.getRegistration();
      await reg!.update();
    });
    await page.waitForFunction(
      async () => !!(await navigator.serviceWorker.getRegistration())?.waiting,
      { timeout: 20000 },
    );
    await waitForBanner();
  };

  const waitForLoads = (target: Page, expected: number) =>
    target.waitForFunction(
      (count) => Number(sessionStorage.getItem("pg-test-loads") || "0") >= count,
      expected,
      { timeout: 30000 },
    );

  // Waits until the page runs `cache` and stops reloading. The controller can
  // report the new version on the document that activated it, before the reload
  // that follows lands, so the load count must hold still as well.
  const settle = async (target: Page, cache: string) => {
    let stable = 0;
    let previous = -1;
    let lastVersion: string | null = null;
    let lastLoads: number | null = null;
    // A cold CI runner can spend half a minute on the worker swap and the
    // reload that follows it, so the window is generous; the contract (the
    // page runs `cache` and stops reloading) is unchanged.
    let reloadedAfterFailure = false;

    for (let attempt = 0; attempt < 450; attempt += 1) {
      if (!reloadedAfterFailure && attempt > 30) {
        const banner = await target
          .evaluate(() => document.getElementById("update-banner")?.dataset.state ?? null)
          .catch(() => null);

        if (banner === "activateFailed") {
          // The banner tells the user to reload and try again; do exactly that
          // once before reporting a stuck activation.
          reloadedAfterFailure = true;
          await target.reload().catch(() => {});
          previous = -1;
          stable = 0;
          continue;
        }
      }

      let version: string | null = null;
      let loads: number | null = null;

      try {
        version = await workerVersion(target);
        loads = await loadCount(target);
      } catch {
        /* a navigation is in flight */
      }

      if (version !== null) lastVersion = version;

      if (loads !== null) lastLoads = loads;

      if (version === cache && loads !== null && loads === previous) {
        stable += 1;

        if (stable >= 2) return loads;
      } else {
        stable = 0;
      }

      if (loads !== null) previous = loads;
      // Deliberate: poll until the load count holds still.
      await target.waitForTimeout(200);
    }

    let diagnosis = "state unavailable";

    try {
      diagnosis = JSON.stringify(
        await target.evaluate(async () => ({
          waiting: !!(await navigator.serviceWorker.getRegistration())?.waiting,
          controller: navigator.serviceWorker.controller?.state ?? null,
          caches: await caches.keys(),
          banner: document.getElementById("update-banner")?.dataset.state ?? null,
          bannerHidden: document.getElementById("update-banner")?.hidden ?? null,
          message: document.getElementById("update-message")?.textContent ?? null,
          visibility: document.visibilityState,
        })),
      );
    } catch {
      /* the page was still navigating */
    }

    throw new Error(
      `the page never settled on ${cache}; last worker ${lastVersion}, loads ${lastLoads}, ${diagnosis}`,
    );
  };

  await page.setViewportSize({ width: 390, height: 844 });
  await route("/table");
  await seed(7);
  await chooseLanguage("en");
  assert.equal(
    await page.locator("#update-banner").isVisible(),
    false,
    "no prompt without a waiting worker",
  );
  assert.equal(await workerVersion(), baseCache);

  // Offline clients keep running the cached app; returning online checks again.
  await context.setOffline(true);
  await page.waitForFunction(() => navigator.onLine === false);
  publish(nextCache, 1200);
  // Deliberate: an offline client must not install a worker within this window.
  await page.waitForTimeout(300);
  assert.equal(
    await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting),
    false,
    "an offline client cannot install a new worker",
  );
  await context.setOffline(false);
  await page.waitForFunction(() => navigator.onLine === true);
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await waitForDownloading();
  assert.match(
    (await page.locator("#update-message").textContent()) ?? "",
    /downloading an update/i,
  );
  assert.equal(await page.locator("#update-now").isVisible(), false);
  assert.equal(await page.locator("#update-later").isVisible(), false);
  await page.waitForFunction(
    async () => !!(await navigator.serviceWorker.getRegistration())?.waiting,
    { timeout: 15000 },
  );
  await waitForBanner();
  assert.match((await page.locator("#update-message").textContent()) ?? "", /update is ready/i);
  assert.equal(
    await workerVersion(),
    baseCache,
    "an installed update does not replace the running code",
  );
  const scopedCache = (version: string) => version + ":" + url;
  const cachesDuringInstall = await page.evaluate(() => caches.keys());
  assert.ok(
    cachesDuringInstall.includes(scopedCache(baseCache)),
    "the old cache remains active before confirmation",
  );
  assert.ok(
    cachesDuringInstall.includes(scopedCache(nextCache)),
    "the new version is precached independently",
  );
  await page.screenshot({ path: join(screenshots, "update-available-phone.png"), fullPage: true });

  // Later keeps the running code and the waiting worker.
  const timeOrigin = await page.evaluate(() => performance.timeOrigin);
  await page.locator("#update-later").click();
  assert.equal(await page.locator("#update-banner").isVisible(), false);
  // Deliberate: Later must not reload the running document at any point in this window.
  await page.waitForTimeout(400);
  assert.equal(
    await page.evaluate(() => performance.timeOrigin),
    timeOrigin,
    "Later must not reload",
  );
  assert.equal(await workerVersion(), baseCache);
  assert.equal(
    await page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting),
    true,
  );

  // Keep the old worker in use while reloading the host tab. Without a
  // second controlled window the browser itself may activate at navigation.
  const keeper = await context.newPage();
  await keeper.goto(url);
  await keeper.waitForSelector("#screen > *");
  const loadsBeforeOpen = await loadCount();
  await page.reload();
  await waitForBanner();
  assert.equal(await workerVersion(), baseCache, "an active opening waits for confirmation");
  await page.locator("#update-now").click();
  await settle(page, nextCache);
  await page.waitForSelector(".host");
  assert.equal(await loadCount(), loadsBeforeOpen + 2, "one navigation and one confirmed reload");
  await keeper.close();
  const cachesAfterUpdate = await page.evaluate(() => caches.keys());
  assert.ok(cachesAfterUpdate.includes(scopedCache(nextCache)));
  assert.ok(
    !cachesAfterUpdate.includes(scopedCache(baseCache)),
    "activation prunes the previous cache",
  );
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.players["1"].name),
    "Alice",
    "the active game survives the confirmed update",
  );

  // The opening check finds a deploy the page never asked about, without the
  // 30-minute throttle the old check waited for.
  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const result = store.dispatch({ type: "newGame", payload: { count: 8 } });

    if (result.status !== "allowed") throw new Error("Could not prepare an inactive window");
  });
  const loadsBeforeCheck = await loadCount();
  publish(thirdCache);
  await page.reload();
  const checkLoadCount = await settle(page, thirdCache);
  await page.waitForSelector(".host");
  const checkLoads = checkLoadCount - loadsBeforeCheck;
  assert.ok(
    checkLoads >= 1 && checkLoads <= 2,
    `the opening check installs without a prompt; loads ${checkLoads}`,
  );
  assert.equal(await page.locator("#update-banner").isVisible(), false);

  // A deploy found while the page stays open waits for the host.
  await seed(7);
  await deploy(fourthCache);
  const loadsBeforeApply = await loadCount();
  // Deliberate: a deploy found while the page stays open must not reload by itself.
  await page.waitForTimeout(500);
  assert.equal(await loadCount(), loadsBeforeApply, "a later deploy does not reload by itself");
  assert.equal(
    await workerVersion(),
    thirdCache,
    "a later deploy does not replace the running code",
  );

  // A page still running the previous page code asks the waiting worker for its
  // save preflight before it sends SKIP_WAITING. The worker answers, so one
  // rollout covers clients that predate the fast-update change.
  assert.deepEqual(
    await page.evaluate(
      () =>
        new Promise((done) => {
          navigator.serviceWorker.getRegistration().then((reg) => {
            const worker = reg && reg.waiting;

            if (!worker) {
              done("no waiting worker");

              return;
            }

            const channel = new MessageChannel();
            const timer = setTimeout(() => done("no reply"), 5000);
            channel.port1.onmessage = (event) => {
              clearTimeout(timer);
              done(event.data);
            };

            worker.postMessage({ type: "PREPARE_UPDATE" }, [channel.port2]);
          });
        }),
    ),
    { ok: true, failed: 0, unconfirmed: 0 },
    "a page on the previous page code still gets a preflight reply",
  );

  // A failed save keeps the active session open and offers a retry.
  await page.evaluate(async () => {
    const { KEY } = (await window.PG_MODULES()).store;
    window.__pgSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === KEY) throw new Error("Quota exceeded");

      return window.__pgSetItem!.call(this, key, value);
    };
  });
  await page.locator('[data-act="menu"]').focus();
  await page.keyboard.press("Enter");
  await page.locator("[data-notes]").fill("Unsaved update note");
  await escapeAndReturnToHost();
  await page.waitForSelector("[data-notes]", { state: "detached" });
  await page.locator("#update-now").click();
  await page.waitForSelector('#update-banner[data-state="saveFailed"]');
  assert.equal(await loadCount(), loadsBeforeApply);
  assert.equal(await workerVersion(), thirdCache);
  assert.notEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.notes),
    "Unsaved update note",
    "a rejected note is still a draft",
  );
  await page.locator('[data-act="menu"]').focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("[data-notes]").inputValue(), "Unsaved update note");
  await escapeAndReturnToHost();
  await page.waitForSelector("[data-notes]", { state: "detached" });
  await page.evaluate(() => {
    if (!window.__pgSetItem) return;
    Storage.prototype.setItem = window.__pgSetItem;
    delete window.__pgSetItem;
  });
  await page.locator("#update-now").click();
  await waitForLoads(page, loadsBeforeApply + 1);
  await page.waitForSelector(".host");
  assert.equal(await workerVersion(), fourthCache);
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.notes),
    "Unsaved update note",
    "retry persists the note before reload",
  );

  // An active sibling tab keeps its session until its host chooses Update.
  const otherTab = await context.newPage();
  await otherTab.goto(url);
  await otherTab.evaluate(() => {
    history.pushState(null, "", "/pocket/sheet");
    dispatchEvent(new PopStateEvent("popstate"));
  });
  await otherTab.waitForSelector(".sheet-page");
  await deploy(fifthCache);
  // The app checks on visibility/online; a background tab does not get a
  // guaranteed updatefound event. Drive the same check the app exposes.
  await otherTab.evaluate(() => window.dispatchEvent(new Event("online")));
  await waitForBanner(otherTab);
  const hostLoads = await loadCount();
  const otherLoads = await loadCount(otherTab);
  // Activation reloads this window, so a Playwright retry can race the hidden
  // banner; the handler itself is the behavior under test.
  await page.evaluate(() => {
    const button = document.getElementById("update-now");

    if (button instanceof HTMLButtonElement) button.click();
  });
  await waitForLoads(page, hostLoads + 1);
  await page.waitForSelector(".host");
  assert.equal(await settle(otherTab, fifthCache), otherLoads, "the active sibling stays open");
  await waitForBanner(otherTab);
  await otherTab.locator("#update-now").click();
  await waitForLoads(otherTab, otherLoads + 1);
  await otherTab.waitForSelector(".sheet-page");
  // Deliberate: both windows get this window to prove each reloads exactly once.
  await page.waitForTimeout(1200);
  assert.equal(await loadCount(), hostLoads + 1, "the applying window reloads exactly once");
  assert.equal(await loadCount(otherTab), otherLoads + 1, "the other window reloads exactly once");
  assert.equal(await workerVersion(), fifthCache, "the new worker controls the reloaded app");
  assert.equal(await workerVersion(otherTab), fifthCache, "every window runs the new worker");
  await otherTab.close();

  // Issue #814: setup and over are not active games, yet a failed save still
  // cancels the update reload and keeps the pending note in the editor.
  const setupPrepared = await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    const result = store.dispatch({ type: "newGame", payload: { count: 8 } });

    return result.status;
  });

  assert.equal(setupPrepared, "allowed", "the setup game is prepared for the update preflight");
  const sixthCache = "pg-static-browsercheck-v6";
  await deploy(sixthCache);
  const setupLoads = await loadCount();
  await page.evaluate(async () => {
    const { KEY } = (await window.PG_MODULES()).store;
    window.__pgSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (key === KEY) throw new Error("Quota exceeded");

      return window.__pgSetItem!.call(this, key, value);
    };
  });
  await page.locator('[data-act="menu"]').focus();
  await page.keyboard.press("Enter");
  await page.locator("[data-notes]").fill("Unsaved setup update note");
  await escapeAndReturnToHost();
  await page.waitForSelector("[data-notes]", { state: "detached" });
  await page.locator("#update-now").click();
  await page.waitForSelector('#update-banner[data-state="saveFailed"]');
  assert.equal(await loadCount(), setupLoads, "a failed setup save keeps the page open");
  assert.equal(await workerVersion(), fifthCache);
  assert.notEqual(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.notes),
    "Unsaved setup update note",
    "a rejected setup note is still a draft",
  );
  await page.locator('[data-act="menu"]').focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator("[data-notes]").inputValue(), "Unsaved setup update note");
  await escapeAndReturnToHost();
  await page.waitForSelector("[data-notes]", { state: "detached" });
  await page.evaluate(() => {
    if (!window.__pgSetItem) return;
    Storage.prototype.setItem = window.__pgSetItem;
    delete window.__pgSetItem;
  });
  const setupLoadsBeforeRetry = await loadCount();
  await page.locator("#update-now").click();
  await waitForLoads(page, setupLoadsBeforeRetry + 1);
  await page.waitForSelector(".host");
  assert.equal(await workerVersion(), sixthCache);
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.notes),
    "Unsaved setup update note",
    "the setup retry persists the note before reload",
  );

  // The pre-#11 client scenario needed the unbundled source tree. The worker
  // protocol it exercised (activation, cache pruning) is covered by
  // src/infrastructure/offline/offline-worker.test.ts, and the game survival of
  // an update is asserted above.
  releaseOverride = null;
}

async function legacyPhoneAcceptance() {
  // Issue #46 — phone acceptance. A blank profile, no config file and no saved
  // bag registry: every screen from setup to the finale is reached by tapping
  // visible controls at 360x640 and 640x360, and each screen keeps its document
  // width and every link/button inside the viewport, unclipped and at least
  // 44x44.
  const auditPhone = async (tab: Page, screen: string, route: string) => {
    await tab.waitForFunction((expected) => document.body.dataset.route === expected, route);

    const detail = await tab.evaluate(() => {
      const viewport = innerWidth;

      const visible = (el: HTMLElement) => {
        const style = getComputedStyle(el);
        const rect = el.getBoundingClientRect();

        return (
          style.display !== "none" &&
          style.visibility !== "hidden" &&
          rect.width > 0 &&
          rect.height > 0
        );
      };

      const describe = (el: HTMLElement) =>
        `${el.tagName.toLowerCase()} ${el.dataset.act || el.dataset.panel || ""} ${(el.textContent || "").trim().slice(0, 24)}`;

      const controls = [
        ...document.querySelectorAll<HTMLElement>(
          '#screen a[href], #screen button, #screen [role="button"]',
        ),
      ].filter(visible);

      const outside = [];
      const undersized = [];
      const clipped = [];

      for (const control of controls) {
        const rect = control.getBoundingClientRect();

        if (rect.left < -0.5 || rect.right > viewport + 0.5)
          outside.push(`${describe(control)} [${Math.round(rect.left)},${Math.round(rect.right)}]`);

        if (Math.round(rect.width) < 44 || Math.round(rect.height) < 44)
          undersized.push(
            `${describe(control)} ${Math.round(rect.width)}x${Math.round(rect.height)}`,
          );

        for (
          let parent = control.parentElement;
          parent && parent !== document.body;
          parent = parent.parentElement
        ) {
          const style = getComputedStyle(parent);

          if (style.overflowX !== "hidden" && style.overflowX !== "clip") continue;
          const box = parent.getBoundingClientRect();

          if (rect.left < box.left - 0.5 || rect.right > box.right + 0.5)
            clipped.push(
              `${describe(control)} clipped by .${String(parent.className).slice(0, 40)}`,
            );
          break;
        }
      }

      return {
        route: document.body.dataset.route,
        viewport,
        scrollWidth: document.documentElement.scrollWidth,
        outside,
        undersized,
        clipped,
      };
    });

    assert.equal(detail.route, route, `${screen}: route`);
    assert.equal(
      detail.scrollWidth <= detail.viewport,
      true,
      `${screen}: horizontal overflow ${JSON.stringify(detail)}`,
    );
    assert.deepEqual(detail.outside, [], `${screen}: controls outside the viewport`);
    assert.deepEqual(detail.undersized, [], `${screen}: controls below 44px`);
    assert.deepEqual(
      detail.clipped,
      [],
      `${screen}: controls clipped by an overflow-hidden ancestor`,
    );
  };

  const fillPhoneSecrets = async (tab: Page) => {
    // The screen opens one obligation at a time, so the helper visits each
    // index item. The pair must include the player who really holds the role
    // named by the block heading; the Drunk-mask editor reuses the same slot,
    // so it must be filled through the heading too.
    const openObligation = async (id: string) => {
      const button = tab.locator(`[data-obligation="${id}"]`);

      if (!(await button.count())) return;
      await button.click();
      await settled(tab);
    };

    const obligationIds = await tab
      .locator("[data-obligation]")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-obligation") || ""));

    for (const id of obligationIds) {
      if (!id) continue;
      await openObligation(id);
      const block = tab.locator(".secrets-info").first();

      if (!(await block.count())) continue;
      const roleSelect = block.locator("select[data-info-role]");

      if (!(await roleSelect.count())) continue;

      const heading = (
        await block
          .locator("h2")
          .innerText()
          .catch(() => "")
      ).trim();

      if (heading.includes(":")) continue;
      const pairA = block.locator('select[data-player^="pair-a"]');
      const pairB = block.locator('select[data-player^="pair-b"]');
      let roleValue = await roleSelect.inputValue();

      if (!roleValue) {
        const firstRole = await roleSelect
          .locator("option")
          .evaluateAll(
            (nodes) =>
              nodes.find(
                (node): node is HTMLOptionElement =>
                  node instanceof HTMLOptionElement && Boolean(node.value),
              )?.value ?? "",
          );

        if (!firstRole) continue;
        await roleSelect.selectOption(firstRole);
        await settled(tab);
        roleValue = firstRole;
      }

      const currentA = await pairA.inputValue();
      const currentB = await pairB.inputValue().catch(() => "");

      if (currentA && currentB) continue;

      const roleText = await roleSelect
        .locator("option:checked")
        .innerText()
        .catch(() => "");

      const options = await pairA.locator("option").evaluateAll((nodes) =>
        nodes.map((node) => ({
          value: node instanceof HTMLOptionElement ? node.value : "",
          text: node.textContent?.trim() ?? "",
        })),
      );

      const trueRole = options.find((option) => option.value && option.text.includes(roleText));
      const first = trueRole?.value ?? options.find((option) => option.value)?.value ?? "";
      const second = options.find((option) => option.value && option.value !== first)?.value ?? "";

      if (first) await pairA.selectOption(first);
      await settled(tab);

      if (second) await pairB.selectOption(second);
      await settled(tab);
    }

    await openObligation("herring");
    const herring = tab.locator("select[data-herring]");

    if (await herring.count()) {
      const good = await herring
        .locator("option")
        .evaluateAll((nodes) =>
          nodes
            .map((node) => (node instanceof HTMLOptionElement ? node.value : ""))
            .filter(Boolean),
        );

      if (good.length) await herring.selectOption(good[0]);
    }
  };

  const finishPhoneNight = async (tab: Page) => {
    for (let guard = 0; guard < 40; guard += 1) {
      if (await tab.locator('[data-act="end-night"]').count()) return;
      const targets = tab.locator("[data-target]:not(:disabled)");

      if (await targets.count()) {
        const mode = await tab.evaluate(async () => {
          const { state } = (await window.PG_MODULES()).store;
          const { currentStep } = (await window.PG_MODULES()).engine;

          return currentStep(state)?.targetMode ?? "one";
        });

        const need = mode === "two" ? 2 : mode === "none" ? 0 : 1;
        const pressed = await tab.locator('[data-target][aria-pressed="true"]').count();
        // Select only the missing targets: a second click on a chosen seat
        // would clear it for a one-target step.
        const free = tab.locator('[data-target]:not(:disabled)[aria-pressed="false"]');

        // The sticky app bar can cover a seat scrolled to the stage top, and a
        // forced mouse click still lands on the bar. Dispatch to the control.
        for (let index = pressed; index < need; index += 1) {
          if (await free.count()) {
            await free.first().evaluate((node) => {
              if (node instanceof HTMLElement) node.click();
            });
          }
        }

        await settled(tab);
      }

      const given = tab.locator("select[data-given]:visible");

      if (await given.count()) {
        const value = await given
          .locator("option")
          .evaluateAll(
            (nodes) =>
              nodes.find(
                (node): node is HTMLOptionElement =>
                  node instanceof HTMLOptionElement && Boolean(node.value),
              )?.value,
          );

        if (value) await given.selectOption(value);
      }

      const complete = tab.locator('[data-act="complete"]:visible');

      if ((await complete.count()) && (await complete.first().isEnabled())) {
        await complete.first().click();
        await tab
          .locator("[data-step-sheet]:visible")
          .waitFor({ timeout: 2000 })
          .catch(() => {});
        await settled(tab);
        const sheetGiven = tab.locator("select[data-given]:visible");

        if (await sheetGiven.count()) {
          const value = await sheetGiven
            .locator("option")
            .evaluateAll(
              (nodes) =>
                nodes.find(
                  (node): node is HTMLOptionElement =>
                    node instanceof HTMLOptionElement && Boolean(node.value),
                )?.value,
            );

          if (value) await sheetGiven.selectOption(value);
        }

        const confirm = tab.locator('[data-act="step-confirm"]:visible');

        if (await confirm.count()) {
          if (await confirm.first().isEnabled()) await confirm.first().click();
          else {
            const blocked = await tab.evaluate(async () => {
              const { state } = (await window.PG_MODULES()).store;
              const { currentStep } = (await window.PG_MODULES()).engine;
              const step = currentStep(state);

              return {
                role: step && (step.roleId || step.system),
                mode: step && step.targetMode,
                blockers: [...document.querySelectorAll("[data-blocker-reason]")].map((node) =>
                  node instanceof HTMLElement ? node.dataset.blockerReason : undefined,
                ),
                given: Boolean(document.querySelector("select[data-given]")),
                pressed: document.querySelectorAll('[data-target][aria-pressed="true"]').length,
                targets: document.querySelectorAll("[data-target]").length,
                phase: state.phase,
                seats: document.querySelectorAll("[data-seat-open]").length,
              };
            });

            throw new Error("phone confirm blocked: " + JSON.stringify(blocked));
          }
        }
      } else {
        await advanceFixtureStep(tab);
      }

      await settled(tab);
    }

    throw new Error("the phone night did not end");
  };

  const walkPhone = async ({ width, height }: { height: number; width: number }) => {
    const label = `phone ${width}x${height}`;

    const context = await browser.newContext({
      viewport: { width, height },
      hasTouch: true,
      isMobile: true,
    });

    // Same test-mode probe as the default context: the walk reads the current
    // step's target mode and the Imp's id, and every transition is still a tap.
    await context.addInitScript(() => {
      // The page resolves this specifier at runtime; the harness never bundles it.
      window.PG_MODULES = () => import(String("/pocket/test-entry.js"));
    });
    const tab = await context.newPage();
    tab.on("pageerror", (error) => errors.push(error.message));

    try {
      const visited: string[] = [];

      const record = async (screen: string, route: string) => {
        await auditPhone(tab, `${label} ${screen}`, route);
        visited.push(screen);
      };

      await tab.goto(url + "table");
      await tab.waitForSelector("[data-setup-board]");
      // No configuration or saved-bag registry: a new profile holds only the
      // language and last-tab preferences before the first interaction.
      assert.deepEqual(
        await tab.evaluate(() => Object.keys(localStorage).sort()),
        ["pg.lang", "pg.nav.play"],
        `${label}: a clean profile holds no config or registry`,
      );
      await record("setup", "table");

      await tab.locator('#screen a[href$="/bag"]:visible').first().click();
      await tab.waitForSelector(".setup");
      await record("bag", "bag");
      await tab.locator(".bag-preset-card [data-apply]").first().click();
      await tab.waitForFunction(() => {
        const deal = document.querySelector('[data-act="deal"]');

        return !(deal instanceof HTMLButtonElement && deal.disabled);
      });
      await tab.locator('[data-act="deal"]').click();
      await tab.waitForSelector(".player-view");
      await record("player", "player");

      for (let guard = 0; guard < 20; guard += 1) {
        const seat = tab.locator("[data-seat]").first();

        if (!(await seat.count())) break;
        await seat.click();
        await tab.waitForSelector(".player-card");
        await tab.locator("#player-name").fill(`Player ${guard + 1}`);
        await tab.locator(".player-save").click();
        await tab.waitForFunction(() => document.querySelector(".player-card") === null);
      }

      assert.equal(await tab.locator("[data-seat]").count(), 0, `${label}: every seat is claimed`);
      await tab.locator('[data-act="to-seat"]').click();
      await tab.waitForSelector(".seat-ring");
      await record("seat", "seat");

      await tab.locator('[data-act="use"]').click();
      await tab.waitForSelector(".secrets");
      await record("secrets", "secrets");
      await fillPhoneSecrets(tab);
      await tab.waitForSelector('[data-act="start"]:not([disabled])');
      await tab.locator('[data-act="start"]').click();
      await tab.waitForSelector('[data-table-dock][data-phase="night"]');
      await record("night", "table");

      await finishPhoneNight(tab);
      await tab.locator('[data-act="end-night"]').click();
      await tab.waitForSelector('[data-table-dock][data-phase="day"]');
      await record("day", "table");

      // The host knows the Imp and executes it, which ends the game in a good
      // victory; the choice is still made through the day card's select.
      const demonId = await tab.evaluate(async () => {
        const { store } = await window.PG_MODULES();

        return (
          Object.values(store.state.players).find((player) => player.roleId === "imp")?.id ?? null
        );
      });

      assert.ok(demonId, `${label}: the dealt bag contains the Imp`);
      assert.equal(
        await tab.locator(`[data-seat-open="${demonId}"]`).count(),
        1,
        `${label}: the Imp is an execution target ${JSON.stringify(
          await tab.evaluate(async () => {
            const { state } = (await window.PG_MODULES()).store;
            const table = document.querySelector("[data-game-table]");
            const box = table?.getBoundingClientRect();

            return {
              phase: state.phase,
              players: Object.keys(state.players).length,
              order: state.order.length,
              seats: document.querySelectorAll("[data-seat-open]").length,
              table: box ? [Math.round(box.width), Math.round(box.height)] : null,
            };
          }),
        )}`,
      );
      await tab.locator(`[data-seat-open="${demonId}"]`).click();
      await tab.waitForSelector("[data-player-sheet]");
      // The sheet opens with a focus move; tapping before it settles can land
      // on the moving surface.
      await settled(tab);
      await tab.locator('[data-act="player-execute"]').click();
      await settled(tab);
      await executeNow(tab);
      await tab.waitForSelector('[data-table-dock][data-phase="over"]');
      await record("result", "table");

      await tab.locator('[data-act="review"]').click();
      await tab.waitForSelector(".host-review");
      await record("review", "table");

      assert.deepEqual(
        visited,
        ["setup", "bag", "player", "seat", "secrets", "night", "day", "result", "review"],
        `${label}: every screen was reached by tapping`,
      );
      assert.equal(
        await tab.evaluate(() => localStorage.getItem("pg.library.v1")),
        null,
        `${label}: no saved bag registry is required`,
      );

      // A played game writes two records of its own: the save and the console's
      // night-step recovery aid. Neither is a configuration the host supplied.
      const OWN_KEYS = [
        "pg.game.v4",
        "pg.lang",
        "pg.stepDraft",
        "pg.guided",
        "pg.nav.play",
        "pg.nav.setup",
        "pg.nav.library",
      ];

      const keys = await tab.evaluate(() => Object.keys(localStorage).sort());
      assert.deepEqual(
        keys.filter((key) => !OWN_KEYS.includes(key)),
        [],
        `${label}: no config key is required`,
      );
      console.log(`${label} acceptance reached: ${visited.join(" -> ")}`);
    } finally {
      await context.close();
    }
  };

  await walkPhone({ width: 360, height: 640 });
  await walkPhone({ width: 640, height: 360 });

  // The Velvet console gaps: the count stepper, the day-help split, the dawn
  // readout, the scheduled and registered badges, the badge source, the
  // victory copy and the minion card dismissal.
  if (
    await page
      .locator("#update-later")
      .isVisible()
      .catch(() => false)
  ) {
    await page.locator("#update-later").click();
  }

  await seed(7, "deal");
  await route("/bag");

  const countBefore = await page.evaluate(
    async () => (await window.PG_MODULES()).store.state.setup.count,
  );

  const acceptCount = (dialog: PageDialog) => dialog.accept();
  page.on("dialog", acceptCount);
  await page.locator('[data-count="1"]').click();
  await page.locator('[data-count="1"]').click();
  page.off("dialog", acceptCount);
  await page.waitForFunction(
    async (expected) => (await window.PG_MODULES()).store.state.setup.count === expected,
    countBefore + 2,
    { timeout: 3000 },
  );

  await seed(7);
  await route("/table");
  await finishNight();
  assert.equal(
    await page.locator("[data-nomination-none]").count(),
    0,
    "the dawn report opens before the nomination readout",
  );
  await page.locator('[data-act="dawn-dismiss"]').click();
  assert.match(
    await page.locator("[data-nomination-none]").innerText(),
    /Номинации нет|No nomination is open|Namizədlik yoxdur/,
  );
  await page.locator('[data-act="day-help"]').click();
  assert.equal(
    await page.locator('[role="dialog"] [data-exec-target]').count(),
    0,
    "day help keeps the generic execution in the dock",
  );
  assert.equal(await page.locator('[role="dialog"] [data-virgin-form]').count(), 1);
  await escapeAndReturnToHost();

  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    store.run((state) => {
      state.players["2"].registeredDead = true;
      state.effects.push(
        {
          id: "browser-scheduled",
          kind: "pukka-death",
          sourceId: "3",
          targetId: "4",
          start: { phase: "night", number: 1 },
          expires: null,
          active: true,
        },
        {
          id: "browser-drunk",
          kind: "drunk",
          sourceId: "2",
          targetId: "5",
          start: { phase: "night", number: 1 },
          expires: null,
          active: true,
        },
      );
    });
  });
  await settled();
  assert.equal(
    await page.locator('[data-seat-open="2"] [data-seat-badge="registered-dead"]').count(),
    1,
    "the ring marks a registered death",
  );
  assert.equal(
    await page.locator('[data-seat-open="4"] [data-seat-badge="scheduled"]').count(),
    1,
    "the ring marks a scheduled death",
  );
  assert.equal(
    await page.locator('[data-seat-open="5"] [data-seat-badge="drunk"]').count(),
    1,
    "the ring marks the drunk seat",
  );
  assert.match(
    (await page.locator('[data-seat-open="5"] [data-seat-badge="drunk"]').textContent()) ?? "",
    /Эмпат|Empath|Empat/,
    "the drunk badge names its source",
  );

  await page.evaluate(async () => {
    const { store } = await window.PG_MODULES();
    store.run((state) => {
      state.phase = "over";
      state.day.execution = { playerId: "7", cause: "execution", at: new Date().toISOString() };
      state.players["7"].roleId = "imp";
      state.winner = { team: "good", reason: "demon-dead", title: "Победа добра" };
    });
  });
  await settled();
  assert.match(
    await page.locator('[data-step="over"] [data-win-reason="demon-dead"]').innerText(),
    /Демон казнён|Demon was executed|Demon edam edildi/,
    "an executed Demon reads as executed",
  );

  page.once("dialog", (dialog) => dialog.accept());
  await page.locator('[data-act="new-game"]').click();
  await page.locator('[data-act="new-game"]').click();
  await page.waitForURL(/\/bag/);
  await route("/table");
  assert.equal(await page.locator('[data-step="over"]').count(), 0, "the finished table is gone");
  assert.equal(
    await page.evaluate(async () => (await window.PG_MODULES()).store.state.order.length),
    8,
    "the new game starts from the default bag",
  );

  await seed(7, "deal");
  await route("/table");
  const dealLabels = await page.locator(".host-card a.btn").allTextContents();
  assert.equal(
    new Set(dealLabels).size,
    dealLabels.length,
    "the deal screen does not repeat one return action",
  );

  await seed(7);
  await route("/table");
  await page.locator('[data-act="complete"]').click();
  const cardButton = page.locator('[data-act="show-info"]');

  if (await cardButton.count()) {
    await cardButton.click();
    await hideAndReturnToHost();
    await page.waitForSelector('[data-act="step-confirm"]');
    await escapeAndReturnToHost();
  }

  await seed(7);
  await route("/table");
  assert.equal(
    await page.locator('[data-table-dock] [data-act="undo"]').count(),
    1,
    "the dock owns one undo control",
  );
  assert.match(
    await page.locator('[data-act="reset-step"]').innerText(),
    /Очистить выбор|Clear selection|Seçimi təmizlə/i,
    "the draft reset is not labelled as undo",
  );

  while (!(await page.locator('[data-table-dock] [data-act="skip"]').count())) {
    await advanceFixtureStep();
  }

  const stepBeforeUndo = await stepRole();
  await page.locator('[data-act="skip"]').click();
  await settled();
  assert.notEqual(await stepRole(), stepBeforeUndo, "skip advances the night");
  await page.locator('[data-table-dock] [data-act="undo"]').click();
  await settled();
  assert.equal(await stepRole(), stepBeforeUndo, "the dock undo restores the step");
  await openTableMenu();
  assert.equal(
    await page.locator('[data-menu] [data-act="undo"]').count(),
    0,
    "the table menu does not repeat undo",
  );
  await page.locator('[data-act="close"]:visible').first().click();

  // States r1039: a corpse can be executed without another death. Both the
  // mobile and desktop dock must offer the same command as the engine.
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await seed(7);
    await route("/table");
    await finishNight();
    await page.locator('[data-act="dawn-dismiss"]').click();
    await page.evaluate(async () => {
      const { store } = await window.PG_MODULES();

      const result = store.dispatch({
        id: "browser-corpse-" + crypto.randomUUID(),
        type: "manualCorrection",
        payload: {
          change: { kind: "alive", playerId: "2", value: false, reason: "Execution regression" },
        },
      });

      if (result.status !== "allowed") throw new Error(JSON.stringify(result));
    });
    await page.locator('[data-seat-open="2"]').click();
    await page.waitForSelector("[data-player-sheet]");
    await page.locator('[data-act="player-execute"]').click();
    const executeCorpse = page.locator('[data-table-dock] [data-act="execute"]');
    assert.equal(await executeCorpse.isEnabled(), true, width + "px: corpse execution enabled");
    await executeNow();

    const execution = await page.evaluate(async () => {
      const { state } = (await window.PG_MODULES()).store;

      return {
        playerId: state.day.execution?.playerId,
        deathId: state.day.execution?.deathId,
        alive: state.players["2"].alive,
        ended: state.day.ended,
      };
    });

    assert.deepEqual(execution, { playerId: "2", deathId: null, alive: false, ended: true });
    await overflow();
    await page.screenshot({ path: join(screenshots, `corpse-execution-${width}.png`) });
  }

  // A dead Evil Twin whose ability the Vigormortis retains still owes the
  // Storyteller's partner choice. The dock must offer an actionable gate at the
  // table (390 px), not an inert button or a menu-only correction.
  {
    const width = 390;
    await page.setViewportSize({ width, height: 900 });
    await seedRetainedTwinNight();
    await route("/table");
    await page.locator('[data-act="end-night"]').click();
    await page.waitForSelector('[data-act="choose-twin-partner"]');
    assert.match(
      (await page.locator("[data-table-dock]").innerText()) ?? "",
      /Выберите партнёра Злого Близнеца|Choose the Evil Twin|Pis Əkizin tərəfdaşını/,
      width + "px: the gate explains the missing partner",
    );
    await page.locator('[data-act="choose-twin-partner"]').click();
    const twinSelect = page.locator('[role="dialog"] [data-correct="twin-value"]');
    await twinSelect.waitFor();

    const options = await twinSelect
      .locator("option")
      .evaluateAll((list) =>
        list.map((option) => (option instanceof HTMLOptionElement ? option.value : "")),
      );

    assert.ok(
      options.includes("5"),
      width + "px: the dead opposite-alignment player is a legal partner",
    );
    await twinSelect.selectOption("5");
    await page
      .locator('[data-correct="reason"]')
      .fill("Browser regression: the retained Twin's partner");
    await page.locator('[data-act="apply-correction"]').click();
    await page.waitForFunction(
      async () => {
        const { state } = (await window.PG_MODULES()).store;

        return state.setup.evilTwinGoodPlayerId === "5" && state.setup.evilTwinPlayerId === "6";
      },
      null,
      { timeout: 3000 },
    );

    for (const [recipient, partner, role] of [
      ["5", "6", "eviltwin"],
      ["6", "5", "artist"],
    ] as const) {
      await page.locator('[data-act="complete"]').click();
      await page.locator('[data-act="show-step-reveal"]').click();
      const card = page.locator("[data-player-card]");
      await card.waitFor();
      assert.match(
        await card.locator("[data-reveal-recipient]").innerText(),
        new RegExp("Player " + recipient),
      );
      assert.match(
        await card.locator('[data-reveal-part="player"]').innerText(),
        new RegExp("Player " + partner),
      );
      assert.equal(
        await card.locator('[data-reveal-part="role"] [data-role-token="' + role + '"]').count(),
        1,
      );
      await hideAndReturnToHost();
      await card.waitFor({ state: "detached" });
      await page.locator('[data-act="complete"]').click();
      await page.locator('[data-act="step-confirm"]').click();
    }

    await page.locator('[data-act="end-night"]').click();
    await page.waitForFunction(
      async () => (await window.PG_MODULES()).store.state.phase === "day",
      null,
      { timeout: 3000 },
    );
    assert.equal(
      await page.locator('[data-table-dock][data-phase="day"]').count(),
      1,
      width + "px: the night ends after both private introductions",
    );
    await overflow();
    await page.screenshot({ path: join(screenshots, `retained-twin-${width}.png`) });
  }
}

// Two-level contextual navigation: primary sections stay reachable, the second
// row follows the active section and game phase, the phase stays visible, one
// dropdown carries RU/AZ/EN, the last tab of each section is remembered, and
// public handoff routes keep no host navigation.
async function navigationArchitecture() {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.evaluate(() => {
    for (const key of ["pg.nav.play", "pg.nav.setup", "pg.nav.library"]) {
      localStorage.removeItem(key);
    }
  });
  await seed(7, "deal");
  await route("/bag");
  await page.waitForSelector(".setup");
  const primary = page.locator("[data-primary-nav]");
  assert.equal(await primary.isVisible(), true, "desktop shows the primary section row");
  assert.equal(await primary.locator("a").count(), 4, "four primary sections are always present");
  assert.equal(
    await page.locator("[data-app-bar-toggle]").isVisible(),
    false,
    "the mobile section switcher hides on desktop",
  );
  assert.equal(
    await page.locator("header [data-game-phase]").count(),
    0,
    "the header carries no phase status",
  );
  const language = page.locator("header .lang-switch");
  assert.equal(await language.count(), 1, "the header carries one language dropdown");
  assert.deepEqual(
    await language
      .locator("option")
      .evaluateAll((nodes) => nodes.map((node) => node.getAttribute("value"))),
    ["ru", "az", "en"],
    "the dropdown lists RU, AZ and EN",
  );

  const headerLayout = await page.evaluate(() => {
    const header = document.querySelector("header");
    const nav = header?.querySelector("[data-primary-nav]");
    const select = header?.querySelector(".lang-switch");

    if (!header || !nav || !select) return null;
    const navBox = nav.getBoundingClientRect();
    const selectBox = select.getBoundingClientRect();

    return { width: innerWidth, navLeft: navBox.left, selectRight: selectBox.right };
  });

  assert.ok(headerLayout, "desktop header exposes the primary nav and language select");
  assert.ok(
    headerLayout!.selectRight >= headerLayout!.width - 24,
    "the language dropdown sits at the right edge",
  );
  assert.ok(
    headerLayout!.navLeft > headerLayout!.width / 2,
    "the primary sections are pressed to the right edge with the language control",
  );
  assert.equal(
    await page.locator("header a[href$='/help']").count(),
    0,
    "Help lives in the Library tabs, not the primary bar",
  );
  assert.equal(
    /v\d+\.\d+\.\d+/.test(await page.locator("header").first().innerText()),
    false,
    "the application version leaves the header",
  );

  const brandSubtitle = (await page.locator(".setup-brand small").innerText())
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

  assert.match(brandSubtitle, /Trouble Brewing/i, "the brand subtitle keeps the script name");

  // Preparation owns roles, names, seats and secrets, once each.
  const setupTabs = page.locator("[data-app-context] a");
  assert.equal(await setupTabs.count(), 4, "preparation shows four contextual tabs");

  const setupHrefs = await setupTabs.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("href") || ""),
  );

  assert.deepEqual(
    setupHrefs.map((href) => href.replace(/^.*\//, "")),
    ["bag", "player", "seat", "secrets"],
    "preparation tabs follow the setup order",
  );
  assert.equal(new Set(setupHrefs).size, setupHrefs.length, "setup tabs carry no duplicate route");
  assert.match(
    await page.locator('[data-app-context] a[href$="/player"]').innerText(),
    /имена|names|adlar/i,
    "the preparation player tab is labelled Names",
  );
  assert.equal(
    await page.locator('[data-app-context] a[href$="/bag"]').getAttribute("aria-current"),
    "page",
    "the active preparation tab is current",
  );

  // Remember the last setup tab and restore it from the primary section link.
  await page.locator('[data-app-context] a[href$="/seat"]').click();
  await page.waitForSelector('body[data-route="seat"]');
  await page.locator("header .setup-brand").click();
  await page.waitForSelector('body[data-route="home"]');
  assert.match(
    (await primary.locator("a").nth(2).getAttribute("href")) ?? "",
    /\/seat$/,
    "the setup section link restores its last tab",
  );

  // Library remembers its own last tab; reference has no second language control.
  await primary.locator("a").nth(3).click();
  await page.waitForSelector("body[data-route='sheet']");
  await page.locator('[data-app-context] a[href$="/reference"]').click();
  await page.waitForSelector('body[data-route="reference"]');
  assert.equal(
    await page.locator("header .lang-switch").count(),
    1,
    "reference uses the header dropdown",
  );
  assert.equal(
    await page.locator("article [data-lang]").count(),
    0,
    "reference repeats no language control of its own",
  );
  await page.locator("header .setup-brand").click();
  await page.waitForSelector('body[data-route="home"]');
  assert.match(
    (await primary.locator("a").nth(3).getAttribute("href")) ?? "",
    /\/reference$/,
    "the library section link restores its last tab",
  );
  assert.match(
    await page.locator("main footer").innerText(),
    /Grimoria v\d+\.\d+\.\d+/,
    "the version lives in the footer",
  );

  // A remembered setup tab that belongs to another phase falls back safely.
  await primary.locator("a").nth(2).click();
  await page.waitForSelector('body[data-route="seat"]');
  await page.locator('[data-app-context] a[href$="/player"]').click();
  await page.waitForSelector('body[data-route="player"]');
  assert.equal(
    await page.locator("[data-primary-nav]").count(),
    0,
    "the player handoff keeps its minimal header and no host navigation",
  );
  await seed(7);
  await route("/table");
  await page.waitForSelector(".host");
  const playTabs = page.locator("[data-app-context] a");

  const playHrefs = await playTabs.evaluateAll((nodes) =>
    nodes.map((node) => node.getAttribute("href") || ""),
  );

  assert.deepEqual(
    playHrefs.map((href) => href.replace(/^.*\//, "")),
    ["table", "intel", "player"],
    "active play shows table, notebook and player handoff",
  );
  assert.equal(
    await page.locator('[data-app-context] a[href$="/table"]').getAttribute("aria-current"),
    "page",
    "the table tab is current",
  );
  assert.match(
    await page.locator('[data-app-context] a[href$="/player"]').innerText(),
    /игрок|player|oyunçu/i,
    "the active play handoff tab is labelled Player",
  );
  assert.match(
    (await primary.locator("a").nth(2).getAttribute("href")) ?? "",
    /\/bag$/,
    "a setup tab invalid for the active phase falls back to the setup default",
  );

  // Play remembers its last tab; the notebook keeps its own header.
  await page.locator('[data-app-context] a[href$="/intel"]').click();
  await page.waitForSelector('body[data-route="intel"]');
  assert.equal(
    await page.locator("[data-app-bar-toggle]").count(),
    0,
    "the player notebook keeps its own header",
  );
  await page.goto(url);
  await page.waitForSelector('body[data-route="home"]');
  assert.match(
    (await primary.locator("a").nth(1).getAttribute("href")) ?? "",
    /\/intel$/,
    "the play section link restores the notebook tab",
  );

  // Phone layout: stable header, section switcher, contextual tabs and 44 px targets.
  await page.setViewportSize({ width: 390, height: 844 });
  await route("/table");
  await page.waitForSelector(".host");
  assert.equal(await primary.isVisible(), false, "inline sections collapse on phones");
  assert.equal(await page.locator("[data-app-bar-toggle]").isVisible(), true);
  assert.equal(
    await page.locator("[data-app-bar-toggle] svg").count(),
    1,
    "the phone menu trigger is a burger icon",
  );
  assert.equal(
    (await page.locator("[data-app-bar-toggle]").innerText()).trim(),
    "",
    "the phone menu trigger carries no select-like label",
  );
  assert.equal(
    await page.locator("header [data-game-phase]").count(),
    0,
    "the phone header carries no phase status",
  );
  assert.equal(await page.locator("[data-app-context]").isVisible(), true);
  assert.equal(await page.locator("header .lang-switch").isVisible(), true);
  await overflow();

  const mobileTabHeights = await page
    .locator("[data-app-context] a")
    .evaluateAll((nodes) => nodes.map((node) => node.getBoundingClientRect().height));

  assert.ok(
    mobileTabHeights.every((height) => height >= 44),
    "contextual tabs keep the 44 px touch target",
  );
  await page.locator("[data-app-bar-toggle]").click();
  await page.locator("[data-app-bar-menu]").waitFor({ state: "visible" });
  assert.equal(
    await page.locator("[data-app-bar-menu] a").count(),
    4,
    "the phone panel lists the four primary sections",
  );
  await escapeAndReturnToHost();
  assert.equal(await page.locator("[data-app-bar-menu]").isVisible(), false);
  await page.locator("header .lang-switch").selectOption("en");
  await page.waitForFunction(() => document.documentElement.lang === "en");

  await page.setViewportSize({ width: 320, height: 568 });
  await route("/table");
  await page.waitForSelector(".host");
  await overflow();
  assert.equal(await page.locator("[data-app-context]").isVisible(), true);

  await page.setViewportSize({ width: 768, height: 900 });
  await route("/table");
  await page.waitForSelector(".host");
  assert.equal(await primary.isVisible(), true, "tablet shows the inline primary row");
  assert.equal(await page.locator("[data-app-bar-toggle]").isVisible(), false);

  // The legacy help and demo screens share the same header model.
  await page.setViewportSize({ width: 390, height: 844 });

  for (const path of ["/help", "/demo"]) {
    await route(path);
    await page.waitForSelector("#screen > *");
    await page.locator("header .lang-switch").waitFor();
    assert.equal(
      await page.locator("[data-game-phase]").count(),
      0,
      `${path} carries no phase status`,
    );
    assert.equal(
      (await page.locator("[data-app-context]").count()) > 0,
      path === "/help",
      `${path} shows contextual tabs only inside a section`,
    );
  }

  await route("/help");
  await page.waitForSelector("#screen > *");
  await page.locator("header .lang-switch").waitFor();
  assert.equal(
    (
      (await page.locator('[data-app-context] a[aria-current="page"]').getAttribute("href")) ?? ""
    ).endsWith("/help"),
    true,
    "help is the current Library tab",
  );
  await page.locator("header .lang-switch").selectOption("ru");
  await page.waitForFunction(() => document.documentElement.lang === "ru");
  assert.equal(
    new URL(page.url()).pathname.endsWith("/help"),
    true,
    "the header language change keeps the help route",
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await overflow();
}

async function compactStorytellerDock() {
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    // Leave the previous case’s table first: its open step sheet is
    // intentionally retained on same-route navigation. Start a new fixture
    // from the bag, as other table playthrough cases do.
    await route("/bag");
    await page.locator("[role=dialog]").waitFor({ state: "detached" });
    await seed(7);
    await route("/table");

    for (const lang of ["ru", "en", "az"] as const) {
      await page.locator(".lang-switch").selectOption(lang);
      await page.waitForFunction((language) => document.documentElement.lang === language, lang);
      setUiLang(lang);
      const dock = page.locator("[data-table-dock]");
      const menu = dock.locator('[data-act="menu"]');
      const phase = dock.locator("[data-dock-phase]");
      console.log(width, lang, "dock height", (await dock.boundingBox())?.height);
      assert.equal((await menu.innerText()).trim(), t("menu"), "table menu has visible label");
      assert.equal((await phase.innerText()).trim(), t("night") + " 1", "only active phase shown");
      assert.ok(
        !(await dock.innerText()).includes(t("ui.aliveCount") + " 7"),
        "counts not in permanent dock",
      );
      const hint = await dock.locator("[data-dock-hint]").innerText();
      assert.doesNotMatch(hint, /\d+\s*\/\s*\d+/, "progress fraction not in dock");

      const controls = await dock
        .locator('[data-act="undo"], [data-act="redo"], [data-act="roster"], [data-act="menu"]')
        .evaluateAll((elements) =>
          elements.map((element) => {
            const { width, height, x, y } = element.getBoundingClientRect();

            return { width, height, x, y };
          }),
        );

      assert.ok(
        controls.every((rect) => rect.width >= 44 && rect.height >= 44),
        "touch targets remain accessible",
      );
      assert.ok(
        controls.every((rect) => rect.x >= 0 && rect.x + rect.width <= width),
        "controls fit width",
      );
      await dock.locator('[data-act="roster"]').click();
      assert.equal(
        (await page.locator("[data-roster-counts]").innerText()).trim(),
        t("ui.aliveCount") + " 7 · " + t("ui.deadCount") + " 0",
      );
      await page.keyboard.press("Escape");
      await page.locator("[data-roster]").waitFor({ state: "detached" });
      await menu.click();
      await page.locator("[data-menu]").waitFor();
      await page.keyboard.press("Escape");
      await page.locator("[data-menu]").waitFor({ state: "detached" });
      await overflow();
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await finishNight();
  assert.equal((await page.locator("[data-dock-phase]").innerText()).trim(), t("day") + " 1");
  await page.locator(".lang-switch").selectOption("en");
  await page.waitForFunction(() => document.documentElement.lang === "en");
  assert.equal((await page.locator("[data-dock-phase]").innerText()).trim(), "Day 1");
  assert.equal(await page.locator('[data-act="end-day"]').isVisible(), true);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}

async function travellerExileOnce() {
  await page.setViewportSize({ width: 390, height: 844 });
  await inStorytellerLanguage("ru");

  const seeded = await page.evaluate(async () => {
    const { model, engine, store } = await window.PG_MODULES();
    const game = model.createGame(5);
    const assignment = { 1: "chef", 2: "empath", 3: "monk", 4: "poisoner", 5: "imp" };
    game.setup.roles = Object.values(assignment);
    game.setup.bluffs = [];
    const dealt = engine.dealGame(game, { assignment });

    if (!dealt.ok) return dealt;
    game.order.forEach((id) => {
      game.players[id].name = "P" + id;
      game.players[id].claimed = true;
    });
    engine.autoSecrets(game);
    game.phase = "day";
    game.day = {
      number: 1,
      morning: [],
      nominations: [],
      activeNominationId: null,
      execution: null,
      ended: false,
      open: true,
    };
    const replaced = store.replaceState(game);

    if (!replaced.ok) return replaced;

    return store.dispatch({
      type: "addTraveller",
      payload: { roleId: "beggar", alignment: "good", name: "Guest" },
    });
  });

  assert.equal("status" in seeded && seeded.status, "allowed", JSON.stringify(seeded));
  await route("/table");
  await page.locator('[data-seat-open="t1"]').click();
  await page.locator("[data-exile-outcome]").selectOption("failed");
  page.once("dialog", (dialog) => dialog.accept());
  await page.locator('[data-act="exile-traveller"]').click();
  await page.locator("[data-traveller-exile]").waitFor({ state: "hidden" });

  async function assertRepeatRejected() {
    await page.locator('[data-seat-open="t1"]').click();
    await page.locator("[data-exile-outcome]").selectOption("death");
    page.once("dialog", (dialog) => dialog.accept());
    await page.locator('[data-act="exile-traveller"]').click();
    const alert = page.locator('[data-traveller-exile] [role="alert"]');
    await alert.waitFor();
    assert.match(await alert.innerText(), /уже пытались изгнать/);

    const result = await page.evaluate(async () => {
      const { store } = await window.PG_MODULES();

      return {
        alive: store.state.players.t1.alive,
        execution: store.state.day.execution,
        attempted: store.state.log.filter(
          (l) => l.case === "traveller-exile" && l.playerId === "t1",
        ).length,
      };
    });

    assert.deepEqual(result, { alive: true, execution: null, attempted: 1 });
  }

  await assertRepeatRejected();
  await page.goto(url);
  await route("/table");
  await page.waitForSelector('[data-seat-open="t1"]');
  await assertRepeatRejected();
}

async function partituraFlag(on: boolean) {
  await page.evaluate((enabled) => {
    if (enabled) localStorage.setItem("pg.ui.partitura", "1");
    else localStorage.removeItem("pg.ui.partitura");
  }, on);
}

async function restorePartituraFlag(saved: string | null) {
  await page.evaluate((value) => {
    if (value === null) localStorage.removeItem("pg.ui.partitura");
    else localStorage.setItem("pg.ui.partitura", value);
  }, saved);
}

async function partituraBoot(path = "/table") {
  await partituraFlag(true);
  await page.goto(new URL(path.replace(/^\//, ""), url).href);
  await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
  await page.waitForFunction((route) => document.body.dataset.route === route, path.slice(1));
  await settled();
}

async function partituraOpenMenu() {
  if (await page.locator("[data-menu]").count()) return;
  await page.locator('[data-act="menu"]:visible').click();
  await page.waitForSelector("[data-menu]");
}

async function partituraAdvanceSystemSteps() {
  for (let i = 0; i < 4; i += 1) {
    const current = await page.evaluate(async () => {
      const { store, engine } = await window.PG_MODULES();
      const step = engine.currentStep(store.state);

      return step ? { key: step.key, roleId: step.roleId ?? null } : null;
    });

    if (!current || current.roleId) return current;
    await page.locator('[data-act="complete"]').click();
    await page.waitForFunction(async (key) => {
      const { store } = await window.PG_MODULES();

      return store.state.night.queue.find((entry) => entry.key === key)?.done === true;
    }, current.key);
    await settled();
  }

  return null;
}

async function closePartituraDialog() {
  const close = page.locator('[role="dialog"] [data-act="close"]').last();

  if (await close.count()) await close.click();
  else await page.keyboard.press("Escape");
  await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  await settled();
}

async function partituraTableNight() {
  const saved = await page.evaluate(() => localStorage.getItem("pg.ui.partitura"));

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await partituraBoot();
    await seed(7);
    await page.waitForSelector("[data-partitura-table]");
    assert.equal(await page.locator("main").count(), 1, "one main landmark");
    assert.equal(await page.locator("h1").count(), 1, "one h1 heading");
    assert.equal(
      await page.locator('[data-ui="partitura"] [role="status"]').count(),
      1,
      "one polite live region",
    );
    assert.equal(await page.locator('[data-console="table"]').count(), 0, "no classic console");
    assert.equal(await page.locator("[data-table-seat]").count(), 7, "seven seats render");
    assert.equal(await page.locator("[data-table-tools]").count(), 1, "tools bar renders");
    assert.equal(await page.locator("[data-table-room-head]").count(), 1, "room header renders");
    assert.equal(await page.locator("[data-table-mode-hint]").count(), 1, "mode hint renders");
    assert.equal(await page.locator("[data-partitura-table-cue]").count(), 1, "cue strip renders");
    assert.equal(await page.locator("[data-table-grid]").count(), 1, "table grid renders");
    assert.equal(await page.locator("[data-table-board-col]").count(), 1, "board column renders");
    assert.equal(await page.locator("[data-table-podium-col]").count(), 1, "podium column renders");
    assert.equal(await page.locator("[data-table-podium-head]").count(), 1, "podium head renders");
    assert.equal(await page.locator("[data-table-podium-tools]").count(), 1, "podium tools render");
    assert.equal(await page.locator("[data-table-log-preview]").count(), 1, "log preview renders");
    assert.equal(await page.locator("[data-table-guidance]").count(), 1, "step guidance renders");
    assert.match(
      (await page.locator("#table-title").innerText()).trim(),
      /^(Night|Ночь|Gecə) 1$/,
      "the room title names the night",
    );
    assert.equal(await page.locator('[data-act="menu"]').count(), 1);
    assert.equal(await page.locator('[data-act="roster"]').count(), 1);
    assert.equal(
      await page.locator('[data-act="table-rule"]').count(),
      0,
      "a system step has no role sheet",
    );
    await partituraAdvanceSystemSteps();
    assert.equal(await page.locator('[data-act="table-rule"]').count(), 1);
    assert.equal(await page.locator("[data-traveller-exile]").count(), 0, "night has no exile");
    assert.equal(
      await page.locator("[data-table-queue-item]").count(),
      await page.evaluate(async () => (await window.PG_MODULES()).store.state.night.queue.length),
      "every queued step is listed",
    );

    const first = await page.evaluate(async () => {
      const { engine, store } = await window.PG_MODULES();
      const step = engine.currentStep(store.state);

      return step ? { key: step.key, role: step.roleId ?? step.system ?? null } : null;
    });

    assert.equal(first?.role, "poisoner", "the first wake is the Poisoner");
    const actorClass = (await page.locator('[data-table-seat="6"]').getAttribute("class")) ?? "";
    assert.match(actorClass, /\bis-actor\b/, "the actor seat is highlighted");

    const doneBefore = await page.evaluate(async () => {
      const { store } = await window.PG_MODULES();

      return store.state.night.queue.filter((entry) => entry.done).length;
    });

    await page.locator('[data-table-seat="2"]').click();
    const selectedClass = (await page.locator('[data-table-seat="2"]').getAttribute("class")) ?? "";
    assert.match(selectedClass, /\bis-selected\b/, "the chosen target is highlighted");
    assert.equal(
      await page.locator('[data-table-seat="2"] [data-table-seat-flag]').innerText(),
      "✓",
      "a selected target carries a visible marker",
    );
    await page.locator('[data-act="complete"]').click();
    await page.waitForFunction(async (key) => {
      const { store } = await window.PG_MODULES();
      const step = store.state.night.queue.find((entry) => entry.key === key);

      return step?.done === true;
    }, first?.key);
    await settled();
    assert.equal(
      await page.evaluate(async () => {
        const { store } = await window.PG_MODULES();

        return store.state.night.queue.filter((entry) => entry.done).length;
      }),
      doneBefore + 1,
      "the first step completes through completeNightStep",
    );

    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await settled();
      await overflow();
      assert.equal(
        await page.locator("[data-table-log-preview]").isVisible(),
        width >= 960,
        `log preview visibility matches the ${width}px layout`,
      );
    }

    await page.emulateMedia({ reducedMotion: "reduce" });

    const reducedMotion = await page.evaluate(() => {
      const seat = document.querySelector("[data-table-seat]");

      return seat ? getComputedStyle(seat).transitionDuration : "";
    });

    assert.ok(reducedMotion === "0s", "reduced motion removes seat transitions");
    await page.emulateMedia({ reducedMotion: "no-preference" });

    await page.locator('[data-table-seat="2"]').focus();

    const focusOutline = await page.evaluate(() => {
      const active = document.activeElement;

      if (!(active instanceof HTMLElement)) return "";
      const style = getComputedStyle(active);

      return `${style.outlineStyle}|${style.outlineWidth}`;
    });

    assert.notEqual(focusOutline, "none|0px", "a focused seat shows a visible focus ring");

    await page.setViewportSize({ width: 390, height: 844 });
    await page.screenshot({ path: join(screenshots, "partitura-table-night-390.png") });

    const titles: string[] = [];

    for (const lang of ["en", "az", "ru"]) {
      await page.evaluate((code) => localStorage.setItem("pg.lang", code), lang);
      await page.reload();
      await page.waitForFunction((code) => document.documentElement.lang === code, lang);
      await page.waitForSelector("[data-partitura-table]");
      const title = (await page.locator("#table-title").innerText()).trim();
      titles.push(title);
      const hint = await page.locator("[data-table-mode-hint]").innerText();
      assert.equal(hint.includes("partitura."), false, `the ${lang} mode hint is translated`);
      assert.equal(await page.locator("[data-table-room-head]").count(), 1);
    }

    assert.equal(new Set(titles).size, 3, "the room title is localized in all three languages");

    // Flag off keeps the classic table unchanged.
    await partituraFlag(false);
    await page.goto(new URL("table", url).href);
    await page.waitForSelector('[data-console="table"]');
    assert.equal(await page.locator('[data-ui="partitura"]').count(), 0, "flag off is classic");
    assert.equal(await page.locator("[data-game-table]").count(), 1, "classic ring renders");
    await page.waitForSelector("[data-seat-open]");
  } finally {
    await restorePartituraFlag(saved);
  }
}

async function partituraTableDay() {
  const saved = await page.evaluate(() => localStorage.getItem("pg.ui.partitura"));

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await partituraBoot();
    await seedSnvDayTable();
    await page.waitForSelector("[data-partitura-table-day]");
    assert.equal(await page.locator("[data-table-seat]").count(), 10, "ten seats render");
    assert.equal(
      await page.locator("[data-table-room-head]").count(),
      1,
      "day room header renders",
    );
    assert.equal(await page.locator("[data-table-mode-hint]").count(), 1, "day mode hint renders");
    assert.equal(await page.locator("[data-table-day-cue]").count(), 1, "day cue strip renders");
    assert.equal(await page.locator("[data-table-grid]").count(), 1, "day grid renders");
    assert.equal(
      await page.locator("[data-table-board-col]").count(),
      1,
      "day board column renders",
    );
    assert.equal(
      await page.locator("[data-table-podium-col]").count(),
      1,
      "day podium column renders",
    );
    assert.equal(
      await page.locator("[data-table-podium-tools]").count(),
      1,
      "day podium tools render",
    );
    assert.equal(
      await page.locator("[data-table-log-preview]").count(),
      1,
      "day log preview renders",
    );
    assert.match(
      (await page.locator("#table-title").innerText()).trim(),
      /^(Day|День|Gün) 1$/,
      "the day room title names the day",
    );
    assert.equal(await page.locator("[data-table-vote-row]").count(), 10, "vote notes cover seats");
    assert.equal(
      await page.locator("[data-partitura-day-help]").count(),
      1,
      "day-help forms render",
    );
    assert.equal(await page.locator("[data-traveller-exile]").count(), 0, "no traveller exile yet");

    await page.locator('[data-table-vote-count="2"]').fill("3");
    await page.locator('[data-table-vote-save="2"]').click();
    await page.waitForFunction(
      async () => (await window.PG_MODULES()).store.state.day.voteCounts?.["2"] === 3,
    );
    await page.locator('[data-table-vote-count="2"]').fill("99");
    assert.equal(
      await page.locator('[data-table-vote-save="2"]').isDisabled(),
      true,
      "an out-of-range vote note cannot be saved",
    );
    assert.equal(
      await page.evaluate(
        async () => (await window.PG_MODULES()).store.state.day.voteCounts?.["2"],
      ),
      3,
      "the saved count stays unchanged",
    );

    await partituraOpenMenu();
    await page.locator('[data-act="add-traveller"]').click();
    await page.waitForSelector("[data-traveller-dialog]");
    await page.locator("[data-traveller-role]").selectOption("beggar");
    await page.locator("[data-traveller-alignment]").selectOption("evil");
    await page.locator("[data-traveller-name]").fill("Day Guest");
    await page.locator('[data-act="traveller-add"]').click();
    await page.locator("[data-traveller-dialog]").waitFor({ state: "detached" });

    const travellerId = await page.evaluate(async () => {
      const { store } = await window.PG_MODULES();

      const player = Object.values(store.state.players).find(
        (candidate) => candidate.roleId === "beggar",
      );

      return player
        ? {
            id: player.id,
            name: player.name,
            alive: player.alive,
            count: Object.keys(store.state.players).length,
          }
        : null;
    });

    assert.deepEqual(travellerId, { id: "t1", name: "Day Guest", alive: true, count: 11 });

    await page.locator('[data-table-seat="t1"]').click();
    await page.waitForSelector('[data-table-seat-panel="t1"]');
    assert.equal(await page.locator("[data-traveller-exile]").count(), 1, "day offers exile");
    await page.locator("[data-exile-outcome]").selectOption("failed");
    page.once("dialog", (dialog) => dialog.accept());
    await page.locator('[data-act="exile-traveller"]').click();
    await page.waitForFunction(async () => {
      const { store } = await window.PG_MODULES();

      return (
        store.state.day.execution === null &&
        store.state.log.some((entry) => entry.case === "traveller-exile" && entry.playerId === "t1")
      );
    });
    await page.locator("[data-traveller-exile]").waitFor({ state: "detached" });

    await page.locator("[data-table-execute-target]").selectOption("3");

    const targetClass = (await page.locator('[data-table-seat="3"]').getAttribute("class")) ?? "";

    assert.match(targetClass, /\bis-selected\b/, "the selected execution target is highlighted");
    assert.equal(
      await page.locator('[data-table-seat="3"]').getAttribute("data-execution-target"),
      "true",
      "the execution target carries its state",
    );
    await page.locator('[data-act="execute"]').click();
    await page.waitForFunction(
      async () => (await window.PG_MODULES()).store.state.day.execution?.playerId === "3",
    );
    await page.locator('[data-act="end-day"]').waitFor();

    const deadClass = (await page.locator('[data-table-seat="3"]').getAttribute("class")) ?? "";

    assert.match(deadClass, /\bis-dead\b/, "the executed seat is marked dead");
    assert.equal(
      await page.locator('[data-table-seat="3"]').getAttribute("data-ghost-vote"),
      "ready",
      "the executed victim still has a ghost vote",
    );

    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await settled();
      await overflow();
    }

    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('[data-act="end-day"]').click();
    await page.waitForFunction(async () => (await window.PG_MODULES()).store.state.phase !== "day");
    await settled();

    for (const width of [320, 390, 768, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await settled();
      await overflow();
    }
  } finally {
    await restorePartituraFlag(saved);
  }
}

async function partituraTableOver() {
  const saved = await page.evaluate(() => localStorage.getItem("pg.ui.partitura"));

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await partituraBoot();
    await seedSnvDayTable();
    await page.waitForSelector("[data-partitura-table-day]");

    const declared = await page.evaluate(async () =>
      (await window.PG_MODULES()).store.dispatch({
        type: "setWinner",
        payload: { team: "good", reason: "manual" },
      }),
    );

    assert.equal(declared.status, "allowed", JSON.stringify(declared));
    await page.waitForSelector("[data-partitura-table-over]");
    assert.equal(await page.locator("[data-table-room-head]").count(), 1, "over room head renders");
    assert.equal(await page.locator("[data-table-mode-hint]").count(), 1, "over mode hint renders");
    assert.equal(
      await page.locator("[data-table-over-outcome]").count(),
      1,
      "the over outcome renders",
    );
    assert.match(
      (await page.locator("#table-title").innerText()).trim(),
      /^(Game over|Игра завершена|Oyun bitdi)$/,
      "the over room title names the result",
    );
    assert.equal(
      await page.locator("[data-win-reason]").first().getAttribute("data-win-reason"),
      "manual",
    );
    assert.equal(await page.locator("[data-table-review]").count(), 0, "review starts closed");
    assert.equal(await page.locator('[data-act="review"]').count(), 1);
    assert.equal(await page.locator('[data-act="new-game"]').count(), 1);
    assert.equal(await page.locator('[data-act="export"]').count(), 1);

    await page.locator('[data-act="review"]').click();
    await page.waitForSelector("[data-table-review]");
    assert.equal(await page.locator("[data-table-over-review]").count(), 1);
    assert.equal(await page.locator('[data-act="hide-review"]').count(), 1);
    assert.equal(await page.locator("[data-table-review-player]").count(), 10);
    assert.ok((await page.locator("[data-log]").count()) > 0, "the chronicle log renders");
    assert.ok((await page.locator("[data-log-group]").count()) > 0, "the chronicle is grouped");

    await page.locator('[data-act="export"]').click();
    await page.waitForSelector("[data-partitura-export]");
    const exported = await page.locator("[data-export-text]").inputValue();

    assert.match(exported, /"format": "pocket-grimoire"|"format":"pocket-grimoire"/);
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("[data-partitura-export]"));

    page.once("dialog", (dialog) => dialog.accept());
    await page.locator('[data-act="new-game"]').click();
    await page.locator('[data-act="new-game"]').click();
    await page.waitForFunction(() => document.body.dataset.route === "bag");
    await page.waitForSelector("[data-partitura-setup]");
    assert.equal(
      await page.evaluate(async () => (await window.PG_MODULES()).store.state.phase),
      "setup",
    );
    assert.equal(
      await page.evaluate(async () => (await window.PG_MODULES()).store.state.setup.count),
      8,
    );
  } finally {
    await restorePartituraFlag(saved);
  }
}

async function partituraTableUtilities() {
  const saved = await page.evaluate(() => localStorage.getItem("pg.ui.partitura"));

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await partituraBoot();
    await seed(7);
    await page.waitForSelector("[data-partitura-table]");
    await partituraAdvanceSystemSteps();

    await partituraOpenMenu();
    assert.equal(await page.locator("[data-partitura-menu]").count(), 1);
    assert.equal(await page.locator("[data-log]").count(), 1);
    assert.equal(await page.locator('[data-panel="queue"]').count(), 1);
    assert.equal(await page.locator('[data-panel="timer"]').count(), 1);
    assert.equal(await page.locator("[data-guided-toggle]").count(), 1);
    assert.equal(await page.locator("[data-notes]").count(), 1);
    assert.equal(await page.locator('[data-act="export"]').count(), 1);
    assert.equal(await page.locator('[data-act="import"]').count(), 1);
    assert.equal(await page.locator('[data-act="add-traveller"]').count(), 1);

    await page.locator('[data-act="show-order"]').click();
    assert.equal(
      await page.locator('[data-act="show-order"]').getAttribute("aria-expanded"),
      "true",
    );
    assert.ok((await page.locator("[data-queue-item]").count()) > 0, "queue order lists steps");
    await page.locator('[data-log-filter="night"]').click();
    assert.equal(
      await page.locator('[data-log-filter="night"]').getAttribute("aria-pressed"),
      "true",
    );
    await page.locator("[data-notes]").fill("Partitura utility note");
    await page.waitForFunction(
      async () => (await window.PG_MODULES()).store.state.notes === "Partitura utility note",
      undefined,
      { timeout: 4000 },
    );

    await page.locator('[data-act="add-traveller"]').click();
    await page.waitForSelector("[data-traveller-dialog]");
    await page.locator("[data-traveller-role]").selectOption("beggar");
    await page.locator("[data-traveller-alignment]").selectOption("good");
    await page.locator("[data-traveller-name]").fill("Night Guest");
    await page.locator('[data-act="traveller-add"]').click();
    await page.locator("[data-traveller-dialog]").waitFor({ state: "detached" });
    assert.deepEqual(
      await page.evaluate(async () => {
        const { store } = await window.PG_MODULES();

        const player = Object.values(store.state.players).find(
          (candidate) => candidate.roleId === "beggar",
        );

        return {
          phase: store.state.phase,
          count: Object.keys(store.state.players).length,
          name: player?.name ?? null,
        };
      }),
      { phase: "night", count: 8, name: "Night Guest" },
    );

    await page.locator('[data-act="roster"]').click();
    await page.waitForSelector("[data-roster]");
    assert.equal(await page.locator("[data-roster-player]").count(), 8);
    assert.ok((await page.locator('[data-roster] [data-act="role-card"]').count()) > 0);
    await closePartituraDialog();

    await page.locator('[data-act="table-rule"]').click();
    await page.waitForSelector("[data-table-rule-sheet]");
    assert.ok(
      ((await page.locator("[data-table-rule-sheet]").innerText()) ?? "").trim().length > 10,
      "the quick rule sheet names the role",
    );
    assert.ok(
      (await page.locator('[data-table-rule-sheet] a[href*="reference/"]').count()) > 0,
      "the rule sheet links to the reference",
    );
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
  } finally {
    await restorePartituraFlag(saved);
  }
}

async function partituraTableTimerGuided() {
  const saved = await page.evaluate(() => localStorage.getItem("pg.ui.partitura"));

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await partituraBoot();
    await seed(7);
    await page.waitForSelector("[data-partitura-table]");

    await partituraOpenMenu();
    await page.locator("[data-guided-toggle]").check();
    assert.equal(await page.evaluate(() => localStorage.getItem("pg.guided")), "true");
    await page.locator('[data-act="timer-start"]').click();
    assert.match(await page.locator("[data-countdown]").innerText(), /\d{2}:\d{2}/);
    await closePartituraDialog();
    await page.waitForSelector("[data-timer]");
    await page.waitForFunction(
      () => document.querySelector("details[data-guide]")?.hasAttribute("open") === true,
      undefined,
      { timeout: 2000 },
    );

    await page.reload();
    await page.waitForSelector("[data-partitura-table]");
    await page.waitForFunction(
      () => document.querySelector("details[data-guide]")?.hasAttribute("open") === true,
      undefined,
      { timeout: 2000 },
    );
    assert.equal(await page.evaluate(() => localStorage.getItem("pg.guided")), "true");
    assert.equal(await page.locator("[data-timer]").count(), 0, "timer resets on reload");

    await partituraOpenMenu();
    await page.locator('[data-act="timer-start"]').click();
    await closePartituraDialog();
    await page.waitForSelector("[data-timer]");
    await partituraOpenMenu();
    await page.locator('[data-act="timer-stop"]').click();
    await closePartituraDialog();
    await page.waitForFunction(() => !document.querySelector("[data-timer]"));
  } finally {
    await restorePartituraFlag(saved);
  }
}

async function partituraTableHandoff() {
  const saved = await page.evaluate(() => localStorage.getItem("pg.ui.partitura"));

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await partituraBoot();
    await seed(7);
    await page.waitForSelector("[data-partitura-table]");
    await page.locator('[data-act="open-bluffs"]').click();
    await page.waitForSelector('[data-table-private="bluffs"]');
    assert.equal(await page.locator('[data-table-private-bluffs="dealt"]').count(), 1);
    assert.equal(await page.locator("[data-table-private-bluffs] .pt-private__token").count(), 3);
    await page.waitForFunction(
      () => document.querySelector<HTMLElement>(".pt-topbar")?.inert === true,
    );
    assert.equal(
      await page.evaluate(() => document.querySelector<HTMLElement>(".pt-topbar")?.inert === true),
      true,
      "the host topbar is inert behind the private handoff",
    );
    await page.keyboard.press("Shift+Tab");
    assert.equal(
      await page.evaluate(() => !!document.activeElement?.closest("[data-table-private]")),
      true,
      "keyboard focus stays inside the private handoff",
    );
    await page.locator('[data-act="hide-card"]').click();
    await page.waitForSelector("[data-table-covered]");
    assert.equal(await page.locator("[data-table-console]").isVisible(), false);
    await page.locator('[data-act="return-host"]').click();
    await page.waitForSelector("[data-table-private]", { state: "detached" });
    assert.equal(await page.locator("[data-table-console]").isVisible(), true);

    // Drunk mask: the private card shows the Washerwoman token, never the Drunk.
    await seed(12);
    await page.waitForSelector("[data-partitura-table]");

    const ended = await page.evaluate(async () => {
      const { store, engine } = await window.PG_MODULES();
      const game = structuredClone(store.state);

      for (let i = 0; i < 40 && engine.currentStep(game); i++)
        window.fixtureSkip(engine, game, engine.currentStep(game)!.key, "browser check");
      const result = engine.endNight(game);

      if (!result.ok) return result;

      return store.replaceState(game);
    });

    assert.equal(ended.ok, true, JSON.stringify(ended));
    await page.waitForSelector("[data-partitura-table-day]");
    await page.locator('[data-table-seat="8"]').click();
    await page.waitForSelector('[data-table-seat-panel="8"]');
    await page.locator('[data-act="show-card"]').click();
    await page.waitForSelector('[data-table-private="player"]');
    assert.equal(await page.locator('[data-table-private-role="washerwoman"]').count(), 1);
    assert.doesNotMatch(
      await page.locator('[data-table-private-role="washerwoman"]').innerText(),
      /Drunk/i,
    );
    await page.locator('[data-act="hide-card"]').click();
    await page.waitForSelector("[data-table-covered]");
    assert.equal(await page.locator("[data-table-seat]:visible").count(), 0);
    await page.locator('[data-act="return-host"]').click();
    await page.waitForSelector("[data-table-covered]", { state: "detached" });
    assert.equal(await page.locator("[data-table-console]").isVisible(), true);
  } finally {
    await restorePartituraFlag(saved);
  }
}

async function partituraTablePrivacy() {
  const saved = await page.evaluate(() => localStorage.getItem("pg.ui.partitura"));

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await partituraBoot();
    await seedSnvDayTable();
    await page.waitForSelector("[data-partitura-table-day]");
    await page.locator('[data-table-seat="1"]').click();
    await page.waitForSelector('[data-table-seat-panel="1"]');
    await page.locator('[data-act="show-card"]').click();
    await page.waitForSelector('[data-table-private="player"]');
    assert.equal(
      await page.evaluate(() => sessionStorage.getItem("pg.table-handoff.active")),
      "1",
      "the handoff guard stores only a boolean marker",
    );
    assert.equal(await page.locator("[data-table-console]").isVisible(), false);
    await page.keyboard.press("Escape");
    await page.waitForSelector("[data-table-covered]");
    assert.equal(await page.locator("[data-table-private]").count(), 0);
    assert.equal(await page.locator("[data-table-seat]:visible").count(), 0);
    assert.doesNotMatch(
      await page.locator("body").innerText(),
      /Clockmaker|Savant|Fang Gu|Cerenovus/i,
      "covered handoff hides the host console",
    );

    await page.reload();
    await page.waitForSelector("[data-table-covered]");
    assert.equal(await page.locator("[data-table-console]").isVisible(), false);
    assert.equal(await page.locator("[data-table-seat]:visible").count(), 0);
    assert.equal(await page.evaluate(() => sessionStorage.getItem("pg.table-handoff.active")), "1");
    await page.locator('[data-act="return-host"]').click();
    await page.waitForSelector("[data-table-covered]", { state: "detached" });
    assert.equal(await page.locator("[data-table-console]").isVisible(), true);
    assert.equal(
      await page.evaluate(() => sessionStorage.getItem("pg.table-handoff.active")),
      null,
    );
  } finally {
    await restorePartituraFlag(saved);
  }
}

async function partituraTableExportImport() {
  const saved = await page.evaluate(() => localStorage.getItem("pg.ui.partitura"));

  const source = await readFile(
    join(root, "fixtures/regression/v0.20.0-duplicate-chef.json"),
    "utf8",
  );

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await partituraBoot();
    await seed(7);
    await page.waitForSelector("[data-partitura-table]");
    await partituraOpenMenu();
    await page.locator("[data-notes]").fill("Partitura roundtrip");
    await page.waitForFunction(
      async () => (await window.PG_MODULES()).store.state.notes === "Partitura roundtrip",
      undefined,
      { timeout: 4000 },
    );
    await page.locator('[data-act="export"]').click();
    await page.waitForSelector("[data-partitura-export]");
    const exported = await page.locator("[data-export-text]").inputValue();

    assert.match(exported, /"format": "pocket-grimoire"|"format":"pocket-grimoire"/);
    const downloadPromise = page.waitForEvent("download");
    await page.locator('[data-act="download"]').click();
    assert.equal((await downloadPromise).suggestedFilename(), "grimoria-tb.json");
    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector("[data-partitura-export]"));

    // Partitura export imports into the classic table.
    await partituraFlag(false);
    await page.goto(new URL("table", url).href);
    await page.waitForSelector('[data-console="table"]');
    await openTableMenu();
    await page.locator('[data-act="import"]:visible').click();
    await page.locator("[data-import-text]").fill(exported);
    page.once("dialog", (dialog) => dialog.accept());
    await page.locator('[data-act="apply-import"]').click();
    await page.locator("[data-import-text]").waitFor({ state: "detached" });
    assert.deepEqual(
      await page.evaluate(async () => {
        const { store } = await window.PG_MODULES();

        return { notes: store.state.notes, first: store.state.players["1"]?.name ?? null };
      }),
      { notes: "Partitura roundtrip", first: "Alice" },
    );

    // Classic export imports back into the Partitura table.
    await openTableMenu();
    await page.locator("[data-notes]").fill("Classic roundtrip");
    await page.waitForFunction(
      async () => (await window.PG_MODULES()).store.state.notes === "Classic roundtrip",
      undefined,
      { timeout: 4000 },
    );
    await page.locator('[data-act="export"]:visible').click();
    const classicExport = await page.locator('[role="dialog"] textarea').inputValue();

    await page.keyboard.press("Escape");
    await page.waitForFunction(() => !document.querySelector('[role="dialog"]'));
    await partituraFlag(true);
    await page.goto(new URL("table", url).href);
    await page.waitForSelector("[data-partitura-table]");
    await partituraOpenMenu();
    await page.locator('[data-act="import"]').click();
    await page.waitForSelector("[data-partitura-import]");
    await page.locator("[data-import-text]").fill(classicExport);
    page.once("dialog", (dialog) => dialog.accept());
    await page.locator('[data-act="apply-import"]').click();
    await page.locator("[data-import-text]").waitFor({ state: "detached" });
    assert.deepEqual(
      await page.evaluate(async () => {
        const { store } = await window.PG_MODULES();

        return { notes: store.state.notes, first: store.state.players["1"]?.name ?? null };
      }),
      { notes: "Classic roundtrip", first: "Alice" },
    );

    // Duplicate recovery previews the saved copy, downloads it and imports the repaired copy.
    await context.addInitScript(() => {
      if (!sessionStorage.getItem("pg-partitura-block-backup")) return;
      const original = Storage.prototype.setItem;

      Storage.prototype.setItem = function (key, value) {
        if (key.startsWith("pg.game.broken.")) throw new Error("Quota exceeded");

        return original.call(this, key, value);
      };
    });
    await partituraOpenMenu();
    await page.locator('[data-act="import"]').click();
    await page.waitForSelector("[data-partitura-import]");
    await page.locator("[data-import-text]").fill(source);
    await page.locator('[data-act="apply-import"]').click();
    await page.waitForSelector("[data-duplicate-preview]");
    assert.match(
      await page.locator("[data-duplicate-preview]").innerText(),
      /(Chef|Повар).*(1.*2|2.*1).*(Empath|Эмпат)/,
    );
    const before = await page.evaluate(() => localStorage.getItem("pg.game.v4"));
    const recoveryDownload = page.waitForEvent("download");
    await page.locator('[data-act="download-duplicate-copy"]').click();
    const recoveredPath = await (await recoveryDownload).path();
    const recovered = await readFile(recoveredPath, "utf8");
    assert.equal(await page.evaluate(() => localStorage.getItem("pg.game.v4")), before);
    await page.locator('[data-act="back-to-import"]').click();
    await page.locator("[data-import-text]").fill(recovered);
    page.once("dialog", (dialog) => dialog.accept());
    await page.locator('[data-act="apply-import"]').click();
    await page.locator("[data-import-text]").waitFor({ state: "detached" });
    await settled();
    assert.equal(
      await page.evaluate(async () => {
        const { store } = await window.PG_MODULES();

        return store.state.players["2"]?.roleId ?? null;
      }),
      "empath",
    );

    // The table banner opens the same recovery preview.
    await page.evaluate(
      (raw) => {
        localStorage.setItem("pg.game.v4", raw);
        sessionStorage.setItem("pg-partitura-block-backup", "1");
      },
      JSON.stringify(JSON.parse(source).game),
    );
    await page.reload();
    await page.waitForSelector('[data-act="recover-duplicate"]');
    await page.locator('[data-act="recover-duplicate"]').click();
    await page.waitForSelector("[data-duplicate-preview]");
    assert.match(
      await page.locator("[data-duplicate-preview]").innerText(),
      /(Chef|Повар).*(1.*2|2.*1).*(Empath|Эмпат)/,
    );
    await page.keyboard.press("Escape");
    await page.evaluate(() => sessionStorage.removeItem("pg-partitura-block-backup"));
  } finally {
    await restorePartituraFlag(saved);
  }
}

async function partituraTableBmr() {
  const saved = await page.evaluate(() => localStorage.getItem("pg.ui.partitura"));

  try {
    await page.setViewportSize({ width: 390, height: 844 });
    await partituraBoot("/table");

    const seeded = await page.evaluate(async () => {
      const { store, scripts, engine } = await window.PG_MODULES();

      const assignment = {
        1: "shabaloth",
        2: "mastermind",
        3: "grandmother",
        4: "innkeeper",
        5: "pacifist",
        6: "gossip",
        7: "professor",
      };

      const run = (type: string, payload: ExternalRecord = {}) => {
        const r = store.dispatch({ type, payload });

        if (r.status !== "allowed") throw new Error(JSON.stringify(r));
      };

      run("bagUpdate", {
        patch: {
          script: scripts.badMoonRisingScript(),
          phase: "setup",
          count: 7,
          resetRoster: true,
          roles: Object.values(assignment),
          bluffs: ["sailor", "courtier", "chambermaid"],
        },
      });
      run("startGame", { options: { assignment } });

      const finish = () => {
        for (let i = 0; i < 25 && engine.currentStep(store.state); i++) {
          const step = engine.currentStep(store.state)!;

          if (step.roleId === "grandmother" && step.infoKind === "character")
            run("completeNightStep", { key: step.key, targetIds: ["5"] });
          else run(step.optional ? "skipStep" : "completeNightStep", { key: step.key });
        }

        run("endNight");
        run("endDay");
      };

      finish();
      run("completeNightStep", {
        key: engine.currentStep(store.state)!.key,
        targetIds: ["5", "6"],
        drunkId: "5",
      });
      run("completeNightStep", {
        key: engine.currentStep(store.state)!.key,
        targetIds: ["3", "4"],
        deathIds: ["3", "4"],
      });
      finish();

      return engine.currentStep(store.state)?.roleId;
    });

    assert.equal(seeded, "shabaloth");
    await page.waitForSelector("[data-partitura-table]");
    await page.locator("[data-bmr-outcome]").waitFor();
    assert.ok((await page.locator('[data-bmr-decision="marking"]').count()) === 1);
    await page.locator("[data-bmr-resurrect]").selectOption("3");
    await page.locator('[data-act="shabaloth-return-grandmother"]').waitFor();
    assert.equal(await page.locator('[data-act="complete"]').isDisabled(), true);
    await page.locator('[data-act="shabaloth-return-grandmother"]').click();
    await page.waitForFunction(async () => {
      const { store, engine } = await window.PG_MODULES();

      return (
        engine.currentStep(store.state)?.roleId === "grandmother" &&
        store.state.setup.grandmotherId === null
      );
    });
    await page.reload();
    await page.waitForSelector("[data-partitura-table]");
    await page.locator('[data-table-seat="7"]').click();
    await page.locator('[data-act="complete"]').click();
    await page.waitForFunction(async () => {
      const { store, engine } = await window.PG_MODULES();

      return engine.currentStep(store.state)?.roleId === "shabaloth";
    });
    await page.locator('[data-table-seat="5"]').click();
    await page.locator('[data-table-seat="6"]').click();
    assert.equal(await page.locator("[data-bmr-resurrect]").count(), 0);
    await page.locator('[data-act="complete"]').click();
    await page.waitForFunction(async () => {
      const { store } = await window.PG_MODULES();

      return (
        store.state.setup.grandmotherId === "7" &&
        store.state.players["3"].alive === true &&
        store.state.players["5"].alive === false
      );
    });

    const result = await page.evaluate(async () => {
      const { store, engine } = await window.PG_MODULES();

      return {
        grandmother: store.state.players["3"].alive,
        child: store.state.setup.grandmotherId,
        former: store.state.players["5"].alive,
        replay: engine.replay(store.state.journal).ok,
      };
    });

    assert.deepEqual(result, { grandmother: true, child: "7", former: false, replay: true });
  } finally {
    await restorePartituraFlag(saved);
  }
}

// PR-14 release-readiness gate: preserved routes never blank or switch to the
// wrong shell, the localized interface switch validates its write by read-back
// and rolls back without touching pg.game.v4, and Partitura surfaces keep
// contrast, focus, reduced motion and the six supported widths.
async function partituraRolloutReadiness() {
  const savedFlag = await page.evaluate(() => localStorage.getItem("pg.ui.partitura"));
  const savedLang = await page.evaluate(() => localStorage.getItem("pg.lang"));
  setUiLang("ru");

  const spaRoute = async (path: string, routeName: string) => {
    await page.evaluate((href) => {
      history.pushState(null, "", href);
      dispatchEvent(new PopStateEvent("popstate"));
    }, "/pocket" + path);
    await page.waitForFunction((expected) => document.body.dataset.route === expected, routeName);
    await settled();
  };

  try {
    await page.setViewportSize({ width: 1280, height: 800 });
    await seed(7);
    await page.evaluate(async () => {
      const { store } = await window.PG_MODULES();
      store.dispatch({ type: "setNotes", payload: { notes: "Rollback rehearsal" } });
    });
    await partituraFlag(false);
    await page.evaluate(() => localStorage.setItem("pg.lang", "ru"));
    await page.goto(url);
    await page.waitForSelector('body[data-route="home"] [data-act="home-start"]');

    const before = await page.evaluate(() => ({
      game: localStorage.getItem("pg.game.v4"),
      partituraKeys: Object.keys(localStorage).filter((key) => key.startsWith("partitura.")),
    }));

    assert.ok(before.game, "the seeded game is persisted");
    assert.deepEqual(before.partituraKeys, [], "no partitura.* storage exists");

    // Flag-off classic routes, including preserved routes and unknown fallback.
    const classicSurfaces: Array<[string, string]> = [
      ["/help", "#screen .help"],
      ["/demo", "#screen .demo"],
      ["/changelog", "#screen h1"],
      ["/intel", "#screen main"],
      ["/reference", "#screen > *"],
      ["/sheet", "#screen > *"],
      ["/bag", "#screen > *"],
      ["/seat", "#screen > *"],
      ["/secrets", "#screen > *"],
      ["/notes", "#screen > *"],
      ["/table", "#screen > *"],
      ["/player", "#screen > *"],
    ];

    for (const [path, selector] of classicSurfaces) {
      await route(path);
      await page.waitForSelector(selector);
      assert.equal(await page.locator('[data-ui="partitura"]').count(), 0, `${path}: classic`);
      assert.ok(
        ((await page.locator("#screen").innerText()) ?? "").trim().length > 0,
        `${path}: classic route renders content`,
      );
      await overflow();
    }

    await spaRoute("/no-such-route", "table");
    await page.waitForSelector('[data-console="table"]');
    assert.equal(
      await page.locator('[data-ui="partitura"]').count(),
      0,
      "unknown fallback classic",
    );

    // Classic /help exposes the localized switch and writes the validated flag.
    await route("/help");
    await page.waitForSelector("#screen .help");
    await page.locator("[data-ui-variant-section]").waitFor();
    const classicSwitchText = (await page.locator("[data-ui-variant-section]").textContent()) ?? "";

    for (const key of [
      "partitura.switchUiLabel",
      "partitura.switchUiHint",
      "partitura.switchClassic",
      "partitura.switchPartitura",
    ]) {
      assert.ok(
        classicSwitchText.includes(t(key)),
        `classic help switch shows ${key}: ${JSON.stringify(classicSwitchText.slice(0, 300))}`,
      );
    }

    await page.locator('[data-ui-variant="partitura"]').click();
    await page.waitForSelector('[data-ui="partitura"][data-partitura-shell] [data-partitura-help]');
    assert.equal(
      await page.evaluate(() => localStorage.getItem("pg.ui.partitura")),
      "1",
      "switch to Partitura writes the flag",
    );
    assert.equal(
      await page.evaluate(() => localStorage.getItem("pg.game.v4")),
      before.game,
      "switching interfaces leaves pg.game.v4 byte-identical",
    );
    assert.deepEqual(
      await page.evaluate(() =>
        Object.keys(localStorage).filter((key) => key.startsWith("partitura.")),
      ),
      [],
      "switching writes no partitura.* keys",
    );
    assert.equal(await page.locator("main").count(), 1, "Partitura help has one main");
    assert.equal(await page.locator("h1").count(), 1, "Partitura help has one h1");

    const helpSwitch = page.locator("[data-partitura-help] [data-partitura-ui-switch]");

    await helpSwitch.waitFor();
    assert.ok(
      (await helpSwitch.innerText()).includes(t("partitura.switchUiLabel")),
      "Partitura help carries the localized switch",
    );

    // The privileged interface switch is also in the Partitura menu.
    await page.locator('[data-partitura-act="party"]').click();
    await page.waitForSelector("[data-partitura-party]");
    assert.equal(
      await page.locator("[data-partitura-party] [data-partitura-ui-switch]").count(),
      1,
      "the Partitura party menu carries the interface switch",
    );
    assert.ok(
      (await page.locator("[data-partitura-party]").innerText()).includes(
        t("partitura.switchClassic"),
      ),
      "the menu switch is localized",
    );
    await page.keyboard.press("Escape");
    await page.waitForSelector("[data-partitura-party]", { state: "detached" });

    // Partitura routes while flag-on.
    await route("/changelog");
    await page.waitForSelector(
      '[data-ui="partitura"][data-partitura-shell] [data-partitura-changelog]',
    );
    assert.equal(await page.locator("main").count(), 1, "Partitura changelog has one main");
    assert.equal(await page.locator("h1").count(), 1, "Partitura changelog has one h1");
    assert.ok(
      ((await page.locator("[data-partitura-changelog]").innerText()) ?? "").trim().length > 0,
      "Partitura changelog renders the repository history",
    );

    for (const [path, selector] of [
      ["/reference", "[data-partitura-dictionary]"],
      ["/sheet", "[data-partitura-dictionary]"],
      ["/bag", "[data-partitura-setup]"],
      ["/seat", "[data-partitura-seat]"],
      ["/secrets", "[data-partitura-secrets]"],
      ["/notes", "[data-partitura-notes]"],
      ["/table", "[data-partitura-table]"],
    ] as const) {
      await route(path);
      await page.waitForSelector(`[data-ui="partitura"][data-partitura-shell] ${selector}`);
      assert.equal(await page.locator("main").count(), 1, `${path}: one main landmark`);
    }

    // Preserved classic routes stay reachable but never mount the host shell.
    await route("/demo");
    await page.waitForSelector("#screen .demo");
    assert.equal(await page.locator('[data-ui="partitura"]').count(), 0, "demo preserved classic");
    assert.ok(
      ((await page.locator("#screen .demo").innerText()) ?? "").trim().length > 0,
      "demo renders",
    );

    await route("/intel");
    await page.waitForSelector("#screen main");
    assert.equal(
      await page.locator("[data-partitura-shell]").count(),
      0,
      "Intel keeps its minimal private surface without the host shell",
    );
    assert.ok(
      ((await page.locator("#screen").innerText()) ?? "").trim().length > 0,
      "intel renders",
    );

    // Public /player mounts only the public handoff boundary.
    await route("/player");
    await page.waitForSelector("[data-partitura-handoff]");
    assert.equal(
      await page.locator("[data-partitura-shell]").count(),
      0,
      "no host shell on player",
    );
    assert.equal(await page.locator("[data-console]").count(), 0, "no host console on player");

    // Unknown path keeps the /table fallback inside Partitura.
    await spaRoute("/no-such-route", "table");
    await page.waitForSelector(
      '[data-ui="partitura"][data-partitura-shell] [data-partitura-table]',
    );
    assert.equal(
      await page.locator('[data-console="table"]').count(),
      0,
      "flag-on unknown fallback stays Partitura, never classic",
    );

    // Contrast, keyboard focus and reduced motion in the built artifact.
    await spaRoute("/", "home");
    await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');

    const contrast = await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>('[data-ui="partitura"]');

      if (!root) return null;
      const style = getComputedStyle(root);

      const luminance = (value: string) => {
        const hex = value.trim();
        const match = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(hex);

        if (!match) return null;

        const digits =
          match[1]!.length === 3 ? [...match[1]!].map((char) => char + char).join("") : match[1]!;

        const channels = [0, 2, 4].map((index) => {
          const channel = Number.parseInt(digits.slice(index, index + 2), 16) / 255;

          return channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
        });

        return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
      };

      const ratio = (foreground: string, background: string) => {
        const a = luminance(style.getPropertyValue(foreground));
        const b = luminance(style.getPropertyValue(background));

        if (a === null || b === null) return null;
        const high = Math.max(a, b);
        const low = Math.min(a, b);

        return (high + 0.05) / (low + 0.05);
      };

      const pairs: Array<[string, string, number]> = [
        ["--pt-ink", "--pt-surface", 4.5],
        ["--pt-ink", "--pt-bg", 4.5],
        ["--pt-muted", "--pt-surface", 4.5],
        ["--pt-ink-2", "--pt-surface", 4.5],
        ["--pt-accent-ink", "--pt-accent", 4.5],
        ["--pt-good", "--pt-good-bg", 4.5],
        ["--pt-evil", "--pt-evil-bg", 4.5],
        ["--pt-out", "--pt-out-bg", 4.5],
        ["--pt-gold-ink", "--pt-gold-bg", 4.5],
        ["--pt-focus", "--pt-surface", 3],
        ["--pt-line", "--pt-surface", 3],
      ];

      return pairs.map(([foreground, background, minimum]) => ({
        foreground,
        background,
        minimum,
        value: ratio(foreground, background),
      }));
    });

    assert.ok(contrast && contrast.length > 0, "the scoped Partitura tokens resolve");

    for (const pair of contrast!) {
      assert.ok(
        pair.value !== null && pair.value >= pair.minimum,
        `${pair.foreground} on ${pair.background}: ${pair.value} must reach ${pair.minimum}:1`,
      );
    }

    await page.evaluate(() => {
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    });
    await page.keyboard.press("Tab");

    const focus = await page.evaluate(() => {
      const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;

      if (!active) return null;
      const style = getComputedStyle(active);

      return {
        focusVisible: active.matches(":focus-visible"),
        outlineStyle: style.outlineStyle,
        outlineWidth: Number.parseFloat(style.outlineWidth),
      };
    });

    assert.ok(focus, "a first tab stop exists");
    assert.equal(focus!.focusVisible, true, "the first tab stop matches :focus-visible");
    assert.notEqual(focus!.outlineStyle, "none", "the focus ring uses an outline");
    assert.ok(focus!.outlineWidth >= 2, `focus outline width ${focus!.outlineWidth}`);

    await page.emulateMedia({ reducedMotion: "reduce" });

    const reduced = await page.evaluate(() => {
      const button = document.querySelector<HTMLElement>('[data-ui="partitura"] .pt-btn');

      if (!button) return null;
      const style = getComputedStyle(button);

      return {
        transitionDuration: style.transitionDuration,
        animationName: style.animationName,
      };
    });

    assert.ok(reduced, "a Partitura button exists for the motion check");
    assert.equal(
      reduced!.transitionDuration.split(",").every((part) => Number.parseFloat(part) === 0),
      true,
      `reduced motion removes transitions: ${reduced!.transitionDuration}`,
    );
    assert.equal(reduced!.animationName, "none", "reduced motion removes animations");
    await page.emulateMedia({ reducedMotion: "no-preference" });

    // Six supported widths on the primary Partitura reading surfaces.
    for (const width of [320, 390, 768, 960, 1120, 1280]) {
      await page.setViewportSize({ width, height: 844 });

      for (const path of ["/", "/help", "/changelog", "/reference", "/table"]) {
        if (path === "/") await spaRoute("/", "home");
        else await route(path);
        await page.waitForSelector('[data-ui="partitura"][data-partitura-shell]');
        await overflow();
      }
    }

    await page.setViewportSize({ width: 1280, height: 800 });

    // Roll back to classic through the Partitura menu switch.
    await route("/help");
    await page.waitForSelector("[data-partitura-help]");
    await page.locator('[data-partitura-act="party"]').click();
    await page.waitForSelector("[data-partitura-party]");
    await page.locator('[data-partitura-party] [data-ui-variant="classic"]').click();
    await page.waitForSelector("#screen .help");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("pg.ui.partitura")),
      "0",
      "rollback writes the explicit classic flag",
    );
    assert.equal(await page.locator('[data-ui="partitura"]').count(), 0, "rollback is classic");
    assert.equal(
      await page.evaluate(() => localStorage.getItem("pg.game.v4")),
      before.game,
      "rollback leaves pg.game.v4 byte-identical",
    );

    // Failed writes report failure instead of claiming success in both shells.
    const failureContext = await browser.newContext({ viewport: { width: 390, height: 844 } });

    const partituraFailureContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
    });

    try {
      await failureContext.addInitScript(() => {
        const original = Storage.prototype.setItem;

        Storage.prototype.setItem = function (key, value) {
          if (key === "pg.ui.partitura") throw new Error("blocked");

          return original.call(this, key, value);
        };
      });
      const classicTab = await failureContext.newPage();

      await classicTab.goto(new URL("help", url).href);
      await classicTab.waitForSelector("[data-ui-variant-section]");
      await classicTab.locator('[data-ui-variant="partitura"]').click();
      const classicError = classicTab.locator("[data-ui-variant-error]");

      await classicError.waitFor({ state: "visible" });
      assert.ok(
        (await classicError.innerText()).includes(t("partitura.switchFailed")),
        "classic help reports the read-back failure",
      );
      assert.equal(
        await classicTab.locator('[data-ui="partitura"]').count(),
        0,
        "a failed classic switch does not reload into Partitura",
      );
      assert.equal(
        await classicTab.evaluate(() => localStorage.getItem("pg.ui.partitura")),
        null,
        "a failed classic write leaves no flag",
      );

      await partituraFailureContext.addInitScript(() => {
        const original = Storage.prototype.setItem;

        original.call(localStorage, "pg.ui.partitura", "1");
        Storage.prototype.setItem = function (key, value) {
          if (key === "pg.ui.partitura") throw new Error("blocked");

          return original.call(this, key, value);
        };
      });
      const partituraTab = await partituraFailureContext.newPage();

      await partituraTab.goto(new URL("help", url).href);
      await partituraTab.waitForSelector("[data-partitura-help]");
      await partituraTab.locator('[data-partitura-help] [data-ui-variant="classic"]').click();
      const partituraError = partituraTab.locator("[data-partitura-help] [data-ui-variant-error]");

      await partituraError.waitFor({ state: "visible" });
      assert.ok(
        (await partituraError.innerText()).includes(t("partitura.switchFailed")),
        "Partitura help reports the read-back failure",
      );
      assert.equal(
        await partituraTab.locator("[data-partitura-shell]").count(),
        1,
        "a failed Partitura switch stays on Partitura",
      );
      assert.equal(
        await partituraTab.evaluate(() => localStorage.getItem("pg.ui.partitura")),
        "1",
        "a failed Partitura write leaves the previous flag",
      );
    } finally {
      await failureContext.close();
      await partituraFailureContext.close();
    }
  } finally {
    await restorePartituraFlag(savedFlag);
    await page.evaluate((value) => {
      if (value === null) localStorage.removeItem("pg.lang");
      else localStorage.setItem("pg.lang", value);
    }, savedLang);
  }
}
