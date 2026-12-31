// The seat projection is what the handoff may show: a name, a claim, the shown
// role and the Goon's revealed alignment. A madness token, a real role or any
// other masked identity in the saved game must not appear.
import test from "node:test";
import assert from "node:assert/strict";

import {
  handoffSession,
  hasSideSeat,
  projectSeats,
  revealedSeat,
  sideSeat,
} from "../../application/read-models/player-handoff.ts";

function seat(roleId: string | null, shownRoleId: string | null, team: string | null) {
  return { name: "P", claimed: false, roleId, shownRoleId, team };
}

test("the player handoff projection carries only public seat data, the shown role and the Goon alignment", () => {
  const game = {
    order: ["1", "2"],
    players: {
      "1": {
        name: "Ada",
        claimed: true,
        roleId: "cerenovus",
        shownRoleId: "clockmaker",
        team: "evil",
      },
      "2": {
        name: "Bo",
        claimed: false,
        roleId: "mutant",
        shownRoleId: "mutant",
        team: "good",
      },
    },
    effects: [
      {
        id: "eff-madness-cerenovus-1-1-1",
        kind: "madness",
        madness: "cerenovus",
        sourceId: "1",
        targetId: "1",
        roleId: "clockmaker",
      },
    ],
  };

  const seats = projectSeats(game);
  assert.deepEqual(Object.keys(seats[0]!).sort(), [
    "claimed",
    "id",
    "name",
    "seat",
    "shownAlignment",
    "shownRoleId",
  ]);
  assert.equal(seats[0]!.shownRoleId, "clockmaker");
  assert.equal(seats[0]!.shownAlignment, null, "another masked role gets no alignment reveal");
  assert.equal(seats[0]!.name, "Ada");
  assert.equal(seats[1]!.seat, 2);
  const text = JSON.stringify(seats);
  assert.equal(text.includes("madness"), false);
  assert.equal(text.includes("cerenovus"), false);
  assert.equal(text.includes("roleId"), false);
  assert.equal(text.includes("team"), false);
});

test("a side button picks an existing unclaimed role by shown side and keeps the seat projection private", () => {
  const state = {
    order: ["1", "2", "3", "4", "5"],
    players: {
      "1": { name: "Ada", claimed: true, roleId: "chef", shownRoleId: "chef", team: "good" },
      "2": {
        name: "Ben",
        claimed: false,
        roleId: "soldier",
        shownRoleId: "soldier",
        team: "good",
      },
      "3": {
        name: "Cid",
        claimed: false,
        roleId: "recluse",
        shownRoleId: "recluse",
        team: "good",
      },
      "4": {
        name: "Dee",
        claimed: false,
        roleId: "marionette",
        shownRoleId: "chef",
        team: "evil",
      },
      "5": { name: "Eve", claimed: false, roleId: "imp", shownRoleId: "imp", team: "evil" },
    },
  };

  assert.equal(sideSeat(state, "good", () => 0)?.id, "2", "a claimed seat is skipped");
  assert.equal(
    sideSeat(state, "good", () => 0.999)?.id,
    "4",
    "Good includes the Marionette cover and reaches the last free seat",
  );
  const evil = sideSeat(state, "evil", () => 0);
  assert.equal(evil?.id, "5", "the evil bucket excludes the Marionette cover");
  assert.deepEqual(Object.keys(evil!).sort(), [
    "claimed",
    "id",
    "name",
    "seat",
    "shownAlignment",
    "shownRoleId",
  ]);
  assert.equal(hasSideSeat(state, "evil"), true);
  state.players["4"].claimed = true;
  state.players["5"].claimed = true;
  assert.equal(hasSideSeat(state, "evil"), false);
  assert.equal(sideSeat(state, "evil"), null);
});

test("side candidate and availability observations do not change with hidden identities", () => {
  const variants = [
    [seat("marionette", "chef", "evil"), seat("chef", "chef", "good")],
    [seat("lunatic", "imp", "good"), seat("imp", "imp", "evil")],
    [seat("marionette", "goon", "evil"), seat("goon", "goon", "good")],
  ];

  for (const [masked, ordinary] of variants) {
    const state = (player: typeof masked) => ({ order: ["1"], players: { "1": player } });

    for (const side of ["good", "evil"] as const) {
      assert.equal(hasSideSeat(state(masked), side), hasSideSeat(state(ordinary), side));
      assert.deepEqual(sideSeat(state(masked), side), sideSeat(state(ordinary), side));
    }
  }
});

test("the actual Bounty Hunter evil Townsfolk learns their side on their own deal card", () => {
  const state = {
    phase: "deal",
    setup: { bountyHunterEvilId: "chef" },
    order: ["1", "2"],
    players: {
      "1": seat("chef", "chef", "evil"),
      "2": seat("marionette", "chef", "evil"),
    },
  };

  assert.equal(sideSeat(state, "evil")?.id, "1");
  assert.equal(sideSeat(state, "evil")?.shownAlignment, "evil");
  assert.equal(sideSeat(state, "good")?.id, "2");
  assert.equal(sideSeat(state, "good")?.shownAlignment, null);
  assert.equal(projectSeats({ ...state, phase: "seat" })[0]?.shownAlignment, "evil");
  assert.equal(projectSeats({ ...state, phase: "night" })[0]?.shownAlignment, null);
  state.players["1"].claimed = true;
  assert.equal(projectSeats(state)[0]?.shownAlignment, null);
  assert.equal(hasSideSeat(state, "evil"), false);
});

test("the Goon's own alignment reaches the player handoff (BMR-GOON-01)", () => {
  const good = projectSeats({ order: ["1"], players: { "1": seat("goon", "goon", "good") } });
  assert.equal(good[0]!.shownAlignment, "good");
  const evil = projectSeats({ order: ["1"], players: { "1": seat("goon", "goon", "evil") } });
  assert.equal(evil[0]!.shownAlignment, "evil");
});

test("the Lunatic's mask and every non-Goon seat hide their alignment (BMR-LUNATIC-01)", () => {
  const lunatic = projectSeats({
    order: ["1"],
    players: { "1": seat("lunatic", "imp", "good") },
  });

  assert.equal(lunatic[0]!.shownRoleId, "imp");
  assert.equal(lunatic[0]!.shownAlignment, null, "the Lunatic believes the mask, not the team");

  const imp = projectSeats({ order: ["1"], players: { "1": seat("imp", "imp", "evil") } });
  assert.equal(imp[0]!.shownAlignment, null, "a Demon needs no alignment reveal");
});

test("the player handoff never receives the Fortune Teller's red herring (TB-FORTUNETELLER-01)", () => {
  const game = {
    order: ["1", "2"],
    players: {
      "1": seat("fortuneteller", "fortuneteller", "good"),
      "2": seat("chef", "chef", "good"),
    },
    setup: { herringId: "2" },
  };

  const seats = projectSeats(game);
  assert.equal(seats[0]!.shownRoleId, "fortuneteller");
  assert.equal(JSON.stringify(seats).includes("herring"), false);
  assert.equal(JSON.stringify(seats).includes("setup"), false);
});

test("a private card and its pending claim close when the game, deal, seat or shown assignment changes", () => {
  const source = {
    order: ["1", "2"],
    players: { "1": seat("chef", "chef", null), "2": seat("empath", "empath", null) },
  };

  const seats = projectSeats(source);
  const game = { createdAt: "game-a", journal: { entries: [{ type: "dealGame", id: "deal-a" }] } };
  const session = handoffSession(game);
  const selected = { session, seat: seats[0]! };
  assert.equal(revealedSeat(seats, session, selected)?.id, "1");
  assert.equal(
    revealedSeat(projectSeats({ ...source, order: ["2", "1"] }), session, selected),
    null,
  );
  assert.equal(revealedSeat([{ ...selected.seat, claimed: true }], session, selected), null);
  assert.equal(revealedSeat([{ ...selected.seat, shownRoleId: "imp" }], session, selected), null);
  assert.equal(
    revealedSeat(seats, handoffSession({ ...game, createdAt: "game-b" }), selected),
    null,
  );
  assert.equal(
    revealedSeat(
      seats,
      handoffSession({
        ...game,
        journal: { entries: [...game.journal.entries, { type: "dealGame", id: "deal-b" }] },
      }),
      selected,
    ),
    null,
  );
});
