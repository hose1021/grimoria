// verify-gate: run by npm run verify
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  alVsAlScript,
  badMoonRisingScript,
  chatastropheScript,
  comradeDemonScript,
  sectsAndVioletsScript,
  troubleBrewingScript,
} from "../src/core/model/scripts.ts";
import { scriptSupport } from "../src/core/model/support.ts";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function cellsOf(line: string): string[] | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith("|") || !trimmed.endsWith("|")) return null;
  return trimmed
    .slice(1, -1)
    .split("|")
    .map((cell) => cell.trim());
}

test("README support rows match each bundled scenario roster", () => {
  const readme = readFileSync(resolve(ROOT, "README.md"), "utf8");
  for (const [label, script] of [
    ["Trouble Brewing", troubleBrewingScript()],
    ["Bad Moon Rising", badMoonRisingScript()],
    ["Sects & Violets", sectsAndVioletsScript()],
    ["AL VS AL 2.3", alVsAlScript()],
    ["Chatastrophe", chatastropheScript()],
    ["Comrade Demon", comradeDemonScript()],
  ] as const) {
    const row = readme.split("\n").find((line) => cellsOf(line)?.[0] === label);
    assert.ok(row, `README has no support row for ${label}`);
    const support = scriptSupport(script.roles);
    assert.deepEqual(
      cellsOf(row)?.slice(1).map(Number),
      [
        support.counts.verified,
        support.counts["requires-storyteller-choice"],
        support.counts.unsupported,
      ],
      `${label} counts`,
    );
  }
});

test("SYS-EFFECTS-03 is proven by effect-lifetime tests, not the F-010 display finding", () => {
  const shared = JSON.parse(readFileSync(resolve(ROOT, "rules/shared.json"), "utf8")) as {
    rules: Array<{ id: string; assertingTests: Array<{ file: string; name: string }> }>;
  };
  const rule = shared.rules.find((entry) => entry.id === "SYS-EFFECTS-03");
  assert.ok(rule, "SYS-EFFECTS-03 is registered");
  assert.equal(
    rule.assertingTests.some(
      (citation) =>
        citation.file === "scripts/verification/findings.test.ts" ||
        citation.name.includes("F-010"),
    ),
    false,
    "the display-state regression is not effect-lifetime proof",
  );
  assert.ok(
    rule.assertingTests.some(
      (citation) =>
        citation.name === "effect start and expiry bound impairing effects (SYS-EFFECTS-03)",
    ),
  );
});
