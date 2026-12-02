"use client";
import { Card, EmptyState, ErrorState, Skeleton } from "@forma/ui";
import { Palette } from "lucide-react";
import Link from "next/link";
import { PageTitle } from "@/components/app/AppShell";
import { api } from "@/lib/api";
import { useAsync } from "@/lib/hooks";
import { useSession } from "@/lib/session";

export default function ColorHome() {
  const { workspace } = useSession();
  const photos = useAsync(() => api.media(workspace.id, { kind: "IMAGE", limit: 60 }), [workspace.id]);
  const gradable = photos.data?.items.filter((a) => a.projectId && a.status === "READY") ?? [];
  return (
    <div className="mx-auto max-w-[1200px] p-4 md:p-8">
      <PageTitle title="Colour" description="Grade with lift/gamma/gain/offset wheels, hue curves and LUTs, judged on a waveform, RGB parade and vectorscope computed from your pixels." />
      {photos.error ? <ErrorState message={photos.error} onRetry={photos.reload} /> : photos.loading ? <Skeleton className="h-40" /> : gradable.length === 0 ? (
        <EmptyState icon={<Palette size={22} />} title="No photos to grade yet" description="Upload photos to a project, then open them here." />
      ) : (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {gradable.map((a) => (
            <Link key={a.id} href={`/app/projects/${a.projectId}/color?asset=${a.id}`} aria-label={`Grade ${a.name}`}>
              <Card interactive className="overflow-hidden">
                <div className="aspect-[4/3] bg-surface2">{a.thumbnailUrl && <img src={a.thumbnailUrl} alt="" className="h-full w-full object-cover" />}</div>
                <p className="truncate p-2 text-body-sm">{a.name}</p>
              </Card>
            </Link>
          ))}
        </div>
      )}
      <p className="mt-6 text-caption text-text-secondary">Grading video clips on the timeline: coming next (grades render through FFmpeg 3D LUTs).</p>
    </div>
  );
}
