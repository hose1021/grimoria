// Privacy masks on completed games: a BMR game with the Goon and Lunatic masks
// and an AL VS AL 2.3 game with the Marionette mask both play through to a
// winner, keep each player handoff on the shown role and never expose the real
// roles, the host note, the bluffs or the other seats in the public projection.
import {
  runScenario,
  seedGame,
  skipNight,
  playDay,
  gotoRoute,
  snapshot,
  expectWinner,
  assert,
} from "../scenario-kit.ts";
import type { Page } from "../playwright.ts";

const SECRET_NOTE = "SECRET-MASK-NOTE";

async function roleNames(page: Page, ids: string[]) {
  return page.evaluate((wanted) => {
    const byId = new Map((window.PG?.roles ?? []).map((role) => [role.id, role.name]));

    // SAFETY: role names come from window.PG.roles as strings; the fallback id is a string.
    return Object.fromEntries(wanted.map((id) => [id, byId.get(id) ?? id])) as Record<
      string,
      string
    >;
  }, ids);
}

async function openPlayerSeat(page: Page, seatIndex: number) {
  await gotoRoute(page, "player");
  await page.waitForSelector(`[data-seat="${seatIndex}"]`);
  await page.locator(`[data-seat="${seatIndex}"]`).click();
  await page.waitForSelector(".player-card");

  return page.locator(".player-card").innerText();
}

async function closePlayerCard(page: Page) {
  await page.keyboard.press("Escape");
  await page.waitForSelector(".player-card", { state: "detached" });
}

async function checkCompletedPrivacy(page: Page, secrets: string[]) {
  const data = await page.evaluate(async () => {
    const { model, store } = await window.PG_MODULES();
    const view = model.publicGameView(store.state);

    return {
      keys: Object.keys(view).sort(),
      text: JSON.stringify(view),
      winner: view.winner ? view.winner.team : null,
    };
  });

  assert.deepEqual(
    data.keys,
    ["day", "deaths", "living", "night", "phase", "total", "winner"],
    "the completed public projection carries only public fields",
  );
  assert.equal(data.winner, "good", "the completed game records the good winner");

  for (const secret of secrets) {
    assert.equal(
      data.text.includes(secret),
      false,
      `the completed public projection hides ${secret}`,
    );
  }
}

await runScenario("privacy-masks", async ({ page }) => {
  // --- Game 1: Bad Moon Rising with Goon and Lunatic masks -----------------
  await seedGame(page, {
    edition: "bmr",
    assignment: {
      1: "goon",
      2: "lunatic",
      3: "chambermaid",
      4: "courtier",
      5: "exorcist",
      6: "gambler",
      7: "fool",
      8: "assassin",
      9: "po",
    },
    bluffs: ["innkeeper", "minstrel", "pacifist"],
    lunaticShown: "po",
  });
  const bmrNames = await roleNames(page, ["goon", "lunatic", "po"]);

  await gotoRoute(page, "table");
  await page.locator('[data-act="menu"]').click();
  await page.waitForSelector("[data-notes]");
  await page.locator("[data-notes]").fill(SECRET_NOTE);
  await page.locator('[data-act="close"]').last().click();
  await page.waitForSelector("[data-notes]", { state: "detached" });

  const goonCard = await openPlayerSeat(page, 0);
  assert.ok(goonCard.includes(bmrNames.goon!), "the Goon handoff shows the Goon");
  assert.equal(goonCard.includes(bmrNames.lunatic!), false, "the Goon card hides the Lunatic");
  assert.equal(
    (await page.locator("body").innerText()).includes(SECRET_NOTE),
    false,
    "the handoff picker hides the host note",
  );
  await closePlayerCard(page);

  const lunaticCard = await openPlayerSeat(page, 1);
  assert.ok(lunaticCard.includes(bmrNames.po!), "the Lunatic handoff shows the believed Demon");
  assert.equal(
    lunaticCard.includes(bmrNames.lunatic!),
    false,
    "the Lunatic handoff hides the real Lunatic role",
  );
  assert.equal(
    (await page.locator("body").innerText()).includes(SECRET_NOTE),
    false,
    "the revealed Lunatic card hides the host note",
  );
  await closePlayerCard(page);

  await gotoRoute(page, "table");
  await skipNight(page);
  await playDay(page, { execute: "9" });
  expectWinner(await snapshot(page), "good");
  await checkCompletedPrivacy(page, [
    "goon",
    "lunatic",
    "po",
    "assassin",
    "innkeeper",
    "minstrel",
    "pacifist",
    SECRET_NOTE,
  ]);

  // --- Game 2: AL VS AL 2.3 with the Marionette mask ----------------------
  await seedGame(page, {
    edition: "alvsal",
    assignment: {
      1: "alhadikhia",
      2: "marionette",
      3: "chef",
      4: "empath",
      5: "dreamer",
      6: "savant",
      7: "seamstress",
    },
    bluffs: ["alsaahir", "fisherman", "general"],
    marionetteShown: "librarian",
  });
  const alvsalNames = await roleNames(page, ["marionette", "librarian", "alhadikhia"]);
  const marionetteCard = await openPlayerSeat(page, 1);
  assert.ok(
    marionetteCard.includes(alvsalNames.librarian!),
    "the Marionette handoff shows the chosen good character",
  );
  assert.equal(
    marionetteCard.includes(alvsalNames.marionette!),
    false,
    "the Marionette handoff hides the real Minion role",
  );
  assert.equal(
    (await page.locator("body").innerText()).includes(alvsalNames.alhadikhia!),
    false,
    "the Marionette card hides the Demon role",
  );
  await closePlayerCard(page);

  await gotoRoute(page, "table");
  await skipNight(page);
  await playDay(page, { execute: "1" });
  expectWinner(await snapshot(page), "good");
  await checkCompletedPrivacy(page, [
    "marionette",
    "librarian",
    "alhadikhia",
    "alsaahir",
    "fisherman",
    "general",
  ]);

  return "both masked completed games hid their real roles, masks, bluffs and host note";
});
