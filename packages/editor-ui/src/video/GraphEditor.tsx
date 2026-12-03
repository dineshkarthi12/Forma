import { Button, IconButton, Select, Tabs, cn } from "@forma/ui";
import {
  curveRange, dragHandle, evaluateProperty, keyframeIndexAt, moveKeyframe, removeKeyframe, segmentHandles, setKeyframe, setSegmentEasing,
  type AnimatableProperty, type Clip, type Easing, type Transform,
} from "@forma/video-engine";
import { Diamond, Trash2, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

type PropKey = keyof Transform | "speed";
const PROPS: Array<{ id: PropKey; label: string; step: number; digits: number }> = [
  { id: "speed", label: "Speed", step: 0.05, digits: 2 },
  { id: "opacity", label: "Opacity", step: 0.01, digits: 2 },
  { id: "scale", label: "Scale", step: 0.01, digits: 2 },
  { id: "x", label: "Position X", step: 1, digits: 0 },
  { id: "y", label: "Position Y", step: 1, digits: 0 },
  { id: "rotation", label: "Rotation", step: 0.5, digits: 1 },
];
const EASINGS: Array<{ id: Easing["type"]; label: string }> = [
  { id: "linear", label: "Linear" }, { id: "easeIn", label: "Ease in" }, { id: "easeOut", label: "Ease out" },
  { id: "easeInOut", label: "Ease in-out" }, { id: "hold", label: "Hold" }, { id: "bezier", label: "Custom curve" },
];
const H = 200;
const M = { l: 48, r: 14, t: 12, b: 22 };

export type MotionPatch = { transform: Transform } | { speedRamp: AnimatableProperty | null };

export interface GraphEditorProps {
  clip: Clip;
  fps: number;
  /** Timeline playhead frame. */
  frame: number;
  /** Live change while dragging (null clears): a transform, or a speed ramp (null ramp = none). */
  onLive: (patch: MotionPatch | null) => void;
  onCommit: (label: string, patch: MotionPatch) => void;
  onSeek: (timelineFrame: number) => void;
  onClose?: () => void;
}

type Drag =
  | { kind: "key"; index: number; origin: AnimatableProperty; range: { min: number; max: number } }
  | { kind: "handle"; index: number; handle: 1 | 2; origin: AnimatableProperty; range: { min: number; max: number } };

/**
 * Motion graph editor: value-over-time curves for a clip's transform. Keyframes
 * and bezier handles drag directly (or move with the arrow keys); the curve is
 * the same `evaluateProperty` the preview and the FFmpeg render use.
 */
export function GraphEditor({ clip, fps, frame, onLive, onCommit, onSeek, onClose }: GraphEditorProps) {
  // Speed (time remapping) is offered for forward-playing video clips.
  const canRamp = clip.kind === "video" && !clip.reverse;
  const props = PROPS.filter((p) => p.id !== "speed" || canRamp);
  const propOf = (k: PropKey): AnimatableProperty => (k === "speed" ? clip.speedRamp ?? { value: clip.speed, keyframes: [] } : clip.transform[k]);
  const [key, setKey] = useState<PropKey>(() => props.find((p) => p.id !== "speed" && clip.transform[p.id as keyof Transform].keyframes.length)?.id ?? (clip.speedRamp ? "speed" : "opacity"));
  const [sel, setSel] = useState<number | null>(null);
  const [width, setWidth] = useState(640);
  const [draft, setDraft] = useState<AnimatableProperty | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const drag = useRef<Drag | null>(null);
  const meta = props.find((p) => p.id === key) ?? props.find((p) => p.id === "opacity")!;
  const prop = draft ?? propOf(meta.id);
  const toPatch = (next: AnimatableProperty): MotionPatch =>
    meta.id === "speed" ? { speedRamp: next.keyframes.length ? next : null } : { transform: { ...clip.transform, [meta.id]: next } };
  const keys = useMemo(() => [...prop.keyframes].sort((a, b) => a.frame - b.frame), [prop]);
  const dur = Math.max(2, clip.duration);
  const local = Math.max(0, Math.min(dur - 1, frame - clip.start));

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(240, Math.floor(e!.contentRect.width))));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => { setSel(null); setDraft(null); }, [clip.id, key]);
  useEffect(() => { if (sel !== null && sel >= keys.length) setSel(keys.length ? keys.length - 1 : null); }, [keys.length, sel]);

  const range = drag.current?.range ?? curveRange(prop, dur);
  const plotW = width - M.l - M.r, plotH = H - M.t - M.b;
  const toX = (f: number) => M.l + (f / (dur - 1)) * plotW;
  const toY = (v: number) => M.t + ((range.max - v) / (range.max - range.min)) * plotH;
  const fromPoint = (clientX: number, clientY: number) => {
    const r = svg.current!.getBoundingClientRect();
    return { f: ((clientX - r.left - M.l) / plotW) * (dur - 1), v: range.max - ((clientY - r.top - M.t) / plotH) * (range.max - range.min) };
  };
  const fmt = (v: number) => v.toFixed(meta.digits);

  const path = useMemo(() => {
    const n = Math.min(dur, 600);
    let d = "";
    for (let i = 0; i < n; i++) {
      const f = (i / (n - 1)) * (dur - 1);
      d += `${i ? "L" : "M"}${toX(f).toFixed(1)} ${toY(evaluateProperty(prop, f)).toFixed(1)}`;
    }
    return d;
  }, [prop, dur, width, range.min, range.max]); // eslint-disable-line react-hooks/exhaustive-deps

  const commit = (label: string, next: AnimatableProperty) => {
    setDraft(null);
    onLive(null);
    onCommit(label, toPatch(next));
  };
  const live = (next: AnimatableProperty) => {
    setDraft(next);
    onLive(toPatch(next));
  };

  const onPointerMove = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const { f, v } = fromPoint(e.clientX, e.clientY);
    live(d.kind === "key" ? moveKeyframe(d.origin, d.index, f, v, dur) : dragHandle(d.origin, d.index, d.handle, f, v));
  };
  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d && draft) commit(d.kind === "key" ? `Move ${meta.label} keyframe` : `${meta.label} curve`, draft);
  };
  const startDrag = (e: PointerEvent, d: Drag) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = d;
  };

  const nudgeKey = (e: KeyboardEvent, i: number) => {
    const k = keys[i]!;
    const big = e.shiftKey ? 10 : 1;
    let next: AnimatableProperty | null = null;
    if (e.key === "ArrowUp" || e.key === "ArrowDown") next = moveKeyframe(prop, i, k.frame, +(k.value + (e.key === "ArrowUp" ? 1 : -1) * meta.step * big).toFixed(6), dur);
    else if (e.key === "ArrowLeft" || e.key === "ArrowRight") next = moveKeyframe(prop, i, k.frame + (e.key === "ArrowRight" ? big : -big), k.value, dur);
    else if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); return remove(i); }
    if (!next) return;
    e.preventDefault();
    commit(`Move ${meta.label} keyframe`, next);
  };
  const nudgeHandle = (e: KeyboardEvent, i: number, handle: 1 | 2) => {
    const seg = segmentHandles(prop, i);
    if (!seg) return;
    const df = seg.b.frame - seg.a.frame, dv = seg.b.value - seg.a.value || 1;
    const [hx, hy] = handle === 1 ? seg.h1 : seg.h2;
    const s = (e.shiftKey ? 0.2 : 0.05);
    const map: Record<string, [number, number]> = { ArrowLeft: [-s * df, 0], ArrowRight: [s * df, 0], ArrowUp: [0, s * dv], ArrowDown: [0, -s * dv] };
    const m = map[e.key];
    if (!m) return;
    e.preventDefault();
    commit(`${meta.label} curve`, dragHandle(prop, i, handle, hx + m[0], hy + m[1]));
  };
  const remove = (i: number) => {
    const k = keys[i];
    if (!k) return;
    const next = removeKeyframe(prop, k.frame);
    commit(`Delete ${meta.label} keyframe`, next.keyframes.length ? next : { value: k.value, keyframes: [] });
    setSel(null);
  };
  const addAtPlayhead = () => {
    const next = setKeyframe(prop, local, evaluateProperty(prop, local), keys.find((k) => k.frame <= local)?.easing ?? { type: "linear" });
    commit(`Keyframe ${meta.label}`, next);
    setSel(keyframeIndexAt(next, local));
  };

  const selKey = sel !== null ? keys[sel] : undefined;
  const handles = sel !== null ? segmentHandles(prop, sel) : null;
  const ticks = useMemo(() => {
    const every = [1, 2, 5, 10, 25, 50, 100, 250, 500].find((s) => (s / (dur - 1)) * plotW >= 56) ?? 1000;
    const out: number[] = [];
    for (let f = 0; f < dur; f += every) out.push(f);
    return out;
  }, [dur, plotW]);

  return (
    <section className="flex flex-col border-t border-border bg-surface" aria-label="Graph editor">
      <div className="flex flex-wrap items-center gap-2 px-2 py-1.5">
        <Tabs label="Animated property" size="sm" value={key} onChange={setKey}
          items={props.map((p) => ({ id: p.id, label: propOf(p.id).keyframes.length ? `${p.label} •` : p.label }))} />
        <div className="flex-1" />
        {selKey && (
          <span className="font-mono text-caption tabular-nums text-text-secondary" aria-live="polite">
            Frame {selKey.frame} · {fmt(selKey.value)}
          </span>
        )}
        <Select aria-label="Segment easing" className="w-36" disabled={sel === null || sel >= keys.length - 1}
          value={selKey?.easing.type ?? "linear"}
          onChange={(e) => {
            if (sel === null) return;
            const type = e.target.value as Easing["type"];
            commit(`${meta.label} easing`, setSegmentEasing(prop, sel, type === "bezier" ? { type, bezier: selKey?.easing.bezier ?? [0.25, 0.1, 0.25, 1] } : { type }));
          }}>
          {EASINGS.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}
        </Select>
        <Button size="xs" icon={<Diamond size={12} />} onClick={addAtPlayhead}>Keyframe at playhead</Button>
        <IconButton size="xs" label="Delete keyframe" disabled={sel === null} onClick={() => sel !== null && remove(sel)}><Trash2 size={13} /></IconButton>
        {onClose && <IconButton size="xs" label="Close graph editor" onClick={onClose}><X size={13} /></IconButton>}
      </div>
      <div ref={box} className="px-2 pb-2">
        <svg ref={svg} width={width} height={H} className="block touch-none select-none rounded-md border border-border bg-surface2"
          role="group" aria-label={`${meta.label} curve over ${clip.name}`}
          onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp}
          onPointerDown={(e) => { if (e.target === svg.current || (e.target as Element).getAttribute("data-bg")) { setSel(null); onSeek(clip.start + Math.round(Math.max(0, Math.min(dur - 1, fromPoint(e.clientX, e.clientY).f)))); } }}
          onDoubleClick={(e) => {
            const f = Math.round(Math.max(0, Math.min(dur - 1, fromPoint(e.clientX, e.clientY).f)));
            const next = setKeyframe(prop, f, evaluateProperty(prop, f), { type: "linear" });
            commit(`Keyframe ${meta.label}`, next);
            setSel(keyframeIndexAt(next, f));
          }}>
          <rect data-bg="1" x={M.l} y={M.t} width={plotW} height={plotH} fill="transparent" />
          <g className="pointer-events-none">
          {[0, 0.25, 0.5, 0.75, 1].map((q) => {
            const v = range.max - q * (range.max - range.min);
            return (
              <g key={q}>
                <line x1={M.l} x2={M.l + plotW} y1={toY(v)} y2={toY(v)} className="stroke-border" strokeWidth={1} />
                <text x={M.l - 6} y={toY(v) + 3} textAnchor="end" className="fill-text-muted font-mono text-[10px]">{fmt(v)}</text>
              </g>
            );
          })}
          {ticks.map((f) => (
            <text key={f} x={toX(f)} y={H - 6} textAnchor="middle" className="fill-text-muted font-mono text-[10px]">{f}</text>
          ))}
          <line x1={toX(local)} x2={toX(local)} y1={M.t} y2={M.t + plotH} className="stroke-brand2" strokeWidth={1.5} aria-hidden />
          <path d={path} fill="none" className="stroke-brand" strokeWidth={2} />
          </g>
          {handles && (
            <g>
              <line x1={toX(handles.a.frame)} y1={toY(handles.a.value)} x2={toX(handles.h1[0])} y2={toY(handles.h1[1])} className="stroke-text-muted" strokeWidth={1} />
              <line x1={toX(handles.b.frame)} y1={toY(handles.b.value)} x2={toX(handles.h2[0])} y2={toY(handles.h2[1])} className="stroke-text-muted" strokeWidth={1} />
              {([1, 2] as const).map((h) => {
                const [hx, hy] = h === 1 ? handles.h1 : handles.h2;
                return (
                  <rect key={h} x={toX(hx) - 5} y={toY(hy) - 5} width={10} height={10} rx={2} tabIndex={0} role="slider"
                    aria-label={h === 1 ? "Ease-out handle" : "Ease-in handle"} aria-valuenow={Math.round(hy * 1000) / 1000}
                    aria-valuetext={`time ${Math.round(((hx - handles.a.frame) / (handles.b.frame - handles.a.frame)) * 100)}%, value ${fmt(hy)}`}
                    className="cursor-grab fill-surface stroke-text-secondary outline-none focus-visible:stroke-brand" strokeWidth={1.5}
                    onPointerDown={(e) => startDrag(e, { kind: "handle", index: sel!, handle: h, origin: prop, range })}
                    onKeyDown={(e) => nudgeHandle(e, sel!, h)} />
                );
              })}
            </g>
          )}
          {keys.map((k, i) => (
            <g key={i} tabIndex={0} role="slider" aria-label={`${meta.label} keyframe at frame ${k.frame}`}
              aria-valuenow={k.value} aria-valuetext={`frame ${k.frame}, value ${fmt(k.value)}`}
              className="cursor-grab outline-none [&:focus-visible>rect]:stroke-brand2"
              onPointerDown={(e) => { setSel(i); startDrag(e, { kind: "key", index: i, origin: prop, range }); }}
              onFocus={() => setSel(i)} onKeyDown={(e) => nudgeKey(e, i)}>
              <rect x={toX(k.frame) - 6} y={toY(k.value) - 6} width={12} height={12} transform={`rotate(45 ${toX(k.frame)} ${toY(k.value)})`}
                className={cn(sel === i ? "fill-brand" : "fill-surface", "stroke-brand")} strokeWidth={2} />
            </g>
          ))}
          {keys.length === 0 && (
            <text x={M.l + plotW / 2} y={M.t + plotH / 2} textAnchor="middle" className="fill-text-secondary text-[12px]">
              No keyframes — double-click the graph or use “Keyframe at playhead”.
            </text>
          )}
        </svg>
        <p className="mt-1 text-caption text-text-muted">{fps} fps · frames are relative to the clip start · drag keys and handles, or use arrow keys (Shift for larger steps)</p>
      </div>
    </section>
  );
}
