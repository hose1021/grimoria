import type { RoleModule } from "../types.ts";

// Harpy r3471: "Each night, choose 2 players: tomorrow, the 1st player is mad
// that the 2nd is evil, or one or both might die." The targets are the
// player's choice; the madness and the possible deaths are the host's ruling.
export const role = {
  id: "harpy",
  capabilities: [
    {
      kind: "night-step",
      timing: "first",
      step: { target: "two", noteKey: "note.carousel.harpy" },
    },
    {
      kind: "night-step",
      timing: "other",
      step: { target: "two", noteKey: "note.carousel.harpy" },
    },
  ],
} satisfies RoleModule;
