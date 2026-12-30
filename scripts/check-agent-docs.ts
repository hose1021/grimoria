#!/usr/bin/env node
// Checks that agent instruction files name files, links and commands that
// exist. It reads AGENTS.md, the pull request template and the in-repo skills.
// It does not judge prose.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isExternalRecord, isString } from "../src/core/model/external.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

export interface AgentDoc {
  path: string;
  text: string;
}

export interface DocContext {
  exists: (path: string) => boolean;
  scripts: Record<string, string>;
}

const PLACEHOLDER = /[<>*?{}|=$~]/;
const URL_PREFIX = /^(?:https?:|mailto:|#|\/)/;

function stripCodeFence(text: string): string {
  return text.replace(/```[\s\S]*?```/g, "");
}

function inlineTokens(text: string): string[] {
  return [...stripCodeFence(text).matchAll(/`([^`\n]+)`/g)].map((match) => match[1]!.trim());
}

export function parseFrontmatter(text: string): Record<string, string> | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);

  if (!match) return null;
  const fields: Record<string, string> = {};
  let current = "";

  for (const line of match[1]!.split(/\r?\n/)) {
    const field = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);

    if (field) {
      current = field[1]!;
      fields[current] = field[2]!.trim();
    } else if (current && line.trim()) {
      fields[current] = (fields[current] ?? "") + " " + line.trim();
    }
  }

  return fields;
}

function topLevelNames(context: DocContext): Set<string> {
  const names = new Set<string>();

  for (const probe of [
    "src/",
    "scripts/",
    "docs/",
    "rules/",
    "contracts/",
    "css/",
    "public/",
    "fixtures/",
    ".github/",
    ".omp/",
  ]) {
    if (context.exists(probe)) names.add(probe.slice(0, -1));
  }

  return names;
}

export function checkAgentDocs(docs: readonly AgentDoc[], context: DocContext): string[] {
  const problems: string[] = [];
  const roots = topLevelNames(context);

  for (const doc of docs) {
    const fail = (message: string): void => {
      problems.push(`${doc.path}: ${message}`);
    };

    if (/^\.omp\/skills\/[^/]+\/SKILL\.md$/.test(doc.path)) {
      const fields = parseFrontmatter(doc.text);
      const dir = doc.path.split("/")[2]!;

      if (!fields) fail("SKILL.md has no frontmatter");
      else {
        if (!fields.name) fail("SKILL.md frontmatter has no name");
        else if (fields.name !== dir)
          fail(`skill name "${fields.name}" does not match directory "${dir}"`);

        if (!fields.description) fail("SKILL.md frontmatter has no description");
      }
    }

    for (const match of doc.text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      const target = match[1]!;

      if (
        URL_PREFIX.test(target) ||
        /^(?:url|link|path|file|href|example|\.\.\.)$/i.test(target) ||
        /[<>{}$~*]/.test(target)
      )
        continue;
      const local = target.split("#")[0]!;

      if (!local) continue;

      const resolved = relative(resolve(ROOT), resolve(dirname(join(ROOT, doc.path)), local))
        .split(sep)
        .join("/");

      if (!context.exists(resolved)) fail(`link target "${target}" does not exist`);
    }

    for (const token of inlineTokens(doc.text)) {
      if (/\s/.test(token) || PLACEHOLDER.test(token) || URL_PREFIX.test(token)) continue;

      if (!token.includes("/")) continue;
      const first = token.split("/")[0]!;

      if (!roots.has(first) && !first.startsWith(".")) continue;
      const target = token.replace(/[),.;:]+$/, "").replace(/\/+$/, "");

      if (!target) continue;

      if (!context.exists(target)) fail(`path "${token}" does not exist`);
    }

    for (const match of doc.text.matchAll(/\bnpm run ([\w:.-]+)/g)) {
      const name = match[1]!;

      if (!(name in context.scripts)) fail(`package script "${name}" does not exist`);
    }

    for (const match of doc.text.matchAll(/\bnode ((?:\.{0,2}\/)?[\w./-]+\.(?:ts|mjs|js))/g)) {
      const target = match[1]!.replace(/^\.\//, "");

      if (target.startsWith("node_modules/")) continue;

      if (!context.exists(target)) fail(`node script "${match[1]}" does not exist`);
    }
  }

  return problems;
}

function filesUnder(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`;

    if (entry.isDirectory()) filesUnder(path, out);
    else if (entry.name.endsWith(".md")) out.push(path);
  }

  return out;
}

export function agentDocPaths(): string[] {
  return ["AGENTS.md", ".github/pull_request_template.md", ...filesUnder(".omp/skills").sort()];
}

export function readScripts(root: string): Record<string, string> {
  const manifest = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

  if (!isExternalRecord(manifest) || !isExternalRecord(manifest.scripts)) return {};
  const scripts = manifest.scripts;

  return Object.fromEntries(
    Object.entries(scripts).filter((entry): entry is [string, string] => isString(entry[1])),
  );
}

function repositoryContext(): DocContext {
  return {
    exists: (path) => existsSync(join(ROOT, path)),
    scripts: readScripts(ROOT),
  };
}

function main(): void {
  const docs = agentDocPaths().map((path) => ({
    path,
    text: readFileSync(join(ROOT, path), "utf8"),
  }));

  const problems = checkAgentDocs(docs, repositoryContext());

  if (problems.length) {
    console.error(`Agent doc check failed with ${problems.length} problem(s):`);

    for (const problem of problems) console.error("  - " + problem);
    process.exitCode = 1;

    return;
  }

  console.log(`Agent doc check passed: ${docs.length} files.`);
}

const isCli = process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1]);

if (isCli) main();
