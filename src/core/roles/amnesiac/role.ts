import type { RoleModule } from "../types.ts";

export const role = {
  id: "amnesiac",
  capabilities: [
    // Amnesiac r3587: "You do not know what your ability is. Each day,
    // privately guess what it is: you learn how accurate you are." The
    // Storyteller decides the ability and the answer; the nightly step is a
    // Storyteller reminder.
    {
      kind: "night-step",
      timing: "any",
      step: { target: "none", noteKey: "note.carousel.amnesiac" },
    },
  ],
} satisfies RoleModule;
