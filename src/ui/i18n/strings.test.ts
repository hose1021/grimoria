import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { importReason, missingTranslations, translationProblems, setUiLang, t } from "./strings.ts";
import ru from "./locales/ru.ts";
import en from "./locales/en.ts";
import az from "./locales/az.ts";
import { PLACARDS } from "../../core/model/reveal.ts";
import { parseScript } from "../../core/model/scripts.ts";
import { roleSupport } from "../../core/model/support.ts";
import { roleTeam } from "../../core/model/rules.ts";
import type { Role } from "../../core/model/types.ts";

const CATALOGS: Record<"az" | "en" | "ru", Record<string, string>> = { az, en, ru };

test("every reveal placard resolves in all three catalogs", () => {
  const missing = PLACARDS.flatMap((id) =>
    Object.entries(CATALOGS)
      .filter(([, dict]) => !dict["reveal.placard." + id])
      .map(([code]) => code + ":" + id),
  );

  assert.deepEqual([], missing);
});

test("translated messages copy player names literally and only expand placeholders from the template", () => {
  setUiLang("en");
  assert.equal(
    t("infoPairResult", { role: "{pair}", pair: "$& and $$" }),
    "One of these players is {pair}: $& and $$.",
  );
  assert.equal(t("infoPairResult", { role: "Chef" }), "One of these players is Chef: {pair}.");
});

test("English, Russian and Azerbaijani have matching translation keys and parameters (SYS-I18N-01)", () => {
  assert.deepEqual(translationProblems(), []);
  assert.deepEqual(missingTranslations(), { en: [], ru: [], az: [] });

  for (const lang of ["en", "ru", "az"]) {
    setUiLang(lang);
    assert.match(t("voteMinimum", { count: 3, living: 6 }), /3/);
    assert.doesNotMatch(t("voteMinimum", { count: 3, living: 6 }), /\{/);
  }
});

test("import diagnostics keep entry IDs and unknown engine details literal (#891)", () => {
  setUiLang("en");
  assert.equal(
    importReason("Запись журнала «{reason}» не воспроизводится: unseen failure $&", t),
    "Cannot replay journal entry “{reason}”: unseen failure $&",
  );
  assert.equal(
    importReason("Файл не является JSON: bad token", t),
    "The file is not valid JSON: bad token",
  );
  assert.equal(
    importReason("Файл не содержит состояния игры.", t),
    "The file contains no game state.",
  );
  assert.equal(importReason("unexpected detail", t), "unexpected detail");
  setUiLang("ru");
  assert.equal(importReason("Unsupported schema version.", t), ru.importVersion);
  assert.equal(importReason("Invalid nomination record.", t), ru.importNomination);
  assert.equal(
    importReason("The journal does not reproduce the saved state.", t),
    ru.importMismatch,
  );
});

// `missingTranslations` and `translationProblems` compare against the English
// keys, so a key added to ru and az but forgotten in en would pass unnoticed.
test("every catalog holds exactly the same keys", () => {
  const keys = Object.keys(ru).sort();
  assert.deepEqual(Object.keys(en).sort(), keys, "en differs from ru");
  assert.deepEqual(Object.keys(az).sort(), keys, "az differs from ru");
});

const ENGINE_DIR = fileURLToPath(new URL("../../core/engine/", import.meta.url));

// Every `error.<code>` and `note.<name>` the engine emits must resolve in all
// three catalogs, or the console falls back to the Russian engine message.
test("every engine note and error code resolves in all three catalogs", () => {
  const files = readdirSync(ENGINE_DIR)
    .filter((name) => name.endsWith(".ts") && !name.endsWith(".test.ts"))
    .map((name) => join(ENGINE_DIR, name));

  const referenced = new Set<string>();

  for (const file of files) {
    const source = readFileSync(file, "utf8");

    for (const match of source.matchAll(/"(note\.[\w.-]+|error\.[\w.-]+)"/g)) {
      referenced.add(match[1]);
    }
  }

  assert.ok(referenced.size > 50, "the engine sources reference catalogued keys");

  const missing = [...referenced].sort().flatMap((key) =>
    Object.entries(CATALOGS)
      .filter(([, dict]) => !dict[key])
      .map(([code]) => code + ":" + key),
  );

  assert.deepEqual(missing, []);
});

const CORE_DIR = fileURLToPath(new URL("../../core/", import.meta.url));

function coreSourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);

    if (entry.isDirectory()) return coreSourceFiles(path);

    return path.endsWith(".ts") && !path.endsWith(".test.ts") ? [path] : [];
  });
}

// Import and replay refusals reach the host, so their codes must render in the
// UI language instead of only the Russian engine message.
test("every core import and replay refusal code resolves in all three catalogs", () => {
  const referenced = new Set<string>();

  for (const file of coreSourceFiles(CORE_DIR)) {
    const source = readFileSync(file, "utf8");

    for (const match of source.matchAll(
      /"(CYCLIC_[A-Z_]+|journal-[a-z-]+|invariant-violation)"/g,
    )) {
      referenced.add(match[1]);
    }
  }

  assert.ok(referenced.size >= 5, "the core sources reference catalogued refusal codes");

  const missing = [...referenced].sort().flatMap((key) =>
    Object.entries(CATALOGS)
      .filter(([, dict]) => !dict[key])
      .map(([code]) => code + ":" + key),
  );

  assert.deepEqual(missing, []);
});

// A computed hint carries its catalog key as a `textKey` literal; the engine's
// stored Russian sentence is only the fallback, so a missing entry would leave
// the English and Azerbaijani console untranslated.
test("every engine hint key resolves in all three catalogs", () => {
  const referenced = new Set<string>();

  for (const file of coreSourceFiles(CORE_DIR)) {
    const source = readFileSync(file, "utf8");

    for (const match of source.matchAll(/"(note\.(?:sv|bmr)\.[\w.]+)"/g)) {
      referenced.add(match[1]);
    }
  }

  assert.ok(referenced.size > 20, "the engine hints reference catalogued keys");

  const missing = [...referenced].sort().flatMap((key) =>
    Object.entries(CATALOGS)
      .filter(([, dict]) => !dict[key])
      .map(([code]) => code + ":" + key),
  );

  assert.deepEqual(missing, []);

  for (const [, dict] of Object.entries(CATALOGS)) {
    assert.ok(dict["note.sv.falseSuffix"], "the shared false-information suffix is translated");
  }
});

// The storyteller step contract (issue #45) adds screens and consequences, so
// every one of its keys must reach all three catalogs with the same placeholders.
const STEP_KEYS = [
  "ui.stepWakes",
  "ui.stepAllowed",
  "ui.activeEffects",
  "ui.noActiveEffects",
  "ui.chosenTargets",
  "ui.consequences",
  "ui.previewEmpty",
  "ui.blockedTitle",
  "ui.blockSecrets",
  "ui.blockTargets",
  "ui.blockGiven",
  "ui.blockRedirect",
  "ui.consequence.target",
  "ui.consequence.applied",
  "ui.consequence.death",
  "ui.consequence.scheduled",
  "ui.consequence.prevented",
  "ui.consequence.revived",
  "ui.rejectedTitle",
  "ui.dismiss",
  "ui.resetStep",
  "ui.effect.poison",
  "ui.effect.protected",
  "ui.effect.drunk",
  "ui.effect.butler",
  "ui.effect.devilsadvocate",
  "ui.effect.pukka-death",
];

test("storyteller step guidance is semantically translated in ru, en and az", () => {
  const missing = missingTranslations();

  for (const lang of ["en", "ru", "az"]) {
    assert.deepEqual(
      missing[lang].filter((key) => STEP_KEYS.includes(key)),
      [],
      `${lang} is missing a storyteller step key`,
    );
  }

  const problems = translationProblems().filter((problem) =>
    STEP_KEYS.some((key) => problem.endsWith(":" + key)),
  );

  assert.deepEqual(problems, []);
  const vars = { name: "A", names: "A, B", count: 2 };

  for (const lang of ["en", "ru", "az"]) {
    setUiLang(lang);

    for (const key of STEP_KEYS) {
      const text = t(key, vars);
      assert.ok(text && text !== key, `${lang}:${key} is translated`);
      assert.doesNotMatch(text, /\{\w+\}/, `${lang}:${key} leaves a placeholder`);
    }
  }

  setUiLang("ru");
});

const NOTE_KEYS = [
  "note.bmr.sailor",
  "note.bmr.courtier",
  "note.bmr.devilAdvocateFirst",
  "note.bmr.devilAdvocateOther",
  "note.bmr.pukka",
  "note.bmr.grandmotherDeath",
  "note.bmr.innkeeper",
  "note.bmr.gambler",
  "note.bmr.lunatic",
  "note.bmr.exorcist",
  "note.bmr.zombuul",
  "note.bmr.shabaloth",
  "note.bmr.po",
  "note.bmr.assassin",
  "note.bmr.godfather",
  "note.bmr.gossip",
  "note.bmr.professor",
  "note.bmr.tinker",
  "note.bmr.moonchild",
  "note.abilityFailed",
  "note.pukkaSuspended",
  "note.exorcistBlocked",
  "note.characterChanged",
  "note.abilityUnused",
  "note.philosopherOwner",
  "note.philosopherAbility",
  "note.characterBecame",
  "note.characterSwapPoisoned",
  "note.characterSwap",
  "note.klutzNotEvil",
  "note.klutzEvil",
  "note.madness",
  "note.actorDied",
  "note.poisoned",
  "note.protected",
  "note.butlerMaster",
  "note.impKilled",
  "note.finished",
  "note.skipped",
  "note.skippedNone",
  "note.demonChanged",
  "note.demonChangedDay",
  "note.roleChangedDemon",
  "ui.noNomination",
  "ui.zombuulExecution",
  "ui.tinkerDecision",
  "ui.tinkerHint",
  "ui.tinkerDies",
  "ui.tinkerLives",
  "ui.drunkMaskHint",
  "winReason.demon-executed",
  "backToTableConfirm",
];

test("engine notes and the new console copy are translated in ru, en and az", () => {
  const missing = missingTranslations();

  for (const lang of ["en", "ru", "az"]) {
    assert.deepEqual(
      missing[lang].filter((key) => NOTE_KEYS.includes(key)),
      [],
      `${lang} is missing an engine note key`,
    );
  }

  const problems = translationProblems().filter((problem) =>
    NOTE_KEYS.some((key) => problem.endsWith(":" + key)),
  );

  assert.deepEqual(problems, []);

  const vars = {
    name: "A",
    names: "A, B",
    role: "R",
    owner: "O",
    actor: "A",
    target: "T",
    first: "F",
    second: "S",
    reason: "R",
    demon: "D",
  };

  for (const lang of ["en", "ru", "az"]) {
    setUiLang(lang);

    for (const key of NOTE_KEYS) {
      const text = t(key, vars);
      assert.ok(text && text !== key, `${lang}:${key} is translated`);
      assert.doesNotMatch(text, /\{\w+\}/, `${lang}:${key} leaves a placeholder`);
    }
  }

  setUiLang("ru");
});

const TABLE_LABEL_KEYS = [
  "execute",
  "threshold",
  "dead",
  "deadCount",
  "deaths",
  "dayWithoutExecution",
  "ui.activeSeat",
];

test("table action labels are translated in ru, en and az", () => {
  for (const lang of ["en", "ru", "az"]) {
    setUiLang(lang);

    for (const key of TABLE_LABEL_KEYS) {
      const text = t(key);
      assert.ok(text && text !== key, `${lang}:${key} is translated`);
    }
  }

  setUiLang("ru");
});

const MADNESS_KEYS = [
  "ui.madnessReviewTitle",
  "ui.madnessReviewHint",
  "ui.madnessCerenovus",
  "ui.madnessMutant",
  "ui.madnessPending",
  "ui.madnessNightActive",
  "ui.madnessTransitionBlock",
  "ui.madnessReviewedExecute",
  "ui.madnessReviewedNone",
  "ui.madnessReason",
  "ui.madnessExecute",
  "ui.madnessNone",
];

test("madness review guidance is translated in ru, en and az", () => {
  const missing = missingTranslations();

  for (const lang of ["en", "ru", "az"]) {
    assert.deepEqual(
      missing[lang].filter((key) => MADNESS_KEYS.includes(key)),
      [],
    );
  }

  assert.deepEqual(
    translationProblems().filter((problem) =>
      MADNESS_KEYS.some((key) => problem.endsWith(":" + key)),
    ),
    [],
  );

  for (const lang of ["en", "ru", "az"]) {
    setUiLang(lang);

    for (const key of MADNESS_KEYS) {
      const text = t(key, { name: "A", role: "Clockmaker" });
      assert.ok(text && text !== key, `${lang}:${key} is translated`);
      assert.doesNotMatch(text, /\{\w+\}/, `${lang}:${key} leaves no placeholder`);
    }
  }

  setUiLang("ru");
});

// The pinned text gives each madness source its own window. The copy must name
// it, and the per-day review must say the app records a decision.
const WINDOW_KEYS = ["ui.madnessReviewHint", "ui.madnessCerenovus", "ui.madnessMutant"];

test("the madness copy names the decision window for both sources (Cerenovus r3048, Mutant r1755)", () => {
  for (const lang of ["en", "ru", "az"]) {
    setUiLang(lang);
    const cerenovus = t("ui.madnessCerenovus", { name: "A", role: "Clockmaker" });
    const mutant = t("ui.madnessMutant", { name: "A" });
    assert.match(cerenovus, /day|день|gün/i, `${lang}: the Cerenovus window names the day`);
    assert.match(cerenovus, /night|ночь|gecə/i, `${lang}: the Cerenovus window names the night`);
    assert.match(mutant, /night|ночь|gecə/i, `${lang}: the Mutant window allows night`);
    assert.match(
      t("ui.madnessReviewHint"),
      /decision|решени|qərar/i,
      `${lang}: the review says the app records a decision`,
    );

    for (const key of WINDOW_KEYS) {
      assert.doesNotMatch(
        t(key, { name: "A", role: "B" }),
        /\{\w+\}/,
        `${lang}:${key} placeholders`,
      );
    }
  }

  setUiLang("ru");
});

// Mutant r3344 makes convincing the group a prohibition, not a duty, and a
// night execution neither uses that day's one execution nor costs the next
// day's. Cerenovus r3329 keeps its next-day-and-night window, where a daytime
// execution does use that day's one execution.
const MUST_CONVINCE = /must convince|должен убедить|inandırmalıdır/i;
const NOT_REQUIRED = /not required|не обязан|borclu deyil/i;
const ONE_EXECUTION = /that day's one execution|единственн\S* казн\S* этого дня|yeganə edam/i;

test("the Mutant copy makes madness a prohibition and frees the next day's execution", () => {
  for (const lang of ["en", "ru", "az"]) {
    setUiLang(lang);
    const mutant = t("ui.madnessMutant", { name: "A" });
    const cerenovus = t("ui.madnessCerenovus", { name: "A", role: "Clockmaker" });
    assert.doesNotMatch(mutant, MUST_CONVINCE, `${lang}: the Mutant owes no convincing`);
    assert.match(mutant, NOT_REQUIRED, `${lang}: the Mutant copy says nothing is required`);
    assert.match(mutant, /night|ноч\S*|gecə/i, `${lang}: the Mutant execution can happen at night`);
    assert.match(
      mutant,
      /next day|следующ\S* день|növbəti gün/i,
      `${lang}: the next day stays free`,
    );
    assert.doesNotMatch(
      mutant,
      ONE_EXECUTION,
      `${lang}: a Mutant execution does not spend the day's one execution`,
    );
    assert.match(
      cerenovus,
      ONE_EXECUTION,
      `${lang}: a daytime Cerenovus execution uses the day's one execution`,
    );
  }

  setUiLang("ru");
});

// The engine records one decision per day and only upgrades a `none` decision
// to an execution on the same day; every other revision fails with error.65.
const ONE_DECISION = /one decision|одно решение|bir qərar/i;
const SAME_DAY = /same day|тот же день|həmin gün/i;
const OPEN_WINDOW_REVISION = /while the window is open|пока окно открыто|pəncərə açıq olduqca/i;
const DECISION_KEYS = ["ui.madnessReviewHint", "ui.madnessPending", "ui.madnessNightActive"];

test("the madness decision copy names the one-decision and same-day upgrade contract", () => {
  for (const lang of ["en", "ru", "az"]) {
    setUiLang(lang);

    for (const key of DECISION_KEYS) {
      const text = t(key);
      assert.match(text, ONE_DECISION, `${lang}:${key} records one decision per day`);
      assert.match(text, SAME_DAY, `${lang}:${key} allows the same-day upgrade`);
      assert.doesNotMatch(
        text,
        OPEN_WINDOW_REVISION,
        `${lang}:${key} does not promise free revision while the window is open`,
      );
    }
  }

  setUiLang("ru");
});

// `guideFor` composes these keys for every step card; the five row labels are
// the ones the card renders around them.
const GUIDE_KEYS = [
  "guidedInstructions",
  "hostAction",
  "playerAction",
  "grimoireNote",
  "publicLine",
  "check",
  "guide.generic.host",
  "guide.generic.grimoire",
  "guide.generic.check",
  "guide.player",
  "guide.public",
  "guide.confirm",
  "guide.bmr.host",
  "guide.bmr.grimoire",
  "guide.bmr.check",
  "guide.sv.host",
  "guide.sv.grimoire",
  "guide.sv.check",
];

test("storyteller guidance rows stay semantically equal in ru, en and az", () => {
  const missing = missingTranslations();
  const problems = translationProblems();

  for (const lang of ["en", "ru", "az"]) {
    assert.deepEqual(
      missing[lang].filter((key) => GUIDE_KEYS.includes(key)),
      [],
      `${lang} is missing a guidance key`,
    );

    for (const key of GUIDE_KEYS) {
      setUiLang(lang);
      const text = t(key);
      assert.ok(text && text !== key, `${lang}:${key} is translated`);
    }
  }

  assert.deepEqual(
    problems.filter((problem) => GUIDE_KEYS.some((key) => problem.endsWith(":" + key))),
    [],
  );
  setUiLang("ru");
});

// Issue #171: the audit asked for a sentence per win cause, one answer copy
// for the illegal-answer error, and the host-action copy the step sheet shows.
const AUDIT_KEYS = [
  "winReason.vortox",
  "winReason.evil-twin",
  "winReason.klutz",
  "error.66",
  "ui.blockRole",
  "ui.blockDrunk",
  "ui.chooseTargetOnTable",
  "ui.chooseRedirect",
  "ui.pacifistSurvives",
  "ui.tinkerDay",
  "ui.tinkerDayHint",
  "ui.tinkerDayDies",
  "guide.lunatic.host",
  "guide.lunatic.grimoire",
  "guide.lunatic.check",
  "guide.drunk.host",
  "guide.drunk.grimoire",
  "jugglerCount",
  "jugglerNone",
];

test("the audit win reasons and host copy are translated in ru, en and az", () => {
  const missing = missingTranslations();

  for (const lang of ["en", "ru", "az"]) {
    assert.deepEqual(
      missing[lang].filter((key) => AUDIT_KEYS.includes(key)),
      [],
      `${lang} is missing an audit key`,
    );
  }

  assert.deepEqual(
    translationProblems().filter((problem) =>
      AUDIT_KEYS.some((key) => problem.endsWith(":" + key)),
    ),
    [],
  );

  for (const lang of ["en", "ru", "az"]) {
    setUiLang(lang);

    for (const key of AUDIT_KEYS) {
      const text = t(key, { count: 2 });
      assert.ok(text && text !== key, `${lang}:${key} is translated`);
      assert.doesNotMatch(text, /\{\w+\}/, `${lang}:${key} leaves a placeholder`);
    }
  }

  setUiLang("ru");
});

// Barber r3341: "The Demon may choose 2 players (not another Demon) to swap
// characters." and "The Demon may choose themself to swap." The old copy
// excluded the Demon itself, which the source and the swap test both allow.
const BARBER_COPY: Record<
  "ru" | "en" | "az",
  { self: RegExp; anotherDemon: RegExp; wrong: RegExp }
> = {
  ru: { self: /себя/, anotherDemon: /другого Демона/, wrong: /не Демона/ },
  en: { self: /itself|themself/, anotherDemon: /another Demon/, wrong: /not the Demon/ },
  az: { self: /özü/, anotherDemon: /başqa Demon/, wrong: /özü istisna/ },
};

test("the Barber hint lets the Demon swap itself and forbids another Demon (SNV-BARBER-01)", () => {
  for (const [lang, copy] of Object.entries(BARBER_COPY)) {
    setUiLang(lang);
    const text = t("note.sv.barber");
    assert.ok(text && text !== "note.sv.barber", `${lang}: the hint is translated`);
    assert.match(text, copy.self, `${lang}: the Demon may choose itself`);
    assert.match(text, copy.anotherDemon, `${lang}: another Demon is excluded`);
    assert.doesNotMatch(text, copy.wrong, `${lang}: the hint does not exclude the Demon`);
  }

  setUiLang("ru");
});

// Vortox r3316: "Anytime a Townsfolk player gets information from their
// ability, they get false information." The Artist panel must say so before the
// Storyteller answers, in every catalog.
test("the Artist Vortox warning is translated in ru, en and az", () => {
  for (const lang of ["en", "ru", "az"]) {
    setUiLang(lang);
    const text = t("artistVortox");
    assert.ok(text && text !== "artistVortox", `${lang}: the warning is translated`);
    assert.match(text, /false|ложн|yalan/i, `${lang}: the answer is named false`);
    assert.match(text, /sober|трезв|ayıq/i, `${lang}: the Vortox must be sober`);
    assert.match(
      text,
      /unpoisoned|неотравлен|zəhərlənməmiş/i,
      `${lang}: the Vortox cannot be poisoned`,
    );
    assert.doesNotMatch(
      t("artistHint"),
      /honest|честн|dürüst/i,
      `${lang}: the general hint is neutral`,
    );
  }

  setUiLang("ru");
});

test("the Russian guide and error copy do not drift from the pinned rules", () => {
  setUiLang("ru");
  assert.match(t("error.15"), /[А-Яа-яЁё]/, "error.15 is Russian");
  assert.match(t("error.16"), /[А-Яа-яЁё]/, "error.16 is Russian");
  assert.match(t("guide.saint.host"), /зл/i, "the Saint's execution wins for evil");
  assert.doesNotMatch(t("guide.saint.host"), /проигрывает/i);
  assert.match(t("guide.spy.check"), /ложн/i, "an impaired Spy may show a false picture");
  assert.match(t("guide.spy.grimoire"), /актуальн|текущ/i, "a healthy Spy sees the real grimoire");
  setUiLang("ru");
});

// A Fabled or Loric character is `known-unsupported`, so importing a script
// that names one fails with the `unsupported` code. That refusal is a catalog
// key: an English or Azerbaijani host must not read the Russian sentence, and
// the refused characters must still be named in the message (#729).
const REFUSAL_POOL = ["chef", "empath", "undertaker", "monk", "slayer", "poisoner", "imp"];

function refusalCatalog(id: string, name: string, team: Role["team"] | "loric" = "loric"): Role[] {
  const catalog: Role[] = REFUSAL_POOL.map((roleId) => ({
    id: roleId,
    name: roleId,
    team: roleTeam(roleId)!,
    edition: "tb",
  }));

  // The catalog only supplies the displayed name; the support classifier, not
  // the entry, decides the status. A Loric character has no playable team, so
  // the entry names its real team.
  // SAFETY: Test fixtures pass an unplayable Loric team outside Role's playable union; the support classifier decides support.
  catalog.push({ id, name, team: team as Role["team"], edition: "tb" });

  return catalog;
}

const REFUSAL_COPY: Record<"ru" | "en" | "az", RegExp> = {
  ru: /не входят в сценарий: /,
  en: /outside the playable teams cannot be in a script: /,
  az: /kənar rollar ssenaridə ola bilməz: /,
};

function refusedImport(id: string, name: string) {
  const result = parseScript(
    JSON.stringify([...REFUSAL_POOL, id]),
    refusalCatalog(id, name),
    "clipboard",
  );

  if (result.ok) assert.fail("a script naming " + id + " must be refused");
  assert.equal(result.code, "unsupported");
  assert.deepEqual(result.knownUnsupported, [id]);
  assert.equal(result.errorKey, "scriptUnsupportedRoles");
  assert.ok(result.error.includes(name), "the engine fallback names the character");

  return result;
}

test("a Fabled character imports as script data, not as a refusal (SYS-SANDBOX-01)", () => {
  assert.equal(roleSupport("djinn").level, "unsupported");
  assert.equal(roleSupport("djinn").status, "known-unsupported");
  const catalog = refusalCatalog("djinn", "Djinn", "fabled");
  const result = parseScript(JSON.stringify([...REFUSAL_POOL, "djinn"]), catalog, "clipboard");

  if (!result.ok) assert.fail(result.error);
  assert.equal(result.script.manualOnly, true);
  assert.equal(result.script.characters?.djinn?.team, "fabled");
  assert.ok(!result.script.roles.includes("djinn"), "a Fabled character never occupies a seat");
});

test("the refusal names every refused Loric character in script order (SYS-SCRIPTS-02)", () => {
  const catalog = refusalCatalog("zenomancer", "Zenomancer");
  // SAFETY: Test fixtures pass an unplayable Loric team outside Role's playable union; the support classifier decides support.
  catalog.push({ id: "bigwig", name: "Big Wig", team: "loric" as Role["team"], edition: "tb" });

  const result = parseScript(
    JSON.stringify([...REFUSAL_POOL, "zenomancer", "bigwig"]),
    catalog,
    "clipboard",
  );

  if (result.ok) assert.fail("a script naming a Loric character must be refused");
  assert.equal(result.code, "unsupported");
  assert.deepEqual(result.knownUnsupported, ["zenomancer", "bigwig"]);
  assert.equal(result.errorVars?.roles, "Zenomancer, Big Wig");
  assert.ok(
    result.error.includes("Zenomancer, Big Wig"),
    "the engine fallback joins every refused name",
  );

  for (const [lang, copy] of Object.entries(REFUSAL_COPY)) {
    setUiLang(lang);
    const text = t(result.errorKey!, result.errorVars);
    assert.match(text, copy, `${lang}: the refusal is translated`);
    assert.ok(
      text.includes("Zenomancer, Big Wig"),
      `${lang}: both refused characters are named and joined`,
    );
  }

  setUiLang("ru");
});

test("a Loric character is known-unsupported and the import refusal is translated (SYS-SCRIPTS-02)", () => {
  assert.equal(roleSupport("zenomancer").level, "unsupported");
  assert.equal(roleSupport("zenomancer").status, "known-unsupported");
  const result = refusedImport("zenomancer", "Zenomancer");

  for (const [lang, copy] of Object.entries(REFUSAL_COPY)) {
    setUiLang(lang);
    const text = t(result.errorKey!, result.errorVars);
    assert.match(text, copy, `${lang}: the refusal is translated`);
    assert.match(text, /Zenomancer/, `${lang}: the refused Loric is named`);
    assert.doesNotMatch(text, /\{\w+\}/, `${lang}: no placeholder is left`);
  }

  setUiLang("ru");
});

const SOURCE_ROOT = fileURLToPath(new URL("../../../", import.meta.url));

function sourceFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);

    if (entry.isDirectory()) return sourceFiles(path);

    return /\.(ts|tsx)$/.test(path) && !path.endsWith(".test.ts") ? [path] : [];
  });
}

test("every literal t() key resolves in all three catalogs (SYS-I18N-01)", () => {
  const keys = new Set<string>();

  for (const file of sourceFiles(join(SOURCE_ROOT, "src"))) {
    const source = readFileSync(file, "utf8");

    for (const match of source.matchAll(/\bt\(\s*"([^"]+)"\s*(?:,|\))/g)) keys.add(match[1]!);
  }

  const missing: string[] = [];

  for (const key of keys) {
    for (const [code, dict] of Object.entries(CATALOGS))
      if (!Object.hasOwn(dict, key)) missing.push(code + ":" + key);
  }

  assert.deepEqual(missing.sort(), [], "literal t() keys missing from a catalog");
  assert.ok(keys.has("role.sweetheart"), "the Sweetheart panel key is used as a literal t() key");
});

test("the Sweetheart panel label is translated in ru, en and az", () => {
  for (const [code, dict] of Object.entries(CATALOGS)) {
    const label = dict["role.sweetheart"];
    assert.ok(label && label !== "role.sweetheart", `${code}: role.sweetheart resolves`);
  }
});

test("user-facing surfaces route copy and accessibility labels through the catalog", () => {
  const demo = readFileSync(join(SOURCE_ROOT, "src/entry/screens/demo.ts"), "utf8");
  assert.doesNotMatch(demo, /[А-Яа-яЁё]/, "the demo carries no hardcoded Russian copy");
  const visible = [...demo.matchAll(/>([^<>{}$;]+)</g)].map((match) => match[1]!);
  assert.deepEqual(
    visible.filter((text) => /[A-Za-zА-Яа-яЁё]/.test(text)),
    [],
    "the demo carries no hardcoded visible copy",
  );
  assert.match(demo, /localizeLogText\(/, "the demo localizes engine log lines");
  assert.doesNotMatch(
    demo,
    /entry\.(title|detail|phase)\b/,
    "the demo does not render raw engine log strings",
  );

  for (const file of [
    "src/ui/components/language-switch.tsx",
    "src/ui/screens/reference/index.tsx",
    "src/ui/i18n/translate.ts",
  ]) {
    const source = readFileSync(join(SOURCE_ROOT, file), "utf8");
    assert.doesNotMatch(
      source,
      /aria-label="Language"|"aria-label",\s*"Language"/,
      `${file} localizes its language aria-label`,
    );
  }

  const html = readFileSync(join(SOURCE_ROOT, "index.html"), "utf8");
  assert.doesNotMatch(html, /<noscript>Grimoria needs JavaScript\.<\/noscript>/);
  assert.match(html, /<noscript>[^<]*[\u0400-\u04FF]/, "the default noscript copy is localized");
  const fallback = readFileSync(join(SOURCE_ROOT, "scripts/build-fallback.ts"), "utf8");

  for (const code of ["ru", "en", "az"])
    assert.match(fallback, new RegExp("^\\s+" + code + ":", "m"), `fallback copy for ${code}`);
  assert.match(fallback, /document\.documentElement\.lang = lang/, "fallback sets its language");
});

test("Partitura readiness catalogs resolve RU/EN/AZ keys without raw keys or Cyrillic outside RU", () => {
  const keys = Object.keys(CATALOGS.en).filter((key) => key.startsWith("partitura."));

  assert.ok(keys.length >= 120, "the Partitura catalog is populated");

  for (const key of keys) {
    for (const [code, dict] of Object.entries(CATALOGS)) {
      const value = dict[key];

      assert.ok(value && value.trim().length > 0, `${code}:${key} resolves`);
      assert.notEqual(value, key, `${code}:${key} is not a raw key`);
      assert.doesNotMatch(value, /\bpartitura\.[a-z]/i, `${code}:${key} has no raw key`);

      if (code !== "ru") {
        assert.doesNotMatch(value, /[А-Яа-яЁё]/, `${code}:${key} has no Cyrillic`);
      }
    }
  }
});
