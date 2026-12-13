import type { RoleModule } from "../types.ts";

// Al-Hadikhia r3492: "Each night*, you may choose 3 players (all players learn
// who): each silently chooses to live or die, but if all live, all die." The
// three targets are public. Each player's live or die choice and the resulting
// deaths are the host's; the engine records the targets and the host resolves.
export const role = {
  id: "alhadikhia",
  capabilities: [
    {
      kind: "night-step",
      timing: "other",
      step: { target: "po", noteKey: "note.carousel.alhadikhia" },
    },
  ],
} satisfies RoleModule;
