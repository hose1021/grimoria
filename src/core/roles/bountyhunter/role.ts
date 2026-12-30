import type { RoleModule } from "../types.ts";

export const role = {
  id: "bountyhunter",
  capabilities: [
    // Bounty Hunter r3396: "You start knowing 1 evil player." The player is
    // the Storyteller's choice; the information capability below names the
    // legal seats.
    {
      kind: "night-step",
      timing: "first",
      step: { target: "none", infoKind: "player", noteKey: "note.carousel.bountyhunter" },
    },
    // The repeat is queued by the death trigger, never by the printed order;
    // this arm gives the conditional step its answer shape.
    {
      kind: "night-step",
      timing: "other",
      step: {
        target: "none",
        infoKind: "player",
        noteKey: "note.carousel.bountyhunter",
        conditional: true,
      },
    },
    {
      kind: "information",
      infoKind: "bountyhunter",
      // The Storyteller chooses an evil player. A sober and healthy Spy is
      // already evil; a sober and healthy Recluse may register as evil. Every
      // seat the host may name is offered, and a seat already shown stays out
      // so the death-triggered repeat names a different player.
      resolve(context) {
        const shown = context.shownBountyHunterIds ?? [];
        const remaining = context.seatIds.filter((id) => !shown.includes(id));
        const legal = remaining.filter((id) => context.mayRegisterAs(id, "evil"));
        const value = legal[0] ?? remaining[0] ?? null;

        if (value == null) return { kind: "note", text: "Больше некого показать." };

        return { kind: "answer", value, legal, possible: remaining };
      },
    },
  ],
} satisfies RoleModule;
