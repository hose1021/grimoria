// verify-gate: run by npm run verify
import test from "node:test";
import assert from "node:assert/strict";
import { contractCoverageFailures } from "./sync-ui-contracts.ts";

const exception = {
  id: "BMR-ASSASSIN-01",
  reason:
    "Surface: the shared role card. BMR-ASSASSIN-01 is engine state with no separate control.",
  decidedBy: "Chief",
  date: "2026-12-12",
};

test("sync-ui-contracts fails on an unmentioned verified rule", () => {
  assert.deepEqual(
    contractCoverageFailures({
      verifiedRuleIds: ["BMR-ASSASSIN-01"],
      contracts: [{ id: "UI-TEST", ruleIds: [] }],
      contractExceptions: [],
      exceptions: [],
    }),
    ["verified engine rule BMR-ASSASSIN-01 has no UI contract and no exception"],
  );
});

test("sync-ui-contracts passes when the verified rule has an exception", () => {
  assert.deepEqual(
    contractCoverageFailures({
      verifiedRuleIds: ["BMR-ASSASSIN-01"],
      contracts: [{ id: "UI-TEST", ruleIds: [] }],
      contractExceptions: [],
      exceptions: [exception],
    }),
    [],
  );
});

test("sync-ui-contracts rejects a stale rule exception", () => {
  assert.deepEqual(
    contractCoverageFailures({
      verifiedRuleIds: ["BMR-ASSASSIN-01"],
      contracts: [{ id: "UI-TEST", ruleIds: ["BMR-ASSASSIN-01"] }],
      contractExceptions: [],
      exceptions: [exception],
    }),
    ["ui-rule-exceptions.json lists BMR-ASSASSIN-01, which already has a UI contract"],
  );
});
