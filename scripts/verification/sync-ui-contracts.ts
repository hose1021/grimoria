#!/usr/bin/env node
// Generate the `ruleIds` field of every UI contract from the rule registry.
//
// A verified engine rule belongs to exactly one screen family. The mapping
// below names that family; it never names an individual rule id. Existing ids
// stay in place, so the reviewed contract data survives, and any verified rule
// the contracts do not mention yet is appended to its family contract.
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const UI = join(ROOT, "docs", "audits", "verification-gates", "ui-contracts.json");
const ROLES = join(ROOT, "rules", "roles");
const SHARED = join(ROOT, "rules", "shared.json");

interface UiContract {
  id: string;
  ruleIds: string[];
  [key: string]: unknown;
}

interface UiFile {
  version: number;
  commit: string;
  generatedAt: string;
  contracts: UiContract[];
}

interface RegistryRule {
  id: string;
  level: string;
}

function verifiedRules(): Array<{ id: string; role: string | null }> {
  const out: Array<{ id: string; role: string | null }> = [];
  for (const file of readdirSync(ROLES)) {
    if (!file.endsWith(".json")) continue;
    const doc = JSON.parse(readFileSync(join(ROLES, file), "utf8")) as { rules: RegistryRule[] };
    const role = file.slice(0, -".json".length);
    for (const rule of doc.rules) if (rule.level === "verified") out.push({ id: rule.id, role });
  }
  if (existsSync(SHARED)) {
    const doc = JSON.parse(readFileSync(SHARED, "utf8")) as { rules: RegistryRule[] };
    for (const rule of doc.rules)
      if (rule.level === "verified") out.push({ id: rule.id, role: null });
  }
  return out.sort((a, b) => a.id.localeCompare(b.id));
}

/** The one screen family that renders this rule's state or outcome. */
function familyContract(rule: { id: string; role: string | null }): string | null {
  if (rule.role) return "UI-088";
  if (rule.id.startsWith("SYS-EFFECTS")) return "UI-074";
  if (rule.id.startsWith("SYS-SCRIPTS")) return "UI-075";
  if (rule.id.startsWith("SYS-SETUP")) return "UI-008";
  if (rule.id.startsWith("SYS-STATE")) return "UI-078";
  if (rule.id.startsWith("SYS-VOTES")) return "UI-047";
  if (rule.id === "TB-BARON-01") return "UI-008";
  return null;
}

function render(file: UiFile, rules: Array<{ id: string; role: string | null }>): string {
  const contracts = file.contracts.map((contract) => ({
    ...contract,
    ruleIds: [...new Set(contract.ruleIds ?? [])].sort(),
  }));
  const byId = new Map(contracts.map((contract) => [contract.id, contract]));
  const covered = new Set(contracts.flatMap((contract) => contract.ruleIds));
  const failures: string[] = [];
  for (const rule of rules) {
    if (covered.has(rule.id)) continue;
    const target = familyContract(rule);
    if (!target || !byId.has(target)) {
      failures.push(`${rule.id} has no UI contract family`);
      continue;
    }
    byId.get(target)!.ruleIds.push(rule.id);
    covered.add(rule.id);
  }
  if (failures.length) {
    for (const failure of failures) console.error(failure);
    process.exitCode = 1;
  }
  for (const contract of contracts) contract.ruleIds.sort();
  return JSON.stringify({ ...file, contracts }, null, 2) + "\n";
}

function main(): void {
  const file = JSON.parse(readFileSync(UI, "utf8")) as UiFile;
  const text = render(file, verifiedRules());
  if (process.argv.includes("--check")) {
    if (readFileSync(UI, "utf8") !== text) {
      console.error(
        "ui-contracts.json ruleIds are stale; run node scripts/verification/sync-ui-contracts.ts",
      );
      process.exit(1);
    }
    console.log(
      `UI contract rule ids are current: ${file.contracts.length} contracts, ${new Set(file.contracts.flatMap((contract) => contract.ruleIds ?? [])).size} rule ids.`,
    );
    return;
  }
  writeFileSync(UI, text);
  console.log(
    `Wrote ${UI}: ${file.contracts.length} contracts, ${new Set(file.contracts.flatMap((contract) => contract.ruleIds ?? [])).size} rule ids.`,
  );
}

main();
