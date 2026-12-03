import { NEUTRAL_GRADE, type ColorGrade } from "@forma/color-engine";
import { History, matchShortcut } from "@forma/editor-core";
import { formatTimecode } from "@forma/shared";
import { Badge, Button, IconButton, Input, PanelSection, Select, Slider, Switch, cn, useToast } from "@forma/ui";
import {
  EditError, addClip, addMarker, addTrack, clipEnd, createClip, findClip, moveClip, removeClip, rippleTrimEnd, setKeyframe, setSpeed, setSpeedRamp,
  snapFrame, splitAll, timelineDuration, trimEnd, trimStart, updateClip, updateCue, updateTrack, type Clip, type Timeline,
} from "@forma/video-engine";
import { Captions, ChartSpline, Diamond, Eye, EyeOff, Film, Lock, Magnet, Music, Pause, Play, Plus, Redo2, Scissors, SkipBack, Trash2, Type, Undo2, Unlock, Volume2, VolumeX } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type PointerEvent, type ReactNode } from "react";
import { ColorWheel } from "../color/ColorWheel";
import { CaptionsPanel } from "./CaptionsPanel";
import { GraphEditor, type MotionPatch } from "./GraphEditor";

/** Applies a graph-editor change: transform curves, or a speed ramp (validated). */
const applyMotion = (t: Timeline, id: string, p: MotionPatch) => ("transform" in p ? updateClip(t, id, { transform: p.transform }) : setSpeedRamp(t, id, p.speedRamp));
import { PreviewPlayer, type PlayableAsset } from "./PreviewPlayer";

export interface VideoEditorProps {
  initialTimeline: Timeline;
  assets: PlayableAsset[];
  onTimelineChange?: (tl: Timeline) => void;
  /** Host toolbar content (save state, export button…). */
  toolbarExtra?: ReactNode;
}

const TRACK_H = 52;
const HEADER_W = 132;

export function VideoEditor({ initialTimeline, assets, onTimelineChange, toolbarExtra }: VideoEditorProps) {
  const toast = useToast();
  const history = useMemo(() => new History<Timeline>(initialTimeline), [initialTimeline.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const tl = useSyncExternalStore(useCallback((cb) => history.subscribe(cb), [history]), () => history.state, () => history.state);
  const [live, setLive] = useState<Timeline | null>(null);
  const view = live ?? tl;
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [zoom, setZoom] = useState(4); // px per frame
  const [selected, setSelected] = useState<string | null>(null);
  const [snap, setSnap] = useState(true);
  const [graphOpen, setGraphOpen] = useState(false);
  const [captionsOpen, setCaptionsOpen] = useState(false);
  const [selectedCue, setSelectedCue] = useState<string | null>(null);
  const duration = Math.max(timelineDuration(view), view.fps * 10);
  const fps = view.fps;

  useEffect(() => {
    onTimelineChange?.(tl);
  }, [tl, onTimelineChange]);

  const apply = (label: string, fn: (t: Timeline) => Timeline, key?: string) => {
    try {
      history.commit(fn(history.state), label, key);
      setLive(null);
    } catch (e) {
      if (e instanceof EditError) toast({ title: "Can't do that", description: e.message, tone: "danger" });
      else throw e;
    }
  };

  // playback clock
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const start = performance.now();
    const from = frame;
    const end = timelineDuration(history.state);
    const tick = (now: number) => {
      const f = from + Math.floor(((now - start) / 1000) * fps);
      if (f >= end) {
        setFrame(end);
        setPlaying(false);
        return;
      }
      setFrame(f);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

  // keyboard
  useEffect(() => {
    const isMac = /Mac|iPhone|iPad/.test(navigator.platform);
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.("input,textarea,select,[contenteditable]")) return;
      const s = matchShortcut(e, "video", isMac);
      if (!s) return;
      e.preventDefault();
      switch (s.id) {
        case "video.playPause": setPlaying((p) => !p); break;
        case "video.split": apply("Split", (t) => splitAll(t, frame)); break;
        case "video.delete": if (selected) { apply("Delete clip", (t) => removeClip(t, selected)); setSelected(null); } break;
        case "video.rippleDelete": if (selected) { apply("Ripple delete", (t) => removeClip(t, selected, { ripple: true })); setSelected(null); } break;
        case "video.zoomIn": setZoom((z) => Math.min(40, z * 1.5)); break;
        case "video.zoomOut": setZoom((z) => Math.max(0.25, z / 1.5)); break;
        case "video.marker": apply("Add marker", (t) => addMarker(t, frame)); break;
        case "video.prevFrame": setFrame((f) => Math.max(0, f - 1)); break;
        case "video.nextFrame": setFrame((f) => f + 1); break;
        case "video.snap": setSnap((v) => !v); break;
        case "edit.undo": history.undo(); break;
        case "edit.redo": history.redo(); break;
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const addAsset = (a: PlayableAsset, atFrame?: number, trackId?: string) => {
    const isAudio = a.kind === "AUDIO";
    const track = trackId ? view.tracks.find((t) => t.id === trackId) : view.tracks.find((t) => t.kind === (isAudio ? "audio" : "video") && !t.locked);
    if (!track) return;
    const start = atFrame ?? track.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
    const dur = a.kind === "IMAGE" ? fps * 5 : Math.max(1, Math.floor((a.durationSec ?? 5) * fps));
    const linkId = a.kind === "VIDEO" && a.hasAudio ? `l_${Math.random().toString(36).slice(2, 9)}` : undefined;
    apply(`Add ${a.name}`, (t) => {
      let out = addClip(t, track.id, createClip({ kind: isAudio ? "audio" : a.kind === "IMAGE" ? "image" : "video", name: a.name, assetId: a.id, start, duration: dur, sourceDuration: a.kind === "IMAGE" ? Infinity : a.durationSec ?? 5, linkId }));
      if (linkId) {
        const audioTrack = out.tracks.find((x) => x.kind === "audio" && !x.locked);
        if (audioTrack) out = addClip(out, audioTrack.id, createClip({ kind: "audio", name: a.name, assetId: a.id, start, duration: dur, sourceDuration: a.durationSec ?? 5, linkId }));
      }
      return out;
    });
  };

  const sel = selected ? (() => { try { return findClip(view, selected); } catch { return null; } })() : null;

  return (
    <div className="flex h-full min-h-0 flex-col bg-bg">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b border-border bg-surface px-2">
        <IconButton label="Undo" onClick={() => history.undo()} disabled={!history.canUndo}><Undo2 size={16} /></IconButton>
        <IconButton label="Redo" onClick={() => history.redo()} disabled={!history.canRedo}><Redo2 size={16} /></IconButton>
        <div className="mx-1 h-5 w-px bg-border" />
        <IconButton label="Split at playhead (⌘K)" onClick={() => apply("Split", (t) => splitAll(t, frame))}><Scissors size={16} /></IconButton>
        <IconButton label="Delete clip" disabled={!selected} onClick={() => { if (selected) { apply("Delete clip", (t) => removeClip(t, selected)); setSelected(null); } }}><Trash2 size={16} /></IconButton>
        <IconButton label="Snapping (S)" active={snap} onClick={() => setSnap((s) => !s)}><Magnet size={16} /></IconButton>
        <IconButton label="Graph editor" active={graphOpen} onClick={() => { setGraphOpen((g) => !g); setCaptionsOpen(false); }}><ChartSpline size={16} /></IconButton>
        <IconButton label="Captions" active={captionsOpen} onClick={() => { setCaptionsOpen((c) => !c); setGraphOpen(false); }}><Captions size={16} /></IconButton>
        <IconButton label="Add title" onClick={() => {
          const v = view.tracks.filter((t) => t.kind === "video").at(-1)!;
          apply("Add title", (t) => addClip(t, v.id, createClip({ kind: "title", name: "Title", start: frame, duration: fps * 3, title: { text: "Title", fontFamily: "Inter", fontSize: 96, color: "#FFFFFF", x: 0.5, y: 0.5 } })));
        }}><Type size={16} /></IconButton>
        <Button size="sm" variant="ghost" icon={<Plus size={14} />} onClick={() => apply("Add track", (t) => addTrack(t, "video"))}>Track</Button>
        <div className="flex-1" />
        <span className="font-mono text-body-sm tabular-nums text-text" aria-live="off">{formatTimecode(frame / fps, fps)}</span>
        <Badge tone="neutral" className="font-mono">{view.width}×{view.height} · {fps} fps</Badge>
        {toolbarExtra}
      </div>

      <div className="flex min-h-0 flex-1">
        <aside className="w-56 shrink-0 overflow-y-auto border-r border-border bg-surface" aria-label="Media bin">
          <p className="px-3 pt-3 text-label uppercase tracking-[0.06em] text-text-secondary">Media</p>
          {assets.length === 0 && <p className="px-3 py-2 text-body-sm text-text-secondary">Upload video, audio or stills to this project to start cutting.</p>}
          <ul className="p-2">
            {assets.map((a) => (
              <li key={a.id} draggable onDragStart={(e) => e.dataTransfer.setData("application/x-forma-asset", a.id)}
                className="group flex items-center gap-2 rounded-sm p-1.5 hover:bg-surface2">
                <div className="flex h-9 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xs bg-surface2 text-text-muted">
                  {a.thumbnailUrl ? <img src={a.thumbnailUrl} alt="" className="h-full w-full object-cover" /> : a.kind === "AUDIO" ? <Music size={14} /> : <Film size={14} />}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-body-sm text-text">{a.name}</p>
                  <p className="text-caption text-text-muted">{a.kind.toLowerCase()}{a.durationSec ? ` · ${a.durationSec.toFixed(1)}s` : ""}</p>
                </div>
                <IconButton size="xs" label={`Add ${a.name} to timeline`} onClick={() => addAsset(a)} disabled={!a.url}><Plus size={14} /></IconButton>
              </li>
            ))}
          </ul>
        </aside>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 items-center justify-center bg-canvas p-4">
            <PreviewPlayer timeline={view} frame={frame} playing={playing} assets={assets} />
          </div>
          <div className="flex items-center justify-center gap-1 border-t border-border bg-surface py-1.5">
            <IconButton label="Go to start" onClick={() => setFrame(0)}><SkipBack size={16} /></IconButton>
            <IconButton label={playing ? "Pause (Space)" : "Play (Space)"} size="md" onClick={() => setPlaying((p) => !p)}>{playing ? <Pause size={18} /> : <Play size={18} />}</IconButton>
          </div>
          {captionsOpen && (
            <CaptionsPanel timeline={view} frame={frame} selectedCue={selectedCue} onSelectCue={setSelectedCue}
              onSeek={(f) => { setPlaying(false); setFrame(Math.max(0, f)); }} apply={apply}
              onError={(message) => toast({ title: "Can't import captions", description: message, tone: "danger" })} onClose={() => setCaptionsOpen(false)} />
          )}
          {graphOpen && (sel && sel.clip.kind !== "audio" ? (
            <GraphEditor clip={sel.clip} fps={fps} frame={frame} onClose={() => setGraphOpen(false)}
              onSeek={(f) => { setPlaying(false); setFrame(f); }}
              onLive={(patch) => { if (!patch) return setLive(null); try { setLive(applyMotion(history.state, sel.clip.id, patch)); } catch { /* invalid mid-drag (e.g. not enough source): keep last frame */ } }}
              onCommit={(label, patch) => apply(label, (t) => applyMotion(t, sel.clip.id, patch))} />
          ) : (
            <section aria-label="Graph editor" className="border-t border-border bg-surface p-3 text-body-sm text-text-secondary">Select a video, image or title clip to edit its motion curves.</section>
          ))}
        </div>

        <aside className="w-[280px] shrink-0 overflow-y-auto border-l border-border bg-surface" aria-label="Clip inspector">
          {sel ? <Inspector clip={sel.clip} frame={frame} fps={fps} apply={apply} setLive={setLive} timeline={view} /> : <p className="p-4 text-body-sm text-text-secondary">Select a clip to edit its properties.</p>}
        </aside>
      </div>

      <TimelineView timeline={view} frame={frame} zoom={zoom} duration={duration} selected={selected} snap={snap}
        selectedCue={selectedCue} onSelectCue={(id) => { setSelectedCue(id); if (id) { setCaptionsOpen(true); setGraphOpen(false); } }}
        onSeek={(f) => { setPlaying(false); setFrame(Math.max(0, f)); }}
        onSelect={setSelected}
        onLive={setLive}
        onCommit={(label, fn) => apply(label, fn)}
        onDropAsset={(assetId, f, trackId) => { const a = assets.find((x) => x.id === assetId); if (a) addAsset(a, f, trackId); }}
        onZoom={setZoom} />
    </div>
  );
}

function Inspector({ clip, frame, fps, apply, setLive, timeline }: {
  clip: Clip; frame: number; fps: number; timeline: Timeline;
  apply: (label: string, fn: (t: Timeline) => Timeline, key?: string) => void;
  setLive: (t: Timeline | null) => void;
}) {
  const upd = (label: string, patch: Parameters<typeof updateClip>[2], key?: string) => apply(label, (t) => updateClip(t, clip.id, patch), key);
  const local = Math.max(0, Math.min(clip.duration - 1, frame - clip.start));
  const prop = (k: keyof Clip["transform"], label: string, min: number, max: number, step: number, def: number) => {
    const p = clip.transform[k];
    const value = p.keyframes.length ? p.keyframes.find((kf) => kf.frame === local)?.value ?? p.value : p.value;
    const set = (v: number) => {
      const next = p.keyframes.length ? setKeyframe(p, local, v) : { ...p, value: v };
      return updateClip(timeline, clip.id, { transform: { ...clip.transform, [k]: next } });
    };
    return (
      <div className="flex items-end gap-1">
        <div className="flex-1">
          <Slider label={label} min={min} max={max} step={step} defaultValue={def} value={value}
            onChange={(v) => { try { setLive(set(v)); } catch { /* ignore */ } }}
            onCommit={(v) => apply(label, () => set(v), `${clip.id}.${k}`)} />
        </div>
        <IconButton size="xs" label={`Keyframe ${label} at playhead`} active={p.keyframes.some((kf) => kf.frame === local)}
          onClick={() => apply(`Keyframe ${label}`, (t) => updateClip(t, clip.id, { transform: { ...clip.transform, [k]: setKeyframe(p, local, value) } }))}>
          <Diamond size={12} />
        </IconButton>
      </div>
    );
  };
  return (
    <div>
      <div className="border-b border-border p-3">
        <p className="text-caption uppercase tracking-[0.06em] text-text-muted">{clip.kind}</p>
        <p className="truncate text-h4 text-text">{clip.name}</p>
        <p className="font-mono text-caption text-text-secondary">{formatTimecode(clip.start / fps, fps)} · {(clip.duration / fps).toFixed(2)}s</p>
      </div>
      {clip.kind === "title" && clip.title && (
        <PanelSection title="Text">
          <Input aria-label="Title text" defaultValue={clip.title.text} onBlur={(e) => upd("Edit title", { title: { ...clip.title!, text: e.target.value } })} />
          <Slider label="Size" min={12} max={300} defaultValue={96} value={clip.title.fontSize} onChange={() => undefined} onCommit={(v) => upd("Title size", { title: { ...clip.title!, fontSize: v } })} />
          <label className="mt-2 flex items-center justify-between text-panel text-text-secondary">Colour
            <input type="color" value={clip.title.color} onChange={(e) => upd("Title colour", { title: { ...clip.title!, color: e.target.value.toUpperCase() } })} className="h-6 w-10" />
          </label>
        </PanelSection>
      )}
      {(clip.kind === "video" || clip.kind === "audio") && (
        <PanelSection title="Speed">
          {clip.speedRamp ? (
            <div className="mb-2 rounded-md bg-accent-soft p-2 text-caption text-text">
              Speed ramp active — edit it in the graph editor (Speed). Audio is muted while ramped.
              <Button size="xs" variant="ghost" className="mt-1" onClick={() => apply("Remove speed ramp", (t) => setSpeedRamp(t, clip.id, null))}>Remove ramp</Button>
            </div>
          ) : null}
          <Select aria-label="Speed" disabled={!!clip.speedRamp} value={String(clip.speed)} onChange={(e) => apply("Speed", (t) => setSpeed(t, clip.id, Number(e.target.value), { ripple: true }))}>
            {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4].map((s) => <option key={s} value={s}>{s * 100}%</option>)}
          </Select>
          <div className="mt-2 flex items-center justify-between text-panel text-text-secondary">Reverse
            <Switch label="Reverse" checked={clip.reverse} onChange={(v) => upd("Reverse", { reverse: v })} />
          </div>
        </PanelSection>
      )}
      {clip.kind !== "audio" && (
        <PanelSection title="Transform">
          {prop("opacity", "Opacity", 0, 1, 0.01, 1)}
          {prop("scale", "Scale", 0.1, 3, 0.01, 1)}
          {prop("x", "Position X", -1920, 1920, 1, 0)}
          {prop("y", "Position Y", -1080, 1080, 1, 0)}
          {prop("rotation", "Rotation", -180, 180, 0.5, 0)}
        </PanelSection>
      )}
      {clip.kind === "video" && (
        <PanelSection title="Stabilise">
          <div className="flex items-center justify-between text-panel text-text-secondary">Stabilise on export
            <Switch label="Stabilise on export" checked={!!clip.stabilize} onChange={(v) => upd(v ? "Stabilise" : "Remove stabilisation", { stabilize: v ? { smoothing: 20 } : null })} />
          </div>
          {clip.stabilize && (
            <>
              <Slider label="Smoothness" min={2} max={60} step={1} value={clip.stabilize.smoothing} format={(v) => `${v} frames`}
                onChange={() => undefined} onCommit={(v) => upd("Stabilisation smoothness", { stabilize: { smoothing: v } }, `${clip.id}.stab`)} />
              <p className="mt-1 text-caption text-text-muted">Analysed and applied when you export (two passes). The preview shows the original motion.</p>
            </>
          )}
        </PanelSection>
      )}
      {(clip.kind === "video" || clip.kind === "image") && (() => {
        const g = clip.grade ?? NEUTRAL_GRADE;
        const liveGrade = (next: ColorGrade) => { try { setLive(updateClip(timeline, clip.id, { grade: next })); } catch { /* locked */ } };
        const wheel = (key: "lift" | "gamma" | "gain" | "offset", label: string, range: number) => (
          <ColorWheel label={label} range={range} value={g[key]} onChange={(w) => liveGrade({ ...g, [key]: w })}
            onCommit={(w) => apply(`Grade ${label}`, (t) => updateClip(t, clip.id, { grade: { ...g, [key]: w } }), `${clip.id}.grade.${key}`)} />
        );
        return (
          <PanelSection title="Colour" defaultOpen={!!clip.grade}>
            <div className="grid grid-cols-2 gap-x-1 gap-y-3">{wheel("lift", "Lift", 0.25)}{wheel("gamma", "Gamma", 0.25)}{wheel("gain", "Gain", 0.5)}{wheel("offset", "Offset", 0.25)}</div>
            <Slider label="Saturation" min={0} max={2} step={0.01} defaultValue={1} value={g.saturation} format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => liveGrade({ ...g, saturation: v })} onCommit={(v) => apply("Grade saturation", (t) => updateClip(t, clip.id, { grade: { ...g, saturation: v } }), `${clip.id}.grade.sat`)} />
            <Slider label="Contrast" min={-1} max={1} step={0.01} value={g.contrast} format={(v) => `${v >= 0 ? "+" : ""}${Math.round(v * 100)}`}
              onChange={(v) => liveGrade({ ...g, contrast: v })} onCommit={(v) => apply("Grade contrast", (t) => updateClip(t, clip.id, { grade: { ...g, contrast: v } }), `${clip.id}.grade.contrast`)} />
            {clip.grade && <Button size="xs" variant="ghost" className="mt-1" onClick={() => apply("Remove grade", (t) => updateClip(t, clip.id, { grade: null }))}>Remove grade</Button>}
          </PanelSection>
        );
      })()}
      <PanelSection title="Fades & transitions">
        <Slider label="Fade in (frames)" min={0} max={Math.min(clip.duration, fps * 5)} value={clip.fadeIn} onChange={() => undefined} onCommit={(v) => upd("Fade in", { fadeIn: v })} />
        <Slider label="Fade out (frames)" min={0} max={Math.min(clip.duration, fps * 5)} value={clip.fadeOut} onChange={() => undefined} onCommit={(v) => upd("Fade out", { fadeOut: v })} />
        {clip.kind !== "audio" && <Slider label="Cross-dissolve in (frames)" min={0} max={fps * 3} value={clip.crossfadeIn} onChange={() => undefined} onCommit={(v) => upd("Cross-dissolve", { crossfadeIn: v })} />}
      </PanelSection>
      {(clip.kind === "audio" || clip.kind === "video") && (
        <PanelSection title="Audio">
          <Slider label="Gain (dB)" min={-30} max={12} step={0.5} value={clip.gainDb} onChange={() => undefined} onCommit={(v) => upd("Gain", { gainDb: v })} />
          <div className="mt-2 flex items-center justify-between text-panel text-text-secondary">Mute
            <Switch label="Mute clip" checked={clip.muted} onChange={(v) => upd("Mute", { muted: v })} />
          </div>
        </PanelSection>
      )}
    </div>
  );
}

function TimelineView({ timeline, frame, zoom, duration, selected, snap, selectedCue, onSelectCue, onSeek, onSelect, onLive, onCommit, onDropAsset, onZoom }: {
  timeline: Timeline; frame: number; zoom: number; duration: number; selected: string | null; snap: boolean;
  selectedCue: string | null; onSelectCue: (id: string | null) => void;
  onSeek: (f: number) => void; onSelect: (id: string | null) => void; onLive: (t: Timeline | null) => void;
  onCommit: (label: string, fn: (t: Timeline) => Timeline) => void;
  onDropAsset: (assetId: string, frame: number, trackId: string) => void;
  onZoom: (z: number) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const drag = useRef<{ clipId: string; mode: "move" | "head" | "tail"; startX: number; origin: Timeline; clip: Clip; ripple: boolean } | null>(null);
  const cueDrag = useRef<{ id: string; startX: number; origin: Timeline; start: number; end: number; moved: boolean } | null>(null);
  const fps = timeline.fps;
  const width = duration * zoom + 400;
  const xToFrame = (clientX: number) => {
    const r = scroller.current!.getBoundingClientRect();
    return Math.max(0, Math.round((clientX - r.left - HEADER_W + scroller.current!.scrollLeft) / zoom));
  };
  const tickEvery = [1, 2, 5, 10, 30, 60, 300].find((s) => s * fps * zoom >= 80) ?? 600;

  const computeDrag = (e: PointerEvent): Timeline | null => {
    const d = drag.current;
    if (!d) return null;
    const delta = Math.round((e.clientX - d.startX) / zoom);
    const thr = snap ? Math.ceil(8 / zoom) : 0;
    try {
      if (d.mode === "move") {
        let start = Math.max(0, d.clip.start + delta);
        if (snap) {
          const a = snapFrame(d.origin, start, thr, { excludeClipIds: [d.clipId], playhead: frame });
          const b = snapFrame(d.origin, start + d.clip.duration, thr, { excludeClipIds: [d.clipId], playhead: frame });
          start = a.snapped ? a.frame : b.snapped ? b.frame - d.clip.duration : start;
        }
        return moveClip(d.origin, d.clipId, { start });
      }
      if (d.mode === "head") {
        const f = snap ? snapFrame(d.origin, d.clip.start + delta, thr, { excludeClipIds: [d.clipId], playhead: frame }).frame : d.clip.start + delta;
        return trimStart(d.origin, d.clipId, f);
      }
      const f = snap ? snapFrame(d.origin, clipEnd(d.clip) + delta, thr, { excludeClipIds: [d.clipId], playhead: frame }).frame : clipEnd(d.clip) + delta;
      return d.ripple ? rippleTrimEnd(d.origin, d.clipId, f) : trimEnd(d.origin, d.clipId, f);
    } catch {
      return null; // invalid intermediate position: keep last valid preview
    }
  };

  return (
    <div className="h-[260px] shrink-0 border-t border-border bg-surface" onWheel={(e) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); onZoom(Math.max(0.25, Math.min(40, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))); } }}>
      <div ref={scroller} className="relative h-full overflow-auto" role="region" aria-label="Timeline">
        <div style={{ width: width + HEADER_W }} className="relative">
          {/* ruler */}
          <div className="sticky top-0 z-sticky flex h-7 border-b border-border bg-surface">
            <div className="sticky left-0 z-panel shrink-0 border-r border-border bg-surface" style={{ width: HEADER_W }} />
            <div className="relative flex-1 cursor-text" onPointerDown={(e) => onSeek(xToFrame(e.clientX))}>
              {Array.from({ length: Math.ceil(duration / (tickEvery * fps)) + 2 }, (_, i) => (
                <div key={i} className="absolute top-0 h-full border-l border-border pl-1 font-mono text-[10px] text-text-muted" style={{ left: i * tickEvery * fps * zoom }}>
                  {formatTimecode(i * tickEvery, fps).slice(3, 8)}
                </div>
              ))}
              {timeline.markers.map((m) => (
                <div key={m.id} title={m.label || "Marker"} className="absolute top-0 h-0 w-0 -translate-x-1/2 border-x-[5px] border-t-[8px] border-x-transparent border-t-accent" style={{ left: m.frame * zoom }} />
              ))}
            </div>
          </div>
          {/* tracks */}
          {timeline.tracks.map((t) => (
            <div key={t.id} className="flex border-b border-border" style={{ height: TRACK_H }}>
              <div className="sticky left-0 z-panel flex shrink-0 items-center gap-0.5 border-r border-border bg-surface px-2" style={{ width: HEADER_W }}>
                <span className="w-7 font-mono text-caption font-semibold text-text-secondary">{t.name}</span>
                <IconButton size="xs" label={t.locked ? `Unlock ${t.name}` : `Lock ${t.name}`} active={t.locked} onClick={() => onCommit(t.locked ? "Unlock track" : "Lock track", (x) => updateTrack(x, t.id, { locked: !t.locked }))}>{t.locked ? <Lock size={12} /> : <Unlock size={12} />}</IconButton>
                <IconButton size="xs" label={t.kind === "video" ? (t.disabled ? `Show ${t.name}` : `Hide ${t.name}`) : (t.disabled ? `Unmute ${t.name}` : `Mute ${t.name}`)} active={t.disabled}
                  onClick={() => onCommit("Toggle track", (x) => updateTrack(x, t.id, { disabled: !t.disabled }))}>
                  {t.kind === "video" ? (t.disabled ? <EyeOff size={12} /> : <Eye size={12} />) : t.disabled ? <VolumeX size={12} /> : <Volume2 size={12} />}
                </IconButton>
              </div>
              <div className={cn("relative flex-1", t.locked && "bg-[repeating-linear-gradient(45deg,transparent,transparent_6px,rgba(0,0,0,0.03)_6px,rgba(0,0,0,0.03)_12px)]")}
                onPointerDown={(e) => { if (e.target === e.currentTarget) { onSelect(null); onSeek(xToFrame(e.clientX)); } }}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { const id = e.dataTransfer.getData("application/x-forma-asset"); if (id) onDropAsset(id, xToFrame(e.clientX), t.id); }}>
                {t.clips.map((c) => {
                  const begin = (mode: "move" | "head" | "tail") => (e: PointerEvent<HTMLDivElement>) => {
                    if (t.locked) return;
                    e.stopPropagation();
                    e.currentTarget.setPointerCapture(e.pointerId);
                    onSelect(c.id);
                    drag.current = { clipId: c.id, mode, startX: e.clientX, origin: timeline, clip: c, ripple: e.altKey };
                  };
                  const tone = c.kind === "audio" ? "bg-[#DDF3EE] border-[#20BFA5] text-brand" : c.kind === "title" ? "bg-[#E3EEF8] border-[#1B62A0] text-info" : c.kind === "color" ? "bg-surface2 border-border-strong text-text-secondary" : "bg-[#CFE7E3] border-[#087F75] text-brand";
                  return (
                    <div key={c.id} role="button" tabIndex={0} aria-label={`${c.name}, ${(c.duration / fps).toFixed(1)} seconds`} aria-pressed={selected === c.id}
                      className={cn("absolute top-1 bottom-1 overflow-hidden rounded-sm border text-caption select-none", tone, selected === c.id && "ring-2 ring-accent ring-offset-1")}
                      style={{ left: c.start * zoom, width: Math.max(4, c.duration * zoom) }}
                      onPointerDown={begin("move")}
                      onPointerMove={(e) => { const next = computeDrag(e); if (next) onLive(next); }}
                      onPointerUp={(e) => { const next = computeDrag(e); const d = drag.current; drag.current = null; onLive(null); if (next && d && next !== d.origin) onCommit(d.mode === "move" ? "Move clip" : "Trim clip", () => next); }}
                      onKeyDown={(e) => e.key === "Enter" && onSelect(c.id)}>
                      <div className="absolute inset-y-0 left-0 w-1.5 cursor-ew-resize hover:bg-black/15" onPointerDown={begin("head")} />
                      <div className="absolute inset-y-0 right-0 w-1.5 cursor-ew-resize hover:bg-black/15" onPointerDown={begin("tail")} />
                      <p className="truncate px-2 pt-1 font-medium">{c.speed !== 1 ? `${c.name} · ${c.speed * 100}%` : c.name}</p>
                      {c.crossfadeIn > 0 && <div className="absolute inset-y-0 left-0 bg-gradient-to-r from-black/20 to-transparent" style={{ width: c.crossfadeIn * zoom }} />}
                    </div>
                  );
                })}
              </div>
            </div>
          ))}
          {/* captions lane */}
          {!!timeline.captions?.cues.length && (
            <div className="flex border-b border-border" style={{ height: 30 }}>
              <div className="sticky left-0 z-panel flex shrink-0 items-center border-r border-border bg-surface px-2" style={{ width: HEADER_W }}>
                <span className="font-mono text-caption font-semibold text-text-secondary">CC</span>
              </div>
              <div className="relative flex-1" aria-label="Caption lane">
                {timeline.captions.cues.map((cue, i) => (
                  <div key={cue.id} role="button" tabIndex={0} aria-label={`Caption ${i + 1}: ${cue.text || "empty"}`} aria-pressed={selectedCue === cue.id}
                    className={cn("absolute top-1 bottom-1 cursor-grab overflow-hidden rounded-sm border border-[#B7791F] bg-[#FDF3E1] px-1 text-[10px] leading-[20px] text-[#7A4A0B] select-none", selectedCue === cue.id && "ring-2 ring-accent ring-offset-1")}
                    style={{ left: cue.start * zoom, width: Math.max(4, (cue.end - cue.start) * zoom) }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      e.currentTarget.setPointerCapture(e.pointerId);
                      onSelectCue(cue.id);
                      onSeek(cue.start);
                      cueDrag.current = { id: cue.id, startX: e.clientX, origin: timeline, start: cue.start, end: cue.end, moved: false };
                    }}
                    onPointerMove={(e) => {
                      const d = cueDrag.current;
                      if (!d || d.id !== cue.id) return;
                      const delta = Math.round((e.clientX - d.startX) / zoom);
                      if (!delta && !d.moved) return;
                      d.moved = true;
                      const start = Math.max(0, d.start + delta);
                      onLive(updateCue(d.origin, d.id, { start, end: start + (d.end - d.start) }));
                    }}
                    onPointerUp={(e) => {
                      const d = cueDrag.current;
                      cueDrag.current = null;
                      onLive(null);
                      if (!d?.moved) return;
                      const start = Math.max(0, d.start + Math.round((e.clientX - d.startX) / zoom));
                      onCommit("Move caption", (t) => updateCue(t, d.id, { start, end: start + (d.end - d.start) }));
                    }}
                    onKeyDown={(e) => { if (e.key === "Enter") { onSelectCue(cue.id); onSeek(cue.start); } }}>
                    {cue.text.split("\n")[0]}
                  </div>
                ))}
              </div>
            </div>
          )}
          {/* playhead */}
          <div className="pointer-events-none absolute bottom-0 top-0 z-sticky w-px bg-danger" style={{ left: HEADER_W + frame * zoom }}>
            <div className="-ml-[5px] h-0 w-0 border-x-[5px] border-t-[7px] border-x-transparent border-t-danger" />
          </div>
        </div>
      </div>
    </div>
  );
}
