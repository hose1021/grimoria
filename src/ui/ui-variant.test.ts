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

test("the production allowlist exposes the verified Home and Setup routes", () => {
  assert.deepEqual([...PARTITURA_ROUTES], ["/", "/bag"]);
  assert.equal(resolveUiVariant("1", "/"), "partitura");
  assert.equal(resolveUiVariant("1", "/bag"), "partitura");
  assert.equal(resolveUiVariant("1", "/table"), "classic");
});
