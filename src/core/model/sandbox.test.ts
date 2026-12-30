import test from "node:test";
import assert from "node:assert/strict";
import { ALL_ROLES, BMR_ALL, SNV_ALL, bagCounts, compositionFor, roleTeam } from "./rules.ts";
import type { Role, RoleId, Script, ScriptCharacter } from "./types.ts";
import { createGame, exportGame, importGame, validateState } from "./state.ts";
import { parseScript, scriptCharacterRole } from "./scripts.ts";
import { applyCommand, dealGame, setupErrors, startNight } from "../engine/index.ts";
import { checkInvariants } from "../engine/command-state.ts";

function sandboxCharacter(id: RoleId, team: ScriptCharacter["team"], name = id): ScriptCharacter {
  return { id, name, team, ability: "Ability of " + name };
}

function catalogOf(
  entries: Array<{ id: string; name: string; team: Role["team"]; ability: string }>,
) {
  const roles: Role[] = [...ALL_ROLES, ...BMR_ALL, ...SNV_ALL].map((id) => ({
    id,
    name: id,
    team: roleTeam(id)!,
    edition: "tb",
  }));

  for (const entry of entries) {
    if (roles.some((role) => role.id === entry.id)) continue;
    roles.push({ ...entry, edition: "traveller" });
  }

  return roles;
}

const LUNAR_IDS = [
  "grandmother",
  "pixie",
  "sailor",
  "chambermaid",
  "mathematician",
  "innkeeper",
  "lycanthrope",
  "savant",
  "artist",
  "tealady",
  "magician",
  "mayor",
  "cannibal",
  "goon",
  "barber",
  "lunatic",
  "puzzlemaster",
  "godfather",
  "devilsadvocate",
  "spy",
  "assassin",
  "marionette",
  "nodashii",
  "zombuul",
  "vigormortis",
];

const LUNAR_CATALOG = catalogOf([
  {
    id: "pixie",
    name: "Pixie",
    team: "townsfolk",
    ability: "You start knowing one in-play Townsfolk.",
  },
  { id: "lycanthrope", name: "Lycanthrope", team: "townsfolk", ability: "Choose an alive player." },
  {
    id: "magician",
    name: "Magician",
    team: "townsfolk",
    ability: "The Demon thinks you are a Minion.",
  },
  {
    id: "cannibal",
    name: "Cannibal",
    team: "townsfolk",
    ability: "You have the ability of the executee.",
  },
  { id: "puzzlemaster", name: "Puzzlemaster", team: "outsider", ability: "One player is drunk." },
  { id: "marionette", name: "Marionette", team: "minion", ability: "You think you are good." },
  {
    id: "spiritofivory",
    name: "Spirit of Ivory",
    team: "fabled",
    ability: "One extra evil player.",
  },
  { id: "barista", name: "Barista", team: "traveller", ability: "A player becomes sober." },
  { id: "harlot", name: "Harlot", team: "traveller", ability: "Learn a character." },
  { id: "apprentice", name: "Apprentice", team: "traveller", ability: "Gain an ability." },
  { id: "beggar", name: "Beggar", team: "traveller", ability: "Vote with a token." },
  { id: "voudon", name: "Voudon", team: "traveller", ability: "Only you and the dead vote." },
]);

function lunarJson(): string {
  return JSON.stringify([
    { id: "_meta", name: "Lunar Eclipse", author: "Ekin" },
    ...LUNAR_IDS.map((id) => ({ id })),
    { id: "spiritofivory" },
    ...["barista", "harlot", "apprentice", "beggar", "voudon"].map((id) => ({ id })),
  ]);
}

function parseLunar() {
  const result = parseScript(lunarJson(), LUNAR_CATALOG, "url");

  if (!result.ok) assert.fail(result.error);

  return result;
}

test("a names-only script tool JSON imports as a manual sandbox with catalog data (SYS-SANDBOX-01)", () => {
  const result = parseLunar();
  assert.equal(result.script.name, "Lunar Eclipse");
  assert.equal(result.script.author, "Ekin");
  assert.equal(result.script.manualOnly, true);
  assert.equal(result.script.edition, "custom");
  assert.equal(result.script.roles.length, 25);

  const teamOf = (id: RoleId) =>
    result.script.characters?.[id]?.team ?? LUNAR_CATALOG.find((role) => role.id === id)?.team;

  assert.deepEqual(
    ["townsfolk", "outsider", "minion", "demon"].map(
      (team) => result.script.roles.filter((id) => teamOf(id) === team).length,
    ),
    [13, 4, 5, 3],
  );
  assert.deepEqual(result.travellers.sort(), [
    "apprentice",
    "barista",
    "beggar",
    "harlot",
    "voudon",
  ]);
  assert.deepEqual(result.script.travellers?.sort(), [
    "apprentice",
    "barista",
    "beggar",
    "harlot",
    "voudon",
  ]);
  assert.ok(!result.script.roles.includes("spiritofivory"), "a Fabled never enters the bag");
  assert.equal(result.script.characters?.spiritofivory?.team, "fabled");

  for (const id of ["pixie", "lycanthrope", "magician", "puzzlemaster"]) {
    assert.ok(result.script.characters?.[id], id + " is copied from the catalog");
    assert.ok(result.script.characters?.[id]?.ability, id + " keeps its ability");
  }

  assert.equal(result.script.characters?.cannibal, undefined, "an implemented role needs no copy");
  assert.equal(
    result.script.characters?.marionette,
    undefined,
    "an implemented role needs no copy",
  );
  assert.equal(result.script.characters?.barber, undefined, "an implemented role needs no copy");
  assert.equal(result.script.characters?.lunatic, undefined, "an implemented role needs no copy");
});

test("a full custom definition is accepted, an incomplete one is rejected with its id (SYS-SANDBOX-02)", () => {
  const accepted = parseScript(
    JSON.stringify([
      ...["chef", "empath", "monk", "poisoner", "imp"].map((id) => ({ id })),
      { id: "dreamweaver", name: "Dreamweaver", team: "townsfolk", ability: "Each night, dream." },
    ]),
    LUNAR_CATALOG,
  );

  if (!accepted.ok) assert.fail(accepted.error);
  assert.equal(accepted.script.manualOnly, true);
  assert.equal(accepted.script.characters?.dreamweaver?.name, "Dreamweaver");
  assert.ok(accepted.script.roles.includes("dreamweaver"));

  for (const broken of [
    { id: "nameless", team: "townsfolk", ability: "Text" },
    { id: "teammless", name: "No Team", ability: "Text" },
    { id: "abilityless", name: "No Ability", team: "townsfolk" },
    { id: "badteam", name: "Bad Team", team: "loric", ability: "Text" },
  ]) {
    const rejected = parseScript(
      JSON.stringify(["chef", "empath", "monk", "poisoner", "imp", broken]),
      LUNAR_CATALOG,
    );

    if (rejected.ok) assert.fail(broken.id + " must be rejected");
    assert.equal(rejected.code, "unknown");
    assert.ok(rejected.unknown.includes(broken.id));
    assert.match(rejected.error, new RegExp(broken.id));
  }
});

test("duplicate ids are refused with a clear reason (SYS-SANDBOX-03)", () => {
  const result = parseScript(
    JSON.stringify(["chef", "empath", "monk", "poisoner", "imp", "chef"]),
    LUNAR_CATALOG,
  );

  if (result.ok) assert.fail("a duplicate must be rejected");
  assert.equal(result.code, "script");
  assert.match(result.error, /chef/);
  assert.match(result.error, /Повтор/);
});

test("travellers stay out of the bag and a Fabled definition never becomes a seat (SYS-SANDBOX-04)", () => {
  const result = parseScript(
    JSON.stringify([
      ...["chef", "empath", "monk", "poisoner", "imp"].map((id) => ({ id })),
      { id: "wanderer", name: "Wanderer", team: "traveller", ability: "Travels." },
      { id: "rulekeeper", name: "Rulekeeper", team: "fabled", ability: "A rule." },
    ]),
    LUNAR_CATALOG,
  );

  if (!result.ok) assert.fail(result.error);
  assert.ok(result.travellers.includes("wanderer"));
  assert.ok(!result.script.roles.includes("wanderer"));
  assert.ok(!result.script.roles.includes("rulekeeper"));
  assert.equal(result.script.characters?.rulekeeper?.team, "fabled");
});

const CUSTOM_ROLES: RoleId[] = [
  ...Array.from({ length: 10 }, (_, index) => "t" + (index + 1)),
  "m1",
  "m2",
  "d1",
];

const CUSTOM_CHARACTERS: Record<RoleId, ScriptCharacter> = Object.fromEntries(
  CUSTOM_ROLES.map((id) => [
    id,
    sandboxCharacter(
      id,
      id.startsWith("t") ? "townsfolk" : id.startsWith("m") ? "minion" : "demon",
    ),
  ]),
);

function sandboxScript(roles: RoleId[]): Script {
  return {
    id: "custom-sandbox",
    name: "Sandbox",
    edition: "custom",
    source: "file",
    roles: roles.slice(),
    characters: structuredClone(CUSTOM_CHARACTERS),
    manualOnly: true,
  };
}

function sandboxGame(count: number, roles: RoleId[], bluffs: RoleId[]) {
  const game = createGame(count);
  game.script = sandboxScript(CUSTOM_ROLES);
  game.scriptId = game.script.id;
  game.setup.roles = roles.slice();
  game.setup.bluffs = bluffs.slice();

  return game;
}

function dealCustom(count: number) {
  const roles =
    count === 7
      ? ["t1", "t2", "t3", "t4", "t5", "m1", "d1"]
      : ["t1", "t2", "t3", "t4", "t5", "t6", "t7", "m1", "m2", "d1"];

  const unused = CUSTOM_ROLES.filter((id) => !roles.includes(id));
  const bluffs = unused.filter((id) => id.startsWith("t")).slice(0, 3);
  const game = sandboxGame(count, roles, bluffs);
  assert.deepEqual(setupErrors(game), [], JSON.stringify(setupErrors(game)));
  assert.deepEqual(validateState(game), []);
  const result = dealGame(game);
  assert.equal(result.ok, true, JSON.stringify(result));

  return game;
}

test("a sandbox bag deals to 7 and 10 players and keeps the team counters (SYS-SANDBOX-05)", () => {
  for (const count of [7, 10]) {
    const game = dealCustom(count);
    assert.equal(game.order.length, count);
    assert.equal(Object.keys(game.players).length, count);
    assert.ok(
      Object.values(game.players).every((player) =>
        game.script.roles.includes(player.roleId || ""),
      ),
    );
    const dealt = Object.values(game.players).map((player) => player.roleId!);
    const tags = CUSTOM_CHARACTERS;
    const teamOf = (id: RoleId) => tags[id]?.team ?? null;

    const counted = bagCounts(dealt, (id) => {
      const team = teamOf(id);

      return team && team !== "fabled" ? team : null;
    });

    const required = compositionFor(count, game.setup.roles)!;
    assert.deepEqual(counted, required);

    for (const player of Object.values(game.players)) {
      const team = CUSTOM_CHARACTERS[player.roleId || ""]?.team;
      const evil = team === "minion" || team === "demon";
      assert.equal(player.team, evil ? "evil" : "good", player.id);
    }
  }
});

test("export and import keep the sandbox definitions and dealt roles (SYS-SANDBOX-06)", () => {
  const game = dealCustom(10);
  const restored = importGame(exportGame(game));

  if (!restored.ok) assert.fail(restored.error);
  assert.deepEqual(restored.state.script, game.script);
  assert.deepEqual(validateState(restored.state), []);

  for (const id of game.order) {
    assert.equal(restored.state.players[id].roleId, game.players[id].roleId);
  }
});

test("state validation accepts a defined role and rejects an undeclared one (SYS-SANDBOX-07)", () => {
  const game = sandboxGame(5, ["t1", "t2", "t3", "m1", "d1"], []);
  game.players["1"].roleId = "t1";
  game.players["1"].shownRoleId = "t1";
  assert.deepEqual(validateState(game), []);
  assert.deepEqual(checkInvariants(game), []);

  game.players["1"].shownRoleId = "outsider-x";
  assert.ok(validateState(game).some((error) => /Invalid role/.test(error)));

  game.players["1"].shownRoleId = "imp";
  assert.ok(
    validateState(game).some((error) => /Invalid role/.test(error)),
    "a supported character outside the script is not a shown role",
  );
  assert.ok(checkInvariants(game).some((error) => /Показанная роль/.test(error)));

  game.script.characters!["outsider-x"] = sandboxCharacter("outsider-x", "outsider");
  game.players["1"].shownRoleId = "outsider-x";
  assert.ok(
    validateState(game).some((error) => /Invalid role/.test(error)),
    "a defined character outside the roster is not a shown role",
  );

  game.players["1"].shownRoleId = "t1";
  game.players["1"].roleId = "undeclared";
  assert.ok(validateState(game).some((error) => /Invalid role/.test(error)));

  const broken = sandboxGame(5, ["t1", "t2", "t3", "m1", "d1"], []);
  broken.script.characters!.t1!.ability = "";
  assert.ok(validateState(broken).some((error) => /Invalid script character/.test(error)));
});

test("official scripts keep their roster and support level (SYS-SANDBOX-08)", () => {
  const result = parseScript(JSON.stringify(ALL_ROLES), LUNAR_CATALOG);

  if (!result.ok) assert.fail(result.error);
  assert.equal(result.script.manualOnly, undefined);
  assert.equal(result.script.characters, undefined);
  assert.deepEqual(result.script.roles, ALL_ROLES);
});

test("a published character keeps its token and a homebrew one asks for none (SYS-SANDBOX-11)", () => {
  const parsed = parseLunar();
  assert.equal(scriptCharacterRole(parsed.script, "pixie")?.image, "assets/img/roles/pixie_g.webp");
  assert.equal(
    scriptCharacterRole(parsed.script, "spiritofivory")?.image,
    "assets/img/roles/spiritofivory.webp",
    "a Fabled token has no alignment suffix",
  );
  assert.equal(
    scriptCharacterRole(sandboxScript(CUSTOM_ROLES), "t1")?.image,
    undefined,
    "a homebrew character must not request a shipped asset",
  );
});

test("an official script cannot carry character definitions (SYS-SANDBOX-09)", () => {
  const state = createGame(7);
  state.script = {
    id: "tb",
    name: "Trouble Brewing",
    edition: "tb",
    roles: ALL_ROLES.slice(),
    characters: { chef: sandboxCharacter("chef", "townsfolk") },
  };
  assert.ok(
    validateState(state).some((error) => /Official scripts cannot carry/.test(error)),
    "a hand-built official script with definitions is rejected on load",
  );
  assert.ok(validateState(state).some((error) => /overrides an implemented role/.test(error)));

  const fabled = sandboxGame(5, ["t1", "t2", "t3", "m1", "d1"], []);
  fabled.script.roles = ["t1", "t2", "t3", "m1", "d1", "rulekeeper"];
  fabled.script.characters!.rulekeeper = sandboxCharacter("rulekeeper", "fabled");
  assert.ok(
    validateState(fabled).some((error) => /Unsupported script role/.test(error)),
    "a Fabled definition never occupies a seat",
  );

  const shadowed = sandboxGame(5, ["t1", "t2", "t3", "m1", "d1"], []);
  shadowed.script.characters!.chef = sandboxCharacter("chef", "townsfolk");
  assert.ok(
    validateState(shadowed).some((error) => /overrides an implemented role/.test(error)),
    "a definition cannot shadow an implemented character",
  );

  const game = createGame(7);

  const written = applyCommand(game, {
    id: "sandbox-official-script",
    type: "bagUpdate",
    payload: {
      patch: {
        script: {
          id: "tb",
          name: "Trouble Brewing",
          edition: "tb",
          roles: ALL_ROLES.slice(),
          characters: { chef: sandboxCharacter("chef", "townsfolk") },
        },
        count: 7,
        resetRoster: true,
        roles: [],
      },
    },
  });

  assert.equal(written.status, "rejected", JSON.stringify(written));
  assert.equal(game.script.id, "tb");
});

test("a sandbox script forces manual-only play with no night queue and no win check (SYS-SANDBOX-10)", () => {
  const game = createGame(7);

  const written = applyCommand(game, {
    id: "sandbox-manual-only",
    type: "bagUpdate",
    payload: {
      patch: {
        script: {
          id: "custom-sandbox",
          name: "Sandbox",
          edition: "custom",
          roles: CUSTOM_ROLES.slice(),
          characters: structuredClone(CUSTOM_CHARACTERS),
          manualOnly: false,
        },
        count: 7,
        resetRoster: true,
        roles: [],
      },
    },
  });

  assert.equal(written.status, "allowed", JSON.stringify(written));
  assert.equal(game.script.manualOnly, true, "definitions force the manual-only switch");

  const dealt = dealCustom(7);
  const night = startNight(dealt);
  assert.equal(night.ok, true, JSON.stringify(night));
  assert.deepEqual(dealt.night.queue, [], "a sandbox script builds no automatic queue");
  assert.equal(dealt.winner, null);
});
