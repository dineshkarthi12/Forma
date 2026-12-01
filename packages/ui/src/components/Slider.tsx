import { useCallback, useId, useRef, type KeyboardEvent, type PointerEvent } from "react";
import { cn } from "../cn";

export interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Value restored on double-click (and shown as the centre tick for bipolar sliders). */
  defaultValue?: number;
  onChange: (v: number) => void;
  /** Called once when an interaction ends (pointer up / key up) — use for history commits. */
  onCommit?: (v: number) => void;
  format?: (v: number) => string;
  /** Gradient track (e.g. temperature blue→amber). */
  trackGradient?: string;
  disabled?: boolean;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/**
 * Precision slider for editing panels: drag, keyboard (arrows / Shift for ×10,
 * Home/End), double-click to reset, numeric readout. Implements the ARIA
 * slider pattern.
 */
export function Slider({ label, value, min, max, step = 1, defaultValue = 0, onChange, onCommit, format, trackGradient, disabled }: SliderProps) {
  const id = useId();
  const track = useRef<HTMLDivElement>(null);
  const dragging = useRef(false);
  const latest = useRef(value);
  latest.current = value;
  const snap = useCallback((v: number) => clamp(Math.round(v / step) * step, min, max), [min, max, step]);
  const pct = ((value - min) / (max - min)) * 100;
  const zeroPct = ((clamp(defaultValue, min, max) - min) / (max - min)) * 100;
  const bipolar = defaultValue > min && defaultValue < max;

  const fromPointer = (e: PointerEvent) => {
    const r = track.current!.getBoundingClientRect();
    return snap(min + ((e.clientX - r.left) / r.width) * (max - min));
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    dragging.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    onChange(fromPointer(e));
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (dragging.current) onChange(fromPointer(e));
  };
  const onPointerUp = () => {
    if (!dragging.current) return;
    dragging.current = false;
    onCommit?.(latest.current);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const big = e.shiftKey ? 10 : 1;
    let next: number | null = null;
    if (e.key === "ArrowRight" || e.key === "ArrowUp") next = value + step * big;
    else if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = value - step * big;
    else if (e.key === "Home") next = min;
    else if (e.key === "End") next = max;
    else if (e.key === "Delete" || e.key === "Backspace") next = defaultValue;
    if (next === null) return;
    e.preventDefault();
    onChange(snap(next));
  };
  const reset = () => {
    onChange(defaultValue);
    onCommit?.(defaultValue);
  };
  const text = format ? format(value) : (value > 0 && bipolar ? "+" : "") + (Number.isInteger(step) ? value.toFixed(0) : value.toFixed(2));

  return (
    <div className={cn("group py-1", disabled && "opacity-50")}>
      <div className="mb-1 flex items-center justify-between">
        <label id={`${id}-l`} className="text-panel text-text-secondary" onDoubleClick={reset}>{label}</label>
        <output htmlFor={id} className={cn("min-w-[44px] text-right font-mono text-[11px] tabular-nums", value !== defaultValue ? "text-text" : "text-text-muted")}>
          {text}
        </output>
      </div>
      <div
        ref={track}
        className="relative flex h-4 cursor-pointer touch-none items-center"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onDoubleClick={reset}
      >
        <div className="h-[3px] w-full rounded-full bg-border" style={trackGradient ? { background: trackGradient } : undefined} />
        {!trackGradient && (
          <div
            className="absolute h-[3px] rounded-full bg-brand2"
            style={{ left: `${Math.min(pct, bipolar ? zeroPct : 0)}%`, width: `${Math.abs(pct - (bipolar ? zeroPct : 0))}%` }}
          />
        )}
        {bipolar && <div className="absolute h-2 w-px bg-border-strong" style={{ left: `${zeroPct}%` }} />}
        <div
          id={id}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-labelledby={`${id}-l`}
          aria-valuemin={min}
          aria-valuemax={max}
          aria-valuenow={value}
          aria-valuetext={text}
          aria-disabled={disabled}
          onKeyDown={onKeyDown}
          onKeyUp={(e) => e.key.startsWith("Arrow") && onCommit?.(latest.current)}
          className="absolute h-3 w-3 -translate-x-1/2 rounded-full border-2 border-brand2 bg-white shadow-sm transition-transform duration-fast focus-visible:outline-none focus-visible:shadow-focus group-hover:scale-110"
          style={{ left: `${pct}%` }}
        />
      </div>
    </div>
  );
}
