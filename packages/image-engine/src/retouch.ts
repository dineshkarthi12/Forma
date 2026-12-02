import type { RetouchSpot, RgbaImage, RgbaImage16 } from "./types";

type Img = RgbaImage | RgbaImage16;
const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Edge weight of a spot at normalised distance d (d = distance / radius). */
function spotAlpha(d: number, feather: number): number {
  const inner = 1 - Math.max(0, Math.min(1, feather));
  return d <= inner ? 1 : d >= 1 ? 0 : 1 - smooth((d - inner) / Math.max(1e-6, 1 - inner));
}

/**
 * Healing correction field: the difference (target − sample) on the patch
 * border, interpolated smoothly inside by solving Laplace's equation (membrane
 * interpolation, the core of Poisson / "healing brush" blending). Solved with
 * SOR on a coarse grid, then upsampled — the field is smooth, so this is
 * accurate and fast even for large spots.
 */
function healCorrection(img: Img, tx: number, ty: number, sx: number, sy: number, r: number): { n: number; field: Float32Array } {
  const n = Math.max(9, Math.min(65, Math.ceil(r / 2) * 2 + 1)); // coarse grid size (odd)
  const W = img.width, H = img.height, d = img.data;
  const field = new Float32Array(n * n * 3);
  const fixed = new Uint8Array(n * n);
  const sample = (x: number, y: number, c: number) => {
    const xi = Math.min(W - 1, Math.max(0, Math.round(x))), yi = Math.min(H - 1, Math.max(0, Math.round(y)));
    return d[(yi * W + xi) * 4 + c]!;
  };
  // Boundary: grid cells on/outside the circle take (target − sample) averaged over a small footprint.
  const step = (2 * r) / (n - 1);
  for (let j = 0; j < n; j++)
    for (let i = 0; i < n; i++) {
      const ox = -r + i * step, oy = -r + j * step;
      const dist = Math.hypot(ox, oy);
      if (dist < r - step * 0.5) continue;
      fixed[j * n + i] = 1;
      for (let c = 0; c < 3; c++) {
        let acc = 0, k = 0;
        for (const [ax, ay] of [[0, 0], [-0.5, 0], [0.5, 0], [0, -0.5], [0, 0.5]] as const) {
          acc += sample(tx + ox + ax * step, ty + oy + ay * step, c) - sample(sx + ox + ax * step, sy + oy + ay * step, c);
          k++;
        }
        field[(j * n + i) * 3 + c] = acc / k;
      }
    }
  // Initialise interior with the mean boundary difference, then relax.
  const mean = [0, 0, 0];
  let nb = 0;
  for (let p = 0; p < n * n; p++) if (fixed[p]) { nb++; for (let c = 0; c < 3; c++) mean[c]! += field[p * 3 + c]!; }
  for (let p = 0; p < n * n; p++) if (!fixed[p]) for (let c = 0; c < 3; c++) field[p * 3 + c] = mean[c]! / Math.max(1, nb);
  const omega = 2 / (1 + Math.sin(Math.PI / n));
  for (let it = 0; it < 4 * n; it++)
    for (let j = 1; j < n - 1; j++)
      for (let i = 1; i < n - 1; i++) {
        const p = j * n + i;
        if (fixed[p]) continue;
        for (let c = 0; c < 3; c++) {
          const avg = (field[(p - 1) * 3 + c]! + field[(p + 1) * 3 + c]! + field[(p - n) * 3 + c]! + field[(p + n) * 3 + c]!) / 4;
          field[p * 3 + c] = field[p * 3 + c]! + omega * (avg - field[p * 3 + c]!);
        }
      }
  return { n, field };
}

function sampleField(f: { n: number; field: Float32Array }, fx: number, fy: number, c: number): number {
  const n = f.n;
  const x = Math.min(n - 1, Math.max(0, fx)), y = Math.min(n - 1, Math.max(0, fy));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(n - 1, x0 + 1), y1 = Math.min(n - 1, y0 + 1);
  const tx = x - x0, ty = y - y0, F = f.field;
  return (F[(y0 * n + x0) * 3 + c]! * (1 - tx) + F[(y0 * n + x1) * 3 + c]! * tx) * (1 - ty)
    + (F[(y1 * n + x0) * 3 + c]! * (1 - tx) + F[(y1 * n + x1) * 3 + c]! * tx) * ty;
}

const cache = new WeakMap<Img, { key: string; out: Img }>();

/**
 * Applies heal/clone spots to a source image (non-destructively: returns a new
 * image; the last result per source is cached, so re-rendering other
 * adjustments costs nothing). Spots apply in order, each reading the result of
 * the previous ones.
 */
export function applyRetouch<T extends Img>(src: T, spots: RetouchSpot[]): T {
  if (!spots.length) return src;
  const key = JSON.stringify(spots);
  const hit = cache.get(src);
  if (hit && hit.key === key) return hit.out as T;
  const W = src.width, H = src.height;
  const wide = src.data instanceof Uint16Array;
  const max = wide ? 65535 : 255;
  const data = (wide ? new Uint16Array(src.data) : new Uint8ClampedArray(src.data)) as T["data"];
  const img = { width: W, height: H, data } as T;
  const S = Math.min(W, H);
  for (const s of spots) {
    if (s.opacity <= 0) continue;
    const r = Math.max(1, s.radius * S);
    const tx = s.x * W, ty = s.y * H, sx = s.sx * W, sy = s.sy * H;
    const corr = s.mode === "heal" ? healCorrection(img, tx, ty, sx, sy, r) : null;
    const x0 = Math.max(0, Math.floor(tx - r)), x1 = Math.min(W - 1, Math.ceil(tx + r));
    const y0 = Math.max(0, Math.floor(ty - r)), y1 = Math.min(H - 1, Math.ceil(ty + r));
    // Snapshot just the region covering sample + target, so overlapping areas don't smear.
    const bx0 = Math.max(0, Math.min(x0, Math.floor(sx - r) - 1)), bx1 = Math.min(W - 1, Math.max(x1, Math.ceil(sx + r) + 1));
    const by0 = Math.max(0, Math.min(y0, Math.floor(sy - r) - 1)), by1 = Math.min(H - 1, Math.max(y1, Math.ceil(sy + r) + 1));
    const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
    const snap = new Float32Array(bw * bh * 3);
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        const i = ((by0 + y) * W + bx0 + x) * 4, o = (y * bw + x) * 3;
        snap[o] = data[i]!; snap[o + 1] = data[i + 1]!; snap[o + 2] = data[i + 2]!;
      }
    const gstep = corr ? (2 * r) / (corr.n - 1) : 1;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const ox = x + 0.5 - tx, oy = y + 0.5 - ty;
        const a = spotAlpha(Math.hypot(ox, oy) / r, s.feather) * s.opacity;
        if (a <= 0) continue;
        // bilinear sample at the offset position (snapshot-local coordinates)
        const px = Math.min(W - 1, Math.max(0, sx + ox - 0.5)) - bx0, py = Math.min(H - 1, Math.max(0, sy + oy - 0.5)) - by0;
        const ix = Math.max(0, Math.min(bw - 1, Math.floor(px))), iy = Math.max(0, Math.min(bh - 1, Math.floor(py)));
        const jx = Math.min(bw - 1, ix + 1), jy = Math.min(bh - 1, iy + 1);
        const fx = Math.max(0, Math.min(1, px - ix)), fy = Math.max(0, Math.min(1, py - iy));
        const o = (y * W + x) * 4, t = ((y - by0) * bw + (x - bx0)) * 3;
        for (let c = 0; c < 3; c++) {
          const v = (snap[(iy * bw + ix) * 3 + c]! * (1 - fx) + snap[(iy * bw + jx) * 3 + c]! * fx) * (1 - fy)
            + (snap[(jy * bw + ix) * 3 + c]! * (1 - fx) + snap[(jy * bw + jx) * 3 + c]! * fx) * fy;
          const healed = corr ? v + sampleField(corr, (ox + r) / gstep, (oy + r) / gstep, c) : v;
          const out = snap[t + c]! + (healed - snap[t + c]!) * a;
          data[o + c] = out <= 0 ? 0 : out >= max ? max : wide ? Math.round(out) : out;
        }
      }
  }
  cache.set(src, { key, out: img });
  return img;
}

/**
 * Picks a sample location for a heal/clone spot: searches rings around the
 * target for the patch whose border best matches the target's border (so the
 * texture continues), avoiding the image edge.
 */
export function findRetouchSource(img: Img, x: number, y: number, radius: number): { sx: number; sy: number } {
  const W = img.width, H = img.height, S = Math.min(W, H), d = img.data;
  const r = Math.max(2, radius * S);
  const tx = x * W, ty = y * H;
  const ring: Array<[number, number]> = [];
  for (let k = 0; k < 32; k++) {
    const t = (k / 32) * Math.PI * 2;
    ring.push([Math.cos(t) * r * 1.05, Math.sin(t) * r * 1.05]);
  }
  const at = (px: number, py: number, c: number) => d[(Math.min(H - 1, Math.max(0, Math.round(py))) * W + Math.min(W - 1, Math.max(0, Math.round(px)))) * 4 + c]!;
  const target = ring.map(([ox, oy]) => [0, 1, 2].map((c) => at(tx + ox, ty + oy, c)));
  let best = { cost: Infinity, sx: x, sy: Math.min(1, y + (2.5 * r) / H) };
  for (const dist of [2.2, 3, 4.2]) {
    for (let k = 0; k < 24; k++) {
      const t = (k / 24) * Math.PI * 2;
      const cx = tx + Math.cos(t) * r * dist, cy = ty + Math.sin(t) * r * dist;
      if (cx - r < 0 || cy - r < 0 || cx + r > W || cy + r > H) continue;
      let cost = 0;
      for (let i = 0; i < ring.length; i++)
        for (let c = 0; c < 3; c++) cost += Math.abs(at(cx + ring[i]![0], cy + ring[i]![1], c) - target[i]![c]!);
      cost *= 1 + 0.05 * dist; // prefer nearer samples on ties
      if (cost < best.cost) best = { cost, sx: cx / W, sy: cy / H };
    }
  }
  return { sx: best.sx, sy: best.sy };
}

export const MAX_RETOUCH_SPOTS = 200;
const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** Validates untrusted retouch data. */
export function normalizeRetouch(raw: unknown): RetouchSpot[] {
  if (!Array.isArray(raw)) return [];
  return (raw as unknown[])
    .filter((r): r is Partial<RetouchSpot> => !!r && typeof r === "object" && !Array.isArray(r))
    .slice(0, MAX_RETOUCH_SPOTS)
    .map((r, i) => ({
      id: typeof r.id === "string" && r.id.length <= 40 ? r.id : `R${i}`,
      mode: r.mode === "clone" ? "clone" : "heal",
      x: num(r.x, 0, 1, 0.5), y: num(r.y, 0, 1, 0.5),
      sx: num(r.sx, 0, 1, 0.5), sy: num(r.sy, 0, 1, 0.5),
      radius: num(r.radius, 0.002, 0.25, 0.03),
      feather: num(r.feather, 0, 1, 0.5),
      opacity: num(r.opacity, 0, 1, 1),
    }));
}
