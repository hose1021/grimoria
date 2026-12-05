#!/usr/bin/env node
// Runs every full-game scenario in scripts/scenarios in one command. Each
// scenario seeds a dealt game, plays it through the real console and asserts
// the rule outcome, so a failure names the rule that regressed.
//
// The scenario kit drives the project-subpath build, so this runner builds it:
// one private artifact per run, so a concurrent check cannot swap its assets.
import { execFile } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { mapLimit, workerCount } from "./harness.ts";
import { SCENARIO_BASE_PATH } from "./base-path.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const dir = join(root, "scripts", "scenarios");
const only = process.argv.slice(2).filter((argument) => !argument.startsWith("-"));
const run = promisify(execFile);

const files = (await readdir(dir))
  .filter((name) => name.endsWith(".ts"))
  .filter((name) => !only.length || only.some((wanted) => name.includes(wanted)))
  .sort();

interface Result {
  file: string;
  ms: number;
  ok: boolean;
  stderr: string;
  stdout: string;
}

function execute(file: string, shots: string, artifact: string): Promise<Result> {
  const { promise, resolve } = Promise.withResolvers<Result>();
  const started = Date.now();
  execFile(
    process.execPath,
    [join(dir, file)],
    {
      cwd: root,
      timeout: 240000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, PG_SCENARIO_SHOTS: shots, PG_SCENARIO_DIST: artifact },
    },
    (error, stdout, stderr) => {
      resolve({
        file,
        ok: !error,
        ms: Date.now() - started,
        stdout: stdout.trim(),
        stderr: stderr.trim(),
      });
    },
  );
  return promise;
}

// PG_SCENARIO_DIST serves a prepared artifact instead of building one, which
// the offline or repeat runs need.
let artifacts: string | null = null;
if (!process.env.PG_SCENARIO_DIST) {
  artifacts = await mkdtemp(join(tmpdir(), "pg-scenarios-dist-"));
  const dist = join(artifacts, "dist");
  const env = { ...process.env, BASE_PATH: SCENARIO_BASE_PATH };
  await run(
    process.execPath,
    [join(root, "node_modules/vite/bin/vite.js"), "build", "--mode", "test", "--outDir", dist],
    { cwd: root, env },
  );
  await Promise.all([
    run(process.execPath, [join(root, "scripts/build-fallback.ts"), "--root", dist], {
      cwd: root,
      env,
    }),
    run(
      process.execPath,
      [join(root, "scripts/build-offline.ts"), "--root", dist, "--out", join(dist, "sw.js")],
      { cwd: root, env },
    ),
  ]);
}

const workers = workerCount(process.env.PG_SCENARIO_WORKERS);
const shots = await mkdtemp(join(tmpdir(), "pg-scenarios-"));
const artifact = process.env.PG_SCENARIO_DIST || join(artifacts!, "dist");
console.log(
  `Scenarios: ${files.length}, workers: ${Math.min(workers, files.length) || 0}${process.env.PG_SCENARIO_WORKERS ? ` (PG_SCENARIO_WORKERS=${process.env.PG_SCENARIO_WORKERS})` : ""}, artifact: ${artifact}`,
);

try {
  const results = await mapLimit(files, workers, async (file) => {
    const result = await execute(file, shots, artifact);
    console.log(`${result.ok ? "PASS" : "FAIL"} ${result.file} (${result.ms} ms)`);
    if (!result.ok) {
      const detail = (result.stdout || result.stderr).split("\n").slice(0, 8).join("\n  ");
      console.log(`  ${detail}`);
    }
    return result;
  });

  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} scenarios passed.`);
  if (failed.length) {
    console.log(`Failed: ${failed.map((result) => result.file).join(", ")}`);
    console.log(`Failure captures: ${shots}`);
    process.exitCode = 1;
  } else {
    await rm(shots, { recursive: true, force: true });
  }
} finally {
  if (artifacts) await rm(artifacts, { recursive: true, force: true });
}
