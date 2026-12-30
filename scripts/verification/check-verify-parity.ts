#!/usr/bin/env node
// Proves CI runs every check in `npm run verify`, directly or through one of
// the documented equivalents below. A new verify step without a CI step fails
// here before local and CI verification can drift apart.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const WORKFLOWS = ["ci.yml", "verification.yml"];

// Documented equivalents: same check, different entry point or wrapper.
export const EQUIVALENTS = {
  // The CI unit job names the same test glob as npm test.
  "npm test": ['node --test "src/**/*.test.ts"'],
  // findings-gate.ts resolves the base and delegates to gates --scope=findings.
  "npm run verification:findings": ["node scripts/verification/gates.ts --scope=findings"],
  // release:preflight is the npm alias for archive-freeze.ts.
  "node scripts/archive-freeze.ts": ["npm run release:preflight"],
} satisfies Record<string, readonly string[]>;

const GATE_INVOKED = [
  "scripts/verification/build-trace.ts",
  "scripts/verification/test-index.ts",
  "scripts/verification/build-uncovered.ts",
  "scripts/verification/render-matrix.ts",
];

/** Every verify step must appear in CI or in the documented equivalence table. */
export function parityFailures(input: {
  verify: string;
  scripts: Readonly<Record<string, string>>;
  workflows: string;
  gates: string;
}): string[] {
  const failures: string[] = [];

  const activeWorkflow = input.workflows
    .split("\n")
    .filter((line) => !line.trim().startsWith("#"))
    .join("\n");

  const steps = input.verify
    .split(/\s*&&\s*/)
    .map((step) => step.trim())
    .filter(Boolean);

  for (const step of steps) {
    const targets = Object.entries(EQUIVALENTS).find(([key]) => key === step)?.[1] ?? [step];

    for (const target of targets) {
      if (target.startsWith("npm run ")) {
        const name = target.slice("npm run ".length);

        if (!input.scripts[name]) {
          failures.push(`verify step ${step} maps to missing package script ${name}`);
        }
      }

      if (!activeWorkflow.includes(target)) {
        failures.push(`CI workflows do not run verify step: ${step} (expected ${target})`);
      }
    }
  }

  for (const scope of ["verified", "findings"]) {
    if (!activeWorkflow.includes(`node scripts/verification/gates.ts --scope=${scope}`)) {
      failures.push(`CI workflows do not run gates.ts --scope=${scope}`);
    }
  }

  for (const script of GATE_INVOKED) {
    if (!input.gates.includes(script)) {
      failures.push(`gates.ts does not invoke ${script}`);
    }
  }

  return failures;
}

function main(): void {
  // SAFETY: package.json is a repository file whose scripts map is validated by this parity check.
  const packageJson = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")) as {
    scripts: Record<string, string>;
    verify?: string;
  };

  const verify = packageJson.scripts.verify ?? "";

  const workflows = WORKFLOWS.map((file) =>
    readFileSync(join(ROOT, ".github", "workflows", file), "utf8"),
  ).join("\n");

  const gates = readFileSync(join(ROOT, "scripts", "verification", "gates.ts"), "utf8");
  const failures = parityFailures({ verify, scripts: packageJson.scripts, workflows, gates });

  if (failures.length) {
    console.error(`verify/CI parity check failed with ${failures.length} problem(s):`);

    for (const failure of failures) console.error("  - " + failure);
    process.exit(1);
  }

  console.log(
    `verify/CI parity check passed: ${verify.split(/\s*&&\s*/).length} verify step(s) covered by ${WORKFLOWS.join(" and ")}.`,
  );
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) main();
