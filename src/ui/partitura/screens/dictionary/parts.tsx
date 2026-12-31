import type { Role } from "../../../../core/model/types.ts";
import type { ShellPorts } from "../../../ports.ts";
import { APP_VERSION } from "../../../version.ts";

const TEAM_DOTS = {
  townsfolk: "pt-team-dot--good",
  outsider: "pt-team-dot--out",
  minion: "pt-team-dot--gold",
  demon: "pt-team-dot--evil",
  traveller: "pt-team-dot--muted",
  fabled: "pt-team-dot--muted",
} as const;

type TeamDotKey = keyof typeof TEAM_DOTS;

const isTeamDotKey = (team: string): team is TeamDotKey => team in TEAM_DOTS;

export function teamDotClass(team: string): string {
  return isTeamDotKey(team) ? TEAM_DOTS[team] : "pt-team-dot--muted";
}

export function RoleToken({
  ports,
  role,
  size = "sm",
}: {
  ports: ShellPorts;
  role: Role;
  size?: "lg" | "sm";
}) {
  return (
    <span className={size === "lg" ? "pt-token pt-token--lg" : "pt-token"} aria-hidden="true">
      <img src={ports.roles.image(role)} alt="" />
    </span>
  );
}

export function DictionaryFooter({ ports }: { ports: ShellPorts }) {
  const t = ports.strings.t;

  return (
    <footer className="pt-footer">
      <p className="tabular-nums">Grimoria v{APP_VERSION}</p>
      <a href={ports.router.path("changelog")}>{t("changelog")}</a>
    </footer>
  );
}
