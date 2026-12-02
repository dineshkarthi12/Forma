"use client";
import type { MediaAssetDto } from "@forma/shared";
import { formatBytes } from "@forma/shared";
import { Button, Card, EmptyState, ErrorState, Input, Select, Skeleton, useToast } from "@forma/ui";
import { Download, Images, Search, Star, Trash2 } from "lucide-react";
import { useCallback, useState } from "react";
import { PageTitle } from "@/components/app/AppShell";
import { AssetTile, UploadDropzone } from "@/components/app/media";
import { api, errorMessage } from "@/lib/api";
import { useAsync, usePoll } from "@/lib/hooks";
import { useRealtimeEvent } from "@/lib/realtime";
import { useSession } from "@/lib/session";

export default function MediaLibrary() {
  const { workspace } = useSession();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [sel, setSel] = useState<MediaAssetDto | null>(null);
  const list = useAsync(() => api.media(workspace.id, { q, kind, limit: 100 }), [workspace.id, q, kind]);
  usePoll(useCallback(() => void list.reload(), [list.reload]), !!list.data?.items.some((a) => a.status === "PROCESSING"), 10_000);
  useRealtimeEvent("media.updated", () => void list.reload());
  const patch = async (input: Parameters<typeof api.updateAsset>[1]) => {
    if (!sel) return;
    try { const a = await api.updateAsset(sel.id, input); setSel(a); void list.reload(); } catch (e) { toast({ title: errorMessage(e), tone: "danger" }); }
  };
  return (
    <div className="mx-auto max-w-[1400px] p-4 md:p-8">
      <PageTitle title="Media library" description="Every asset in this workspace. Originals are private and served through short-lived links." />
      <UploadDropzone workspaceId={workspace.id} compact onUploaded={() => void list.reload()} />
      <div className="my-5 flex flex-wrap gap-2">
        <div className="w-full max-w-xs"><Input leading={<Search size={14} />} placeholder="Search by name or tag" aria-label="Search media" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Select aria-label="Filter by kind" className="w-40" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="">All media</option><option value="IMAGE">Images</option><option value="RAW">RAW</option><option value="VIDEO">Video</option><option value="AUDIO">Audio</option><option value="LUT">LUTs</option>
        </Select>
      </div>
      <div className="grid gap-6 lg:grid-cols-[1fr_300px]">
        <div>
          {list.error ? <ErrorState message={list.error} onRetry={list.reload} /> : list.loading && !list.data ? <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="aspect-[4/3]" />)}</div>
            : list.data!.items.length === 0 ? <EmptyState icon={<Images size={22} />} title="No media yet" description="Upload photos, video, audio or LUTs to get started." />
            : <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">{list.data!.items.map((a) => <AssetTile key={a.id} asset={a} selected={sel?.id === a.id} onOpen={() => setSel(a)} />)}</div>}
        </div>
        <aside aria-label="Asset details">
          {sel ? (
            <Card className="sticky top-4 space-y-3 p-4">
              <p className="break-words text-h4 text-text">{sel.name}</p>
              <div className="flex gap-0.5" role="radiogroup" aria-label="Rating">
                {[1, 2, 3, 4, 5].map((r) => (
                  <button key={r} type="button" role="radio" aria-checked={sel.rating === r} aria-label={`${r} star${r > 1 ? "s" : ""}`} onClick={() => patch({ rating: sel.rating === r ? 0 : r })} className="p-0.5 text-warning">
                    <Star size={18} fill={r <= sel.rating ? "currentColor" : "none"} />
                  </button>
                ))}
              </div>
              <div className="flex gap-1">
                {(["PICK", "REJECT", "NONE"] as const).map((f) => <Button key={f} size="xs" variant={sel.flag === f ? "primary" : "secondary"} onClick={() => patch({ flag: f })}>{f === "NONE" ? "Unflag" : f.toLowerCase()}</Button>)}
              </div>
              <label className="block text-label text-text">Tags
                <Input className="mt-1" defaultValue={sel.tags.join(", ")} key={sel.id} onBlur={(e) => patch({ tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean) })} />
              </label>
              <dl className="grid grid-cols-2 gap-x-2 gap-y-1 text-caption">
                {([["Type", sel.mimeType], ["Size", formatBytes(sel.sizeBytes)], ["Dimensions", sel.metadata.width ? `${sel.metadata.width}×${sel.metadata.height}` : "—"], ["Camera", sel.metadata.camera], ["Lens", sel.metadata.lens], ["ISO", sel.metadata.iso], ["Aperture", sel.metadata.aperture && `f/${sel.metadata.aperture}`], ["Shutter", sel.metadata.shutter], ["Duration", sel.metadata.durationSec && `${sel.metadata.durationSec.toFixed(2)} s`], ["Frame rate", sel.metadata.frameRate], ["Codec", sel.metadata.videoCodec]] as Array<[string, unknown]>)
                  .filter(([, v]) => v).map(([k, v]) => <div key={k} className="contents"><dt className="text-text-secondary">{k}</dt><dd className="truncate text-text">{String(v)}</dd></div>)}
              </dl>
              <div className="flex gap-2 pt-1">
                <Button size="sm" icon={<Download size={14} />} onClick={async () => { const { url } = await api.downloadUrl(sel.id); window.location.href = url; }}>Download</Button>
                <Button size="sm" variant="danger" icon={<Trash2 size={14} />} onClick={async () => {
                  if (!confirm(`Delete ${sel.name}? This cannot be undone.`)) return;
                  try { await api.deleteAsset(sel.id); setSel(null); void list.reload(); } catch (e) { toast({ title: errorMessage(e), tone: "danger" }); }
                }}>Delete</Button>
              </div>
            </Card>
          ) : <p className="text-body-sm text-text-secondary">Select an item to see its metadata, rate, flag and tag it.</p>}
        </aside>
      </div>
    </div>
  );
}
