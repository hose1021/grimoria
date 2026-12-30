#!/usr/bin/env node
// Strict validation and legacy parity for the language-neutral rule registry.
// The supported JSON Schema subset is checked by hand below; a record passes
// only when every field, identifier, role and test reference resolves.
import { execFileSync } from "node:child_process";
import { matrixLevelRows, matrixRuleRows, parseRuleDoc } from "./rule-traceability.ts";
import { uiRuleCoverageFailures } from "./verification/gate-rules.ts";
import type { UiException } from "./verification/gate-rules.ts";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isExternalArray, isExternalRecord, isString } from "../src/core/model/external.ts";

export interface RegistryTest {
  file: string;
  name: string;
}

export interface RegistryRule {
  id: string;
  roleId?: string;
  edition: string;
  level: string;
  revision: string;
  requirement: string;
  assertingTests: RegistryTest[];
}

export interface RegistryContext {
  knownRoles: ReadonlySet<string>;
  tests: ReadonlyMap<string, ReadonlySet<string>>;
  skipped: ReadonlyMap<string, ReadonlySet<string>>;
  fileRole?: string;
  shared?: boolean;
}

export type Validation = { ok: true; rules: RegistryRule[] } | { ok: false; errors: string[] };

interface Levels {
  [level: string]: true | undefined;
}

const LEVELS: Levels = {
  verified: true,
  "implemented-unverified": true,
  "host-choice": true,
  unsupported: true,
};

const ID = /^(TB|BMR|SNV|CAR|SYS)-[A-Z0-9]+-[0-9]{2}$/;

interface EditionPrefixes {
  [edition: string]: string;
}

const EDITION_PREFIX: EditionPrefixes = {
  tb: "TB",
  bmr: "BMR",
  snv: "SNV",
  carousel: "CAR",
  shared: "SYS",
};

const REVISION = /^\S(?:.*\S)?$/;

const RULE_KEYS = new Set([
  "id",
  "roleId",
  "edition",
  "level",
  "revision",
  "requirement",
  "assertingTests",
]);

const TEST_KEYS = new Set(["file", "name"]);

export function validateRegistry(raw: ExternalValue, context: RegistryContext): Validation {
  const errors: string[] = [];

  if (!isExternalRecord(raw)) return { ok: false, errors: ["registry is not an object"] };
  const root = raw;

  for (const key of Object.keys(root))
    if (key !== "schemaVersion" && key !== "rules") errors.push(`unknown root field: ${key}`);

  if (root.schemaVersion !== 1) errors.push("schemaVersion must be 1");

  if (!isExternalArray(root.rules))
    return { ok: false, errors: [...errors, "rules must be an array"] };
  const rules: RegistryRule[] = [];
  const seen = new Set<string>();

  for (const [index, entry] of root.rules.entries()) {
    const where = `rules[${index}]`;

    if (!isExternalRecord(entry)) {
      errors.push(`${where} is not an object`);
      continue;
    }

    const rule = entry;

    for (const key of Object.keys(rule))
      if (!RULE_KEYS.has(key)) errors.push(`${where}: unknown field ${key}`);

    const id = isString(rule.id) && ID.test(rule.id) ? rule.id : null;

    if (id === null) errors.push(`${where}: invalid id`);
    else if (seen.has(id)) errors.push(`${where}: duplicate id ${id}`);
    else seen.add(id);

    const edition = isString(rule.edition) && rule.edition in EDITION_PREFIX ? rule.edition : null;

    if (edition === null) errors.push(`${where}: invalid edition`);
    else if (id !== null && !id.startsWith(`${EDITION_PREFIX[edition]}-`))
      errors.push(`${where}: id does not match edition ${edition}`);

    const level = isString(rule.level) && LEVELS[rule.level] === true ? rule.level : null;

    if (level === null) errors.push(`${where}: invalid level`);

    const revision = isString(rule.revision) ? rule.revision : null;

    if (revision === null || !REVISION.test(revision) || [...revision].length < 2)
      errors.push(`${where}: invalid revision`);

    const requirement = isString(rule.requirement) ? rule.requirement : null;

    if (requirement === null || requirement.length === 0)
      errors.push(`${where}: empty requirement`);

    let roleId: string | undefined;

    if (rule.roleId !== undefined) {
      if (!isString(rule.roleId) || !context.knownRoles.has(rule.roleId))
        errors.push(`${where}: unknown roleId ${String(rule.roleId)}`);
      else roleId = rule.roleId;
    }

    if (context.fileRole && rule.roleId !== context.fileRole)
      errors.push(`${where}: roleId must be ${context.fileRole} in this file`);

    if (context.shared && rule.roleId !== undefined)
      errors.push(`${where}: shared rules carry no roleId`);

    const tests: RegistryTest[] = [];
    const citationKeys = new Set<string>();

    if (!isExternalArray(rule.assertingTests) || rule.assertingTests.length === 0)
      errors.push(`${where}: no assertingTests`);
    else
      for (const [testIndex, test] of rule.assertingTests.entries()) {
        const at = `${where}.assertingTests[${testIndex}]`;

        if (!isExternalRecord(test)) {
          errors.push(`${at} is not an object`);
          continue;
        }

        const citation = test;

        for (const key of Object.keys(citation))
          if (!TEST_KEYS.has(key)) errors.push(`${at}: unknown field ${key}`);

        const file = citation.file;
        const name = citation.name;

        if (!isString(file) || !isString(name) || file.length === 0 || name.length === 0) {
          errors.push(`${at}: file and name must be non-empty strings`);
          continue;
        }

        const names = context.tests.get(file);

        if (!names) errors.push(`${at}: missing test file ${file}`);
        else if (!names.has(name))
          errors.push(`${at}: ${file} has no test ${JSON.stringify(name)}`);

        if (context.skipped.get(file)?.has(name)) errors.push(`${at}: test is skipped`);
        const citationKey = file + "\0" + name;

        if (citationKeys.has(citationKey))
          errors.push(`${at}: duplicate citation ${file} "${name}"`);
        citationKeys.add(citationKey);
        tests.push({ file, name });
      }

    if (errors.length) continue;

    if (
      id === null ||
      edition === null ||
      level === null ||
      revision === null ||
      requirement === null
    )
      continue;

    const ruleRecord: RegistryRule = {
      id,
      edition,
      level,
      revision,
      requirement,
      assertingTests: tests,
    };

    if (roleId !== undefined) ruleRecord.roleId = roleId;
    rules.push(ruleRecord);
  }

  return errors.length ? { ok: false, errors } : { ok: true, rules };
}

export interface CitationCorrection {
  id: string;
  from: { file: string; name: string };
  to: { file: string; name: string };
  reason: string;
}

export function correctionUniquenessFailures(corrections: readonly CitationCorrection[]): string[] {
  const keys = new Set<string>();
  const failures: string[] = [];

  for (const correction of corrections) {
    const key = correctionKey(correction.id, correction.from);

    if (keys.has(key))
      failures.push(
        `${correction.id}: duplicate correction for ${correction.from.file} "${correction.from.name}"`,
      );
    keys.add(key);
  }

  return failures;
}

function correctionKey(id: string, from: { file: string; name: string }): string {
  return id + "\0" + from.file + "\0" + from.name;
}

/** Applies every recorded correction to a citation, matched by its full identity. */
function correctedCitation(
  id: string,
  citation: { file: string; name: string },
  corrections: ReadonlyMap<string, CitationCorrection>,
): { file: string; name: string } {
  return corrections.get(correctionKey(id, citation))?.to ?? citation;
}

export function citationParityFailures(
  baseline: Record<string, Array<{ file: string; name: string }>>,
  registry: ReadonlyMap<string, Array<{ file: string; name: string }>>,
  corrections: readonly CitationCorrection[],
): string[] {
  const failures: string[] = [];

  const byFrom = new Map(
    corrections.map((correction) => [correctionKey(correction.id, correction.from), correction]),
  );

  for (const [id, citations] of Object.entries(baseline)) {
    const own = registry.get(id) ?? [];

    for (const citation of citations) {
      const corrected = correctedCitation(id, citation, byFrom);

      if (!own.some((entry) => entry.file === corrected.file && entry.name === corrected.name))
        failures.push(`${id}: missing ${corrected.file} "${corrected.name}"`);
    }
  }

  for (const correction of corrections) {
    const citations = baseline[correction.id] ?? [];

    const hasSource = citations.some(
      (entry) => entry.file === correction.from.file && entry.name === correction.from.name,
    );

    const hasTarget = citations.some(
      (entry) => entry.file === correction.to.file && entry.name === correction.to.name,
    );

    if (!hasSource && !hasTarget)
      failures.push(
        `${correction.id}: correction source is not in the baseline and it is not applied`,
      );

    if (
      !(registry.get(correction.id) ?? []).some(
        (entry) => entry.file === correction.to.file && entry.name === correction.to.name,
      )
    )
      failures.push(`${correction.id}: correction target is missing from the registry`);
  }

  return failures;
}

/** The matrix rows of a document, parsed once for the citation and level checks. */
function matrixRows(matrix: string) {
  const cellsOf = (line: string): string[] | null => {
    const trimmed = line.trim();

    if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;

    return trimmed
      .slice(1, -1)
      .split("|")
      .map((cell) => cell.trim());
  };

  return matrixRuleRows(
    matrix
      .split("\n")
      .map(cellsOf)
      .filter((cells) => cells !== null),
  );
}

export function legacyCitations(matrix: string, ruleDocs: ReadonlyMap<string, string>) {
  const out: Record<string, Array<{ file: string; name: string }>> = {};

  for (const row of matrixRows(matrix)) {
    if (row.id === null) continue;
    out[row.id] ??= [];
    out[row.id].push(...row.citations);
  }

  for (const source of ruleDocs.values())
    for (const rule of parseRuleDoc(source).rules) {
      out[rule.id] ??= [];
      out[rule.id].push(...rule.citations);
    }

  for (const [id, citations] of Object.entries(out)) {
    const seen = new Set<string>();
    out[id] = citations.filter((citation) => {
      const key = citation.file + "\0" + citation.name;

      if (seen.has(key)) return false;
      seen.add(key);

      return true;
    });
  }

  return out;
}

export function citationBaselineFailures(
  accepted: Record<string, Array<{ file: string; name: string }>>,
  current: Record<string, Array<{ file: string; name: string }>>,
  corrections: readonly CitationCorrection[],
): string[] {
  const failures: string[] = [];

  const byFrom = new Map(
    corrections.map((correction) => [correctionKey(correction.id, correction.from), correction]),
  );

  for (const [id, citations] of Object.entries(accepted)) {
    const own = current[id] ?? [];

    for (const citation of citations) {
      const expected = correctedCitation(id, citation, byFrom);

      if (!own.some((entry) => entry.file === expected.file && entry.name === expected.name))
        failures.push(`${id}: accepted citation lost: ${citation.file} "${citation.name}"`);
    }
  }

  return failures;
}

export function parity(legacy: RegistryRule[], registry: RegistryRule[]): string[] {
  const key = (rule: RegistryRule) =>
    JSON.stringify({
      ...rule,
      assertingTests: [...rule.assertingTests].sort((a, b) =>
        (a.file + a.name).localeCompare(b.file + b.name),
      ),
    });

  const left = new Map(legacy.map((rule) => [rule.id, key(rule)]));
  const right = new Map(registry.map((rule) => [rule.id, key(rule)]));
  const differences = new Set<string>();

  for (const [id, value] of left) if (right.get(id) !== value) differences.add(id);

  for (const id of right.keys()) if (!left.has(id)) differences.add(id);

  return [...differences].sort();
}

export function legacyLevels(matrix: string): Map<string, string> {
  const out = new Map<string, string>();

  for (const row of matrixLevelRows(matrix)) out.set(row.id, row.level);

  return out;
}

interface LevelRank {
  [level: string]: number;
}

const LEVEL_RANK: LevelRank = {
  unsupported: 0,
  "host-choice": 1,
  "implemented-unverified": 2,
  verified: 3,
};

/**
 * A level accepted on the target branch cannot fall. A raise is allowed, and a
 * rule may not disappear: the registry is the reviewed classification, and a
 * silent downgrade would weaken the acceptance evidence. An unknown accepted
 * level is a corrupted record, so it fails instead of ranking below every value.
 */
export function levelParityFailures(
  accepted: ReadonlyMap<string, string>,
  current: ReadonlyMap<string, string>,
): string[] {
  const failures: string[] = [];

  for (const [id, level] of accepted) {
    if (!Object.hasOwn(LEVEL_RANK, level)) {
      failures.push(`${id}: the target branch holds an unknown level ${JSON.stringify(level)}`);
      continue;
    }

    const now = current.get(id);

    if (now === undefined) failures.push(`${id}: the registry dropped a rule the target accepted`);
    else if ((LEVEL_RANK[now] ?? -1) < (LEVEL_RANK[level] ?? -1))
      failures.push(`${id}: level dropped from ${level} to ${now}`);
  }

  return failures;
}

export function crossReferences(
  files: ReadonlyMap<string, RegistryRule[]>,
  atomicTargets: readonly string[],
): string[] {
  const errors: string[] = [];
  const seen = new Map<string, string>();

  for (const [path, rules] of files) {
    for (const rule of rules) {
      const prior = seen.get(rule.id);

      if (prior) errors.push(`duplicate id ${rule.id}: ${prior} and ${path}`);
      else seen.set(rule.id, path);
    }
  }

  for (const target of atomicTargets)
    if (!seen.has(target)) errors.push(`atomic map target ${target} has no registry rule`);

  return errors;
}

export function loadContext(root: string): RegistryContext {
  // SAFETY: docs/audits/verification-gates/test-manifest.json lists generated test entries.
  const data = JSON.parse(
    readFileSync(join(root, "docs/audits/verification-gates/test-manifest.json"), "utf8"),
  ) as {
    tests: Array<{ file: string; name: string; skipped?: true }>;
  };

  const tests = new Map<string, Set<string>>();
  const skipped = new Map<string, Set<string>>();

  for (const test of data.tests) {
    if (!tests.has(test.file)) tests.set(test.file, new Set());
    tests.get(test.file)!.add(test.name);

    if (test.skipped) {
      if (!skipped.has(test.file)) skipped.set(test.file, new Set());
      skipped.get(test.file)!.add(test.name);
    }
  }

  const rolesDir = join(root, "src/core/roles");

  const knownRoles = new Set(
    readdirSync(rolesDir).filter((name) => {
      try {
        return statSync(join(rolesDir, name, "role.ts")).isFile();
      } catch {
        return false;
      }
    }),
  );

  return { knownRoles, tests, skipped };
}

function registryFiles(dir: string): string[] {
  const out: string[] = [];

  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);

    if (statSync(path).isDirectory()) out.push(...registryFiles(path));
    else if (entry.endsWith(".json")) out.push(path);
  }

  return out.sort();
}

function main(): void {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const context = loadContext(root);
  const validated = new Map<string, RegistryRule[]>();

  for (const file of registryFiles(join(root, "rules"))) {
    const relative = file
      .slice(join(root, "rules").length + 1)
      .split("\\")
      .join("/");

    const ownership = relative.startsWith("roles/")
      ? { fileRole: relative.replace(/^roles\//, "").replace(/\.json$/, "") }
      : relative === "shared.json"
        ? { shared: true }
        : {};

    const result = validateRegistry(JSON.parse(readFileSync(file, "utf8")), {
      ...context,
      ...ownership,
    });

    if (!result.ok) {
      for (const error of result.errors) console.error(`${file}: ${error}`);
      process.exitCode = 1;
      continue;
    }

    validated.set(file, result.rules);
  }

  // SAFETY: docs/audits/verification-gates/atomic-map.json maps groups to rule id lists.
  const atomic = JSON.parse(
    readFileSync(join(root, "docs/audits/verification-gates/atomic-map.json"), "utf8"),
  ) as { rules: Record<string, string[]> };

  const targets = [...new Set(Object.values(atomic.rules).flat())];

  for (const error of crossReferences(validated, targets)) {
    console.error(error);
    process.exitCode = 1;
  }

  if (process.exitCode) return;

  // SAFETY: docs/audits/verification-gates/ui-contracts.json is the generated UI contract list.
  const uiFile = JSON.parse(
    readFileSync(join(root, "docs/audits/verification-gates/ui-contracts.json"), "utf8"),
  ) as { contracts: Array<{ id: string; ruleIds?: string[] }> };

  // SAFETY: docs/audits/verification-gates/ui-rule-exceptions.json is the generated review list.
  const uiExceptions = JSON.parse(
    readFileSync(join(root, "docs/audits/verification-gates/ui-rule-exceptions.json"), "utf8"),
  ) as { exceptions: UiException[] };

  // SAFETY: docs/audits/verification-gates/ui-contract-exceptions.json is the generated review list.
  const contractExceptions = JSON.parse(
    readFileSync(join(root, "docs/audits/verification-gates/ui-contract-exceptions.json"), "utf8"),
  ) as { exceptions: UiException[] };

  const coverage = uiRuleCoverageFailures({
    verifiedRuleIds: [...validated.values()]
      .flat()
      .filter((rule) => rule.level === "verified")
      .map((rule) => rule.id),
    contracts: uiFile.contracts.map((contract) => ({
      id: contract.id,
      ruleIds: contract.ruleIds ?? [],
    })),
    contractExceptions: contractExceptions.exceptions,
    exceptions: uiExceptions.exceptions,
  });

  if (coverage.length) {
    for (const failure of coverage) console.error(failure);
    console.error(`UI rule coverage failed for ${coverage.length} rule(s)`);
    process.exitCode = 1;

    return;
  }

  const againstIndex = process.argv.indexOf("--against");

  if (againstIndex >= 0) {
    const ref = process.argv[againstIndex + 1];

    if (!ref) {
      console.error("--against needs a git ref");
      process.exitCode = 1;

      return;
    }

    let matrixText: string;

    try {
      execFileSync("git", ["rev-parse", "--verify", ref], { cwd: root, stdio: "ignore" });
      matrixText = execFileSync("git", ["show", `${ref}:docs/rules-matrix.md`], {
        cwd: root,
        encoding: "utf8",
      });
    } catch (error) {
      console.error(`cannot read the legacy rule sources at ${ref}: ${String(error)}`);
      process.exitCode = 1;

      return;
    }

    const ruleDocs = new Map<string, string>();

    try {
      const listing = execFileSync(
        "git",
        ["ls-tree", "-r", "--name-only", ref, "--", "src/core/roles"],
        { cwd: root, encoding: "utf8" },
      );

      for (const file of listing.split("\n").filter((entry) => entry.endsWith("/rule.md"))) {
        ruleDocs.set(
          file,
          execFileSync("git", ["show", `${ref}:${file}`], { cwd: root, encoding: "utf8" }),
        );
      }
    } catch (error) {
      console.error(`cannot read the legacy role documents at ${ref}: ${String(error)}`);
      process.exitCode = 1;

      return;
    }

    const legacy = legacyCitations(matrixText, ruleDocs);
    const registry = new Map<string, Array<{ file: string; name: string }>>();
    const levels = new Map<string, string>();

    for (const rule of [...validated.values()].flat()) {
      registry.set(rule.id, rule.assertingTests);
      levels.set(rule.id, rule.level);
    }

    // SAFETY: fixtures/conformance/citation-corrections.json is the reviewed correction fixture.
    const corrections = (
      JSON.parse(
        readFileSync(join(root, "fixtures/conformance/citation-corrections.json"), "utf8"),
      ) as { corrections: CitationCorrection[] }
    ).corrections;

    const duplicateCorrections = correctionUniquenessFailures(corrections);

    const failures = [
      ...duplicateCorrections,
      ...citationParityFailures(legacy, registry, corrections),
      ...levelParityFailures(legacyLevels(matrixText), levels),
    ];

    if (failures.length) {
      for (const failure of failures) console.error(failure);
      console.error(`citation legacy parity failed for ${failures.length} citation(s)`);
      process.exitCode = 1;

      return;
    }

    console.log(
      `Citation and level legacy parity passed: ${Object.keys(legacy).length} rules at ${ref}.`,
    );
  }

  const rules = [...validated.values()].reduce((sum, list) => sum + list.length, 0);
  console.log(`Rule registry check passed: ${rules} rule(s).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
