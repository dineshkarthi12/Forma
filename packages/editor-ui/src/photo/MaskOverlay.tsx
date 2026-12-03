import { imageLayerCorners, layerMask, MAX_MASK_POINTS, maskPointCount, outputSize, outputToSource, sourceToOutput, type BrushStroke, type PhotoEdit, type PhotoLayer, type RgbaImage } from "@forma/image-engine";
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";

export interface BrushSettings {
  mode: "off" | "paint" | "erase";
  /** Radius in units of the photo's short edge. */
  size: number;
  feather: number;
  flow: number;
}

type Handle = "a" | "b" | "line" | "c" | "rx" | "ry" | "pic" | "picScale";

/**
 * On-canvas mask editing for the selected layer, drawn over the edited
 * (cropped) preview. Handle and brush positions are converted to source
 * coordinates so masks stay on the content through crop/rotate/flip.
 */
export function MaskOverlay({ layer, geometry, srcW, srcH, brush, showMask, image, pictureAspect = 1, onLive, onCommit }: {
  /** Width / height of an image layer's picture. */
  pictureAspect?: number;
  layer: PhotoLayer;
  geometry: PhotoEdit["geometry"];
  srcW: number;
  srcH: number;
  brush: BrushSettings;
  showMask: boolean;
  /** Current render, for previewing a luminance-range mask. */
  image: RgbaImage | null;
  onLive: (l: PhotoLayer) => void;
  onCommit: (label: string, l: PhotoLayer) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const maskCanvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ handle: Handle | "brush"; start: [number, number]; origin: PhotoLayer; latest: PhotoLayer } | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [rectW, setRectW] = useState(1);
  const m = layer.mask;
  const S = Math.min(srcW, srcH);
  const ax = srcW / S, ay = srcH / S;
  const full = outputSize(srcW, srcH, geometry);

  useEffect(() => {
    const el = box.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setRectW(Math.max(1, e!.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Red mask view (low resolution, stretched).
  const maskKey = showMask ? JSON.stringify([m, geometry, image?.width]) : "";
  useEffect(() => {
    const c = maskCanvas.current;
    if (!c || !showMask) return;
    const k = Math.min(1, 480 / Math.max(full.width, full.height));
    const w = Math.max(1, Math.round(full.width * k)), h = Math.max(1, Math.round(full.height * k));
    let rgb: Float32Array | null = null;
    if (m.range.enabled && image) {
      rgb = new Float32Array(w * h * 3);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const i = (Math.min(image.height - 1, Math.floor(((y + 0.5) / h) * image.height)) * image.width + Math.min(image.width - 1, Math.floor(((x + 0.5) / w) * image.width))) * 4;
          rgb[(y * w + x) * 3] = image.data[i]! / 255; rgb[(y * w + x) * 3 + 1] = image.data[i + 1]! / 255; rgb[(y * w + x) * 3 + 2] = image.data[i + 2]! / 255;
        }
    }
    const mk = layerMask(m, geometry, srcW, srcH, w, h, rgb);
    c.width = w; c.height = h;
    const img = new ImageData(w, h);
    for (let p = 0; p < w * h; p++) { img.data[p * 4] = 229; img.data[p * 4 + 1] = 72; img.data[p * 4 + 2] = 77; img.data[p * 4 + 3] = Math.round(mk[p]! * 140); }
    c.getContext("2d")!.putImageData(img, 0, 0);
  }, [maskKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const toOut = (u: number, v: number) => sourceToOutput(geometry, srcW, srcH, u, v);
  const pointOf = (e: { clientX: number; clientY: number }): [number, number] => {
    const r = box.current!.getBoundingClientRect();
    return outputToSource(geometry, srcW, srcH, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
  };
  const withMask = (patch: Partial<PhotoLayer["mask"]>, base = layer): PhotoLayer => ({ ...base, mask: { ...base.mask, ...patch } });

  /** Moves a handle to source point (u, v), starting from `base`. */
  const moveHandle = (h: Handle, u: number, v: number, base: PhotoLayer, start?: [number, number]): PhotoLayer => {
    const bm = base.mask;
    if ((h === "pic" || h === "picScale") && base.image) {
      const im = base.image;
      if (h === "pic") return { ...base, image: { ...im, x: u, y: v } };
      // Scale: the corner follows the pointer (distance from the centre, aspect kept).
      const halfDiag = Math.hypot(0.5, 0.5 / pictureAspect);
      const d = Math.hypot((u - im.x) * ax, (v - im.y) * ay);
      return { ...base, image: { ...im, width: Math.max(0.02, d / halfDiag) } };
    }
    if (h === "a") return withMask({ linear: { ...bm.linear, x0: u, y0: v } }, base);
    if (h === "b") return withMask({ linear: { ...bm.linear, x1: u, y1: v } }, base);
    if (h === "line" && start) {
      const du = u - start[0], dv = v - start[1];
      const l = bm.linear;
      return withMask({ linear: { x0: l.x0 + du, y0: l.y0 + dv, x1: l.x1 + du, y1: l.y1 + dv } }, base);
    }
    const r = bm.radial;
    if (h === "c") return withMask({ radial: { ...r, cx: u, cy: v } }, base);
    const a = (r.angle * Math.PI) / 180;
    const dx = (u - r.cx) * ax, dy = (v - r.cy) * ay;
    if (h === "rx") return withMask({ radial: { ...r, rx: Math.max(0.01, Math.abs(dx * Math.cos(a) + dy * Math.sin(a))) } }, base);
    return withMask({ radial: { ...r, ry: Math.max(0.01, Math.abs(-dx * Math.sin(a) + dy * Math.cos(a))) } }, base);
  };

  const handles = useMemo(() => {
    const out: Array<{ id: Handle; x: number; y: number; label: string }> = [];
    if (layer.kind === "image" && layer.image) {
      const [cx, cy] = toOut(layer.image.x, layer.image.y);
      const corners = imageLayerCorners(layer, pictureAspect, srcW, srcH);
      const [sx, sy] = toOut(corners[2]![0], corners[2]![1]);
      out.push({ id: "pic", x: cx, y: cy, label: "Move picture" }, { id: "picScale", x: sx, y: sy, label: "Scale picture" });
      return out;
    }
    if (m.kind === "linear") {
      const [x0, y0] = toOut(m.linear.x0, m.linear.y0);
      const [x1, y1] = toOut(m.linear.x1, m.linear.y1);
      out.push({ id: "a", x: x0, y: y0, label: "Gradient start" }, { id: "b", x: x1, y: y1, label: "Gradient end" }, { id: "line", x: (x0 + x1) / 2, y: (y0 + y1) / 2, label: "Move gradient" });
    } else if (m.kind === "radial") {
      const r = m.radial, a = (r.angle * Math.PI) / 180;
      const [cx, cy] = toOut(r.cx, r.cy);
      const [hx, hy] = toOut(r.cx + (r.rx * Math.cos(a)) / ax, r.cy + (r.rx * Math.sin(a)) / ay);
      const [vx, vy] = toOut(r.cx + (-r.ry * Math.sin(a)) / ax, r.cy + (r.ry * Math.cos(a)) / ay);
      out.push({ id: "c", x: cx, y: cy, label: "Ellipse centre" }, { id: "rx", x: hx, y: hy, label: "Ellipse width" }, { id: "ry", x: vx, y: vy, label: "Ellipse height" });
    }
    return out;
  }, [m, geometry, srcW, srcH, layer.image, pictureAspect]); // eslint-disable-line react-hooks/exhaustive-deps

  /** Guide lines (SVG, output 0–100 space). */
  const guides = useMemo(() => {
    const P = (u: number, v: number) => toOut(u, v).map((t) => t * 100).join(",");
    if (layer.kind === "image" && layer.image) {
      const c = imageLayerCorners(layer, pictureAspect, srcW, srcH);
      return [{ d: [...c, c[0]!].map(([u, v]) => P(u, v)).join(" "), dash: false }];
    }
    if (m.kind === "radial") {
      const r = m.radial, a = (r.angle * Math.PI) / 180;
      const ring = (k: number) => Array.from({ length: 73 }, (_, i) => {
        const t = (i / 72) * Math.PI * 2, lx = r.rx * k * Math.cos(t), ly = r.ry * k * Math.sin(t);
        return P(r.cx + (lx * Math.cos(a) - ly * Math.sin(a)) / ax, r.cy + (lx * Math.sin(a) + ly * Math.cos(a)) / ay);
      }).join(" ");
      return [{ d: ring(1), dash: false }, { d: ring(1 - r.feather), dash: true }];
    }
    if (m.kind === "linear") {
      const l = m.linear;
      const dx = (l.x1 - l.x0) * ax, dy = (l.y1 - l.y0) * ay, len = Math.hypot(dx, dy) || 1;
      const px = (-dy / len) * 3, py = (dx / len) * 3; // long perpendicular, short-edge units
      const across = (u: number, v: number) => `${P(u - px / ax, v - py / ay)} ${P(u + px / ax, v + py / ay)}`;
      return [{ d: across(l.x0, l.y0), dash: false }, { d: across((l.x0 + l.x1) / 2, (l.y0 + l.y1) / 2), dash: true }, { d: across(l.x1, l.y1), dash: false }];
    }
    return [];
  }, [m, geometry, srcW, srcH, layer.image, pictureAspect]); // eslint-disable-line react-hooks/exhaustive-deps

  const startHandle = (h: Handle) => (e: PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    drag.current = { handle: h, start: pointOf(e), origin: layer, latest: layer };
  };
  const nudge = (h: Handle) => (e: KeyboardEvent) => {
    const d = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key];
    if (!d) return;
    e.preventDefault();
    const hd = handles.find((x) => x.id === h)!;
    const [u, v] = outputToSource(geometry, srcW, srcH, hd.x + d[0]!, hd.y + d[1]!);
    const [su, sv] = outputToSource(geometry, srcW, srcH, hd.x, hd.y);
    onCommit("Mask", moveHandle(h, u, v, layer, [su, sv]));
  };

  const full_ = maskPointCount(m) >= MAX_MASK_POINTS;
  const down = (e: PointerEvent<HTMLDivElement>) => {
    if (brush.mode === "off" || full_) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const [u, v] = pointOf(e);
    const stroke: BrushStroke = { erase: brush.mode === "erase", size: brush.size, feather: brush.feather, flow: brush.flow, points: [u, v, u, v] };
    const next = withMask({ strokes: [...m.strokes, stroke] });
    drag.current = { handle: "brush", start: [u, v], origin: layer, latest: next };
    onLive(next);
  };
  const move = (e: PointerEvent<HTMLDivElement>) => {
    const r = box.current!.getBoundingClientRect();
    setCursor({ x: e.clientX - r.left, y: e.clientY - r.top });
    const d = drag.current;
    if (!d) return;
    const [u, v] = pointOf(e);
    if (d.handle === "brush") {
      const strokes = d.latest.mask.strokes;
      const s = strokes[strokes.length - 1]!;
      const pts = s.points, n = pts.length;
      // Spacing: a fifth of the radius keeps strokes smooth without bloating the document.
      if (Math.hypot((u - pts[n - 2]!) * ax, (v - pts[n - 1]!) * ay) < s.size * 0.2) return;
      if (maskPointCount(d.latest.mask) >= MAX_MASK_POINTS) return;
      const ns = { ...s, points: [...pts, u, v] };
      d.latest = withMask({ strokes: [...strokes.slice(0, -1), ns] }, d.latest);
    } else d.latest = moveHandle(d.handle, u, v, d.origin, d.start);
    onLive(d.latest);
  };
  const up = () => {
    const d = drag.current;
    drag.current = null;
    if (!d || d.latest === d.origin) return;
    onCommit(d.handle === "brush" ? (brush.mode === "erase" ? "Erase mask" : "Brush mask") : d.handle === "pic" ? "Move picture" : d.handle === "picScale" ? "Scale picture" : "Mask", d.latest);
  };

  const cursorR = brush.size * S * (rectW / full.width);
  return (
    <div ref={box} className={brush.mode !== "off" ? "absolute inset-0 cursor-none touch-none" : "absolute inset-0 touch-none"}
      role="application" aria-label={`Mask of ${layer.name}`} aria-roledescription="mask editor"
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => setCursor(null)}>
      {showMask && <canvas ref={maskCanvas} className="pointer-events-none absolute inset-0 h-full w-full" aria-hidden />}
      <svg className="pointer-events-none absolute inset-0 h-full w-full overflow-visible" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {guides.map((g, i) => (
          <polyline key={i} points={g.d} fill="none" stroke="white" strokeWidth={1.5} strokeDasharray={g.dash ? "4 3" : undefined} vectorEffect="non-scaling-stroke" style={{ filter: "drop-shadow(0 0 1px rgba(0,0,0,.7))" }} />
        ))}
      </svg>
      {handles.map((h) => (
        <button key={h.id} type="button" aria-label={h.label}
          className={`absolute -ml-2 -mt-2 h-4 w-4 rounded-full border-2 border-white shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand2 ${h.id === "c" || h.id === "a" || h.id === "pic" ? "bg-brand" : "bg-surface"}`}
          style={{ left: `${h.x * 100}%`, top: `${h.y * 100}%` }}
          onPointerDown={startHandle(h.id)} onKeyDown={nudge(h.id)} />
      ))}
      {brush.mode !== "off" && full_ && (
        <p role="status" className="pointer-events-none absolute left-2 top-2 rounded-sm bg-text/80 px-2 py-1 text-caption text-white">
          This mask has reached its brush limit. Clear strokes or add another layer.
        </p>
      )}
      {brush.mode !== "off" && cursor && (
        <div className="pointer-events-none absolute rounded-full border border-white" aria-hidden
          style={{ left: cursor.x - cursorR, top: cursor.y - cursorR, width: cursorR * 2, height: cursorR * 2, boxShadow: "0 0 0 1px rgba(0,0,0,.5)" }} />
      )}
    </div>
  );
}
