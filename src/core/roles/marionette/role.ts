import type { RoleModule } from "../types.ts";

// Marionette r3474: "You think you are a good character, but you are not. The
// Demon knows who you are. [You neighbor the Demon]." The setup mask and the
// neighbour rule are engine data; the player holds the good mask and the host
// sees the real Minion in the grimoire. The role itself has no night step.
export const role = {
  id: "marionette",
} satisfies RoleModule;
