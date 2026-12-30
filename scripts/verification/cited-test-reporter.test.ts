// verify-gate: run by npm run verify and the CI typecheck job
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { runCitedTests } from "./cited-test-reporter.ts";
import { assertUniqueTestEntries } from "./test-index.ts";
import { testDeclarations } from "./source-text.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));

test("verified citations must actually run and pass, not just appear in a source file", () => {
  const dir = mkdtempSync(join(tmpdir(), "grimoria-citation-proof-"));

  try {
    const file = join(dir, "fixture.test.mjs");

    const source = `import test from "node:test"; import assert from "node:assert/strict";
      const skip = true;
      test("actual TB-CHEF-01", () => assert.ok(true));
      test("skipped TB-CHEF-01", {skip: "not available"}, () => assert.fail());
      test("dynamic skip TB-CHEF-01", {skip}, () => assert.fail());
      if (false) test("unreachable TB-CHEF-01", () => assert.fail());
      test("runtime skip TB-CHEF-01", (context) => context.skip("late"));
      test("todo TB-CHEF-01", {todo: "later"}, () => assert.fail());
    `;

    writeFileSync(file, source);
    const prefix = relative(root, file).replaceAll("\\", "/") + "::";
    const names = ["actual", "skipped", "dynamic skip", "unreachable", "runtime skip", "todo"];
    const required = names.map((name) => prefix + name + " TB-CHEF-01");
    const declarations = testDeclarations(source);
    assert.ok(declarations.find((entry) => entry.name === "skipped TB-CHEF-01")?.skipped);
    assert.ok(declarations.some((entry) => entry.name === "unreachable TB-CHEF-01"));
    const all = runCitedTests(root, [file], required);
    assert.equal(all.ok, false);
    assert.deepEqual(all.missing, required.slice(1));
    assert.equal(runCitedTests(root, [file], required.slice(0, 1)).ok, true);

    const duplicateSource = `import test from "node:test";
      test("actual TB-CHEF-01", {skip: true}, () => {});
      test("actual TB-CHEF-01", () => {});
    `;

    assert.throws(
      () =>
        assertUniqueTestEntries(
          testDeclarations(duplicateSource).map(({ name }) => ({ key: prefix + name, file, name })),
        ),
      /duplicate test identity/,
    );
    writeFileSync(file, duplicateSource);
    const duplicate = runCitedTests(root, [file], required.slice(0, 1));
    assert.equal(duplicate.ok, false);
    assert.deepEqual(duplicate.missing, required.slice(0, 1));
    assert.match(duplicate.diagnostics.join("\n"), /duplicate runtime test identity/);
    writeFileSync(file, 'import "unique-module-missing-from-citation-fixture";');
    assert.equal(runCitedTests(root, [file], required.slice(0, 1)).ok, false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
