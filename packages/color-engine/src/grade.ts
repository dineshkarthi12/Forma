import { bakeCurve, hueCurve, isIdentityCurve, sampleBaked, type CurvePoint } from "./curves";
import { clamp01, hslToRgb, luma, rgbToHsl } from "./transfer";
import type { Lut } from "./lut";
import { applyLut } from "./lut";

/** One colour wheel: per-channel shift plus a master (luminance) ring. All 0 = neutral. */
export interface Wheel {
  r: number;
  g: number;
  b: number;
  y: number;
}
export const NEUTRAL_WHEEL: Wheel = { r: 0, g: 0, b: 0, y: 0 };

/**
 * A primary + secondary colour grade, applied to display-referred
 * (gamma-encoded Rec.709/sRGB) values — the same domain colourists grade in.
 */
export interface ColorGrade {
  lift: Wheel; // shadows,   ±0.5 useful range
  gamma: Wheel; // midtones,  ±0.5
  gain: Wheel; // highlights, ±1
  offset: Wheel; // whole range, ±0.5
  contrast: number; // −1…+1, pivot at `pivot`
  pivot: number; // 0–1, default 0.435 (18% grey in sRGB)
  saturation: number; // 0…2, 1 = neutral
  curves: { master: CurvePoint[]; r: CurvePoint[]; g: CurvePoint[]; b: CurvePoint[] };
  hueVsHue: CurvePoint[]; // y 0.5 = none, ±0.5 = ±180°
  hueVsSat: CurvePoint[]; // y 0.5 = none, 0 = desaturate, 1 = double
  hueVsLum: CurvePoint[]; // y 0.5 = none, ±0.5 = ±0.25 lightness
  lutStrength: number; // 0–1
}

export const NEUTRAL_GRADE: ColorGrade = {
  lift: NEUTRAL_WHEEL,
  gamma: NEUTRAL_WHEEL,
  gain: NEUTRAL_WHEEL,
  offset: NEUTRAL_WHEEL,
  contrast: 0,
  pivot: 0.435,
  saturation: 1,
  curves: {
    master: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    r: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    g: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
    b: [{ x: 0, y: 0 }, { x: 1, y: 1 }],
  },
  hueVsHue: [],
  hueVsSat: [],
  hueVsLum: [],
  lutStrength: 1,
};

const wheelIsNeutral = (w: Wheel) => w.r === 0 && w.g === 0 && w.b === 0 && w.y === 0;

/**
 * Compiles a grade into a fast per-pixel function. Compile once per grade
 * change; call per pixel. Input/output are gamma-encoded RGB in 0–1.
 */
export function compileGrade(grade: ColorGrade, lut?: Lut | null): (rgb: Float32Array, i: number) => void {
  const chan = (w: Wheel, c: "r" | "g" | "b") => w[c] + w.y;
  const lift = [chan(grade.lift, "r"), chan(grade.lift, "g"), chan(grade.lift, "b")];
  const gain = [1 + chan(grade.gain, "r"), 1 + chan(grade.gain, "g"), 1 + chan(grade.gain, "b")];
  const gammaExp = [chan(grade.gamma, "r"), chan(grade.gamma, "g"), chan(grade.gamma, "b")].map(
    // positive gamma wheel brightens midtones: exponent < 1
    (g) => 1 / Math.max(0.1, 1 + g),
  );
  const offset = [chan(grade.offset, "r"), chan(grade.offset, "g"), chan(grade.offset, "b")];
  const doLgg =
    !wheelIsNeutral(grade.lift) || !wheelIsNeutral(grade.gamma) || !wheelIsNeutral(grade.gain) || !wheelIsNeutral(grade.offset);
  const contrastK = grade.contrast >= 0 ? 1 + grade.contrast * 1.5 : 1 + grade.contrast * 0.9;
  const pivot = grade.pivot;
  const master = isIdentityCurve(grade.curves.master) ? null : bakeCurve(grade.curves.master);
  const cr = isIdentityCurve(grade.curves.r) ? null : bakeCurve(grade.curves.r);
  const cg = isIdentityCurve(grade.curves.g) ? null : bakeCurve(grade.curves.g);
  const cb = isIdentityCurve(grade.curves.b) ? null : bakeCurve(grade.curves.b);
  const hh = grade.hueVsHue.length ? hueCurve(grade.hueVsHue) : null;
  const hs = grade.hueVsSat.length ? hueCurve(grade.hueVsSat) : null;
  const hl = grade.hueVsLum.length ? hueCurve(grade.hueVsLum) : null;
  const sat = grade.saturation;
  const useLut = lut && grade.lutStrength > 0 ? lut : null;
  const lutK = grade.lutStrength;
  const tmp = new Float32Array(3);

  return (px, i) => {
    let r = px[i]!, g = px[i + 1]!, b = px[i + 2]!;
    if (doLgg) {
      r = Math.pow(Math.max(0, gain[0]! * (r + lift[0]! * (1 - r))), gammaExp[0]!) + offset[0]!;
      g = Math.pow(Math.max(0, gain[1]! * (g + lift[1]! * (1 - g))), gammaExp[1]!) + offset[1]!;
      b = Math.pow(Math.max(0, gain[2]! * (b + lift[2]! * (1 - b))), gammaExp[2]!) + offset[2]!;
    }
    if (contrastK !== 1) {
      r = (r - pivot) * contrastK + pivot;
      g = (g - pivot) * contrastK + pivot;
      b = (b - pivot) * contrastK + pivot;
    }
    r = clamp01(r);
    g = clamp01(g);
    b = clamp01(b);
    if (master) {
      r = sampleBaked(master, r);
      g = sampleBaked(master, g);
      b = sampleBaked(master, b);
    }
    if (cr) r = sampleBaked(cr, r);
    if (cg) g = sampleBaked(cg, g);
    if (cb) b = sampleBaked(cb, b);
    if (hh || hs || hl) {
      const [h, s, l] = rgbToHsl(r, g, b);
      if (s > 1e-4) {
        // Weight hue edits by saturation so neutrals stay neutral.
        const w = Math.min(1, s * 4);
        const nh = hh ? h + (hh(h) - 0.5) * w : h;
        const ns = hs ? clamp01(s * (1 + (hs(h) - 0.5) * 2 * w)) : s;
        const nl = hl ? clamp01(l + (hl(h) - 0.5) * 0.5 * w) : l;
        [r, g, b] = hslToRgb(((nh % 1) + 1) % 1, ns, nl);
      }
    }
    if (sat !== 1) {
      const y = luma(r, g, b);
      r = clamp01(y + (r - y) * sat);
      g = clamp01(y + (g - y) * sat);
      b = clamp01(y + (b - y) * sat);
    }
    if (useLut) {
      tmp[0] = r;
      tmp[1] = g;
      tmp[2] = b;
      applyLut(useLut, tmp, 0);
      r += (tmp[0]! - r) * lutK;
      g += (tmp[1]! - g) * lutK;
      b += (tmp[2]! - b) * lutK;
    }
    px[i] = r;
    px[i + 1] = g;
    px[i + 2] = b;
  };
}

export function isNeutralGrade(g: ColorGrade): boolean {
  return JSON.stringify(g) === JSON.stringify(NEUTRAL_GRADE);
}

const num = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);
const wheel = (w: unknown, range: number): Wheel => {
  const o = (w ?? {}) as Partial<Wheel>;
  return { r: num(o.r, -range, range, 0), g: num(o.g, -range, range, 0), b: num(o.b, -range, range, 0), y: num(o.y, -range, range, 0) };
};
const points = (p: unknown, fallback: CurvePoint[]): CurvePoint[] =>
  Array.isArray(p) && p.length <= 32 ? p.map((q) => ({ x: num(q?.x, 0, 1, 0), y: num(q?.y, 0, 1, 0.5) })) : fallback;

/** Clamps an untrusted (network/disk) grade into legal ranges. */
export function normalizeGrade(raw: unknown): ColorGrade {
  const g = (raw ?? {}) as Partial<ColorGrade>;
  const c = (g.curves ?? {}) as Partial<ColorGrade["curves"]>;
  return {
    lift: wheel(g.lift, 1),
    gamma: wheel(g.gamma, 1),
    gain: wheel(g.gain, 2),
    offset: wheel(g.offset, 1),
    contrast: num(g.contrast, -1, 1, 0),
    pivot: num(g.pivot, 0.05, 0.95, 0.435),
    saturation: num(g.saturation, 0, 2, 1),
    curves: {
      master: points(c.master, NEUTRAL_GRADE.curves.master),
      r: points(c.r, NEUTRAL_GRADE.curves.r),
      g: points(c.g, NEUTRAL_GRADE.curves.g),
      b: points(c.b, NEUTRAL_GRADE.curves.b),
    },
    hueVsHue: points(g.hueVsHue, []),
    hueVsSat: points(g.hueVsSat, []),
    hueVsLum: points(g.hueVsLum, []),
    lutStrength: num(g.lutStrength, 0, 1, 1),
  };
}
