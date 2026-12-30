import type { RoleModule } from "../types.ts";

export const role = {
  id: "goblin",
  capabilities: [
    // Goblin r3631: "If you publicly claim to be the Goblin when nominated &
    // are executed that day, your team wins." The day command records the
    // public claim; the win capability reads the execution death.
    {
      kind: "win",
      resolve({ executionDeath, goblinClaimedToday }) {
        if (
          executionDeath &&
          executionDeath.roleId === "goblin" &&
          executionDeath.cause === "execution" &&
          !executionDeath.impaired &&
          goblinClaimedToday(executionDeath.playerId)
        ) {
          return { kind: "win", team: "evil", reason: "goblin" };
        }

        return { kind: "no-effect" };
      },
    },
  ],
} satisfies RoleModule;
