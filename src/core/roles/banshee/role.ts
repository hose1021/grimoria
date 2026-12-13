import type { RoleModule } from "../types.ts";

// Banshee r3395: "If the Demon kills you, all players learn this. From now on,
// you may nominate twice per day and vote twice per nomination." The death
// announcement is the carousel death trigger; the extra nomination and vote
// stay a host-tracked table rule.
export const role = {
  id: "banshee",
} satisfies RoleModule;
