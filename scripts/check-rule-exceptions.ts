#!/usr/bin/env node
// Every official rule that is not sentence-verified must be either a recorded
// mechanical gap or a documented non-mechanical exception with its pinned
// source. The register is split by edition/shared group so a review stays
// reviewable; this check proves the union is exact.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { missingEvidenceCitations } from "./verification/gate-rules.ts";
import { isExternalArray, isExternalRecord, isString } from "../src/core/model/external.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const GATE = join(ROOT, "docs", "audits", "verification-gates");
const DIR = join(ROOT, "docs", "audits", "rule-exceptions");

interface TraceRule {
  id: string;
  statement: string;
  status: string;
  role: string | null;
  category: string;
  source: { file: string; page: string; revision: number; section: string };
}

interface Source {
  file?: unknown;
  page?: unknown;
  revision?: unknown;
  section?: unknown;
}

interface Entry {
  id?: unknown;
  statement?: unknown;
  source?: Source;
  status?: unknown;
  reason?: unknown;
  evidence?: unknown;
  review?: ExternalRecord;
}

const STATUSES = new Set(["non-mechanical-exception", "mechanical-gap", "covered-but-unmapped"]);

interface Risks {
  [risk: string]: true | undefined;
}

const RISKS: Risks = { low: true, medium: true, high: true };

interface Dispositions {
  [disposition: string]: true | undefined;
}

const DISPOSITIONS: Dispositions = {
  "non-mechanical": true,
  "out-of-scope": true,
  "evidence-mapped": true,
  "mechanical-gap": true,
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;

const validDate = (value: ExternalValue): boolean =>
  isString(value) && DATE.test(value) && !Number.isNaN(Date.parse(value));

const today = new Date().toISOString().slice(0, 10);

interface ManifestEntry {
  key: string;
}

interface Manifest {
  tests: ManifestEntry[];
  browser?: ManifestEntry[];
}

// SAFETY: docs/audits/verification-gates/test-manifest.json lists generated test entries.
const manifest = JSON.parse(readFileSync(join(GATE, "test-manifest.json"), "utf8")) as Manifest;
const manifestKeys = [...manifest.tests, ...(manifest.browser ?? [])].map((entry) => entry.key);

// SAFETY: docs/audits/verification-gates/traceability.json is generated with officialRules entries.
const trace = JSON.parse(readFileSync(join(GATE, "traceability.json"), "utf8")) as {
  officialRules: TraceRule[];
};

const required: Record<string, TraceRule> = Object.fromEntries(
  trace.officialRules
    .filter((rule) => rule.status === "ROLE_LEVEL_ONLY" || rule.status === "ENGINE_PARTIAL")
    .map((rule) => [rule.id, rule]),
);

function entriesOf(raw: ExternalValue): Entry[] {
  if (isExternalArray(raw)) {
    // SAFETY: register entries are objects validated field by field by the caller.
    return raw as Entry[];
  }

  if (isExternalRecord(raw) && isExternalArray(raw.rules)) {
    // SAFETY: register entries are objects validated field by field by the caller.
    return raw.rules as Entry[];
  }

  return [];
}

const errors: string[] = [];
const seen = new Map<string, string>();
const counts: Record<string, number> = {};

const files = existsSync(DIR)
  ? readdirSync(DIR)
      .filter((file) => file.endsWith(".json"))
      .sort()
  : [];

if (!files.length) errors.push("no rule-exception registers under docs/audits/rule-exceptions");

for (const file of files) {
  const raw = JSON.parse(readFileSync(join(DIR, file), "utf8"));
  const entries = entriesOf(raw);

  if (!entries.length) errors.push(`${file}: no entries`);
  const fileStatusCounts: Record<string, number> = {};

  for (const entry of entries) {
    const id = isString(entry.id) ? entry.id : "";
    const rule = required[id];

    if (!rule) {
      errors.push(`${file}: ${id || "(missing id)"} is not an uncovered official rule`);
      continue;
    }

    if (seen.has(id)) {
      errors.push(`${id} appears in ${seen.get(id)} and ${file}`);
      continue;
    }

    seen.set(id, file);
    const status = isString(entry.status) ? entry.status : "";

    if (!STATUSES.has(status)) errors.push(`${id}: invalid status ${status || "(missing)"}`);
    counts[status] = (counts[status] ?? 0) + 1;
    fileStatusCounts[status] = (fileStatusCounts[status] ?? 0) + 1;

    if (!isString(entry.reason) || !entry.reason.trim()) {
      errors.push(`${id}: reason is empty`);
    }

    const source = entry.source ?? {};

    if (source.file !== rule.source.file) {
      errors.push(`${id}: source.file differs from the pinned trace (${String(source.file)})`);
    }

    if (source.revision !== rule.source.revision) {
      errors.push(
        `${id}: source.revision differs from the pinned trace (${String(source.revision)})`,
      );
    }

    if (!isString(entry.statement) || !entry.statement.trim()) {
      errors.push(`${id}: statement is empty`);
    }

    const evidence = isExternalArray(entry.evidence)
      ? entry.evidence.filter(isString).join(" | ")
      : isString(entry.evidence)
        ? entry.evidence
        : "";

    for (const citation of missingEvidenceCitations({ evidence, manifestKeys }))
      errors.push(`${id}: evidence cites missing test ${citation}`);

    if (status === "covered-but-unmapped" && !evidence.includes("::")) {
      errors.push(`${id}: covered-but-unmapped needs evidence of the form file::test`);
    }

    const review = entry.review;

    if (!isExternalRecord(review)) {
      errors.push(`${id}: review metadata is missing`);
      continue;
    }

    const reviewedBy = isString(review.reviewedBy) ? review.reviewedBy.trim() : "";

    if (!reviewedBy) errors.push(`${id}: review.reviewedBy is empty`);
    else if (/automatic|bootstrap|generated|system/i.test(reviewedBy))
      errors.push(`${id}: review.reviewedBy must name a reviewer, not ${reviewedBy}`);

    if (!validDate(review.reviewedAt)) errors.push(`${id}: review.reviewedAt must be an ISO date`);

    if (!isString(review.independentReview) || !review.independentReview.trim())
      errors.push(`${id}: review.independentReview is empty`);

    if (review.ownerApproval !== "pending" && review.ownerApproval !== "approved")
      errors.push(`${id}: review.ownerApproval must be pending or approved`);

    if (
      review.ownerApproval === "approved" &&
      (!isString(review.ownerReference) ||
        !review.ownerReference.trim() ||
        /^pending/i.test(String(review.independentReview ?? "")))
    )
      errors.push(
        `${id}: approved review needs an owner reference and completed independent review`,
      );

    if (!isString(review.risk) || !RISKS[review.risk])
      errors.push(`${id}: review.risk must be low, medium or high`);

    if (!validDate(review.expiresOn)) errors.push(`${id}: review.expiresOn must be an ISO date`);
    else if (String(review.expiresOn) < today)
      errors.push(`${id}: review.expiresOn expired on ${String(review.expiresOn)}`);

    if (!isString(review.disposition) || !DISPOSITIONS[review.disposition])
      errors.push(`${id}: review.disposition is invalid`);

    if (review.ruleId !== id) errors.push(`${id}: review.ruleId must name ${id}`);
  }

  if (isExternalRecord(raw)) {
    const meta = raw;
    const counts = meta.counts;

    if (counts !== undefined) {
      if (!isExternalRecord(counts)) {
        errors.push(`${file}: counts must be an object`);
      } else {
        interface CountExpected {
          [status: string]: number;
          total: number;
        }

        const expected: CountExpected = { total: entries.length, ...fileStatusCounts };

        for (const key of new Set([...Object.keys(counts), ...Object.keys(expected)])) {
          const declared = counts[key];
          const actual = expected[key] ?? 0;

          if (declared !== actual) {
            errors.push(
              `${file}: counts.${key} is ${String(declared ?? "missing")} but entries have ${actual}`,
            );
          }
        }
      }
    }

    if (meta.count !== undefined && meta.count !== entries.length) {
      errors.push(`${file}: count is ${String(meta.count)} but entries have ${entries.length}`);
    }
  }
}

for (const id of Object.keys(required)) {
  if (!seen.has(id)) errors.push(`${id}: missing from the rule-exception registers`);
}

const summary = Object.entries(counts)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([status, count]) => `${status}=${count}`)
  .join(", ");

if (errors.length) {
  console.error(`rule-exception check failed with ${errors.length} problem(s):`);

  for (const error of errors) console.error("  - " + error);
  process.exitCode = 1;
} else {
  console.log(
    `rule-exception check passed: ${Object.keys(required).length} uncovered rules, ${summary}; ${files.length} registers.`,
  );
}
