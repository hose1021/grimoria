import { isBmrScript } from "../../../../core/model/rules.ts";
import type { ShellPorts } from "../../../ports.ts";
import { scriptNightOrder } from "../../../script-night.ts";
import { useGame } from "../../../store/use-game.ts";
import {
  HELP_STAGES,
  helpNightRoles,
  helpRoleList,
  helpRoleName,
} from "../../../screens/help-content.ts";
import { DictionaryFooter, RoleToken } from "./parts.tsx";

export function HelpView({ ports }: { ports: ShellPorts }) {
  const { state } = useGame(ports.game);
  const t = ports.strings.t;
  const scriptName = state.script?.name ?? t("sheetScenarioTb");
  const bmr = isBmrScript(state.script);
  const listed = helpRoleList(ports.roles.all(), state.script, ports.roles.byId);

  const nightOrders = [
    ["firstNightList", helpNightRoles(scriptNightOrder(state.script, 1))],
    ["otherNightList", helpNightRoles(scriptNightOrder(state.script, 2))],
  ] as const;

  const votingKeys = ["help.nominationRules", "voteRule", "help.deadVotes"] as const;

  const roleName = (id: string) => helpRoleName(id, state.script, ports.roles.byId, t);

  return (
    <div className="pt-dict-body pt-help" data-partitura-help="">
      <header className="pt-dict-head">
        <p className="pt-kicker">{t("help")}</p>
        <h1 className="pt-dict-title">
          {scriptName} · {t("rulesFull")}
        </h1>
        <p className="pt-dict-lead">{t("publicHint")}</p>
        {bmr ? <p className="pt-ref-note">{t("bmrHelpNote")}</p> : null}
      </header>

      <section className="pt-dict-card" aria-labelledby="pt-help-steps">
        <h2 id="pt-help-steps" className="pt-dict-subtitle">
          {t("stepHelp")}
        </h2>
        <div className="pt-help-stages">
          {HELP_STAGES.map(([key, label]) => (
            <article key={key} className="pt-help-stage">
              <h3>{t(label)}</h3>
              <p>{t("help." + key)}</p>
            </article>
          ))}
        </div>
      </section>

      {nightOrders.map(([titleKey, ids]) => (
        <section key={titleKey} className="pt-dict-card" aria-labelledby={"pt-help-" + titleKey}>
          <h2 id={"pt-help-" + titleKey} className="pt-dict-subtitle">
            {t(titleKey)}
          </h2>
          <ol className="pt-help-order">
            {ids.map((id) => (
              <li key={id}>{roleName(id)}</li>
            ))}
          </ol>
          <p className="pt-ref-note">
            {t(titleKey === "firstNightList" ? "noBluffs" : "help.nightExceptions")}
          </p>
        </section>
      ))}

      <section className="pt-dict-card" aria-labelledby="pt-help-voting">
        <h2 id="pt-help-voting" className="pt-dict-subtitle">
          {t("votingHelp")}
        </h2>
        <ul className="pt-help-voting">
          {votingKeys.map((key) => (
            <li key={key}>{t(key)}</li>
          ))}
        </ul>
      </section>

      <section className="pt-dict-card" aria-labelledby="pt-help-roles">
        <h2 id="pt-help-roles" className="pt-dict-subtitle">
          {t("roleList")}
        </h2>
        <div className="pt-help-roles">
          {listed.map((role) => (
            <details key={role.id} className="pt-help-role" data-help-role={role.id}>
              <summary>
                <RoleToken ports={ports} role={role} />
                <b className="pt-help-role-name">{role.name}</b>
                <span className="pt-help-role-team">{ports.strings.teamText(role.team)}</span>
              </summary>
              <p className="pt-help-role-ability">{role.ability ?? ""}</p>
            </details>
          ))}
        </div>
      </section>

      <DictionaryFooter ports={ports} />
    </div>
  );
}
