#!/usr/bin/env node
// Render the human-readable trace matrices from traceability.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DIR = join(ROOT, "docs", "audits", "verification-gates");
const TRACE = join(DIR, "traceability.json");
const OFFICIAL_OUT = join(ROOT, "reports", "traceability-matrix.md");
const UI_OUT = join(ROOT, "reports", "ui-contract-test-matrix.md");

interface Trace {
  officialRules: Array<{
    id: string;
    category: string;
    status: string;
    engineRuleIds: string[];
    engineTests: Array<{ file: string; name: string }>;
    uiContractIds: string[];
    uiTests: string[];
    note: string;
  }>;
  uiContracts: Array<{
    id: string;
    surface: string;
    element: string;
    status: string;
    evidence: string;
    ruleIds: string[];
    testRefs: string[];
    note: string;
  }>;
  summary: Record<string, number>;
}

// SAFETY: traceability.json is a generated repository artifact matching the Trace interface.
const trace = JSON.parse(readFileSync(TRACE, "utf8")) as Trace;
const statusCounts = new Map<string, number>();

for (const rule of trace.officialRules) {
  statusCounts.set(rule.status, (statusCounts.get(rule.status) ?? 0) + 1);
}

const uiStatusCounts = new Map<string, number>();

for (const contract of trace.uiContracts) {
  uiStatusCounts.set(contract.status, (uiStatusCounts.get(contract.status) ?? 0) + 1);
}

const official = `# Official Rule → Engine Test → UI Contract traceability

Generated from \`traceability.json\` by \`scripts/verification/render-matrix.ts\`. Do not edit by hand.

## Summary

| Metric | Count |
|---|---:|
| Official rules | ${trace.officialRules.length} |
${[...statusCounts].map(([key, value]) => `| ${key} | ${value} |`).join("\n")}
| Engine rules | ${trace.summary.engineRules} |
| UI contracts | ${trace.summary.uiContracts} |
| Official rules with no dedicated UI surface | ${trace.summary.NO_UI_CONTRACT ?? 0} |

A row is a **mapping**, not a proof of sentence-level equivalence. \`ENGINE_VERIFIED\` means at least one current engine test carries an engine rule ID; \`ENGINE_PARTIAL\` means at least one host-choice or unverified row weakens the rule. The official rule may be broader than the mapped engine rows.

## Official rules

| Official rule | Status | Engine rules | Current engine tests | UI contracts | UI tests | Note |
|---|---|---|---|---|---|---:|---|
${trace.officialRules
  .map(
    (rule) =>
      `| ${rule.id} | \`${rule.status}\` | ${rule.engineRuleIds.join("<br>") || "—"} | ${rule.engineTests.length} | ${rule.uiContractIds.join("<br>") || "—"} | ${rule.uiTests.length} | ${rule.note.replace(/\|/g, "\\|")} |`,
  )
  .join("\n")}
`;

const ui = `# UI Contract → Test traceability

Generated from \`traceability.json\` by \`scripts/verification/render-matrix.ts\`. Do not edit by hand.

## Summary

| Status | Count |
|---|---:|
${[...uiStatusCounts].map(([key, value]) => `| ${key} | ${value} |`).join("\n")}

A \`STATIC_VERIFIED\` row is a review status, not a passing gate test. Every non-compliant or static-only contract is listed in \`uncovered.json\` with its issue and required task.

| Contract | Surface | Element | Rule IDs | Status | Evidence | Test refs | Note |
|---|---|---|---|---|---|---|---|
${trace.uiContracts
  .map(
    (contract) =>
      `| ${contract.id} | ${contract.surface} | ${contract.element} | ${contract.ruleIds.join("<br>") || "—"} | \`${contract.status}\` | \`${contract.evidence}\` | ${contract.testRefs.join("<br>") || "—"} | ${contract.note.replace(/\|/g, "\\|")} |`,
  )
  .join("\n")}
`;

/** Failures for missing or stale generated trace matrices; empty when both are current. */
export function matrixOutputFailures(input: {
  officialPath: string;
  uiPath: string;
  official: string;
  ui: string;
}): string[] {
  const failures: string[] = [];

  if (!existsSync(input.officialPath)) {
    failures.push(
      `reports/traceability-matrix.md is missing; run node scripts/verification/render-matrix.ts`,
    );
  } else if (readFileSync(input.officialPath, "utf8") !== input.official) {
    failures.push(
      "reports/traceability-matrix.md is stale; run node scripts/verification/render-matrix.ts",
    );
  }

  if (!existsSync(input.uiPath)) {
    failures.push(
      `reports/ui-contract-test-matrix.md is missing; run node scripts/verification/render-matrix.ts`,
    );
  } else if (readFileSync(input.uiPath, "utf8") !== input.ui) {
    failures.push(
      "reports/ui-contract-test-matrix.md is stale; run node scripts/verification/render-matrix.ts",
    );
  }

  return failures;
}

function main(): void {
  if (process.argv.includes("--check")) {
    const failures = matrixOutputFailures({
      officialPath: OFFICIAL_OUT,
      uiPath: UI_OUT,
      official,
      ui,
    });

    if (failures.length) {
      for (const failure of failures) console.error(failure);
      process.exit(1);
    }

    console.log(
      `Trace matrices regenerate: ${trace.officialRules.length} official rules, ${trace.uiContracts.length} UI contracts.`,
    );
  } else {
    mkdirSync(dirname(OFFICIAL_OUT), { recursive: true });
    writeFileSync(OFFICIAL_OUT, official);
    writeFileSync(UI_OUT, ui);
    console.log(`Wrote ${OFFICIAL_OUT} and ${UI_OUT}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
