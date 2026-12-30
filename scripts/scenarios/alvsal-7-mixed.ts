// AL VS AL 2.3, seven players. The mixed script carries carousel and core
// characters in one bag: Al-Hadikhia (Demon), Harpy (Minion), Chef, Empath,
// Dreamer, Investigator and Librarian. The scenario plays two nights and two
// days through the console:
//
//   1. Night one: the Harpy chooses two players; the information steps take
//      the console's default answer.
//   2. Day one: nobody is executed.
//   3. Night two: the Al-Hadikhia chooses three good players who all choose to
//      live, so all three die (the all-live rule); the Demon survives.
//   4. Day two: the Demon is executed, so good wins.
//
// The host state keeps the Harpy targets and the Al-Hadikhia choices; the
// public view names neither the roles nor the choices.
import {
  runScenario,
  seedGame,
  playNight,
  playDay,
  snapshot,
  expectWinner,
  expectAlive,
  assert,
} from "../scenario-kit.ts";
import type { Page } from "../playwright.ts";

/** Resolves the Harpy madness on the day-help sheet: the first player is mad,
 *  the second is marked to die, and the host records the reason. */
async function resolveHarpy(page: Page) {
  await page.locator('footer [data-act="day-help"]').click();
  const card = page.locator('[data-madness-player="2"]');
  await card.waitFor();
  await card.locator('[data-madness-kill="3"]').click();
  await card
    .locator('[data-madness-reason="2"]')
    .fill("The first player did not call the second evil.");
  await card.locator('[data-madness-action="harpy"]').click();
  await page.waitForFunction(
    async () => !(await window.PG_MODULES()).store.state.players["3"].alive,
  );
  await page.keyboard.press("Escape");
}

await runScenario("alvsal-7-mixed", async ({ page }) => {
  await seedGame(page, {
    edition: "alvsal",
    assignment: {
      "1": "alhadikhia",
      "2": "chef",
      "3": "empath",
      "4": "dreamer",
      "5": "investigator",
      "6": "librarian",
      "7": "harpy",
    },
    bluffs: ["savant", "seamstress", "sweetheart"],
  });

  await playNight(page, { harpy: { targets: [2, 3] } }, { skipUnplanned: true });
  await resolveHarpy(page);
  await playDay(page);

  await playNight(
    page,
    {
      alhadikhia: {
        targets: [4, 5, 6],
        click: [
          '[data-alhadikhia-live="4"]',
          '[data-alhadikhia-live="5"]',
          '[data-alhadikhia-live="6"]',
        ],
      },
    },
    { skipUnplanned: true },
  );
  const afterNight = await snapshot(page);
  expectAlive(afterNight, [3, 4, 5, 6], false);
  expectAlive(afterNight, [1], true);

  await playDay(page, { execute: 1 });
  const end = await snapshot(page);
  expectWinner(end, "good");

  const privacy = await page.evaluate(async () => {
    const { model, store } = await window.PG_MODULES();
    const step = store.state.night.queue.find((candidate) => candidate.roleId === "alhadikhia");

    return {
      view: JSON.stringify(model.publicGameView(store.state)),
      choices: step ? step.liveChoices : null,
    };
  });

  assert.ok(privacy.choices, "the host state keeps the Al-Hadikhia choices");
  assert.equal(privacy.view.includes("alhadikhia"), false, "the public view hides the Demon role");
  assert.equal(privacy.view.includes("harpy"), false, "the public view hides the Minion role");

  return "Harpy night one, three Al-Hadikhia deaths, Demon executed on day two";
});
