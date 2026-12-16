import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CAROUSEL_ROLE_IDS } from "../../../core/model/role-ids.ts";
import { AL_VS_AL_ROLES } from "../../../core/model/scripts.ts";
import { tipsFile } from "./data.ts";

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

test("the advice covers all 82 supported characters", () => {
  const en = load("tips.json");
  assert.equal(Object.keys(en).length, 82, "72 standard characters and the 10 carousel ones");
  for (const [id, entry] of Object.entries(en))
    assert.ok(entry.play.length + entry.bluff.length > 0, id);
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
