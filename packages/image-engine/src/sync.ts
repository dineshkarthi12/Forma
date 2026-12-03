import { normalizePhotoEdit } from "./defaults";
import type { PhotoEdit } from "./types";

/** Groups of settings that can be copied between photos ("sync settings"). */
export const EDIT_GROUPS = ["light", "color", "curve", "detail", "effects", "grade", "geometry", "layers", "overlays", "retouch"] as const;
export type EditGroup = (typeof EDIT_GROUPS)[number];

export const EDIT_GROUP_LABELS: Record<EditGroup, string> = {
  light: "Light (exposure, contrast, highlights, shadows, whites, blacks)",
  color: "Colour (white balance, vibrance, saturation, HSL)",
  curve: "Tone curve",
  detail: "Detail (sharpening, noise reduction)",
  effects: "Effects (vignette)",
  grade: "Colour grade & LUT",
  geometry: "Crop & rotate",
  layers: "Layers & masks",
  overlays: "Text & shapes",
  retouch: "Heal & clone spots",
};

/** Sensible default: everything except photo-specific geometry, local masks and spot fixes. */
export const DEFAULT_SYNC_GROUPS: EditGroup[] = ["light", "color", "curve", "detail", "effects", "grade", "overlays"];

const LIGHT = ["exposure", "contrast", "highlights", "shadows", "whites", "blacks"] as const;
const COLOR = ["temperature", "tint", "vibrance", "saturation"] as const;

/**
 * Copies the chosen setting groups from `source` onto `target`, leaving the
 * target's other settings untouched. Pure; the result is re-normalised.
 */
export function copyEditGroups(source: PhotoEdit, target: PhotoEdit, groups: readonly EditGroup[]): PhotoEdit {
  const g = new Set(groups);
  const next: PhotoEdit = structuredClone(target);
  if (g.has("light")) for (const k of LIGHT) next.basic[k] = source.basic[k];
  if (g.has("color")) {
    for (const k of COLOR) next.basic[k] = source.basic[k];
    next.hsl = structuredClone(source.hsl);
  }
  if (g.has("curve")) next.toneCurve = structuredClone(source.toneCurve);
  if (g.has("detail")) next.detail = { ...source.detail };
  if (g.has("effects")) next.effects = { ...source.effects };
  if (g.has("grade")) { next.grade = source.grade ? structuredClone(source.grade) : null; next.lutAssetId = source.lutAssetId; }
  if (g.has("geometry")) next.geometry = structuredClone(source.geometry);
  // Copied layers/overlays/spots get fresh ids so the two photos never share identities.
  const fresh = <T extends { id: string }>(items: T[], p: string) => items.map((it, i) => ({ ...structuredClone(it), id: `${p}${Date.now().toString(36)}${i}` }));
  if (g.has("layers")) next.layers = fresh(source.layers, "L");
  if (g.has("overlays")) next.overlays = fresh(source.overlays, "O");
  if (g.has("retouch")) next.retouch = fresh(source.retouch, "R");
  return normalizePhotoEdit(next as unknown as Record<string, unknown>);
}
