// verify-gate: run by npm run verify
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import test from "node:test";

const script = fileURLToPath(new URL("./check-git-conventions.ts", import.meta.url));

function conventions(branch: string, title: string) {
  return spawnSync(process.execPath, [script], {
    encoding: "utf8",
    env: { ...process.env, HEAD_REF: branch, PR_TITLE: title },
  });
}

test("release PR title and actual main merge subject both satisfy conventions", () => {
  const title = "chore(release): release Grimoria 1.5.1 (#1036)";

  for (const branch of ["dev", "main"]) {
    const check = conventions(branch, title);
    assert.equal(check.status, 0, check.stderr);
  }

  const defaultTitle = conventions("main", "Merge pull request #1033 from hose1021/dev");
  assert.equal(defaultTitle.status, 1);
  assert.match(defaultTitle.stderr, /pull request title .* must match/);
});
