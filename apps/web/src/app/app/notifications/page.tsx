"use client";
import { Button, Card, EmptyState } from "@forma/ui";
import { Bell } from "lucide-react";
import Link from "next/link";
import { PageTitle } from "@/components/app/AppShell";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/hooks";

export default function Notifications() {
  const n = useAsync(() => api.notifications(), []);
  return (
    <div className="mx-auto max-w-[800px] p-4 md:p-8">
      <PageTitle title="Notifications" actions={<Button size="sm" onClick={async () => { await api.readAllNotifications(); void n.reload(); }}>Mark all read</Button>} />
      {n.data?.items.length === 0 ? <EmptyState icon={<Bell size={22} />} title="You're all caught up" /> : (
        <Card><ul className="divide-y divide-border">{n.data?.items.map((x) => (
          <li key={x.id} className={`px-4 py-3 ${x.read ? "" : "bg-accent-soft/40"}`}>
            {x.link && x.link.startsWith("/") ? <Link href={x.link} className="text-body-sm font-medium hover:underline" onClick={() => void api.readNotification(x.id)}>{x.title}</Link> : <p className="text-body-sm font-medium">{x.title}</p>}
            {x.body && <p className="text-body-sm text-text-secondary">{x.body}</p>}
            <p className="text-caption text-text-muted">{new Date(x.createdAt).toLocaleString()}</p>
          </li>))}</ul></Card>
      )}
    </div>
  );
}
