import type { RoleModule } from "../types.ts";

export const role = {
  id: "general",
  capabilities: [
    // General r3417: "Each night, you learn which alignment the Storyteller
    // believes is winning: good, evil, or neither." The Storyteller is the
    // judge, so the answer is never computed; the step offers the three
    // alignments and the host records the judgment.
    {
      kind: "night-step",
      timing: "any",
      step: { target: "none", infoKind: "alignment", noteKey: "note.carousel.general" },
    },
    {
      kind: "information",
      infoKind: "general",
      resolve() {
        return {
          kind: "answer",
          value: "neither",
          legal: ["good", "evil", "neither"],
          possible: ["good", "evil", "neither"],
        };
      },
    },
  ],
} satisfies RoleModule;
