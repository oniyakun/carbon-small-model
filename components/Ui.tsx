"use client";

import { useLayoutEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "motion/react";
import { Check, CircleAlert, X } from "lucide-react";
import { PopIn } from "./Motion";
import { cn } from "@/lib/utils";

export interface ToastItem {
  id: number;
  message: string;
  type: "ok" | "error";
}

type SurfaceProps = {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  dismissible?: boolean;
  className?: string;
};

// Native modal semantics keep keyboard focus within the topmost dialog, even
// when a report or confirmation opens over an in-progress worker task.
export function DialogSurface({
  open, onClose, title, children, dismissible = true, className,
}: SurfaceProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const pointerStartedOutside = useRef(false);
  useLayoutEffect(() => {
    const dialog = ref.current;
    if (!dialog || !open) return;
    dialog.showModal();
    const field = dialog.querySelector<HTMLElement>(
      ".modal-card input:not(:disabled):not([type=checkbox]):not([type=hidden]):not([type=file]),.modal-card textarea:not(:disabled)",
    );
    const target = field ?? dialog.querySelector<HTMLElement>(".modal-heading h2,.task-window-header strong");
    target?.focus({ preventScroll: true });
    return () => dialog.close();
  }, [open]);

  return createPortal(
    <dialog
      className={cn("modal-backdrop", className)}
      ref={ref}
      aria-label={title}
      onCancel={(event) => {
        event.stopPropagation();
        event.preventDefault();
        if (dismissible) onClose();
      }}
      onPointerDown={(event) => {
        pointerStartedOutside.current = event.target === event.currentTarget;
      }}
      onClick={(event) => {
        event.stopPropagation();
        if (dismissible && pointerStartedOutside.current && event.target === event.currentTarget) onClose();
        pointerStartedOutside.current = false;
      }}
    >
      {children}
    </dialog>,
    document.body,
  );
}

export function Modal({
  open, onClose, title, eyebrow, children, wide = false, dismissible = true, className,
}: SurfaceProps & { eyebrow?: string; wide?: boolean }) {
  return (
    <AnimatePresence>
    {open && <DialogSurface open onClose={onClose} title={title} dismissible={dismissible}>
      <PopIn className={cn("modal-card", wide && "wide", className)}>
        {(title || dismissible) && (
          <div className="modal-heading">
            <div>
              {eyebrow && <div className="modal-eyebrow">{eyebrow}</div>}
              {title && <h2 tabIndex={-1}>{title}</h2>}
            </div>
            {dismissible && (
              <button type="button" className="icon-btn" onClick={onClose} aria-label="关闭弹窗">
                <X size={18} />
              </button>
            )}
          </div>
        )}
        {children}
      </PopIn>
    </DialogSurface>}
    </AnimatePresence>
  );
}

export function ToastStack({
  items, onDismiss,
}: { items: ToastItem[]; onDismiss: (id: number) => void }) {
  const stack = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = stack.current;
    if (!node?.showPopover) return;
    if (items.length && !node.matches(":popover-open")) node.showPopover();
  }, [items]);

  return (
    <div ref={stack} popover="manual" className="toast-stack" aria-live="polite">
      <AnimatePresence initial={false} onExitComplete={() => {
        if (!items.length) stack.current?.hidePopover?.();
      }}>
        {items.map((item) => (
          <PopIn key={item.id} className={cn("toast", item.type === "error" && "toast-error")} role="status">
            {item.type === "error" ? <CircleAlert size={16} /> : <Check size={16} />}
            <span>{item.message}</span>
            <button className="icon-btn" aria-label="关闭提示" onClick={() => onDismiss(item.id)}><X size={15} /></button>
          </PopIn>
        ))}
      </AnimatePresence>
    </div>
  );
}
