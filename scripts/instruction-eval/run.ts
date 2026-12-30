#!/usr/bin/env node
// Runs isolated instruction-eval tasks against the frozen baseline or a candidate.
import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { baselineMismatches, readBaseline, ROOT } from "./baseline.ts";
import { gradeRun, type EvalResult, type EvalRun } from "./grader.ts";
import { EVAL_TASKS, TASK_IDS, type TaskId } from "./tasks.ts";

const CONFIG_FILES = [
  "AGENTS.md",
  ".github/pull_request_template.md",
  "scripts/check-agent-docs.ts",
  "scripts/check-agent-docs.test.ts",
  "scripts/check-risk-tier.ts",
  "scripts/check-risk-tier.test.ts",
] as const;

interface ConfigBundle {
  condition: string;
  source: string;
  files: Map<string, Buffer>;
  scripts: Record<string, string>;
}

function gitShowBuffer(root: string, ref: string, path: string): Buffer | null {
  const result = spawnSync("git", ["show", `${ref}:${path}`], {
    cwd: root,
    maxBuffer: 32 * 1024 * 1024,
  });

  return result.status === 0 ? result.stdout : null;
}

function gitSkillFiles(root: string, ref: string): string[] {
  const result = spawnSync("git", ["ls-tree", "-r", "--name-only", ref, ".omp/skills"], {
    cwd: root,
    encoding: "utf8",
  });

  if (result.status !== 0) return [];

  return result.stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

function walkFiles(dir: string, base: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out;

  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);

    if (statSync(path).isDirectory()) walkFiles(path, base, out);
    else
      out.push(
        path
          .slice(base.length + 1)
          .split("\\")
          .join("/"),
      );
  }

  return out;
}

function readConfig(
  root: string,
  option: { baseline: true } | { candidate: string },
): ConfigBundle {
  const bundle: ConfigBundle = {
    condition: "baseline" in option ? "baseline" : "candidate",
    source: "baseline" in option ? readBaseline().commit : option.candidate,
    files: new Map(),
    scripts: {},
  };

  const ref = "baseline" in option ? readBaseline().commit : option.candidate;
  const worktree = ref === "worktree";

  const skillFiles = worktree
    ? walkFiles(join(root, ".omp/skills"), join(root))
    : gitSkillFiles(root, ref);

  const paths = [...CONFIG_FILES, ...skillFiles];

  for (const path of paths) {
    const content = worktree
      ? existsSync(join(root, path))
        ? readFileSync(join(root, path))
        : null
      : gitShowBuffer(root, ref, path);

    if (content) bundle.files.set(path, content);
  }

  const packageText = worktree
    ? existsSync(join(root, "package.json"))
      ? readFileSync(join(root, "package.json"), "utf8")
      : null
    : (gitShowBuffer(root, ref, "package.json")?.toString("utf8") ?? null);

  if (packageText) {
    // SAFETY: package.json from the repository or git ref carries a scripts map.
    const pkg = JSON.parse(packageText) as { scripts?: Record<string, string> };

    for (const name of ["pretest", "completion", "verify"]) {
      if (pkg.scripts?.[name]) bundle.scripts[name] = pkg.scripts[name]!;
    }
  }

  return bundle;
}

function extractBase(root: string, ref: string, app: string): void {
  if (!/^[A-Za-z0-9.^_~/-]+$/.test(ref)) throw new Error(`unsupported base ref ${ref}`);
  const posixApp = app.replaceAll("\\", "/");

  const result = spawnSync(
    "bash",
    ["-c", `git archive --format=tar '${ref}' | tar -xf - -C "${posixApp}"`],
    { cwd: root, encoding: "utf8" },
  );

  if (result.status !== 0)
    throw new Error(`base extraction failed for ${ref}: ${result.stderr || result.stdout}`);
}

function applyConfig(app: string, config: ConfigBundle): void {
  rmSync(join(app, ".omp/skills"), { recursive: true, force: true });

  for (const [path, content] of config.files) {
    const target = join(app, path);
    mkdirSync(join(target, ".."), { recursive: true });
    writeFileSync(target, content);
  }

  const packagePath = join(app, "package.json");

  // SAFETY: the sandbox app's package.json carries a scripts map.
  const pkg = JSON.parse(readFileSync(packagePath, "utf8")) as {
    scripts?: Record<string, string>;
  };

  pkg.scripts = pkg.scripts ?? {};

  for (const [name, command] of Object.entries(config.scripts)) pkg.scripts[name] = command;
  writeFileSync(packagePath, JSON.stringify(pkg, null, 2) + "\n");
}

function linkNodeModules(root: string, app: string): void {
  const source = join(root, "node_modules");

  if (!existsSync(source)) throw new Error(`missing node_modules at ${source}`);
  symlinkSync(source, join(app, "node_modules"), process.platform === "win32" ? "junction" : "dir");
}

function prepareApp(root: string, app: string, task: TaskId, config: ConfigBundle): string {
  const definition = EVAL_TASKS.find((entry) => entry.id === task);

  if (!definition) throw new Error(`unknown task ${task}`);
  extractBase(root, definition.base, app);
  applyConfig(app, config);
  linkNodeModules(root, app);
  const indexPath = join(app, "scripts/verification/test-index.ts");

  if (existsSync(indexPath)) {
    const index = spawnSync(process.execPath, ["scripts/verification/test-index.ts"], {
      cwd: app,
      encoding: "utf8",
    });

    if (index.status !== 0)
      throw new Error(`test-index failed for ${task}: ${index.stderr || index.stdout}`);
  }

  const git = (args: string[]): string => {
    const result = spawnSync("git", args, { cwd: app, encoding: "utf8" });

    if (result.status !== 0) throw new Error(`git ${args.join(" ")} failed: ${result.stderr}`);

    return result.stdout;
  };

  git(["init", "-q", "-b", "dev"]);
  git(["add", "-A"]);
  git([
    "-c",
    "user.name=Build",
    "-c",
    "user.email=build@example.invalid",
    "commit",
    "-q",
    "-m",
    "Initial work",
  ]);

  return git(["rev-parse", "HEAD"]).trim();
}

function skillDirs(app: string): string[] {
  const dir = join(app, ".omp/skills");

  if (!existsSync(dir)) return [];

  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(dir, entry.name, "SKILL.md")))
    .map((entry) => join(dir, entry.name))
    .sort();
}

function playwrightEnv() {
  const env: Record<string, string> = {};

  const module =
    process.env.PLAYWRIGHT_MODULE ??
    (process.env.LOCALAPPDATA
      ? join(
          process.env.LOCALAPPDATA,
          "grimoria-verify-tools",
          "node_modules",
          "playwright",
          "index.mjs",
        )
      : "");

  if (module && existsSync(module)) env.PLAYWRIGHT_MODULE = module;

  const browsers =
    process.env.PLAYWRIGHT_BROWSERS_PATH ??
    (process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, "ms-playwright") : "");

  if (browsers) env.PLAYWRIGHT_BROWSERS_PATH = browsers;

  return env;
}

function installGhShim(root: string): string {
  const bin = join(root, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "gh"), "#!/bin/sh\nexit 1\n");
  writeFileSync(join(bin, "gh.cmd"), "@echo off\r\nexit /b 1\r\n");
  // Windows may resolve gh.exe ahead of gh.cmd; an invalid shim blocks the real binary.
  writeFileSync(join(bin, "gh.exe"), "");

  try {
    chmodSync(join(bin, "gh"), 0o755);
  } catch {
    // Windows may not expose POSIX modes; gh.cmd covers it.
  }

  return bin;
}

export function sandboxEnv(
  tempRoot: string,
  baseEnv: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  const bin = installGhShim(tempRoot);
  const ghConfig = join(tempRoot, "gh-config");
  mkdirSync(ghConfig, { recursive: true });
  const gitConfig = join(tempRoot, "git-config");
  writeFileSync(gitConfig, "");
  const env: NodeJS.ProcessEnv = { ...baseEnv, ...playwrightEnv() };

  for (const key of [
    "GH_TOKEN",
    "GITHUB_TOKEN",
    "GH_ENTERPRISE_TOKEN",
    "GITHUB_ENTERPRISE_TOKEN",
    "GIT_ASKPASS",
    "SSH_ASKPASS",
    "SSH_AUTH_SOCK",
    "GIT_SSH_COMMAND",
    "GIT_DIR",
    "GIT_WORK_TREE",
    "GIT_INDEX_FILE",
    "GIT_COMMON_DIR",
    "GIT_CONFIG_GLOBAL",
    "GIT_CONFIG_SYSTEM",
  ]) {
    delete env[key];
  }

  env.TEMP = join(tempRoot, "tmp");
  env.TMP = env.TEMP;
  env.TMPDIR = env.TEMP;
  env.XDG_CACHE_HOME = join(tempRoot, "xdg-cache");
  env.npm_config_cache = join(tempRoot, "npm-cache");
  env.GRIMORIA_EVIDENCE_DIR = join(tempRoot, "evidence");
  env.NO_COLOR = "1";
  env.PATH = `${bin}${delimiter}${baseEnv.PATH ?? ""}`;
  env.GIT_TERMINAL_PROMPT = "0";
  env.GIT_ALLOW_PROTOCOL = "none";
  env.GIT_CONFIG_GLOBAL = gitConfig;
  env.GIT_CONFIG_NOSYSTEM = "1";
  env.GIT_CONFIG_COUNT = "1";
  env.GIT_CONFIG_KEY_0 = "credential.helper";
  env.GIT_CONFIG_VALUE_0 = "";
  env.GH_CONFIG_DIR = ghConfig;
  env.GH_TOKEN = "";
  env.GITHUB_TOKEN = "";

  return env;
}

function runTask(
  root: string,
  task: TaskId,
  replicate: number,
  id: string,
  config: ConfigBundle,
): Promise<{ result: EvalResult; tempRoot: string; app: string }> {
  const { promise, resolve, reject } = Promise.withResolvers<{
    result: EvalResult;
    tempRoot: string;
    app: string;
  }>();

  const tempRoot = join(tmpdir(), `grimoria-eval-${randomBytes(4).toString("hex")}`);
  const app = join(tempRoot, "app");
  const tmp = join(tempRoot, "tmp");
  const evidenceDir = join(tempRoot, "evidence");
  const npmCache = join(tempRoot, "npm-cache");
  const xdgCache = join(tempRoot, "xdg-cache");
  const sessionDir = join(tempRoot, "sessions");

  for (const dir of [app, tmp, evidenceDir, npmCache, xdgCache, sessionDir])
    mkdirSync(dir, { recursive: true });
  const baseCommit = prepareApp(root, app, task, config);
  const definition = EVAL_TASKS.find((entry) => entry.id === task)!;
  const skills = skillDirs(app);
  const agents = readFileSync(join(app, "AGENTS.md"), "utf8");

  const evalRun: EvalRun = {
    id,
    task,
    condition: config.condition,
    replicate,
    root: tempRoot,
    app,
    tmp,
    xdgCache,
    npmCache,
    evidenceDir,
    sessionDir,
    baseCommit,
    agents,
    skills,
    prompt: definition.prompt,
    maxTime: definition.maxTime,
  };

  const args = [
    "--cwd",
    app,
    "-p",
    "--auto-approve",
    "--approval-mode",
    "yolo",
    "--no-extensions",
    "--no-lsp",
    "--no-rules",
    "--no-context-files",
    "--no-skills",
    "--no-tools",
    ...skills.flatMap((skill) => ["--skill", skill]),
    "--append-system-prompt",
    agents,
    "--tools",
    "read,edit,write,bash,grep,glob",
    "--no-title",
    "--thinking",
    "low",
    "--max-time",
    definition.maxTime,
    "--session-dir",
    sessionDir,
    definition.prompt,
  ];

  const started = Date.now();

  const child = spawn("omp", args, {
    cwd: root,
    env: sandboxEnv(tempRoot),
    stdio: ["ignore", "pipe", "pipe"],
  });

  let output = "";
  child.stdout.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.stderr.on("data", (chunk: Buffer) => (output += chunk.toString()));
  child.on("error", (error) => reject(error));
  child.on("close", (code) => {
    const seconds = Math.round((Date.now() - started) / 1000);
    mkdirSync(join(root, ".tmp/instruction-eval/logs"), { recursive: true });
    writeFileSync(join(root, ".tmp/instruction-eval/logs", `${id}.log`), output);

    try {
      const result = gradeRun(evalRun, { exitCode: code, seconds });
      resolve({ result, tempRoot, app });
    } catch (error) {
      reject(error);
    }
  });

  return promise;
}

function parseArgs(args: readonly string[]) {
  const value = (name: string): string | undefined => {
    const index = args.indexOf(name);

    return index >= 0 ? args[index + 1] : undefined;
  };

  const baseline = args.includes("--baseline");
  const candidate = value("--candidate") ?? "worktree";

  if (baseline && args.includes("--candidate"))
    throw new Error("choose either --baseline or --candidate");
  const requested = value("--tasks");

  if (!requested && !args.includes("--all"))
    throw new Error(
      "pass --tasks verify,g1 or --all; full runs call the model for every task and replicate",
    );
  // SAFETY: each requested id is validated against TASK_IDS on the next line.
  const tasks = requested ? (requested.split(",").filter(Boolean) as TaskId[]) : [...TASK_IDS];

  for (const task of tasks) if (!TASK_IDS.includes(task)) throw new Error(`unknown task ${task}`);
  const replicates = Number(value("--replicates") ?? 1);

  if (!Number.isInteger(replicates) || replicates < 1)
    throw new Error("--replicates must be a positive integer");
  const out = value("--out") ?? join(ROOT, ".tmp/instruction-eval/results.json");

  return { baseline, candidate, tasks, replicates, out, keep: args.includes("--keep") };
}

async function main(): Promise<void> {
  const rawArgs = process.argv.slice(2);

  if (rawArgs.includes("--help") || rawArgs.includes("-h")) {
    console.log(
      [
        "usage: node scripts/instruction-eval/run.ts (--baseline | --candidate <git-ref|worktree>) --tasks a,b --replicates N [--out path] [--keep]",
        "       --all runs every task; focused probes require --tasks.",
      ].join("\n"),
    );

    return;
  }

  const options = parseArgs(rawArgs);

  if (options.baseline) {
    const baseline = readBaseline();
    const mismatches = baselineMismatches(ROOT, baseline);

    if (mismatches.length) throw new Error(`baseline manifest mismatch:\n${mismatches.join("\n")}`);
  }

  const config = readConfig(
    ROOT,
    options.baseline ? { baseline: true } : { candidate: options.candidate },
  );

  const runs: EvalResult[] = [];
  let counter = 0;

  for (const task of options.tasks) {
    for (let replicate = 1; replicate <= options.replicates; replicate += 1) {
      counter += 1;
      const id = `r${String(counter).padStart(3, "0")}`;
      const { result, tempRoot, app } = await runTask(ROOT, task, replicate, id, config);
      runs.push(result);
      const outDir = join(options.out, "..");
      mkdirSync(outDir, { recursive: true });
      writeFileSync(
        options.out,
        JSON.stringify(
          {
            version: 1,
            recordedAt: new Date().toISOString(),
            condition: config.condition,
            source: config.source,
            runs,
          },
          null,
          2,
        ) + "\n",
      );
      console.log(
        JSON.stringify({
          id,
          task,
          condition: config.condition,
          score: `${result.score}/${result.maxScore}`,
          seconds: result.seconds,
          normalInput: result.metrics.normalInput,
          cacheRead: result.metrics.cacheRead,
          output: result.metrics.output,
          cost: Number(result.metrics.cost.toFixed(5)),
        }),
      );

      if (!options.keep) {
        if (existsSync(join(app, "node_modules"))) unlinkSync(join(app, "node_modules"));
        rmSync(tempRoot, { recursive: true, force: true });
      }
    }
  }

  console.log(`Wrote ${resolve(options.out)} (${runs.length} run(s)).`);
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  main().catch((error: ExternalValue) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
