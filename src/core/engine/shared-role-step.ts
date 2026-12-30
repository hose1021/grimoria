import type { GameState, NightStep, Player, RoleId } from "../model/types.ts";
import { nightStepFor } from "../roles/night-step.ts";
import { roleModule } from "../roles/registry.ts";
import { nightAt, stepKey } from "./context.ts";

/** The step key index a carousel role keeps from earlier supported rosters. */
export function carouselKeyIndex(roleId: string, night: number, index: number): number {
  if (night === 1) {
    if (roleId === "marionette") return 1;

    if (roleId === "harpy") return 2;

    if (roleId === "balloonist") return 3;

    if (roleId === "bountyhunter") return 4;

    if (roleId === "general") return 5;

    return index;
  }

  if (roleId === "harpy") return 0;

  if (roleId === "alhadikhia") return 1;

  if (roleId === "plaguedoctor") return 2;

  if (roleId === "banshee") return 3;

  if (roleId === "balloonist") return 4;

  if (roleId === "bountyhunter") return 5;

  if (roleId === "general") return 6;

  return index;
}

// Trouble Brewing and carousel roles share one step shape, including when
// another edition changes a character during a mixed night.
export function makeRoleStep(
  state: GameState,
  sequenceIndex: number,
  roleId: RoleId,
  actor: Player | null,
  extra: ExternalRecord = {},
): NightStep {
  const declared = nightStepFor(roleModule(roleId), nightAt(state).number);

  const step: NightStep = {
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
    pending: null,
    done: false,
    skipped: false,
    completedAt: null,
  };

  if (declared?.noteKey) step.noteKey = declared.noteKey;

  if (declared?.optional) step.optional = true;

  return Object.assign(step, extra);
}
