"use client";
import { blobSource, uploadFile } from "@forma/api-client";
import { formatBytes, type MediaAssetDto } from "@forma/shared";
import { Badge, Button, ProgressBar, Spinner, cn, useToast } from "@forma/ui";
import { AlertTriangle, FileAudio, FileImage, FileVideo, Palette, Star, Upload } from "lucide-react";
import { useRef, useState } from "react";
import { api, errorMessage } from "@/lib/api";

// Parts travel through the website's /api proxy; hosted proxies such as Vercel
// cap request bodies at about 4.5 MB, so keep each part under that.
const WEB_PART_SIZE = 4 * 1024 * 1024;

interface Item { name: string; fraction: number; phase: string; error?: string }

/** Drag-and-drop / picker upload with per-file resumable progress. */
export function UploadDropzone({ workspaceId, projectId, onUploaded, compact }: { workspaceId: string; projectId?: string; onUploaded: (a: MediaAssetDto) => void; compact?: boolean }) {
  const [items, setItems] = useState<Item[]>([]);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const start = async (files: FileList | File[]) => {
    for (const file of Array.from(files)) {
      const idx = items.length;
      setItems((x) => [...x, { name: file.name, fraction: 0, phase: "preparing" }]);
      const update = (p: Partial<Item>) => setItems((x) => x.map((it, i) => (i === idx || (it.name === file.name && i >= idx) ? { ...it, ...p } : it)));
      try {
        const asset = await uploadFile(api, blobSource(file), { workspaceId, projectId, partSizeBytes: WEB_PART_SIZE, onProgress: (p) => update({ fraction: p.fraction, phase: p.phase }) });
        update({ fraction: 1, phase: "done" });
        onUploaded(asset);
      } catch (e) {
        update({ error: errorMessage(e) });
        toast({ title: `Couldn't upload ${file.name}`, description: errorMessage(e), tone: "danger" });
      }
    }
  };
  return (
    <div>
      <div onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); void start(e.dataTransfer.files); }}
        className={cn("flex items-center justify-center gap-3 rounded-lg border border-dashed transition-colors", compact ? "px-4 py-3" : "flex-col px-6 py-8", over ? "border-accent bg-accent-soft" : "border-border-strong bg-surface")}>
        <Upload size={compact ? 16 : 22} className="text-brand2" />
        <p className="text-body-sm text-text-secondary">Drop photos, video, audio or .cube LUTs here, or</p>
        <Button size="sm" onClick={() => input.current?.click()}>Choose files</Button>
        <input ref={input} type="file" multiple hidden accept="image/*,video/*,audio/*,.cube,.cr2,.cr3,.nef,.arw,.dng,.raf,.orf,.rw2" onChange={(e) => e.target.files && start(e.target.files)} />
      </div>
      {items.length > 0 && (
        <ul className="mt-3 space-y-2" aria-label="Uploads">
          {items.map((it, i) => (
            <li key={i} className="rounded-md border border-border bg-surface px-3 py-2">
              <div className="flex justify-between text-body-sm"><span className="truncate">{it.name}</span><span className={it.error ? "text-danger" : "text-text-secondary"}>{it.error ? "Failed" : it.phase === "done" ? "Uploaded" : it.phase === "verifying" ? "Verifying…" : `${Math.round(it.fraction * 100)}%`}</span></div>
              {!it.error && it.phase !== "done" && <ProgressBar className="mt-1.5" value={it.fraction} label={`Uploading ${it.name}`} />}
              {it.error && <p className="mt-1 text-caption text-danger">{it.error}</p>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const KIND_ICON = { IMAGE: FileImage, RAW: FileImage, VIDEO: FileVideo, AUDIO: FileAudio, LUT: Palette, OTHER: FileImage } as const;

export function AssetTile({ asset, onOpen, selected }: { asset: MediaAssetDto; onOpen?: () => void; selected?: boolean }) {
  const Icon = KIND_ICON[asset.kind];
  return (
    <button type="button" onClick={onOpen} aria-pressed={selected} aria-label={`${asset.name}, ${asset.kind.toLowerCase()}, ${asset.status.toLowerCase()}`}
      className={cn("group flex flex-col overflow-hidden rounded-lg border bg-surface text-left transition-shadow hover:shadow-md focus-visible:outline-none focus-visible:shadow-focus", selected ? "border-accent ring-2 ring-accent/40" : "border-border")}>
      <div className="relative flex aspect-[4/3] items-center justify-center bg-surface2">
        {asset.thumbnailUrl ? <img src={asset.thumbnailUrl} alt="" className="h-full w-full object-cover" loading="lazy" /> : asset.status === "PROCESSING" ? <Spinner className="text-text-muted" /> : <Icon size={28} className="text-text-muted" />}
        {asset.status === "FAILED" && <span className="absolute inset-x-2 bottom-2 flex items-center gap-1 rounded-sm bg-danger-soft px-2 py-1 text-caption text-danger"><AlertTriangle size={12} /> {asset.kind === "IMAGE" ? "Preview failed" : "Processing failed"}</span>}
        {asset.kind === "RAW" && <Badge tone="warning" className="absolute left-2 top-2">RAW · preview</Badge>}
        {asset.metadata.durationSec ? <span className="absolute bottom-2 right-2 rounded-xs bg-text/70 px-1.5 font-mono text-[10px] text-white">{asset.metadata.durationSec.toFixed(1)}s</span> : null}
      </div>
      <div className="p-2.5">
        <p className="truncate text-body-sm font-medium text-text">{asset.name}</p>
        <div className="mt-0.5 flex items-center justify-between text-caption text-text-secondary">
          <span>{asset.metadata.width ? `${asset.metadata.width}×${asset.metadata.height}` : asset.kind.toLowerCase()} · {formatBytes(asset.sizeBytes)}</span>
          {asset.rating > 0 && <span className="flex items-center gap-0.5 text-warning"><Star size={11} fill="currentColor" />{asset.rating}</span>}
        </div>
      </div>
    </button>
  );
}
