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
  app: { id: 15368, slug: "github-actions" },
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

test("a check run must come from GitHub Actions to satisfy the gate", () => {
  const trusted = green("Type check");
  const untrusted = { ...green("Type check"), app: { id: 999, slug: "other-app" } };
  const noApp = { ...green("Type check"), app: undefined };
  assert.equal(evaluateChecks([trusted], ["Type check"]).ok, true);
  assert.equal(
    evaluateChecks([{ ...trusted, app: { slug: "github-actions" } }], ["Type check"]).ok,
    true,
  );
  assert.equal(evaluateChecks([{ ...trusted, app: { id: 15368 } }], ["Type check"]).ok, true);
  assert.deepEqual(evaluateChecks([untrusted], ["Type check"]).pending, ["Type check"]);
  assert.deepEqual(evaluateChecks([noApp], ["Type check"]).pending, ["Type check"]);
});

test("a check run without the exact head sha cannot satisfy the gate", () => {
  const trusted = { ...green("Type check"), head_sha: "expected" };
  assert.equal(evaluateChecks([trusted], ["Type check"], "expected").ok, true);
  for (const head_sha of [undefined, null, 123, "other"]) {
    const result = evaluateChecks(
      [{ ...green("Type check"), head_sha }],
      ["Type check"],
      "expected",
    );
    assert.deepEqual(
      result.pending,
      ["Type check"],
      `head_sha ${String(head_sha)} satisfied the gate`,
    );
  }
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
        ? { id: 1, name, status: "in_progress", conclusion: null, head_sha: "abc" }
        : { ...green(name), head_sha: "abc" },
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
          name === "Type check"
            ? { ...green(name), conclusion: "failure", head_sha: "abc" }
            : { ...green(name), head_sha: "abc" },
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

test("every required push-to-main check is a job in a workflow triggered on push main", () => {
  const files = ["ci.yml", "verification.yml", "specifications.yml", "git-conventions.yml"];
  for (const name of PUSH_REQUIRED_CHECKS) {
    const owners = files.filter((file) => workflow(file).includes(`    name: ${name}\n`));
    assert.equal(owners.length, 1, `${name} is not a single workflow job name`);
    assert.match(
      workflow(owners[0]),
      /on:\n  push:\n    branches: \[main\]/,
      `${owners[0]} does not run ${name} on push to main`,
    );
    assert.match(
      workflow(owners[0]),
      /ref: \$\{\{ github\.event\.pull_request\.head\.sha \|\| github\.sha \}\}/,
      `${owners[0]} does not pin the exact head for ${name}`,
    );
  }
  const jobNames = files.flatMap((file) =>
    [...workflow(file).matchAll(/^    name: (.+)$/gm)].map((match) => match[1].trim()),
  );
  assert.deepEqual([...PUSH_REQUIRED_CHECKS].sort(), jobNames.sort());
  assert.deepEqual([...PULL_REQUEST_REQUIRED_CHECKS], [...PUSH_REQUIRED_CHECKS]);
});

test("manual dispatch cannot mint a PR-only required check", () => {
  for (const file of ["ci.yml", "verification.yml", "specifications.yml", "git-conventions.yml"]) {
    const text = workflow(file);
    assert.doesNotMatch(text, /^\s*workflow_dispatch:/m, `${file} exposes workflow_dispatch`);
    assert.doesNotMatch(text, /^\s*schedule:/m, `${file} exposes schedule triggers`);
  }
  const specifications = workflow("specifications.yml");
  assert.match(specifications, /if: github\.event_name == 'pull_request'/);
  assert.match(specifications, /node --test scripts\/check-risk-tier\.test\.ts/);
  const conventions = workflow("git-conventions.yml");
  assert.match(conventions, /git log -1 --format=%s/);
});

test("required workflows only trigger on push main and pull request", () => {
  for (const file of ["ci.yml", "verification.yml", "specifications.yml", "git-conventions.yml"]) {
    const lines = workflow(file).split("\n");
    const start = lines.indexOf("on:");
    assert.ok(start >= 0, `${file} has no on: block`);
    const triggers: string[] = [];
    for (let index = start + 1; index < lines.length; index += 1) {
      const line = lines[index]!;
      if (!line.startsWith(" ")) break;
      const trigger = /^  ([a-z_]+):/.exec(line);
      if (trigger) triggers.push(trigger[1]!);
    }
    assert.deepEqual(
      triggers,
      ["push", "pull_request"],
      `${file} exposes triggers beyond push main and pull request`,
    );
    assert.match(workflow(file), /^on:\n  push:\n    branches: \[main\]\n/m);
  }
});

test("required jobs keep event conditionals from weakening a pull request run", () => {
  for (const file of ["ci.yml", "verification.yml", "specifications.yml", "git-conventions.yml"]) {
    const text = workflow(file);
    for (const match of text.matchAll(/^\s*if:\s*(.+)$/gm)) {
      assert.equal(
        match[1]!.trim(),
        "github.event_name == 'pull_request'",
        `${file} has an event-conditional step that can weaken a non-PR run`,
      );
    }
  }
  for (const file of ["ci.yml", "verification.yml"]) {
    const text = workflow(file);
    assert.doesNotMatch(text, /^\s*if:/m, `${file} has an event-conditional step`);
    assert.doesNotMatch(text, /HEAD\^/, `${file} falls back to a weak verification base`);
    assert.doesNotMatch(text, /github\.event_name/, `${file} still branches on the event name`);
  }
});

test("CI rule parity compares a push to main against the previous commit, not itself", () => {
  const text = workflow("ci.yml");
  assert.match(
    text,
    /BASE_SHA: \$\{\{ github\.event\.pull_request\.base\.sha \|\| github\.event\.before \}\}/,
    "ci.yml does not fetch github.event.before on push to main",
  );
  assert.match(
    text,
    /BASE_REF: \$\{\{ github\.event\.pull_request\.base\.sha \|\| github\.event\.before \}\}/,
    "ci.yml does not pass github.event.before as the rules comparison base",
  );
  assert.match(
    text,
    /npm run rules:check -- --against "\$BASE_REF"/,
    "ci.yml does not compare rule changes against the resolved base ref",
  );
  assert.doesNotMatch(
    text,
    /--against "origin\/\$BASE_BRANCH"/,
    "ci.yml compares rule changes against origin/main updated to the pushed commit",
  );
});

test("Pages only deploys a push to main", () => {
  const text = workflow("pages.yml");
  assert.match(text, /^on:\n  push:\n    branches: \[main\]\n\n/m);
  assert.doesNotMatch(text, /workflow_dispatch|pull_request:/);
});

test("Pages requires the exact-head release gate and verifies the release handoff", () => {
  const text = workflow("pages.yml");
  assert.match(text, /checks: read/);
  assert.match(text, /node scripts\/check-release-gate\.ts checks/);
  assert.match(text, /needs: verify/);
  assert.match(text, /node scripts\/check-release-gate\.ts handoff --dist dist/);
});
