// The host's private role card for one player: artwork, ability and flavor.
// It opens from the roster and the day seat sheet without touching the store.
import { useState } from "react";
import { isString } from "../../../../core/model/external.ts";
import type { Role } from "../../../../core/model/types.ts";
import type { ShellPorts } from "../../../ports.ts";
import { buttonClassName, Dialog } from "../../components/index.ts";

export interface TableRoleCardDialogProps {
  ports: ShellPorts;
  role: Role | null;
  act?: string;
  label?: string;
}

export function TableRoleCardDialog({
  ports,
  role,
  act = "role-card",
  label,
}: TableRoleCardDialogProps) {
  const t = ports.strings.t;
  const [open, setOpen] = useState(false);
  const text = label ?? t("roleCard");

  if (!role) {
    return (
      <button className={buttonClassName("secondary")} type="button" data-act={act} disabled>
        {text}
      </button>
    );
  }

  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
      trigger={
        <button className={buttonClassName("secondary")} type="button" data-act={act}>
          {text}
        </button>
      }
      title={role.name}
      description={ports.strings.teamText(role.team)}
      closeLabel={t("close")}
    >
      <div className="pt-role-card" data-table-role-card={role.id}>
        <img className="pt-role-card__art" src={ports.roles.image(role)} alt="" />
        <div className="pt-role-card__copy">
          <p className="pt-role-card__ability">{role.ability || ""}</p>
          {isString(role.flavor) && role.flavor ? (
            <p className="pt-role-card__flavor">{role.flavor}</p>
          ) : null}
        </div>
      </div>
    </Dialog>
  );
}
