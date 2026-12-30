// verify-gate: run by npm run verify
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { resolveBase } from "./findings-gate.ts";
import { isExternalRecord, isString } from "../../src/core/model/external.ts";

const manifest: ExternalValue = JSON.parse(
  readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
);

const scripts: Record<string, string> = {};

if (isExternalRecord(manifest) && isExternalRecord(manifest.scripts)) {
  for (const [key, value] of Object.entries(manifest.scripts)) {
    if (isString(value)) scripts[key] = value;
  }
}

const steps = (scripts.verify ?? "").split("&&").map((step) => step.trim());

test("npm run verify runs the findings gate, so a red finding fails the local gate", () => {
  assert.ok(
    steps.includes("npm run verification:findings"),
    "npm run verify must name the findings gate step",
  );
  assert.equal(scripts["verification:findings"], "node scripts/verification/findings-gate.ts");
});

test("verify leaves the browser suite, the scenarios and the mutation probes to CI", () => {
  for (const ciOnly of [
    "scripts/browser-check.ts",
    "scripts/run-scenarios.ts",
    "scripts/verification/mutation.ts",
  ])
    assert.ok(!steps.some((step) => step.includes(ciOnly)), `verify must not run ${ciOnly}`);
});

test("an explicit VERIFICATION_BASE_REF wins over the branch default", () => {
  assert.equal(
    resolveBase({ env: { VERIFICATION_BASE_REF: "base-sha" }, mergeBase: () => "dev-sha" }),
    "base-sha",
  );
});

test("a local run defaults to the merge base against origin/dev", () => {
  assert.equal(
    resolveBase({
      env: {},
      mergeBase: (ref) => (ref === "origin/dev" ? "dev-sha" : "main-sha"),
    }),
    "dev-sha",
  );
});

test("a local run without origin/dev falls back to origin/main", () => {
  assert.equal(
    resolveBase({ env: {}, mergeBase: (ref) => (ref === "origin/main" ? "main-sha" : null) }),
    "main-sha",
  );
});

test("no resolvable base fails instead of running the gate without one", () => {
  assert.throws(() => resolveBase({ env: {}, mergeBase: () => null }), /VERIFICATION_BASE_REF/);
});
