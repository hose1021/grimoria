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
import { UiVariantSwitch } from "../../shell/UiVariantSwitch.tsx";
import { DictionaryFooter, RoleToken, teamDotClass } from "./parts.tsx";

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
      <section className="pt-dict-card">
        <h2 className="pt-dict-subtitle">
          {scriptName} · {t("rulesFull")}
        </h2>
        <p className="pt-dict-lead">{t("publicHint")}</p>
        {bmr ? <p className="pt-ref-note">{t("bmrHelpNote")}</p> : null}
        <ul className="pt-help-list" data-partitura-help-list="">
          {Array.from({ length: 8 }, (_, index) => (
            <li key={index}>{t(`partitura.helpBullet${index + 1}`)}</li>
          ))}
        </ul>
      </section>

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

      <section className="pt-dict-card" aria-labelledby="pt-help-legend" data-partitura-legend="">
        <h2 id="pt-help-legend" className="pt-dict-subtitle">
          {t("partitura.legendTitle")}
        </h2>
        <div className="pt-legend-row">
          {(["townsfolk", "outsider", "minion", "demon"] as const).map((team) => (
            <span key={team} className={`pt-team-pill pt-team-pill--${team}`}>
              <span aria-hidden="true" className={`pt-team-dot ${teamDotClass(team)}`} />
              {ports.strings.teamText(team)}
            </span>
          ))}
          <span className="pt-panel-tag">{t("partitura.legendDead")}</span>
          <span className="pt-panel-tag">{t("partitura.legendGhost")}</span>
          <span className="pt-panel-tag">{t("partitura.legendYes")}</span>
        </div>
      </section>

      <section className="pt-dict-card" aria-label={t("partitura.switchUiLabel")}>
        <UiVariantSwitch ports={ports} />
      </section>

      <DictionaryFooter ports={ports} />
    </div>
  );
}
