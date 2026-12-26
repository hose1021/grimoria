import assert from "node:assert/strict";
import test from "node:test";

import { createGame } from "../../core/model/state.ts";
import {
  autoSecrets,
  completeStep,
  dealGame,
  endDay,
  endNight,
  execute as executeGame,
  nominate,
  openNominations,
  recordVotes,
  startNight,
} from "../../core/engine/index.ts";
import type { GameState } from "../../core/model/types.ts";
import { localizeLogText } from "./log-text.ts";
import { setUiLang, t } from "./strings.ts";

const ASSIGNMENT: Record<string, string> = {
  1: "washerwoman",
  2: "chef",
  3: "empath",
  4: "fortuneteller",
  5: "undertaker",
  6: "monk",
  7: "slayer",
  8: "poisoner",
  9: "spy",
  10: "imp",
};

function demoGame(): GameState {
  const game = createGame(10);
  for (const id of Object.keys(ASSIGNMENT)) game.players[id]!.name = `Player ${id}`;
  game.setup.count = 10;
  game.setup.roles = Object.values(ASSIGNMENT);
  game.setup.bluffs = ["soldier", "virgin", "ravenkeeper"];
  const dealt = dealGame(game, { assignment: ASSIGNMENT });
  assert.equal(dealt.ok, true, JSON.stringify(dealt));
  autoSecrets(game);
  game.setup.info.washerwoman = { roleId: "chef", pair: ["2", "1"], matchIndex: 0 };
  assert.equal(startNight(game).ok, true);
  const roleStep = (id: string) =>
    game.night.queue.find((step) => step.roleId === id && !step.done)!;
  const systemStep = (name: string) =>
    game.night.queue.find((step) => step.system === name && !step.done)!;
  const complete = (id: string, options: Record<string, unknown> = {}) => {
    const result = completeStep(game, roleStep(id).key, options);
    assert.equal(result.ok, true, `${id}: ${JSON.stringify(result)}`);
  };
  for (const name of ["minioninfo", "demoninfo"]) {
    const result = completeStep(game, systemStep(name).key, {});
    assert.equal(result.ok, true, `${name}: ${JSON.stringify(result)}`);
  }
  complete("poisoner", { targetIds: ["3"] });
  complete("washerwoman");
  complete("chef", { given: { kind: "number", value: 2 } });
  complete("empath", { given: { kind: "number", value: 1 } });
  complete("fortuneteller", { targetIds: ["1", "10"] });
  complete("spy");
  assert.equal(endNight(game).ok, true);
  assert.equal(openNominations(game).ok, true);
  assert.equal(nominate(game, "1", "9").ok, true);
  assert.equal(
    recordVotes(game, game.day.nominations[0]!.id, ["1", "2", "3", "4", "5", "6"]).ok,
    true,
  );
  assert.equal(executeGame(game, game.day.nominations[0]!.id).ok, true);
  assert.equal(endDay(game).ok, true);
  complete("poisoner", { targetIds: ["3"] });
  complete("monk", { targetIds: ["4"] });
  complete("imp", { targetIds: ["2"] });
  complete("empath", { given: { kind: "number", value: 1 } });
  complete("fortuneteller", { targetIds: ["1", "10"] });
  complete("undertaker", { given: { kind: "character", roleId: "spy", playerId: "9" } });
  assert.equal(endNight(game).ok, true);
  assert.equal(openNominations(game).ok, true);
  assert.equal(nominate(game, "1", "10").ok, true);
  assert.equal(
    recordVotes(game, game.day.nominations.at(-1)!.id, ["1", "3", "4", "5", "6", "7"]).ok,
    true,
  );
  assert.equal(executeGame(game, game.day.nominations.at(-1)!.id).ok, true);
  return game;
}

const roleName = (id: string | null | undefined) => (id ? `[${id}]` : "—");

test("demo engine logs localize into English and Azerbaijani", (ctx) => {
  const game = demoGame();
  ctx.after(() => setUiLang("ru"));
  for (const lang of ["en", "az"]) {
    setUiLang(lang);
    const lines = game.log.map((entry) => localizeLogText(entry, game, roleName));
    assert.ok(lines.length > 20, "the demo writes narrative log lines");
    for (const line of lines) {
      const text = [line.phase, line.title, line.detail].join(" | ");
      assert.doesNotMatch(text, /[А-Яа-яЁё]/, `${lang} line contains Russian: ${text}`);
    }
    const text = lines.map((line) => `${line.title} | ${line.detail}`).join("\n");
    assert.ok(text.includes(t("logSetupTitle")), `${lang}: setup line`);
    assert.ok(text.includes(t("logMinionInfo")), `${lang}: system info line`);
    assert.ok(text.includes(t("logMorningTitle", { number: 1 })), `${lang}: morning line`);
    assert.ok(text.includes(t("winnerGood")), `${lang}: winner line`);
  }
});

test("an unknown log line keeps its stored text and localized phase", () => {
  setUiLang("en");
  const line = localizeLogText(
    {
      id: "log-x",
      at: "2030-01-01T00:00:00.000Z",
      phase: "Ночь 1",
      kind: "game",
      title: "Хроника: проверка",
      detail: "Ночная запись.",
      playerId: null,
      secret: false,
    },
    { players: {}, winner: null },
    roleName,
  );
  assert.equal(line.phase, "Night 1");
  assert.equal(line.title, "Хроника: проверка");
  assert.equal(line.detail, "Ночная запись.");
  setUiLang("ru");
});

test("Fisherman oral confirmation localizes only the explicit generic record", () => {
  const entry = {
    kind: "ability",
    phase: "День 1",
    title: "Рыбак: совет",
    detail: "Совет передан устно.",
    secret: true,
  } as const;
  for (const lang of ["ru", "en", "az"]) {
    setUiLang(lang);
    const line = localizeLogText(
      entry as Parameters<typeof localizeLogText>[0],
      {},
      (id) => id ?? "",
    );
    assert.equal(line.title, t("fishermanLogTitle"));
    assert.equal(line.detail, t("fishermanOralRecorded"));
    const note = localizeLogText(
      { ...entry, detail: "A real optional note" } as Parameters<typeof localizeLogText>[0],
      {},
      (id) => id ?? "",
    );
    assert.equal(note.detail, "A real optional note");
  }
  setUiLang("ru");
});
