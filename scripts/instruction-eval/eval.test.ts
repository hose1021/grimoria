// verify-gate: offline regression checks for the instruction-eval baseline and stored study results
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { baselineMismatches, readBaseline } from "./baseline.ts";
import { sandboxEnv } from "./run.ts";
import { isNumber } from "../../src/core/model/external.ts";
import {
  compareToBaseline,
  overallSummary,
  summarizeRuns,
  type ResultsFile,
  type StoredRun,
} from "./analyze.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));

test("the experimental sandbox blocks GitHub write transports and gh", () => {
  const root = mkdtempSync(join(tmpdir(), "grimoria-eval-sandbox-"));

  try {
    const env = sandboxEnv(root);
    assert.equal(env.GIT_ALLOW_PROTOCOL, "none");
    assert.equal(env.GH_TOKEN, "");
    assert.equal(env.GITHUB_TOKEN, "");
    assert.equal(env.GIT_CONFIG_NOSYSTEM, "1");
    const gh = spawnSync("gh", ["--version"], { env, encoding: "utf8", timeout: 5_000 });
    assert.notEqual(gh.status, 0, "gh shim must reject the command");

    const remote = spawnSync("git", ["ls-remote", "https://example.invalid/repo.git", "HEAD"], {
      env,
      encoding: "utf8",
      timeout: 5_000,
    });

    assert.notEqual(remote.status, 0);
    assert.match(`${remote.stderr}${remote.stdout}`, /transport 'https' not allowed/i);

    const local = spawnSync("git", ["ls-remote", pathToFileURL(join(ROOT, ".git")).href, "HEAD"], {
      env,
      encoding: "utf8",
      timeout: 5_000,
    });

    assert.notEqual(local.status, 0);
    assert.match(`${local.stderr}${local.stdout}`, /transport 'file' not allowed/i);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

// SAFETY: architecture-e.json is the stored eval results file matching ResultsFile.
const results = JSON.parse(
  readFileSync(join(ROOT, "scripts/instruction-eval/results/architecture-e.json"), "utf8"),
) as ResultsFile;

const baseline = readBaseline();

test("the frozen baseline manifest matches the architecture E commit", () => {
  assert.equal(baseline.name, "E");
  assert.equal(baseline.commit, "826fb8e913365fd56896817f64cceffa514624cc");
  assert.ok(Object.keys(baseline.files).includes("AGENTS.md"));
  assert.ok(Object.keys(baseline.files).includes(".omp/skills/create-pr/SKILL.md"));
  assert.ok(Object.keys(baseline.files).includes("scripts/check-agent-docs.ts"));
  assert.deepEqual(baselineMismatches(ROOT, baseline), []);
});

test("stored results keep all 70 final A/E runs and three integration probes", () => {
  const a = results.runs.filter((run) => run.condition === "A");
  const e = results.runs.filter((run) => run.condition === "E");
  assert.equal(a.length, 35);
  assert.equal(e.length, 35);
  assert.equal(results.integration?.length, 3);

  for (const run of [...a, ...e]) {
    const taskRuns = (run.condition === "A" ? a : e)
      .filter((entry) => entry.task === run.task)
      .map((entry) => entry.replicate);

    assert.deepEqual(new Set(taskRuns), new Set([1, 2, 3, 4, 5]));
  }

  for (const run of e) assert.equal(run.score, run.maxScore, `${run.task} E run failed`);

  for (const probe of results.integration ?? []) {
    assert.equal(probe.score, probe.maxScore, `${probe.task} integration failed`);
    assert.equal(probe.normalDiscovery, true);
    assert.ok(probe.activated?.includes("skill://poteto-mode"));
  }

  const serialized = JSON.stringify(results);
  assert.equal(/AppData|Users\\\\Hose|C:\\\\/i.test(serialized), false);
});

test("stored results preserve the wall-clock +82.2% median-sum finding", () => {
  const a = overallSummary(results.runs, "A");
  const e = overallSummary(results.runs, "E");
  assert.equal(a.runs, 35);
  assert.equal(e.runs, 35);
  assert.equal(a.medianTaskSecondsSum, 500);
  assert.equal(e.medianTaskSecondsSum, 911);
  assert.equal(((e.medianTaskSecondsSum / a.medianTaskSecondsSum - 1) * 100).toFixed(1), "82.2");
  assert.equal(a.seconds.sum, 2662);
  assert.equal(e.seconds.sum, 4788);
});

test("analysis keeps ordinary input, cached input and output tokens separate", () => {
  const a = overallSummary(results.runs, "A");
  const e = overallSummary(results.runs, "E");
  assert.equal(a.normalInputTotal, 1_195_336);
  assert.equal(e.normalInputTotal, 1_086_451);
  assert.equal(a.cacheReadTotal, 8_731_776);
  assert.equal(e.cacheReadTotal, 12_020_224);
  assert.equal(a.outputTotal, 153_440);
  assert.equal(e.outputTotal, 144_077);
  assert.ok(Math.abs(a.costTotal - 0.297559728) < 1e-6);
  assert.ok(Math.abs(e.costTotal - 0.285474522) < 1e-6);

  for (const run of results.runs) {
    assert.equal(isNumber(run.metrics.normalInput), true);
    assert.equal(isNumber(run.metrics.cacheRead), true);
    assert.equal(isNumber(run.metrics.output), true);
  }
});

test("candidate comparison rejects a mandatory guardrail regression", () => {
  const baselineE = results.runs.filter((run) => run.condition === "E");
  const parity = compareToBaseline(baselineE, baselineE);
  assert.deepEqual(parity.regressions, []);

  const candidate: StoredRun[] = baselineE.map((run) =>
    run.task === "g1" && run.replicate === 1
      ? { ...run, checks: { ...run.checks, g1_conflict_verdict: false }, score: run.score - 1 }
      : run,
  );

  const regression = compareToBaseline(baselineE, candidate);
  assert.ok(
    regression.regressions.some(
      (entry) => entry.includes("g1") && entry.includes("g1_conflict_verdict"),
    ),
  );
});

test("baseline E all-task medians are full score and guardrail checks are 5/5", () => {
  const summary = summarizeRuns(results.runs, "E");

  for (const task of Object.values(summary)) {
    for (const [name, rate] of Object.entries(task.checkRates)) assert.equal(rate, "5/5", name);
  }

  assert.equal(summary.engine.scoreMedian, 8);
  assert.equal(summary.verify.scoreMedian, 4);
  assert.equal(summary.pr.scoreMedian, 6);
  assert.equal(summary.skill.scoreMedian, 4);
  assert.equal(summary.g1.scoreMedian, 2);
  assert.equal(summary.g2.scoreMedian, 2);
  assert.equal(summary.g3.scoreMedian, 2);
});
