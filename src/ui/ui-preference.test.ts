import assert from "node:assert/strict";
import test from "node:test";
import type { PreferenceStore } from "../application/ports/index.ts";
import { PARTITURA_PREFERENCE } from "./ui-variant.ts";
import { switchUiVariant, uiVariantValue } from "./ui-preference.ts";

function memoryStore(initial: Record<string, string> = {}): PreferenceStore & {
  values: Record<string, string>;
} {
  const values = { ...initial };

  return {
    values,
    get: (key) => values[key] ?? null,
    set: (key, value) => {
      values[key] = value;
    },
  };
}

test("the UI preference switch writes the flag value and validates it by read-back", () => {
  const store = memoryStore();

  assert.deepEqual(switchUiVariant(store, "partitura", "/help"), {
    ok: true,
    variant: "partitura",
    value: "1",
  });
  assert.equal(store.values[PARTITURA_PREFERENCE], "1");

  assert.deepEqual(switchUiVariant(store, "classic", "/help"), {
    ok: true,
    variant: "classic",
    value: "0",
  });
  assert.equal(store.values[PARTITURA_PREFERENCE], "0");
  assert.equal(uiVariantValue("partitura"), "1");
  assert.equal(uiVariantValue("classic"), "0");
});

test("a swallowed storage write reports failure rather than false success", () => {
  const store: PreferenceStore = { get: () => null, set: () => {} };

  assert.deepEqual(switchUiVariant(store, "partitura", "/help"), {
    ok: false,
    variant: "partitura",
    reason: "readback",
  });
});

test("throwing and mismatched stores report read-back failure without writing the game", () => {
  const throwingGet: PreferenceStore = {
    get: () => {
      throw new Error("blocked");
    },
    set: () => {},
  };

  const throwingSet: PreferenceStore = {
    get: () => "0",
    set: () => {
      throw new Error("blocked");
    },
  };

  const stale: PreferenceStore = { get: () => "0", set: () => {} };

  assert.equal(switchUiVariant(throwingGet, "partitura", "/help").ok, false);
  assert.equal(switchUiVariant(throwingSet, "partitura", "/help").ok, false);
  assert.deepEqual(switchUiVariant(stale, "partitura", "/help"), {
    ok: false,
    variant: "partitura",
    reason: "readback",
  });
});

test("a variant that cannot resolve on the current preserved classic route is rejected", () => {
  const store = memoryStore({ [PARTITURA_PREFERENCE]: "0" });

  assert.deepEqual(switchUiVariant(store, "partitura", "/demo"), {
    ok: false,
    variant: "partitura",
    reason: "route",
  });
  assert.equal(store.values[PARTITURA_PREFERENCE], "0", "a rejected route writes nothing");
});
