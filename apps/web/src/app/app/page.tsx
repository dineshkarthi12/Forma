"use client";
import { formatBytes } from "@forma/shared";
import { Button, Card, EmptyState, ErrorState, ProgressBar, Skeleton } from "@forma/ui";
import { FolderPlus, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageTitle } from "@/components/app/AppShell";
import { NewProjectDialog, ProjectCard } from "@/components/app/projects";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/hooks";
import { useSession } from "@/lib/session";

export default function Dashboard() {
  const { user, workspace } = useSession();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const projects = useAsync(() => api.projects(workspace.id, { limit: 8 }), [workspace.id]);
  const usage = useAsync(() => api.aiUsage(workspace.id), [workspace.id]);
  const notes = useAsync(() => api.notifications(), []);
  return (
    <div className="mx-auto max-w-[1200px] p-4 md:p-8">
      <PageTitle title={`Welcome, ${user.name.split(" ")[0]}`} description={workspace.name}
        actions={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setOpen(true)}>New project</Button>} />
      <div className="grid gap-4 lg:grid-cols-[1fr_300px]">
        <section aria-labelledby="recent">
          <div className="mb-3 flex items-center justify-between"><h2 id="recent" className="text-h4 text-text">Recent projects</h2><Link href="/app/projects" className="text-body-sm text-brand2 hover:underline">View all</Link></div>
          {projects.error ? <ErrorState message={projects.error} onRetry={projects.reload} /> : projects.loading ? (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="aspect-[16/12]" />)}</div>
          ) : projects.data!.items.length === 0 ? (
            <Card><EmptyState icon={<FolderPlus size={22} />} title="No projects yet" description="Create a photo or video project, then upload media to start editing." action={<Button variant="primary" onClick={() => setOpen(true)}>Create your first project</Button>} /></Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{projects.data!.items.map((p) => <ProjectCard key={p.id} p={p} />)}</div>
          )}
        </section>
        <aside className="space-y-4">
          <Card className="p-4">
            <h2 className="text-label uppercase tracking-[0.06em] text-text-secondary">Storage</h2>
            <p className="mt-2 text-h4 text-text">{formatBytes(workspace.storageUsedBytes)} <span className="text-body-sm font-normal text-text-secondary">of {formatBytes(workspace.storageLimitBytes)}</span></p>
            <ProgressBar className="mt-2" value={workspace.storageUsedBytes / workspace.storageLimitBytes} label="Storage used" />
          </Card>
          <Card className="p-4">
            <h2 className="text-label uppercase tracking-[0.06em] text-text-secondary">AI this month</h2>
            {usage.data ? <><p className="mt-2 text-h4 text-text">{usage.data.used} <span className="text-body-sm font-normal text-text-secondary">of {usage.data.limit} jobs</span></p><ProgressBar className="mt-2" value={usage.data.used / usage.data.limit} label="AI jobs used" /></> : <Skeleton className="mt-2 h-8" />}
          </Card>
          <Card className="p-4">
            <h2 className="text-label uppercase tracking-[0.06em] text-text-secondary">Latest activity</h2>
            <ul className="mt-2 space-y-2">
              {notes.data?.items.slice(0, 5).map((n) => <li key={n.id} className="text-body-sm text-text">{n.title}<span className="block text-caption text-text-muted">{new Date(n.createdAt).toLocaleString()}</span></li>)}
              {notes.data && notes.data.items.length === 0 && <li className="text-body-sm text-text-secondary">Nothing new.</li>}
            </ul>
          </Card>
        </aside>
      </div>
      <NewProjectDialog open={open} onClose={() => setOpen(false)} workspaceId={workspace.id} onCreated={(p) => router.push(`/app/projects/${p.id}`)} />
    </div>
  );
}
