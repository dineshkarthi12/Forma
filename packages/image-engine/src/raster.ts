/**
 * Exact-area anti-aliased polygon rasterizer (signed-area accumulation, as in
 * font-rs / stb_truetype). Coverage = |winding area| clamped to 1, so holes in
 * glyphs (opposite winding) and stroke rings (outer − inner) come out right.
 */
export class CoverageRaster {
  readonly acc: Float32Array;
  readonly stride: number;
  constructor(readonly w: number, readonly h: number) {
    this.stride = w + 2; // padding columns absorb area right of the raster
    this.acc = new Float32Array(this.stride * h);
  }

  line(px0: number, py0: number, px1: number, py1: number) {
    const { w, h, acc, stride } = this;
    if (py0 === py1) return;
    let dir = 1, x0 = px0, y0 = py0, x1 = px1, y1 = py1;
    if (y0 > y1) { dir = -1; [x0, y0, x1, y1] = [x1, y1, x0, y0]; }
    // Clip horizontally: area left of the raster accumulates in column 0; right of it is ignored.
    const cx = (x: number) => (x < 0 ? 0 : x > w ? w : x);
    const dxdy = (x1 - x0) / (y1 - y0);
    let x = x0;
    if (y0 < 0) x -= y0 * dxdy;
    const yStart = Math.max(0, Math.floor(y0)), yEnd = Math.min(h, Math.ceil(y1));
    for (let y = yStart; y < yEnd; y++) {
      const ls = y * stride;
      const dy = Math.min(y + 1, y1) - Math.max(y, y0);
      const xnext = x + dxdy * dy;
      const d = dy * dir;
      let xa = cx(x), xb = cx(xnext);
      if (xa > xb) [xa, xb] = [xb, xa];
      const x0f = Math.floor(xa), x0i = x0f | 0;
      const x1c = Math.ceil(xb), x1i = x1c | 0;
      if (x1i <= x0i + 1) {
        const xmf = 0.5 * (cx(x) + cx(xnext)) - x0f;
        acc[ls + x0i] = acc[ls + x0i]! + d - d * xmf;
        acc[ls + x0i + 1] = acc[ls + x0i + 1]! + d * xmf;
      } else {
        const s = 1 / (xb - xa);
        const fx0 = xa - x0f;
        const a0 = 0.5 * s * (1 - fx0) * (1 - fx0);
        const fx1 = xb - x1c + 1;
        const am = 0.5 * s * fx1 * fx1;
        acc[ls + x0i] = acc[ls + x0i]! + d * a0;
        if (x1i === x0i + 2) acc[ls + x0i + 1] = acc[ls + x0i + 1]! + d * (1 - a0 - am);
        else {
          const a1 = s * (1.5 - fx0);
          acc[ls + x0i + 1] = acc[ls + x0i + 1]! + d * (a1 - a0);
          for (let xi = x0i + 2; xi < x1i - 1; xi++) acc[ls + xi] = acc[ls + xi]! + d * s;
          const a2 = a1 + (x1i - x0i - 3) * s;
          acc[ls + x1i - 1] = acc[ls + x1i - 1]! + d * (1 - a2 - am);
        }
        acc[ls + x1i] = acc[ls + x1i]! + d * am;
      }
      x = xnext;
    }
  }

  polygon(pts: Array<[number, number]>, dx = 0, dy = 0) {
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
      this.line(a[0] + dx, a[1] + dy, b[0] + dx, b[1] + dy);
    }
  }

  /** Resolves accumulated area into per-pixel coverage (0–1). */
  coverage(): Float32Array {
    const { w, h, acc, stride } = this;
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      let s = 0;
      for (let x = 0; x < w; x++) {
        s += acc[y * stride + x]!;
        const v = Math.abs(s);
        out[y * w + x] = v > 1 ? 1 : v;
      }
    }
    return out;
  }
}

export type Poly = Array<[number, number]>;

/** Ellipse (or circle) polygon, counter-clockwise in screen space when `reverse`. */
export function ellipsePoly(cx: number, cy: number, rx: number, ry: number, rot = 0, reverse = false): Poly {
  const n = Math.max(24, Math.min(512, Math.ceil(Math.sqrt(Math.max(rx, ry)) * 10)));
  const c = Math.cos(rot), s = Math.sin(rot);
  const out: Poly = [];
  for (let i = 0; i < n; i++) {
    const t = ((reverse ? n - i : i) / n) * Math.PI * 2;
    const x = rx * Math.cos(t), y = ry * Math.sin(t);
    out.push([cx + x * c - y * s, cy + x * s + y * c]);
  }
  return out;
}

/** Rounded rectangle polygon centred at (cx, cy). */
export function rectPoly(cx: number, cy: number, w: number, h: number, radius: number, rot = 0, reverse = false): Poly {
  const r = Math.max(0, Math.min(radius, w / 2, h / 2));
  const pts: Poly = [];
  const corner = (ox: number, oy: number, a0: number) => {
    if (r <= 0) { pts.push([ox, oy]); return; }
    const n = Math.max(2, Math.ceil(Math.sqrt(r) * 3));
    const ccx = ox - Math.sign(ox) * r, ccy = oy - Math.sign(oy) * r;
    for (let i = 0; i <= n; i++) {
      const t = a0 + (i / n) * (Math.PI / 2);
      pts.push([ccx + r * Math.cos(t), ccy + r * Math.sin(t)]);
    }
  };
  corner(w / 2, h / 2, 0);
  corner(-w / 2, h / 2, Math.PI / 2);
  corner(-w / 2, -h / 2, Math.PI);
  corner(w / 2, -h / 2, (3 * Math.PI) / 2);
  const c = Math.cos(rot), s = Math.sin(rot);
  const out = pts.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c] as [number, number]);
  return reverse ? out.reverse() : out;
}

/** Thick line segment as a quad. */
export function segmentPoly(x0: number, y0: number, x1: number, y1: number, width: number): Poly {
  const len = Math.hypot(x1 - x0, y1 - y0) || 1;
  const nx = (-(y1 - y0) / len) * (width / 2), ny = ((x1 - x0) / len) * (width / 2);
  return [[x0 + nx, y0 + ny], [x1 + nx, y1 + ny], [x1 - nx, y1 - ny], [x0 - nx, y0 - ny]];
}

/** Polygon signed area (positive = clockwise in screen space, y down). */
export function polyArea(p: Poly): number {
  let a = 0;
  for (let i = 0; i < p.length; i++) {
    const [x0, y0] = p[i]!, [x1, y1] = p[(i + 1) % p.length]!;
    a += x0 * y1 - x1 * y0;
  }
  return a / 2;
}
