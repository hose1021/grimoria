import type { RoleEffect } from "../ability.ts";
import type { RoleModule } from "../types.ts";

export const role = {
  id: "lleech",
  capabilities: [
    // Lleech r3642: first night chooses a host and poisons them; later nights
    // attack one player. The host choice is recorded in `used.lleechTarget`.
    {
      kind: "night-step",
      timing: "first",
      step: { target: "one-any", noteKey: "note.carousel.lleechFirst" },
      resolve({ targetIds, impaired }) {
        const targetId = targetIds[0];

        if (!targetId) return { kind: "no-effect" };
        const effects: RoleEffect[] = [{ kind: "record-choice", playerId: targetId }];

        if (impaired) {
          return {
            kind: "suppressed",
            effects,
            noteKey: "note.carousel.lleechFailed",
            text: "Лич отравлен или пьян: хозяин не отравлен.",
          };
        }

        effects.unshift({ kind: "lasting-poison", playerId: targetId });

        return { kind: "effects", effects };
      },
    },
    {
      kind: "night-step",
      timing: "other",
      step: { target: "one-any", noteKey: "note.carousel.lleech" },
      resolve({ targetIds, impaired }) {
        const targetId = targetIds[0];

        if (!targetId) return { kind: "no-effect" };

        if (impaired) return { kind: "suppressed" };

        return { kind: "attack", playerId: targetId, title: "Лич выбирает жертву" };
      },
    },
  ],
} satisfies RoleModule;
