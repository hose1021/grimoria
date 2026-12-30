// verify-gate: run by npm run verify
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { releaseStateContradictions, releaseStateProblems } from "./release-state.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function releaseState(published: string, extra: string[] = []): string {
  return [
    "# Release state",
    "",
    "## Current state",
    "",
    `- Published: Grimoria ${published} on \`main\` at \`ec34db86\`, with tag \`v${published}\` and GitHub Release.`,
    ...extra,
    "",
  ].join("\n");
}

test("the committed release state publishes the current version and denies no publish", () => {
  const version = readFileSync(join(ROOT, "VERSION"), "utf8").trim();
  const text = readFileSync(join(ROOT, "RELEASE_STATE.md"), "utf8");
  assert.deepEqual(releaseStateProblems({ version, text }), []);
});

test("a Published line for an older version fails the release state check", () => {
  const problems = releaseStateProblems({
    version: "0.2.0",
    text: releaseState("0.1.0"),
  });

  assert.deepEqual(problems, ["RELEASE_STATE.md publishes 0.1.0, not VERSION 0.2.0"]);
});

test("a release state without a Published line fails the release state check", () => {
  const problems = releaseStateProblems({
    version: "0.2.0",
    text: "# Release state\n\nCandidate 0.2.0.\n",
  });

  assert.ok(problems.includes("RELEASE_STATE.md has no Published line"), problems.join("; "));
});

test("a candidate line for the released version is a contradiction", () => {
  const problems = releaseStateContradictions({
    version: "0.2.0",
    text: releaseState("0.1.0", [
      "- Candidate: Grimoria 0.2.0, prepared from `dev` at `06490c35`.",
    ]),
  });

  assert.deepEqual(problems, ["RELEASE_STATE.md still calls 0.2.0 a candidate"]);
});

test("any candidate line for the released version is a contradiction", () => {
  const problems = releaseStateContradictions({
    version: "0.2.0",
    text: releaseState("0.1.0", [
      "- Candidate: Grimoria 0.1.0, prepared from `dev` at `3a385b40`.",
      "- Candidate: Grimoria 0.2.0, prepared from `dev` at `06490c35`.",
    ]),
  });

  assert.deepEqual(problems, ["RELEASE_STATE.md still calls 0.2.0 a candidate"]);
});

test("a second Published line is ambiguous and fails", () => {
  const problems = releaseStateProblems({
    version: "0.2.0",
    text: releaseState("0.2.0", ["- Published: Grimoria 0.1.0 on `main` at `aaaaaaa`."]),
  });

  assert.ok(
    problems.includes("RELEASE_STATE.md has more than one Published line"),
    problems.join("; "),
  );
});

test("a candidate line for an earlier version is not a contradiction", () => {
  const problems = releaseStateContradictions({
    version: "0.2.0",
    text: releaseState("0.2.0", [
      "- Candidate: Grimoria 0.1.0, prepared from `dev` at `3a385b40`.",
    ]),
  });

  assert.deepEqual(problems, []);
});

test("a claim that nothing was merged or published is a contradiction", () => {
  const cases = [
    "Nothing has been merged or published.",
    "Nothing is merged or published yet.",
    "- Nothing has been merged or published.\n",
  ];

  for (const claim of cases) {
    const problems = releaseStateContradictions({
      version: "0.2.0",
      text: releaseState("0.2.0", [`- The candidate fixes the Minstrel cycle. ${claim}`]),
    });

    assert.deepEqual(
      problems,
      ['RELEASE_STATE.md still says "Nothing has been merged or published"'],
      claim,
    );
  }
});
