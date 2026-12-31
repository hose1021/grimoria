import assert from "node:assert/strict";
import test from "node:test";
import { PARTITURA_ROUTES, resolveUiVariant } from "./ui-variant.ts";

const allowed = new Set(["/", "/table", "/player"]);

test("Partitura requires the explicit preference and an allowlisted route", () => {
  assert.equal(resolveUiVariant("1", "/", allowed), "partitura");
  assert.equal(resolveUiVariant("1", "/table/", allowed), "partitura");
  assert.equal(resolveUiVariant("1", "/player?seat=2#card", allowed), "partitura");
  assert.equal(resolveUiVariant("1", "/bag", allowed), "classic");
});

test("absent, off, and invalid preferences stay on the classic shell", () => {
  for (const preference of [null, undefined, "", "0", "true", "on", "2"]) {
    assert.equal(resolveUiVariant(preference, "/", allowed), "classic", String(preference));
  }
});

test("the production allowlist exposes only the verified Home and notes routes", () => {
  assert.deepEqual([...PARTITURA_ROUTES], ["/", "/notes"]);
  assert.equal(resolveUiVariant("1", "/"), "partitura");
  assert.equal(resolveUiVariant("1", "/notes"), "partitura");
  assert.equal(resolveUiVariant("1", "/notes?from=home#top"), "partitura");
  assert.equal(resolveUiVariant("1", "/table"), "classic");
});
