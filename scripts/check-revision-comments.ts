#!/usr/bin/env node
// Fails when a full-line comment cites a role page revision that is not the
// pin in docs/rules-matrix.md. The matrix is the only place that pins a
// revision; a comment repeats it, so a moved pin must refresh the citation.
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export interface CommentCitation {
  file: string;
  line: number;
  name: string;
  revid: string;
  pin: string;
}

const COMMENT = /^\s*(\/\/|\*|\/\*)/;
const ROLE_ROW = /^\| `([a-z]+)` \[r(\d+)\]\([^)]*oldid=\2\)/;
const escape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Every full-line comment citation whose revision differs from the matrix pin. */
export function staleCitations(
  files: readonly { path: string; text: string }[],
  pins: ReadonlyMap<string, string>,
  names: ReadonlyMap<string, string>,
): CommentCitation[] {
  const patterns = [...names.entries()].map(([name, id]) => ({
    name,
    id,
    re: new RegExp(`\\b${escape(name)} r(\\d{3,5})\\b`, "g"),
  }));

  const stale: CommentCitation[] = [];

  for (const file of files) {
    file.text.split("\n").forEach((line, index) => {
      if (!COMMENT.test(line)) return;

      for (const { name, id, re } of patterns) {
        re.lastIndex = 0;

        for (const match of line.matchAll(re)) {
          const pin = pins.get(id);

          if (pin !== undefined && match[1] !== pin)
            stale.push({
              file: file.path,
              line: index + 1,
              name,
              revid: match[1]!,
              pin,
            });
        }
      }
    });
  }

  return stale;
}

/** Role ids pinned by the role rows of the matrix. */
export function rolePins(matrix: string): Map<string, string> {
  const pins = new Map<string, string>();

  for (const line of matrix.split("\n")) {
    const match = ROLE_ROW.exec(line);

    if (match) pins.set(match[1]!, match[2]!);
  }

  return pins;
}

function walk(dir: string): string[] {
  const out: string[] = [];

  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);

    if (entry.isDirectory()) out.push(...walk(path));
    else if (path.endsWith(".ts")) out.push(path);
  }

  return out;
}

function main(): void {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
  const pins = rolePins(readFileSync(join(root, "docs", "rules-matrix.md"), "utf8"));

  // SAFETY: docs/official/roles.json is generated with id and name strings for every role.
  const roles = JSON.parse(readFileSync(join(root, "docs", "official", "roles.json"), "utf8")) as {
    id: string;
    name: string;
  }[];

  const names = new Map(roles.map((role) => [role.name, role.id] as const));

  const files = [...walk(join(root, "src")), ...walk(join(root, "scripts"))].map((path) => ({
    path: relative(root, path),
    text: readFileSync(path, "utf8"),
  }));

  const stale = staleCitations(files, pins, names);

  if (stale.length) {
    for (const entry of stale)
      console.error(`${entry.file}:${entry.line} ${entry.name} r${entry.revid} is r${entry.pin}`);
    console.error(`Revision comment check failed: ${stale.length} stale citation(s).`);
    process.exitCode = 1;

    return;
  }

  console.log(`Revision comment check passed: ${pins.size} pinned role(s).`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
