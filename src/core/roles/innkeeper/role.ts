import type { RoleEffect } from "../ability.ts";
import type { RoleModule } from "../types.ts";

export const role = {
  id: "innkeeper",
  capabilities: [
    {
      kind: "night-step",
      // Innkeeper r3160: "Each night except the first, wake the Innkeeper."
      timing: "other",
      step: { target: "two", noteKey: "note.bmr.innkeeper" },
      // "Choose 2 players: they can't die tonight, but 1 is drunk until
      // dusk." Tonight's choice replaces the last one, also when the
      // Innkeeper is drunk or poisoned now.
      endsOnUse: ["safe", "drunk"],
      resolve({ actorId, targetIds, drunkId, impaired, at, nameOf }) {
        // The command path requires the two players.
        if (targetIds.length !== 2) return { kind: "no-effect" };
        // An impaired Innkeeper protects nobody and makes nobody drunk.
        if (impaired) return { kind: "suppressed" };
        // "At dawn, remove the SAFE reminders. At dusk, remove the DRUNK
        // reminder." The Storyteller chooses which of the two is drunk.
        const effects: RoleEffect[] = targetIds.map((playerId) => ({
          kind: "timed-effect",
          effect: "safe",
          playerId,
          expires: { phase: "day", number: at.number },
        }));
        if (drunkId) {
          effects.push({
            kind: "timed-effect",
            effect: "drunk",
            playerId: drunkId,
            expires: { phase: "night", number: at.number + 1 },
          });
        }
        // Innkeeper r3305: "An Innkeeper that chooses themself might become
        // drunk, which means they have no ability and may die tonight, and the
        // other player they chose to protect isn't safe either." The safe
        // effects stay inert because their source is drunk; the note must not
        // claim a protection that does not exist.
        const selfDrunk = drunkId !== null && drunkId === actorId;
        const protectedNames = targetIds.map((id) => nameOf(id)).join(", ");
        return {
          kind: "effects",
          effects,
          note: selfDrunk
            ? {
                key: "note.bmr.innkeeperSelfDrunk",
                vars: { targets: protectedNames, drunk: nameOf(drunkId) },
                text:
                  "Защиты нет. Выбраны: " +
                  protectedNames +
                  ". Пьян до заката: " +
                  nameOf(drunkId) +
                  ".",
              }
            : {
                key: "note.bmr.innkeeperChoice",
                vars: { targets: protectedNames, drunk: drunkId ? nameOf(drunkId) : "" },
                text:
                  "Защищены: " +
                  protectedNames +
                  ". Пьян до заката: " +
                  (drunkId ? nameOf(drunkId) : "") +
                  ".",
              },
        };
      },
    },
  ],
} satisfies RoleModule;
