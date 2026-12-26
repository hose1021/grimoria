// A declaration is only a citation candidate: the exact identity must have
// a unique actual passing Node runner event, without skip/todo.
import { spawnSync } from "node:child_process";
import { join, relative } from "node:path";
interface TestEvent {
  type: string;
  data?: {
    file?: unknown;
    name?: unknown;
    skip?: unknown;
    todo?: unknown;
    details?: { type?: unknown; error?: { message?: unknown } };
    success?: unknown;
  };
}
interface CitationReport {
  success: boolean;
  passed: string[];
  failures: string[];
  ambiguous: string[];
}
const MARKER = "CITED_TEST_EVIDENCE ";
function keyFor(file: unknown, name: unknown): string | null {
  if (typeof file !== "string" || typeof name !== "string" || !name.trim()) return null;
  return relative(process.cwd(), file).replaceAll("\\", "/") + "::" + name.trim();
}
export default async function* citedTestReporter(source: AsyncIterable<TestEvent>) {
  const passed = new Set<string>();
  const seen = new Set<string>();
  const ambiguous = new Set<string>();
  const failures: string[] = [];
  let success: boolean | undefined;
  for await (const { type, data } of source) {
    if (!data) continue;
    const key = keyFor(data.file, data.name);
    if ((type === "test:pass" || type === "test:fail") && key && data.details?.type === "test") {
      if (seen.has(key)) ambiguous.add(key);
      seen.add(key);
      if (type === "test:pass" && !data.skip && !data.todo) passed.add(key);
    }
    if (type === "test:fail" && !data.skip && !data.todo)
      failures.push(
        `${key ?? String(data.name)} :: ${String(data.details?.error?.message ?? "test failed")}`,
      );
    if (type === "test:summary" && data.file === undefined) {
      if (success !== undefined || typeof data.success !== "boolean")
        throw new Error("cited test reporter received an ambiguous aggregate summary");
      success = data.success;
    }
  }
  if (success === undefined) throw new Error("cited test reporter received no aggregate summary");
  const report: CitationReport = {
    success,
    passed: [...passed].filter((key) => !ambiguous.has(key)).sort(),
    failures,
    ambiguous: [...ambiguous].sort(),
  };
  yield MARKER + JSON.stringify(report) + "\n";
}
export function runCitedTests(root: string, files: readonly string[], required: readonly string[]) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  const result = spawnSync(
    process.execPath,
    [
      "--test",
      "--test-reporter",
      join(root, "scripts", "verification", "cited-test-reporter.ts"),
      ...files,
    ],
    { cwd: root, env, encoding: "utf8", maxBuffer: 8 * 1024 * 1024 },
  );
  let report: CitationReport | null = null;
  const lines = (result.stdout ?? "").split("\n").filter((line) => line.startsWith(MARKER));
  if (!result.error && lines.length === 1) {
    try {
      const candidate = JSON.parse(lines[0]!.slice(MARKER.length)) as CitationReport;
      if (
        typeof candidate.success === "boolean" &&
        [candidate.passed, candidate.failures, candidate.ambiguous].every(
          (field) => Array.isArray(field) && field.every((item) => typeof item === "string"),
        )
      )
        report = candidate;
    } catch {
      /* malformed or incomplete evidence fails closed */
    }
  }
  const executed = new Set(report?.passed ?? []);
  const missing = required.filter((key) => !executed.has(key));
  const ambiguous = (report?.ambiguous ?? []).filter((key) => required.includes(key));
  return {
    ok:
      result.status === 0 &&
      report?.success === true &&
      missing.length === 0 &&
      ambiguous.length === 0 &&
      required.length > 0,
    missing,
    executed: executed.size,
    diagnostics: ambiguous.length
      ? ambiguous.map((key) => "duplicate runtime test identity: " + key)
      : report?.failures.length
        ? report.failures
        : result.error
          ? [result.error.message]
          : result.status !== 0 || !report
            ? [(result.stderr ?? "").trim() || "test runner supplied no complete report"]
            : [],
  };
}
