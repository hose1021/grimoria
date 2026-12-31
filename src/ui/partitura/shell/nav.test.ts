import assert from "node:assert/strict";
import test from "node:test";
import { partituraNavFor, partituraSectionForPath } from "./nav.ts";

test("Partitura navigation has three sections and resolves production routes", () => {
  assert.deepEqual(
    partituraNavFor("setup").map((item) => [item.id, item.route, item.labelKey]),
    [
      ["stage", "bag", "partitura.navHome"],
      ["notes", "notes", "partitura.notesTitle"],
      ["dictionary", "reference", "partitura.navDictionary"],
    ],
  );
  assert.deepEqual(
    partituraNavFor("night").map((item) => [item.id, item.route, item.labelKey]),
    [
      ["stage", "table", "partitura.navStage"],
      ["notes", "notes", "partitura.notesTitle"],
      ["dictionary", "reference", "partitura.navDictionary"],
    ],
  );
  assert.equal(partituraSectionForPath("/"), "stage");
  assert.equal(partituraSectionForPath("/bag?x=1"), "stage");
  assert.equal(partituraSectionForPath("/table"), "stage");
  assert.equal(partituraSectionForPath("/notes"), "notes");
  assert.equal(partituraSectionForPath("/notes/"), "notes");
  assert.equal(partituraSectionForPath("/player/"), "stage");
  assert.equal(partituraSectionForPath("/reference/imp"), "dictionary");
  assert.equal(partituraSectionForPath("/sheet/en/tb"), "dictionary");
  assert.equal(partituraSectionForPath("/help"), "dictionary");
  assert.equal(partituraSectionForPath("/changelog"), null);
});
