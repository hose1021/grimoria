import { useEffect, useState } from "react";
import type { Role } from "../../../../core/model/types.ts";
import type { ShellPorts } from "../../../ports.ts";
import { buttonClassName, Button, Dialog } from "../../components/index.ts";
import {
  loadTips,
  tipsFile,
  type TipItem,
  type TipsDataset,
} from "../../../screens/sheet-tips/data.ts";

const PREVIEW = 3;

export interface TipsDialogProps {
  ports: ShellPorts;
  role: Role;
  open: boolean;
  onOpenChange(open: boolean): void;
}

export function TipsDialog({ ports, role, open, onOpenChange }: TipsDialogProps) {
  const t = ports.strings.t;
  const lang = ports.locale.current();
  const [dataset, setDataset] = useState<TipsDataset["roles"] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setFailed(false);
    const url = ports.assets.url("assets/data/" + tipsFile(lang));
    loadTips(url)
      .then((next) => {
        if (alive) setDataset(next.roles);
      })
      .catch(() => {
        if (alive) setFailed(true);
      });

    return () => {
      alive = false;
    };
  }, [open, ports, lang, attempt]);

  const tips = dataset?.[role.id];
  const title = t("sheetTipsTitle", { role: role.name });
  const shown = tips ? tips.play.slice(0, PREVIEW) : [];
  const rest = tips ? tips.play.length - shown.length : 0;

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      trigger={<span hidden />}
      title={title}
      closeLabel={t("close")}
    >
      {tips ? (
        <div className="pt-tips" data-tips-dialog={role.id}>
          <p className="pt-tips-main">{tips.main}</p>
          <div className="pt-tips-scroll">
            {shown.length ? (
              <ul className="pt-tips-list">
                {(expanded ? tips.play : shown).map((item, index) => (
                  <Tip key={index} item={item} />
                ))}
              </ul>
            ) : null}
            {rest > 0 ? (
              <button
                type="button"
                className={buttonClassName("ghost", false, "pt-tips-toggle")}
                aria-expanded={expanded}
                onClick={() => setExpanded((value) => !value)}
              >
                {expanded ? t("sheetTipsLess") : t("sheetTipsMore", { count: rest })}
              </button>
            ) : null}
            {tips.bluff.length ? (
              <section className="pt-tips-bluff">
                <h3>{t("sheetTipsBluff", { count: tips.bluff.length })}</h3>
                <ul className="pt-tips-list">
                  {tips.bluff
                    .slice(0, expanded ? tips.bluff.length : PREVIEW)
                    .map((item, index) => (
                      <Tip key={index} item={item} />
                    ))}
                </ul>
              </section>
            ) : null}
          </div>
          <p className="pt-tips-source">{t("sheetTipsSource")}</p>
        </div>
      ) : (
        <div className="pt-ref-state" role="status">
          {failed ? t("referenceLoadFailed") : t("screenLoading")}
          {failed ? (
            <Button
              onClick={() => {
                setFailed(false);
                setAttempt((value) => value + 1);
              }}
            >
              {t("retry")}
            </Button>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}

function Tip({ item }: { item: TipItem }) {
  return (
    <li className="pt-tips-item">
      <span aria-hidden="true" className="pt-bullet-mark">
        ·
      </span>
      <span>
        {item.text}
        {item.subs?.length ? (
          <ul className="pt-tips-subs">
            {item.subs.map((sub, index) => (
              <li key={index}>{sub}</li>
            ))}
          </ul>
        ) : null}
      </span>
    </li>
  );
}
