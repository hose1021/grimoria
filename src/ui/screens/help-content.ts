// Shared help/legend content for the classic and Partitura help views: the
// reading stages, night-order names and the supported role list.
import { isSupportedRole } from "../../core/model/rules.ts";
import { scriptCharacterRole } from "../../core/model/scripts.ts";
import type { Role, Script } from "../../core/model/types.ts";

export const HELP_STAGES: ReadonlyArray<readonly [string, string]> = [
  ["setup", "setup"],
  ["player", "playerHandoff"],
  ["seats", "seats"],
  ["secrets", "secrets"],
  ["night", "firstNight"],
  ["dawn", "dawn"],
  ["day", "day"],
  ["execution", "execution"],
  ["win", "winHelp"],
];

// The Scarlet Woman inherits when the Demon dies rather than as a routine
// wake, so the help night orders leave her out.
export function helpNightRoles(sequence: readonly string[]): string[] {
  return sequence.filter((id) => id !== "scarletwoman");
}

export function helpRoleName(
  id: string,
  script: Script | null | undefined,
  byId: (id: string) => Role | null,
  t: (key: string) => string,
): string {
  if (id === "info") return t("system.info");

  const role = byId(id) ?? scriptCharacterRole(script, id);

  if (role?.name) return role.name;

  const key = "system." + id;
  const label = t(key);

  return label === key ? id : label;
}

export function helpRoleList(
  roles: readonly Role[],
  script: Script | null | undefined,
  byId: (id: string) => Role | null,
): Role[] {
  const listed: Role[] = [];
  const seen = new Set<string>();

  for (const role of roles) {
    if (!isSupportedRole(role.id) || role.team === "traveller" || seen.has(role.id)) continue;
    seen.add(role.id);
    listed.push(role);
  }

  for (const id of script?.roles ?? []) {
    if (seen.has(id)) continue;
    const role = byId(id) ?? scriptCharacterRole(script, id);

    if (!role) continue;
    seen.add(id);
    listed.push(role);
  }

  return listed;
}
