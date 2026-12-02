import { EASING_PRESETS, evaluateProperty } from "./keyframes";
import type { AnimatableProperty, Easing, Keyframe } from "./types";

/**
 * Pure helpers behind the motion graph editor: keyframe moves that keep order,
 * easing ↔ bezier conversion and the value↔handle geometry of a segment.
 */

export type Bezier = [number, number, number, number];
const LINEAR_BEZIER: Bezier = [1 / 3, 1 / 3, 2 / 3, 2 / 3];
/** Overshoot range allowed for handle values (relative to the segment's value change). */
export const HANDLE_Y_RANGE = [-1, 2] as const;

const sorted = (p: AnimatableProperty) => [...p.keyframes].sort((a, b) => a.frame - b.frame);

/** Control points equivalent to an easing (hold has none: it is a step). */
export function easingToBezier(e: Easing): Bezier | null {
  if (e.type === "hold") return null;
  if (e.type === "linear") return LINEAR_BEZIER;
  if (e.type === "bezier") return e.bezier ?? [0.25, 0.1, 0.25, 1];
  return EASING_PRESETS[e.type];
}

/** Clamps control points so time stays monotone (x ∈ [0,1]) and overshoot stays bounded. */
export function clampBezier(b: Bezier): Bezier {
  const cx = (v: number) => Math.min(1, Math.max(0, v));
  const cy = (v: number) => Math.min(HANDLE_Y_RANGE[1], Math.max(HANDLE_Y_RANGE[0], v));
  return [cx(b[0]), cy(b[1]), cx(b[2]), cy(b[3])];
}

/** Value range covering the animated curve over [0, duration), padded for display. */
export function curveRange(p: AnimatableProperty, duration: number): { min: number; max: number } {
  let min = Infinity, max = -Infinity;
  const step = Math.max(1, Math.floor(duration / 400));
  for (let f = 0; f < duration; f += step) {
    const v = evaluateProperty(p, f);
    min = Math.min(min, v);
    max = Math.max(max, v);
  }
  for (const k of p.keyframes) { min = Math.min(min, k.value); max = Math.max(max, k.value); }
  if (!Number.isFinite(min)) min = max = p.value;
  const pad = Math.max((max - min) * 0.12, Math.abs(max) * 0.05, 1e-3);
  return { min: min - pad, max: max + pad };
}

/**
 * Moves keyframe `index` (in frame order) to (frame, value). The frame is kept
 * strictly between its neighbours and inside the clip, so key order never changes.
 */
export function moveKeyframe(p: AnimatableProperty, index: number, frame: number, value: number, duration: number): AnimatableProperty {
  const keys = sorted(p);
  const k = keys[index];
  if (!k) return p;
  const lo = index > 0 ? keys[index - 1]!.frame + 1 : 0;
  const hi = index < keys.length - 1 ? keys[index + 1]!.frame - 1 : Math.max(0, duration - 1);
  const f = Math.min(hi, Math.max(lo, Math.round(frame)));
  keys[index] = { ...k, frame: f, value };
  return { ...p, keyframes: keys };
}

/** Sets the easing of the segment leaving keyframe `index`. */
export function setSegmentEasing(p: AnimatableProperty, index: number, easing: Easing): AnimatableProperty {
  const keys = sorted(p);
  if (!keys[index]) return p;
  keys[index] = { ...keys[index]!, easing };
  return { ...p, keyframes: keys };
}

/** Graph-space (frame, value) positions of the two bezier handles of segment index → index+1. */
export function segmentHandles(p: AnimatableProperty, index: number): { a: Keyframe; b: Keyframe; h1: [number, number]; h2: [number, number]; bezier: Bezier } | null {
  const keys = sorted(p);
  const a = keys[index], b = keys[index + 1];
  if (!a || !b) return null;
  const bezier = easingToBezier(a.easing);
  if (!bezier) return null;
  const df = b.frame - a.frame, dv = b.value - a.value;
  return { a, b, bezier, h1: [a.frame + bezier[0] * df, a.value + bezier[1] * dv], h2: [a.frame + bezier[2] * df, a.value + bezier[3] * dv] };
}

/**
 * Drags handle 1 or 2 of segment `index` to graph point (frame, value) and
 * stores the result as a custom bezier easing. With no value change across
 * the segment (flat), only the timing (x) of the handle can change.
 */
export function dragHandle(p: AnimatableProperty, index: number, handle: 1 | 2, frame: number, value: number): AnimatableProperty {
  const seg = segmentHandles(p, index);
  if (!seg) return p;
  const df = seg.b.frame - seg.a.frame, dv = seg.b.value - seg.a.value;
  const x = (frame - seg.a.frame) / df;
  const next: Bezier = [...seg.bezier];
  const i = handle === 1 ? 0 : 2;
  next[i] = x;
  if (Math.abs(dv) > 1e-9) next[i + 1] = (value - seg.a.value) / dv;
  return setSegmentEasing(p, index, { type: "bezier", bezier: clampBezier(next) });
}

/** Index (in frame order) of the keyframe at a frame, or -1. */
export function keyframeIndexAt(p: AnimatableProperty, frame: number): number {
  return sorted(p).findIndex((k) => k.frame === frame);
}
