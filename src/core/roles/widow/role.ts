import type { NightStepResolver } from "../night-step.ts";
import type { RoleModule } from "../types.ts";

// Widow r3616: "On your 1st night, look at the Grimoire & choose a player:
// they are poisoned. 1 good player knows a Widow is in play." The poison is an
// indefinite source-bound effect; the host chooses the good player who learns.
const resolve: NightStepResolver = ({ targetIds, impaired, nameOf, knowId }) => {
  if (impaired)
    return {
      kind: "suppressed",
      noteKey: "note.carousel.widowFailed",
      text: "Вдова пьяна или отравлена: яд не действует, и добрый игрок не узнаёт о Вдове.",
    };
  const targetId = targetIds[0];

  if (!targetId) return { kind: "no-effect" };
  const targetName = nameOf(targetId);
  const knowName = knowId ? nameOf(knowId) : "";

  return {
    kind: "effects",
    effects: [{ kind: "widow-poison", playerId: targetId }],
    note: {
      key: knowId ? "note.carousel.widow" : "note.carousel.widowSelf",
      vars: { target: targetName, know: knowName },
      text: knowId
        ? "Отравлен: " + targetName + ". О Вдове узнаёт: " + knowName + "."
        : "Вдова отравляет себя; никто не узнаёт о Вдове.",
    },
    result: { knowId: knowId ?? null },
  };
};

export const role = {
  id: "widow",
  capabilities: [
    {
      kind: "night-step",
      timing: "first",
      step: {
        target: "one-any",
        infoKind: "grimoire",
        noteKey: "note.carousel.widow",
      },
      resolve,
    },
    {
      kind: "information",
      infoKind: "grimoire",
      resolve() {
        return { kind: "grimoire" };
      },
    },
  ],
} satisfies RoleModule;
