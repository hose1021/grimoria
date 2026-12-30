// verify-gate: simulator determinism, CLI and failure grouping
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { readFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

import {
  groupFailures,
  initialDealRoles,
  parseArgs,
  SimulationFailure,
  signatureOf,
} from "./simulate.ts";
import {
  troubleBrewingScript,
  badMoonRisingScript,
  sectsAndVioletsScript,
} from "../src/core/model/scripts.ts";

const SCRIPT = fileURLToPath(new URL("./simulate.ts", import.meta.url));

function play(args: string[]): string {
  const out = execFileSync(
    process.execPath,
    [SCRIPT, ...args, ...(args.includes("--generation") ? [] : ["--generation", "presets"])],
    {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    },
  );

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

  // SAFETY: the oracle line is emitted by JSON.stringify of numeric rule counts.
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

test("a Minion who changes character after nominating keeps the Town Crier's true answer (SNV-TOWNCRIER-01)", () => {
  const args = ["--games", "1", "--seed", "100065", "--script", "snv", "--workers", "1"];
  const out = play(args);
  assert.match(out, /SNV-TOWNCRIER-01/);
  assert.match(out, /discrepancies=0/);
  assert.doesNotMatch(out, /^FINDING/m);
  let status = 0;
  let failureOutput = "";

  try {
    execFileSync(
      process.execPath,
      [SCRIPT, ...args, "--generation", "presets", "--wrong-expected", "SNV-TOWNCRIER-01"],
      {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
  } catch (error) {
    // SAFETY: execFileSync throws an Error carrying the child's exit status and captured streams.
    const failure = error as { status?: number; stdout?: string; stderr?: string };
    status = failure.status ?? -1;
    failureOutput = (failure.stdout ?? "") + (failure.stderr ?? "");
  }

  assert.notEqual(status, 0, "a wrong Town Crier answer still fails the oracle");
  assert.match(failureOutput, /FINDING SNV-TOWNCRIER-01 seed=100065/);
});

test("every oracle row names a registered rule with a pinned source and asserting test", async () => {
  const source = await readFile(new URL("./simulate.ts", import.meta.url), "utf8");
  const start = source.indexOf("/** Independent rule checks");
  const end = source.indexOf("/** Apply one command");
  assert.ok(start > 0 && end > start, "the oracle section is delimited");
  const section = source.slice(start, end);

  const ids = [
    ...new Set([
      ...[
        ...source.matchAll(/oracleCheck\(\s*host,\s*"((?:TB|BMR|SNV|CAR|SYS)-[A-Z0-9]+-\d\d)"/g),
      ].map((match) => match[1]!),
      ...[...section.matchAll(/"((?:TB|BMR|SNV|CAR|SYS)-[A-Z0-9]+-\d\d)"/g)].map(
        (match) => match[1]!,
      ),
    ]),
  ].sort();

  assert.deepEqual(ids, [
    "BMR-GAMBLER-01",
    "BMR-PROFESSOR-01",
    "CAR-ALHADIKHIA-01",
    "CAR-ALHADIKHIA-02",
    "CAR-ALSAAHIR-01",
    "CAR-BALLOONIST-01",
    "CAR-BANSHEE-01",
    "CAR-BOUNTYHUNTER-01",
    "CAR-BOUNTYHUNTER-02",
    "CAR-BOUNTYHUNTER-03",
    "CAR-FISHERMAN-01",
    "CAR-GENERAL-01",
    "CAR-HARPY-01",
    "CAR-MARIONETTE-01",
    "CAR-PLAGUEDOCTOR-01",
    "SNV-ARTIST-01",
    "SNV-JUGGLER-01",
    "SNV-ORACLE-01",
    "SNV-SAVANT-01",
    "SNV-SEAMSTRESS-01",
    "SNV-SWEETHEART-01",
    "SNV-TOWNCRIER-01",
    "SNV-VORTOX-02",
    "SNV-VORTOX-03",
    "SYS-PRIVACY-01",
    "SYS-SETUP-03",
    "SYS-SETUP-05",
    "SYS-STATE-03",
    "SYS-VOTES-02",
    "SYS-VOTES-03",
    "TB-BARON-01",
    "TB-CHEF-01",
    "TB-DRUNK-01",
    "TB-EMPATH-01",
    "TB-FORTUNETELLER-01",
    "TB-IMP-01",
    "TB-INVESTIGATOR-01",
    "TB-LIBRARIAN-01",
    "TB-MONK-01",
    "TB-POISONER-01",
    "TB-RAVENKEEPER-01",
    "TB-RECLUSE-01",
    "TB-SAINT-01",
    "TB-SLAYER-01",
    "TB-SOLDIER-01",
    "TB-SPY-01",
    "TB-UNDERTAKER-01",
    "TB-VIRGIN-01",
    "TB-WASHERWOMAN-01",
  ]);
  const registry = new Map<string, { assertingTests?: unknown[]; revision?: string }>();

  const readRules = async (url: URL) => {
    // SAFETY: rule files are repository JSON whose schema is checked by the assertions below.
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
    assert.match(
      rule!.revision ?? "",
      /^(?:r\d+|app contract)$/,
      id + " pins a source or app contract",
    );
    assert.ok((rule!.assertingTests?.length ?? 0) > 0, id + " has an asserting test");
  }

  // SAFETY: the committed artifact is repository JSON validated by the assertions below.
  const committed = JSON.parse(
    await readFile(
      new URL("../docs/audits/simulator-oracle-822-coverage.json", import.meta.url),
      "utf8",
    ),
  ) as { oracle?: { byRule?: Record<string, number> } };

  assert.deepEqual(
    Object.keys(committed.oracle?.byRule ?? {}).sort(),
    ids,
    "every oracle rule is exercised in the committed coverage artifact",
  );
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
    generation: "random",
    workers: parseArgs(["--games", "5"]).workers,
    collect: false,
    printJournal: false,
    wrongExpected: null,
    coverageOut: null,
    offset: 0,
  });
  assert.equal(parseArgs(["--collect-failures"]).collect, true);
  assert.equal(parseArgs(["--fail-fast"]).collect, false);
  assert.throws(() => parseArgs(["--script", "nope"]), /unsupported scenario/);
  assert.equal(parseArgs(["--script", "alvsal"]).script, "alvsal");
  assert.equal(parseArgs(["--script", "all"]).script, "all");
});

test("a deliberately wrong expected value fails the oracle with a seed and replay line", () => {
  let status = 0;
  let output = "";

  try {
    execFileSync(
      process.execPath,
      [
        SCRIPT,
        "--games",
        "1",
        "--seed",
        "3007",
        "--script",
        "tb",
        "--workers",
        "1",
        "--generation",
        "presets",
        "--wrong-expected",
        "TB-CHEF-01",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
  } catch (error) {
    // SAFETY: execFileSync throws an Error carrying the child's exit status and captured streams.
    const failure = error as { status?: number; stdout?: string; stderr?: string };
    status = failure.status ?? -1;
    output = (failure.stdout ?? "") + (failure.stderr ?? "");
  }

  assert.notEqual(status, 0, "the deliberately wrong expectation exits non-zero");
  assert.match(output, /FINDING TB-CHEF-01 seed=3007/);
  assert.match(
    output,
    /replay: node scripts\/simulate\.ts --games 1 --seed 3007 --script tb --workers 1/,
  );
});

test("the negative control also fails through parallel workers", () => {
  let status = 0;
  let output = "";

  try {
    execFileSync(
      process.execPath,
      [
        SCRIPT,
        "--games",
        "4",
        "--seed",
        "3007",
        "--script",
        "tb",
        "--workers",
        "2",
        "--generation",
        "presets",
        "--wrong-expected",
        "TB-CHEF-01",
      ],
      { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
    );
  } catch (error) {
    // SAFETY: execFileSync throws an Error carrying the child's exit status and captured streams.
    const failure = error as { status?: number; stdout?: string; stderr?: string };
    status = failure.status ?? -1;
    output = (failure.stdout ?? "") + (failure.stderr ?? "");
  }

  assert.notEqual(status, 0, "the negative control exits non-zero with worker children");
  assert.match(output, /FINDING TB-CHEF-01 seed=3007/);
});

test("mixed and AL VS AL runs exercise carousel and Storyteller-choice rules", () => {
  const cases: Array<[string, string, string]> = [
    ["alvsal", "8400", "15"],
    ["mixed", "8700", "15"],
  ];

  for (const [script, seed, games] of cases) {
    const out = play(["--games", games, "--seed", seed, "--script", script, "--workers", "1"]);
    const line = out.split("\n").find((entry) => entry.startsWith("oracle:"));
    assert.ok(line, script + " prints its oracle line");
    assert.match(line!, /discrepancies=0/);

    // SAFETY: the oracle line is emitted by JSON.stringify of numeric rule counts.
    const byRule = JSON.parse(/byRule=(\{[^}]*\}) discrepancies=/.exec(line!)![1]!) as Record<
      string,
      number
    >;

    const carousel = Object.keys(byRule).filter((id) => id.startsWith("CAR-"));
    assert.ok(
      carousel.length >= 5,
      script + " checks at least five CAR rules: " + carousel.join(","),
    );

    for (const id of ["CAR-GENERAL-01", "CAR-BOUNTYHUNTER-01", "CAR-ALSAAHIR-01"])
      assert.ok((byRule[id] ?? 0) > 0, script + " exercises " + id);
  }
});

test("the oracle section does not reuse engine outcome queries", async () => {
  const source = await readFile(new URL("./simulate.ts", import.meta.url), "utf8");
  const start = source.indexOf("/** Independent rule checks");
  const end = source.indexOf("/** Apply one command");
  assert.ok(start > 0 && end > start, "the oracle section is delimited");
  const section = source.slice(start, end);

  for (const forbidden of ["isImpaired(", "characterChoices(", "infoForStep(", "protectionFor("])
    assert.equal(section.includes(forbidden), false, "oracle must not call " + forbidden);
});

test("a run writes a deterministic coverage artifact per script, role, rule and choice", () => {
  const dir = mkdtempSync(join(tmpdir(), "simulate-coverage-"));
  const path = join(dir, "coverage.json");

  try {
    // With legitimate executions the first two seeds can finish before a host
    // information choice. Keep them, then include nearby seeds that exercise one.
    play([
      "--games",
      "4",
      "--seed",
      "3007",
      "--script",
      "tb",
      "--workers",
      "1",
      "--coverage-out",
      path,
    ]);

    // SAFETY: the simulator writes this report as JSON with the numeric counters cased below.
    const report = JSON.parse(readFileSync(path, "utf8")) as {
      games: number;
      seed: number;
      script: string;
      seedRange: [number, number];
      oracle: { checked: number; byRule: Record<string, number>; discrepancies: string[] };
      coverage: {
        scripts: Record<string, number>;
        roles: Record<string, number>;
        choices: Record<string, number>;
      };
      invariants: Record<string, number>;
    };

    assert.equal(report.games, 4);
    assert.equal(report.seed, 3007);
    assert.equal(report.script, "tb");
    assert.deepEqual(report.seedRange, [3007, 3010]);
    assert.equal(report.oracle.discrepancies.length, 0);
    assert.ok(report.oracle.checked > 0);
    assert.ok((report.oracle.byRule["TB-CHEF-01"] ?? 0) > 0);
    assert.equal(report.coverage.scripts.tb, 4);
    assert.ok(Object.keys(report.coverage.roles).length > 0);
    assert.ok(Object.keys(report.coverage.choices).some((key) => key.startsWith("given:")));
    assert.ok(report.invariants.replay === 4);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

function cliFailure(args: string[]) {
  try {
    const output = execFileSync(process.execPath, [SCRIPT, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });

    return { status: 0, output };
  } catch (error) {
    // SAFETY: execFileSync throws an Error carrying the child's exit status and captured streams.
    const failed = error as { status?: number; stdout?: string; stderr?: string };

    return { status: failed.status ?? -1, output: (failed.stdout ?? "") + (failed.stderr ?? "") };
  }
}

test("simulator rejects unknown missing malformed and misleading options (#1000)", () => {
  for (const args of [
    ["--typo"],
    ["--games"],
    ["--seed", "--workers", "1"],
    ["--games", "0"],
    ["--games", "2.5"],
    ["--seed", "-1"],
    ["--seed", "4294967296"],
    ["--seed", "4294967295", "--games", "2"],
    ["--workers", "65"],
    ["--workers", "0"],
    ["--script", "catfish"],
    ["--script", "all", "--games", "7"],
    ["--script", "legacy-all", "--games", "4"],
    ["--generation", "oops"],
    ["--wrong-expected"],
    ["--coverage-out"],
    ["--_offset", "4"],
    ["--games", "2", "--games", "2"],
    ["--collect-failures", "--fail-fast"],
    ["--games", "3", "--workers", "2", "--print-journal"],
  ])
    assert.throws(() => parseArgs(args), args.join(" "));

  for (const args of [
    ["--script", "catfish"],
    ["--games"],
    ["--games", "3", "--workers", "2", "--print-journal"],
  ]) {
    const failure = cliFailure(args);
    assert.equal(failure.status, 2, failure.output);
    assert.match(failure.output, /simulator arguments:/);
  }
});

test("public CLI cannot impersonate internal worker or bypass aggregate checks (#1000)", () => {
  const wrong = [
    "--games",
    "1",
    "--seed",
    "4242",
    "--script",
    "tb",
    "--generation",
    "presets",
    "--workers",
    "1",
    "--wrong-expected",
    "CAR-ALHADIKHIA-01",
  ];

  for (const args of [
    [...wrong, "--_worker"],
    [...wrong, "--_worker", "--_offset", "0"],
    ["--_worker", "--_offset", "0", "--script", "all", "--games", "1", "--workers", "1"],
  ]) {
    const failure = cliFailure(args);
    assert.equal(failure.status, 2, failure.output);
    assert.match(failure.output, /internal to spawned workers/);
    assert.doesNotMatch(failure.output, /^SIM_JSON /m);
    assert.throws(() => parseArgs(args), /internal to spawned workers/);
  }
});

test("an unvisited negative control fails instead of claiming success (#1000)", () => {
  for (const [games, workers] of [
    ["1", "1"],
    ["4", "2"],
  ] as const) {
    const failure = cliFailure([
      "--games",
      games,
      "--seed",
      "4242",
      "--script",
      "tb",
      "--generation",
      "presets",
      "--workers",
      workers,
      "--wrong-expected",
      "CAR-ALHADIKHIA-01",
    ]);

    assert.equal(failure.status, 1);
    assert.match(
      failure.output,
      /negative control was not exercised or did not produce a discrepancy/,
    );
    assert.doesNotMatch(failure.output, /FINDING CAR-ALHADIKHIA-01/);
  }
});

test("actual random initial deals cover every standard character; legacy presets remain deterministic (#1000)", () => {
  for (const [script, definition] of [
    ["tb", troubleBrewingScript()],
    ["bmr", badMoonRisingScript()],
    ["snv", sectsAndVioletsScript()],
  ] as const) {
    const seen = new Set<string>();

    for (let seed = 4242; seed < 4322; seed++)
      for (const role of initialDealRoles(script, seed)) seen.add(role);
    assert.deepEqual([...seen].sort(), [...definition.roles].sort(), script);
    assert.deepEqual(
      initialDealRoles(script, 4242, "presets"),
      initialDealRoles(script, 4242, "presets"),
    );
  }
});

test("all eight real scenarios run with honest per-scenario role coverage and generation metadata (#1000)", () => {
  const dir = mkdtempSync(join(tmpdir(), "actual-scenarios-"));

  try {
    const path = join(dir, "all.json");

    const output = play([
      "--games",
      "8",
      "--seed",
      "4242",
      "--script",
      "all",
      "--generation",
      "random",
      "--workers",
      "1",
      "--coverage-out",
      path,
    ]);

    const report = JSON.parse(readFileSync(path, "utf8"));

    const ids = [
      "alvsal",
      "bmr",
      "catfishing",
      "chatastrophe",
      "comradedemon",
      "mixed",
      "snv",
      "tb",
    ];

    assert.deepEqual(Object.keys(report.coverage.scripts).sort(), ids);
    assert.ok(
      ids.every(
        (id) =>
          report.coverage.scripts[id] === 1 &&
          Object.keys(report.coverage.initialRolesByScript[id]).length > 0,
      ),
    );
    assert.equal(report.generationByScript.chatastrophe, "curated-fabled");
    assert.equal(report.generationByScript.comradedemon, "curated-fabled");
    assert.equal(report.generationByScript.catfishing, "random-legal");
    assert.equal(report.invariants.replay, 8);
    assert.equal(report.invariants.roundTrip, 8);
    assert.equal(report.invariants.undo, 8);
    assert.equal(report.oracle.discrepancies.length, 0);
    assert.match(output, /script=chatastrophe ok/);
    assert.match(output, /script=comradedemon ok/);
    assert.match(output, /script=catfishing ok/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Comrade Demon genuinely uses a legal Revolutionary pair and neighboring Lil Monsta token (#1000)", () => {
  const out = play([
    "--games",
    "1",
    "--seed",
    "4242",
    "--script",
    "comradedemon",
    "--generation",
    "random",
    "--workers",
    "1",
    "--print-journal",
  ]);

  const entries = JSON.parse(
    out
      .split("\n")
      .find((line) => line.startsWith("JOURNAL "))!
      .slice(8),
  );

  const setup = entries.find((entry: { type: string }) => entry.type === "bagUpdate").payload.patch;
  assert.deepEqual(setup.script.fabled, ["sentinel", "revolutionary"]);
  assert.equal(setup.revolutionary.consentConfirmed, true);
  assert.equal(setup.revolutionary.pair.length, 2);
  assert.ok(setup.roles.includes("marionette"));
  assert.ok(!setup.roles.includes("lilmonsta"));
  assert.match(out, /"CAR-MARIONETTE-01":2/);
  assert.match(out, /"demonTokensByScript":\{"comradedemon":1\}/);
  assert.match(out, /discrepancies=0/);
});

test("random seed repeats and parallel workers preserve actual initial-role coverage (#1000)", () => {
  const args = [
    "--games",
    "1",
    "--seed",
    "4242",
    "--script",
    "tb",
    "--generation",
    "random",
    "--workers",
    "1",
    "--print-journal",
  ];

  assert.equal(play(args), play(args));

  const serial = play([
    "--games",
    "8",
    "--seed",
    "4242",
    "--script",
    "all",
    "--generation",
    "random",
    "--workers",
    "1",
  ]);

  const parallel = play([
    "--games",
    "8",
    "--seed",
    "4242",
    "--script",
    "all",
    "--generation",
    "random",
    "--workers",
    "2",
  ]);

  const coverage = (output: string) =>
    output.split("\n").find((line) => line.startsWith("initial coverage:"));

  assert.equal(coverage(serial), coverage(parallel));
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
