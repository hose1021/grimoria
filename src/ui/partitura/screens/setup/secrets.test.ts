import test from "node:test";
import assert from "node:assert/strict";
import { createGame } from "../../../../core/model/state.ts";
import { troubleBrewingScript } from "../../../../core/model/scripts.ts";
import {
  bagUpdate,
  newGame,
  normalizeSecrets,
  setHerring,
  setOrder,
  setupInfo,
} from "../../../../core/engine/setup-commands.ts";
import { claimSeat, dealGame, secretsErrors, setupErrors } from "../../../../core/engine/setup.ts";
import { startNight } from "../../../../core/engine/night.ts";
import { requiredBluffs } from "../../../../core/model/rules.ts";
import { roleSupportEntries } from "../../../../core/model/support.ts";
import { presetBag } from "../../../../core/model/presets.ts";
import type { BagPatch } from "../../../../core/commands/contracts.ts";
import type { GameState } from "../../../../core/model/types.ts";
import { restoreBag } from "../../../bag-model.ts";
import { obligationDone } from "../../../screens/secrets-options.ts";
import { missingTranslations, setUiLang, t, translationProblems } from "../../../i18n/strings.ts";

function setupGame(count: number, roles: string[], bluffs: string[] = []): GameState {
  const state = createGame(count);
  state.script = troubleBrewingScript();
  state.scriptId = "tb";
  const result = bagUpdate(state, { patch: { count, resetRoster: true, roles, bluffs } });

  assert.equal(result.ok, true, JSON.stringify(result));

  return state;
}

function applyPatch(state: GameState, patch: BagPatch) {
  return bagUpdate(state, { patch });
}

test("five- and six-player bags require zero bluffs and refuse a bluff shuffle", () => {
  assert.equal(requiredBluffs(5), 0);
  assert.equal(requiredBluffs(6), 0);
  assert.equal(requiredBluffs(7), 3);
  assert.equal(presetBag("tb", 6, 0)?.bluffs.length, 0);

  const six = setupGame(6, ["chef", "empath", "fortuneteller", "butler", "poisoner", "imp"]);

  assert.deepEqual(setupErrors(six), []);
  const smallShuffle = applyPatch(six, { shuffleBluffs: "demon" });

  assert.equal(smallShuffle.ok, false);
  assert.match(JSON.stringify(smallShuffle), /bluffs-small-game/);

  const seven = setupGame(
    7,
    ["chef", "empath", "fortuneteller", "undertaker", "washerwoman", "poisoner", "imp"],
    [],
  );

  assert.equal(applyPatch(seven, { shuffleBluffs: "demon" }).ok, true);
  assert.equal(seven.setup.bluffs.length, 3);
});

test("a Drunk shown an information role records forDrunk and satisfies secretsErrors", () => {
  const state = setupGame(
    8,
    ["chef", "empath", "monk", "soldier", "virgin", "drunk", "poisoner", "imp"],
    ["librarian", "investigator", "undertaker"],
  );

  assert.equal(applyPatch(state, { drunkShownId: "washerwoman" }).ok, true);
  const dealt = dealGame(state);

  assert.equal(dealt.ok, true, JSON.stringify(dealt));

  const drunk = Object.values(state.players).find((player) => player.roleId === "drunk");
  const other = Object.values(state.players).find((player) => player.roleId === "chef");

  assert.ok(drunk && other);
  assert.equal(drunk.shownRoleId, "washerwoman");

  const missing = setupInfo(state, {
    roleId: "washerwoman",
    info: { roleId: "chef", pair: [drunk.id, other.id] },
  });

  assert.equal(missing.ok, true);
  assert.ok(secretsErrors(state).some((problem) => problem.code === "drunk-info"));

  const drunkInfo = setupInfo(state, {
    roleId: "washerwoman",
    info: { roleId: "chef", pair: [drunk.id, other.id], forDrunk: true },
  });

  assert.equal(drunkInfo.ok, true);
  assert.equal(state.setup.info.washerwoman?.forDrunk, true);
  assert.equal(
    secretsErrors(state).some((problem) => problem.code.startsWith("drunk-info")),
    false,
  );
});

test("the red herring accepts a good player and satisfies the engine obligation", () => {
  const state = setupGame(
    7,
    ["chef", "empath", "fortuneteller", "undertaker", "washerwoman", "poisoner", "imp"],
    ["librarian", "investigator", "monk"],
  );

  assert.equal(dealGame(state).ok, true);
  const players = Object.values(state.players);
  const teller = players.find((player) => player.roleId === "fortuneteller");
  const evil = players.find((player) => player.roleId === "poisoner");
  const good = players.find((player) => player.roleId === "chef");

  assert.ok(teller && evil && good);
  assert.equal(obligationDone("herring", secretsErrors(state)), false);
  assert.equal(setHerring(state, { playerId: evil.id }).ok, false);
  assert.equal(setHerring(state, { playerId: good.id }).ok, true);
  assert.equal(obligationDone("herring", secretsErrors(state)), true);
});

test("normalizeSecrets gives the Librarian the zero only when no Outsider is in play", () => {
  const noOutsider = setupGame(5, ["librarian", "chef", "empath", "poisoner", "imp"]);

  assert.equal(dealGame(noOutsider).ok, true);
  assert.equal(normalizeSecrets(noOutsider).ok, true);
  assert.deepEqual(noOutsider.setup.info.librarian, { zero: true, pair: [] });

  const withOutsider = setupGame(6, ["librarian", "chef", "empath", "butler", "poisoner", "imp"]);

  assert.equal(dealGame(withOutsider).ok, true);
  assert.equal(normalizeSecrets(withOutsider).ok, true);
  assert.equal(withOutsider.setup.info.librarian, null);
});

test("deal, claim, order and startNight follow the production setup flow", () => {
  const state = setupGame(6, ["chef", "empath", "soldier", "saint", "poisoner", "imp"]);

  assert.equal(dealGame(state).ok, true);
  assert.equal(state.phase, "deal");

  for (const id of state.order) {
    const claimed = claimSeat(state, id, "Player " + id);

    assert.equal(claimed.ok, true, JSON.stringify(claimed));
  }

  assert.equal(
    Object.values(state.players).every((player) => player.claimed),
    true,
  );
  assert.equal(setOrder(state, { order: state.order.slice().reverse() }).ok, true);
  assert.equal(state.phase, "seat");
  assert.equal(startNight(state).ok, true);
  assert.equal(state.phase, "night");
});

test("startNight refuses a missing secret before the first night", () => {
  const state = setupGame(
    7,
    ["chef", "empath", "fortuneteller", "undertaker", "washerwoman", "poisoner", "imp"],
    ["librarian", "investigator", "monk"],
  );

  assert.equal(dealGame(state).ok, true);
  assert.equal(setOrder(state, { order: state.order.slice() }).ok, true);
  const rejected = startNight(state);

  assert.equal(rejected.ok, false);
  assert.equal(state.phase, "seat");
  assert.match(JSON.stringify(rejected), /herring/);
});

test("reset uses newGame or a bagUpdate roster reset and keeps setup commands reachable", () => {
  const state = setupGame(7, presetBag("tb", 7, 0)!.roles, presetBag("tb", 7, 0)!.bluffs);

  assert.equal(dealGame(state).ok, true);
  assert.equal(state.phase, "deal");

  const reset = applyPatch(state, restoreBag(state));

  assert.equal(reset.ok, true);
  assert.equal(state.phase, "setup");
  assert.deepEqual(state.setup.roles, presetBag("tb", 7, 0)!.roles);
  assert.deepEqual(state.setup.bluffs, presetBag("tb", 7, 0)!.bluffs);
  assert.equal(state.players["1"]?.roleId, null);

  const fresh = newGame(state, { count: 6 });

  assert.equal(fresh.ok, true);
  assert.equal(state.phase, "setup");
  assert.equal(Object.keys(state.players).length, 6);
  assert.equal(state.setup.roles.length, 0);
});

test("Fabled exposes supported setup characters separately from manual markers", () => {
  const state = setupGame(5, ["chef", "empath", "soldier", "poisoner", "imp"]);

  assert.equal(applyPatch(state, { fabled: ["sentinel", "revolutionary"] }).ok, true);
  assert.deepEqual(state.setup.fabled, ["sentinel", "revolutionary"]);
  assert.equal(roleSupportEntries(["sentinel"])[0]?.status, "host-choice");
  assert.equal(roleSupportEntries(["revolutionary"])[0]?.status, "host-choice");
  assert.equal(roleSupportEntries(["angel"])[0]?.status, "unsupported");
  assert.equal(applyPatch(state, { fabled: ["sentinel", "sentinel"] }).ok, false);
  assert.equal(applyPatch(state, { fabled: ["not-a-fabled"] }).ok, false);
});

test("Partitura secrets and seat copy exists in all three catalogs", () => {
  const keys = [
    "partitura.secretsKicker",
    "partitura.secretsTitle",
    "partitura.secretsPanelTitle",
    "partitura.secretsLead",
    "partitura.secretsHostOnly",
    "partitura.secretsHostWarningTitle",
    "partitura.secretsHostWarning",
    "partitura.secretsBackBag",
    "partitura.secretsNextSeat",
    "partitura.secretsNextTitle",
    "partitura.secretsScenarioNote",
    "partitura.secretsPreDeal",
    "partitura.secretsNotDealt",
    "partitura.secretsAfterDeal",
    "partitura.secretsNoFortuneTeller",
    "partitura.secretsDrunkMask",
    "partitura.secretsDrunkMaskHint",
    "partitura.secretsDrunkNotInBag",
    "partitura.secretsNotRequired",
    "partitura.secretsBluffsHint",
    "partitura.secretsBluffsInBag",
    "partitura.secretsBluffSlot",
    "partitura.secretsChooseBluff",
    "partitura.secretsFirstNightTitle",
    "partitura.secretsFirstNightNone",
    "partitura.seatKicker",
    "partitura.seatStepsTitle",
    "partitura.seatBackBag",
    "partitura.seatNextSecrets",
    "partitura.seatPhaseSetup",
    "partitura.seatPhaseDeal",
    "partitura.seatPhaseSeat",
    "partitura.seatRing",
    "partitura.seatRingHint",
    "partitura.seatMoveUp",
    "partitura.seatMoveDown",
    "partitura.seatMoveUpSeat",
    "partitura.seatMoveDownSeat",
    "partitura.seatSelected",
    "partitura.seatSwapped",
    "partitura.seatMoved",
    "partitura.seatDealHint",
    "partitura.seatTitle",
    "partitura.seatLead",
    "partitura.seatLockedTitle",
    "partitura.seatLockedHint",
    "partitura.seatBackTable",
    "partitura.seatEmptyTitle",
    "partitura.seatEmptyHint",
    "partitura.seatBuildBag",
    "partitura.seatFlow",
    "partitura.seatNamesCount",
    "partitura.seatNamesDone",
    "partitura.seatSecretsReady",
    "partitura.seatSecretsPending",
    "partitura.backToSetup",
    "partitura.backToSetupConfirm",
    "partitura.resetConfirm",
    "partitura.dealConfirm",
    "partitura.fabledSupported",
    "partitura.fabledManual",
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
