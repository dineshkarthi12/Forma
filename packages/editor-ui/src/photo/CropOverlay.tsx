import type { CropRect } from "@forma/image-engine";
import { useRef, type PointerEvent } from "react";

type Handle = "move" | "n" | "s" | "e" | "w" | "ne" | "nw" | "se" | "sw";
const MIN = 0.05;

/**
 * Crop rectangle editor drawn over the uncropped preview. `aspect` is the
 * output width/height ratio to lock (null = free); `frameAspect` is the
 * frame's own width/height so locked ratios are honoured in pixels.
 */
export function CropOverlay({ crop, aspect, frameAspect, onChange, onCommit }: {
  crop: CropRect;
  aspect: number | null;
  frameAspect: number;
  onChange: (c: CropRect) => void;
  onCommit: (c: CropRect) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<{ handle: Handle; start: { x: number; y: number }; crop: CropRect } | null>(null);
  const latest = useRef(crop);
  latest.current = crop;

  const norm = (e: PointerEvent) => {
    const r = box.current!.getBoundingClientRect();
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
  };
  const down = (handle: Handle) => (e: PointerEvent<HTMLDivElement>) => {
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { handle, start: norm(e), crop: { ...crop } };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const p = norm(e);
    const dx = p.x - d.start.x, dy = p.y - d.start.y;
    let { x, y, w, h } = d.crop;
    const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
    if (d.handle === "move") {
      x = clamp(x + dx, 0, 1 - w);
      y = clamp(y + dy, 0, 1 - h);
    } else {
      if (d.handle.includes("w")) { const nx = clamp(x + dx, 0, x + w - MIN); w += x - nx; x = nx; }
      if (d.handle.includes("e")) w = clamp(w + dx, MIN, 1 - x);
      if (d.handle.includes("n")) { const ny = clamp(y + dy, 0, y + h - MIN); h += y - ny; y = ny; }
      if (d.handle.includes("s")) h = clamp(h + dy, MIN, 1 - y);
      if (aspect) {
        // normalised-space ratio: (w·frameW)/(h·frameH) = aspect
        const k = aspect / frameAspect;
        if (d.handle === "n" || d.handle === "s") w = Math.min(h * k, 1 - x);
        else h = Math.min(w / k, d.handle.includes("n") ? y + h : 1 - y);
        w = h * k;
        if (d.handle.includes("n")) y = d.crop.y + d.crop.h - h;
        if (d.handle.includes("w")) x = d.crop.x + d.crop.w - w;
        if (x < 0 || y < 0 || x + w > 1 + 1e-6 || y + h > 1 + 1e-6) return;
      }
    }
    onChange({ x, y, w, h });
  };
  const up = () => {
    if (drag.current) onCommit(latest.current);
    drag.current = null;
  };

  const pct = (v: number) => `${v * 100}%`;
  const handles: Handle[] = ["nw", "n", "ne", "e", "se", "s", "sw", "w"];
  const pos: Record<string, [number, number]> = { nw: [0, 0], n: [0.5, 0], ne: [1, 0], e: [1, 0.5], se: [1, 1], s: [0.5, 1], sw: [0, 1], w: [0, 0.5] };
  const cursor: Record<string, string> = { nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize" };

  return (
    <div ref={box} className="absolute inset-0 touch-none" onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label="Crop area">
      <svg className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden="true">
        <defs>
          <mask id="forma-crop-mask">
            <rect width="100%" height="100%" fill="white" />
            <rect x={pct(crop.x)} y={pct(crop.y)} width={pct(crop.w)} height={pct(crop.h)} fill="black" />
          </mask>
        </defs>
        <rect width="100%" height="100%" fill="rgba(16,33,31,0.55)" mask="url(#forma-crop-mask)" />
      </svg>
      <div className="absolute cursor-move border border-white/90 shadow-[0_0_0_1px_rgba(0,0,0,0.25)]" onPointerDown={down("move")}
        style={{ left: pct(crop.x), top: pct(crop.y), width: pct(crop.w), height: pct(crop.h) }}>
        {[1, 2].map((i) => (
          <div key={i}>
            <div className="pointer-events-none absolute top-0 h-full w-px bg-white/40" style={{ left: `${(i / 3) * 100}%` }} />
            <div className="pointer-events-none absolute left-0 h-px w-full bg-white/40" style={{ top: `${(i / 3) * 100}%` }} />
          </div>
        ))}
        {handles.map((h) => (
          <div key={h} role="presentation" onPointerDown={down(h)}
            className="absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-[2px] border border-brand bg-white"
            style={{ left: pct(pos[h]![0]), top: pct(pos[h]![1]), cursor: cursor[h] }} />
        ))}
      </div>
    </div>
  );
}
