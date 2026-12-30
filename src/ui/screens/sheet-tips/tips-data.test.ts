import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { CAROUSEL_ROLE_IDS } from "../../../core/model/role-ids.ts";
import { isExternalRecord, isString } from "../../../core/model/external.ts";
import { AL_VS_AL_ROLES } from "../../../core/model/scripts.ts";
import { tipsFile } from "./data.ts";

interface AzGlobals {
  PG?: { roles?: Array<{ id: string; name: string }> };
}

interface TipItem {
  text: string;
  subs?: string[];
}

interface RoleTips {
  main: string;
  play: TipItem[];
  bluff: TipItem[];
}

const load = (file: string): Record<string, RoleTips> =>
  JSON.parse(
    readFileSync(new URL(`../../../../public/assets/data/${file}`, import.meta.url), "utf8"),
  ).roles;

// The sheet opens one role's advice; the page keys on the same shape the
// generator writes, so a missing role or a dropped nested bullet must fail.
test("the Russian tips mirror every role, tip and nested bullet of the English set", () => {
  const en = load("tips.json");
  const ru = load("tips.ru.json");
  assert.deepEqual(Object.keys(ru).sort(), Object.keys(en).sort());

  for (const [id, source] of Object.entries(en)) {
    const copy = ru[id]!;
    assert.ok(source.main.length > 10, `${id} main`);
    assert.ok(copy.main.length > 10, `${id} translated main`);
    assert.equal(copy.play.length, source.play.length, `${id} play`);
    assert.equal(copy.bluff.length, source.bluff.length, `${id} bluff`);

    for (const kind of ["play", "bluff"] as const)
      for (const [at, item] of source[kind].entries())
        assert.equal(
          copy[kind][at]!.subs?.length ?? 0,
          item.subs?.length ?? 0,
          `${id} ${kind}[${at}] nested bullets`,
        );
  }
});

test("the Azerbaijani tips mirror every role, tip and nested bullet of the English set", () => {
  const en = load("tips.json");
  const az = load("tips.az.json");
  assert.deepEqual(Object.keys(az).sort(), Object.keys(en).sort());

  for (const [id, source] of Object.entries(en)) {
    const copy = az[id]!;
    assert.ok(source.main.length > 10, `${id} main`);
    assert.ok(copy.main.length > 10, `${id} translated main`);
    assert.notEqual(copy.main, source.main, `${id} main is translated`);
    assert.equal(copy.play.length, source.play.length, `${id} play`);
    assert.equal(copy.bluff.length, source.bluff.length, `${id} bluff`);

    for (const kind of ["play", "bluff"] as const)
      for (const [at, item] of source[kind].entries()) {
        assert.notEqual(copy[kind][at]!.text, item.text, `${id} ${kind}[${at}] is translated`);
        assert.equal(
          copy[kind][at]!.subs?.length ?? 0,
          item.subs?.length ?? 0,
          `${id} ${kind}[${at}] nested bullets`,
        );

        for (const [sub, text] of (item.subs ?? []).entries())
          assert.notEqual(copy[kind][at]!.subs?.[sub], text, `${id} ${kind}[${at}] sub ${sub}`);
      }
  }
});

test("the tips file picks the dataset for each locale", () => {
  assert.equal(tipsFile("ru"), "tips.ru.json");
  assert.equal(tipsFile("az"), "tips.az.json");
  assert.equal(tipsFile("en"), "tips.json");
  assert.equal(tipsFile("other"), "tips.json");
});

test("the lead tip is not repeated among the other tips", () => {
  for (const file of ["tips.json", "tips.ru.json", "tips.az.json"]) {
    for (const [id, entry] of Object.entries(load(file)))
      assert.ok(!entry.play.some((item) => item.text === entry.main), `${file} ${id}`);
  }
});

test("the advice covers all 92 supported characters", () => {
  const en = load("tips.json");
  assert.equal(Object.keys(en).length, 92, "72 standard characters and the 20 carousel ones");

  for (const [id, entry] of Object.entries(en))
    assert.ok(entry.play.length + entry.bluff.length > 0, id);
});

test("the Azerbaijani tips use localized catalog role names", () => {
  const context: AzGlobals = {};
  vm.createContext(context);
  vm.runInContext(
    readFileSync(new URL("../../../../public/assets/data/az_AZ.js", import.meta.url), "utf8"),
    context,
  );
  const azNames = new Map((context.PG?.roles ?? []).map((role) => [role.id, role.name]));
  const en = load("tips.json");
  const az = load("tips.az.json");

  // SAFETY: The committed docs/tips/az.json fixture is a role-keyed JSON object.
  const docs = JSON.parse(
    readFileSync(new URL("../../../../docs/tips/az.json", import.meta.url), "utf8"),
  ) as ExternalRecord;

  // SAFETY: The committed reference.json fixture carries a roles record keyed by role id.
  const enRef = JSON.parse(
    readFileSync(new URL("../../../../public/assets/data/reference.json", import.meta.url), "utf8"),
  ).roles as Record<string, { name: string }>;

  const differing = Object.entries(enRef)
    .filter(([id, entry]) => {
      const name = azNames.get(id);

      return name && name !== entry.name;
    })
    .map(([, entry]) => entry.name);

  assert.ok(differing.length > 60, "most role names differ between English and Azerbaijani");

  const strings = (
    value: ExternalValue | Record<string, RoleTips>,
    path = "",
  ): Array<[string, string]> => {
    if (isString(value)) return [[path, value]];

    if (Array.isArray(value))
      return value.flatMap((item, index) => strings(item, `${path}.${index}`));

    if (isExternalRecord(value))
      return Object.entries(value).flatMap(([key, item]) => strings(item, `${path}.${key}`));

    return [];
  };

  const offenders: string[] = [];
  const residual: string[] = [];
  const englishTerms = ["Evil", "The", "to the"];

  for (const [file, value] of [
    ["tips.az.json", az],
    ["docs/tips/az.json", docs],
  ] as const) {
    for (const [path, text] of strings(value)) {
      for (const name of differing) {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

        if (new RegExp(`(?<![A-Za-zəıöüçşğ])${escaped}[A-Za-zəıöüçşğ'’]*`).test(text))
          offenders.push(`${file} ${path}: ${name}`);
      }

      for (const term of englishTerms)
        if (new RegExp(`\\b${term}\\b`).test(text)) residual.push(`${file} ${path}: ${term}`);
    }
  }

  assert.deepEqual(
    offenders.slice(0, 20),
    [],
    "untranslated English role names in the Azerbaijani tips",
  );
  assert.deepEqual(residual.slice(0, 20), [], "untranslated English terms in the Azerbaijani tips");
  assert.equal(Object.keys(az).length, Object.keys(en).length);
});

// The Al vs Al sheet opens the same dialog for its carousel rows, so every
// advice the scenario can open must ship in all three languages.
test("every AL VS AL role carries advice in both languages", () => {
  for (const file of ["tips.json", "tips.ru.json", "tips.az.json"]) {
    const roles = load(file);

    for (const id of AL_VS_AL_ROLES) {
      const entry = roles[id];
      assert.ok(entry, `${file} ${id}`);
      assert.ok(entry.main.length > 10, `${file} ${id} main`);
      assert.ok(entry.play.length + entry.bluff.length > 0, `${file} ${id} entries`);
    }
  }
});

test("each carousel character ships the wiki advice for its page", () => {
  const roles = load("tips.json");

  for (const id of CAROUSEL_ROLE_IDS) {
    const entry = roles[id];
    assert.ok(entry, id);
    assert.ok(entry.main.length > 10, `${id} main`);
    assert.ok(entry.play.length > 0, `${id} play`);
  }
});
