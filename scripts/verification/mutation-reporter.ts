// Mutation evidence is an actual assertion event with a complete failed run,
// not an arbitrary "not ok" line or a nonzero process exit.
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import {
  isBoolean,
  isExternalArray,
  isExternalRecord,
  isNumber,
  isString,
} from "../../src/core/model/external.ts";

interface Event {
  type: string;
  data?: {
    name?: ExternalValue;
    details?: { type?: ExternalValue; error?: ExternalValue };
    skip?: ExternalValue;
    todo?: ExternalValue;
    message?: ExternalValue;
    counts?: { passed?: ExternalValue; failed?: ExternalValue; cancelled?: ExternalValue };
    file?: ExternalValue;
    success?: ExternalValue;
  };
}

interface Failure {
  code?: ExternalValue;
  failureType?: ExternalValue;
  cause?: ExternalValue;
  name?: ExternalValue;
  message?: ExternalValue;
}

interface Evidence {
  success: boolean;
  passed: number;
  failed: number;
  cancelled: number;
  assertions: string[];
  invalid: string[];
}

const MARKER = "MUTATION_EVIDENCE ";

function failure(value: ExternalValue): Failure | null {
  return isExternalRecord(value) ? value : null;
}

function isStringArray(value: ExternalValue): value is string[] {
  return isExternalArray(value) && value.every((item) => isString(item));
}

export default async function* mutationReporter(source: AsyncIterable<Event>) {
  let summary: Omit<Evidence, "assertions" | "invalid"> | null = null;
  const assertions: string[] = [];
  const invalid: string[] = [];

  for await (const { type, data } of source) {
    if (!data) continue;

    if (type === "test:fail" && !data.skip && !data.todo) {
      const error = failure(data.details?.error);
      const cause = failure(error?.cause);

      if (
        error?.code === "ERR_TEST_FAILURE" &&
        error.failureType === "testCodeFailure" &&
        cause?.name === "AssertionError" &&
        cause.code === "ERR_ASSERTION"
      ) {
        assertions.push(String(data.name) + " :: " + String(cause.message));
      } else if (error?.failureType !== "subtestsFailed") {
        // A parent wrapper for already reported child failures adds no evidence.
        invalid.push(
          String(data.name) +
            " :: " +
            String(error?.failureType ?? error?.message ?? "unknown failure"),
        );
      }
    }

    // Node may suppress a secondary same-test teardown failure after an assertion;
    // no reporter can observe that hidden error. Observable late async errors
    // are reported as diagnostics instead of test:fail and must still block.
    if (
      type === "test:diagnostic" &&
      isString(data.message) &&
      data.message.includes("generated asynchronous activity after the test ended")
    ) {
      invalid.push(data.message);
    }

    if (type === "test:summary" && data.file === undefined) {
      const { passed, failed, cancelled } = data.counts ?? {};
      const success = data.success;

      if (
        summary ||
        !isBoolean(success) ||
        !isNumber(passed) ||
        !isNumber(failed) ||
        !isNumber(cancelled)
      ) {
        throw new Error("ambiguous mutation runner summary");
      }

      summary = { success, passed, failed, cancelled };
    }
  }

  if (!summary) throw new Error("mutation runner produced no aggregate summary");
  yield MARKER + JSON.stringify({ ...summary, assertions, invalid }) + "\n";
}

export function runMutationSuite(root: string, file: string) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;

  const run = spawnSync(
    process.execPath,
    ["--test", "--test-reporter", join(root, "scripts/verification/mutation-reporter.ts"), file],
    {
      cwd: root,
      env,
      encoding: "utf8",
      maxBuffer: 8 * 1024 * 1024,
    },
  );

  const lines = (run.stdout ?? "").split("\n").filter((line) => line.startsWith(MARKER));
  let report: Evidence | null = null;

  if (!run.error && lines.length === 1) {
    try {
      const value: ExternalValue = JSON.parse(lines[0]!.slice(MARKER.length));

      if (isExternalRecord(value)) {
        const { success, passed, failed, cancelled, assertions, invalid } = value;

        if (
          isBoolean(success) &&
          isNumber(passed) &&
          Number.isSafeInteger(passed) &&
          passed >= 0 &&
          isNumber(failed) &&
          Number.isSafeInteger(failed) &&
          failed >= 0 &&
          isNumber(cancelled) &&
          Number.isSafeInteger(cancelled) &&
          cancelled >= 0 &&
          isStringArray(assertions) &&
          isStringArray(invalid)
        )
          report = { success, passed, failed, cancelled, assertions, invalid };
      }
    } catch {
      // Incomplete or malformed evidence fails closed.
    }
  }

  const invalid =
    !report ||
    !!run.error ||
    run.signal !== null ||
    report.cancelled > 0 ||
    report.invalid.length > 0;

  const ok =
    !invalid && run.status === 0 && report!.success && report!.failed === 0 && report!.passed > 0;

  const detected =
    !invalid &&
    run.status === 1 &&
    !report!.success &&
    report!.failed > 0 &&
    report!.assertions.length > 0;

  return {
    ok,
    detected,
    passed: report?.passed ?? 0,
    failed: report?.failed ?? 0,
    failure: report?.assertions[0] ?? null,
    diagnostics: report?.invalid.length
      ? report.invalid
      : invalid
        ? [run.error?.message ?? (run.stderr || "incomplete mutation evidence")]
        : [],
  };
}
