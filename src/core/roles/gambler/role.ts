import type { RoleModule } from "../types.ts";

export const role = {
  id: "gambler",
  capabilities: [
    {
      kind: "night-step",
      // Gambler r3304: "Each night*". The Gambler does not act on the first
      // night.
      timing: "other",
      step: {
        target: "one-any",
        canKill: false,
        noteKey: "note.bmr.gambler",
        requiresRoleChoice: true,
      },
      resolve({
        actorId,
        targetIds,
        chosenRoleId,
        impaired,
        mayRegisterAsCharacters,
        registrationGuess,
        actualRoleOf,
        hasPlayer,
      }) {
        if (impaired) return { kind: "suppressed" };
        const target = targetIds[0];

        if (!target || !chosenRoleId || !hasPlayer(target)) return { kind: "no-effect" };

        if (actualRoleOf(target) === chosenRoleId) return { kind: "no-effect" };
        // Spy r3269 and Recluse r3229: the Storyteller chooses whether the
        // target registers as the guessed character for this ability. A guess
        // outside the possible registrations is wrong whatever the answer.
        const possible = mayRegisterAsCharacters?.(target) ?? [];

        if (possible.includes(chosenRoleId) && registrationGuess === true) {
          return { kind: "no-effect" };
        }

        return {
          kind: "effects",
          effects: [{ kind: "kill", playerId: actorId }],
        };
      },
    },
  ],
} satisfies RoleModule;
