/** A curve control point; x and y in 0–1. */
export interface CurvePoint {
  x: number;
  y: number;
}

export const IDENTITY_CURVE: CurvePoint[] = [
  { x: 0, y: 0 },
  { x: 1, y: 1 },
];

/**
 * Monotone cubic (Fritsch–Carlson) interpolation through the control points.
 * Monotone so curves never overshoot and invert tones between points.
 * Returns a function evaluating the curve at x ∈ [0,1].
 */
export function monotoneCurve(points: CurvePoint[]): (x: number) => number {
  const pts = [...points].sort((a, b) => a.x - b.x).filter((p, i, a) => i === 0 || p.x > a[i - 1]!.x);
  if (pts.length === 0) return (x) => x;
  if (pts.length === 1) return () => pts[0]!.y;
  const n = pts.length;
  const xs = pts.map((p) => p.x);
  const ys = pts.map((p) => p.y);
  const d: number[] = [];
  const m: number[] = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1]! - ys[i]!) / (xs[i + 1]! - xs[i]!));
  m[0] = d[0]!;
  m[n - 1] = d[n - 2]!;
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1]! * d[i]! <= 0 ? 0 : (d[i - 1]! + d[i]!) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i]! / d[i]!;
    const b = m[i + 1]! / d[i]!;
    const s = a * a + b * b;
    if (s > 9) {
      const t = 3 / Math.sqrt(s);
      m[i] = t * a * d[i]!;
      m[i + 1] = t * b * d[i]!;
    }
  }
  return (x: number) => {
    if (x <= xs[0]!) return ys[0]!;
    if (x >= xs[n - 1]!) return ys[n - 1]!;
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (xs[mid]! > x) hi = mid;
      else lo = mid;
    }
    const h = xs[hi]! - xs[lo]!;
    const t = (x - xs[lo]!) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * ys[lo]! +
      (t3 - 2 * t2 + t) * h * m[lo]! +
      (-2 * t3 + 3 * t2) * ys[hi]! +
      (t3 - t2) * h * m[hi]!
    );
  };
}

/** Bakes a curve into a lookup table of `size` entries (for per-pixel speed). */
export function bakeCurve(points: CurvePoint[], size = 1024): Float32Array {
  const f = monotoneCurve(points);
  const lut = new Float32Array(size);
  for (let i = 0; i < size; i++) lut[i] = f(i / (size - 1));
  return lut;
}

export function sampleBaked(lut: Float32Array, x: number): number {
  const n = lut.length - 1;
  if (x <= 0) return lut[0]!;
  if (x >= 1) return lut[n]!;
  const p = x * n;
  const i = p | 0;
  const f = p - i;
  return lut[i]! * (1 - f) + lut[i + 1]! * f;
}

export function isIdentityCurve(points: CurvePoint[]): boolean {
  return points.every((p) => Math.abs(p.x - p.y) < 1e-6);
}

/**
 * Hue curves: control points where x is hue (0–1, wrapping) and y is the
 * adjustment (0.5 = none). Evaluated periodically so red wraps correctly.
 */
export function hueCurve(points: CurvePoint[]): (hue: number) => number {
  if (points.length === 0) return () => 0.5;
  const sorted = [...points].sort((a, b) => a.x - b.x);
  const first = sorted[0]!;
  const last = sorted[sorted.length - 1]!;
  const wrapped = [{ x: last.x - 1, y: last.y }, ...sorted, { x: first.x + 1, y: first.y }];
  const f = monotoneCurve(wrapped);
  return (h) => f(((h % 1) + 1) % 1);
}
