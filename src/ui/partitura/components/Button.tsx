import type { ButtonHTMLAttributes } from "react";
import { buttonClassName, type ButtonVariant } from "./classes.ts";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  block?: boolean;
}

export function Button({
  variant = "secondary",
  block = false,
  className,
  type = "button",
  ...props
}: ButtonProps) {
  return <button {...props} type={type} className={buttonClassName(variant, block, className)} />;
}
