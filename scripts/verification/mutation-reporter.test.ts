// verify-gate: run by npm run verify and the CI typecheck job
import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { runMutationSuite } from "./mutation-reporter.ts";

const root = fileURLToPath(new URL("../../", import.meta.url));

function fixture(source: string) {
  const directory = mkdtempSync(join(tmpdir(), "grimoria-mutation-proof-"));

  try {
    const file = join(directory, "fixture.test.mjs");
    writeFileSync(
      file,
      'import test,{beforeEach,afterEach} from "node:test"; import assert from "node:assert/strict";\n' +
        source,
    );

    return runMutationSuite(root, file);
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}

test("a mutation is detected only by an executed assertion and a complete failed suite", () => {
  assert.equal(fixture('test("green",()=>assert.ok(true))').ok, true);
  const proof = fixture('test("assertion",()=>assert.equal(2,0))');
  assert.equal(proof.detected, true);
  assert.match(proof.failure ?? "", /assertion/);
  assert.equal(
    fixture('test("parent",async(t)=>{await t.test("child",()=>assert.fail("proof"))})').detected,
    true,
  );
  assert.equal(
    fixture('test("proof",t=>{t.diagnostic("ordinary note");assert.fail("proof")})').detected,
    true,
  );
  assert.equal(
    fixture('test("proof",()=>assert.fail("proof")); test.skip("ignored",()=>assert.fail())')
      .detected,
    true,
  );
});

test("module, syntax, thrown errors and skipped assertions never count as mutation detection", () => {
  for (const source of [
    'import "grimoria-no-such-module";',
    'test("broken",()=> {',
    'test("generic",()=>{throw TypeError("crash")})',
    'test.skip("skipped",()=>assert.fail())',
    'test.todo("todo",()=>assert.fail())',
    'beforeEach(()=>assert.fail("hook")); test("body",()=>{})',
    'afterEach(()=>{throw TypeError("hook")});test("body",()=>{})',
    'afterEach(()=>assert.fail("hook"));test("body",()=>{})',
    'test("assert",()=>assert.fail());test("error",()=>{throw TypeError()})',
    'test("parent",async(t)=>{await t.test("assert",()=>assert.fail());await t.test("error",()=>{throw TypeError()})})',
    'test("proof",()=>assert.fail());test("late",()=>{setTimeout(()=>{throw TypeError("late")},10)})',
    'test("proof",()=>assert.fail());test("late",()=>{setTimeout(()=>{void Promise.reject(TypeError("late"))},10)})',
  ])
    assert.equal(fixture(source).detected, false, source);
});
