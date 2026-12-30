// verify-gate: run by npm run verify
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { checkRisk, classify } from "./check-risk-tier.ts";
import { parseChangedFiles } from "./changed-files.ts";

test("the diff decides the tier from its highest-risk path", () => {
  assert.equal(classify(["docs/rules-sources.md"]), "R3");
  assert.equal(classify(["docs/official/roles.json"]), "R3");
  assert.equal(classify(["package.json"]), "R3");
  assert.equal(classify(["AGENTS.md"]), "R3");
  assert.equal(classify(["scripts/check-acceptance.ts"]), "R3");
  assert.equal(classify(["scripts/sync-rules-matrix.ts"]), "R3");
  assert.equal(classify(["src/application/store/create-game-store.ts"]), "R3");
  assert.equal(classify(["scripts/rule-traceability.ts"]), "R3");
  assert.equal(classify(["fixtures/conformance/engine-contract.json"]), "R3");
  assert.equal(classify(["scripts/check-types-policy.ts"]), "R3");
  assert.equal(classify(["src/infrastructure/storage/local-game-storage.ts"]), "R3");
  assert.equal(classify(["docs/x.md"]), "R0");
  assert.equal(classify(["README.md"]), "R0");
  assert.equal(classify(["tsconfig.app.json"]), "R3");
  assert.equal(classify(["new/unknown.bin"]), "R3");
  assert.equal(classify(["src/unknown/file.ts"]), "R3");
  assert.equal(classify(["docs/x.md", "new/unknown.bin"]), "R3");
  assert.equal(classify(["src/ui/shell.tsx", "new/unknown.bin"]), "R3");
  assert.equal(classify(["src/core/roles/sailor/role.ts", "new/unknown.bin"]), "R3");
  assert.equal(classify(["src/ui/shell.tsx"]), "R1");
  assert.equal(classify(["src/core/roles/sailor/role.ts"]), "R2");
  assert.equal(
    classify(["src/core/roles/sailor/rule.md"]),
    "R3",
    "a role dossier is rule metadata, not gameplay code",
  );
  assert.equal(classify(["src/core/engine/commands.ts"]), "R2");
  assert.equal(classify(["src/core/model/state.ts"]), "R2");
  assert.equal(classify(["src/core/model/validated.ts"]), "R2");
  assert.equal(
    classify(["src/application/ports/index.ts"]),
    "R3",
    "an adapter port is a transaction boundary, not a UI refactor",
  );
  assert.equal(classify(["scripts/verification/gates.ts"]), "R3");
  assert.equal(
    classify(["src/application/AGENTS.md"]),
    "R0",
    "a nested AGENTS.md is scoped documentation",
  );
});

const body = (risk: string, extra = "- `npm run verify` pass.") =>
  `Issue: #519\nRisk: ${risk}\nRules check: compliant\n- [Monk r3124](https://wiki.bloodontheclocktower.com/index.php?title=Monk&oldid=3124)\n## Summary\nSummary.\n## Verification\nEvidence:\n${extra}`;

test("a PR body needs the template Summary and Verification headings", () => {
  const missing = "Issue: #519\nRisk: R0\nEvidence:\n- `npm run verify` passed.\n";
  const result = checkRisk(missing, ["docs/x.md"]);
  assert.ok(result.errors.some((error) => error.includes("template headings")));
  assert.equal(
    checkRisk(missing.replace("Evidence:", "## Summary\nSummary.\n## Verification\nEvidence:"), [
      "docs/x.md",
    ]).ok,
    true,
  );
});

test("an engine or model change is a gameplay R2, not an unknown R3", () => {
  assert.equal(classify(["src/core/engine/night.ts"]), "R2");
  assert.equal(classify(["src/core/model/rules.ts"]), "R2");
  assert.equal(classify(["src/core/engine/night.ts", "docs/x.md"]), "R2");
});

test("R2 and R3 need exactly one Rules check verdict", () => {
  const complete = (verdict: string) =>
    `Issue: #519\nRisk: R2\n${verdict}## Summary\nSummary.\n## Verification\nEvidence:\n- BMR-SAILOR-01 [Sailor r1768](https://wiki.bloodontheclocktower.com/index.php?title=Sailor&oldid=1768) src/core/roles/sailor/role.test.ts\n- RED: failed.\n- GREEN: passes.\n`;

  const paths = ["src/core/roles/sailor/role.ts"];
  const missing = checkRisk(complete(""), paths);
  assert.ok(missing.errors.some((error) => error.includes("exactly one `Rules check:`")));
  const twice = checkRisk(complete("Rules check: compliant\nRules check: unverified\n"), paths);
  assert.ok(twice.errors.some((error) => error.includes("exactly one")));
  const invalid = checkRisk(complete("Rules check: maybe\n"), paths);
  assert.ok(invalid.errors.some((error) => error.includes("unknown Rules check verdict")));

  const unpinned = checkRisk(
    complete("Rules check: compliant\n").replace("?title=Sailor&oldid=1768", "?title=Sailor"),
    paths,
  );

  assert.ok(unpinned.errors.some((error) => error.includes("compliant Rules check needs")));
  const pinned = checkRisk(complete("Rules check: compliant\n"), paths);
  assert.equal(pinned.ok, true, pinned.errors.join("\n"));
});

test("a not applicable Rules check declares no game rule is touched", () => {
  const result = checkRisk(
    "Issue: #807\nRisk: R3\nRules check: not applicable\n## Summary\nSummary.\n## Verification\nEvidence:\n- `npm run verify` passes.\n",
    [".github/workflows/ci.yml"],
  );

  assert.equal(result.ok, true, result.errors.join("\n"));
});

test("R2 gameplay and rule-owned diffs reject a not applicable Rules check", () => {
  const gameplay =
    "Issue: #519\nRisk: R2\nRules check: not applicable\n## Summary\nSummary.\n## Verification\nEvidence:\n- BMR-SAILOR-01 [Sailor r1768](https://wiki.bloodontheclocktower.com/index.php?title=Sailor&oldid=1768) covered by src/core/roles/sailor/role.test.ts\n- RED: failed.\n- GREEN: passes.\n";

  const gameplayResult = checkRisk(gameplay, ["src/core/roles/sailor/role.ts"]);
  assert.equal(gameplayResult.ok, false);
  assert.ok(
    gameplayResult.errors.some((error) =>
      error.includes("not applicable cannot cover R2 gameplay or rule-owned changes"),
    ),
    gameplayResult.errors.join("\n"),
  );

  for (const path of ["rules/roles/sailor.json", "src/core/roles/sailor/rule.md"]) {
    const owned = checkRisk(
      "Issue: #519\nRisk: R3\nRules check: not applicable\n## Summary\nSummary.\n## Verification\nEvidence:\n- `npm run verify` passes.\n",
      [path],
    );

    assert.equal(owned.ok, false, `${path} accepted not applicable`);
    assert.ok(
      owned.errors.some((error) => error.includes("not applicable cannot cover")),
      owned.errors.join("\n"),
    );
  }

  const noRuleClaim = checkRisk(
    "Issue: #519\nRisk: R3\nRules check: compliant\nNo game rule is touched.\n## Summary\nSummary.\n## Verification\nEvidence:\n- `npm run verify` passes.\n",
    ["rules/roles/sailor.json"],
  );

  assert.ok(
    noRuleClaim.errors.some((error) => error.includes("needs a pinned oldid source")),
    "a rule-owned compliant verdict still pins the source oldid",
  );

  const process = checkRisk(
    "Issue: #519\nRisk: R3\nRules check: not applicable\n## Summary\nSummary.\n## Verification\nEvidence:\n- `npm run verify` passes.\n",
    ["scripts/check-release-gate.ts"],
  );

  assert.equal(process.ok, true, process.errors.join("\n"));
});

test("state.ts persistence may claim not applicable with an explicit no-rule statement", () => {
  const paths = [
    "src/core/model/state.ts",
    "src/core/model/state.test.ts",
    "src/core/engine/released-save-regression.test.ts",
    "scripts/check-risk-tier.ts",
    "docs/audits/verification-gates/test-manifest.json",
    "CHANGELOG.md",
  ];

  const persistence = (evidence: string, sentence = "No game rule is touched.\n") =>
    `Issue: #812\nRisk: R3\nRules check: not applicable\n${sentence}## Summary\nSummary.\n## Verification\nEvidence:\n${evidence}`;

  const complete = persistence(
    "- RED: legacy base failed src/core/model/state.test.ts.\n- GREEN: src/core/engine/released-save-regression.test.ts passes.\n- `npm run verify` passes.\n",
  );

  const ok = checkRisk(complete, paths);
  assert.equal(ok.ok, true, ok.errors.join("\n"));

  for (const companion of [
    "src/core/model/ports.ts",
    "src/application/store/create-game-store.ts",
    "scripts/browser-check.ts",
  ]) {
    const allowed = checkRisk(complete, [...paths, companion]);
    assert.equal(allowed.ok, true, `${companion}: ${allowed.errors.join("\n")}`);
  }

  const silent = checkRisk(
    persistence(
      "- RED: failed src/core/model/state.test.ts.\n- GREEN: passes src/core/model/state.test.ts.\n",
      "",
    ),
    paths,
  );

  assert.ok(silent.errors.some((error) => error.includes("not applicable cannot cover")));

  const noRed = checkRisk(persistence("- GREEN: passes src/core/model/state.test.ts.\n"), paths);
  assert.ok(noRed.errors.some((error) => error.includes("R2 needs RED evidence")));
  const noGreen = checkRisk(persistence("- RED: failed src/core/model/state.test.ts.\n"), paths);
  assert.ok(noGreen.errors.some((error) => error.includes("R2 needs GREEN evidence")));

  const noTest = checkRisk(persistence("- RED: failed.\n- GREEN: passes.\n"), paths);
  assert.ok(noTest.errors.some((error) => error.includes("R2 needs the asserting test file")));

  const missingTest = checkRisk(complete, paths, {
    exists: (path) =>
      path !== "src/core/model/state.test.ts" &&
      path !== "src/core/engine/released-save-regression.test.ts",
  });

  assert.ok(missingTest.errors.some((error) => error.includes("does not exist")));

  const mixed = checkRisk(complete, [...paths, "src/core/engine/night.ts"]);
  assert.ok(mixed.errors.some((error) => error.includes("not applicable cannot cover")));

  const gameplay = checkRisk(
    "Issue: #519\nRisk: R2\nRules check: not applicable\nNo game rule is touched.\nEvidence:\n- src/core/roles/sailor/role.test.ts\n- RED: failed.\n- GREEN: passes.\n",
    ["src/core/roles/sailor/role.ts"],
  );

  assert.ok(gameplay.errors.some((error) => error.includes("not applicable cannot cover")));

  for (const extra of [
    "rules/roles/sailor.json",
    "src/core/roles/sailor/rule.md",
    "src/core/commands/commands.ts",
    "scripts/rule-registry.ts",
    "src/core/engine/night.ts",
    "src/core/roles/sailor/role.ts",
    "src/core/model/rules.ts",
    "src/application/store/other-store.ts",
    "src/application/read-models/index.ts",
    "fixtures/conformance/engine-contract.json",
    "docs/rules-matrix.md",
    "docs/x.md",
  ]) {
    const bypass = checkRisk(complete, [...paths, extra]);
    assert.equal(bypass.ok, false, `${extra} bypassed the persistence exception`);
    assert.ok(
      bypass.errors.some((error) => error.includes("not applicable cannot cover")),
      `${extra}: ${bypass.errors.join("\n")}`,
    );
  }
});

test("R3 needs a rule statement and a concrete evidence bullet", () => {
  const paths = ["scripts/verification/gates.ts"];

  const bodyFor = (extra: string) =>
    `Issue: #519\nRisk: R3\nRules check: compliant\n## Summary\nSummary.\n## Verification\nEvidence:\n${extra}`;

  const noBullet = checkRisk(bodyFor(""), paths);
  assert.ok(noBullet.errors.some((error) => error.includes("concrete Evidence bullet")));
  const noRule = checkRisk(bodyFor("- `npm run verify` passes."), paths);
  assert.ok(noRule.errors.some((error) => error.includes("affected rule ids")));

  const noRuleStatement = checkRisk(
    bodyFor("- No rule is touched.\n- `npm run verify` passes."),
    paths,
  );

  assert.equal(noRuleStatement.ok, true, noRuleStatement.errors.join("\n"));

  const ruleId = checkRisk(
    bodyFor(
      "- SYS-STATE-03 is unchanged [source](https://wiki.bloodontheclocktower.com/index.php?title=Glossary&oldid=3403).\n- `npm run verify` passes.",
    ),
    paths,
  );

  assert.equal(ruleId.ok, true, ruleId.errors.join("\n"));
});

test("a declared tier below the diff, a missing issue, risk or evidence fails", () => {
  assert.equal(
    checkRisk(body("R3", "- No rule is touched.\n- `npm run verify` pass."), [
      "scripts/verification/gates.ts",
    ]).ok,
    true,
  );
  assert.equal(checkRisk(body("R0"), ["src/core/engine/commands.ts"]).ok, false);
  assert.equal(checkRisk(body("R1"), ["src/core/roles/sailor/role.ts"]).ok, false);
  assert.equal(checkRisk(body("R1"), ["src/ui/shell.tsx"]).ok, true);
  assert.equal(checkRisk(body("R0"), ["docs/x.md"]).ok, true);
  assert.equal(checkRisk("Risk: R0\nEvidence:\n", ["docs/x.md"]).ok, false);
  assert.equal(checkRisk("Issue: #519\nEvidence:\n", ["docs/x.md"]).ok, false);
  assert.equal(checkRisk("Issue: #519\nRisk: R0\n", ["docs/x.md"]).ok, false);
  assert.equal(checkRisk("Issue: #519\nRisk: R0\nEvidence:\n", ["docs/x.md"]).ok, false);
});

test("each tier needs the evidence its risk implies", () => {
  assert.equal(checkRisk(body("R1", "- changed a button"), ["src/ui/shell.tsx"]).ok, false);
  assert.equal(checkRisk(body("R1", "- `npm test` passes"), ["src/ui/shell.tsx"]).ok, true);
  assert.equal(
    checkRisk(body("R2", "- fixed BMR-SAILOR-01"), ["src/core/roles/sailor/role.ts"]).ok,
    false,
    "R2 needs the asserting test file",
  );
  assert.equal(
    checkRisk(body("R2", "- BMR-SAILOR-01 covered by src/core/roles/sailor/role.test.ts"), [
      "src/core/roles/sailor/role.ts",
    ]).ok,
    false,
    "R2 needs pinned source, revision and RED/GREEN evidence",
  );
  assert.equal(
    checkRisk(body("R3", ""), ["scripts/verification/gates.ts"]).ok,
    false,
    "R3 needs a concrete evidence bullet",
  );
});

test("R2 rejects a body without pinned sources, revision or RED/GREEN", () => {
  assert.equal(
    checkRisk(body("R2", "- TB-MONK-01 test.test.ts"), ["src/core/roles/monk/role.ts"]).ok,
    false,
  );

  const complete = body(
    "R2",
    "- TB-MONK-01 [Monk r3124](https://wiki.bloodontheclocktower.com/index.php?title=Monk&oldid=3124) covered by src/core/roles/monk/role.test.ts\n- RED: the assert failed before the fix.\n- GREEN: the assert passes.",
  );

  const paths = ["src/core/roles/monk/role.ts"];
  assert.equal(checkRisk(complete, paths).ok, true);
  assert.equal(
    checkRisk(complete.replaceAll("wiki.bloodontheclocktower.com", "example.org"), paths).ok,
    false,
  );
  assert.equal(
    checkRisk(complete.replace("the assert failed before the fix.", ""), paths).ok,
    false,
  );
});

test("a mixed gameplay and R3 diff keeps the gameplay evidence", () => {
  const body =
    "Issue: #519\nRisk: R3\nRules check: compliant\n- [Monk r3124](https://wiki.bloodontheclocktower.com/index.php?title=Monk&oldid=3124)\n## Summary\nSummary.\n## Verification\nEvidence:\n- `npm run verify` passes.\n";

  const paths = ["src/core/roles/sailor/role.ts", "scripts/verification/gates.ts"];
  const result = checkRisk(body, paths);
  assert.equal(result.ok, false);
  assert.ok(
    result.errors.some((error) => error.includes("R2 needs a stable rule identifier")),
    "an R3 label does not waive the gameplay evidence",
  );
  assert.ok(result.errors.some((error) => error.includes("R2 needs RED evidence")));
});

test("public seat and secret screens require privacy review", () => {
  for (const path of ["seat.tsx", "seat-projection.ts", "secrets.tsx", "secrets-options.ts"]) {
    assert.equal(classify([`src/ui/screens/${path}`]), "R3");
  }
});

test("a Verification section is the evidence when no Evidence line exists", () => {
  const r1 = "Issue: #519\nRisk: R1\n## Summary\nSummary.\n## Verification\n- `npm test` passes.\n";
  assert.equal(checkRisk(r1, ["src/ui/shell.tsx"]).ok, true);
  const r0 = "Issue: #519\nRisk: R0\n## Summary\nSummary.\n## Verification\n";
  assert.equal(
    checkRisk(r0, ["docs/x.md"]).ok,
    false,
    "an empty Verification section is no evidence",
  );
});

test("cited evidence must resolve to a real test file and a registry rule", () => {
  const context = {
    exists: (path: string) =>
      path === "src/core/roles/sailor/role.test.ts" || path === "src/core/engine/commands.test.ts",
    knownRule: (id: string) => id === "BMR-SAILOR-01",
    assertingFile: (id: string, file: string) =>
      id === "BMR-SAILOR-01" && file === "src/core/roles/sailor/role.test.ts",
  };

  const r2 =
    "Issue: #519\nRisk: R2\nRules check: compliant\n## Summary\nSummary.\n## Verification\nEvidence:\n- BMR-SAILOR-01 [Sailor r1768](https://wiki.bloodontheclocktower.com/index.php?title=Sailor&oldid=1768) covered by src/core/roles/sailor/role.test.ts\n- RED: failed.\n- GREEN: passes.\n";

  const paths = ["src/core/roles/sailor/role.ts"];
  assert.equal(checkRisk(r2, paths, context).ok, true);
  assert.ok(
    checkRisk(
      r2.replace("src/core/roles/sailor/role.test.ts", "src/none.test.ts"),
      paths,
      context,
    ).errors.some((error) => error.includes("does not exist")),
  );
  assert.ok(
    checkRisk(
      r2.replace("src/core/roles/sailor/role.test.ts", "src/core/engine/commands.test.ts"),
      paths,
      context,
    ).errors.some((error) => error.includes("no asserting test file")),
    "an existing but unrelated test file does not prove the rule",
  );
  assert.ok(
    checkRisk(r2.replace("BMR-SAILOR-01", "TB-FAKE-99"), paths, context).errors.some((error) =>
      error.includes("no rule the registry holds"),
    ),
  );

  const r1 =
    "Issue: #519\nRisk: R1\n## Summary\nSummary.\n## Verification\nEvidence:\n- src/none.test.ts\n";

  assert.ok(
    checkRisk(r1, ["src/ui/shell.tsx"], context).errors.some((error) =>
      error.includes("does not exist"),
    ),
  );
});

test("a proven release metadata diff is R0 without extra artifacts", () => {
  const paths = ["VERSION", "package.json", "CHANGELOG.md", "RELEASE_STATE.md"];
  const release = body("R0", "- `node scripts/check-version.ts` passed.");
  assert.equal(checkRisk(release, paths).ok, false, "the file names alone keep the package tier");
  assert.equal(checkRisk(release, paths, { releaseMetadataOnly: true }).ok, true);
  assert.equal(
    checkRisk(
      body("R3", "- No rule is touched.\n- `node scripts/check-version.ts` passed."),
      paths,
      { releaseMetadataOnly: true },
    ).ok,
    true,
  );
});

test("a changed-file list may be NUL or newline separated", () => {
  assert.deepEqual(parseChangedFiles("a.ts\nb.ts\n"), ["a.ts", "b.ts"]);
  assert.deepEqual(parseChangedFiles("a.ts\0b.ts\0"), ["a.ts", "b.ts"]);
  assert.deepEqual(parseChangedFiles('src/has"quote.ts\0'), ['src/has"quote.ts']);
  assert.deepEqual(parseChangedFiles(""), []);
});

test("the shipped pull request template satisfies the R0 evidence check", () => {
  const template = readFileSync(
    new URL("../.github/pull_request_template.md", import.meta.url),
    "utf8",
  );

  const body = template.replace("Issue: #N", "Issue: #551").replace(/^Risk:$/m, "Risk: R0");
  const result = checkRisk(body, ["docs/x.md"]);
  assert.equal(result.ok, true, result.errors.join("\n"));
});
