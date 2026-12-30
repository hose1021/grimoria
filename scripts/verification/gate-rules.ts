import { isObjectLike } from "../../src/core/model/external.ts";

// Pure rules for the verification gate.
//
// A test identity may disappear only through the committed allowlist with a
// reason. An official rule is verified only through an explicit atomic mapping.
// A skipped declaration is not evidence. These are the decisions the gate must
// make, isolated so they can be tested without a repository.

/** One indexed test identity. */
export interface CoverageEntry {
  key: string;
  skipped?: true;
}

/** One test citation: the file it lives in and the test name it names. */
export interface Citation {
  file: string;
  name: string;
}

export type OfficialStatus =
  | "ENGINE_VERIFIED"
  | "ENGINE_PARTIAL"
  | "ENGINE_UNVERIFIED"
  | "ROLE_LEVEL_ONLY"
  | "UNMAPPED";

/**
 * @param input.before the base-branch manifest entries
 * @param input.after the current manifest entries
 * @param input.allow the allowlist keyed by test identity
 * @returns failures, empty when every removal is justified
 */
export function coveragePinFailures(input: {
  before: CoverageEntry[];
  after: CoverageEntry[];
  allow: Record<string, string>;
}): string[] {
  const failures: string[] = [];
  const present = new Set(input.after.map((entry) => entry.key));

  for (const [key, reason] of Object.entries(input.allow)) {
    if (!reason.trim()) failures.push(`removed-tests.json needs a reason for ${key}`);

    if (present.has(key)) failures.push(`removed-tests.json lists ${key}, which still exists`);
  }

  const after = new Map(input.after.map((entry) => [entry.key, entry]));

  for (const entry of input.before) {
    if (input.allow[entry.key]) continue;
    const now = after.get(entry.key);

    if (!now) failures.push(`test removed without a removed-tests.json entry: ${entry.key}`);
    else if (now.skipped && !entry.skipped)
      failures.push(`test became skipped without a removed-tests.json entry: ${entry.key}`);
  }

  return failures;
}

/**
 * @param input.mapped whether an explicit atomic-map entry exists
 * @param input.engineRuleIds the mapped rows, or the role-level candidates
 * @param input.levels the levels of the mapped rows
 * @returns the status an official rule may claim
 */
export function officialRuleStatus(input: {
  mapped: boolean;
  engineRuleIds: string[];
  levels: string[];
}): OfficialStatus {
  if (!input.engineRuleIds.length) return "UNMAPPED";

  if (!input.mapped) return "ROLE_LEVEL_ONLY";

  if (input.levels.includes("unsupported")) return "ENGINE_UNVERIFIED";

  if (input.levels.includes("verified")) {
    return input.levels.length === 1 ? "ENGINE_VERIFIED" : "ENGINE_PARTIAL";
  }

  if (input.levels.includes("host-choice")) return "ENGINE_PARTIAL";

  if (input.levels.includes("implemented-unverified")) return "ENGINE_UNVERIFIED";

  return "UNMAPPED";
}

/**
 * @param input.ruleId the engine rule whose evidence is checked
 * @param input.citations the rule's cited tests
 * @param input.entries the manifest index, including skip state
 * @returns a failure message, or null when at least one cited test runs
 */
export function verifiedCitationFailure(input: {
  ruleId: string;
  citations: Citation[];
  entries: Map<string, CoverageEntry>;
}): string | null {
  const current = input.citations.filter(
    (citation) =>
      citation.name.includes(input.ruleId) &&
      input.entries.has(citation.file + "::" + citation.name),
  );

  if (!current.length) {
    return `verified engine rule ${input.ruleId} has no current citing test whose name carries the rule id`;
  }

  for (const citation of current) {
    if (input.entries.get(citation.file + "::" + citation.name)?.skipped) {
      return `verified engine rule ${input.ruleId} cites a skipped test: ${citation.file}::${citation.name}`;
    }
  }

  return null;
}

/**
 * @param input.contractId the contract whose cited source is checked
 * @param input.source its `source` note, semicolon-separated
 * @param input.exists proves whether a repository-relative path exists
 * @returns failures naming the contract and each missing file, empty when every path resolves
 */
export function contractSourceFailures(input: {
  contractId: string;
  source: string;
  exists: (path: string) => boolean;
}): string[] {
  const failures: string[] = [];
  const extension = /\.(?:ts|tsx|js|jsx|css|json|md)$/;

  const expand = (path: string): string[] => {
    const brace = /\{([^{}]+)\}/.exec(path);

    if (!brace) return [path];

    return brace[1]!
      .split(",")
      .flatMap((alternative) =>
        expand(
          path.slice(0, brace.index) +
            alternative.trim() +
            path.slice(brace.index + brace[0].length),
        ),
      );
  };

  for (const entry of input.source.split(";")) {
    const token = entry.trim().split(/\s+/)[0] ?? "";
    // Drop a line range; an ellipsis or a wildcard names no file.
    const path = token.replace(/:\d[\d,-]*$/, "");

    if (!path || path.includes("...") || path.includes("*")) continue;

    // A path is explicit: it contains a separator or ends in a source extension.
    // Free-text notes such as `publicGameView` name a symbol, not a file.
    if (!path.includes("/") && !extension.test(path)) continue;

    for (const candidate of expand(path)) {
      if (!input.exists(candidate))
        failures.push(`${input.contractId} cites missing source ${candidate}`);
    }
  }

  return failures;
}

/**
 * @param input.before the mapped official rule ids on the base branch
 * @param input.after the mapped official rule ids now
 * @param input.allow the allowlist keyed by official rule id
 * @returns failures, empty when no mapping was dropped silently
 */
export function downgradeFailures(input: {
  before: string[];
  after: string[];
  allow: Record<string, string>;
}): string[] {
  const failures: string[] = [];
  const after = new Set(input.after);

  for (const [id, reason] of Object.entries(input.allow)) {
    if (!reason.trim()) failures.push(`removed-verification.json needs a reason for ${id}`);

    if (after.has(id))
      failures.push(`removed-verification.json lists ${id}, which is still mapped`);
  }

  for (const id of input.before) {
    if (after.has(id) || input.allow[id]) continue;
    failures.push(`atomic mapping for ${id} was removed without a removed-verification.json entry`);
  }

  return failures;
}

/** One UI contract as the gate reads it; `testRefs` are files the trace resolved. */
export interface UiContractEvidence {
  id: string;
  evidence: string;
  ruleIds: string[];
  testRefs: string[];
  tests: string;
}

export const UI_DISPOSITIONS = [
  "shared-surface",
  "missing-screen-test",
  "app-internal-surface",
] as const;

export type UiDisposition = (typeof UI_DISPOSITIONS)[number];

const PENDING_OWNER_APPROVAL = "pending-owner-approval (#825)";

/** One explicit exception. A reason, review metadata and an owner status are required. */
export interface UiExceptionReview {
  reviewedBy: string;
  reviewedAt: string;
  independentReview: string;
  ownerApproval: "pending" | "approved";
  ownerReference?: string;
  risk: "low" | "medium" | "high";
  expiresOn: string;
  disposition: UiDisposition;
  ruleId: string;
}

export interface UiException {
  id: string;
  reason: string;
  decidedBy: string;
  date: string;
  review: UiExceptionReview;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const RISK_VALUES = { low: true, medium: true, high: true } satisfies Record<string, true>;

const UI_DISPOSITION_VALUES: Record<string, true> = Object.fromEntries(
  UI_DISPOSITIONS.map((value) => [value, true]),
);

const TEST_CITATION = /(?:src|scripts)\/[^\s:;"']+\.test\.ts::/g;

/**
 * @param input.evidence an exception row's evidence text
 * @param input.manifestKeys keys from the current test manifest
 * @returns each cited `file::test` token that does not match a current manifest key
 */
export function missingEvidenceCitations(input: {
  evidence: string;
  manifestKeys: string[];
}): string[] {
  const byFile = new Map<string, string[]>();

  for (const key of input.manifestKeys) {
    const separator = key.indexOf("::");

    if (separator < 0) continue;
    const file = key.slice(0, separator);
    const keys = byFile.get(file);

    if (keys) keys.push(key);
    else byFile.set(file, [key]);
  }

  const missing: string[] = [];

  for (const match of input.evidence.matchAll(TEST_CITATION)) {
    const index = match.index ?? 0;
    const keys = byFile.get(match[0].slice(0, -2));

    if (keys?.some((key) => input.evidence.startsWith(key, index))) continue;

    const rest =
      input.evidence
        .slice(index + match[0].length)
        .split(/—|;|\n/)[0]
        ?.trim() ?? "";

    missing.push(`${match[0]}${rest.slice(0, 100)}`);
  }

  return missing;
}

function validDate(value: unknown): value is string {
  return typeof value === "string" && DATE.test(value) && !Number.isNaN(Date.parse(value));
}

function exceptionProblems(
  kind: string,
  exceptions: UiException[],
  known: Set<string>,
  today: string,
): string[] {
  const failures: string[] = [];
  const seen = new Set<string>();

  for (const exception of exceptions) {
    if (seen.has(exception.id)) failures.push(`${kind} lists ${exception.id} twice`);
    seen.add(exception.id);

    if (!exception.reason.trim()) failures.push(`${kind} needs a reason for ${exception.id}`);

    if (!exception.decidedBy.trim())
      failures.push(
        `${kind} needs a decidedBy owner or pending-owner-approval for ${exception.id}`,
      );

    if (!validDate(exception.date)) failures.push(`${kind} needs an ISO date for ${exception.id}`);

    if (!known.has(exception.id)) failures.push(`${kind} lists stale id ${exception.id}`);
    const review = exception.review;

    if (!isObjectLike(review)) {
      failures.push(`${kind} needs review metadata for ${exception.id}`);
      continue;
    }

    if (!review.reviewedBy?.trim()) failures.push(`${kind} needs reviewedBy for ${exception.id}`);
    else if (/automatic|bootstrap|generated|system/i.test(review.reviewedBy))
      failures.push(
        `${kind} needs a named reviewer, not ${review.reviewedBy}, for ${exception.id}`,
      );

    if (!validDate(review.reviewedAt))
      failures.push(`${kind} needs an ISO reviewedAt for ${exception.id}`);

    if (!review.independentReview?.trim())
      failures.push(`${kind} needs independentReview status for ${exception.id}`);

    if (review.ownerApproval !== "pending" && review.ownerApproval !== "approved")
      failures.push(`${kind} needs ownerApproval pending or approved for ${exception.id}`);

    if (review.ownerApproval === "pending" && exception.decidedBy.trim() !== PENDING_OWNER_APPROVAL)
      failures.push(
        `${kind} ${exception.id} with pending owner approval needs decidedBy ${PENDING_OWNER_APPROVAL}`,
      );

    if (
      review.ownerApproval === "approved" &&
      (!review.ownerReference?.trim() || /^pending/i.test(review.independentReview ?? ""))
    )
      failures.push(
        `${kind} approved entry ${exception.id} needs an owner reference and completed independent review`,
      );

    if (!RISK_VALUES[review.risk])
      failures.push(`${kind} needs risk low, medium or high for ${exception.id}`);

    if (!validDate(review.expiresOn))
      failures.push(`${kind} needs an ISO expiry date for ${exception.id}`);
    else if (review.expiresOn < today)
      failures.push(`${kind} review for ${exception.id} expired on ${review.expiresOn}`);

    if (!UI_DISPOSITION_VALUES[review.disposition])
      failures.push(
        `${kind} needs a valid disposition (${UI_DISPOSITIONS.join(", ")}) for ${exception.id}`,
      );

    if (review.ruleId !== exception.id)
      failures.push(`${kind} review must name rule id ${exception.id}`);
  }

  return failures;
}

function isUiTestFile(file: string): boolean {
  return /^src\/ui\/.*\.test\.(?:ts|tsx)$/.test(file);
}

/**
 * @param input.contracts the UI contracts with their generated rule ids
 * @param input.entries the test-manifest index, keyed by `file::name`
 * @param input.exceptions the explicit contract exceptions
 * @returns failures, empty when every tested contract cites behavioral evidence
 */
export function uiContractEvidenceFailures(input: {
  contracts: UiContractEvidence[];
  entries: Map<string, CoverageEntry>;
  exceptions: UiException[];
}): string[] {
  const ids = new Set(input.contracts.map((contract) => contract.id));

  const failures = exceptionProblems(
    "ui-contract-exceptions.json",
    input.exceptions,
    ids,
    new Date().toISOString().slice(0, 10),
  );

  const excepted = new Set(input.exceptions.map((exception) => exception.id));

  const namesIn = (file: string): string[] =>
    [...input.entries.keys()].flatMap((key) =>
      key.startsWith(file + "::") && !input.entries.get(key)?.skipped
        ? [key.slice(file.length + 2)]
        : [],
    );

  const evidenceFailures = (contract: UiContractEvidence): string[] => {
    const out: string[] = [];

    if (contract.evidence === "CONTRACT_TESTED") {
      const uiFiles = contract.testRefs.filter(
        (file) => isUiTestFile(file) || file === "scripts/browser-check.ts",
      );

      const proven = uiFiles.some((file) =>
        namesIn(file).some((name) => contract.ruleIds.some((id) => name.includes(id))),
      );

      if (!proven)
        out.push(
          `${contract.id} is CONTRACT_TESTED without a UI test whose name carries one of ${contract.ruleIds.join(", ") || "its rule ids"}`,
        );
    }

    if (contract.evidence === "COMPONENT_TESTED") {
      const uiFiles = contract.testRefs.filter(isUiTestFile);

      if (!uiFiles.length) out.push(`${contract.id} is COMPONENT_TESTED without a src/ui test`);
      else if (!uiFiles.some((file) => namesIn(file).length))
        out.push(
          `${contract.id} is COMPONENT_TESTED without a current src/ui test in the manifest`,
        );
    }

    if (contract.evidence === "BROWSER_VERIFIED") {
      if (!contract.testRefs.includes("scripts/browser-check.ts"))
        out.push(`${contract.id} is BROWSER_VERIFIED without scripts/browser-check.ts`);

      const names = [
        ...contract.tests.matchAll(/scripts\/browser-check\.ts[ :]+'?([A-Za-z0-9 _-]+)'?/g),
      ].flatMap((match) => {
        const name = match[1]?.trim();

        return name ? [name] : [];
      });

      if (!names.length)
        out.push(`${contract.id} is BROWSER_VERIFIED without a named browser case`);

      for (const name of names) {
        if (!input.entries.has("scripts/browser-check.ts::" + name))
          out.push(`${contract.id} names a browser case the suite does not run: ${name}`);
      }
    }

    return out;
  };

  for (const contract of input.contracts) {
    if (["STATIC_VERIFIED", "UNREACHABLE", "OUT_OF_SCOPE"].includes(contract.evidence)) continue;
    const problems = evidenceFailures(contract);

    if (excepted.has(contract.id)) {
      if (!problems.length)
        failures.push(
          `${contract.id} is listed in ui-contract-exceptions.json but already has behavioral evidence`,
        );
    } else failures.push(...problems);
  }

  return failures;
}

/**
 * @param input.verifiedRuleIds every verified engine rule in the registry
 * @param input.contracts the UI contracts with their rule ids
 * @param input.contractExceptions the contracts that do not prove their behavior
 * @param input.exceptions the explicit rule exceptions
 * @returns failures, empty when every verified rule has a proving contract or exception
 */
export function uiRuleCoverageFailures(input: {
  verifiedRuleIds: string[];
  contracts: Array<{ id: string; ruleIds: string[] }>;
  contractExceptions: UiException[];
  exceptions: UiException[];
}): string[] {
  const verified = new Set(input.verifiedRuleIds);
  const exceptedContracts = new Set(input.contractExceptions.map((exception) => exception.id));

  const covered = new Set(
    input.contracts
      .filter((contract) => !exceptedContracts.has(contract.id))
      .flatMap((contract) => contract.ruleIds),
  );

  const failures = exceptionProblems(
    "ui-rule-exceptions.json",
    input.exceptions,
    verified,
    new Date().toISOString().slice(0, 10),
  );

  const excepted = new Set(input.exceptions.map((exception) => exception.id));

  for (const exception of input.exceptions) {
    if (!exception.reason.includes(exception.id))
      failures.push(`ui-rule-exceptions.json reason for ${exception.id} must name its rule id`);

    if (covered.has(exception.id))
      failures.push(
        `ui-rule-exceptions.json lists ${exception.id}, which already has a UI contract`,
      );
  }

  for (const id of verified) {
    if (!covered.has(id) && !excepted.has(id))
      failures.push(`verified engine rule ${id} has no UI contract and no exception`);
  }

  return failures;
}
