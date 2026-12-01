"use client";
import { formatBytes } from "@forma/shared";
import { Button, Card, Notice, ProgressBar } from "@forma/ui";
import { PageTitle } from "@/components/app/AppShell";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/hooks";
import { useSession } from "@/lib/session";

export default function Settings() {
  const { user, workspace } = useSession();
  const sessions = useAsync(() => api.sessions(), []);
  const plans = useAsync(() => api.plans(), []);
  const sub = useAsync(() => api.subscription(workspace.id), [workspace.id]);
  return (
    <div className="mx-auto max-w-[900px] space-y-6 p-4 md:p-8">
      <PageTitle title="Settings" />
      <Card className="p-5"><h2 className="text-h4">Profile</h2><p className="mt-2 text-body-sm">{user.name}</p><p className="text-body-sm text-text-secondary">{user.email}</p></Card>
      <Card className="p-5">
        <h2 className="text-h4">Storage</h2>
        <p className="mt-2 text-body-sm">{formatBytes(workspace.storageUsedBytes)} of {formatBytes(workspace.storageLimitBytes)} used</p>
        <ProgressBar className="mt-2" value={workspace.storageUsedBytes / workspace.storageLimitBytes} label="Storage used" />
      </Card>
      <Card className="p-5">
        <h2 className="text-h4">Plan & billing</h2>
        <p className="mt-1 text-body-sm text-text-secondary">Current plan: <b className="text-text">{workspace.plan}</b></p>
        {sub.data && !sub.data.paymentsConfigured && <Notice tone="info" className="mt-3">Online payments are not configured for this deployment yet, so plan upgrades are unavailable.</Notice>}
        <div className="mt-4 grid gap-3 sm:grid-cols-3">{plans.data?.map((p) => <div key={p.id} className="rounded-md border border-border p-3"><p className="font-semibold">{p.name}</p><p className="text-body-sm text-text-secondary">${p.priceMonthly}/mo · {p.storageGb >= 1024 ? `${p.storageGb / 1024} TB` : `${p.storageGb} GB`}</p></div>)}</div>
      </Card>
      <Card className="p-5">
        <h2 className="text-h4">Signed-in devices</h2>
        <ul className="mt-3 divide-y divide-border">{sessions.data?.map((s) => (
          <li key={s.id} className="flex items-center justify-between py-2 text-body-sm">
            <span>{s.client}{s.current && " · this device"}<span className="block max-w-md truncate text-caption text-text-muted">{s.userAgent}</span></span>
            {!s.current && <Button size="xs" onClick={async () => { await api.revokeSession(s.id); void sessions.reload(); }}>Sign out</Button>}
          </li>))}</ul>
      </Card>
    </div>
  );
}
