import test from "node:test";
import assert from "node:assert/strict";
import {
  createGame,
  effectiveRoleId,
  exportGame,
  hasAbility,
  hasTrueAbility,
  importGame,
  migrateV2,
  migrateV3,
  normalizeScriptState,
  publicGameView,
  realTeamOf,
  savedNominationTally,
  validateState,
} from "./state.ts";
import { ALL_ROLES } from "./rules.ts";
import { AL_VS_AL_ROLES, alVsAlScript } from "./scripts.ts";
import { createExecutionContext } from "./ports.ts";
import type { Effect } from "./types.ts";

const FIXED_NOW = "2030-01-02T03:04:05.000Z";

const fixedPorts = createExecutionContext(
  () => FIXED_NOW,
  () => 0.5,
);

// The saved game is an external boundary. `validateState` is the only gate
// between a saved or imported game and the engine, so an effect that reaches
// the engine must carry the source, the target and the interval it needs.

type Json = ExternalRecord;

function poison(overrides: Json = {}): Json {
  return {
    id: "eff-1",
    kind: "poison",
    sourceId: "1",
    targetId: "2",
    start: { phase: "night", number: 1 },
    expires: { phase: "night", number: 2 },
    active: true,
    ...overrides,
  };
}

function errorsFor(effect: Json): string[] {
  const game = createGame(7);
  // SAFETY: the fixture supplies the effect fields validateState checks.
  game.effects.push(effect as Effect);

  return validateState(game);
}

test("Juggler ledgers accept earlier save formats and reject malformed guesses on import", () => {
  const game = createGame(5);
  const legacy = { day: 1, guesses: { "2": "artist" } };

  const named = {
    day: 1,
    holderId: "1",
    correct: 2,
    guesses: [
      { playerId: "2", roleId: "artist" },
      { playerId: "2", roleId: "artist" },
    ],
  };

  for (const jugglers of [undefined, {}, { "1": named, "3": legacy }]) {
    const saved = importGame(JSON.stringify({ ...game, juggler: legacy, jugglers }));
    assert.ok(saved.ok, JSON.stringify(saved));
    assert.deepEqual(saved.state.jugglers, jugglers);
    assert.deepEqual(saved.state.juggler, legacy);
  }

  for (const jugglers of [
    [],
    "invalid",
    { "1": null },
    { "1": { ...named, guesses: [null] } },
    { "1": { ...legacy, guesses: { "2": false } } },
  ]) {
    const saved = importGame(JSON.stringify({ ...game, jugglers }));
    assert.ok(!saved.ok, JSON.stringify(jugglers));
    assert.match(saved.error, /Invalid Juggler/);
  }
});

test("Savant visit history accepts legacy records and rejects malformed imports", () => {
  const state = createGame(7);
  const visit = { day: 1, statements: ["A", "B"], truth: "first" };

  for (const savantVisits of [
    undefined,
    null,
    [],
    [visit, { ...visit, playerId: null }, { ...visit, playerId: "former-seat" }],
  ]) {
    const imported = importGame(JSON.stringify({ ...state, savant: visit, savantVisits }));
    assert.ok(imported.ok, JSON.stringify(imported));
    assert.deepEqual(imported.state.savant, visit);
    assert.deepEqual(imported.state.savantVisits, savantVisits);
  }

  for (const savantVisits of [
    {},
    "invalid",
    [null],
    [[]],
    [{ ...visit, day: "1" }],
    [{ ...visit, statements: ["A"] }],
    [{ ...visit, statements: ["A", 2] }],
    [{ ...visit, truth: "yes" }],
    [{ ...visit, playerId: 2 }],
  ]) {
    const imported = importGame(JSON.stringify({ ...state, savantVisits }));
    assert.ok(!imported.ok, JSON.stringify(savantVisits));
    assert.match(imported.error, /Invalid Savant/);
  }
});

test("optional manual vote maps retain v4 compatibility and reject malformed imports", () => {
  const state = createGame(7);
  assert.deepEqual(validateState(state), []);
  assert.equal(importGame(JSON.stringify(state)).ok, true);

  for (const voteCounts of [{}, { 1: 0, 2: 7 }]) {
    const saved = {
      ...state,
      day: { ...state.day, voteCounts },
      lastDay: { number: 1, nominations: [], execution: null, voteCounts },
    };

    assert.deepEqual(validateState(saved), []);
    const imported = importGame(JSON.stringify(saved));
    assert.equal(imported.ok, true, JSON.stringify(imported));

    if (imported.ok) {
      assert.deepEqual(imported.state.day.voteCounts, voteCounts);
      assert.deepEqual(imported.state.lastDay?.voteCounts, voteCounts);
    }
  }

  for (const voteCounts of [
    null,
    [],
    "invalid",
    { missing: 1 },
    { toString: 1 },
    { 1: -1 },
    { 1: 1.5 },
    { 1: 8 },
    { 1: "2" },
  ]) {
    for (const container of ["day", "lastDay"] as const) {
      const day = container === "day" ? state.day : { number: 1, nominations: [], execution: null };
      const saved = { ...state, [container]: { ...day, voteCounts } };
      assert.ok(
        validateState(saved).some((error) => error.includes("vote counts")),
        JSON.stringify(saved[container]),
      );
      assert.equal(importGame(JSON.stringify(saved)).ok, false);
    }
  }
});

test("nomination snapshots reject invalid tallies, voter arrays and identifiers when importing (#983)", () => {
  const state = createGame(5);

  const valid = {
    id: "nom-1-1",
    nominatorId: "1",
    nomineeId: "2",
    at: FIXED_NOW,
    votes: ["1", "2", "3", "4", "5"],
    // A Banshee may cast two votes. Preserve recorded historical tallies.
    count: 6,
    threshold: 3,
    recorded: true,
    deadVoters: ["1"],
    demonVoters: ["5"],
  };

  assert.deepEqual(savedNominationTally(valid, 5), { count: 6, threshold: 3 });
  assert.deepEqual(savedNominationTally({ count: 17, threshold: 8 }, 16), {
    count: 17,
    threshold: 8,
  });
  assert.equal(savedNominationTally({ count: 18, threshold: 8 }, 16), null);
  assert.equal(savedNominationTally({ count: 16, threshold: 9 }, 16), null);
  assert.equal(savedNominationTally({ ...valid, threshold: 4294967296 }, 5), null);
  assert.equal(savedNominationTally({ ...valid, count: {} }, 5), null);
  assert.equal(savedNominationTally(null, 5), null);
  assert.equal(savedNominationTally({ count: 0, threshold: 4294967296 }, 2 ** 34), null);

  for (const activeNominationId of [42, {}, "", "absent"]) {
    const saved = { ...state, day: { ...state.day, nominations: [valid], activeNominationId } };
    assert.ok(validateState(saved).length);
    assert.equal(importGame(JSON.stringify(saved)).ok, false);
  }

  for (const container of ["day", "lastDay"] as const) {
    const day = container === "day" ? state.day : { number: 1, nominations: [], execution: null };

    for (const nominations of [[valid], [{ ...valid, threshold: 0 }]]) {
      const saved = { ...state, [container]: { ...day, nominations } };
      assert.deepEqual(validateState(saved), []);
      assert.ok(importGame(JSON.stringify(saved)).ok);
    }

    for (const nominations of [
      [{ ...valid, threshold: 4294967296 }],
      [{ ...valid, threshold: 4 }],
      [{ ...valid, threshold: -1 }],
      [{ ...valid, threshold: 1.5 }],
      [{ ...valid, threshold: "3" }],
      [{ ...valid, threshold: null }],
      [{ ...valid, count: 7 }],
      [{ ...valid, count: -1 }],
      [{ ...valid, count: 1.5 }],
      [{ ...valid, count: "3" }],
      [{ ...valid, count: null }],
      [{ ...valid, votes: {} }],
      [{ ...valid, votes: ["1", "1"] }],
      [{ ...valid, votes: ["absent"] }],
      [{ ...valid, deadVoters: [2] }],
      [{ ...valid, demonVoters: "5" }],
      [{ ...valid, id: "" }],
      [{ ...valid, id: 1 }],
      [{ ...valid, recorded: "true" }],
      [valid, valid],
    ]) {
      const saved = { ...state, [container]: { ...day, nominations } };
      assert.ok(validateState(saved).length, JSON.stringify(saved[container]));
      assert.equal(importGame(JSON.stringify(saved)).ok, false, JSON.stringify(saved[container]));
    }
  }
});

test("an effect with a source, a target and an interval passes validation", () => {
  assert.deepEqual(errorsFor(poison()), []);
});

test("an effect without a source is rejected", () => {
  const effect = poison();
  delete effect.sourceId;
  assert.ok(errorsFor(effect).includes("Invalid effect source."));
});

test("an effect without a target is rejected", () => {
  const effect = poison();
  delete effect.targetId;
  assert.ok(errorsFor(effect).includes("Invalid effect target."));
});

test("an effect without an interval is rejected", () => {
  const effect = poison();
  delete effect.start;
  assert.ok(errorsFor(effect).includes("Invalid effect interval."));
});

test("an effect with a malformed interval is rejected", () => {
  assert.ok(errorsFor(poison({ start: { phase: "night" } })).includes("Invalid effect interval."));
});

test("an effect with a malformed expiry is rejected", () => {
  assert.ok(
    errorsFor(poison({ expires: { phase: "night" } })).includes("Invalid effect interval."),
  );
});

test("an open-ended effect with a null expiry passes validation", () => {
  assert.deepEqual(errorsFor(poison({ expires: null })), []);
  assert.deepEqual(errorsFor(poison({ expires: undefined })), []);
});

test("a v3 save with an effect keeps loading after the interval rule", () => {
  // SAFETY: JSON round-trip of createGame preserves the serialised state shape.
  const saved = JSON.parse(JSON.stringify(createGame(7))) as Json;
  saved.v = 3;
  saved.scriptId = "tb";
  delete saved.script;
  assert.ok(Array.isArray(saved.effects));
  saved.effects.push(poison());
  const migrated = migrateV3(saved);
  assert.equal(migrated.v, 4);
  assert.equal(migrated.effects.length, 1);
  assert.deepEqual(migrated.effects[0]?.start, { phase: "night", number: 1 });
  assert.deepEqual(validateState(migrated), []);
});

test("migration does not invent an interval for an undated effect", () => {
  // SAFETY: JSON round-trip of createGame preserves the serialised state shape.
  const saved = JSON.parse(JSON.stringify(createGame(7))) as Json;
  saved.v = 3;
  saved.scriptId = "tb";
  delete saved.script;
  const effect = poison();
  delete effect.start;
  assert.ok(Array.isArray(saved.effects));
  saved.effects.push(effect);
  const migrated = migrateV3(saved);
  assert.equal(migrated.effects[0]?.start, undefined);
  assert.ok(validateState(migrated).includes("Invalid effect interval."));
});

test("imports reject malformed effect collections without throwing", () => {
  for (const effects of [{}, "invalid", 1, null]) {
    const result = importGame(JSON.stringify({ ...createGame(7), effects }));
    assert.equal(result.ok, false);

    if (result.ok) continue;
    assert.match(result.error, /Invalid effects/);
  }
});

test("journal bases must contain a valid game without a nested journal", () => {
  const invalidEffectBase: Json = { ...createGame(7), effects: {} };
  delete invalidEffectBase.journal;

  for (const base of [{}, invalidEffectBase, createGame(7)]) {
    const saved = { ...createGame(7), journal: { base, entries: [] } };
    assert.ok(validateState(saved).includes("Invalid command journal base."));
    assert.equal(importGame(JSON.stringify(saved)).ok, false);
  }
});

test("schema v4 saves without journals and with valid journal bases remain importable", () => {
  const base: Json = { ...createGame(7) };
  delete base.journal;
  const withoutJournal = importGame(JSON.stringify(base));
  assert.equal(withoutJournal.ok, true);

  if (withoutJournal.ok)
    assert.deepEqual(withoutJournal.state.journal, { base: null, entries: [] });

  const saved = { ...createGame(7), journal: { base, entries: [] } };
  const withJournal = importGame(JSON.stringify(saved));
  assert.equal(withJournal.ok, true);

  if (withJournal.ok) assert.deepEqual(withJournal.state.journal, saved.journal);
});

test("present Lunatic setup preferences reject malformed values while absent legacy values still import", () => {
  for (const patch of [
    { lunaticShownExplicit: "yes" },
    { lunaticBluffs: "chef" },
    { lunaticBluffs: ["imp"] },
    { lunaticBluffs: ["chef", "chef"] },
    { lunaticBluffs: ["chef", "empath", "monk", "mayor"] },
  ]) {
    const state = createGame(7);
    Object.assign(state.setup, patch);
    assert.equal(importGame(JSON.stringify(state)).ok, false, JSON.stringify(patch));
  }

  const legacy = createGame(7);
  delete legacy.setup.lunaticShownExplicit;
  delete legacy.setup.lunaticBluffs;
  assert.equal(importGame(JSON.stringify(legacy)).ok, true);
});

test("a single-edition script with manual-only mode is invalid (SYS-SCRIPTS-10)", () => {
  const state = createGame(7);
  state.script = {
    id: "custom-tb-manual",
    name: "Custom TB manual",
    edition: "custom",
    source: "manual",
    author: "",
    roles: ALL_ROLES.slice(),
    manualOnly: true,
  };
  state.scriptId = state.script.id;
  const errors = validateState(state);
  assert.ok(
    errors.some((error) => /Manual-only mode requires a mixed-edition script/.test(error)),
    JSON.stringify(errors),
  );
});

test("a legacy single-edition script loses a stray manual-only flag (SYS-SCRIPTS-10)", () => {
  const state = createGame(7);
  state.script = {
    id: "custom-tb-legacy",
    name: "Custom TB legacy",
    edition: "custom",
    source: "manual",
    author: "",
    roles: ALL_ROLES.slice(),
    manualOnly: true,
  };
  state.scriptId = state.script.id;
  normalizeScriptState(state);
  assert.equal(state.script.manualOnly, false);
  assert.deepEqual(validateState(state), []);
});

test("legacy script normalization reaches the journal base and stays idempotent", () => {
  const cases = [
    {
      script: {
        id: "custom-tb-legacy",
        name: "Custom TB legacy",
        edition: "custom" as const,
        source: "manual",
        author: "",
        roles: ALL_ROLES.slice(),
        manualOnly: true,
      },
      check: (target: { script: { id: string; manualOnly?: boolean }; scriptId: string }) => {
        assert.equal(target.script.manualOnly, false);
      },
    },
    {
      script: {
        id: "custom",
        name: "Old draft",
        edition: "custom" as const,
        source: "manual",
        author: "",
        roles: [],
      },
      check: (target: { script: { id: string }; scriptId: string }) => {
        assert.equal(target.script.id, "custom-draft");
        assert.equal(target.scriptId, "custom-draft");
      },
    },
  ];

  for (const { script, check } of cases) {
    const state = createGame(7);
    state.script = { ...script, roles: script.roles.slice() };
    state.scriptId = script.id;
    const base = createGame(7);
    Reflect.deleteProperty(base, "journal");
    base.script = { ...script, roles: script.roles.slice() };
    base.scriptId = script.id;
    state.journal = { base, entries: [] };
    normalizeScriptState(state);
    check(state);
    check(base);
    assert.deepEqual(validateState(state), []);
    const once = JSON.stringify(state);
    normalizeScriptState(state);
    assert.equal(JSON.stringify(state), once, "normalization is idempotent");
  }
});

test("effectiveRoleId follows the Marionette's shown good character while the team stays evil (CAR-MARIONETTE-01)", () => {
  const state = createGame(5);
  const marionette = state.players["1"]!;
  marionette.roleId = "marionette";
  marionette.shownRoleId = "librarian";
  marionette.team = "evil";
  assert.equal(effectiveRoleId(marionette), "librarian");
  assert.equal(realTeamOf(marionette), "evil");
  assert.equal(hasAbility(marionette, "librarian"), true);
  assert.equal(hasTrueAbility(marionette, "librarian"), false);
});

test("the bundled AL VS AL scenario survives a save round trip (SYS-SCRIPTS-01)", () => {
  const state = createGame(7);
  state.script = alVsAlScript();
  state.scriptId = state.script.id;
  assert.deepEqual(validateState(state), []);
  const imported = importGame(exportGame(state));
  assert.equal(imported.ok, true, JSON.stringify(imported));

  if (imported.ok) assert.equal(imported.state.script?.id, "alvsal");

  // SAFETY: exportGame writes the documented envelope around the game state.
  const tampered = JSON.parse(exportGame(state)) as { game: typeof state };
  tampered.game.script = { ...alVsAlScript(), roles: AL_VS_AL_ROLES.slice(0, 23) };
  assert.ok(
    validateState(tampered.game).some((error) => /Invalid Al vs Al roster/.test(error)),
    "a saved Al vs Al game cannot claim a different roster",
  );
});

test("an imported save cannot claim a Balloonist shift without its trigger", () => {
  const state = createGame(8);
  state.script = alVsAlScript();
  state.scriptId = state.script.id;
  state.setup.balloonistOutsider = 1;
  assert.ok(
    validateState(state).some((error) => /Balloonist shift/.test(error)),
    "the shift needs the character or the Marionette mask",
  );
  state.setup.roles = ["balloonist"];
  assert.deepEqual(validateState(state), []);
});

test("an imported save cannot hold two copies of one character", () => {
  const roles = ["chef", "empath", "imp", "baron", "poisoner"] as const;
  const legal = createGame(5);
  legal.setup.roles = [...roles];
  legal.order.forEach((id, index) => {
    legal.players[id]!.roleId = roles[index]!;
    legal.players[id]!.shownRoleId = roles[index]!;
  });
  assert.deepEqual(validateState(legal), []);
  assert.equal(importGame(JSON.stringify(legal)).ok, true, "the legal save imports");

  // SAFETY: JSON round-trip of the legal game preserves its state shape.
  const duplicated = JSON.parse(JSON.stringify(legal)) as typeof legal;
  const second = duplicated.order[1]!;
  duplicated.players[second]!.roleId = "chef";
  duplicated.players[second]!.shownRoleId = "chef";
  assert.ok(
    validateState(duplicated).some((error) => /Duplicate living character/.test(error)),
    "two living seats with one character are refused",
  );
  assert.equal(importGame(JSON.stringify(duplicated)).ok, false);

  // SAFETY: JSON round-trip of the legal game preserves its state shape.
  const roster = JSON.parse(JSON.stringify(legal)) as typeof legal;
  roster.setup.roles = ["chef", "chef", "imp", "baron", "poisoner"];
  assert.ok(
    validateState(roster).some((error) => /Duplicate setup roles/.test(error)),
    "a roster naming one character twice is refused",
  );
  assert.equal(importGame(JSON.stringify(roster)).ok, false);
});

test("legacy v2 migration stamps a game without timestamps from the injected clock", () => {
  const legacy = { v: 2, order: ["1", "2", "3", "4", "5"], players: {}, nightOrder: [] };
  const migrated = migrateV2(legacy, fixedPorts);
  assert.equal(migrated.createdAt, FIXED_NOW);
  assert.equal(migrated.updatedAt, FIXED_NOW);
});

test("legacy v2 import stamps a game without timestamps from the injected clock", () => {
  const imported = importGame(
    { v: 2, order: ["1", "2", "3", "4", "5"], players: {}, nightOrder: [] },
    fixedPorts,
  );

  assert.equal(imported.ok, true, imported.ok ? "" : imported.error);

  if (!imported.ok) return;
  assert.equal(imported.state.createdAt, FIXED_NOW);
  assert.equal(imported.state.updatedAt, FIXED_NOW);
});

test("the export is the host's complete private history and public views omit it (SYS-STATE-06, SYS-PRIVACY-01)", () => {
  const state = createGame(7);
  state.notes = "host secret: the Spy is the Mayor";
  state.players["1"].notes = "player secret: claims Soldier";
  const text = exportGame(state);
  assert.equal(text.includes(state.notes), true, "the host notes travel with the export");
  assert.equal(
    text.includes(state.players["1"].notes),
    true,
    "the player notes travel with the export",
  );
  assert.match(text, /"warning":/, "the envelope warns that the file carries secrets");

  const view = JSON.stringify(publicGameView(state));
  assert.equal(view.includes(state.notes), false, "the public view carries no host notes");
  assert.equal(
    view.includes(state.players["1"].notes),
    false,
    "the public view carries no player notes",
  );

  const imported = importGame(text);
  assert.equal(imported.ok, true, JSON.stringify(imported));

  if (!imported.ok) return;
  assert.equal(imported.state.notes, state.notes, "the import restores the host notes");
  assert.equal(
    imported.state.players["1"].notes,
    state.players["1"].notes,
    "the import restores the player notes",
  );
});
