import { normalizeGrade } from "@forma/color-engine";
import { normalizeLayers } from "./layers";
import { normalizeRetouch } from "./retouch";
import { normalizeOverlays } from "./overlays";
import { HSL_BANDS, type HslAdjust, type HslBand, type PhotoEdit, type PhotoEditPatch } from "./types";

const identity = () => [{ x: 0, y: 0 }, { x: 1, y: 1 }];

export function defaultPhotoEdit(): PhotoEdit {
  return {
    version: 1,
    geometry: { crop: { x: 0, y: 0, w: 1, h: 1 }, straighten: 0, orientation: 0, flipH: false, flipV: false },
    basic: {
      exposure: 0, contrast: 0, highlights: 0, shadows: 0, whites: 0, blacks: 0,
      temperature: 0, tint: 0, vibrance: 0, saturation: 0,
    },
    toneCurve: { master: identity(), r: identity(), g: identity(), b: identity() },
    hsl: Object.fromEntries(HSL_BANDS.map((b) => [b, { hue: 0, saturation: 0, luminance: 0 }])) as Record<HslBand, HslAdjust>,
    detail: { sharpenAmount: 0, sharpenRadius: 1, denoise: 0, colorDenoise: 0 },
    effects: { vignette: 0, vignetteMidpoint: 50 },
    grade: null,
    lutAssetId: null,
    layers: [],
    retouch: [],
    overlays: [],
  };
}

const clamp = (v: unknown, lo: number, hi: number, d: number) =>
  typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d;

/**
 * Merges a (possibly untrusted, e.g. loaded from disk or network) patch onto
 * defaults, clamping every numeric value to its legal range.
 */
export function normalizePhotoEdit(patch: PhotoEditPatch | Record<string, unknown> = {}): PhotoEdit {
  const d = defaultPhotoEdit();
  const p = patch as PhotoEditPatch;
  const g = { ...d.geometry, ...(p.geometry ?? {}) };
  const crop = { ...d.geometry.crop, ...(g.crop ?? {}) };
  crop.x = clamp(crop.x, 0, 1, 0);
  crop.y = clamp(crop.y, 0, 1, 0);
  crop.w = clamp(crop.w, 0.001, 1 - crop.x, 1 - crop.x);
  crop.h = clamp(crop.h, 0.001, 1 - crop.y, 1 - crop.y);
  const b = { ...d.basic, ...(p.basic ?? {}) };
  const curves = { ...d.toneCurve, ...(p.toneCurve ?? {}) };
  const sanitizeCurve = (c: unknown) =>
    Array.isArray(c) && c.length >= 2 && c.length <= 32
      ? c.map((pt) => ({ x: clamp(pt?.x, 0, 1, 0), y: clamp(pt?.y, 0, 1, 0) }))
      : identity();
  const hsl = { ...d.hsl };
  for (const band of HSL_BANDS) {
    const h = { ...d.hsl[band], ...((p.hsl as Record<string, Partial<HslAdjust>> | undefined)?.[band] ?? {}) };
    hsl[band] = { hue: clamp(h.hue, -100, 100, 0), saturation: clamp(h.saturation, -100, 100, 0), luminance: clamp(h.luminance, -100, 100, 0) };
  }
  const det = { ...d.detail, ...(p.detail ?? {}) };
  const fx = { ...d.effects, ...(p.effects ?? {}) };
  const orientation = ([0, 90, 180, 270] as const).includes(g.orientation as 0) ? g.orientation : 0;
  return {
    version: 1,
    geometry: {
      crop,
      straighten: clamp(g.straighten, -45, 45, 0),
      orientation: orientation as PhotoEdit["geometry"]["orientation"],
      flipH: g.flipH === true,
      flipV: g.flipV === true,
    },
    basic: {
      exposure: clamp(b.exposure, -5, 5, 0),
      contrast: clamp(b.contrast, -100, 100, 0),
      highlights: clamp(b.highlights, -100, 100, 0),
      shadows: clamp(b.shadows, -100, 100, 0),
      whites: clamp(b.whites, -100, 100, 0),
      blacks: clamp(b.blacks, -100, 100, 0),
      temperature: clamp(b.temperature, -100, 100, 0),
      tint: clamp(b.tint, -100, 100, 0),
      vibrance: clamp(b.vibrance, -100, 100, 0),
      saturation: clamp(b.saturation, -100, 100, 0),
    },
    toneCurve: { master: sanitizeCurve(curves.master), r: sanitizeCurve(curves.r), g: sanitizeCurve(curves.g), b: sanitizeCurve(curves.b) },
    hsl,
    detail: {
      sharpenAmount: clamp(det.sharpenAmount, 0, 150, 0),
      sharpenRadius: clamp(det.sharpenRadius, 0.5, 3, 1),
      denoise: clamp(det.denoise, 0, 100, 0),
      colorDenoise: clamp(det.colorDenoise, 0, 100, 0),
    },
    effects: { vignette: clamp(fx.vignette, -100, 100, 0), vignetteMidpoint: clamp(fx.vignetteMidpoint, 0, 100, 50) },
    grade: p.grade ? normalizeGrade(p.grade) : null,
    lutAssetId: typeof p.lutAssetId === "string" ? p.lutAssetId : null,
    layers: normalizeLayers((p as { layers?: unknown }).layers),
    retouch: normalizeRetouch((p as { retouch?: unknown }).retouch),
    overlays: normalizeOverlays((p as { overlays?: unknown }).overlays),
  };
}

/** Applies a partial patch (deep for one level) and re-normalises. */
export function patchPhotoEdit(edit: PhotoEdit, patch: PhotoEditPatch): PhotoEdit {
  const merged: Record<string, unknown> = { ...edit };
  for (const [k, v] of Object.entries(patch)) {
    const cur = (edit as unknown as Record<string, unknown>)[k];
    merged[k] = v && typeof v === "object" && !Array.isArray(v) && cur && typeof cur === "object" ? { ...cur, ...v } : v;
  }
  return normalizePhotoEdit(merged);
}

export function isDefaultEdit(edit: PhotoEdit): boolean {
  return JSON.stringify(edit) === JSON.stringify(defaultPhotoEdit());
}
