"use client";
import { Spinner, ToastProvider } from "@forma/ui";
import { AppShell } from "@/components/app/AppShell";
import { SessionProvider } from "@/lib/session";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <ToastProvider>
      <SessionProvider fallback={<div className="flex h-screen items-center justify-center gap-2 text-body-sm text-text-secondary"><Spinner /> Loading your studio…</div>}>
        <AppShell>{children}</AppShell>
      </SessionProvider>
    </ToastProvider>
  );
}
