import type { AmnesiacAccuracy } from "../../model/types.ts";
import type { RoleModule } from "../types.ts";

const ACCURACY: readonly AmnesiacAccuracy[] = ["cold", "warm", "hot", "bingo"];

// Amnesiac r3587: "You do not know what your ability is. Each day, privately
// guess what it is: you learn how accurate you are." The Storyteller chooses
// the hidden ability and answers the daily guess; the engine records both.
export const role = {
  id: "amnesiac",
  capabilities: [
    {
      kind: "night-step",
      timing: "any",
      step: { target: "none", noteKey: "note.carousel.amnesiac" },
    },
    {
      kind: "day-action",
      action: "amnesiac-guess",
      resolve({ spentToday, guess, accuracy }) {
        if (spentToday)
          return {
            ok: false,
            errorCode: "error.89",
            error: "Амнезиак уже делал догадку сегодня.",
          };
        const text = String(guess ?? "").trim();

        if (!text)
          return {
            ok: false,
            errorCode: "error.90",
            error: "Запишите догадку Амнезиака.",
          };
        const answer = ACCURACY.find((choice) => choice === accuracy);

        if (!answer)
          return {
            ok: false,
            errorCode: "error.91",
            error: "Ответ ведущего: cold, warm, hot или bingo.",
          };

        return { ok: true, guess: text, accuracy: answer };
      },
    },
  ],
} satisfies RoleModule;
