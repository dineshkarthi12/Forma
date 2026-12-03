import { linearToSrgb, srgbToLinear } from "@forma/color-engine";
import { orientedSize } from "./geometry";
import { BLEND_MODES, type BlendMode, type BrushStroke, type LayerAdjust, type LayerMask, type PhotoEdit, type PhotoLayer, type RgbaImage } from "./types";

// ── coordinates ──────────────────────────────────────────────────────

type Geometry = PhotoEdit["geometry"];

/** Normalised output point (0–1 of the cropped result) → normalised source point. Mirrors renderGeometry. */
export function outputToSource(g: Geometry, srcW: number, srcH: number, ox: number, oy: number): [number, number] {
  const { width: OW, height: OH } = orientedSize(srcW, srcH, g.orientation);
  let px = (g.crop.x + ox * g.crop.w) * OW;
  let py = (g.crop.y + oy * g.crop.h) * OH;
  const t = (-g.straighten * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t);
  const dx = px - OW / 2, dy = py - OH / 2;
  px = OW / 2 + dx * cos - dy * sin;
  py = OH / 2 + dx * sin + dy * cos;
  if (g.flipH) px = OW - px;
  if (g.flipV) py = OH - py;
  let qx = px, qy = py;
  if (g.orientation === 90) { qx = py; qy = srcH - px; }
  else if (g.orientation === 180) { qx = srcW - px; qy = srcH - py; }
  else if (g.orientation === 270) { qx = srcW - py; qy = px; }
  return [qx / srcW, qy / srcH];
}

/** Inverse of outputToSource: where a source point appears in the (normalised) output. */
export function sourceToOutput(g: Geometry, srcW: number, srcH: number, u: number, v: number): [number, number] {
  const { width: OW, height: OH } = orientedSize(srcW, srcH, g.orientation);
  const qx = u * srcW, qy = v * srcH;
  let px = qx, py = qy;
  if (g.orientation === 90) { px = srcH - qy; py = qx; }
  else if (g.orientation === 180) { px = srcW - qx; py = srcH - qy; }
  else if (g.orientation === 270) { px = qy; py = srcW - qx; }
  if (g.flipH) px = OW - px;
  if (g.flipV) py = OH - py;
  const t = (g.straighten * Math.PI) / 180, cos = Math.cos(t), sin = Math.sin(t);
  const dx = px - OW / 2, dy = py - OH / 2;
  px = OW / 2 + dx * cos - dy * sin;
  py = OH / 2 + dx * sin + dy * cos;
  return [(px / OW - g.crop.x) / g.crop.w, (py / OH - g.crop.y) / g.crop.h];
}

// ── masks ────────────────────────────────────────────────────────────

const smooth = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** Coverage of a soft disc at normalised distance d (d = distance / radius). */
const falloff = (d: number, feather: number) => {
  const inner = 1 - feather;
  return d <= inner ? 1 : d >= 1 ? 0 : 1 - smooth((d - inner) / Math.max(1e-6, feather));
};

interface Metric { ax: number; ay: number } // source-normalised → short-edge units
const metric = (srcW: number, srcH: number): Metric => {
  const s = Math.min(srcW, srcH);
  return { ax: srcW / s, ay: srcH / s };
};

/** Base shape value at a source point (no strokes / invert / range). */
function shapeAt(m: LayerMask, u: number, v: number, k: Metric): number {
  if (m.kind === "full") return 1;
  if (m.kind === "brush") return 0;
  if (m.kind === "linear") {
    const { x0, y0, x1, y1 } = m.linear;
    const bx = (x1 - x0) * k.ax, by = (y1 - y0) * k.ay;
    const len2 = bx * bx + by * by;
    if (len2 < 1e-12) return 1;
    const t = ((u - x0) * k.ax * bx + (v - y0) * k.ay * by) / len2;
    return 1 - smooth(t);
  }
  const r = m.radial;
  const a = (r.angle * Math.PI) / 180, cos = Math.cos(a), sin = Math.sin(a);
  const dx = (u - r.cx) * k.ax, dy = (v - r.cy) * k.ay;
  const lx = dx * cos + dy * sin, ly = -dx * sin + dy * cos;
  const d = Math.sqrt((lx / Math.max(1e-6, r.rx)) ** 2 + (ly / Math.max(1e-6, r.ry)) ** 2);
  return falloff(d, r.feather);
}

/**
 * Rasterises a mask with brush strokes on a grid in source space (strokes are
 * order-dependent, so the base shape is evaluated on the same grid). Each
 * stroke's coverage is the max over its segments (no dab build-up), then
 * composited: add → m + c·(1 − m), erase → m·(1 − c).
 */
function rasterMask(m: LayerMask, srcW: number, srcH: number, longEdge: number) {
  const k = metric(srcW, srcH);
  const L = Math.max(srcW, srcH);
  const gw = Math.max(2, Math.round((longEdge * srcW) / L));
  const gh = Math.max(2, Math.round((longEdge * srcH) / L));
  const grid = new Float32Array(gw * gh);
  if (m.kind === "full") grid.fill(1);
  else if (m.kind !== "brush") for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) grid[y * gw + x] = shapeAt(m, (x + 0.5) / gw, (y + 0.5) / gh, k);
  const cov = new Float32Array(gw * gh);
  const pxPerUnit = gw / k.ax; // grid pixels per short-edge unit
  for (const s of m.strokes) {
    const r = Math.max(0.5, s.size * pxPerUnit);
    const pts = s.points;
    let bx0 = gw, by0 = gh, bx1 = -1, by1 = -1;
    const n = pts.length >> 1;
    for (let i = 0; i < n; i++) {
      const ax = pts[i * 2]! * gw, ay = pts[i * 2 + 1]! * gh;
      const j = Math.min(n - 1, i + 1);
      const cx = pts[j * 2]! * gw, cy = pts[j * 2 + 1]! * gh;
      const x0 = Math.max(0, Math.floor(Math.min(ax, cx) - r)), x1 = Math.min(gw - 1, Math.ceil(Math.max(ax, cx) + r));
      const y0 = Math.max(0, Math.floor(Math.min(ay, cy) - r)), y1 = Math.min(gh - 1, Math.ceil(Math.max(ay, cy) + r));
      const sx = cx - ax, sy = cy - ay, sl = sx * sx + sy * sy;
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const px = x + 0.5 - ax, py = y + 0.5 - ay;
          const t = sl > 0 ? Math.max(0, Math.min(1, (px * sx + py * sy) / sl)) : 0;
          const ex = px - t * sx, ey = py - t * sy;
          const d2 = ex * ex + ey * ey;
          if (d2 >= r * r) continue;
          const d = Math.sqrt(d2) / r;
          const c = falloff(d, s.feather) * s.flow;
          const o = y * gw + x;
          if (c > cov[o]!) cov[o] = c;
        }
      bx0 = Math.min(bx0, x0); by0 = Math.min(by0, y0); bx1 = Math.max(bx1, x1); by1 = Math.max(by1, y1);
    }
    for (let y = by0; y <= by1; y++)
      for (let x = bx0; x <= bx1; x++) {
        const o = y * gw + x, c = cov[o]!;
        if (c === 0) continue;
        grid[o] = s.erase ? grid[o]! * (1 - c) : grid[o]! + c * (1 - grid[o]!);
        cov[o] = 0;
      }
  }
  return { grid, gw, gh };
}

function sampleGrid(g: { grid: Float32Array; gw: number; gh: number }, u: number, v: number): number {
  const fx = Math.min(g.gw - 1, Math.max(0, u * g.gw - 0.5)), fy = Math.min(g.gh - 1, Math.max(0, v * g.gh - 0.5));
  const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(g.gw - 1, x0 + 1), y1 = Math.min(g.gh - 1, y0 + 1);
  const tx = fx - x0, ty = fy - y0, G = g.grid, W = g.gw;
  return (G[y0 * W + x0]! * (1 - tx) + G[y0 * W + x1]! * tx) * (1 - ty) + (G[y1 * W + x0]! * (1 - tx) + G[y1 * W + x1]! * tx) * ty;
}

const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;

/**
 * Per-output-pixel mask (0–1) for a layer over a rendered RGB buffer (encoded,
 * 0–1, used for the luminance range). `rgb` may be null when no range is used.
 */
export function layerMask(mask: LayerMask, g: Geometry, srcW: number, srcH: number, outW: number, outH: number, rgb: Float32Array | null): Float32Array {
  const out = new Float32Array(outW * outH);
  const k = metric(srcW, srcH);
  // Brush masks are rasterised at half the output resolution (bilinear-sampled; strokes are soft-edged).
  const raster = mask.strokes.length ? rasterMask(mask, srcW, srcH, Math.min(2048, Math.max(512, Math.ceil(Math.max(outW, outH) / 2)))) : null;
  const rg = mask.range;
  // The geometry is affine: solve output → source once instead of per pixel.
  const [c0, c1] = outputToSource(g, srcW, srcH, 0, 0);
  const [ax0, ay0] = outputToSource(g, srcW, srcH, 1, 0);
  const [bx0, by0] = outputToSource(g, srcW, srcH, 0, 1);
  const ux = (ax0 - c0) / outW, vx = (ay0 - c1) / outW, uy = (bx0 - c0) / outH, vy = (by0 - c1) / outH;
  for (let y = 0; y < outH; y++)
    for (let x = 0; x < outW; x++) {
      const u = c0 + (x + 0.5) * ux + (y + 0.5) * uy, v = c1 + (x + 0.5) * vx + (y + 0.5) * vy;
      let m = raster ? sampleGrid(raster, u, v) : shapeAt(mask, u, v, k);
      if (mask.invert) m = 1 - m;
      const p = y * outW + x;
      if (rg.enabled && rgb && m > 0) {
        const Y = luma(rgb[p * 3]!, rgb[p * 3 + 1]!, rgb[p * 3 + 2]!);
        const f = Math.max(1e-3, rg.feather);
        m *= Y < rg.min ? smooth(1 - (rg.min - Y) / f) : Y > rg.max ? smooth(1 - (Y - rg.max) / f) : 1;
      }
      out[p] = m;
    }
  return out;
}

// ── adjustments & blending ───────────────────────────────────────────

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

// Interpolated transfer tables (|error| < 1e-5) instead of pow per channel.
const DEC_N = 4096, ENC_N = 16384;
let DEC: Float32Array | null = null, ENC: Float32Array | null = null;
function tables() {
  if (!DEC) {
    DEC = new Float32Array(DEC_N + 2);
    for (let i = 0; i <= DEC_N; i++) DEC[i] = srgbToLinear(i / DEC_N);
    DEC[DEC_N + 1] = DEC[DEC_N]!;
    ENC = new Float32Array(ENC_N + 2);
    for (let i = 0; i <= ENC_N; i++) ENC[i] = linearToSrgb(i / ENC_N);
    ENC[ENC_N + 1] = ENC[ENC_N]!;
  }
}
const lerpT = (t: Float32Array, n: number, v: number) => {
  const f = clamp01(v) * n, i = f | 0;
  return t[i]! + (t[i + 1]! - t[i]!) * (f - i);
};
const toLin = (v: number) => lerpT(DEC!, DEC_N, v);
const toEnc = (v: number) => lerpT(ENC!, ENC_N, v);

/** Local adjustment of one encoded sRGB pixel (in place into `o`). */
function adjustPixel(a: LayerAdjust, r: number, g: number, b: number, o: Float32Array) {
  // exposure and white balance in linear light
  const ev = Math.pow(2, a.exposure);
  // temperature: warm raises red / lowers blue; tint: + is magenta (less green)
  const T = a.temperature / 100, Tn = a.tint / 100;
  const wr = 1 + 0.25 * T + 0.04 * Tn;
  const wg = 1 - 0.12 * Tn;
  const wb = 1 - 0.25 * T + 0.04 * Tn;
  let R = toEnc(toLin(r) * ev * wr);
  let G = toEnc(toLin(g) * ev * wg);
  let B = toEnc(toLin(b) * ev * wb);
  // tone in encoded space
  let Y = luma(R, G, B);
  const hl = (a.highlights / 100) * 0.25 * smooth((Y - 0.5) / 0.5);
  const sh = (a.shadows / 100) * 0.25 * (1 - smooth(Y / 0.5));
  R += hl + sh; G += hl + sh; B += hl + sh;
  const c = 1 + a.contrast / 100;
  R = 0.5 + (R - 0.5) * c; G = 0.5 + (G - 0.5) * c; B = 0.5 + (B - 0.5) * c;
  Y = luma(R, G, B);
  const s = 1 + a.saturation / 100;
  o[0] = clamp01(Y + (R - Y) * s);
  o[1] = clamp01(Y + (G - Y) * s);
  o[2] = clamp01(Y + (B - Y) * s);
}

// W3C compositing: non-separable helpers
function setLum(r: number, g: number, b: number, l: number, o: Float32Array) {
  const d = l - luma(r, g, b);
  r += d; g += d; b += d;
  const L = luma(r, g, b), n = Math.min(r, g, b), x = Math.max(r, g, b);
  if (n < 0) { r = L + ((r - L) * L) / (L - n); g = L + ((g - L) * L) / (L - n); b = L + ((b - L) * L) / (L - n); }
  if (x > 1) { r = L + ((r - L) * (1 - L)) / (x - L); g = L + ((g - L) * (1 - L)) / (x - L); b = L + ((b - L) * (1 - L)) / (x - L); }
  o[0] = r; o[1] = g; o[2] = b;
}

const softLight = (b: number, s: number) => {
  if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b);
  const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b);
  return b + (2 * s - 1) * (d - b);
};

/** Blends layer colour (lr, lg, lb) over base (br, bg, bb) with a W3C blend mode. */
export function blendPixel(mode: BlendMode, br: number, bg: number, bb: number, lr: number, lg: number, lb: number, o: Float32Array) {
  switch (mode) {
    case "multiply": o[0] = br * lr; o[1] = bg * lg; o[2] = bb * lb; return;
    case "screen": o[0] = 1 - (1 - br) * (1 - lr); o[1] = 1 - (1 - bg) * (1 - lg); o[2] = 1 - (1 - bb) * (1 - lb); return;
    case "overlay": {
      const ov = (b: number, s: number) => (b <= 0.5 ? 2 * b * s : 1 - 2 * (1 - b) * (1 - s));
      o[0] = ov(br, lr); o[1] = ov(bg, lg); o[2] = ov(bb, lb); return;
    }
    case "softLight": o[0] = softLight(br, lr); o[1] = softLight(bg, lg); o[2] = softLight(bb, lb); return;
    case "color": return setLum(lr, lg, lb, luma(br, bg, bb), o);
    case "luminosity": return setLum(br, bg, bb, luma(lr, lg, lb), o);
    default: o[0] = lr; o[1] = lg; o[2] = lb;
  }
}

function hexRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const n = m ? parseInt(m[1]!, 16) : 0;
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * Applies visible layers, bottom to top, to an encoded RGB buffer (in place).
 * `srcW/srcH` are the dimensions of the image the geometry was applied to
 * (only its aspect matters, so proxies and full resolution agree).
 */
export function applyLayers(rgb: Float32Array, outW: number, outH: number, edit: PhotoEdit, srcW: number, srcH: number, images?: Record<string, RgbaImage>): void {
  const layers = (edit.layers ?? []).filter((l) => l.visible && l.opacity > 0 && (l.kind !== "image" || (!!l.image && !!images?.[l.image.assetId])));
  if (!layers.length) return;
  tables();
  const L = new Float32Array(3), C = new Float32Array(3);
  for (const layer of layers) {
    const mask = layerMask(layer.mask, edit.geometry, srcW, srcH, outW, outH, layer.mask.range.enabled ? rgb : null);
    const fill = layer.kind === "fill" ? hexRgb(layer.color) : null;
    const pic = layer.kind === "image" ? imageSampler(layer, images![layer.image!.assetId]!, edit.geometry, srcW, srcH, outW, outH) : null;
    const n = outW * outH;
    for (let p = 0; p < n; p++) {
      let w = mask[p]! * layer.opacity;
      if (w <= 0) continue;
      const br = rgb[p * 3]!, bg = rgb[p * 3 + 1]!, bb = rgb[p * 3 + 2]!;
      if (pic) {
        const a = pic(p, L);
        if (a <= 0) continue;
        w *= a;
      } else if (fill) { L[0] = fill[0]; L[1] = fill[1]; L[2] = fill[2]; } else adjustPixel(layer.adjust, br, bg, bb, L);
      blendPixel(layer.blend, br, bg, bb, L[0]!, L[1]!, L[2]!, C);
      rgb[p * 3] = br + (clamp01(C[0]!) - br) * w;
      rgb[p * 3 + 1] = bg + (clamp01(C[1]!) - bg) * w;
      rgb[p * 3 + 2] = bb + (clamp01(C[2]!) - bb) * w;
    }
  }
}

/**
 * Per-output-pixel sampler for an image layer: maps the output pixel to source
 * coordinates (affine, like masks), then into the placed picture (rotation,
 * width in short-edge units). Writes encoded RGB into `o`, returns its alpha.
 */
function imageSampler(layer: PhotoLayer, img: RgbaImage, g: Geometry, srcW: number, srcH: number, outW: number, outH: number) {
  const im = layer.image!;
  const k = metric(srcW, srcH);
  const [c0, c1] = outputToSource(g, srcW, srcH, 0, 0);
  const [ax0, ay0] = outputToSource(g, srcW, srcH, 1, 0);
  const [bx0, by0] = outputToSource(g, srcW, srcH, 0, 1);
  const ux = (ax0 - c0) / outW, vx = (ay0 - c1) / outW, uy = (bx0 - c0) / outH, vy = (by0 - c1) / outH;
  const r = (-im.rotation * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
  const w = Math.max(1e-6, im.width), h = (w * img.height) / img.width;
  const IW = img.width, IH = img.height, d = img.data;
  return (p: number, o: Float32Array): number => {
    const x = (p % outW) + 0.5, y = Math.floor(p / outW) + 0.5;
    const dx = (c0 + x * ux + y * uy - im.x) * k.ax, dy = (c1 + x * vx + y * vy - im.y) * k.ay;
    const lx = dx * cos - dy * sin, ly = dx * sin + dy * cos;
    const fx = (lx / w + 0.5) * IW - 0.5, fy = (ly / h + 0.5) * IH - 0.5;
    if (fx < -0.5 || fy < -0.5 || fx > IW - 0.5 || fy > IH - 0.5) return 0;
    const x0 = Math.max(0, Math.min(IW - 1, Math.floor(fx))), y0 = Math.max(0, Math.min(IH - 1, Math.floor(fy)));
    const x1 = Math.min(IW - 1, x0 + 1), y1 = Math.min(IH - 1, y0 + 1);
    const tx = Math.max(0, Math.min(1, fx - x0)), ty = Math.max(0, Math.min(1, fy - y0));
    const i00 = (y0 * IW + x0) * 4, i10 = (y0 * IW + x1) * 4, i01 = (y1 * IW + x0) * 4, i11 = (y1 * IW + x1) * 4;
    const bl = (c: number) => ((d[i00 + c]! * (1 - tx) + d[i10 + c]! * tx) * (1 - ty) + (d[i01 + c]! * (1 - tx) + d[i11 + c]! * tx) * ty) / 255;
    o[0] = bl(0); o[1] = bl(1); o[2] = bl(2);
    return bl(3);
  };
}

/** Image-layer corners in source coordinates (for on-canvas handles). */
export function imageLayerCorners(layer: PhotoLayer, imgAspect: number, srcW: number, srcH: number): Array<[number, number]> {
  const im = layer.image;
  if (!im) return [];
  const k = metric(srcW, srcH);
  const w = im.width, h = w / imgAspect;
  const r = (im.rotation * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r);
  return ([[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]] as const).map(([lx, ly]) => [im.x + (lx * cos - ly * sin) / k.ax, im.y + (lx * sin + ly * cos) / k.ay]);
}

// ── construction & validation ────────────────────────────────────────

export const NEUTRAL_LAYER_ADJUST: LayerAdjust = { exposure: 0, contrast: 0, highlights: 0, shadows: 0, temperature: 0, tint: 0, saturation: 0 };
export const MAX_LAYERS = 16;
const MAX_STROKES = 300;
const MAX_POINTS = 4000; // per stroke (×2 numbers)
/** Brush points allowed per mask (keeps project documents well under the API's body limit). */
export const MAX_MASK_POINTS = 20000;

/** Number of brush points in a mask. */
export const maskPointCount = (m: LayerMask) => m.strokes.reduce((n, s) => n + (s.points.length >> 1), 0);

export function defaultMask(kind: LayerMask["kind"] = "full"): LayerMask {
  return {
    kind,
    linear: { x0: 0.5, y0: 0.15, x1: 0.5, y1: 0.55 },
    radial: { cx: 0.5, cy: 0.5, rx: 0.35, ry: 0.35, angle: 0, feather: 0.5 },
    strokes: [],
    invert: false,
    range: { enabled: false, min: 0, max: 1, feather: 0.1 },
  };
}

export function createLayer(kind: PhotoLayer["kind"], maskKind: LayerMask["kind"], name?: string): PhotoLayer {
  const id = `L${Math.random().toString(36).slice(2, 10)}`;
  return {
    id,
    name: name ?? (kind === "fill" ? "Colour fill" : kind === "image" ? "Image" : { full: "Adjustment", linear: "Linear gradient", radial: "Radial gradient", brush: "Brush" }[maskKind]),
    kind, visible: true, opacity: kind === "fill" ? 0.5 : 1, blend: kind === "fill" ? "softLight" : "normal",
    adjust: { ...NEUTRAL_LAYER_ADJUST }, color: "#20BFA5", mask: defaultMask(maskKind), image: null,
  };
}

/** A picture layer placing another asset over the photo (centred, half the short edge wide). */
export function createImageLayer(assetId: string, name: string): PhotoLayer {
  return { ...createLayer("image", "full", name), image: { assetId, name, x: 0.5, y: 0.5, width: 0.5, rotation: 0 } };
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const q = (v: number) => Math.round(v * 1e5) / 1e5;

/** Validates untrusted layer data (documents from disk or network). */
export function normalizeLayers(raw: unknown): PhotoLayer[] {
  if (!Array.isArray(raw)) return [];
  const out: PhotoLayer[] = [];
  const valid = (raw as unknown[]).filter((r): r is Partial<PhotoLayer> => !!r && typeof r === "object" && !Array.isArray(r)).slice(0, MAX_LAYERS);
  for (const r of valid) {
    const kind = r.kind === "fill" ? "fill" : r.kind === "image" ? "image" : "adjust";
    const ri = (r.image ?? null) as Partial<NonNullable<PhotoLayer["image"]>> | null;
    const image = kind === "image" && ri && typeof ri.assetId === "string" && ri.assetId.length <= 64
      ? { assetId: ri.assetId, name: typeof ri.name === "string" ? ri.name.slice(0, 120) : "Image", x: num(ri.x, -2, 3, 0.5), y: num(ri.y, -2, 3, 0.5), width: num(ri.width, 0.01, 10, 0.5), rotation: num(ri.rotation, -180, 180, 0) }
      : null;
    if (kind === "image" && !image) continue;
    const m = (r.mask ?? {}) as Partial<LayerMask>;
    const d = defaultMask();
    const mk = (["full", "linear", "radial", "brush"] as const).includes(m.kind as "full") ? m.kind! : "full";
    const lin = { ...d.linear, ...(m.linear ?? {}) };
    const rad = { ...d.radial, ...(m.radial ?? {}) };
    const rg = { ...d.range, ...(m.range ?? {}) };
    let budget = MAX_MASK_POINTS;
    const strokes: BrushStroke[] = Array.isArray(m.strokes)
      ? (m.strokes.slice(0, MAX_STROKES) as Array<Partial<BrushStroke>>).filter((s) => s && Array.isArray(s.points) && s.points.length >= 2).map((s) => {
        const pts = (s.points as unknown[]).slice(0, Math.min(MAX_POINTS, Math.max(0, budget)) * 2).map((v) => q(num(v, -1, 2, 0)));
        budget -= pts.length >> 1;
        return { erase: s.erase === true, size: num(s.size, 0.001, 1, 0.05), feather: num(s.feather, 0, 1, 0.5), flow: num(s.flow, 0, 1, 1), points: pts.length % 2 ? pts.slice(0, -1) : pts };
      }).filter((s) => s.points.length >= 2)
      : [];
    const a = { ...NEUTRAL_LAYER_ADJUST, ...(r.adjust ?? {}) };
    out.push({
      id: typeof r.id === "string" && r.id.length <= 40 ? r.id : `L${out.length}`,
      name: typeof r.name === "string" ? r.name.slice(0, 60) : "Layer",
      kind,
      visible: r.visible !== false,
      opacity: num(r.opacity, 0, 1, 1),
      blend: (BLEND_MODES as readonly string[]).includes(r.blend as string) ? (r.blend as BlendMode) : "normal",
      adjust: {
        exposure: num(a.exposure, -4, 4, 0), contrast: num(a.contrast, -100, 100, 0), highlights: num(a.highlights, -100, 100, 0),
        shadows: num(a.shadows, -100, 100, 0), temperature: num(a.temperature, -100, 100, 0), tint: num(a.tint, -100, 100, 0),
        saturation: num(a.saturation, -100, 100, 0),
      },
      color: typeof r.color === "string" && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color.toUpperCase() : "#20BFA5",
      image,
      mask: {
        kind: mk,
        linear: { x0: num(lin.x0, -1, 2, 0.5), y0: num(lin.y0, -1, 2, 0.15), x1: num(lin.x1, -1, 2, 0.5), y1: num(lin.y1, -1, 2, 0.55) },
        radial: { cx: num(rad.cx, -1, 2, 0.5), cy: num(rad.cy, -1, 2, 0.5), rx: num(rad.rx, 0.005, 3, 0.35), ry: num(rad.ry, 0.005, 3, 0.35), angle: num(rad.angle, -180, 180, 0), feather: num(rad.feather, 0, 1, 0.5) },
        strokes,
        invert: m.invert === true,
        range: { enabled: rg.enabled === true, min: num(rg.min, 0, 1, 0), max: num(rg.max, 0, 1, 1), feather: num(rg.feather, 0, 0.5, 0.1) },
      },
    });
  }
  return out;
}
