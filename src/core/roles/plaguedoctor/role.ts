import type { RoleModule } from "../types.ts";

// Plague Doctor r3455: "When you die, the Storyteller gains a Minion ability."
// The gained ability is the Storyteller's; the engine records the trigger and
// leaves the ability to the host, who applies it through corrections.
export const role = {
  id: "plaguedoctor",
} satisfies RoleModule;
