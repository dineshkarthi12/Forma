import { channelStats, matchShot, NEUTRAL_GRADE, parseCube } from "@forma/color-engine";
import { applyRetouch, autoTone, outputSize, renderOverlays, BUILT_IN_PRESETS, downscale, defaultPhotoEdit, HSL_BANDS, maxCropForStraighten, orientedSize, patchPhotoEdit, type HslBand, type PhotoEdit, type PhotoEditPatch, type RgbaImage } from "@forma/image-engine";
import { History, matchShortcut } from "@forma/editor-core";
import { Badge, Button, Dialog, Field, IconButton, PanelSection, Select, Slider, Spinner, Tabs, cn, useToast } from "@forma/ui";
import { Bandage, Columns2, PenTool, Crop, Download, Layers, FlipHorizontal2, FlipVertical2, Maximize, Redo2, RotateCcw, RotateCw, Sparkles, Undo2, Wand2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { ColorPanel } from "../color/ColorPanel";
import { Scopes } from "../color/Scopes";
import { CropOverlay } from "./CropOverlay";
import { CurveEditor } from "./CurveEditor";
import { encodeImage } from "./decode";
import { Histogram } from "./Histogram";
import { LayersPanel } from "./LayersPanel";
import { MaskOverlay, type BrushSettings } from "./MaskOverlay";
import { RetouchOverlay, RetouchPanel, type RetouchSettings } from "./RetouchTool";
import { OverlayCanvas, OverlayPanel } from "./OverlayTool";
import { GpuPhotoRenderer } from "./gpu-renderer";
import { RenderClient, type Rendered, type WorkerFactory } from "./render-client";

export interface PhotoEditorProps {
  /** Decoded original pixels (EXIF orientation already applied). */
  source: RgbaImage;
  sourceName: string;
  initialEdit?: PhotoEdit;
  /** Called (debounced by the host) whenever the edit changes. */
  onEditChange?: (edit: PhotoEdit) => void;
  workerFactory?: WorkerFactory;
  luts?: Array<{ id: string; name: string; text: string }>;
  /** Host-specific toolbar content (save state, share…). */
  toolbarExtra?: ReactNode;
  /** Optional host export handler (e.g. save to disk on desktop). Defaults to a browser download. */
  onExport?: (blob: Blob, fileName: string) => Promise<void> | void;
  /** "color" swaps the adjustment panel for the colour workspace (wheels, scopes, hue curves). */
  mode?: "photo" | "color";
  /**
   * When set, Export renders on the server (e.g. RAW files: full-resolution
   * development from the RAW instead of the editing preview).
   */
  onServerExport?: (opts: { format: "jpeg" | "png" | "webp" | "tiff"; quality: number; bitDepth: 8 | 16 }) => Promise<void>;
  /** Route every export to the server (e.g. RAW: develop from the original). */
  preferServerExport?: boolean;
  /** Other images in the project, for shot matching in colour mode. */
  references?: Array<{ id: string; name: string; load: () => Promise<RgbaImage> }>;
}

type Tool = "adjust" | "crop" | "layers" | "heal" | "overlays";
const ASPECTS: Array<{ id: string; label: string; ratio: number | null }> = [
  { id: "free", label: "Free", ratio: null },
  { id: "original", label: "Original", ratio: -1 },
  { id: "1:1", label: "1 : 1", ratio: 1 },
  { id: "4:5", label: "4 : 5", ratio: 4 / 5 },
  { id: "3:2", label: "3 : 2", ratio: 3 / 2 },
  { id: "16:9", label: "16 : 9", ratio: 16 / 9 },
  { id: "2.39:1", label: "2.39 : 1", ratio: 2.39 },
];

function useHistory(h: History<PhotoEdit>) {
  return useSyncExternalStore(
    useCallback((cb) => h.subscribe(cb), [h]),
    () => h.state,
    () => h.state,
  );
}

export function PhotoEditor({ source, sourceName, initialEdit, onEditChange, workerFactory, luts = [], toolbarExtra, onExport, onServerExport, preferServerExport = false, mode = "photo", references = [] }: PhotoEditorProps) {
  const toast = useToast();
  const history = useMemo(() => new History<PhotoEdit>(initialEdit ?? defaultPhotoEdit(), { coalesceWindowMs: 1200 }), [source]); // eslint-disable-line react-hooks/exhaustive-deps
  const edit = useHistory(history);
  const [draft, setDraft] = useState<PhotoEdit | null>(null); // live value during drags
  const current = draft ?? edit;
  const client = useMemo(() => new RenderClient(workerFactory), [workerFactory]);
  const [ready, setReady] = useState(false);
  const [rendered, setRendered] = useState<(Rendered & { key?: string; lowRes?: boolean }) | null>(null);
  const [original, setOriginal] = useState<Rendered | null>(null);
  const [compare, setCompare] = useState(false);
  const [tool, setTool] = useState<Tool>("adjust");
  const [layerId, setLayerId] = useState<string | null>(null);
  const [brush, setBrush] = useState<BrushSettings>({ mode: "off", size: 0.06, feather: 0.6, flow: 1 });
  const [showMask, setShowMask] = useState(false);
  const [spotId, setSpotId] = useState<string | null>(null);
  const [overlayId, setOverlayId] = useState<string | null>(null);
  const overlayCache = useRef<{ key: string; canvas: HTMLCanvasElement } | null>(null);
  const [retouch, setRetouch] = useState<RetouchSettings>({ mode: "heal", radius: 0.03, feather: 0.5, opacity: 1 });
  const [aspect, setAspect] = useState("free");
  const [curveCh, setCurveCh] = useState<"master" | "r" | "g" | "b">("master");
  const [hslMode, setHslMode] = useState<"hue" | "saturation" | "luminance">("saturation");
  const [exportOpen, setExportOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // The canvas fits the space actually available (the colour workspace shares it with scopes).
  const stageRef = useRef<HTMLDivElement>(null);
  const [stage, setStage] = useState<{ w: number; h: number } | null>(null);
  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setStage({ w: e!.contentRect.width, h: e!.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ready]);
  const lutText = luts.find((l) => l.id === current.lutAssetId)?.text ?? null;

  // load source into the worker
  useEffect(() => {
    let alive = true;
    setReady(false);
    client.load(source).then(async () => {
      if (!alive) return;
      setReady(true);
      setOriginal(await client.preview(defaultPhotoEdit()));
    }, (e: Error) => setError(e.message));
    return () => {
      alive = false;
    };
  }, [client, source]);
  useEffect(() => () => client.dispose(), [client]);

  // Pictures used by image layers: loaded from the project's other photos and sent to the render worker.
  const [layerImages, setLayerImages] = useState<Record<string, { width: number; height: number } | "missing">>({});
  const loadingImages = useRef(new Set<string>());
  const imageIds = [...new Set(current.layers.filter((l) => l.kind === "image" && l.image).map((l) => l.image!.assetId))];
  useEffect(() => {
    for (const id of imageIds) {
      // "missing" is retried whenever references change (they may still be loading, e.g. after a reload).
      if ((layerImages[id] && layerImages[id] !== "missing") || loadingImages.current.has(id)) continue;
      const ref = references.find((r) => r.id === id);
      if (!ref) { if (layerImages[id] !== "missing") setLayerImages((m) => ({ ...m, [id]: "missing" })); continue; }
      loadingImages.current.add(id);
      ref.load().then((img) => {
        const small = downscale(img, 2048);
        client.setLayerImage(id, small);
        setLayerImages((m) => ({ ...m, [id]: { width: small.width, height: small.height } }));
      }, () => setLayerImages((m) => ({ ...m, [id]: "missing" }))).finally(() => loadingImages.current.delete(id));
    }
  }, [imageIds.join("|"), references, client]); // eslint-disable-line react-hooks/exhaustive-deps
  // Tamil (complex-script) text shaping for overlays drawn on this thread (GPU frames, handles).
  const [shaping, setShaping] = useState(false);
  useEffect(() => {
    let alive = true;
    import("@forma/image-engine/shaping").then((m) => m.enableTextShaping()).then((ok) => alive && setShaping(ok), () => undefined);
    return () => { alive = false; };
  }, []);
  const imagesKey = Object.entries(layerImages).filter(([, v]) => v !== "missing").map(([k]) => k).sort().join(",");

  // GPU preview (WebGL2) for instant feedback while dragging; null = unavailable.
  const gpuDevice = useMemo(() => GpuPhotoRenderer.create(), []);
  const proxy = useMemo(() => downscale(source, 1600), [source]);
  // Heal/clone spots are source-pixel edits: the GPU previews from the retouched proxy.
  const retouchKey = JSON.stringify(current.retouch);
  const gpuSource = useMemo(() => applyRetouch(proxy, current.retouch), [proxy, retouchKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => gpuDevice?.setSource(gpuSource), [gpuDevice, gpuSource]);
  // Layers (masks, blend modes) render on the CPU only: the GPU preview steps aside while any are visible.
  const hasLayers = current.layers.some((l) => l.visible);
  const gpu = hasLayers ? null : gpuDevice;
  const lutObj = useMemo(() => { try { return lutText ? parseCube(lutText) : null; } catch { return null; } }, [lutText]);
  const [gpuMs, setGpuMs] = useState<number | null>(null);
  // Identity of what should be on screen; CPU results are painted only when they match it.
  const viewKey = `${tool}|${lutText?.length ?? 0}|${imagesKey}|${shaping}|${JSON.stringify(current)}`;
  const cpuCurrent = !!rendered && rendered.key === viewKey;
  const gpuShowing = !!gpu && ready && !compare && !cpuCurrent;
  useEffect(() => {
    if (!gpu || !ready || compare) return;
    const c = canvasRef.current;
    if (!c) return;
    const t0 = performance.now();
    const out = gpu.render(current, { lut: lutObj, ignoreCrop: tool === "crop" });
    if (c.width !== out.width || c.height !== out.height) { c.width = out.width; c.height = out.height; }
    const ctx = c.getContext("2d")!;
    ctx.drawImage(out, 0, 0);
    // Text & shapes come from the engine's own rasteriser, drawn over the GPU frame (cached per layout).
    if (tool !== "crop" && current.overlays.length) {
      const key = `${out.width}x${out.height}|${shaping}|${JSON.stringify(current.overlays)}`;
      if (overlayCache.current?.key !== key) {
        const oc = document.createElement("canvas");
        oc.width = out.width; oc.height = out.height;
        oc.getContext("2d")!.putImageData(new ImageData(renderOverlays(current.overlays, out.width, out.height) as Uint8ClampedArray<ArrayBuffer>, out.width, out.height), 0, 0);
        overlayCache.current = { key, canvas: oc };
      }
      ctx.drawImage(overlayCache.current.canvas, 0, 0);
    }
    setGpuMs(performance.now() - t0);
  }, [gpu, ready, compare, current, tool, lutObj, shaping]);
  const gpuLive = !!gpu && draft !== null && !compare;

  // CPU render (latest wins): authoritative result incl. detail; skipped mid-drag when the GPU is drawing.
  useEffect(() => {
    if (!ready || gpuLive) return;
    const renderEdit: PhotoEdit = tool === "crop" ? { ...current, overlays: [], geometry: { ...current.geometry, crop: { x: 0, y: 0, w: 1, h: 1 }, straighten: current.geometry.straighten } } : current;
    let alive = true;
    const key = viewKey;
    // With layers there is no GPU preview, so live drags render at half resolution for responsiveness.
    const scale = draft !== null && hasLayers ? 0.5 : 1;
    client.preview(renderEdit, { skipDetail: draft !== null, lutText, scale }).then((r) => alive && r && setRendered({ ...r, key, lowRes: scale < 1 }), (e: Error) => setError(e.message));
    return () => {
      alive = false;
    };
  }, [client, ready, current, draft, tool, lutText, gpuLive, imagesKey, shaping]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    onEditChange?.(edit);
  }, [edit, onEditChange]);

  // paint
  // Never step backwards: a stale CPU frame is not painted over a newer GPU frame.
  const shown = compare ? original : gpu && !cpuCurrent ? null : rendered;
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !shown) return;
    const img = new ImageData(new Uint8ClampedArray(shown.data), shown.width, shown.height);
    if ("lowRes" in shown && shown.lowRes && c.width > shown.width && Math.abs(c.width / c.height - shown.width / shown.height) < 0.02) {
      // Half-resolution live frame: stretch into the existing canvas so the layout doesn't jump.
      const tmp = document.createElement("canvas");
      tmp.width = shown.width; tmp.height = shown.height;
      tmp.getContext("2d")!.putImageData(img, 0, 0);
      c.getContext("2d")!.drawImage(tmp, 0, 0, c.width, c.height);
      return;
    }
    c.width = shown.width;
    c.height = shown.height;
    c.getContext("2d")!.putImageData(img, 0, 0);
  }, [shown, compare]);

  // edit helpers
  const live = (patch: PhotoEditPatch) => setDraft(patchPhotoEdit(current, patch));
  const commit = (label: string, patch?: PhotoEditPatch, key?: string) => {
    const next = patch ? patchPhotoEdit(current, patch) : current;
    setDraft(null);
    history.commit(next, label, key);
  };
  const basicSlider = (key: keyof PhotoEdit["basic"], label: string, min = -100, max = 100, step = 1, gradient?: string) => (
    <Slider key={key} label={label} min={min} max={max} step={step} value={current.basic[key]} trackGradient={gradient}
      format={key === "exposure" ? (v) => `${v > 0 ? "+" : ""}${v.toFixed(2)} EV` : undefined}
      onChange={(v) => live({ basic: { [key]: v } })} onCommit={(v) => commit(label, { basic: { [key]: v } }, `basic.${key}`)} />
  );

  // keyboard shortcuts
  useEffect(() => {
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input,textarea,select,[contenteditable]")) return;
      const s = matchShortcut(e, "photo", isMac);
      if (!s) return;
      e.preventDefault();
      if (s.id === "edit.undo") history.undo();
      else if (s.id === "edit.redo") history.redo();
      else if (s.id === "photo.compare") setCompare((c) => !c);
      else if (s.id === "photo.crop") setTool((t) => (t === "crop" ? "adjust" : "crop"));
      else if (s.id === "file.export") setExportOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [history]);

  const oriented = orientedSize(source.width, source.height, current.geometry.orientation);
  const setAspectCrop = (id: string) => {
    setAspect(id);
    const a = ASPECTS.find((x) => x.id === id)!;
    if (a.ratio === null) return;
    const ratio = a.ratio === -1 ? oriented.width / oriented.height : a.ratio;
    commit("Crop aspect", { geometry: { crop: maxCropForStraighten(oriented.width, oriented.height, current.geometry.straighten, ratio) } });
  };
  const rotate = (dir: 1 | -1) => {
    const o = (((current.geometry.orientation + dir * 90) % 360) + 360) % 360 as 0 | 90 | 180 | 270;
    commit(dir > 0 ? "Rotate right" : "Rotate left", { geometry: { orientation: o, crop: { x: 0, y: 0, w: 1, h: 1 }, straighten: 0 } });
  };

  if (error) return <div className="p-8 text-body-sm text-danger" role="alert">{error}</div>;

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg">
      {/* toolbar */}
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border bg-surface px-2">
        <IconButton label="Undo (⌘Z)" onClick={() => history.undo()} disabled={!history.canUndo}><Undo2 size={16} /></IconButton>
        <IconButton label="Redo (⇧⌘Z)" onClick={() => history.redo()} disabled={!history.canRedo}><Redo2 size={16} /></IconButton>
        <div className="mx-1 h-5 w-px bg-border" />
        <IconButton label="Adjust" active={tool === "adjust"} onClick={() => setTool("adjust")}><Sparkles size={16} /></IconButton>
        <IconButton label="Crop & rotate (C)" active={tool === "crop"} onClick={() => setTool(tool === "crop" ? "adjust" : "crop")}><Crop size={16} /></IconButton>
        <IconButton label="Heal & clone" active={tool === "heal"} onClick={() => setTool(tool === "heal" ? "adjust" : "heal")}><Bandage size={16} /></IconButton>
        <IconButton label="Text & shapes" active={tool === "overlays"} onClick={() => setTool(tool === "overlays" ? "adjust" : "overlays")}><PenTool size={16} /></IconButton>
        <IconButton label="Layers & masks" active={tool === "layers"} onClick={() => setTool(tool === "layers" ? "adjust" : "layers")}><Layers size={16} /></IconButton>
        <IconButton label="Before / after (\)" active={compare} onClick={() => setCompare((c) => !c)}><Columns2 size={16} /></IconButton>
        <div className="mx-1 h-5 w-px bg-border" />
        <Button size="sm" variant="ghost" icon={<Wand2 size={14} />} onClick={() => original && commit("Auto tone", { basic: autoTone({ width: original.width, height: original.height, data: original.data }) })}>Auto</Button>
        <Button size="sm" variant="ghost" onClick={() => commit("Reset", defaultPhotoEdit() as PhotoEditPatch)}>Reset</Button>
        <div className="flex-1" />
        <span className="hidden truncate px-2 text-caption text-text-secondary md:inline" title={sourceName}>{sourceName}</span>
        {rendered && (
          <span className="hidden lg:inline-flex" title={gpu ? "Live preview on the GPU while adjusting; full-quality render on release" : "CPU preview"}>
            <Badge tone="neutral" className="font-mono">{gpuShowing && gpuMs !== null ? `GPU ${Math.round(gpuMs)} ms` : `${Math.round(rendered.ms)} ms`}</Badge>
          </span>
        )}
        {toolbarExtra}
        <Button size="sm" variant="primary" icon={<Download size={14} />} onClick={() => setExportOpen(true)}>Export</Button>
      </div>

      <div className="flex min-h-0 flex-1">
        {/* presets */}
        <aside className={cn("hidden w-52 shrink-0 overflow-y-auto border-r border-border bg-surface", mode === "photo" && "xl:block")} aria-label="Presets">
          <p className="px-3 pt-3 text-label uppercase tracking-[0.06em] text-text-secondary">Presets</p>
          {(["Essentials", "Film", "Cinematic", "B&W"] as const).map((g) => (
            <div key={g} className="px-2 pt-2">
              <p className="px-1 pb-1 text-caption text-text-muted">{g}</p>
              {BUILT_IN_PRESETS.filter((p) => p.group === g).map((p) => (
                <button key={p.id} type="button" onClick={() => commit(`Preset: ${p.name}`, { ...(defaultPhotoEdit() as PhotoEditPatch), geometry: current.geometry, layers: current.layers, retouch: current.retouch, overlays: current.overlays, ...p.patch })}
                  className="block w-full rounded-sm px-2 py-1.5 text-left text-body-sm text-text hover:bg-surface2 focus-visible:outline-none focus-visible:shadow-focus">
                  {p.name}
                </button>
              ))}
            </div>
          ))}
        </aside>

        {/* canvas */}
        <div className="flex min-w-0 flex-1 flex-col">
        <div ref={stageRef} className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center overflow-hidden bg-canvas p-6">
          {!ready && <div className="flex items-center gap-2 text-body-sm text-text-secondary"><Spinner /> Preparing image…</div>}
          {ready && (
            <div className="relative max-h-full max-w-full">
              <canvas ref={canvasRef} className="block max-w-full object-contain shadow-md" style={stage ? { maxHeight: Math.max(120, stage.h), maxWidth: Math.max(120, stage.w) } : { maxHeight: "calc(100vh - 180px)" }} aria-label={compare ? "Original image" : "Edited image"} />
              {tool === "crop" && rendered && !compare && (
                <CropOverlay crop={current.geometry.crop} aspect={(() => {
                  const a = ASPECTS.find((x) => x.id === aspect)!;
                  return a.ratio === null ? null : a.ratio === -1 ? oriented.width / oriented.height : a.ratio;
                })()} frameAspect={oriented.width / oriented.height}
                  onChange={(crop) => live({ geometry: { crop } })} onCommit={(crop) => commit("Crop", { geometry: { crop } }, "crop")} />
              )}
              {tool === "overlays" && rendered && !compare && (() => {
                const o = outputSize(source.width, source.height, current.geometry);
                return (
                  <OverlayCanvas items={current.overlays} selectedId={overlayId} onSelect={setOverlayId} outW={o.width} outH={o.height}
                    onLive={(overlays) => live({ overlays })} onCommit={(label, overlays) => commit(label, { overlays })} />
                );
              })()}
              {tool === "heal" && rendered && !compare && (
                <RetouchOverlay spots={current.retouch} selectedId={spotId} onSelect={setSpotId} geometry={current.geometry} srcW={source.width} srcH={source.height}
                  sampleImage={proxy} settings={retouch} onLive={(spots) => live({ retouch: spots })} onCommit={(label, spots) => commit(label, { retouch: spots })} />
              )}
              {tool === "layers" && rendered && !compare && (() => {
                const sel = current.layers.find((l) => l.id === layerId);
                return sel ? (
                  <MaskOverlay layer={sel} geometry={current.geometry} srcW={source.width} srcH={source.height} brush={brush} showMask={showMask} image={rendered}
                    pictureAspect={(() => { const info = sel.image ? layerImages[sel.image.assetId] : undefined; return info && info !== "missing" ? info.width / info.height : 1; })()}
                    onLive={(l) => live({ layers: current.layers.map((x) => (x.id === l.id ? l : x)) })}
                    onCommit={(label, l) => commit(label, { layers: current.layers.map((x) => (x.id === l.id ? l : x)) })} />
                ) : null;
              })()}
              {compare && <span className="absolute left-2 top-2 rounded-sm bg-text/70 px-2 py-0.5 text-caption text-white">Before</span>}
            </div>
          )}
        </div>
        {mode === "color" && (
          <div className="shrink-0 border-t border-border bg-surface p-3" aria-label="Scopes">
            <Scopes image={rendered} height={170} />
          </div>
        )}
        </div>

        {/* adjustments */}
        <aside className="w-[300px] shrink-0 overflow-y-auto border-l border-border bg-surface" aria-label="Adjustments">
          <div className="border-b border-border p-3"><Histogram image={rendered} /></div>
          {tool === "crop" ? (
            <PanelSection title="Crop & rotate">
              <div className="space-y-3">
                <Field label="Aspect ratio">{(p) => (
                  <Select {...p} value={aspect} onChange={(e) => setAspectCrop(e.target.value)}>
                    {ASPECTS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
                  </Select>
                )}</Field>
                <Slider label="Straighten" min={-45} max={45} step={0.1} value={current.geometry.straighten} format={(v) => `${v.toFixed(1)}°`}
                  onChange={(v) => live({ geometry: { straighten: v, crop: maxCropForStraighten(oriented.width, oriented.height, v, (current.geometry.crop.w * oriented.width) / (current.geometry.crop.h * oriented.height)) } })}
                  onCommit={() => commit("Straighten", undefined, "straighten")} />
                <div className="flex gap-1">
                  <IconButton label="Rotate left" onClick={() => rotate(-1)}><RotateCcw size={16} /></IconButton>
                  <IconButton label="Rotate right" onClick={() => rotate(1)}><RotateCw size={16} /></IconButton>
                  <IconButton label="Flip horizontal" active={current.geometry.flipH} onClick={() => commit("Flip", { geometry: { flipH: !current.geometry.flipH } })}><FlipHorizontal2 size={16} /></IconButton>
                  <IconButton label="Flip vertical" active={current.geometry.flipV} onClick={() => commit("Flip", { geometry: { flipV: !current.geometry.flipV } })}><FlipVertical2 size={16} /></IconButton>
                  <IconButton label="Reset crop" onClick={() => commit("Reset crop", { geometry: { crop: { x: 0, y: 0, w: 1, h: 1 }, straighten: 0 } })}><Maximize size={16} /></IconButton>
                </div>
                <Button size="sm" variant="primary" className="w-full" onClick={() => setTool("adjust")}>Done</Button>
              </div>
            </PanelSection>
          ) : tool === "overlays" ? (
            <OverlayPanel items={current.overlays} selectedId={overlayId} onSelect={setOverlayId}
              onLive={(overlays) => live({ overlays })} onCommit={(label, overlays, key) => commit(label, { overlays }, key)} />
          ) : tool === "heal" ? (
            <RetouchPanel spots={current.retouch} selectedId={spotId} onSelect={setSpotId} settings={retouch} onSettings={setRetouch}
              onCommit={(label, spots, key) => commit(label, { retouch: spots }, key)} />
          ) : tool === "layers" ? (
            <LayersPanel layers={current.layers} selectedId={layerId} onSelect={setLayerId}
              pictures={references.filter((r) => r.id !== undefined).map(({ id, name }) => ({ id, name }))}
              missingPictures={Object.entries(layerImages).filter(([, v]) => v === "missing").map(([k]) => k)}
              onLive={(layers) => live({ layers })} onCommit={(label, layers, key) => commit(label, { layers }, key)}
              brush={brush} onBrush={setBrush} showMask={showMask} onShowMask={setShowMask} />
          ) : mode === "color" ? (
            <ColorPanel grade={current.grade ?? NEUTRAL_GRADE} luts={luts} lutId={current.lutAssetId}
              onLive={(g) => live({ grade: g })}
              onCommit={(label, g, key) => commit(label, { grade: g }, key)}
              onLut={(id) => commit("LUT", { lutAssetId: id, grade: current.grade ?? NEUTRAL_GRADE })}
              references={references.map(({ id, name }) => ({ id, name }))}
              onMatch={async (refId) => {
                const r = references.find((x) => x.id === refId);
                if (!r) return;
                try {
                  const refImg = downscale(await r.load(), 512);
                  // Match the image as it is before grading (basic adjustments applied).
                  const base = await client.full({ ...current, grade: null, detail: { ...current.detail, sharpenAmount: 0, denoise: 0, colorDenoise: 0 } });
                  if (!base) throw new Error("Render failed");
                  const m = matchShot(channelStats(downscale({ width: base.width, height: base.height, data: base.data }, 512)), channelStats(refImg));
                  commit("Shot match", { grade: { ...(current.grade ?? NEUTRAL_GRADE), gain: m.gain, offset: m.offset } });
                  toast({ title: "Matched to reference", description: r.name, tone: "success" });
                } catch (e) {
                  toast({ title: "Couldn't match shot", description: (e as Error).message, tone: "danger" });
                }
              }} />
          ) : (
            <>
              <PanelSection title="White balance">
                {basicSlider("temperature", "Temperature", -100, 100, 1, "linear-gradient(90deg,#3d7fd6,#e9eef0,#e0a23b)")}
                {basicSlider("tint", "Tint", -100, 100, 1, "linear-gradient(90deg,#3fae5b,#eef0ee,#c25bb5)")}
              </PanelSection>
              <PanelSection title="Tone">
                {basicSlider("exposure", "Exposure", -5, 5, 0.01)}
                {basicSlider("contrast", "Contrast")}
                {basicSlider("highlights", "Highlights")}
                {basicSlider("shadows", "Shadows")}
                {basicSlider("whites", "Whites")}
                {basicSlider("blacks", "Blacks")}
              </PanelSection>
              <PanelSection title="Presence">
                {basicSlider("vibrance", "Vibrance")}
                {basicSlider("saturation", "Saturation")}
              </PanelSection>
              <PanelSection title="Tone curve" defaultOpen={false}>
                <Tabs label="Curve channel" size="sm" className="mb-2" value={curveCh} onChange={setCurveCh}
                  items={[{ id: "master", label: "RGB" }, { id: "r", label: "Red" }, { id: "g", label: "Green" }, { id: "b", label: "Blue" }]} />
                <CurveEditor points={current.toneCurve[curveCh]} color={{ master: "#242C2B", r: "#D2473D", g: "#2F9E5B", b: "#3570C8" }[curveCh]}
                  onChange={(pts) => live({ toneCurve: { [curveCh]: pts } })} onCommit={() => commit("Tone curve", undefined, `curve.${curveCh}`)} />
              </PanelSection>
              <PanelSection title="Colour mixer (HSL)" defaultOpen={false}>
                <Tabs label="HSL property" size="sm" className="mb-2" value={hslMode} onChange={setHslMode}
                  items={[{ id: "hue", label: "Hue" }, { id: "saturation", label: "Saturation" }, { id: "luminance", label: "Luminance" }]} />
                {HSL_BANDS.map((band: HslBand) => (
                  <Slider key={band} label={band[0]!.toUpperCase() + band.slice(1)} min={-100} max={100} value={current.hsl[band][hslMode]}
                    onChange={(v) => live({ hsl: { ...current.hsl, [band]: { ...current.hsl[band], [hslMode]: v } } })}
                    onCommit={() => commit(`HSL ${band}`, undefined, `hsl.${band}.${hslMode}`)} />
                ))}
              </PanelSection>
              <PanelSection title="Detail" defaultOpen={false}>
                <Slider label="Sharpening" min={0} max={150} value={current.detail.sharpenAmount} onChange={(v) => live({ detail: { sharpenAmount: v } })} onCommit={() => commit("Sharpening", undefined, "sharpen")} />
                <Slider label="Radius" min={0.5} max={3} step={0.1} defaultValue={1} value={current.detail.sharpenRadius} format={(v) => `${v.toFixed(1)} px`} onChange={(v) => live({ detail: { sharpenRadius: v } })} onCommit={() => commit("Sharpen radius", undefined, "sharpenRadius")} />
                <Slider label="Noise reduction" min={0} max={100} value={current.detail.denoise} onChange={(v) => live({ detail: { denoise: v } })} onCommit={() => commit("Noise reduction", undefined, "denoise")} />
                <Slider label="Colour noise" min={0} max={100} value={current.detail.colorDenoise} onChange={(v) => live({ detail: { colorDenoise: v } })} onCommit={() => commit("Colour noise", undefined, "colorDenoise")} />
                <p className="mt-1 text-caption text-text-muted">Detail is previewed at screen resolution and applied at full resolution on export.</p>
              </PanelSection>
              <PanelSection title="Effects" defaultOpen={false}>
                <Slider label="Vignette" min={-100} max={100} value={current.effects.vignette} onChange={(v) => live({ effects: { vignette: v } })} onCommit={() => commit("Vignette", undefined, "vignette")} />
                <Slider label="Midpoint" min={0} max={100} defaultValue={50} value={current.effects.vignetteMidpoint} onChange={(v) => live({ effects: { vignetteMidpoint: v } })} onCommit={() => commit("Vignette midpoint", undefined, "vignetteMid")} />
              </PanelSection>
              {luts.length > 0 && (
                <PanelSection title="Look (LUT)" defaultOpen={false}>
                  <Select aria-label="LUT" value={current.lutAssetId ?? ""} onChange={(e) => commit("LUT", {
                    lutAssetId: e.target.value || null,
                    grade: e.target.value ? (current.grade ?? { ...(defaultGrade()) }) : null,
                  })}>
                    <option value="">None</option>
                    {luts.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </Select>
                  {current.grade && current.lutAssetId && (
                    <Slider label="Strength" min={0} max={1} step={0.01} defaultValue={1} value={current.grade.lutStrength} format={(v) => `${Math.round(v * 100)}%`}
                      onChange={(v) => live({ grade: { ...current.grade!, lutStrength: v } })} onCommit={() => commit("LUT strength", undefined, "lutStrength")} />
                  )}
                </PanelSection>
              )}
            </>
          )}
          <div className="px-3 py-2 text-caption text-text-muted">{history.undoLabel ? `Last: ${history.undoLabel}` : "No edits yet"}</div>
        </aside>
      </div>

      <ExportDialog open={exportOpen} onClose={() => setExportOpen(false)} sourceName={sourceName} serverExport={onServerExport} preferServer={preferServerExport}
        render={async () => {
          const r = await client.full(edit, lutText);
          if (!r) throw new Error("Render failed");
          return r;
        }}
        onDone={async (blob, name) => {
          if (onExport) await onExport(blob, name);
          else {
            const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
            a.click();
            setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
          }
          toast({ title: "Export complete", description: name, tone: "success" });
        }} />
    </div>
  );
}

function defaultGrade() {
  // Imported lazily to keep the LUT path tree-shakeable for hosts without LUTs.
  return {
    lift: { r: 0, g: 0, b: 0, y: 0 }, gamma: { r: 0, g: 0, b: 0, y: 0 }, gain: { r: 0, g: 0, b: 0, y: 0 }, offset: { r: 0, g: 0, b: 0, y: 0 },
    contrast: 0, pivot: 0.435, saturation: 1,
    curves: { master: [{ x: 0, y: 0 }, { x: 1, y: 1 }], r: [{ x: 0, y: 0 }, { x: 1, y: 1 }], g: [{ x: 0, y: 0 }, { x: 1, y: 1 }], b: [{ x: 0, y: 0 }, { x: 1, y: 1 }] },
    hueVsHue: [], hueVsSat: [], hueVsLum: [], lutStrength: 1,
  };
}

function ExportDialog({ open, onClose, sourceName, render, onDone, serverExport, preferServer }: {
  serverExport?: (opts: { format: "jpeg" | "png" | "webp" | "tiff"; quality: number; bitDepth: 8 | 16 }) => Promise<void>;
  preferServer?: boolean;
  open: boolean;
  onClose: () => void;
  sourceName: string;
  render: () => Promise<Rendered>;
  onDone: (blob: Blob, name: string) => Promise<void>;
}) {
  const [format, setFormat] = useState<"image/jpeg" | "image/png" | "image/webp" | "png16" | "tiff16">("image/jpeg");
  const deep = format === "png16" || format === "tiff16";
  const useServer = !!serverExport && (preferServer || deep);
  const [quality, setQuality] = useState(92);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const ext = format === "image/jpeg" ? "jpg" : format === "image/png" || format === "png16" ? "png" : format === "tiff16" ? "tif" : "webp";
  const name = `${sourceName.replace(/\.[^.]+$/, "")}-edit.${ext}`;
  const go = async () => {
    setBusy(true);
    setErr(null);
    try {
      if (useServer) {
        await serverExport!({
          format: format === "image/jpeg" ? "jpeg" : format === "image/webp" ? "webp" : format === "tiff16" ? "tiff" : "png",
          quality,
          bitDepth: deep ? 16 : 8,
        });
        onClose();
        return;
      }
      if (deep) throw new Error("16-bit export needs a FORMA server connection");
      const r = await render();
      const blob = await encodeImage({ width: r.width, height: r.height, data: r.data }, format as "image/jpeg" | "image/png" | "image/webp", quality / 100);
      await onDone(blob, name);
      onClose();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog open={open} onClose={() => !busy && onClose()} title="Export image"
      description={useServer ? (preferServer ? "Renders your edit at full resolution on FORMA servers, developed from the original RAW." : "Renders your edit at full resolution on FORMA servers.") : "Renders your edit at full resolution."}
      footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} onClick={go}>Export</Button></>}>
      <div className="space-y-3">
        <Field label="Format">{(p) => (
          <Select {...p} value={format} onChange={(e) => setFormat(e.target.value as typeof format)}>
            <option value="image/jpeg">JPEG (sRGB)</option>
            <option value="image/png">PNG (8-bit, lossless)</option>
            <option value="image/webp">WebP</option>
            {serverExport && <option value="png16">PNG · 16-bit</option>}
            {serverExport && <option value="tiff16">TIFF · 16-bit</option>}
          </Select>
        )}</Field>
        {(format === "image/jpeg" || format === "image/webp") && <Slider label="Quality" min={50} max={100} defaultValue={92} value={quality} onChange={setQuality} />}
        <p className="text-caption text-text-secondary">File name: <span className="font-mono">{name}</span></p>
        <p className="text-caption text-text-muted">{deep ? "16-bit sRGB, rendered end to end at 16 bits per channel (RAW keeps its development's precision)." : "8-bit sRGB. Choose PNG or TIFF · 16-bit for grading headroom."}</p>
        {err && <p className={cn("text-body-sm text-danger")} role="alert">{err}</p>}
      </div>
    </Dialog>
  );
}
