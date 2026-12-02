/** sRGB / Rec.709 display transfer functions (IEC 61966-2-1). Values in 0–1. */
export function srgbToLinear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
}
export function linearToSrgb(v: number): number {
  if (v <= 0) return 0;
  return v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055;
}

/** 8-bit sRGB code value → linear float, precomputed. */
export const SRGB8_TO_LINEAR: Float32Array = (() => {
  const t = new Float32Array(256);
  for (let i = 0; i < 256; i++) t[i] = srgbToLinear(i / 255);
  return t;
})();

// 16384 intervals: interpolation error well below one 16-bit code value in the
// smooth region (measured in image-engine tests), so 16-bit output is meaningful.
const ENC_SIZE = 16384;
const LINEAR_TO_SRGB_TABLE: Float32Array = (() => {
  const t = new Float32Array(ENC_SIZE + 1);
  for (let i = 0; i <= ENC_SIZE; i++) t[i] = linearToSrgb(i / ENC_SIZE);
  return t;
})();

/** Fast linear → sRGB for values in [0,1] (table + linear interpolation, error < 1e-4). */
export function linearToSrgbFast(v: number): number {
  if (v <= 0) return 0;
  if (v >= 1) return 1;
  const x = v * ENC_SIZE;
  const i = x | 0;
  const f = x - i;
  return LINEAR_TO_SRGB_TABLE[i]! * (1 - f) + LINEAR_TO_SRGB_TABLE[i + 1]! * f;
}

let SRGB16: Float32Array | null = null;
/** 16-bit sRGB code value → linear float (built on first use, 256 KB). */
export function srgb16ToLinearTable(): Float32Array {
  if (!SRGB16) {
    SRGB16 = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) SRGB16[i] = srgbToLinear(i / 65535);
  }
  return SRGB16;
}

/** Rec.709 luma coefficients (applied to gamma-encoded R'G'B' → Y'). */
export const REC709 = { r: 0.2126, g: 0.7152, b: 0.0722 } as const;

export function luma(r: number, g: number, b: number): number {
  return REC709.r * r + REC709.g * g + REC709.b * b;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

export function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  return [h / 6, s, l];
}

function hue2rgb(p: number, q: number, t: number) {
  if (t < 0) t += 1;
  if (t > 1) t -= 1;
  if (t < 1 / 6) return p + (q - p) * 6 * t;
  if (t < 1 / 2) return q;
  if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
  return p;
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) return [l, l, l];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [hue2rgb(p, q, h + 1 / 3), hue2rgb(p, q, h), hue2rgb(p, q, h - 1 / 3)];
}

/**
 * White balance as linear-light RGB multipliers.
 * `temperature` and `tint` are in −100…+100 UI units (0 = neutral).
 * Positive temperature warms (more red, less blue); positive tint adds magenta.
 * This is a perceptual approximation on display-referred data, not a
 * camera-matrix (CAT) adaptation — documented limitation until RAW support.
 */
export function whiteBalanceGains(temperature: number, tint: number): [number, number, number] {
  const t = temperature / 100;
  const m = tint / 100;
  // ±100 ≈ ±0.7 stop red/blue opposition, ±0.4 stop green/magenta.
  const r = Math.pow(2, 0.7 * t + 0.13 * m);
  const g = Math.pow(2, -0.4 * m);
  const b = Math.pow(2, -0.7 * t + 0.13 * m);
  // Normalise so overall luminance is preserved.
  const y = REC709.r * r + REC709.g * g + REC709.b * b;
  return [r / y, g / y, b / y];
}

/** Allocation-free RGB → HSL into `out[0..2]` (hot loops). */
export function rgbToHslInto(r: number, g: number, b: number, out: Float32Array): void {
  const max = r > g ? (r > b ? r : b) : g > b ? g : b;
  const min = r < g ? (r < b ? r : b) : g < b ? g : b;
  const l = (max + min) / 2;
  if (max === min) {
    out[0] = 0; out[1] = 0; out[2] = l;
    return;
  }
  const d = max - min;
  out[1] = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;
  out[0] = h / 6;
  out[2] = l;
}

/** Allocation-free HSL → RGB into `out[0..2]`. */
export function hslToRgbInto(h: number, s: number, l: number, out: Float32Array): void {
  if (s === 0) {
    out[0] = out[1] = out[2] = l;
    return;
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  out[0] = hue2rgb(p, q, h + 1 / 3);
  out[1] = hue2rgb(p, q, h);
  out[2] = hue2rgb(p, q, h - 1 / 3);
}
