import type { Script } from "../../../../core/model/types.ts";
import type { ShellPorts } from "../../../ports.ts";
import { setupRoleOf, scriptStatus } from "./setup-model.ts";

const SUPPORT_LEVEL_KEY = {
  verified: "scriptLevelVerified",
  "requires-storyteller-choice": "scriptLevelStoryteller",
  unsupported: "scriptLevelUnsupported",
} as const;

export function ScriptSupport({ ports, script }: { ports: ShellPorts; script: Script }) {
  const t = ports.strings.t;
  const { support, compatibility } = scriptStatus(script);
  const roleName = (id: string) => setupRoleOf(ports.roles, script, id).name;

  return (
    <div className="pt-setup-support" data-script-support={support.level} data-setup-support="">
      <b>{t(SUPPORT_LEVEL_KEY[support.level])}</b>
      <span data-support-level="verified" data-support-count={support.counts.verified}>
        {t("scriptSupportVerified", { count: support.counts.verified })}
      </span>
      <span
        data-support-level="requires-storyteller-choice"
        data-support-count={support.counts["requires-storyteller-choice"]}
      >
        {t("scriptSupportStoryteller", {
          count: support.counts["requires-storyteller-choice"],
        })}
      </span>
      <span data-support-level="unsupported" data-support-count={support.counts.unsupported}>
        {t("scriptSupportUnsupported", { count: support.counts.unsupported })}
      </span>
      {support.jinxes.map((pair) => (
        <span
          className="pt-setup-jinx"
          data-setup-jinx={pair.source}
          key={pair.source}
          title={pair.source}
        >
          {t("scriptJinx", { pair: pair.roles.map(roleName).join(" + ") })}: {pair.reason}
        </span>
      ))}
      {compatibility.mixed ? (
        <span data-mixed-mode={compatibility.automatic ? "automatic" : "manual"}>
          {t(compatibility.automatic ? "scriptMixedAutomatic" : "scriptMixedManual")}
        </span>
      ) : null}
      {compatibility.interactions
        .filter((entry) => entry.status !== "verified")
        .map((entry) => {
          const pair = entry.roles.map(roleName).join(" + ");

          return (
            <span
              className="pt-setup-interaction"
              key={entry.id}
              data-interaction={entry.id}
              data-interaction-status={entry.status}
              title={entry.source}
            >
              {t(
                entry.status === "requires-storyteller-choice"
                  ? "scriptInteractionChoice"
                  : "scriptInteractionUnsupported",
                { pair },
              )}
            </span>
          );
        })}
    </div>
  );
}
