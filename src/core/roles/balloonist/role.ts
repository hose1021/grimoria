import { roleTeam } from "../../model/rules.ts";
import type { RoleModule } from "../types.ts";

// Balloonist r3392: "Each night, you learn a player of a different character
// type than last night. [+0 or +1 Outsider]." The Storyteller points the
// player; the engine narrows the seats to a different character type than the
// player shown last night and records the chosen one.
export const role = {
  id: "balloonist",
  capabilities: [
    {
      kind: "night-step",
      timing: "first",
      step: { target: "none", infoKind: "player", noteKey: "note.carousel.balloonist" },
    },
    {
      kind: "night-step",
      timing: "other",
      step: { target: "none", infoKind: "player", noteKey: "note.carousel.balloonist" },
    },
    {
      kind: "information",
      infoKind: "balloonist",
      resolve(context) {
        const previousId = context.shownBalloonistIds?.at(-1) ?? null;
        const previousRole = previousId ? context.actualRoleOf(previousId) : null;
        const previousTeam = previousRole ? roleTeam(previousRole) : null;
        // The character type is the token's team. A seat without a known
        // character stays offerable, as before.
        const legal = previousTeam
          ? context.seatIds.filter((id) => {
              const roleId = context.actualRoleOf(id);
              return roleId == null || roleTeam(roleId) !== previousTeam;
            })
          : context.seatIds.slice();
        const value = legal[0] ?? null;
        if (value == null) return { kind: "note", text: "Больше некого показать." };
        // A working Balloonist picks a different type; an impaired one may be
        // shown any seat, so the false answer keeps every seat possible.
        return { kind: "answer", value, legal, possible: context.seatIds.slice() };
      },
    },
  ],
} satisfies RoleModule;
