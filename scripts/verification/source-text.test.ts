// verify-exempt: run by the verification workflow
// The gate can only trust a declaration it can see execute. These tests pin the
// three scanners that decision rests on: comment stripping, skip detection and
// command reachability.
import test from "node:test";
import assert from "node:assert/strict";
import { stripComments, testDeclarations } from "./source-text.ts";
import {
  commandReferences,
  isProductionActionSource,
  productionUiActionReferences,
} from "./action-evidence.ts";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("stripComments keeps string contents and removes both comment forms", () => {
  const source = [
    'const url = "http://example.test//path";',
    '// test("commented out", () => {});',
    'const marker = 1; /* block test("hidden", () => {}) */',
    "const template = `// still a string`;",
  ].join("\n");

  const stripped = stripComments(source);
  assert.ok(stripped.includes('"http://example.test//path"'));
  assert.ok(stripped.includes("`// still a string`"));
  assert.ok(stripped.includes("const marker = 1;"));
  assert.equal(stripped.includes("commented out"), false);
  assert.equal(stripped.includes("hidden"), false);
  assert.equal(stripped.split("\n").length, source.split("\n").length);
});

test("testDeclarations captures plain and only declarations as running", () => {
  const declarations = testDeclarations(`
    test("a plain test", () => {});
    test.only("a focused test", () => {});
    test.skip("a skipped test", () => {});
    test.todo("a todo test");
    test("an options skipped test", { skip: true }, () => {});
    test("an options todo test", { todo: true }, () => {});
    test("skip reason", { skip: "not available" }, () => {});
    test("dynamic skip", { skip: flag }, () => {});
    test("explicit false", { skip: false }, () => {});
    test(\`a template \${name} test\`, () => {});
  `);

  assert.deepEqual(
    declarations.map((entry) => [entry.name, entry.skipped]),
    [
      ["a plain test", false],
      ["a focused test", false],
      ["a skipped test", true],
      ["a todo test", true],
      ["an options skipped test", true],
      ["an options todo test", true],
      ["skip reason", true],
      ["dynamic skip", true],
      ["explicit false", false],
    ],
  );
});

test("testDeclarations keeps indexing after a regex literal holds an apostrophe", () => {
  const declarations = testDeclarations(`
    import test from "node:test";
    const ONE = /that day's one execution/;
    test("before the literal", () => {});
    const ALSO = /не обязан's/;
    test("after the literal", () => {});
  `);

  assert.deepEqual(
    declarations.map((entry) => entry.name),
    ["before the literal", "after the literal"],
    "an apostrophe inside a regex is not a string boundary",
  );
  assert.equal(stripComments("const r = /a\\/b/;"), "const r = /a\\/b/;");
  assert.equal(stripComments("const half = total / count;"), "const half = total / count;");
  // A `/` inside a character class does not close the literal.
  assert.equal(stripComments("const cls = /[/']x/;"), "const cls = /[/']x/;");
  // `throw` is a statement keyword, so its regex is recognized.
  assert.deepEqual(
    testDeclarations(`throw /it's fatal/;\ntest("after throw", () => {});`).map((e) => e.name),
    ["after throw"],
  );
  // Known ceiling: a regex in statement position after `)` is read as a
  // division, so its quote opens a string and the later test is not indexed.
  // The manifest check then reports that test as removed, so it fails loudly.
  assert.deepEqual(
    testDeclarations(`if (ok) /it's fine/.test(x);\ntest("after", () => {});`).map((e) => e.name),
    [],
  );
});

test("testDeclarations ignores a commented-out declaration", () => {
  const declarations = testDeclarations(`
    // test("removed evidence", () => {});
    /* test("removed evidence too", () => {}); */
    test("real evidence", () => {});
  `);

  assert.deepEqual(declarations, [{ name: "real evidence", skipped: false }]);
});

test("testDeclarations treats every test in a skipped suite as skipped", () => {
  const declarations = testDeclarations(`
    describe.skip("suite", () => {
      test("inner", () => {});
    });
  `);

  assert.deepEqual(declarations, [{ name: "inner", skipped: true }]);
});

test("testDeclarations ignores test source carried in a string literal", () => {
  const declarations = testDeclarations(`
    const fixture = \`test("a fixture that never runs", () => {});\`;
    const example = "test('another fixture', () => {})";
    test("real evidence", () => {});
  `);

  assert.deepEqual(declarations, [{ name: "real evidence", skipped: false }]);
});

test("testDeclarations treats an options-skipped suite and a body skip as skipped", () => {
  assert.deepEqual(
    testDeclarations(`
      describe("suite", { skip: true }, () => {
        test("inner", () => {});
      });
    `),
    [{ name: "inner", skipped: true }],
  );
  assert.deepEqual(
    testDeclarations(`
      test("body skip", (t) => { t.skip(); });
      test("neighbour", () => {});
    `),
    [
      { name: "body skip", skipped: true },
      { name: "neighbour", skipped: true },
    ],
  );
});

test("commandReferences counts dispatch sites but not comment mentions", () => {
  const live = `
    ports.commands.dispatch({ type: "startNight", payload: {} });
    ports.commands.completeNightStep(step);
  `;

  assert.equal(commandReferences(live, "startNight"), 1);
  assert.equal(commandReferences(live, "completeNightStep"), 1);

  for (const source of [
    'const fixture = "actions.run({type: startNight})";',
    'type Shape = {type:"startNight"}; actions.preview({type:"startNight"});',
    'if(false) actions.run({type:"startNight"});',
    'false && actions.run({type:"startNight"});',
    'while(false) actions.run({type:"startNight"});',
    'for(;false;) actions.run({type:"startNight"});',
    'function no(){return;actions.run({type:"startNight"});}',
    'function no(){throw Error();actions.run({type:"startNight"});}',
    'actions.run(false ? {type:"startNight"} : {type:"other"});',
    'run({type:"startNight"}); unrelated.run({type:"startNight"}); store.dispatch({type:"startNight"});',
  ])
    assert.equal(commandReferences(source, "startNight"), 0);
  assert.equal(
    commandReferences('actions.run(flag ? {type:"startNight"} : {type:"other"});', "startNight"),
    1,
  );

  for (const file of [
    "src/entry/store.test.ts",
    "src/ui/projection.test-d.ts",
    "src/entry/test-entry.ts",
    "src/ui/test-probe.tsx",
  ])
    assert.equal(isProductionActionSource(file), false);
  assert.equal(
    commandReferences(`// type: "startNight"\n/* commands.startNight( */`, "startNight"),
    0,
  );
});

test("test-only and preview command references cannot satisfy production UI coverage", () => {
  const root = mkdtempSync(join(tmpdir(), "grimoria-ui-proof-"));

  try {
    mkdirSync(join(root, "src/ui"), { recursive: true });
    mkdirSync(join(root, "src/entry"), { recursive: true });
    const ui = join(root, "src/ui/dialogs.tsx");
    writeFileSync(
      ui,
      'const fixture = `actions.run({type:"manualCorrection"})`; actions.preview({type:"manualCorrection"});',
    );
    writeFileSync(
      join(root, "src/entry/store.test.ts"),
      'ports.commands.dispatch({type:"manualCorrection"});',
    );
    writeFileSync(
      join(root, "src/entry/test-entry.ts"),
      'ports.commands.dispatch({type:"manualCorrection"});',
    );
    assert.equal(productionUiActionReferences(root).get("manualCorrection"), undefined);
    writeFileSync(ui, 'actions.run({type:"manualCorrection"});');
    assert.equal(productionUiActionReferences(root).get("manualCorrection"), 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
