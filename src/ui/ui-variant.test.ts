import assert from "node:assert/strict";
import test from "node:test";
import { PARTITURA_ROUTES, resolveUiVariant } from "./ui-variant.ts";

const allowed = new Set(["/", "/bag", "/table", "/player"]);

test("Partitura requires the explicit preference and an allowlisted route", () => {
  assert.equal(resolveUiVariant("1", "/", allowed), "partitura");
  assert.equal(resolveUiVariant("1", "/bag/", allowed), "partitura");
  assert.equal(resolveUiVariant("1", "/table/", allowed), "partitura");
  assert.equal(resolveUiVariant("1", "/player?seat=2#card", allowed), "partitura");
  assert.equal(resolveUiVariant("1", "/secrets", allowed), "classic");
});

test("absent, off, and invalid preferences stay on the classic shell", () => {
  for (const preference of [null, undefined, "", "0", "true", "on", "2"]) {
    assert.equal(resolveUiVariant(preference, "/", allowed), "classic", String(preference));
  }
});

test("the production allowlist exposes Home, notes, the Dictionary room, Setup, and public /player", () => {
  assert.deepEqual(
    [...PARTITURA_ROUTES],
    [
      "/",
      "/bag",
      "/seat",
      "/secrets",
      "/notes",
      "/table",
      "/reference",
      "/sheet",
      "/help",
      "/player",
    ],
  );

  for (const route of [
    "/",
    "/bag",
    "/seat",
    "/seat?from=player#order",
    "/secrets",
    "/notes",
    "/notes?from=home#top",
    "/table",
    "/table?from=home#night",
    "/reference",
    "/reference/chef?from=sheet#ability",
    "/role/chef?from=sheet",
    "/sheet",
    "/sheet/en/tb",
    "/help",
    "/player",
  ]) {
    assert.equal(resolveUiVariant("1", route), "partitura", route);
  }

  assert.equal(resolveUiVariant("1", "/reference/chef/extra"), "classic");
  assert.equal(resolveUiVariant("1", "/role/chef/extra"), "classic");
  assert.equal(resolveUiVariant("1", "/sheet/en/unknown"), "classic");
});
