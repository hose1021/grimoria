import assert from "node:assert/strict";
import test from "node:test";
import { PARTITURA_NAV, partituraSectionForPath } from "./nav.ts";

test("Partitura navigation has three sections and resolves production routes", () => {
  assert.deepEqual(
    PARTITURA_NAV.map((item) => [item.id, item.route, item.labelKey]),
    [
      ["home", "", "partitura.navHome"],
      ["stage", "table", "partitura.navStage"],
      ["dictionary", "reference", "partitura.navDictionary"],
    ],
  );
  assert.equal(partituraSectionForPath("/"), "home");
  assert.equal(partituraSectionForPath("/bag?x=1"), "home");
  assert.equal(partituraSectionForPath("/table"), "stage");
  assert.equal(partituraSectionForPath("/notes"), "stage");
  assert.equal(partituraSectionForPath("/notes/"), "stage");
  assert.equal(partituraSectionForPath("/player/"), "stage");
  assert.equal(partituraSectionForPath("/reference/imp"), "dictionary");
  assert.equal(partituraSectionForPath("/sheet/en/tb"), "dictionary");
  assert.equal(partituraSectionForPath("/help"), "dictionary");
  assert.equal(partituraSectionForPath("/changelog"), null);
});
