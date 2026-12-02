import type { ColorGrade, CurvePoint } from "@forma/color-engine";

/** 16-bit sRGB RGBA (0–65535), row-major. Used for high-bit-depth export. */
export interface RgbaImage16 {
  width: number;
  height: number;
  data: Uint16Array;
}

export interface RgbaImage {
  width: number;
  height: number;
  /** 8-bit sRGB RGBA, row-major. */
  data: Uint8ClampedArray;
}

export const HSL_BANDS = ["red", "orange", "yellow", "green", "aqua", "blue", "purple", "magenta"] as const;
export type HslBand = (typeof HSL_BANDS)[number];
/** Band centre hues in degrees. These name image hues, not UI colours. */
export const HSL_BAND_HUES: Record<HslBand, number> = {
  red: 0, orange: 30, yellow: 60, green: 120, aqua: 180, blue: 225, purple: 270, magenta: 315,
};

export interface HslAdjust {
  hue: number; // −100…100 → ±30°
  saturation: number; // −100…100
  luminance: number; // −100…100
}

/** Normalised crop rectangle in the straightened, oriented frame (0–1). */
export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PhotoEdit {
  version: 1;
  geometry: {
    crop: CropRect;
    /** Fine straighten angle, degrees, −45…45. */
    straighten: number;
    /** Quarter-turn rotation, clockwise. */
    orientation: 0 | 90 | 180 | 270;
    flipH: boolean;
    flipV: boolean;
  };
  basic: {
    exposure: number; // EV −5…5
    contrast: number; // −100…100
    highlights: number;
    shadows: number;
    whites: number;
    blacks: number;
    temperature: number;
    tint: number;
    vibrance: number;
    saturation: number;
  };
  toneCurve: { master: CurvePoint[]; r: CurvePoint[]; g: CurvePoint[]; b: CurvePoint[] };
  hsl: Record<HslBand, HslAdjust>;
  detail: {
    sharpenAmount: number; // 0…150
    sharpenRadius: number; // 0.5…3 px
    denoise: number; // 0…100 luminance NR
    colorDenoise: number; // 0…100 chroma NR
  };
  effects: {
    vignette: number; // −100 (dark)…100 (light)
    vignetteMidpoint: number; // 0…100
  };
  /** Optional colour-grading stage (FORMA Color), applied after basic tone. */
  grade: ColorGrade | null;
  /** Workspace asset id of a LUT used by `grade`. Resolved by the host app. */
  lutAssetId: string | null;
}

export type PhotoEditPatch = {
  [K in keyof PhotoEdit]?: PhotoEdit[K] extends object ? Partial<PhotoEdit[K]> : PhotoEdit[K];
};
