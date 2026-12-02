import {
  SRGB8_TO_LINEAR, srgb16ToLinearTable, bakeCurve, clamp01, compileGrade, isIdentityCurve, linearToSrgbFast, rgbToHslInto, hslToRgbInto,
  sampleBaked, whiteBalanceGains, type Lut,
} from "@forma/color-engine";
import { HSL_BANDS, HSL_BAND_HUES, type PhotoEdit } from "./types";

const LUT_N = 16384;

/**
 * Builds the global luminance tone map (contrast, highlights, shadows,
 * whites, blacks) as a lookup on perceptual (sRGB-encoded) luminance.
 * These are global operators; a local (base/detail) tone mapper is planned.
 */
export function buildToneLut(basic: PhotoEdit["basic"]): Float32Array {
  const lut = new Float32Array(LUT_N + 1);
  const c = basic.contrast / 100;
  const hl = basic.highlights / 100;
  const sh = basic.shadows / 100;
  const wh = basic.whites / 100;
  const bl = basic.blacks / 100;
  for (let i = 0; i <= LUT_N; i++) {
    let v = i / LUT_N;
    // blacks / whites move the end points
    v = v + bl * 0.25 * Math.pow(1 - v, 3);
    v = v + wh * 0.25 * Math.pow(v, 3);
    // shadows / highlights: bell-shaped weights peaking in each half
    // Each step keeps a positive derivative (|coefficient| < 1 against a
    // max slope of 1), so the composed curve is monotone — no tone inversion.
    v = v + sh * 0.95 * v * Math.pow(1 - v, 3);
    v = v + hl * 0.95 * Math.pow(v, 3) * (1 - v);
    v = clamp01(v);
    // contrast: blend toward a smooth S-curve (or its inverse) around mid-grey
    if (c !== 0) {
      const pivot = 0.46;
      if (c > 0) {
        const s = v < pivot ? pivot * Math.pow(v / pivot, 1 + c * 1.2) : 1 - (1 - pivot) * Math.pow((1 - v) / (1 - pivot), 1 + c * 1.2);
        v = s;
      } else {
        const k = 1 + c * 0.6; // compress toward pivot
        v = pivot + (v - pivot) * k;
      }
    }
    lut[i] = clamp01(v);
  }
  return lut;
}

function sampleLut(lut: Float32Array, v: number) {
  if (v <= 0) return lut[0]!;
  if (v >= 1) return lut[LUT_N]!;
  const p = v * LUT_N;
  const i = p | 0;
  const f = p - i;
  return lut[i]! * (1 - f) + lut[i + 1]! * f;
}

/** Smooth weight of a hue (deg) for an HSL band; neighbouring bands cross-fade. */
function bandWeights(hueDeg: number): Float32Array {
  const w = new Float32Array(HSL_BANDS.length);
  const centres = HSL_BANDS.map((b) => HSL_BAND_HUES[b]);
  let total = 0;
  for (let k = 0; k < centres.length; k++) {
    const prev = centres[(k - 1 + centres.length) % centres.length]!;
    const next = centres[(k + 1) % centres.length]!;
    const c = centres[k]!;
    let d = hueDeg - c;
    d = ((d + 540) % 360) - 180;
    const span = d >= 0 ? ((next - c + 360) % 360) : ((c - prev + 360) % 360);
    const x = Math.abs(d) / span;
    const wk = x >= 1 ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * x);
    w[k] = wk;
    total += wk;
  }
  if (total > 0) for (let k = 0; k < w.length; k++) w[k]! /= total;
  return w;
}

/** Precomputed band weights for 360 integer hues. */
const BAND_TABLE: Float32Array[] = Array.from({ length: 360 }, (_, h) => bandWeights(h));

export interface ToneProgram {
  /** Processes an 8- or 16-bit RGBA buffer into gamma-encoded Float32 RGB (3 floats/pixel). */
  run(src: Uint8ClampedArray | Uint16Array, width: number, height: number): Float32Array;
  /**
   * The same pipeline split around the (position-dependent) vignette, for GPU
   * renderers that bake each half into a 3D LUT:
   *  pre:  linear-light RGB (decoded) → linear after white balance, exposure, shoulder
   *  post: gamma-encoded RGB (0–1)    → final gamma-encoded RGB
   */
  stages: {
    pre(px: Float32Array, i: number): void;
    post(px: Float32Array, i: number): void;
    vignette: { amount: number; midpoint: number };
  };
}

/** Vignette gain at a normalised distance from centre (0 = centre, 1 = corner). */
export function vignetteFactor(amount: number, midpoint: number, d: number): number {
  const t = d <= midpoint ? 0 : Math.min(1, (d - midpoint) / (1 - midpoint));
  const f = t * t * (3 - 2 * t);
  return amount < 0 ? 1 + amount * f : 1 + amount * f * 1.5;
}

/** Compiles the per-pixel stages of a PhotoEdit. Compile once per edit change. */
export function compileTone(edit: PhotoEdit, lut?: Lut | null): ToneProgram {
  const b = edit.basic;
  const [wr, wg, wb] = whiteBalanceGains(b.temperature, b.tint);
  const expo = Math.pow(2, b.exposure);
  const gr = wr * expo, gg = wg * expo, gb = wb * expo;
  const KNEE = 0.8;
  const maxGain = Math.max(gr, gg, gb);
  // Normalised white point of the shoulder; 0 disables it (no gain above 1).
  const shoulderW = maxGain > 1.0001 ? (maxGain - KNEE) / (1 - KNEE) : 0;
  const toneIdentity = b.contrast === 0 && b.highlights === 0 && b.shadows === 0 && b.whites === 0 && b.blacks === 0;
  const toneLut = toneIdentity ? null : buildToneLut(b);
  const curves = edit.toneCurve;
  const cm = isIdentityCurve(curves.master) ? null : bakeCurve(curves.master, 4096);
  const cr = isIdentityCurve(curves.r) ? null : bakeCurve(curves.r, 4096);
  const cg = isIdentityCurve(curves.g) ? null : bakeCurve(curves.g, 4096);
  const cb = isIdentityCurve(curves.b) ? null : bakeCurve(curves.b, 4096);
  const hslAdj = HSL_BANDS.map((band) => edit.hsl[band]);
  const hslActive = hslAdj.some((a) => a.hue !== 0 || a.saturation !== 0 || a.luminance !== 0);
  // Per-degree combined band adjustment: [hue shift (turns), sat multiplier, lum offset].
  const hslTable = new Float32Array(360 * 3);
  if (hslActive)
    for (let deg = 0; deg < 360; deg++) {
      const wts = BAND_TABLE[deg]!;
      let dh = 0, ds = 0, dl = 0;
      for (let k = 0; k < wts.length; k++) {
        dh += wts[k]! * hslAdj[k]!.hue;
        ds += wts[k]! * hslAdj[k]!.saturation;
        dl += wts[k]! * hslAdj[k]!.luminance;
      }
      hslTable[deg * 3] = (dh / 100) * (30 / 360);
      hslTable[deg * 3 + 1] = 1 + ds / 100;
      hslTable[deg * 3 + 2] = (dl / 100) * 0.3;
    }
  const vib = b.vibrance / 100;
  const sat = 1 + b.saturation / 100;
  const grade = edit.grade ? compileGrade(edit.grade, lut) : null;
  const vig = edit.effects.vignette / 100;
  const vigMid = 0.25 + (edit.effects.vignetteMidpoint / 100) * 0.6;
  const hsl = new Float32Array(3);

  /** Linear light: white balance + exposure, then the highlight shoulder. */
  const pre = (px: Float32Array, i: number) => {
    let r = px[i]! * gr, g = px[i + 1]! * gg, bb = px[i + 2]! * gb;
    // Highlight shoulder (extended Reinhard) when gains push past 1.0:
    // values above the knee compress so the brightest possible input maps
    // to exactly 1.0, preserving tonal separation instead of clipping.
    if (shoulderW > 0) {
      const m = Math.max(r, g, bb);
      if (m > KNEE) {
        const x = (m - KNEE) / (1 - KNEE);
        const c = KNEE + (1 - KNEE) * ((x * (1 + x / (shoulderW * shoulderW))) / (1 + x));
        const k = c / m;
        r *= k; g *= k; bb *= k;
      }
    }
    px[i] = r; px[i + 1] = g; px[i + 2] = bb;
  };

  /** Gamma-encoded: tone map, curves, HSL, vibrance/saturation, grade. */
  const post = (px: Float32Array, i: number) => {
    let r = px[i]!, g = px[i + 1]!, bb = px[i + 2]!;
    // global tone map on luminance, applied as a ratio to keep hue
    if (toneLut) {
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * bb;
      const y2 = sampleLut(toneLut, y);
      if (y > 1e-4) {
        const k = y2 / y;
        r = clamp01(r * k); g = clamp01(g * k); bb = clamp01(bb * k);
      } else {
        r = g = bb = y2;
      }
    }
    // point curves
    if (cm) { r = sampleBaked(cm, r); g = sampleBaked(cm, g); bb = sampleBaked(cm, bb); }
    if (cr) r = sampleBaked(cr, r);
    if (cg) g = sampleBaked(cg, g);
    if (cb) bb = sampleBaked(cb, bb);
    // HSL bands (only when used — HSL round trips are the costliest step)
    if (hslActive) {
      rgbToHslInto(r, g, bb, hsl);
      let h = hsl[0]!, s = hsl[1]!, l = hsl[2]!;
      if (s > 1e-4) {
        const hi = (Math.round(h * 360) % 360) * 3;
        h = h + hslTable[hi]!;
        if (h < 0) h += 1;
        else if (h >= 1) h -= 1;
        s = clamp01(s * hslTable[hi + 1]!);
        l = clamp01(l + hslTable[hi + 2]! * Math.min(1, s * 3));
        hslToRgbInto(h, s, l, hsl);
        r = hsl[0]!; g = hsl[1]!; bb = hsl[2]!;
      }
    }
    // vibrance + saturation as chroma scaling around Rec.709 luma.
    // Vibrance boosts low-chroma pixels most, protecting already-saturated ones.
    if (vib !== 0 || sat !== 1) {
      const y = 0.2126 * r + 0.7152 * g + 0.0722 * bb;
      const mx = r > g ? (r > bb ? r : bb) : g > bb ? g : bb;
      const mn = r < g ? (r < bb ? r : bb) : g < bb ? g : bb;
      const chroma = mx - mn;
      let k = sat;
      if (vib !== 0) k *= 1 + vib * (1 - chroma) * (vib > 0 ? 1.2 : 1);
      if (k < 0) k = 0;
      r = clamp01(y + (r - y) * k);
      g = clamp01(y + (g - y) * k);
      bb = clamp01(y + (bb - y) * k);
    }
    px[i] = r; px[i + 1] = g; px[i + 2] = bb;
    // colour grade (lift/gamma/gain, curves, LUT)
    if (grade) grade(px, i);
  };

  return {
    stages: { pre, post, vignette: { amount: vig, midpoint: vigMid } },
    run(src, width, height) {
      const n = width * height;
      const out = new Float32Array(n * 3);
      const hw = width / 2, hh = height / 2;
      const invDiag = 1 / Math.sqrt(hw * hw + hh * hh);
      const decode = src instanceof Uint16Array ? srgb16ToLinearTable() : SRGB8_TO_LINEAR;
      for (let p = 0; p < n; p++) {
        const i = p * 4, o = p * 3;
        out[o] = decode[src[i]!]!;
        out[o + 1] = decode[src[i + 1]!]!;
        out[o + 2] = decode[src[i + 2]!]!;
        pre(out, o);
        // vignette (linear light, multiplicative = physically plausible)
        if (vig !== 0) {
          const x = (p % width) - hw, y = ((p / width) | 0) - hh;
          const m = vignetteFactor(vig, vigMid, Math.sqrt(x * x + y * y) * invDiag);
          out[o]! *= m; out[o + 1]! *= m; out[o + 2]! *= m;
        }
        // encode to perceptual, then the gamma-domain stages
        out[o] = linearToSrgbFast(out[o]!);
        out[o + 1] = linearToSrgbFast(out[o + 1]!);
        out[o + 2] = linearToSrgbFast(out[o + 2]!);
        post(out, o);
      }
      return out;
    },
  };
}
