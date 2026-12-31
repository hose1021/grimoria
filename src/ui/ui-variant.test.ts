import assert from "node:assert/strict";
import test from "node:test";
import { PARTITURA_ROUTES, resolveUiVariant } from "./ui-variant.ts";

const allowed = new Set(["/", "/bag", "/table", "/player"]);

test("Partitura requires the explicit preference and an allowlisted route", () => {
  assert.equal(resolveUiVariant("1", "/", allowed), "partitura");
  assert.equal(resolveUiVariant("1", "/bag/", allowed), "partitura");
  assert.equal(resolveUiVariant("1", "/table/", allowed), "partitura");
  assert.equal(resolveUiVariant("1", "/player?seat=2#card", allowed), "partitura");
  assert.equal(resolveUiVariant("1", "/secrets", allowed), "partitura");
});

test("absent, off, and invalid preferences stay on the classic shell", () => {
  for (const preference of [null, undefined, "", "0", "true", "on", "2"]) {
    assert.equal(resolveUiVariant(preference, "/", allowed), "classic", String(preference));
  }
});

test("the production allowlist exposes Home, notes, the Dictionary room, Setup, public /player and changelog", () => {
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
      "/changelog",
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
    "/changelog",
  ]) {
    assert.equal(resolveUiVariant("1", route), "partitura", route);
  }
});

test("preserved classic routes stay classic while unknown paths fall back to /table in the active shell", () => {
  for (const route of ["/demo", "/intel", "/intel?seat=2#top"]) {
    assert.equal(resolveUiVariant("1", route), "classic", route);
  }

  for (const route of [
    "/reference/chef/extra",
    "/role/chef/extra",
    "/sheet/en/unknown",
    "/no-such-route",
  ]) {
    assert.equal(resolveUiVariant("1", route), "partitura", route);
  }

  // A custom allowlist without /table keeps the classic fallback.
  assert.equal(resolveUiVariant("1", "/no-such-route", new Set(["/"])), "classic");
});
