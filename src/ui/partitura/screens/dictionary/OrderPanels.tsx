import type { ShellPorts } from "../../../ports.ts";
import { supportLabelKey, type ReferenceSupport } from "./reference-catalog.ts";

export interface OrderStep {
  id: string;
  label: string;
  support: ReferenceSupport | null;
}

export interface OrderGroup {
  key: string;
  title: string;
  steps: readonly OrderStep[];
}

export function OrderPanels({
  ports,
  groups,
}: {
  ports: ShellPorts;
  groups: readonly OrderGroup[];
}) {
  const t = ports.strings.t;

  return (
    <div className="pt-order-grid" data-order-grid="">
      {groups.map((group) => (
        <section key={group.key} className="pt-dict-card">
          <div className="pt-panel-head">
            <h2 className="pt-dict-subtitle">{group.title}</h2>
            <span className="pt-panel-tag">
              {t("partitura.orderSteps", { count: group.steps.length })}
            </span>
          </div>
          <ol className="pt-order-list">
            {group.steps.map((step, index) => (
              <li key={`${step.id}:${index}`} data-order-role={step.id}>
                <span className="pt-order-num">{index + 1}</span>
                <span className="pt-order-copy">
                  <span className="pt-order-role">{step.label}</span>
                  {step.support ? (
                    <span className="pt-order-meta">{t(supportLabelKey(step.support))}</span>
                  ) : null}
                </span>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}
