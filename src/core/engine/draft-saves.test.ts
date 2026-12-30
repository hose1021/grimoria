// Journals captured from the two draft identities: tb-bmr-snv-2026-12-06
// (PR #626) and tb-bmr-snv-2026-12-06.11 (the #647 head at 4bc545c0). The
// full build is .12. One number, .11, also named the local #629 merge; its
// journal must be refused, not guessed, and the source file must stay as it is.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { GameState } from "../model/types.ts";
import { createGame, importGame } from "../model/state.ts";
import { canonicalState } from "./command-state.ts";
import { applyCommand } from "./index.ts";
import { journalIntegrity } from "./import-integrity.ts";
import { replay } from "./replay.ts";
import {
  FULL_RULESET_VERSION,
  RULE_FOLLOWUPS_RULESET_VERSION,
  GOON_ALIGNMENT_RULESET_VERSION,
  MOONCHILD_ANNOUNCEMENT_RULESET_VERSION,
  GODFATHER_RETURN_CARD_RULESET_VERSION,
  LIBRARIAN_WAKE_ZERO_RULESET_VERSION,
  LATE_TWIN_WIN_RULESET_VERSION,
  SEAMSTRESS_REGISTRATION_RULESET_VERSION,
  REGISTERED_DEAD_NOMINATOR_RULESET_VERSION,
  SV_MAYOR_REDIRECT_RULESET_VERSION,
  SAVANT_VISIT_HISTORY_RULESET_VERSION,
  JUGGLER_HOLDER_DAY_RULESET_VERSION,
  BORROWED_MINSTREL_RULESET_VERSION,
  RULESET_VERSION,
  SV_COMMAND_CONTRACTS_RULESET_VERSION,
  TOKEN_REVEALS_RULESET_VERSION,
} from "./command-versions.ts";

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));

// SAFETY: the checked fixture manifest lists each draft save with these fields.
const MANIFEST = JSON.parse(
  readFileSync(ROOT + "fixtures/persistence/draft-saves.json", "utf8"),
) as {
  saves: Array<{
    id: string;
    path: string;
    rulesetVersion: string;
    capturedFrom: string;
    status: "compatible" | "incompatible";
    reason: string;
  }>;
};

function load(entry: { path: string }) {
  const text = readFileSync(ROOT + entry.path, "utf8");
  const imported = importGame(text);

  if (!imported.ok) throw new Error(imported.error);
  assert.equal(imported.ok, true, entry.path);

  return { text, state: imported.state };
}

test("new games combine the mixed-script and day-action fixes and keep earlier ruleset identities readable", () => {
  assert.equal(RULESET_VERSION, "tb-bmr-snv-2026-12-30.2");
  assert.equal(BORROWED_MINSTREL_RULESET_VERSION, "tb-bmr-snv-2026-12-11.1");
  assert.equal(JUGGLER_HOLDER_DAY_RULESET_VERSION, "tb-bmr-snv-2026-12-11");
  assert.equal(SAVANT_VISIT_HISTORY_RULESET_VERSION, "tb-bmr-snv-2026-12-10.1");
  assert.equal(SV_MAYOR_REDIRECT_RULESET_VERSION, "tb-bmr-snv-2026-12-10");
  assert.equal(REGISTERED_DEAD_NOMINATOR_RULESET_VERSION, "tb-bmr-snv-2026-12-06.23");
  assert.equal(SEAMSTRESS_REGISTRATION_RULESET_VERSION, "tb-bmr-snv-2026-12-06.22");
  assert.equal(LATE_TWIN_WIN_RULESET_VERSION, "tb-bmr-snv-2026-12-06.21");
  assert.equal(LIBRARIAN_WAKE_ZERO_RULESET_VERSION, "tb-bmr-snv-2026-12-06.20");
  assert.equal(GODFATHER_RETURN_CARD_RULESET_VERSION, "tb-bmr-snv-2026-12-06.19");
  assert.equal(MOONCHILD_ANNOUNCEMENT_RULESET_VERSION, "tb-bmr-snv-2026-12-06.18");
  assert.equal(GOON_ALIGNMENT_RULESET_VERSION, "tb-bmr-snv-2026-12-06.17");
  assert.equal(RULE_FOLLOWUPS_RULESET_VERSION, "tb-bmr-snv-2026-12-06.16");
  assert.equal(FULL_RULESET_VERSION, "tb-bmr-snv-2026-12-06.12");
});

test("both draft identities are kept apart: .12-06 is the token reveal, .11 is the #630 contracts", () => {
  assert.equal(TOKEN_REVEALS_RULESET_VERSION, "tb-bmr-snv-2026-12-06");
  assert.equal(SV_COMMAND_CONTRACTS_RULESET_VERSION, "tb-bmr-snv-2026-12-06.11");
  assert.notEqual(TOKEN_REVEALS_RULESET_VERSION, SV_COMMAND_CONTRACTS_RULESET_VERSION);
  assert.notEqual(SV_COMMAND_CONTRACTS_RULESET_VERSION, FULL_RULESET_VERSION);
});

test("every compatible draft journal replays to its captured state", () => {
  for (const entry of MANIFEST.saves.filter((save) => save.status === "compatible")) {
    const { state } = load(entry);
    assert.equal(state.journal?.entries.at(-1)?.rulesetVersion, entry.rulesetVersion, entry.id);
    assert.equal(journalIntegrity(state), null, entry.id + " has no integrity failure");
    const replayed = replay(state.journal!);
    assert.equal(replayed.ok, true, entry.id + ": " + (replayed.ok ? "" : replayed.error));

    if (!replayed.ok) continue;
    assert.deepEqual(canonicalState(replayed.state), canonicalState(state), entry.id);
  }
});

test("the .11 journal recorded with the #629 rules is refused, not migrated", () => {
  const entry = MANIFEST.saves.find((save) => save.status === "incompatible");
  assert.ok(entry, "the manifest names the incompatible draft save");
  const { text, state } = load(entry);

  if (entry.rulesetVersion === SV_COMMAND_CONTRACTS_RULESET_VERSION) {
    assert.equal(
      state.journal?.entries.every(
        (candidate) => candidate.rulesetVersion === SV_COMMAND_CONTRACTS_RULESET_VERSION,
      ),
      true,
      "the captured journal is really recorded at .11",
    );
  }

  const integrity = journalIntegrity(state);
  assert.ok(integrity, "the ambiguous journal is refused");
  assert.match(integrity, /tb-bmr-snv-2026-12-06\.11/);
  assert.match(integrity, /несовместимых/);
  assert.match(integrity, /Исходный файл не изменён/);
  assert.ok(integrity.includes(RULESET_VERSION), "the message names the current version");

  const replayed = replay(state.journal!);

  const same =
    replayed.ok &&
    JSON.stringify(canonicalState(replayed.state)) === JSON.stringify(canonicalState(state));

  assert.equal(same, false, "the recorded #629 order is not the .11 (#630) order");
  assert.equal(readFileSync(ROOT + entry.path, "utf8"), text, "the source file is unchanged");
});

test("importing the ambiguous draft through a command rejects it and leaves the game unchanged", () => {
  const entry = MANIFEST.saves.find((save) => save.status === "incompatible")!;
  const incompatible = readFileSync(ROOT + entry.path, "utf8");
  const live = createGame(8);
  const before = canonicalState(live);

  const result = applyCommand(live, {
    id: "draft-import-incompatible",
    type: "importGame",
    payload: { text: incompatible },
    at: "2026-12-06T20:00:00.000Z",
    rulesetVersion: RULESET_VERSION,
  });

  assert.equal(result.status, "rejected", JSON.stringify(result));
  assert.match(JSON.stringify(result), /tb-bmr-snv-2026-12-06\.11/);
  assert.deepEqual(canonicalState(live), before, "the live game is not replaced");
  assert.equal(readFileSync(ROOT + entry.path, "utf8"), incompatible, "the file is unchanged");
});

test("the actual isolated Goblin .2 journal is refused without rewriting the source or live game", () => {
  const entry = MANIFEST.saves.find((save) => save.id === "goblin-isolated-25-2")!;
  const { text, state } = load(entry);
  assert.equal(state.players["5"].roleId, "marionette");
  assert.equal(state.players["2"].used.lilmonstaHolder, true);
  assert.ok(
    state.journal?.entries.every((command) => command.rulesetVersion === entry.rulesetVersion),
  );
  const invalid = replay(state.journal!);
  assert.equal(invalid.ok, false);

  if (!invalid.ok) assert.match(invalid.error, /2026-12-25\.2/);
  const live = createGame(8);
  const before = canonicalState(live);

  const result = applyCommand(live, {
    id: "goblin-draft-import",
    type: "importGame",
    payload: { text },
    at: "2030-01-01T00:00:00Z",
    rulesetVersion: RULESET_VERSION,
  });

  assert.equal(result.status, "rejected");
  assert.match(JSON.stringify(result), /2026-12-25\.2/);
  assert.deepEqual(canonicalState(live), before);
  assert.equal(readFileSync(ROOT + entry.path, "utf8"), text);
});

test("the actual isolated Goblin .8 late-claim journal is refused without rewriting the source or live game", () => {
  const entry = MANIFEST.saves.find((save) => save.id === "goblin-isolated-25-8")!;
  const { text, state } = load(entry);
  assert.equal(state.day.voteCounts?.["1"], 3);
  assert.equal(state.players["1"].used.goblinClaimDay, state.day.number);
  assert.ok(
    state.journal?.entries.every((command) => command.rulesetVersion === entry.rulesetVersion),
  );
  const invalid = replay(state.journal!);
  assert.equal(invalid.ok, false);

  if (!invalid.ok) assert.match(invalid.error, /2026-12-25\.8/);
  const live = createGame(8);
  const before = canonicalState(live);

  const result = applyCommand(live, {
    id: "goblin-draft-8-import",
    type: "importGame",
    payload: { text },
    at: "2030-01-02T00:00:00Z",
    rulesetVersion: RULESET_VERSION,
  });

  assert.equal(result.status, "rejected");
  assert.match(JSON.stringify(result), /2026-12-25\.8/);
  assert.deepEqual(canonicalState(live), before);
  assert.equal(readFileSync(ROOT + entry.path, "utf8"), text);
});

test("the actual isolated Widow .3 journal is refused without rewriting the source or live game", () => {
  const entry = MANIFEST.saves.find((save) => save.id === "widow-isolated-25-3")!;
  const { text, state } = load(entry);
  assert.equal(state.night.queue.find((step) => step.roleId === "widow")?.result?.knowId, null);
  assert.ok(
    state.journal?.entries.every((command) => command.rulesetVersion === entry.rulesetVersion),
  );
  const invalid = replay(state.journal!);
  assert.equal(invalid.ok, false);

  if (!invalid.ok) assert.match(invalid.error, /2026-12-25\.3/);
  const live = createGame(8);
  const before = canonicalState(live);

  const result = applyCommand(live, {
    id: "widow-draft-import",
    type: "importGame",
    payload: { text },
    at: "2030-01-01T00:00:00Z",
    rulesetVersion: RULESET_VERSION,
  });

  assert.equal(result.status, "rejected");
  assert.match(JSON.stringify(result), /2026-12-25\.3/);
  assert.deepEqual(canonicalState(live), before);
  assert.equal(readFileSync(ROOT + entry.path, "utf8"), text);
});

test("the actual isolated Cannibal .4 journal is refused without rewriting the source or live game", () => {
  const entry = MANIFEST.saves.find((save) => save.id === "cannibal-isolated-25-4")!;
  const { text, state } = load(entry);
  assert.equal(state.players["9"].roleId, "chef");
  assert.equal(state.players["9"].team, "evil");
  assert.ok(state.effects.some((effect) => effect.cannibal && effect.active));
  assert.ok(
    state.journal?.entries.every((command) => command.rulesetVersion === entry.rulesetVersion),
  );
  const invalid = replay(state.journal!);
  assert.equal(invalid.ok, false);

  if (!invalid.ok) assert.match(invalid.error, /2026-12-25\.4/);
  const live = createGame(8);
  const before = canonicalState(live);

  const result = applyCommand(live, {
    id: "cannibal-draft-import",
    type: "importGame",
    payload: { text },
    at: "2030-01-01T00:00:00Z",
    rulesetVersion: RULESET_VERSION,
  });

  assert.equal(result.status, "rejected");
  assert.match(JSON.stringify(result), /2026-12-25\.4/);
  assert.deepEqual(canonicalState(live), before);
  assert.equal(readFileSync(ROOT + entry.path, "utf8"), text);
});

test("the actual isolated Sentinel .5 journal is refused without rewriting the source or live game", () => {
  const entry = MANIFEST.saves.find((save) => save.id === "sentinel-isolated-25-5")!;
  const { text, state } = load(entry);
  assert.ok(state.script.fabled?.includes("sentinel"));
  assert.equal(state.players["5"].roleId, "marionette");
  assert.equal(state.players["2"].used.lilmonstaHolder, true);
  assert.ok(
    state.journal?.entries.every((command) => command.rulesetVersion === entry.rulesetVersion),
  );
  const invalid = replay(state.journal!);
  assert.equal(invalid.ok, false);

  if (!invalid.ok) assert.match(invalid.error, /2026-12-25\.5/);
  const live = createGame(8);
  const before = canonicalState(live);

  const result = applyCommand(live, {
    id: "sentinel-draft-import",
    type: "importGame",
    payload: { text },
    at: "2030-01-01T00:00:00Z",
    rulesetVersion: RULESET_VERSION,
  });

  assert.equal(result.status, "rejected");
  assert.match(JSON.stringify(result), /2026-12-25\.5/);
  assert.deepEqual(canonicalState(live), before);
  assert.equal(readFileSync(ROOT + entry.path, "utf8"), text);
});

test("the actual isolated Widow .7 journal is refused without rewriting the source or live game", () => {
  const entry = MANIFEST.saves.find((save) => save.id === "widow-isolated-25-7")!;
  const text = readFileSync(ROOT + entry.path, "utf8");
  const { game: original } = JSON.parse(text);
  assert.ok(
    original.journal.entries.every(
      (command: { rulesetVersion: string }) => command.rulesetVersion === entry.rulesetVersion,
    ),
  );
  assert.equal(original.effects.find((effect: { widow?: boolean }) => effect.widow).active, true);
  const live = createGame(8);
  const before = canonicalState(live);

  const result = applyCommand(live, {
    id: "widow-draft-import-incompatible",
    type: "importGame",
    payload: { text },
    at: "2030-01-01T00:00:00Z",
    rulesetVersion: RULESET_VERSION,
  });

  assert.equal(result.status, "rejected", JSON.stringify(result));
  assert.match(JSON.stringify(result), /tb-bmr-snv-2026-12-25\.7/);
  assert.deepEqual(canonicalState(live), before);
  assert.equal(readFileSync(ROOT + entry.path, "utf8"), text);
});

test("the actual isolated Widow .16 manual revival journal is refused without changing source or live state", () => {
  const entry = MANIFEST.saves.find((save) => save.id === "widow-manual-revival-25-16")!;
  const text = readFileSync(ROOT + entry.path, "utf8");
  const { game: original } = JSON.parse(text);
  assert.equal(original.players["1"].alive, true);
  assert.equal(original.effects.find((effect: { widow?: boolean }) => effect.widow).active, true);
  assert.ok(
    original.journal.entries.every(
      (command: { rulesetVersion: string }) => command.rulesetVersion === entry.rulesetVersion,
    ),
  );
  const live = createGame(8);
  const before = canonicalState(live);

  const result = applyCommand(live, {
    id: "widow16-draft-import",
    type: "importGame",
    payload: { text },
    at: "2030-01-01T00:00:00Z",
    rulesetVersion: RULESET_VERSION,
  });

  assert.equal(result.status, "rejected");
  assert.match(JSON.stringify(result), /tb-bmr-snv-2026-12-25\.16/);
  assert.deepEqual(canonicalState(live), before);
  assert.equal(readFileSync(ROOT + entry.path, "utf8"), text);
});

test("actual isolated Revolutionary .6 rejects rather than reinterpret a sober false Empath answer", () => {
  const entry = MANIFEST.saves.find((save) => save.id === "revolutionary-isolated-25-6")!;
  const text = readFileSync(ROOT + entry.path, "utf8");
  // SAFETY: the fixture text is a serialized game snapshot.
  const original = JSON.parse(text).game as GameState;
  assert.equal(original.setup.revolutionary?.spent, undefined);
  const empath = original.night.queue.find((step) => step.roleId === "empath")!;
  assert.equal(empath.given?.value, 2);
  assert.ok(
    original.journal.entries.every((command) => command.rulesetVersion === entry.rulesetVersion),
  );
  const replayed = replay(original.journal);
  assert.equal(replayed.ok, false);

  const live = createGame(8),
    before = canonicalState(live);

  const result = applyCommand(live, {
    id: "revolutionary-draft-import",
    type: "importGame",
    payload: { text },
    at: "2030-01-01T00:00:00Z",
    rulesetVersion: RULESET_VERSION,
  });

  assert.equal(result.status, "rejected");
  assert.match(JSON.stringify(result), /tb-bmr-snv-2026-12-25\.6/);
  assert.deepEqual(canonicalState(live), before);
  assert.equal(readFileSync(ROOT + entry.path, "utf8"), text);
});
