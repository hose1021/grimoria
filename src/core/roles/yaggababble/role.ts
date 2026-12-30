import type { RoleEffect } from "../ability.ts";
import type { RoleModule } from "../types.ts";

export const role = {
  id: "yaggababble",
  capabilities: [
    // Yaggababble r3637: "You start knowing a secret phrase. For each time you
    // said it publicly today, a player might die." Night one records the
    // phrase reminder; later nights the host selects one player per repetition.
    {
      kind: "night-step",
      timing: "first",
      step: { target: "none", noteKey: "note.carousel.yaggababbleFirst" },
    },
    {
      kind: "night-step",
      timing: "other",
      step: { target: "any", noteKey: "note.carousel.yaggababble" },
      resolve({ targetIds, impaired }) {
        if (!targetIds.length) return { kind: "no-effect" };

        if (impaired) {
          return {
            kind: "suppressed",
            noteKey: "note.carousel.yaggababbleFailed",
            text: "Яггабаббл отравлен или пьян: никто не умирает.",
          };
        }

        const effects: RoleEffect[] = targetIds.map((playerId) => ({
          kind: "kill",
          playerId,
        }));

        return { kind: "effects", effects };
      },
    },
  ],
} satisfies RoleModule;
