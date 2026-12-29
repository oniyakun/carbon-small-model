"use client";

import { useEffect } from "react";
import { AnimatePresence } from "motion/react";
import { X } from "lucide-react";
import { Backdrop, PopIn } from "./Motion";
import { cn } from "@/lib/utils";

export interface ToastItem {
  id: number;
  message: string;
  type: "ok" | "error";
}

export function BrandMark({
  size = "md",
  className,
  children = "碳",
}: {
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <span
      className={cn("brand-mark", size !== "md" && size, className)}
      aria-hidden="true"
    >
      {children}
    </span>
  );
}

export function Modal({
  open,
  onClose,
  title,
  eyebrow,
  children,
  wide = false,
  dismissible = true,
  className,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  eyebrow?: string;
  children: React.ReactNode;
  wide?: boolean;
  dismissible?: boolean;
  className?: string;
}) {
  useEffect(() => {
    if (!open || !dismissible) return;
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [dismissible, onClose, open]);

  return (
    <AnimatePresence>
      {open && (
        <Backdrop
          className="modal-backdrop"
          role="presentation"
          onMouseDown={(event) => {
            if (dismissible && event.target === event.currentTarget) onClose();
          }}
        >
          <PopIn
            className={cn("modal-card", wide && "wide", className)}
            role="dialog"
            aria-modal="true"
            aria-label={title}
          >
            {(title || dismissible) && (
              <div className="modal-heading">
                <div>
                  {eyebrow && <div className="modal-eyebrow">{eyebrow}</div>}
                  {title && <h2>{title}</h2>}
                </div>
                {dismissible && (
                  <button className="icon-btn" onClick={onClose} aria-label="关闭弹窗">
                    <X size={19} />
                  </button>
                )}
              </div>
            )}
            {children}
          </PopIn>
        </Backdrop>
      )}
    </AnimatePresence>
  );
}

export function ToastStack({
  items,
  onDismiss,
}: {
  items: ToastItem[];
  onDismiss: (id: number) => void;
}) {
  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      <AnimatePresence initial={false}>
        {items.map((item) => (
          <PopIn
            key={item.id}
            className={cn("toast", item.type === "error" && "toast-error")}
            onClick={() => onDismiss(item.id)}
            title="点击关闭"
            role="status"
          >
            {item.message}
          </PopIn>
        ))}
      </AnimatePresence>
    </div>
  );
}

export function LoadingDots() {
  return (
    <span className="thinking-dots" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}
