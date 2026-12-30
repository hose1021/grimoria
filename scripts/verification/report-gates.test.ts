// verify-gate: run by npm run verify
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { uncoveredCheckFailure } from "./build-uncovered.ts";
import { matrixOutputFailures } from "./render-matrix.ts";
import { parityFailures } from "./check-verify-parity.ts";

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "grimoria-report-gates-"));
}

test("the uncovered register check fails when reports/uncovered.json is missing", () => {
  const dir = tempDir();

  try {
    const failure = uncoveredCheckFailure(join(dir, "uncovered.json"), "{}\n");
    assert.match(failure ?? "", /uncovered\.json is missing/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the uncovered register check fails when reports/uncovered.json is stale", () => {
  const dir = tempDir();

  try {
    const path = join(dir, "uncovered.json");
    writeFileSync(path, '{"stale":true}\n');
    const failure = uncoveredCheckFailure(path, '{"fresh":true}\n');
    assert.match(failure ?? "", /uncovered\.json is stale/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the uncovered register check passes only when the report matches regeneration", () => {
  const dir = tempDir();

  try {
    const path = join(dir, "uncovered.json");
    writeFileSync(path, '{"fresh":true}\n');
    assert.equal(uncoveredCheckFailure(path, '{"fresh":true}\n'), null);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the rendered matrix check fails on missing or stale report files", () => {
  const dir = tempDir();

  try {
    const officialPath = join(dir, "traceability-matrix.md");
    const uiPath = join(dir, "ui-contract-test-matrix.md");

    const missing = matrixOutputFailures({
      officialPath,
      uiPath,
      official: "official\n",
      ui: "ui\n",
    });

    assert.equal(missing.length, 2);
    assert.match(missing.join("\n"), /traceability-matrix\.md is missing/);
    assert.match(missing.join("\n"), /ui-contract-test-matrix\.md is missing/);

    writeFileSync(officialPath, "old official\n");
    writeFileSync(uiPath, "ui\n");

    const stale = matrixOutputFailures({
      officialPath,
      uiPath,
      official: "official\n",
      ui: "ui\n",
    });

    assert.deepEqual(stale, [
      "reports/traceability-matrix.md is stale; run node scripts/verification/render-matrix.ts",
    ]);

    writeFileSync(officialPath, "official\n");
    assert.deepEqual(
      matrixOutputFailures({ officialPath, uiPath, official: "official\n", ui: "ui\n" }),
      [],
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("the parity check fails when a verify step is absent from CI workflows", () => {
  const gates = [
    "scripts/verification/build-trace.ts",
    "scripts/verification/test-index.ts",
    "scripts/verification/build-uncovered.ts",
    "scripts/verification/render-matrix.ts",
  ].join("\n");

  const workflows = [
    "run: node a.ts",
    "run: node scripts/verification/gates.ts --scope=verified",
    "run: node scripts/verification/gates.ts --scope=findings",
  ].join("\n");

  const failures = parityFailures({
    verify: "node a.ts && node b.ts",
    scripts: {},
    workflows,
    gates,
  });

  assert.deepEqual(failures, [
    "CI workflows do not run verify step: node b.ts (expected node b.ts)",
  ]);
  const ok = parityFailures({ verify: "node a.ts", scripts: {}, workflows, gates });
  assert.deepEqual(ok, []);
});

test("every carousel engine rule is referenced by an official rule and provenance is an exact commit", () => {
  // SAFETY: traceability.json is the generated trace artifact with this shape.
  const trace = JSON.parse(
    readFileSync(
      new URL("../../docs/audits/verification-gates/traceability.json", import.meta.url),
      "utf8",
    ),
  ) as {
    commit: string;
    officialRules: Array<{ id: string; engineRuleIds: string[] }>;
    engineRules: Array<{ id: string }>;
  };

  const referenced = new Set(trace.officialRules.flatMap((rule) => rule.engineRuleIds));
  const carousel = trace.engineRules.filter((rule) => rule.id.startsWith("CAR-"));
  assert.ok(carousel.length > 0);

  for (const rule of carousel) {
    assert.ok(referenced.has(rule.id), `${rule.id} has no official-rule mapping`);
  }

  assert.match(trace.commit, /^[0-9a-f]{40}$/);

  // SAFETY: ui-contracts.json is the generated UI contract artifact with this shape.
  const ui = JSON.parse(
    readFileSync(
      new URL("../../docs/audits/verification-gates/ui-contracts.json", import.meta.url),
      "utf8",
    ),
  ) as { commit: string; generatedAt: string };

  assert.match(ui.commit, /^[0-9a-f]{40}$/);
  assert.match(ui.generatedAt, /^\d{4}-\d{2}-\d{2}$/);
});
