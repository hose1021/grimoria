// verify-gate: run by npm run verify
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  PULL_REQUEST_REQUIRED_CHECKS,
  PUSH_REQUIRED_CHECKS,
  PUSH_REQUIRED_WORKFLOWS,
  distVersionProblems,
  evaluateChecks,
  evaluatePushChecks,
  handoffProblems,
  pushVersionProblems,
  readPushFacts,
  waitForChecks,
  type CheckRun,
  type PushCheckEvidence,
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
    { ...green("Type check"), id: 2 },
    { ...green("Type check"), id: 1, conclusion: "failure" },
  ];

  const result = evaluateChecks(runs, ["Type check"]);
  assert.equal(result.ok, true);
});

const pushEvidence = (sha = "abc"): PushCheckEvidence => {
  const workflows = Object.keys(PUSH_REQUIRED_WORKFLOWS).map((path, index) => ({
    id: index + 1,
    path,
    event: "push",
    head_branch: "main",
    head_sha: sha,
    status: "completed",
    conclusion: "success",
    check_suite_id: index + 101,
    run_attempt: 1,
  }));

  const checks = Object.values(PUSH_REQUIRED_WORKFLOWS).flatMap((names, index) =>
    names.map((name) => ({ ...green(name), head_sha: sha, check_suite: { id: index + 101 } })),
  );

  return { workflows, checks };
};

test("the main push gate rejects conflicting same-SHA PR evidence in both directions", () => {
  const good = pushEvidence();
  const branch = "Branch and pull request title";

  const pr = {
    ...good.workflows[3],
    id: 50,
    event: "pull_request",
    head_branch: "chore/backmerge",
    check_suite_id: 500,
  };

  const prCheck = { ...green(branch), id: 100, head_sha: "abc", check_suite: { id: 500 } };

  const all = {
    workflows: [...good.workflows, pr],
    checks: [...good.checks, { ...prCheck, conclusion: "failure" }],
  };

  assert.equal(evaluatePushChecks(all, PUSH_REQUIRED_CHECKS, "abc").ok, true);

  const failedPush = {
    workflows: [...good.workflows, pr],
    checks: [
      ...good.checks.map((check) =>
        check.name === branch ? { ...check, conclusion: "failure" } : check,
      ),
      prCheck,
    ],
  };

  assert.deepEqual(evaluatePushChecks(failedPush, PUSH_REQUIRED_CHECKS, "abc").errors, [
    `${branch}: required check concluded failure`,
  ]);
  const missingPush = { workflows: [pr], checks: [prCheck] };
  assert.deepEqual(evaluatePushChecks(missingPush, [branch], "abc").pending, [branch]);
});

test("main push workflow provenance and attempt status fail closed", () => {
  const evidence = pushEvidence();
  const required = ["Type check"];
  const ci = evidence.workflows[0]!;

  for (const workflow of [
    { ...ci, head_branch: "dev" },
    { ...ci, head_sha: "other" },
    { ...ci, event: "workflow_dispatch" },
    { ...ci, path: ".github/workflows/other.yml" },
  ]) {
    assert.deepEqual(
      evaluatePushChecks({ ...evidence, workflows: [workflow] }, required, "abc").pending,
      required,
    );
  }

  assert.deepEqual(
    evaluatePushChecks({ ...evidence, checks: [] }, required, "abc").pending,
    required,
  );

  for (const status of ["queued", "in_progress", "waiting"]) {
    assert.deepEqual(
      evaluatePushChecks(
        { ...evidence, workflows: [{ ...ci, run_attempt: 2, status }] },
        required,
        "abc",
      ).pending,
      required,
    );
  }

  for (const conclusion of ["failure", "cancelled", "skipped", "neutral"]) {
    assert.match(
      evaluatePushChecks(
        { ...evidence, workflows: [{ ...ci, conclusion }] },
        required,
        "abc",
      ).errors.join("\n"),
      /main push workflow concluded/,
    );
  }

  for (const invalid of [
    { ...ci, check_suite_id: undefined },
    { ...ci, run_attempt: undefined },
  ]) {
    assert.match(
      evaluatePushChecks({ ...evidence, workflows: [invalid] }, required, "abc").errors.join("\n"),
      /missing its check suite or attempt/,
    );
  }
});

test("main push reruns preserve valid earlier jobs but choose the latest run and check ids", () => {
  const evidence = pushEvidence();
  const ci = evidence.workflows[0]!;
  const type = evidence.checks.find((check) => check.name === "Type check")!;
  const required = ["Type check", "Unit tests"];

  const rerun = {
    ...evidence,
    workflows: [{ ...ci, run_attempt: 2 }],
    checks: [{ ...type, id: 2, conclusion: "cancelled" }, ...evidence.checks],
  };

  assert.match(
    evaluatePushChecks(rerun, required, "abc").errors.join("\n"),
    /Type check: required check concluded cancelled/,
  );
  // A successful partial rerun need not rerun Unit tests; its earlier check remains valid.
  assert.equal(
    evaluatePushChecks({ ...rerun, checks: [{ ...type, id: 3 }, ...rerun.checks] }, required, "abc")
      .ok,
    true,
  );
  const queuedAttempt = { ...ci, status: "queued", run_attempt: 2 };
  assert.deepEqual(
    evaluatePushChecks({ ...evidence, workflows: [ci, queuedAttempt] }, required, "abc").pending,
    required,
  );
  const newer = { ...ci, id: 99, check_suite_id: 999, status: "queued" };
  assert.deepEqual(
    evaluatePushChecks({ ...evidence, workflows: [newer, ci] }, required, "abc").pending,
    required,
  );
  assert.deepEqual(
    evaluatePushChecks(
      { ...evidence, workflows: [{ ...newer, status: "completed" }, ci] },
      required,
      "abc",
    ).pending,
    required,
  );
  assert.match(
    evaluatePushChecks(
      { ...evidence, workflows: [{ ...newer, status: "completed", conclusion: "failure" }, ci] },
      required,
      "abc",
    ).errors.join("\n"),
    /main push workflow concluded failure/,
  );
});

test("the gate waits for pending checks and fails fast on a red check or timeout", async () => {
  let now = 0;
  let calls = 0;
  const evidence = pushEvidence();

  const runsFor = (pending: boolean): PushCheckEvidence => ({
    ...evidence,
    checks: evidence.checks.map((check) =>
      pending && check.name === "Full-game scenarios" ? { ...check, status: "in_progress" } : check,
    ),
  });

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
    fetchEvidence: async () => {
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
      fetchEvidence: async () => ({
        ...evidence,
        checks: evidence.checks.map((check) =>
          check.name === "Type check" ? { ...check, conclusion: "failure" } : check,
        ),
      }),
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
      fetchEvidence: async () => ({ workflows: [], checks: [] }),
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
    mkdirSync(join(dist, ".vite"));
    writeFileSync(
      join(dist, "index.html"),
      '<script type="module" src="/assets/help.js"></script>',
    );
    writeFileSync(
      join(dist, ".vite", "manifest.json"),
      JSON.stringify({
        "index.html": {
          file: "assets/help.js",
          isEntry: true,
          imports: [],
          dynamicImports: ["lazy"],
        },
        lazy: { file: "assets/lazy.js" },
      }),
    );
    writeFileSync(join(dist, "assets", "lazy.js"), 'const version = "9.8.7";');
    writeFileSync(join(dist, "assets", "unrelated.js"), 'const version = "9.8.7";');
    writeFileSync(join(dist, "assets", "help.js"), 'const version = "9.8.7";');
    assert.deepEqual(distVersionProblems("9.8.7", dist), []);
    writeFileSync(join(dist, "assets", "help.js"), "const version = __APP_VERSION__;");
    assert.match(distVersionProblems("9.8.7", dist).join("\n"), /__APP_VERSION__/);
    writeFileSync(join(dist, "assets", "help.js"), 'const version = "9.8.6";');
    assert.match(distVersionProblems("9.8.7", dist).join("\n"), /does not embed VERSION 9\.8\.7/);
    writeFileSync(
      join(dist, "index.html"),
      '<script type="module" src="/assets/unrelated.js"></script>',
    );
    assert.match(distVersionProblems("9.8.7", dist).join("\n"), /module does not match/);
    writeFileSync(
      join(dist, "index.html"),
      '<script type="module" src="/assets/help.js"></script>',
    );
    writeFileSync(
      join(dist, ".vite", "manifest.json"),
      JSON.stringify({
        "index.html": { file: "assets/help.js", isEntry: true, imports: ["eager"] },
        eager: { file: "assets/unrelated.js" },
      }),
    );
    assert.deepEqual(distVersionProblems("9.8.7", dist), []);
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

test("a release push that bumps VERSION passes with any changed files", () => {
  assert.deepEqual(
    pushVersionProblems({
      version: "0.22.5",
      baseSha: "8fad996d",
      baseVersion: "0.22.4",
      changedFiles: [
        "VERSION",
        "package.json",
        "CHANGELOG.md",
        "RELEASE_STATE.md",
        "src/engine/game.ts",
      ],
    }),
    [],
  );
});

test("a post-release commit that only records RELEASE_STATE.md passes", () => {
  assert.deepEqual(
    pushVersionProblems({
      version: "0.22.4",
      baseSha: "8fad996d",
      baseVersion: "0.22.4",
      changedFiles: ["RELEASE_STATE.md"],
    }),
    [],
  );
});

test("a PR #868-like push that keeps VERSION cannot publish other changed files", () => {
  const problems = pushVersionProblems({
    version: "0.22.4",
    baseSha: "8fad996d",
    baseVersion: "0.22.4",
    changedFiles: ["RELEASE_STATE.md", "scripts/check-release-gate.ts", "src/engine/game.ts"],
  });

  assert.equal(problems.length, 1);
  assert.match(problems[0]!, /keeps VERSION 0\.22\.4 from 8fad996d/);
  assert.match(problems[0]!, /src\/engine\/game\.ts/);
});

test("a main push with a missing or unreadable base fails closed", () => {
  for (const baseSha of ["", "0000000000000000000000000000000000000000", null]) {
    const problems = pushVersionProblems({
      version: "0.22.4",
      baseSha,
      baseVersion: "0.22.4",
      changedFiles: ["RELEASE_STATE.md"],
    });

    assert.equal(problems.length, 1, `baseSha ${String(baseSha)} was accepted`);
    assert.match(problems[0]!, /base commit is missing or all zeros/);
  }

  assert.match(
    pushVersionProblems({
      version: "0.22.4",
      baseSha: "/bin/sh",
      baseVersion: "0.22.4",
      changedFiles: ["RELEASE_STATE.md"],
    })[0]!,
    /is not a commit SHA/,
  );

  const unreadable = pushVersionProblems({
    version: "0.22.4",
    baseSha: "8fad996d",
    baseVersion: null,
    changedFiles: [],
  });

  assert.equal(unreadable.length, 1);
  assert.match(unreadable[0]!, /cannot read VERSION from base commit 8fad996d/);
});

test("the push guard reads VERSION and changed files from git history", () => {
  const root = mkdtempSync(join(tmpdir(), "grimoria-push-guard-"));

  const git = (...args: string[]): string =>
    execFileSync("git", args, { cwd: root, encoding: "utf8" }).trim();

  try {
    git("init", "-q");
    git("config", "user.email", "test@example.com");
    git("config", "user.name", "Test");
    git("config", "commit.gpgsign", "false");
    writeFileSync(join(root, "VERSION"), "0.22.4\n");
    writeFileSync(join(root, "RELEASE_STATE.md"), "- Published: Grimoria 0.22.4\n");
    mkdirSync(join(root, "src"));
    writeFileSync(join(root, "src", "app.ts"), "export const value = 1;\n");
    git("add", ".");
    git("commit", "-q", "-m", "base");
    const base = git("rev-parse", "HEAD");

    writeFileSync(join(root, "src", "app.ts"), "export const value = 2;\n");
    git("add", ".");
    git("commit", "-q", "-m", "change app");
    const appChange = git("rev-parse", "HEAD");
    const appFacts = readPushFacts(root, base);
    assert.equal(appFacts.baseVersion, "0.22.4");
    assert.deepEqual(appFacts.changedFiles, ["src/app.ts"]);
    assert.equal(pushVersionProblems(appFacts).length, 1);

    git("checkout", "--quiet", appChange);
    writeFileSync(join(root, "RELEASE_STATE.md"), "- Published: Grimoria 0.22.4 at abc.\n");
    git("add", ".");
    git("commit", "-q", "-m", "record state");
    const docsOnly = git("rev-parse", "HEAD");
    const docsFacts = readPushFacts(root, appChange);
    assert.deepEqual(docsFacts.changedFiles, ["RELEASE_STATE.md"]);
    assert.deepEqual(pushVersionProblems(docsFacts), []);

    git("checkout", "--quiet", docsOnly);
    writeFileSync(join(root, "VERSION"), "0.22.5\n");
    git("add", ".");
    git("commit", "-q", "-m", "release 0.22.5");
    const releaseFacts = readPushFacts(root, docsOnly);
    assert.equal(releaseFacts.baseVersion, "0.22.4");
    assert.deepEqual(releaseFacts.changedFiles, ["VERSION"]);
    assert.deepEqual(pushVersionProblems(releaseFacts), []);

    const missing = readPushFacts(root, "deadbeef");
    assert.equal(missing.baseVersion, null);
    assert.equal(pushVersionProblems(missing).length, 1);
    assert.equal(pushVersionProblems(readPushFacts(root, "")).length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the push guard command fails closed without a base commit", () => {
  const script = fileURLToPath(new URL("./check-release-gate.ts", import.meta.url));

  const result = spawnSync(process.execPath, [script, "push"], {
    env: { ...process.env, GITHUB_EVENT_BEFORE: "" },
    encoding: "utf8",
  });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /base commit is missing or all zeros/);
});

test("Pages only deploys a push to main", () => {
  const text = workflow("pages.yml");
  assert.match(text, /^on:\n  push:\n    branches: \[main\]\n\n/m);
  assert.doesNotMatch(text, /workflow_dispatch|pull_request:/);
});

test("Pages requires the exact-head release gate and verifies the release handoff", () => {
  const text = workflow("pages.yml");
  assert.match(text, /checks: read/);
  assert.match(text, /actions: read/);
  assert.match(text, /GITHUB_EVENT_BEFORE: \$\{\{ github\.event\.before \}\}/);
  assert.match(text, /node scripts\/check-release-gate\.ts push/);
  assert.match(text, /node scripts\/check-release-gate\.ts checks/);
  assert.match(text, /needs: verify/);
  assert.match(text, /node scripts\/check-release-gate\.ts handoff --dist dist/);
  assert.match(text, /node scripts\/check-artifact-version\.ts/);
  assert.ok(
    text.indexOf("node scripts/check-artifact-version.ts") <
      text.indexOf("actions/upload-pages-artifact"),
  );
});
