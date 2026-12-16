import type { RoleModule } from "../types.ts";

// Banshee r3395: "If the Demon kills you, all players learn this. From now on,
// you may nominate twice per day and vote twice per nomination." The death
// announcement is the carousel death trigger; the engine's day actions allow
// the second nomination and count the second hand on a vote (CAR-BANSHEE-01).
export const role = {
  id: "banshee",
} satisfies RoleModule;
