import * as DialogPrimitive from "@radix-ui/react-dialog";
import type { ReactNode } from "react";
import { Button } from "./Button.tsx";

export interface DialogProps {
  open: boolean;
  onOpenChange(open: boolean): void;
  trigger: ReactNode;
  title: string;
  description?: string;
  children?: ReactNode;
  footer?: ReactNode;
  closeLabel: string;
  onCloseAutoFocus?: (event: Event) => void;
}

export function DialogClose({ children }: { children: ReactNode }) {
  return <DialogPrimitive.Close asChild>{children}</DialogPrimitive.Close>;
}

export function Dialog({
  open,
  onOpenChange,
  trigger,
  title,
  description,
  children,
  footer,
  closeLabel,
  onCloseAutoFocus,
}: DialogProps) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Trigger asChild>{trigger}</DialogPrimitive.Trigger>
      <DialogPrimitive.Portal>
        <div data-ui="partitura">
          <DialogPrimitive.Overlay className="pt-dialog__overlay" />
          <DialogPrimitive.Content
            className="pt-dialog"
            aria-modal="true"
            onCloseAutoFocus={onCloseAutoFocus}
          >
            <DialogPrimitive.Title className="pt-dialog__title">{title}</DialogPrimitive.Title>
            {description ? (
              <DialogPrimitive.Description className="pt-dialog__description">
                {description}
              </DialogPrimitive.Description>
            ) : null}
            <div className="pt-dialog__body">{children}</div>
            <div className="pt-dialog__actions">
              {footer ?? (
                <DialogClose>
                  <Button>{closeLabel}</Button>
                </DialogClose>
              )}
            </div>
          </DialogPrimitive.Content>
        </div>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
