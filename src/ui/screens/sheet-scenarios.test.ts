// Each sheet scenario shows the Travellers printed for its own edition, and
// the all-roles sheet shows all of them. The previous sheet always showed the
// five Trouble Brewing Travellers.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  AL_VS_AL_ROLES,
  CHATASTROPHE_ROLES,
  COMRADE_DEMON_ROLES,
} from "../../core/model/scripts.ts";
import { nightSequence } from "../../core/model/rules.ts";
import { orderedScriptRoles } from "../../core/model/night-order.ts";
import {
  ALL_TRAVELLER_IDS,
  SCENARIO_ROLES,
  SCENARIO_TRAVELLERS,
  scenarioNightOrder,
} from "./sheet-scenarios.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

// SAFETY: The committed docs/official/roles.json fixture is an array of role records with these fields.
const official = JSON.parse(readFileSync(ROOT + "docs/official/roles.json", "utf8")) as Array<{
  id: string;
  team: string;
  edition: string;
}>;

const travellersOf = (edition: string) =>
  official
    .filter((role) => role.team === "traveller" && role.edition === edition)
    .map((role) => role.id)
    .sort();

test("every scenario lists exactly its own edition's Travellers", () => {
  for (const edition of ["tb", "bmr", "snv"] as const) {
    assert.deepEqual([...SCENARIO_TRAVELLERS[edition]].sort(), travellersOf(edition), edition);
  }
});

test("the all-roles sheet lists every Traveller once", () => {
  const expected = travellersOf("tb").concat(travellersOf("bmr"), travellersOf("snv")).sort();
  assert.deepEqual([...ALL_TRAVELLER_IDS].sort(), expected);
  assert.equal(new Set(ALL_TRAVELLER_IDS).size, ALL_TRAVELLER_IDS.length);
  assert.deepEqual([...SCENARIO_TRAVELLERS.all].sort(), expected);
});

test("a scenario never mixes another edition's Travellers in", () => {
  assert.equal(SCENARIO_TRAVELLERS.bmr.includes("scapegoat"), false);
  assert.equal(SCENARIO_TRAVELLERS.snv.includes("apprentice"), false);
  assert.equal(SCENARIO_TRAVELLERS.tb.includes("voudon"), false);
});

test("the Al vs Al tab shows the bundled script roster, not a copy", () => {
  assert.deepEqual([...SCENARIO_ROLES.alvsal], [...AL_VS_AL_ROLES]);
  assert.equal(new Set(SCENARIO_ROLES.alvsal).size, SCENARIO_ROLES.alvsal.length);
  assert.equal(
    SCENARIO_ROLES.alvsal.some((id) => ALL_TRAVELLER_IDS.includes(id)),
    false,
    "Travellers stay out of the scenario",
  );
  assert.deepEqual([...SCENARIO_TRAVELLERS.alvsal], [], "the script prints no Travellers");
});

test("the community scenario tabs show their bundled rosters with Fabled and no Travellers", () => {
  assert.deepEqual([...SCENARIO_ROLES.chatastrophe], [...CHATASTROPHE_ROLES, "sentinel"]);
  assert.deepEqual(
    [...SCENARIO_ROLES.comradedemon],
    [...COMRADE_DEMON_ROLES, "sentinel", "revolutionary"],
  );
  assert.equal(SCENARIO_ROLES.chatastrophe.length, 13);
  assert.equal(SCENARIO_ROLES.comradedemon.length, 15);
  assert.deepEqual([...SCENARIO_TRAVELLERS.chatastrophe], []);
  assert.deepEqual([...SCENARIO_TRAVELLERS.comradedemon], []);
});

test("each scenario tab shows its printed or roster night order", () => {
  for (const night of [1, 2]) {
    for (const edition of ["tb", "bmr", "snv"] as const) {
      assert.deepEqual(scenarioNightOrder(edition, night), nightSequence(night, edition), edition);
    }

    assert.deepEqual(
      scenarioNightOrder("alvsal", night),
      orderedScriptRoles(AL_VS_AL_ROLES, night),
    );
    assert.deepEqual(
      scenarioNightOrder("all", night),
      orderedScriptRoles(SCENARIO_ROLES.all, night),
    );
  }

  for (const scenario of ["alvsal", "chatastrophe", "comradedemon", "catfishing"] as const) {
    const roster = new Set(SCENARIO_ROLES[scenario]);

    for (const night of [1, 2]) {
      for (const id of scenarioNightOrder(scenario, night)) {
        assert.equal(roster.has(id), true, `${scenario} night ${night}: ${id}`);
      }
    }
  }
});
