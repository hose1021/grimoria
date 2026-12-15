import test from "node:test";
import assert from "node:assert/strict";
import {
  BMR_NIGHT_FIRST,
  BMR_NIGHT_OTHER,
  NIGHT_FIRST,
  NIGHT_OTHER,
  SV_NIGHT_FIRST,
  SV_NIGHT_OTHER,
} from "../core/model/rules.ts";
import { orderedScriptRoles } from "../core/model/night-order.ts";
import {
  AL_VS_AL_ROLES,
  alVsAlScript,
  badMoonRisingScript,
  sectsAndVioletsScript,
  troubleBrewingScript,
} from "../core/model/scripts.ts";
import type { Script } from "../core/model/types.ts";
import { scriptNightOrder } from "./script-night.ts";

function custom(roles: string[]): Script {
  return { id: "custom-night", name: "Custom night", edition: "custom", source: "file", roles };
}

test("official scripts keep their published night order", () => {
  assert.deepEqual(scriptNightOrder(troubleBrewingScript(), 1), NIGHT_FIRST);
  assert.deepEqual(scriptNightOrder(troubleBrewingScript(), 2), NIGHT_OTHER);
  assert.deepEqual(scriptNightOrder(badMoonRisingScript(), 1), BMR_NIGHT_FIRST);
  assert.deepEqual(scriptNightOrder(badMoonRisingScript(), 2), BMR_NIGHT_OTHER);
  assert.deepEqual(scriptNightOrder(sectsAndVioletsScript(), 1), SV_NIGHT_FIRST);
  assert.deepEqual(scriptNightOrder(sectsAndVioletsScript(), 2), SV_NIGHT_OTHER);
});

test("the bundled Al vs Al script follows its own script-scoped night order", () => {
  const script = alVsAlScript();
  assert.deepEqual(scriptNightOrder(script, 1), orderedScriptRoles(AL_VS_AL_ROLES, 1));
  assert.deepEqual(scriptNightOrder(script, 2), orderedScriptRoles(AL_VS_AL_ROLES, 2));
  assert.deepEqual(scriptNightOrder(script, 1), [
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
  ]);
  assert.equal(scriptNightOrder(script, 1).includes("washerwoman"), false);
  assert.ok(scriptNightOrder(script, 2).includes("alhadikhia"));
});

test("custom mixed and single-edition scripts use their own roster order", () => {
  const mixed = custom(["chef", "empath", "soldier", "poisoner", "imp", "dreamer", "clockmaker"]);
  assert.deepEqual(scriptNightOrder(mixed, 1), orderedScriptRoles(mixed.roles, 1));
  assert.deepEqual(scriptNightOrder(mixed, 1), [
    "poisoner",
    "chef",
    "empath",
    "clockmaker",
    "dreamer",
  ]);

  const tbOnly = custom(["chef", "empath", "soldier", "poisoner", "imp"]);
  assert.deepEqual(scriptNightOrder(tbOnly, 1), ["poisoner", "chef", "empath"]);
  assert.deepEqual(scriptNightOrder(tbOnly, 2), ["poisoner", "imp", "empath"]);

  const bmrOnly = custom(["sailor", "courtier", "godfather", "assassin", "zombuul"]);
  assert.deepEqual(scriptNightOrder(bmrOnly, 1), ["sailor", "courtier", "godfather"]);
  assert.deepEqual(scriptNightOrder(bmrOnly, 2), [
    "sailor",
    "courtier",
    "zombuul",
    "assassin",
    "godfather",
  ]);
});
