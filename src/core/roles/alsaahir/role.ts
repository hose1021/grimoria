import type { RoleModule } from "../types.ts";

export const role = {
  id: "alsaahir",
  capabilities: [
    // Alsaahir r3386: "Each day, if you publicly guess which players are
    // Minion(s) and which Demon(s), good wins." The engine records the public
    // guess; the day handler compares it with the real teams and awards the
    // win. The host enters the guess the player made.
    {
      kind: "day-action",
      action: "alsaahir-guess",
      resolve({ spent, minionIds, demonIds, hasPlayer }) {
        if (spent)
          return {
            ok: false,
            errorCode: "error.84",
            error: "Аль-Сахир уже делал догадку сегодня.",
          };
        const minions = [...new Set(minionIds)];
        const demons = [...new Set(demonIds)];

        if (!minions.length && !demons.length)
          return {
            ok: false,
            errorCode: "error.85",
            error: "Назовите хотя бы одного Приспешника или Демона.",
          };

        if (!minions.every(hasPlayer) || !demons.every(hasPlayer))
          return {
            ok: false,
            errorCode: "error.85",
            error: "Догадка называет неизвестного игрока.",
          };

        if (minions.some((id) => demons.includes(id)))
          return {
            ok: false,
            errorCode: "error.85",
            error: "Игрок не может быть и Приспешником, и Демоном.",
          };

        return { ok: true, minionIds: minions, demonIds: demons };
      },
    },
  ],
} satisfies RoleModule;
