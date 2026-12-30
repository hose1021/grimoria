import { SUPPORTED_ROLES, roleTeam } from "../../model/rules.ts";
import type { RoleId } from "../../model/types.ts";
import type { RoleModule } from "../types.ts";

// Dreamer r3368: "you learn 1 good & 1 evil character, 1 of which is
// correct." The Storyteller shows character tokens, and the token bag holds
// only the characters of the script being played; the pools are that script.
// A game without a script keeps every supported character.
const goodCharacters = (script: readonly RoleId[]): RoleId[] =>
  script.filter((id) => roleTeam(id) === "townsfolk" || roleTeam(id) === "outsider");

const evilCharacters = (script: readonly RoleId[]): RoleId[] =>
  script.filter((id) => roleTeam(id) === "minion" || roleTeam(id) === "demon");

export const role = {
  id: "dreamer",
  capabilities: [
    {
      kind: "night-step",
      // Dreamer r3368: "Each night, wake the Dreamer. They point at any
      // player." The command refuses the Dreamer themself; the pair is built
      // by the engine from the facts below.
      timing: "any",
      step: { target: "one-any", infoKind: "note" },
    },
    {
      kind: "information",
      infoKind: "dreamer",
      // The role names the target, the two pools and what the target may
      // register as (Spy r3269, Recluse r3229); which pair is legal, and
      // whether it must be false, is the engine's.
      resolve(context) {
        const targetId = context.targetIds[0];

        if (!targetId || !context.hasPlayer(targetId)) return { kind: "no-effect" };
        const script = context.scriptRoleIds?.length ? context.scriptRoleIds : SUPPORTED_ROLES;

        return {
          kind: "role-pair",
          subjectId: targetId,
          good: goodCharacters(script),
          evil: evilCharacters(script),
          possible: context.mayRegisterAsCharacters(targetId),
        };
      },
    },
  ],
} satisfies RoleModule;
