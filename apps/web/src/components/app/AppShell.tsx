"use client";
import { Badge, IconButton, LogoMark, Menu, Select, cn } from "@forma/ui";
import { Bell, Clapperboard, FolderKanban, Home, Images, LogOut, Menu as MenuIcon, Palette, Settings, Sparkles, Users, Layers } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { api } from "@/lib/api";
import { useRealtimeEvent, useRealtimeStatus } from "@/lib/realtime";
import { useSession } from "@/lib/session";
import { useToast } from "@forma/ui";

const NAV = [
  { href: "/app", label: "Home", icon: Home, exact: true },
  { href: "/app/projects", label: "Projects", icon: FolderKanban },
  { href: "/app/media", label: "Media", icon: Images },
  { href: "/app/color", label: "Color", icon: Palette },
  { href: "/app/motion", label: "Motion", icon: Layers },
  { href: "/app/ai", label: "AI Studio", icon: Sparkles },
  { href: "/app/team", label: "Team", icon: Users },
  { href: "/app/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { user, workspaces, workspace, setWorkspace, signOut } = useSession();
  const path = usePathname();
  const [unread, setUnread] = useState(0);
  const [mobileNav, setMobileNav] = useState(false);
  const editor = /\/(photo|video|color)$/.test(path);
  const toast = useToast();
  const live = useRealtimeStatus();
  useRealtimeEvent("notification", (e) => {
    setUnread((n) => n + 1);
    toast({ title: e.title });
  });
  useEffect(() => {
    api.notifications().then((n) => setUnread(n.unread), () => undefined);
  }, [path]);
  const nav = (
    <nav aria-label="App" className="flex flex-col gap-0.5 p-2">
      {NAV.map((n) => {
        const active = n.exact ? path === n.href : path.startsWith(n.href);
        return (
          <Link key={n.href} href={n.href} onClick={() => setMobileNav(false)} aria-current={active ? "page" : undefined}
            className={cn("flex items-center gap-3 rounded-md px-3 py-2 text-body-sm font-medium transition-colors", active ? "bg-accent-soft text-brand" : "text-text-secondary hover:bg-surface2 hover:text-text")}>
            <n.icon size={18} />{n.label}
          </Link>
        );
      })}
    </nav>
  );
  return (
    <div className="flex h-screen min-h-0 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-3 border-b border-border bg-surface px-3">
        <IconButton label="Open navigation" className="md:hidden" onClick={() => setMobileNav((v) => !v)}><MenuIcon size={18} /></IconButton>
        <Link href="/app" className="flex items-center gap-2" aria-label="FORMA home"><LogoMark size={24} /><span className="hidden text-body font-bold tracking-[0.04em] sm:inline">FORMA</span></Link>
        <div className="mx-2 h-5 w-px bg-border" />
        <Select aria-label="Workspace" className="h-8 w-auto max-w-[220px] text-body-sm" value={workspace.id} onChange={(e) => setWorkspace(e.target.value)}>
          {workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}
        </Select>
        <Badge tone="brand" className="hidden sm:inline-flex">{workspace.plan.toLowerCase()}</Badge>
        <div className="flex-1" />
        <span className="hidden items-center gap-1.5 text-caption text-text-secondary sm:flex" title={live === "open" ? "Live updates connected" : "Reconnecting…"} aria-live="polite">
          <span className={cn("h-2 w-2 rounded-full", live === "open" ? "bg-success" : "bg-warning")} aria-hidden="true" />
          {live === "open" ? "Live" : "Offline"}
        </span>
        <Link href="/app/notifications" className="relative rounded-sm p-2 text-text-secondary hover:bg-surface2" aria-label={`Notifications${unread ? `, ${unread} unread` : ""}`}>
          <Bell size={18} />
          {unread > 0 && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-danger" />}
        </Link>
        <Menu label="Account" trigger={<span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand text-caption font-semibold text-white">{user.name.slice(0, 1).toUpperCase()}</span>}
          items={[{ label: user.email, onSelect: () => undefined, disabled: true }, { label: "Settings", onSelect: () => (window.location.href = "/app/settings"), icon: <Settings size={14} /> }, { label: "Sign out", onSelect: signOut, icon: <LogOut size={14} />, danger: true }]} />
      </header>
      <div className="flex min-h-0 flex-1">
        {!editor && <aside className="hidden w-[220px] shrink-0 border-r border-border bg-surface md:block">{nav}</aside>}
        {mobileNav && <div className="fixed inset-x-0 top-12 z-overlay border-b border-border bg-surface shadow-lg md:hidden">{nav}</div>}
        <main id="main" className={cn("min-w-0 flex-1", editor ? "min-h-0" : "overflow-y-auto")}>{children}</main>
      </div>
    </div>
  );
}

export function PageTitle({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 pb-6">
      <div>
        <h1 className="text-h2 text-text">{title}</h1>
        {description && <p className="mt-1 text-body-sm text-text-secondary">{description}</p>}
      </div>
      {actions && <div className="flex gap-2">{actions}</div>}
    </div>
  );
}
