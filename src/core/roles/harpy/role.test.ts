import test from "node:test";
import assert from "node:assert/strict";
import type { AbilityContext, AbilityDecision } from "../ability.ts";
import { nightArmFor, nightResolverFor, nightStepFor } from "../night-step.ts";
import { role } from "./role.ts";

function context(overrides: Partial<AbilityContext> = {}): AbilityContext {
  return {
    actorId: "7",
    targetIds: ["1", "2"],
    chosenRoleId: null,
    drunkId: null,
    impaired: false,
    at: { phase: "night", number: 1 },
    pendings: [],
    actualRoleOf: (id) =>
      id === "7" ? "harpy" : id === "1" ? "chef" : id === "2" ? "empath" : null,
    hasPlayer: (id) => ["1", "2", "7"].includes(id),
    nameOf: (id) => "P" + id,
    ...overrides,
  };
}

function resolve(overrides: Partial<AbilityContext> = {}): AbilityDecision {
  const facts = context(overrides);
  const resolver = nightResolverFor(role, facts.at.number);
  assert.ok(resolver, "the module owns the resolution");

  return resolver(facts);
}

test("the Harpy declares one two-player step for every night and replaces its last madness (CAR-HARPY-01)", () => {
  for (const night of [1, 2, 5]) {
    assert.deepEqual(nightStepFor(role, night), {
      target: "two",
      noteKey: "note.carousel.harpy",
    });
    assert.deepEqual(nightArmFor(role, night)?.endsOnUse, ["madness"]);
  }
});

test("a healthy Harpy makes the first player mad that the second is evil until the next night (CAR-HARPY-01)", () => {
  assert.deepEqual(resolve(), {
    kind: "effects",
    effects: [
      {
        kind: "madness",
        playerId: "1",
        roleId: null,
        evilPlayerId: "2",
        expires: { phase: "night", number: 2 },
      },
    ],
    note: {
      key: "note.harpy",
      vars: { first: "P1", second: "P2" },
      text: "P1 должен быть «помешан» на том, что P2 — злой, до следующей ночи.",
    },
  });
  const later = resolve({ at: { phase: "night", number: 4 } });
  assert.equal(later.kind, "effects");
  assert.deepEqual(later.kind === "effects" ? later.effects[0] : null, {
    kind: "madness",
    playerId: "1",
    roleId: null,
    evilPlayerId: "2",
    expires: { phase: "night", number: 5 },
  });
});

test("a Harpy without two players, or who is drunk or poisoned, makes no one mad (CAR-HARPY-01)", () => {
  assert.deepEqual(resolve({ targetIds: [] }), { kind: "no-effect" });
  assert.deepEqual(resolve({ targetIds: ["1"] }), { kind: "no-effect" });
  assert.deepEqual(resolve({ impaired: true }), { kind: "no-effect" });
});
