import { LoaderCircle, Search, X } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import type { AppState } from "@/lib/types";
import { Modal } from "./Ui";

export type Act = (action: string, payload?: Record<string, unknown>) => Promise<unknown>;

export interface PageProps {
  state: AppState;
  act: Act;
  notify: (message: string, type?: "ok" | "error") => void;
}

export function PageIntro({ title, description, actions }: {
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="sec-intro">
      <h1>{title}</h1>
      {actions && <div className="sec-intro-actions">{actions}</div>}
      {description && <p>{description}</p>}
    </header>
  );
}

export function SearchBox({ query, onChange, placeholder, autoFocus }: {
  query: string;
  onChange: (query: string) => void;
  placeholder: string;
  autoFocus?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="sec-search">
      <Search size={18} aria-hidden />
      <input
        ref={input}
        value={query}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={placeholder}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape" && !event.nativeEvent.isComposing) onChange("");
        }}
      />
      {query && (
        <button type="button" className="icon-btn" onClick={() => {
          onChange("");
          input.current?.focus();
        }} aria-label="清空搜索">
          <X size={16} />
        </button>
      )}
    </div>
  );
}

export function EmptyState({ icon, title, text, action }: {
  icon: ReactNode;
  title: string;
  text: string;
  action?: ReactNode;
}) {
  return (
    <div className="sec-empty">
      {icon}
      <strong>{title}</strong>
      <p>{text}</p>
      {action}
    </div>
  );
}

export function Loading({ children }: { children: ReactNode }) {
  return <div className="sec-loading" role="status">
    <LoaderCircle className="sec-spin" size={18} aria-hidden /> {children}
  </div>;
}

// AppShell reports request errors and refreshes the shared state.
export function usePageAction({ act, notify }: Pick<PageProps, "act" | "notify">) {
  const [busy, setBusy] = useState<string | null>(null);
  const pending = useRef(false);

  async function run<T = unknown>(
    action: string,
    payload: Record<string, unknown> = {},
    success?: string,
  ): Promise<T | undefined> {
    if (pending.current) return;
    pending.current = true;
    setBusy(action);
    try {
      const result = await act(action, payload);
      if (success) notify(success);
      return result as T;
    } catch {
      return;
    } finally {
      pending.current = false;
      setBusy(null);
    }
  }

  return { busy, run };
}

export function ConfirmDialog({ title, label, busy, onClose, onConfirm, children, danger, disabled }: {
  title: string;
  label: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
  children: ReactNode;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Modal open onClose={onClose} title={title} dismissible={!busy}>
      {children}
      <div className="modal-actions">
        <button type="button" className="ghost-btn" onClick={onClose} disabled={busy}>取消</button>
        <button type="button" className={danger ? "pill-btn danger" : "pill-btn"}
          onClick={onConfirm} disabled={busy || disabled}>
          {busy && <LoaderCircle size={15} className="sec-spin" aria-hidden />}
          {label}
        </button>
      </div>
    </Modal>
  );
}
