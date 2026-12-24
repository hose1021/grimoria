import type { RoleModule } from "../types.ts";

export const role = {
  id: "noble",
  capabilities: [
    // Noble r3553: "You start knowing 3 players, 1 and only 1 of which is
    // evil." The Storyteller picks the three; the step records the targets.
    {
      kind: "night-step",
      timing: "first",
      step: { target: "po", noteKey: "note.carousel.noble" },
    },
  ],
} satisfies RoleModule;
