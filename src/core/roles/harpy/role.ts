import type { NightStepResolver } from "../night-step.ts";
import type { RoleModule } from "../types.ts";

// Harpy r3471: "Each night, choose 2 players: tomorrow, the 1st player is mad
// that the 2nd is evil, or one or both might die." The pair is the player's
// choice; the madness is engine state, and the deaths are the Storyteller's
// ruling on the following day.
const resolve: NightStepResolver = ({ targetIds, impaired, at, nameOf }) => {
  const [first, second] = targetIds;

  // The command path requires two players; an impaired Harpy makes no one mad.
  if (!first || !second || impaired) return { kind: "no-effect" as const };
  const firstName = nameOf(first);
  const secondName = nameOf(second);

  return {
    kind: "effects" as const,
    effects: [
      {
        kind: "madness" as const,
        playerId: first,
        roleId: null,
        evilPlayerId: second,
        // The claim covers the day after this night. The next Harpy action
        // also ends it, so a Harpy who dies that night still leaves no token.
        expires: { phase: "night" as const, number: at.number + 1 },
      },
    ],
    note: {
      key: "note.harpy",
      vars: { first: firstName, second: secondName },
      text:
        firstName +
        " должен быть «помешан» на том, что " +
        secondName +
        " — злой, до следующей ночи.",
    },
  };
};

export const role = {
  id: "harpy",
  capabilities: [
    {
      kind: "night-step",
      timing: "first",
      step: { target: "two", noteKey: "note.carousel.harpy" },
      endsOnUse: ["madness"],
      resolve,
    },
    {
      kind: "night-step",
      timing: "other",
      step: { target: "two", noteKey: "note.carousel.harpy" },
      endsOnUse: ["madness"],
      resolve,
    },
  ],
} satisfies RoleModule;
