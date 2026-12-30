// verify-gate: run by npm run verify
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import { buildReference, syncTranslated, type RoleReference } from "./build-reference.ts";
import { AL_VS_AL_ROLES } from "../src/core/model/scripts.ts";

// SAFETY: reference.json is the committed build output with the generatedFrom and roles shape asserted below.
const COMMITTED = JSON.parse(
  readFileSync(new URL("../public/assets/data/reference.json", import.meta.url), "utf8"),
) as { generatedFrom: string; roles: Record<string, RoleReference> };

// Example and behavior prose is reviewed per translation and carries the hash
// of the English rule it was translated from, so a prose, example, when or
// status change fails until the locale catches up.
test("the shipped reference dataset keeps the machine contract of a fresh build", () => {
  assert.equal(COMMITTED.generatedFrom, "docs/rules-matrix.md");
  const built = buildReference();
  assert.deepEqual(Object.keys(COMMITTED.roles).sort(), Object.keys(built).sort());

  for (const [id, entry] of Object.entries(built)) {
    const shipped = COMMITTED.roles[id]!;
    assert.deepEqual(
      {
        name: shipped.name,
        ability: shipped.ability,
        oldid: shipped.oldid,
        url: shipped.url,
        rules: shipped.rules.map((rule) => [rule.id, rule.status]),
        interactions: shipped.interactions,
      },
      {
        name: entry.name,
        ability: entry.ability,
        oldid: entry.oldid,
        url: entry.url,
        rules: entry.rules.map((rule) => [rule.id, rule.status]),
        interactions: entry.interactions,
      },
      id,
    );
  }
});

test("the bundled Al vs Al script joins the reference without touching a core entry", () => {
  const built = buildReference();

  const carousel = AL_VS_AL_ROLES.filter((id) =>
    built[id]?.rules.some((rule) => rule.id.startsWith("CAR-")),
  );

  assert.equal(carousel.length, 10, "the script adds its ten carousel characters");
  assert.ok(
    built.plaguedoctor!.interactions.some((entry) => entry.roleId === "baron"),
    "a carousel character keeps its official interactions",
  );
  assert.equal(
    built.baron!.interactions.some((entry) => entry.roleId === "plaguedoctor"),
    false,
    "a carousel jinx does not reach a core character",
  );
});

test("a translated rule whose English source changed is rejected", () => {
  const root = mkdtempSync(join(tmpdir(), "pg-reference-"));

  try {
    const built = buildReference();

    // SAFETY: reference.ru.json is the generated translation produced by syncTranslated.
    const translated = JSON.parse(
      readFileSync(new URL("../public/assets/data/reference.ru.json", import.meta.url), "utf8"),
    ) as { generatedFrom: string; roles: Record<string, RoleReference> };

    const [id, entry] = Object.entries(translated.roles)[0]!;
    const first = entry.rules[0]!;
    first.sourceHash = "stale-hash";
    const path = join(root, "reference.ru.json");
    writeFileSync(path, JSON.stringify(translated));
    assert.throws(
      () => syncTranslated(path, "Russian", built),
      new RegExp(`Stale Russian reference translation: ${id} ${first.id}`),
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a rule row added to the matrix regenerates into the runtime dataset", () => {
  const root = mkdtempSync(join(tmpdir(), "pg-reference-"));

  try {
    const matrix = readFileSync(new URL("../docs/rules-matrix.md", import.meta.url), "utf8");
    const row = /^\| `chef`.*$/m.exec(matrix)?.[0];
    assert.ok(row, "the matrix holds a Chef row to copy");
    const path = join(root, "matrix.md");
    writeFileSync(path, matrix + row.replace("TB-CHEF-01", "TB-CHEF-99") + "\n");
    const built = buildReference({ matrix: path });
    assert.ok(
      built.chef!.rules.some((rule) => rule.id === "TB-CHEF-99"),
      "the added row reaches the dataset",
    );
    assert.equal(built.chef!.rules.filter((rule) => rule.id === "TB-CHEF-01").length, 1);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
