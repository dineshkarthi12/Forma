import { findRetouchSource, MAX_RETOUCH_SPOTS, outputSize, outputToSource, sourceToOutput, type PhotoEdit, type RetouchSpot, type RgbaImage } from "@forma/image-engine";
import { Button, PanelSection, Slider, Tabs } from "@forma/ui";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export interface RetouchSettings {
  mode: RetouchSpot["mode"];
  /** Radius in short-edge units. */
  radius: number;
  feather: number;
  opacity: number;
}

const newId = () => `R${Math.random().toString(36).slice(2, 10)}`;

/** Side panel for the heal & clone tool. */
export function RetouchPanel({ spots, selectedId, onSelect, settings, onSettings, onCommit }: {
  spots: RetouchSpot[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  settings: RetouchSettings;
  onSettings: (s: RetouchSettings) => void;
  onCommit: (label: string, spots: RetouchSpot[], key?: string) => void;
}) {
  const sel = spots.find((s) => s.id === selectedId) ?? null;
  const upd = (label: string, patch: Partial<RetouchSpot>, key?: string) => sel && onCommit(label, spots.map((s) => (s.id === sel.id ? { ...s, ...patch } : s)), key);
  return (
    <>
      <PanelSection title="Heal & clone">
        <div className="space-y-2">
          <p className="text-body-sm text-text-secondary">Click a blemish to fix it. FORMA picks a matching area to sample; drag either circle to adjust.</p>
          <Tabs label="New spot mode" size="sm" value={settings.mode} onChange={(mode) => onSettings({ ...settings, mode })}
            items={[{ id: "heal", label: "Heal" }, { id: "clone", label: "Clone" }]} />
          <Slider label="Spot size" min={0.5} max={20} step={0.5} value={+(settings.radius * 100).toFixed(1)} format={(v) => `${v}%`}
            onChange={(v) => onSettings({ ...settings, radius: v / 100 })} onCommit={(v) => onSettings({ ...settings, radius: v / 100 })} />
          <Slider label="Spot feather" min={0} max={100} step={1} value={Math.round(settings.feather * 100)} format={(v) => `${v}%`}
            onChange={(v) => onSettings({ ...settings, feather: v / 100 })} onCommit={(v) => onSettings({ ...settings, feather: v / 100 })} />
          <p className="text-caption text-text-muted">{spots.length} spot{spots.length === 1 ? "" : "s"}{spots.length >= MAX_RETOUCH_SPOTS ? " · limit reached" : ""}</p>
          {spots.length > 0 && <Button size="xs" variant="ghost" onClick={() => { onCommit("Clear spots", []); onSelect(null); }}>Clear all spots</Button>}
        </div>
      </PanelSection>
      {sel && (
        <PanelSection title="Selected spot">
          <div className="space-y-2">
            <Tabs label="Selected spot mode" size="sm" value={sel.mode} onChange={(mode) => upd("Spot mode", { mode })}
              items={[{ id: "heal", label: "Heal" }, { id: "clone", label: "Clone" }]} />
            <Slider label="Size" min={0.5} max={20} step={0.5} value={+(sel.radius * 100).toFixed(1)} format={(v) => `${v}%`}
              onChange={() => undefined} onCommit={(v) => upd("Spot size", { radius: v / 100 }, `${sel.id}.r`)} />
            <Slider label="Feather" min={0} max={100} step={1} value={Math.round(sel.feather * 100)} format={(v) => `${v}%`}
              onChange={() => undefined} onCommit={(v) => upd("Spot feather", { feather: v / 100 }, `${sel.id}.f`)} />
            <Slider label="Opacity" min={0} max={100} step={1} value={Math.round(sel.opacity * 100)} format={(v) => `${v}%`}
              onChange={() => undefined} onCommit={(v) => upd("Spot opacity", { opacity: v / 100 }, `${sel.id}.o`)} />
            <Button size="xs" variant="ghost" onClick={() => { onCommit("Delete spot", spots.filter((s) => s.id !== sel.id)); onSelect(null); }}>Delete spot</Button>
          </div>
        </PanelSection>
      )}
    </>
  );
}

/**
 * On-canvas heal/clone spots over the edited preview. Positions convert to
 * source coordinates (spots are applied to source pixels before geometry).
 */
export function RetouchOverlay({ spots, selectedId, onSelect, geometry, srcW, srcH, sampleImage, settings, onLive, onCommit }: {
  spots: RetouchSpot[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  geometry: PhotoEdit["geometry"];
  srcW: number;
  srcH: number;
  /** Image used to auto-pick sample areas (any resolution of the source). */
  sampleImage: RgbaImage;
  settings: RetouchSettings;
  onLive: (spots: RetouchSpot[]) => void;
  onCommit: (label: string, spots: RetouchSpot[]) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [rectW, setRectW] = useState(1);
  const drag = useRef<{ id: string; part: "target" | "source"; latest: RetouchSpot[]; moved: boolean } | null>(null);
  const full = outputSize(srcW, srcH, geometry);
  const S = Math.min(srcW, srcH);
  const toDisplay = (r: number) => r * S * (rectW / full.width);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setRectW(Math.max(1, e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pointOf = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = box.current!.getBoundingClientRect();
    return outputToSource(geometry, srcW, srcH, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const place = (list: RetouchSpot[], id: string, part: "target" | "source", u: number, v: number) => {
    const c = (t: number) => Math.min(1, Math.max(0, t));
    return list.map((s) => (s.id !== id ? s : part === "target" ? { ...s, x: c(u), y: c(v) } : { ...s, sx: c(u), sy: c(v) }));
  };

  const add = (e: PointerEvent<HTMLDivElement>) => {
    if (spots.length >= MAX_RETOUCH_SPOTS) return;
    const [u, v] = pointOf(e);
    if (u < 0 || v < 0 || u > 1 || v > 1) return;
    const { sx, sy } = findRetouchSource(sampleImage, u, v, settings.radius);
    const s: RetouchSpot = { id: newId(), mode: settings.mode, x: u, y: v, sx, sy, radius: settings.radius, feather: settings.feather, opacity: settings.opacity };
    onCommit(settings.mode === "heal" ? "Heal spot" : "Clone spot", [...spots, s]);
    onSelect(s.id);
  };
  const start = (id: string, part: "target" | "source") => (e: PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    onSelect(id);
    drag.current = { id, part, latest: spots, moved: false };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const [u, v] = pointOf(e);
    d.latest = place(spots, d.id, d.part, u, v);
    d.moved = true;
    onLive(d.latest);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (d?.moved) onCommit(d.part === "target" ? "Move spot" : "Move spot sample", d.latest);
  };
  const key = (s: RetouchSpot, part: "target" | "source") => (e: KeyboardEvent) => {
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      onCommit("Delete spot", spots.filter((x) => x.id !== s.id));
      onSelect(null);
      return;
    }
    const d = { ArrowLeft: [-0.005, 0], ArrowRight: [0.005, 0], ArrowUp: [0, -0.005], ArrowDown: [0, 0.005] }[e.key];
    if (!d) return;
    e.preventDefault();
    const [ox, oy] = part === "target" ? sourceToOutput(geometry, srcW, srcH, s.x, s.y) : sourceToOutput(geometry, srcW, srcH, s.sx, s.sy);
    const [u, v] = outputToSource(geometry, srcW, srcH, ox + d[0]!, oy + d[1]!);
    onCommit(part === "target" ? "Move spot" : "Move spot sample", place(spots, s.id, part, u, v));
  };

  return (
    <div ref={box} className="absolute inset-0 cursor-crosshair touch-none" role="application" aria-label="Heal and clone spots"
      onPointerDown={add} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" aria-hidden>
        {spots.map((s) => {
          const [tx, ty] = sourceToOutput(geometry, srcW, srcH, s.x, s.y);
          const [sx, sy] = sourceToOutput(geometry, srcW, srcH, s.sx, s.sy);
          const W = box.current?.clientWidth ?? 0, H = box.current?.clientHeight ?? 0;
          return <line key={s.id} x1={tx * W} y1={ty * H} x2={sx * W} y2={sy * H} stroke="white" strokeWidth={1} strokeDasharray="3 3" opacity={s.id === selectedId ? 0.9 : 0.5} style={{ filter: "drop-shadow(0 0 1px rgba(0,0,0,.7))" }} />;
        })}
      </svg>
      {spots.map((s, i) => {
        const r = Math.max(6, toDisplay(s.radius));
        const sel = s.id === selectedId;
        return ([["target", s.x, s.y], ["source", s.sx, s.sy]] as const).map(([part, u, v]) => {
          const [ox, oy] = sourceToOutput(geometry, srcW, srcH, u, v);
          return (
            <button key={`${s.id}-${part}`} type="button"
              aria-label={`${part === "target" ? (s.mode === "heal" ? "Healed area" : "Cloned area") : "Sample area"} ${i + 1}`}
              aria-pressed={sel}
              className={`absolute rounded-full border-2 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand2 ${part === "source" ? "border-dashed" : ""} ${sel ? "border-white" : "border-white/60"}`}
              style={{ left: `calc(${ox * 100}% - ${r}px)`, top: `calc(${oy * 100}% - ${r}px)`, width: r * 2, height: r * 2, boxShadow: "0 0 0 1px rgba(0,0,0,.45)" }}
              onPointerDown={start(s.id, part)} onKeyDown={key(s, part)} onFocus={() => onSelect(s.id)} />
          );
        });
      })}
    </div>
  );
}
