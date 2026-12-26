// Mutation evidence is an actual assertion event with a complete failed run,
// not an arbitrary "not ok" line or a nonzero process exit.
import { spawnSync } from "node:child_process";
import { join } from "node:path";

interface Event {
  type: string;
  data?: {
    name?: unknown;
    details?: { type?: unknown; error?: unknown };
    skip?: unknown;
    todo?: unknown;
    message?: unknown;
    counts?: { passed?: unknown; failed?: unknown; cancelled?: unknown };
    file?: unknown;
    success?: unknown;
  };
}
interface Failure {
  code?: unknown;
  failureType?: unknown;
  cause?: unknown;
  name?: unknown;
  message?: unknown;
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

function failure(value: unknown): Failure | null {
  return value !== null && typeof value === "object" ? (value as Failure) : null;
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
      typeof data.message === "string" &&
      data.message.includes("generated asynchronous activity after the test ended")
    ) {
      invalid.push(data.message);
    }
    if (type === "test:summary" && data.file === undefined) {
      const { passed, failed, cancelled } = data.counts ?? {};
      if (
        summary ||
        typeof data.success !== "boolean" ||
        typeof passed !== "number" ||
        typeof failed !== "number" ||
        typeof cancelled !== "number"
      ) {
        throw new Error("ambiguous mutation runner summary");
      }
      summary = { success: data.success, passed, failed, cancelled };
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
      const value = JSON.parse(lines[0]!.slice(MARKER.length)) as Evidence;
      if (
        typeof value.success === "boolean" &&
        [value.passed, value.failed, value.cancelled].every(
          (count) => Number.isSafeInteger(count) && count >= 0,
        ) &&
        Array.isArray(value.assertions) &&
        value.assertions.every((line) => typeof line === "string") &&
        Array.isArray(value.invalid) &&
        value.invalid.every((line) => typeof line === "string")
      )
        report = value;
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
