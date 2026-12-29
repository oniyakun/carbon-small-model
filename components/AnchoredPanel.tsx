"use client";

import { useLayoutEffect, useRef, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";

export function AnchoredPanel({ anchor, children, label, close, align = "start", className = "" }: {
  anchor: RefObject<HTMLButtonElement | null>;
  children: ReactNode;
  label: string;
  close: () => void;
  align?: "start" | "end";
  className?: string;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const button = anchor.current;
    const el = panel.current;
    if (!el || !button) return;
    const viewport = window.visualViewport;
    const position = () => {
      const rect = button.getBoundingClientRect();
      const top = viewport?.offsetTop ?? 0;
      const bottom = top + (viewport?.height ?? window.innerHeight);
      const above = rect.top - top - 20;
      const below = bottom - rect.bottom - 20;
      if (rect.bottom < top || rect.top > bottom) return close();
      const up = above >= el.scrollHeight || above > below;
      el.style.maxHeight = Math.max(0, up ? above : below) + "px";
      const x = align === "start" ? rect.left : rect.right - el.offsetWidth;
      el.style.left = Math.max(12, Math.min(x, document.documentElement.clientWidth - el.offsetWidth - 12)) + "px";
      el.style.top = (up ? rect.top - el.offsetHeight - 8 : rect.bottom + 8) + "px";
    };
    const outside = (event: Event) => {
      const node = event.target as Node;
      if (!el.contains(node) && !button.contains(node)) close();
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.isComposing) return;
      close();
      button.focus({ preventScroll: true });
    };
    position();
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    viewport?.addEventListener("resize", position);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
      viewport?.removeEventListener("resize", position);
    };
  }, [anchor, align, close]);

  useLayoutEffect(() => {
    const el = panel.current;
    const target = el?.querySelector<HTMLElement>('[aria-pressed="true"]') ??
      el?.querySelector<HTMLElement>('input,button:not(:disabled)');
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "nearest" });
  }, []);

  return createPortal(
    <div ref={panel} className={`chat-panel ${className}`} role="group" aria-label={label}>{children}</div>,
    document.body,
  );
}
