import type { Wheel } from "@forma/color-engine";
import { useId, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { puckToWheel, wheelToPuck } from "./wheel-math";

const SIZE = 112;

/**
 * Lift/gamma/gain/offset wheel. Drag the puck (hold Shift for fine control),
 * arrow keys nudge it, double-click resets; the slider underneath is the
 * master (luminance) ring.
 */
export function ColorWheel({ label, value, range, onChange, onCommit }: {
  label: string;
  value: Wheel;
  range: number;
  onChange: (w: Wheel) => void;
  onCommit: (w: Wheel) => void;
}) {
  const id = useId();
  const pad = useRef<HTMLDivElement>(null);
  const drag = useRef<{ startX: number; startY: number; puck: { x: number; y: number }; fine: boolean } | null>(null);
  const latest = useRef(value);
  latest.current = value;
  const puck = wheelToPuck(value, range);
  const clampUnit = (x: number, y: number) => {
    const d = Math.hypot(x, y);
    return d > 1 ? { x: x / d, y: y / d } : { x, y };
  };
  const set = (x: number, y: number) => {
    const p = clampUnit(x, y);
    onChange(puckToWheel(p.x, p.y, range, value.y));
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { startX: e.clientX, startY: e.clientY, puck, fine: e.shiftKey };
  };
  const move = (e: PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const k = (d.fine || e.shiftKey ? 0.25 : 1) / (SIZE / 2);
    set(d.puck.x + (e.clientX - d.startX) * k, d.puck.y - (e.clientY - d.startY) * k);
  };
  const up = () => {
    if (drag.current) onCommit(latest.current);
    drag.current = null;
  };
  const key = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 0.1 : 0.02;
    const dx = e.key === "ArrowRight" ? step : e.key === "ArrowLeft" ? -step : 0;
    const dy = e.key === "ArrowUp" ? step : e.key === "ArrowDown" ? -step : 0;
    if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      const w = { r: 0, g: 0, b: 0, y: value.y };
      onChange(w);
      onCommit(w);
      return;
    }
    if (!dx && !dy) return;
    e.preventDefault();
    const p = clampUnit(puck.x + dx, puck.y + dy);
    const w = puckToWheel(p.x, p.y, range, value.y);
    onChange(w);
    onCommit(w);
  };
  const reset = () => {
    const w = { r: 0, g: 0, b: 0, y: 0 };
    onChange(w);
    onCommit(w);
  };
  const fmt = (v: number) => `${v >= 0 ? "+" : ""}${v.toFixed(3)}`;
  const masterPct = ((value.y + range) / (2 * range)) * 100;
  return (
    <div className="flex flex-col items-center">
      <p id={`${id}-l`} className="mb-1 text-label text-text-secondary">{label}</p>
      <div ref={pad} className="relative touch-none rounded-full" style={{ width: SIZE, height: SIZE, background: "conic-gradient(from 90deg, #f00, #f0f, #00f, #0ff, #0f0, #ff0, #f00)" }}
        onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onDoubleClick={reset}>
        <div className="absolute inset-[3px] rounded-full" style={{ background: "radial-gradient(circle, rgba(255,255,255,0.97) 0%, rgba(255,255,255,0.55) 70%, rgba(255,255,255,0.15) 100%)" }} />
        <div className="absolute left-1/2 top-1/2 h-full w-px -translate-x-1/2 -translate-y-1/2 bg-black/10" />
        <div className="absolute left-1/2 top-1/2 h-px w-full -translate-x-1/2 -translate-y-1/2 bg-black/10" />
        <div role="slider" tabIndex={0} aria-labelledby={`${id}-l`} aria-valuetext={`R ${fmt(value.r)}, G ${fmt(value.g)}, B ${fmt(value.b)}`}
          aria-valuenow={Math.round(Math.hypot(puck.x, puck.y) * 100)} aria-valuemin={0} aria-valuemax={100} onKeyDown={key}
          className="absolute h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-text bg-white shadow-sm focus-visible:outline-none focus-visible:shadow-focus"
          style={{ left: `${50 + puck.x * 50}%`, top: `${50 - puck.y * 50}%` }} />
      </div>
      <input type="range" aria-label={`${label} master`} min={-range} max={range} step={range / 100} value={value.y}
        onChange={(e) => onChange({ ...value, y: Number(e.target.value) })}
        onPointerUp={() => onCommit(latest.current)} onKeyUp={() => onCommit(latest.current)} onDoubleClick={() => { const w = { ...value, y: 0 }; onChange(w); onCommit(w); }}
        className="mt-2 w-[112px] accent-[#087F75]" />
      <p className="mt-0.5 font-mono text-[10px] tabular-nums text-text-secondary" aria-hidden="true">
        <span className="text-[#C23A2B]">{fmt(value.r)}</span> <span className="text-[#16865A]">{fmt(value.g)}</span> <span className="text-[#1F6FB2]">{fmt(value.b)}</span>
      </p>
      <p className="font-mono text-[10px] tabular-nums text-text-muted" aria-hidden="true">Y {fmt(value.y)} · {masterPct.toFixed(0)}%</p>
    </div>
  );
}
