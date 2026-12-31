// Shared Partitura class vocabulary. Components compose these names with the
// scoped CSS under `[data-ui="partitura"]`.
import { cx } from "../../components/arcane/classes.ts";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function buttonClassName(
  variant: ButtonVariant = "secondary",
  block = false,
  className?: string,
): string {
  return cx("pt-btn", `pt-btn--${variant}`, block && "pt-btn--block", className);
}
