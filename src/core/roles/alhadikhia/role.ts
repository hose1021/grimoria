import type { RoleModule } from "../types.ts";

// Al-Hadikhia r3492: "Each night*, you may choose 3 players (all players learn
// who): each silently chooses to live or die, but if all live, all die." The
// host records the individual choices. The engine resolves deaths and
// resurrections only while the Demon has its ability (States r1039).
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
