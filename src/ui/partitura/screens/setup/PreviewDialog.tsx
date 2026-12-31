import { requiredBluffs } from "../../../../core/model/rules.ts";
import type { GameState } from "../../../../core/model/types.ts";
import type { ShellPorts } from "../../../ports.ts";
import { Button, Dialog } from "../../components/index.ts";
import { previewNote, setupRoleOf, TEAMS } from "./setup-model.ts";
import type { SetupEntry } from "./setup-model.ts";

export interface PreviewDialogProps {
  ports: ShellPorts;
  state: GameState;
  entry: SetupEntry | null;
  onClose(): void;
  onApply(entry: SetupEntry): void;
}

export function PreviewDialog({ ports, state, entry, onClose, onApply }: PreviewDialogProps) {
  const t = ports.strings.t;

  if (!entry) return null;
  const roleOf = (id: string) => setupRoleOf(ports.roles, state.script, id);
  const facts = ports.presets.mechanics(entry.roles);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      trigger={<span hidden data-setup-preview-anchor="" />}
      title={entry.label || t("bag.previewBag")}
      closeLabel={t("close")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("cancel")}
          </Button>
          <Button
            variant="primary"
            data-setup-act="apply-preview"
            disabled={entry.valid === false}
            onClick={() => onApply(entry)}
          >
            {t("apply")}
          </Button>
        </>
      }
    >
      <div className="pt-setup-preview" data-setup-preview="">
        {TEAMS.map((team) => {
          const ids = entry.roles.filter((id) => roleOf(id).team === team);

          if (!ids.length) return null;

          return (
            <section key={team}>
              <h3>{t(team)}</h3>
              <div className="pt-setup-token-row">
                {ids.map((id) => {
                  const role = roleOf(id);

                  return (
                    <span className="pt-setup-token" key={id} data-team={role.team}>
                      <img src={ports.roles.image(role)} alt="" />
                      <b>{role.name}</b>
                    </span>
                  );
                })}
              </div>
            </section>
          );
        })}
        <p className="pt-setup-note">
          {previewNote(entry, ports.presets, t, entry.noteKey || "bag.previewBag")}
        </p>
        {requiredBluffs(entry.roles.length) && entry.bluffs && entry.bluffs.length ? (
          <section>
            <h3>{t("bluffs")}</h3>
            <div className="pt-setup-token-row">
              {entry.bluffs.map((id) => {
                const role = roleOf(id);

                return (
                  <span className="pt-setup-token" key={id} data-team={role.team}>
                    <img src={ports.roles.image(role)} alt="" />
                    <b>{role.name}</b>
                  </span>
                );
              })}
            </div>
          </section>
        ) : null}
        {facts.drunk && entry.drunkShownId ? (
          <p className="pt-setup-note">
            {t("drunkShown")}: {roleOf(entry.drunkShownId).name}
          </p>
        ) : null}
        {facts.lunatic && entry.lunaticShownId ? (
          <p className="pt-setup-note">
            {t("lunaticShown")}: {roleOf(entry.lunaticShownId).name}
          </p>
        ) : null}
        {facts.evilTwin && entry.evilTwinGoodId ? (
          <p className="pt-setup-note">
            {t("evilTwinGood")}: {roleOf(entry.evilTwinGoodId).name}
          </p>
        ) : null}
        <p className="pt-setup-note">{t("legalNotBalanced")}</p>
      </div>
    </Dialog>
  );
}
