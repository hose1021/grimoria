#!/usr/bin/env node
// Enforces exact-head verification evidence before Pages deploys and proves the
// built artifact matches the canonical release handoff. A missing, pending,
// skipped or failed required check blocks the deploy.
import { execFileSync } from "node:child_process";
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
export const PUSH_REQUIRED_WORKFLOWS = {
  ".github/workflows/ci.yml": [
    "Type check",
    "Lint and format",
    "Unit tests",
    "Playwright regression checks",
    "Full-game scenarios",
  ],
  ".github/workflows/verification.yml": [
    "Semantic contracts and traceability",
    "Known findings register",
    "Critical mutation probes",
  ],
  ".github/workflows/specifications.yml": ["Specifications"],
  ".github/workflows/git-conventions.yml": ["Branch and pull request title"],
} as const;

export const PUSH_REQUIRED_CHECKS = Object.values(PUSH_REQUIRED_WORKFLOWS).flat();

/** A pull request runs the same complete set as a push to main. */
export const PULL_REQUEST_REQUIRED_CHECKS = PUSH_REQUIRED_CHECKS;

export interface CheckRun {
  id?: unknown;
  name?: unknown;
  status?: unknown;
  conclusion?: unknown;
  head_sha?: unknown;
  app?: unknown;
  check_suite?: unknown;
}

export interface WorkflowRun {
  id?: unknown;
  path?: unknown;
  event?: unknown;
  head_branch?: unknown;
  head_sha?: unknown;
  status?: unknown;
  conclusion?: unknown;
  check_suite_id?: unknown;
  run_attempt?: unknown;
}

export interface PushCheckEvidence {
  workflows: readonly WorkflowRun[];
  checks: readonly CheckRun[];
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

/** The same commit can be both a push to main and a PR head. A PR's checks
 * must neither block nor satisfy publication of the exact main push. Select
 * the latest run of each expected workflow, then its own check suite. A run
 * waiting for a rerun must not borrow the previous attempt's green checks.
 */
export function evaluatePushChecks(
  evidence: PushCheckEvidence,
  required: readonly string[],
  sha: string,
): CheckEvaluation {
  const errors: string[] = [];
  const pending: string[] = [];
  const latestWorkflows = new Map<string, WorkflowRun>();
  for (const workflow of evidence.workflows) {
    if (workflow.event !== "push" || workflow.head_branch !== "main" || workflow.head_sha !== sha)
      continue;
    if (typeof workflow.path !== "string" || !Object.hasOwn(PUSH_REQUIRED_WORKFLOWS, workflow.path))
      continue;
    if (typeof workflow.id !== "number" || !Number.isSafeInteger(workflow.id) || workflow.id <= 0)
      continue;
    const previous = latestWorkflows.get(workflow.path);
    const attempt = typeof workflow.run_attempt === "number" ? workflow.run_attempt : 0;
    const previousAttempt = typeof previous?.run_attempt === "number" ? previous.run_attempt : 0;
    if (
      !previous ||
      (previous.id as number) < workflow.id ||
      (previous.id === workflow.id && attempt > previousAttempt)
    )
      latestWorkflows.set(workflow.path, workflow);
  }
  for (const [path, ownedChecks] of Object.entries(PUSH_REQUIRED_WORKFLOWS)) {
    const names = ownedChecks.filter((name) => required.includes(name));
    if (!names.length) continue;
    const run = latestWorkflows.get(path);
    if (!run || run.status !== "completed") {
      pending.push(...names);
      continue;
    }
    if (run.conclusion !== "success") {
      errors.push(`${path}: main push workflow concluded ${String(run.conclusion)}`);
      continue;
    }
    if (
      typeof run.check_suite_id !== "number" ||
      !Number.isSafeInteger(run.check_suite_id) ||
      run.check_suite_id <= 0 ||
      typeof run.run_attempt !== "number" ||
      !Number.isSafeInteger(run.run_attempt) ||
      run.run_attempt <= 0
    ) {
      errors.push(`${path}: main push workflow is missing its check suite or attempt`);
      continue;
    }
    const suite = evidence.checks.filter((check) => {
      const candidate = check.check_suite;
      return (
        typeof candidate === "object" &&
        candidate !== null &&
        (candidate as { id?: unknown }).id === run.check_suite_id
      );
    });
    const result = evaluateChecks(suite, names, sha);
    errors.push(...result.errors);
    pending.push(...result.pending);
  }
  for (const name of required) {
    if (!(PUSH_REQUIRED_CHECKS as readonly string[]).includes(name))
      errors.push(`${name}: required check has no main push workflow owner`);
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
  fetchEvidence?: (repository: string, sha: string, token: string) => Promise<PushCheckEvidence>;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

async function fetchPages<T>(url: string, key: string, token: string): Promise<T[]> {
  const items: T[] = [];
  for (let page = 1; page <= 10; page += 1) {
    const response = await fetch(`${url}&per_page=100&page=${page}`, {
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    });
    if (!response.ok) {
      throw new Error(`GitHub ${key} request failed: ${response.status} ${await response.text()}`);
    }
    const body = (await response.json()) as Record<string, unknown>;
    if (!Array.isArray(body[key])) throw new Error(`GitHub ${key} response is missing its list`);
    const batch = body[key] as T[];
    items.push(...batch);
    if (batch.length < 100) return items;
  }
  throw new Error(`GitHub ${key} result exceeded the pagination limit`);
}

async function fetchPushEvidence(
  repository: string,
  sha: string,
  token: string,
): Promise<PushCheckEvidence> {
  const base = `https://api.github.com/repos/${repository}`;
  // Include historical attempts: a successful partial rerun retains earlier
  // successful jobs. Selection remains newest by check id inside ONE suite.
  const checks = await fetchPages<CheckRun>(
    `${base}/commits/${encodeURIComponent(sha)}/check-runs?filter=all`,
    "check_runs",
    token,
  );
  // Read run metadata after the check records. A queued/in-progress rerun
  // blocks even if the previous attempt's green checks are still visible.
  const workflows = await fetchPages<WorkflowRun>(
    `${base}/actions/runs?event=push&branch=main&head_sha=${encodeURIComponent(sha)}`,
    "workflow_runs",
    token,
  );
  return { workflows, checks };
}

export async function waitForChecks(options: WaitForChecksOptions): Promise<void> {
  const fetchEvidence = options.fetchEvidence ?? fetchPushEvidence;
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
    const evidence = await fetchEvidence(options.repository, options.sha, options.token);
    const result = evaluatePushChecks(evidence, options.required, options.sha);
    if (result.ok) {
      console.log(
        `Release gate passed: ${options.required.length} exact main-push required checks are green on ${options.sha}.`,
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

export interface PushCheckInput {
  version: string;
  baseSha: string | null;
  baseVersion: string | null;
  changedFiles: readonly string[];
}

/** A main push may change RELEASE_STATE.md alone without bumping VERSION. */
export function pushVersionProblems({
  version,
  baseSha,
  baseVersion,
  changedFiles,
}: PushCheckInput): string[] {
  if (!baseSha || /^0+$/.test(baseSha)) {
    return ["base commit is missing or all zeros; cannot verify the version change"];
  }
  if (!/^[0-9a-f]{7,40}$/i.test(baseSha)) {
    return [`base commit ${baseSha} is not a commit SHA; cannot verify the version change`];
  }
  if (baseVersion === null) {
    return [`cannot read VERSION from base commit ${baseSha}`];
  }
  if (baseVersion !== version) return [];
  const unexpected = changedFiles.filter((file) => file !== "RELEASE_STATE.md");
  if (!unexpected.length) return [];
  return [
    `push keeps VERSION ${version} from ${baseSha} but changes ${unexpected.join(", ")}; ` +
      "bump VERSION or only update RELEASE_STATE.md",
  ];
}

/** Read the pushed VERSION, previous main VERSION and changed paths from git history. */
export function readPushFacts(root: string, baseSha: string): PushCheckInput {
  const version = readFileSync(join(root, "VERSION"), "utf8").trim();
  if (!/^[0-9a-f]{7,40}$/i.test(baseSha)) {
    return { version, baseSha: null, baseVersion: null, changedFiles: [] };
  }
  try {
    const git = (args: string[]): string =>
      execFileSync("git", args, { cwd: root, encoding: "utf8" });
    const resolved = git(["rev-parse", "--verify", `${baseSha}^{commit}`]).trim();
    const baseVersion = git(["show", `${resolved}:VERSION`]).trim();
    const changedFiles = git(["diff", "--name-only", "-z", `${resolved}..HEAD`])
      .split("\0")
      .filter(Boolean);
    return { version, baseSha, baseVersion, changedFiles };
  } catch {
    return { version, baseSha, baseVersion: null, changedFiles: [] };
  }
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
  if (command === "push") {
    const baseIndex = process.argv.indexOf("--base");
    const baseArg = baseIndex >= 0 ? process.argv[baseIndex + 1] : undefined;
    if (baseIndex >= 0 && !baseArg) {
      console.error("usage: check-release-gate.ts push [--base <sha>]");
      process.exitCode = 2;
      return;
    }
    const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
    const baseSha = baseArg || process.env.GITHUB_EVENT_BEFORE || "";
    const problems = pushVersionProblems(readPushFacts(root, baseSha));
    if (problems.length) {
      console.error(`Push release gate failed with ${problems.length} problem(s):`);
      for (const problem of problems) console.error(`  - ${problem}`);
      process.exitCode = 1;
      return;
    }
    const version = readFileSync(join(root, "VERSION"), "utf8").trim();
    console.log(`Push release gate passed: ${version}`);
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
  console.error("usage: check-release-gate.ts <checks|handoff|push> [--dist <dir>] [--base <sha>]");
  process.exitCode = 2;
}

const isCli = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);
if (isCli) await main();
