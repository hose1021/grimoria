import type { RoleModule } from "../types.ts";

// Cannibal r3578: "You have the ability of the recently killed executee. If
// they are evil, you are poisoned until a good player dies by execution." The
// execution hook stores the gained ability and poison; the engine dispatch
// reads the stored ability through `hasAbility`.
export const role = {
  id: "cannibal",
} satisfies RoleModule;
