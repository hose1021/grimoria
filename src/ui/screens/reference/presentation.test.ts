import assert from "node:assert/strict";
import test from "node:test";
import type { Role } from "../../../core/model/types.ts";
import {
  filterReferenceRoles,
  groupReferenceRoles,
  referenceEditionLabel,
  referenceRoleEditionLabel,
  targetKey,
  tokenText,
  usesKey,
} from "./presentation.ts";

const ROLES: Role[] = [
  { id: "chef", name: "Chef", team: "townsfolk", edition: "tb", ability: "You start knowing." },
  { id: "mayor", name: "Mayor", team: "townsfolk", edition: "tb", ability: "If only 3 are alive." },
  { id: "clockmaker", name: "Clockmaker", team: "townsfolk", edition: "snv" },
  { id: "harpy", name: "Harpy", team: "minion", edition: "carousel" },
  { id: "scapegoat", name: "Scapegoat", team: "traveller", edition: "traveller" },
];

const t = (key: string) => key;

test("the reference index includes printed editions and the carousel roster, never Travellers", () => {
  assert.deepEqual(
    filterReferenceRoles(ROLES, "", "all", "en").map((role) => role.id),
    ["chef", "mayor", "clockmaker", "harpy"],
  );
  assert.deepEqual(
    filterReferenceRoles(ROLES, "", "tb", "en").map((role) => role.id),
    ["chef", "mayor"],
  );
  assert.deepEqual(
    filterReferenceRoles(ROLES, "", "alvsal", "en").map((role) => role.id),
    ["chef", "harpy"],
  );
  assert.deepEqual(
    filterReferenceRoles(ROLES, "mayor", "all", "en").map((role) => role.id),
    ["mayor"],
  );
});

test("the reference index groups characters by script and sorts by the active locale", () => {
  const groups = groupReferenceRoles(filterReferenceRoles(ROLES, "", "all", "en"), "all", "en");

  assert.deepEqual(
    groups.map((group) => [group.key, group.roles.map((role) => role.id)]),
    [
      ["tb", ["chef", "mayor"]],
      ["bmr", []],
      ["snv", ["clockmaker"]],
      ["alvsal", ["harpy"]],
    ],
  );

  const script = groupReferenceRoles(
    filterReferenceRoles(ROLES, "", "alvsal", "en"),
    "alvsal",
    "en",
  );

  assert.deepEqual(
    script.map((group) => [group.key, group.roles.map((role) => role.id)]),
    [
      ["tb", []],
      ["bmr", []],
      ["snv", []],
      ["alvsal", ["chef", "harpy"]],
    ],
  );
});

test("scenario labels resolve from the bundled script and the catalogs", () => {
  assert.equal(referenceEditionLabel("alvsal", t), "AL VS AL 2.3");
  assert.equal(referenceEditionLabel("tb", t), "sheetScenarioTb");
  assert.equal(referenceRoleEditionLabel({ id: "harpy", edition: "carousel" }, t), "AL VS AL 2.3");
  assert.equal(referenceRoleEditionLabel({ id: "mayor", edition: "tb" }, t), "sheetScenarioTb");
});

test("rule facts derive timing, target and reminder summaries", () => {
  assert.equal(usesKey("You start knowing how many pairs there are."), "referenceAtStart");
  assert.equal(usesKey("Once per game, choose a player."), "referenceOncePerGame");
  assert.equal(usesKey("Each day, ask a question."), "referenceEachDay");
  assert.equal(usesKey("Each night, choose a player."), "referenceEachNight");
  assert.equal(usesKey("The first time you die, survive."), "referenceFirstTime");
  assert.equal(usesKey("You are safe."), "referencePassive");
  assert.equal(targetKey("any"), "referenceAnyPlayers");
  assert.equal(targetKey("one-other"), "referenceOneOther");
  assert.equal(targetKey(null), "referenceNoTarget");
  assert.equal(tokenText(["Know", "Know", "Safe"]), "Know ×2, Safe");
  assert.equal(tokenText([]), "—");
});
