// The public handoff port is the only bridge between the player screen and the
// game. Its snapshot and card never carry host state, hidden roles or the
// winner reason.
import test from "node:test";
import assert from "node:assert/strict";
import { createGame } from "../core/model/state.ts";
import { createPlayerHandoffPort } from "./player-handoff-port.ts";

test("the public handoff port exposes only whitelisted projections and no winner reason", () => {
  const state = createGame(7);
  state.players["1"].name = "Alice";
  state.players["1"].roleId = "imp";
  state.players["1"].shownRoleId = "chef";
  state.players["1"].notes = "host secret";
  state.bluffs = ["soldier"];
  state.notes = "host notes";
  state.winner = { team: "evil", reason: "secret reason", title: "secret title" };

  let snapshot = { state };
  const listeners = new Set<() => void>();
  const claims: Array<[string, string]> = [];

  const port = createPlayerHandoffPort({
    game: {
      subscribe(listener) {
        listeners.add(listener);

        return () => listeners.delete(listener);
      },
      getSnapshot: () => snapshot,
    },
    claimSeat: (playerId, name) => {
      claims.push([playerId, name]);

      return {
        status: "rejected",
        id: null,
        type: null,
        reason: "not now",
        errorCode: null,
        errors: null,
        persisted: false,
      };
    },
    roles: {
      byId: (id) =>
        id === "chef"
          ? { id, name: "Chef", team: "townsfolk", edition: "tb", ability: "Learn pairs." }
          : null,
      image: (role) => `img/${role?.id ?? "none"}.webp`,
    },
    strings: { t: (key) => key, teamText: (team) => team },
    router: { path: (name) => `/${name ?? ""}`, go: () => {} },
  });

  const handoff = port.getSnapshot();
  assert.deepEqual(Object.keys(handoff).sort(), [
    "canChooseSide",
    "hasRoles",
    "seats",
    "session",
    "summary",
  ]);
  assert.deepEqual(Object.keys(port).sort(), [
    "cardFor",
    "claim",
    "getSnapshot",
    "goToSeats",
    "hasSideSeat",
    "recheck",
    "returnToTable",
    "setupPath",
    "sideSeat",
    "subscribe",
    "teamText",
    "translate",
  ]);
  assert.deepEqual(handoff.summary.winner, { team: "evil" });
  assert.deepEqual(handoff.seats[0], {
    id: "1",
    seat: 1,
    name: "Alice",
    claimed: false,
    shownRoleId: "chef",
    shownAlignment: null,
  });

  const card = port.cardFor("chef");
  assert.deepEqual(card, {
    id: "chef",
    name: "Chef",
    team: "townsfolk",
    ability: "Learn pairs.",
    image: "img/chef.webp",
  });
  assert.equal(port.cardFor(null), null);

  const text = JSON.stringify([handoff, card]);

  for (const secret of [
    "imp",
    "soldier",
    "host secret",
    "host notes",
    "secret reason",
    "secret title",
    "roleId",
    "notes",
    "bluffs",
  ]) {
    assert.equal(text.includes(secret), false, `the public port leaks ${secret}`);
  }

  const first = port.getSnapshot();
  assert.equal(port.getSnapshot(), first, "the snapshot stays stable without a publish");
  let notifications = 0;

  const stop = port.subscribe(() => {
    notifications += 1;
  });

  // The store mutates its state object in place and publishes a new snapshot wrapper.
  state.players["2"].claimed = true;
  snapshot = { state };

  for (const listener of listeners) listener();
  assert.equal(notifications, 1);
  assert.notEqual(port.getSnapshot(), first);
  assert.equal(port.getSnapshot().seats[1]?.claimed, true);
  stop();
  assert.equal(
    port.claim("1", "Alice").status,
    "rejected",
    "the port forwards the production claim command",
  );
  assert.deepEqual(claims, [["1", "Alice"]]);
});
