import type { RoleModule } from "../types.ts";

export const role = {
  id: "lilmonsta",
  capabilities: [
    // Lil' Monsta r3704: the Minions babysit the Demon token. The host records
    // the chosen holder on the first night; the Demon attacks on later nights.
    {
      kind: "night-step",
      timing: "first",
      step: { target: "one-any", noteKey: "note.carousel.lilmonstaFirst" },
      resolve({ targetIds }) {
        const targetId = targetIds[0];

        if (!targetId) return { kind: "no-effect" };

        return {
          kind: "effects",
          effects: [{ kind: "record-choice", playerId: targetId }],
          note: { key: "note.carousel.lilmonstaHolder", text: "Выбран хранитель Монстра." },
        };
      },
    },
    {
      kind: "night-step",
      timing: "other",
      step: { target: "one-any", noteKey: "note.carousel.lilmonsta" },
      resolve({ targetIds, impaired }) {
        const targetId = targetIds[0];

        if (!targetId) return { kind: "no-effect" };

        if (impaired) return { kind: "suppressed" };

        return { kind: "attack", playerId: targetId, title: "Малыш Монстр выбирает жертву" };
      },
    },
  ],
} satisfies RoleModule;
