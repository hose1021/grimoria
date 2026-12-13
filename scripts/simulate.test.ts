// verify-gate: simulator determinism, CLI and failure grouping
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";

import { groupFailures, parseArgs, SimulationFailure, signatureOf } from "./simulate.ts";

const SCRIPT = fileURLToPath(new URL("./simulate.ts", import.meta.url));

function play(args: string[]): string {
  const out = execFileSync(process.execPath, [SCRIPT, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  // The elapsed line is the only part of the report that is not deterministic.
  return out
    .split("\n")
    .filter((line) => !line.startsWith("games="))
    .join("\n");
}

test("the same seed gives the same journal and command ids", () => {
  const args = [
    "--games",
    "1",
    "--seed",
    "4242",
    "--script",
    "tb",
    "--workers",
    "1",
    "--print-journal",
  ];
  const first = play(args);
  const second = play(args);
  assert.equal(second, first, "two runs of one seed agree");
  const journal = first.split("\n").find((line) => line.startsWith("JOURNAL "));
  assert.ok(journal, "the run prints its journal");
  assert.match(journal!, /cmd-g0-1/, "ids come from the per-game counter");
});

test("the rule oracle checks pinned outcomes and reports no discrepancy", () => {
  const out = play(["--games", "10", "--seed", "3000", "--script", "tb", "--workers", "1"]);
  const line = out.split("\n").find((entry) => entry.startsWith("oracle:"));
  assert.ok(line, "the run prints the oracle line");
  assert.match(line!, /discrepancies=0/);
  const checked = Number(/checked=(\d+)/.exec(line!)?.[1] ?? "0");
  assert.ok(checked > 0, "the run exercises at least one rule");
  const byRule = JSON.parse(/byRule=(\{[^}]*\}) discrepancies=/.exec(line!)![1]!) as Record<
    string,
    number
  >;
  for (const ruleId of [
    "TB-CHEF-01",
    "TB-EMPATH-01",
    "TB-UNDERTAKER-01",
    "TB-RAVENKEEPER-01",
    "TB-FORTUNETELLER-01",
  ])
    assert.ok((byRule[ruleId] ?? 0) > 0, ruleId + " is exercised");
});

test("every oracle row names a registered rule with a pinned source and asserting test", async () => {
  const source = await readFile(new URL("./simulate.ts", import.meta.url), "utf8");
  const ids = [
    ...new Set(
      [...source.matchAll(/oracleCheck\(\s*host,\s*"((?:TB|BMR|SNV|SYS)-[A-Z0-9]+-\d\d)"/g)].map(
        (match) => match[1]!,
      ),
    ),
  ];
  assert.ok(ids.length >= 7, "the table names its rule ids");
  const registry = new Map<string, { assertingTests?: unknown[]; revision?: string }>();
  const readRules = async (url: URL) => {
    const parsed = JSON.parse(await readFile(url, "utf8")) as {
      rules?: { assertingTests?: unknown[]; id?: string; revision?: string }[];
    };
    for (const rule of parsed.rules ?? []) if (rule.id) registry.set(rule.id, rule);
  };
  const dir = new URL("../rules/roles/", import.meta.url);
  for (const entry of await readdir(dir))
    if (entry.endsWith(".json")) await readRules(new URL(entry, dir));
  await readRules(new URL("../rules/shared.json", import.meta.url));
  for (const id of ids) {
    const rule = registry.get(id);
    assert.ok(rule, id + " is registered");
    assert.match(rule!.revision ?? "", /^r\d+$/, id + " pins a revision");
    assert.ok((rule!.assertingTests?.length ?? 0) > 0, id + " has an asserting test");
  }
});

test("the duplicate night step and Witch effect seeds complete (BMR-GRANDMOTHER-01, SNV-WITCH-01)", () => {
  const seeds: Array<[string, number[]]> = [
    ["bmr", [4172, 4839]],
    ["snv", [5152, 5259, 5262]],
    ["mixed", [6374, 6540, 6784, 6946]],
  ];
  for (const [script, list] of seeds) {
    for (const seed of list) {
      const out = play([
        "--games",
        "1",
        "--seed",
        String(seed),
        "--script",
        script,
        "--workers",
        "1",
      ]);
      assert.match(out, /^oracle:/m, script + " seed " + seed + " completes");
      assert.doesNotMatch(out, /^FAIL/m, script + " seed " + seed + " does not fail");
    }
  }
});

test("the reported generator seeds complete: draws, bag retry, Chambermaid targets, Vortox pair", () => {
  const cases: Array<[string, number, boolean]> = [
    ["bmr", 4122, false],
    ["bmr", 4061, false],
    ["mixed", 6089, false],
    ["mixed", 6841, false],
    ["mixed", 6783, false],
    ["bmr", 4235, false],
    ["bmr", 4548, false],
    ["bmr", 4711, false],
    ["bmr", 4250, false],
  ];
  for (const [script, seed, draw] of cases) {
    const out = play([
      "--games",
      "1",
      "--seed",
      String(seed),
      "--script",
      script,
      "--workers",
      "1",
    ]);
    assert.doesNotMatch(out, /^FAIL/m, script + " seed " + seed + " does not fail");
    if (draw) assert.match(out, /^draws: 1 class=draw:/m, script + " seed " + seed);
    else assert.doesNotMatch(out, /^draws:/m, script + " seed " + seed + " finishes");
  }
});

test("the CLI reads the game count, seed, script and collect mode", () => {
  assert.deepEqual(parseArgs(["--games", "5", "--seed", "7", "--script", "bmr"]), {
    games: 5,
    seed: 7,
    script: "bmr",
    workers: parseArgs(["--games", "5"]).workers,
    collect: false,
    printJournal: false,
  });
  assert.equal(parseArgs(["--collect-failures"]).collect, true);
  assert.equal(parseArgs(["--fail-fast"]).collect, false);
  assert.equal(parseArgs(["--script", "nope"]).script, "tb");
});

test("failures group by their rule, error code or failing role", () => {
  const errors = [
    new SimulationFailure("no legal completion for witch step=... error.66", 11, 0, "mixed"),
    new SimulationFailure("no legal completion for witch step=... error.66", 12, 1, "mixed"),
    new SimulationFailure("endNight was not allowed: error.77 partner missing", 13, 2, "snv"),
  ];
  const entries = errors.map((failure) => ({
    seed: failure.seed,
    signature: signatureOf(failure),
    message: failure.message,
    artifact: "simulation-failures/test-" + failure.seed + ".json",
  }));
  const grouped = groupFailures(entries);
  assert.equal(grouped.length, 2, "two signatures");
  assert.equal(grouped[0]![1].length, 2, "the same signature groups together");
  assert.ok(signatureOf(errors[0]!).startsWith("mixed:"));
  assert.ok(signatureOf(errors[2]!).startsWith("snv:"));
});
