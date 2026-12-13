import test from "node:test";
import assert from "node:assert/strict";
import { CAROUSEL_ROLE_IDS, SUPPORTED_ROLE_IDS } from "../model/role-ids.ts";
import { ROLE_MODULES, roleModule } from "./registry.ts";

const ENGINE_ROLE_IDS = [...SUPPORTED_ROLE_IDS, ...CAROUSEL_ROLE_IDS];

test("the registry keeps one module for every supported role", () => {
  assert.deepEqual(Object.keys(ROLE_MODULES).sort(), [...ENGINE_ROLE_IDS].sort());
});

test("each module names its own key", () => {
  for (const id of ENGINE_ROLE_IDS) {
    const module = roleModule(id);
    assert.ok(module, id);
    assert.equal(module.id, id);
  }
});

test("a role the game does not support has no module", () => {
  assert.equal(roleModule("notarole"), null);
});
