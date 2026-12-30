// verify-exempt: run by the verification workflow
import test from "node:test";
import assert from "node:assert/strict";
import {
  contractSourceFailures,
  coveragePinFailures,
  downgradeFailures,
  missingEvidenceCitations,
  officialRuleStatus,
  uiContractEvidenceFailures,
  uiRuleCoverageFailures,
  verifiedCitationFailure,
} from "./gate-rules.ts";
import type { UiException } from "./gate-rules.ts";

test("a removed test fails without an allowlist entry", () => {
  assert.deepEqual(
    coveragePinFailures({
      before: [{ key: "a.test.ts::kept" }, { key: "a.test.ts::gone" }],
      after: [{ key: "a.test.ts::kept" }],
      allow: {},
    }),
    ["test removed without a removed-tests.json entry: a.test.ts::gone"],
  );
});

test("an allowlisted removal passes and needs a reason", () => {
  const before = [{ key: "a.test.ts::gone" }];
  assert.deepEqual(
    coveragePinFailures({ before, after: [], allow: { "a.test.ts::gone": "merged into kept" } }),
    [],
  );
  assert.deepEqual(coveragePinFailures({ before, after: [], allow: { "a.test.ts::gone": " " } }), [
    "removed-tests.json needs a reason for a.test.ts::gone",
  ]);
});

test("a test that becomes skipped counts as removed coverage", () => {
  assert.deepEqual(
    coveragePinFailures({
      before: [{ key: "a.test.ts::was-run" }],
      after: [{ key: "a.test.ts::was-run", skipped: true }],
      allow: {},
    }),
    ["test became skipped without a removed-tests.json entry: a.test.ts::was-run"],
  );
});

test("an allowlist entry for a living test is stale and fails", () => {
  assert.deepEqual(
    coveragePinFailures({
      before: [{ key: "a.test.ts::alive" }],
      after: [{ key: "a.test.ts::alive" }],
      allow: { "a.test.ts::alive": "not removed after all" },
    }),
    ["removed-tests.json lists a.test.ts::alive, which still exists"],
  );
});

test("an official rule without an atomic entry is role-level, never verified", () => {
  assert.equal(
    officialRuleStatus({ mapped: false, engineRuleIds: ["TB-EMPATH-01"], levels: ["verified"] }),
    "ROLE_LEVEL_ONLY",
  );
  assert.equal(officialRuleStatus({ mapped: false, engineRuleIds: [], levels: [] }), "UNMAPPED");
});

test("an atomic entry over one verified row is verified", () => {
  assert.equal(
    officialRuleStatus({ mapped: true, engineRuleIds: ["SYS-WINS-02"], levels: ["verified"] }),
    "ENGINE_VERIFIED",
  );
  assert.equal(
    officialRuleStatus({ mapped: true, engineRuleIds: ["TB-EMPATH-01"], levels: ["verified"] }),
    "ENGINE_VERIFIED",
  );
});

test("an atomic entry with a host-choice row is partial", () => {
  assert.equal(
    officialRuleStatus({
      mapped: true,
      engineRuleIds: ["TB-EMPATH-01", "TB-EMPATH-02"],
      levels: ["host-choice", "verified"],
    }),
    "ENGINE_PARTIAL",
  );
});

test("a missing citing test fails a verified rule", () => {
  const key = "a.test.ts::a test without the id";
  assert.equal(
    verifiedCitationFailure({
      ruleId: "SYS-WINS-02",
      citations: [{ file: "a.test.ts", name: "a test without the id" }],
      entries: new Map([[key, { key }]]),
    }),
    "verified engine rule SYS-WINS-02 has no current citing test whose name carries the rule id",
  );
});

test("a skipped citing test fails a verified rule", () => {
  const key = "a.test.ts::a demon win test (SYS-WINS-02)";
  assert.equal(
    verifiedCitationFailure({
      ruleId: "SYS-WINS-02",
      citations: [{ file: "a.test.ts", name: "a demon win test (SYS-WINS-02)" }],
      entries: new Map([[key, { key, skipped: true }]]),
    }),
    "verified engine rule SYS-WINS-02 cites a skipped test: a.test.ts::a demon win test (SYS-WINS-02)",
  );
});

test("a running citing test passes a verified rule", () => {
  const key = "a.test.ts::a demon win test (SYS-WINS-02)";
  assert.equal(
    verifiedCitationFailure({
      ruleId: "SYS-WINS-02",
      citations: [{ file: "a.test.ts", name: "a demon win test (SYS-WINS-02)" }],
      entries: new Map([[key, { key }]]),
    }),
    null,
  );
});

test("dropping an atomic mapping fails without an allowlist entry", () => {
  assert.deepEqual(
    downgradeFailures({ before: ["WIN-001", "VOTE-003"], after: ["VOTE-003"], allow: {} }),
    ["atomic mapping for WIN-001 was removed without a removed-verification.json entry"],
  );
});

test("an allowlisted downgrade passes, and a stale allowlist entry fails", () => {
  assert.deepEqual(
    downgradeFailures({
      before: ["WIN-001"],
      after: [],
      allow: { "WIN-001": "statement broader than the row; reopened the review" },
    }),
    [],
  );
  assert.deepEqual(
    downgradeFailures({ before: ["WIN-001"], after: ["WIN-001"], allow: { "WIN-001": "kept" } }),
    ["removed-verification.json lists WIN-001, which is still mapped"],
  );
});

test("a contract that cites a missing source file fails and names the contract", () => {
  assert.deepEqual(
    contractSourceFailures({
      contractId: "UI-070",
      source: "src/ui/screens/public.tsx; src/core/model/state.ts publicGameView",
      exists: (path) => path === "src/core/model/state.ts",
    }),
    ["UI-070 cites missing source src/ui/screens/public.tsx"],
  );
});

test("a contract source check skips symbols and free-text notes", () => {
  assert.deepEqual(
    contractSourceFailures({
      contractId: "UI-070",
      source: "src/core/model/state.ts publicGameView; src/application/... ports.commands.dealGame",
      exists: (path) => path === "src/core/model/state.ts",
    }),
    [],
  );
});

test("a contract source check resolves a line range and a brace list", () => {
  const seen: string[] = [];
  assert.deepEqual(
    contractSourceFailures({
      contractId: "UI-080",
      source: "src/ui/i18n/locales/{ru,en,az}.ts:12-40; public/assets/data/{ru_RU,az_AZ}.js",
      exists: (path) => {
        seen.push(path);

        return true;
      },
    }),
    [],
  );
  assert.deepEqual(seen, [
    "src/ui/i18n/locales/ru.ts",
    "src/ui/i18n/locales/en.ts",
    "src/ui/i18n/locales/az.ts",
    "public/assets/data/ru_RU.js",
    "public/assets/data/az_AZ.js",
  ]);
});

test("a contract source check reports every missing path", () => {
  assert.deepEqual(
    contractSourceFailures({
      contractId: "UI-076",
      source: "src/ui/a.ts; src/ui/b.ts",
      exists: () => false,
    }),
    ["UI-076 cites missing source src/ui/a.ts", "UI-076 cites missing source src/ui/b.ts"],
  );
});

const exception = (id: string, overrides: Partial<UiException> = {}): UiException => ({
  id,
  reason: "Reviewed exception for " + id,
  decidedBy: "pending-owner-approval (#825)",
  date: "2026-12-16",
  review: {
    reviewedBy: "Reviewer",
    reviewedAt: "2026-12-16",
    independentReview: "pending",
    ownerApproval: "pending",
    risk: "low",
    expiresOn: "2027-06-30",
    disposition: "shared-surface",
    ruleId: id,
  },
  ...overrides,
});

test("a CONTRACT_TESTED contract fails without a UI test whose name carries its rule id", () => {
  const entries = new Map([
    [
      "src/ui/screens/a.test.ts::renders the screen",
      { key: "src/ui/screens/a.test.ts::renders the screen" },
    ],
  ]);

  assert.deepEqual(
    uiContractEvidenceFailures({
      contracts: [
        {
          id: "UI-900",
          evidence: "CONTRACT_TESTED",
          ruleIds: ["SYS-UI-01"],
          testRefs: ["src/ui/screens/a.test.ts"],
          tests: "",
        },
      ],
      entries,
      exceptions: [],
    }),
    ["UI-900 is CONTRACT_TESTED without a UI test whose name carries one of SYS-UI-01"],
  );
});

test("a CONTRACT_TESTED contract passes when a UI test name carries its rule id", () => {
  const entries = new Map([
    [
      "src/ui/screens/a.test.ts::renders SYS-UI-01",
      { key: "src/ui/screens/a.test.ts::renders SYS-UI-01" },
    ],
  ]);

  assert.deepEqual(
    uiContractEvidenceFailures({
      contracts: [
        {
          id: "UI-900",
          evidence: "CONTRACT_TESTED",
          ruleIds: ["SYS-UI-01"],
          testRefs: ["src/ui/screens/a.test.ts"],
          tests: "",
        },
      ],
      entries,
      exceptions: [],
    }),
    [],
  );
});

test("a COMPONENT_TESTED contract needs an existing src/ui test", () => {
  assert.deepEqual(
    uiContractEvidenceFailures({
      contracts: [
        {
          id: "UI-901",
          evidence: "COMPONENT_TESTED",
          ruleIds: [],
          testRefs: ["src/core/a.test.ts"],
          tests: "",
        },
      ],
      entries: new Map(),
      exceptions: [],
    }),
    ["UI-901 is COMPONENT_TESTED without a src/ui test"],
  );
});

test("a UI exception needs review metadata, a named reviewer and a valid owner status", () => {
  const entries = new Map<string, { key: string }>();

  const contracts = [
    {
      id: "UI-902",
      evidence: "CONTRACT_TESTED",
      ruleIds: ["X-01"],
      testRefs: ["src/core/a.test.ts"],
      tests: "",
    },
  ];

  const partial: Partial<UiException> = { ...exception("UI-902") };

  delete partial.review;
  // SAFETY: the fixture intentionally omits review to exercise the runtime guard.
  const missing = partial as UiException;
  assert.ok(
    uiContractEvidenceFailures({ contracts, entries, exceptions: [missing] }).some((failure) =>
      failure.includes("needs review metadata"),
    ),
  );
  assert.ok(
    uiContractEvidenceFailures({
      contracts,
      entries,
      exceptions: [
        exception("UI-902", {
          review: { ...exception("UI-902").review, reviewedBy: "automatic-bootstrap" },
        }),
      ],
    }).some((failure) => failure.includes("needs a named reviewer")),
  );
  assert.ok(
    uiContractEvidenceFailures({
      contracts,
      entries,
      exceptions: [
        exception("UI-902", {
          review: { ...exception("UI-902").review, ownerApproval: "approved" },
        }),
      ],
    }).some((failure) => failure.includes("needs an owner reference")),
  );
});

test("a UI exception rejects an unknown disposition", () => {
  const madeUp: string = "made-up";

  // SAFETY: the fixture deliberately passes a value outside the UiDisposition union.
  const disposition = madeUp as UiException["review"]["disposition"];

  const failures = uiContractEvidenceFailures({
    contracts: [
      {
        id: "UI-902",
        evidence: "CONTRACT_TESTED",
        ruleIds: ["X-01"],
        testRefs: ["src/core/a.test.ts"],
        tests: "",
      },
    ],
    entries: new Map(),
    exceptions: [
      exception("UI-902", {
        review: {
          ...exception("UI-902").review,
          disposition,
        },
      }),
    ],
  });

  assert.ok(failures.some((failure) => failure.includes("needs a valid disposition")));
});

test("a UI exception rejects an expired renewal date", () => {
  const failures = uiContractEvidenceFailures({
    contracts: [
      {
        id: "UI-902",
        evidence: "CONTRACT_TESTED",
        ruleIds: ["X-01"],
        testRefs: ["src/core/a.test.ts"],
        tests: "",
      },
    ],
    entries: new Map(),
    exceptions: [
      exception("UI-902", {
        review: { ...exception("UI-902").review, expiresOn: "2020-01-01" },
      }),
    ],
  });

  assert.ok(failures.some((failure) => failure.includes("expired on 2020-01-01")));
});

test("a UI exception with pending owner approval rejects an approving decidedBy", () => {
  const failures = uiContractEvidenceFailures({
    contracts: [
      {
        id: "UI-902",
        evidence: "CONTRACT_TESTED",
        ruleIds: ["X-01"],
        testRefs: ["src/core/a.test.ts"],
        tests: "",
      },
    ],
    entries: new Map(),
    exceptions: [exception("UI-902", { decidedBy: "owner-approved" })],
  });

  assert.ok(
    failures.some((failure) => failure.includes("needs decidedBy pending-owner-approval (#825)")),
  );
});

test("evidence citations must resolve against the current test manifest", () => {
  const manifestKeys = [
    "src/core/engine/snv.test.ts::a current test name (SNV-PITHAG-01)",
    "src/core/engine/snv.test.ts::a second current test (SNV-PITHAG-01)",
  ];

  assert.deepEqual(
    missingEvidenceCitations({
      evidence:
        "Pit-Hag r3326; src/core/engine/snv.test.ts::a stale test name (SNV-PITHAG-01) — asserts x.",
      manifestKeys,
    }),
    ["src/core/engine/snv.test.ts::a stale test name (SNV-PITHAG-01)"],
  );
  assert.deepEqual(
    missingEvidenceCitations({
      evidence:
        "src/core/engine/snv.test.ts::a current test name (SNV-PITHAG-01) — asserts x; src/core/engine/snv.test.ts::a second current test (SNV-PITHAG-01).",
      manifestKeys,
    }),
    [],
  );
});

test("a UI contract exception needs a reason and cannot be stale", () => {
  const entries = new Map<string, { key: string }>();

  const contracts = [
    {
      id: "UI-902",
      evidence: "CONTRACT_TESTED",
      ruleIds: ["X-01"],
      testRefs: ["src/core/a.test.ts"],
      tests: "",
    },
  ];

  assert.ok(
    uiContractEvidenceFailures({
      contracts,
      entries,
      exceptions: [exception("UI-902", { reason: "" })],
    }).some((failure) => failure.includes("needs a reason")),
  );
  assert.ok(
    uiContractEvidenceFailures({
      contracts,
      entries,
      exceptions: [exception("UI-999")],
    }).some((failure) => failure.includes("stale id UI-999")),
  );
});

test("every verified rule needs a UI contract or an explicit exception", () => {
  assert.deepEqual(
    uiRuleCoverageFailures({
      verifiedRuleIds: ["A-01", "B-01"],
      contracts: [{ id: "UI-TEST", ruleIds: ["A-01"] }],
      contractExceptions: [],
      exceptions: [],
    }),
    ["verified engine rule B-01 has no UI contract and no exception"],
  );
  assert.deepEqual(
    uiRuleCoverageFailures({
      verifiedRuleIds: ["A-01", "B-01"],
      contracts: [{ id: "UI-TEST", ruleIds: ["A-01"] }],
      contractExceptions: [],
      exceptions: [exception("B-01")],
    }),
    [],
  );
  assert.ok(
    uiRuleCoverageFailures({
      verifiedRuleIds: ["A-01"],
      contracts: [{ id: "UI-TEST", ruleIds: ["A-01"] }],
      contractExceptions: [],
      exceptions: [exception("A-01")],
    }).some((failure) => failure.includes("already has a UI contract")),
  );
  assert.ok(
    uiRuleCoverageFailures({
      verifiedRuleIds: ["A-01"],
      contracts: [{ id: "UI-TEST", ruleIds: [] }],
      contractExceptions: [],
      exceptions: [exception("Z-99")],
    }).some((failure) => failure.includes("stale id Z-99")),
  );
});

test("a BROWSER_VERIFIED contract must name a browser case the suite runs", () => {
  const entries = new Map([
    ["scripts/browser-check.ts::real case", { key: "scripts/browser-check.ts::real case" }],
  ]);

  const contract = (id: string, tests: string) => ({
    id,
    evidence: "BROWSER_VERIFIED",
    ruleIds: ["SYS-UI-02"],
    testRefs: ["scripts/browser-check.ts"],
    tests,
  });

  assert.deepEqual(
    uiContractEvidenceFailures({
      contracts: [contract("UI-910", "scripts/browser-check.ts imaginary case")],
      entries,
      exceptions: [],
    }),
    ["UI-910 names a browser case the suite does not run: imaginary case"],
  );
  assert.deepEqual(
    uiContractEvidenceFailures({
      contracts: [contract("UI-911", "scripts/browser-check.ts real case")],
      entries,
      exceptions: [],
    }),
    [],
  );
  assert.deepEqual(
    uiContractEvidenceFailures({
      contracts: [contract("UI-912", "scripts/browser-check.ts")],
      entries,
      exceptions: [],
    }),
    ["UI-912 is BROWSER_VERIFIED without a named browser case"],
  );
});

test("a contract exception fails when the contract already has behavioral evidence", () => {
  const entries = new Map([
    ["scripts/browser-check.ts::real case", { key: "scripts/browser-check.ts::real case" }],
  ]);

  assert.deepEqual(
    uiContractEvidenceFailures({
      contracts: [
        {
          id: "UI-913",
          evidence: "BROWSER_VERIFIED",
          ruleIds: ["SYS-UI-03"],
          testRefs: ["scripts/browser-check.ts"],
          tests: "scripts/browser-check.ts real case",
        },
      ],
      entries,
      exceptions: [exception("UI-913")],
    }),
    ["UI-913 is listed in ui-contract-exceptions.json but already has behavioral evidence"],
  );
});

test("a COMPONENT_TESTED contract needs its cited test in the manifest", () => {
  const contract = {
    id: "UI-914",
    evidence: "COMPONENT_TESTED",
    ruleIds: ["SYS-UI-04"],
    testRefs: ["src/ui/screens/a.test.ts"],
    tests: "",
  };

  assert.deepEqual(
    uiContractEvidenceFailures({ contracts: [contract], entries: new Map(), exceptions: [] }),
    ["UI-914 is COMPONENT_TESTED without a current src/ui test in the manifest"],
  );
  assert.deepEqual(
    uiContractEvidenceFailures({
      contracts: [contract],
      entries: new Map([
        ["src/ui/screens/a.test.ts::renders", { key: "src/ui/screens/a.test.ts::renders" }],
      ]),
      exceptions: [],
    }),
    [],
  );
});

test("a rule exception reason must name its rule id", () => {
  assert.deepEqual(
    uiRuleCoverageFailures({
      verifiedRuleIds: ["BMR-ASSASSIN-01"],
      contracts: [{ id: "UI-TEST", ruleIds: [] }],
      contractExceptions: [],
      exceptions: [
        {
          ...exception("BMR-ASSASSIN-01"),
          reason: "Surface: the role card.",
        },
      ],
    }),
    ["ui-rule-exceptions.json reason for BMR-ASSASSIN-01 must name its rule id"],
  );
});

test("an excepted contract does not cover its rules", () => {
  const contracts = [{ id: "UI-EXC", ruleIds: ["A-01"] }];
  const contractExceptions = [exception("UI-EXC")];
  assert.deepEqual(
    uiRuleCoverageFailures({
      verifiedRuleIds: ["A-01"],
      contracts,
      contractExceptions,
      exceptions: [],
    }),
    ["verified engine rule A-01 has no UI contract and no exception"],
  );
  assert.deepEqual(
    uiRuleCoverageFailures({
      verifiedRuleIds: ["A-01"],
      contracts,
      contractExceptions,
      exceptions: [exception("A-01")],
    }),
    [],
  );
});
