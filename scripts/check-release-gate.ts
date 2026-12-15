#!/usr/bin/env node
// Enforces exact-head verification evidence before Pages deploys and proves the
// built artifact matches the canonical release handoff. A missing, pending,
// skipped or failed required check blocks the deploy.
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { versionProblems } from "./check-version.ts";
import { releaseStateProblems } from "./release-state.ts";

/**
 * Jobs that run for a commit pushed to main. Every workflow that defines one of
 * these job names also triggers on push to main, so a Pages deploy sees the
 * complete set. Branch protection requires the same contexts on dev and main.
 */
export const PUSH_REQUIRED_CHECKS = [
  "Type check",
  "Lint and format",
  "Unit tests",
  "Playwright regression checks",
  "Full-game scenarios",
  "Semantic contracts and traceability",
  "Known findings register",
  "Critical mutation probes",
  "Specifications",
  "Branch and pull request title",
] as const;

/** A pull request runs the same complete set as a push to main. */
export const PULL_REQUEST_REQUIRED_CHECKS = PUSH_REQUIRED_CHECKS;

export interface CheckRun {
  id?: unknown;
  name?: unknown;
  status?: unknown;
  conclusion?: unknown;
  head_sha?: unknown;
  app?: unknown;
}

const GITHUB_ACTIONS_APP_ID = 15368;

function isGithubActionsRun(run: CheckRun): boolean {
  const app = run.app;
  if (typeof app !== "object" || app === null) return false;
  const { id, slug } = app as { id?: unknown; slug?: unknown };
  return slug === "github-actions" || id === GITHUB_ACTIONS_APP_ID;
}

export interface CheckEvaluation {
  ok: boolean;
  errors: string[];
  pending: string[];
}

export function evaluateChecks(
  runs: readonly CheckRun[],
  required: readonly string[],
  sha?: string,
): CheckEvaluation {
  const errors: string[] = [];
  const pending: string[] = [];
  const latestById = new Map<string, CheckRun>();
  for (const run of runs) {
    if (!isGithubActionsRun(run)) continue;
    if (sha && run.head_sha !== sha) continue;
    if (typeof run.name !== "string") continue;
    const id = typeof run.id === "number" ? run.id : 0;
    const current = latestById.get(run.name);
    const currentId = current && typeof current.id === "number" ? current.id : 0;
    if (!current || id >= currentId) latestById.set(run.name, run);
  }
  for (const name of required) {
    const run = latestById.get(name);
    if (!run) {
      pending.push(name);
      continue;
    }
    if (run.status !== "completed") {
      pending.push(name);
      continue;
    }
    if (run.conclusion !== "success") {
      errors.push(`${name}: required check concluded ${String(run.conclusion)}`);
    }
  }
  return { ok: errors.length === 0 && pending.length === 0, errors, pending };
}

export interface WaitForChecksOptions {
  repository: string;
  sha: string;
  token: string;
  required: readonly string[];
  timeoutSeconds: number;
  intervalMs?: number;
  fetchRuns?: (repository: string, sha: string, token: string) => Promise<CheckRun[]>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

async function fetchCheckRuns(repository: string, sha: string, token: string): Promise<CheckRun[]> {
  const runs: CheckRun[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const url =
      `https://api.github.com/repos/${repository}/commits/${sha}/check-runs` +
      `?per_page=100&filter=latest&page=${page}`;
    const response = await fetch(url, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (!response.ok) {
      throw new Error(
        `GitHub check-runs request failed: ${response.status} ${await response.text()}`,
      );
    }
    const body = (await response.json()) as { check_runs?: CheckRun[] };
    const batch = body.check_runs ?? [];
    runs.push(...batch);
    if (batch.length < 100) break;
  }
  return runs;
}

export async function waitForChecks(options: WaitForChecksOptions): Promise<void> {
  const fetchRuns = options.fetchRuns ?? fetchCheckRuns;
  const sleep =
    options.sleep ??
    ((ms: number) => {
      const { promise, resolve: done } = Promise.withResolvers<void>();
      setTimeout(done, ms);
      return promise;
    });
  const now = options.now ?? Date.now;
  const intervalMs = options.intervalMs ?? 10_000;
  const deadline = now() + options.timeoutSeconds * 1000;
  for (;;) {
    const runs = await fetchRuns(options.repository, options.sha, options.token);
    const result = evaluateChecks(runs, options.required, options.sha);
    if (result.ok) {
      console.log(
        `Release gate passed: ${options.required.length} exact-head required checks are green on ${options.sha}.`,
      );
      return;
    }
    if (result.errors.length) throw new Error(result.errors.join("\n"));
    if (now() >= deadline) {
      throw new Error(`missing required checks on ${options.sha}: ${result.pending.join(", ")}`);
    }
    await sleep(intervalMs);
  }
}

function filesUnder(directory: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(directory)) {
    const path = join(directory, entry);
    if (statSync(path).isDirectory()) files.push(...filesUnder(path));
    else files.push(path);
  }
  return files;
}

export function distVersionProblems(version: string, dist: string): string[] {
  if (!existsSync(join(dist, "index.html"))) return [`built artifact has no index.html at ${dist}`];
  const scripts = filesUnder(dist).filter((path) => path.endsWith(".js"));
  if (!scripts.length) return [`built artifact has no JavaScript chunks at ${dist}`];
  const escaped = version.replaceAll(".", "\\.");
  const quoted = new RegExp(`["'\`]${escaped}["'\`]`);
  let matched = false;
  for (const path of scripts) {
    const text = readFileSync(path, "utf8");
    if (text.includes("__APP_VERSION__"))
      return [`built chunk ${path} still contains __APP_VERSION__`];
    if (quoted.test(text)) matched = true;
  }
  if (!matched) return [`built artifact does not embed VERSION ${version}`];
  return [];
}

export function handoffProblems(root: string, dist?: string): string[] {
  const version = readFileSync(join(root, "VERSION"), "utf8").trim();
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
    version?: string;
  };
  const changelog = readFileSync(join(root, "CHANGELOG.md"), "utf8");
  const releaseState = readFileSync(join(root, "RELEASE_STATE.md"), "utf8");
  const problems = [
    ...versionProblems({ version, manifestVersion: manifest.version ?? "", changelog }),
    ...releaseStateProblems({ version, text: releaseState }),
  ];
  if (dist) problems.push(...distVersionProblems(version, dist));
  return problems;
}

async function main(): Promise<void> {
  const [command] = process.argv.slice(2);
  if (command === "checks") {
    const repository = process.env.GITHUB_REPOSITORY;
    const sha = process.env.GITHUB_SHA;
    const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
    if (!repository || !sha || !token) {
      console.error(
        "usage: GITHUB_REPOSITORY=<owner/repo> GITHUB_SHA=<sha> GITHUB_TOKEN=<token> check-release-gate.ts checks",
      );
      process.exitCode = 2;
      return;
    }
    const timeoutSeconds = Number(process.env.RELEASE_GATE_TIMEOUT_SECONDS ?? "0");
    if (!Number.isFinite(timeoutSeconds) || timeoutSeconds < 0) {
      console.error("RELEASE_GATE_TIMEOUT_SECONDS must be a non-negative number");
      process.exitCode = 2;
      return;
    }
    try {
      await waitForChecks({
        repository,
        sha,
        token,
        required: PUSH_REQUIRED_CHECKS,
        timeoutSeconds,
      });
    } catch (error) {
      console.error(`Release gate failed: ${(error as Error).message}`);
      process.exitCode = 1;
    }
    return;
  }
  if (command === "handoff") {
    const distIndex = process.argv.indexOf("--dist");
    const distArg = distIndex >= 0 ? process.argv[distIndex + 1] : undefined;
    if (distIndex >= 0 && !distArg) {
      console.error("usage: check-release-gate.ts handoff [--dist <dir>]");
      process.exitCode = 2;
      return;
    }
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    const dist = distArg ? resolve(distArg) : undefined;
    const problems = handoffProblems(root, dist);
    if (problems.length) {
      console.error(`Release handoff check failed with ${problems.length} problem(s):`);
      for (const problem of problems) console.error(`  - ${problem}`);
      process.exitCode = 1;
      return;
    }
    const version = readFileSync(join(root, "VERSION"), "utf8").trim();
    console.log(`Release handoff check passed: ${version}${dist ? " and built artifact" : ""}`);
    return;
  }
  console.error("usage: check-release-gate.ts <checks|handoff> [--dist <dir>]");
  process.exitCode = 2;
}

const isCli = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isCli) await main();
