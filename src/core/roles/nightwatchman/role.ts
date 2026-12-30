import type { RoleEffect } from "../ability.ts";
import type { RoleModule } from "../types.ts";
import { effectiveRoleId, orderedPlayers } from "../../model/state.ts";

export const role = {
  id: "nightwatchman",
  capabilities: [
    // Nightwatchman r3554: "Once per game, at night, choose a player: they
    // learn you are the Nightwatchman." The host may skip the step when the
    // player does not use the ability; a chosen target spends the ability.
    {
      kind: "night-step",
      timing: "any",
      step: {
        target: "one-any",
        optional: true,
        noteKey: "note.carousel.nightwatchman",
        actor: (state) =>
          orderedPlayers(state).find(
            (player) =>
              player.alive &&
              effectiveRoleId(player) === "nightwatchman" &&
              player.used.nightwatchmanTarget == null,
          ) ?? null,
      },
      resolve({ targetIds, impaired }) {
        const targetId = targetIds[0];

        if (!targetId) return { kind: "no-effect" };
        const effects: RoleEffect[] = [{ kind: "record-choice", playerId: targetId }];

        if (impaired) {
          return {
            kind: "suppressed",
            effects,
            noteKey: "note.carousel.nightwatchmanFailed",
            text: "Ночной сторож отравлен или пьян: способность не сработала, способность потрачена.",
          };
        }

        return {
          kind: "effects",
          effects,
          note: {
            key: "note.carousel.nightwatchmanChoice",
            text: "Цель узнаёт, что вы — Ночной сторож.",
          },
        };
      },
    },
  ],
} satisfies RoleModule;
