// verify-gate: simulator determinism, CLI and failure grouping
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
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

test("the simulator plays the same seed to the same journal in one and two games", () => {
  const single = play(["--games", "1", "--seed", "4242", "--script", "tb", "--workers", "1"]);
  const batch = play(["--games", "2", "--seed", "4242", "--script", "tb", "--workers", "1"]);
  const firstGame = batch.split("\n").filter((line) => line.startsWith("game "))[0];
  assert.ok(single.includes(firstGame ?? ""), "the batch keeps the single-game result");
  const again = play(["--games", "2", "--seed", "4242", "--script", "tb", "--workers", "1"]);
  assert.equal(again, batch, "the same seed and command give the same report");
});

test("the CLI reads the game count, seed, script and collect mode", () => {
  assert.deepEqual(parseArgs(["--games", "5", "--seed", "7", "--script", "bmr"]), {
    games: 5,
    seed: 7,
    script: "bmr",
    workers: parseArgs(["--games", "5"]).workers,
    collect: false,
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
