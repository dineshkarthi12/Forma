import type { Lut } from "@forma/color-engine";
import { renderGeometry } from "./geometry";
import { applyLayers } from "./layers";
import { applyOverlays } from "./overlays";
import { applyRetouch } from "./retouch";
import { applyDetail } from "./spatial";
import { compileTone } from "./tone";
import type { PhotoEdit, RgbaImage, RgbaImage16 } from "./types";

export interface RenderOptions {
  /** Output scale relative to the cropped full-resolution size (previews use < 1). */
  scale?: number;
  lut?: Lut | null;
  /** Skip spatial filters (fast interactive preview while dragging). */
  skipDetail?: boolean;
  /**
   * Ratio of the source's resolution to the original's (e.g. 0.25 when
   * rendering from a preview proxy) so sharpening/NR radii stay true to the
   * full-resolution result. Defaults to `scale`.
   */
  detailScale?: number;
  /** Pixels for image layers, by asset id. Layers whose image isn't supplied are skipped. */
  layerImages?: Record<string, RgbaImage>;
}

/**
 * Renders a PhotoEdit against a source image. Pure function: the source is
 * never modified (non-destructive editing).
 */
export function renderPhoto(src: RgbaImage, edit: PhotoEdit, opts: RenderOptions = {}): RgbaImage {
  const scale = opts.scale ?? 1;
  const geo = renderGeometry(applyRetouch(src, edit.retouch ?? []), edit.geometry, scale);
  const rgb = compileTone(edit, opts.lut).run(geo.data, geo.width, geo.height);
  if (!opts.skipDetail) applyDetail(rgb, geo.width, geo.height, edit.detail, opts.detailScale ?? scale);
  applyLayers(rgb, geo.width, geo.height, edit, src.width, src.height, opts.layerImages);
  applyOverlays(rgb, geo.width, geo.height, edit.overlays ?? []);
  const out = geo.data; // reuse buffer; alpha already set by geometry
  const n = geo.width * geo.height;
  for (let p = 0; p < n; p++) {
    // Uint8ClampedArray rounds and clamps on assignment.
    out[p * 4] = rgb[p * 3]! * 255;
    out[p * 4 + 1] = rgb[p * 3 + 1]! * 255;
    out[p * 4 + 2] = rgb[p * 3 + 2]! * 255;
  }
  return geo;
}

/**
 * 16-bit render for high-bit-depth export: same pipeline, 16-bit in and out,
 * so gradients keep thousands of levels instead of 256.
 */
export function renderPhoto16(src: RgbaImage16, edit: PhotoEdit, opts: RenderOptions = {}): RgbaImage16 {
  const scale = opts.scale ?? 1;
  const geo = renderGeometry(applyRetouch(src, edit.retouch ?? []), edit.geometry, scale);
  const rgb = compileTone(edit, opts.lut).run(geo.data, geo.width, geo.height);
  if (!opts.skipDetail) applyDetail(rgb, geo.width, geo.height, edit.detail, opts.detailScale ?? scale);
  applyLayers(rgb, geo.width, geo.height, edit, src.width, src.height, opts.layerImages);
  applyOverlays(rgb, geo.width, geo.height, edit.overlays ?? []);
  const out = geo.data;
  const n = geo.width * geo.height;
  for (let p = 0; p < n; p++)
    for (let c = 0; c < 3; c++) {
      const v = rgb[p * 3 + c]!;
      out[p * 4 + c] = v <= 0 ? 0 : v >= 1 ? 65535 : Math.round(v * 65535);
    }
  return geo;
}

/** Widens 8-bit RGBA to 16-bit (v × 257, exact inverse of >> 8 rounding). */
export function widen16(img: RgbaImage): RgbaImage16 {
  const data = new Uint16Array(img.data.length);
  for (let i = 0; i < data.length; i++) data[i] = img.data[i]! * 257;
  return { width: img.width, height: img.height, data };
}

/** Box-downscales an image so its longest edge is at most `maxEdge` (for preview proxies). */
export function downscale(src: RgbaImage, maxEdge: number): RgbaImage {
  const longest = Math.max(src.width, src.height);
  if (longest <= maxEdge) return src;
  const k = maxEdge / longest;
  const w = Math.max(1, Math.round(src.width * k));
  const h = Math.max(1, Math.round(src.height * k));
  const out = new Uint8ClampedArray(w * h * 4);
  const fx = src.width / w, fy = src.height / h;
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor(y * fy), y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor(x * fx), x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let yy = y0; yy < y1; yy++)
        for (let xx = x0; xx < x1; xx++) {
          const i = (yy * src.width + xx) * 4;
          r += src.data[i]!; g += src.data[i + 1]!; b += src.data[i + 2]!; a += src.data[i + 3]!;
          n++;
        }
      const o = (y * w + x) * 4;
      out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = a / n;
    }
  }
  return { width: w, height: h, data: out };
}
