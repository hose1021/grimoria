import assert from "node:assert/strict";
import test from "node:test";

test("deliberate RED proof: the required unit gate fails on this commit", () => {
  assert.equal(1, 2, "deliberate failure to prove required checks block merge");
});
