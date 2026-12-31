import test from "node:test";
import assert from "node:assert/strict";
import {
  TABLE_EXPORT_NAME,
  TABLE_RECOVERY_NAME,
  exileOutcomeOf,
  exileTravellerPayload,
  travellerAddPayload,
} from "./table-utilities.ts";

test("the add traveller adapter waits for role and alignment and trims an optional name", () => {
  assert.equal(travellerAddPayload("", "good", ""), null);
  assert.equal(travellerAddPayload("beggar", "", ""), null);
  assert.deepEqual(travellerAddPayload("beggar", "good", ""), {
    roleId: "beggar",
    alignment: "good",
  });
  assert.deepEqual(travellerAddPayload("beggar", "evil", "  Guest  "), {
    roleId: "beggar",
    alignment: "evil",
    name: "Guest",
  });
  assert.deepEqual(travellerAddPayload("beggar", "evil", "   "), {
    roleId: "beggar",
    alignment: "evil",
  });
});

test("the exile adapter maps death, survival and failure outcomes to the command payload", () => {
  assert.equal(exileOutcomeOf("unexpected"), "death");
  assert.equal(exileOutcomeOf("survives"), "survives");
  assert.equal(exileOutcomeOf("failed"), "failed");
  assert.deepEqual(exileTravellerPayload("t1", "death"), { playerId: "t1" });
  assert.deepEqual(exileTravellerPayload("t1", "survives"), { playerId: "t1", survives: true });
  assert.deepEqual(exileTravellerPayload("t1", "failed"), { playerId: "t1", failed: true });
});

test("backup downloads use the production backup file names", () => {
  assert.equal(TABLE_EXPORT_NAME, "grimoria-tb.json");
  assert.equal(TABLE_RECOVERY_NAME, "grimoria-recovered.json");
});
