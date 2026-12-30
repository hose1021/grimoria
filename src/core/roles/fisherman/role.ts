import type { RoleModule } from "../types.ts";

export const role = {
  id: "fisherman",
  capabilities: [
    // Fisherman r3414: "Once per game, during the day, visit the Storyteller
    // for some advice to help your team win." The advice is the Storyteller's;
    // the engine only records it and spends the once-per-game.
    {
      kind: "day-action",
      action: "fisherman-advice",
      resolve({ spent, advice }) {
        if (spent) return { ok: false, errorCode: "error.82", error: "Рыбак уже получал совет." };
        const text = String(advice ?? "").trim();

        if (!text) return { ok: false, errorCode: "error.83", error: "Запишите совет Рыбаку." };

        return { ok: true, advice: text };
      },
    },
  ],
} satisfies RoleModule;
