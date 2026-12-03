"use client";
import { copyEditGroups, defaultPhotoEdit, DEFAULT_SYNC_GROUPS, EDIT_GROUP_LABELS, EDIT_GROUPS, type EditGroup } from "@forma/image-engine";
import { parseDocument, setPhotoEdit, type ProjectDocument } from "@forma/project-core";
import { createZip, type ExportJobDto, type MediaAssetDto } from "@forma/shared";
import { Button, Dialog, Field, ProgressBar, Select, Slider, useToast } from "@forma/ui";
import { useState } from "react";
import { ApiClientError } from "@forma/api-client";
import { api, errorMessage } from "@/lib/api";

const FORMATS = [
  { id: "jpeg", label: "JPEG", format: "jpeg", bitDepth: 8 },
  { id: "png", label: "PNG (8-bit)", format: "png", bitDepth: 8 },
  { id: "webp", label: "WebP", format: "webp", bitDepth: 8 },
  { id: "png16", label: "PNG · 16-bit", format: "png", bitDepth: 16 },
  { id: "tiff16", label: "TIFF · 16-bit", format: "tiff", bitDepth: 16 },
] as const;
const EDGES = [{ id: "0", label: "Original size" }, { id: "4096", label: "Long edge 4096 px" }, { id: "2048", label: "Long edge 2048 px" }, { id: "1080", label: "Long edge 1080 px" }];

/** Exports every selected photo at full quality on the server (one job each, shown in Exports). */
export function BatchExportDialog({ projectId, photos, open, onClose, onQueued }: {
  projectId: string;
  photos: MediaAssetDto[];
  open: boolean;
  onClose: () => void;
  onQueued: () => void;
}) {
  const toast = useToast();
  const [fmt, setFmt] = useState<(typeof FORMATS)[number]["id"]>("jpeg");
  const [quality, setQuality] = useState(90);
  const [edge, setEdge] = useState("0");
  const [done, setDone] = useState<number | null>(null);
  const f = FORMATS.find((x) => x.id === fmt)!;
  const start = async () => {
    setDone(0);
    let failed = 0;
    for (const [i, p] of photos.entries()) {
      try {
        await api.createPhotoExport(projectId, {
          assetId: p.id, format: f.format, bitDepth: f.bitDepth as 8 | 16,
          ...(f.format === "jpeg" || f.format === "webp" ? { quality } : {}), ...(edge !== "0" ? { maxEdge: Number(edge) } : {}),
        });
      } catch (e) {
        failed++;
        toast({ title: `Couldn't queue ${p.name}`, description: errorMessage(e), tone: "danger" });
      }
      setDone(i + 1);
    }
    setDone(null);
    toast({ title: `Queued ${photos.length - failed} photo export${photos.length - failed === 1 ? "" : "s"}`, description: "Rendering at full resolution on FORMA servers.", tone: failed ? "info" : "success" });
    onQueued();
  };
  return (
    <Dialog open={open} onClose={() => done === null && onClose()} title={`Export ${photos.length} photo${photos.length === 1 ? "" : "s"}`}
      description="Each photo renders with its saved edit at full resolution."
      footer={<><Button onClick={onClose} disabled={done !== null}>Cancel</Button><Button variant="primary" loading={done !== null} onClick={start} disabled={!photos.length}>Export</Button></>}>
      <div className="space-y-3">
        <Field label="Format">{(p) => (
          <Select {...p} value={fmt} onChange={(e) => setFmt(e.target.value as typeof fmt)}>{FORMATS.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select>
        )}</Field>
        {(f.format === "jpeg" || f.format === "webp") && <Slider label="Quality" min={50} max={100} value={quality} onChange={setQuality} onCommit={setQuality} />}
        <Field label="Size">{(p) => (
          <Select {...p} value={edge} onChange={(e) => setEdge(e.target.value)}>{EDGES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}</Select>
        )}</Field>
        {done !== null && <ProgressBar value={done / Math.max(1, photos.length)} label="Queueing exports" />}
      </div>
    </Dialog>
  );
}

/** Copies chosen setting groups from one photo to the others, in one saved project version. */
export function SyncEditsDialog({ projectId, photos, open, onClose, onSynced }: {
  projectId: string;
  photos: MediaAssetDto[];
  open: boolean;
  onClose: () => void;
  onSynced: () => void;
}) {
  const toast = useToast();
  const [source, setSource] = useState<string>("");
  const [groups, setGroups] = useState<Set<EditGroup>>(new Set(DEFAULT_SYNC_GROUPS));
  const [busy, setBusy] = useState(false);
  const src = source || photos[0]?.id || "";
  const targets = photos.filter((p) => p.id !== src);
  const apply = async () => {
    setBusy(true);
    try {
      for (let attempt = 0; ; attempt++) {
        const head = await api.version(projectId, "head");
        let doc: ProjectDocument = parseDocument(head.document);
        const from = doc.photos[src]?.edit ?? defaultPhotoEdit();
        for (const t of targets) doc = setPhotoEdit(doc, t.id, copyEditGroups(from, doc.photos[t.id]?.edit ?? defaultPhotoEdit(), [...groups]));
        try {
          await api.saveVersion(projectId, { baseVersion: head.number, document: doc as unknown as Record<string, unknown>, message: `Synced edits to ${targets.length} photo${targets.length === 1 ? "" : "s"}`, client: "web" });
          break;
        } catch (e) {
          // Someone saved in between: re-read the latest version and apply again.
          if (attempt < 2 && e instanceof ApiClientError && e.code === "VERSION_CONFLICT") continue;
          throw e;
        }
      }
      toast({ title: `Synced edits to ${targets.length} photo${targets.length === 1 ? "" : "s"}`, tone: "success" });
      onSynced();
    } catch (e) {
      toast({ title: "Couldn't sync edits", description: errorMessage(e), tone: "danger" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} title="Sync edits"
      description={`Copy settings from one photo to the other ${targets.length} selected.`}
      footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={apply} disabled={!targets.length || !groups.size}>Sync</Button></>}>
      <div className="space-y-3">
        <Field label="Copy from">{(p) => (
          <Select {...p} value={src} onChange={(e) => setSource(e.target.value)}>{photos.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select>
        )}</Field>
        <fieldset className="space-y-1.5">
          <legend className="mb-1 text-label text-text-secondary">Settings to copy</legend>
          {EDIT_GROUPS.map((g) => (
            <label key={g} className="flex items-center gap-2 text-body-sm text-text">
              <input type="checkbox" className="h-4 w-4 accent-[#087F75]" checked={groups.has(g)}
                onChange={(e) => setGroups((s) => { const n = new Set(s); if (e.target.checked) n.add(g); else n.delete(g); return n; })} />
              {EDIT_GROUP_LABELS[g]}
            </label>
          ))}
        </fieldset>
      </div>
    </Dialog>
  );
}

/** Downloads the latest successful export of each photo as one ZIP (built in the browser). */
export async function downloadPhotoZip(jobs: ExportJobDto[], zipName: string, onProgress: (f: number) => void): Promise<number> {
  const latest = new Map<string, ExportJobDto>();
  for (const j of jobs) if (j.assetId && j.outputUrl && j.status === "SUCCEEDED" && !latest.has(j.assetId)) latest.set(j.assetId, j);
  const files: Array<{ name: string; data: Uint8Array }> = [];
  let i = 0;
  for (const j of latest.values()) {
    const res = await fetch(j.outputUrl!);
    if (!res.ok) throw new Error(`Couldn't download ${j.fileName} (${res.status})`);
    files.push({ name: j.fileName, data: new Uint8Array(await res.arrayBuffer()) });
    onProgress(++i / latest.size);
  }
  const url = URL.createObjectURL(new Blob([createZip(files) as Uint8Array<ArrayBuffer>], { type: "application/zip" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = zipName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return files.length;
}
