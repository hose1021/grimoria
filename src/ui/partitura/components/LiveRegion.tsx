import { cx } from "../../components/arcane/classes.ts";
import { liveRegionAttributes, type LivePoliteness } from "./a11y.ts";

export interface LiveRegionProps {
  message: string;
  politeness?: LivePoliteness;
  className?: string;
}

export function LiveRegion({ message, politeness = "polite", className }: LiveRegionProps) {
  return (
    <div {...liveRegionAttributes(politeness)} className={cx("pt-live", className)}>
      {message}
    </div>
  );
}
