#!/usr/bin/env node
// One entry point for the project's three verification levels. It does not add
// checks: it runs the repository's own commands in an isolated run, keeps each
// log as proof, and copies the browser screenshots beside them before cleanup.
//
//   node .omp/skills/verify-grimoria/verify.ts doctor
//   node .omp/skills/verify-grimoria/verify.ts focused bluffs-card step-reveal
//   node .omp/skills/verify-grimoria/verify.ts pr bluffs-card
//   node .omp/skills/verify-grimoria/verify.ts release
//
// GRIMORIA_EVIDENCE_DIR sets the proof root (default $TMPDIR/grimoria-verify).
// Every invocation writes one run directory there and never deletes it.
import { execFile, spawnSync } from "node:child_process";
import { copyFile, cp, mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

// The project-subpath build the scenario kit serves. Kept local so this skill
// works on any dev tree, including one without the base-path export (#615).
const SCENARIO_BASE_PATH = "/pocket/";

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, "../../..");
const run = promisify(execFile);
const evidenceRoot = process.env.GRIMORIA_EVIDENCE_DIR || join(tmpdir(), "grimoria-verify");
const runId = new Date().toISOString().replace(/[:.]/g, "-") + "-" + process.pid.toString(36);
const runDir = join(evidenceRoot, runId);
// Children inherit TMPDIR, so a per-run value keeps the browser-check build, its
// screenshots and the scenario artifact out of a concurrent run's way.
const runTmp = join(runDir, "tmp");
const shotsDir = join(runTmp, "pocket-grimoire-check");

interface StepResult {
  name: string;
  command: string;
  ms: number;
  ok: boolean;
  exitCode: number | null;
  log: string;
}

const results: StepResult[] = [];

/**
 * Resolves the Playwright ESM entry the harness imports. The harness turns
 * PLAYWRIGHT_MODULE into a file URL and destructures named exports, so it needs
 * the ESM entry: the package's CJS `index.js` has no `chromium` named export.
 */
function playwrightModule(): string | null {
  const declared = process.env.PLAYWRIGHT_MODULE;
  if (declared && existsSync(declared)) return declared;
  try {
    const require = createRequire(join(root, "scripts/browser-check.ts"));
    const cjs = require.resolve("playwright");
    const esm = join(dirname(cjs), "index.mjs");
    return existsSync(esm) ? esm : cjs;
  } catch {
    return null;
  }
}

export async function step(
  name: string,
  command: string,
  args: string[],
  env: NodeJS.ProcessEnv = {},
): Promise<StepResult> {
  const started = Date.now();
  const shown = [command, ...args].map((part) => (/[\s"]/.test(part) ? JSON.stringify(part) : part));
  const logPath = join(runDir, `${String(results.length + 1).padStart(2, "0")}-${name}.log`);
  let output = `$ ${shown.join(" ")}\nstarted ${new Date().toISOString()}\n\n`;
  let ok = true;
  let exitCode: number | null = 0;
  try {
    const { stdout, stderr } = await run(command, args, {
      cwd: root,
      timeout: 30 * 60 * 1000,
      maxBuffer: 64 * 1024 * 1024,
      // A scenario build writes its own temp tree; never inherit a BASE_PATH.
      env: { ...process.env, TMPDIR: runTmp, PG_SCENARIO_DIST: "", ...env },
    });
    output += stdout + (stderr ? `\n[stderr]\n${stderr}` : "");
  } catch (error) {
    const failed = error as { stdout?: string; stderr?: string; code?: number | null };
    ok = false;
    exitCode = typeof failed.code === "number" ? failed.code : 1;
    output += (failed.stdout || "") + (failed.stderr ? `\n[stderr]\n${failed.stderr}` : "");
  }
  const result: StepResult = {
    name,
    command: shown.join(" "),
    ms: Date.now() - started,
    ok,
    exitCode,
    log: logPath,
  };
  await writeFile(logPath, output);
  results.push(result);
  console.log(`${ok ? "PASS" : "FAIL"} ${name} (${result.ms} ms) -> ${logPath}`);
  return result;
}

async function npm(script: string): Promise<StepResult> {
  return step(script.replace(/:/g, "-"), "npm", ["run", script]);
}

/** Copies this run's screenshots beside its logs so cleanup cannot eat them. */
async function collectScreenshots(): Promise<void> {
  if (!existsSync(shotsDir)) return;
  const target = join(runDir, "screenshots");
  await mkdir(target, { recursive: true });
  for (const entry of await readdir(shotsDir)) {
    if (entry.endsWith(".png")) await copyFile(join(shotsDir, entry), join(target, entry));
  }
}

/**
 * Copies failure captures out of the temp tree. The scenario runner keeps its
 * failure screenshots inside TMPDIR on failure; that tree is deleted on success
 * only, but a failing run must still show its captures at a stable path.
 */
async function collectFailureCaptures(): Promise<string[]> {
  if (!existsSync(runTmp)) return [];
  const target = join(runDir, "captures");
  const saved: string[] = [];
  for (const entry of await readdir(runTmp)) {
    if (!entry.startsWith("pg-scenarios-")) continue;
    const source = join(runTmp, entry);
    await cp(source, join(target, entry), { recursive: true });
    saved.push(join(target, entry));
  }
  return saved;
}

async function finish(level: string): Promise<number> {
  const failed = results.filter((result) => !result.ok);
  // A failing step's leftovers are evidence, so copy them out before cleanup.
  const captures = failed.length ? await collectFailureCaptures() : [];
  const git = (args: string[]) =>
    spawnSync("git", args, { cwd: root, encoding: "utf8" }).stdout.trim();
  await writeFile(
    join(runDir, "evidence.json"),
    JSON.stringify(
      {
        level,
        run: runId,
        head: git(["rev-parse", "HEAD"]),
        branch: git(["branch", "--show-current"]),
        finishedAt: new Date().toISOString(),
        results,
        failed: failed.map((result) => result.name),
        captures,
      },
      null,
      2,
    ) + "\n",
  );
  // Only a green run discards its temp tree. A failure keeps it at the recorded
  // path, and the copies above keep the images readable either way.
  if (!failed.length) await rm(runTmp, { recursive: true, force: true });
  console.log(`\n${results.length - failed.length}/${results.length} steps passed.`);
  console.log(`Evidence: ${runDir}`);
  if (failed.length) {
    console.log(`Failed: ${failed.map((result) => result.name).join(", ")}`);
    if (captures.length) console.log(`Failure captures: ${captures.join(", ")}`);
    return 1;
  }
  return 0;
}

function chromiumBuilds(): string[] {
  const bases = [
    process.env.PLAYWRIGHT_BROWSERS_PATH,
    join(process.env.HOME || "", "Library", "Caches", "ms-playwright"),
    join(process.env.HOME || "", ".cache", "ms-playwright"),
  ].filter((path): path is string => Boolean(path));
  for (const cache of bases) {
    if (!existsSync(cache)) continue;
    const builds = readdirSync(cache).filter((entry) => entry.startsWith("chromium-"));
    if (builds.length) return builds.map((build) => join(cache, build));
  }
  return [];
}

async function doctor(): Promise<number> {
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  const playwright = playwrightModule();
  const browsers = chromiumBuilds();
  const distIndex = join(root, "dist/index.html");
  const projectBase = existsSync(distIndex)
    ? readFileSync(distIndex, "utf8").includes("/pocket/")
    : false;

  const checks: Array<{ name: string; ok: boolean; detail: string; info?: true }> = [
    { name: "node >= 26", ok: nodeMajor >= 26, detail: `node ${process.versions.node}` },
    {
      name: "dependencies installed",
      ok: existsSync(join(root, "node_modules/vite")),
      detail: "node_modules/vite",
    },
    {
      name: "playwright resolvable",
      ok: playwright !== null,
      detail: playwright ?? "set PLAYWRIGHT_MODULE to an installed playwright/index.mjs",
    },
    {
      name: "chromium downloaded",
      ok: browsers.length > 0,
      detail: browsers.join(", ") || "no chromium-* in the Playwright cache",
    },
    {
      name: "dist is a project-subpath build",
      ok: projectBase,
      detail: projectBase
        ? "dist/index.html references /pocket/"
        : "absent or root-base; the runners build their own artifact, so this is informational",
      info: true,
    },
  ];

  for (const check of checks) {
    const verdict = check.ok ? "PASS" : check.info ? "INFO" : "FAIL";
    console.log(`${verdict} ${check.name}: ${check.detail}`);
  }
  const blocking = checks.filter((check) => !check.ok && !check.info);
  if (blocking.length) {
    console.log(`\nNot worth driving: ${blocking.map((check) => check.name).join(", ")}.`);
    return 1;
  }
  console.log("\nEnvironment healthy: the focused, PR and release levels can run.");
  return 0;
}

async function main(): Promise<number> {
  const [level = "doctor", ...wanted] = process.argv.slice(2).filter((a) => !a.startsWith("-"));

  if (level === "doctor") return doctor();

  await mkdir(runTmp, { recursive: true });
  const playwright = playwrightModule();
  if (!playwright) {
    console.error("Playwright is not resolvable. Run `doctor` and set PLAYWRIGHT_MODULE.");
    return 2;
  }
  process.env.PLAYWRIGHT_MODULE = playwright;
  process.env.PG_SCENARIO_WORKERS ||= "3";

  if (level === "focused") {
    if (!wanted.length) {
      console.error("focused needs at least one browser check name; see SKILL.md.");
      return 2;
    }
    for (const name of wanted) {
      process.env.PG_BROWSER_CHECK = name;
      await step(`browser-${name}`, process.execPath, [join(root, "scripts/browser-check.ts")]);
      delete process.env.PG_BROWSER_CHECK;
    }
    await collectScreenshots();
    return finish(level);
  }

  if (level === "pr") {
    await npm("typecheck");
    await npm("lint");
    await npm("format:check");
    await step("unit", "npm", ["test"]);
    await step("semantic-verified", process.execPath, [
      join(root, "scripts/verification/gates.ts"),
      "--scope=verified",
    ]);
    await step("manifest-current", process.execPath, [
      join(root, "scripts/verification/test-index.ts"),
      "--check",
    ]);
    for (const name of wanted) {
      process.env.PG_BROWSER_CHECK = name;
      await step(`browser-${name}`, process.execPath, [join(root, "scripts/browser-check.ts")]);
      delete process.env.PG_BROWSER_CHECK;
    }
    await collectScreenshots();
    return finish(level);
  }

  if (level === "release") {
    await npm("verify");
    await step("semantic-all", process.execPath, [
      join(root, "scripts/verification/gates.ts"),
      "--scope=all",
    ]);
    // `npm run verify` leaves a root-base dist; the scenarios need the
    // project-subpath test build. Build it into dist/, which every dev tree
    // already serves, so this level works without a sibling PR.
    const scenarioDist = join(root, "dist");
    const scenarioEnv = { ...process.env, BASE_PATH: SCENARIO_BASE_PATH };
    await step(
      "scenario-build",
      process.execPath,
      [
        join(root, "node_modules/vite/bin/vite.js"),
        "build",
        "--mode",
        "test",
        "--outDir",
        scenarioDist,
      ],
      scenarioEnv,
    );
    await step(
      "scenario-fallback",
      process.execPath,
      [join(root, "scripts/build-fallback.ts"), "--root", scenarioDist],
      scenarioEnv,
    );
    await step(
      "scenario-offline",
      process.execPath,
      [
        join(root, "scripts/build-offline.ts"),
        "--root",
        scenarioDist,
        "--out",
        join(scenarioDist, "sw.js"),
      ],
      scenarioEnv,
    );
    await step("scenarios", process.execPath, [join(root, "scripts/run-scenarios.ts")]);
    await step("browser-full", process.execPath, [join(root, "scripts/browser-check.ts")]);
    await step("version", process.execPath, [join(root, "scripts/check-version.ts")]);
    await npm("release:preflight");
    await collectScreenshots();
    return finish(level);
  }

  console.error(`Unknown level: ${level}. Use doctor, focused, pr or release.`);
  return 2;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  },
);
