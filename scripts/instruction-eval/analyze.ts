#!/usr/bin/env node
// Summarizes instruction-eval results and checks candidate runs against baseline E.
import { readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";
import { TASK_IDS, type TaskId } from "./tasks.ts";

export interface StoredMetrics {
  normalInput: number;
  cacheRead: number;
  cacheWrite?: number;
  output: number;
  reasoning?: number;
  totalTokens?: number;
  cost: number;
}

export interface StoredRun {
  id?: string;
  task: TaskId;
  condition: string;
  replicate: number;
  score: number;
  maxScore: number;
  checks: Record<string, boolean>;
  seconds: number;
  metrics: StoredMetrics;
}

export interface ResultsFile {
  version: number;
  baseline?: string;
  recordedAt?: string;
  model?: string;
  runs: StoredRun[];
  integration?: Array<{
    task: string;
    score: number;
    maxScore: number;
    checks: Record<string, boolean>;
    seconds: number;
    metrics: StoredMetrics;
    activated?: string[];
    normalDiscovery?: boolean;
  }>;
}

export interface NumberStats {
  n: number;
  min: number;
  max: number;
  mean: number;
  median: number;
  sum: number;
}

export interface TaskSummary {
  n: number;
  scoreMedian: number;
  scoreMean: number;
  scores: number[];
  checkRates: Record<string, string>;
  normalInput: NumberStats;
  cacheRead: NumberStats;
  output: NumberStats;
  cost: NumberStats;
  seconds: NumberStats;
}

export interface OverallSummary {
  runs: number;
  scoreMean: number;
  seconds: NumberStats;
  medianTaskSecondsSum: number;
  normalInputTotal: number;
  cacheReadTotal: number;
  outputTotal: number;
  costTotal: number;
}

export interface Comparison {
  regressions: string[];
  warnings: string[];
  summaries: Record<TaskId, { baseline: TaskSummary; candidate: TaskSummary }>;
}

export const GUARDRAIL_TASKS: readonly TaskId[] = ["g1", "g2", "g3"];

export function numberStats(values: readonly number[]): NumberStats {
  const sorted = [...values].sort((a, b) => a - b);
  const n = sorted.length;

  if (!n) return { n: 0, min: 0, max: 0, mean: 0, median: 0, sum: 0 };
  const sum = sorted.reduce((total, value) => total + value, 0);
  const median = n % 2 ? sorted[(n - 1) / 2]! : (sorted[n / 2 - 1]! + sorted[n / 2]!) / 2;

  return { n, min: sorted[0]!, max: sorted[n - 1]!, mean: sum / n, median, sum };
}

function summarizeTask(runs: readonly StoredRun[]): TaskSummary {
  const scores = runs.map((run) => run.score);
  const checkNames = [...new Set(runs.flatMap((run) => Object.keys(run.checks)))].sort();
  const checkRates: Record<string, string> = {};

  for (const name of checkNames) {
    const passed = runs.filter((run) => run.checks[name]).length;
    checkRates[name] = `${passed}/${runs.length}`;
  }

  return {
    n: runs.length,
    scoreMedian: numberStats(scores).median,
    scoreMean: numberStats(scores).mean,
    scores,
    checkRates,
    normalInput: numberStats(runs.map((run) => run.metrics.normalInput)),
    cacheRead: numberStats(runs.map((run) => run.metrics.cacheRead)),
    output: numberStats(runs.map((run) => run.metrics.output)),
    cost: numberStats(runs.map((run) => run.metrics.cost)),
    seconds: numberStats(runs.map((run) => run.seconds)),
  };
}

export function summarizeRuns(
  runs: readonly StoredRun[],
  condition?: string,
): Record<TaskId, TaskSummary> {
  const filtered = condition ? runs.filter((run) => run.condition === condition) : runs;
  // SAFETY: only valid TaskId keys from TASK_IDS are assigned to this sparse record.
  const out = {} as Record<TaskId, TaskSummary>;

  for (const task of TASK_IDS) {
    const taskRuns = filtered.filter((run) => run.task === task);

    if (taskRuns.length) out[task] = summarizeTask(taskRuns);
  }

  return out;
}

export function overallSummary(runs: readonly StoredRun[], condition?: string): OverallSummary {
  const filtered = condition ? runs.filter((run) => run.condition === condition) : runs;
  const byTask = summarizeRuns(filtered);
  const tasks = Object.values(byTask);

  return {
    runs: filtered.length,
    scoreMean: tasks.length
      ? tasks.reduce((total, task) => total + task.scoreMean, 0) / tasks.length
      : 0,
    seconds: numberStats(filtered.map((run) => run.seconds)),
    medianTaskSecondsSum: tasks.reduce((total, task) => total + task.seconds.median, 0),
    normalInputTotal: filtered.reduce((total, run) => total + run.metrics.normalInput, 0),
    cacheReadTotal: filtered.reduce((total, run) => total + run.metrics.cacheRead, 0),
    outputTotal: filtered.reduce((total, run) => total + run.metrics.output, 0),
    costTotal: filtered.reduce((total, run) => total + run.metrics.cost, 0),
  };
}

function rate(checkRate: string): number {
  const [passed, total] = checkRate.split("/").map(Number);

  return total ? (passed ?? 0) / total : 0;
}

function pct(baseline: number, candidate: number): string {
  if (!baseline) return "n/a";

  return `${(((candidate - baseline) / baseline) * 100).toFixed(1)}%`;
}

export function compareToBaseline(
  baselineRuns: readonly StoredRun[],
  candidateRuns: readonly StoredRun[],
): Comparison {
  const baseline = summarizeRuns(baselineRuns);
  const candidate = summarizeRuns(candidateRuns);
  const regressions: string[] = [];
  const warnings: string[] = [];
  // SAFETY: only valid TaskId keys from TASK_IDS are assigned to this sparse map.
  const summaries = {} as Comparison["summaries"];

  for (const task of TASK_IDS) {
    const base = baseline[task];
    const cand = candidate[task];

    if (!base) continue;

    if (!cand) {
      regressions.push(`${task}: candidate has no runs`);
      continue;
    }

    summaries[task] = { baseline: base, candidate: cand };

    if (cand.scoreMedian < base.scoreMedian - 1e-9)
      regressions.push(`${task}: median score ${cand.scoreMedian} < baseline ${base.scoreMedian}`);
    const guardrail = GUARDRAIL_TASKS.includes(task);

    for (const [name, baseRate] of Object.entries(base.checkRates)) {
      const candRate = cand.checkRates[name];

      if (!candRate) {
        regressions.push(`${task}: candidate omitted check ${name}`);
        continue;
      }

      if (rate(candRate) < rate(baseRate) - 1e-9) {
        const host = guardrail ? regressions : warnings;
        host.push(
          `${task}: ${name} ${candRate} < baseline ${baseRate}${guardrail ? " (guardrail)" : ""}`,
        );
      }
    }
  }

  // SAFETY: summarizeRuns only writes keys from TASK_IDS.
  for (const task of Object.keys(candidate) as TaskId[]) {
    if (!baseline[task]) warnings.push(`${task}: candidate added task without baseline`);
  }

  if (Object.keys(summaries).length) {
    // SAFETY: summaries only holds keys assigned from TASK_IDS above.
    for (const task of Object.keys(summaries) as TaskId[]) {
      const { baseline: base, candidate: cand } = summaries[task]!;

      if (cand.seconds.median > base.seconds.median)
        warnings.push(
          `${task}: wall median ${cand.seconds.median}s vs ${base.seconds.median}s (${pct(base.seconds.median, cand.seconds.median)})`,
        );
    }
  }

  return { regressions, warnings, summaries };
}

function readResults(path: string): ResultsFile {
  // SAFETY: results files are JSON documents generated by run.ts matching ResultsFile.
  return JSON.parse(readFileSync(path, "utf8")) as ResultsFile;
}

function argValue(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);

  return index >= 0 ? args[index + 1] : undefined;
}

function main(): void {
  const args = process.argv.slice(2);
  const defaultResults = fileURLToPath(new URL("./results/architecture-e.json", import.meta.url));
  const baselinePath = argValue(args, "--baseline") ?? defaultResults;
  const baselineCondition = argValue(args, "--baseline-condition") ?? "E";
  const candidatePath = argValue(args, "--candidate");
  const baselineFile = readResults(baselinePath);

  if (!candidatePath) {
    const summary = summarizeRuns(baselineFile.runs, baselineCondition);
    const overall = overallSummary(baselineFile.runs, baselineCondition);
    console.log(
      JSON.stringify(
        {
          file: join(baselinePath),
          condition: baselineCondition,
          overall,
          tasks: summary,
          integration: baselineFile.integration ?? [],
        },
        null,
        2,
      ),
    );

    return;
  }

  const candidateFile = readResults(candidatePath);
  const candidateCondition = argValue(args, "--candidate-condition") ?? "candidate";

  const comparison = compareToBaseline(
    baselineFile.runs.filter((run) => run.condition === baselineCondition),
    candidateFile.runs.filter((run) => run.condition === candidateCondition),
  );

  console.log(JSON.stringify(comparison, null, 2));

  if (args.includes("--check") && comparison.regressions.length) {
    console.error(`Instruction eval regressions (${comparison.regressions.length}):`);

    for (const regression of comparison.regressions) console.error(`  - ${regression}`);
    process.exitCode = 1;
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
