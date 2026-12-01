import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { cn } from "../cn";

// ── Dialog ───────────────────────────────────────────────────────────
export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
}

/** Modal dialog: focus trap, Escape to close, focus restored on close, scroll locked. */
export function Dialog({ open, onClose, title, description, children, footer, size = "md" }: DialogProps) {
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const focusables = () =>
      Array.from(panel.current?.querySelectorAll<HTMLElement>('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])') ?? []).filter((el) => !el.hasAttribute("disabled"));
    (focusables()[0] ?? panel.current)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
      } else if (e.key === "Tab") {
        const f = focusables();
        if (!f.length) return;
        const first = f[0]!, last = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = overflow;
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open || typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-dialog flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-[#10211F]/30 backdrop-blur-[2px]" onClick={onClose} aria-hidden="true" />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-t`}
        aria-describedby={description ? `${id}-d` : undefined}
        tabIndex={-1}
        className={cn("relative w-full rounded-xl border border-border bg-surface shadow-lg focus:outline-none", size === "sm" ? "max-w-sm" : size === "md" ? "max-w-lg" : "max-w-3xl")}
      >
        <div className="px-6 pt-5">
          <h2 id={`${id}-t`} className="text-h4 text-text">{title}</h2>
          {description && <p id={`${id}-d`} className="mt-1 text-body-sm text-text-secondary">{description}</p>}
        </div>
        {children && <div className="px-6 py-4">{children}</div>}
        {footer && <div className="flex justify-end gap-2 border-t border-border px-6 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}

// ── Tooltip ──────────────────────────────────────────────────────────
export function Tooltip({ content, children, side = "top" }: { content: ReactNode; children: ReactNode; side?: "top" | "bottom" | "right" }) {
  const id = useId();
  const pos = side === "top" ? "bottom-full left-1/2 mb-1.5 -translate-x-1/2" : side === "bottom" ? "top-full left-1/2 mt-1.5 -translate-x-1/2" : "left-full top-1/2 ml-1.5 -translate-y-1/2";
  return (
    <span className="group/tt relative inline-flex" aria-describedby={id}>
      {children}
      <span id={id} role="tooltip" className={cn("pointer-events-none absolute z-tooltip whitespace-nowrap rounded-sm bg-text px-2 py-1 text-caption text-white opacity-0 shadow-md transition-opacity delay-300 duration-fast group-focus-within/tt:opacity-100 group-hover/tt:opacity-100", pos)}>
        {content}
      </span>
    </span>
  );
}

// ── Toasts ───────────────────────────────────────────────────────────
export interface ToastItem {
  id: number;
  title: string;
  description?: string;
  tone: "info" | "success" | "danger";
}
type ToastApi = (t: Omit<ToastItem, "id" | "tone"> & { tone?: ToastItem["tone"]; durationMs?: number }) => void;
const ToastCtx = createContext<ToastApi | null>(null);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const push = useCallback<ToastApi>(({ durationMs = 4500, tone = "info", ...t }) => {
    const id = ++seq.current;
    setItems((x) => [...x.slice(-3), { id, tone, ...t }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), durationMs);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed bottom-4 right-4 z-toast flex w-[340px] max-w-[calc(100vw-32px)] flex-col gap-2" aria-live="polite" aria-atomic="false">
        {items.map((t) => (
          <div key={t.id} role={t.tone === "danger" ? "alert" : "status"}
            className={cn("pointer-events-auto rounded-lg border bg-surface px-4 py-3 shadow-lg", t.tone === "danger" ? "border-danger/30" : t.tone === "success" ? "border-success/30" : "border-border")}>
            <p className={cn("text-body-sm font-semibold", t.tone === "danger" ? "text-danger" : t.tone === "success" ? "text-success" : "text-text")}>{t.title}</p>
            {t.description && <p className="mt-0.5 text-body-sm text-text-secondary">{t.description}</p>}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastCtx);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}

// ── Menu ─────────────────────────────────────────────────────────────
export interface MenuItem {
  label: string;
  onSelect: () => void;
  icon?: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  shortcut?: string;
}

/** Accessible dropdown menu (button + role=menu, arrow-key navigation). */
export function Menu({ trigger, items, align = "end", label }: { trigger: ReactNode; items: MenuItem[]; align?: "start" | "end"; label: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    root.current?.querySelector<HTMLElement>('[role="menuitem"]:not([disabled])')?.focus();
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const onKey = (e: React.KeyboardEvent) => {
    const els = Array.from(root.current?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([disabled])') ?? []);
    const i = els.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") { e.preventDefault(); els[(i + 1) % els.length]?.focus(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); els[(i - 1 + els.length) % els.length]?.focus(); }
    else if (e.key === "Escape") { setOpen(false); (root.current?.querySelector("button") as HTMLElement)?.focus(); }
  };
  return (
    <div ref={root} className="relative inline-flex" onKeyDown={onKey}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} aria-controls={id} aria-label={label} onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center rounded-sm focus-visible:outline-none focus-visible:shadow-focus">
        {trigger}
      </button>
      {open && (
        <div id={id} role="menu" className={cn("absolute top-full z-dropdown mt-1 min-w-[180px] rounded-md border border-border bg-surface p-1 shadow-lg", align === "end" ? "right-0" : "left-0")}>
          {items.map((it) => (
            <button key={it.label} type="button" role="menuitem" disabled={it.disabled}
              onClick={() => { setOpen(false); it.onSelect(); }}
              className={cn("flex w-full items-center gap-2 rounded-sm px-2.5 py-1.5 text-left text-body-sm focus:bg-surface2 focus:outline-none hover:bg-surface2 disabled:opacity-40", it.danger ? "text-danger" : "text-text")}>
              {it.icon}
              <span className="flex-1">{it.label}</span>
              {it.shortcut && <kbd className="font-mono text-[10px] text-text-muted">{it.shortcut}</kbd>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
