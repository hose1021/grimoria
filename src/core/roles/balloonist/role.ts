import type { RoleModule } from "../types.ts";

// Balloonist r3392: "Each night, you learn a player of a different character
// type than last night. [+0 or +1 Outsider]." The Storyteller points the
// player, and the different-type sequence and any Spy/Recluse registration are
// the host's. The engine offers every seat and records the chosen one.
export const role = {
  id: "balloonist",
  capabilities: [
    {
      kind: "night-step",
      timing: "first",
      step: { target: "none", infoKind: "player", noteKey: "note.carousel.balloonist" },
    },
    {
      kind: "night-step",
      timing: "other",
      step: { target: "none", infoKind: "player", noteKey: "note.carousel.balloonist" },
    },
    {
      kind: "information",
      infoKind: "balloonist",
      resolve(context) {
        const value = context.seatIds[0] ?? null;
        if (value == null) return { kind: "note", text: "Больше некого показать." };
        return {
          kind: "answer",
          value,
          legal: context.seatIds.slice(),
          possible: context.seatIds.slice(),
        };
      },
    },
  ],
} satisfies RoleModule;
