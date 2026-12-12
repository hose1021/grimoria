import type { RoleModule } from "../types.ts";

export const role = {
  id: "gambler",
  capabilities: [
    {
      kind: "night-step",
      // Gambler r3073: "Each night*". The Gambler does not act on the first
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
        actualRoleOf,
        hasPlayer,
      }) {
        if (impaired) return { kind: "suppressed" };
        const target = targetIds[0];
        if (!target || !chosenRoleId || !hasPlayer(target)) return { kind: "no-effect" };
        // Glossary r3403: a registration counts as that character for game
        // rules and other players' abilities. A Spy or Recluse therefore makes
        // the guess correct when they may register as the guessed character.
        const possible = mayRegisterAsCharacters?.(target) ?? [actualRoleOf(target)];
        if (possible.includes(chosenRoleId)) return { kind: "no-effect" };
        return {
          kind: "effects",
          effects: [{ kind: "kill", playerId: actorId }],
        };
      },
    },
  ],
} satisfies RoleModule;
