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

test("the production allowlist exposes Home and the Dictionary room only", () => {
  assert.deepEqual([...PARTITURA_ROUTES], ["/", "/reference", "/sheet", "/help"]);
  assert.equal(resolveUiVariant("1", "/"), "partitura");
  assert.equal(resolveUiVariant("1", "/reference"), "partitura");
  assert.equal(resolveUiVariant("1", "/reference/chef?from=sheet#ability"), "partitura");
  assert.equal(resolveUiVariant("1", "/sheet"), "partitura");
  assert.equal(resolveUiVariant("1", "/sheet/en/tb"), "partitura");
  assert.equal(resolveUiVariant("1", "/help"), "partitura");
  assert.equal(resolveUiVariant("1", "/table"), "classic");
  assert.equal(resolveUiVariant("1", "/bag"), "classic");
  assert.equal(resolveUiVariant("1", "/reference/chef/extra"), "classic");
  assert.equal(resolveUiVariant("1", "/sheet/en/unknown"), "classic");
});
