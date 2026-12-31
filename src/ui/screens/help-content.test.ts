import assert from "node:assert/strict";
import test from "node:test";
import type { Role, Script } from "../../core/model/types.ts";
import { HELP_STAGES, helpNightRoles, helpRoleList, helpRoleName } from "./help-content.ts";

const t = (key: string) => (key === "system.info" ? "Information" : key);

test("the help night order leaves out the Scarlet Woman's inherited wake", () => {
  assert.deepEqual(helpNightRoles(["dusk", "scarletwoman", "imp", "info"]), [
    "dusk",
    "imp",
    "info",
  ]);
});

test("the help role list names catalog, custom script and system entries", () => {
  const catalog: Role[] = [
    { id: "chef", name: "Chef", team: "townsfolk", edition: "tb" },
    { id: "chef", name: "Chef", team: "townsfolk", edition: "tb" },
    { id: "scapegoat", name: "Scapegoat", team: "traveller", edition: "traveller" },
    { id: "zenomancer", name: "Zenomancer", team: "fabled", edition: "custom" },
  ];

  const script: Script = {
    id: "custom",
    name: "Custom",
    edition: "custom",
    roles: ["chef", "homebrew"],
    characters: {
      homebrew: { id: "homebrew", name: "Homebrew", team: "townsfolk", ability: "Test." },
    },
  };

  const byId = (id: string) => catalog.find((role) => role.id === id) ?? null;

  assert.deepEqual(
    helpRoleList(catalog, script, byId).map((role) => role.name),
    ["Chef", "Homebrew"],
  );
  assert.equal(helpRoleName("homebrew", script, byId, t), "Homebrew");
  assert.equal(helpRoleName("info", script, byId, t), "Information");
  assert.equal(helpRoleName("dusk", script, byId, t), "dusk");
  assert.equal(helpNightRoles([]).length, 0);
});

test("every help stage maps to a catalog label and description key", () => {
  assert.equal(HELP_STAGES.length, 9);
  assert.deepEqual(
    HELP_STAGES.map(([key]) => key),
    ["setup", "player", "seats", "secrets", "night", "dawn", "day", "execution", "win"],
  );
});
