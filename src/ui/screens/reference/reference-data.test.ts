// The reference page reads generated English data and reviewed translations.
// Each translated rule carries the English source hash it was translated from,
// so a matrix edit to prose, examples, when or status fails until the locale
// catches up; counts and rule order must stay identical.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

import { AL_VS_AL_ROLES } from "../../../core/model/scripts.ts";
import { isExternalRecord, isString } from "../../../core/model/external.ts";
import { ruleSourceHash } from "../../../../scripts/build-reference.ts";
import { referenceFile } from "./data.ts";

interface AzGlobals {
  PG?: { roles?: Array<{ id: string; name: string }> };
}

interface Rule {
  id: string;
  status: string;
  when: string;
  behavior: string;
  decision: string;
  examples: string[];
  sourceHash?: string;
}

interface Entry {
  name: string;
  ability: string;
  oldid: number;
  url: string;
  rules: Rule[];
  interactions: Array<{ roleId: string; name: string; reason: string }>;
}

const load = (file: string): Record<string, Entry> =>
  JSON.parse(
    readFileSync(new URL(`../../../../public/assets/data/${file}`, import.meta.url), "utf8"),
  ).roles;

test("the Russian reference mirrors the English structure and keeps its examples", () => {
  const en = load("reference.json");
  const ru = load("reference.ru.json");
  assert.deepEqual(Object.keys(ru).sort(), Object.keys(en).sort());

  for (const [id, source] of Object.entries(en)) {
    const translated = ru[id]!;
    assert.equal(translated.oldid, source.oldid, `${id} pinned revision`);
    assert.equal(translated.url, source.url, `${id} pinned source URL`);
    assert.deepEqual(
      translated.rules.map((rule) => rule.id),
      source.rules.map((rule) => rule.id),
      id,
    );

    for (const [index, rule] of source.rules.entries()) {
      const copy = translated.rules[index]!;
      assert.equal(copy.status, rule.status, `${id} ${rule.id} status`);
      assert.equal(copy.sourceHash, ruleSourceHash(rule), `${id} ${rule.id} sourceHash`);
      assert.equal(copy.examples.length, rule.examples.length, `${id} ${rule.id} examples`);

      for (const [at, example] of rule.examples.entries()) {
        assert.notEqual(copy.examples[at], example, `${id} ${rule.id} example ${at}`);
        assert.match(copy.examples[at]!, /[А-Яа-яЁё]/, `${id} ${rule.id} example ${at} is Russian`);
      }

      assert.notEqual(copy.when, rule.when, `${id} ${rule.id} when is translated`);
      assert.notEqual(copy.behavior, rule.behavior, `${id} ${rule.id} behavior is translated`);
      assert.notEqual(copy.decision, rule.decision, `${id} ${rule.id} decision is translated`);

      for (const field of ["when", "behavior", "decision"] as const)
        assert.match(copy[field], /[А-Яа-яЁё]/, `${id} ${rule.id} ${field} is Russian`);
      assert.ok(copy.behavior.length > 10, `${id} ${rule.id} behavior`);
      assert.ok(copy.decision.length > 3, `${id} ${rule.id} decision`);
      assert.ok(copy.when.length > 0, `${id} ${rule.id} when`);
    }

    assert.deepEqual(
      translated.interactions.map((entry) => entry.roleId),
      source.interactions.map((entry) => entry.roleId),
      `${id} interactions`,
    );

    for (const interaction of source.interactions)
      assert.ok(Object.hasOwn(en, interaction.roleId), `${id} link ${interaction.roleId}`);
  }
});

test("the Azerbaijani reference mirrors the English structure and translates its prose", () => {
  const en = load("reference.json");
  const az = load("reference.az.json");
  assert.deepEqual(Object.keys(az).sort(), Object.keys(en).sort());

  for (const [id, source] of Object.entries(en)) {
    const translated = az[id]!;
    assert.equal(translated.oldid, source.oldid, `${id} pinned revision`);
    assert.equal(translated.url, source.url, `${id} pinned source URL`);
    assert.notEqual(translated.name, "role.sweetheart", `${id} name`);
    assert.deepEqual(
      translated.rules.map((rule) => rule.id),
      source.rules.map((rule) => rule.id),
      id,
    );

    for (const [index, rule] of source.rules.entries()) {
      const copy = translated.rules[index]!;
      assert.equal(copy.status, rule.status, `${id} ${rule.id} status`);
      assert.equal(copy.sourceHash, ruleSourceHash(rule), `${id} ${rule.id} sourceHash`);
      assert.notEqual(copy.when, rule.when, `${id} ${rule.id} when is translated`);
      assert.notEqual(copy.behavior, rule.behavior, `${id} ${rule.id} behavior is translated`);
      assert.notEqual(copy.decision, rule.decision, `${id} ${rule.id} decision is translated`);
      assert.equal(
        copy.examples.length,
        rule.examples.length,
        `${id} ${rule.id} keeps its examples`,
      );

      for (const [at, example] of rule.examples.entries())
        assert.notEqual(copy.examples[at], example, `${id} ${rule.id} example ${at} is translated`);
      assert.ok(copy.behavior.length > 10, `${id} ${rule.id} behavior`);
      assert.ok(copy.decision.length > 3, `${id} ${rule.id} decision`);
      assert.ok(copy.when.length > 0, `${id} ${rule.id} when`);
    }

    assert.deepEqual(
      translated.interactions.map((entry) => entry.roleId),
      source.interactions.map((entry) => entry.roleId),
      `${id} interactions`,
    );

    for (const [index, interaction] of source.interactions.entries()) {
      assert.notEqual(
        translated.interactions[index]!.reason,
        interaction.reason,
        `${id} interaction ${interaction.roleId} is translated`,
      );
    }
  }
});

test("the Azerbaijani reference uses localized catalog role names", () => {
  const context: AzGlobals = {};
  vm.createContext(context);
  vm.runInContext(
    readFileSync(new URL("../../../../public/assets/data/az_AZ.js", import.meta.url), "utf8"),
    context,
  );
  const azNames = new Map((context.PG?.roles ?? []).map((role) => [role.id, role.name]));
  const en = load("reference.json");
  const az = load("reference.az.json");

  const differing = Object.entries(en)
    .filter(([id, entry]) => {
      const name = azNames.get(id);

      return name && name !== entry.name;
    })
    .map(([, entry]) => entry.name);

  assert.ok(differing.length > 60, "most role names differ between English and Azerbaijani");
  const offenders: string[] = [];

  const strings = (
    value: ExternalValue | Record<string, Entry>,
    path = "",
  ): Array<[string, string]> => {
    if (isString(value)) return path.endsWith(".url") ? [] : [[path, value]];

    if (Array.isArray(value))
      return value.flatMap((item, index) => strings(item, `${path}.${index}`));

    if (isExternalRecord(value))
      return Object.entries(value).flatMap(([key, item]) => strings(item, `${path}.${key}`));

    return [];
  };

  const corpus = strings(az);

  for (const [path, text] of corpus) {
    for (const name of differing) {
      const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

      if (new RegExp(`(?<![A-Za-zəıöüçşğ])${escaped}[A-Za-zəıöüçşğ'’]*`).test(text))
        offenders.push(`${path}: ${name}`);
    }
  }

  assert.deepEqual(
    offenders.slice(0, 20),
    [],
    "untranslated English role names in reference.az.json",
  );
});

test("the reference picks the dataset for each locale", () => {
  assert.equal(referenceFile("ru"), "reference.ru.json");
  assert.equal(referenceFile("az"), "reference.az.json");
  assert.equal(referenceFile("en"), "reference.json");
  assert.equal(referenceFile("other"), "reference.json");
});

test("the bundled Al vs Al roster is readable in both reference datasets", () => {
  const en = load("reference.json");
  const ru = load("reference.ru.json");
  const az = load("reference.az.json");
  assert.deepEqual(
    AL_VS_AL_ROLES.filter(
      (id) => !Object.hasOwn(en, id) || !Object.hasOwn(ru, id) || !Object.hasOwn(az, id),
    ),
    [],
    "every script character has a reference entry",
  );

  const carousel = AL_VS_AL_ROLES.filter((id) =>
    en[id]!.rules.some((rule) => rule.id.startsWith("CAR-")),
  );

  assert.equal(carousel.length, 10, "the script adds its ten carousel characters");

  for (const id of carousel) {
    const entry = en[id]!;
    assert.ok(entry.ability.length > 10, `${id} ability`);
    assert.equal(
      entry.url,
      `https://wiki.bloodontheclocktower.com/index.php?title=${entry.name.replace(/ /g, "_")}&oldid=${entry.oldid}`,
    );
    assert.ok(
      entry.rules.every((rule) => rule.id.startsWith("CAR-")),
      `${id} keeps its carousel rule ids`,
    );
    assert.match(ru[id]!.rules[0]!.behavior, /[А-Яа-яЁё]/, `${id} behavior is translated`);
    assert.notEqual(az[id]!.rules[0]!.behavior, entry.rules[0]!.behavior, `${id} AZ behavior`);
  }
});

test("the reference shows only user-facing rule text, not internal rule ids", () => {
  const en = load("reference.json");
  const total = Object.values(en).reduce((count, entry) => count + entry.rules.length, 0);
  assert.equal(total, 153);

  for (const file of ["reference.ru.json", "reference.az.json"]) {
    for (const [id, entry] of Object.entries(load(file))) {
      for (const rule of entry.rules) {
        const text = [rule.when, rule.behavior, rule.decision, ...rule.examples].join(" ");
        assert.doesNotMatch(text, /\b(?:SYS|INFO)-/, `${file} ${id} ${rule.id}`);
      }
    }
  }
});

test("concurrent reference requests share each attempt and a failed load can be retried", async (t) => {
  const { loadReference } = await import("./data.ts");
  const dataset = { roles: {} };
  const fetchMock = t.mock.method(globalThis, "fetch", async () => Response.json(dataset));
  fetchMock.mock.mockImplementationOnce(async () => new Response(null, { status: 503 }));
  const url = "/assets/data/test-reference.json";
  const first = loadReference(url);
  assert.equal(loadReference(url), first);
  await assert.rejects(first, /503/);
  const second = loadReference(url);
  assert.equal(loadReference(url), second);
  assert.deepEqual(await second, dataset);
  assert.deepEqual(await loadReference(url), dataset);
  assert.equal(fetchMock.mock.callCount(), 2);
});
