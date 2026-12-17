import type { GameState, NightStep, Player, RoleId } from "../model/types.ts";
import { nightStepFor } from "../roles/night-step.ts";
import { roleModule } from "../roles/registry.ts";
import { nightAt, stepKey } from "./context.ts";

// Trouble Brewing and carousel roles share one step shape, including when
// another edition changes a character during a mixed night.
export function makeRoleStep(
  state: GameState,
  sequenceIndex: number,
  roleId: RoleId,
  actor: Player | null,
  extra: Record<string, unknown> = {},
): NightStep {
  const declared = nightStepFor(roleModule(roleId), nightAt(state).number);
  return {
    key: stepKey(state, sequenceIndex, roleId, actor ? actor.id : null),
    kind: "role",
    roleId,
    actorId: actor ? actor.id : null,
    actorName: actor ? actor.name : "",
    actorAlive: actor ? actor.alive : false,
    order: sequenceIndex,
    targetMode: declared?.target ?? "none",
    // A role declares the shape of its answer with its step.
    infoKind: declared?.infoKind ?? "none",
    targetIds: [],
    redirectId: null,
    registrations: {},
    given: null,
    result: null,
    note: null,
    ...(declared?.noteKey ? { noteKey: declared.noteKey } : {}),
    pending: null,
    done: false,
    skipped: false,
    completedAt: null,
    ...extra,
  };
}
