import { useId, type ReactNode } from "react";
import { cx } from "../../components/arcane/classes.ts";

export interface PanelProps {
  title?: string;
  eyebrow?: string;
  description?: ReactNode;
  actions?: ReactNode;
  headingLevel?: 2 | 3;
  className?: string;
  children: ReactNode;
}

export function Panel({
  title,
  eyebrow,
  description,
  actions,
  headingLevel = 2,
  className,
  children,
}: PanelProps) {
  const titleId = useId();
  const Heading = headingLevel === 3 ? "h3" : "h2";
  const hasHead = Boolean(eyebrow || title || actions);

  return (
    <section className={cx("pt-panel", className)} aria-labelledby={title ? titleId : undefined}>
      {hasHead ? (
        <header className="pt-panel__head">
          <div className="pt-panel__heading">
            {eyebrow ? <span className="pt-panel__eyebrow">{eyebrow}</span> : null}
            {title ? (
              <Heading className="pt-panel__title" id={titleId}>
                {title}
              </Heading>
            ) : null}
            {description ? <div className="pt-panel__description">{description}</div> : null}
          </div>
          {actions ? <div className="pt-panel__actions">{actions}</div> : null}
        </header>
      ) : null}
      <div className="pt-panel__body">{children}</div>
    </section>
  );
}
