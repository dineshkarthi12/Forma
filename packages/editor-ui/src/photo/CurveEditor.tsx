import { monotoneCurve, type CurvePoint } from "@forma/color-engine";
import { useRef, useState, type PointerEvent } from "react";

const SIZE = 232;

/**
 * Interactive tone curve. Click to add a point, drag to move, double-click a
 * point to remove it. Endpoints stay pinned to x = 0 and x = 1.
 */
export function CurveEditor({ points, onChange, onCommit, color = "#242C2B" }: {
  points: CurvePoint[];
  onChange: (p: CurvePoint[]) => void;
  onCommit?: () => void;
  color?: string;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [drag, setDrag] = useState<number | null>(null);
  const toPt = (e: PointerEvent) => {
    const r = svg.current!.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, 1 - (e.clientY - r.top) / r.height)) };
  };
  const f = monotoneCurve(points);
  const path = Array.from({ length: 65 }, (_, i) => {
    const x = i / 64;
    return `${i ? "L" : "M"}${(x * SIZE).toFixed(1)},${((1 - f(x)) * SIZE).toFixed(1)}`;
  }).join(" ");

  const onDown = (e: PointerEvent<SVGSVGElement>) => {
    const p = toPt(e);
    let idx = points.findIndex((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.05);
    if (idx < 0) {
      const next = [...points, p].sort((a, b) => a.x - b.x);
      idx = next.indexOf(p);
      onChange(next);
    }
    setDrag(idx);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent) => {
    if (drag === null) return;
    const p = toPt(e);
    const next = points.slice();
    const isEnd = drag === 0 || drag === points.length - 1;
    const lo = drag > 0 ? points[drag - 1]!.x + 0.01 : 0;
    const hi = drag < points.length - 1 ? points[drag + 1]!.x - 0.01 : 1;
    next[drag] = { x: isEnd ? points[drag]!.x : Math.min(hi, Math.max(lo, p.x)), y: p.y };
    onChange(next);
  };
  const onUp = () => {
    if (drag !== null) onCommit?.();
    setDrag(null);
  };
  return (
    <svg ref={svg} viewBox={`0 0 ${SIZE} ${SIZE}`} className="aspect-square w-full touch-none select-none rounded-sm bg-surface2"
      onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} role="application" aria-label="Tone curve editor">
      {[0.25, 0.5, 0.75].map((g) => (
        <g key={g} stroke="#E2E8E6" strokeWidth="1">
          <line x1={g * SIZE} y1="0" x2={g * SIZE} y2={SIZE} />
          <line x1="0" y1={g * SIZE} x2={SIZE} y2={g * SIZE} />
        </g>
      ))}
      <line x1="0" y1={SIZE} x2={SIZE} y2="0" stroke="#CBD5D2" strokeDasharray="3 3" />
      <path d={path} fill="none" stroke={color} strokeWidth="1.75" />
      {points.map((p, i) => (
        <circle key={i} cx={p.x * SIZE} cy={(1 - p.y) * SIZE} r={drag === i ? 6 : 5} fill="#fff" stroke={color} strokeWidth="1.5"
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (i > 0 && i < points.length - 1) {
              onChange(points.filter((_, j) => j !== i));
              onCommit?.();
            }
          }} />
      ))}
    </svg>
  );
}
