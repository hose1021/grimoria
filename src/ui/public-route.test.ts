import assert from "node:assert/strict";
import test from "node:test";
import { isPublicRoute } from "./public-route.ts";

test("public handoff paths cover query, hash and trailing slash without matching hosts", () => {
  for (const path of ["/player", "/player?seat=2", "/player#card", "/player/"]) {
    assert.equal(isPublicRoute(path), true, path);
  }

  for (const path of ["/", "/table", "/player-cards", "/seat", "/intel"]) {
    assert.equal(isPublicRoute(path), false, path);
  }
});
