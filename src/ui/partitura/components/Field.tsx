import { cloneElement, type ReactElement } from "react";
import { cx } from "../../components/arcane/classes.ts";
import { fieldA11y } from "./a11y.ts";

export interface FieldControlProps {
  id?: string | undefined;
  className?: string | undefined;
  required?: boolean | undefined;
  "aria-describedby"?: string | undefined;
  "aria-invalid"?: boolean | "true" | "false" | undefined;
}

export interface FieldProps {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  required?: boolean;
  className?: string;
  children: ReactElement<FieldControlProps>;
}

export function Field({
  id,
  label,
  hint,
  error,
  required = false,
  className,
  children,
}: FieldProps) {
  const a11y = fieldA11y({ id, hint, error });
  const existingDescription = children.props["aria-describedby"];

  const describedBy =
    [existingDescription, a11y.describedBy].filter(Boolean).join(" ") || undefined;

  const control = cloneElement(children, {
    id,
    className: cx("pt-field__control", children.props.className),
    required: required || children.props.required,
    "aria-describedby": describedBy,
    "aria-invalid": error ? true : children.props["aria-invalid"],
  });

  return (
    <div className={cx("pt-field", className)}>
      <label className="pt-field__label" htmlFor={id}>
        {label}
        {required ? (
          <span className="pt-field__required" aria-hidden="true">
            {" *"}
          </span>
        ) : null}
      </label>
      {control}
      {a11y.hintId ? (
        <p className="pt-field__hint" id={a11y.hintId}>
          {hint}
        </p>
      ) : null}
      {a11y.errorId ? (
        <p className="pt-field__error" id={a11y.errorId} role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
