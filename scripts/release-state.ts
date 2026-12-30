#!/usr/bin/env node
// Proves the canonical release handoff matches the published state. The
// Published line must name VERSION, and the file must not call that version a
// candidate or claim that nothing was published.
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const PUBLISHED = /^\s*-\s+Published:\s*Grimoria\s+(\d+\.\d+\.\d+)\b/gm;
const CANDIDATE = /^\s*-\s+Candidate:\s*Grimoria\s+(\d+\.\d+\.\d+)\b/gm;
const UNPUBLISHED = /nothing (?:has been|is) (?:been )?merged or published/i;

export interface ReleaseStateInput {
  version: string;
  text: string;
}

/** Wording that contradicts a published version. */
export function releaseStateContradictions({ version, text }: ReleaseStateInput): string[] {
  const problems: string[] = [];
  const candidates = [...text.matchAll(CANDIDATE)].map((match) => match[1]!);

  if (candidates.includes(version))
    problems.push(`RELEASE_STATE.md still calls ${version} a candidate`);

  if (UNPUBLISHED.test(text))
    problems.push('RELEASE_STATE.md still says "Nothing has been merged or published"');

  return problems;
}

/** The whole handoff: the published release is the one VERSION names. */
export function releaseStateProblems(input: ReleaseStateInput): string[] {
  const { version, text } = input;
  const problems: string[] = [];
  const published = [...text.matchAll(PUBLISHED)].map((match) => match[1]!);

  if (!published.length) problems.push("RELEASE_STATE.md has no Published line");
  else if (published.length > 1) problems.push("RELEASE_STATE.md has more than one Published line");
  else if (published[0] !== version)
    problems.push(`RELEASE_STATE.md publishes ${published[0]}, not VERSION ${version}`);
  problems.push(...releaseStateContradictions(input));

  return problems;
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function main(): void {
  const rootArg = process.argv[2];
  const root = rootArg ? resolve(rootArg) : ROOT;
  const version = readFileSync(join(root, "VERSION"), "utf8").trim();
  const text = readFileSync(join(root, "RELEASE_STATE.md"), "utf8");
  const problems = releaseStateProblems({ version, text });

  if (problems.length) {
    console.error(`Release state check failed with ${problems.length} problem(s):`);

    for (const problem of problems) console.error(`  - ${problem}`);
    process.exitCode = 1;

    return;
  }

  console.log(`Release state check passed: ${version}`);
}

const isCli = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isCli) main();
