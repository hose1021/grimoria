import test from "node:test";
import assert from "node:assert/strict";
import {
  applyBagPatch,
  bagCommandPatch,
  bagEntryFromState,
  buildScriptPatch,
  buildSwapPatch,
  loadBagPatch,
  loadPoolPatch,
  poolEntryFromState,
  repairPatch,
  restoreBag,
  rollBagForScript,
  seatTeamOf,
  swapOptionsFor,
  toggleBagRole,
} from "../../../bag-model.ts";
import {
  bagFixHints,
  bagMechanics,
  customSuggestions,
  presetBag,
  PRESET_LABELS,
  PRESET_NOTES,
  repairBag,
  resizeBag,
} from "../../../../core/model/presets.ts";
import type { BagPatch } from "../../../../core/commands/contracts.ts";
import { parseScript } from "../../../../core/model/scripts.ts";
import { createGame } from "../../../../core/model/state.ts";
import { bagUpdate, setOrder } from "../../../../core/engine/setup-commands.ts";
import type { GameState } from "../../../../core/model/types.ts";
import { setupErrors } from "../../../../core/engine/setup.ts";
import type { ShellPorts } from "../../../ports.ts";
import { missingTranslations, setUiLang, t, translationProblems } from "../../../i18n/strings.ts";
import {
  filterRoles,
  groupRolesByTeam,
  recommendedEntries,
  scriptStatus,
  setupProblemTextFor,
} from "./setup-model.ts";

function apply(state: GameState, patch: BagPatch) {
  return bagUpdate(state, { patch });
}

const presets: ShellPorts["presets"] = {
  labels: PRESET_LABELS,
  notes: PRESET_NOTES,
  bag: presetBag,
  repair: repairBag,
  resize: resizeBag,
  hints: bagFixHints,
  mechanics: bagMechanics,
  suggestions: customSuggestions,
};

test("a recommended preset applies through the production bag command as a legal bag", () => {
  for (const count of [5, 7]) {
    const state = createGame(count);
    const preset = presetBag("tb", count, 0);

    assert.ok(preset, "the Trouble Brewing preset exists");
    assert.equal(preset.valid, true);
    const result = apply(state, applyBagPatch(preset));

    assert.equal(result.ok, true, "bagUpdate accepts the preset patch");
    assert.equal(state.setup.roles.length, count);
    assert.deepEqual(setupErrors(state), [], `the ${count}-player preset is legal`);
  }
});

test("the recommended list reads production presets and custom suggestions", () => {
  const state = createGame(5);
  const official = recommendedEntries(state, presets, state.script.roles);

  assert.equal(official.entries.length, 3);
  assert.deepEqual(
    official.entries.map((entry) => entry.key),
    ["preset-0", "preset-1", "preset-2"],
  );
  assert.deepEqual(official.problems, []);

  const custom = createGame(5);
  custom.script = { ...custom.script, id: "custom-test", name: "Test" };
  const suggested = recommendedEntries(custom, presets, custom.script.roles);

  assert.equal(suggested.entries.length, 3);
  assert.deepEqual(suggested.problems, []);
});

test("custom script import reports official jinx status and applies through bagUpdate", () => {
  const text = JSON.stringify([
    { id: "_meta", name: "Jinx Party" },
    { id: "chef" },
    { id: "empath" },
    { id: "monk" },
    { id: "butler" },
    { id: "scarletwoman" },
    { id: "fanggu" },
  ]);

  const parsed = parseScript(text, [], "text", "Custom");

  if (!parsed.ok) assert.fail(parsed.error);

  const status = scriptStatus(parsed.script);

  assert.equal(status.support.jinxes.length, 1, "the imported script names its official jinx");
  assert.ok(status.compatibility.interactions.some((entry) => entry.id.startsWith("jinx:")));
  const state = createGame(5);
  const bag = rollBagForScript(parsed.script, state, 5, () => 0);
  const result = apply(state, buildScriptPatch(state, parsed.script, bag));

  assert.equal(result.ok, true);
  assert.equal(state.script.name, "Jinx Party");
  assert.deepEqual(setupErrors(state), []);
});

test("search filters roles by name, ability or id and refuses duplicate picks", () => {
  const state = createGame(5);

  const roles = [
    {
      id: "chef",
      name: "Chef",
      team: "townsfolk" as const,
      edition: "tb" as const,
      ability: "Learn pairs.",
    },
    {
      id: "imp",
      name: "Imp",
      team: "demon" as const,
      edition: "tb" as const,
      ability: "Kill one player.",
    },
  ];

  assert.equal(filterRoles(roles, "pairs").length, 1);
  assert.equal(filterRoles(roles, "IMP")[0]?.id, "imp");
  assert.deepEqual(
    groupRolesByTeam(filterRoles(roles, "")).map((group) => group.team),
    ["townsfolk", "demon"],
  );

  const added = toggleBagRole(state, "chef", false);
  assert.equal(added.outside, false);
  assert.equal(apply(state, added.patch).ok, true);
  const duplicateToggle = toggleBagRole(state, "chef", false);
  assert.equal(apply(state, duplicateToggle.patch).ok, true);
  assert.deepEqual(
    state.setup.roles,
    [],
    "toggling an existing role removes it instead of duplicating",
  );
  assert.equal(
    toggleBagRole(state, "pukka", false).outside,
    true,
    "an outside role is refused on official scripts",
  );
});

test("swap and reroll keep the production composition legal", () => {
  const state = createGame(5);
  const preset = presetBag("tb", 5, 0);

  assert.ok(preset);
  assert.equal(apply(state, applyBagPatch(preset)).ok, true);
  const from = state.setup.roles.find((id) => swapOptionsFor(state, id).length > 0);

  assert.ok(from, "a swappable role exists in the preset");
  const to = swapOptionsFor(state, from)[0];
  const patch = buildSwapPatch(state, from, to, () => 0);

  assert.ok(to && patch);
  assert.equal(apply(state, patch).ok, true);
  assert.ok(state.setup.roles.includes(to));
  assert.ok(!state.setup.roles.includes(from));
  assert.deepEqual(setupErrors(state), []);
});

test("clear and repair use production preset repair and engine errors", () => {
  const state = createGame(5);
  const preset = presetBag("tb", 5, 0);

  assert.ok(preset);
  assert.equal(apply(state, applyBagPatch(preset)).ok, true);
  const before = restoreBag(state);
  assert.equal(
    apply(state, {
      roles: [],
      bluffs: [],
      drunkShownId: null,
      lunaticShownId: null,
      evilTwinGoodId: null,
    }).ok,
    true,
  );
  assert.ok(setupErrors(state).length > 0, "an empty bag reports engine errors");

  const repaired = repairBag({
    count: state.setup.count,
    roles: state.setup.roles,
    pool: state.script.roles,
  });

  assert.ok(repaired);
  assert.equal(apply(state, repairPatch(repaired)).ok, true);
  assert.deepEqual(setupErrors(state), []);

  const undo = bagCommandPatch(state, before);
  assert.equal(apply(state, undo).ok, true);
  assert.deepEqual(state.setup.roles, before.roles);
});

test("saved bags and pools round-trip through production bagUpdate", () => {
  const state = createGame(5);
  const preset = presetBag("tb", 5, 0);

  assert.ok(preset);
  assert.equal(apply(state, applyBagPatch(preset)).ok, true);
  const entry = bagEntryFromState(state, { name: "Saved TB", isCustom: false });

  const saved = {
    ...entry,
    id: "bag-1",
    pool: entry.pool.slice(),
    roles: entry.roles.slice(),
    bluffs: entry.bluffs.slice(),
    updatedAt: "2026-01-01T00:00:00.000Z",
  };

  const fresh = createGame(5);
  const loaded = apply(fresh, loadBagPatch(fresh, saved, "Custom"));

  assert.equal(loaded.ok, true);
  assert.deepEqual(fresh.setup.roles, state.setup.roles);
  assert.deepEqual(setupErrors(fresh), []);

  const pool = poolEntryFromState("Saved pool", ["chef", "empath", "monk", "poisoner", "imp"], {
    id: "pool-1",
    name: "Saved pool",
    roles: [],
    updatedAt: "2026-01-01T00:00:00.000Z",
  });

  assert.equal(pool.id, "pool-1");

  const poolState = createGame(5);

  const poolLoaded = apply(
    poolState,
    loadPoolPatch(poolState, {
      id: "pool-1",
      name: "Saved pool",
      roles: ["chef", "empath", "monk", "poisoner", "imp"],
      updatedAt: "2026-01-01T00:00:00.000Z",
    }),
  );

  assert.equal(poolLoaded.ok, true);
  assert.equal(poolState.script.id, "custom-pool-1");
  assert.deepEqual(poolState.script.roles, ["chef", "empath", "monk", "poisoner", "imp"]);
});

test("production setOrder accepts the roster order and rejects an incomplete order", () => {
  const state = createGame(5);
  const reversed = state.order.slice().reverse();

  assert.equal(setOrder(state, { order: reversed }).ok, true);
  assert.deepEqual(state.order, reversed);
  const rejected = setOrder(state, { order: reversed.slice(0, -1) });

  assert.equal(rejected.ok, false);
  assert.equal(rejected.errorCode, "error.order");
});

test("engine setup errors render translated and keep their placeholder values", () => {
  const state = createGame(5);

  assert.equal(apply(state, { roles: ["chef", "empath", "monk", "poisoner"] }).ok, true);
  const errors = setupErrors(state);

  assert.ok(errors.length > 0);
  const size = errors.find((error) => error.code === "size");

  assert.ok(size, "the engine reports the bag size problem");

  for (const lang of ["ru", "en", "az"] as const) {
    setUiLang(lang);
    const text = setupProblemTextFor(state, size, seatTeamOf(state.script), (id) => id);

    assert.ok(text && text !== size.code, `${lang}: engine error is translated`);
    assert.doesNotMatch(text, /\{\w+\}/, `${lang}: no placeholder stays`);
  }

  setUiLang("ru");
});

test("Partitura setup copy exists in all three catalogs", () => {
  const keys = [
    "partitura.setupSeatOrder",
    "partitura.setupShuffle",
    "partitura.setupUseOrder",
    "partitura.setupOrderSaved",
    "partitura.setupModifiers",
    "partitura.setupRosterNote",
    "partitura.setupSearchEmpty",
  ];

  const missing = missingTranslations();
  const problems = translationProblems();

  for (const key of keys) {
    for (const lang of ["az", "en", "ru"] as const) {
      assert.equal(missing[lang].includes(key), false, `${lang}: ${key} exists`);
      assert.equal(
        problems.some((problem) => problem.endsWith(":" + key)),
        false,
      );
    }
  }

  for (const lang of ["ru", "en", "az"] as const) {
    setUiLang(lang);

    for (const key of keys) {
      const value = t(key);

      assert.ok(value && value !== key, `${lang}: ${key} resolves`);

      if (lang !== "ru")
        assert.doesNotMatch(value, /[А-Яа-яЁё]/, `${lang}: ${key} has no Russian literal`);
    }
  }

  setUiLang("ru");
});
