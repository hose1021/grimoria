import test from "node:test";
import assert from "node:assert/strict";
import { ALL_ROLES, bagErrors, isSupportedRole, randomBag, roleTeam } from "./rules.ts";
import type { Role, RoleId, Script } from "./types.ts";
import {
  SCHEMA_VERSION,
  createGame,
  exportGame,
  importGame,
  migrateV3,
  validateState,
} from "./state.ts";
import { autoSecrets, dealGame, setupErrors, startNight } from "../engine/index.ts";
import {
  AL_VS_AL_ROLES,
  CATFISHING_ROLES,
  CATFISHING_TRAVELLERS,
  CHATASTROPHE_ROLES,
  COMRADE_DEMON_ROLES,
  OFFICIAL_SCRIPTS,
  alVsAlScript,
  catfishingScript,
  chatastropheScript,
  comradeDemonScript,
  parseScript,
  troubleBrewingScript,
} from "./scripts.ts";
import { scriptRunsAutomatically } from "./script-definition.ts";
import { roleSupport, scriptSupport } from "./support.ts";

const CATALOG: Role[] = ALL_ROLES.map((id) => ({
  id,
  name: id,
  team: roleTeam(id)!,
  edition: "tb",
}));

CATALOG.push({ id: "po", name: "Po", team: "demon", edition: "bmr" });

CATALOG.push({ id: "clockmaker", name: "Clockmaker", team: "townsfolk", edition: "snv" });

CATALOG.push({ id: "kazali", name: "Kazali", team: "demon", edition: "tb" });

CATALOG.push({ id: "scapegoat", name: "Scapegoat", team: "traveller", edition: "tb" });

const SCRIPT_ROLES = [
  "chef",
  "empath",
  "undertaker",
  "monk",
  "slayer",
  "soldier",
  "ravenkeeper",
  "mayor",
  "poisoner",
  "imp",
];

const SEVEN = ["chef", "empath", "undertaker", "monk", "slayer", "poisoner", "imp"];
const BLUFFS = ["soldier", "ravenkeeper", "mayor"];

function customScript(roles: RoleId[] = SCRIPT_ROLES): Script {
  return {
    id: "custom-test",
    name: "Test Script",
    edition: "custom",
    source: "file",
    roles: roles.slice(),
  };
}

test("bundled scripts list every playable scenario, including the released Al vs Al script", () => {
  assert.deepEqual(
    OFFICIAL_SCRIPTS.map((entry) => entry.id),
    ["tb", "bmr", "snv", "alvsal", "chatastrophe", "comradedemon", "catfishing"],
  );

  for (const id of ["tb", "bmr", "snv", "alvsal", "chatastrophe", "comradedemon", "catfishing"]) {
    assert.equal(OFFICIAL_SCRIPTS.find((entry) => entry.id === id)!.supported, true);
  }

  assert.equal(OFFICIAL_SCRIPTS.find((entry) => entry.id === "snv")!.roleCount, 25);
  const alsa = OFFICIAL_SCRIPTS.find((entry) => entry.id === "alvsal")!;
  assert.equal(alsa.name, "AL VS AL 2.3");
  assert.equal(alsa.roleCount, 24);
  assert.equal(alsa.status, undefined, "the scenario is released");
  const chat = OFFICIAL_SCRIPTS.find((entry) => entry.id === "chatastrophe")!;
  assert.equal(chat.name, "Chatastrophe");
  assert.equal(chat.author, "TieGuyTravis");
  assert.equal(chat.roleCount, 12);
  assert.equal(chat.status, undefined);
  const comrade = OFFICIAL_SCRIPTS.find((entry) => entry.id === "comradedemon")!;
  assert.equal(comrade.name, "Comrade Demon");
  assert.equal(comrade.author, "Zets");
  assert.equal(comrade.roleCount, 13);
  assert.equal(comrade.status, undefined);
  const catfishing = OFFICIAL_SCRIPTS.find((entry) => entry.id === "catfishing")!;
  assert.equal(catfishing.name, "Catfishing");
  assert.equal(catfishing.author, "Emily");
  assert.equal(catfishing.roleCount, 25);
  assert.equal(catfishing.status, undefined, "the scenario is released");
});

test("the bundled Catfishing scenario carries its roster and Travellers", () => {
  const script = catfishingScript();
  assert.equal(script.id, "catfishing");
  assert.equal(script.name, "Catfishing");
  assert.equal(script.author, "Emily");
  assert.equal(script.edition, "custom");
  assert.equal(script.manualOnly, undefined);
  assert.deepEqual(script.roles, CATFISHING_ROLES);
  assert.deepEqual(script.travellers, CATFISHING_TRAVELLERS);
  assert.equal(CATFISHING_ROLES.length, 25);
  assert.equal(scriptRunsAutomatically(script), true);
});

test("the bundled community scenarios carry their rosters as automated host-choice scripts", () => {
  const chat = chatastropheScript();
  assert.equal(chat.id, "chatastrophe");
  assert.equal(chat.name, "Chatastrophe");
  assert.equal(chat.author, "TieGuyTravis");
  assert.equal(chat.edition, "custom");
  assert.equal(chat.manualOnly, undefined);
  assert.deepEqual(chat.roles, CHATASTROPHE_ROLES);
  assert.equal(CHATASTROPHE_ROLES.length, 12);
  assert.deepEqual(chat.fabled, ["sentinel"]);
  assert.equal(roleSupport("sentinel").status, "implemented");
  assert.equal(roleSupport("sentinel").level, "requires-storyteller-choice");
  assert.equal(scriptRunsAutomatically(chat), true);
  assert.equal(scriptSupport(chat.roles).counts.unsupported, 0);
  assert.equal(scriptSupport(chat.roles).counts["requires-storyteller-choice"], 9);

  const comrade = comradeDemonScript();
  assert.equal(comrade.id, "comradedemon");
  assert.equal(comrade.name, "Comrade Demon");
  assert.equal(comrade.author, "Zets");
  assert.equal(comrade.edition, "custom");
  assert.equal(comrade.manualOnly, undefined);
  assert.deepEqual(comrade.roles, COMRADE_DEMON_ROLES);
  assert.equal(COMRADE_DEMON_ROLES.length, 13);
  assert.deepEqual(comrade.fabled, ["sentinel", "revolutionary"]);
  assert.equal(roleSupport("revolutionary").status, "implemented");
  assert.equal(roleSupport("revolutionary").level, "requires-storyteller-choice");
  assert.equal(comrade.roles.includes("sentinel"), false, "a Fabled stays out of the bag");
  assert.equal(comrade.roles.includes("revolutionary"), false, "a Fabled stays out of the bag");
  assert.equal(scriptRunsAutomatically(comrade), true);
  assert.equal(scriptSupport(comrade.roles).counts.unsupported, 0);
  assert.equal(scriptSupport(comrade.roles).counts["requires-storyteller-choice"], 7);
});

test("bundled sandbox scenarios deal their printed composition shifts", () => {
  const chat = createGame(5);
  chat.script = chatastropheScript();
  chat.scriptId = chat.script.id;
  chat.setup.roles = ["highpriestess", "savant", "lunatic", "cerenovus", "lleech"];
  chat.setup.bluffs = [];
  chat.setup.lunaticShownId = "lleech";
  assert.deepEqual(setupErrors(chat), [], "Sentinel's extra Outsider is legal");
  assert.equal(dealGame(chat).ok, true);
  assert.deepEqual(validateState(chat), []);
  assert.equal(startNight(chat).ok, true);
  assert.ok(
    chat.night.queue.some((step) => step.roleId === "lleech"),
    "the scenario builds automatic night steps",
  );

  const comrade = createGame(5);
  comrade.script = comradeDemonScript();
  comrade.scriptId = comrade.script.id;
  comrade.setup.roles = ["noble", "investigator", "empath", "spy", "marionette"];
  comrade.setup.bluffs = [];
  comrade.setup.revolutionaryManual = true;
  comrade.setup.marionetteShownId = "dreamer";
  comrade.setup.info.investigator = {
    roleId: "spy",
    pair: ["2", "3"],
    matchIndex: 1,
  };
  assert.deepEqual(setupErrors(comrade), [], "Lil' Monsta's +1 Minion is legal");
  assert.equal(
    dealGame(comrade, {
      assignment: {
        1: "noble",
        2: "investigator",
        3: "empath",
        4: "spy",
        5: "marionette",
      },
    }).ok,
    true,
  );
  assert.deepEqual(validateState(comrade), []);
  autoSecrets(comrade);
  assert.equal(startNight(comrade).ok, true);
  assert.ok(
    comrade.night.queue.some((step) => step.roleId === "lilmonsta"),
    "the scenario builds automatic night steps",
  );
  assert.equal(
    Object.values(comrade.players).some((player) => player.roleId === "lilmonsta"),
    false,
    "Lil' Monsta is a token, not a player role",
  );
});

test("the bundled Al vs Al scenario carries the 24-role roster", () => {
  const script = alVsAlScript();
  assert.equal(script.name, "AL VS AL 2.3");
  assert.equal(script.author, "Ekin");
  assert.equal(script.roles.length, 24);
  assert.deepEqual(new Set(script.roles), new Set(AL_VS_AL_ROLES));

  for (const id of ["alhadikhia", "marionette", "banshee", "balloonist"]) {
    assert.equal(script.roles.includes(id), true, id + " is in the roster");
  }

  assert.equal(scriptRunsAutomatically(script), true);
});

test("the built-in Trouble Brewing script covers the full playable roster", () => {
  const script = troubleBrewingScript();
  assert.equal(script.id, "tb");
  assert.equal(script.edition, "tb");
  assert.deepEqual(script.roles, ALL_ROLES);
  script.roles.pop();
  assert.equal(troubleBrewingScript().roles.length, ALL_ROLES.length);
});

test("parses the official script tool JSON and keeps its meta name and author (SYS-SCRIPTS-01)", () => {
  const text = JSON.stringify([
    { id: "_meta", name: "Test Script", author: "Tester" },
    ...ALL_ROLES.map((id) => ({ id })),
  ]);

  const result = parseScript(text, CATALOG, "url");

  if (!result.ok) assert.fail(result.error);
  assert.equal(result.script.name, "Test Script");
  assert.equal(result.script.author, "Tester");
  assert.equal(result.script.source, "url");
  assert.deepEqual(result.script.roles, ALL_ROLES);
  assert.match(result.script.id, /^custom-/);
});

test("accepts plain role ids and object scripts", () => {
  const text = JSON.stringify(ALL_ROLES);
  const plain = parseScript(text, CATALOG, "clipboard");

  if (!plain.ok) assert.fail(plain.error);
  assert.deepEqual(plain.script.roles, ALL_ROLES);

  const object = parseScript(
    JSON.stringify({
      _meta: { name: "Object Script" },
      roles: ALL_ROLES.map((id) => ({ id })),
    }),
    CATALOG,
    "text",
  );

  if (!object.ok) assert.fail(object.error);
  assert.equal(object.script.name, "Object Script");
});

test("rejects unknown, unsupported and traveller-only additions and accepts a mixed pool (SYS-SCRIPTS-02, SYS-SCRIPTS-03)", () => {
  const unknown = parseScript(
    JSON.stringify([
      { id: "_meta", name: "X" },
      ...SEVEN.map((id) => ({ id })),
      { id: "notarole" },
    ]),
    CATALOG,
  );

  if (unknown.ok) assert.fail("an unknown role must be rejected");
  assert.equal(unknown.code, "unknown");
  assert.deepEqual(unknown.unknown, ["notarole"]);
  assert.deepEqual(unknown.knownUnsupported, []);
  assert.match(unknown.error, /notarole/);

  const foreign = parseScript(
    JSON.stringify([...SEVEN.map((id) => ({ id })), { id: "kazali" }]),
    CATALOG,
  );

  if (!foreign.ok) assert.fail("an official character outside the 72 becomes sandbox data");
  assert.equal(foreign.script.manualOnly, true);
  assert.ok(foreign.script.roles.includes("kazali"));
  assert.equal(foreign.script.characters?.kazali?.name, "Kazali");
  assert.equal(foreign.script.characters?.kazali?.team, "demon");

  const mixed = parseScript(
    JSON.stringify([...SEVEN.map((id) => ({ id })), { id: "po" }]),
    CATALOG,
  );

  if (!mixed.ok) assert.fail(mixed.error);
  assert.equal(mixed.script.edition, "custom");
  assert.ok(mixed.script.roles.includes("po"), "a mixed pool keeps every supported role");

  const travellersOnly = parseScript(
    JSON.stringify([...SEVEN.map((id) => ({ id })), { id: "scapegoat" }]),
    CATALOG,
  );

  if (!travellersOnly.ok) assert.fail(travellersOnly.error);
  assert.deepEqual(travellersOnly.travellers, ["scapegoat"]);
  assert.deepEqual(travellersOnly.script.roles, SEVEN);
});

test("rejects scripts that are too small or miss a required team", () => {
  const small = parseScript(JSON.stringify(["chef", "empath", "poisoner", "imp"]), CATALOG);

  if (small.ok) assert.fail("a four-player script must be rejected");
  assert.match(small.error, /пяти/);

  const noDemon = parseScript(
    JSON.stringify(["chef", "empath", "undertaker", "monk", "poisoner"]),
    CATALOG,
  );

  if (noDemon.ok) assert.fail("a script without a Demon must be rejected");
  assert.match(noDemon.error, /Демон/);

  const noMinion = parseScript(
    JSON.stringify(["chef", "empath", "undertaker", "monk", "imp"]),
    CATALOG,
  );

  if (noMinion.ok) assert.fail("a script without a Minion must be rejected");
  assert.match(noMinion.error, /Приспешник/);
});

test("the same script text produces a stable custom id", () => {
  const text = JSON.stringify([{ id: "_meta", name: "Stable" }, ...SEVEN.map((id) => ({ id }))]);
  const first = parseScript(text, CATALOG);
  const second = parseScript(text, CATALOG);

  if (!first.ok || !second.ok) assert.fail("the same script text must parse");
  assert.equal(first.script.id, second.script.id);

  const renamed = parseScript(
    JSON.stringify([{ id: "_meta", name: "Renamed" }, ...SEVEN.map((id) => ({ id }))]),
    CATALOG,
  );

  if (!renamed.ok) assert.fail(renamed.error);
  assert.notEqual(first.script.id, renamed.script.id);
});

test("random bags and validation stay inside a custom script pool", () => {
  const bag = randomBag(7, Math.random, SCRIPT_ROLES);
  assert.equal(bag.roles.length, 7);
  assert.ok(bag.roles.every((id) => SCRIPT_ROLES.includes(id)));
  assert.equal(bag.bluffs.length, 3);
  assert.ok(bag.bluffs.every((id) => SCRIPT_ROLES.includes(id) && !bag.roles.includes(id)));
  assert.deepEqual(
    bagErrors({
      count: 7,
      roles: bag.roles,
      bluffs: bag.bluffs,
      drunkShownId: bag.drunkShownId,
      pool: SCRIPT_ROLES,
    }),
    [],
  );
  assert.throws(() => randomBag(8, Math.random, SCRIPT_ROLES), /не хватает ролей/);

  const outside = bagErrors({
    count: 7,
    roles: SEVEN,
    bluffs: BLUFFS,
    pool: ALL_ROLES.filter((id) => !SEVEN.includes(id)),
  });

  assert.ok(outside.some((error) => error.code === "outside-script"));
});

test("a custom Trouble Brewing script deals and starts a night", () => {
  const state = createGame(7);
  state.script = customScript();
  state.scriptId = state.script.id;
  state.setup.roles = SEVEN.slice();
  state.setup.bluffs = BLUFFS.slice();
  assert.deepEqual(setupErrors(state), []);
  assert.deepEqual(validateState(state), []);

  const assignment: Record<string, RoleId> = {};
  state.order.forEach((id, index) => {
    assignment[id] = SEVEN[index];
  });
  assert.equal(dealGame(state, { assignment }).ok, true);
  const night = startNight(state);
  assert.equal(night.ok, true, JSON.stringify(night));
  assert.deepEqual(
    state.night.queue.map((step) => step.roleId || step.system),
    ["minioninfo", "demoninfo", "poisoner", "chef", "empath"],
  );
  assert.equal(importGame(exportGame(state)).ok, true);
});

test("state validation rejects roles outside the selected script", () => {
  const state = createGame(7);
  state.script = customScript();
  state.scriptId = state.script.id;
  state.players["1"].roleId = "chef";
  state.players["1"].shownRoleId = "chef";
  assert.deepEqual(validateState(state), []);
  state.script.roles = state.script.roles.filter((id) => id !== "chef");
  assert.ok(validateState(state).some((error) => /Invalid role/.test(error)));

  const foreign = createGame(7);
  foreign.script = customScript([...SCRIPT_ROLES, "kazali"]);
  foreign.scriptId = foreign.script.id;
  assert.ok(validateState(foreign).some((error) => /Unsupported script role/.test(error)));
});

test("v3 saves gain the Trouble Brewing script on migration", () => {
  const legacy = createGame(7);
  legacy.v = 3;
  legacy.scriptId = "tb";
  Reflect.deleteProperty(legacy, "script");
  assert.equal(validateState(legacy).length > 0, true);
  // SAFETY: the legacy fixture is an external record copied through JSON.
  const migrated = migrateV3(JSON.parse(JSON.stringify(legacy)) as ExternalRecord);
  assert.equal(migrated.v, SCHEMA_VERSION);
  assert.equal(migrated.script.id, "tb");
  assert.deepEqual(migrated.script.roles, ALL_ROLES);
  assert.deepEqual(validateState(migrated), []);
});

test("Trouble Brewing, Bad Moon Rising and Sects and Violets role ids are playable", () => {
  assert.equal(isSupportedRole("chef"), true);
  assert.equal(isSupportedRole("po"), true);
  assert.equal(isSupportedRole("clockmaker"), true);
  assert.equal(isSupportedRole("kazali"), false);
  assert.equal(isSupportedRole("scapegoat"), false);
});

test("an empty catalog still accepts implemented characters", () => {
  const parsed = parseScript(JSON.stringify(ALL_ROLES), []);

  if (!parsed.ok) assert.fail(parsed.error);
  assert.deepEqual(parsed.script.roles, ALL_ROLES);
  assert.deepEqual(parsed.travellers, []);

  const foreign = parseScript(JSON.stringify([...SEVEN, "kazali"]), []);

  if (foreign.ok) assert.fail("a known official character must be rejected");
  assert.equal(foreign.code, "unsupported");
  assert.deepEqual(foreign.knownUnsupported, ["kazali"]);
  assert.deepEqual(foreign.unknown, []);
  assert.match(foreign.error, /kazali/);
});
