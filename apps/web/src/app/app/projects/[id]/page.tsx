"use client";
import { formatTimecode, type MediaAssetDto } from "@forma/shared";
import { Badge, Button, Card, EmptyState, ErrorState, Notice, ProgressBar, Select, Skeleton, Tabs, Textarea, useToast } from "@forma/ui";
import { Check, Clapperboard, Copy, Download, Image as ImageIcon, MessageSquare } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useState } from "react";
import { AssetTile, UploadDropzone } from "@/components/app/media";
import { STATUS_TONE, statusLabel } from "@/components/app/projects";
import { api, errorMessage } from "@/lib/api";
import { useAsync, usePoll } from "@/lib/hooks";
import { useRealtimeEvent } from "@/lib/realtime";

export default function ProjectPage() {
  return (
    <Suspense>
      <ProjectPageInner />
    </Suspense>
  );
}

function ProjectPageInner() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const toast = useToast();
  const initialTab = useSearchParams().get("tab") as "media" | "review" | "versions" | "exports" | null;
  const [tab, setTab] = useState<"media" | "review" | "versions" | "exports">(initialTab ?? "media");
  const project = useAsync(() => api.project(id), [id]);
  const wid = project.data?.workspaceId;
  // Only fetch media once the project (and therefore its workspace) is known.
  const media = useAsync(() => (wid ? api.media(wid, { projectId: id, limit: 100 }) : Promise.resolve(null)), [wid, id]);
  const processing = !!media.data?.items.some((a) => a.status === "PROCESSING");
  usePoll(useCallback(() => void media.reload(), [media.reload]), processing, 10_000); // fallback; events drive updates
  useRealtimeEvent("media.updated", (e) => { if (e.projectId === id) void media.reload(); });
  useRealtimeEvent("project.saved", (e) => { if (e.projectId === id) void project.reload(); });
  if (project.error) return <div className="p-8"><ErrorState message={project.error} onRetry={project.reload} /></div>;
  if (!project.data) return <div className="p-8"><Skeleton className="h-40" /></div>;
  const p = project.data;
  const openAsset = (a: MediaAssetDto) => {
    if (a.status !== "READY" && a.kind !== "IMAGE") return toast({ title: "Still processing", description: "Try again in a moment." });
    if (a.kind === "IMAGE" || a.kind === "RAW") router.push(`/app/projects/${id}/photo?asset=${a.id}`);
    else if (a.kind === "VIDEO" || a.kind === "AUDIO") router.push(`/app/projects/${id}/video`);
  };
  return (
    <div className="mx-auto max-w-[1200px] p-4 md:p-8">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/app/projects" className="text-body-sm text-text-secondary hover:text-text">← Projects</Link>
          <h1 className="mt-1 text-h2 text-text">{p.name}</h1>
          <div className="mt-1 flex items-center gap-2"><Badge tone={STATUS_TONE[p.status]}>{statusLabel(p.status)}</Badge><span className="text-caption text-text-secondary">{p.kind.toLowerCase()} · version {p.headVersion}</span></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select aria-label="Project status" className="w-40" value={p.status} onChange={async (e) => {
            try { project.setData(await api.updateProject(id, { status: e.target.value as typeof p.status })); } catch (err) { toast({ title: "Couldn't change status", description: errorMessage(err), tone: "danger" }); }
          }}>
            {["IN_PROGRESS", "IN_REVIEW", "APPROVED", "ON_HOLD", "COMPLETED", "ARCHIVED"].map((s) => <option key={s} value={s}>{statusLabel(s)}</option>)}
          </Select>
          <Link href={`/app/projects/${id}/video`} className="inline-flex h-9 items-center gap-2 rounded-md border border-border bg-surface px-4 text-body-sm font-medium hover:bg-surface2"><Clapperboard size={16} />Open timeline</Link>
        </div>
      </div>
      <Tabs label="Project sections" className="mt-6" value={tab} onChange={setTab} items={[{ id: "media", label: "Media" }, { id: "review", label: "Review" }, { id: "versions", label: "Versions" }, { id: "exports", label: "Exports" }]} />
      <div className="mt-5">
        {tab === "media" && (
          <div className="space-y-5">
            <UploadDropzone workspaceId={p.workspaceId} projectId={id} compact onUploaded={() => void media.reload()} />
            {media.data && media.data.items.length === 0 ? (
              <EmptyState icon={<ImageIcon size={22} />} title="No media in this project" description="Upload photos to edit them, or video and audio to cut a timeline." />
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{media.data?.items.map((a) => <AssetTile key={a.id} asset={a} onOpen={() => openAsset(a)} />)}</div>
            )}
          </div>
        )}
        {tab === "review" && <ReviewTab projectId={id} />}
        {tab === "versions" && <VersionsTab projectId={id} />}
        {tab === "exports" && <ExportsTab projectId={id} />}
      </div>
    </div>
  );
}

function ReviewTab({ projectId }: { projectId: string }) {
  const toast = useToast();
  const comments = useAsync(() => api.comments(projectId), [projectId]);
  useRealtimeEvent("comment.created", (e) => { if (e.projectId === projectId) void comments.reload(); });
  const approvals = useAsync(() => api.approvals(projectId), [projectId]);
  const [body, setBody] = useState("");
  const [link, setLink] = useState<string | null>(null);
  const post = async () => {
    try { await api.addComment(projectId, { body }); setBody(""); void comments.reload(); } catch (e) { toast({ title: "Couldn't post comment", description: errorMessage(e), tone: "danger" }); }
  };
  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
      <Card className="p-4">
        <h2 className="text-h4 text-text">Comments</h2>
        <ul className="mt-3 space-y-3">
          {comments.data?.map((c) => (
            <li key={c.id} className="rounded-md bg-surface2 p-3">
              <p className="text-body-sm"><span className="font-semibold">{c.authorName}</span> {c.timecodeSec !== null && <Badge tone="brand" className="ml-1 font-mono">{formatTimecode(c.timecodeSec)}</Badge>}</p>
              <p className="mt-1 text-body-sm text-text">{c.body}</p>
            </li>
          ))}
          {comments.data?.length === 0 && <li className="text-body-sm text-text-secondary">No comments yet.</li>}
        </ul>
        <div className="mt-4 space-y-2">
          <Textarea aria-label="Add a comment" placeholder="Add a comment for the team…" value={body} onChange={(e) => setBody(e.target.value)} />
          <Button variant="primary" icon={<MessageSquare size={14} />} disabled={!body.trim()} onClick={post}>Comment</Button>
        </div>
      </Card>
      <div className="space-y-4">
        <Card className="p-4">
          <h2 className="text-h4 text-text">Approval</h2>
          <ul className="mt-2 space-y-1">{approvals.data?.map((a) => <li key={a.userId} className="text-body-sm">{a.name}: <Badge tone={a.status === "APPROVED" ? "success" : a.status === "CHANGES_REQUESTED" ? "warning" : "neutral"}>{statusLabel(a.status)}</Badge></li>)}</ul>
          <div className="mt-3 flex gap-2">
            <Button size="sm" icon={<Check size={14} />} onClick={async () => { try { await api.setApproval(projectId, "APPROVED"); void approvals.reload(); } catch (e) { toast({ title: errorMessage(e), tone: "danger" }); } }}>Approve</Button>
            <Button size="sm" variant="ghost" onClick={async () => { try { await api.setApproval(projectId, "CHANGES_REQUESTED"); void approvals.reload(); } catch (e) { toast({ title: errorMessage(e), tone: "danger" }); } }}>Request changes</Button>
          </div>
        </Card>
        <Card className="p-4">
          <h2 className="text-h4 text-text">Review link</h2>
          <p className="mt-1 text-body-sm text-text-secondary">Share a read-only view with clients. Expires in 14 days.</p>
          {link ? (
            <div className="mt-3 flex gap-2"><input readOnly aria-label="Review link" value={link} className="h-9 flex-1 rounded-md border border-border bg-surface2 px-2 text-caption" />
              <Button size="sm" icon={<Copy size={14} />} onClick={() => { void navigator.clipboard?.writeText(link); toast({ title: "Link copied", tone: "success" }); }}>Copy</Button></div>
          ) : (
            <Button size="sm" className="mt-3" onClick={async () => { try { const r = await api.createReviewLink(projectId); setLink(`${window.location.origin}/review/${r.token}`); } catch (e) { toast({ title: errorMessage(e), tone: "danger" }); } }}>Create link</Button>
          )}
        </Card>
      </div>
    </div>
  );
}

function VersionsTab({ projectId }: { projectId: string }) {
  const v = useAsync(() => api.versions(projectId), [projectId]);
  if (v.error) return <ErrorState message={v.error} onRetry={v.reload} />;
  return (
    <Card>
      <ul className="divide-y divide-border">
        {v.data?.items.map((x) => (
          <li key={x.id} className="flex items-center justify-between px-4 py-3 text-body-sm">
            <span><span className="font-semibold">v{x.number}</span> <span className="text-text-secondary">· {x.message ?? "Autosave"} · {x.client}</span></span>
            <span className="text-text-secondary">{x.authorName} · {new Date(x.createdAt).toLocaleString()}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function ExportsTab({ projectId }: { projectId: string }) {
  const toast = useToast();
  const jobs = useAsync(() => api.exports(projectId), [projectId]);
  const active = !!jobs.data?.some((j) => j.status === "QUEUED" || j.status === "RUNNING");
  usePoll(useCallback(() => void jobs.reload(), [jobs.reload]), active, 10_000); // fallback
  useRealtimeEvent("export.updated", (e) => {
    if (e.projectId !== projectId) return;
    // Progress events update in place; status changes refetch (for the signed download URL).
    if (e.status === "RUNNING" && jobs.data?.some((j) => j.id === e.exportJobId)) jobs.setData((list) => list?.map((j) => (j.id === e.exportJobId ? { ...j, status: "RUNNING", progress: e.progress } : j)) ?? null);
    else void jobs.reload();
  });
  return (
    <div className="space-y-3">
      <Notice tone="info">Video exports render in the cloud from the project's latest saved timeline. Photos export from the photo editor.</Notice>
      {jobs.data?.length === 0 && <EmptyState title="No exports yet" description="Open the timeline and choose Export." />}
      {jobs.data?.map((j) => (
        <Card key={j.id} className="flex flex-wrap items-center gap-4 p-4">
          <div className="min-w-[200px] flex-1">
            <p className="text-body-sm font-semibold">{j.preset}</p>
            <p className="text-caption text-text-secondary">{new Date(j.createdAt).toLocaleString()}</p>
            {(j.status === "RUNNING" || j.status === "QUEUED") && <ProgressBar className="mt-2" value={j.progress} label="Render progress" />}
            {j.error && <p className="mt-1 text-caption text-danger">{j.error}</p>}
          </div>
          <Badge tone={j.status === "SUCCEEDED" ? "success" : j.status === "FAILED" ? "danger" : j.status === "CANCELLED" ? "neutral" : "info"}>{statusLabel(j.status)}</Badge>
          {j.outputUrl && <a href={j.outputUrl} className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border px-3 text-body-sm hover:bg-surface2"><Download size={14} />Download</a>}
          {(j.status === "QUEUED" || j.status === "RUNNING") && <Button size="sm" variant="ghost" onClick={async () => { try { await api.cancelExport(j.id); void jobs.reload(); } catch (e) { toast({ title: errorMessage(e), tone: "danger" }); } }}>Cancel</Button>}
        </Card>
      ))}
    </div>
  );
}
