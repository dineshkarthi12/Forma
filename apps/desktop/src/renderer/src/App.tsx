import { PhotoEditor, VideoEditor, type PlayableAsset } from "@forma/editor-ui";
import type { PhotoEdit, RgbaImage } from "@forma/image-engine";
import { emptyDocument, setPhotoEdit, type ProjectDocument } from "@forma/project-core";
import { formatBytes } from "@forma/shared";
import { Badge, Button, Dialog, EmptyState, LogoMark, ProgressBar, Select, Tabs, cn, useToast } from "@forma/ui";
import { createTimeline, type Timeline } from "@forma/video-engine";
import { FileImage, FileVideo, FolderOpen, Music, Save, Upload } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { developRaw, isRawName } from "./raw";

interface LocalAsset {
  id: string;
  name: string;
  kind: "image" | "video" | "audio";
  sizeBytes: number;
  url: string;
  durationSec?: number;
  hasAudio?: boolean;
  width?: number;
  height?: number;
  probeError?: string;
}

type Workspace = "media" | "photo" | "video";
const createWorker = () => new Worker(new URL("./render.worker.ts", import.meta.url), { type: "module" });

async function decodeBytes(bytes: Uint8Array): Promise<RgbaImage> {
  const bmp = await createImageBitmap(new Blob([bytes as unknown as ArrayBuffer]), { imageOrientation: "from-image" } as ImageBitmapOptions);
  const c = new OffscreenCanvas(bmp.width, bmp.height);
  const ctx = c.getContext("2d")!;
  ctx.drawImage(bmp, 0, 0);
  const d = ctx.getImageData(0, 0, bmp.width, bmp.height);
  return { width: d.width, height: d.height, data: d.data };
}

export function App() {
  const toast = useToast();
  const [ws, setWs] = useState<Workspace>("media");
  const [name, setName] = useState("Untitled");
  const [doc, setDoc] = useState<ProjectDocument>(() => ({ ...emptyDocument("MIXED"), timeline: createTimeline({ name: "Sequence 1" }) }));
  const [assets, setAssets] = useState<LocalAsset[]>([]);
  const [photoId, setPhotoId] = useState<string | null>(null);
  const [source, setSource] = useState<RgbaImage | null>(null);
  const [dirty, setDirty] = useState(false);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<Array<{ id: string; name: string; savedAt: string }>>([]);
  const [render, setRender] = useState<{ id: string; progress: number; path: string } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [preset, setPreset] = useState("h264-1080p");
  const docRef = useRef(doc);
  docRef.current = doc;

  const update = useCallback((next: ProjectDocument) => { setDoc(next); setDirty(true); }, []);

  // crash recovery offer on launch
  useEffect(() => { void window.forma.listRecovery().then((r) => setRecovery(r as typeof recovery)); }, []);
  // autosave snapshot every 10s while dirty
  useEffect(() => {
    if (!dirty) return;
    const t = setTimeout(() => void window.forma.autosave(docRef.current, name), 10_000);
    return () => clearTimeout(t);
  }, [doc, dirty, name]);

  const importMedia = useCallback(async () => {
    const added = (await window.forma.importMedia()) as LocalAsset[];
    if (!added.length) return;
    setAssets((a) => [...a, ...added.filter((x) => !a.some((y) => y.id === x.id))]);
    const local = { ...(docRef.current.localMedia ?? {}) };
    for (const x of added) local[x.id] = { path: x.name, sizeBytes: x.sizeBytes, syncState: "local-only" };
    update({ ...docRef.current, localMedia: local });
    toast({ title: `Imported ${added.length} file${added.length > 1 ? "s" : ""}`, tone: "success" });
  }, [toast, update]);

  const save = useCallback(async (saveAs = false) => {
    const r = (await window.forma.saveProject(docRef.current, name, saveAs)) as { path: string } | null;
    if (r) { setSavedPath(r.path); setDirty(false); toast({ title: "Project saved", description: r.path, tone: "success" }); }
  }, [name, toast]);

  const open = useCallback(async () => {
    const r = (await window.forma.openProject()) as { path: string; name: string; document: ProjectDocument } | null;
    if (!r) return;
    setDoc(r.document); setName(r.name); setSavedPath(r.path); setDirty(false);
    if (Object.keys(r.document.localMedia ?? {}).length) toast({ title: "Re-import media to relink", description: "Local media references are restored when the same files are imported again." });
  }, [toast]);

  useEffect(() => window.forma.onMenu((cmd) => {
    if (cmd === "file.import") void importMedia();
    else if (cmd === "file.save") void save();
    else if (cmd === "file.saveAs") void save(true);
    else if (cmd === "file.open") void open();
    else if (cmd === "file.export") ws === "video" ? setExportOpen(true) : undefined;
    else if (cmd.startsWith("workspace.")) setWs(cmd.split(".")[1] as Workspace);
  }), [importMedia, save, open, ws]);

  useEffect(() => {
    const offs = [
      window.forma.onRenderProgress((d) => setRender((r) => (r && r.id === d.id ? { ...r, progress: d.progress } : r))),
      window.forma.onRenderDone((d) => {
        setRender(null);
        const warnings = (d as { warnings?: string[] }).warnings ?? [];
        toast({ title: warnings.length ? "Render complete, with notes" : "Render complete", description: [`${d.path} · ${d.durationSec.toFixed(2)} s`, ...warnings].join("\n"), tone: warnings.length ? "info" : "success" });
      }),
      window.forma.onRenderError((d) => { setRender(null); toast({ title: "Render failed", description: d.message, tone: "danger" }); }),
    ];
    return () => offs.forEach((o) => o());
  }, [toast]);

  const openPhoto = async (a: LocalAsset) => {
    setPhotoId(a.id);
    setSource(null);
    setWs("photo");
    try {
      const bytes = await window.forma.readMedia(a.id);
      setSource(isRawName(a.name) ? await developRaw(bytes) : await decodeBytes(bytes));
    } catch (e) { toast({ title: "Couldn't open image", description: (e as Error).message, tone: "danger" }); }
  };

  const onEdit = useCallback((edit: PhotoEdit) => {
    if (!photoId || JSON.stringify(docRef.current.photos[photoId]?.edit) === JSON.stringify(edit)) return;
    update(setPhotoEdit(docRef.current, photoId, edit));
  }, [photoId, update]);
  const onTimeline = useCallback((tl: Timeline) => { if (tl !== docRef.current.timeline) update({ ...docRef.current, timeline: tl }); }, [update]);

  const playable: PlayableAsset[] = useMemo(() => assets.map((a) => ({
    id: a.id, name: a.name, kind: a.kind === "image" ? "IMAGE" : a.kind === "video" ? "VIDEO" : "AUDIO", url: a.url, durationSec: a.durationSec, hasAudio: a.hasAudio,
  })), [assets]);
  const photo = assets.find((a) => a.id === photoId);
  // Other imported photos: image-layer pictures and shot-match references (decoded locally, RAW developed).
  const references = useMemo(() => assets.filter((a) => a.kind === "image" && a.id !== photoId).map((a) => ({
    id: a.id, name: a.name,
    load: async () => { const bytes = await window.forma.readMedia(a.id); return isRawName(a.name) ? developRaw(bytes) : decodeBytes(bytes); },
  })), [assets, photoId]);
  // Photo-only projects (or restored snapshots) have no timeline yet: start one on demand.
  const fallbackTimeline = useMemo(() => createTimeline({ name: "Sequence 1" }), [doc.timeline === null]); // eslint-disable-line react-hooks/exhaustive-deps
  const timeline = doc.timeline ?? fallbackTimeline;

  return (
    <div className="flex h-full flex-col">
      <header className="flex h-11 shrink-0 items-center gap-3 border-b border-border bg-surface px-3" style={{ WebkitAppRegion: "drag" } as React.CSSProperties}>
        <LogoMark size={22} />
        <span className="text-body-sm font-semibold">{name}{dirty && " •"}</span>
        {savedPath && <span className="hidden truncate text-caption text-text-muted lg:inline">{savedPath}</span>}
        <div className="flex-1" />
        <div style={{ WebkitAppRegion: "no-drag" } as React.CSSProperties} className="flex items-center gap-2">
          <Tabs label="Workspace" size="sm" value={ws} onChange={setWs} items={[{ id: "media", label: "Media" }, { id: "photo", label: "Photo" }, { id: "video", label: "Video" }]} />
          <Button size="sm" icon={<Upload size={14} />} onClick={importMedia}>Import</Button>
          <Button size="sm" icon={<FolderOpen size={14} />} onClick={open}>Open</Button>
          <Button size="sm" variant="primary" icon={<Save size={14} />} onClick={() => save()}>Save</Button>
        </div>
      </header>
      {render && <div className="border-b border-border bg-surface px-4 py-2"><p className="text-caption text-text-secondary">Rendering to {render.path}</p><ProgressBar value={render.progress} label="Render progress" className="mt-1" /></div>}
      <main className="min-h-0 flex-1">
        {ws === "media" && (
          <div className="h-full overflow-y-auto p-6">
            {assets.length === 0 ? (
              <EmptyState icon={<Upload size={22} />} title="Import local media" description="Photos, video and audio stay on this computer. FORMA reads them in place — nothing is uploaded unless you choose to sync." action={<Button variant="primary" onClick={importMedia}>Import media</Button>} />
            ) : (
              <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-6" aria-label="Local media">
                {assets.map((a) => {
                  const Icon = a.kind === "image" ? FileImage : a.kind === "video" ? FileVideo : Music;
                  return (
                    <li key={a.id}>
                      <button type="button" aria-label={`Open ${a.name}`} onClick={() => (a.kind === "image" ? openPhoto(a) : setWs("video"))} className="w-full overflow-hidden rounded-lg border border-border bg-surface text-left hover:shadow-md">
                        <div className="flex aspect-[4/3] items-center justify-center bg-surface2">
                          {a.kind === "image" && isRawName(a.name) ? <span className="flex flex-col items-center gap-1 text-text-muted"><FileImage /><Badge>RAW</Badge></span> : a.kind === "image" ? <img src={a.url} alt="" className="h-full w-full object-cover" /> : a.kind === "video" ? <video src={a.url} muted preload="metadata" className="h-full w-full object-cover" /> : <Icon className="text-text-muted" />}
                        </div>
                        <div className="p-2"><p className="truncate text-body-sm font-medium">{a.name}</p><p className="text-caption text-text-secondary">{a.kind} · {formatBytes(a.sizeBytes)}{a.durationSec ? ` · ${a.durationSec.toFixed(1)}s` : ""}</p>
                          {a.probeError && <Badge tone="danger">Unreadable</Badge>}</div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        )}
        {ws === "photo" && (photo && source ? (
          <PhotoEditor key={photo.id} source={source} sourceName={photo.name} initialEdit={doc.photos[photo.id]?.edit} onEditChange={onEdit} workerFactory={createWorker}
            references={references}
            onExport={async (blob, fileName) => { await window.forma.exportImage(new Uint8Array(await blob.arrayBuffer()), fileName); }} />
        ) : <EmptyState title={photo ? "Opening…" : "No photo open"} description="Choose a photo in the Media workspace." />)}
        {ws === "video" && (
          <VideoEditor initialTimeline={timeline} assets={playable} onTimelineChange={onTimeline}
            toolbarExtra={<Button size="sm" variant="primary" onClick={() => setExportOpen(true)} disabled={!!render}>Export</Button>} />
        )}
      </main>
      <Dialog open={exportOpen} onClose={() => setExportOpen(false)} title="Export timeline" description="Renders locally with FFmpeg from your original media."
        footer={<><Button onClick={() => setExportOpen(false)}>Cancel</Button><Button variant="primary" onClick={async () => {
          setExportOpen(false);
          const r = (await window.forma.startRender(docRef.current.timeline ?? timeline, preset)) as { id: string; path: string } | null;
          if (r) setRender({ ...r, progress: 0 });
        }}>Render</Button></>}>
        <Select aria-label="Preset" value={preset} onChange={(e) => setPreset(e.target.value)}>
          <option value="h264-1080p">H.264 · 1080p</option><option value="h264-2160p">H.264 · 2160p</option><option value="h264-720p">H.264 · 720p</option><option value="prores-422-1080p">ProRes 422 · 1080p</option><option value="audio-wav">WAV audio</option>
        </Select>
      </Dialog>
      <Dialog open={recovery.length > 0} onClose={() => setRecovery([])} title="Recover unsaved work?" description="FORMA closed unexpectedly last time. These autosaved snapshots were found."
        footer={<Button onClick={async () => { for (const r of recovery) await window.forma.discardRecovery(r.id); setRecovery([]); }}>Discard all</Button>}>
        <ul className="space-y-2">{recovery.map((r) => (
          <li key={r.id} className={cn("flex items-center justify-between rounded-md border border-border p-2")}>
            <span className="text-body-sm">{r.name}<span className="block text-caption text-text-secondary">{new Date(r.savedAt).toLocaleString()}</span></span>
            <Button size="sm" variant="primary" onClick={async () => {
              const s = (await window.forma.restoreRecovery(r.id)) as { name: string; document: ProjectDocument };
              setDoc(s.document); setName(s.name); setDirty(true);
              await window.forma.discardRecovery(r.id);
              setRecovery((x) => x.filter((y) => y.id !== r.id));
            }}>Restore</Button>
          </li>))}</ul>
      </Dialog>
    </div>
  );
}
