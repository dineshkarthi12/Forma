import {
  createShapeOverlay, createTextOverlay, MAX_OVERLAYS, OVERLAY_FONT_LABELS, OVERLAY_FONTS, overlayBounds,
  type OverlayFont, type OverlayItem, type ShapeOverlay, type TextOverlay,
} from "@forma/image-engine";
import { IconButton, PanelSection, Select, Slider, Switch, Tabs, cn } from "@forma/ui";
import { ArrowRight, ChevronDown, ChevronUp, Circle, Eye, EyeOff, Minus, Square, Trash2, Type } from "lucide-react";
import { useRef, type KeyboardEvent, type PointerEvent } from "react";

const LABEL: Record<OverlayItem["type"], string> = { text: "Text", rect: "Rectangle", ellipse: "Ellipse", line: "Line", arrow: "Arrow" };
const pct = (v: number) => `${Math.round(v * 1000) / 10}%`;

/** Side panel: add, list and style text and shape overlays. */
export function OverlayPanel({ items, selectedId, onSelect, onLive, onCommit }: {
  items: OverlayItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onLive: (items: OverlayItem[]) => void;
  onCommit: (label: string, items: OverlayItem[], key?: string) => void;
}) {
  const sel = items.find((i) => i.id === selectedId) ?? null;
  const idx = sel ? items.indexOf(sel) : -1;
  const replace = (it: OverlayItem) => items.map((x) => (x.id === it.id ? it : x));
  const add = (it: OverlayItem) => { onCommit(`Add ${LABEL[it.type].toLowerCase()}`, [...items, it]); onSelect(it.id); };
  const full = items.length >= MAX_OVERLAYS;
  const slider = (label: string, value: number, min: number, max: number, step: number, apply: (v: number) => OverlayItem, format?: (v: number) => string) => (
    <Slider label={label} min={min} max={max} step={step} value={value} format={format}
      onChange={(v) => onLive(replace(apply(v)))} onCommit={(v) => onCommit(label, replace(apply(v)), `${sel!.id}.${label}`)} />
  );
  const colour = (label: string, value: string, apply: (v: string) => OverlayItem) => (
    <label className="flex items-center justify-between text-panel text-text-secondary">{label}
      <input type="color" aria-label={label} value={value} onChange={(e) => onCommit(label, replace(apply(e.target.value.toUpperCase())), `${sel!.id}.${label}`)} className="h-6 w-10" />
    </label>
  );

  return (
    <>
      <PanelSection title="Text & shapes">
        <div className="grid grid-cols-5 gap-1">
          <IconButton label="Add text" disabled={full} onClick={() => add(createTextOverlay())}><Type size={15} /></IconButton>
          <IconButton label="Add rectangle" disabled={full} onClick={() => add(createShapeOverlay("rect"))}><Square size={15} /></IconButton>
          <IconButton label="Add ellipse" disabled={full} onClick={() => add(createShapeOverlay("ellipse"))}><Circle size={15} /></IconButton>
          <IconButton label="Add line" disabled={full} onClick={() => add(createShapeOverlay("line"))}><Minus size={15} /></IconButton>
          <IconButton label="Add arrow" disabled={full} onClick={() => add(createShapeOverlay("arrow"))}><ArrowRight size={15} /></IconButton>
        </div>
        {items.length === 0 ? (
          <p className="mt-3 text-body-sm text-text-secondary">Add text or a shape, then drag it on the photo.</p>
        ) : (
          <ul className="mt-2 space-y-1" aria-label="Overlay items">
            {[...items].reverse().map((it) => (
              <li key={it.id} className={cn("flex items-center gap-1 rounded-md border px-1 py-1", it.id === selectedId ? "border-brand bg-accent-soft" : "border-border")}>
                <IconButton size="xs" label={it.visible ? `Hide ${LABEL[it.type]}` : `Show ${LABEL[it.type]}`} onClick={() => onCommit(it.visible ? "Hide item" : "Show item", replace({ ...it, visible: !it.visible }))}>
                  {it.visible ? <Eye size={13} /> : <EyeOff size={13} />}
                </IconButton>
                <button type="button" aria-pressed={it.id === selectedId} onClick={() => onSelect(it.id === selectedId ? null : it.id)}
                  className="min-w-0 flex-1 truncate rounded-sm px-1 text-left text-body-sm text-text focus-visible:outline-none focus-visible:shadow-focus">
                  {it.type === "text" ? (it.text.split("\n")[0] || "Empty text") : LABEL[it.type]}
                  <span className="block text-caption text-text-muted">{LABEL[it.type]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {sel && (
          <div className="mt-2 flex gap-1">
            <IconButton size="xs" label="Bring forward" disabled={idx >= items.length - 1} onClick={() => { const n = [...items]; [n[idx], n[idx + 1]] = [n[idx + 1]!, n[idx]!]; onCommit("Bring forward", n); }}><ChevronUp size={13} /></IconButton>
            <IconButton size="xs" label="Send backward" disabled={idx <= 0} onClick={() => { const n = [...items]; [n[idx], n[idx - 1]] = [n[idx - 1]!, n[idx]!]; onCommit("Send backward", n); }}><ChevronDown size={13} /></IconButton>
            <div className="flex-1" />
            <IconButton size="xs" label="Delete item" onClick={() => { onCommit("Delete item", items.filter((x) => x.id !== sel.id)); onSelect(null); }}><Trash2 size={13} /></IconButton>
          </div>
        )}
      </PanelSection>

      {sel?.type === "text" && (() => {
        const t = sel;
        const set = (p: Partial<TextOverlay>) => ({ ...t, ...p });
        return (
          <PanelSection title="Text">
            <div className="space-y-2">
              <textarea id={`overlay-text-${t.id}`} aria-label="Text content" value={t.text} maxLength={500} rows={3}
                onChange={(e) => onCommit("Edit text", replace(set({ text: e.target.value })), `${t.id}.text`)}
                className="w-full resize-y rounded-md border border-border bg-surface px-2 py-1.5 text-body-sm text-text focus-visible:outline-none focus-visible:shadow-focus" />
              <Select aria-label="Font" value={t.font} onChange={(e) => onCommit("Font", replace(set({ font: e.target.value as OverlayFont })))}>
                {OVERLAY_FONTS.map((f) => <option key={f} value={f}>{OVERLAY_FONT_LABELS[f]}</option>)}
              </Select>
              <Tabs label="Alignment" size="sm" value={t.align} onChange={(align) => onCommit("Alignment", replace(set({ align })))}
                items={[{ id: "left", label: "Left" }, { id: "center", label: "Centre" }, { id: "right", label: "Right" }]} />
              {slider("Text size", +(t.size * 100).toFixed(1), 1, 40, 0.5, (v) => set({ size: v / 100 }), (v) => `${v}%`)}
              {colour("Text colour", t.color, (v) => set({ color: v }))}
              {slider("Letter spacing", Math.round(t.letterSpacing * 1000), -100, 500, 5, (v) => set({ letterSpacing: v / 1000 }))}
              {slider("Line height", +t.lineHeight.toFixed(2), 0.6, 3, 0.05, (v) => set({ lineHeight: v }))}
              {slider("Rotation", Math.round(t.rotation), -180, 180, 1, (v) => set({ rotation: v }), (v) => `${v}°`)}
              {slider("Opacity", Math.round(t.opacity * 100), 0, 100, 1, (v) => set({ opacity: v / 100 }), (v) => `${v}%`)}
              <div className="flex items-center justify-between text-panel text-text-secondary">Drop shadow
                <Switch label="Drop shadow" checked={t.shadow.enabled} onChange={(v) => onCommit("Drop shadow", replace(set({ shadow: { ...t.shadow, enabled: v } })))} />
              </div>
              {t.shadow.enabled && (
                <>
                  {slider("Shadow opacity", Math.round(t.shadow.opacity * 100), 0, 100, 1, (v) => set({ shadow: { ...t.shadow, opacity: v / 100 } }), (v) => `${v}%`)}
                  {slider("Shadow blur", +(t.shadow.blur * 1000).toFixed(0), 0, 50, 1, (v) => set({ shadow: { ...t.shadow, blur: v / 1000 } }))}
                  {slider("Shadow distance", +(t.shadow.dy * 1000).toFixed(0), -50, 50, 1, (v) => set({ shadow: { ...t.shadow, dy: v / 1000 } }))}
                </>
              )}
            </div>
          </PanelSection>
        );
      })()}

      {sel && sel.type !== "text" && (() => {
        const s = sel;
        const set = (p: Partial<ShapeOverlay>) => ({ ...s, ...p });
        const line = s.type === "line" || s.type === "arrow";
        return (
          <PanelSection title={LABEL[s.type]}>
            <div className="space-y-2">
              {!line && (
                <>
                  <div className="flex items-center justify-between text-panel text-text-secondary">Fill
                    <Switch label="Fill" checked={s.fill !== null} onChange={(v) => onCommit("Fill", replace(set({ fill: v ? "#20BFA5" : null })))} />
                  </div>
                  {s.fill !== null && colour("Fill colour", s.fill, (v) => set({ fill: v }))}
                </>
              )}
              <div className="flex items-center justify-between text-panel text-text-secondary">Stroke
                <Switch label="Stroke" checked={s.stroke !== null} onChange={(v) => onCommit("Stroke", replace(set({ stroke: v ? "#FFFFFF" : null })))} />
              </div>
              {s.stroke !== null && (
                <>
                  {colour("Stroke colour", s.stroke, (v) => set({ stroke: v }))}
                  {slider("Stroke width", +(s.strokeWidth * 1000).toFixed(0), 1, 80, 1, (v) => set({ strokeWidth: v / 1000 }))}
                </>
              )}
              {!line && (
                <>
                  {slider("Width", +(s.w * 100).toFixed(1), 1, 150, 0.5, (v) => set({ w: v / 100 }), (v) => `${v}%`)}
                  {slider("Height", +(s.h * 100).toFixed(1), 1, 150, 0.5, (v) => set({ h: v / 100 }), (v) => `${v}%`)}
                  {s.type === "rect" && slider("Corner radius", +(s.radius * 100).toFixed(1), 0, 50, 0.5, (v) => set({ radius: v / 100 }), (v) => `${v}%`)}
                  {slider("Rotation", Math.round(s.rotation), -180, 180, 1, (v) => set({ rotation: v }), (v) => `${v}°`)}
                </>
              )}
              {slider("Opacity", Math.round(s.opacity * 100), 0, 100, 1, (v) => set({ opacity: v / 100 }), (v) => `${v}%`)}
            </div>
          </PanelSection>
        );
      })()}
      {sel && <p className="px-3 pb-3 text-caption text-text-muted">Position {pct(sel.x)}, {pct(sel.y)} of the frame · arrow keys move · Delete removes</p>}
    </>
  );
}

type Grip = "move" | "scale" | "rotate" | "p1" | "p2";

/** On-canvas selection, move, resize/scale, rotate and endpoint editing. */
export function OverlayCanvas({ items, selectedId, onSelect, outW, outH, onLive, onCommit }: {
  items: OverlayItem[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Full-resolution output size (only the aspect and short edge matter). */
  outW: number;
  outH: number;
  onLive: (items: OverlayItem[]) => void;
  onCommit: (label: string, items: OverlayItem[]) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ id: string; grip: Grip; start: [number, number]; origin: OverlayItem; latest: OverlayItem[] } | null>(null);
  const S = Math.min(outW, outH);
  const norm = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = box.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  const apply = (o: OverlayItem, grip: Grip, start: [number, number], p: [number, number]): OverlayItem => {
    const dx = p[0] - start[0], dy = p[1] - start[1];
    if (grip === "move") return o.type === "line" || o.type === "arrow" ? { ...o, x: o.x + dx, y: o.y + dy, x2: o.x2 + dx, y2: o.y2 + dy } : { ...o, x: o.x + dx, y: o.y + dy };
    if (grip === "p1" && o.type !== "text") return { ...o, x: p[0], y: p[1] };
    if (grip === "p2" && o.type !== "text") return { ...o, x2: p[0], y2: p[1] };
    const b = overlayBounds(o, outW, outH);
    const px = p[0] * outW - b.cx, py = p[1] * outH - b.cy;
    if (grip === "rotate") {
      const deg = Math.round((Math.atan2(py, px) * 180) / Math.PI + 90);
      return { ...o, rotation: ((deg + 540) % 360) - 180 };
    }
    // scale: text scales its size by distance; rect/ellipse resize in their own (rotated) axes about the centre.
    const r = (-b.rotation * Math.PI) / 180;
    const lx = px * Math.cos(r) - py * Math.sin(r), ly = px * Math.sin(r) + py * Math.cos(r);
    if (o.type === "text") {
      const b0 = overlayBounds(o, outW, outH);
      const k = Math.hypot(lx, ly) / Math.max(1, Math.hypot(b0.w / 2, b0.h / 2));
      return { ...o, size: Math.min(1, Math.max(0.005, o.size * k)) };
    }
    return { ...o, w: Math.max(0.005, (2 * Math.abs(lx)) / S), h: Math.max(0.005, (2 * Math.abs(ly)) / S) };
  };
  const startGrip = (id: string, grip: Grip) => (e: PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    onSelect(id);
    const origin = items.find((i) => i.id === id)!;
    drag.current = { id, grip, start: norm(e), origin, latest: items };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const next = apply(d.origin, d.grip, d.start, norm(e));
    d.latest = items.map((i) => (i.id === d.id ? next : i));
    onLive(d.latest);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d && d.latest !== items) onCommit({ move: "Move item", scale: "Resize item", rotate: "Rotate item", p1: "Move line start", p2: "Move line end" }[d.grip], d.latest);
  };
  const key = (it: OverlayItem) => (e: KeyboardEvent) => {
    if (e.key === "Delete" || e.key === "Backspace") { e.preventDefault(); onCommit("Delete item", items.filter((x) => x.id !== it.id)); onSelect(null); return; }
    const step = e.shiftKey ? 0.05 : 0.005;
    const d = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!d) return;
    e.preventDefault();
    onCommit("Move item", items.map((i) => (i.id === it.id ? apply(it, "move", [0, 0], [d[0]!, d[1]!]) : i)));
  };

  return (
    <div ref={box} className="absolute inset-0 touch-none" role="application" aria-label="Text and shapes"
      onPointerDown={() => onSelect(null)} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      {items.map((it) => {
        if (!it.visible) return null;
        const b = overlayBounds(it, outW, outH);
        const sel = it.id === selectedId;
        const line = it.type === "line" || it.type === "arrow";
        const pad = line ? 8 : 4;
        const name = it.type === "text" ? `Text: ${it.text.split("\n")[0] || "empty"}` : LABEL[it.type];
        return (
          <div key={it.id} className="pointer-events-none absolute" style={{
            left: `${(b.cx / outW) * 100}%`, top: `${(b.cy / outH) * 100}%`,
            width: `calc(${(b.w / outW) * 100}% + ${pad * 2}px)`, height: `calc(${(b.h / outH) * 100}% + ${pad * 2}px)`,
            transform: `translate(-50%, -50%) rotate(${b.rotation}deg)`,
          }}>
            <button type="button" aria-label={name} aria-pressed={sel}
              className={cn("pointer-events-auto absolute inset-0 cursor-move rounded-sm focus-visible:outline-none", sel ? "outline outline-2 outline-white" : "hover:outline hover:outline-1 hover:outline-white/70")}
              style={sel ? { boxShadow: "0 0 0 1px rgba(0,0,0,.5)" } : undefined}
              onPointerDown={startGrip(it.id, "move")} onKeyDown={key(it)} onFocus={() => onSelect(it.id)}
              onDoubleClick={() => document.getElementById(`overlay-text-${it.id}`)?.focus()} />
            {sel && !line && (
              <>
                <span role="button" tabIndex={-1} aria-label={it.type === "text" ? "Scale text" : "Resize"} onPointerDown={startGrip(it.id, "scale")}
                  className="pointer-events-auto absolute -bottom-1.5 -right-1.5 h-3 w-3 cursor-nwse-resize rounded-sm border-2 border-white bg-brand shadow" />
                <span role="button" tabIndex={-1} aria-label="Rotate" onPointerDown={startGrip(it.id, "rotate")}
                  className="pointer-events-auto absolute -top-6 left-1/2 -ml-1.5 h-3 w-3 cursor-grab rounded-full border-2 border-white bg-surface shadow" />
              </>
            )}
            {sel && line && (
              <>
                <span role="button" tabIndex={-1} aria-label="Line start" onPointerDown={startGrip(it.id, "p1")}
                  className="pointer-events-auto absolute left-0 top-1/2 -ml-1.5 -mt-1.5 h-3 w-3 cursor-crosshair rounded-full border-2 border-white bg-brand shadow" />
                <span role="button" tabIndex={-1} aria-label="Line end" onPointerDown={startGrip(it.id, "p2")}
                  className="pointer-events-auto absolute right-0 top-1/2 -mr-1.5 -mt-1.5 h-3 w-3 cursor-crosshair rounded-full border-2 border-white bg-surface shadow" />
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

