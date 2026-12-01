"use client";
import { Button, EmptyState, ErrorState, Input, Select, Skeleton } from "@forma/ui";
import { FolderPlus, Plus, Search } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { PageTitle } from "@/components/app/AppShell";
import { NewProjectDialog, ProjectCard } from "@/components/app/projects";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/hooks";
import { useSession } from "@/lib/session";

export default function Projects() {
  const { workspace } = useSession();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [open, setOpen] = useState(false);
  const list = useAsync(() => api.projects(workspace.id, { q, kind, limit: 60 }), [workspace.id, q, kind]);
  return (
    <div className="mx-auto max-w-[1200px] p-4 md:p-8">
      <PageTitle title="Projects" actions={<Button variant="primary" icon={<Plus size={16} />} onClick={() => setOpen(true)}>New project</Button>} />
      <div className="mb-5 flex flex-wrap gap-2">
        <div className="w-full max-w-xs"><Input leading={<Search size={14} />} placeholder="Search projects" aria-label="Search projects" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Select aria-label="Filter by type" className="w-40" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">All types</option><option value="PHOTO">Photo</option><option value="VIDEO">Video</option><option value="MIXED">Mixed</option><option value="COLOR">Color</option><option value="MOTION">Motion</option>
        </Select>
      </div>
      {list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : list.loading && !list.data ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="aspect-[16/12]" />)}</div>
      ) : list.data!.items.length === 0 ? (
        <EmptyState icon={<FolderPlus size={22} />} title={q || kind ? "No matching projects" : "No projects yet"} action={<Button variant="primary" onClick={() => setOpen(true)}>New project</Button>} />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{list.data!.items.map((p) => <ProjectCard key={p.id} p={p} />)}</div>
      )}
      <NewProjectDialog open={open} onClose={() => setOpen(false)} workspaceId={workspace.id} onCreated={(p) => router.push(`/app/projects/${p.id}`)} />
    </div>
  );
}
