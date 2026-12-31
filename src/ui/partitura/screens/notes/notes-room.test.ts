import test from "node:test";
import assert from "node:assert/strict";
import { createGameStore } from "../../../../application/store/create-game-store.ts";
import type { GameStore } from "../../../../application/store/create-game-store.ts";
import type { StorePorts } from "../../../../application/ports/index.ts";
import { createNotesDraft } from "../../../notes-draft.ts";
import { appendNoteCard, removeNoteCard, replaceNoteCard, splitNoteCards } from "./notes-cards.ts";

const KEY = "pg.game.v4";

function memoryStorage() {
  const values = new Map<string, string>();

  return {
    fail: false,
    values,
    read: () => {
      const raw = values.get(KEY);

      return raw === undefined ? null : JSON.parse(raw);
    },
    readRaw: () => values.get(KEY) ?? null,
    write(text: string) {
      if (this.fail) throw new Error("quota exceeded");
      values.set(KEY, text);
    },
    remove() {
      values.delete(KEY);
    },
    backup: () => null,
    watch: () => () => {},
  };
}

let sequence = 0;
let tick = 0;

function ports(storage = memoryStorage()): StorePorts {
  return {
    storage,
    clock: { now: () => new Date(Date.parse("2026-11-11T12:00:00.000Z") + ++tick * 1000) },
    ids: { next: (prefix = "cmd") => `${prefix}-${++sequence}` },
    random: { seed: () => 12345 },
  };
}

function send(game: GameStore, input: Parameters<GameStore["prepare"]>[0]): string {
  const prepared = game.prepare(input);

  if (!prepared.ok) throw new Error(prepared.reason);

  return game.dispatch(prepared.command).status;
}

function notesRoom() {
  const storage = memoryStorage();
  const game = createGameStore(ports(storage));
  const notes = createNotesDraft(() => game.getSnapshot().state);

  const commit = (text: string) =>
    send(game, { type: "setNotes", payload: { notes: text } }) === "allowed";

  return { storage, game, notes, commit };
}

test("a pending story note flushes through setNotes and rides the backup export", () => {
  const { storage, game, notes, commit } = notesRoom();

  notes.edit("first note");
  assert.equal(game.state.notes, "", "typing does not dispatch until the pause or flush");
  assert.equal(notes.flush(commit), true);
  assert.equal(game.state.notes, "first note");
  assert.equal(JSON.parse(storage.readRaw()!).notes, "first note");

  notes.edit("pending note");
  const exported = JSON.parse(game.exportGame(notes.read()));
  assert.equal(exported.game.notes, "pending note", "the export carries the pending text");
  assert.equal(game.state.notes, "first note", "exporting does not commit the draft");
  assert.equal(notes.read(), "pending note");

  storage.fail = true;
  assert.equal(notes.flush(commit), false, "a failed save keeps the draft for a retry");
  assert.equal(game.state.notes, "first note");
  assert.equal(notes.read(), "pending note");
  storage.fail = false;
  assert.equal(notes.flush(commit), true);
  assert.equal(game.state.notes, "pending note");
  assert.equal(JSON.parse(storage.readRaw()!).notes, "pending note");
});

test("note cards split production paragraphs and rebuild the same string on edits", () => {
  const legacy = "first note\nline two\n\nsecond note";

  assert.deepEqual(splitNoteCards(legacy), ["first note\nline two", "second note"]);
  assert.equal(appendNoteCard(legacy, "third"), legacy + "\n\nthird");
  assert.equal(replaceNoteCard(legacy, 1, "changed"), "first note\nline two\n\nchanged");
  assert.equal(removeNoteCard(legacy, 0), "second note");
  assert.equal(appendNoteCard("", "only"), "only");
  assert.deepEqual(splitNoteCards(""), []);

  // One legacy note without a blank line stays one intact card.
  const single = "everything the host wrote";
  assert.deepEqual(splitNoteCards(single), [single]);
  assert.equal(replaceNoteCard(single, 0, single), single);
});

test("a new game clears production notes and the room writes no partitura or intel storage", () => {
  const { storage, game, notes, commit } = notesRoom();

  notes.edit("before reset");
  assert.equal(notes.flush(commit), true);
  assert.equal(send(game, { type: "newGame", payload: { count: 7 } }), "allowed");
  assert.equal(game.state.notes, "");
  assert.equal(notes.read(), "", "a reset supersedes the pending draft");
  assert.equal(JSON.parse(storage.readRaw()!).notes, "");

  notes.edit("typed right before reset");
  assert.equal(send(game, { type: "newGame", payload: { count: 7 } }), "allowed");
  assert.equal(notes.read(), "", "a pending draft from the previous game is dropped");
  assert.deepEqual([...storage.values.keys()], [KEY]);
  assert.equal(
    [...storage.values.keys()].some((key) => key.startsWith("partitura.")),
    false,
    "notes never create a partitura.notes.v1 store",
  );
});
