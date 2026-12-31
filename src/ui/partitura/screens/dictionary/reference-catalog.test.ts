import assert from "node:assert/strict";
import test from "node:test";
import type { Role } from "../../../../core/model/types.ts";
import {
  filterReferenceCards,
  matchesReferenceCard,
  referenceRoster,
  referenceSupport,
} from "./reference-catalog.ts";

function role(id: string, team: Role["team"], extra: Partial<Role> = {}): Role {
  return { id, name: id, team, edition: "tb", ...extra };
}

test("the Partitura roster reads the production catalog and support model", () => {
  const washerwoman = role("washerwoman", "townsfolk", { name: "Washerwoman" });
  const chef = role("chef", "townsfolk", { name: "Chef" });
  const traveller = role("thief", "traveller", { name: "Thief" });
  const manualFabled = role("angel", "fabled", { name: "Angel" });
  const implementedFabled = role("sentinel", "fabled", { name: "Sentinel" });
  const custom = role("custom_extra", "townsfolk", { name: "Custom" });
  const loric = role("bigwig", "townsfolk", { name: "Big Wig", edition: "custom" });

  assert.equal(referenceSupport(washerwoman), "verified");
  assert.equal(referenceSupport(chef), "requires-storyteller-choice");
  assert.equal(referenceSupport(traveller), "manual");
  assert.equal(referenceSupport(manualFabled), "manual");
  assert.equal(referenceSupport(implementedFabled), "requires-storyteller-choice");

  const roster = referenceRoster([
    custom,
    loric,
    traveller,
    manualFabled,
    chef,
    washerwoman,
    washerwoman,
  ]);

  assert.deepEqual(
    roster.map((entry) => entry.id),
    ["washerwoman", "chef", "thief", "angel"],
  );

  const english = new Map([
    ["chef", "Chef"],
    ["washerwoman", "Washerwoman"],
  ]);

  assert.equal(matchesReferenceCard(chef, "CHEF", "en", "Chef"), true);
  assert.equal(matchesReferenceCard(chef, "черёд", "ru", undefined), false);
  assert.equal(
    matchesReferenceCard(
      role("empath", "townsfolk", { name: "Эмпат", ability: "Каждую ночь узнаёт число" }),
      "НОЧЬ",
      "ru",
      "Empath",
    ),
    true,
  );

  const filtered = filterReferenceCards([washerwoman, chef, traveller], {
    query: "",
    team: "townsfolk",
    support: "verified",
    edition: "all",
    lang: "en",
    englishNames: english,
  });

  assert.deepEqual(
    filtered.map((entry) => entry.id),
    ["washerwoman"],
  );
});
