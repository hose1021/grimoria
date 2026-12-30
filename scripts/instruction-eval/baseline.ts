#!/usr/bin/env node
// Verifies that the frozen instruction baseline matches the recorded commit.
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

export interface BaselineFile {
  sha256: string;
  bytes: number;
}

export interface BaselineManifest {
  version: 1;
  name: string;
  commit: string;
  recordedAt: string;
  model: string;
  files: Record<string, BaselineFile>;
  packageScripts?: Record<string, string>;
  resultsFile: string;
  notes?: string;
}

export const ROOT = fileURLToPath(new URL("../../", import.meta.url));
export const BASELINE_PATH = fileURLToPath(new URL("./baseline.json", import.meta.url));

export function sha256(input: Buffer | string): string {
  return createHash("sha256").update(input).digest("hex");
}

export function readBaseline(path = BASELINE_PATH): BaselineManifest {
  // SAFETY: baseline.json is the committed baseline manifest matching BaselineManifest.
  return JSON.parse(readFileSync(path, "utf8")) as BaselineManifest;
}

function gitShow(root: string, commit: string, path: string): Buffer | null {
  const result = spawnSync("git", ["show", `${commit}:${path}`], {
    cwd: root,
    maxBuffer: 32 * 1024 * 1024,
  });

  return result.status === 0 ? result.stdout : null;
}

export function baselineMismatches(root: string, baseline: BaselineManifest): string[] {
  const failures: string[] = [];

  for (const [path, expected] of Object.entries(baseline.files)) {
    const content = gitShow(root, baseline.commit, path);

    if (!content) {
      failures.push(`${path}: missing in baseline commit ${baseline.commit}`);
      continue;
    }

    const actual = sha256(content);

    if (actual !== expected.sha256)
      failures.push(`${path}: sha256 ${actual} != recorded ${expected.sha256}`);

    if (content.byteLength !== expected.bytes)
      failures.push(`${path}: bytes ${content.byteLength} != recorded ${expected.bytes}`);
  }

  return failures;
}

export function currentDrift(root: string, baseline: BaselineManifest): string[] {
  const failures: string[] = [];

  for (const [path, expected] of Object.entries(baseline.files)) {
    const full = join(root, path);

    if (!existsSync(full)) {
      failures.push(`${path}: missing in working tree`);
      continue;
    }

    const content = readFileSync(full);
    const actual = sha256(content);

    if (actual !== expected.sha256)
      failures.push(`${path}: sha256 ${actual} != baseline ${expected.sha256}`);
  }

  return failures;
}

function main(): void {
  const args = process.argv.slice(2);
  const baseline = readBaseline();

  if (args.includes("--check")) {
    const failures = baselineMismatches(ROOT, baseline);

    if (args.includes("--current")) failures.push(...currentDrift(ROOT, baseline));

    if (failures.length) {
      for (const failure of failures) console.error(failure);
      process.exitCode = 1;

      return;
    }

    console.log(
      `Instruction baseline ${baseline.name} matches ${baseline.commit} (${Object.keys(baseline.files).length} files).`,
    );

    return;
  }

  console.log(
    `${baseline.name} baseline ${baseline.commit} (${Object.keys(baseline.files).length} files, results ${baseline.resultsFile})`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
