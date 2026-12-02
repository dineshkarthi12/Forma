import type { AnimatableProperty, Easing, Keyframe } from "./types";

/** Solves a CSS-style cubic-bezier easing curve for y at a given x (0–1). */
export function cubicBezier(x1: number, y1: number, x2: number, y2: number): (x: number) => number {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx;
  const cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const sx = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sy = (t: number) => ((ay * t + by) * t + cy) * t;
  const dx = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 8; i++) {
      const err = sx(t) - x;
      if (Math.abs(err) < 1e-6) return sy(t);
      const d = dx(t);
      if (Math.abs(d) < 1e-6) break;
      t -= err / d;
    }
    // bisection fallback
    let lo = 0, hi = 1;
    t = x;
    for (let i = 0; i < 40; i++) {
      const v = sx(t);
      if (Math.abs(v - x) < 1e-7) break;
      if (v < x) lo = t;
      else hi = t;
      t = (lo + hi) / 2;
    }
    return sy(t);
  };
}

/** Control points of the named easings (CSS cubic-bezier). */
export const EASING_PRESETS: Record<"easeIn" | "easeOut" | "easeInOut", [number, number, number, number]> = {
  easeIn: [0.42, 0, 1, 1],
  easeOut: [0, 0, 0.58, 1],
  easeInOut: [0.42, 0, 0.58, 1],
};

export function easingFn(e: Easing): (t: number) => number {
  if (e.type === "linear") return (t) => t;
  if (e.type === "hold") return () => 0;
  const p = e.type === "bezier" ? e.bezier ?? [0.25, 0.1, 0.25, 1] : EASING_PRESETS[e.type as keyof typeof EASING_PRESETS];
  return cubicBezier(p[0], p[1], p[2], p[3]);
}

/** Value of a keyframed track at a frame (relative to clip start). Easing belongs to the outgoing key. */
export function evaluateKeyframes(keys: Keyframe[], frame: number, fallback: number): number {
  if (keys.length === 0) return fallback;
  const k = [...keys].sort((a, b) => a.frame - b.frame);
  if (frame <= k[0]!.frame) return k[0]!.value;
  const last = k[k.length - 1]!;
  if (frame >= last.frame) return last.value;
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i]!, b = k[i + 1]!;
    if (frame >= a.frame && frame < b.frame) {
      const t = (frame - a.frame) / (b.frame - a.frame);
      return a.value + (b.value - a.value) * easingFn(a.easing)(t);
    }
  }
  return last.value;
}

export function evaluateProperty(p: AnimatableProperty, frame: number): number {
  return evaluateKeyframes(p.keyframes, frame, p.value);
}

export function setKeyframe(p: AnimatableProperty, frame: number, value: number, easing: Easing = { type: "linear" }): AnimatableProperty {
  const keyframes = p.keyframes.filter((k) => k.frame !== frame);
  keyframes.push({ frame, value, easing });
  keyframes.sort((a, b) => a.frame - b.frame);
  return { ...p, keyframes };
}

export function removeKeyframe(p: AnimatableProperty, frame: number): AnimatableProperty {
  return { ...p, keyframes: p.keyframes.filter((k) => k.frame !== frame) };
}

export const staticProp = (value: number): AnimatableProperty => ({ value, keyframes: [] });
