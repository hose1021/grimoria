// verify-gate: run by npm run verify
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  PULL_REQUEST_REQUIRED_CHECKS,
  PUSH_REQUIRED_CHECKS,
  distVersionProblems,
  evaluateChecks,
  handoffProblems,
  waitForChecks,
  type CheckRun,
} from "./check-release-gate.ts";

const green = (name: string): CheckRun => ({
  id: 1,
  name,
  status: "completed",
  conclusion: "success",
});

const workflow = (name: string) =>
  readFileSync(new URL(`../.github/workflows/${name}`, import.meta.url), "utf8");

test("the release gate requires every exact-head check to be green", () => {
  const all = PUSH_REQUIRED_CHECKS.map(green);
  assert.equal(evaluateChecks(all, PUSH_REQUIRED_CHECKS).ok, true);
  const pending = evaluateChecks(
    all.map((run) => (run.name === "Type check" ? { ...run, status: "in_progress" } : run)),
    PUSH_REQUIRED_CHECKS,
  );
  assert.equal(pending.ok, false);
  assert.deepEqual(pending.pending, ["Type check"]);
  const failed = evaluateChecks(
    all.map((run) => (run.name === "Unit tests" ? { ...run, conclusion: "failure" } : run)),
    PUSH_REQUIRED_CHECKS,
  );
  assert.equal(failed.ok, false);
  assert.match(failed.errors.join("\n"), /Unit tests: required check concluded failure/);
});

test("a skipped required check fails the release gate", () => {
  const runs = PUSH_REQUIRED_CHECKS.map((name) =>
    name === "Critical mutation probes" ? { ...green(name), conclusion: "skipped" } : green(name),
  );
  const result = evaluateChecks(runs, PUSH_REQUIRED_CHECKS);
  assert.equal(result.ok, false);
  assert.match(
    result.errors.join("\n"),
    /Critical mutation probes: required check concluded skipped/,
  );
});

test("a check run from another commit cannot satisfy the exact-head gate", () => {
  const runs = PUSH_REQUIRED_CHECKS.map((name) => ({
    ...green(name),
    head_sha: "other",
  }));
  const result = evaluateChecks(runs, PUSH_REQUIRED_CHECKS, "expected");
  assert.equal(result.ok, false);
  assert.equal(result.pending.length, PUSH_REQUIRED_CHECKS.length);
});

test("the newest check run for a name decides the result after a rerun", () => {
  const runs = [
    { id: 1, ...green("Type check"), conclusion: "failure" },
    { id: 2, ...green("Type check") },
  ];
  const result = evaluateChecks(runs, ["Type check"]);
  assert.equal(result.ok, true);
});

test("the gate waits for pending checks and fails fast on a red check or timeout", async () => {
  let now = 0;
  let calls = 0;
  const runsFor = (pending: boolean): CheckRun[] =>
    PUSH_REQUIRED_CHECKS.map((name) =>
      pending && name === "Full-game scenarios"
        ? { id: 1, name, status: "in_progress", conclusion: null }
        : green(name),
    );
  await waitForChecks({
    repository: "owner/repo",
    sha: "abc",
    token: "t",
    required: PUSH_REQUIRED_CHECKS,
    timeoutSeconds: 60,
    intervalMs: 5,
    now: () => now,
    sleep: async (ms) => {
      now += ms;
    },
    fetchRuns: async () => {
      calls += 1;
      return runsFor(calls < 3);
    },
  });
  assert.equal(calls, 3);

  await assert.rejects(
    waitForChecks({
      repository: "owner/repo",
      sha: "abc",
      token: "t",
      required: PUSH_REQUIRED_CHECKS,
      timeoutSeconds: 60,
      intervalMs: 5,
      now: () => now,
      sleep: async (ms) => {
        now += ms;
      },
      fetchRuns: async () =>
        PUSH_REQUIRED_CHECKS.map((name) =>
          name === "Type check" ? { ...green(name), conclusion: "failure" } : green(name),
        ),
    }),
    /Type check: required check concluded failure/,
  );

  await assert.rejects(
    waitForChecks({
      repository: "owner/repo",
      sha: "abc",
      token: "t",
      required: PUSH_REQUIRED_CHECKS,
      timeoutSeconds: 0,
      intervalMs: 5,
      now: () => now,
      sleep: async (ms) => {
        now += ms;
      },
      fetchRuns: async () => [],
    }),
    /missing required checks on abc: Type check/,
  );
});

test("the built artifact must embed VERSION and the release handoff must agree", () => {
  const root = mkdtempSync(join(tmpdir(), "grimoria-release-gate-"));
  try {
    writeFileSync(join(root, "VERSION"), "9.8.7\n");
    writeFileSync(join(root, "package.json"), JSON.stringify({ version: "9.8.7" }));
    writeFileSync(join(root, "CHANGELOG.md"), "## [Unreleased]\n\n## [9.8.7] - 2026-12-15\n");
    writeFileSync(join(root, "RELEASE_STATE.md"), "- Published: Grimoria 9.8.7\n");
    assert.deepEqual(handoffProblems(root), []);

    const dist = join(root, "dist");
    mkdirSync(join(dist, "assets"), { recursive: true });
    writeFileSync(join(dist, "index.html"), "<html></html>");
    writeFileSync(join(dist, "assets", "help.js"), 'const version = "9.8.7";');
    assert.deepEqual(distVersionProblems("9.8.7", dist), []);
    writeFileSync(join(dist, "assets", "help.js"), "const version = __APP_VERSION__;");
    assert.match(distVersionProblems("9.8.7", dist).join("\n"), /__APP_VERSION__/);
    writeFileSync(join(dist, "assets", "help.js"), 'const version = "9.8.6";');
    assert.match(distVersionProblems("9.8.7", dist).join("\n"), /does not embed VERSION 9\.8\.7/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("required check names match the workflow job names", () => {
  const workflows = [
    workflow("ci.yml"),
    workflow("verification.yml"),
    workflow("specifications.yml"),
    workflow("git-conventions.yml"),
  ].join("\n");
  for (const name of PULL_REQUEST_REQUIRED_CHECKS) {
    assert.ok(workflows.includes(`    name: ${name}\n`), `${name} is not a workflow job name`);
  }
});

test("CI and Verification run on exact-head pushes to main and pull requests", () => {
  for (const file of ["ci.yml", "verification.yml"]) {
    const text = workflow(file);
    assert.match(text, /on:\n  push:\n    branches: \[main\]/, `${file} lacks push main`);
    assert.match(text, /pull_request:/, `${file} lacks pull request trigger`);
    assert.match(
      text,
      /ref: \$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/,
      `${file} does not pin exact head`,
    );
  }
});

test("no required job carries a skip condition", () => {
  for (const file of ["ci.yml", "verification.yml", "specifications.yml", "git-conventions.yml"]) {
    const text = workflow(file);
    assert.doesNotMatch(text, /^    if:/m, `${file} has a job-level skip condition`);
  }
  assert.doesNotMatch(workflow("specifications.yml"), /head_ref == 'dev'/);
});

test("Pages requires the exact-head release gate and verifies the release handoff", () => {
  const text = workflow("pages.yml");
  assert.match(text, /checks: read/);
  assert.match(text, /node scripts\/check-release-gate\.ts checks/);
  assert.match(text, /needs: verify/);
  assert.match(text, /node scripts\/check-release-gate\.ts handoff --dist dist/);
});
