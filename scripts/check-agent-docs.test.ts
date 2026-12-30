// verify-gate: run by npm run verify
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { agentDocPaths, checkAgentDocs, readScripts } from "./check-agent-docs.ts";
import type { AgentDoc, DocContext } from "./check-agent-docs.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

const EXISTING = new Set([
  "src/",
  "scripts/",
  "docs/guide.md",
  ".omp/",
  ".omp/skills/",
  ".omp/skills/demo/",
  "scripts/tool.ts",
]);

const context: DocContext = {
  exists: (path) => EXISTING.has(path),
  scripts: { verify: "node scripts/tool.ts" },
};

test("valid skill frontmatter, links, paths and commands pass", () => {
  const files: AgentDoc[] = [
    {
      path: ".omp/skills/demo/SKILL.md",
      text: "---\nname: demo\ndescription: >\n  Demos.\n---\n\nUse [guide](../../../docs/guide.md) and `scripts/tool.ts`.\n\n```sh\nnpm run verify\nnode scripts/tool.ts\n```\n",
    },
  ];

  assert.deepEqual(checkAgentDocs(files, context), []);
});

test("a skill directory and frontmatter name must match", () => {
  const problems = checkAgentDocs(
    [{ path: ".omp/skills/demo/SKILL.md", text: "---\nname: other\ndescription: demo\n---\n" }],
    context,
  );

  assert.ok(problems.some((problem) => problem.includes('does not match directory "demo"')));
});

test("a backticked repository path that does not exist fails", () => {
  const problems = checkAgentDocs(
    [{ path: "AGENTS.md", text: "Use `.agents/skills/`.\n" }],
    context,
  );

  assert.ok(problems.some((problem) => problem.includes('path ".agents/skills/" does not exist')));
});

test("placeholder example links are ignored", () => {
  const problems = checkAgentDocs(
    [{ path: "AGENTS.md", text: "Example: [issue #1](url) and [doc](<path>).\n" }],
    context,
  );

  assert.deepEqual(problems, []);
});

test("a local markdown link that does not exist fails", () => {
  const problems = checkAgentDocs(
    [{ path: "AGENTS.md", text: "See [guide](docs/missing.md).\n" }],
    context,
  );

  assert.ok(problems.some((problem) => problem.includes('link target "docs/missing.md"')));
});

test("an unknown package script or node script fails", () => {
  const problems = checkAgentDocs(
    [{ path: "AGENTS.md", text: "Run `npm run absent` and `node scripts/absent.ts`.\n" }],
    context,
  );

  assert.ok(problems.some((problem) => problem.includes('package script "absent"')));
  assert.ok(problems.some((problem) => problem.includes('node script "scripts/absent.ts"')));
});

test("the repository agent docs pass the check", () => {
  const docs = agentDocPaths().map((path) => ({
    path,
    text: readFileSync(join(ROOT, path), "utf8"),
  }));

  assert.deepEqual(
    checkAgentDocs(docs, {
      exists: (path) => EXISTING.has(path) || existsSync(join(ROOT, path)),
      scripts: readScripts(ROOT),
    }),
    [],
  );
});
