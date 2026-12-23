import type { RoleModule } from "../types.ts";

export const role = {
  id: "highpriestess",
  capabilities: [
    // High Priestess r3566: "Each night, learn which player the Storyteller
    // believes you should talk to most." The Storyteller chooses the player;
    // the step records the answer as its target.
    {
      kind: "night-step",
      timing: "any",
      step: { target: "one-any", noteKey: "note.carousel.highpriestess" },
    },
  ],
} satisfies RoleModule;
