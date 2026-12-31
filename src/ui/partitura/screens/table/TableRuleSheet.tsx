// Partitura's in-table role reference. It reuses the production quick-facts
// mapping and reference source lookup inside the scoped Partitura dialog.
import { useEffect, useState } from "react";
import type { NightStep, Role } from "../../../../core/model/types.ts";
import type { ShellPorts } from "../../../ports.ts";
import { loadReference } from "../../../screens/reference/data.ts";
import { ruleSheetFacts } from "../../../screens/table/rule-sheet.tsx";
import { buttonClassName, Dialog } from "../../components/index.ts";

export interface TableRuleButtonProps {
  ports: ShellPorts;
  role: Role;
  step?: NightStep | undefined;
}

export function TableRuleButton({ ports, role, step }: TableRuleButtonProps) {
  const t = ports.strings.t;
  const [open, setOpen] = useState(false);
  const [source, setSource] = useState<{ roleId: string; url: string } | null>(null);
  const { whenKey, targetKey } = ruleSheetFacts(role, step);

  useEffect(() => {
    if (!open) return;

    let active = true;

    // The source revision is canonical; only the displayed ability is localized.
    loadReference(ports.assets.url("assets/data/reference.json"))
      .then((data) => {
        const entry = data.roles[role.id];

        if (active && entry) setSource({ roleId: role.id, url: entry.url });
      })
      .catch(() => {
        // The printed ability and the local reference stay usable.
      });

    return () => {
      active = false;
    };
  }, [open, role.id, ports.assets]);

  const sourceUrl = source?.roleId === role.id ? source.url : null;

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button className={buttonClassName("secondary")} type="button" data-act="table-rule">
          {t("referenceInPlay")}
        </button>
      }
      title={role.name}
      description={t("referenceQuick")}
      closeLabel={t("close")}
    >
      <div className="pt-rule-sheet" data-table-rule-sheet="">
        <p className="pt-rule-sheet__ability">{role.ability}</p>
        {whenKey || targetKey ? (
          <dl className="pt-rule-sheet__facts">
            {whenKey ? (
              <div>
                <dt>{t("night")}:</dt>
                <dd>{t(whenKey)}</dd>
              </div>
            ) : null}
            {targetKey ? (
              <div>
                <dt>{t("referenceTarget")}:</dt>
                <dd>{t(targetKey)}</dd>
              </div>
            ) : null}
          </dl>
        ) : null}
        <div className="pt-rule-sheet__links">
          <a
            className="pt-rule-sheet__link"
            href={ports.router.path(`reference/${role.id}`)}
            target="_blank"
            rel="noopener noreferrer"
          >
            {t("referenceNav")}
          </a>
          {sourceUrl ? (
            <a
              className="pt-rule-sheet__link"
              href={sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              {t("referenceSources")}
            </a>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
