import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import {
  actionReferences,
  productionUiActionReferences,
} from "../../scripts/verification/action-evidence.ts";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const PARTITURA = join(ROOT, "src", "ui", "partitura");

function partituraActionSources(): Array<{ file: string; source: string }> {
  const files: Array<{ file: string; source: string }> = [];

  const visit = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);

      if (entry.isDirectory()) {
        visit(path);
        continue;
      }

      const rel = relative(ROOT, path).replaceAll("\\", "/");

      if (!/\.(ts|tsx)$/.test(entry.name) || /\.test(?:-d)?\.(ts|tsx)$/.test(entry.name)) continue;
      files.push({ file: rel, source: readFileSync(path, "utf8") });
    }
  };

  visit(PARTITURA);

  return files;
}

// SAFETY: the checked-in command-scope audit is generated with these array fields.
const scope = JSON.parse(
  readFileSync(join(ROOT, "docs", "audits", "verification-gates", "command-scope.json"), "utf8"),
) as {
  ui: string[];
  product: string[];
  internal: string[];
  missing: Record<string, string>;
};

function commandTypes(): string[] {
  const text = readFileSync(join(ROOT, "src", "core", "commands", "contracts.ts"), "utf8");
  const block = /export const COMMAND_TYPES = \[([\s\S]*?)\] as const;/.exec(text);
  assert.ok(block);

  return [...block[1].matchAll(/"([A-Za-z]+)"/g)].map((match) => match[1]);
}

test("every command has exactly one reachability classification", () => {
  const categories = new Map<string, string>();

  for (const [category, list] of [
    ["ui", scope.ui],
    ["product", scope.product],
    ["internal", scope.internal],
  ] as const) {
    for (const command of list) {
      assert.equal(categories.has(command), false, command + " is classified twice");
      categories.set(command, category);
    }
  }

  for (const command of Object.keys(scope.missing)) {
    assert.equal(categories.has(command), false, command + " is also classified");
    categories.set(command, "missing");
  }

  for (const command of commandTypes()) {
    assert.ok(categories.has(command), "unclassified command " + command);
  }
});

test("every UI-classified command has a dispatch site", () => {
  const sites = productionUiActionReferences(ROOT);

  for (const command of scope.ui) {
    assert.ok(
      (sites.get(command) ?? 0) > 0,
      "no executable production dispatch site for " + command,
    );
  }
});

test("a missing action is explicit, linked to an issue and never silent", () => {
  for (const [command, issue] of Object.entries(scope.missing)) {
    assert.match(issue, /^#\d+/);
    assert.ok(command.length > 0);
  }
});

test("the Partitura table adapter has a dispatch site for every UI command", () => {
  const sites = new Map<string, number>();

  for (const { file, source } of partituraActionSources()) {
    for (const [command, count] of actionReferences(source, file))
      sites.set(command, (sites.get(command) ?? 0) + count);
  }

  for (const command of scope.ui) {
    assert.ok(
      (sites.get(command) ?? 0) > 0,
      "no Partitura table adapter dispatch site for " + command,
    );
  }
});

test("Partitura dispatches no internal or vote-ledger command directly", () => {
  const excluded = [...scope.internal, ...scope.product];

  for (const { file, source } of partituraActionSources()) {
    const sites = actionReferences(source, file);

    for (const command of excluded) {
      assert.equal(sites.get(command) ?? 0, 0, file + " directly dispatches " + command);
    }
  }
});
