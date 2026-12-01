import { REC709 } from "./transfer";

/**
 * Video scopes computed from real 8-bit RGBA pixel data (e.g. canvas ImageData).
 * `step` subsamples pixels for interactive speed; 1 = every pixel.
 */
export interface PixelSource {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export interface Histogram {
  r: Uint32Array;
  g: Uint32Array;
  b: Uint32Array;
  luma: Uint32Array;
  samples: number;
  /** Fraction of samples with any channel at 0 / 255. */
  clippedShadows: number;
  clippedHighlights: number;
}

export function computeHistogram(src: PixelSource, step = 1): Histogram {
  const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), y = new Uint32Array(256);
  const { data, width, height } = src;
  let samples = 0, lo = 0, hi = 0;
  for (let row = 0; row < height; row += step)
    for (let col = 0; col < width; col += step) {
      const i = (row * width + col) * 4;
      const R = data[i]!, G = data[i + 1]!, B = data[i + 2]!;
      r[R]!++;
      g[G]!++;
      b[B]!++;
      y[Math.round(REC709.r * R + REC709.g * G + REC709.b * B)]!++;
      if (R === 0 || G === 0 || B === 0) lo++;
      if (R === 255 || G === 255 || B === 255) hi++;
      samples++;
    }
  return { r, g, b, luma: y, samples, clippedShadows: samples ? lo / samples : 0, clippedHighlights: samples ? hi / samples : 0 };
}

/**
 * Waveform: for each of `columns` horizontal buckets, a 256-level density of
 * luma (or a single channel). Result is columns × 256, row-major by column.
 */
export interface Waveform {
  columns: number;
  levels: 256;
  data: Uint32Array;
  max: number;
}

export function computeWaveform(
  src: PixelSource,
  columns = 256,
  channel: "luma" | "r" | "g" | "b" = "luma",
  step = 1,
): Waveform {
  const { data: px, width, height } = src;
  const cols = Math.max(1, Math.min(columns, width));
  const out = new Uint32Array(cols * 256);
  let max = 0;
  for (let row = 0; row < height; row += step)
    for (let col = 0; col < width; col += step) {
      const i = (row * width + col) * 4;
      const v =
        channel === "luma"
          ? Math.round(REC709.r * px[i]! + REC709.g * px[i + 1]! + REC709.b * px[i + 2]!)
          : px[i + (channel === "r" ? 0 : channel === "g" ? 1 : 2)]!;
      const c = Math.min(cols - 1, Math.floor((col / width) * cols));
      const k = c * 256 + v;
      const n = ++out[k]!;
      if (n > max) max = n;
    }
  return { columns: cols, levels: 256, data: out, max };
}

export function computeParade(src: PixelSource, columnsPerChannel = 128, step = 1) {
  return {
    r: computeWaveform(src, columnsPerChannel, "r", step),
    g: computeWaveform(src, columnsPerChannel, "g", step),
    b: computeWaveform(src, columnsPerChannel, "b", step),
  };
}

/**
 * Vectorscope: 2D density of Rec.709 Cb/Cr chroma on a size×size grid
 * centred on neutral. Cb maps to x, Cr to y (up = +Cr, as on hardware scopes).
 */
export interface Vectorscope {
  size: number;
  data: Uint32Array;
  max: number;
}

export function computeVectorscope(src: PixelSource, size = 256, step = 1): Vectorscope {
  const { data: px, width, height } = src;
  const out = new Uint32Array(size * size);
  let max = 0;
  const half = size / 2;
  for (let row = 0; row < height; row += step)
    for (let col = 0; col < width; col += step) {
      const i = (row * width + col) * 4;
      const R = px[i]! / 255, G = px[i + 1]! / 255, B = px[i + 2]! / 255;
      const Y = REC709.r * R + REC709.g * G + REC709.b * B;
      const cb = (B - Y) / 1.8556; // −0.5…0.5
      const cr = (R - Y) / 1.5748;
      const x = Math.min(size - 1, Math.max(0, Math.round(half + cb * size)));
      const yy = Math.min(size - 1, Math.max(0, Math.round(half - cr * size)));
      const n = ++out[yy * size + x]!;
      if (n > max) max = n;
    }
  return { size, data: out, max };
}

/** Position of a 75% colour-bar target on the vectorscope grid, for graticule drawing. */
export function vectorscopeTarget(rgb: [number, number, number], size = 256): { x: number; y: number } {
  const [R, G, B] = rgb;
  const Y = REC709.r * R + REC709.g * G + REC709.b * B;
  return { x: size / 2 + ((B - Y) / 1.8556) * size, y: size / 2 - ((R - Y) / 1.5748) * size };
}
