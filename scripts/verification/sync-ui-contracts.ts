#!/usr/bin/env node
// Check that every verified engine rule has a UI contract or an explicit,
// dated exception. The script never writes contract data: a missing rule is a
// failure for the author to justify, not something the tool papers over.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { uiRuleCoverageFailures } from "./gate-rules.ts";
import type { UiException } from "./gate-rules.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const UI = join(ROOT, "docs", "audits", "verification-gates", "ui-contracts.json");
const RULE_EXCEPTIONS = join(
  ROOT,
  "docs",
  "audits",
  "verification-gates",
  "ui-rule-exceptions.json",
);
const CONTRACT_EXCEPTIONS = join(
  ROOT,
  "docs",
  "audits",
  "verification-gates",
  "ui-contract-exceptions.json",
);

interface RegistryRule {
  id: string;
  level: string;
}

/** Every verified engine rule, from the canonical registry. */
export function verifiedRuleIds(root: string): string[] {
  const out: string[] = [];
  for (const file of readdirSync(join(root, "rules", "roles"))) {
    if (!file.endsWith(".json")) continue;
    const doc = JSON.parse(readFileSync(join(root, "rules", "roles", file), "utf8")) as {
      rules: RegistryRule[];
    };
    for (const rule of doc.rules) if (rule.level === "verified") out.push(rule.id);
  }
  if (existsSync(join(root, "rules", "shared.json"))) {
    const doc = JSON.parse(readFileSync(join(root, "rules", "shared.json"), "utf8")) as {
      rules: RegistryRule[];
    };
    for (const rule of doc.rules) if (rule.level === "verified") out.push(rule.id);
  }
  return out;
}

/** The pure check the CLI uses; a fixture can call it without a repository. */
export function contractCoverageFailures(input: {
  verifiedRuleIds: string[];
  contracts: Array<{ id: string; ruleIds: string[] }>;
  contractExceptions: UiException[];
  exceptions: UiException[];
}): string[] {
  return uiRuleCoverageFailures(input);
}

function main(): void {
  const uiFile = JSON.parse(readFileSync(UI, "utf8")) as {
    commit?: unknown;
    generatedAt?: unknown;
    contracts: Array<{ id: string; ruleIds?: string[] }>;
  };
  const contracts = uiFile.contracts;
  const exceptions = (
    JSON.parse(readFileSync(RULE_EXCEPTIONS, "utf8")) as { exceptions: UiException[] }
  ).exceptions;
  const contractExceptions = (
    JSON.parse(readFileSync(CONTRACT_EXCEPTIONS, "utf8")) as { exceptions: UiException[] }
  ).exceptions;
  const failures = contractCoverageFailures({
    verifiedRuleIds: verifiedRuleIds(ROOT),
    contracts: contracts.map((contract) => ({
      id: contract.id,
      ruleIds: contract.ruleIds ?? [],
    })),
    contractExceptions,
    exceptions,
  });
  if (typeof uiFile.commit !== "string" || !/^[0-9a-f]{40}$/.test(uiFile.commit)) {
    failures.push("ui-contracts.json commit must be an exact 40-character commit sha");
  }
  if (typeof uiFile.generatedAt !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(uiFile.generatedAt)) {
    failures.push("ui-contracts.json generatedAt must be an ISO date");
  }
  if (failures.length) {
    for (const failure of failures) console.error(failure);
    console.error(`UI rule coverage failed for ${failures.length} rule(s)`);
    process.exit(1);
  }
  console.log(
    `UI rule coverage passed: ${verifiedRuleIds(ROOT).length} verified rules, ${contracts.length} contracts, ${exceptions.length} exception(s).`,
  );
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) main();
