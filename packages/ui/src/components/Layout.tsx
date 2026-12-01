import { useId, useState, type ReactNode } from "react";
import { cn } from "../cn";

export function Card({ className, children, interactive }: { className?: string; children: ReactNode; interactive?: boolean }) {
  return (
    <div className={cn("rounded-lg border border-border bg-surface shadow-xs", interactive && "transition-shadow duration-fast hover:shadow-md", className)}>
      {children}
    </div>
  );
}

export interface TabItem<T extends string> {
  id: T;
  label: ReactNode;
}

/** Tabs with roving focus (ARIA tabs pattern). Renders only the tab list; panels are up to the caller. */
export function Tabs<T extends string>({ items, value, onChange, size = "md", className, label }: {
  items: TabItem<T>[];
  value: T;
  onChange: (v: T) => void;
  size?: "sm" | "md";
  className?: string;
  label: string;
}) {
  const onKey = (e: React.KeyboardEvent, i: number) => {
    const n = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!n) return;
    e.preventDefault();
    const next = items[(i + n + items.length) % items.length]!;
    onChange(next.id);
    (e.currentTarget.parentElement?.children[(i + n + items.length) % items.length] as HTMLElement)?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className={cn("inline-flex items-center gap-0.5 rounded-md bg-surface2 p-0.5", className)}>
      {items.map((t, i) => (
        <button key={t.id} type="button" role="tab" aria-selected={value === t.id} tabIndex={value === t.id ? 0 : -1}
          onClick={() => onChange(t.id)} onKeyDown={(e) => onKey(e, i)}
          className={cn("rounded-sm font-medium transition-colors duration-fast focus-visible:outline-none focus-visible:shadow-focus",
            size === "sm" ? "px-2.5 py-1 text-caption" : "px-3 py-1.5 text-body-sm",
            value === t.id ? "bg-surface text-text shadow-xs" : "text-text-secondary hover:text-text")}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

/** Collapsible section for editor property panels. */
export function PanelSection({ title, children, defaultOpen = true, actions }: { title: string; children: ReactNode; defaultOpen?: boolean; actions?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  const id = useId();
  return (
    <section className="border-b border-border">
      <div className="flex items-center justify-between px-3 py-2">
        <button type="button" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)}
          className="flex flex-1 items-center gap-1.5 text-left text-label uppercase tracking-[0.06em] text-text-secondary-strong hover:text-text focus-visible:outline-none">
          <svg width="10" height="10" viewBox="0 0 10 10" className={cn("transition-transform duration-fast", open ? "rotate-90" : "")} aria-hidden="true">
            <path d="M3 1.5L6.5 5 3 8.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          {title}
        </button>
        {actions}
      </div>
      {open && <div id={id} className="px-3 pb-3">{children}</div>}
    </section>
  );
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="rounded-xs border border-border bg-surface2 px-1.5 py-0.5 font-mono text-[10px] text-text-secondary">{children}</kbd>;
}
